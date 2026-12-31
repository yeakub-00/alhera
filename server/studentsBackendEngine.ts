import crypto from 'node:crypto';
import type {
  StudentCreatePayload,
  StudentFeeConfig,
  StudentStatus,
  StudentUpdatePayload,
} from '../src/types/finance.ts';
import { feeBackendStore, type BackendStudentRef } from './feeBackendEngine.ts';
import { readJsonStore, registerStoreReloader, writeJsonStore } from './jsonPersistence.ts';
import { getSyncDeviceCode, isSyncFolderStoreEnabled } from './syncFolderStore.ts';

const STUDENTS_STORE_FILE = 'students-store.json';

function computeNextSeq(students: readonly StudentFeeConfig[]): number {
  let maxSeq = 1000;
  for (const st of students) {
    const match = st.studentCode.match(/(\d+)$/);
    if (match) {
      const n = Number(match[1]);
      if (Number.isFinite(n) && n > maxSeq) maxSeq = n;
    }
  }
  return maxSeq + 1;
}

class StudentsBackendStore {
  private students: StudentFeeConfig[] = [];
  private nextSeq = 1001;

  constructor() {
    this.reloadFromPersistence();
    registerStoreReloader(STUDENTS_STORE_FILE, () => this.reloadFromPersistence());
  }

  reloadFromPersistence(): void {
    const saved = readJsonStore<{ students?: StudentFeeConfig[] }>(STUDENTS_STORE_FILE);
    if (saved && Array.isArray(saved.students)) {
      this.students = saved.students;
    } else {
      this.students = [];
    }
    this.nextSeq = computeNextSeq(this.students);
    this.syncToFeeEngine(false);
  }

  private persist(): void {
    writeJsonStore(STUDENTS_STORE_FILE, { students: this.students });
    this.syncToFeeEngine(true);
  }

  private syncToFeeEngine(persistFeeStore = true): void {
    const refs: BackendStudentRef[] = this.students.map((s) => ({
      id: s.id,
      studentCode: s.studentCode,
      fullNameBn: s.fullNameBn,
      fatherNameBn: s.fatherNameBn,
      guardianPhone: s.guardianPhone,
      classNameBn: s.classNameBn,
      isActive: s.isActive,
      isArchived: s.isArchived,
      customMonthlyFeePaisa: s.customMonthlyFeePaisa,
    }));
    feeBackendStore.syncStudents(refs, persistFeeStore);
  }

  private generateUniqueCode(admissionDate: string): string {
    const year = admissionDate.slice(0, 4) || String(new Date().getFullYear());
    const devicePrefix = isSyncFolderStoreEnabled() ? `${getSyncDeviceCode()}-` : '';
    this.nextSeq = Math.max(this.nextSeq, computeNextSeq(this.students));
    let candidate = `MFM-${devicePrefix}${year}-${String(this.nextSeq).padStart(4, '0')}`;
    while (this.students.some((s) => s.studentCode.toUpperCase() === candidate.toUpperCase())) {
      this.nextSeq += 1;
      candidate = `MFM-${devicePrefix}${year}-${String(this.nextSeq).padStart(4, '0')}`;
    }
    this.nextSeq += 1;
    return candidate;
  }

  listStudents(): readonly StudentFeeConfig[] {
    return this.students;
  }

  hydrateFromCloud(cloudStudents: readonly StudentFeeConfig[]): void {
    if (!cloudStudents || cloudStudents.length === 0) return;
    const byId = new Map<string, StudentFeeConfig>();
    for (const s of this.students) byId.set(s.id, s);
    for (const s of cloudStudents) {
      if (s && s.id) byId.set(s.id, s);
    }
    this.students = Array.from(byId.values());
    this.nextSeq = computeNextSeq(this.students);
    this.persist();
  }

  createStudent(payload: StudentCreatePayload): StudentFeeConfig {
    const created: StudentFeeConfig = {
      id: `stu-${crypto.randomUUID()}`,
      studentCode: this.generateUniqueCode(payload.admissionDate),
      fullNameBn: payload.fullNameBn.trim(),
      fatherNameBn: payload.fatherNameBn.trim(),
      guardianNameBn: payload.fatherNameBn.trim(),
      guardianPhone: payload.guardianPhone.trim(),
      classNameBn: payload.classNameBn.trim(),
      sectionNameBn: payload.sectionNameBn.trim(),
      admissionDate: payload.admissionDate,
      status: payload.status,
      isArchived: false,
      archivedAtIso: null,
      isResidential: payload.isResidential,
      customMonthlyFeePaisa: payload.customMonthlyFeePaisa,
      customBoardingFeePaisa: payload.customBoardingFeePaisa,
      waiverPaisa: payload.waiverPaisa,
      isActive: payload.status === 'active',
      hasFinancialHistory: false,
      financialRecordCount: 0,
    };
    this.students = [created, ...this.students];
    this.persist();
    return created;
  }

  updateStudent(payload: StudentUpdatePayload): StudentFeeConfig {
    const existing = this.students.find((s) => s.id === payload.id);
    if (!existing) {
      throw new Error('শিক্ষার্থী পাওয়া যায়নি।');
    }
    const updated: StudentFeeConfig = {
      ...existing,
      fullNameBn: payload.fullNameBn.trim(),
      fatherNameBn: payload.fatherNameBn.trim(),
      guardianNameBn: payload.fatherNameBn.trim(),
      guardianPhone: payload.guardianPhone.trim(),
      classNameBn: payload.classNameBn.trim(),
      sectionNameBn: payload.sectionNameBn.trim(),
      admissionDate: payload.admissionDate,
      status: payload.status,
      isResidential: payload.isResidential,
      customMonthlyFeePaisa: payload.customMonthlyFeePaisa,
      customBoardingFeePaisa: payload.customBoardingFeePaisa,
      waiverPaisa: payload.waiverPaisa,
      isActive: payload.status === 'active' && !existing.isArchived,
    };
    this.students = this.students.map((s) => (s.id === payload.id ? updated : s));
    this.persist();
    return updated;
  }

  archiveStudent(studentId: string, archive: boolean): StudentFeeConfig {
    const existing = this.students.find((s) => s.id === studentId);
    if (!existing) {
      throw new Error('শিক্ষার্থী পাওয়া যায়নি।');
    }
    const nextStatus: StudentStatus =
      archive && existing.status === 'active' ? 'inactive' : existing.status;
    const updated: StudentFeeConfig = {
      ...existing,
      isArchived: archive,
      archivedAtIso: archive ? new Date().toISOString() : null,
      status: nextStatus,
      isActive: nextStatus === 'active' && !archive,
    };
    this.students = this.students.map((s) => (s.id === studentId ? updated : s));
    this.persist();
    return updated;
  }

  deleteStudent(studentId: string): void {
    const existing = this.students.find((s) => s.id === studentId);
    if (!existing) {
      throw new Error('শিক্ষার্থী পাওয়া যায়নি।');
    }
    if (existing.hasFinancialHistory) {
      throw new Error(
        'আর্থিক লেনদেন বা মাসিক বিল থাকা শিক্ষার্থীকে মুছে ফেলা যাবে না। অনুগ্রহ করে আর্কাইভ করুন।'
      );
    }
    this.students = this.students.filter((s) => s.id !== studentId);
    this.persist();
  }

  bulkImportWithStats(payloads: readonly StudentCreatePayload[]): {
    students: StudentFeeConfig[];
    createdCount: number;
    updatedCount: number;
  } {
    if (payloads.length === 0) {
      throw new Error('আমদানির জন্য কোনো বৈধ শিক্ষার্থীর তথ্য পাওয়া যায়নি।');
    }

    const normText = (val: string | null | undefined) =>
      String(val ?? '').trim().replace(/\s+/g, ' ').toLowerCase();

    const byNameClass = new Map<string, number>();
    const byNamePhone = new Map<string, number>();
    const working = [...this.students];

    working.forEach((st, idx) => {
      if (st.isArchived) return;
      const nName = normText(st.fullNameBn);
      const nClass = normText(st.classNameBn);
      const nPhone = String(st.guardianPhone ?? '').trim();
      if (nName && nClass) byNameClass.set(`${nName}||${nClass}`, idx);
      if (nName && nPhone) byNamePhone.set(`${nName}||${nPhone}`, idx);
    });

    const newlyCreated: StudentFeeConfig[] = [];
    const touched: StudentFeeConfig[] = [];
    let createdCount = 0;
    let updatedCount = 0;

    for (const payload of payloads) {
      const cleanName = payload.fullNameBn.trim();
      const cleanFather = payload.fatherNameBn.trim();
      const cleanPhone = payload.guardianPhone.trim();
      const cleanClass = payload.classNameBn.trim();
      const cleanSection = payload.sectionNameBn.trim();

      const nName = normText(cleanName);
      const nClass = normText(cleanClass);
      const matchIdx =
        byNameClass.get(`${nName}||${nClass}`) ??
        (cleanPhone ? byNamePhone.get(`${nName}||${cleanPhone}`) : undefined);

      if (matchIdx !== undefined && working[matchIdx]) {
        const prev = working[matchIdx]!;
        const nextFather = cleanFather || prev.fatherNameBn;
        const nextPhone = cleanPhone || prev.guardianPhone;
        const nextSection = cleanSection || prev.sectionNameBn;
        const nextMonthlyFee =
          payload.customMonthlyFeePaisa > 0
            ? payload.customMonthlyFeePaisa
            : prev.customMonthlyFeePaisa;
        const nextBoardingFee =
          payload.customBoardingFeePaisa > 0
            ? payload.customBoardingFeePaisa
            : prev.customBoardingFeePaisa;
        const nextWaiver =
          payload.waiverPaisa > 0 ? payload.waiverPaisa : prev.waiverPaisa;

        const updated: StudentFeeConfig = {
          ...prev,
          fullNameBn: cleanName,
          fatherNameBn: nextFather,
          guardianNameBn: nextFather,
          guardianPhone: nextPhone,
          classNameBn: cleanClass || prev.classNameBn,
          sectionNameBn: nextSection,
          customMonthlyFeePaisa: nextMonthlyFee,
          customBoardingFeePaisa: nextBoardingFee,
          waiverPaisa: nextWaiver,
        };
        working[matchIdx] = updated;
        if (nName && normText(updated.classNameBn)) {
          byNameClass.set(`${nName}||${normText(updated.classNameBn)}`, matchIdx);
        }
        if (nName && nextPhone) {
          byNamePhone.set(`${nName}||${nextPhone}`, matchIdx);
        }
        touched.push(updated);
        updatedCount += 1;
      } else {
        const created: StudentFeeConfig = {
          id: `stu-${crypto.randomUUID()}`,
          studentCode: this.generateUniqueCode(payload.admissionDate),
          fullNameBn: cleanName,
          fatherNameBn: cleanFather,
          guardianNameBn: cleanFather,
          guardianPhone: cleanPhone,
          classNameBn: cleanClass,
          sectionNameBn: cleanSection,
          admissionDate: payload.admissionDate,
          status: payload.status,
          isArchived: false,
          archivedAtIso: null,
          isResidential: payload.isResidential,
          customMonthlyFeePaisa: payload.customMonthlyFeePaisa,
          customBoardingFeePaisa: payload.customBoardingFeePaisa,
          waiverPaisa: payload.waiverPaisa,
          isActive: payload.status === 'active',
          hasFinancialHistory: false,
          financialRecordCount: 0,
        };
        const newIdx = working.length;
        working.push(created);
        if (nName && nClass) byNameClass.set(`${nName}||${nClass}`, newIdx);
        if (nName && cleanPhone) byNamePhone.set(`${nName}||${cleanPhone}`, newIdx);
        newlyCreated.push(created);
        touched.push(created);
        createdCount += 1;
      }
    }

    // Put newly created students at top while preserving existing order for updated ones
    const createdIds = new Set(newlyCreated.map((s) => s.id));
    this.students = [...newlyCreated, ...working.filter((s) => !createdIds.has(s.id))];
    this.persist();
    return { students: touched, createdCount, updatedCount };
  }

  bulkImport(payloads: readonly StudentCreatePayload[]): StudentFeeConfig[] {
    return this.bulkImportWithStats(payloads).students;
  }
}

export const studentsBackendStore = new StudentsBackendStore();
