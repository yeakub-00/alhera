import { Capacitor } from '@capacitor/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { scrypt } from '@noble/hashes/scrypt.js';

/**
 * Offline Syncthing record-per-file API adapter for the Android APK (Capacitor).
 *
 * Reads/writes the EXACT same `Documents/MadrasaData/<collection>/<id>.json`
 * envelope format as `server/syncFolderStore.ts` on the Windows desktop app:
 *   { id, collection, updatedAtMs, updatedByDevice, deleted, data }
 *
 * Password hashing uses `@noble/hashes/scrypt` with Node's default scrypt params
 * (N=16384, r=8, p=1, dkLen=64), so accounts created on the laptop `.exe` work
 * identically offline on Android and vice-versa.
 */

interface SyncEnvelope<T = Record<string, unknown>> {
  id: string;
  collection: string;
  updatedAtMs: number;
  updatedByDevice: string;
  deleted: boolean;
  data: T | null;
}

const SYNC_ROOT = 'MadrasaData';
const DEVICE_CODE = 'MB';
const COLLECTIONS = [
  'auth_users',
  'students',
  'fee_class_defaults',
  'fee_student_overrides',
  'fee_student_refs',
  'fee_locked_invoices',
  'invoices',
  'invoice_batches',
  'payments',
  'payment_credits',
  'receipts',
  'madrasa_profile',
  'expenses',
  'waivers',
] as const;

const SESSION_KEY = 'mfm_offline_mobile_session_v1';
const BENGALI_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'] as const;

const DEFAULT_CLASSES = [
  'প্লে', 'নার্সারি', '১ম শ্রেণি', '২য় শ্রেণি', '৩য় শ্রেণি', '৪র্থ শ্রেণি',
  '৫ম শ্রেণি', '৬ষ্ঠ শ্রেণি', '৭ম শ্রেণি', '৮ম শ্রেণি', '৯ম শ্রেণি', '১০ম শ্রেণি (দাখিল)',
];

const DEFAULT_CLASS_FEES: Array<[string, string, number]> = [
  ['cfd-001', 'প্লে', 30000],
  ['cfd-002', 'নার্সারি', 35000],
  ['cfd-003', '১ম শ্রেণি', 40000],
  ['cfd-004', '২য় শ্রেণি', 45000],
  ['cfd-006', '৩য় শ্রেণি', 50000],
  ['cfd-007', '৪র্থ শ্রেণি', 55000],
  ['cfd-008', '৫ম শ্রেণি', 60000],
  ['cfd-009', '৬ষ্ঠ শ্রেণি', 70000],
  ['cfd-010', '৭ম শ্রেণি', 75000],
  ['cfd-011', '৮ম শ্রেণি', 80000],
  ['cfd-013', '৯ম শ্রেণি', 90000],
  ['cfd-015', '১০ম শ্রেণি (দাখিল)', 100000],
];

const DEFAULT_PROFILE = {
  madrasaNameBn: 'AL-HERA DAKHIL MADRASAH',
  madrasaTaglineBn: 'ঘোষবাগ, জিরাবো, আশুলিয়া, ঢাকা',
  addressBn: 'ঘোষবাগ, জিরাবো, আশুলিয়া, ঢাকা',
  phoneBn: '০১৭০০-০০০০০০',
  email: null,
  logoVariant: 'crest-emerald',
  footerNoteBn: 'জাযাকাল্লাহু খাইরান।',
  updatedAtIso: '2026-10-01T08:00:00+06:00',
};

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function randomHex(byteLen: number): string {
  const buf = new Uint8Array(byteLen);
  crypto.getRandomValues(buf);
  return toHex(buf);
}

function hashPasswordScrypt(plain: string): { salt: string; hash: string } {
  const salt = randomHex(16);
  const enc = new TextEncoder();
  const derived = scrypt(enc.encode(plain), enc.encode(salt), {
    N: 16384,
    r: 8,
    p: 1,
    dkLen: 64,
  });
  return { salt, hash: toHex(derived) };
}

function verifyPasswordScrypt(plain: string, salt: string, expectedHex: string): boolean {
  try {
    const enc = new TextEncoder();
    const derived = scrypt(enc.encode(plain), enc.encode(salt), {
      N: 16384,
      r: 8,
      p: 1,
      dkLen: 64,
    });
    return toHex(derived) === expectedHex.toLowerCase();
  } catch {
    return false;
  }
}

function normalizePhone(raw: string): string | null {
  let out = String(raw || '');
  for (let i = 0; i < BENGALI_DIGITS.length; i += 1) {
    out = out.replaceAll(BENGALI_DIGITS[i], String(i));
  }
  const compact = out.trim().replace(/[\s\-().]/g, '');
  let c = compact;
  if (c.startsWith('+8801')) c = c.slice(3);
  else if (c.startsWith('8801')) c = c.slice(2);
  return /^01[3-9]\d{8}$/.test(c) ? c : null;
}

function safeFileStem(id: string): string {
  return String(id || 'item').trim().replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 100);
}

async function ensureDirs(): Promise<void> {
  try {
    await Filesystem.mkdir({
      path: SYNC_ROOT,
      directory: Directory.Documents,
      recursive: true,
    });
    for (const col of COLLECTIONS) {
      await Filesystem.mkdir({
        path: `${SYNC_ROOT}/${col}`,
        directory: Directory.Documents,
        recursive: true,
      }).catch(() => {});
    }
    try {
      await Filesystem.stat({
        path: `${SYNC_ROOT}/.stignore`,
        directory: Directory.Documents,
      });
    } catch {
      await Filesystem.writeFile({
        path: `${SYNC_ROOT}/.stignore`,
        directory: Directory.Documents,
        data: '*.tmp\n*.syncthing.*\n.device-local.json\nmeta/device.json\n',
        encoding: Encoding.UTF8,
      }).catch(() => {});
    }
  } catch {
    // Permission may still be pending; surface cleanly on actual write
  }
}

async function readCol(collection: string): Promise<{ live: SyncEnvelope[]; all: Map<string, SyncEnvelope>; conflicts: number }> {
  const all = new Map<string, SyncEnvelope>();
  let conflicts = 0;
  try {
    const listed = await Filesystem.readdir({
      path: `${SYNC_ROOT}/${collection}`,
      directory: Directory.Documents,
    });
    for (const f of listed.files) {
      const name = typeof f === 'string' ? f : f.name;
      if (!name.endsWith('.json') || name.endsWith('.tmp') || name.includes('.syncthing.')) continue;
      if (name.includes('.sync-conflict-')) conflicts += 1;
      try {
        const res = await Filesystem.readFile({
          path: `${SYNC_ROOT}/${collection}/${name}`,
          directory: Directory.Documents,
          encoding: Encoding.UTF8,
        });
        const text = typeof res.data === 'string' ? res.data : '';
        if (!text.trim()) continue;
        const parsed = JSON.parse(text) as Partial<SyncEnvelope>;
        if (!parsed || typeof parsed !== 'object') continue;
        const id = typeof parsed.id === 'string' && parsed.id ? parsed.id : name.replace(/\.json$/, '');
        const env: SyncEnvelope = {
          id,
          collection,
          updatedAtMs: typeof parsed.updatedAtMs === 'number' ? parsed.updatedAtMs : 0,
          updatedByDevice: typeof parsed.updatedByDevice === 'string' ? parsed.updatedByDevice : 'UNKNOWN',
          deleted: Boolean(parsed.deleted),
          data: parsed.deleted ? null : ((parsed.data as Record<string, unknown>) ?? null),
        };
        const prev = all.get(id);
        if (!prev || env.updatedAtMs > prev.updatedAtMs || (env.updatedAtMs === prev.updatedAtMs && env.updatedByDevice > prev.updatedByDevice)) {
          all.set(id, env);
        }
      } catch {
        // Ignore transient partial file
      }
    }
  } catch {
    // Directory missing/empty
  }
  const live = Array.from(all.values()).filter((e) => !e.deleted && e.data !== null);
  return { live, all, conflicts };
}

async function writeRec(collection: string, id: string, data: Record<string, unknown> | null, deleted = false): Promise<void> {
  await ensureDirs();
  const env: SyncEnvelope = {
    id,
    collection,
    updatedAtMs: Date.now(),
    updatedByDevice: DEVICE_CODE,
    deleted,
    data: deleted ? null : data,
  };
  await Filesystem.writeFile({
    path: `${SYNC_ROOT}/${collection}/${safeFileStem(id)}.json`,
    directory: Directory.Documents,
    data: JSON.stringify(env, null, 2),
    encoding: Encoding.UTF8,
    recursive: true,
  });
}

function getSession(): { token: string; user: Record<string, unknown> } | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function setSession(user: Record<string, unknown>): string {
  const token = `mb1.${randomHex(16)}`;
  localStorage.setItem(SESSION_KEY, JSON.stringify({ token, user }));
  return token;
}

function toSafeUser(u: Record<string, unknown>): Record<string, unknown> {
  return {
    id: u.id,
    email: u.email ?? null,
    fullNameBn: u.fullNameBn,
    phone: u.phone ?? null,
    role: u.role,
    isActive: u.isActive !== false,
  };
}

function jsonResp(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

async function getClassDefaults(): Promise<Record<string, unknown>[]> {
  const { live } = await readCol('fee_class_defaults');
  if (live.length > 0) return live.map((e) => e.data!);
  return DEFAULT_CLASS_FEES.map(([id, classNameBn, defaultMonthlyFeePaisa]) => ({
    id,
    classNameBn,
    defaultMonthlyFeePaisa,
    effectiveFromMonth: '2026-01',
    noteBn: '২০২৬ শিক্ষাবর্ষের ডিফল্ট মাসিক ফি',
    createdByNameBn: 'প্রশাসক',
    createdAtIso: '2026-01-01T08:00:00+06:00',
  }));
}

async function handleOfflineApi(urlPath: string, method: string, bodyRaw: string): Promise<Response> {
  await ensureDirs();
  const url = new URL(urlPath, 'https://local.mfm');
  const p = url.pathname;
  const m = method.toUpperCase();
  const body = bodyRaw ? (JSON.parse(bodyRaw) as Record<string, unknown>) : {};

  // --- Setup & Auth ---
  if (p === '/api/auth/setup-status' && m === 'GET') {
    const users = (await readCol('auth_users')).live;
    return jsonResp({ offlineSyncEnabled: true, needsSetup: users.length === 0 });
  }

  if (p === '/api/auth/setup-first-admin' && m === 'POST') {
    const users = (await readCol('auth_users')).live;
    if (users.length > 0) return jsonResp({ error: 'ইতিমধ্যেই অ্যাডমিন অ্যাকাউন্ট তৈরি আছে।' }, 409);
    const phone = normalizePhone(String(body.phone || ''));
    const pw = String(body.password || '');
    if (!phone || pw.length < 6) return jsonResp({ error: 'সঠিক মোবাইল ও কমপক্ষে ৬ অক্ষরের পাসওয়ার্ড দিন।' }, 400);
    const creds = hashPasswordScrypt(pw);
    const nowIso = new Date().toISOString();
    const user: Record<string, unknown> = {
      id: `usr-${crypto.randomUUID().slice(0, 8)}`,
      fullNameBn: String(body.fullNameBn || 'প্রধান অ্যাডমিন').trim(),
      phone,
      email: null,
      role: 'admin',
      isActive: true,
      passwordSalt: creds.salt,
      passwordHash: creds.hash,
      tokenVersion: 1,
      isDefaultDemoAccount: false,
      createdAtIso: nowIso,
      updatedAtIso: nowIso,
    };
    await writeRec('auth_users', String(user.id), user);
    const accessToken = setSession(toSafeUser(user));
    return jsonResp({ user: toSafeUser(user), accessToken }, 201);
  }

  if (p === '/api/auth/login' && m === 'POST') {
    const ident = String(body.identifier || '').trim();
    const pw = String(body.password || '');
    const phone = normalizePhone(ident);
    const users = (await readCol('auth_users')).live.map((e) => e.data!);
    const found = users.find((u) => (phone && u.phone === phone) || (u.email && String(u.email).toLowerCase() === ident.toLowerCase()));
    if (!found || found.isActive === false) return jsonResp({ error: 'ব্যবহারকারী পাওয়া যায়নি অথবা নিষ্ক্রিয়।' }, 401);
    if (!verifyPasswordScrypt(pw, String(found.passwordSalt || ''), String(found.passwordHash || ''))) {
      return jsonResp({ error: 'মোবাইল নম্বর অথবা পাসওয়ার্ড সঠিক নয়।' }, 401);
    }
    const safe = toSafeUser(found);
    return jsonResp({ user: safe, accessToken: setSession(safe) });
  }

  if (p === '/api/auth/logout' && m === 'POST') {
    localStorage.removeItem(SESSION_KEY);
    return jsonResp({ ok: true });
  }

  if (p === '/api/auth/me' && m === 'GET') {
    const sess = getSession();
    if (!sess) return jsonResp({ error: 'লগইন করুন।' }, 401);
    return jsonResp({ user: sess.user });
  }

  const sess = getSession();
  if (!sess) return jsonResp({ error: 'অনুমোদিত সেশন পাওয়া যায়নি। পুনরায় লগইন করুন।' }, 401);
  const currentUser = sess.user;
  const isAdmin = currentUser.role === 'admin';

  // --- Sync Status, Refresh, Backup & Restore ---
  if (p === '/api/sync/status' && m === 'GET') {
    const collections: Record<string, number> = {};
    let totalRecords = 0;
    let conflictFilesCount = 0;
    for (const col of COLLECTIONS) {
      const r = await readCol(col);
      collections[col] = r.live.length;
      totalRecords += r.live.length;
      conflictFilesCount += r.conflicts;
    }
    return jsonResp({
      enabled: true,
      mode: 'syncthing-folder',
      dataDir: 'Documents/MadrasaData',
      deviceCode: DEVICE_CODE,
      totalRecords,
      collections,
      conflictFilesCount,
      lastScanMs: Date.now(),
      lastChangeMs: Date.now(),
      lastError: null,
    });
  }

  if (p === '/api/sync/refresh' && m === 'POST') {
    return handleOfflineApi('/api/sync/status', 'GET', '');
  }

  if (p === '/api/sync/backup' && m === 'GET') {
    if (!isAdmin) return jsonResp({ error: 'শুধু অ্যাডমিন ব্যাকআপ নিতে পারবেন।' }, 403);
    const records: SyncEnvelope[] = [];
    for (const col of COLLECTIONS) {
      const { all } = await readCol(col);
      for (const env of all.values()) records.push(env);
    }
    return jsonResp({
      format: 'mfm-syncthing-backup-v1',
      createdAtIso: new Date().toISOString(),
      deviceCode: DEVICE_CODE,
      records,
    });
  }

  if (p === '/api/sync/restore' && m === 'POST') {
    if (!isAdmin) return jsonResp({ error: 'শুধু অ্যাডমিন রিস্টোর করতে পারবেন।' }, 403);
    const records = Array.isArray(body.records) ? (body.records as SyncEnvelope[]) : [];
    let restored = 0;
    let skippedOlder = 0;
    for (const env of records) {
      if (!env?.collection || !env?.id) continue;
      await writeRec(env.collection, env.id, env.data, Boolean(env.deleted));
      restored += 1;
    }
    return jsonResp({ ok: true, restored, skippedOlder });
  }

  // --- Auth Users ---
  if (p === '/api/auth/users' && m === 'GET') {
    const users = (await readCol('auth_users')).live.map((e) => toSafeUser(e.data!));
    return jsonResp({ users });
  }
  if (p === '/api/auth/users' && m === 'POST') {
    if (!isAdmin) return jsonResp({ error: 'শুধু অ্যাডমিন নতুন ব্যবহারকারী যোগ করতে পারবেন।' }, 403);
    const phone = normalizePhone(String(body.phone || ''));
    const pw = String(body.password || '');
    if (!phone || pw.length < 6) return jsonResp({ error: 'সঠিক মোবাইল নম্বর ও কমপক্ষে ৬ অক্ষরের পাসওয়ার্ড দিন।' }, 400);
    const creds = hashPasswordScrypt(pw);
    const nowIso = new Date().toISOString();
    const user: Record<string, unknown> = {
      id: `usr-${crypto.randomUUID().slice(0, 8)}`,
      fullNameBn: String(body.fullNameBn || 'ব্যবহারকারী').trim(),
      phone,
      email: body.email ? String(body.email).trim().toLowerCase() : null,
      role: body.role || 'accountant',
      isActive: true,
      passwordSalt: creds.salt,
      passwordHash: creds.hash,
      tokenVersion: 1,
      isDefaultDemoAccount: false,
      createdAtIso: nowIso,
      updatedAtIso: nowIso,
    };
    await writeRec('auth_users', String(user.id), user);
    return jsonResp({ user: toSafeUser(user) }, 201);
  }
  if (p.startsWith('/api/auth/users/') && (m === 'PATCH' || m === 'PUT')) {
    if (!isAdmin) return jsonResp({ error: 'অনুমতি নেই।' }, 403);
    const uid = decodeURIComponent(p.replace('/api/auth/users/', ''));
    const found = (await readCol('auth_users')).live.find((e) => e.id === uid)?.data;
    if (!found) return jsonResp({ error: 'ব্যবহারকারী পাওয়া যায়নি।' }, 404);
    const updated: Record<string, unknown> = { ...found, updatedAtIso: new Date().toISOString() };
    if (typeof body.fullNameBn === 'string') updated.fullNameBn = body.fullNameBn.trim();
    if (typeof body.role === 'string') updated.role = body.role;
    if (typeof body.isActive === 'boolean') updated.isActive = body.isActive;
    if (typeof body.newPassword === 'string' && body.newPassword.length >= 6) {
      const c = hashPasswordScrypt(body.newPassword);
      updated.passwordSalt = c.salt;
      updated.passwordHash = c.hash;
      updated.tokenVersion = Number(updated.tokenVersion || 1) + 1;
    }
    await writeRec('auth_users', uid, updated);
    return jsonResp({ user: toSafeUser(updated) });
  }

  // --- Students ---
  if (p === '/api/students' && m === 'GET') {
    const students = (await readCol('students')).live.map((e) => e.data!);
    return jsonResp({ students });
  }
  if (p === '/api/students' && m === 'POST') {
    const existing = (await readCol('students')).live.map((e) => e.data!);
    const maxSeq = existing.reduce((max, s) => {
      const mm = String(s.studentCode || '').match(/(\d+)$/);
      return mm ? Math.max(max, Number(mm[1])) : max;
    }, 1000);
    const adm = String(body.admissionDate || new Date().toISOString().slice(0, 10));
    const stu: Record<string, unknown> = {
      id: `stu-${crypto.randomUUID()}`,
      studentCode: `MFM-${DEVICE_CODE}-${adm.slice(0, 4)}-${String(maxSeq + 1).padStart(4, '0')}`,
      fullNameBn: String(body.fullNameBn || '').trim(),
      fatherNameBn: String(body.fatherNameBn || '').trim(),
      guardianNameBn: String(body.fatherNameBn || '').trim(),
      guardianPhone: String(body.guardianPhone || '').trim(),
      classNameBn: String(body.classNameBn || '').trim(),
      sectionNameBn: String(body.sectionNameBn || '').trim(),
      admissionDate: adm,
      status: body.status || 'active',
      isArchived: false,
      archivedAtIso: null,
      isResidential: Boolean(body.isResidential),
      customMonthlyFeePaisa: Number(body.customMonthlyFeePaisa || 0),
      customBoardingFeePaisa: Number(body.customBoardingFeePaisa || 0),
      waiverPaisa: Number(body.waiverPaisa || 0),
      isActive: (body.status || 'active') === 'active',
      hasFinancialHistory: false,
      financialRecordCount: 0,
    };
    await writeRec('students', String(stu.id), stu);
    return jsonResp({ student: stu }, 201);
  }
  if (p.startsWith('/api/students/') && (m === 'PATCH' || m === 'PUT')) {
    const sid = decodeURIComponent(p.replace('/api/students/', '').replace(/\/archive$/, ''));
    const existing = (await readCol('students')).live.find((e) => e.id === sid)?.data;
    if (!existing) return jsonResp({ error: 'শিক্ষার্থী পাওয়া যায়নি।' }, 404);
    const isArch = p.endsWith('/archive');
    const updated: Record<string, unknown> = isArch
      ? { ...existing, isArchived: true, isActive: false, status: 'inactive', archivedAtIso: new Date().toISOString() }
      : { ...existing, ...body, id: sid };
    await writeRec('students', sid, updated);
    return jsonResp({ student: updated });
  }
  if (p === '/api/students/bulk-import' && m === 'POST') {
    const rows = Array.isArray(body.students) ? (body.students as Record<string, unknown>[]) : [];
    const norm = (v: unknown) => String(v ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
    const existingAll = (await readCol('students')).live.map((e) => e.data!);
    const byNameClass = new Map<string, Record<string, unknown>>();
    const byNamePhone = new Map<string, Record<string, unknown>>();
    for (const st of existingAll) {
      if (st.isArchived) continue;
      if (st.fullNameBn && st.classNameBn) byNameClass.set(`${norm(st.fullNameBn)}||${norm(st.classNameBn)}`, st);
      if (st.fullNameBn && st.guardianPhone) byNamePhone.set(`${norm(st.fullNameBn)}||${String(st.guardianPhone).trim()}`, st);
    }
    const touched: Record<string, unknown>[] = [];
    let createdCount = 0;
    let updatedCount = 0;
    for (const r of rows) {
      const nName = norm(r.fullNameBn);
      const nClass = norm(r.classNameBn);
      const cleanPhone = String(r.guardianPhone || '').trim();
      const prev = byNameClass.get(`${nName}||${nClass}`) ?? (cleanPhone ? byNamePhone.get(`${nName}||${cleanPhone}`) : undefined);
      if (prev) {
        const nextFather = String(r.fatherNameBn || '').trim() || String(prev.fatherNameBn || '');
        const nextPhone = cleanPhone || String(prev.guardianPhone || '');
        const updated: Record<string, unknown> = {
          ...prev,
          fullNameBn: String(r.fullNameBn || prev.fullNameBn).trim(),
          fatherNameBn: nextFather,
          guardianNameBn: nextFather,
          guardianPhone: nextPhone,
          classNameBn: String(r.classNameBn || prev.classNameBn).trim(),
          sectionNameBn: String(r.sectionNameBn || '').trim() || String(prev.sectionNameBn || ''),
          customMonthlyFeePaisa: Number(r.customMonthlyFeePaisa || 0) > 0 ? Number(r.customMonthlyFeePaisa) : Number(prev.customMonthlyFeePaisa || 0),
        };
        await writeRec('students', String(updated.id), updated);
        touched.push(updated);
        updatedCount += 1;
      } else {
        const resp = await handleOfflineApi('/api/students', 'POST', JSON.stringify(r));
        const d = await resp.json();
        if (d.student) {
          touched.push(d.student);
          byNameClass.set(`${nName}||${nClass}`, d.student);
          if (cleanPhone) byNamePhone.set(`${nName}||${cleanPhone}`, d.student);
          createdCount += 1;
        }
      }
    }
    return jsonResp({ students: touched, createdCount, updatedCount });
  }

  // --- Expenses & Cashbook ---
  if (p === '/api/expenses' && m === 'GET') {
    const expenses = (await readCol('expenses')).live
      .map((e) => e.data!)
      .sort((a, b) => String(b.expenseDate).localeCompare(String(a.expenseDate)));
    const totalExpensePaisa = expenses.reduce((s, e) => s + Number(e.amountPaisa || 0), 0);
    const cashExpensePaisa = expenses
      .filter((e) => e.paymentMethod === 'cash')
      .reduce((s, e) => s + Number(e.amountPaisa || 0), 0);
    return jsonResp({
      summary: {
        totalCount: expenses.length,
        totalExpensePaisa,
        cashExpensePaisa,
        digitalExpensePaisa: totalExpensePaisa - cashExpensePaisa,
        byCategory: [],
      },
      expenses,
    });
  }
  if (p === '/api/expenses' && m === 'POST') {
    const existing = (await readCol('expenses')).live.map((e) => e.data!);
    const maxNo = existing.reduce((max, e) => {
      const mm = String(e.voucherNumber || '').match(/(\d+)$/);
      return mm ? Math.max(max, Number(mm[1])) : max;
    }, 1000);
    const exp: Record<string, unknown> = {
      id: `exp-${crypto.randomUUID().slice(0, 8)}`,
      voucherNumber: `EXP-${DEVICE_CODE}-${maxNo + 1}`,
      expenseDate: String(body.expenseDate || new Date().toISOString().slice(0, 10)),
      category: body.category || 'other',
      titleBn: String(body.titleBn || '').trim(),
      amountPaisa: Number(body.amountPaisa || 0),
      paymentMethod: body.paymentMethod || 'cash',
      paidToBn: body.paidToBn || null,
      noteBn: body.noteBn || null,
      recordedByNameBn: String(currentUser.fullNameBn || 'অ্যাডমিন'),
      createdAtIso: new Date().toISOString(),
    };
    await writeRec('expenses', String(exp.id), exp);
    return jsonResp({ expense: exp }, 201);
  }
  if (p.startsWith('/api/expenses/') && m === 'DELETE') {
    const eid = decodeURIComponent(p.replace('/api/expenses/', ''));
    await writeRec('expenses', eid, null, true);
    return jsonResp({ ok: true });
  }

  // --- Receipts & Institution Profile ---
  if (p === '/api/receipts/institution' && m === 'GET') {
    const prof = (await readCol('madrasa_profile')).live[0]?.data ?? DEFAULT_PROFILE;
    return jsonResp({ institution: prof });
  }
  if (p === '/api/receipts/institution' && (m === 'PUT' || m === 'PATCH' || m === 'POST')) {
    const prof: Record<string, unknown> = { ...DEFAULT_PROFILE, ...body, updatedAtIso: new Date().toISOString() };
    await writeRec('madrasa_profile', 'profile', prof);
    return jsonResp({ institution: prof });
  }
  if (p === '/api/receipts' && m === 'GET') {
    const receipts = (await readCol('receipts')).live
      .map((e) => e.data!)
      .sort((a, b) => String(b.paymentDateIso || '').localeCompare(String(a.paymentDateIso || '')));
    const totalAmountReceivedPaisa = receipts.reduce((s, r) => s + Number(r.amountReceivedPaisa || 0), 0);
    const cashCount = receipts.filter((r) => r.paymentMethod === 'cash').length;
    return jsonResp({
      institution: (await readCol('madrasa_profile')).live[0]?.data ?? DEFAULT_PROFILE,
      summary: {
        totalReceiptsCount: receipts.length,
        totalAmountReceivedPaisa,
        cashCount,
        digitalCount: receipts.length - cashCount,
      },
      receipts,
    });
  }
  if (p.startsWith('/api/receipts/') && m === 'GET') {
    const key = decodeURIComponent(p.replace('/api/receipts/', ''));
    const receipts = (await readCol('receipts')).live.map((e) => e.data!);
    const found = receipts.find((r) => r.id === key || r.paymentId === key || r.receiptNumber === key);
    if (!found) return jsonResp({ error: 'রসিদ পাওয়া যায়নি।' }, 404);
    return jsonResp(found);
  }

  // --- Fees ---
  if (p === '/api/fees/sync-students' && m === 'POST') return jsonResp({ ok: true });
  if (p === '/api/fees/overview' && m === 'GET') {
    const classDefaults = await getClassDefaults();
    const students = (await readCol('students')).live.map((e) => e.data!).filter((s) => !s.isArchived);
    const classOverviews = DEFAULT_CLASSES.map((cls) => {
      const def = classDefaults.find((c) => c.classNameBn === cls);
      return {
        classNameBn: cls,
        currentDefaultMonthlyFeePaisa: Number(def?.defaultMonthlyFeePaisa || 0),
        effectiveFromMonth: String(def?.effectiveFromMonth || '2026-01'),
        activeStudentCount: students.filter((s) => s.classNameBn === cls && s.isActive).length,
      };
    });
    return jsonResp({
      referenceMonth: url.searchParams.get('month') || '2026-12',
      classOverviews,
      studentConfigs: students.map((s) => ({
        studentId: s.id,
        studentCode: s.studentCode,
        fullNameBn: s.fullNameBn,
        classNameBn: s.classNameBn,
        feeMode: 'class_default',
        baseFeePaisa: Number(s.customMonthlyFeePaisa || 0),
        waiverPaisa: Number(s.waiverPaisa || 0),
        effectiveNetFeePaisa: Math.max(0, Number(s.customMonthlyFeePaisa || 0) - Number(s.waiverPaisa || 0)),
      })),
    });
  }
  if (p === '/api/fees/class-defaults' && m === 'POST') {
    const id = `cfd-${crypto.randomUUID().slice(0, 8)}`;
    const rec: Record<string, unknown> = {
      id,
      classNameBn: body.classNameBn,
      defaultMonthlyFeePaisa: Number(body.defaultMonthlyFeePaisa || 0),
      effectiveFromMonth: body.effectiveFromMonth || '2026-12',
      noteBn: body.noteBn || null,
      createdByNameBn: currentUser.fullNameBn || 'অ্যাডমিন',
      createdAtIso: new Date().toISOString(),
    };
    await writeRec('fee_class_defaults', id, rec);
    return jsonResp({ record: rec }, 201);
  }

  // --- Cashbook, Live Summary, Invoices, Payments, Arrears & Waivers ---
  if (p === '/api/cashbook' && m === 'GET') {
    const dateFrom = url.searchParams.get('dateFrom');
    const dateTo = url.searchParams.get('dateTo');
    const inRange = (iso: string) => {
      const day = String(iso || '').slice(0, 10);
      if (dateFrom && day < dateFrom) return false;
      if (dateTo && day > dateTo) return false;
      return true;
    };
    const receipts = (await readCol('receipts')).live.map((e) => e.data!).filter((r) => inRange(String(r.paymentDateIso || '')));
    const expenses = (await readCol('expenses')).live.map((e) => e.data!).filter((ex) => inRange(String(ex.expenseDate || '')));
    const totalIncomePaisa = receipts.reduce((s, r) => s + Number(r.amountReceivedPaisa || 0), 0);
    const cashIncomePaisa = receipts.filter((r) => r.paymentMethod === 'cash').reduce((s, r) => s + Number(r.amountReceivedPaisa || 0), 0);
    const totalExpensePaisa = expenses.reduce((s, e) => s + Number(e.amountPaisa || 0), 0);
    const cashExpensePaisa = expenses.filter((e) => e.paymentMethod === 'cash').reduce((s, e) => s + Number(e.amountPaisa || 0), 0);
    const entries = [
      ...receipts.map((r) => ({
        id: `in-${r.id}`,
        entryType: 'income',
        dateIso: String(r.paymentDateIso || ''),
        referenceNo: String(r.receiptNumber || ''),
        titleBn: `${r.studentNameBn || 'শিক্ষার্থী'} (${r.classNameBn || ''})`,
        partyBn: String(r.studentNameBn || ''),
        categoryOrMethodBn: r.paymentMethod === 'cash' ? 'নগদ' : 'ডিজিটাল',
        amountPaisa: Number(r.amountReceivedPaisa || 0),
        recordedByNameBn: String(r.receiverNameBn || ''),
      })),
      ...expenses.map((ex) => ({
        id: `ex-${ex.id}`,
        entryType: 'expense',
        dateIso: String(ex.expenseDate || ''),
        referenceNo: String(ex.voucherNumber || ''),
        titleBn: String(ex.titleBn || ''),
        partyBn: String(ex.paidToBn || ''),
        categoryOrMethodBn: ex.paymentMethod === 'cash' ? 'নগদ' : 'ডিজিটাল',
        amountPaisa: Number(ex.amountPaisa || 0),
        recordedByNameBn: String(ex.recordedByNameBn || ''),
      })),
    ].sort((a, b) => b.dateIso.localeCompare(a.dateIso));
    return jsonResp({
      dateFrom,
      dateTo,
      totalIncomePaisa,
      cashIncomePaisa,
      digitalIncomePaisa: totalIncomePaisa - cashIncomePaisa,
      totalExpensePaisa,
      cashExpensePaisa,
      digitalExpensePaisa: totalExpensePaisa - cashExpensePaisa,
      netBalancePaisa: totalIncomePaisa - totalExpensePaisa,
      netCashInHandPaisa: cashIncomePaisa - cashExpensePaisa,
      incomeCount: receipts.length,
      expenseCount: expenses.length,
      expenseByCategory: [],
      entries,
    });
  }

  if (p === '/api/reports/unpaid-students' && m === 'GET') {
    const now = new Date();
    const defaultYm = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const rawMonth = url.searchParams.get('month') || defaultYm;
    const monthYm = /^\d{4}-(0[1-9]|1[0-2])$/.test(rawMonth) ? rawMonth : defaultYm;
    const filterClass = (url.searchParams.get('className') || '').trim();
    const monthNamesBn = [
      'জানুয়ারি', 'ফেব্রুয়ারি', 'মার্চ', 'এপ্রিল', 'মে', 'জুন',
      'জুলাই', 'আগস্ট', 'সেপ্টেম্বর', 'অক্টোবর', 'নভেম্বর', 'ডিসেম্বর',
    ];
    const [yrStr, moStr] = monthYm.split('-');
    const moIdx = Math.max(0, Math.min(11, Number(moStr) - 1));
    const bnYear = String(yrStr).replace(/\d/g, (d) => BENGALI_DIGITS[Number(d)] ?? d);
    const monthLabelBn = `${monthNamesBn[moIdx]} ${bnYear}`;

    const activeStudents = (await readCol('students')).live
      .map((e) => e.data!)
      .filter((s) => !s.isArchived && s.status !== 'inactive');
    const receipts = (await readCol('receipts')).live.map((e) => e.data!);
    const paidIds = new Set<string>();
    for (const r of receipts) {
      const bmList = Array.isArray(r.billingMonths) ? r.billingMonths : [];
      const coversBm = bmList.some((bm) => String(bm).startsWith(monthYm));
      const lbl = String(r.tuitionMonthLabelBn || '');
      const coversLbl = lbl.includes(monthNamesBn[moIdx] ?? '') && (lbl.includes(bnYear) || lbl.includes(yrStr ?? ''));
      const paidThisMonth = String(r.paymentDateIso || '').startsWith(monthYm);
      if (coversBm || coversLbl || paidThisMonth) paidIds.add(String(r.studentId));
    }

    const classMap = new Map<string, { classNameBn: string; totalStudents: number; paidCount: number; unpaidCount: number }>();
    const unpaidStudents: Array<Record<string, unknown>> = [];
    for (const s of activeStudents) {
      const cls = String(s.classNameBn || 'অনির্ধারিত');
      const entry = classMap.get(cls) ?? { classNameBn: cls, totalStudents: 0, paidCount: 0, unpaidCount: 0 };
      entry.totalStudents += 1;
      if (paidIds.has(String(s.id))) {
        entry.paidCount += 1;
      } else {
        entry.unpaidCount += 1;
        if (!filterClass || cls === filterClass) {
          unpaidStudents.push({
            id: s.id,
            studentCode: s.studentCode,
            fullNameBn: s.fullNameBn,
            fatherNameBn: s.fatherNameBn || '',
            guardianPhone: s.guardianPhone || '',
            classNameBn: cls,
            sectionNameBn: s.sectionNameBn || '',
            duePaisa: Math.max(0, Number(s.customMonthlyFeePaisa || 0) - Number(s.waiverPaisa || 0)),
          });
        }
      }
      classMap.set(cls, entry);
    }
    const classes = Array.from(classMap.values());
    const totalUnpaid = classes.reduce((s, c) => s + c.unpaidCount, 0);
    return jsonResp({
      month: monthYm,
      monthLabelBn,
      totalStudents: activeStudents.length,
      totalPaid: activeStudents.length - totalUnpaid,
      totalUnpaid,
      classes,
      unpaidStudents,
    });
  }

  if (p === '/api/reports/live-summary' && m === 'GET') {
    const students = (await readCol('students')).live.map((e) => e.data!).filter((s) => !s.isArchived);
    const active = students.filter((s) => s.isActive);
    const invoices = (await readCol('invoices')).live.map((e) => e.data!);
    const receipts = (await readCol('receipts')).live
      .map((e) => e.data!)
      .sort((a, b) => String(b.paymentDateIso || '').localeCompare(String(a.paymentDateIso || '')));
    const waivers = (await readCol('waivers')).live.map((e) => e.data!);
    const totalCollectedPaisa = receipts.reduce((s, r) => s + Number(r.amountReceivedPaisa || 0), 0);
    const cashCollectedPaisa = receipts
      .filter((r) => r.paymentMethod === 'cash')
      .reduce((s, r) => s + Number(r.amountReceivedPaisa || 0), 0);
    const totalPayablePaisa = invoices.reduce((s, i) => s + Number(i.netPayablePaisa || 0), 0);
    const collectionDenom = totalPayablePaisa > 0 ? totalPayablePaisa : totalCollectedPaisa;
    return jsonResp({
      generatedAtIso: new Date().toISOString(),
      totalStudentsCount: students.length,
      activeStudentsCount: active.length,
      totalInvoicesCount: invoices.length,
      totalGrossPaisa: totalPayablePaisa,
      totalWaiverPaisa: 0,
      totalPayablePaisa,
      totalCollectedPaisa,
      totalDuePaisa: Math.max(0, totalPayablePaisa - totalCollectedPaisa),
      totalRefundReversalsPaisa: 0,
      collectionPercent: collectionDenom > 0 ? Math.min(100, Math.round((totalCollectedPaisa / collectionDenom) * 1000) / 10) : 0,
      cashCollectedPaisa,
      digitalCollectedPaisa: totalCollectedPaisa - cashCollectedPaisa,
      paidInvoiceCount: 0,
      partialInvoiceCount: 0,
      unpaidInvoiceCount: invoices.length,
      fullyWaivedCount: 0,
      dueStudentCount: 0,
      pendingWaiversCount: waivers.filter((w) => w.approvalStatus === 'pending').length,
      totalReceiptsCount: receipts.length,
      recentReceipts: receipts.slice(0, 15),
    });
  }

  if (p === '/api/invoices' && m === 'GET') {
    const invoices = (await readCol('invoices')).live.map((e) => e.data!);
    return jsonResp({ invoices, totalCount: invoices.length, batches: [] });
  }
  if (p === '/api/payments/class-summary' && m === 'GET') {
    const students = (await readCol('students')).live.map((e) => e.data!).filter((s) => !s.isArchived);
    return jsonResp({
      classes: DEFAULT_CLASSES.map((cls) => ({
        classNameBn: cls,
        studentCount: students.filter((s) => s.classNameBn === cls).length,
        dueStudentCount: 0,
        totalDuePaisa: 0,
      })),
    });
  }
  if (p === '/api/payments/accounts' && m === 'GET') {
    const students = (await readCol('students')).live.map((e) => e.data!).filter((s) => !s.isArchived);
    return jsonResp({
      accounts: students.map((s) => ({
        studentId: s.id,
        studentCode: s.studentCode,
        fullNameBn: s.fullNameBn,
        fatherNameBn: s.fatherNameBn,
        guardianPhone: s.guardianPhone ?? null,
        classNameBn: s.classNameBn,
        isActive: s.isActive,
        outstandingInvoiceCount: 0,
        totalOutstandingPaisa: 0,
        creditBalancePaisa: 0,
      })),
    });
  }
  if (p === '/api/payments/collect' && m === 'POST') {
    const students = (await readCol('students')).live.map((e) => e.data!);
    const stu = students.find((s) => s.id === body.studentId);
    if (!stu) return jsonResp({ error: 'শিক্ষার্থী পাওয়া যায়নি।' }, 404);
    const receipts = (await readCol('receipts')).live.map((e) => e.data!);
    const maxNo = receipts.reduce((max, r) => {
      const mm = String(r.receiptNumber || '').match(/(\d+)$/);
      return mm ? Math.max(max, Number(mm[1])) : max;
    }, 1000);
    const receiptNumber = `${DEVICE_CODE}-${maxNo + 1}`;
    const paymentId = `pay-${crypto.randomUUID().slice(0, 8)}`;
    const nowIso = new Date().toISOString();
    const prof = (await readCol('madrasa_profile')).live[0]?.data ?? DEFAULT_PROFILE;
    const rcpt: Record<string, unknown> = {
      id: `rcpt-${crypto.randomUUID().slice(0, 8)}`,
      paymentId,
      receiptNumber,
      madrasaNameBn: prof.madrasaNameBn,
      madrasaTaglineBn: prof.madrasaTaglineBn,
      madrasaAddressBn: prof.addressBn,
      madrasaPhoneBn: prof.phoneBn,
      logoVariant: 'crest-emerald',
      footerNoteBn: prof.footerNoteBn,
      studentId: stu.id,
      studentCode: stu.studentCode,
      studentNameBn: stu.fullNameBn,
      fatherNameBn: stu.fatherNameBn,
      guardianPhone: stu.guardianPhone ?? null,
      classNameBn: stu.classNameBn,
      paymentDateIso: nowIso,
      billingMonths: [],
      tuitionMonthLabelBn: body.tuitionMonthLabelBn ?? null,
      feeItems: body.feeItems ?? [],
      allocations: [],
      previousDuePaisa: 0,
      inTotalPaisa: Number(body.amountPaisa || 0),
      amountReceivedPaisa: Number(body.amountPaisa || 0),
      allocatedTotalPaisa: Number(body.amountPaisa || 0),
      creditAddedPaisa: 0,
      paymentMethod: body.paymentMethod || 'cash',
      transactionRef: body.transactionRef ?? null,
      noteBn: body.noteBn ?? null,
      remainingBalancePaisa: 0,
      receiverNameBn: currentUser.fullNameBn || 'অ্যাডমিন',
      issuedAtIso: nowIso,
      duplicateReplayed: false,
    };
    await writeRec('payments', paymentId, rcpt);
    await writeRec('receipts', String(rcpt.id), rcpt);
    return jsonResp({ receipt: rcpt, issuedReceipt: rcpt }, 201);
  }
  if (p === '/api/arrears' && m === 'GET') {
    return jsonResp({
      items: [],
      summary: {
        totalOutstandingPaisa: 0,
        totalUnpaidMonthsCount: 0,
        affectedStudentCount: 0,
        unpaidInvoiceCount: 0,
        partialInvoiceCount: 0,
        fullyWaivedExcludedCount: 0,
        totalRefundReversalsPaisa: 0,
      },
      availableClasses: [...DEFAULT_CLASSES],
      availableBillingMonths: [],
    });
  }
  if (p === '/api/waivers/report' && m === 'GET') {
    const waivers = (await readCol('waivers')).live.map((e) => e.data!);
    const approved = waivers.filter((w) => w.approvalStatus === 'approved');
    const pending = waivers.filter((w) => w.approvalStatus === 'pending');
    const rejected = waivers.filter((w) => w.approvalStatus === 'rejected');
    return jsonResp({
      totalApprovedCount: approved.length,
      totalPendingCount: pending.length,
      totalRejectedCount: rejected.length,
      fullWaiverApprovedCount: approved.filter((w) => w.waiverType === 'full').length,
      partialWaiverApprovedCount: approved.filter((w) => w.waiverType === 'partial').length,
      totalMonthlyWaivedPaisa: approved.reduce((s, w) => s + Number(w.waiverPaisa || 0), 0),
      byClass: [],
      waivers,
    });
  }

  return jsonResp({ error: `অফলাইন মোবাইল মোডে এই ঠিকানাটি পাওয়া যায়নি: ${p}` }, 404);
}

export function installCapacitorOfflineFetchInterceptor(): void {
  if (!Capacitor.isNativePlatform()) return;
  const origFetch = window.fetch.bind(window);
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const rawUrl = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (rawUrl.startsWith('/api/')) {
      const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
      const bodyRaw = typeof init?.body === 'string' ? init.body : '';
      try {
        return await handleOfflineApi(rawUrl, method, bodyRaw);
      } catch (err) {
        return jsonResp(
          { error: err instanceof Error ? err.message : 'অফলাইন ডেটা পড়তে/লিখতে সমস্যা হয়েছে।' },
          500
        );
      }
    }
    return origFetch(input, init);
  };
}
