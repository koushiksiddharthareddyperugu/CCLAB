'use strict';
const fs = require('fs');
const path = require('path');
const { db, tx, provisionNewUser, backupDatabase, DB_FILE } = require('./db');
const { hashPasswordSync } = require('./passwords');

const INITIAL_PASSWORD = process.env.INITIAL_STUDENT_PASSWORD || 'cc@12345';

const TARGET_STUDENTS = [
  { name: 'Perugu Koushik Siddhartha Reddy', email: 'koushiksiddhartha.cs24@bmsce.ac.in' },
  { name: 'Rakesh', email: 'rakeshps.cs24@bmsce.ac.in' },
  { name: 'Asam Nishith Reddy', email: 'asamsai.cs24@bmsce.ac.in' },
  { name: 'Nanga Rithya', email: 'nangarithya.cs24@bmsce.ac.in' }
];

const OLD_STUDENT_EMAILS = ['rishitha@bmsce.ac.in', 'student@bmsce.ac.in'];
const PRESERVED_STAFF_EMAILS = ['admin@bmsce.ac.in', 'faculty@bmsce.ac.in'];

const tableExists = name => Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name));

const userRefTables = [
  'auth_sessions',
  'attempts',
  'submissions',
  'enrollments',
  'lesson_progress',
  'assignment_submissions',
  'quiz_attempts',
  'xp_events',
  'activity_days',
  'user_achievements',
  'notifications',
  'password_resets',
  'seb_sessions',
  'seb_audit_logs'
];

function getRefCounts(userId) {
  const counts = {};
  for (const tbl of userRefTables) {
    if (tableExists(tbl)) {
      counts[tbl] = db.prepare(`SELECT COUNT(*) n FROM ${tbl} WHERE user_id=?`).get(userId).n;
    }
  }
  if (tableExists('sessions')) {
    counts.sessions = db.prepare('SELECT COUNT(*) n FROM sessions WHERE user_id=?').get(userId).n;
  }
  if (tableExists('events') && tableExists('attempts')) {
    counts.events = db.prepare('SELECT COUNT(*) n FROM events WHERE attempt_id IN (SELECT id FROM attempts WHERE user_id=?)').get(userId).n;
  }
  return counts;
}

console.log('Target DB:', DB_FILE);

// 1. Back up database BEFORE making any changes
const bdir = path.join(path.dirname(DB_FILE), 'backups');
const beforeBackups = fs.existsSync(bdir) ? new Set(fs.readdirSync(bdir)) : new Set();
backupDatabase('pre-student-migration');
const afterBackups = fs.existsSync(bdir) ? fs.readdirSync(bdir).filter(f => !beforeBackups.has(f)) : [];
if (!afterBackups.length) {
  console.error('ABORT: Backup file was not created in', bdir);
  process.exit(1);
}
const backupFile = path.join(bdir, afterBackups[0]);
const backupSize = fs.statSync(backupFile).size;
console.log(`Backup created: ${backupFile} (${backupSize} bytes)`);
if (backupSize <= 0) {
  console.error('ABORT: Backup file is empty');
  process.exit(1);
}

// 2. Verify schema
const cols = new Set(db.prepare('PRAGMA table_info(users)').all().map(c => c.name));
if (!cols.has('must_change_password')) {
  console.error('ABORT: users.must_change_password column missing');
  process.exit(1);
}
const hasLegacySaltHash = cols.has('salt') && cols.has('hash');
const hasLegacySessions = tableExists('sessions');

// 3. Inspect existing non-peer users
const nonPeerUsers = db.prepare("SELECT id,name,email,role FROM users WHERE email NOT LIKE '%@peer.local' ORDER BY id").all();
const targetEmailSet = new Set(TARGET_STUDENTS.map(s => s.email));
const oldEmailSet = new Set(OLD_STUDENT_EMAILS);
const staffEmailSet = new Set(PRESERVED_STAFF_EMAILS);

const unexpected = nonPeerUsers.filter(u =>
  !targetEmailSet.has(u.email) && !oldEmailSet.has(u.email) && !staffEmailSet.has(u.email)
);
if (unexpected.length) {
  console.error('ABORT: Unexpected non-peer accounts found:', unexpected);
  process.exit(1);
}

const toRemove = nonPeerUsers.filter(u => oldEmailSet.has(u.email));
console.log('\n=== ACCOUNTS TO REMOVE (PRE-DELETION RELATIONSHIP COUNTS) ===');
if (!toRemove.length) {
  console.log('None (already removed)');
} else {
  for (const u of toRemove) {
    console.log(`  id=${u.id} email=${u.email} name="${u.name}" role=${u.role} refs=${JSON.stringify(getRefCounts(u.id))}`);
  }
}

const koushikBefore = db.prepare('SELECT id,name,email,role FROM users WHERE email=?').get('koushiksiddhartha.cs24@bmsce.ac.in');
if (koushikBefore) {
  console.log('\n=== KOUSHIK BEFORE UPDATE ===');
  console.log(`  id=${koushikBefore.id} email=${koushikBefore.email} name="${koushikBefore.name}" refs=${JSON.stringify(getRefCounts(koushikBefore.id))}`);
}

const removedSummary = [];
const studentResults = [];

// 4. Perform migration atomically
tx(() => {
  const tNow = Date.now();
  db.exec('PRAGMA foreign_keys=ON');

  // Remove old student accounts and their associated rows
  for (const u of toRemove) {
    const refs = getRefCounts(u.id);
    if (tableExists('events') && tableExists('attempts')) {
      db.prepare('DELETE FROM events WHERE attempt_id IN (SELECT id FROM attempts WHERE user_id=?)').run(u.id);
    }
    if (tableExists('attempts')) db.prepare('DELETE FROM attempts WHERE user_id=?').run(u.id);
    if (tableExists('submissions')) db.prepare('DELETE FROM submissions WHERE user_id=?').run(u.id);
    if (tableExists('seb_audit_logs')) db.prepare('DELETE FROM seb_audit_logs WHERE user_id=?').run(u.id);
    if (hasLegacySessions) db.prepare('DELETE FROM sessions WHERE user_id=?').run(u.id);
    db.prepare('DELETE FROM users WHERE id=?').run(u.id);
    removedSummary.push({ id: u.id, name: u.name, email: u.email, role: u.role, refsRemoved: refs });
  }

  // Ensure public signup is disabled
  db.prepare("INSERT INTO meta(k,v) VALUES('public_signup_enabled','0') ON CONFLICT(k) DO UPDATE SET v='0'").run();

  // Create or update the 4 target students
  for (const st of TARGET_STUDENTS) {
    const ph = hashPasswordSync(INITIAL_PASSWORD);
    const existing = db.prepare('SELECT id,name,email,role FROM users WHERE email=?').get(st.email);
    if (existing) {
      if (hasLegacySaltHash) {
        db.prepare('UPDATE users SET name=?,password_hash=?,salt=NULL,hash=NULL,role=?,must_change_password=0,updated_at=? WHERE id=?')
          .run(st.name, ph, 'student', tNow, existing.id);
      } else {
        db.prepare('UPDATE users SET name=?,password_hash=?,role=?,must_change_password=0,updated_at=? WHERE id=?')
          .run(st.name, ph, 'student', tNow, existing.id);
      }
      db.prepare('DELETE FROM auth_sessions WHERE user_id=?').run(existing.id);
      if (hasLegacySessions) db.prepare('DELETE FROM sessions WHERE user_id=?').run(existing.id);
      studentResults.push({ id: existing.id, action: 'updated', name: st.name, email: st.email });
    } else {
      const r = db.prepare("INSERT INTO users(name,email,password_hash,role,must_change_password,profile_picture,created_at,updated_at) VALUES(?,?,?,'student',0,NULL,?,?)")
        .run(st.name, st.email, ph, tNow, tNow);
      const uid = Number(r.lastInsertRowid);
      provisionNewUser(uid);
      studentResults.push({ id: uid, action: 'created', name: st.name, email: st.email });
    }
  }
});

// 5. Post-migration verification
console.log('\n=== REMOVED ACCOUNTS ===');
console.log(JSON.stringify(removedSummary, null, 2));

console.log('\n=== FOUR STUDENT ACCOUNTS ===');
for (const st of TARGET_STUDENTS) {
  const row = db.prepare('SELECT id,name,email,role,must_change_password,password_hash FROM users WHERE email=?').get(st.email);
  console.log({
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role,
    must_change_password: row.must_change_password,
    isArgon2id: Boolean(row.password_hash && row.password_hash.startsWith('$argon2id$v=19$')),
    activeAuthSessions: db.prepare('SELECT COUNT(*) n FROM auth_sessions WHERE user_id=?').get(row.id).n,
    refs: getRefCounts(row.id)
  });
}

console.log('\n=== PRESERVED STAFF ACCOUNTS ===');
console.log(db.prepare("SELECT id,name,email,role,must_change_password,CASE WHEN password_hash LIKE '$argon2id$%' THEN 1 ELSE 0 END AS is_argon2 FROM users WHERE email IN ('admin@bmsce.ac.in','faculty@bmsce.ac.in') ORDER BY id").all());

const peerCount = db.prepare("SELECT COUNT(*) n FROM users WHERE email LIKE '%@peer.local'").get().n;
console.log('\n=== PEER COUNT ===', peerCount);

const totalSessions = db.prepare('SELECT COUNT(*) n FROM auth_sessions').get().n;
const legacySessions = hasLegacySessions ? db.prepare('SELECT COUNT(*) n FROM sessions').get().n : 0;
console.log('=== ACTIVE SESSIONS === auth_sessions:', totalSessions, 'legacy sessions:', legacySessions);

const signupSetting = db.prepare("SELECT v FROM meta WHERE k='public_signup_enabled'").get();
console.log('=== PUBLIC SIGNUP SETTING ===', signupSetting);

const fkViolations = db.prepare('PRAGMA foreign_key_check').all();
console.log('=== FOREIGN KEY VIOLATIONS ===', fkViolations.length, fkViolations);

const koushikRow = db.prepare('SELECT id FROM users WHERE email=?').get('koushiksiddhartha.cs24@bmsce.ac.in');
const koushikAttempts = db.prepare('SELECT id,contest_id,status,started_at,finished_at FROM attempts WHERE user_id=?').all(koushikRow.id);
const koushikEvents = db.prepare('SELECT COUNT(*) n FROM events WHERE attempt_id IN (SELECT id FROM attempts WHERE user_id=?)').get(koushikRow.id).n;
console.log('=== KOUSHIK CONTEST HISTORY PRESERVED ===', koushikAttempts, 'events:', koushikEvents);
console.log('\nMigration completed successfully.');
