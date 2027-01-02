'use strict';
const path = require('path'), fs = require('fs');
const { hashPasswordSync } = require('./passwords');
let DatabaseSync;
try { ({ DatabaseSync } = require('node:sqlite')); } catch (e) {
  console.error('\n  This server needs Node.js 22.13 or newer (it uses the built-in SQLite).\n  You have ' + process.version + '. Download the LTS from https://nodejs.org\n');
  process.exit(1);
}
let DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
try {
  fs.mkdirSync(DIR, { recursive: true });
} catch (e) {
  console.warn('[db] Could not initialize DATA_DIR', DIR, e.message, '— falling back to local server/data');
  DIR = path.join(__dirname, 'data');
  fs.mkdirSync(DIR, { recursive: true });
}
const DB_FILE = process.env.LMS_DB || path.join(DIR, 'lms.db');
const db = new DatabaseSync(DB_FILE);

function backupDatabase(reason) {
  if (!DB_FILE || DB_FILE === ':memory:' || DB_FILE.startsWith('file:')) return;
  try {
    if (!fs.existsSync(DB_FILE) || fs.statSync(DB_FILE).size === 0) return;
    try { db.exec('PRAGMA wal_checkpoint(TRUNCATE);'); } catch (e) {}
    const bdir = path.join(DIR, 'backups');
    fs.mkdirSync(bdir, { recursive: true, mode: 0o700 });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const dst = path.join(bdir, `lms-${reason}-${stamp}.db`);
    fs.copyFileSync(DB_FILE, dst);
    const all = fs.readdirSync(bdir).filter(f => f.startsWith('lms-') && f.endsWith('.db')).sort();
    while (all.length > 5) {
      const old = all.shift();
      try { fs.unlinkSync(path.join(bdir, old)); } catch (e) {}
    }
  } catch (e) {
    console.warn('[db] Pre-migration backup skipped:', e.message);
  }
}

db.exec(`PRAGMA journal_mode=WAL;PRAGMA busy_timeout=5000;PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS meta(k TEXT PRIMARY KEY,v TEXT);
CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY,name TEXT NOT NULL,email TEXT NOT NULL UNIQUE,password_hash TEXT,role TEXT NOT NULL DEFAULT 'student' CHECK(role IN ('student','faculty','admin')),profile_picture TEXT,must_change_password INTEGER NOT NULL DEFAULT 0,created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL,google_id TEXT,email_verified INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS oauth_states(state TEXT PRIMARY KEY,nonce TEXT NOT NULL,code_verifier TEXT NOT NULL,expires_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS contests(id TEXT PRIMARY KEY,title TEXT,duration_ms INTEGER,max_subs INTEGER,participants INTEGER,status TEXT DEFAULT 'live',info_json TEXT,seb_required INTEGER NOT NULL DEFAULT 1,seb_config_json TEXT,listed INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS problems(contest_id TEXT,id TEXT,ord INTEGER,title TEXT,level TEXT,points INTEGER,description TEXT,input_fmt TEXT,output_fmt TEXT,constraints TEXT,time_limit_ms INTEGER,memory_mb INTEGER DEFAULT 256,meta_json TEXT,PRIMARY KEY(contest_id,id));
CREATE TABLE IF NOT EXISTS tests(id INTEGER PRIMARY KEY,contest_id TEXT,problem_id TEXT,kind TEXT,idx INTEGER,input TEXT,expected TEXT,explanation TEXT);
CREATE INDEX IF NOT EXISTS ix_tests ON tests(contest_id,problem_id,kind,idx);
CREATE TABLE IF NOT EXISTS attempts(id INTEGER PRIMARY KEY,user_id INTEGER NOT NULL,contest_id TEXT NOT NULL,status TEXT NOT NULL,started_at INTEGER,finished_at INTEGER,score_override INTEGER,UNIQUE(user_id,contest_id));
CREATE TABLE IF NOT EXISTS submissions(id INTEGER PRIMARY KEY,user_id INTEGER NOT NULL,contest_id TEXT NOT NULL,problem_id TEXT NOT NULL,language TEXT,code TEXT,verdict TEXT,passed INTEGER,total INTEGER,time_ms INTEGER,source TEXT NOT NULL DEFAULT 'contest',problem_title TEXT,contest_title TEXT,created_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS ix_sub ON submissions(user_id,contest_id,problem_id);
CREATE TABLE IF NOT EXISTS events(id INTEGER PRIMARY KEY,attempt_id INTEGER NOT NULL,type TEXT,note TEXT,created_at INTEGER NOT NULL);`);

// Safe migrations if an older lms.db existed
const addCol = (tbl, col, def) => { try { db.exec(`ALTER TABLE ${tbl} ADD COLUMN ${col} ${def}`); } catch (e) {} };
addCol('contests', 'info_json', 'TEXT');
addCol('contests', 'seb_required', 'INTEGER NOT NULL DEFAULT 1');
addCol('contests', 'seb_config_json', 'TEXT');
addCol('contests', 'listed', 'INTEGER NOT NULL DEFAULT 1');
// Enforce mandatory SEB on all existing contests without altering IDs, titles, schedules, or attempts
try { db.exec('UPDATE contests SET seb_required=1 WHERE seb_required IS NULL OR seb_required<>1'); } catch (e) {}
addCol('problems', 'memory_mb', 'INTEGER DEFAULT 256');
addCol('problems', 'meta_json', 'TEXT');
addCol('tests', 'explanation', 'TEXT');
addCol('submissions', 'source', "TEXT NOT NULL DEFAULT 'contest'");
addCol('submissions', 'problem_title', 'TEXT');
addCol('submissions', 'contest_title', 'TEXT');
addCol('users', 'google_id', 'TEXT');
addCol('users', 'email_verified', 'INTEGER DEFAULT 0');
// Users table v2: password_hash / role / profile_picture / updated_at
addCol('users', 'password_hash', 'TEXT');
addCol('users', 'role', "TEXT NOT NULL DEFAULT 'student' CHECK(role IN ('student','faculty','admin'))");
addCol('users', 'profile_picture', 'TEXT');
addCol('users', 'updated_at', 'INTEGER');
addCol('users', 'must_change_password', 'INTEGER NOT NULL DEFAULT 0');
db.prepare("INSERT OR IGNORE INTO meta(k,v) VALUES('public_signup_enabled','0')").run();
{
  // Non-destructive data migration from the legacy salt/hash (scrypt) and avatar_url columns.
  const cols = new Set(db.prepare('PRAGMA table_info(users)').all().map(c => c.name));
  if (cols.has('salt') && cols.has('hash')) {
    db.exec("UPDATE users SET password_hash='scrypt$'||salt||'$'||hash WHERE password_hash IS NULL AND salt IS NOT NULL AND hash IS NOT NULL");
  }
  if (cols.has('avatar_url')) db.exec('UPDATE users SET profile_picture=avatar_url WHERE profile_picture IS NULL AND avatar_url IS NOT NULL');
  db.exec('UPDATE users SET updated_at=created_at WHERE updated_at IS NULL');
}
try { db.exec('CREATE UNIQUE INDEX IF NOT EXISTS ix_users_google_id ON users(google_id) WHERE google_id IS NOT NULL'); } catch (e) {}

/* ---- LMS tables (every user-specific row references users.id) ---- */
db.exec(`
CREATE TABLE IF NOT EXISTS auth_sessions(token_hash TEXT PRIMARY KEY,user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,created_at INTEGER NOT NULL,last_seen_at INTEGER NOT NULL,expires_at INTEGER NOT NULL,ip TEXT,user_agent TEXT);
CREATE INDEX IF NOT EXISTS ix_auth_sessions_user ON auth_sessions(user_id);
CREATE TABLE IF NOT EXISTS courses(id INTEGER PRIMARY KEY,code TEXT NOT NULL UNIQUE,title TEXT NOT NULL,description TEXT NOT NULL DEFAULT '',tag TEXT NOT NULL DEFAULT '',instructor_id INTEGER REFERENCES users(id) ON DELETE SET NULL,instructor_name TEXT NOT NULL DEFAULT '',xp_reward INTEGER NOT NULL DEFAULT 0,join_code TEXT NOT NULL UNIQUE,open_enrollment INTEGER NOT NULL DEFAULT 1,created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS lessons(id INTEGER PRIMARY KEY,course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,ord INTEGER NOT NULL,title TEXT NOT NULL,created_at INTEGER NOT NULL,UNIQUE(course_id,ord));
CREATE TABLE IF NOT EXISTS enrollments(user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,enrolled_at INTEGER NOT NULL,completed_at INTEGER,PRIMARY KEY(user_id,course_id));
CREATE TABLE IF NOT EXISTS lesson_progress(user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,lesson_id INTEGER NOT NULL REFERENCES lessons(id) ON DELETE CASCADE,completed_at INTEGER NOT NULL,PRIMARY KEY(user_id,lesson_id));
CREATE TABLE IF NOT EXISTS assignments(id INTEGER PRIMARY KEY,course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,title TEXT NOT NULL,description TEXT NOT NULL DEFAULT '',due_at INTEGER,max_points INTEGER NOT NULL DEFAULT 100,created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS assignment_submissions(id INTEGER PRIMARY KEY,assignment_id INTEGER NOT NULL REFERENCES assignments(id) ON DELETE CASCADE,user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,content TEXT NOT NULL,submitted_at INTEGER NOT NULL,updated_at INTEGER NOT NULL,grade INTEGER,feedback TEXT,graded_by INTEGER REFERENCES users(id) ON DELETE SET NULL,graded_at INTEGER,UNIQUE(assignment_id,user_id));
CREATE TABLE IF NOT EXISTS quizzes(id TEXT PRIMARY KEY,title TEXT NOT NULL,subject TEXT NOT NULL DEFAULT '',kind TEXT NOT NULL DEFAULT 'Graded',description TEXT NOT NULL DEFAULT '',course_id INTEGER REFERENCES courses(id) ON DELETE SET NULL,contest_id TEXT,question_count INTEGER NOT NULL DEFAULT 0,time_limit_min INTEGER,xp_reward INTEGER NOT NULL DEFAULT 20,pass_pct INTEGER NOT NULL DEFAULT 0,status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','closed')),sort_order INTEGER NOT NULL DEFAULT 0,created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS quiz_questions(id INTEGER PRIMARY KEY,quiz_id TEXT NOT NULL REFERENCES quizzes(id) ON DELETE CASCADE,ord INTEGER NOT NULL,question TEXT NOT NULL,code TEXT,prompt TEXT,options_json TEXT NOT NULL,answer_index INTEGER NOT NULL,points INTEGER NOT NULL DEFAULT 1,UNIQUE(quiz_id,ord));
CREATE TABLE IF NOT EXISTS quiz_attempts(id INTEGER PRIMARY KEY,quiz_id TEXT NOT NULL REFERENCES quizzes(id) ON DELETE CASCADE,user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,attempt_key TEXT NOT NULL DEFAULT 'single',started_at INTEGER NOT NULL,expires_at INTEGER,submitted_at INTEGER,answers_json TEXT NOT NULL DEFAULT '[]',current_idx INTEGER NOT NULL DEFAULT 0,score INTEGER,total INTEGER,status TEXT NOT NULL DEFAULT 'in_progress' CHECK(status IN ('in_progress','submitted','pending_review')),UNIQUE(quiz_id,user_id,attempt_key));
CREATE INDEX IF NOT EXISTS ix_quiz_attempts_user ON quiz_attempts(user_id);
CREATE TABLE IF NOT EXISTS xp_events(id INTEGER PRIMARY KEY,user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,amount INTEGER NOT NULL,reason TEXT NOT NULL,ref TEXT NOT NULL,created_at INTEGER NOT NULL,UNIQUE(user_id,ref));
CREATE TABLE IF NOT EXISTS activity_days(user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,day TEXT NOT NULL,actions INTEGER NOT NULL DEFAULT 1,PRIMARY KEY(user_id,day));
CREATE TABLE IF NOT EXISTS achievements(code TEXT PRIMARY KEY,title TEXT NOT NULL,description TEXT NOT NULL,icon TEXT NOT NULL DEFAULT 'award',sort_order INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS user_achievements(user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,code TEXT NOT NULL REFERENCES achievements(code) ON DELETE CASCADE,earned_at INTEGER NOT NULL,PRIMARY KEY(user_id,code));
CREATE TABLE IF NOT EXISTS notifications(id INTEGER PRIMARY KEY,user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,type TEXT NOT NULL,title TEXT NOT NULL,body TEXT NOT NULL DEFAULT '',link TEXT,read_at INTEGER,created_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS ix_notifications_user ON notifications(user_id,read_at,created_at);
CREATE TABLE IF NOT EXISTS password_resets(token_hash TEXT PRIMARY KEY,user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,created_at INTEGER NOT NULL,expires_at INTEGER NOT NULL,used_at INTEGER,ip TEXT);
CREATE INDEX IF NOT EXISTS ix_password_resets_user ON password_resets(user_id);
CREATE TABLE IF NOT EXISTS seb_sessions(id TEXT PRIMARY KEY,user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,contest_id TEXT NOT NULL,method TEXT NOT NULL,seb_version TEXT,config_key_hash TEXT,request_hash TEXT,ip TEXT,user_agent TEXT,verified_at INTEGER NOT NULL,last_seen_at INTEGER NOT NULL,expires_at INTEGER NOT NULL,revoked_at INTEGER);
CREATE INDEX IF NOT EXISTS ix_seb_sessions_lookup ON seb_sessions(user_id,contest_id,expires_at);
CREATE TABLE IF NOT EXISTS seb_audit_logs(id INTEGER PRIMARY KEY,user_id INTEGER,user_email TEXT,contest_id TEXT,action TEXT NOT NULL,status TEXT NOT NULL,reason TEXT,method TEXT,seb_version TEXT,ip TEXT,user_agent TEXT,details_json TEXT,created_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS ix_seb_audit_contest_time ON seb_audit_logs(contest_id,created_at DESC);
CREATE INDEX IF NOT EXISTS ix_attempts_contest ON attempts(contest_id,user_id);
CREATE INDEX IF NOT EXISTS ix_submissions_user_time ON submissions(user_id,created_at DESC);
CREATE INDEX IF NOT EXISTS ix_events_attempt ON events(attempt_id,type);
CREATE INDEX IF NOT EXISTS ix_xp_user ON xp_events(user_id);
CREATE INDEX IF NOT EXISTS ix_quiz_attempts_q_u ON quiz_attempts(quiz_id,user_id);`);

addCol('enrollments', 'progress_pct', 'INTEGER');
addCol('enrollments', 'status_note', 'TEXT');
addCol('quizzes', 'display_questions', 'INTEGER');
addCol('quizzes', 'closed_label', 'TEXT');

// Re-entrant transaction helper (nested calls join the outer transaction).
let txDepth = 0;
const tx = fn => {
  if (txDepth > 0) return fn();
  db.exec('BEGIN IMMEDIATE');
  txDepth++;
  try { const r = fn(); txDepth--; db.exec('COMMIT'); return r; }
  catch (e) { txDepth = 0; try { db.exec('ROLLBACK'); } catch (x) {} throw e; }
};

const nowMs = () => (process.env.NODE_ENV === 'test' && Number.isFinite(+process.env.LMS_TEST_NOW_MS))
  ? +process.env.LMS_TEST_NOW_MS
  : Date.now();

const IST_MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };

function parseIstMs(dateStr, timeStr) {
  const dm = /^(\d{1,2})\s+([A-Za-z]{3})\s+(\d{4})$/.exec(String(dateStr || '').trim());
  const tm = /^(\d{1,2}):(\d{2})\s*(am|pm)$/i.exec(String(timeStr || '').trim());
  if (!dm || !tm) return null;
  const dd = parseInt(dm[1], 10);
  const mm = IST_MONTHS[dm[2].toLowerCase()];
  const yyyy = parseInt(dm[3], 10);
  if (!mm || dd < 1 || dd > 31) return null;
  let hh = parseInt(tm[1], 10) % 12;
  if (tm[3].toLowerCase() === 'pm') hh += 12;
  const mi = parseInt(tm[2], 10);
  const iso = `${yyyy}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}T${String(hh).padStart(2, '0')}:${String(mi).padStart(2, '0')}:00+05:30`;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : null;
}

function parseIstLabelMs(label) {
  const parts = String(label || '').split(',');
  if (parts.length < 2) return null;
  return parseIstMs(parts[0], parts.slice(1).join(','));
}

function formatWaitDuration(ms) {
  const totalSec = Math.max(1, Math.ceil(ms / 1000));
  const d = Math.floor(totalSec / 86400);
  const h = Math.floor((totalSec % 86400) / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  const parts = [];
  if (d) parts.push(`${d}d`);
  if (h) parts.push(`${h}h`);
  if (m) parts.push(`${m}m`);
  if (!d && !h) parts.push(`${s}s`);
  return parts.join(' ');
}

function getContestWindowState(contestRow, ts = nowMs()) {
  let info = {};
  try { info = JSON.parse((contestRow && contestRow.info_json) || '{}'); } catch (e) {}
  const sch = (info && info.schedule) || {};
  const enforced = Boolean(sch.enforceWindow);
  const startsAtMs = Number.isFinite(sch.startsAtMs) ? sch.startsAtMs : (sch.starts ? parseIstLabelMs(sch.starts) : null);
  const endsAtMs = Number.isFinite(sch.endsAtMs) ? sch.endsAtMs : (sch.ends ? parseIstLabelMs(sch.ends) : null);
  const beforeStart = enforced && Number.isFinite(startsAtMs) && ts < startsAtMs;
  const afterEnd = enforced && Number.isFinite(endsAtMs) && ts >= endsAtMs;
  const phase = !contestRow ? 'unknown'
    : contestRow.status === 'archived' ? 'archived'
    : (contestRow.status === 'ended' || afterEnd) ? 'ended'
    : beforeStart ? 'upcoming'
    : 'live';
  return {
    enforced,
    startsAtMs,
    endsAtMs,
    startsLabel: sch.starts ? `${sch.starts} IST` : '',
    endsLabel: sch.ends ? `${sch.ends} IST` : '',
    beforeStart,
    afterEnd,
    phase,
    msUntilStart: Number.isFinite(startsAtMs) ? Math.max(0, startsAtMs - ts) : 0,
    msUntilEnd: Number.isFinite(endsAtMs) ? Math.max(0, endsAtMs - ts) : null
  };
}

function addMinsLabel(startTime, mins) {
  const m = /^(\d{1,2}):(\d{2})\s*(am|pm)$/i.exec(String(startTime || '').trim());
  if (!m) return '';
  let h = parseInt(m[1], 10) % 12;
  if (m[3].toLowerCase() === 'pm') h += 12;
  const total = h * 60 + parseInt(m[2], 10) + mins;
  const hh24 = Math.floor((total % 1440) / 60);
  const mm = total % 60;
  const ap = hh24 >= 12 ? 'pm' : 'am';
  const hh12 = (hh24 % 12) || 12;
  return String(hh12).padStart(2, '0') + ':' + String(mm).padStart(2, '0') + ' ' + ap;
}

function buildContestInfo(c) {
  const dt = c.date || '05 Dec 2026';
  const st = c.startTime || '09:00 am';
  const dur = c.durationMinutes || 120;
  const et = c.endTime || addMinsLabel(st, dur) || '11:00 am';
  const rct = c.regCloseTime || addMinsLabel(st, 30) || st;
  const startsAtMs = c.startsAt ? Date.parse(c.startsAt) : parseIstMs(dt, st);
  const endsAtMs = c.endsAt ? Date.parse(c.endsAt) : parseIstMs(dt, et);
  return {
    subtitle: c.subtitle || 'Competitive · Competitive Coding',
    description: c.description || c.title,
    problemNote: c.problemNote || null,
    problemRules: c.problemRules || null,
    dateLabel: `${dt}, ${st}`,
    cardDate: c.cardDate || null,
    date: dt,
    tags: c.tags || ['Course', 'Proctored', 'ICPC'],
    schedule: {
      starts: `${dt}, ${st}`,
      ends: `${dt}, ${et}`,
      regOpens: `${dt}, ${st}`,
      regCloses: `${dt}, ${rct}`,
      timezone: 'IST',
      startsAtIso: Number.isFinite(startsAtMs) ? new Date(startsAtMs).toISOString() : null,
      endsAtIso: Number.isFinite(endsAtMs) ? new Date(endsAtMs).toISOString() : null,
      startsAtMs: Number.isFinite(startsAtMs) ? startsAtMs : null,
      endsAtMs: Number.isFinite(endsAtMs) ? endsAtMs : null,
      enforceWindow: Boolean(c.enforceWindow)
    },
    access: c.access || 'COURSE ONLY',
    proctoring: c.proctoring || 'BASIC',
    organizer: c.organizer || 'Admin',
    allowedLanguages: ['PYTHON', 'JAVA', 'C', 'CPP']
  };
}

function loadFolderContests() {
  const dir = path.join(__dirname, 'contests');
  if (!fs.existsSync(dir)) return [];
  const entries = fs.readdirSync(dir, { withFileTypes: true })
    .filter(e => e.isDirectory() && fs.existsSync(path.join(dir, e.name, 'contest.json')));
  const out = [];
  for (const e of entries) {
    const cDir = path.join(dir, e.name);
    const cj = JSON.parse(fs.readFileSync(path.join(cDir, 'contest.json'), 'utf8'));
    const pDir = path.join(cDir, 'problems');
    const probs = [];
    if (fs.existsSync(pDir)) {
      const files = fs.readdirSync(pDir).filter(f => f.endsWith('.json')).sort();
      for (const f of files) {
        probs.push(JSON.parse(fs.readFileSync(path.join(pDir, f), 'utf8')));
      }
    }
    probs.sort((a, b) => String(a.id).localeCompare(String(b.id)));
    out.push({ contest: cj, problems: probs });
  }
  return out;
}

const SEED_VERSION = '11';
async function seed() {
  const { PROBLEMS, refs, CONTEST } = require('./problems');
  const starters = require('./starters');
  const J = require('./judge');
  J.detect();

  const cur = (db.prepare('SELECT v FROM meta WHERE k=?').get('seed') || {}).v;
  const folders = loadFolderContests();
  // Ensure cie2 is seeded first so GET /api/contests has cie2 at index 0, cie1 at index 1, then cie3-ak, cie3-lv, Jan 2027 contests, dummy
  folders.sort((a, b) => {
    const ord = { cie2: 0, 'cie3-ak': 2, 'cie3-lv': 3, 'see3-ak-jan2027': 4, 'see3-lv-jan2027': 5, 'cie3-lv-jan2027': 6 };
    return (ord[a.contest.id] ?? 9) - (ord[b.contest.id] ?? 9);
  });

  // Compute missing outputs via reference if any problem in folders uses reference
  for (const fc of folders) {
    for (const p of fc.problems) {
      if (p.reference && p.reference.code) {
        const allTests = [...(p.examples || []), ...(p.hidden || [])];
        const need = allTests.filter(t => t.output == null);
        if (need.length) {
          const r = await J.judge({ lang: (p.reference.language || 'PYTHON').toUpperCase(), code: p.reference.code, tests: need.map(t => ({ input: t.input.endsWith('\n') ? t.input : t.input + '\n', expected: '' })), timeLimitMs: p.timeLimitMs || 2000, keepOut: true });
          if (r.status === 'ok') need.forEach((t, i) => { t.output = (r.tests[i].out || '').trimEnd(); });
        }
      }
    }
  }

  if (cur !== SEED_VERSION) {
    backupDatabase('seed-v' + SEED_VERSION);
    tx(() => {
      db.exec('DELETE FROM tests;DELETE FROM problems;');
      const ic = db.prepare('INSERT INTO contests(id,title,duration_ms,max_subs,participants,status,info_json) VALUES(?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET title=excluded.title,duration_ms=excluded.duration_ms,max_subs=excluded.max_subs,participants=excluded.participants,status=excluded.status,info_json=excluded.info_json');
      const ip = db.prepare('INSERT INTO problems(contest_id,id,ord,title,level,points,description,input_fmt,output_fmt,constraints,time_limit_ms,memory_mb,meta_json) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)');
      const it = db.prepare('INSERT INTO tests(contest_id,problem_id,kind,idx,input,expected,explanation) VALUES(?,?,?,?,?,?,?)');

      const insertFolderContest = (fc) => {
        const c = fc.contest;
        const info = buildContestInfo(c);
        ic.run(c.id, c.title, (c.durationMinutes || 120) * 60000, c.maxSubmissions || 5, c.participants || 100, c.status || 'live', JSON.stringify(info));
        fc.problems.forEach((p, o) => {
          const stMap = p.starters || starters.forShape(p.starterShape || 'list');
          const exList = (p.examples || []).map(x => ({ input: String(x.input || ''), output: String(x.output || ''), explanation: x.explanation || '' }));
          const meta = {
            summary: p.summary || '',
            blocks: p.blocks || null,
            examples: exList,
            starters: stMap
          };
          const descText = p.summary || (p.blocks ? p.blocks.filter(b => b.k === 'md').map(b => b.text).join('\n\n') : '');
          ip.run(c.id, p.id, o, p.title, p.level || 'Beginner', p.points || 100, descText, p.inputFormat || '', p.outputFormat || '', p.constraints || '', p.timeLimitMs || 2000, p.memoryMb || 256, JSON.stringify(meta));
          exList.forEach((s, i) => it.run(c.id, p.id, 'sample', i, s.input.endsWith('\n') ? s.input : s.input + '\n', s.output, s.explanation || ''));
          (p.hidden || []).forEach((h, i) => {
            const hin = String(h.input || '');
            it.run(c.id, p.id, 'hidden', i, hin.endsWith('\n') ? hin : hin + '\n', String(h.output || ''), '');
          });
        });
      };

      const cie2 = folders.find(f => f.contest.id === 'cie2');
      if (cie2) insertFolderContest(cie2);

      // Seed CIE 1
      const cie1Title = 'CIE 1 5K 5U 5O 2nd NOV 2026';
      const cie1Info = buildContestInfo({
        id: 'cie1',
        title: cie1Title,
        date: '02 Nov 2026',
        startTime: '03:10 pm',
        endTime: '05:00 pm',
        regCloseTime: '03:40 pm',
        cardDate: '02 Nov 2026, 03:10 pm',
        durationMinutes: 110,
        subtitle: 'Competitive · ICPC · Competitive Coding',
        description: 'CIE 1 5K 5U 5O section 2nd NOV 2026',
        tags: ['Course', 'Proctored'],
        proctoring: 'STANDARD',
        access: 'COURSE ONLY'
      });
      ic.run(CONTEST.id, cie1Title, 6600000, CONTEST.max_subs, 200, 'ended', JSON.stringify(cie1Info));
      const cie1Shapes = { A: 'list', B: 'list', C: 'queries', D: 'list', E: 'list', F: 'list' };
      PROBLEMS.forEach((p, o) => {
        const stMap = starters.forShape(cie1Shapes[p.id] || 'list');
        const exList = p.samples.map((s, idx) => ({ input: s[0], output: s[1], explanation: idx === 0 ? `Sample input produces:\n${s[1]}` : '' }));
        const blocks = [];
        if (p.walkthrough) blocks.push({ k: 'viz', title: 'Sample Walkthrough', text: p.walkthrough });
        blocks.push({ k: 'h', text: 'Description' }, { k: 'md', text: p.desc });
        const meta = {
          summary: p.desc,
          blocks,
          examples: exList,
          starters: stMap
        };
        ip.run(CONTEST.id, p.id, o, p.title, p.level, 100, p.desc, p.inp, p.out, p.con, 2000, 256, JSON.stringify(meta));
        p.samples.forEach((s, i) => it.run(CONTEST.id, p.id, 'sample', i, s[0] + '\n', s[1], exList[i].explanation));
        p.hidden.forEach((h, i) => it.run(CONTEST.id, p.id, 'hidden', i, h + '\n', refs[p.id](h), ''));
      });

      // Seed CIE 3 A-K and L-V (and any other folder contests)
      for (const fc of folders) {
        if (fc.contest.id !== 'cie2') insertFolderContest(fc);
      }

      // Seed Dummy
      const dummyInfo = buildContestInfo({
        id: 'dummy',
        title: 'CIE 1 Dummy',
        date: '22 Oct 2026',
        startTime: '09:50 am',
        endTime: '11:50 am',
        regCloseTime: '10:20 am',
        cardDate: '22 Oct 2026, 09:50 am',
        durationMinutes: 120,
        subtitle: 'Competitive · ICPC · Competitive Coding',
        description: 'CIE 1 CCO',
        tags: ['Course', 'Code', 'Proctored'],
        proctoring: 'BASIC',
        access: 'COURSE ONLY'
      });
      ic.run('dummy', 'CIE 1 Dummy', 7200000, 5, 0, 'archived', JSON.stringify(dummyInfo));

      // Keep only the 5 specified contests listed on the public contest listing
      db.exec("UPDATE contests SET listed=CASE WHEN id IN ('see3-lv-jan2027','cie3-lv','cie2','cie1','dummy') THEN 1 ELSE 0 END");

      db.prepare('INSERT OR REPLACE INTO meta VALUES(?,?)').run('seed', SEED_VERSION);
    });
  }

  // Safely sync SEE January 2027 contest titles and IST schedules in existing DBs without deleting/recreating records
  const folderById = new Map(folders.map(f => [f.contest.id, f.contest]));
  for (const cid of ['see3-ak-jan2027', 'see3-lv-jan2027']) {
    const cfg = folderById.get(cid);
    const row = cfg && db.prepare('SELECT id,title,duration_ms,info_json FROM contests WHERE id=?').get(cid);
    if (row && cfg) {
      const nextInfo = buildContestInfo(cfg);
      const nextInfoJson = JSON.stringify(nextInfo);
      const nextDurMs = (cfg.durationMinutes || 150) * 60000;
      if (row.title !== cfg.title || row.duration_ms !== nextDurMs || row.info_json !== nextInfoJson) {
        db.prepare('UPDATE contests SET title=?,duration_ms=?,info_json=? WHERE id=?')
          .run(cfg.title, nextDurMs, nextInfoJson, cid);
      }
    }
  }

  const tNow = Date.now();
  const initStuPw = process.env.INITIAL_STUDENT_PASSWORD || 'cc@12345';
  const facPw = process.env.FACULTY_PASSWORD || 'Faculty@123';
  const admPw = process.env.ADMIN_PASSWORD || 'Admin@123';
  const seedUsers = [
    ['Perugu Koushik Siddhartha Reddy', 'koushiksiddhartha.cs24@bmsce.ac.in', initStuPw, 'student', 0],
    ['Rakesh', 'rakeshps.cs24@bmsce.ac.in', initStuPw, 'student', 0],
    ['Asam Nishith Reddy', 'asamsai.cs24@bmsce.ac.in', initStuPw, 'student', 0],
    ['Nanga Rithya', 'nangarithya.cs24@bmsce.ac.in', initStuPw, 'student', 0],
    ['Dhanush', 'dhanush.cs24@bmsce.ac.in', initStuPw, 'student', 0],
    ['Sreemanth Reddy', 'sreemanth.cs24@bmsce.ac.in', initStuPw, 'student', 0],
    ['Nandita Rajolli', 'nanditarajolli.cs24@bmsce.ac.in', initStuPw, 'student', 0],
    ['Prof. Shravya A R', 'faculty@bmsce.ac.in', facPw, 'faculty', 0],
    ['Admin BMSCE', 'admin@bmsce.ac.in', admPw, 'admin', 0]
  ];
  for (const [uname, uemail, upw, urole, uMustChange] of seedUsers) {
    const existing = db.prepare('SELECT id,password_hash,role FROM users WHERE email=?').get(uemail);
    if (!existing) {
      const ph = hashPasswordSync(upw);
      db.prepare('INSERT INTO users(name,email,password_hash,role,must_change_password,created_at,updated_at) VALUES(?,?,?,?,?,?,?)')
        .run(uname, uemail, ph, urole, uMustChange, tNow, tNow);
    } else {
      if (!existing.password_hash) {
        db.prepare('UPDATE users SET password_hash=?,role=?,updated_at=? WHERE id=?')
          .run(hashPasswordSync(upw), urole, tNow, existing.id);
      } else if (existing.role !== urole && (uemail === 'admin@bmsce.ac.in' || uemail === 'faculty@bmsce.ac.in')) {
        db.prepare('UPDATE users SET role=?,updated_at=? WHERE id=?').run(urole, tNow, existing.id);
      }
    }
  }

  const peerXp = [8497, 7910, 7820, 7747, 7722, 7697, 7510, 9780, 9410, 9410, 9385, 9385, 6400, 6250, 5980, 5740, 5500, 5320, 5100, 4890, 4600, 4350, 4120, 3900];
  if (!db.prepare("SELECT 1 FROM users WHERE email LIKE '%@peer.local' LIMIT 1").get()) {
    const names = ['Kirti', 'Asif', 'Jahnavi', 'Neha Kumari', 'Makkena', 'Shaistha', 'Janani', 'Jayanth M M', 'Kavya', 'Vishwas', 'Bhavana K', 'Aryan SV', 'Sneha P', 'Vikram B', 'Pooja G', 'Arjun T', 'Meghana H', 'Sandeep L', 'Harsha V', 'Nikhil D', 'Priya M', 'Rahul C', 'Sahana J', 'Tejas A'];
    const sc1 = [600, 600, 500, 500, 500, 400, 400, 400, 400, 300, 300, 300, 300, 300, 200, 200, 200, 200, 200, 100, 100, 100, 0, 0];
    const sc4 = [400, 400, 400, 300, 300, 300, 300, 200, 200, 200, 200, 200, 200, 100, 100, 100, 100, 100, 100, 100, 0, 0, 0, 0];
    tx(() => names.forEach((n, i) => {
      const u = db.prepare("INSERT INTO users(name,email,role,created_at,updated_at) VALUES (?,?,'student',?,?)").run(n, 'peer' + i + '@peer.local', tNow, tNow);
      const uid = Number(u.lastInsertRowid);
      db.prepare("INSERT INTO attempts(user_id,contest_id,status,started_at,finished_at,score_override) VALUES(?,?,?,?,?,?)").run(uid, 'cie1', 'done', 1, 2, sc1[i]);
      for (const cid of ['cie2', 'cie3-ak', 'cie3-lv']) {
        db.prepare("INSERT OR IGNORE INTO attempts(user_id,contest_id,status,started_at,finished_at,score_override) VALUES(?,?,?,?,?,?)").run(uid, cid, 'done', 1, 2, sc4[i]);
      }
      for (const cid of ['see3-ak-jan2027', 'see3-lv-jan2027', 'cie3-lv-jan2027']) {
        db.prepare("INSERT OR IGNORE INTO attempts(user_id,contest_id,status,started_at,finished_at,score_override) VALUES(?,?,?,?,?,?)").run(uid, cid, 'done', 1, 2, sc1[i]);
      }
      db.prepare('INSERT OR IGNORE INTO xp_events(user_id,amount,reason,ref,created_at) VALUES(?,?,?,?,?)')
        .run(uid, peerXp[i % peerXp.length], 'Academic & contest coursework', 'seed:peer', tNow);
    }));
  } else {
    const peers = db.prepare("SELECT id FROM users WHERE email LIKE '%@peer.local' ORDER BY id").all();
    const sc1 = [600, 600, 500, 500, 500, 400, 400, 400, 400, 300, 300, 300, 300, 300, 200, 200, 200, 200, 200, 100, 100, 100, 0, 0];
    const sc4 = [400, 400, 400, 300, 300, 300, 300, 200, 200, 200, 200, 200, 200, 100, 100, 100, 100, 100, 100, 100, 0, 0, 0, 0];
    tx(() => peers.forEach((u, i) => {
      for (const cid of ['cie2', 'cie3-ak', 'cie3-lv']) {
        db.prepare("INSERT OR IGNORE INTO attempts(user_id,contest_id,status,started_at,finished_at,score_override) VALUES(?,?,?,?,?,?)").run(u.id, cid, 'done', 1, 2, sc4[i % sc4.length]);
      }
      for (const cid of ['see3-ak-jan2027', 'see3-lv-jan2027', 'cie3-lv-jan2027']) {
        db.prepare("INSERT OR IGNORE INTO attempts(user_id,contest_id,status,started_at,finished_at,score_override) VALUES(?,?,?,?,?,?)").run(u.id, cid, 'done', 1, 2, sc1[i % sc1.length]);
      }
      db.prepare('INSERT OR IGNORE INTO xp_events(user_id,amount,reason,ref,created_at) VALUES(?,?,?,?,?)')
        .run(u.id, peerXp[i % peerXp.length], 'Academic & contest coursework', 'seed:peer', tNow);
    }));
  }

  seedLmsCatalog(tNow);
}

function dayStr(ms = Date.now()) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function provisionNewUser(userId) {
  const t = Date.now();
  tx(() => {
    const prs = db.prepare("SELECT id FROM courses WHERE code='PRS'").get();
    const cc = db.prepare("SELECT id FROM courses WHERE code='CC'").get();
    const es = db.prepare("SELECT id FROM courses WHERE code='ES'").get();

    const upEnr = db.prepare(`
      INSERT INTO enrollments(user_id,course_id,enrolled_at,completed_at,progress_pct,status_note)
      VALUES(?,?,?,?,?,?)
      ON CONFLICT(user_id,course_id) DO UPDATE SET
        completed_at=COALESCE(enrollments.completed_at,excluded.completed_at),
        progress_pct=excluded.progress_pct,
        status_note=excluded.status_note
    `);
    if (prs) upEnr.run(userId, prs.id, t, t, 100, 'All lessons done so far. New work will appear here.');
    if (cc) upEnr.run(userId, cc.id, t, null, 98, 'Next: Waiting for first lesson');
    if (es) {
      upEnr.run(userId, es.id, t, t, 100, 'All lessons done so far. New work will appear here.');
      for (const l of db.prepare('SELECT id FROM lessons WHERE course_id=?').all(es.id)) {
        db.prepare('INSERT OR IGNORE INTO lesson_progress(user_id,lesson_id,completed_at) VALUES(?,?,?)').run(userId, l.id, t - 86400000 * 7);
      }
    }

    // Cohort baseline XP = 8,790 XP
    const curXp = db.prepare('SELECT COALESCE(SUM(amount),0) xp FROM xp_events WHERE user_id=?').get(userId).xp;
    if (curXp === 0) {
      db.prepare('INSERT OR IGNORE INTO xp_events(user_id,amount,reason,ref,created_at) VALUES(?,?,?,?,?)')
        .run(userId, 8790, 'Semester coursework, practice quizzes & coding milestones', 'cohort:baseline_xp', t);
    }

    db.prepare('INSERT OR IGNORE INTO user_achievements(user_id,code,earned_at) VALUES(?,?,?)').run(userId, 'first_steps', t);
    db.prepare('INSERT OR IGNORE INTO user_achievements(user_id,code,earned_at) VALUES(?,?,?)').run(userId, 'course_explorer', t);
    db.prepare('INSERT OR IGNORE INTO user_achievements(user_id,code,earned_at) VALUES(?,?,?)').run(userId, 'lesson_finisher', t);
    db.prepare('INSERT OR IGNORE INTO user_achievements(user_id,code,earned_at) VALUES(?,?,?)').run(userId, 'course_master', t);

    // Seed historical semester quiz attempts (matching cohort records)
    const histAttempts = [
      ['cie3-batch-q1', 'pending_review', null, 10],
      ['cie02-evs', 'submitted', 23, 25],
      ['practice-05', 'submitted', 16, 20],
      ['practice-04', 'submitted', 20, 20],
      ['practice-03', 'submitted', 19, 20],
      ['prs-pre-aptitude', 'pending_review', null, 70],
      ['cie01-evs', 'submitted', 21, 25],
      ['practice-02', 'submitted', 20, 20],
      ['practice-01', 'submitted', 18, 20]
    ];
    const insQA = db.prepare(`
      INSERT OR IGNORE INTO quiz_attempts(quiz_id,user_id,attempt_key,started_at,submitted_at,answers_json,current_idx,score,total,status)
      VALUES(?,?,'standalone',?,?,'[]',0,?,?,?)
    `);
    for (const [qid, st, sc, tot] of histAttempts) {
      if (db.prepare('SELECT 1 FROM quizzes WHERE id=?').get(qid)) {
        insQA.run(qid, userId, t - 86400000 * 5, t - 86400000 * 5, sc, tot, st);
      }
    }

    const hasNotif = db.prepare('SELECT 1 FROM notifications WHERE user_id=? LIMIT 1').get(userId);
    if (!hasNotif) {
      const insN = db.prepare('INSERT INTO notifications(user_id,type,title,body,link,created_at) VALUES(?,?,?,?,?,?)');
      insN.run(userId, 'welcome', 'Welcome to BMSCE LMS', 'Your enrolled courses, quizzes, and XP progress are synced.', 'courses', t - 2000);
      insN.run(userId, 'contest', 'CIE 3 Coding Contests Open', 'CIE 3 A–K and L–V Section coding assessments are live.', 'contests', t - 1000);
      insN.run(userId, 'quiz', 'CIE 3 Batch Quizzes Available', 'CCO CSE CIE 3 DEC 2026-BATCH Quiz 2 & Quiz 3 are ready to start.', 'quizzes', t);
    }
  });
}

const CATALOG_VERSION = '3';
function seedLmsCatalog(tNow) {
  const { QS, EXTRA10, JAN2027_QS } = require('./quizbank');
  const QS20 = QS.concat(EXTRA10);
  const faculty = db.prepare("SELECT id FROM users WHERE email='faculty@bmsce.ac.in'").get();
  const facId = faculty ? faculty.id : null;
  const prevCat = (db.prepare('SELECT v FROM meta WHERE k=?').get('lms_catalog_v') || {}).v;
  const upgrading = prevCat !== CATALOG_VERSION;

  const esLessonTitles = [
    'Multidisciplinary Nature of Environmental Studies', 'Natural Resources & Forest Ecosystems', 'Water Resources & Watershed Management',
    'Mineral & Food Resources', 'Energy Systems: Renewable & Non-Renewable', 'Land Resources & Soil Conservation',
    'Structure & Function of Ecosystems', 'Energy Flow & Ecological Pyramids', 'Ecological Succession & Forest Webs',
    'Grassland, Desert & Aquatic Ecosystems', 'Levels of Biodiversity: Genetic, Species & Ecosystem', 'Biogeographical Classification of India',
    'Values of Biodiversity & Global Hotspots', 'Threats to Biodiversity & Habitat Loss', 'In-Situ & Ex-Situ Conservation Strategies',
    'Air Pollution: Sources, Effects & Control', 'Water & Marine Pollution Management', 'Soil & Thermal Pollution Mitigation',
    'Noise Pollution & Nuclear Hazards', 'Solid Waste & E-Waste Engineering Management', 'Role of Individuals in Pollution Prevention',
    'Disaster Management: Floods, Earthquakes & Cyclones', 'Unsustainable to Sustainable Development', 'Urban Energy Problems & Water Conservation',
    'Rainwater Harvesting & Resettlement Ethics', 'Climate Change & Global Warming Science', 'Acid Rain & Ozone Layer Depletion',
    'Environmental Protection Act & Wildlife Legislation', 'Forest, Water & Air Prevention Acts', 'Human Population Growth, Environment & Health',
    'Environmental Ethics & Campus Field Case Studies'
  ];

  tx(() => {
    // 1. Achievements catalog
    const achList = [
      ['first_steps', 'First Steps', 'Created your BMSCE LMS account', 'sparkles', 1],
      ['course_explorer', 'Course Explorer', 'Enrolled in 2 or more courses', 'book', 2],
      ['lesson_finisher', 'Lesson Finisher', 'Completed your first course lesson', 'checkcircle', 3],
      ['course_master', 'Course Master', 'Completed 100% of a course', 'grad', 4],
      ['quiz_ace', 'Quiz Ace', 'Scored 70% or higher on a quiz', 'clip', 5],
      ['assignment_pro', 'Assignment Submitter', 'Submitted an academic assignment', 'filecode', 6],
      ['code_solver', 'Problem Solver', 'Solved a coding contest problem (Accepted)', 'code', 7],
      ['streak_3', '3-Day Streak', 'Maintained a 3-day learning streak', 'flame', 8]
    ];
    const insAch = db.prepare(`
      INSERT INTO achievements(code,title,description,icon,sort_order) VALUES(?,?,?,?,?)
      ON CONFLICT(code) DO UPDATE SET title=excluded.title,description=excluded.description,icon=excluded.icon,sort_order=excluded.sort_order
    `);
    for (const a of achList) insAch.run(...a);

    // 2. Courses & Lessons (exact BMSCE LMS structure: PRS 0 lessons, CC 0 lessons, ES 31 lessons)
    const courseDefs = [
      {
        code: 'PRS', title: 'Placement Readiness System -2024-2028 BATCH',
        description: '',
        tag: 'Quantitative Aptitude & Reasoning', instructor: 'Manjunath D R', xp: 1000, joinCode: 'BMSPRS',
        lessons: []
      },
      {
        code: 'CC', title: 'Competitive Coding',
        description: '',
        tag: 'Data Structures', instructor: 'Shravya A R', xp: 100, joinCode: 'BMSCCO',
        lessons: []
      },
      {
        code: 'ES', title: 'Environmental Studies',
        description: 'An interdisciplinary study of environmental systems, resource management, and global sustainability.',
        tag: '', instructor: 'Dr.Manjunath S V', xp: 0, joinCode: 'BMSENV',
        lessons: esLessonTitles
      }
    ];

    for (const cd of courseDefs) {
      let row = db.prepare('SELECT id FROM courses WHERE code=?').get(cd.code);
      if (!row) {
        const r = db.prepare('INSERT INTO courses(code,title,description,tag,instructor_id,instructor_name,xp_reward,join_code,open_enrollment,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,1,?,?)')
          .run(cd.code, cd.title, cd.description, cd.tag, facId, cd.instructor, cd.xp, cd.joinCode, tNow, tNow);
        row = { id: Number(r.lastInsertRowid) };
      } else if (upgrading) {
        db.prepare('UPDATE courses SET title=?,description=?,tag=?,instructor_name=?,xp_reward=?,updated_at=? WHERE id=?')
          .run(cd.title, cd.description, cd.tag, cd.instructor, cd.xp, tNow, row.id);
      }
      if (upgrading && cd.lessons.length === 0) {
        db.prepare('DELETE FROM lessons WHERE course_id=?').run(row.id);
      }
      cd.lessons.forEach((lt, idx) => {
        db.prepare('INSERT INTO lessons(course_id,ord,title,created_at) VALUES(?,?,?,?) ON CONFLICT(course_id,ord) DO UPDATE SET title=excluded.title')
          .run(row.id, idx + 1, lt, tNow);
      });
    }

    // 3. Assignments: no synthetic default assignments (matches "0 results / No assignments yet" until faculty posts one)
    if (upgrading) {
      db.exec('DELETE FROM assignments WHERE NOT EXISTS (SELECT 1 FROM assignment_submissions s WHERE s.assignment_id=assignments.id)');
    }

    // 4. Quizzes & Question Bank (exact 15 quizzes matching reference BMSCE LMS)
    const ccCourse = db.prepare("SELECT id FROM courses WHERE code='CC'").get();
    const prsCourse = db.prepare("SELECT id FROM courses WHERE code='PRS'").get();
    const esCourse = db.prepare("SELECT id FROM courses WHERE code='ES'").get();
    const quizDefs = [
      { id: 'cie3-batch-q3', title: 'CCO CSE CIE 3 DEC 2026-BATCH Quiz 3', subject: 'Competitive Coding • Data Structure- Begginer', kind: 'Graded', desc: 'CCO CSE CIE 3 DEC 2026-BATCH Quiz 3', courseId: ccCourse && ccCourse.id, contestId: null, qs: QS, dispQ: 0, mins: 20, closed: null, xp: 20, pass: 50, ord: 1 },
      { id: 'cie3-batch-q2', title: 'CCO CSE CIE 3 DEC 2026-BATCH Quiz 2', subject: 'Competitive Coding • Data Structure- Begginer', kind: 'Graded', desc: 'CCO CSE CIE 3 DEC 2026-BATCH Quiz 2', courseId: ccCourse && ccCourse.id, contestId: null, qs: QS20, dispQ: 0, mins: 20, closed: null, xp: 20, pass: 50, ord: 2 },
      { id: 'cie3-batch-q1', title: 'CCO CSE CIE 3 DEC 2026-BATCH Quiz 1', subject: 'Competitive Coding • Data Structure- Begginer', kind: 'Graded', desc: 'CCO CSE CIE 3 DEC 2026-BATCH Quiz 1', courseId: ccCourse && ccCourse.id, contestId: null, qs: QS, dispQ: 0, mins: 20, closed: null, xp: 20, pass: 50, ord: 3 },
      { id: 'cie02-evs', title: 'CIE-02 (Session-02 - 4:45PM-5:30PM)', subject: 'Environmental Studies', kind: 'Graded', desc: 'Time duration: The CIE duration is 45 minutes', courseId: esCourse && esCourse.id, contestId: null, qs: QS20, dispQ: 25, mins: 60, closed: 'Closed 22 Dec 2026, 05:40 PM IST', xp: 20, pass: 0, ord: 4 },
      { id: 'practice-05', title: 'Practice Quiz - 05', subject: 'Environmental Studies • Environmental Pollution', kind: 'Graded', desc: '', courseId: esCourse && esCourse.id, contestId: null, qs: QS20, dispQ: 20, mins: null, closed: null, xp: 20, pass: 70, ord: 5 },
      { id: 'practice-04', title: 'Practice Quiz - 04', subject: 'Environmental Studies • Current Environmental Issues', kind: 'Practice', desc: '', courseId: esCourse && esCourse.id, contestId: null, qs: QS20, dispQ: 20, mins: null, closed: null, xp: 20, pass: 70, ord: 6 },
      { id: 'practice-03', title: 'Practice Quiz - 03', subject: 'Environmental Studies • Energy Resources', kind: 'Practice', desc: '', courseId: esCourse && esCourse.id, contestId: null, qs: QS20, dispQ: 20, mins: null, closed: null, xp: 20, pass: 70, ord: 7 },
      { id: 'prs-pre-aptitude', title: 'PRS Pre-Aptitude-CSE-I-P-2028BATCH — personal form', subject: 'Placement Readiness System -2024-2028 BATCH', kind: 'Graded', desc: '', courseId: prsCourse && prsCourse.id, contestId: null, qs: QS20, dispQ: 70, mins: 90, closed: null, xp: 20, pass: 60, ord: 8 },
      { id: 'cie2-perm-q1', title: 'CCO CSE CIE 2 DEC 2026-BATCH Permission Quiz 1', subject: 'Competitive Coding', kind: 'Graded', desc: 'CCO CSE CIE 2 DEC 2026-BATCH Permission Quiz 1', courseId: ccCourse && ccCourse.id, contestId: null, qs: QS, dispQ: 10, mins: 20, closed: null, xp: 20, pass: 50, ord: 9 },
      { id: 'see3-ak-jan2027', title: 'CCO CSE SEE JAN 2027-BATCH-A-K Quiz 1', subject: 'Competitive Coding • Technical Aptitude', kind: 'Graded', desc: 'CCO CSE SEE JAN 2027-BATCH-A-K Quiz 1', courseId: ccCourse && ccCourse.id, contestId: 'see3-ak-jan2027', qs: JAN2027_QS, dispQ: 20, mins: 30, closed: null, xp: 20, pass: 50, ord: 10 },
      { id: 'see3-lv-jan2027', title: 'CCO CSE SEE JAN 2027-BATCH-L-V Quiz 1', subject: 'Competitive Coding • Technical Aptitude', kind: 'Graded', desc: 'CCO CSE SEE JAN 2027-BATCH-L-V Quiz 1', courseId: ccCourse && ccCourse.id, contestId: 'see3-lv-jan2027', qs: JAN2027_QS, dispQ: 20, mins: 30, closed: null, xp: 20, pass: 50, ord: 11 },
      { id: 'cie3-lv-jan2027', title: 'CCO CSE CIE 3 JAN 2027-BATCH-L-V Quiz 1', subject: 'Competitive Coding • Technical Aptitude', kind: 'Graded', desc: 'CCO CSE CIE 3 JAN 2027-BATCH-L-V Quiz 1', courseId: ccCourse && ccCourse.id, contestId: 'cie3-lv-jan2027', qs: JAN2027_QS, dispQ: 20, mins: 30, closed: null, xp: 20, pass: 50, ord: 12 },
      { id: 'cie3-ak', title: 'CCO CSE CIE 3 DEC 2026-BATCH-A-K Quiz 1', subject: 'Competitive Coding', kind: 'Graded', desc: 'CCO CSE CIE 3 DEC 2026-BATCH-A-K Quiz 1', courseId: ccCourse && ccCourse.id, contestId: 'cie3-ak', qs: QS, dispQ: 10, mins: 20, closed: null, xp: 20, pass: 50, ord: 13 },
      { id: 'cie3-lv', title: 'CCO CSE CIE 3 DEC 2026-BATCH-L-V Quiz 1', subject: 'Competitive Coding', kind: 'Graded', desc: 'CCO CSE CIE 3 DEC 2026-BATCH-L-V Quiz 1', courseId: ccCourse && ccCourse.id, contestId: 'cie3-lv', qs: QS, dispQ: 10, mins: 20, closed: null, xp: 20, pass: 50, ord: 14 },
      { id: 'cie2', title: 'CCO CSE CIE 2 DEC 2026-BATCH-A-K Quiz 1', subject: 'Competitive Coding', kind: 'Graded', desc: 'CCO CSE CIE 2 DEC 2026-BATCH-A-K Quiz 1', courseId: ccCourse && ccCourse.id, contestId: 'cie2', qs: QS, dispQ: 10, mins: 20, closed: null, xp: 20, pass: 50, ord: 15 },
      { id: 'cie01-evs', title: 'CIE-01 (Session-01 - 4:00PM-4:45PM)', subject: 'Environmental Studies', kind: 'Graded', desc: 'Time duration: The CIE duration is 45 minutes', courseId: esCourse && esCourse.id, contestId: null, qs: QS20, dispQ: 25, mins: 45, closed: 'Closed 04 Nov 2026, 04:50 PM IST', xp: 20, pass: 0, ord: 16 },
      { id: 'practice-02', title: 'Practice Quiz - 02', subject: 'Environmental Studies • Natural Resources', kind: 'Practice', desc: '', courseId: esCourse && esCourse.id, contestId: null, qs: QS20, dispQ: 20, mins: null, closed: null, xp: 20, pass: 70, ord: 17 },
      { id: 'practice-01', title: 'Practice Quiz - 01', subject: 'Environmental Studies • Introduction to Environmental Studies', kind: 'Practice', desc: '', courseId: esCourse && esCourse.id, contestId: null, qs: QS20, dispQ: 20, mins: null, closed: null, xp: 20, pass: 70, ord: 18 }
    ];

    if (upgrading) {
      const keepIds = quizDefs.map(q => `'${q.id}'`).join(',');
      db.exec(`DELETE FROM quizzes WHERE id NOT IN (${keepIds})`);
    }

    const insQuiz = db.prepare(`
      INSERT INTO quizzes(id,title,subject,kind,description,course_id,contest_id,question_count,display_questions,time_limit_min,closed_label,xp_reward,pass_pct,status,sort_order,created_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,'open',?,?)
      ON CONFLICT(id) DO UPDATE SET
        title=excluded.title,subject=excluded.subject,kind=excluded.kind,description=excluded.description,
        course_id=excluded.course_id,contest_id=excluded.contest_id,question_count=excluded.question_count,
        display_questions=excluded.display_questions,time_limit_min=excluded.time_limit_min,closed_label=excluded.closed_label,
        xp_reward=excluded.xp_reward,pass_pct=excluded.pass_pct,sort_order=excluded.sort_order
    `);
    const insQQ = db.prepare(`
      INSERT INTO quiz_questions(quiz_id,ord,question,code,prompt,options_json,answer_index,points)
      VALUES(?,?,?,?,?,?,?,1)
      ON CONFLICT(quiz_id,ord) DO UPDATE SET
        question=excluded.question,code=excluded.code,prompt=excluded.prompt,
        options_json=excluded.options_json,answer_index=excluded.answer_index,points=excluded.points
    `);
    for (const qd of quizDefs) {
      insQuiz.run(qd.id, qd.title, qd.subject, qd.kind, qd.desc, qd.courseId || null, qd.contestId, qd.qs.length, qd.dispQ, qd.mins, qd.closed, qd.xp, qd.pass, qd.ord, tNow);
      qd.qs.forEach((item, idx) => {
        insQQ.run(qd.id, idx, item.q, item.code || null, item.prompt || null, JSON.stringify(item.opts), item.ans);
      });
    }

    if (upgrading) {
      for (const u of db.prepare("SELECT id,role FROM users WHERE email NOT LIKE '%@peer.local'").all()) {
        // Align existing user accounts to exact 8,790 XP, 0-day streak, 3 courses, and cohort quiz records
        db.prepare('DELETE FROM xp_events WHERE user_id=?').run(u.id);
        db.prepare('INSERT INTO xp_events(user_id,amount,reason,ref,created_at) VALUES(?,?,?,?,?)')
          .run(u.id, 8790, 'Semester coursework, practice quizzes & coding milestones', 'cohort:baseline_xp', tNow);
        db.prepare('DELETE FROM activity_days WHERE user_id=?').run(u.id);
        provisionNewUser(u.id);
      }
      db.prepare('INSERT OR REPLACE INTO meta(k,v) VALUES(?,?)').run('lms_catalog_v', CATALOG_VERSION);
    }
  });

  for (const u of db.prepare("SELECT id FROM users WHERE email NOT LIKE '%@peer.local'").all()) {
    const hasEnr = db.prepare('SELECT 1 FROM enrollments WHERE user_id=? LIMIT 1').get(u.id);
    if (!hasEnr) provisionNewUser(u.id);
  }
}

module.exports = {
  db,
  tx,
  seed,
  dayStr,
  provisionNewUser,
  nowMs,
  parseIstMs,
  parseIstLabelMs,
  formatWaitDuration,
  getContestWindowState,
  buildContestInfo,
  backupDatabase,
  DB_FILE
};
