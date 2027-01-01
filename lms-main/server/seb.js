'use strict';
/*
 * Safe Exam Browser (SEB) configuration generator and cryptographic verifier.
 *
 * Implements the official SEB verification protocol:
 *   - Config Key (CK): SHA-256 of canonical minified SEB-JSON (without originatorVersion,
 *     case-insensitive alphabetically sorted dict keys, no whitespace, empty dicts omitted).
 *   - X-SafeExamBrowser-ConfigKeyHash = SHA256(absoluteRequestUrlWithoutFragment + CK)
 *   - X-SafeExamBrowser-RequestHash   = SHA256(absoluteRequestUrlWithoutFragment + BEK)
 *   - SEB JavaScript API fallback (for WKWebView SEB clients): verifies pre-hashed page URL keys.
 *
 * Never trusts User-Agent alone as proof of SEB.
 */
const crypto = require('crypto');

const DEFAULT_SETTINGS = {
  allowQuit: true,
  ignoreExitKeys: false,
  allowDeveloperConsole: false,
  allowScreenCapture: false,
  enablePrivateClipboard: true,
  allowDictionaryLookup: false,
  allowSpellCheck: false,
  showTaskBar: false,
  showReloadButton: true,
  browserViewMode: 1,
  enableBrowserWindowToolbar: false,
  hideBrowserWindowToolbar: true,
  examSessionClearCookiesOnStart: false,
  allowPreferencesWindow: false,
  quitPasswordHash: ''
};

function sanitizeSettings(raw = {}) {
  const s = raw && typeof raw === 'object' ? raw : {};
  const bool = (k, def) => (typeof s[k] === 'boolean' ? s[k] : def);
  const bvm = s.browserViewMode === 0 || s.browserViewMode === '0' ? 0 : 1;
  const qph = typeof s.quitPasswordHash === 'string' && /^[a-fA-F0-9]{64}$/.test(s.quitPasswordHash.trim())
    ? s.quitPasswordHash.trim().toUpperCase()
    : '';
  return {
    allowQuit: bool('allowQuit', DEFAULT_SETTINGS.allowQuit),
    ignoreExitKeys: bool('ignoreExitKeys', DEFAULT_SETTINGS.ignoreExitKeys),
    allowDeveloperConsole: bool('allowDeveloperConsole', DEFAULT_SETTINGS.allowDeveloperConsole),
    allowScreenCapture: bool('allowScreenCapture', DEFAULT_SETTINGS.allowScreenCapture),
    enablePrivateClipboard: bool('enablePrivateClipboard', DEFAULT_SETTINGS.enablePrivateClipboard),
    allowDictionaryLookup: bool('allowDictionaryLookup', DEFAULT_SETTINGS.allowDictionaryLookup),
    allowSpellCheck: bool('allowSpellCheck', DEFAULT_SETTINGS.allowSpellCheck),
    showTaskBar: bool('showTaskBar', DEFAULT_SETTINGS.showTaskBar),
    showReloadButton: bool('showReloadButton', DEFAULT_SETTINGS.showReloadButton),
    browserViewMode: bvm,
    enableBrowserWindowToolbar: bool('enableBrowserWindowToolbar', DEFAULT_SETTINGS.enableBrowserWindowToolbar),
    hideBrowserWindowToolbar: bool('hideBrowserWindowToolbar', DEFAULT_SETTINGS.hideBrowserWindowToolbar),
    examSessionClearCookiesOnStart: bool('examSessionClearCookiesOnStart', DEFAULT_SETTINGS.examSessionClearCookiesOnStart),
    allowPreferencesWindow: bool('allowPreferencesWindow', DEFAULT_SETTINGS.allowPreferencesWindow),
    quitPasswordHash: qph
  };
}

function parseVersions(raw) {
  const list = Array.isArray(raw) ? raw : String(raw || '').split(/[,\s]+/);
  return [...new Set(list.map(x => String(x || '').trim()).filter(v => /^\d+(\.\d+){0,3}$/.test(v)))].slice(0, 16);
}

function parseHexKeys(raw) {
  const list = Array.isArray(raw) ? raw : String(raw || '').split(/[\r\n,\s]+/);
  return [...new Set(list.map(x => String(x || '').trim().toLowerCase()).filter(k => /^[a-f0-9]{64}$/.test(k)))].slice(0, 16);
}

function parseContestSebConfig(contestRow) {
  const globalReq = process.env.REQUIRE_SEB === '1';
  let parsed = {};
  try { parsed = JSON.parse((contestRow && contestRow.seb_config_json) || '{}') || {}; } catch (e) {}
  const envBeks = parseHexKeys(process.env.SEB_BROWSER_EXAM_KEYS || '');
  const storedBeks = parseHexKeys(parsed.browserExamKeys || []);
  const customCk = /^[a-f0-9]{64}$/i.test(String(parsed.customConfigKey || '').trim())
    ? String(parsed.customConfigKey).trim().toLowerCase()
    : '';
  const permittedVersions = parseVersions(parsed.permittedVersions || process.env.SEB_PERMITTED_VERSIONS || []);
  return {
    required: Boolean((contestRow && contestRow.seb_required) || globalReq),
    requireBek: Boolean(parsed.requireBek),
    browserExamKeys: [...new Set([...storedBeks, ...envBeks])],
    customConfigKey: customCk,
    permittedVersions,
    settings: sanitizeSettings(parsed.settings || {}),
    updatedAt: parsed.updatedAt || null,
    updatedBy: parsed.updatedBy || null
  };
}

function buildPlistDict(startUrl, settings = {}) {
  const s = sanitizeSettings(settings);
  const dict = {
    allowDeveloperConsole: s.allowDeveloperConsole,
    allowDictionaryLookup: s.allowDictionaryLookup,
    allowPreferencesWindow: s.allowPreferencesWindow,
    allowQuit: s.allowQuit,
    allowScreenCapture: s.allowScreenCapture,
    allowSpellCheck: s.allowSpellCheck,
    browserViewMode: s.browserViewMode,
    enableBrowserWindowToolbar: s.enableBrowserWindowToolbar,
    enablePrivateClipboard: s.enablePrivateClipboard,
    examSessionClearCookiesOnStart: s.examSessionClearCookiesOnStart,
    hideBrowserWindowToolbar: s.hideBrowserWindowToolbar,
    ignoreExitKeys: s.ignoreExitKeys,
    mainBrowserWindowHeight: '100%',
    mainBrowserWindowWidth: '100%',
    originatorVersion: 'SEB_3.10.3',
    sendBrowserExamKey: true,
    showReloadButton: s.showReloadButton,
    showTaskBar: s.showTaskBar,
    startURL: String(startUrl || '')
  };
  if (s.quitPasswordHash) dict.hashedQuitPassword = s.quitPasswordHash;
  return dict;
}

function sebKeyCompare(a, b) {
  const al = a.toLowerCase(), bl = b.toLowerCase();
  if (al < bl) return -1;
  if (al > bl) return 1;
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

function stripEmptyAndSort(val, isRoot = false) {
  if (Array.isArray(val)) {
    return val.map(item => stripEmptyAndSort(item, false)).filter(item => item !== undefined);
  }
  if (val && typeof val === 'object' && !(val instanceof Date) && !Buffer.isBuffer(val)) {
    const out = {};
    const keys = Object.keys(val).filter(k => !(isRoot && k === 'originatorVersion')).sort(sebKeyCompare);
    for (const k of keys) {
      const v = stripEmptyAndSort(val[k], false);
      if (v === undefined) continue;
      if (v && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Date) && !Buffer.isBuffer(v) && Object.keys(v).length === 0) {
        continue;
      }
      out[k] = v;
    }
    return out;
  }
  return val;
}

function serializeSebJson(val) {
  if (val === null) return 'null';
  if (typeof val === 'boolean') return val ? 'true' : 'false';
  if (typeof val === 'number') return Number.isFinite(val) ? String(val) : '0';
  if (typeof val === 'string') {
    // Per SEB Config Key spec: do not escape slashes or backslashes.
    return '"' + val.replace(/"/g, '\\"') + '"';
  }
  if (Buffer.isBuffer(val)) return '"' + val.toString('base64') + '"';
  if (val instanceof Date) return '"' + val.toISOString() + '"';
  if (Array.isArray(val)) return '[' + val.map(serializeSebJson).join(',') + ']';
  const keys = Object.keys(val);
  return '{' + keys.map(k => serializeSebJson(k) + ':' + serializeSebJson(val[k])).join(',') + '}';
}

function computeConfigKey(startUrl, settings = {}) {
  const dict = buildPlistDict(startUrl, settings);
  const canonical = stripEmptyAndSort(dict, true);
  const json = serializeSebJson(canonical);
  return crypto.createHash('sha256').update(json, 'utf8').digest('hex');
}

function sebPlistXml(startUrl, settings = {}) {
  const dict = buildPlistDict(startUrl, settings);
  const escXml = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
  const keys = Object.keys(dict).sort(sebKeyCompare);
  const body = keys.map(k => {
    const v = dict[k];
    let valXml;
    if (typeof v === 'boolean') valXml = v ? '<true/>' : '<false/>';
    else if (typeof v === 'number') valXml = `<integer>${Math.trunc(v)}</integer>`;
    else valXml = `<string>${escXml(v)}</string>`;
    return `  <key>${escXml(k)}</key>${valXml}`;
  }).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0">\n<dict>\n${body}\n</dict>\n</plist>`;
}

function safeHexEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const ah = a.trim().toLowerCase(), bh = b.trim().toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(ah) || !/^[a-f0-9]{64}$/.test(bh)) return false;
  return crypto.timingSafeEqual(Buffer.from(ah, 'hex'), Buffer.from(bh, 'hex'));
}

function sha256Hex(str) {
  return crypto.createHash('sha256').update(String(str), 'utf8').digest('hex');
}

function extractSebVersion(ua) {
  const m = /\bSEB\/(\d+(?:\.\d+){1,3})/i.exec(String(ua || ''));
  return m ? m[1] : null;
}

function isVersionPermitted(sebVersion, permittedVersions) {
  if (!Array.isArray(permittedVersions) || !permittedVersions.length) return true;
  if (!sebVersion) return false;
  return permittedVersions.some(allowed => sebVersion === allowed || sebVersion.startsWith(allowed + '.'));
}

/**
 * Candidate URLs for matching SEB's X-SafeExamBrowser-* hashes, covering
 * canonical path + proxy proto/host variants and optional trailing-slash normalization.
 */
function candidateUrls(baseUrl) {
  const clean = String(baseUrl || '').split('#')[0];
  if (!clean) return [];
  const out = new Set([clean]);
  try {
    const u = new URL(clean);
    if (u.pathname.length > 1 && u.pathname.endsWith('/')) {
      const u2 = new URL(clean);
      u2.pathname = u.pathname.slice(0, -1);
      out.add(u2.toString());
    }
    if (!u.search && u.pathname === '/') {
      out.add(u.origin);
    }
  } catch (e) {}
  return [...out];
}

/**
 * Cryptographically verify an SEB request or SEB JS API payload against expected Config Keys & BEKs.
 * Returns { ok, method, bekMatched, configKeyMatched, sebVersion, reason }.
 */
function verifyCryptographicProof({ urls, configKeys, browserExamKeys, requireBek, permittedVersions, reqHeaderCk, reqHeaderBek, userAgent }) {
  const uaVer = extractSebVersion(userAgent);
  const ckHdr = typeof reqHeaderCk === 'string' ? reqHeaderCk.trim().toLowerCase() : '';
  const bekHdr = typeof reqHeaderBek === 'string' ? reqHeaderBek.trim().toLowerCase() : '';

  if (!ckHdr && !bekHdr) {
    return { ok: false, method: 'none', bekMatched: false, configKeyMatched: false, sebVersion: uaVer, reason: 'Missing Safe Exam Browser verification headers (X-SafeExamBrowser-ConfigKeyHash / X-SafeExamBrowser-RequestHash).' };
  }

  let ckMatched = false;
  if (ckHdr && configKeys.length) {
    outerCk:
    for (const u of urls) {
      for (const ck of configKeys) {
        if (safeHexEqual(ckHdr, sha256Hex(u + ck))) {
          ckMatched = true;
          break outerCk;
        }
      }
    }
  }

  let bekMatched = false;
  if (bekHdr && browserExamKeys.length) {
    outerBek:
    for (const u of urls) {
      for (const bek of browserExamKeys) {
        if (safeHexEqual(bekHdr, sha256Hex(u + bek))) {
          bekMatched = true;
          break outerBek;
        }
      }
    }
  }

  if (requireBek) {
    if (!browserExamKeys.length) {
      return { ok: false, method: 'bek', bekMatched: false, configKeyMatched: ckMatched, sebVersion: uaVer, reason: 'Browser Exam Key verification is required for this contest, but no Browser Exam Keys are configured by the administrator.' };
    }
    if (!bekMatched) {
      return { ok: false, method: 'bek', bekMatched: false, configKeyMatched: ckMatched, sebVersion: uaVer, reason: 'Invalid Browser Exam Key (X-SafeExamBrowser-RequestHash mismatch).' };
    }
    if (configKeys.length && ckHdr && !ckMatched) {
      return { ok: false, method: 'ck+bek', bekMatched, configKeyMatched: false, sebVersion: uaVer, reason: 'Invalid SEB configuration key (X-SafeExamBrowser-ConfigKeyHash mismatch).' };
    }
  } else {
    const valid = ckMatched || bekMatched;
    if (!valid) {
      return { ok: false, method: ckHdr ? 'ck' : 'bek', bekMatched: false, configKeyMatched: false, sebVersion: uaVer, reason: 'Safe Exam Browser cryptographic verification failed (Config Key / Request Hash mismatch). Open the latest .seb file for this contest.' };
    }
  }

  if (!isVersionPermitted(uaVer, permittedVersions)) {
    return { ok: false, method: ckMatched && bekMatched ? 'ck+bek' : ckMatched ? 'ck' : 'bek', bekMatched, configKeyMatched: ckMatched, sebVersion: uaVer, reason: `Your Safe Exam Browser version (${uaVer || 'unknown'}) is not permitted for this exam. Allowed: ${permittedVersions.join(', ')}.` };
  }

  return {
    ok: true,
    method: ckMatched && bekMatched ? 'ck+bek' : ckMatched ? 'ck' : 'bek',
    bekMatched,
    configKeyMatched: ckMatched,
    sebVersion: uaVer,
    reason: 'Verified'
  };
}

module.exports = {
  DEFAULT_SETTINGS,
  sanitizeSettings,
  parseVersions,
  parseHexKeys,
  parseContestSebConfig,
  buildPlistDict,
  computeConfigKey,
  sebPlistXml,
  candidateUrls,
  verifyCryptographicProof,
  extractSebVersion,
  isVersionPermitted,
  sha256Hex,
  safeHexEqual
};
