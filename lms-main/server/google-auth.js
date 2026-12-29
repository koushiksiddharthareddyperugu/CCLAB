'use strict';
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

/**
 * Load key=value pairs from .env files into process.env without overwriting existing vars.
 */
function loadDotEnv() {
  const candidates = [path.join(__dirname, '..', '.env'), path.join(__dirname, '.env')];
  for (const file of candidates) {
    if (!fs.existsSync(file)) continue;
    const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
    for (const raw of lines) {
      const line = raw.trim();
      if (!line || line.startsWith('#')) continue;
      const eq = line.indexOf('=');
      if (eq <= 0) continue;
      const key = line.slice(0, eq).trim();
      let val = line.slice(eq + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      if (process.env[key] === undefined) process.env[key] = val;
    }
  }
}

loadDotEnv();

const GOOGLE_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const GOOGLE_JWKS_URL = 'https://www.googleapis.com/oauth2/v3/certs';
const STATE_TTL_MS = 10 * 60 * 1000;

let jwksCache = { keys: null, fetchedAt: 0, expiresAt: 0 };

function getConfig() {
  const clientId = String(process.env.GOOGLE_CLIENT_ID || '').trim();
  const clientSecret = String(process.env.GOOGLE_CLIENT_SECRET || '').trim();
  const redirectUri = String(process.env.GOOGLE_REDIRECT_URI || '').trim();
  return {
    enabled: Boolean(clientId && clientSecret),
    clientId,
    clientSecret,
    redirectUri
  };
}

function resolveRedirectUri(req, port, trustProxy) {
  const cfg = getConfig();
  if (cfg.redirectUri) return cfg.redirectUri;
  const proto = trustProxy
    ? String(req.headers['x-forwarded-proto'] || 'http').split(',')[0].trim()
    : (req.socket && req.socket.encrypted ? 'https' : 'http');
  const host = trustProxy
    ? String(req.headers['x-forwarded-host'] || req.headers.host || 'localhost:' + port).split(',')[0].trim()
    : String(req.headers.host || 'localhost:' + port);
  return `${proto}://${host}/api/auth/google/callback`;
}

function safeEqual(a, b) {
  const ba = Buffer.from(String(a || ''), 'utf8');
  const bb = Buffer.from(String(b || ''), 'utf8');
  return ba.length > 0 && ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}

function createAuthRequest(db, redirectUri) {
  const cfg = getConfig();
  if (!cfg.enabled) throw new Error('Google OAuth is not configured');

  const state = crypto.randomBytes(32).toString('hex');
  const nonce = crypto.randomBytes(32).toString('hex');
  const codeVerifier = crypto.randomBytes(32).toString('base64url');
  const codeChallenge = crypto.createHash('sha256').update(codeVerifier).digest('base64url');
  const t = Date.now();

  db.prepare('DELETE FROM oauth_states WHERE expires_at<?').run(t);
  db.prepare('INSERT INTO oauth_states(state,nonce,code_verifier,expires_at) VALUES(?,?,?,?)')
    .run(state, nonce, codeVerifier, t + STATE_TTL_MS);

  const params = new URLSearchParams({
    client_id: cfg.clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: 'openid email profile',
    state,
    nonce,
    code_challenge: codeChallenge,
    code_challenge_method: 'S256',
    prompt: 'select_account'
  });

  return { state, url: `${GOOGLE_AUTH_URL}?${params.toString()}` };
}

function consumeOAuthState(db, state, cookieState) {
  if (!state || !cookieState || !safeEqual(state, cookieState)) return null;
  const row = db.prepare('SELECT state,nonce,code_verifier,expires_at FROM oauth_states WHERE state=?').get(state);
  db.prepare('DELETE FROM oauth_states WHERE state=?').run(state);
  if (!row || row.expires_at < Date.now()) return null;
  return row;
}

function parseJsonB64Url(part) {
  return JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));
}

async function getGoogleJwks(fetchFn = fetch, forceRefresh = false) {
  const t = Date.now();
  if (!forceRefresh && jwksCache.keys && t < jwksCache.expiresAt) return jwksCache.keys;

  const res = await fetchFn(GOOGLE_JWKS_URL);
  if (!res.ok) throw new Error('Failed to fetch Google JWKS');
  const data = await res.json();
  if (!data || !Array.isArray(data.keys)) throw new Error('Invalid Google JWKS response');

  let maxAgeSec = 3600;
  const cc = res.headers && typeof res.headers.get === 'function' ? res.headers.get('cache-control') : '';
  const m = /max-age=(\d+)/i.exec(cc || '');
  if (m) maxAgeSec = Math.max(60, parseInt(m[1], 10));

  jwksCache = { keys: data.keys, fetchedAt: t, expiresAt: t + maxAgeSec * 1000 };
  return jwksCache.keys;
}

/**
 * Verify a Google OIDC ID token signature (RS256 via JWKS) and standard claims.
 */
async function verifyIdToken(idToken, { clientId, expectedNonce, fetchFn = fetch, skipSignature = false }) {
  if (typeof idToken !== 'string') throw new Error('Missing ID token');
  const parts = idToken.split('.');
  if (parts.length !== 3) throw new Error('Malformed ID token');

  const [headerB64, payloadB64, sigB64] = parts;
  let header, payload;
  try {
    header = parseJsonB64Url(headerB64);
    payload = parseJsonB64Url(payloadB64);
  } catch (e) {
    throw new Error('Invalid ID token encoding');
  }

  if (!skipSignature) {
    if (header.alg !== 'RS256' || !header.kid) throw new Error('Unsupported ID token algorithm');
    let keys = await getGoogleJwks(fetchFn, false);
    let jwk = keys.find(k => k.kid === header.kid && k.kty === 'RSA');
    if (!jwk && Date.now() - jwksCache.fetchedAt > 60000) {
      keys = await getGoogleJwks(fetchFn, true);
      jwk = keys.find(k => k.kid === header.kid && k.kty === 'RSA');
    }
    if (!jwk) throw new Error('Signing key not found');

    const pubKey = crypto.createPublicKey({ key: jwk, format: 'jwk' });
    const ok = crypto.verify(
      'RSA-SHA256',
      Buffer.from(`${headerB64}.${payloadB64}`, 'utf8'),
      pubKey,
      Buffer.from(sigB64, 'base64url')
    );
    if (!ok) throw new Error('Invalid ID token signature');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (payload.iss !== 'https://accounts.google.com' && payload.iss !== 'accounts.google.com') {
    throw new Error('Invalid token issuer');
  }
  const audOk = payload.aud === clientId || (Array.isArray(payload.aud) && payload.aud.includes(clientId) && payload.azp === clientId);
  if (!audOk) throw new Error('Invalid token audience');
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec - 60) throw new Error('ID token expired');
  if (typeof payload.iat !== 'number' || payload.iat > nowSec + 300) throw new Error('Invalid token issued-at time');
  if (!expectedNonce || !safeEqual(payload.nonce, expectedNonce)) throw new Error('Invalid token nonce');
  if (typeof payload.sub !== 'string' || !payload.sub) throw new Error('Missing subject');
  if (typeof payload.email !== 'string' || !payload.email) throw new Error('Missing email');

  return {
    sub: payload.sub,
    email: payload.email.trim().toLowerCase(),
    emailVerified: payload.email_verified === true,
    name: String(payload.name || payload.email.split('@')[0] || 'Student').trim().slice(0, 60) || 'Student',
    picture: typeof payload.picture === 'string' && payload.picture.startsWith('https://') ? payload.picture.slice(0, 500) : null
  };
}

async function exchangeCodeAndVerify({ code, codeVerifier, redirectUri, expectedNonce, fetchFn = fetch }) {
  const cfg = getConfig();
  if (!cfg.enabled) throw new Error('Google OAuth is not configured');

  const body = new URLSearchParams({
    code,
    client_id: cfg.clientId,
    client_secret: cfg.clientSecret,
    redirect_uri: redirectUri,
    grant_type: 'authorization_code',
    code_verifier: codeVerifier
  });

  const res = await fetchFn(GOOGLE_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString()
  });

  let data = {};
  try { data = await res.json(); } catch (e) {}
  if (!res.ok || !data.id_token) {
    throw new Error(data.error_description || data.error || 'Failed to exchange authorization code');
  }

  return verifyIdToken(data.id_token, {
    clientId: cfg.clientId,
    expectedNonce,
    fetchFn
  });
}

/**
 * Find, securely link, or create a user from a verified Google OIDC profile.
 */
function upsertGoogleUser(db, tx, profile) {
  return tx(() => {
    const byGoogle = db.prepare('SELECT id,name,email,google_id,avatar_url,email_verified,hash FROM users WHERE google_id=?').get(profile.sub);
    if (byGoogle) {
      db.prepare('UPDATE users SET avatar_url=COALESCE(?,avatar_url),email_verified=CASE WHEN ? THEN 1 ELSE email_verified END WHERE id=?')
        .run(profile.picture, profile.emailVerified ? 1 : 0, byGoogle.id);
      return {
        id: byGoogle.id,
        name: byGoogle.name,
        email: byGoogle.email,
        avatarUrl: profile.picture || byGoogle.avatar_url || null,
        googleLinked: true,
        hasPassword: Boolean(byGoogle.hash)
      };
    }

    if (!profile.emailVerified) {
      const err = new Error('Google email address is not verified');
      err.oauthCode = 'unverified_email';
      throw err;
    }

    const byEmail = db.prepare('SELECT id,name,email,google_id,avatar_url,hash FROM users WHERE email=?').get(profile.email);
    if (byEmail) {
      if (byEmail.google_id && byEmail.google_id !== profile.sub) {
        const err = new Error('This email is already linked to a different Google account');
        err.oauthCode = 'account_conflict';
        throw err;
      }
      db.prepare('UPDATE users SET google_id=?,email_verified=1,avatar_url=COALESCE(avatar_url,?) WHERE id=?')
        .run(profile.sub, profile.picture, byEmail.id);
      return {
        id: byEmail.id,
        name: byEmail.name,
        email: byEmail.email,
        avatarUrl: byEmail.avatar_url || profile.picture || null,
        googleLinked: true,
        hasPassword: Boolean(byEmail.hash)
      };
    }

    const r = db.prepare('INSERT INTO users(name,email,salt,hash,google_id,avatar_url,email_verified,created_at) VALUES(?,?,NULL,NULL,?,?,1,?)')
      .run(profile.name, profile.email, profile.sub, profile.picture, Date.now());

    return {
      id: Number(r.lastInsertRowid),
      name: profile.name,
      email: profile.email,
      avatarUrl: profile.picture,
      googleLinked: true,
      hasPassword: false
    };
  });
}

module.exports = {
  getConfig,
  resolveRedirectUri,
  createAuthRequest,
  consumeOAuthState,
  verifyIdToken,
  exchangeCodeAndVerify,
  upsertGoogleUser
};
