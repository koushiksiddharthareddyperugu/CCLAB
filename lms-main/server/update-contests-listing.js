'use strict';
const fs = require('fs');
const path = require('path');
const { db, tx, backupDatabase, buildContestInfo, DB_FILE } = require('./db');

const LISTED_CONTESTS = [
  {
    id: 'see3-lv-jan2027',
    title: 'CCO SEE L to V Section January 2027',
    status: 'live',
    durationMinutes: 150,
    participants: 725,
    date: '02 Jan 2027',
    startTime: '11:15 am',
    endTime: '01:45 pm',
    regCloseTime: '11:45 am',
    cardDate: '02 Jan 2027, 11:15 am IST',
    startsAt: '2027-01-02T11:15:00+05:30',
    endsAt: '2027-01-02T13:45:00+05:30',
    enforceWindow: false,
    description: 'CCO SEE L to V Section January 2027',
    subtitle: 'Competitive · Competitive Coding',
    tags: ['Course', 'Proctored', 'ICPC', 'SEB Required'],
    proctoring: 'BASIC',
    access: 'COURSE ONLY',
    organizer: 'Admin'
  },
  {
    id: 'cie3-lv',
    title: 'CCO CIE 3 L to V Section December 2026',
    status: 'ended',
    durationMinutes: 120,
    participants: 724,
    date: '19 Dec 2026',
    startTime: '09:00 am',
    endTime: '11:00 am',
    regCloseTime: '09:30 am',
    cardDate: '19 Dec 2026, 09:00 am',
    description: 'CCO CIE 3 L to V Section December 2026',
    subtitle: 'Competitive · ICPC · Competitive Coding',
    tags: ['Course', 'Proctored'],
    proctoring: 'BASIC',
    access: 'COURSE ONLY',
    organizer: 'Admin'
  },
  {
    id: 'cie2',
    title: 'CCO CIE 2 L to V Section December 2026',
    status: 'ended',
    durationMinutes: 120,
    participants: 724,
    date: '05 Dec 2026',
    startTime: '11:15 am',
    endTime: '01:15 pm',
    regCloseTime: '11:45 am',
    cardDate: '05 Dec 2026, 11:15 am',
    description: 'CCO CIE 2 L to V Section December 2026',
    subtitle: 'Competitive · ICPC · Competitive Coding',
    tags: ['Course', 'Proctored'],
    proctoring: 'BASIC',
    access: 'COURSE ONLY',
    organizer: 'Admin'
  },
  {
    id: 'cie1',
    title: 'CIE 1 5K 5U 5O 2nd NOV 2026',
    status: 'ended',
    durationMinutes: 110,
    participants: 200,
    date: '02 Nov 2026',
    startTime: '03:10 pm',
    endTime: '05:00 pm',
    regCloseTime: '03:40 pm',
    cardDate: '02 Nov 2026, 03:10 pm',
    description: 'CIE 1 5K 5U 5O section 2nd NOV 2026',
    subtitle: 'Competitive · ICPC · Competitive Coding',
    tags: ['Course', 'Proctored'],
    proctoring: 'STANDARD',
    access: 'COURSE ONLY',
    organizer: 'Admin'
  },
  {
    id: 'dummy',
    title: 'CIE 1 Dummy',
    status: 'archived',
    durationMinutes: 120,
    participants: 0,
    date: '22 Oct 2026',
    startTime: '09:50 am',
    endTime: '11:50 am',
    regCloseTime: '10:20 am',
    cardDate: '22 Oct 2026, 09:50 am',
    description: 'CIE 1 CCO',
    subtitle: 'Competitive · ICPC · Competitive Coding',
    tags: ['Course', 'Code', 'Proctored'],
    proctoring: 'BASIC',
    access: 'COURSE ONLY',
    organizer: 'Admin'
  }
];

console.log('Target DB:', DB_FILE);
const bdir = path.join(path.dirname(DB_FILE), 'backups');
const before = fs.existsSync(bdir) ? new Set(fs.readdirSync(bdir)) : new Set();
backupDatabase('pre-contests-listing-update');
const created = fs.existsSync(bdir) ? fs.readdirSync(bdir).filter(f => !before.has(f)) : [];
console.log('Backup created:', created.length ? path.join(bdir, created[0]) : '(none)');

tx(() => {
  const keepIds = LISTED_CONTESTS.map(c => c.id);
  const placeholders = keepIds.map(() => '?').join(',');
  db.prepare(`UPDATE contests SET listed=0 WHERE id NOT IN (${placeholders})`).run(...keepIds);

  const upd = db.prepare('UPDATE contests SET title=?, duration_ms=?, participants=?, status=?, info_json=?, listed=1 WHERE id=?');
  for (const cfg of LISTED_CONTESTS) {
    const existing = db.prepare('SELECT id FROM contests WHERE id=?').get(cfg.id);
    if (!existing) throw new Error('Expected existing contest not found: ' + cfg.id);
    const info = buildContestInfo(cfg);
    upd.run(cfg.title, cfg.durationMinutes * 60000, cfg.participants, cfg.status, JSON.stringify(info), cfg.id);
  }
});

console.log('\n=== VISIBLE (LISTED=1) CONTESTS ===');
for (const r of db.prepare('SELECT id, title, duration_ms, participants, status, seb_required, listed, info_json FROM contests WHERE listed=1 ORDER BY duration_ms DESC').all()) {
  const info = JSON.parse(r.info_json || '{}');
  const probs = db.prepare('SELECT COUNT(*) n FROM problems WHERE contest_id=?').get(r.id).n || (r.id === 'dummy' ? 5 : 0);
  const atts = db.prepare('SELECT COUNT(*) n FROM attempts WHERE contest_id=?').get(r.id).n;
  console.log({ id: r.id, title: r.title, status: r.status, participants: r.participants, problems: probs, durationMs: r.duration_ms, tags: info.tags, cardDate: info.cardDate, seb_required: r.seb_required, attempts: atts });
}

console.log('\n=== HIDDEN (LISTED=0) CONTESTS (PRESERVED IN DB) ===');
for (const r of db.prepare('SELECT id, title, status, listed FROM contests WHERE listed=0 ORDER BY id').all()) {
  const probs = db.prepare('SELECT COUNT(*) n FROM problems WHERE contest_id=?').get(r.id).n;
  const atts = db.prepare('SELECT COUNT(*) n FROM attempts WHERE contest_id=?').get(r.id).n;
  console.log({ id: r.id, title: r.title, status: r.status, listed: r.listed, problems: probs, attempts: atts });
}

console.log('\nTotal contests in DB:', db.prepare('SELECT COUNT(*) n FROM contests').get().n);
console.log('Total submissions in DB:', db.prepare('SELECT COUNT(*) n FROM submissions').get().n);
