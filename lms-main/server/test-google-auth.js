'use strict';
process.env.LMS_DB = ':memory:';

const crypto = require('crypto');
const { server, ready } = require('./server');
const { db, tx } = require('./db');
const googleAuth = require('./google-auth');

let pass = 0, fail = 0;
const T = (name, cond, detail) => {
  if (cond) {
    pass++;
    console.log('  ok  ', name);
  } else {
    fail++;
    console.error('  FAIL', name, detail === undefined ? '' : detail);
  }
};

function signJwt(payload, privateKey, kid = 'test-key-1') {
  const header = { alg: 'RS256', typ: 'JWT', kid };
  const h = Buffer.from(JSON.stringify(header)).toString('base64url');
  const p = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.sign('RSA-SHA256', Buffer.from(`${h}.${p}`, 'utf8'), privateKey).toString('base64url');
  return `${h}.${p}.${sig}`;
}

(async () => {
  await ready;
  await new Promise(r => server.listen(0, r));
  const BASE = 'http://localhost:' + server.address().port;

  // 1. Unconfigured state
  delete process.env.GOOGLE_CLIENT_ID;
  delete process.env.GOOGLE_CLIENT_SECRET;
  let r = await fetch(BASE + '/api/health');
  let j = await r.json();
  T('health reports googleAuthEnabled=false when unset', r.status === 200 && j.googleAuthEnabled === false);

  r = await fetch(BASE + '/api/auth/google', { redirect: 'manual' });
  T('unconfigured /api/auth/google redirects to oauth_error=not_configured',
    r.status === 302 && r.headers.get('location') === '/#login?oauth_error=not_configured');

  // 2. Configured state -> /api/auth/google
  process.env.GOOGLE_CLIENT_ID = 'test-client-id.apps.googleusercontent.com';
  process.env.GOOGLE_CLIENT_SECRET = 'test-client-secret';

  r = await fetch(BASE + '/api/health');
  j = await r.json();
  T('health reports googleAuthEnabled=true when configured', r.status === 200 && j.googleAuthEnabled === true);

  r = await fetch(BASE + '/api/auth/google', { redirect: 'manual' });
  const loc = r.headers.get('location') || '';
  const setCookie = r.headers.get('set-cookie') || '';
  const authUrl = new URL(loc);
  const stateParam = authUrl.searchParams.get('state');
  const nonceParam = authUrl.searchParams.get('nonce');
  T('/api/auth/google redirects to Google with PKCE, state, nonce, and HttpOnly state cookie',
    r.status === 302 &&
    authUrl.origin === 'https://accounts.google.com' &&
    authUrl.searchParams.get('client_id') === 'test-client-id.apps.googleusercontent.com' &&
    authUrl.searchParams.get('code_challenge_method') === 'S256' &&
    Boolean(stateParam) && Boolean(nonceParam) &&
    setCookie.includes(`lms_oauth_state=${stateParam}`) &&
    setCookie.includes('HttpOnly')
  );

  // 3. Cancelled Google login
  r = await fetch(BASE + '/api/auth/google/callback?error=access_denied', { redirect: 'manual' });
  T('cancelled Google login redirects to oauth_error=cancelled',
    r.status === 302 && r.headers.get('location') === '/#login?oauth_error=cancelled');

  // 4. Invalid / missing state
  r = await fetch(BASE + `/api/auth/google/callback?code=abc&state=${stateParam}`, { redirect: 'manual' });
  T('callback without lms_oauth_state cookie rejected as invalid_state',
    r.status === 302 && r.headers.get('location') === '/#login?oauth_error=invalid_state');

  const consumed = googleAuth.consumeOAuthState(db, stateParam, stateParam);
  T('valid state + cookie consumed once', Boolean(consumed && consumed.nonce === nonceParam));
  T('replayed state rejected', googleAuth.consumeOAuthState(db, stateParam, stateParam) === null);

  // 5. Real RS256 ID token + JWKS verification
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = publicKey.export({ format: 'jwk' });
  jwk.kid = 'test-key-1';
  jwk.alg = 'RS256';
  jwk.use = 'sig';

  const mockFetch = async () => ({
    ok: true,
    headers: { get: () => 'max-age=3600' },
    json: async () => ({ keys: [jwk] })
  });

  const nowSec = Math.floor(Date.now() / 1000);
  const validClaims = {
    iss: 'https://accounts.google.com',
    aud: 'test-client-id.apps.googleusercontent.com',
    sub: 'google-sub-1001',
    email: 'NewStudent@bmsce.ac.in',
    email_verified: true,
    name: 'Aarav Sharma',
    picture: 'https://lh3.googleusercontent.com/a/avatar1',
    nonce: 'nonce-abc',
    iat: nowSec,
    exp: nowSec + 3600
  };
  const validJwt = signJwt(validClaims, privateKey);
  const verified = await googleAuth.verifyIdToken(validJwt, {
    clientId: 'test-client-id.apps.googleusercontent.com',
    expectedNonce: 'nonce-abc',
    fetchFn: mockFetch
  });
  T('RS256 ID token verified and normalized',
    verified.sub === 'google-sub-1001' &&
    verified.email === 'newstudent@bmsce.ac.in' &&
    verified.emailVerified === true &&
    verified.name === 'Aarav Sharma' &&
    verified.picture === 'https://lh3.googleusercontent.com/a/avatar1'
  );

  // Reject wrong nonce, wrong aud, expired token
  let rejectedNonce = false;
  try {
    await googleAuth.verifyIdToken(validJwt, { clientId: 'test-client-id.apps.googleusercontent.com', expectedNonce: 'wrong-nonce', fetchFn: mockFetch });
  } catch (e) { rejectedNonce = true; }
  T('ID token with wrong nonce rejected', rejectedNonce);

  let rejectedAud = false;
  try {
    await googleAuth.verifyIdToken(validJwt, { clientId: 'other-client-id', expectedNonce: 'nonce-abc', fetchFn: mockFetch });
  } catch (e) { rejectedAud = true; }
  T('ID token with wrong audience rejected', rejectedAud);

  const expiredJwt = signJwt({ ...validClaims, exp: nowSec - 120 }, privateKey);
  let rejectedExp = false;
  try {
    await googleAuth.verifyIdToken(expiredJwt, { clientId: 'test-client-id.apps.googleusercontent.com', expectedNonce: 'nonce-abc', fetchFn: mockFetch });
  } catch (e) { rejectedExp = true; }
  T('expired ID token rejected', rejectedExp);

  // 6. New user creation via Google
  const uNew = googleAuth.upsertGoogleUser(db, tx, verified);
  T('new Google user created without password', uNew.id > 0 && uNew.googleLinked === true && uNew.hasPassword === false);
  const countAfterNew = db.prepare('SELECT COUNT(*) n FROM users WHERE email=?').get('newstudent@bmsce.ac.in').n;
  T('no duplicate rows for new Google user', countAfterNew === 1);

  // Google-only user cannot log in with password
  r = await fetch(BASE + '/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'newstudent@bmsce.ac.in', password: '' })
  });
  T('Google-only user cannot log in via empty password', r.status === 401);

  // 7. Existing email/password user + verified Google email -> account linking
  r = await fetch(BASE + '/api/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Existing Student', email: 'existing@bmsce.ac.in', password: 'Password123' })
  });
  const regData = await r.json();
  T('existing user registered via email/password', r.status === 200 && regData.user.id > 0);

  const linkedUser = googleAuth.upsertGoogleUser(db, tx, {
    sub: 'google-sub-2002',
    email: 'existing@bmsce.ac.in',
    emailVerified: true,
    name: 'Existing Google Name',
    picture: 'https://lh3.googleusercontent.com/a/avatar2'
  });
  const countExisting = db.prepare('SELECT COUNT(*) n FROM users WHERE email=?').get('existing@bmsce.ac.in').n;
  T('existing user linked by verified email without duplicate account',
    linkedUser.id === regData.user.id && countExisting === 1 && linkedUser.googleLinked === true && linkedUser.hasPassword === true);

  // Existing user can still log in with original password
  r = await fetch(BASE + '/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'existing@bmsce.ac.in', password: 'Password123' })
  });
  const loginCookieHdr = r.headers.get('set-cookie') || '';
  T('linked user can still log in with email/password and gets HttpOnly cookie',
    r.status === 200 && loginCookieHdr.includes('lms_session=') && loginCookieHdr.includes('HttpOnly'));

  // 8. Unverified email does NOT link
  let unverifiedErr = null;
  try {
    googleAuth.upsertGoogleUser(db, tx, {
      sub: 'google-sub-unverified',
      email: 'rishitha@bmsce.ac.in',
      emailVerified: false,
      name: 'Spoof',
      picture: null
    });
  } catch (e) { unverifiedErr = e.oauthCode; }
  T('unverified Google email refused for account linking', unverifiedErr === 'unverified_email');

  // 9. Conflicting Google sub on already-linked email refused
  let conflictErr = null;
  try {
    googleAuth.upsertGoogleUser(db, tx, {
      sub: 'google-sub-other',
      email: 'existing@bmsce.ac.in',
      emailVerified: true,
      name: 'Other',
      picture: null
    });
  } catch (e) { conflictErr = e.oauthCode; }
  T('conflicting Google sub on linked email refused', conflictErr === 'account_conflict');

  // 10. Session persistence via HttpOnly cookie & protected routes & logout
  const tokMatch = /lms_session=([a-f0-9]{64})/.exec(loginCookieHdr);
  const cookiePair = tokMatch ? `lms_session=${tokMatch[1]}` : '';
  r = await fetch(BASE + '/api/me', { headers: { Cookie: cookiePair } });
  j = await r.json();
  T('/api/me authenticates via HttpOnly cookie', r.status === 200 && j.user.email === 'existing@bmsce.ac.in' && j.user.googleLinked === true);

  r = await fetch(BASE + '/api/contests', { headers: { Cookie: cookiePair } });
  T('protected route /api/contests accessible via HttpOnly cookie', r.status === 200);

  r = await fetch(BASE + '/api/auth/logout', { method: 'POST', headers: { Cookie: cookiePair } });
  const logoutCookie = r.headers.get('set-cookie') || '';
  T('logout succeeds and clears lms_session cookie', r.status === 200 && logoutCookie.includes('Max-Age=0'));

  r = await fetch(BASE + '/api/me', { headers: { Cookie: cookiePair } });
  T('/api/me returns 401 after logout', r.status === 401);

  console.log(`\nGoogle Auth tests: ${pass} passed, ${fail} failed`);
  server.close(() => process.exit(fail ? 1 : 0));
})();
