import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Create two isolated device folders simulating Savar Laptop (LP) and Kuril Mobile (MB)
const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'mfm-sync-test-'));
const laptopDir = path.join(tmpRoot, 'laptop-MadrasaData');
const mobileDir = path.join(tmpRoot, 'mobile-MadrasaData');
fs.mkdirSync(laptopDir, { recursive: true });
fs.mkdirSync(mobileDir, { recursive: true });

function copyNewerFiles(srcRoot, dstRoot) {
  let copied = 0;
  for (const entry of fs.readdirSync(srcRoot, { withFileTypes: true })) {
    const srcPath = path.join(srcRoot, entry.name);
    const dstPath = path.join(dstRoot, entry.name);
    if (entry.isDirectory()) {
      fs.mkdirSync(dstPath, { recursive: true });
      copied += copyNewerFiles(srcPath, dstPath);
    } else if (entry.name.endsWith('.json') && !entry.name.includes('device.json')) {
      if (!fs.existsSync(dstPath) || fs.statSync(srcPath).mtimeMs > fs.statSync(dstPath).mtimeMs) {
        fs.copyFileSync(srcPath, dstPath);
        copied += 1;
      }
    }
  }
  return copied;
}

const syncStore = await import('../server/syncFolderStore.ts');

// 1. Savar Laptop (LP) creates Student A & Receipt LP-1001 while OFFLINE
process.env.SYNC_DATA_DIR = laptopDir;
process.env.SYNC_DEVICE_CODE = 'LP';
syncStore.writeSyncFolderStore('students-store.json', {
  students: [{ id: 'stu-lp-1', studentCode: 'MFM-LP-2026-1001', fullNameBn: 'রাকিবুল হাসান', admissionDate: '2026-01-01' }],
});
syncStore.writeSyncFolderStore('receipt-store.json', {
  receipts: [{ id: 'rcp-lp-1', receiptNumber: 'LP-1001', studentId: 'stu-lp-1', amountReceivedPaisa: 50000, issuedAtIso: '2026-12-31T10:00:00Z' }],
});
assert.ok(fs.existsSync(path.join(laptopDir, '.stignore')), '.stignore must be auto-created');

// 2. Kuril Mobile (MB) creates Student B & Receipt MB-1001 while OFFLINE
process.env.SYNC_DATA_DIR = mobileDir;
process.env.SYNC_DEVICE_CODE = 'MB';
syncStore.writeSyncFolderStore('students-store.json', {
  students: [{ id: 'stu-mb-1', studentCode: 'MFM-MB-2026-1001', fullNameBn: 'তাহমিদ ইসলাম', admissionDate: '2026-01-02' }],
});
syncStore.writeSyncFolderStore('receipt-store.json', {
  receipts: [{ id: 'rcp-mb-1', receiptNumber: 'MB-1001', studentId: 'stu-mb-1', amountReceivedPaisa: 75000, issuedAtIso: '2026-12-31T10:01:00Z' }],
});

// 3. Both come online → Syncthing copies files bidirectionally!
copyNewerFiles(laptopDir, mobileDir);
copyNewerFiles(mobileDir, laptopDir);

// 4. Verify BOTH devices now see BOTH students and BOTH receipts with ZERO loss or collision!
process.env.SYNC_DATA_DIR = laptopDir;
const lpStudents = syncStore.readSyncFolderStore('students-store.json');
const lpReceipts = syncStore.readSyncFolderStore('receipt-store.json');
assert.equal(lpStudents.students.length, 2, 'Laptop must see both students after sync');
assert.equal(lpReceipts.receipts.length, 2, 'Laptop must see both receipts after sync');
assert.deepEqual(
  lpReceipts.receipts.map((r) => r.receiptNumber).sort(),
  ['LP-1001', 'MB-1001'],
  'Receipt numbers must not collide across devices'
);

// 5. Simulate a Syncthing conflict file on the SAME student record (newer edit wins!)
const conflictFile = path.join(laptopDir, 'students', 'stu-lp-1.sync-conflict-20261231-100500-MB.json');
fs.writeFileSync(
  conflictFile,
  JSON.stringify({
    id: 'stu-lp-1',
    collection: 'students',
    updatedAtMs: Date.now() + 60_000,
    updatedByDevice: 'MB',
    deleted: false,
    data: { id: 'stu-lp-1', studentCode: 'MFM-LP-2026-1001', fullNameBn: 'রাকিবুল হাসান (আপডেটেড)', admissionDate: '2026-01-01' },
  })
);
const mergedAfterConflict = syncStore.readSyncFolderStore('students-store.json');
const updatedStu = mergedAfterConflict.students.find((s) => s.id === 'stu-lp-1');
assert.equal(updatedStu.fullNameBn, 'রাকিবুল হাসান (আপডেটেড)', 'Newer conflict edit must win');

// 6. Verify 1-click backup & restore into a brand-new empty device folder
const backup = syncStore.createSyncBackupPayload();
const restoreDir = path.join(tmpRoot, 'fresh-restore-MadrasaData');
process.env.SYNC_DATA_DIR = restoreDir;
const restoreRes = syncStore.restoreSyncBackupPayload(backup);
assert.ok(restoreRes.restored >= 4, 'Backup restore must restore all records');
const restoredStudents = syncStore.readSyncFolderStore('students-store.json');
assert.equal(restoredStudents.students.length, 2, 'Restored folder must contain both students');

// 7. Verify status snapshot
const status = syncStore.getSyncStatusSnapshot();
assert.equal(status.enabled, true);
assert.equal(status.totalRecords, 4);

// Cleanup
fs.rmSync(tmpRoot, { recursive: true, force: true });
console.log('ALL SYNCTHING OFFLINE MERGE, CONFLICT, BACKUP & RESTORE TESTS PASSED!');
