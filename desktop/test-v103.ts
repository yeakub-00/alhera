import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { validateStudentSheets } from '../src/utils/studentCsv.ts';

// 1. Multi-sheet + inline class heading + name-only (NO father, NO phone!)
const s = validateStudentSheets([
  { sheetName: 'প্লে', rows: [['আহমদ উল্লাহ'], ['রাফি ইসলাম']] },
  { sheetName: 'Class 5', rows: [['শিক্ষার্থীর নাম'], ['হাসান মাহমুদ']] },
  { sheetName: 'Sheet1', rows: [['১ম শ্রেণি'], ['তারিকুল ইসলাম'], ['নূর মোহাম্মদ']] },
]);
assert.equal(s.fatalError, null);
assert.equal(s.validRows.length, 5, 'Should import 5 name-only students across sheets and inline headings');
assert.equal(s.classCounts['প্লে'], 2);
assert.equal(s.classCounts['৫ম শ্রেণি'], 1);
assert.equal(s.classCounts['১ম শ্রেণি'], 2);
console.log('TEST 1 PASSED (multi-sheet + inline class + name-only):', s.classCounts);

// 2. Full E2E server test: import without father/phone -> re-import upsert WITH father/phone -> unpaid-students report
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mfm-v103-'));
process.env.MFM_NO_AUTOSTART = '1';
process.env.NODE_ENV = 'production';
process.env.SYNC_DATA_DIR = tmp;
process.env.SYNC_DEVICE_CODE = 'LP';
process.env.SESSION_SECRET = 'test-secret-0123456789abcdef0123456789abcdef';

const { startServer } = await import('../dist-server/server.mjs');
const srv = await startServer({ port: 0, host: '127.0.0.1', distDir: path.resolve('dist') });
const base = `http://127.0.0.1:${srv.port}`;

const sj = await (
  await fetch(`${base}/api/auth/setup-first-admin`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fullNameBn: 'অ্যাডমিন', phone: '01712345678', password: 'password123' }),
  })
).json() as { accessToken: string };
const hdrs = { 'Content-Type': 'application/json', Authorization: `Bearer ${sj.accessToken}` };

const imp1 = await (
  await fetch(`${base}/api/students/bulk-import`, {
    method: 'POST',
    headers: hdrs,
    body: JSON.stringify({ students: s.validRows.map((r) => r.payload) }),
  })
).json() as { createdCount: number; updatedCount: number };
assert.equal(imp1.createdCount, 5);
assert.equal(imp1.updatedCount, 0);

// Re-import Ahmad & Hasan WITH father's name + mobile number
const s2 = validateStudentSheets([
  {
    sheetName: 'Data',
    rows: [
      ['শিক্ষার্থীর নাম', 'শ্রেণি', 'পিতার নাম', 'মোবাইল'],
      ['আহমদ উল্লাহ', 'play', 'করিম উদ্দিন', '01811223344'],
      ['হাসান মাহমুদ', '5', 'আব্দুর রহিম', '01911223355'],
    ],
  },
]);
const imp2 = await (
  await fetch(`${base}/api/students/bulk-import`, {
    method: 'POST',
    headers: hdrs,
    body: JSON.stringify({ students: s2.validRows.map((r) => r.payload) }),
  })
).json() as { createdCount: number; updatedCount: number };
assert.equal(imp2.createdCount, 0, 'Must NOT duplicate on re-upload');
assert.equal(imp2.updatedCount, 2, 'Must UPDATE 2 existing students');

const unpaidAll = await (
  await fetch(`${base}/api/reports/unpaid-students?month=2026-12`, { headers: hdrs })
).json() as { totalUnpaid: number; unpaidStudents: Array<{ fullNameBn: string; fatherNameBn: string; guardianPhone: string }> };
assert.equal(unpaidAll.totalUnpaid, 5);
const ahmad = unpaidAll.unpaidStudents.find((x) => x.fullNameBn === 'আহমদ উল্লাহ');
assert.equal(ahmad?.fatherNameBn, 'করিম উদ্দিন');
assert.equal(ahmad?.guardianPhone, '01811223344');

const unpaidPlay = await (
  await fetch(`${base}/api/reports/unpaid-students?month=2026-12&className=${encodeURIComponent('প্লে')}`, { headers: hdrs })
).json() as { unpaidStudents: unknown[] };
assert.equal(unpaidPlay.unpaidStudents.length, 2);

console.log('TEST 2 PASSED (upsert + unpaid-students report):', {
  created: imp1.createdCount,
  updated: imp2.updatedCount,
  totalUnpaid: unpaidAll.totalUnpaid,
  playUnpaid: unpaidPlay.unpaidStudents.length,
});

await srv.close();
fs.rmSync(tmp, { recursive: true, force: true });
process.exit(0);
