'use strict';
const os = require('os');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bmsce-lms-test-'));
const dbFile = path.join(tmpDir, 'lms-persist.db');

let pass = 0, fail = 0;
function T(name, cond, detail) {
  if (cond) {
    pass++;
    console.log('  ok  ', name);
  } else {
    fail++;
    console.error('  FAIL', name, detail === undefined ? '' : JSON.stringify(detail).slice(0, 350));
  }
}

function startServerProcess(port) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['--no-warnings', path.join(__dirname, 'server.js')], {
      env: { ...process.env, PORT: String(port), LMS_DB: dbFile, DATA_DIR: tmpDir },
      stdio: ['ignore', 'pipe', 'pipe']
    });
    let out = '', err = '';
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error('Server startup timed out. stdout=' + out + ' stderr=' + err));
    }, 15000);
    child.stdout.on('data', d => {
      out += d.toString();
      if (out.includes('BMSCE LMS running')) {
        clearTimeout(timer);
        resolve(child);
      }
    });
    child.stderr.on('data', d => { err += d.toString(); });
    child.on('exit', code => {
      if (!out.includes('BMSCE LMS running')) {
        clearTimeout(timer);
        reject(new Error(`Server exited early (${code}): ${err}`));
      }
    });
  });
}

function stopServerProcess(child) {
  return new Promise(resolve => {
    if (!child || child.killed) return resolve();
    child.once('exit', () => resolve());
    child.kill('SIGTERM');
    setTimeout(() => { try { child.kill('SIGKILL'); } catch (e) {} resolve(); }, 2000);
  });
}

async function req(base, method, urlPath, body, opts = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (opts.token) headers.Authorization = 'Bearer ' + opts.token;
  if (opts.cookie) headers.Cookie = opts.cookie;
  if (opts.headers) Object.assign(headers, opts.headers);
  const r = await fetch(base + urlPath, {
    method,
    headers,
    redirect: 'manual',
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  let data = {};
  try { data = await r.json(); } catch (e) {}
  return { status: r.status, data, setCookie: r.headers.get('set-cookie') || '' };
}

(async () => {
  const PORT1 = 34120 + Math.floor(Math.random() * 500);
  const BASE1 = `http://127.0.0.1:${PORT1}`;
  let srv = await startServerProcess(PORT1);

  try {
    // 1. Google OAuth completely disabled
    let r = await req(BASE1, 'GET', '/api/auth/google');
    T('Google OAuth route disabled (404)', r.status === 404);
    r = await req(BASE1, 'GET', '/api/health');
    T('health ok and no googleAuthEnabled flag', r.status === 200 && r.data.ok === true && !('googleAuthEnabled' in r.data));

    // 2. Public signup disabled by default; admin enables it to test registration
    T('public signup disabled by default (403)', (await req(BASE1, 'POST', '/api/auth/register', { name: 'Blocked', email: 'blocked@b.com', password: 'Password1' })).status === 403);
    const admPre = await req(BASE1, 'POST', '/api/auth/login', { email: 'admin@bmsce.ac.in', password: 'Admin@123' });
    T('admin login ok before registration tests', admPre.status === 200 && admPre.data.user.role === 'admin');
    T('admin enables public signup', (await req(BASE1, 'PATCH', '/api/admin/settings', { publicSignupEnabled: true }, { token: admPre.data.token })).status === 200);

    // 3. Validation on registration
    T('register missing name -> 400', (await req(BASE1, 'POST', '/api/auth/register', { name: '', email: 'a@b.com', password: 'Password1' })).status === 400);
    T('register bad email -> 400', (await req(BASE1, 'POST', '/api/auth/register', { name: 'A', email: 'invalid', password: 'Password1' })).status === 400);
    T('register short password -> 400', (await req(BASE1, 'POST', '/api/auth/register', { name: 'A', email: 'a@b.com', password: '123' })).status === 400);

    // 3. Student A registration & cookie session
    const regA = await req(BASE1, 'POST', '/api/auth/register', {
      name: 'Ananya Rao',
      email: 'Ananya@bmsce.ac.in',
      password: 'StrongPassword123'
    });
    const cookieMatchA = /lms_session=([a-f0-9]{64})/.exec(regA.setCookie);
    const cookieA = cookieMatchA ? `lms_session=${cookieMatchA[1]}` : '';
    T('Student A registered (role=student, HttpOnly cookie set)',
      regA.status === 200 &&
      regA.data.user.email === 'ananya@bmsce.ac.in' &&
      regA.data.user.role === 'student' &&
      Boolean(cookieA) &&
      regA.setCookie.includes('HttpOnly')
    );

    T('duplicate email registration -> 409',
      (await req(BASE1, 'POST', '/api/auth/register', { name: 'Dup', email: 'ananya@bmsce.ac.in', password: 'StrongPassword123' })).status === 409);

    // 4. Verify SQLite users table schema & Argon2id hash directly
    const { DatabaseSync } = require('node:sqlite');
    const inspectDb = new DatabaseSync(dbFile, { readOnly: true });
    const cols = new Set(inspectDb.prepare('PRAGMA table_info(users)').all().map(c => c.name));
    T('users table has id, name, email, password_hash, role, must_change_password, profile_picture, created_at, updated_at',
      ['id', 'name', 'email', 'password_hash', 'role', 'must_change_password', 'profile_picture', 'created_at', 'updated_at'].every(c => cols.has(c)));
    const rowA = inspectDb.prepare('SELECT * FROM users WHERE email=?').get('ananya@bmsce.ac.in');
    T('password stored as Argon2id PHC hash',
      Boolean(rowA && typeof rowA.password_hash === 'string' && rowA.password_hash.startsWith('$argon2id$v=19$m=19456,t=2,p=1$')));
    const rawTokRow = inspectDb.prepare('SELECT 1 FROM auth_sessions WHERE token_hash=?').get(regA.data.token);
    const shaTokRow = inspectDb.prepare('SELECT 1 FROM auth_sessions WHERE token_hash=?').get(crypto.createHash('sha256').update(regA.data.token).digest('hex'));
    T('session token stored hashed with SHA-256 (never plaintext)', !rawTokRow && Boolean(shaTokRow));
    inspectDb.close();

    // 5. Student B registration (for user data isolation verification)
    const regB = await req(BASE1, 'POST', '/api/auth/register', {
      name: 'Rohan Kulkarni',
      email: 'rohan@bmsce.ac.in',
      password: 'RohanPassword123'
    });
    const tokB = regB.data.token;
    T('Student B registered', regB.status === 200 && Boolean(tokB));

    // 6. Verify initial cohort baseline: 8,790 XP, 0-day streak, 3 courses, 0 assignments, 18 quizzes
    const ovInit = (await req(BASE1, 'GET', '/api/lms/overview', undefined, { cookie: cookieA })).data;
    T('Cohort baseline: 8,790 XP, 0-day streak, 3 courses, 0 assignments, 18 quizzes',
      ovInit.xp === 8790 &&
      ovInit.streak.current === 0 &&
      ovInit.enrolledCourseCount === 3 &&
      ovInit.assignments.length === 0 &&
      ovInit.quizzes.length === 18
    );

    // 7. RBAC: Student blocked from staff endpoints; Faculty creates course & assignment
    T('RBAC: student blocked from creating course (403)', (await req(BASE1, 'POST', '/api/courses', { code: 'OS', title: 'Operating Systems' }, { cookie: cookieA })).status === 403);
    T('RBAC: student blocked from creating assignment (403)', (await req(BASE1, 'POST', '/api/assignments', { courseId: 1, title: 'HW' }, { cookie: cookieA })).status === 403);
    T('RBAC: student blocked from admin users list (403)', (await req(BASE1, 'GET', '/api/admin/users', undefined, { cookie: cookieA })).status === 403);

    const facLogin = await req(BASE1, 'POST', '/api/auth/login', { email: 'faculty@bmsce.ac.in', password: 'Faculty@123' });
    const tokFac = facLogin.data.token;
    T('Faculty login ok (role=faculty)', facLogin.status === 200 && facLogin.data.user.role === 'faculty');

    const newCrs = await req(BASE1, 'POST', '/api/courses', {
      code: 'DBMS26', title: 'Database Management Systems', tag: 'Core CS', joinCode: 'BMSDBM', xpReward: 400,
      lessons: ['ER Modeling', 'SQL & Joins', 'Indexing & B-Trees']
    }, { token: tokFac });
    T('RBAC: faculty created course with lessons', newCrs.status === 200 && newCrs.data.courseId > 0);

    const newAsg = await req(BASE1, 'POST', '/api/assignments', {
      courseId: newCrs.data.courseId,
      title: 'Graph Algorithms & Complexity Analysis',
      description: 'Derive Dijkstra and Kruskal time complexity.',
      maxPoints: 100,
      dueDays: 7
    }, { token: tokFac });
    T('RBAC: faculty created assignment', newAsg.status === 200 && newAsg.data.assignmentId > 0);

    // 8. Courses: Student A joins DBMS26 by code, completes lessons; Student B isolated
    r = await req(BASE1, 'POST', '/api/courses/join', { code: 'bmsdbm' }, { cookie: cookieA });
    T('Student A joined DBMS26 course by class code BMSDBM', r.status === 200 && r.data.course.code === 'DBMS26');
    const dbmsInit = r.data.courses.find(c => c.code === 'DBMS26');
    for (const l of dbmsInit.lessons) {
      const lr = await req(BASE1, 'POST', `/api/courses/${dbmsInit.id}/lessons/${l.id}/complete`, { done: true }, { cookie: cookieA });
      if (lr.status !== 200) T('complete lesson ' + l.id, false, lr.data);
    }
    const crsAfterA = (await req(BASE1, 'GET', '/api/courses', undefined, { cookie: cookieA })).data.courses.find(c => c.code === 'DBMS26');
    const crsAfterB = (await req(BASE1, 'GET', '/api/courses', undefined, { token: tokB })).data.courses.find(c => c.code === 'DBMS26');
    T('Student A completed 100% of DBMS26 course', crsAfterA.pct === 100 && crsAfterA.status === 'Completed');
    T('Student B course data isolated (DBMS26 not enrolled, 0%)', crsAfterB.enrolled === false && crsAfterB.pct === 0);

    // 9. Assignments submission & grading & isolation
    const firstAsgId = newAsg.data.assignmentId;
    r = await req(BASE1, 'POST', `/api/assignments/${firstAsgId}/submit`, { content: 'Dijkstra O((V+E) log V) with binary heap; Kruskal O(E log E) with DSU.' }, { cookie: cookieA });
    T('Student A submitted assignment (+75 XP)', r.status === 200 && r.data.xpAwarded === 75);
    const asgsB = (await req(BASE1, 'GET', '/api/assignments', undefined, { token: tokB })).data.assignments;
    T('Student B assignment submission isolated', asgsB.find(a => a.id === firstAsgId).mySubmission === null);

    const facAsgs = (await req(BASE1, 'GET', '/api/assignments', undefined, { token: tokFac })).data.assignments;
    const subToGrade = facAsgs.find(a => a.id === firstAsgId).submissions.find(s => s.studentEmail === 'ananya@bmsce.ac.in');
    const gradeRes = await req(BASE1, 'POST', `/api/assignments/${firstAsgId}/submissions/${subToGrade.id}/grade`, {
      grade: 96, feedback: 'Clear complexity proofs.'
    }, { token: tokFac });
    T('RBAC: faculty graded Student A submission', gradeRes.status === 200);
    T('RBAC: faculty blocked from admin users list (403)', (await req(BASE1, 'GET', '/api/admin/users', undefined, { token: tokFac })).status === 403);

    // 10. Quizzes: blocked without SEB, allowed with verified SEB (no answer leak, saved to DB, server-side graded)
    const seb = require('./seb');
    const qCk = seb.computeConfigKey(`${BASE1}/#quiz/cie2-perm-q1`, {});
    const sebQHeaders = (p) => ({
      cookie: cookieA,
      headers: {
        'User-Agent': 'Mozilla/5.0 SEB/3.10.3',
        'X-SafeExamBrowser-ConfigKeyHash': seb.sha256Hex(BASE1 + p + qCk)
      }
    });
    const qBlocked = await req(BASE1, 'POST', '/api/quizzes/cie2-perm-q1/start', { attemptKey: 'standalone' }, { cookie: cookieA });
    T('Quiz start blocked without SEB (403)', qBlocked.status === 403);

    const qStart = await req(BASE1, 'POST', '/api/quizzes/cie2-perm-q1/start', { attemptKey: 'standalone' }, sebQHeaders('/api/quizzes/cie2-perm-q1/start'));
    T('Quiz start returns questions without answer_index',
      qStart.status === 200 &&
      qStart.data.questions.length === 10 &&
      qStart.data.questions.every(q => !('ans' in q) && !('answer_index' in q))
    );
    const { QS } = require('./quizbank');
    const perfectAnswers = QS.map(q => q.ans);
    const qSave = await req(BASE1, 'POST', '/api/quizzes/cie2-perm-q1/save', {
      attemptKey: qStart.data.attempt.attemptKey,
      answers: perfectAnswers,
      currentIdx: 9
    }, sebQHeaders('/api/quizzes/cie2-perm-q1/save'));
    T('Quiz in-progress answers saved to DB', qSave.status === 200 && qSave.data.ok === true);

    const qSub = await req(BASE1, 'POST', '/api/quizzes/cie2-perm-q1/submit', {
      attemptKey: qStart.data.attempt.attemptKey,
      answers: perfectAnswers
    }, sebQHeaders('/api/quizzes/cie2-perm-q1/submit'));
    T('Quiz graded server-side 10/10 (100%) + XP awarded',
      qSub.status === 200 && qSub.data.score === 10 && qSub.data.scorePct === 100 && qSub.data.xpAwarded === 20);

    const qListB = (await req(BASE1, 'GET', '/api/quizzes', undefined, { token: tokB })).data.quizzes;
    T('Student B quiz status isolated (not_started)', qListB.find(q => q.id === 'cie2-perm-q1').attemptStatus === 'not_started');

    // 11. Profile update, Admin RBAC & Overview check
    r = await req(BASE1, 'PATCH', '/api/me', { name: 'Ananya S Rao', profilePicture: 'https://example.com/ananya.png' }, { cookie: cookieA });
    T('Profile name & picture updated in DB', r.status === 200 && r.data.user.name === 'Ananya S Rao' && r.data.user.profilePicture === 'https://example.com/ananya.png');

    const ovA = (await req(BASE1, 'GET', '/api/lms/overview', undefined, { cookie: cookieA })).data;
    const earnedCodes = new Set(ovA.achievements.filter(a => a.earned).map(a => a.code));
    T('Overview aggregates live XP, streak, badges & notifications',
      ovA.xp > 8790 &&
      ovA.streak.current >= 1 &&
      earnedCodes.has('course_master') &&
      earnedCodes.has('quiz_ace') &&
      earnedCodes.has('assignment_pro') &&
      ovA.notifications.length >= 4
    );

    const admLogin = await req(BASE1, 'POST', '/api/auth/login', { email: 'admin@bmsce.ac.in', password: 'Admin@123' });
    const tokAdm = admLogin.data.token;
    T('Admin login ok (role=admin)', admLogin.status === 200 && admLogin.data.user.role === 'admin');
    const admUsers = await req(BASE1, 'GET', '/api/admin/users', undefined, { token: tokAdm });
    T('RBAC: admin can list users', admUsers.status === 200 && admUsers.data.users.length >= 5);
    T('RBAC: admin cannot demote self (400)', (await req(BASE1, 'PATCH', `/api/admin/users/${admLogin.data.user.id}/role`, { role: 'student' }, { token: tokAdm })).status === 400);
    T('RBAC: admin can disable public signup again', (await req(BASE1, 'PATCH', '/api/admin/settings', { publicSignupEnabled: false }, { token: tokAdm })).status === 200);
    T('public signup blocked after disabling (403)', (await req(BASE1, 'POST', '/api/auth/register', { name: 'No', email: 'no2@b.com', password: 'Password1' })).status === 403);

    const preRestartXp = (await req(BASE1, 'GET', '/api/lms/overview', undefined, { cookie: cookieA })).data.xp;

    // 12. Restart server process and verify 100% persistence across restarts!
    await stopServerProcess(srv);
    const PORT2 = PORT1 + 1;
    const BASE2 = `http://127.0.0.1:${PORT2}`;
    srv = await startServerProcess(PORT2);

    const meAfterRestart = await req(BASE2, 'GET', '/api/me', undefined, { cookie: cookieA });
    T('Persistent session survives server restart via HttpOnly cookie',
      meAfterRestart.status === 200 && meAfterRestart.data.user.name === 'Ananya S Rao');

    const ovAfterRestart = (await req(BASE2, 'GET', '/api/lms/overview', undefined, { cookie: cookieA })).data;
    const gradedAsg = ovAfterRestart.assignments.find(a => a.id === firstAsgId);
    const dsaQuiz = ovAfterRestart.quizzes.find(q => q.id === 'cie2-perm-q1');
    const dbmsCourse = ovAfterRestart.courses.find(c => c.code === 'DBMS26');
    const earnedAfterRestart = new Set(ovAfterRestart.achievements.filter(a => a.earned).map(a => a.code));
    T('All XP, courses, progress, graded assignments, quizzes, achievements, and notifications persist after restart',
      ovAfterRestart.xp === preRestartXp &&
      ovAfterRestart.courses.find(c => c.code === 'ES').pct === 100 &&
      Boolean(dbmsCourse && dbmsCourse.lessonCount === 3 && dbmsCourse.pct === 100) &&
      gradedAsg.mySubmission.grade === 96 &&
      gradedAsg.mySubmission.feedback === 'Clear complexity proofs.' &&
      dsaQuiz.attemptStatus === 'submitted' &&
      dsaQuiz.scorePct === 100 &&
      earnedAfterRestart.has('course_master') &&
      earnedAfterRestart.has('quiz_ace') &&
      earnedAfterRestart.has('assignment_pro')
    );

    // 12. Password change & Logout
    r = await req(BASE2, 'POST', '/api/auth/password', { currentPassword: 'StrongPassword123', newPassword: 'UpdatedPassword456' }, { cookie: cookieA });
    T('Password changed securely with Argon2id', r.status === 200);
    T('Old password rejected after change (401)', (await req(BASE2, 'POST', '/api/auth/login', { email: 'ananya@bmsce.ac.in', password: 'StrongPassword123' })).status === 401);
    T('New password accepted after change (200)', (await req(BASE2, 'POST', '/api/auth/login', { email: 'ananya@bmsce.ac.in', password: 'UpdatedPassword456' })).status === 200);

    const lo = await req(BASE2, 'POST', '/api/auth/logout', {}, { cookie: cookieA });
    T('Logout clears session cookie', lo.status === 200 && lo.setCookie.includes('Max-Age=0'));
    T('Logged-out session rejected on /api/me (401)', (await req(BASE2, 'GET', '/api/me', undefined, { cookie: cookieA })).status === 401);
    T('Logged-out session rejected on /api/lms/overview (401)', (await req(BASE2, 'GET', '/api/lms/overview', undefined, { cookie: cookieA })).status === 401);

    // 13. Security headers, dotfile protection, health DB flag & email outbox / password reset
    const hRes = await fetch(BASE2 + '/api/health');
    const hJson = await hRes.json();
    T('Health endpoint verifies DB connectivity and sends security headers',
      hRes.status === 200 && hJson.ok === true && hJson.db === true &&
      hRes.headers.get('x-content-type-options') === 'nosniff' &&
      hRes.headers.get('x-frame-options') === 'DENY' &&
      Boolean(hRes.headers.get('content-security-policy'))
    );
    const idxRes = await fetch(BASE2 + '/');
    T('Static HTML sends security headers',
      idxRes.status === 200 && idxRes.headers.get('x-frame-options') === 'DENY' &&
      Boolean(idxRes.headers.get('content-security-policy'))
    );
    T('Server source and dotfiles blocked (404)',
      (await fetch(BASE2 + '/server/db.js')).status === 404 &&
      (await fetch(BASE2 + '/.gitignore')).status === 404 &&
      (await fetch(BASE2 + '/.env')).status === 404
    );

    const forgotRes = await req(BASE2, 'POST', '/api/auth/forgot', { email: 'ananya@bmsce.ac.in' });
    const outboxFiles = fs.readdirSync(path.join(tmpDir, 'outbox')).filter(f => f.endsWith('.eml'));
    const resetEml = outboxFiles.map(f => fs.readFileSync(path.join(tmpDir, 'outbox', f), 'utf8')).find(txt => txt.includes('Reset your BMSCE LMS password'));
    const tokMatch = resetEml && /#reset\?token=([a-f0-9]{64})/.exec(resetEml);
    T('Welcome & password reset emails queued in outbox with valid token',
      forgotRes.status === 200 && outboxFiles.length >= 2 && Boolean(tokMatch)
    );
    if (tokMatch) {
      const rTok = tokMatch[1];
      T('Reset token verifies cleanly', (await req(BASE2, 'POST', '/api/auth/reset/verify', { token: rTok })).status === 200);
      const rDone = await req(BASE2, 'POST', '/api/auth/reset', { token: rTok, password: 'ResetPassword789' });
      T('Password reset succeeds and logs in with new password',
        rDone.status === 200 &&
        (await req(BASE2, 'POST', '/api/auth/login', { email: 'ananya@bmsce.ac.in', password: 'ResetPassword789' })).status === 200
      );
      T('Reset token is single-use (replay rejected 400)', (await req(BASE2, 'POST', '/api/auth/reset/verify', { token: rTok })).status === 400);
    }
  } finally {
    await stopServerProcess(srv);
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (e) {}
  }

  console.log(`\nDatabase-backed LMS & Auth tests: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
