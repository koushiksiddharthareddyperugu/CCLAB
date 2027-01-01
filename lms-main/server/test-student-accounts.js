'use strict';
const os = require('os');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { DatabaseSync } = require('node:sqlite');

const REAL_DB = path.join(__dirname, 'data', 'lms.db');
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bmsce-students-test-'));
const dbFile = path.join(tmpDir, 'lms.db');
fs.copyFileSync(REAL_DB, dbFile);

const STUDENTS = [
  { name: 'Perugu Koushik Siddhartha Reddy', email: 'koushiksiddhartha.cs24@bmsce.ac.in', newPw: 'Koushik@2027', hasCie3Attempt: true },
  { name: 'Rakesh', email: 'rakeshps.cs24@bmsce.ac.in', newPw: 'Rakesh@2027', hasCie3Attempt: false },
  { name: 'Asam Nishith Reddy', email: 'asamsai.cs24@bmsce.ac.in', newPw: 'Nishith@2027', hasCie3Attempt: false },
  { name: 'Nanga Rithya', email: 'nangarithya.cs24@bmsce.ac.in', newPw: 'Rithya@2027', hasCie3Attempt: false }
];

let pass = 0, fail = 0;
function T(name, cond, detail) {
  if (cond) { pass++; console.log('  ok  ', name); }
  else { fail++; console.error('  FAIL', name, detail === undefined ? '' : JSON.stringify(detail).slice(0, 350)); }
}

function startServer(port) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['--no-warnings', path.join(__dirname, 'server.js')], {
      env: { ...process.env, PORT: String(port), LMS_DB: dbFile, DATA_DIR: tmpDir },
      stdio: ['ignore', 'pipe', 'pipe']
    });
    let out = '', err = '';
    const timer = setTimeout(() => { child.kill(); reject(new Error('Server timeout: ' + out + ' ' + err)); }, 15000);
    child.stdout.on('data', d => { out += d.toString(); if (out.includes('BMSCE LMS running')) { clearTimeout(timer); resolve(child); } });
    child.stderr.on('data', d => { err += d.toString(); });
    child.on('exit', code => { if (!out.includes('BMSCE LMS running')) { clearTimeout(timer); reject(new Error(`Exit ${code}: ${err}`)); } });
  });
}

function stopServer(child) {
  return new Promise(resolve => {
    if (!child || child.killed) return resolve();
    child.once('exit', resolve);
    child.kill('SIGTERM');
    setTimeout(() => { try { child.kill('SIGKILL'); } catch (e) {} resolve(); }, 2000);
  });
}

function extractSessionCookie(setCookie) {
  const m = /lms_session=([a-f0-9]{64})/.exec(setCookie || '');
  return m ? `lms_session=${m[1]}` : '';
}

async function req(base, method, urlPath, body, opts = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (opts.cookie) headers.Cookie = opts.cookie;
  const r = await fetch(base + urlPath, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  let data = {};
  try { data = await r.json(); } catch (e) {}
  return { status: r.status, data, setCookie: r.headers.get('set-cookie') || '' };
}

(async () => {
  const PORT1 = 35120 + Math.floor(Math.random() * 500);
  let BASE = `http://127.0.0.1:${PORT1}`;
  let srv = await startServer(PORT1);

  try {
    // 0. Public signup disabled by default
    const cfg = await req(BASE, 'GET', '/api/auth/config');
    T('auth/config reports publicSignupEnabled=false', cfg.status === 200 && cfg.data.publicSignupEnabled === false);
    T('public signup rejected (403)', (await req(BASE, 'POST', '/api/auth/register', { name: 'Hacker', email: 'h@bmsce.ac.in', password: 'Password123' })).status === 403);

    // 1. Old student accounts cannot log in
    for (const oldEm of ['rishitha@bmsce.ac.in', 'student@bmsce.ac.in']) {
      T(`old student ${oldEm} rejected (401)`, (await req(BASE, 'POST', '/api/auth/login', { email: oldEm, password: 'Student@123' })).status === 401);
      T(`old student ${oldEm} rejected with temp pw (401)`, (await req(BASE, 'POST', '/api/auth/login', { email: oldEm, password: 'cc@12345' })).status === 401);
    }

    // 2. Test all four students individually (direct login, no mandatory password change)
    const activeCookies = [];
    for (const st of STUDENTS) {
      const login1 = await req(BASE, 'POST', '/api/auth/login', { email: st.email, password: 'cc@12345' });
      const cookie = extractSessionCookie(login1.setCookie);
      T(`${st.email} direct login ok with HttpOnly cookie & exact name & mustChangePassword=false`,
        login1.status === 200 &&
        Boolean(cookie) &&
        login1.setCookie.includes('HttpOnly') &&
        login1.data.user.name === st.name &&
        login1.data.user.email === st.email &&
        login1.data.user.role === 'student' &&
        login1.data.user.mustChangePassword === false,
        login1.data
      );

      // Direct access to LMS & contest routes without password change
      const me = await req(BASE, 'GET', '/api/me', undefined, { cookie });
      T(`${st.email} session persists on /api/me with exact profile`,
        me.status === 200 && me.data.user.name === st.name && me.data.user.email === st.email && me.data.user.mustChangePassword === false);

      const ov = await req(BASE, 'GET', '/api/lms/overview', undefined, { cookie });
      T(`${st.email} /api/lms/overview loads directly with contestHistory`,
        ov.status === 200 && Array.isArray(ov.data.contestHistory) &&
        (!st.hasCie3Attempt || ov.data.contestHistory.some(c => c.contestId === 'cie3-ak')) &&
        (!st.hasCie3Attempt || ov.data.recentActivity.some(a => /CIE 3 A to K/i.test(a.title))),
        st.hasCie3Attempt ? ov.data.contestHistory : undefined
      );

      const cts = await req(BASE, 'GET', '/api/contests', undefined, { cookie });
      T(`${st.email} /api/contests loads directly (200)`, cts.status === 200 && Array.isArray(cts.data.contests));

      const ctDetail = await req(BASE, 'GET', '/api/contests/cie3-ak', undefined, { cookie });
      T(`${st.email} /api/contests/cie3-ak loads directly (200)`, ctDetail.status === 200);

      const subs = await req(BASE, 'GET', '/api/submissions', undefined, { cookie });
      T(`${st.email} /api/submissions loads directly (200)`, subs.status === 200 && Array.isArray(subs.data.rows));

      // Cannot access admin endpoints
      T(`${st.email} blocked from /api/admin/users (403)`, (await req(BASE, 'GET', '/api/admin/users', undefined, { cookie })).status === 403);
      T(`${st.email} blocked from /api/admin/settings (403)`, (await req(BASE, 'PATCH', '/api/admin/settings', { publicSignupEnabled: true }, { cookie })).status === 403);

      activeCookies.push({ st, cookie });
    }

    // 3. Restart server to prove persistent cookie sessions survive restart
    await stopServer(srv);
    const PORT2 = PORT1 + 1;
    BASE = `http://127.0.0.1:${PORT2}`;
    srv = await startServer(PORT2);

    for (const { st, cookie } of activeCookies) {
      const me = await req(BASE, 'GET', '/api/me', undefined, { cookie });
      T(`${st.email} session survives server restart`, me.status === 200 && me.data.user.email === st.email && me.data.user.name === st.name);

      const lo = await req(BASE, 'POST', '/api/auth/logout', {}, { cookie });
      T(`${st.email} logout clears cookie`, lo.status === 200 && lo.setCookie.includes('Max-Age=0'));
      T(`${st.email} session rejected after logout (401)`, (await req(BASE, 'GET', '/api/me', undefined, { cookie })).status === 401);

      const relogin = await req(BASE, 'POST', '/api/auth/login', { email: st.email, password: 'cc@12345' });
      const c2 = extractSessionCookie(relogin.setCookie);
      T(`${st.email} re-login works with cc@12345 without signup or password change`,
        relogin.status === 200 && Boolean(c2) && relogin.data.user.mustChangePassword === false && relogin.data.user.name === st.name);
      await req(BASE, 'POST', '/api/auth/logout', {}, { cookie: c2 });
    }

    // 3b. Optional password change still works from profile settings (tested on temp DB copy only)
    const optLogin = await req(BASE, 'POST', '/api/auth/login', { email: STUDENTS[0].email, password: 'cc@12345' });
    const optCookie = extractSessionCookie(optLogin.setCookie);
    T('optional password change rejects reusing current password (400)',
      (await req(BASE, 'POST', '/api/auth/password', { currentPassword: 'cc@12345', newPassword: 'cc@12345' }, { cookie: optCookie })).status === 400);
    const optChg = await req(BASE, 'POST', '/api/auth/password', { currentPassword: 'cc@12345', newPassword: STUDENTS[0].newPw }, { cookie: optCookie });
    T('optional password change succeeds (200)', optChg.status === 200 && optChg.data.ok === true && optChg.data.user.mustChangePassword === false);
    T('old password rejected after optional change (401)', (await req(BASE, 'POST', '/api/auth/login', { email: STUDENTS[0].email, password: 'cc@12345' })).status === 401);
    await req(BASE, 'POST', '/api/auth/logout', {}, { cookie: optCookie });

    // 4. Test session expiration
    const expLogin = await req(BASE, 'POST', '/api/auth/login', { email: STUDENTS[0].email, password: STUDENTS[0].newPw });
    const expCookie = extractSessionCookie(expLogin.setCookie);
    const inspect = new DatabaseSync(dbFile);
    inspect.prepare('UPDATE auth_sessions SET expires_at=?').run(Date.now() - 1000);
    inspect.close();
    T('expired session rejected (401)', (await req(BASE, 'GET', '/api/me', undefined, { cookie: expCookie })).status === 401);

    // 5. Verify admin and faculty logins & admin user list & signup toggle
    const adm = await req(BASE, 'POST', '/api/auth/login', { email: 'admin@bmsce.ac.in', password: 'Admin@123' });
    const admCookie = extractSessionCookie(adm.setCookie);
    T('admin login ok (mustChangePassword=false)', adm.status === 200 && adm.data.user.role === 'admin' && adm.data.user.mustChangePassword === false);

    const fac = await req(BASE, 'POST', '/api/auth/login', { email: 'faculty@bmsce.ac.in', password: 'Faculty@123' });
    T('faculty login ok (mustChangePassword=false)', fac.status === 200 && fac.data.user.role === 'faculty' && fac.data.user.mustChangePassword === false);

    const uList = await req(BASE, 'GET', '/api/admin/users', undefined, { cookie: admCookie });
    const emails = (uList.data.users || []).map(u => u.email);
    T('admin user list has exact 4 students + faculty + admin and no old students',
      uList.status === 200 &&
      uList.data.publicSignupEnabled === false &&
      emails.length === 6 &&
      STUDENTS.every(s => emails.includes(s.email)) &&
      emails.includes('admin@bmsce.ac.in') &&
      emails.includes('faculty@bmsce.ac.in') &&
      !emails.includes('rishitha@bmsce.ac.in') &&
      !emails.includes('student@bmsce.ac.in'),
      emails
    );

    const en = await req(BASE, 'PATCH', '/api/admin/settings', { publicSignupEnabled: true }, { cookie: admCookie });
    T('admin can enable public signup', en.status === 200 && en.data.publicSignupEnabled === true);
    const dis = await req(BASE, 'PATCH', '/api/admin/settings', { publicSignupEnabled: false }, { cookie: admCookie });
    T('admin can disable public signup', dis.status === 200 && dis.data.publicSignupEnabled === false);

    // 6. Verify 24 peer rows preserved and cannot log in
    const checkPeers = new DatabaseSync(dbFile, { readOnly: true });
    const peerCount = checkPeers.prepare("SELECT COUNT(*) n FROM users WHERE email LIKE '%@peer.local'").get().n;
    const peerPwCount = checkPeers.prepare("SELECT COUNT(*) n FROM users WHERE email LIKE '%@peer.local' AND password_hash IS NOT NULL").get().n;
    checkPeers.close();
    T('24 peer rows preserved with no passwords', peerCount === 24 && peerPwCount === 0);
    T('peer account cannot log in (401)', (await req(BASE, 'POST', '/api/auth/login', { email: 'peer0@peer.local', password: 'cc@12345' })).status === 401);
  } finally {
    await stopServer(srv);
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (e) {}
  }

  console.log(`\nStudent accounts migration tests: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
