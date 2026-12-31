import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, ClipboardList, Search, Upload, UserPlus, Users } from 'lucide-react';
import { useAuth } from '../auth/AuthContext';
import { useFirebaseSync } from '../auth/FirebaseSyncContext';
import { hasPermission } from '../auth/permissions';
import {
  CsvImportSheet,
  StudentDetailSheet,
  StudentFormSheet,
} from '../components/students';
import { UnpaidStudentsSheet } from '../components/students/UnpaidStudentsSheet';
import {
  AppButton,
  AppCard,
  AppInput,
  EmptyState,
  ErrorState,
  ListRow,
  LoadingState,
  SegmentedControl,
  StatCard,
  StatusText,
} from '../components/ui';
import { syncStudentsToFeeBackend } from '../services/feeConfigService';
import { calculateNetMonthlyFeePaisa } from '../services/financeEngine';
import {
  archiveStudent,
  createStudent,
  deleteStudentWithoutHistory,
  importStudentsFromCsv,
  listStudents,
  updateStudent,
} from '../services/studentsService';
import type { StudentCreatePayload, StudentFeeConfig, StudentStatus } from '../types';
import { formatBDT, toBengaliDigits } from '../utils/currency';
import { formatShortDateBn } from '../utils/dates';
import { MADRASA_CLASSES, STUDENT_STATUS_LABELS } from '../validation/studentSchema';

type StudentStatusFilter = 'all' | StudentStatus | 'archived';

const STATUS_FILTER_OPTIONS: readonly { value: StudentStatusFilter; label: string }[] = [
  { value: 'all', label: 'সকল' },
  { value: 'active', label: 'সক্রিয়' },
  { value: 'inactive', label: 'নিষ্ক্রিয়' },
  { value: 'archived', label: 'আর্কাইভ' },
];

const STATUS_TONE: Record<StudentStatus, 'success' | 'warning' | 'neutral'> = {
  active: 'success',
  inactive: 'warning',
  transferred: 'neutral',
};

export interface StudentsScreenProps {
  onOpenStudentFeeHistory?: (studentId: string) => void;
}

export function StudentsScreen({ onOpenStudentFeeHistory }: StudentsScreenProps = {}) {
  const { profile } = useAuth();
  const { scheduleCloudPush } = useFirebaseSync();
  const qc = useQueryClient();
  const canManage = hasPermission(profile?.role, 'students:manage');

  const [searchQuery, setSearchQuery] = useState('');
  const [classFilter, setClassFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<StudentStatusFilter>('all');

  const [selectedStudentId, setSelectedStudentId] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editingStudent, setEditingStudent] = useState<StudentFeeConfig | null>(null);
  const [csvOpen, setCsvOpen] = useState(false);
  const [unpaidOpen, setUnpaidOpen] = useState(false);
  const [bannerMessage, setBannerMessage] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const studentsQuery = useQuery({
    queryKey: ['students', profile?.role],
    queryFn: () => listStudents(profile?.role),
    enabled: Boolean(profile),
  });

  const invalidateStudents = async () => {
    const latestStudents = await listStudents(profile?.role);
    await syncStudentsToFeeBackend(profile, latestStudents);
    await Promise.all([
      qc.invalidateQueries({ queryKey: ['students'] }),
      qc.invalidateQueries({ queryKey: ['fee-config-overview'] }),
      qc.invalidateQueries({ queryKey: ['student-fee-history'] }),
      qc.invalidateQueries({ queryKey: ['payment-student-accounts'] }),
      qc.invalidateQueries({ queryKey: ['payment-class-summary'] }),
      qc.invalidateQueries({ queryKey: ['payment-class-students'] }),
      qc.invalidateQueries({ queryKey: ['student-fee-account'] }),
      qc.invalidateQueries({ queryKey: ['invoice-preview'] }),
      qc.invalidateQueries({ queryKey: ['generated-invoices'] }),
      qc.invalidateQueries({ queryKey: ['arrears-report'] }),
      qc.invalidateQueries({ queryKey: ['waiver-report'] }),
      qc.invalidateQueries({ queryKey: ['live-financial-summary'] }),
      qc.invalidateQueries({ queryKey: ['receipt-history'] }),
    ]);
    scheduleCloudPush();
  };

  const createMutation = useMutation({
    mutationFn: (payload: StudentCreatePayload) => createStudent(profile?.role, payload),
    onSuccess: async (created) => {
      setActionError(null);
      setFormOpen(false);
      setBannerMessage(
        `${created.fullNameBn} নিবন্ধিত হয়েছে (শিক্ষার্থী আইডি: ${created.studentCode})।`
      );
      await invalidateStudents();
    },
    onError: (err) => {
      setActionError(err instanceof Error ? err.message : 'শিক্ষার্থী যোগ করা যায়নি।');
    },
  });

  const updateMutation = useMutation({
    mutationFn: (input: { id: string; payload: StudentCreatePayload }) =>
      updateStudent(profile?.role, { id: input.id, ...input.payload }),
    onSuccess: async (updated) => {
      setActionError(null);
      setFormOpen(false);
      setEditingStudent(null);
      setBannerMessage(`${updated.fullNameBn} এর তথ্য হালনাগাদ হয়েছে।`);
      await invalidateStudents();
    },
    onError: (err) => {
      setActionError(err instanceof Error ? err.message : 'তথ্য হালনাগাদ করা যায়নি।');
    },
  });

  const archiveMutation = useMutation({
    mutationFn: (input: { id: string; archive: boolean }) =>
      archiveStudent(profile?.role, input.id, input.archive),
    onSuccess: async (updated, vars) => {
      setActionError(null);
      setSelectedStudentId(null);
      setBannerMessage(
        vars.archive
          ? `${updated.fullNameBn} আর্কাইভ করা হয়েছে।`
          : `${updated.fullNameBn} আর্কাইভ থেকে পুনরুদ্ধার করা হয়েছে।`
      );
      await invalidateStudents();
    },
    onError: (err) => {
      setActionError(err instanceof Error ? err.message : 'আর্কাইভ কার্যক্রম ব্যর্থ হয়েছে।');
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (student: StudentFeeConfig) => deleteStudentWithoutHistory(profile?.role, student),
    onSuccess: async (_, deleted) => {
      setActionError(null);
      setSelectedStudentId(null);
      setBannerMessage(`${deleted.fullNameBn} এর রেকর্ড মুছে ফেলা হয়েছে।`);
      await invalidateStudents();
    },
    onError: (err) => {
      setActionError(err instanceof Error ? err.message : 'শিক্ষার্থী মুছে ফেলা যায়নি।');
    },
  });

  const importCsvMutation = useMutation({
    mutationFn: (payloads: StudentCreatePayload[]) =>
      importStudentsFromCsv(profile?.role, payloads),
    onSuccess: async (res) => {
      setActionError(null);
      setCsvOpen(false);
      setFormOpen(false);
      const parts: string[] = [];
      if (res.createdCount > 0) parts.push(`নতুন যোগ: ${toBengaliDigits(res.createdCount)} জন`);
      if (res.updatedCount > 0) parts.push(`আপডেট: ${toBengaliDigits(res.updatedCount)} জন`);
      setBannerMessage(
        parts.length > 0
          ? `সফল! ${parts.join(' · ')}।`
          : `${toBengaliDigits(res.students.length)} জন শিক্ষার্থীর তথ্য সম্পন্ন হয়েছে।`
      );
      await invalidateStudents();
    },
    onError: (err) => {
      setActionError(
        err instanceof Error ? err.message : 'একসাথে শিক্ষার্থী যোগ করা যায়নি।'
      );
    },
  });

  const allStudents = studentsQuery.data ?? [];

  // Dynamic class list combining standard madrasa classes + any imported class names
  const availableClasses = useMemo(() => {
    const set = new Set<string>(MADRASA_CLASSES);
    allStudents.forEach((s) => {
      if (s.classNameBn) set.add(s.classNameBn);
    });
    return Array.from(set);
  }, [allStudents]);

  // Dynamic status counters (never hardcoded)
  const counts = useMemo(() => {
    let active = 0;
    let inactive = 0;
    let transferred = 0;
    let archived = 0;

    for (const student of allStudents) {
      if (student.isArchived) {
        archived += 1;
      } else if (student.status === 'active') {
        active += 1;
      } else if (student.status === 'inactive') {
        inactive += 1;
      } else {
        transferred += 1;
      }
    }
    return { active, inactive, transferred, archived };
  }, [allStudents]);

  // Search by Student Name and Student ID + Filter by Class and Status
  const filteredStudents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();

    return allStudents.filter((student) => {
      if (statusFilter === 'archived') {
        if (!student.isArchived) return false;
      } else {
        if (student.isArchived) return false;
        if (statusFilter !== 'all' && student.status !== statusFilter) {
          return false;
        }
      }

      if (classFilter !== 'all' && student.classNameBn !== classFilter) {
        return false;
      }

      if (!q) return true;

      return (
        student.fullNameBn.toLowerCase().includes(q) ||
        student.studentCode.toLowerCase().includes(q) ||
        student.fatherNameBn.toLowerCase().includes(q) ||
        student.guardianPhone.includes(q)
      );
    });
  }, [allStudents, searchQuery, classFilter, statusFilter]);

  const selectedStudent = useMemo(
    () => allStudents.find((s) => s.id === selectedStudentId) ?? null,
    [allStudents, selectedStudentId]
  );

  const openAddForm = () => {
    setActionError(null);
    setEditingStudent(null);
    setFormOpen(true);
  };

  const openEditForm = (student: StudentFeeConfig) => {
    setActionError(null);
    setSelectedStudentId(null);
    setEditingStudent(student);
    setFormOpen(true);
  };

  const handleFormSubmit = (payload: StudentCreatePayload) => {
    if (editingStudent) {
      updateMutation.mutate({ id: editingStudent.id, payload });
    } else {
      createMutation.mutate(payload);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header & Admin Actions */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <p className="text-sm text-[#666E69]">
          {canManage
            ? 'নিবন্ধন, শ্রেণিভিত্তিক তালিকা ও Excel/CSV আমদানি'
            : 'শিক্ষার্থী তালিকা ও বিস্তারিত তথ্য'}
        </p>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <AppButton
            variant="secondary"
            leftIcon={<ClipboardList className="h-4 w-4" />}
            onClick={() => setUnpaidOpen(true)}
          >
            কে বেতন দেয়নি?
          </AppButton>
          {canManage && (
            <>
              <AppButton
                variant="outline"
                leftIcon={<Upload className="h-4 w-4" />}
                onClick={() => {
                  setActionError(null);
                  setCsvOpen(true);
                }}
              >
                Excel / CSV আমদানি
              </AppButton>
              <AppButton
                leftIcon={<UserPlus className="h-4 w-4" />}
                onClick={openAddForm}
              >
                নতুন শিক্ষার্থী
              </AppButton>
            </>
          )}
        </div>
      </div>

      {/* Success Toast / Inline Feedback Banner */}
      {bannerMessage && (
        <AppCard className="p-3.5 bg-[#ECFDF5] border-[#B7E2CF] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-sm font-medium text-[#0B5D3B]">
            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{bannerMessage}</span>
          </div>
          <button
            type="button"
            onClick={() => setBannerMessage(null)}
            className="text-xs font-semibold text-[#0B5D3B] hover:underline shrink-0 cursor-pointer"
          >
            বন্ধ করুন
          </button>
        </AppCard>
      )}

      {/* Status Summary Metrics */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <StatCard
          label="সক্রিয় শিক্ষার্থী"
          value={`${toBengaliDigits(counts.active)} জন`}
          meta="বর্তমানে পড়ছে"
          tone="success"
          icon={<Users className="h-4 w-4" />}
        />
        <StatCard
          label="নিষ্ক্রিয়"
          value={`${toBengaliDigits(counts.inactive)} জন`}
          meta="সাময়িক বিরতি"
          tone="warning"
        />
        <StatCard
          label="আর্কাইভ"
          value={`${toBengaliDigits(counts.archived)} জন`}
          meta="হিসাবসহ সংরক্ষিত"
        />
      </div>

      {/* Search (Name + Student ID) & Filters (Class + Status) */}
      <div className="space-y-3">
        <div className="flex flex-col md:flex-row gap-3">
          <div className="flex-1">
            <AppInput
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="নাম, শিক্ষার্থী আইডি (যেমন: MFM-2026-1001) বা মোবাইল দিয়ে খুঁজুন..."
              leftAdornment={<Search className="h-4 w-4" />}
            />
          </div>

          <div className="md:w-56">
            <select
              aria-label="শ্রেণি অনুযায়ী ফিল্টার"
              value={classFilter}
              onChange={(e) => setClassFilter(e.target.value)}
              className="w-full min-h-[46px] rounded-[10px] bg-white border border-[#CFD4D1] text-sm font-medium text-[#161D19]"
            >
              <option value="all">সকল শ্রেণি / বিভাগ</option>
              {availableClasses.map((cls) => (
                <option key={cls} value={cls}>
                  {cls}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <SegmentedControl
            ariaLabel="অবস্থা অনুযায়ী ফিল্টার"
            options={STATUS_FILTER_OPTIONS}
            value={statusFilter}
            onChange={setStatusFilter}
          />
          <p className="text-xs text-[#687C72] tabular-nums-bn">
            প্রদর্শিত: {toBengaliDigits(filteredStudents.length)} জন
          </p>
        </div>
      </div>

      {/* Student List with Loading / Error / Empty States */}
      {studentsQuery.isPending ? (
        <LoadingState label="শিক্ষার্থী তালিকা লোড হচ্ছে..." rows={5} />
      ) : studentsQuery.isError ? (
        <ErrorState
          title="শিক্ষার্থী তালিকা লোড করা যায়নি"
          description={
            studentsQuery.error instanceof Error
              ? studentsQuery.error.message
              : 'ডাটাবেস সংযোগে সমস্যা হয়েছে। অনুগ্রহ করে পুনরায় চেষ্টা করুন।'
          }
          onRetry={() => void studentsQuery.refetch()}
        />
      ) : filteredStudents.length === 0 ? (
        <EmptyState
          title="কোনো শিক্ষার্থী পাওয়া যায়নি"
          description={
            allStudents.length === 0
              ? 'এখনো কোনো শিক্ষার্থী নিবন্ধিত হয়নি। নতুন শিক্ষার্থী যোগ করুন অথবা CSV থেকে আমদানি করুন।'
              : 'আপনার অনুসন্ধান বা ফিল্টার অনুযায়ী কোনো শিক্ষার্থী মেলেনি।'
          }
          icon={<UserPlus className="h-6 w-6" />}
          actionLabel={
            allStudents.length === 0 && canManage
              ? 'প্রথম শিক্ষার্থী যোগ করুন'
              : 'ফিল্টার রিসেট করুন'
          }
          onAction={() => {
            if (allStudents.length === 0 && canManage) {
              openAddForm();
            } else {
              setSearchQuery('');
              setClassFilter('all');
              setStatusFilter('all');
            }
          }}
        />
      ) : (
        <AppCard padded={false} className="divide-y divide-[#EDF2EF] overflow-hidden">
          {filteredStudents.map((student) => {
            const netFee = calculateNetMonthlyFeePaisa(student);
            return (
              <ListRow
                key={student.id}
                onClick={() => {
                  setActionError(null);
                  setSelectedStudentId(student.id);
                }}
                showChevron
                leading={
                  <div className="h-10 w-10 rounded-xl bg-[#ECFDF5] text-[#0B5D3B] flex items-center justify-center font-bold text-sm">
                    {student.fullNameBn.slice(0, 1)}
                  </div>
                }
                title={student.fullNameBn}
                subtitle={`${student.studentCode} · পিতা: ${student.fatherNameBn} · ${student.classNameBn} · ভর্তি: ${formatShortDateBn(
                  student.admissionDate
                )}`}
                trailing={
                  <div className="space-y-0.5">
                    <p className="text-sm font-bold text-[#0F1F18] tabular-nums-bn">
                      {formatBDT(netFee)}
                    </p>
                    {student.isArchived ? (
                      <StatusText tone="neutral" label="আর্কাইভ" />
                    ) : (
                      <StatusText
                        tone={STATUS_TONE[student.status]}
                        label={STUDENT_STATUS_LABELS[student.status]}
                      />
                    )}
                  </div>
                }
              />
            );
          })}
        </AppCard>
      )}

      {/* Modular Sheets */}
      <StudentDetailSheet
        student={selectedStudent}
        canManage={canManage}
        isActionPending={archiveMutation.isPending || deleteMutation.isPending}
        actionError={actionError}
        onClose={() => setSelectedStudentId(null)}
        onEdit={openEditForm}
        onToggleArchive={(student, archive) =>
          archiveMutation.mutate({ id: student.id, archive })
        }
        onDelete={(student) => deleteMutation.mutate(student)}
        onOpenFeeHistory={
          onOpenStudentFeeHistory
            ? (student) => {
                setSelectedStudentId(null);
                onOpenStudentFeeHistory(student.id);
              }
            : undefined
        }
      />

      <StudentFormSheet
        open={formOpen}
        editingStudent={editingStudent}
        isSubmitting={
          createMutation.isPending || updateMutation.isPending || importCsvMutation.isPending
        }
        submitError={actionError}
        onClose={() => {
          setFormOpen(false);
          setEditingStudent(null);
        }}
        onSubmitPayload={handleFormSubmit}
        onSubmitBulkPayloads={async (payloads) => {
          await importCsvMutation.mutateAsync(payloads);
        }}
      />

      <CsvImportSheet
        open={csvOpen}
        isImporting={importCsvMutation.isPending}
        importError={actionError}
        onClose={() => setCsvOpen(false)}
        onConfirmImport={async (payloads) => {
          await importCsvMutation.mutateAsync(payloads);
        }}
      />

      <UnpaidStudentsSheet open={unpaidOpen} onClose={() => setUnpaidOpen(false)} />
    </div>
  );
}
