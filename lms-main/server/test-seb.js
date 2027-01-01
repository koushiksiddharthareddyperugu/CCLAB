'use strict';
/**
 * Integration tests for Global Mandatory Safe Exam Browser (SEB) enforcement across BMSCE LMS.
 * Verifies:
 *  - Global mandatory SEB across ALL SEE contests, ALL CIE contests, coding contests, and ALL MCQs
 *  - Independent per-contest/quiz SEB cookies (no overwriting across contexts)
 *  - Logout clears LMS + all SEB cookies and revokes matching server sessions without affecting other students
 *  - Async SEB WKWebView JS API timing (captureSebJsKeys / ensureSebJsKeys), caching, error, and timeout handling
 *  - Cross-student and cross-contest SEB session isolation
 *  - Respects actual configured enforceWindow policy (see3-ak-jan2027 has enforceWindow: false intentionally)
 *  - Reports tests requiring unavailable judge runtimes (e.g., Python 3) as SKIPPED instead of false failures
 */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');

const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'lms-seb-global-test-'));
process.env.DATA_DIR = DATA_DIR;
process.env.PORT = '0';
process.env.NODE_ENV = 'test';

const { server, ready } = require('./server');
const { db } = require('./db');
const seb = require('./seb');
const J = require('./judge');
const RUNTIMES = J.detect();

let BASE = '';
let passed = 0, failed = 0, skipped = 0;

function getSetCookies(res) {
  return res.headers.getSetCookie ? res.headers.getSetCookie() : [];
}

function extractCookiePairs(res) {
  const out = {};
  for (const sc of getSetCookies(res)) {
    const first = sc.split(';')[0];
    const eq = first.indexOf('=');
    if (eq > 0) out[first.slice(0, eq).trim()] = first.slice(eq + 1).trim();
  }
  return out;
}

function cookieHeader(map) {
  return Object.entries(map).filter(([, v]) => v !== '').map(([k, v]) => `${k}=${v}`).join('; ');
}

function sebCookieName(cid) {
  return 'bmsce_seb_' + seb.sha256Hex(String(cid || '__global__')).slice(0, 16);
}

async function req(method, urlPath, body, headers = {}) {
  const res = await fetch(BASE + urlPath, {
    method,
    headers: Object.assign({ 'Content-Type': 'application/json' }, headers),
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const text = await res.text();
  let data = {};
  try { data = JSON.parse(text); } catch (e) { data = { raw: text }; }
  return { ok: res.ok, status: res.status, headers: res.headers, setCookies: getSetCookies(res), cookies: extractCookiePairs(res), data, text };
}

async function check(name, fn) {
  try {
    await fn();
    console.log('  ok  ', name);
    passed++;
  } catch (e) {
    console.error('  FAIL', name, '->', e && e.stack || e);
    failed++;
  }
}

function skip(name, reason) {
  console.log('  SKIP', name, `(${reason})`);
  skipped++;
}

function loadAuthJsHarness({ updateKeysImpl, fetchImpl, initialUrl }) {
  const authSrc = fs.readFileSync(path.join(__dirname, '..', 'auth.js'), 'utf8');
  const store = new Map();
  const win = {
    location: { href: initialUrl || (BASE + '/#contests'), hash: '#contests' },
    localStorage: {
      getItem: k => store.has(k) ? store.get(k) : null,
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: k => store.delete(k)
    },
    sessionStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    document: {
      documentElement: { getAttribute: () => 'light' },
      getElementById: () => null,
      querySelector: () => null,
      querySelectorAll: () => []
    },
    addEventListener: () => {},
    setTimeout,
    clearTimeout,
    fetch: fetchImpl,
    TOK: { get: () => 'cookie', set: () => {}, clear: () => {} },
    P: {},
    ico: () => '',
    brandIco: () => '',
    render: () => {},
    ROUTE: 'contests'
  };
  if (updateKeysImpl) {
    win.SafeExamBrowser = { security: { updateKeys: updateKeysImpl } };
  }
  win.window = win;
  const ctx = vm.createContext(win);
  // Stub trailing setTimeout(()=>AUTH.boot(),0) side effect by keeping AUTH.boot safe
  vm.runInContext(authSrc.replace(/setTimeout\(\(\)=>AUTH\.boot\(\),0\);/, ''), ctx, { filename: 'auth.js' });
  return win;
}

(async () => {
  await ready;
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  BASE = `http://127.0.0.1:${server.address().port}`;
  const sebUa = 'Mozilla/5.0 (Windows NT 10.0) SEB/3.10.3';
  const chromeUa = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/134.0.0.0 Safari/537.36';

  let adminCookie = '', stuACookies = {}, stuBCookies = {};
  const sampleBek = seb.sha256Hex('official-seb-binary-bek-secret-key-01');
  const targetCid = 'see3-ak-jan2027';
  const secondCid = 'cie2';
  const quizId = 'practice-01';
  let targetComputedCk = '';
  let secondComputedCk = '';
  let quizComputedCk = '';

  await check('Health endpoint confirms global mandatory SEB & logins work for Student A, Student B, and Admin', async () => {
    const h = await req('GET', '/api/health');
    assert.strictEqual(h.status, 200);
    assert.strictEqual(h.data.sebRequired, true);

    const a = await req('POST', '/api/auth/login', { email: 'admin@bmsce.ac.in', password: process.env.DEFAULT_ADMIN_PASSWORD || 'Admin@123' });
    assert.strictEqual(a.status, 200);
    adminCookie = cookieHeader({ lms_session: a.cookies.lms_session });

    const sA = await req('POST', '/api/auth/login', { email: 'koushiksiddhartha.cs24@bmsce.ac.in', password: process.env.INITIAL_STUDENT_PASSWORD || 'cc@12345' });
    assert.strictEqual(sA.status, 200);
    assert.strictEqual(sA.data.user.mustChangePassword, false);
    stuACookies = { lms_session: sA.cookies.lms_session };

    const sB = await req('POST', '/api/auth/login', { email: 'rakeshps.cs24@bmsce.ac.in', password: process.env.INITIAL_STUDENT_PASSWORD || 'cc@12345' });
    assert.strictEqual(sB.status, 200);
    assert.strictEqual(sB.data.user.mustChangePassword, false);
    stuBCookies = { lms_session: sB.cookies.lms_session };
  });

  await check('Normal LMS dashboard, courses, assignments, contests overview, and quizzes list work in ordinary Chrome', async () => {
    for (const p of ['/api/lms/overview', '/api/courses', '/api/assignments', '/api/contests', '/api/quizzes', '/api/leaderboard/xp']) {
      const r = await req('GET', p, undefined, { Cookie: cookieHeader(stuACookies), 'User-Agent': chromeUa });
      assert.strictEqual(r.status, 200, `${p} should work in Chrome`);
    }
    const lst = await req('GET', '/api/contests', undefined, { Cookie: cookieHeader(stuACookies), 'User-Agent': chromeUa });
    assert(lst.data.contests.every(c => c.seb && c.seb.required === true), 'Every contest must require SEB');

    const qz = await req('GET', '/api/quizzes', undefined, { Cookie: cookieHeader(stuACookies), 'User-Agent': chromeUa });
    assert.strictEqual(qz.data.globalMandatorySeb, true);
    assert(qz.data.quizzes.every(q => q.sebRequired === true), 'Every MCQ quiz must require SEB');
  });

  await check('EVERY SEE, CIE, coding contest, and standalone/paired MCQ quiz blocks Chrome & UA-only spoofing (403)', async () => {
    const contestIds = ['cie1', 'cie2', 'cie3-ak', 'cie3-lv', 'see3-ak-jan2027', 'see3-lv-jan2027', 'cie3-lv-jan2027'];
    for (const cid of contestIds) {
      const rChrome = await req('POST', `/api/contests/${cid}/enter`, {}, { Cookie: cookieHeader(stuACookies), 'User-Agent': chromeUa });
      assert.strictEqual(rChrome.status, 403, `${cid} must block Chrome`);
      const rSpoof = await req('POST', `/api/contests/${cid}/enter`, {}, { Cookie: cookieHeader(stuACookies), 'User-Agent': sebUa });
      assert.strictEqual(rSpoof.status, 403, `${cid} must reject UA-only spoofing`);
    }
    for (const qid of ['practice-01', 'cie2-perm-q1', 'cie3-batch-q1', 'see3-ak-jan2027']) {
      const qBlock = await req('POST', `/api/quizzes/${qid}/start`, { attemptKey: 'standalone' }, { Cookie: cookieHeader(stuACookies), 'User-Agent': chromeUa });
      assert.strictEqual(qBlock.status, 403, `Quiz ${qid} must block Chrome`);
      const qSpoof = await req('POST', `/api/quizzes/${qid}/start`, { attemptKey: 'standalone' }, { Cookie: cookieHeader(stuACookies), 'User-Agent': sebUa });
      assert.strictEqual(qSpoof.status, 403, `Quiz ${qid} must reject UA-only spoofing`);
    }
  });

  await check('Newly created future contest automatically inherits mandatory SEB protection', async () => {
    db.prepare("INSERT INTO contests(id,title,duration_ms,max_subs,participants,status,info_json) VALUES('future-exam-2028','Future Test Contest 2028',3600000,5,10,'live','{}')").run();
    const lst = await req('GET', '/api/contests', undefined, { Cookie: cookieHeader(stuACookies), 'User-Agent': chromeUa });
    const fc = lst.data.contests.find(c => c.id === 'future-exam-2028');
    assert(fc && fc.seb && fc.seb.required === true);
    const entBlocked = await req('POST', '/api/contests/future-exam-2028/enter', {}, { Cookie: cookieHeader(stuACookies), 'User-Agent': chromeUa });
    assert.strictEqual(entBlocked.status, 403);
  });

  await check('RBAC & Admin policy: Student blocked (403); Admin CANNOT disable mandatory SEB (400)', async () => {
    assert.strictEqual((await req('GET', '/api/admin/contests', undefined, { Cookie: cookieHeader(stuACookies) })).status, 403);
    assert.strictEqual((await req('PATCH', `/api/admin/contests/${targetCid}/seb`, { requireBek: true }, { Cookie: cookieHeader(stuACookies) })).status, 403);

    const disableAttempt = await req('PATCH', `/api/admin/contests/${targetCid}/seb`, { required: false }, { Cookie: adminCookie });
    assert.strictEqual(disableAttempt.status, 400, 'Disabling global SEB must be rejected with 400');

    const upd = await req('PATCH', `/api/admin/contests/${targetCid}/seb`, {
      proctoring: 'STANDARD',
      permittedVersions: '3.7, 3.8, 3.9, 3.10',
      requireBek: true,
      browserExamKeys: [sampleBek],
      quitPassword: 'QuitExam#99',
      settings: { browserViewMode: 0, showTaskBar: true }
    }, { Cookie: adminCookie });
    assert.strictEqual(upd.status, 200);
    assert.strictEqual(upd.data.contest.mode, 'SEB + Proctored');
    assert.strictEqual(upd.data.contest.seb.required, true);
    targetComputedCk = upd.data.contest.seb.computedConfigKey;
    assert(/^[a-f0-9]{64}$/.test(targetComputedCk));

    secondComputedCk = seb.computeConfigKey(`${BASE}/#contest/${secondCid}`, {});
    quizComputedCk = seb.computeConfigKey(`${BASE}/#quiz/${quizId}`, {});
  });

  await check('Standalone quiz .seb config & cryptographic quiz verification/submission work inside SEB', async () => {
    const qCfg = await req('GET', `/api/seb-config?quiz=${quizId}`);
    assert.strictEqual(qCfg.status, 200);
    assert(qCfg.text.includes(`<key>startURL</key><string>${BASE}/#quiz/${quizId}</string>`));
    const qHeaders = (p) => ({
      Cookie: cookieHeader(stuACookies),
      'User-Agent': sebUa,
      'X-SafeExamBrowser-ConfigKeyHash': seb.sha256Hex(BASE + p + quizComputedCk)
    });
    const st = await req('POST', `/api/quizzes/${quizId}/start`, { attemptKey: 'standalone' }, qHeaders(`/api/quizzes/${quizId}/start`));
    assert.strictEqual(st.status, 200);
    assert(st.data.questions.length > 0);
    const quizCookieName = sebCookieName('quiz:' + quizId);
    assert(st.cookies[quizCookieName], 'Quiz should receive its own scoped SEB cookie');
    Object.assign(stuACookies, { [quizCookieName]: st.cookies[quizCookieName] });

    const sv = await req('POST', `/api/quizzes/${quizId}/save`, { attemptKey: st.data.attempt.attemptKey, answers: [0], currentIdx: 1 }, qHeaders(`/api/quizzes/${quizId}/save`));
    assert.strictEqual(sv.status, 200);
    const sb = await req('POST', `/api/quizzes/${quizId}/submit`, { attemptKey: st.data.attempt.attemptKey, answers: new Array(st.data.questions.length).fill(0) }, qHeaders(`/api/quizzes/${quizId}/submit`));
    assert.strictEqual(sb.status, 200);
  });

  await check('Reject forged ConfigKeyHash, wrong BEK, and disallowed SEB version', async () => {
    const enterPath = `/api/contests/${targetCid}/enter`;
    assert.strictEqual((await req('POST', enterPath, {}, {
      Cookie: cookieHeader(stuACookies), 'User-Agent': sebUa,
      'X-SafeExamBrowser-ConfigKeyHash': '0'.repeat(64),
      'X-SafeExamBrowser-RequestHash': seb.sha256Hex(BASE + enterPath + sampleBek)
    })).status, 403);
    assert.strictEqual((await req('POST', enterPath, {}, {
      Cookie: cookieHeader(stuACookies), 'User-Agent': sebUa,
      'X-SafeExamBrowser-ConfigKeyHash': seb.sha256Hex(BASE + enterPath + targetComputedCk),
      'X-SafeExamBrowser-RequestHash': 'f'.repeat(64)
    })).status, 403);
    assert.strictEqual((await req('POST', enterPath, {}, {
      Cookie: cookieHeader(stuACookies), 'User-Agent': 'Mozilla/5.0 SEB/2.4.1',
      'X-SafeExamBrowser-ConfigKeyHash': seb.sha256Hex(BASE + enterPath + targetComputedCk),
      'X-SafeExamBrowser-RequestHash': seb.sha256Hex(BASE + enterPath + sampleBek)
    })).status, 403);
  });

  let firstPid = 'A';
  await check('Configured enforceWindow policy respected on see3-ak-jan2027 (enforceWindow: false) — Chrome stripped/blocked', async () => {
    const cRow = db.prepare('SELECT info_json FROM contests WHERE id=?').get(targetCid);
    const info = JSON.parse(cRow.info_json || '{}');
    const enforceWin = Boolean(info.schedule && info.schedule.enforceWindow);
    assert.strictEqual(enforceWin, false, 'see3-ak-jan2027 intentionally keeps enforceWindow=false');

    const sebHeadersFor = (p) => ({
      Cookie: cookieHeader(stuACookies),
      'User-Agent': sebUa,
      'X-SafeExamBrowser-ConfigKeyHash': seb.sha256Hex(BASE + p + targetComputedCk),
      'X-SafeExamBrowser-RequestHash': seb.sha256Hex(BASE + p + sampleBek)
    });

    process.env.LMS_TEST_NOW_MS = String(Date.parse('2027-01-02T08:00:00+05:30'));
    const ent = await req('POST', `/api/contests/${targetCid}/enter`, {}, sebHeadersFor(`/api/contests/${targetCid}/enter`));
    assert.strictEqual(ent.status, 200, 'Verified SEB should enter immediately when enforceWindow=false');
    assert.strictEqual(ent.data.contest.seb.verified, true);
    assert.strictEqual(ent.data.contest.scheduleState.enforced, false);
    assert(ent.data.problems[0].description);
    firstPid = ent.data.problems[0].id;

    const ckNameA = sebCookieName(targetCid);
    assert(/^bmsce_seb_[a-f0-9]{16}$/.test(ckNameA));
    assert(/^[a-f0-9]{48}$/.test(ent.cookies[ckNameA] || ''), 'Scoped contest SEB cookie must be set with 48-hex SID');
    const scHdrA = ent.setCookies.find(s => s.startsWith(ckNameA + '='));
    assert(scHdrA && scHdrA.includes('HttpOnly') && scHdrA.includes('Path=/') && scHdrA.includes('SameSite=Lax'));
    stuACookies[ckNameA] = ent.cookies[ckNameA];

    // Secrets never exposed to student
    assert(!JSON.stringify(ent.data).includes(targetComputedCk));
    assert(!JSON.stringify(ent.data).includes(sampleBek));

    // Chrome without SEB cookie/headers cannot read questions or call finish/events/run
    const lmsOnly = cookieHeader({ lms_session: stuACookies.lms_session });
    const chromeDetail = await req('GET', `/api/contests/${targetCid}`, undefined, { Cookie: lmsOnly, 'User-Agent': chromeUa });
    assert.strictEqual(chromeDetail.status, 200);
    assert.strictEqual(chromeDetail.data.contest.seb.verified, false);
    assert.strictEqual(chromeDetail.data.problems[0].locked, true);
    assert(!chromeDetail.data.problems[0].description);
    assert.strictEqual((await req('POST', `/api/contests/${targetCid}/problems/${firstPid}/run`, { language: 'PYTHON', code: 'print(1)' }, { Cookie: lmsOnly, 'User-Agent': chromeUa })).status, 403);
    assert.strictEqual((await req('POST', `/api/contests/${targetCid}/events`, { type: 'tab' }, { Cookie: lmsOnly, 'User-Agent': chromeUa })).status, 403);
    assert.strictEqual((await req('POST', `/api/contests/${targetCid}/finish`, {}, { Cookie: lmsOnly, 'User-Agent': chromeUa })).status, 403);

    // Paired quiz and events work inside SEB
    assert.strictEqual((await req('POST', `/api/quizzes/${targetCid}/start`, { attemptKey: String(ent.data.attempt.startedAt) }, sebHeadersFor(`/api/quizzes/${targetCid}/start`))).status, 200);
    assert.strictEqual((await req('POST', `/api/contests/${targetCid}/events`, { type: 'blur' }, sebHeadersFor(`/api/contests/${targetCid}/events`))).status, 200);

    delete process.env.LMS_TEST_NOW_MS;
  });

  if (RUNTIMES.PYTHON) {
    await check('Python judge execution inside verified SEB', async () => {
      const sebHeadersFor = (p) => ({
        Cookie: cookieHeader(stuACookies),
        'User-Agent': sebUa,
        'X-SafeExamBrowser-ConfigKeyHash': seb.sha256Hex(BASE + p + targetComputedCk),
        'X-SafeExamBrowser-RequestHash': seb.sha256Hex(BASE + p + sampleBek)
      });
      const cus = await req('POST', `/api/contests/${targetCid}/problems/${firstPid}/custom`, { language: 'PYTHON', code: 'print(42)', input: '' }, sebHeadersFor(`/api/contests/${targetCid}/problems/${firstPid}/custom`));
      assert.strictEqual(cus.data.stdout.trim(), '42');
      assert.strictEqual((await req('POST', `/api/contests/${targetCid}/problems/${firstPid}/run`, { language: 'PYTHON', code: 'print(0)' }, sebHeadersFor(`/api/contests/${targetCid}/problems/${firstPid}/run`))).status, 200);
      assert.strictEqual((await req('POST', `/api/contests/${targetCid}/problems/${firstPid}/submit`, { language: 'PYTHON', code: 'print(0)' }, sebHeadersFor(`/api/contests/${targetCid}/problems/${firstPid}/submit`))).status, 200);
    });
  } else {
    skip('Python judge custom/run/submit inside verified SEB', 'missing dependency: Python 3');
  }

  await check('A. Multiple independent SEB sessions coexist (Contest A + Contest B + Quiz)', async () => {
    const ckNameA = sebCookieName(targetCid);
    const ckNameB = sebCookieName(secondCid);
    const ckNameQ = sebCookieName('quiz:' + quizId);
    assert.notStrictEqual(ckNameA, ckNameB);
    assert.notStrictEqual(ckNameA, ckNameQ);
    assert.notStrictEqual(ckNameB, ckNameQ);

    // Verify Contest B (cie2)
    const entB = await req('POST', `/api/contests/${secondCid}/enter`, {}, {
      Cookie: cookieHeader(stuACookies),
      'User-Agent': sebUa,
      'X-SafeExamBrowser-ConfigKeyHash': seb.sha256Hex(BASE + `/api/contests/${secondCid}/enter` + secondComputedCk)
    });
    assert.strictEqual(entB.status, 200);
    assert(entB.cookies[ckNameB], 'Contest B must get its own cookie');
    stuACookies[ckNameB] = entB.cookies[ckNameB];
    assert.notStrictEqual(stuACookies[ckNameA], stuACookies[ckNameB]);

    // Verify Contest A, Contest B, and Quiz ALL stay verified using only their cookies (no headers)
    const dA = await req('GET', `/api/contests/${targetCid}`, undefined, { Cookie: cookieHeader(stuACookies), 'User-Agent': sebUa });
    const dB = await req('GET', `/api/contests/${secondCid}`, undefined, { Cookie: cookieHeader(stuACookies), 'User-Agent': sebUa });
    const qList = await req('GET', '/api/quizzes', undefined, { Cookie: cookieHeader(stuACookies), 'User-Agent': sebUa });
    const qEntry = qList.data.quizzes.find(q => q.id === quizId);

    assert.strictEqual(dA.data.contest.seb.verified, true, 'Contest A session must survive verifying Contest B');
    assert.strictEqual(dB.data.contest.seb.verified, true, 'Contest B session must be verified');
    assert.strictEqual(qEntry.sebVerified, true, 'Standalone quiz session must survive verifying Contest A and B');

    // Cookie name safety: untrusted characters in contest id cannot inject cookie names
    const evilId = 'x; Path=/; Evil=1';
    const evilName = sebCookieName(evilId);
    assert(/^bmsce_seb_[a-f0-9]{16}$/.test(evilName));
  });

  await check('D. Cross-student and cross-contest SEB session isolation', async () => {
    const ckNameA = sebCookieName(targetCid);
    const ckNameB = sebCookieName(secondCid);
    const sidA = stuACookies[ckNameA];

    // Student B gets their own verified session on Contest A first (must NOT be affected by Student A's logout later)
    const vB = await req('POST', `/api/contests/${targetCid}/seb-verify`, {}, {
      Cookie: cookieHeader(stuBCookies),
      'User-Agent': sebUa,
      'X-SafeExamBrowser-ConfigKeyHash': seb.sha256Hex(BASE + `/api/contests/${targetCid}/seb-verify` + targetComputedCk),
      'X-SafeExamBrowser-RequestHash': seb.sha256Hex(BASE + `/api/contests/${targetCid}/seb-verify` + sampleBek)
    });
    assert.strictEqual(vB.status, 200);
    stuBCookies[ckNameA] = vB.cookies[ckNameA];
    assert.notStrictEqual(stuBCookies[ckNameA], sidA);

    // Student B trying to replay Student A's cookie or X-SEB-Token must fail
    const hijackCookie = await req('GET', `/api/contests/${targetCid}`, undefined, {
      Cookie: cookieHeader({ lms_session: stuBCookies.lms_session, [ckNameA]: sidA }),
      'User-Agent': sebUa
    });
    assert.strictEqual(hijackCookie.data.contest.seb.verified, false, 'Student B must not reuse Student A cookie');

    const hijackHdr = await req('POST', `/api/contests/${targetCid}/enter`, {}, {
      Cookie: cookieHeader({ lms_session: stuBCookies.lms_session }),
      'X-SEB-Token': sidA,
      'User-Agent': sebUa
    });
    assert.strictEqual(hijackHdr.status, 403, 'Student B must not reuse Student A X-SEB-Token');

    // Cross-contest reuse: Student A cannot use Contest A's SID for Contest B
    const crossContest = await req('GET', `/api/contests/${secondCid}`, undefined, {
      Cookie: cookieHeader({ lms_session: stuACookies.lms_session, [ckNameB]: sidA }),
      'User-Agent': sebUa
    });
    assert.strictEqual(crossContest.data.contest.seb.verified, false, 'Contest A SID must not unlock Contest B');
  });

  await check('B. Logout clears LMS + all SEB cookies, revokes sessions, preserves Student B session', async () => {
    const ckNameA = sebCookieName(targetCid);
    const ckNameB = sebCookieName(secondCid);
    const ckNameQ = sebCookieName('quiz:' + quizId);
    const oldSidA = stuACookies[ckNameA];
    const oldSidB = stuACookies[ckNameB];
    const oldSidQ = stuACookies[ckNameQ];

    const lo = await req('POST', '/api/auth/logout', {}, { Cookie: cookieHeader(stuACookies) });
    assert.strictEqual(lo.status, 200);

    // Confirm LMS cookie and ALL three SEB cookies are cleared with matching Path=/, HttpOnly, SameSite=Lax, Max-Age=0
    for (const name of ['lms_session', ckNameA, ckNameB, ckNameQ]) {
      const hdr = lo.setCookies.find(s => s.startsWith(name + '='));
      assert(hdr, `Expected Set-Cookie clearing ${name}`);
      assert(hdr.includes('Max-Age=0'), `${name} should expire immediately`);
      assert(hdr.includes('Path=/'), `${name} should match Path=/`);
      assert(hdr.includes('HttpOnly'), `${name} should preserve HttpOnly`);
      assert(hdr.includes('SameSite=Lax'), `${name} should preserve SameSite=Lax`);
    }

    // Confirm server rows for Student A are revoked
    for (const sid of [oldSidA, oldSidB, oldSidQ]) {
      const row = db.prepare('SELECT revoked_at FROM seb_sessions WHERE id=?').get(sid);
      assert(row && row.revoked_at != null, `SEB session ${sid} should be revoked on logout`);
    }

    // Confirm Student B's active SEB session is completely untouched
    const bCheck = await req('GET', `/api/contests/${targetCid}`, undefined, { Cookie: cookieHeader(stuBCookies), 'User-Agent': sebUa });
    assert.strictEqual(bCheck.data.contest.seb.verified, true, 'Student B SEB session must remain valid after Student A logout');

    // Student A logs back in and tries to reuse old SEB cookies -> must require fresh SEB verification
    const rel = await req('POST', '/api/auth/login', { email: 'koushiksiddhartha.cs24@bmsce.ac.in', password: process.env.INITIAL_STUDENT_PASSWORD || 'cc@12345' });
    assert.strictEqual(rel.status, 200);
    const freshLms = rel.cookies.lms_session;

    const replayA = await req('GET', `/api/contests/${targetCid}`, undefined, {
      Cookie: cookieHeader({ lms_session: freshLms, [ckNameA]: oldSidA }),
      'User-Agent': sebUa
    });
    assert.strictEqual(replayA.data.contest.seb.verified, false, 'Old Contest A SEB session must not work after logout');
    assert(/revoked/i.test(replayA.data.contest.seb.reason || ''));

    const replayEnter = await req('POST', `/api/contests/${secondCid}/enter`, {}, {
      Cookie: cookieHeader({ lms_session: freshLms, [ckNameB]: oldSidB }),
      'User-Agent': sebUa
    });
    assert.strictEqual(replayEnter.status, 403, 'Old Contest B SEB session must not authorize entry after logout');

    stuACookies = { lms_session: freshLms };
  });

  await check('WKWebView JS API verification + bound cookie reconnection + session expiry + audit logs', async () => {
    const pageUrl = BASE + '/';
    const vRes = await req('POST', `/api/contests/${targetCid}/seb-verify`, {
      pageUrl,
      configKeyHash: seb.sha256Hex(pageUrl + targetComputedCk),
      browserExamKeyHash: seb.sha256Hex(pageUrl + sampleBek)
    }, { Cookie: cookieHeader(stuACookies), 'User-Agent': sebUa });
    assert.strictEqual(vRes.status, 200);
    const ckNameA = sebCookieName(targetCid);
    assert(vRes.cookies[ckNameA]);
    stuACookies[ckNameA] = vRes.cookies[ckNameA];

    // Bound cookie reconnect survives temporary header absence
    const reconn = await req('GET', `/api/contests/${targetCid}`, undefined, { Cookie: cookieHeader(stuACookies), 'User-Agent': sebUa });
    assert.strictEqual(reconn.data.contest.seb.verified, true);

    // Expired session rejected
    db.prepare('UPDATE seb_sessions SET expires_at=? WHERE id=?').run(Date.now() - 1000, stuACookies[ckNameA]);
    const exp = await req('POST', `/api/contests/${targetCid}/problems/${firstPid}/run`, { language: 'PYTHON', code: 'print(1)' }, { Cookie: cookieHeader(stuACookies), 'User-Agent': sebUa });
    assert.strictEqual(exp.status, 403);
    assert(exp.data.error.toLowerCase().includes('expired'));

    const audit = await req('GET', `/api/admin/seb/audit?contest=${targetCid}`, undefined, { Cookie: adminCookie });
    assert.strictEqual(audit.status, 200);
    assert(audit.data.logs.some(l => l.status === 'verified'));
    assert(audit.data.logs.some(l => l.status === 'denied'));
    assert(audit.data.logs.some(l => l.status === 'expired'));
  });

  await check('C. auth.js async SEB JS API timing: waits for delayed updateKeys(), caches keys, handles errors & timeouts', async () => {
    const pageUrl = BASE + '/';
    const ckH = seb.sha256Hex(pageUrl + targetComputedCk);
    const bekH = seb.sha256Hex(pageUrl + sampleBek);

    // 1. Delayed callback: first protected api() call waits and sends keys; second reuses cached keys
    let callCount = 0;
    const seenHeaders = [];
    const wDelay = loadAuthJsHarness({
      initialUrl: pageUrl + '#contest/' + targetCid,
      updateKeysImpl: cb => {
        callCount++;
        setTimeout(() => cb(ckH, bekH), 80);
      },
      fetchImpl: async (url, opts) => {
        seenHeaders.push(opts.headers);
        return { ok: true, status: 200, json: async () => ({ ok: true }) };
      }
    });
    const r1 = await wDelay.api('POST', `/contests/${targetCid}/seb-verify`, {});
    assert.strictEqual(r1.ok, true);
    assert.strictEqual(seenHeaders[0]['X-SEB-JS-CK'], ckH, 'First protected request must wait for delayed CK');
    assert.strictEqual(seenHeaders[0]['X-SEB-JS-BEK'], bekH, 'First protected request must wait for delayed BEK');
    assert.strictEqual(seenHeaders[0]['X-SEB-JS-URL'], pageUrl);
    assert.strictEqual(callCount, 1, 'Should reuse in-flight initialization rather than calling updateKeys twice');

    const r2 = await wDelay.api('GET', `/contests/${targetCid}`);
    assert.strictEqual(r2.ok, true);
    assert.strictEqual(callCount, 1, 'Cached keys should avoid re-calling updateKeys on subsequent requests');

    // Reset clears cached keys
    wDelay.resetSebJsKeys();
    assert.strictEqual(wDelay.SEB_JS_PROOF, null);

    // 2. Error thrown by updateKeys resolves gracefully and does NOT bypass server enforcement
    const wErr = loadAuthJsHarness({
      initialUrl: pageUrl + '#contest/' + targetCid,
      updateKeysImpl: () => { throw new Error('WKWebView bridge unavailable'); },
      fetchImpl: async (url, opts) => {
        return fetch(BASE + url, { method: opts.method, headers: Object.assign({}, opts.headers, { Cookie: cookieHeader({ lms_session: stuACookies.lms_session }), 'User-Agent': sebUa }), body: opts.body });
      }
    });
    const errKeys = await wErr.ensureSebJsKeys({ timeoutMs: 200 });
    assert.strictEqual(errKeys, null);
    const blockedRes = await wErr.api('POST', `/contests/${targetCid}/enter`, {});
    assert.strictEqual(blockedRes.status, 403, 'JS API error must NOT bypass server SEB verification');

    // 3. Timeout when updateKeys never calls back
    const wTo = loadAuthJsHarness({
      initialUrl: pageUrl + '#contests',
      updateKeysImpl: () => { /* never resolves */ },
      fetchImpl: async () => ({ ok: true, status: 200, json: async () => ({}) })
    });
    const t0 = Date.now();
    const toRes = await wTo.captureSebJsKeys({ timeoutMs: 120 });
    assert.strictEqual(toRes, null);
    assert(Date.now() - t0 >= 100 && Date.now() - t0 < 1000, 'Timeout should settle promptly');

    // 4. Normal browser without SafeExamBrowser object resolves immediately
    const wChrome = loadAuthJsHarness({
      initialUrl: pageUrl + '#contests',
      updateKeysImpl: null,
      fetchImpl: async () => ({ ok: true, status: 200, json: async () => ({}) })
    });
    assert.strictEqual(await wChrome.ensureSebJsKeys(), null);
  });

  await new Promise(r => server.close(r));
  delete process.env.LMS_TEST_NOW_MS;
  try { db.close(); } catch (e) {}
  try { fs.rmSync(DATA_DIR, { recursive: true, force: true }); } catch (e) {}
  console.log(`\nGlobal Mandatory SEB tests: ${passed} passed, ${failed} failed, ${skipped} skipped\n`);
  if (failed) process.exit(1);
})();
