'use strict';
/*
 * Transactional mail delivery for BMSCE LMS (zero dependencies).
 *
 * Supports:
 *   1. Resend HTTP API when RESEND_API_KEY is configured
 *   2. Direct SMTP AUTH (STARTTLS / implicit TLS) when SMTP_HOST, SMTP_USER, SMTP_PASS are configured
 *   3. Local RFC 5322 .eml spool fallback (server/data/outbox) when no external mail provider is configured
 *      or when external delivery fails, ensuring user workflows never crash.
 */
const fs = require('fs'), path = require('path'), crypto = require('crypto'), net = require('net'), tls = require('tls');

const OUTBOX = process.env.MAIL_OUTBOX_DIR || path.join(process.env.DATA_DIR || path.join(__dirname, 'data'), 'outbox');
const FROM = process.env.MAIL_FROM || 'BMSCE LMS <no-reply@bmsce.ac.in>';

const clean = s => String(s || '').replace(/[\r\n]+/g, ' ').trim();
const extractAddr = s => { const m = /<([^>]+)>/.exec(s); return (m ? m[1] : s).trim(); };

function writeOutbox({ to, subject, text }) {
  fs.mkdirSync(OUTBOX, { recursive: true, mode: 0o700 });
  const id = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}`;
  const msg = [
    `From: ${clean(FROM)}`,
    `To: ${clean(to)}`,
    `Subject: ${clean(subject)}`,
    `Date: ${new Date().toUTCString()}`,
    `Message-ID: <${id}@bmsce-lms.local>`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=utf-8',
    'Content-Transfer-Encoding: 8bit',
    '',
    String(text || '')
  ].join('\r\n');
  fs.writeFileSync(path.join(OUTBOX, id + '.eml'), msg, { mode: 0o600 });
  return { queued: true, transport: 'outbox' };
}

function sendViaSmtp({ to, subject, text }) {
  const host = String(process.env.SMTP_HOST || '').trim();
  const port = parseInt(process.env.SMTP_PORT || '587', 10);
  const user = String(process.env.SMTP_USER || '').trim();
  const pass = String(process.env.SMTP_PASS || '').trim();
  const secure = process.env.SMTP_SECURE === '1' || port === 465;
  if (!host || !user || !pass) return Promise.resolve(null);

  return new Promise((resolve, reject) => {
    let sock = secure
      ? tls.connect({ host, port, servername: host, timeout: 10000 })
      : net.connect({ host, port, timeout: 10000 });
    let buf = '';
    let settled = false;
    const done = (err, val) => {
      if (settled) return;
      settled = true;
      try { sock.destroy(); } catch (e) {}
      err ? reject(err) : resolve(val);
    };
    const readResp = () => new Promise((ok, no) => {
      const check = () => {
        const lines = buf.split('\r\n');
        for (let i = 0; i < lines.length - 1; i++) {
          if (/^\d{3} /.test(lines[i])) {
            const resp = lines.slice(0, i + 1).join('\n');
            buf = lines.slice(i + 1).join('\r\n');
            sock.removeListener('data', onData);
            sock.removeListener('error', no);
            const code = parseInt(resp.slice(0, 3), 10);
            if (code >= 400) return no(new Error('SMTP ' + resp));
            return ok({ code, resp });
          }
        }
      };
      const onData = d => { buf += d.toString('utf8'); check(); };
      sock.on('data', onData);
      sock.on('error', no);
      check();
    });
    const cmd = async (line) => { sock.write(line + '\r\n'); return readResp(); };

    sock.once('error', e => done(e));
    sock.once('timeout', () => done(new Error('SMTP timeout')));
    sock.once(secure ? 'secureConnect' : 'connect', async () => {
      try {
        await readResp();
        await cmd('EHLO bmsce-lms.local');
        if (!secure) {
          await cmd('STARTTLS');
          sock = tls.connect({ socket: sock, servername: host, timeout: 10000 });
          buf = '';
          sock.once('error', e => done(e));
          await cmd('EHLO bmsce-lms.local');
        }
        await cmd('AUTH LOGIN');
        await cmd(Buffer.from(user).toString('base64'));
        await cmd(Buffer.from(pass).toString('base64'));
        await cmd(`MAIL FROM:<${extractAddr(FROM)}>`);
        await cmd(`RCPT TO:<${extractAddr(to)}>`);
        await cmd('DATA');
        const body = [
          `From: ${clean(FROM)}`,
          `To: ${clean(to)}`,
          `Subject: ${clean(subject)}`,
          `Date: ${new Date().toUTCString()}`,
          'MIME-Version: 1.0',
          'Content-Type: text/plain; charset=utf-8',
          '',
          String(text || '').replace(/^\./gm, '..'),
          '.'
        ].join('\r\n');
        await cmd(body);
        try { sock.write('QUIT\r\n'); } catch (e) {}
        done(null, { queued: true, transport: 'smtp' });
      } catch (e) {
        done(e);
      }
    });
  });
}

async function sendViaResend({ to, subject, text }) {
  const key = String(process.env.RESEND_API_KEY || '').trim();
  if (!key) return null;
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: clean(FROM), to: [extractAddr(to)], subject: clean(subject), text: String(text || '') }),
    signal: AbortSignal.timeout(8000)
  });
  if (!r.ok) throw new Error('Resend HTTP ' + r.status);
  return { queued: true, transport: 'resend' };
}

function deliver(payload) {
  const res = writeOutbox(payload);
  if (process.env.RESEND_API_KEY) {
    sendViaResend(payload).catch(e => console.error('[mailer:resend]', e.message));
  } else if (process.env.SMTP_HOST) {
    sendViaSmtp(payload).catch(e => console.error('[mailer:smtp]', e.message));
  }
  return res;
}

function sendPasswordReset({ name, email, link, expiresMinutes }) {
  return deliver({
    to: name ? `${clean(name)} <${clean(email)}>` : clean(email),
    subject: 'Reset your BMSCE LMS password',
    text: [
      `Hi ${clean(name) || 'there'},`,
      '',
      'We received a request to reset the password for your BMSCE LMS account.',
      'Open the link below to choose a new password:',
      '',
      link,
      '',
      `This link expires in ${expiresMinutes} minutes and can only be used once.`,
      "If you didn't request this, you can safely ignore this email — your password will not change.",
      '',
      '— BMSCE LMS'
    ].join('\r\n')
  });
}

function sendWelcomeEmail({ name, email, loginUrl }) {
  return deliver({
    to: name ? `${clean(name)} <${clean(email)}>` : clean(email),
    subject: 'Welcome to BMSCE LMS',
    text: [
      `Hi ${clean(name) || 'there'},`,
      '',
      'Your BMSCE LMS account has been created.',
      loginUrl ? `Sign in anytime at: ${loginUrl}` : 'You can now sign in to access your courses, quizzes, and coding contests.',
      '',
      '— BMSCE LMS'
    ].join('\r\n')
  });
}

module.exports = { sendPasswordReset, sendWelcomeEmail, OUTBOX };
