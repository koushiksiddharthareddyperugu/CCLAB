'use strict';
/**
 * Integration tests for Global Mandatory Safe Exam Browser (SEB) enforcement across CCLAB LMS.
 * Verifies:
 *  - Global mandatory SEB across ALL SEE contests, ALL CIE contests, coding contests, and ALL MCQs
 *  - Future newly created contests automatically inherit mandatory SEB protection
 *  - Ordinary LMS pages/APIs (dashboard overview, courses, assignments, profile, contest overview) work in normal browsers
 *  - Standard browsers & User-Agent spoofing rejected (403) on ALL exam entry, MCQ, run, custom, submit, events, finish endpoints
 *  - Problem statements/examples/starters stripped in unverified Chrome responses
 *  - Admins cannot disable mandatory SEB (400), but can manage BEKs, permitted versions, .seb client flags, and view audit logs
 *  - Cryptographic Config Key + Browser Exam Key (BEK) verification, WKWebView JS API fallback, session binding, reconnection, and expiry
 */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'lms-seb-global-test-'));
process.env.DATA_DIR = DATA_DIR;
process.env.PORT = '0';
process.env.NODE_ENV = 'test';

const { server, ready } = require('./server');
const { db } = require('./db');
const seb = require('./seb');

let BASE = '';
let passed = 0, failed = 0;

function extractCookies(res) {
  const sc = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
  return sc.map(s => s.split(';')[0]).join('; ');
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
  return { ok: res.ok, status: res.status, headers: res.headers, data, text };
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

(async () => {
  await ready;
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  BASE = `http://127.0.0.1:${server.address().port}`;
  const sebUa = 'Mozilla/5.0 (Windows NT 10.0) SEB/3.10.3';
  const chromeUa = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/134.0.0.0 Safari/537.36';

  let adminCookie = '', stuCookie = '', sebCookie = '';
  const sampleBek = seb.sha256Hex('official-seb-binary-bek-secret-key-01');
  const targetCid = 'see3-ak-jan2027';
  let targetComputedCk = '';

  await check('Health endpoint confirms global mandatory SEB & logins work', async () => {
    const h = await req('GET', '/api/health');
    assert.strictEqual(h.status, 200);
    assert.strictEqual(h.data.sebRequired, true);

    const a = await req('POST', '/api/auth/login', { email: 'admin@bmsce.ac.in', password: process.env.DEFAULT_ADMIN_PASSWORD || 'Admin@123' });
    assert.strictEqual(a.status, 200);
    adminCookie = extractCookies(a);

    const s = await req('POST', '/api/auth/login', { email: 'rishitha@bmsce.ac.in', password: process.env.DEFAULT_DEMO_PASSWORD || 'Student@123' });
    assert.strictEqual(s.status, 200);
    stuCookie = extractCookies(s);
  });

  await check('Normal LMS dashboard, courses, assignments, contests overview, and quizzes list work in ordinary Chrome', async () => {
    for (const p of ['/api/lms/overview', '/api/courses', '/api/assignments', '/api/contests', '/api/quizzes', '/api/leaderboard/xp']) {
      const r = await req('GET', p, undefined, { Cookie: stuCookie, 'User-Agent': chromeUa });
      assert.strictEqual(r.status, 200, `${p} should work in Chrome`);
    }
    const lst = await req('GET', '/api/contests', undefined, { Cookie: stuCookie, 'User-Agent': chromeUa });
    assert(lst.data.contests.every(c => c.seb && c.seb.required === true), 'Every contest must require SEB');

    const qz = await req('GET', '/api/quizzes', undefined, { Cookie: stuCookie, 'User-Agent': chromeUa });
    assert.strictEqual(qz.data.globalMandatorySeb, true);
    assert(qz.data.quizzes.every(q => q.sebRequired === true), 'Every MCQ quiz must require SEB');
  });

  await check('EVERY SEE, CIE, coding contest, and standalone/paired MCQ quiz blocks Chrome & UA-only spoofing (403)', async () => {
    const contestIds = ['cie1', 'cie2', 'cie3-ak', 'cie3-lv', 'see3-ak-jan2027', 'see3-lv-jan2027', 'cie3-lv-jan2027'];
    for (const cid of contestIds) {
      const rChrome = await req('POST', `/api/contests/${cid}/enter`, {}, { Cookie: stuCookie, 'User-Agent': chromeUa });
      assert.strictEqual(rChrome.status, 403, `${cid} must block Chrome`);
      const rSpoof = await req('POST', `/api/contests/${cid}/enter`, {}, { Cookie: stuCookie, 'User-Agent': sebUa });
      assert.strictEqual(rSpoof.status, 403, `${cid} must reject UA-only spoofing`);
    }
    for (const qid of ['practice-01', 'cie2-perm-q1', 'cie3-batch-q1', 'see3-ak-jan2027']) {
      const qBlock = await req('POST', `/api/quizzes/${qid}/start`, { attemptKey: 'standalone' }, { Cookie: stuCookie, 'User-Agent': chromeUa });
      assert.strictEqual(qBlock.status, 403, `Quiz ${qid} must block Chrome`);
      const qSpoof = await req('POST', `/api/quizzes/${qid}/start`, { attemptKey: 'standalone' }, { Cookie: stuCookie, 'User-Agent': sebUa });
      assert.strictEqual(qSpoof.status, 403, `Quiz ${qid} must reject UA-only spoofing`);
    }
  });

  await check('Newly created future contest automatically inherits mandatory SEB protection', async () => {
    db.prepare("INSERT INTO contests(id,title,duration_ms,max_subs,participants,status,info_json) VALUES('future-exam-2028','Future Test Contest 2028',3600000,5,10,'live','{}')").run();
    const lst = await req('GET', '/api/contests', undefined, { Cookie: stuCookie, 'User-Agent': chromeUa });
    const fc = lst.data.contests.find(c => c.id === 'future-exam-2028');
    assert(fc && fc.seb && fc.seb.required === true);
    const entBlocked = await req('POST', '/api/contests/future-exam-2028/enter', {}, { Cookie: stuCookie, 'User-Agent': chromeUa });
    assert.strictEqual(entBlocked.status, 403);
  });

  await check('RBAC & Admin policy: Student blocked (403); Admin CANNOT disable mandatory SEB (400)', async () => {
    assert.strictEqual((await req('GET', '/api/admin/contests', undefined, { Cookie: stuCookie })).status, 403);
    assert.strictEqual((await req('PATCH', `/api/admin/contests/${targetCid}/seb`, { requireBek: true }, { Cookie: stuCookie })).status, 403);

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
  });

  await check('Standalone quiz .seb config & cryptographic quiz verification/submission work inside SEB', async () => {
    const qCfg = await req('GET', '/api/seb-config?quiz=practice-01');
    assert.strictEqual(qCfg.status, 200);
    assert(qCfg.text.includes(`<key>startURL</key><string>${BASE}/#quiz/practice-01</string>`));
    const qCk = seb.computeConfigKey(`${BASE}/#quiz/practice-01`, {});
    const qHeaders = (p) => ({
      Cookie: stuCookie,
      'User-Agent': sebUa,
      'X-SafeExamBrowser-ConfigKeyHash': seb.sha256Hex(BASE + p + qCk)
    });
    const st = await req('POST', '/api/quizzes/practice-01/start', { attemptKey: 'standalone' }, qHeaders('/api/quizzes/practice-01/start'));
    assert.strictEqual(st.status, 200);
    assert(st.data.questions.length > 0);
    const sv = await req('POST', '/api/quizzes/practice-01/save', { attemptKey: st.data.attempt.attemptKey, answers: [0], currentIdx: 1 }, qHeaders('/api/quizzes/practice-01/save'));
    assert.strictEqual(sv.status, 200);
    const sb = await req('POST', '/api/quizzes/practice-01/submit', { attemptKey: st.data.attempt.attemptKey, answers: new Array(st.data.questions.length).fill(0) }, qHeaders('/api/quizzes/practice-01/submit'));
    assert.strictEqual(sb.status, 200);
  });

  await check('Reject forged ConfigKeyHash, wrong BEK, and disallowed SEB version', async () => {
    const enterPath = `/api/contests/${targetCid}/enter`;
    assert.strictEqual((await req('POST', enterPath, {}, {
      Cookie: stuCookie, 'User-Agent': sebUa,
      'X-SafeExamBrowser-ConfigKeyHash': '0'.repeat(64),
      'X-SafeExamBrowser-RequestHash': seb.sha256Hex(BASE + enterPath + sampleBek)
    })).status, 403);
    assert.strictEqual((await req('POST', enterPath, {}, {
      Cookie: stuCookie, 'User-Agent': sebUa,
      'X-SafeExamBrowser-ConfigKeyHash': seb.sha256Hex(BASE + enterPath + targetComputedCk),
      'X-SafeExamBrowser-RequestHash': 'f'.repeat(64)
    })).status, 403);
    assert.strictEqual((await req('POST', enterPath, {}, {
      Cookie: stuCookie, 'User-Agent': 'Mozilla/5.0 SEB/2.4.1',
      'X-SafeExamBrowser-ConfigKeyHash': seb.sha256Hex(BASE + enterPath + targetComputedCk),
      'X-SafeExamBrowser-RequestHash': seb.sha256Hex(BASE + enterPath + sampleBek)
    })).status, 403);
  });

  await check('Verified SEB CK + BEK blocked before 08:30 AM IST, then allowed during A-K exam window — Chrome stripped/blocked', async () => {
    const sebHeadersFor = (p) => ({
      Cookie: stuCookie,
      'User-Agent': sebUa,
      'X-SafeExamBrowser-ConfigKeyHash': seb.sha256Hex(BASE + p + targetComputedCk),
      'X-SafeExamBrowser-RequestHash': seb.sha256Hex(BASE + p + sampleBek)
    });

    process.env.LMS_TEST_NOW_MS = String(Date.parse('2027-01-02T08:00:00+05:30'));
    const earlyEnt = await req('POST', `/api/contests/${targetCid}/enter`, {}, sebHeadersFor(`/api/contests/${targetCid}/enter`));
    assert.strictEqual(earlyEnt.status, 403, 'Verified SEB must still respect 08:30 AM IST start time');

    process.env.LMS_TEST_NOW_MS = String(Date.parse('2027-01-02T09:00:00+05:30'));
    const ent = await req('POST', `/api/contests/${targetCid}/enter`, {}, sebHeadersFor(`/api/contests/${targetCid}/enter`));
    assert.strictEqual(ent.status, 200);
    assert.strictEqual(ent.data.contest.seb.verified, true);
    assert(ent.data.problems[0].description);
    const firstPid = ent.data.problems[0].id;
    const sc = extractCookies(ent);
    sebCookie = 'bmsce_seb=' + /bmsce_seb=([^;]+)/.exec(sc)[1];

    // Secrets never exposed to student
    assert(!JSON.stringify(ent.data).includes(targetComputedCk));
    assert(!JSON.stringify(ent.data).includes(sampleBek));

    // Chrome on live attempt cannot read questions or call finish/events/run
    const chromeDetail = await req('GET', `/api/contests/${targetCid}`, undefined, { Cookie: stuCookie, 'User-Agent': chromeUa });
    assert.strictEqual(chromeDetail.status, 200);
    assert.strictEqual(chromeDetail.data.contest.seb.verified, false);
    assert.strictEqual(chromeDetail.data.problems[0].locked, true);
    assert(!chromeDetail.data.problems[0].description);
    assert.strictEqual((await req('POST', `/api/contests/${targetCid}/problems/${firstPid}/run`, { language: 'PYTHON', code: 'print(1)' }, { Cookie: stuCookie, 'User-Agent': chromeUa })).status, 403);
    assert.strictEqual((await req('POST', `/api/contests/${targetCid}/events`, { type: 'tab' }, { Cookie: stuCookie, 'User-Agent': chromeUa })).status, 403);
    assert.strictEqual((await req('POST', `/api/contests/${targetCid}/finish`, {}, { Cookie: stuCookie, 'User-Agent': chromeUa })).status, 403);

    // Paired quiz, custom run, sample run, submit, events all work inside SEB
    assert.strictEqual((await req('POST', `/api/quizzes/${targetCid}/start`, { attemptKey: String(ent.data.attempt.startedAt) }, sebHeadersFor(`/api/quizzes/${targetCid}/start`))).status, 200);
    assert.strictEqual((await req('POST', `/api/contests/${targetCid}/problems/${firstPid}/custom`, { language: 'PYTHON', code: 'print(42)', input: '' }, sebHeadersFor(`/api/contests/${targetCid}/problems/${firstPid}/custom`))).data.stdout.trim(), '42');
    assert.strictEqual((await req('POST', `/api/contests/${targetCid}/problems/${firstPid}/run`, { language: 'PYTHON', code: 'print(0)' }, sebHeadersFor(`/api/contests/${targetCid}/problems/${firstPid}/run`))).status, 200);
    assert.strictEqual((await req('POST', `/api/contests/${targetCid}/problems/${firstPid}/submit`, { language: 'PYTHON', code: 'print(0)' }, sebHeadersFor(`/api/contests/${targetCid}/problems/${firstPid}/submit`))).status, 200);
    assert.strictEqual((await req('POST', `/api/contests/${targetCid}/events`, { type: 'blur' }, sebHeadersFor(`/api/contests/${targetCid}/events`))).status, 200);
  });

  await check('WKWebView JS API verification + bound cookie reconnection + session expiry + audit logs', async () => {
    const pageUrl = BASE + '/';
    const vRes = await req('POST', `/api/contests/${targetCid}/seb-verify`, {
      pageUrl,
      configKeyHash: seb.sha256Hex(pageUrl + targetComputedCk),
      browserExamKeyHash: seb.sha256Hex(pageUrl + sampleBek)
    }, { Cookie: stuCookie + '; ' + sebCookie, 'User-Agent': sebUa });
    assert.strictEqual(vRes.status, 200);

    // Bound cookie reconnect survives temporary header absence
    const reconn = await req('GET', `/api/contests/${targetCid}`, undefined, { Cookie: stuCookie + '; ' + sebCookie, 'User-Agent': sebUa });
    assert.strictEqual(reconn.data.contest.seb.verified, true);

    // Expired session rejected
    db.prepare('UPDATE seb_sessions SET expires_at=? WHERE contest_id=?').run(Date.now() - 1000, targetCid);
    const exp = await req('POST', `/api/contests/${targetCid}/problems/A/run`, { language: 'PYTHON', code: 'print(1)' }, { Cookie: stuCookie + '; ' + sebCookie, 'User-Agent': sebUa });
    assert.strictEqual(exp.status, 403);
    assert(exp.data.error.toLowerCase().includes('expired'));

    const audit = await req('GET', `/api/admin/seb/audit?contest=${targetCid}`, undefined, { Cookie: adminCookie });
    assert.strictEqual(audit.status, 200);
    assert(audit.data.logs.some(l => l.status === 'verified'));
    assert(audit.data.logs.some(l => l.status === 'denied'));
    assert(audit.data.logs.some(l => l.status === 'expired'));
  });

  await new Promise(r => server.close(r));
  delete process.env.LMS_TEST_NOW_MS;
  try { db.close(); } catch (e) {}
  try { fs.rmSync(DATA_DIR, { recursive: true, force: true }); } catch (e) {}
  console.log(`\nGlobal Mandatory SEB tests: ${passed} passed, ${failed} failed\n`);
  if (failed) process.exit(1);
})();
