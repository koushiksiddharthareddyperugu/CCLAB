'use strict';
/*
 * Transactional mail delivery for BMSCE LMS (zero dependencies).
 *
 * No SMTP / email provider is configured in this project, so messages are written as
 * RFC 5322 .eml files to a private local outbox (server/data/outbox by default, which is
 * git-ignored). This behaves like a local mail spool: nothing is printed to the console or
 * returned to the browser. Plug a real provider into deliver() for production.
 */
const fs = require('fs'), path = require('path'), crypto = require('crypto');

const OUTBOX = process.env.MAIL_OUTBOX_DIR || path.join(process.env.DATA_DIR || path.join(__dirname, 'data'), 'outbox');
const FROM = process.env.MAIL_FROM || 'BMSCE LMS <no-reply@bmsce.ac.in>';

const clean = s => String(s || '').replace(/[\r\n]+/g, ' ').trim();

function deliver({ to, subject, text }) {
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
  return { queued: true };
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

module.exports = { sendPasswordReset, OUTBOX };
