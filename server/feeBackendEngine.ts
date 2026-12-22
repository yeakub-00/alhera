import crypto from 'node:crypto';
import type {
  ClassFeeDefaultRecord,
  ClassFeeOverviewItem,
  FeeAssignmentMode,
  FeeConfigDashboardResponse,
  ImmutableInvoiceSnapshot,
  ResolvedStudentFee,
  SetClassDefaultFeeInput,
  SetStudentFeeScheduleInput,
  StudentFeeHistoryResponse,
  StudentFeeScheduleRecord,
  WaiverType,
} from '../src/types/fees.ts';
import { readJsonStore, registerStoreReloader, writeJsonStore } from './jsonPersistence.ts';

const FEE_STORE_FILE = 'fee-store.json';

export interface BackendStudentRef {
  id: string;
  studentCode: string;
  fullNameBn: string;
  fatherNameBn: string;
  guardianPhone?: string | null;
  classNameBn: string;
  isActive: boolean;
  isArchived: boolean;
  customMonthlyFeePaisa?: number;
}

const DEFAULT_MONTH = '2026-12';

export const DAKHIL_STANDARD_CLASSES = [
  'প্লে',
  'নার্সারি',
  '১ম শ্রেণি',
  '২য় শ্রেণি',
  '৩য় শ্রেণি',
  '৪র্থ শ্রেণি',
  '৫ম শ্রেণি',
  '৬ষ্ঠ শ্রেণি',
  '৭ম শ্রেণি',
  '৮ম শ্রেণি',
  '৯ম শ্রেণি',
  '১০ম শ্রেণি (দাখিল)',
] as const;

const STANDARD_CLASSES = DAKHIL_STANDARD_CLASSES;

const toPaisa = (taka: number): number => Math.max(0, Math.round(taka * 100));

/**
 * Authoritative backend fee calculation engine.
 * Enforces:
 *  - All monetary math computed strictly on the backend in integer paisa
 *  - Append-only class default fee & student fee rate history
 *  - Locked immutable past invoices (NEVER mutated when fee rates change)
 */
const INITIAL_CLASS_DEFAULTS: ClassFeeDefaultRecord[] = [
    {
      id: 'cfd-001',
      classNameBn: 'প্লে',
      defaultMonthlyFeePaisa: toPaisa(300),
      effectiveFromMonth: '2026-01',
      noteBn: '২০২৬ শিক্ষাবর্ষের প্লে শ্রেণির মাসিক বেতন',
      createdByNameBn: 'প্রশাসক',
      createdAtIso: '2026-01-01T08:00:00+06:00',
    },
    {
      id: 'cfd-002',
      classNameBn: 'নার্সারি',
      defaultMonthlyFeePaisa: toPaisa(350),
      effectiveFromMonth: '2026-01',
      noteBn: '২০২৬ শিক্ষাবর্ষের নার্সারি শ্রেণির মাসিক বেতন',
      createdByNameBn: 'প্রশাসক',
      createdAtIso: '2026-01-01T08:00:00+06:00',
    },
    {
      id: 'cfd-003',
      classNameBn: '১ম শ্রেণি',
      defaultMonthlyFeePaisa: toPaisa(400),
      effectiveFromMonth: '2026-01',
      noteBn: 'ইবতেদায়ী ১ম শ্রেণির নির্ধারিত মাসিক ফি',
      createdByNameBn: 'প্রশাসক',
      createdAtIso: '2026-01-01T08:00:00+06:00',
    },
    {
      id: 'cfd-004',
      classNameBn: '২য় শ্রেণি',
      defaultMonthlyFeePaisa: toPaisa(450),
      effectiveFromMonth: '2026-01',
      noteBn: 'ইবতেদায়ী ২য় শ্রেণির নির্ধারিত মাসিক ফি',
      createdByNameBn: 'প্রশাসক',
      createdAtIso: '2026-01-01T08:00:00+06:00',
    },
    {
      id: 'cfd-006',
      classNameBn: '৩য় শ্রেণি',
      defaultMonthlyFeePaisa: toPaisa(500),
      effectiveFromMonth: '2026-01',
      noteBn: '২০২৬ শিক্ষাবর্ষের ৩য় শ্রেণির মাসিক বেতন',
      createdByNameBn: 'প্রশাসক',
      createdAtIso: '2026-01-01T08:00:00+06:00',
    },
    {
      id: 'cfd-007',
      classNameBn: '৪র্থ শ্রেণি',
      defaultMonthlyFeePaisa: toPaisa(550),
      effectiveFromMonth: '2026-01',
      noteBn: 'ইবতেদায়ী ৪র্থ শ্রেণির নির্ধারিত মাসিক ফি',
      createdByNameBn: 'প্রশাসক',
      createdAtIso: '2026-01-01T08:00:00+06:00',
    },
    {
      id: 'cfd-008',
      classNameBn: '৫ম শ্রেণি',
      defaultMonthlyFeePaisa: toPaisa(600),
      effectiveFromMonth: '2026-01',
      noteBn: 'ইবতেদায়ী ৫ম শ্রেণির নির্ধারিত মাসিক ফি',
      createdByNameBn: 'প্রশাসক',
      createdAtIso: '2026-01-01T08:00:00+06:00',
    },
    {
      id: 'cfd-009',
      classNameBn: '৬ষ্ঠ শ্রেণি',
      defaultMonthlyFeePaisa: toPaisa(700),
      effectiveFromMonth: '2026-01',
      noteBn: 'দাখিল ৬ষ্ঠ শ্রেণির নির্ধারিত মাসিক ফি',
      createdByNameBn: 'প্রশাসক',
      createdAtIso: '2026-01-01T08:00:00+06:00',
    },
    {
      id: 'cfd-010',
      classNameBn: '৭ম শ্রেণি',
      defaultMonthlyFeePaisa: toPaisa(750),
      effectiveFromMonth: '2026-01',
      noteBn: 'দাখিল ৭ম শ্রেণির নির্ধারিত মাসিক ফি',
      createdByNameBn: 'প্রশাসক',
      createdAtIso: '2026-01-01T08:00:00+06:00',
    },
    {
      id: 'cfd-012',
      classNameBn: '৮ম শ্রেণি',
      defaultMonthlyFeePaisa: toPaisa(800),
      effectiveFromMonth: '2026-01',
      noteBn: '২০২৬ শিক্ষাবর্ষের ৮ম শ্রেণির নির্ধারিত মাসিক ফি',
      createdByNameBn: 'প্রশাসক',
      createdAtIso: '2026-01-01T08:00:00+06:00',
    },
    {
      id: 'cfd-013',
      classNameBn: '৯ম শ্রেণি',
      defaultMonthlyFeePaisa: toPaisa(900),
      effectiveFromMonth: '2026-01',
      noteBn: 'দাখিল ৯ম শ্রেণির নির্ধারিত মাসিক ফি',
      createdByNameBn: 'প্রশাসক',
      createdAtIso: '2026-01-01T08:00:00+06:00',
    },
    {
      id: 'cfd-015',
      classNameBn: '১০ম শ্রেণি (দাখিল)',
      defaultMonthlyFeePaisa: toPaisa(1000),
      effectiveFromMonth: '2026-01',
      noteBn: '২০২৬ শিক্ষাবর্ষের ১০ম শ্রেণি (দাখিল) ডিফল্ট মাসিক ফি',
      createdByNameBn: 'প্রশাসক',
      createdAtIso: '2026-01-01T08:00:00+06:00',
    },
  ];

class FeeBackendStore {
  private students: BackendStudentRef[] = [];
  private classDefaults: ClassFeeDefaultRecord[] = [...INITIAL_CLASS_DEFAULTS];

  // Append-only student fee schedule history
  private schedules: StudentFeeScheduleRecord[] = [];

  // Immutable past invoices — NEVER altered when student or class fee rates change
  private lockedPastInvoices: Record<string, ImmutableInvoiceSnapshot[]> = {};

  constructor() {
    this.reloadFromPersistence();
    registerStoreReloader(FEE_STORE_FILE, () => this.reloadFromPersistence());
  }

  reloadFromPersistence(): void {
    const saved = readJsonStore<{
      students?: BackendStudentRef[];
      classDefaults?: ClassFeeDefaultRecord[];
      schedules?: StudentFeeScheduleRecord[];
      lockedPastInvoices?: Record<string, ImmutableInvoiceSnapshot[]>;
    }>(FEE_STORE_FILE);
    this.students = saved && Array.isArray(saved.students) ? saved.students : [];
    this.classDefaults =
      saved && Array.isArray(saved.classDefaults) && saved.classDefaults.length > 0
        ? saved.classDefaults
        : [...INITIAL_CLASS_DEFAULTS];
    this.schedules = saved && Array.isArray(saved.schedules) ? saved.schedules : [];
    this.lockedPastInvoices =
      saved?.lockedPastInvoices && typeof saved.lockedPastInvoices === 'object'
        ? saved.lockedPastInvoices
        : {};
  }

  private persist(): void {
    writeJsonStore(FEE_STORE_FILE, {
      students: this.students,
      classDefaults: this.classDefaults,
      schedules: this.schedules,
      lockedPastInvoices: this.lockedPastInvoices,
    });
  }

  getAllClassDefaults(): readonly ClassFeeDefaultRecord[] {
    return this.classDefaults;
  }

  getAllSchedules(): readonly StudentFeeScheduleRecord[] {
    return this.schedules;
  }

  hydrateFromCloud(data: {
    classDefaults?: readonly ClassFeeDefaultRecord[];
    schedules?: readonly StudentFeeScheduleRecord[];
  }): void {
    if (data.classDefaults && data.classDefaults.length > 0) {
      const byId = new Map<string, ClassFeeDefaultRecord>();
      for (const c of this.classDefaults) byId.set(c.id, c);
      for (const c of data.classDefaults) if (c?.id) byId.set(c.id, c);
      this.classDefaults = Array.from(byId.values());
    }
    if (data.schedules && data.schedules.length > 0) {
      const byId = new Map<string, StudentFeeScheduleRecord>();
      for (const s of this.schedules) byId.set(s.id, s);
      for (const s of data.schedules) if (s?.id) byId.set(s.id, s);
      this.schedules = Array.from(byId.values());
    }
    this.persist();
  }

  syncStudents(incoming: readonly BackendStudentRef[], shouldPersist = true): void {
    if (!shouldPersist) {
      this.students = [...incoming];
      return;
    }
    if (incoming.length === 0) return;
    const existingIds = new Set(this.students.map((s) => s.id));
    const map = new Map<string, BackendStudentRef>();
    for (const st of incoming) {
      map.set(st.id, st);
      if (
        !existingIds.has(st.id) &&
        typeof st.customMonthlyFeePaisa === 'number' &&
        st.customMonthlyFeePaisa > 0 &&
        !this.schedules.some((sch) => sch.studentId === st.id)
      ) {
        this.schedules.unshift({
          id: `sch-sync-${st.id}`,
          studentId: st.id,
          feeMode: 'custom_override',
          baseFeePaisa: st.customMonthlyFeePaisa,
          waiverType: 'none',
          waiverPaisa: 0,
          effectiveNetFeePaisa: st.customMonthlyFeePaisa,
          effectiveFromMonth: '2026-01',
          reasonBn: 'শিক্ষার্থী নিবন্ধনের সময় নির্ধারিত মাসিক বেতন',
          createdByNameBn: 'সিস্টেম সিঙ্ক',
          createdAtIso: new Date().toISOString(),
        });
      }
    }
    this.students = Array.from(map.values());
    this.persist();
  }

  getActiveStudents(): readonly BackendStudentRef[] {
    return this.students
      .filter((s) => !s.isArchived && s.isActive)
      .sort((a, b) => a.studentCode.localeCompare(b.studentCode));
  }

  getAllStudents(): readonly BackendStudentRef[] {
    return this.students;
  }

  getStudentById(studentId: string): BackendStudentRef | undefined {
    return this.students.find((s) => s.id === studentId);
  }

  getLockedInvoicesByStudent(): Readonly<Record<string, readonly ImmutableInvoiceSnapshot[]>> {
    return this.lockedPastInvoices;
  }

  /**
   * Append-only registration of a newly generated immutable invoice snapshot.
   * Rejects duplicates and NEVER mutates previously locked historical invoices.
   */
  appendGeneratedInvoiceSnapshot(
    studentId: string,
    snapshot: ImmutableInvoiceSnapshot
  ): boolean {
    const existing = this.lockedPastInvoices[studentId] ?? [];
    if (existing.some((inv) => inv.invoiceMonth === snapshot.invoiceMonth)) {
      return false;
    }
    this.lockedPastInvoices[studentId] = [snapshot, ...existing].sort((a, b) =>
      b.invoiceMonth.localeCompare(a.invoiceMonth)
    );
    this.persist();
    return true;
  }

  /**
   * Updates ONLY totalPaidPaisa and status on a locked invoice after an atomic payment allocation.
   * Gross fee, waiver, and net payable remain permanently immutable.
   */
  updateLockedInvoicePaymentProgress(
    studentId: string,
    invoiceId: string,
    newTotalPaidPaisa: number,
    newStatus: 'paid' | 'partial' | 'unpaid'
  ): void {
    const existing = this.lockedPastInvoices[studentId];
    if (!existing) return;
    this.lockedPastInvoices[studentId] = existing.map((inv) =>
      inv.id === invoiceId
        ? { ...inv, totalPaidPaisa: newTotalPaidPaisa, status: newStatus }
        : inv
    );
    this.persist();
  }

  private getEffectiveClassDefault(
    classNameBn: string,
    targetMonth: string
  ): ClassFeeDefaultRecord | null {
    const candidates = this.classDefaults
      .filter((r) => r.classNameBn === classNameBn && r.effectiveFromMonth <= targetMonth)
      .sort((a, b) => {
        if (a.effectiveFromMonth !== b.effectiveFromMonth) {
          return b.effectiveFromMonth.localeCompare(a.effectiveFromMonth);
        }
        return b.createdAtIso.localeCompare(a.createdAtIso);
      });
    return candidates[0] ?? null;
  }

  private computeFeeTuple(params: {
    classDefaultFeePaisa: number;
    feeMode: FeeAssignmentMode;
    customFeePaisa: number;
    waiverType: WaiverType;
    waiverPaisa: number;
  }): {
    baseFeePaisa: number;
    waiverType: WaiverType;
    waiverPaisa: number;
    netPayablePaisa: number;
  } {
    let baseFeePaisa = 0;
    if (params.feeMode === 'class_default') {
      baseFeePaisa = Math.max(0, params.classDefaultFeePaisa);
    } else if (params.feeMode === 'custom_override') {
      baseFeePaisa = Math.max(0, params.customFeePaisa);
    } else {
      baseFeePaisa = Math.max(0, params.classDefaultFeePaisa, params.customFeePaisa);
    }

    if (params.feeMode === 'full_waiver' || params.waiverType === 'full') {
      return {
        baseFeePaisa,
        waiverType: 'full',
        waiverPaisa: baseFeePaisa,
        netPayablePaisa: 0,
      };
    }

    if (params.waiverType === 'partial') {
      if (params.waiverPaisa <= 0) {
        throw new Error('আংশিক ছাড়ের পরিমাণ শূন্যের চেয়ে বেশি হতে হবে।');
      }
      if (params.waiverPaisa > baseFeePaisa) {
        throw new Error('ছাড়ের পরিমাণ মূল মাসিক ফি-এর চেয়ে বেশি হতে পারবে না।');
      }
      return {
        baseFeePaisa,
        waiverType: 'partial',
        waiverPaisa: params.waiverPaisa,
        netPayablePaisa: Math.max(0, baseFeePaisa - params.waiverPaisa),
      };
    }

    return {
      baseFeePaisa,
      waiverType: 'none',
      waiverPaisa: 0,
      netPayablePaisa: baseFeePaisa,
    };
  }

  previewStudentFeeCalculation(input: SetStudentFeeScheduleInput): {
    classDefaultFeePaisa: number;
    baseFeePaisa: number;
    waiverType: WaiverType;
    waiverPaisa: number;
    netPayablePaisa: number;
  } {
    const student = this.students.find((s) => s.id === input.studentId);
    if (!student) {
      throw new Error('শিক্ষার্থী পাওয়া যায়নি।');
    }

    const classDef = this.getEffectiveClassDefault(student.classNameBn, input.effectiveFromMonth);
    const classDefaultFeePaisa = classDef?.defaultMonthlyFeePaisa ?? 0;

    const computed = this.computeFeeTuple({
      classDefaultFeePaisa,
      feeMode: input.feeMode,
      customFeePaisa: input.customFeePaisa,
      waiverType: input.waiverType,
      waiverPaisa: input.waiverPaisa,
    });

    return {
      classDefaultFeePaisa,
      ...computed,
    };
  }

  resolveStudentFee(student: BackendStudentRef, targetMonth: string): ResolvedStudentFee {
    const classDef = this.getEffectiveClassDefault(student.classNameBn, targetMonth);
    const classDefaultFeePaisa = classDef?.defaultMonthlyFeePaisa ?? 0;

    const studentSchedules = this.schedules
      .filter((s) => s.studentId === student.id)
      .sort((a, b) => {
        if (a.effectiveFromMonth !== b.effectiveFromMonth) {
          return b.effectiveFromMonth.localeCompare(a.effectiveFromMonth);
        }
        return b.createdAtIso.localeCompare(a.createdAtIso);
      });

    const effectiveSchedule =
      studentSchedules.find((s) => s.effectiveFromMonth <= targetMonth) ?? null;

    const upcomingSchedule =
      studentSchedules
        .filter((s) => s.effectiveFromMonth > targetMonth)
        .sort((a, b) => a.effectiveFromMonth.localeCompare(b.effectiveFromMonth))[0] ?? null;

    if (!effectiveSchedule) {
      return {
        studentId: student.id,
        studentCode: student.studentCode,
        fullNameBn: student.fullNameBn,
        classNameBn: student.classNameBn,
        targetMonth,
        feeMode: 'class_default',
        waiverType: 'none',
        classDefaultFeePaisa,
        baseFeePaisa: classDefaultFeePaisa,
        waiverPaisa: 0,
        netPayablePaisa: classDefaultFeePaisa,
        effectiveFromMonth: classDef?.effectiveFromMonth ?? targetMonth,
        upcomingSchedule,
      };
    }

    const computed = this.computeFeeTuple({
      classDefaultFeePaisa,
      feeMode: effectiveSchedule.feeMode,
      customFeePaisa: effectiveSchedule.baseFeePaisa,
      waiverType: effectiveSchedule.waiverType,
      waiverPaisa: effectiveSchedule.waiverPaisa,
    });

    return {
      studentId: student.id,
      studentCode: student.studentCode,
      fullNameBn: student.fullNameBn,
      classNameBn: student.classNameBn,
      targetMonth,
      feeMode: effectiveSchedule.feeMode,
      waiverType: computed.waiverType,
      classDefaultFeePaisa,
      baseFeePaisa: computed.baseFeePaisa,
      waiverPaisa: computed.waiverPaisa,
      netPayablePaisa: computed.netPayablePaisa,
      effectiveFromMonth: effectiveSchedule.effectiveFromMonth,
      upcomingSchedule,
    };
  }

  getOverview(referenceMonth = DEFAULT_MONTH): FeeConfigDashboardResponse {
    const visibleStudents = this.students.filter((s) => !s.isArchived);
    const resolvedStudents = visibleStudents.map((s) => this.resolveStudentFee(s, referenceMonth));

    const classNames = new Set<string>(STANDARD_CLASSES);
    this.classDefaults.forEach((c) => classNames.add(c.classNameBn));
    visibleStudents.forEach((s) => classNames.add(s.classNameBn));

    const classDefaultsOverview: ClassFeeOverviewItem[] = Array.from(classNames).map(
      (classNameBn) => {
        const history = this.classDefaults
          .filter((c) => c.classNameBn === classNameBn)
          .sort((a, b) => {
            if (a.effectiveFromMonth !== b.effectiveFromMonth) {
              return b.effectiveFromMonth.localeCompare(a.effectiveFromMonth);
            }
            return b.createdAtIso.localeCompare(a.createdAtIso);
          });

        const currentDef = this.getEffectiveClassDefault(classNameBn, referenceMonth) ?? history[0];
        const studentsInClass = resolvedStudents.filter((st) => st.classNameBn === classNameBn);

        return {
          classNameBn,
          currentDefaultFeePaisa: currentDef?.defaultMonthlyFeePaisa ?? 0,
          effectiveFromMonth: currentDef?.effectiveFromMonth ?? referenceMonth,
          activeStudentCount: studentsInClass.length,
          customOverrideCount: studentsInClass.filter((st) => st.feeMode === 'custom_override')
            .length,
          fullWaiverCount: studentsInClass.filter(
            (st) => st.feeMode === 'full_waiver' || st.waiverType === 'full'
          ).length,
          historyCount: history.length,
          history,
        };
      }
    );

    let totalMonthlyNetExpectedPaisa = 0;
    let totalMonthlyWaiverPaisa = 0;
    let customOverrideCount = 0;
    let partialWaiverCount = 0;
    let fullWaiverCount = 0;

    for (const item of resolvedStudents) {
      totalMonthlyNetExpectedPaisa += item.netPayablePaisa;
      totalMonthlyWaiverPaisa += item.waiverPaisa;
      if (item.feeMode === 'custom_override') customOverrideCount += 1;
      if (item.waiverType === 'partial') partialWaiverCount += 1;
      if (item.feeMode === 'full_waiver' || item.waiverType === 'full') fullWaiverCount += 1;
    }

    return {
      referenceMonth,
      classDefaults: classDefaultsOverview,
      studentFees: resolvedStudents,
      summary: {
        totalConfiguredStudents: resolvedStudents.length,
        totalMonthlyNetExpectedPaisa,
        totalMonthlyWaiverPaisa,
        customOverrideCount,
        partialWaiverCount,
        fullWaiverCount,
      },
    };
  }

  setClassDefaultFee(
    input: SetClassDefaultFeeInput,
    actorNameBn: string
  ): ClassFeeDefaultRecord {
    const record: ClassFeeDefaultRecord = {
      id: `cfd-${crypto.randomUUID().slice(0, 8)}`,
      classNameBn: input.classNameBn.trim(),
      defaultMonthlyFeePaisa: Math.max(0, Math.round(input.defaultMonthlyFeePaisa)),
      effectiveFromMonth: input.effectiveFromMonth,
      noteBn: input.noteBn?.trim() || null,
      createdByNameBn: actorNameBn,
      createdAtIso: new Date().toISOString(),
    };

    // Append-only: preserves historical class rates & NEVER alters previous invoices
    this.classDefaults = [record, ...this.classDefaults];
    this.persist();
    return record;
  }

  setStudentFeeSchedule(
    input: SetStudentFeeScheduleInput,
    actorNameBn: string
  ): StudentFeeScheduleRecord {
    const student = this.students.find((s) => s.id === input.studentId);
    if (!student) {
      throw new Error('শিক্ষার্থী পাওয়া যায়নি।');
    }

    const classDef = this.getEffectiveClassDefault(student.classNameBn, input.effectiveFromMonth);
    const computed = this.computeFeeTuple({
      classDefaultFeePaisa: classDef?.defaultMonthlyFeePaisa ?? 0,
      feeMode: input.feeMode,
      customFeePaisa: input.customFeePaisa,
      waiverType: input.waiverType,
      waiverPaisa: input.waiverPaisa,
    });

    const record: StudentFeeScheduleRecord = {
      id: `sfs-${crypto.randomUUID().slice(0, 8)}`,
      studentId: input.studentId,
      feeMode: input.feeMode,
      baseFeePaisa: computed.baseFeePaisa,
      waiverType: computed.waiverType,
      waiverPaisa: computed.waiverPaisa,
      effectiveNetFeePaisa: computed.netPayablePaisa,
      effectiveFromMonth: input.effectiveFromMonth,
      reasonBn: input.reasonBn?.trim() || null,
      createdByNameBn: actorNameBn,
      createdAtIso: new Date().toISOString(),
    };

    // Append-only: preserves historical student fee rates & NEVER alters previous invoices
    this.schedules = [record, ...this.schedules];
    this.persist();
    return record;
  }

  getStudentFeeHistory(
    studentId: string,
    referenceMonth = DEFAULT_MONTH
  ): StudentFeeHistoryResponse {
    const student = this.students.find((s) => s.id === studentId);
    if (!student) {
      throw new Error('শিক্ষার্থী পাওয়া যায়নি।');
    }

    const schedules = this.schedules
      .filter((s) => s.studentId === studentId)
      .sort((a, b) => {
        if (a.effectiveFromMonth !== b.effectiveFromMonth) {
          return b.effectiveFromMonth.localeCompare(a.effectiveFromMonth);
        }
        return b.createdAtIso.localeCompare(a.createdAtIso);
      });

    const classDefaultsForStudentClass = this.classDefaults
      .filter((c) => c.classNameBn === student.classNameBn)
      .sort((a, b) => {
        if (a.effectiveFromMonth !== b.effectiveFromMonth) {
          return b.effectiveFromMonth.localeCompare(a.effectiveFromMonth);
        }
        return b.createdAtIso.localeCompare(a.createdAtIso);
      });

    return {
      studentId: student.id,
      studentCode: student.studentCode,
      fullNameBn: student.fullNameBn,
      fatherNameBn: student.fatherNameBn,
      classNameBn: student.classNameBn,
      currentResolved: this.resolveStudentFee(student, referenceMonth),
      schedules,
      classDefaultsForStudentClass,
      immutablePastInvoices: this.lockedPastInvoices[student.id] ?? [],
    };
  }
}

export const feeBackendStore = new FeeBackendStore();
