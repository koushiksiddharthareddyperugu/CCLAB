'use strict';
/* BMSCE LMS backend — zero dependencies. Needs Node 22.13+ (built-in SQLite). Run: node server.js */
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const { db, tx, seed, provisionNewUser } = require('./db');
const { hashPassword, verifyPassword, needsRehash, passwordProblem, DUMMY_HASH } = require('./passwords');
const lms = require('./lms');
const mailer = require('./mailer');
const J = require('./judge');
const starters = require('./starters');

const ready = seed();
const HEALTH = J.detect();
const PORT = +process.env.PORT || 3000, ROOT = path.join(__dirname, '..'), now = () => Date.now();
const REQUIRE_SEB = process.env.REQUIRE_SEB === '1';
function isSebReq(req) {
  const ua = String(req.headers['user-agent'] || '');
  return /\bSEB\b/i.test(ua) || Boolean(req.headers['x-safeexambrowser-requesthash'] || req.headers['x-safeexambrowser-configkeyhash']);
}
function checkSeb(req) {
  if (REQUIRE_SEB && !isSebReq(req)) bad(403, 'Safe Exam Browser is required for this exam. Open it using the .seb config file.');
}
function sebPlist(startUrl) {
  const escXml = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>originatorVersion</key><string>SEB_3.7.0</string>
  <key>startURL</key><string>${escXml(startUrl)}</string>
  <key>browserViewMode</key><integer>1</integer>
  <key>mainBrowserWindowWidth</key><string>100%</string>
  <key>mainBrowserWindowHeight</key><string>100%</string>
  <key>enableBrowserWindowToolbar</key><false/>
  <key>hideBrowserWindowToolbar</key><true/>
  <key>showTaskBar</key><false/>
  <key>showReloadButton</key><true/>
  <key>allowQuit</key><true/>
  <key>ignoreExitKeys</key><false/>
  <key>allowDeveloperConsole</key><false/>
  <key>allowScreenCapture</key><false/>
  <key>enablePrivateClipboard</key><true/>
  <key>allowDictionaryLookup</key><false/>
  <key>allowSpellCheck</key><false/>
  <key>sendBrowserExamKey</key><true/>
  <key>examSessionClearCookiesOnStart</key><false/>
  <key>allowPreferencesWindow</key><false/>
</dict>
</plist>`;
}
const TRUST_PROXY = process.env.TRUST_PROXY === '1';
const CSP = "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'";
function secHeaders(req) {
  const h = {
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Content-Security-Policy': CSP
  };
  if (req && isHttps(req)) h['Strict-Transport-Security'] = 'max-age=31536000; includeSubDomains';
  return h;
}
function reqOrigin(req) {
  const envUrl = String(process.env.APP_ORIGIN || process.env.RENDER_EXTERNAL_URL || '').trim().replace(/\/+$/, '');
  if (envUrl) return envUrl;
  const host = String((TRUST_PROXY && req.headers['x-forwarded-host']) || req.headers.host || '').split(',')[0].trim();
  if (host && /^[a-zA-Z0-9.:-]+$/.test(host)) return `${isHttps(req) ? 'https' : 'http'}://${host}`;
  return `http://localhost:${PORT}`;
}

class HttpErr extends Error { constructor(c, m) { super(m); this.c = c; } }
const bad = (c, m) => { throw new HttpErr(c, m); };
const send = (res, code, obj, req) => {
  if (res.headersSent || res.writableEnded) return;
  const b = JSON.stringify(obj);
  res.writeHead(code, Object.assign({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }, secHeaders(req)));
  res.end(b);
};

const LABEL = { tab: 'Tab switch', blur: 'Window blur', paste: 'Paste attempt', fs: 'Fullscreen exit', rightclick: 'Right click', screenrec: 'Screen recording started', finish: 'Contest finished' };
const LANGS = starters.LANGS;

const readBody = req => new Promise((ok, no) => {
  let n = 0; const ch = [];
  req.on('data', d => { n += d.length; if (n > 300 * 1024) { no(new HttpErr(413, 'Request too large')); req.destroy(); return; } ch.push(d); });
  req.on('end', () => {
    if (!ch.length) return ok({});
    try { const b = JSON.parse(Buffer.concat(ch).toString('utf8')); ok(b && typeof b === 'object' ? b : {}); }
    catch (e) { no(new HttpErr(400, 'Invalid JSON')); }
  });
  req.on('error', () => no(new HttpErr(400, 'Bad request')));
});

const clientIp = req => TRUST_PROXY ? String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim() : req.socket.remoteAddress;
const isHttps = req => Boolean((req.socket && req.socket.encrypted) || (TRUST_PROXY && String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase() === 'https'));
function parseCookies(req) {
  const out = {}, raw = req.headers.cookie;
  if (!raw) return out;
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx > 0) {
      const k = part.slice(0, idx).trim(), v = part.slice(idx + 1).trim();
      try { out[k] = decodeURIComponent(v); } catch (e) { out[k] = v; }
    }
  }
  return out;
}
function appendCookie(res, val) {
  const prev = res.getHeader('Set-Cookie');
  if (!prev) res.setHeader('Set-Cookie', val);
  else if (Array.isArray(prev)) res.setHeader('Set-Cookie', [...prev, val]);
  else res.setHeader('Set-Cookie', [prev, val]);
}
const sessionCookie = (req, tok, maxAge) => `lms_session=${tok}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${isHttps(req) ? '; Secure' : ''}`;
const hashToken = tok => crypto.createHash('sha256').update(tok).digest('hex');
const tokenFromReq = req => {
  const m = /^Bearer ([a-f0-9]{64})$/.exec(req.headers.authorization || '');
  if (m) return m[1];
  const c = parseCookies(req).lms_session || '';
  return /^[a-f0-9]{64}$/.test(c) ? c : null;
};
const formatUser = u => ({
  id: u.id,
  name: u.name,
  email: u.email,
  role: u.role || 'student',
  profilePicture: u.profile_picture ?? u.profilePicture ?? null,
  avatarUrl: u.profile_picture ?? u.profilePicture ?? null,
  createdAt: u.created_at ?? u.createdAt ?? null,
  updatedAt: u.updated_at ?? u.updatedAt ?? null
});
const userFrom = req => {
  const tok = tokenFromReq(req);
  if (!tok) return null;
  const th = hashToken(tok), t = now();
  const row = db.prepare(`
    SELECT u.id,u.name,u.email,u.role,u.profile_picture,u.created_at,u.updated_at,s.last_seen_at
    FROM auth_sessions s
    JOIN users u ON u.id=s.user_id
    WHERE s.token_hash=? AND s.expires_at>?
  `).get(th, t);
  if (!row) return null;
  if (t - row.last_seen_at > 60000) {
    db.prepare('UPDATE auth_sessions SET last_seen_at=? WHERE token_hash=?').run(t, th);
  }
  return formatUser(row);
};
const requireRole = (c, ...roles) => {
  if (!c.u || !roles.includes(c.u.role)) bad(403, 'You do not have permission to perform this action');
};

const fails = new Map();
function pruneMap(map, windowMs, isArr = false) {
  if (map.size < 2000) return;
  const t = now();
  for (const [k, v] of map.entries()) {
    if (isArr) {
      const kept = v.filter(x => t - x < windowMs);
      if (!kept.length) map.delete(k);
      else map.set(k, kept);
    } else if (t - v.t >= windowMs) {
      map.delete(k);
    }
  }
  while (map.size > 10000) map.delete(map.keys().next().value);
}
function throttle(key) { const f = fails.get(key); if (f && f.n >= 8 && now() - f.t < 10 * 60e3) bad(429, 'Too many failed attempts. Try again in a few minutes.'); }
const failed = key => { pruneMap(fails, 10 * 60e3); const f = fails.get(key); fails.set(key, { n: (f && now() - f.t < 10 * 60e3 ? f.n : 0) + 1, t: now() }); };

/* ---- contest helpers ---- */
const parseInfo = raw => { try { return JSON.parse(raw || '{}'); } catch (e) { return {}; } };
const getContest = id => db.prepare('SELECT * FROM contests WHERE id=?').get(id) || bad(404, 'Contest not found');
const getAttempt = (uid, cid) => db.prepare('SELECT * FROM attempts WHERE user_id=? AND contest_id=?').get(uid, cid);
function sync(a, c) {
  if (a && a.status === 'live' && now() >= a.started_at + c.duration_ms) {
    db.prepare("UPDATE attempts SET status='done',finished_at=? WHERE id=?").run(a.started_at + c.duration_ms, a.id);
    a.status = 'done';
  }
  return a;
}
const scoreOf = (a, cid) => a.score_override != null ? a.score_override : 100 * db.prepare("SELECT COUNT(DISTINCT problem_id) n FROM submissions WHERE user_id=? AND contest_id=? AND verdict='Accepted'").get(a.user_id, cid).n;
const rankOf = (a, cid) => {
  const mine = scoreOf(a, cid);
  const row = db.prepare(`
    SELECT COUNT(*) n FROM (
      SELECT CASE
        WHEN a.score_override IS NOT NULL THEN a.score_override
        ELSE 100 * (SELECT COUNT(DISTINCT s.problem_id) FROM submissions s WHERE s.user_id=a.user_id AND s.contest_id=a.contest_id AND s.verdict='Accepted')
      END AS sc
      FROM attempts a
      WHERE a.contest_id=? AND a.user_id<>?
    ) WHERE sc > ?
  `).get(cid, a.user_id, mine);
  return 1 + (row ? row.n : 0);
};
function integrity(a) {
  const c = { tab: 0, blur: 0, paste: 0, fs: 0 };
  if (a) for (const r of db.prepare('SELECT type,COUNT(*) n FROM events WHERE attempt_id=? GROUP BY type').all(a.id)) if (r.type in c) c[r.type] = r.n;
  return { pct: Math.max(0, 100 - c.tab * 5 - c.blur * 2 - c.paste * 5 - c.fs * 5), counts: c };
}
function myStats(uid, cid) {
  const o = {};
  for (const r of db.prepare("SELECT problem_id,COUNT(*) n,MAX(passed) best,MAX(verdict='Accepted') ok,MAX(total) total FROM submissions WHERE user_id=? AND contest_id=? GROUP BY problem_id").all(uid, cid)) {
    o[r.problem_id] = { attempts: r.n, best: r.best, total: r.total, ok: !!r.ok };
  }
  for (const r of db.prepare('SELECT problem_id,verdict FROM submissions WHERE id IN(SELECT MAX(id) FROM submissions WHERE user_id=? AND contest_id=? GROUP BY problem_id)').all(uid, cid)) {
    if (o[r.problem_id]) o[r.problem_id].verdict = o[r.problem_id].ok ? 'Accepted' : r.verdict;
  }
  return o;
}

function detail(u, cid) {
  const c = getContest(cid), a = sync(getAttempt(u.id, cid), c), live = !!a && a.status === 'live', my = myStats(u.id, cid);
  const info = parseInfo(c.info_json);
  const probs = db.prepare('SELECT * FROM problems WHERE contest_id=? ORDER BY ord').all(cid).map(p => {
    const cnt = k => db.prepare('SELECT COUNT(*) n FROM tests WHERE contest_id=? AND problem_id=? AND kind=?').get(cid, p.id, k).n;
    const o = {
      id: p.id,
      title: p.title,
      level: p.level,
      points: p.points,
      timeLimitMs: p.time_limit_ms || 2000,
      memoryMb: p.memory_mb || 256,
      sampleCount: cnt('sample'),
      hiddenCount: cnt('hidden'),
      my: my[p.id] || null
    };
    if (live) {
      let meta = {};
      try { meta = JSON.parse(p.meta_json || '{}'); } catch (e) {}
      const sRows = db.prepare("SELECT input,expected,explanation FROM tests WHERE contest_id=? AND problem_id=? AND kind='sample' ORDER BY idx").all(cid, p.id);
      const examples = meta.examples || sRows.map(t => ({ input: t.input.replace(/\n+$/, ''), output: t.expected, explanation: t.explanation || '' }));
      Object.assign(o, {
        summary: meta.summary || p.description,
        description: p.description,
        blocks: meta.blocks || null,
        inputFormat: p.input_fmt,
        outputFormat: p.output_fmt,
        constraints: p.constraints,
        input: p.input_fmt,
        output: p.output_fmt,
        examples,
        samples: sRows.map(t => ({ in: t.input.replace(/\n+$/, ''), out: t.expected })),
        starters: meta.starters || starters.generic()
      });
    }
    return o;
  });
  return {
    contest: {
      id: c.id,
      title: c.title,
      durationMs: c.duration_ms,
      maxSubs: c.max_subs,
      participants: c.participants,
      status: c.status,
      info
    },
    attempt: a ? { status: a.status, startedAt: a.started_at, timeLeftMs: a.status === 'live' ? Math.max(0, a.started_at + c.duration_ms - now()) : 0, quizDone: lms.isContestQuizDone(u.id, cid, a.started_at) } : null,
    problems: probs,
    score: a ? scoreOf(a, cid) : 0,
    rank: a ? rankOf(a, cid) : null,
    integrity: integrity(a),
    events: a ? db.prepare('SELECT type,note,created_at FROM events WHERE attempt_id=? ORDER BY id DESC LIMIT 60').all(a.id).map(e => ({ type: e.type, label: LABEL[e.type] || e.type, note: e.note || '—', at: e.created_at })) : []
  };
}

function liveCtx(u, cid, pid, body) {
  const c = getContest(cid), a = sync(getAttempt(u.id, cid), c);
  if (!a) bad(403, 'Enter the arena first');
  if (a.status !== 'live') bad(403, 'This contest has ended — the arena is locked');
  const p = db.prepare('SELECT * FROM problems WHERE contest_id=? AND id=?').get(cid, pid) || bad(404, 'Problem not found');
  const lang = String(body.language || '').toUpperCase();
  if (!LANGS.includes(lang)) bad(400, 'Choose a language');
  if (typeof body.code !== 'string') bad(400, 'Missing code');
  return { c, a, p, lang, code: body.code };
}

const testsOf = (cid, pid, kind) => db.prepare('SELECT input,expected FROM tests WHERE contest_id=? AND problem_id=? AND kind=? ORDER BY idx').all(cid, pid, kind);
const overall = ts => ts.every(t => t.v === 'AC') ? 'Accepted' : ts.some(t => t.v === 'RE') ? 'Runtime Error' : ts.some(t => t.v === 'TLE') ? 'Time Limit Exceeded' : ts.some(t => t.v === 'OLE') ? 'Output Limit Exceeded' : 'Wrong Answer';
const buildDetails = (sm, tests) => sm.map((t, i) => {
  const r = tests[i] || {};
  return {
    input: t.input.replace(/\n+$/, ''),
    expected: t.expected,
    actual: r.out || '',
    ok: r.v === 'AC',
    msg: r.v === 'AC' ? '' : (r.msg || '')
  };
});

const inflight = new Set();
async function exclusive(uid, fn) {
  if (inflight.has(uid)) bad(429, 'Your previous run is still in progress — please wait.');
  inflight.add(uid);
  try { return await fn(); } finally { inflight.delete(uid); }
}

/* ---- routes ---- */
const routes = [];
const R = (m, p, h, auth = true) => {
  const keys = [];
  const re = new RegExp('^' + p.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '/?$');
  routes.push({ m, re, keys, h, auth });
};

R('GET', '/api/health', c => {
  try {
    db.prepare('SELECT 1 AS ok').get();
  } catch (e) {
    bad(503, 'Database unavailable');
  }
  return { ok: true, db: true, languages: HEALTH, node: process.version, sebRequired: REQUIRE_SEB, isSeb: isSebReq(c.req) };
}, false);

function createSession(user, req, res) {
  const t = crypto.randomBytes(32).toString('hex');
  const th = hashToken(t), ts = now(), exp = ts + 7 * 864e5;
  const ip = String(clientIp(req) || '').slice(0, 64);
  const ua = String(req.headers['user-agent'] || '').slice(0, 200);
  db.prepare('DELETE FROM auth_sessions WHERE expires_at<?').run(ts);
  db.prepare('INSERT INTO auth_sessions(token_hash,user_id,created_at,last_seen_at,expires_at,ip,user_agent) VALUES(?,?,?,?,?,?,?)')
    .run(th, user.id, ts, ts, exp, ip, ua);
  if (req && res) appendCookie(res, sessionCookie(req, t, 7 * 86400));
  return { token: t, user: formatUser(user) };
}

const regHits = new Map();
R('POST', '/api/auth/register', async c => {
  const ip = String(clientIp(c.req) || '');
  if (hitLimit(regHits, 'reg|' + ip, 50, 15 * 60e3)) bad(429, 'Too many accounts created from this IP. Try again later.');
  const b = c.body;
  const name = String(b.name || '').replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, 80);
  const email = String(b.email || '').trim().toLowerCase();
  const pw = typeof b.password === 'string' ? b.password : '';
  if (!name) bad(400, 'Enter your full name');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 120) bad(400, 'Enter a valid email address');
  const pwErr = passwordProblem(pw);
  if (pwErr) bad(400, pwErr);
  if (db.prepare('SELECT 1 FROM users WHERE email=?').get(email)) bad(409, 'An account with this email already exists');

  const ph = await hashPassword(pw), ts = now();
  let uid;
  try {
    const r = db.prepare("INSERT INTO users(name,email,password_hash,role,profile_picture,created_at,updated_at) VALUES(?,?,?,'student',NULL,?,?)")
      .run(name, email, ph, ts, ts);
    uid = Number(r.lastInsertRowid);
  } catch (e) {
    if (String(e.message || '').includes('UNIQUE')) bad(409, 'An account with this email already exists');
    throw e;
  }
  provisionNewUser(uid, false);
  const user = db.prepare('SELECT id,name,email,role,profile_picture,created_at,updated_at FROM users WHERE id=?').get(uid);
  try {
    mailer.sendWelcomeEmail({ name: user.name, email: user.email, loginUrl: `${reqOrigin(c.req)}/#login` });
  } catch (e) {}
  return createSession(user, c.req, c.res);
}, false);

R('POST', '/api/auth/login', async c => {
  const email = String(c.body.email || '').trim().toLowerCase();
  const pw = typeof c.body.password === 'string' ? c.body.password : '';
  if (!email || !pw) bad(400, 'Enter your email and password');
  const key = clientIp(c.req) + '|' + email;
  throttle(key);
  const u = db.prepare('SELECT id,name,email,password_hash,role,profile_picture,created_at,updated_at FROM users WHERE email=?').get(email);
  const ok = await verifyPassword(pw, u && u.password_hash ? u.password_hash : DUMMY_HASH);
  if (!u || !u.password_hash || !ok) {
    failed(key);
    bad(401, 'Incorrect email or password');
  }
  fails.delete(key);
  if (needsRehash(u.password_hash)) {
    const upgraded = await hashPassword(pw), ts = now();
    db.prepare('UPDATE users SET password_hash=?,updated_at=? WHERE id=?').run(upgraded, ts, u.id);
    u.updated_at = ts;
  }
  return createSession(u, c.req, c.res);
}, false);

R('POST', '/api/auth/logout', c => {
  const tok = tokenFromReq(c.req);
  if (tok) db.prepare('DELETE FROM auth_sessions WHERE token_hash=?').run(hashToken(tok));
  appendCookie(c.res, sessionCookie(c.req, '', 0));
  return { ok: true };
}, false);

R('GET', '/api/me', c => ({ user: c.u }));

const updateProfileHandler = c => {
  const b = c.body;
  const name = b.name !== undefined ? String(b.name).replace(/[\u0000-\u001F\u007F]/g, '').trim() : c.u.name;
  if (!name || name.length > 80) bad(400, 'Display name must be 1–80 characters');
  let pic = c.u.profilePicture;
  if (b.profilePicture !== undefined) {
    const raw = String(b.profilePicture || '').trim();
    if (!raw) pic = null;
    else if ((/^https?:\/\/\S+$/i.test(raw) || /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(raw)) && raw.length <= 8000) pic = raw;
    else bad(400, 'Profile picture must be a valid image URL');
  }
  const ts = now();
  db.prepare('UPDATE users SET name=?,profile_picture=?,updated_at=? WHERE id=?').run(name, pic, ts, c.u.id);
  const updated = db.prepare('SELECT id,name,email,role,profile_picture,created_at,updated_at FROM users WHERE id=?').get(c.u.id);
  return { user: formatUser(updated) };
};
R('PATCH', '/api/me', updateProfileHandler);
R('POST', '/api/me/profile', updateProfileHandler);

R('POST', '/api/auth/password', async c => {
  const curPw = typeof c.body.currentPassword === 'string' ? c.body.currentPassword : '';
  const newPw = typeof c.body.newPassword === 'string' ? c.body.newPassword : '';
  if (!curPw) bad(400, 'Enter your current password');
  const pwErr = passwordProblem(newPw);
  if (pwErr) bad(400, pwErr);
  const row = db.prepare('SELECT password_hash FROM users WHERE id=?').get(c.u.id);
  if (!row || !(await verifyPassword(curPw, row.password_hash))) bad(401, 'Current password is incorrect');
  const ph = await hashPassword(newPw), ts = now();
  db.prepare('UPDATE users SET password_hash=?,updated_at=? WHERE id=?').run(ph, ts, c.u.id);
  const tok = tokenFromReq(c.req);
  if (tok) db.prepare('DELETE FROM auth_sessions WHERE user_id=? AND token_hash<>?').run(c.u.id, hashToken(tok));
  return { ok: true };
});

/* ---- Password recovery (single-use, hashed, expiring reset tokens) ---- */
const RESET_TTL_MIN = 30;
const forgotHits = new Map();
function hitLimit(map, key, max, windowMs) {
  pruneMap(map, windowMs, true);
  const t = now(), h = (map.get(key) || []).filter(x => t - x < windowMs);
  h.push(t); map.set(key, h);
  return h.length > max;
}
const FORGOT_MSG = "If an account exists for that email, we've sent a link to reset your password. It expires in " + RESET_TTL_MIN + ' minutes.';
const findReset = token => {
  if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) return null;
  return db.prepare('SELECT r.token_hash,r.user_id FROM password_resets r JOIN users u ON u.id=r.user_id WHERE r.token_hash=? AND r.used_at IS NULL AND r.expires_at>?').get(hashToken(token), now()) || null;
};

R('POST', '/api/auth/forgot', c => {
  const email = String(c.body.email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 120) bad(400, 'Enter a valid email address');
  const ip = String(clientIp(c.req) || '');
  if (hitLimit(forgotHits, 'ip|' + ip, 8, 15 * 60e3)) bad(429, 'Too many reset requests. Please try again in a few minutes.');
  // Per-address limit is silent so the response never reveals whether the account exists.
  if (hitLimit(forgotHits, 'em|' + email, 3, 15 * 60e3)) return { ok: true, message: FORGOT_MSG };
  const u = db.prepare("SELECT id,name,email FROM users WHERE email=? AND email NOT LIKE '%@peer.local'").get(email);
  if (u) {
    const t = crypto.randomBytes(32).toString('hex'), ts = now();
    tx(() => {
      db.prepare('DELETE FROM password_resets WHERE expires_at<? OR used_at IS NOT NULL').run(ts);
      db.prepare('DELETE FROM password_resets WHERE user_id=?').run(u.id);
      db.prepare('INSERT INTO password_resets(token_hash,user_id,created_at,expires_at,ip) VALUES(?,?,?,?,?)')
        .run(hashToken(t), u.id, ts, ts + RESET_TTL_MIN * 60e3, ip.slice(0, 64));
    });
    try {
      mailer.sendPasswordReset({ name: u.name, email: u.email, link: `${reqOrigin(c.req)}/#reset?token=${t}`, expiresMinutes: RESET_TTL_MIN });
    } catch (e) {
      console.error('Password reset email could not be queued:', e.code || e.message);
    }
  }
  return { ok: true, message: FORGOT_MSG };
}, false);

R('POST', '/api/auth/reset/verify', c => {
  if (!findReset(c.body.token)) bad(400, 'This password reset link is invalid or has expired.');
  return { ok: true };
}, false);

R('POST', '/api/auth/reset', async c => {
  const pw = typeof c.body.password === 'string' ? c.body.password : '';
  const r = findReset(c.body.token);
  if (!r) bad(400, 'This password reset link is invalid or has expired.');
  const pwErr = passwordProblem(pw);
  if (pwErr) bad(400, pwErr);
  const ph = await hashPassword(pw), ts = now();
  const done = tx(() => {
    const claim = db.prepare('UPDATE password_resets SET used_at=? WHERE token_hash=? AND used_at IS NULL AND expires_at>?').run(ts, r.token_hash, ts);
    if (!claim.changes) return false;
    db.prepare('UPDATE users SET password_hash=?,updated_at=? WHERE id=?').run(ph, ts, r.user_id);
    db.prepare('DELETE FROM auth_sessions WHERE user_id=?').run(r.user_id);
    db.prepare('DELETE FROM password_resets WHERE user_id=? AND token_hash<>?').run(r.user_id, r.token_hash);
    return true;
  });
  if (!done) bad(400, 'This password reset link is invalid or has expired.');
  return { ok: true };
}, false);

/* ---- LMS data routes (courses, progress, assignments, quizzes, XP, streaks, achievements, notifications, RBAC) ---- */
R('GET', '/api/lms/overview', c => lms.getOverview(c.u));

R('GET', '/api/courses', c => ({ courses: lms.listCoursesForUser(c.u.id) }));

R('POST', '/api/courses', c => {
  requireRole(c, 'faculty', 'admin');
  const code = String(c.body.code || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
  const title = String(c.body.title || '').trim().slice(0, 120);
  const description = String(c.body.description || '').trim().slice(0, 600);
  const tag = String(c.body.tag || '').trim().slice(0, 80);
  const xpReward = Math.max(0, Math.min(5000, parseInt(c.body.xpReward, 10) || 200));
  const joinCode = String(c.body.joinCode || ('BMS' + code)).trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10);
  const lessonTitles = Array.isArray(c.body.lessons) ? c.body.lessons.map(x => String(x || '').trim()).filter(Boolean).slice(0, 40) : [];
  if (code.length < 2 || code.length > 12) bad(400, 'Course code must be 2–12 alphanumeric characters');
  if (!title) bad(400, 'Course title is required');
  if (joinCode.length < 4) bad(400, 'Join code must be at least 4 characters');
  if (db.prepare('SELECT 1 FROM courses WHERE code=? OR join_code=?').get(code, joinCode)) bad(409, 'A course with this code or join code already exists');

  const ts = now();
  let cid;
  tx(() => {
    const r = db.prepare('INSERT INTO courses(code,title,description,tag,instructor_id,instructor_name,xp_reward,join_code,open_enrollment,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,1,?,?)')
      .run(code, title, description, tag, c.u.id, c.u.name, xpReward, joinCode, ts, ts);
    cid = Number(r.lastInsertRowid);
    lessonTitles.forEach((lt, idx) => {
      db.prepare('INSERT INTO lessons(course_id,ord,title,created_at) VALUES(?,?,?,?)').run(cid, idx + 1, lt.slice(0, 140), ts);
    });
  });
  return { ok: true, courseId: cid, courses: lms.listCoursesForUser(c.u.id) };
});

R('POST', '/api/courses/join', c => {
  const raw = String(c.body.code || '').trim().toUpperCase();
  if (raw.length < 2) bad(400, 'Enter a valid class code');
  const course = db.prepare('SELECT * FROM courses WHERE UPPER(join_code)=? OR UPPER(code)=?').get(raw, raw);
  if (!course) bad(404, 'No course found with class code "' + raw + '"');
  const res = lms.enrollInCourse(c.u.id, course);
  return { ok: true, alreadyEnrolled: res.alreadyEnrolled, course: { id: course.id, code: course.code, title: course.title }, courses: lms.listCoursesForUser(c.u.id) };
});

R('POST', '/api/courses/:id/enroll', c => {
  const course = db.prepare('SELECT * FROM courses WHERE id=?').get(+c.p.id || 0);
  if (!course) bad(404, 'Course not found');
  const res = lms.enrollInCourse(c.u.id, course);
  return { ok: true, alreadyEnrolled: res.alreadyEnrolled, courses: lms.listCoursesForUser(c.u.id) };
});

R('POST', '/api/courses/:id/lessons/:lid/complete', c => {
  const done = c.body.done !== false;
  const r = lms.setLessonCompletion(c.u.id, +c.p.id || 0, +c.p.lid || 0, done);
  if (r.error) bad(r.code || 400, r.error);
  return r;
});

R('GET', '/api/assignments', c => ({ assignments: lms.listAssignmentsForUser(c.u) }));

R('POST', '/api/assignments', c => {
  requireRole(c, 'faculty', 'admin');
  const courseId = +c.body.courseId || 0;
  const course = db.prepare('SELECT * FROM courses WHERE id=?').get(courseId);
  if (!course) bad(404, 'Select a valid course');
  const title = String(c.body.title || '').trim().slice(0, 140);
  const description = String(c.body.description || '').trim().slice(0, 2000);
  const maxPoints = Math.max(10, Math.min(1000, parseInt(c.body.maxPoints, 10) || 100));
  const dueDays = parseInt(c.body.dueDays, 10);
  const dueAt = Number.isFinite(dueDays) && dueDays > 0 ? now() + dueDays * 86400000 : (c.body.dueAt ? +c.body.dueAt : null);
  if (!title) bad(400, 'Assignment title is required');

  const ts = now();
  let aid;
  tx(() => {
    const r = db.prepare('INSERT INTO assignments(course_id,title,description,due_at,max_points,created_by,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)')
      .run(courseId, title, description, dueAt, maxPoints, c.u.id, ts, ts);
    aid = Number(r.lastInsertRowid);
    for (const e of db.prepare('SELECT user_id FROM enrollments WHERE course_id=?').all(courseId)) {
      if (e.user_id !== c.u.id) lms.notify(e.user_id, 'assignment', `New Assignment: ${title}`, `${course.code} · Max ${maxPoints} pts`, 'assignments');
    }
  });
  return { ok: true, assignmentId: aid, assignments: lms.listAssignmentsForUser(c.u) };
});

R('POST', '/api/assignments/:id/submit', c => {
  const content = String(c.body.content || '').trim();
  if (content.length < 5) bad(400, 'Submission must be at least 5 characters');
  if (content.length > 20000) bad(400, 'Submission is too long (max 20,000 characters)');
  const r = lms.submitAssignment(c.u.id, +c.p.id || 0, content);
  if (r.error) bad(r.code || 400, r.error);
  return { ok: true, xpAwarded: r.xpAwarded, assignments: lms.listAssignmentsForUser(c.u) };
});

R('POST', '/api/assignments/:id/submissions/:sid/grade', c => {
  requireRole(c, 'faculty', 'admin');
  const grade = Number(c.body.grade);
  const feedback = String(c.body.feedback || '').trim().slice(0, 1000);
  const r = lms.gradeSubmission(c.u.id, +c.p.id || 0, +c.p.sid || 0, grade, feedback);
  if (r.error) bad(r.code || 400, r.error);
  return { ok: true, assignments: lms.listAssignmentsForUser(c.u) };
});

R('GET', '/api/quizzes', c => ({ quizzes: lms.listQuizzesForUser(c.u.id) }));

R('POST', '/api/quizzes/:id/start', c => {
  checkSeb(c.req);
  const r = lms.startOrResumeQuiz(c.u.id, c.p.id, c.body.attemptKey || 'standalone');
  if (r.error) bad(r.code || 400, r.error);
  return r;
});

R('POST', '/api/quizzes/:id/save', c => {
  const r = lms.saveQuizProgress(c.u.id, c.p.id, c.body.attemptKey || 'standalone', c.body.answers, c.body.currentIdx);
  if (r.error) bad(r.code || 400, r.error);
  return r;
});

R('POST', '/api/quizzes/:id/submit', c => {
  const r = lms.submitQuizAttempt(c.u.id, c.p.id, c.body.attemptKey || 'standalone', c.body.answers);
  if (r.error) bad(r.code || 400, r.error);
  return r;
});

R('GET', '/api/achievements', c => ({ achievements: lms.listAchievements(c.u.id) }));
R('GET', '/api/notifications', c => lms.listNotifications(c.u.id));
R('POST', '/api/notifications/read', c => lms.markNotificationsRead(c.u.id, c.body.id !== undefined ? c.body.id : null));
R('GET', '/api/leaderboard/xp', c => lms.getXpLeaderboard(c.u.id));

R('GET', '/api/admin/users', c => {
  requireRole(c, 'admin');
  const users = db.prepare("SELECT id,name,email,role,profile_picture,created_at,updated_at FROM users WHERE email NOT LIKE '%@peer.local' ORDER BY id ASC").all().map(formatUser);
  return { users };
});

R('PATCH', '/api/admin/users/:id/role', c => {
  requireRole(c, 'admin');
  const uid = +c.p.id || 0;
  const role = String(c.body.role || '').trim();
  if (!['student', 'faculty', 'admin'].includes(role)) bad(400, 'Role must be student, faculty, or admin');
  if (uid === c.u.id && role !== 'admin') bad(400, 'You cannot remove your own admin role');
  const target = db.prepare('SELECT id FROM users WHERE id=?').get(uid);
  if (!target) bad(404, 'User not found');
  const ts = now();
  db.prepare('UPDATE users SET role=?,updated_at=? WHERE id=?').run(role, ts, uid);
  return { ok: true, user: formatUser(db.prepare('SELECT id,name,email,role,profile_picture,created_at,updated_at FROM users WHERE id=?').get(uid)) };
});

R('GET', '/api/contests', c => ({
  contests: db.prepare('SELECT * FROM contests ORDER BY rowid').all().map(x => {
    const a = sync(getAttempt(c.u.id, x.id), x);
    const info = parseInfo(x.info_json);
    return {
      id: x.id,
      title: x.title,
      participants: x.participants,
      durationMs: x.duration_ms,
      problems: db.prepare('SELECT COUNT(*) n FROM problems WHERE contest_id=?').get(x.id).n || (x.id === 'dummy' ? 5 : 0),
      status: x.status === 'archived' ? 'archived' : (x.status === 'ended' || (a && a.status === 'done')) ? 'ended' : 'live',
      attempt: a ? a.status : null,
      info
    };
  })
}));

R('GET', '/api/contests/:cid', c => detail(c.u, c.p.cid));

R('POST', '/api/contests/:cid/enter', c => {
  checkSeb(c.req);
  const ct = getContest(c.p.cid);
  if (ct.status === 'archived') bad(403, 'This contest is archived');
  const a = sync(getAttempt(c.u.id, ct.id), ct);
  if (a && a.status === 'done') bad(403, 'You have already finished this contest');
  if (!a) tx(() => {
    const r = db.prepare("INSERT INTO attempts(user_id,contest_id,status,started_at) VALUES(?,?,'live',?)").run(c.u.id, ct.id, now());
    db.prepare('INSERT INTO events(attempt_id,type,note,created_at) VALUES(?,?,?,?)').run(Number(r.lastInsertRowid), 'screenrec', '—', now());
  });
  return detail(c.u, ct.id);
});

R('POST', '/api/contests/:cid/finish', c => {
  const ct = getContest(c.p.cid), a = sync(getAttempt(c.u.id, ct.id), ct);
  if (a && a.status === 'live') {
    db.prepare("UPDATE attempts SET status='done',finished_at=? WHERE id=?").run(now(), a.id);
    db.prepare('INSERT INTO events(attempt_id,type,note,created_at) VALUES(?,?,?,?)').run(a.id, 'finish', '—', now());
  }
  return detail(c.u, ct.id);
});

R('POST', '/api/contests/:cid/reset', c => {
  const ct = getContest(c.p.cid), a = getAttempt(c.u.id, ct.id);
  tx(() => {
    if (a) { db.prepare('DELETE FROM events WHERE attempt_id=?').run(a.id); db.prepare('DELETE FROM attempts WHERE id=?').run(a.id); }
    db.prepare('DELETE FROM submissions WHERE user_id=? AND contest_id=?').run(c.u.id, ct.id);
    db.prepare('DELETE FROM quiz_attempts WHERE user_id=? AND quiz_id=?').run(c.u.id, ct.id);
  });
  return detail(c.u, ct.id);
});

R('POST', '/api/contests/:cid/events', c => {
  const ct = getContest(c.p.cid), a = sync(getAttempt(c.u.id, ct.id), ct), t = String(c.body.type || '');
  if (!(t in LABEL) || t === 'finish' || t === 'screenrec') bad(400, 'Unknown event');
  if (a && a.status === 'live' && db.prepare('SELECT COUNT(*) n FROM events WHERE attempt_id=?').get(a.id).n < 400) {
    db.prepare('INSERT INTO events(attempt_id,type,note,created_at) VALUES(?,?,?,?)').run(a.id, t, String(c.body.note || '—').slice(0, 80), now());
  }
  return { ok: true };
});

R('POST', '/api/contests/:cid/problems/:pid/run', c => exclusive(c.u.id, async () => {
  checkSeb(c.req);
  const { p, lang, code } = liveCtx(c.u, c.p.cid, c.p.pid, c.body);
  const sm = testsOf(c.p.cid, p.id, 'sample');
  const r = await J.judge({ lang, code, tests: sm, timeLimitMs: p.time_limit_ms, keepOut: true });
  if (r.status === 'CE') return { verdict: 'Compilation Error', compileError: r.compileError };
  if (r.status === 'SYSTEM') return { verdict: 'System Error', message: r.system };
  const bt = r.tests.find(t => t.v !== 'AC' && t.v !== 'WA');
  return {
    verdict: overall(r.tests),
    samples: r.tests.map(t => t.v === 'AC'),
    details: buildDetails(sm, r.tests),
    note: bt ? bt.msg : null,
    timeMs: Math.max(0, ...r.tests.map(t => t.ms))
  };
}));

R('POST', '/api/contests/:cid/problems/:pid/submit', c => exclusive(c.u.id, async () => {
  checkSeb(c.req);
  const { c: ct, p, lang, code } = liveCtx(c.u, c.p.cid, c.p.pid, c.body);
  if (db.prepare('SELECT COUNT(*) n FROM submissions WHERE user_id=? AND contest_id=? AND problem_id=?').get(c.u.id, ct.id, p.id).n >= ct.max_subs) {
    bad(429, 'Maximum ' + ct.max_subs + ' submissions reached for this problem');
  }
  const sm = testsOf(ct.id, p.id, 'sample'), hd = testsOf(ct.id, p.id, 'hidden');
  const r = await J.judge({ lang, code, tests: [...sm, ...hd], timeLimitMs: p.time_limit_ms, keepOutCount: sm.length });
  if (r.status === 'SYSTEM') return { verdict: 'System Error', message: r.system };
  const rec = (v, pass, tot, ms) => db.prepare('INSERT INTO submissions(user_id,contest_id,problem_id,language,code,verdict,passed,total,time_ms,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)').run(c.u.id, ct.id, p.id, lang, code, v, pass, tot, ms, now());
  const a = getAttempt(c.u.id, ct.id), out = extra => Object.assign({ my: myStats(c.u.id, ct.id)[p.id], score: scoreOf(a, ct.id), rank: rankOf(a, ct.id) }, extra);
  if (r.status === 'CE') {
    rec('Compilation Error', 0, sm.length + hd.length, 0);
    return out({ verdict: 'Compilation Error', compileError: r.compileError });
  }
  const ok = r.tests.map(t => t.v === 'AC'), v = overall(r.tests), pass = ok.filter(Boolean).length;
  const maxMs = Math.max(0, ...r.tests.map(t => t.ms));
  const bt = r.tests.find(t => t.v !== 'AC' && t.v !== 'WA');
  rec(v, pass, ok.length, maxMs);
  if (v === 'Accepted') lms.recordAcceptedProblem(c.u.id, ct.id, p.id, p.title);
  return out({
    verdict: v,
    passed: pass,
    total: ok.length,
    samples: ok.slice(0, sm.length),
    hidden: ok.slice(sm.length),
    details: buildDetails(sm, r.tests.slice(0, sm.length)),
    note: bt ? bt.msg : null,
    timeMs: maxMs
  });
}));

R('POST', '/api/contests/:cid/problems/:pid/custom', c => exclusive(c.u.id, async () => {
  const { lang, code } = liveCtx(c.u, c.p.cid, c.p.pid, c.body), input = String(c.body.input || '');
  if (input.length > 10000) bad(400, 'Custom input too long (max 10,000 characters)');
  const r = await J.judge({ lang, code, tests: [{ input: input.endsWith('\n') ? input : input + '\n', expected: '' }], timeLimitMs: 2000, keepOut: true });
  if (r.status === 'CE') return { verdict: 'Compilation Error', compileError: r.compileError };
  if (r.status === 'SYSTEM') return { verdict: 'System Error', message: r.system };
  const t = r.tests[0];
  return {
    verdict: t.v === 'AC' || t.v === 'WA' ? 'Ran' : t.v === 'TLE' ? 'Time Limit Exceeded' : t.v === 'OLE' ? 'Output Limit Exceeded' : 'Runtime Error',
    stdout: t.out || '',
    stderr: t.err || t.msg || '',
    timeMs: t.ms
  };
}));

R('GET', '/api/contests/:cid/history', c => {
  const ct = getContest(c.p.cid);
  const rows = db.prepare('SELECT s.id,s.problem_id,p.title,s.language,s.verdict,s.passed,s.total,s.time_ms,s.created_at FROM submissions s JOIN problems p ON p.contest_id=s.contest_id AND p.id=s.problem_id WHERE s.user_id=? AND s.contest_id=? ORDER BY s.id DESC LIMIT 100').all(c.u.id, ct.id);
  return { rows };
});

R('GET', '/api/contests/:cid/leaderboard', c => {
  const ct = getContest(c.p.cid), rows = db.prepare('SELECT a.*,u.name FROM attempts a JOIN users u ON u.id=a.user_id WHERE a.contest_id=?').all(ct.id).map(a => ({ name: a.name, score: scoreOf(a, ct.id), you: a.user_id === c.u.id, t: a.started_at || 0 })).sort((x, y) => y.score - x.score || x.t - y.t);
  let rank = 0, prev = null;
  const ranked = rows.map((r, i) => { if (r.score !== prev) { rank = i + 1; prev = r.score; } return { rank, name: r.name, score: r.score, you: r.you }; });
  const top = ranked.slice(0, 50);
  const me = ranked.find(r => r.you);
  if (me && !top.some(r => r.you)) top.push(me);
  return { rows: top };
});

R('GET', '/api/submissions', c => {
  const rows = db.prepare('SELECT s.id,s.contest_id,s.problem_id,p.title,ct.title contest,s.language,s.verdict,s.passed,s.total,s.time_ms,s.created_at FROM submissions s JOIN problems p ON p.contest_id=s.contest_id AND p.id=s.problem_id JOIN contests ct ON ct.id=s.contest_id WHERE s.user_id=? ORDER BY s.id DESC LIMIT 200').all(c.u.id);
  return { rows, total: rows.length, accepted: new Set(rows.filter(r => r.verdict === 'Accepted').map(r => r.contest_id + r.problem_id)).size };
});

R('GET', '/api/submissions/:id', c => db.prepare('SELECT id,language,code,verdict,passed,total FROM submissions WHERE id=? AND user_id=?').get(+c.p.id || 0, c.u.id) || bad(404, 'Submission not found'));

/* ---- http ---- */
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.json': 'application/json', '.woff2': 'font/woff2', '.woff': 'font/woff' };
function serveStatic(req, res) {
  let p; try { p = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch (e) { res.writeHead(400, secHeaders(req)); return res.end(); }
  if (p === '/') p = '/index.html';
  const f = path.normalize(path.join(ROOT, p)), rel = path.relative(ROOT, f);
  const segs = rel.split(path.sep);
  if (rel.startsWith('..') || path.isAbsolute(rel) || segs[0] === 'server' || segs.some(s => s.startsWith('.')) || !MIME[path.extname(f)]) {
    res.writeHead(404, secHeaders(req));
    return res.end('Not found');
  }
  fs.readFile(f, (e, d) => {
    if (e) { res.writeHead(404, secHeaders(req)); return res.end('Not found'); }
    const ext = path.extname(f);
    const cache = /\.(woff2?|png|svg|ico)$/.test(ext) ? 'public, max-age=3600' : 'no-cache';
    res.writeHead(200, Object.assign({ 'Content-Type': MIME[ext], 'Content-Length': d.length, 'Cache-Control': cache }, secHeaders(req)));
    res.end(req.method === 'HEAD' ? undefined : d);
  });
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://x');
    if (req.method === 'GET' && url.pathname === '/api/seb-config') {
      const cid = (url.searchParams.get('contest') || '').replace(/[^a-zA-Z0-9_-]/g, '');
      const proto = String(req.headers['x-forwarded-proto'] || 'http').split(',')[0].trim();
      const host = String(req.headers['x-forwarded-host'] || req.headers.host || 'localhost:' + PORT).split(',')[0].trim();
      const startUrl = cid ? `${proto}://${host}/#contest/${cid}` : `${proto}://${host}/#contests`;
      const xml = sebPlist(startUrl);
      res.writeHead(200, Object.assign({
        'Content-Type': 'application/seb',
        'Content-Disposition': `attachment; filename="bmsce-lms-${cid || 'exam'}.seb"`,
        'Cache-Control': 'no-store'
      }, secHeaders(req)));
      return res.end(xml);
    }
    if (!url.pathname.startsWith('/api/')) {
      if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405, secHeaders(req)); return res.end(); }
      return serveStatic(req, res);
    }
    const rt = routes.find(r => r.m === req.method && r.re.test(url.pathname));
    if (!rt) { const any = routes.some(r => r.re.test(url.pathname)); return send(res, any ? 405 : 404, { error: any ? 'Method not allowed' : 'Not found' }, req); }
    const m = rt.re.exec(url.pathname), p = {};
    rt.keys.forEach((k, i) => p[k] = decodeURIComponent(m[i + 1]));
    let u = null;
    if (rt.auth) { u = userFrom(req); if (!u) return send(res, 401, { error: 'Please sign in' }, req); }
    const body = (req.method === 'POST' || req.method === 'PATCH' || req.method === 'PUT') ? await readBody(req) : {};
    const out = await rt.h({ req, res, u, p, body, url });
    send(res, 200, out, req);
  } catch (e) {
    if (e instanceof HttpErr) send(res, e.c, { error: e.message }, req);
    else { console.error('[error]', req.method, req.url, e && e.stack || e); send(res, 500, { error: 'Something went wrong on the server. Please try again.' }, req); }
  }
});

server.requestTimeout = 180000;
server.headersTimeout = 20000;
server.keepAliveTimeout = 5000;
server.on('clientError', (e, s) => { try { s.end('HTTP/1.1 400 Bad Request\r\n\r\n'); } catch (x) {} });
server.on('error', e => { console.error(e.code === 'EADDRINUSE' ? `\n  Port ${PORT} is already in use. Close the other server or run with PORT=3001.\n` : e); process.exit(1); });
process.on('uncaughtException', e => console.error('[uncaught]', e && e.stack || e));
process.on('unhandledRejection', e => console.error('[unhandled]', e && e.stack || e));
const bye = () => { server.close(() => { try { db.close(); } catch (e) {} process.exit(0); }); setTimeout(() => process.exit(0), 2000); };
process.on('SIGINT', bye);
process.on('SIGTERM', bye);

if (require.main === module) {
  ready.then(() => {
    server.listen(PORT, '0.0.0.0', () => {
      const langs = Object.entries(HEALTH).filter(([k]) => ['JAVA', 'PYTHON', 'C', 'CPP', 'JAVASCRIPT'].includes(k)).map(([k, v]) => `${k}:${v ? '✓' : '✗ not installed'}`).join('  ');
      const demoLine = (process.env.NODE_ENV === 'production' && process.env.SHOW_DEMO_BANNER !== '1') ? '' : '\n  Demo login: rishitha@bmsce.ac.in / Student@123  (or sign up)';
      console.log(`\n  BMSCE LMS running →  http://localhost:${PORT}${demoLine}\n  Languages ready: ${langs}\n`);
    });
  }).catch(e => {
    console.error('[startup] Database seed failed:', e && e.stack || e);
    process.exit(1);
  });
}

module.exports = { server, ready, HttpErr };
