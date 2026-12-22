import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Timestamp,
} from 'firebase/firestore';
import { getAccessToken } from '../auth/tokenMemory';
import {
  AL_HERA_MADRASA_INFO,
  deriveRollNumberFromCode,
} from '../constants/feeParticulars';
import {
  BOOTSTRAPPED_ADMIN_EMAIL,
  db,
  handleFirestoreError,
  MADRASA_TENANT_ID,
  OperationType,
} from '../lib/firebase';
import type { UserRole } from '../types/auth';
import type { ExpenseRecord } from '../types/expenses';
import type { ClassFeeDefaultRecord, StudentFeeScheduleRecord } from '../types/fees';
import type { StudentFeeConfig } from '../types/finance';
import type { GeneratedMonthlyInvoice } from '../types/invoices';
import type { IssuedReceiptRecord, MadrasaProfile } from '../types/receipts';
import type { FeeWaiverRecord } from '../types/waiversArrears';
import type { User } from 'firebase/auth';

export interface CloudStaffInvite {
  id: string;
  email: string;
  fullNameBn: string;
  role: UserRole;
  isActive: boolean;
  createdAtIso: string;
}

export interface ServerSyncSnapshot {
  exportedAtIso: string;
  institution: MadrasaProfile;
  students: StudentFeeConfig[];
  classDefaults: ClassFeeDefaultRecord[];
  schedules: StudentFeeScheduleRecord[];
  invoices: GeneratedMonthlyInvoice[];
  receipts: IssuedReceiptRecord[];
  waivers: FeeWaiverRecord[];
  expenses: ExpenseRecord[];
}

export interface CloudAuthorizationResult {
  authorized: boolean;
  role: UserRole | null;
  isAdmin: boolean;
  reasonBn?: string;
}

function sanitizeId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
  return cleaned || `doc_${Date.now()}`;
}

function cleanStr(val: string | null | undefined, maxLen: number): string {
  return (val ?? '').trim().slice(0, maxLen);
}

function cleanOptionalStr(val: string | null | undefined, maxLen: number): string | undefined {
  const trimmed = (val ?? '').trim();
  if (!trimmed) return undefined;
  return trimmed.slice(0, maxLen);
}

function clampInt(val: number | undefined, minVal: number, maxVal: number): number {
  const rounded = Math.round(Number.isFinite(val) ? Number(val) : 0);
  return Math.max(minVal, Math.min(maxVal, rounded));
}

function timestampToIso(ts: unknown, fallback = new Date().toISOString()): string {
  if (ts && typeof (ts as Timestamp).toDate === 'function') {
    return (ts as Timestamp).toDate().toISOString();
  }
  if (typeof ts === 'string' && ts.length > 0) return ts;
  return fallback;
}

function stripUndefined<T extends Record<string, unknown>>(obj: T): T {
  const out = { ...obj };
  for (const key of Object.keys(out)) {
    if (out[key] === undefined) {
      delete out[key];
    }
  }
  return out;
}

function apiHeaders(includeJson = true): Record<string, string> {
  const headers: Record<string, string> = {};
  if (includeJson) headers['Content-Type'] = 'application/json';
  const token = getAccessToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  return headers;
}

export async function ensureCloudStaffAuthorization(
  user: User
): Promise<CloudAuthorizationResult> {
  const email = (user.email ?? '').trim().toLowerCase();
  if (!email || !user.emailVerified) {
    return {
      authorized: false,
      role: null,
      isAdmin: false,
      reasonBn: 'ভেরিফায়েড গুগল ইমেইল পাওয়া যায়নি।',
    };
  }

  // 1. Bootstrapped primary admin auto-provisioning
  if (email === BOOTSTRAPPED_ADMIN_EMAIL) {
    const adminRef = doc(db, 'admins', user.uid);
    try {
      const adminSnap = await getDoc(adminRef);
      if (!adminSnap.exists()) {
        await setDoc(adminRef, {
          uid: user.uid,
          email,
          displayName: cleanStr(user.displayName || 'মাদ্রাসা অ্যাডমিন', 120),
          madrasaId: MADRASA_TENANT_ID,
          ownerUid: user.uid,
          createdAt: serverTimestamp(),
        });
      }
      return { authorized: true, role: 'admin', isAdmin: true };
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `admins/${user.uid}`);
    }
  }

  // 2. Check existing admin doc
  try {
    const adminSnap = await getDoc(doc(db, 'admins', user.uid));
    if (adminSnap.exists()) {
      return { authorized: true, role: 'admin', isAdmin: true };
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `admins/${user.uid}`);
  }

  // 3. Check existing staff_members doc
  try {
    const staffSnap = await getDoc(doc(db, 'staff_members', user.uid));
    if (staffSnap.exists()) {
      const data = staffSnap.data() as { isActive?: boolean; role?: UserRole };
      if (!data.isActive) {
        return {
          authorized: false,
          role: null,
          isAdmin: false,
          reasonBn: 'আপনার স্টাফ এক্সেস সাময়িকভাবে নিষ্ক্রিয় করা হয়েছে।',
        };
      }
      const role = data.role ?? 'accountant';
      return { authorized: true, role, isAdmin: role === 'admin' };
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `staff_members/${user.uid}`);
  }

  // 4. Check active staff_invites by exact email and self-activate staff_members/{uid}
  try {
    const invitesQuery = query(
      collection(db, 'staff_invites'),
      where('email', '==', email),
      limit(5)
    );
    const inviteSnap = await getDocs(invitesQuery);
    const activeInviteDoc = inviteSnap.docs.find((d) => Boolean(d.data()?.isActive));

    if (activeInviteDoc) {
      const invite = activeInviteDoc.data() as {
        id: string;
        email: string;
        fullNameBn: string;
        role: UserRole;
      };
      const staffRef = doc(db, 'staff_members', user.uid);
      await setDoc(staffRef, {
        uid: user.uid,
        inviteId: activeInviteDoc.id,
        email,
        fullNameBn: cleanStr(invite.fullNameBn || user.displayName || 'মাদ্রাসা স্টাফ', 120),
        role: invite.role,
        isActive: true,
        madrasaId: MADRASA_TENANT_ID,
        ownerUid: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      return {
        authorized: true,
        role: invite.role,
        isAdmin: invite.role === 'admin',
      };
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'staff_invites');
  }

  return {
    authorized: false,
    role: null,
    isAdmin: false,
    reasonBn: `এই গুগল ইমেইলটি (${email}) এখনো অনুমোদিত নয়। অ্যাডমিনকে বলুন সেটিংস থেকে আপনার ইমেইলটি যোগ করতে।`,
  };
}

export async function listCloudStaffInvites(): Promise<CloudStaffInvite[]> {
  try {
    const q = query(
      collection(db, 'staff_invites'),
      where('madrasaId', '==', MADRASA_TENANT_ID),
      limit(100)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data() as {
        email?: string;
        fullNameBn?: string;
        role?: UserRole;
        isActive?: boolean;
        createdAt?: unknown;
      };
      return {
        id: d.id,
        email: data.email ?? '',
        fullNameBn: data.fullNameBn ?? 'মাদ্রাসা স্টাফ',
        role: data.role ?? 'accountant',
        isActive: Boolean(data.isActive),
        createdAtIso: timestampToIso(data.createdAt),
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'staff_invites');
  }
}

export async function createCloudStaffInvite(input: {
  ownerUid: string;
  email: string;
  fullNameBn: string;
  role: UserRole;
}): Promise<CloudStaffInvite> {
  const email = input.email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error('সঠিক জিমেইল / ইমেইল ঠিকানা লিখুন।');
  }
  const fullNameBn = cleanStr(input.fullNameBn, 120);
  if (fullNameBn.length < 2) {
    throw new Error('স্টাফের নাম কমপক্ষে ২ অক্ষরে লিখুন।');
  }

  const inviteId = sanitizeId(`inv_${email.replace(/[^a-zA-Z0-9]/g, '_')}`);
  const ref = doc(db, 'staff_invites', inviteId);
  try {
    const existing = await getDoc(ref);
    if (existing.exists()) {
      await updateDoc(ref, {
        fullNameBn,
        role: input.role,
        isActive: true,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        id: inviteId,
        email: cleanStr(email, 160),
        fullNameBn,
        role: input.role,
        isActive: true,
        madrasaId: MADRASA_TENANT_ID,
        ownerUid: input.ownerUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return {
      id: inviteId,
      email,
      fullNameBn,
      role: input.role,
      isActive: true,
      createdAtIso: new Date().toISOString(),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `staff_invites/${inviteId}`);
  }
}

export async function toggleCloudStaffInvite(
  inviteId: string,
  nextActive: boolean
): Promise<void> {
  const ref = doc(db, 'staff_invites', inviteId);
  try {
    await updateDoc(ref, {
      isActive: nextActive,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `staff_invites/${inviteId}`);
  }
}

export async function deleteCloudStaffInvite(inviteId: string): Promise<void> {
  const ref = doc(db, 'staff_invites', inviteId);
  try {
    await deleteDoc(ref);
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `staff_invites/${inviteId}`);
  }
}

async function fetchServerSnapshot(): Promise<ServerSyncSnapshot> {
  const res = await fetch('/api/sync/export-all', {
    method: 'GET',
    headers: apiHeaders(false),
  });
  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(err.error ?? 'সার্ভার ডেটা এক্সপোর্ট করা যায়নি।');
  }
  return (await res.json()) as ServerSyncSnapshot;
}

async function pushServerSnapshot(payload: Partial<ServerSyncSnapshot>): Promise<void> {
  const res = await fetch('/api/sync/import-all', {
    method: 'POST',
    headers: apiHeaders(true),
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(err.error ?? 'ক্লাউড ডেটা সার্ভারে লোড করা যায়নি।');
  }
}

async function commitBatchedOps(
  ops: Array<(batch: ReturnType<typeof writeBatch>) => void>,
  pathLabel: string
): Promise<void> {
  const CHUNK_SIZE = 350;
  for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
    const chunk = ops.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);
    for (const apply of chunk) {
      apply(batch);
    }
    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, pathLabel);
    }
  }
}

export async function pushAllToCloud(
  user: User,
  isAdmin: boolean
): Promise<{ syncedCounts: Record<string, number> }> {
  const snapshot = await fetchServerSnapshot();
  const counts: Record<string, number> = {
    students: 0,
    fee_schedules: 0,
    invoices: 0,
    receipts: 0,
    waivers: 0,
    expenses: 0,
  };

  // 1. Institution Profile (admin-only)
  if (isAdmin && snapshot.institution) {
    const instRef = doc(db, 'madrasa_profiles', MADRASA_TENANT_ID);
    try {
      const existing = await getDoc(instRef);
      const profileFields = stripUndefined({
        madrasaNameBn: cleanStr(snapshot.institution.madrasaNameBn, 160),
        madrasaTaglineBn: cleanOptionalStr(snapshot.institution.madrasaTaglineBn, 200),
        addressBn: cleanStr(snapshot.institution.addressBn, 250),
        phoneBn: cleanStr(snapshot.institution.phoneBn, 100),
        email: cleanOptionalStr(snapshot.institution.email, 160),
        footerNoteBn: cleanOptionalStr(snapshot.institution.footerNoteBn, 260),
      });
      if (!existing.exists()) {
        await setDoc(instRef, {
          madrasaId: MADRASA_TENANT_ID,
          ...profileFields,
          ownerUid: user.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        await updateDoc(instRef, {
          ...profileFields,
          updatedAt: serverTimestamp(),
        });
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `madrasa_profiles/${MADRASA_TENANT_ID}`);
    }
  }

  // 2. Students (MUST be committed before invoices/receipts/waivers due to studentExistsOrCreated check)
  const existingStudentsMap = new Map<string, Record<string, unknown>>();
  try {
    const stSnap = await getDocs(
      query(
        collection(db, 'students'),
        where('madrasaId', '==', MADRASA_TENANT_ID),
        limit(500)
      )
    );
    for (const d of stSnap.docs) existingStudentsMap.set(d.id, d.data());
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'students');
  }

  const studentOps: Array<(b: ReturnType<typeof writeBatch>) => void> = [];
  for (const st of snapshot.students) {
    const docId = sanitizeId(st.id);
    const ref = doc(db, 'students', docId);
    const mutableFields = stripUndefined({
      fullNameBn: cleanStr(st.fullNameBn, 140),
      fatherNameBn: cleanOptionalStr(st.fatherNameBn, 140),
      guardianNameBn: cleanOptionalStr(st.guardianNameBn, 140),
      guardianPhone: cleanStr(st.guardianPhone, 32),
      classNameBn: cleanStr(st.classNameBn, 80),
      sectionNameBn: cleanOptionalStr(st.sectionNameBn, 60),
      admissionDate: cleanOptionalStr(st.admissionDate, 20),
      status: st.status,
      isArchived: Boolean(st.isArchived),
      isResidential: Boolean(st.isResidential),
      customMonthlyFeePaisa: clampInt(st.customMonthlyFeePaisa, 0, 50000000),
      customBoardingFeePaisa: clampInt(st.customBoardingFeePaisa, 0, 50000000),
      waiverPaisa: clampInt(st.waiverPaisa, 0, 50000000),
      isActive: Boolean(st.isActive),
    });

    const prev = existingStudentsMap.get(docId);
    if (!prev) {
      studentOps.push((b) =>
        b.set(ref, {
          id: docId,
          madrasaId: MADRASA_TENANT_ID,
          studentCode: cleanStr(st.studentCode, 40),
          ...mutableFields,
          ownerUid: user.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      );
      counts.students += 1;
    } else if (
      prev.fullNameBn !== mutableFields.fullNameBn ||
      prev.guardianPhone !== mutableFields.guardianPhone ||
      prev.classNameBn !== mutableFields.classNameBn ||
      prev.status !== mutableFields.status ||
      prev.isArchived !== mutableFields.isArchived ||
      prev.customMonthlyFeePaisa !== mutableFields.customMonthlyFeePaisa
    ) {
      studentOps.push((b) =>
        b.update(ref, {
          ...mutableFields,
          updatedAt: serverTimestamp(),
        })
      );
      counts.students += 1;
    }
  }
  await commitBatchedOps(studentOps, 'students');

  // 3. Fee Schedules (admin-only, append-only)
  if (isAdmin) {
    const existingScheduleIds = new Set<string>();
    try {
      const schSnap = await getDocs(
        query(
          collection(db, 'fee_schedules'),
          where('madrasaId', '==', MADRASA_TENANT_ID),
          limit(500)
        )
      );
      for (const d of schSnap.docs) existingScheduleIds.add(d.id);
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'fee_schedules');
    }

    const schOps: Array<(b: ReturnType<typeof writeBatch>) => void> = [];
    for (const cd of snapshot.classDefaults) {
      const docId = sanitizeId(`cd_${cd.id}`);
      if (existingScheduleIds.has(docId)) continue;
      schOps.push((b) =>
        b.set(
          doc(db, 'fee_schedules', docId),
          stripUndefined({
            id: docId,
            madrasaId: MADRASA_TENANT_ID,
            recordType: 'class_default',
            classNameBn: cleanStr(cd.classNameBn, 80),
            effectiveNetFeePaisa: clampInt(cd.defaultMonthlyFeePaisa, 0, 50000000),
            effectiveFromMonth: cleanStr(cd.effectiveFromMonth, 12),
            reasonBn: cleanOptionalStr(cd.noteBn, 260),
            createdByNameBn: cleanOptionalStr(cd.createdByNameBn, 120),
            ownerUid: user.uid,
            createdAt: serverTimestamp(),
          })
        )
      );
      counts.fee_schedules += 1;
    }

    for (const sch of snapshot.schedules) {
      const docId = sanitizeId(`ss_${sch.id}`);
      if (existingScheduleIds.has(docId)) continue;
      schOps.push((b) =>
        b.set(
          doc(db, 'fee_schedules', docId),
          stripUndefined({
            id: docId,
            madrasaId: MADRASA_TENANT_ID,
            recordType: 'student_schedule',
            studentId: sanitizeId(sch.studentId),
            feeMode: sch.feeMode,
            baseFeePaisa: clampInt(sch.baseFeePaisa, 0, 50000000),
            waiverType: sch.waiverType,
            waiverPaisa: clampInt(sch.waiverPaisa, 0, 50000000),
            effectiveNetFeePaisa: clampInt(sch.effectiveNetFeePaisa, 0, 50000000),
            effectiveFromMonth: cleanStr(sch.effectiveFromMonth, 12),
            reasonBn: cleanOptionalStr(sch.reasonBn, 260),
            createdByNameBn: cleanOptionalStr(sch.createdByNameBn, 120),
            ownerUid: user.uid,
            createdAt: serverTimestamp(),
          })
        )
      );
      counts.fee_schedules += 1;
    }
    await commitBatchedOps(schOps, 'fee_schedules');
  }

  // 4. Invoices
  const existingInvMap = new Map<string, Record<string, unknown>>();
  try {
    const invSnap = await getDocs(
      query(
        collection(db, 'invoices'),
        where('madrasaId', '==', MADRASA_TENANT_ID),
        limit(500)
      )
    );
    for (const d of invSnap.docs) existingInvMap.set(d.id, d.data());
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'invoices');
  }

  const validStudentIds = new Set(snapshot.students.map((s) => sanitizeId(s.id)));
  const invOps: Array<(b: ReturnType<typeof writeBatch>) => void> = [];
  for (const inv of snapshot.invoices) {
    const studentDocId = sanitizeId(inv.studentId);
    if (!validStudentIds.has(studentDocId) && !existingStudentsMap.has(studentDocId)) continue;

    const docId = sanitizeId(inv.id);
    const ref = doc(db, 'invoices', docId);
    const prev = existingInvMap.get(docId);
    const totalPaidPaisa = clampInt(inv.totalPaidPaisa, 0, 50000000);

    if (!prev) {
      invOps.push((b) =>
        b.set(
          ref,
          stripUndefined({
            id: docId,
            madrasaId: MADRASA_TENANT_ID,
            studentId: studentDocId,
            studentCode: cleanOptionalStr(inv.studentCode, 40),
            fullNameBn: cleanOptionalStr(inv.fullNameBn, 140),
            classNameBn: cleanOptionalStr(inv.classNameBn, 80),
            billingMonth: cleanStr(inv.billingMonth, 16),
            invoiceMonth: cleanStr(inv.invoiceMonth, 12),
            feeMode: inv.feeMode,
            waiverType: inv.waiverType,
            grossFeePaisa: clampInt(inv.grossFeePaisa, 0, 50000000),
            waiverPaisa: clampInt(inv.waiverPaisa, 0, 50000000),
            netPayablePaisa: clampInt(inv.netPayablePaisa, 0, 50000000),
            totalPaidPaisa,
            status: inv.status,
            lockedAtIso: cleanOptionalStr(inv.lockedAtIso, 40),
            ownerUid: user.uid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          })
        )
      );
      counts.invoices += 1;
    } else if (prev.totalPaidPaisa !== totalPaidPaisa || prev.status !== inv.status) {
      invOps.push((b) =>
        b.update(ref, {
          totalPaidPaisa,
          status: inv.status,
          updatedAt: serverTimestamp(),
        })
      );
      counts.invoices += 1;
    }
  }
  await commitBatchedOps(invOps, 'invoices');

  // 5. Receipts (immutable — only create missing)
  const existingReceiptIds = new Set<string>();
  try {
    const rcptSnap = await getDocs(
      query(
        collection(db, 'receipts'),
        where('madrasaId', '==', MADRASA_TENANT_ID),
        limit(500)
      )
    );
    for (const d of rcptSnap.docs) existingReceiptIds.add(d.id);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'receipts');
  }

  const rcptOps: Array<(b: ReturnType<typeof writeBatch>) => void> = [];
  for (const r of snapshot.receipts) {
    const studentDocId = sanitizeId(r.studentId);
    if (!validStudentIds.has(studentDocId) && !existingStudentsMap.has(studentDocId)) continue;

    const docId = sanitizeId(r.id);
    if (existingReceiptIds.has(docId)) continue;

    rcptOps.push((b) =>
      b.set(
        doc(db, 'receipts', docId),
        stripUndefined({
          id: docId,
          madrasaId: MADRASA_TENANT_ID,
          paymentId: sanitizeId(r.paymentId),
          receiptNumber: cleanStr(r.receiptNumber, 40),
          studentId: studentDocId,
          studentCode: cleanOptionalStr(r.studentCode, 40),
          studentNameBn: cleanStr(r.studentNameBn, 140),
          fatherNameBn: cleanOptionalStr(r.fatherNameBn, 140),
          guardianPhone: cleanOptionalStr(r.guardianPhone, 32),
          classNameBn: cleanStr(r.classNameBn, 80),
          paymentDateIso: cleanStr(r.paymentDateIso, 40),
          tuitionMonthLabelBn: cleanOptionalStr(r.tuitionMonthLabelBn, 120),
          amountReceivedPaisa: clampInt(r.amountReceivedPaisa, 1, 50000000),
          remainingBalancePaisa: clampInt(r.remainingBalancePaisa, 0, 50000000),
          paymentMethod: r.paymentMethod,
          transactionRef: cleanOptionalStr(r.transactionRef, 80),
          noteBn: cleanOptionalStr(r.noteBn, 260),
          receiverNameBn: cleanStr(r.receiverNameBn, 120),
          billingMonths: (r.billingMonths ?? []).slice(0, 36).map((m) => String(m)),
          feeItems: (r.feeItems ?? []).slice(0, 20),
          allocations: (r.allocations ?? []).slice(0, 36),
          ownerUid: user.uid,
          createdAt: serverTimestamp(),
        })
      )
    );
    counts.receipts += 1;
  }
  await commitBatchedOps(rcptOps, 'receipts');

  // 6. Waivers
  const existingWaiverMap = new Map<string, Record<string, unknown>>();
  try {
    const wavSnap = await getDocs(
      query(
        collection(db, 'waivers'),
        where('madrasaId', '==', MADRASA_TENANT_ID),
        limit(500)
      )
    );
    for (const d of wavSnap.docs) existingWaiverMap.set(d.id, d.data());
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'waivers');
  }

  const wavOps: Array<(b: ReturnType<typeof writeBatch>) => void> = [];
  for (const w of snapshot.waivers) {
    const studentDocId = sanitizeId(w.studentId);
    if (!validStudentIds.has(studentDocId) && !existingStudentsMap.has(studentDocId)) continue;
    const docId = sanitizeId(w.id);
    const ref = doc(db, 'waivers', docId);
    const prev = existingWaiverMap.get(docId);

    if (!prev) {
      if (w.approvalStatus !== 'pending' && !isAdmin) continue;
      wavOps.push((b) =>
        b.set(
          ref,
          stripUndefined({
            id: docId,
            madrasaId: MADRASA_TENANT_ID,
            studentId: studentDocId,
            studentCode: cleanOptionalStr(w.studentCode, 40),
            fullNameBn: cleanStr(w.fullNameBn, 140),
            classNameBn: cleanStr(w.classNameBn, 80),
            waiverType: w.waiverType,
            baseFeePaisa: clampInt(w.baseFeePaisa, 0, 50000000),
            waiverPaisa: clampInt(w.waiverPaisa, 0, 50000000),
            netAfterWaiverPaisa: clampInt(w.netAfterWaiverPaisa, 0, 50000000),
            effectiveBillingMonth: cleanStr(w.effectiveBillingMonth, 16),
            reasonBn: cleanStr(w.reasonBn, 260),
            approvalStatus: w.approvalStatus,
            requestedByNameBn: cleanOptionalStr(w.requestedByNameBn, 120),
            decidedByNameBn: cleanOptionalStr(w.decidedByNameBn, 120),
            decisionNoteBn: cleanOptionalStr(w.decisionNoteBn, 260),
            ownerUid: user.uid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          })
        )
      );
      counts.waivers += 1;
    } else if (
      isAdmin &&
      prev.approvalStatus === 'pending' &&
      w.approvalStatus !== 'pending'
    ) {
      wavOps.push((b) =>
        b.update(
          ref,
          stripUndefined({
            approvalStatus: w.approvalStatus,
            decidedByNameBn: cleanOptionalStr(w.decidedByNameBn, 120),
            decisionNoteBn: cleanOptionalStr(w.decisionNoteBn, 260),
            updatedAt: serverTimestamp(),
          })
        )
      );
      counts.waivers += 1;
    }
  }
  await commitBatchedOps(wavOps, 'waivers');

  // 7. Expenses
  const existingExpMap = new Map<string, Record<string, unknown>>();
  try {
    const expSnap = await getDocs(
      query(
        collection(db, 'expenses'),
        where('madrasaId', '==', MADRASA_TENANT_ID),
        limit(500)
      )
    );
    for (const d of expSnap.docs) existingExpMap.set(d.id, d.data());
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'expenses');
  }

  const expOps: Array<(b: ReturnType<typeof writeBatch>) => void> = [];
  for (const exp of snapshot.expenses) {
    const docId = sanitizeId(exp.id);
    const ref = doc(db, 'expenses', docId);
    const prev = existingExpMap.get(docId);
    if (!prev) {
      expOps.push((b) =>
        b.set(
          ref,
          stripUndefined({
            id: docId,
            madrasaId: MADRASA_TENANT_ID,
            voucherNumber: cleanStr(exp.voucherNumber, 40),
            expenseDate: cleanStr(exp.expenseDate, 12),
            category: exp.category,
            titleBn: cleanStr(exp.titleBn, 180),
            amountPaisa: clampInt(exp.amountPaisa, 1, 50000000),
            paymentMethod: exp.paymentMethod,
            paidToBn: cleanOptionalStr(exp.paidToBn, 140),
            noteBn: cleanOptionalStr(exp.noteBn, 260),
            recordedByNameBn: cleanStr(exp.recordedByNameBn, 120),
            ownerUid: user.uid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          })
        )
      );
      counts.expenses += 1;
    }
  }
  await commitBatchedOps(expOps, 'expenses');

  return { syncedCounts: counts };
}

export async function pullAllFromCloud(): Promise<{ pulledCounts: Record<string, number> }> {
  let institution: MadrasaProfile | null = null;
  try {
    const instSnap = await getDoc(doc(db, 'madrasa_profiles', MADRASA_TENANT_ID));
    if (instSnap.exists()) {
      const d = instSnap.data() as {
        madrasaNameBn?: string;
        madrasaTaglineBn?: string;
        addressBn?: string;
        phoneBn?: string;
        email?: string;
        footerNoteBn?: string;
        updatedAt?: unknown;
      };
      institution = {
        madrasaNameBn: d.madrasaNameBn || AL_HERA_MADRASA_INFO.nameEn,
        madrasaTaglineBn: d.madrasaTaglineBn ?? AL_HERA_MADRASA_INFO.taglineBn,
        addressBn: d.addressBn || AL_HERA_MADRASA_INFO.addressBn,
        phoneBn: d.phoneBn || AL_HERA_MADRASA_INFO.phoneBn,
        email: d.email ?? null,
        logoVariant: 'crest-emerald',
        footerNoteBn: d.footerNoteBn ?? AL_HERA_MADRASA_INFO.footerNoteBn,
        updatedAtIso: timestampToIso(d.updatedAt),
      };
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `madrasa_profiles/${MADRASA_TENANT_ID}`);
  }

  let students: StudentFeeConfig[] = [];
  try {
    const stSnap = await getDocs(
      query(
        collection(db, 'students'),
        where('madrasaId', '==', MADRASA_TENANT_ID),
        limit(500)
      )
    );
    students = stSnap.docs.map((d) => {
      const row = d.data() as Partial<StudentFeeConfig>;
      return {
        id: row.id || d.id,
        studentCode: row.studentCode || '',
        fullNameBn: row.fullNameBn || '',
        fatherNameBn: row.fatherNameBn ?? '',
        guardianNameBn: row.guardianNameBn ?? row.fatherNameBn ?? '',
        guardianPhone: row.guardianPhone ?? '',
        classNameBn: row.classNameBn || '',
        sectionNameBn: row.sectionNameBn ?? '',
        admissionDate: row.admissionDate ?? new Date().toISOString().slice(0, 10),
        status: row.status ?? 'active',
        isArchived: Boolean(row.isArchived),
        archivedAtIso: null,
        isResidential: Boolean(row.isResidential),
        customMonthlyFeePaisa: Number(row.customMonthlyFeePaisa ?? 0),
        customBoardingFeePaisa: Number(row.customBoardingFeePaisa ?? 0),
        waiverPaisa: Number(row.waiverPaisa ?? 0),
        isActive: row.isActive ?? true,
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'students');
  }

  const classDefaults: ClassFeeDefaultRecord[] = [];
  const schedules: StudentFeeScheduleRecord[] = [];
  try {
    const schSnap = await getDocs(
      query(
        collection(db, 'fee_schedules'),
        where('madrasaId', '==', MADRASA_TENANT_ID),
        limit(500)
      )
    );
    for (const d of schSnap.docs) {
      const row = d.data() as {
        id?: string;
        recordType?: string;
        studentId?: string;
        classNameBn?: string;
        feeMode?: ClassFeeDefaultRecord['id'] | StudentFeeScheduleRecord['feeMode'];
        baseFeePaisa?: number;
        waiverType?: StudentFeeScheduleRecord['waiverType'];
        waiverPaisa?: number;
        effectiveNetFeePaisa?: number;
        effectiveFromMonth?: string;
        reasonBn?: string;
        createdByNameBn?: string;
        createdAt?: unknown;
      };
      if (row.recordType === 'class_default' && row.classNameBn) {
        classDefaults.push({
          id: (row.id ?? d.id).replace(/^cd_/, ''),
          classNameBn: row.classNameBn,
          defaultMonthlyFeePaisa: Number(row.effectiveNetFeePaisa ?? 0),
          effectiveFromMonth: row.effectiveFromMonth ?? '2026-01',
          noteBn: row.reasonBn ?? null,
          createdByNameBn: row.createdByNameBn ?? 'ক্লাউড সিঙ্ক',
          createdAtIso: timestampToIso(row.createdAt),
        });
      } else if (row.recordType === 'student_schedule' && row.studentId) {
        schedules.push({
          id: (row.id ?? d.id).replace(/^ss_/, ''),
          studentId: row.studentId,
          feeMode: (row.feeMode as StudentFeeScheduleRecord['feeMode']) ?? 'class_default',
          baseFeePaisa: Number(row.baseFeePaisa ?? 0),
          waiverType: row.waiverType ?? 'none',
          waiverPaisa: Number(row.waiverPaisa ?? 0),
          effectiveNetFeePaisa: Number(row.effectiveNetFeePaisa ?? 0),
          effectiveFromMonth: row.effectiveFromMonth ?? '2026-01',
          reasonBn: row.reasonBn ?? null,
          createdByNameBn: row.createdByNameBn ?? 'ক্লাউড সিঙ্ক',
          createdAtIso: timestampToIso(row.createdAt),
        });
      }
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'fee_schedules');
  }

  let invoices: GeneratedMonthlyInvoice[] = [];
  try {
    const invSnap = await getDocs(
      query(
        collection(db, 'invoices'),
        where('madrasaId', '==', MADRASA_TENANT_ID),
        limit(500)
      )
    );
    invoices = invSnap.docs.map((d) => {
      const row = d.data() as Partial<GeneratedMonthlyInvoice>;
      return {
        id: row.id || d.id,
        studentId: row.studentId || '',
        studentCode: row.studentCode || '',
        fullNameBn: row.fullNameBn || '',
        classNameBn: row.classNameBn || '',
        billingMonth: row.billingMonth || '',
        invoiceMonth: row.invoiceMonth || '',
        feeMode: row.feeMode ?? 'class_default',
        waiverType: row.waiverType ?? 'none',
        grossFeePaisa: Number(row.grossFeePaisa ?? 0),
        waiverPaisa: Number(row.waiverPaisa ?? 0),
        netPayablePaisa: Number(row.netPayablePaisa ?? 0),
        totalPaidPaisa: Number(row.totalPaidPaisa ?? 0),
        status: row.status ?? 'unpaid',
        lockedAtIso: row.lockedAtIso ?? new Date().toISOString(),
        batchId: 'cloud-sync',
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'invoices');
  }

  let receipts: IssuedReceiptRecord[] = [];
  try {
    const rcptSnap = await getDocs(
      query(
        collection(db, 'receipts'),
        where('madrasaId', '==', MADRASA_TENANT_ID),
        limit(500)
      )
    );
    const activeInst = institution ?? {
      madrasaNameBn: AL_HERA_MADRASA_INFO.nameEn,
      madrasaTaglineBn: AL_HERA_MADRASA_INFO.taglineBn,
      addressBn: AL_HERA_MADRASA_INFO.addressBn,
      phoneBn: AL_HERA_MADRASA_INFO.phoneBn,
      email: AL_HERA_MADRASA_INFO.email,
      logoVariant: 'crest-emerald' as const,
      footerNoteBn: AL_HERA_MADRASA_INFO.footerNoteBn,
      updatedAtIso: new Date().toISOString(),
    };
    receipts = rcptSnap.docs.map((d) => {
      const row = d.data() as Partial<IssuedReceiptRecord> & { createdAt?: unknown };
      const studentCode = row.studentCode ?? '';
      return {
        id: row.id || d.id,
        paymentId: row.paymentId || d.id,
        receiptNumber: row.receiptNumber || '',
        madrasaNameBn: activeInst.madrasaNameBn,
        madrasaTaglineBn: activeInst.madrasaTaglineBn,
        madrasaAddressBn: activeInst.addressBn,
        madrasaPhoneBn: activeInst.phoneBn,
        logoVariant: 'crest-emerald',
        footerNoteBn: activeInst.footerNoteBn,
        studentId: row.studentId || '',
        studentCode,
        rollNo: deriveRollNumberFromCode(studentCode),
        studentNameBn: row.studentNameBn || '',
        fatherNameBn: row.fatherNameBn ?? '',
        guardianPhone: row.guardianPhone ?? null,
        classNameBn: row.classNameBn || '',
        paymentDateIso: row.paymentDateIso || new Date().toISOString(),
        billingMonths: Array.isArray(row.billingMonths) ? row.billingMonths : [],
        tuitionMonthLabelBn: row.tuitionMonthLabelBn ?? null,
        feeItems: Array.isArray(row.feeItems) ? row.feeItems : [],
        allocations: Array.isArray(row.allocations) ? row.allocations : [],
        previousDuePaisa: Number(row.remainingBalancePaisa ?? 0),
        inTotalPaisa:
          Number(row.amountReceivedPaisa ?? 0) + Number(row.remainingBalancePaisa ?? 0),
        amountReceivedPaisa: Number(row.amountReceivedPaisa ?? 0),
        allocatedTotalPaisa: Number(row.amountReceivedPaisa ?? 0),
        creditAddedPaisa: 0,
        paymentMethod: row.paymentMethod ?? 'cash',
        transactionRef: row.transactionRef ?? null,
        noteBn: row.noteBn ?? null,
        remainingBalancePaisa: Number(row.remainingBalancePaisa ?? 0),
        receiverNameBn: row.receiverNameBn || '',
        issuedAtIso: timestampToIso(row.createdAt, row.paymentDateIso),
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'receipts');
  }

  let waivers: FeeWaiverRecord[] = [];
  try {
    const wavSnap = await getDocs(
      query(
        collection(db, 'waivers'),
        where('madrasaId', '==', MADRASA_TENANT_ID),
        limit(500)
      )
    );
    waivers = wavSnap.docs.map((d) => {
      const row = d.data() as Partial<FeeWaiverRecord> & {
        createdAt?: unknown;
        updatedAt?: unknown;
      };
      return {
        id: row.id || d.id,
        studentId: row.studentId || '',
        studentCode: row.studentCode || '',
        fullNameBn: row.fullNameBn || '',
        classNameBn: row.classNameBn || '',
        waiverType: row.waiverType ?? 'partial',
        baseFeePaisa: Number(row.baseFeePaisa ?? 0),
        waiverPaisa: Number(row.waiverPaisa ?? 0),
        netAfterWaiverPaisa: Number(row.netAfterWaiverPaisa ?? 0),
        effectiveBillingMonth: row.effectiveBillingMonth || '2026-01-01',
        reasonBn: row.reasonBn || '',
        approvalStatus: row.approvalStatus ?? 'pending',
        requestedByNameBn: row.requestedByNameBn || '',
        requestedAtIso: timestampToIso(row.createdAt),
        decidedByNameBn: row.decidedByNameBn ?? null,
        decidedAtIso: row.approvalStatus !== 'pending' ? timestampToIso(row.updatedAt) : null,
        decisionNoteBn: row.decisionNoteBn ?? null,
        appliedScheduleId: null,
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'waivers');
  }

  let expenses: ExpenseRecord[] = [];
  try {
    const expSnap = await getDocs(
      query(
        collection(db, 'expenses'),
        where('madrasaId', '==', MADRASA_TENANT_ID),
        limit(500)
      )
    );
    expenses = expSnap.docs.map((d) => {
      const row = d.data() as Partial<ExpenseRecord> & { createdAt?: unknown };
      return {
        id: row.id || d.id,
        voucherNumber: row.voucherNumber || '',
        expenseDate: row.expenseDate || new Date().toISOString().slice(0, 10),
        category: row.category ?? 'other',
        titleBn: row.titleBn || '',
        amountPaisa: Number(row.amountPaisa ?? 0),
        paymentMethod: row.paymentMethod ?? 'cash',
        paidToBn: row.paidToBn ?? null,
        noteBn: row.noteBn ?? null,
        recordedByNameBn: row.recordedByNameBn || '',
        createdAtIso: timestampToIso(row.createdAt),
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'expenses');
  }

  const hasAnyCloudData =
    students.length > 0 ||
    invoices.length > 0 ||
    receipts.length > 0 ||
    expenses.length > 0 ||
    classDefaults.length > 0;

  if (hasAnyCloudData) {
    await pushServerSnapshot({
      institution: institution ?? undefined,
      students,
      classDefaults,
      schedules,
      invoices,
      receipts,
      waivers,
      expenses,
    });
  }

  return {
    pulledCounts: {
      students: students.length,
      invoices: invoices.length,
      receipts: receipts.length,
      waivers: waivers.length,
      expenses: expenses.length,
    },
  };
}
