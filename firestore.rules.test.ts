/**
 * Firestore Security Rules Verification Suite ("Dirty Dozen" Adversarial Payloads)
 * Designed for execution against Firebase Emulator Suite (@firebase/rules-unit-testing).
 */
export interface DirtyDozenTestCase {
  readonly id: string;
  readonly name: string;
  readonly operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  readonly path: string;
  readonly auth: {
    uid: string;
    email: string;
    email_verified: boolean;
  } | null;
  readonly payload?: Record<string, unknown>;
  readonly expected: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_PAYLOADS: readonly DirtyDozenTestCase[] = [
  {
    id: 'DD-01',
    name: 'Unauthenticated read on student PII',
    operation: 'get',
    path: 'students/stu-001',
    auth: null,
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-02',
    name: 'Email spoofing with email_verified=false for admin email',
    operation: 'create',
    path: 'students/stu-spoof',
    auth: { uid: 'attacker-1', email: 'mollabrothers157@gmail.com', email_verified: false },
    payload: {
      id: 'stu-spoof',
      madrasaId: 'al_hera_dakhil',
      studentCode: 'MFM-2026-9999',
      fullNameBn: 'Spoof Student',
      guardianPhone: '01700000000',
      classNameBn: '১ম শ্রেণি',
      status: 'active',
      isArchived: false,
      customMonthlyFeePaisa: 50000,
      isActive: true,
      ownerUid: 'attacker-1',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-03',
    name: 'Non-staff verified Gmail reading student PII',
    operation: 'get',
    path: 'students/stu-001',
    auth: { uid: 'outsider-1', email: 'outsider@gmail.com', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-04',
    name: 'ID poisoning with invalid oversized document ID',
    operation: 'create',
    path: `students/${'a'.repeat(150)}`,
    auth: { uid: 'admin-1', email: 'mollabrothers157@gmail.com', email_verified: true },
    payload: { id: 'a'.repeat(150), madrasaId: 'al_hera_dakhil' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-05',
    name: 'Shadow / ghost field injection on student creation',
    operation: 'create',
    path: 'students/stu-ghost',
    auth: { uid: 'admin-1', email: 'mollabrothers157@gmail.com', email_verified: true },
    payload: {
      id: 'stu-ghost',
      madrasaId: 'al_hera_dakhil',
      studentCode: 'MFM-2026-9001',
      fullNameBn: 'টেস্ট',
      guardianPhone: '01700000001',
      classNameBn: 'প্লে',
      status: 'active',
      isArchived: false,
      customMonthlyFeePaisa: 30000,
      isActive: true,
      ownerUid: 'admin-1',
      ghostPrivilege: true,
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-06',
    name: 'Identity spoofing with mismatched ownerUid',
    operation: 'create',
    path: 'expenses/exp-spoof',
    auth: { uid: 'staff-1', email: 'staff@gmail.com', email_verified: true },
    payload: {
      id: 'exp-spoof',
      madrasaId: 'al_hera_dakhil',
      voucherNumber: 'EXP-999',
      expenseDate: '2026-12-17',
      category: 'other',
      titleBn: 'ভুয়া ভাউচার',
      amountPaisa: 10000,
      paymentMethod: 'cash',
      recordedByNameBn: 'কেউ একজন',
      ownerUid: 'someone-else-uid',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-07',
    name: 'Client-provided createdAt instead of server timestamp',
    operation: 'create',
    path: 'expenses/exp-ts',
    auth: { uid: 'admin-1', email: 'mollabrothers157@gmail.com', email_verified: true },
    payload: {
      id: 'exp-ts',
      madrasaId: 'al_hera_dakhil',
      voucherNumber: 'EXP-100',
      expenseDate: '2026-12-17',
      category: 'other',
      titleBn: 'ব্যাকডেটেড খরচ',
      amountPaisa: 10000,
      paymentMethod: 'cash',
      recordedByNameBn: 'অ্যাডমিন',
      ownerUid: 'admin-1',
      createdAt: '2020-01-01T00:00:00Z',
      updatedAt: '2020-01-01T00:00:00Z',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-08',
    name: 'Self-assigned role escalation on staff_members without valid invite',
    operation: 'create',
    path: 'staff_members/attacker-2',
    auth: { uid: 'attacker-2', email: 'attacker2@gmail.com', email_verified: true },
    payload: {
      uid: 'attacker-2',
      inviteId: 'fake-invite',
      email: 'attacker2@gmail.com',
      fullNameBn: 'হ্যাকার',
      role: 'admin',
      isActive: true,
      madrasaId: 'al_hera_dakhil',
      ownerUid: 'attacker-2',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-09',
    name: 'Attempted modification or deletion of immutable receipt',
    operation: 'delete',
    path: 'receipts/rcpt-seed-901',
    auth: { uid: 'admin-1', email: 'mollabrothers157@gmail.com', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-10',
    name: 'Non-admin attempting to approve pending waiver or edit locked waiver',
    operation: 'update',
    path: 'waivers/wav-003',
    auth: { uid: 'staff-1', email: 'staff@gmail.com', email_verified: true },
    payload: { approvalStatus: 'approved' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-11',
    name: 'Oversized string payload exceeding boundary limit',
    operation: 'create',
    path: 'expenses/exp-big',
    auth: { uid: 'admin-1', email: 'mollabrothers157@gmail.com', email_verified: true },
    payload: {
      id: 'exp-big',
      madrasaId: 'al_hera_dakhil',
      voucherNumber: 'EXP-BIG',
      expenseDate: '2026-12-17',
      category: 'other',
      titleBn: 'খ'.repeat(500),
      amountPaisa: 10000,
      paymentMethod: 'cash',
      recordedByNameBn: 'অ্যাডমিন',
      ownerUid: 'admin-1',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-12',
    name: 'Unauthorized list scraping on receipts by non-staff user',
    operation: 'list',
    path: 'receipts',
    auth: { uid: 'outsider-2', email: 'outsider2@gmail.com', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
];
