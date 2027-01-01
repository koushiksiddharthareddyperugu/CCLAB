'use strict';
/* BMSCE LMS backend — zero dependencies. Needs Node 22.13+ (built-in SQLite). Run: node server.js */
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const { db, tx, seed, provisionNewUser, nowMs, formatWaitDuration, getContestWindowState } = require('./db');
const { hashPassword, verifyPassword, needsRehash, passwordProblem, DUMMY_HASH } = require('./passwords');
const lms = require('./lms');
const mailer = require('./mailer');
const J = require('./judge');
const starters = require('./starters');
const seb = require('./seb');

const ready = seed();
const HEALTH = J.detect();
const PORT = +process.env.PORT || 3000, ROOT = path.join(__dirname, '..'), now = nowMs;
const REQUIRE_SEB = true;
const GLOBAL_SEB_MANDATORY = true;
const SEB_SESSION_TTL_MS = Math.max(5 * 60e3, (+process.env.SEB_SESSION_TTL_MIN || 240) * 60e3);
const SEB_OFFICIAL_URL = 'https://safeexambrowser.org/download_en.html';
const SEB_GLOBAL_CONFIG_KEY = String(process.env.SEB_CONFIG_KEY || '').trim().toLowerCase();
const SEB_GLOBAL_BEKS = seb.parseHexKeys(process.env.SEB_BROWSER_EXAM_KEYS || '');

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
const isPublicSignupEnabled = () => {
  const row = db.prepare("SELECT v FROM meta WHERE k='public_signup_enabled'").get();
  return Boolean(row && (row.v === '1' || row.v === 'true'));
};
const formatUser = u => ({
  id: u.id,
  name: u.name,
  email: u.email,
  role: u.role || 'student',
  mustChangePassword: Boolean(u.must_change_password ?? u.mustChangePassword),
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
    SELECT u.id,u.name,u.email,u.role,u.must_change_password,u.profile_picture,u.created_at,u.updated_at,s.last_seen_at,s.expires_at
    FROM auth_sessions s
    JOIN users u ON u.id=s.user_id
    WHERE s.token_hash=?
  `).get(th);
  if (!row) return null;
  if (row.expires_at <= t) {
    db.prepare('DELETE FROM auth_sessions WHERE token_hash=?').run(th);
    return null;
  }
  if (t - row.last_seen_at > 60000) {
    db.prepare('UPDATE auth_sessions SET last_seen_at=? WHERE token_hash=?').run(t, th);
  }
  return formatUser(row);
};
const requireRole = (c, ...roles) => {
  if (!c.u || !roles.includes(c.u.role)) bad(403, 'You do not have permission to perform this action');
};

/* ---- Safe Exam Browser (SEB) verification & session management ---- */
const SEB_COOKIE_PREFIX = 'bmsce_seb_';
const SEB_COOKIE_NAME_RE = /^bmsce_seb(?:_[a-f0-9]{16})?$/;
const isValidSebSid = sid => /^[a-f0-9]{48}$/.test(String(sid || ''));
const sebCookieName = cid => SEB_COOKIE_PREFIX + seb.sha256Hex(String(cid || '__global__')).slice(0, 16);
const sebCookie = (req, name, sid, maxAgeSec) => `${name}=${sid}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}${isHttps(req) ? '; Secure' : ''}`;

function sebCandidateOrigins(req) {
  const out = new Set();
  if (req) out.add(reqOrigin(req));
  const envUrl = String(process.env.APP_ORIGIN || process.env.RENDER_EXTERNAL_URL || '').trim().replace(/\/+$/, '');
  if (envUrl) out.add(envUrl);
  const rawHost = String((TRUST_PROXY && req && req.headers['x-forwarded-host']) || (req && req.headers.host) || '').split(',')[0].trim();
  if (rawHost && /^[a-zA-Z0-9.:-]+$/.test(rawHost)) {
    const scheme = (req && isHttps(req)) ? 'https' : 'http';
    out.add(`${scheme}://${rawHost}`);
    if (TRUST_PROXY) out.add(`https://${rawHost}`);
  }
  return [...out];
}

function logSebAudit(req, user, contestId, action, status, reason, extra = {}) {
  try {
    db.prepare(`
      INSERT INTO seb_audit_logs(user_id,user_email,contest_id,action,status,reason,method,seb_version,ip,user_agent,details_json,created_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?)
    `).run(
      user ? user.id : null,
      user ? user.email : null,
      contestId || null,
      action,
      status,
      String(reason || '').slice(0, 300),
      extra.method || null,
      extra.sebVersion || null,
      req ? String(clientIp(req) || '').slice(0, 64) : null,
      req ? String(req.headers['user-agent'] || '').slice(0, 220) : null,
      extra.details ? JSON.stringify(extra.details).slice(0, 1000) : null,
      now()
    );
  } catch (e) {}
}

function contestSebConfigForReq(req, ct) {
  const cfg = seb.parseContestSebConfig(ct);
  const required = GLOBAL_SEB_MANDATORY || REQUIRE_SEB || cfg.required;
  const origins = sebCandidateOrigins(req);
  const configKeys = new Set();
  if (cfg.customConfigKey) configKeys.add(cfg.customConfigKey);
  if (SEB_GLOBAL_CONFIG_KEY) configKeys.add(SEB_GLOBAL_CONFIG_KEY);
  const rawId = ct && ct.id ? String(ct.id) : '';
  const isQuizScope = rawId.startsWith('quiz:');
  const cleanId = isQuizScope ? rawId.slice(5) : rawId;
  for (const orig of origins) {
    if (cleanId) {
      configKeys.add(seb.computeConfigKey(`${orig}/#${isQuizScope ? 'quiz' : 'contest'}/${cleanId}`, cfg.settings));
      if (!isQuizScope) configKeys.add(seb.computeConfigKey(`${orig}/#quiz/${cleanId}`, cfg.settings));
    }
    configKeys.add(seb.computeConfigKey(`${orig}/#contests`, cfg.settings));
    configKeys.add(seb.computeConfigKey(`${orig}/#quizzes`, cfg.settings));
  }
  const configKeyList = [...configKeys].filter(Boolean);
  const browserExamKeys = [...new Set([...cfg.browserExamKeys, ...SEB_GLOBAL_BEKS])];
  const primaryHash = cleanId ? `#${isQuizScope ? 'quiz' : 'contest'}/${cleanId}` : '#contests';
  const primaryStartUrl = origins[0] ? `${origins[0]}/${primaryHash}` : `http://localhost:${PORT}/${primaryHash}`;
  return {
    cfg,
    required,
    origins,
    configKeys: configKeyList,
    configSig: seb.sha256Hex(configKeyList.slice().sort().join('|')),
    browserExamKeys,
    primaryStartUrl,
    primaryConfigKey: seb.computeConfigKey(primaryStartUrl, cfg.settings)
  };
}

function contestModeLabel(required, info) {
  const proc = String((info && info.proctoring) || 'BASIC').toUpperCase();
  const hasProc = proc !== 'NONE' && proc !== 'OFF';
  if (required && hasProc) return 'SEB + Proctored';
  if (required) return 'SEB Required';
  if (hasProc) return 'Proctored';
  return 'Normal';
}

function publicSebDto(required, cfg, checkRes, info) {
  return {
    required: !!required,
    verified: !!(checkRes && checkRes.verified),
    method: (checkRes && checkRes.method) || '',
    reason: (checkRes && checkRes.reason) || '',
    sebVersion: (checkRes && checkRes.sebVersion) || null,
    requireBek: !!(cfg && cfg.requireBek),
    permittedVersions: (cfg && cfg.permittedVersions) || [],
    mode: contestModeLabel(required, info),
    officialDownloadUrl: SEB_OFFICIAL_URL,
    expiresAt: (checkRes && checkRes.expiresAt) || null
  };
}

function upsertSebSession(req, res, user, cid, meta) {
  const ts = now(), exp = ts + SEB_SESSION_TTL_MS;
  const cookies = parseCookies(req);
  const cName = sebCookieName(cid);
  const rawSid = String(cookies[cName] || req.headers['x-seb-token'] || '').trim();
  const existingSid = isValidSebSid(rawSid) ? rawSid : '';
  const ip = String(clientIp(req) || '').slice(0, 64);
  const ua = String((req && req.headers['user-agent']) || '').slice(0, 220);

  if (existingSid) {
    const row = db.prepare('SELECT id,revoked_at FROM seb_sessions WHERE id=? AND user_id=? AND contest_id=?').get(existingSid, user.id, cid);
    if (row && !row.revoked_at) {
      db.prepare('UPDATE seb_sessions SET method=?,seb_version=?,config_key_hash=?,request_hash=?,ip=?,user_agent=?,last_seen_at=?,expires_at=? WHERE id=?')
        .run(meta.method, meta.sebVersion || null, meta.configSig || null, meta.bekFlag ? '1' : null, ip, ua, ts, exp, existingSid);
      if (req && res) appendCookie(res, sebCookie(req, cName, existingSid, Math.floor(SEB_SESSION_TTL_MS / 1000)));
      return { sid: existingSid, cookieName: cName, expiresAt: exp, created: false };
    }
  }

  const sid = crypto.randomBytes(24).toString('hex');
  db.prepare('DELETE FROM seb_sessions WHERE expires_at<?').run(ts - 86400e3);
  db.prepare('INSERT INTO seb_sessions(id,user_id,contest_id,method,seb_version,config_key_hash,request_hash,ip,user_agent,verified_at,last_seen_at,expires_at,revoked_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,NULL)')
    .run(sid, user.id, cid, meta.method, meta.sebVersion || null, meta.configSig || null, meta.bekFlag ? '1' : null, ip, ua, ts, ts, exp);
  if (req && res) appendCookie(res, sebCookie(req, cName, sid, Math.floor(SEB_SESSION_TTL_MS / 1000)));
  return { sid, cookieName: cName, expiresAt: exp, created: true };
}

function resolveJsCandidateUrls(req, origins, rawJsUrl) {
  const urls = new Set();
  const addPathUrls = pathnameWithQuery => {
    for (const o of origins) {
      for (const u of seb.candidateUrls(o + pathnameWithQuery)) urls.add(u);
    }
  };
  addPathUrls('/');
  const candidates = [rawJsUrl, req && req.headers.referer].filter(Boolean);
  for (const raw of candidates) {
    try {
      const u = new URL(String(raw));
      addPathUrls(u.pathname + u.search);
    } catch (e) {}
  }
  return [...urls];
}

function verifyContestSeb(req, res, user, ct, opts = {}) {
  const info = parseInfo(ct && ct.info_json);
  const { cfg, required, origins, configKeys, configSig, browserExamKeys } = contestSebConfigForReq(req, ct);
  const cid = (ct && ct.id) || '__global__';
  if (!required) {
    return { cfg, info, ...publicSebDto(false, cfg, { verified: false }, info) };
  }
  if (!req || !user) {
    return { cfg, info, ...publicSebDto(true, cfg, { verified: false, reason: 'Authentication required' }, info) };
  }

  const ua = String(req.headers['user-agent'] || '');
  const uaVer = seb.extractSebVersion(ua);
  const hdrCk = String(req.headers['x-safeexambrowser-configkeyhash'] || '').trim().toLowerCase();
  const hdrBek = String(req.headers['x-safeexambrowser-requesthash'] || '').trim().toLowerCase();

  // 1. Standard SEB HTTP header proof on the incoming request URL
  if (hdrCk || hdrBek) {
    const reqUrls = [];
    for (const o of origins) reqUrls.push(...seb.candidateUrls(o + (req.url || '/')));
    const proof = seb.verifyCryptographicProof({
      urls: reqUrls,
      configKeys,
      browserExamKeys,
      requireBek: cfg.requireBek,
      permittedVersions: cfg.permittedVersions,
      reqHeaderCk: hdrCk,
      reqHeaderBek: hdrBek,
      userAgent: ua
    });
    if (!proof.ok) {
      if (opts.logFailure !== false) logSebAudit(req, user, cid, opts.action || 'verify', 'denied', proof.reason, { method: 'http_headers', sebVersion: proof.sebVersion });
      return { cfg, info, ...publicSebDto(true, cfg, { verified: false, reason: proof.reason, sebVersion: proof.sebVersion, method: 'http_headers' }, info) };
    }
    const sess = upsertSebSession(req, res, user, cid, {
      method: proof.method,
      sebVersion: proof.sebVersion,
      configSig,
      bekFlag: proof.bekMatched
    });
    if (sess.created || opts.auditOnSuccess) {
      logSebAudit(req, user, cid, opts.action || 'verify', 'verified', 'SEB HTTP headers verified', { method: proof.method, sebVersion: proof.sebVersion });
    }
    return { cfg, info, sessionId: sess.sid, ...publicSebDto(true, cfg, { verified: true, method: proof.method, sebVersion: proof.sebVersion, expiresAt: sess.expiresAt }, info) };
  }

  // 2. SEB WKWebView JavaScript API proof (SafeExamBrowser.security.updateKeys)
  const b = opts.body || {};
  const jsCk = String(req.headers['x-seb-js-ck'] || b.configKeyHash || '').trim().toLowerCase();
  const jsBek = String(req.headers['x-seb-js-bek'] || b.browserExamKeyHash || '').trim().toLowerCase();
  const jsUrl = String(req.headers['x-seb-js-url'] || b.pageUrl || '').trim();
  if (jsCk || jsBek) {
    const jsUrls = resolveJsCandidateUrls(req, origins, jsUrl);
    const proof = seb.verifyCryptographicProof({
      urls: jsUrls,
      configKeys,
      browserExamKeys,
      requireBek: cfg.requireBek,
      permittedVersions: cfg.permittedVersions,
      reqHeaderCk: jsCk,
      reqHeaderBek: jsBek,
      userAgent: ua
    });
    if (!proof.ok) {
      if (opts.logFailure !== false) logSebAudit(req, user, cid, opts.action || 'verify', 'denied', proof.reason, { method: 'js_api', sebVersion: proof.sebVersion });
      return { cfg, info, ...publicSebDto(true, cfg, { verified: false, reason: proof.reason, sebVersion: proof.sebVersion, method: 'js_api' }, info) };
    }
    const sess = upsertSebSession(req, res, user, cid, {
      method: 'js:' + proof.method,
      sebVersion: proof.sebVersion,
      configSig,
      bekFlag: proof.bekMatched
    });
    if (sess.created || opts.auditOnSuccess) {
      logSebAudit(req, user, cid, opts.action || 'verify', 'verified', 'SEB JS API keys verified', { method: 'js:' + proof.method, sebVersion: proof.sebVersion });
    }
    return { cfg, info, sessionId: sess.sid, ...publicSebDto(true, cfg, { verified: true, method: 'js:' + proof.method, sebVersion: proof.sebVersion, expiresAt: sess.expiresAt }, info) };
  }

  // 3. Bound active SEB session cookie/token scoped per contest/quiz (handles temporary reconnection drops & WKWebView reloads)
  const cookies = parseCookies(req);
  const cName = sebCookieName(cid);
  const rawSid = String(cookies[cName] || req.headers['x-seb-token'] || '').trim();
  const sid = isValidSebSid(rawSid) ? rawSid : '';
  if (sid) {
    const row = db.prepare('SELECT * FROM seb_sessions WHERE id=? AND user_id=? AND contest_id=?').get(sid, user.id, cid);
    if (row) {
      const ts = now();
      if (row.revoked_at) {
        const msg = 'Your Safe Exam Browser session was revoked. Reopen the exam using the .seb config file.';
        if (opts.logFailure !== false) logSebAudit(req, user, cid, opts.action || 'session', 'denied', msg, { method: 'session', sebVersion: uaVer || row.seb_version });
        return { cfg, info, ...publicSebDto(true, cfg, { verified: false, reason: msg, sebVersion: uaVer || row.seb_version }, info) };
      }
      if (row.expires_at <= ts) {
        const msg = 'Your Safe Exam Browser session has expired. Reload the exam inside Safe Exam Browser to re-verify.';
        if (opts.logFailure !== false) logSebAudit(req, user, cid, opts.action || 'session', 'expired', msg, { method: 'session', sebVersion: uaVer || row.seb_version });
        return { cfg, info, ...publicSebDto(true, cfg, { verified: false, reason: msg, sebVersion: uaVer || row.seb_version }, info) };
      }
      if (row.config_key_hash && row.config_key_hash !== configSig) {
        const msg = 'The SEB configuration for this contest was updated. Download and open the updated .seb config file.';
        if (opts.logFailure !== false) logSebAudit(req, user, cid, opts.action || 'session', 'denied', msg, { method: 'session', sebVersion: uaVer || row.seb_version });
        return { cfg, info, ...publicSebDto(true, cfg, { verified: false, reason: msg, sebVersion: uaVer || row.seb_version }, info) };
      }
      const verToCheck = uaVer || row.seb_version;
      if (!seb.isVersionPermitted(verToCheck, cfg.permittedVersions)) {
        const msg = `SEB version ${verToCheck || 'unknown'} is not permitted for this contest (allowed: ${cfg.permittedVersions.join(', ')}).`;
        if (opts.logFailure !== false) logSebAudit(req, user, cid, opts.action || 'session', 'denied', msg, { method: 'session', sebVersion: verToCheck });
        return { cfg, info, ...publicSebDto(true, cfg, { verified: false, reason: msg, sebVersion: verToCheck }, info) };
      }
      if (cfg.requireBek && row.request_hash !== '1') {
        const msg = 'This contest now requires a verified Browser Exam Key (BEK). Reopen inside configured SEB.';
        if (opts.logFailure !== false) logSebAudit(req, user, cid, opts.action || 'session', 'denied', msg, { method: 'session', sebVersion: verToCheck });
        return { cfg, info, ...publicSebDto(true, cfg, { verified: false, reason: msg, sebVersion: verToCheck }, info) };
      }
      db.prepare('UPDATE seb_sessions SET last_seen_at=? WHERE id=?').run(ts, row.id);
      return { cfg, info, sessionId: row.id, ...publicSebDto(true, cfg, { verified: true, method: 'session:' + row.method, sebVersion: verToCheck, expiresAt: row.expires_at }, info) };
    }
  }

  // 4. Denied (explicitly reject UA-only spoofing or ordinary browsers)
  const uaOnly = /\bSEB\b/i.test(ua);
  const reason = uaOnly
    ? 'SEB User-Agent detected without valid cryptographic Config Key / Browser Exam Key headers. Launch using the downloaded .seb config file.'
    : 'Safe Exam Browser is required for this exam. Standard browsers are blocked — open this exam using the .seb config file.';
  if (opts.logFailure) logSebAudit(req, user, cid, opts.action || 'access', 'denied', reason, { method: uaOnly ? 'ua_only' : 'browser', sebVersion: uaVer });
  return { cfg, info, ...publicSebDto(true, cfg, { verified: false, reason, sebVersion: uaVer }, info) };
}

function requireContestSeb(req, res, user, ct, action = 'exam_api') {
  const s = verifyContestSeb(req, res, user, ct, { action, logFailure: true });
  if (s.required && !s.verified) bad(403, s.reason || 'Safe Exam Browser verification failed.');
  return s;
}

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
function contestDeadline(a, c) {
  const win = getContestWindowState(c, now());
  const attemptEnd = a ? (a.started_at + c.duration_ms) : Infinity;
  return win.enforced && Number.isFinite(win.endsAtMs) ? Math.min(attemptEnd, win.endsAtMs) : attemptEnd;
}
function sync(a, c) {
  if (!a || a.status !== 'live') return a;
  const endMs = contestDeadline(a, c);
  if (Number.isFinite(endMs) && now() >= endMs) {
    db.prepare("UPDATE attempts SET status='done',finished_at=? WHERE id=?").run(endMs, a.id);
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

function detail(u, cid, req = null, res = null) {
  const c = getContest(cid), win = getContestWindowState(c, now()), a = sync(getAttempt(u.id, cid), c), live = !!a && a.status === 'live', my = myStats(u.id, cid);
  const sebState = verifyContestSeb(req, res, u, c, { action: 'contest_detail', logFailure: false });
  const info = sebState.info || parseInfo(c.info_json);
  const canRevealProblems = live && !win.beforeStart && !win.afterEnd && (!sebState.required || sebState.verified);
  const probs = db.prepare('SELECT * FROM problems WHERE contest_id=? ORDER BY ord').all(cid).map(p => {
    const cnt = k => db.prepare('SELECT COUNT(*) n FROM tests WHERE contest_id=? AND problem_id=? AND kind=?').get(cid, p.id, k).n;
    const locked = live && sebState.required && !sebState.verified;
    const o = {
      id: p.id,
      title: locked ? 'Problem locked' : p.title,
      level: p.level,
      points: p.points,
      timeLimitMs: p.time_limit_ms || 2000,
      memoryMb: p.memory_mb || 256,
      sampleCount: cnt('sample'),
      hiddenCount: cnt('hidden'),
      locked,
      my: my[p.id] || null
    };
    if (canRevealProblems) {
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
      status: win.phase,
      info,
      scheduleState: {
        phase: win.phase,
        enforced: win.enforced,
        startsAtMs: win.startsAtMs,
        endsAtMs: win.endsAtMs,
        msUntilStart: win.msUntilStart,
        msUntilEnd: win.msUntilEnd,
        startsLabel: win.startsLabel,
        endsLabel: win.endsLabel
      },
      seb: {
        required: sebState.required,
        verified: sebState.verified,
        method: sebState.method,
        reason: sebState.reason,
        sebVersion: sebState.sebVersion,
        requireBek: sebState.requireBek,
        permittedVersions: sebState.permittedVersions,
        mode: sebState.mode,
        officialDownloadUrl: sebState.officialDownloadUrl,
        expiresAt: sebState.expiresAt
      }
    },
    attempt: a ? { status: a.status, startedAt: a.started_at, timeLeftMs: a.status === 'live' ? Math.max(0, contestDeadline(a, c) - now()) : 0, quizDone: lms.isContestQuizDone(u.id, cid, a.started_at) } : null,
    problems: probs,
    score: a ? scoreOf(a, cid) : 0,
    rank: a ? rankOf(a, cid) : null,
    integrity: integrity(a),
    events: a ? db.prepare('SELECT type,note,created_at FROM events WHERE attempt_id=? ORDER BY id DESC LIMIT 60').all(a.id).map(e => ({ type: e.type, label: LABEL[e.type] || e.type, note: e.note || '—', at: e.created_at })) : []
  };
}

function liveCtx(u, cid, pid, body) {
  const c = getContest(cid), win = getContestWindowState(c, now()), a = sync(getAttempt(u.id, cid), c);
  if (win.beforeStart) bad(403, `This examination has not started yet. Scheduled start: ${win.startsLabel}.`);
  if (win.afterEnd) bad(403, `This examination ended at ${win.endsLabel} — new submissions are closed.`);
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
  const hdrCk = Boolean(c.req.headers['x-safeexambrowser-configkeyhash']);
  const hdrBek = Boolean(c.req.headers['x-safeexambrowser-requesthash']);
  return {
    ok: true,
    db: true,
    languages: HEALTH,
    node: process.version,
    sebRequired: REQUIRE_SEB,
    sebSupported: true,
    sebHeaderDetected: hdrCk || hdrBek,
    sebVersion: seb.extractSebVersion(c.req.headers['user-agent'] || ''),
    officialDownloadUrl: SEB_OFFICIAL_URL,
    publicSignupEnabled: isPublicSignupEnabled()
  };
}, false);

R('GET', '/api/auth/config', () => ({ publicSignupEnabled: isPublicSignupEnabled() }), false);

const SESSION_TTL_MS = Math.max(60e3, (+process.env.SESSION_TTL_HOURS || 168) * 3600e3);
function createSession(user, req, res) {
  const t = crypto.randomBytes(32).toString('hex');
  const th = hashToken(t), ts = now(), exp = ts + SESSION_TTL_MS;
  const ip = String(clientIp(req) || '').slice(0, 64);
  const ua = String(req.headers['user-agent'] || '').slice(0, 200);
  db.prepare('DELETE FROM auth_sessions WHERE expires_at<?').run(ts);
  db.prepare('INSERT INTO auth_sessions(token_hash,user_id,created_at,last_seen_at,expires_at,ip,user_agent) VALUES(?,?,?,?,?,?,?)')
    .run(th, user.id, ts, ts, exp, ip, ua);
  if (req && res) appendCookie(res, sessionCookie(req, t, Math.floor(SESSION_TTL_MS / 1000)));
  return { token: t, user: formatUser(user) };
}

const regHits = new Map();
R('POST', '/api/auth/register', async c => {
  if (!isPublicSignupEnabled()) bad(403, 'Public signup is disabled. Please contact an administrator.');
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
    const r = db.prepare("INSERT INTO users(name,email,password_hash,role,must_change_password,profile_picture,created_at,updated_at) VALUES(?,?,?,'student',0,NULL,?,?)")
      .run(name, email, ph, ts, ts);
    uid = Number(r.lastInsertRowid);
  } catch (e) {
    if (String(e.message || '').includes('UNIQUE')) bad(409, 'An account with this email already exists');
    throw e;
  }
  provisionNewUser(uid, false);
  const user = db.prepare('SELECT id,name,email,role,must_change_password,profile_picture,created_at,updated_at FROM users WHERE id=?').get(uid);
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
  const u = db.prepare('SELECT id,name,email,password_hash,role,must_change_password,profile_picture,created_at,updated_at FROM users WHERE email=?').get(email);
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
  const ts = now();
  let uid = null;
  if (tok) {
    const th = hashToken(tok);
    const sess = db.prepare('SELECT user_id FROM auth_sessions WHERE token_hash=?').get(th);
    if (sess) uid = sess.user_id;
    db.prepare('DELETE FROM auth_sessions WHERE token_hash=?').run(th);
  }
  const cookies = parseCookies(c.req);
  const sebCookieNames = Object.keys(cookies).filter(k => SEB_COOKIE_NAME_RE.test(k));
  const sids = new Set();
  for (const k of sebCookieNames) {
    if (isValidSebSid(cookies[k])) sids.add(cookies[k]);
    appendCookie(c.res, sebCookie(c.req, k, '', 0));
  }
  const hdrSid = String(c.req.headers['x-seb-token'] || '').trim();
  if (isValidSebSid(hdrSid)) sids.add(hdrSid);
  if (uid != null && sids.size) {
    const rev = db.prepare('UPDATE seb_sessions SET revoked_at=? WHERE id=? AND user_id=? AND revoked_at IS NULL');
    for (const sid of sids) rev.run(ts, sid, uid);
  }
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
  const updated = db.prepare('SELECT id,name,email,role,must_change_password,profile_picture,created_at,updated_at FROM users WHERE id=?').get(c.u.id);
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
  if (newPw === curPw) bad(400, 'New password must be different from your current password');
  const row = db.prepare('SELECT password_hash FROM users WHERE id=?').get(c.u.id);
  if (!row || !(await verifyPassword(curPw, row.password_hash))) bad(401, 'Current password is incorrect');
  const ph = await hashPassword(newPw), ts = now();
  db.prepare('UPDATE users SET password_hash=?,must_change_password=0,updated_at=? WHERE id=?').run(ph, ts, c.u.id);
  const tok = tokenFromReq(c.req);
  if (tok) db.prepare('DELETE FROM auth_sessions WHERE user_id=? AND token_hash<>?').run(c.u.id, hashToken(tok));
  const updated = db.prepare('SELECT id,name,email,role,must_change_password,profile_picture,created_at,updated_at FROM users WHERE id=?').get(c.u.id);
  return { ok: true, user: formatUser(updated) };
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
    db.prepare('UPDATE users SET password_hash=?,must_change_password=0,updated_at=? WHERE id=?').run(ph, ts, r.user_id);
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

function resolveQuizSebContest(quizId) {
  const qz = db.prepare('SELECT id,contest_id,title FROM quizzes WHERE id=?').get(quizId);
  const linkedCid = (qz && qz.contest_id) || (db.prepare('SELECT 1 FROM contests WHERE id=?').get(quizId) ? quizId : null);
  if (linkedCid) {
    const ct = db.prepare('SELECT * FROM contests WHERE id=?').get(linkedCid);
    if (ct) return ct;
  }
  return { id: 'quiz:' + String(quizId || 'unknown'), title: (qz && qz.title) || String(quizId || 'Quiz'), seb_required: 1, seb_config_json: '{}', info_json: '{}' };
}

function requireQuizSebIfNeeded(c, action) {
  const ct = resolveQuizSebContest(c.p.id);
  requireContestSeb(c.req, c.res, c.u, ct, action);
}

R('GET', '/api/quizzes', c => {
  const quizzes = lms.listQuizzesForUser(c.u.id).map(q => {
    const ct = resolveQuizSebContest(q.id);
    const s = verifyContestSeb(c.req, c.res, c.u, ct, { logFailure: false });
    return Object.assign({}, q, { sebRequired: true, globalMandatorySeb: GLOBAL_SEB_MANDATORY, sebVerified: s.verified, sebMethod: s.method });
  });
  return { quizzes, globalMandatorySeb: GLOBAL_SEB_MANDATORY };
});

R('POST', '/api/quizzes/:id/seb-verify', c => {
  const qz = db.prepare('SELECT id FROM quizzes WHERE id=?').get(c.p.id);
  if (!qz) bad(404, 'Quiz not found');
  const ct = resolveQuizSebContest(c.p.id);
  const resState = verifyContestSeb(c.req, c.res, c.u, ct, {
    action: 'quiz_seb_verify',
    auditOnSuccess: true,
    logFailure: true,
    body: c.body
  });
  if (!resState.verified) {
    bad(403, resState.reason || 'Safe Exam Browser verification failed.');
  }
  return {
    ok: true,
    seb: {
      required: true,
      globalMandatory: GLOBAL_SEB_MANDATORY,
      verified: resState.verified,
      method: resState.method,
      sebVersion: resState.sebVersion,
      requireBek: resState.requireBek,
      permittedVersions: resState.permittedVersions,
      mode: resState.mode,
      officialDownloadUrl: resState.officialDownloadUrl,
      expiresAt: resState.expiresAt
    }
  };
});

R('POST', '/api/quizzes/:id/start', c => {
  requireQuizSebIfNeeded(c, 'quiz_start');
  const r = lms.startOrResumeQuiz(c.u.id, c.p.id, c.body.attemptKey || 'standalone');
  if (r.error) bad(r.code || 400, r.error);
  return r;
});

R('POST', '/api/quizzes/:id/save', c => {
  requireQuizSebIfNeeded(c, 'quiz_save');
  const r = lms.saveQuizProgress(c.u.id, c.p.id, c.body.attemptKey || 'standalone', c.body.answers, c.body.currentIdx);
  if (r.error) bad(r.code || 400, r.error);
  return r;
});

R('POST', '/api/quizzes/:id/submit', c => {
  requireQuizSebIfNeeded(c, 'quiz_submit');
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
  const users = db.prepare("SELECT id,name,email,role,must_change_password,profile_picture,created_at,updated_at FROM users WHERE email NOT LIKE '%@peer.local' ORDER BY id ASC").all().map(formatUser);
  return { users, publicSignupEnabled: isPublicSignupEnabled() };
});

R('GET', '/api/admin/settings', c => {
  requireRole(c, 'admin');
  return { publicSignupEnabled: isPublicSignupEnabled() };
});

R('PATCH', '/api/admin/settings', c => {
  requireRole(c, 'admin');
  if (typeof c.body.publicSignupEnabled !== 'boolean') bad(400, 'publicSignupEnabled must be a boolean');
  db.prepare("INSERT INTO meta(k,v) VALUES('public_signup_enabled',?) ON CONFLICT(k) DO UPDATE SET v=excluded.v")
    .run(c.body.publicSignupEnabled ? '1' : '0');
  return { ok: true, publicSignupEnabled: isPublicSignupEnabled() };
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
  return { ok: true, user: formatUser(db.prepare('SELECT id,name,email,role,must_change_password,profile_picture,created_at,updated_at FROM users WHERE id=?').get(uid)) };
});

R('GET', '/api/admin/contests', c => {
  requireRole(c, 'admin');
  const ts = now();
  const contests = db.prepare('SELECT * FROM contests ORDER BY rowid').all().map(x => {
    const { cfg, required, primaryConfigKey, primaryStartUrl } = contestSebConfigForReq(c.req, x);
    const info = parseInfo(x.info_json);
    const win = getContestWindowState(x, ts);
    const activeSessions = db.prepare('SELECT COUNT(*) n FROM seb_sessions WHERE contest_id=? AND revoked_at IS NULL AND expires_at>?').get(x.id, ts).n;
    const deniedCount = db.prepare("SELECT COUNT(*) n FROM seb_audit_logs WHERE contest_id=? AND status='denied'").get(x.id).n;
    return {
      id: x.id,
      title: x.title,
      status: x.status,
      durationMs: x.duration_ms,
      dateLabel: info.dateLabel || '',
      schedule: info.schedule || null,
      scheduleStatus: win.phase,
      proctoring: String((info && info.proctoring) || 'BASIC').toUpperCase(),
      mode: contestModeLabel(required, info),
      seb: {
        required: true,
        globalMandatory: GLOBAL_SEB_MANDATORY,
        explicitRequired: true,
        globalForced: GLOBAL_SEB_MANDATORY,
        requireBek: cfg.requireBek,
        permittedVersions: cfg.permittedVersions,
        browserExamKeys: cfg.browserExamKeys,
        customConfigKey: cfg.customConfigKey,
        settings: cfg.settings,
        computedConfigKey: primaryConfigKey,
        startUrl: primaryStartUrl,
        activeSessions,
        deniedCount,
        updatedAt: cfg.updatedAt,
        updatedBy: cfg.updatedBy
      }
    };
  });
  return { contests, globalForceSeb: GLOBAL_SEB_MANDATORY, globalMandatorySeb: GLOBAL_SEB_MANDATORY, officialDownloadUrl: SEB_OFFICIAL_URL };
});

R('PATCH', '/api/admin/contests/:cid/seb', c => {
  requireRole(c, 'admin');
  const ct = getContest(c.p.cid);
  const prevCfg = seb.parseContestSebConfig(ct);
  const prevInfo = parseInfo(ct.info_json);
  const b = c.body || {};

  if ('required' in b && b.required === false) {
    bad(400, 'Safe Exam Browser is globally mandatory across all examinations and cannot be disabled.');
  }
  const required = 1;
  const requireBek = b.requireBek !== undefined ? Boolean(b.requireBek) : prevCfg.requireBek;
  const permittedVersions = b.permittedVersions !== undefined ? seb.parseVersions(b.permittedVersions) : prevCfg.permittedVersions;
  const browserExamKeys = b.browserExamKeys !== undefined ? seb.parseHexKeys(b.browserExamKeys) : prevCfg.browserExamKeys;
  const customConfigKey = b.customConfigKey !== undefined
    ? (seb.parseHexKeys(b.customConfigKey)[0] || '')
    : prevCfg.customConfigKey;

  const incomingSettings = Object.assign({}, prevCfg.settings, (b.settings && typeof b.settings === 'object') ? b.settings : {});
  if (typeof b.quitPassword === 'string') {
    const qp = b.quitPassword.trim();
    incomingSettings.quitPasswordHash = qp ? seb.sha256Hex(qp).toUpperCase() : '';
  }
  const settings = seb.sanitizeSettings(incomingSettings);
  const ts = now();

  const nextCfgObj = {
    requireBek,
    permittedVersions,
    browserExamKeys,
    customConfigKey,
    settings,
    updatedAt: ts,
    updatedBy: c.u.email
  };

  let nextInfoJson = ct.info_json;
  if (b.proctoring !== undefined) {
    const pVal = String(b.proctoring || '').trim().toUpperCase();
    if (!['NONE', 'BASIC', 'STANDARD'].includes(pVal)) bad(400, 'Proctoring must be NONE, BASIC, or STANDARD');
    prevInfo.proctoring = pVal;
    const baseTags = Array.isArray(prevInfo.tags) ? prevInfo.tags.filter(t => t !== 'Proctored' && t !== 'SEB Required') : [];
    if (pVal !== 'NONE' && !baseTags.includes('Proctored')) baseTags.push('Proctored');
    if (required && !baseTags.includes('SEB Required')) baseTags.push('SEB Required');
    prevInfo.tags = baseTags;
    nextInfoJson = JSON.stringify(prevInfo);
  } else if (Array.isArray(prevInfo.tags)) {
    const tags = prevInfo.tags.filter(t => t !== 'SEB Required');
    if (required) tags.push('SEB Required');
    prevInfo.tags = tags;
    nextInfoJson = JSON.stringify(prevInfo);
  }

  db.prepare('UPDATE contests SET seb_required=?,seb_config_json=?,info_json=? WHERE id=?')
    .run(required, JSON.stringify(nextCfgObj), nextInfoJson, ct.id);

  if (b.revokeExisting) {
    db.prepare('UPDATE seb_sessions SET revoked_at=? WHERE contest_id=? AND revoked_at IS NULL').run(ts, ct.id);
  }

  const updated = getContest(ct.id);
  const computed = contestSebConfigForReq(c.req, updated);
  logSebAudit(c.req, c.u, ct.id, 'config_updated', 'info', `SEB policy updated (mandatory, requireBek=${requireBek})`, {
    method: 'admin',
    details: { required: true, globalMandatory: GLOBAL_SEB_MANDATORY, requireBek, permittedVersions, proctoring: prevInfo.proctoring || 'BASIC' }
  });

  return {
    ok: true,
    contest: {
      id: updated.id,
      title: updated.title,
      proctoring: String((prevInfo && prevInfo.proctoring) || 'BASIC').toUpperCase(),
      mode: contestModeLabel(REQUIRE_SEB || !!required, prevInfo),
      seb: {
        required: REQUIRE_SEB || !!required,
        explicitRequired: !!required,
        globalForced: REQUIRE_SEB,
        requireBek: nextCfgObj.requireBek,
        permittedVersions: nextCfgObj.permittedVersions,
        browserExamKeys: nextCfgObj.browserExamKeys,
        customConfigKey: nextCfgObj.customConfigKey,
        settings: nextCfgObj.settings,
        computedConfigKey: computed.primaryConfigKey,
        startUrl: computed.primaryStartUrl,
        updatedAt: ts,
        updatedBy: c.u.email
      }
    }
  };
});

R('GET', '/api/admin/seb/audit', c => {
  requireRole(c, 'admin');
  const cid = String(c.url.searchParams.get('contest') || '').trim();
  const logs = cid
    ? db.prepare('SELECT * FROM seb_audit_logs WHERE contest_id=? ORDER BY id DESC LIMIT 150').all(cid)
    : db.prepare('SELECT * FROM seb_audit_logs ORDER BY id DESC LIMIT 150').all();
  const ts = now();
  const sessions = cid
    ? db.prepare('SELECT s.*,u.name user_name,u.email user_email FROM seb_sessions s JOIN users u ON u.id=s.user_id WHERE s.contest_id=? AND s.expires_at>? AND s.revoked_at IS NULL ORDER BY s.last_seen_at DESC LIMIT 100').all(cid, ts)
    : db.prepare('SELECT s.*,u.name user_name,u.email user_email FROM seb_sessions s JOIN users u ON u.id=s.user_id WHERE s.expires_at>? AND s.revoked_at IS NULL ORDER BY s.last_seen_at DESC LIMIT 100').all(ts);
  return { logs, sessions };
});

R('GET', '/api/contests', c => ({
  contests: db.prepare('SELECT * FROM contests WHERE COALESCE(listed,1)=1 ORDER BY rowid').all().map(x => {
    const win = getContestWindowState(x, now());
    const a = sync(getAttempt(c.u.id, x.id), x);
    const sebState = verifyContestSeb(c.req, c.res, c.u, x, { logFailure: false });
    const info = sebState.info || parseInfo(x.info_json);
    return {
      id: x.id,
      title: x.title,
      participants: x.participants,
      durationMs: x.duration_ms,
      problems: db.prepare('SELECT COUNT(*) n FROM problems WHERE contest_id=?').get(x.id).n || (x.id === 'dummy' ? 5 : 0),
      status: x.status === 'archived' ? 'archived' : (x.status === 'ended' || win.afterEnd || (a && a.status === 'done')) ? 'ended' : win.beforeStart ? 'upcoming' : 'live',
      attempt: a ? a.status : null,
      info,
      scheduleState: {
        phase: win.phase,
        enforced: win.enforced,
        startsAtMs: win.startsAtMs,
        endsAtMs: win.endsAtMs,
        msUntilStart: win.msUntilStart,
        msUntilEnd: win.msUntilEnd
      },
      seb: {
        required: sebState.required,
        verified: sebState.verified,
        requireBek: sebState.requireBek,
        permittedVersions: sebState.permittedVersions,
        mode: sebState.mode,
        officialDownloadUrl: sebState.officialDownloadUrl
      }
    };
  })
}));

R('GET', '/api/contests/:cid', c => detail(c.u, c.p.cid, c.req, c.res));

R('POST', '/api/contests/:cid/seb-verify', c => {
  const ct = getContest(c.p.cid);
  const resState = verifyContestSeb(c.req, c.res, c.u, ct, {
    action: 'seb_verify',
    auditOnSuccess: true,
    logFailure: true,
    body: c.body
  });
  if (resState.required && !resState.verified) {
    bad(403, resState.reason || 'Safe Exam Browser verification failed.');
  }
  return {
    ok: true,
    seb: {
      required: resState.required,
      verified: resState.verified,
      method: resState.method,
      sebVersion: resState.sebVersion,
      requireBek: resState.requireBek,
      permittedVersions: resState.permittedVersions,
      mode: resState.mode,
      officialDownloadUrl: resState.officialDownloadUrl,
      expiresAt: resState.expiresAt
    }
  };
});

R('POST', '/api/contests/:cid/enter', c => {
  const ct = getContest(c.p.cid);
  if (ct.status === 'archived') bad(403, 'This contest is archived');
  requireContestSeb(c.req, c.res, c.u, ct, 'enter');
  const win = getContestWindowState(ct, now());
  if (win.beforeStart) bad(403, `This examination has not started yet. Scheduled start: ${win.startsLabel} (opens in ${formatWaitDuration(win.msUntilStart)}).`);
  if (win.afterEnd) bad(403, `This examination ended at ${win.endsLabel}. Entry is closed.`);
  const a = sync(getAttempt(c.u.id, ct.id), ct);
  if (a && a.status === 'done') bad(403, 'You have already finished this contest');
  if (!a) tx(() => {
    const r = db.prepare("INSERT INTO attempts(user_id,contest_id,status,started_at) VALUES(?,?,'live',?)").run(c.u.id, ct.id, now());
    db.prepare('INSERT INTO events(attempt_id,type,note,created_at) VALUES(?,?,?,?)').run(Number(r.lastInsertRowid), 'screenrec', '—', now());
  });
  return detail(c.u, ct.id, c.req, c.res);
});

R('POST', '/api/contests/:cid/finish', c => {
  const ct = getContest(c.p.cid);
  requireContestSeb(c.req, c.res, c.u, ct, 'finish');
  const a = sync(getAttempt(c.u.id, ct.id), ct);
  if (a && a.status === 'live') {
    db.prepare("UPDATE attempts SET status='done',finished_at=? WHERE id=?").run(now(), a.id);
    db.prepare('INSERT INTO events(attempt_id,type,note,created_at) VALUES(?,?,?,?)').run(a.id, 'finish', '—', now());
  }
  return detail(c.u, ct.id, c.req, c.res);
});

R('POST', '/api/contests/:cid/reset', c => {
  const ct = getContest(c.p.cid), a = getAttempt(c.u.id, ct.id);
  tx(() => {
    if (a) { db.prepare('DELETE FROM events WHERE attempt_id=?').run(a.id); db.prepare('DELETE FROM attempts WHERE id=?').run(a.id); }
    db.prepare('DELETE FROM submissions WHERE user_id=? AND contest_id=?').run(c.u.id, ct.id);
    db.prepare('DELETE FROM quiz_attempts WHERE user_id=? AND quiz_id=?').run(c.u.id, ct.id);
  });
  return detail(c.u, ct.id, c.req, c.res);
});

R('POST', '/api/contests/:cid/events', c => {
  const ct = getContest(c.p.cid);
  requireContestSeb(c.req, c.res, c.u, ct, 'event');
  const a = sync(getAttempt(c.u.id, ct.id), ct), t = String(c.body.type || '');
  if (!(t in LABEL) || t === 'finish' || t === 'screenrec') bad(400, 'Unknown event');
  if (a && a.status === 'live' && db.prepare('SELECT COUNT(*) n FROM events WHERE attempt_id=?').get(a.id).n < 400) {
    db.prepare('INSERT INTO events(attempt_id,type,note,created_at) VALUES(?,?,?,?)').run(a.id, t, String(c.body.note || '—').slice(0, 80), now());
  }
  return { ok: true };
});

R('POST', '/api/contests/:cid/problems/:pid/run', c => exclusive(c.u.id, async () => {
  const ct = getContest(c.p.cid);
  requireContestSeb(c.req, c.res, c.u, ct, 'run');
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
  const ct = getContest(c.p.cid);
  requireContestSeb(c.req, c.res, c.u, ct, 'submit');
  const { c: contestRow, p, lang, code } = liveCtx(c.u, c.p.cid, c.p.pid, c.body);
  if (db.prepare('SELECT COUNT(*) n FROM submissions WHERE user_id=? AND contest_id=? AND problem_id=?').get(c.u.id, contestRow.id, p.id).n >= contestRow.max_subs) {
    bad(429, 'Maximum ' + contestRow.max_subs + ' submissions reached for this problem');
  }
  const sm = testsOf(contestRow.id, p.id, 'sample'), hd = testsOf(contestRow.id, p.id, 'hidden');
  const r = await J.judge({ lang, code, tests: [...sm, ...hd], timeLimitMs: p.time_limit_ms, keepOutCount: sm.length });
  if (r.status === 'SYSTEM') return { verdict: 'System Error', message: r.system };
  const rec = (v, pass, tot, ms) => db.prepare('INSERT INTO submissions(user_id,contest_id,problem_id,language,code,verdict,passed,total,time_ms,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)').run(c.u.id, contestRow.id, p.id, lang, code, v, pass, tot, ms, now());
  const a = getAttempt(c.u.id, contestRow.id), out = extra => Object.assign({ my: myStats(c.u.id, contestRow.id)[p.id], score: scoreOf(a, contestRow.id), rank: rankOf(a, contestRow.id) }, extra);
  if (r.status === 'CE') {
    rec('Compilation Error', 0, sm.length + hd.length, 0);
    return out({ verdict: 'Compilation Error', compileError: r.compileError });
  }
  const ok = r.tests.map(t => t.v === 'AC'), v = overall(r.tests), pass = ok.filter(Boolean).length;
  const maxMs = Math.max(0, ...r.tests.map(t => t.ms));
  const bt = r.tests.find(t => t.v !== 'AC' && t.v !== 'WA');
  rec(v, pass, ok.length, maxMs);
  if (v === 'Accepted') lms.recordAcceptedProblem(c.u.id, contestRow.id, p.id, p.title);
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
  const ct = getContest(c.p.cid);
  requireContestSeb(c.req, c.res, c.u, ct, 'custom');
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
  const rows = db.prepare(`
    SELECT s.id,s.contest_id,s.problem_id,
           COALESCE(s.problem_title,p.title,s.problem_id) title,
           COALESCE(s.contest_title,ct.title,s.contest_id) contest,
           COALESCE(s.source,'contest') source,
           s.language,s.verdict,s.passed,s.total,s.time_ms,s.created_at
    FROM submissions s
    LEFT JOIN problems p ON p.contest_id=s.contest_id AND p.id=s.problem_id
    LEFT JOIN contests ct ON ct.id=s.contest_id
    WHERE s.user_id=?
    ORDER BY s.created_at DESC, s.id DESC
    LIMIT 200
  `).all(c.u.id);
  const practice = rows.filter(r => r.source === 'practice').length;
  const contest = rows.length - practice;
  const accepted = new Set(
    rows.filter(r => r.verdict === 'Accepted')
      .map(r => r.source === 'practice' ? 'practice:' + r.title : r.contest_id + ':' + r.problem_id)
  ).size;
  return { rows, total: rows.length, accepted, practice, contest };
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
      const qid = (url.searchParams.get('quiz') || '').replace(/[^a-zA-Z0-9_-]/g, '');
      let ct = null;
      if (cid) {
        ct = db.prepare('SELECT * FROM contests WHERE id=?').get(cid);
        if (!ct) return send(res, 404, { error: 'Contest not found' }, req);
      } else if (qid) {
        const qz = db.prepare('SELECT id FROM quizzes WHERE id=?').get(qid);
        if (!qz) return send(res, 404, { error: 'Quiz not found' }, req);
        ct = resolveQuizSebContest(qid);
      }
      const { cfg, primaryStartUrl } = contestSebConfigForReq(req, ct);
      const xml = seb.sebPlistXml(primaryStartUrl, cfg.settings);
      res.writeHead(200, Object.assign({
        'Content-Type': 'application/seb',
        'Content-Disposition': `attachment; filename="bmsce-lms-${cid || qid || 'exam'}.seb"`,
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
    if (rt.auth) {
      u = userFrom(req);
      if (!u) return send(res, 401, { error: 'Please sign in' }, req);
    }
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
      const demoLine = (process.env.NODE_ENV === 'production' && process.env.SHOW_DEMO_BANNER !== '1') ? '' : '\n  Public signup: ' + (isPublicSignupEnabled() ? 'enabled' : 'disabled (admin-managed)');
      console.log(`\n  BMSCE LMS running →  http://localhost:${PORT}${demoLine}\n  Languages ready: ${langs}\n`);
    });
  }).catch(e => {
    console.error('[startup] Database seed failed:', e && e.stack || e);
    process.exit(1);
  });
}

module.exports = { server, ready, HttpErr };
