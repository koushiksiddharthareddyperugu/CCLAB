'use strict';
/*
 * Password hashing with Argon2id (Node's built-in crypto.argon2, Node >= 24.7).
 * Hashes are stored as standard PHC strings:
 *   $argon2id$v=19$m=19456,t=2,p=1$<salt b64>$<hash b64>
 * Legacy scrypt hashes from older databases ("scrypt$<salt>$<hex>") are still
 * verified and transparently upgraded to Argon2id on the next successful login.
 */
const crypto = require('crypto');

if (typeof crypto.argon2 !== 'function' || typeof crypto.argon2Sync !== 'function') {
  console.error('\n  This server needs Node.js 24.7 or newer (it uses the built-in Argon2id password hashing).\n  You have ' + process.version + '. Download the current LTS from https://nodejs.org\n');
  process.exit(1);
}

// OWASP recommended minimum for Argon2id: 19 MiB memory, 2 iterations, 1 lane.
const PARAMS = { memory: 19456, passes: 2, parallelism: 1, tagLength: 32 };
const SALT_BYTES = 16;

const b64 = buf => Buffer.from(buf).toString('base64').replace(/=+$/, '');
const unb64 = s => Buffer.from(s, 'base64');

function argon2(message, nonce, p) {
  return new Promise((ok, no) => crypto.argon2('argon2id', {
    message, nonce, memory: p.memory, passes: p.passes, parallelism: p.parallelism, tagLength: p.tagLength
  }, (err, key) => err ? no(err) : ok(key)));
}

const encode = (p, salt, tag) => `$argon2id$v=19$m=${p.memory},t=${p.passes},p=${p.parallelism}$${b64(salt)}$${b64(tag)}`;

function parseArgon(stored) {
  const m = /^\$argon2id\$v=19\$m=(\d+),t=(\d+),p=(\d+)\$([A-Za-z0-9+/]+)\$([A-Za-z0-9+/]+)$/.exec(stored || '');
  if (!m) return null;
  const tag = unb64(m[5]);
  return { memory: +m[1], passes: +m[2], parallelism: +m[3], tagLength: tag.length, salt: unb64(m[4]), tag };
}

async function hashPassword(password) {
  const salt = crypto.randomBytes(SALT_BYTES);
  return encode(PARAMS, salt, await argon2(Buffer.from(String(password), 'utf8'), salt, PARAMS));
}

function hashPasswordSync(password) {
  const salt = crypto.randomBytes(SALT_BYTES);
  const tag = crypto.argon2Sync('argon2id', { message: Buffer.from(String(password), 'utf8'), nonce: salt, ...PARAMS });
  return encode(PARAMS, salt, tag);
}

const scrypt = (pw, salt) => new Promise((ok, no) => crypto.scrypt(pw, salt, 64, (e, k) => e ? no(e) : ok(k)));

/** Returns true when the password matches the stored hash. Constant-time comparison. */
async function verifyPassword(password, stored) {
  if (typeof stored !== 'string' || !stored) return false;
  const pw = Buffer.from(String(password), 'utf8');
  const a = parseArgon(stored);
  if (a) {
    // Guard against absurd parameters in a tampered row.
    if (a.memory > 1 << 21 || a.passes > 20 || a.parallelism > 16 || a.tagLength < 16 || a.tagLength > 64) return false;
    const tag = await argon2(pw, a.salt, a);
    return tag.length === a.tag.length && crypto.timingSafeEqual(tag, a.tag);
  }
  const s = /^scrypt\$([a-f0-9]+)\$([a-f0-9]{128})$/.exec(stored);
  if (s) {
    const key = await scrypt(String(password), s[1]);
    const want = Buffer.from(s[2], 'hex');
    return key.length === want.length && crypto.timingSafeEqual(key, want);
  }
  return false;
}

/** True when the stored hash should be upgraded (legacy scheme or weaker parameters). */
function needsRehash(stored) {
  const a = parseArgon(stored);
  return !a || a.memory < PARAMS.memory || a.passes < PARAMS.passes || a.tagLength < PARAMS.tagLength;
}

// Used to keep login timing uniform when the email does not exist.
const DUMMY_HASH = hashPasswordSync(crypto.randomBytes(16).toString('hex'));

/** Password policy: 6-128 characters, not blank. Returns an error message or null. */
function passwordProblem(pw) {
  if (typeof pw !== 'string' || pw.length < 6 || pw.length > 128) return 'Password must be 6–128 characters';
  if (!pw.trim()) return 'Password cannot be blank';
  return null;
}

module.exports = { hashPassword, hashPasswordSync, verifyPassword, needsRehash, passwordProblem, DUMMY_HASH, PARAMS };
