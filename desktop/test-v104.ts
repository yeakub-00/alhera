import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mfm-v104-'));
process.env.MFM_NO_AUTOSTART = '1';
process.env.NODE_ENV = 'production';
process.env.SYNC_DATA_DIR = tmp;
process.env.SYNC_DEVICE_CODE = 'LP';
process.env.SESSION_SECRET = 'test-secret-0123456789abcdef0123456789abcdef';

const { startServer } = await import('../dist-server/server.mjs');
const srv = await startServer({ port: 0, host: '127.0.0.1', distDir: path.resolve('dist') });
const base = `http://127.0.0.1:${srv.port}`;

const sj = (await (
  await fetch(`${base}/api/auth/setup-first-admin`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fullNameBn: 'অ্যাডমিন', phone: '01712345678', password: 'password123' }),
  })
).json()) as { accessToken: string };
const hdrs = { 'Content-Type': 'application/json', Authorization: `Bearer ${sj.accessToken}` };

const stuRes = (await (
  await fetch(`${base}/api/students`, {
    method: 'POST',
    headers: hdrs,
    body: JSON.stringify({
      fullNameBn: 'মোঃ সালমান',
      classNameBn: '১ম শ্রেণি',
      customMonthlyFeePaisa: 50000,
    }),
  })
).json()) as { student: { id: string } };

// Cut a direct 13-head receipt WITHOUT generating monthly invoices first!
const payRes = await fetch(`${base}/api/payments/collect`, {
  method: 'POST',
  headers: hdrs,
  body: JSON.stringify({
    studentId: stuRes.student.id,
    invoiceIds: [],
    amountPaisa: 50000,
    paymentMethod: 'cash',
    idempotencyKey: 'test-idem-v104-0001',
    allowExcessAsCredit: false,
    feeItems: [{ key: 'monthly_tuition_fee', amountPaisa: 50000, monthLabelBn: 'ডিসেম্বর ২০২৬' }],
  }),
});
assert.equal(payRes.status, 201, 'Direct payment should succeed');

const summary = (await (
  await fetch(`${base}/api/reports/live-summary`, { headers: hdrs })
).json()) as { totalCollectedPaisa: number; cashCollectedPaisa: number; totalReceiptsCount: number; collectionPercent: number };

assert.equal(summary.totalCollectedPaisa, 50000, 'Dashboard totalCollectedPaisa MUST include direct receipt!');
assert.equal(summary.cashCollectedPaisa, 50000);
assert.equal(summary.totalReceiptsCount, 1);
assert.equal(summary.collectionPercent, 100);

console.log('TEST v1.0.4 PASSED (direct receipt updates dashboard live-summary):', summary);

await srv.close();
fs.rmSync(tmp, { recursive: true, force: true });
process.exit(0);
