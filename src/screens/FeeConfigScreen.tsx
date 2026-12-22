import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  BadgePercent,
  CheckCircle2,
  FileText,
  History,
  Layers,
  Search,
  SlidersHorizontal,
  Wallet,
} from 'lucide-react';
import { useAuth } from '../auth/AuthContext';
import { hasPermission } from '../auth/permissions';
import { ClassDefaultFeeSheet, StudentFeeScheduleSheet } from '../components/fees';
import {
  AppButton,
  AppCard,
  AppInput,
  EmptyState,
  ErrorState,
  ListRow,
  LoadingState,
  SectionHeader,
  SegmentedControl,
  StatCard,
  StatusText,
} from '../components/ui';
import {
  fetchFeeConfigOverview,
  saveClassDefaultFee,
  saveStudentFeeSchedule,
  syncStudentsToFeeBackend,
} from '../services/feeConfigService';
import { listStudents } from '../services/studentsService';
import type {
  ClassFeeOverviewItem,
  ResolvedStudentFee,
  SetClassDefaultFeeInput,
  SetStudentFeeScheduleInput,
} from '../types';
import { formatBDT, toBengaliDigits } from '../utils/currency';
import { formatMonthYearBn } from '../utils/dates';
import { FEE_MODE_LABELS } from '../validation/feeConfigSchema';
import { StudentFeeHistoryScreen } from './StudentFeeHistoryScreen';

const MONTH_OPTIONS = [
  '2026-12',
  '2027-01',
  '2027-02',
  '2027-03',
  '2027-04',
] as const;

type FeeTabSection = 'classes' | 'students';

const SECTION_TABS: readonly { value: FeeTabSection; label: string }[] = [
  { value: 'classes', label: 'শ্রেণিভিত্তিক ডিফল্ট ফি' },
  { value: 'students', label: 'শিক্ষার্থীভিত্তিক ফি ও ছাড়' },
];

export interface FeeConfigScreenProps {
  initialStudentHistoryId?: string | null;
  onClearInitialStudentHistory?: () => void;
  onOpenInvoiceGeneration?: () => void;
}

export function FeeConfigScreen({
  initialStudentHistoryId,
  onClearInitialStudentHistory,
  onOpenInvoiceGeneration,
}: FeeConfigScreenProps) {
  const { profile } = useAuth();
  const qc = useQueryClient();
  const canManageFees = hasPermission(profile?.role, 'fees:manage');

  const [referenceMonth, setReferenceMonth] = useState<string>('2026-12');
  const [activeSection, setActiveSection] = useState<FeeTabSection>('classes');
  const [searchQuery, setSearchQuery] = useState('');
  const [historyStudentId, setHistoryStudentId] = useState<string | null>(
    initialStudentHistoryId ?? null
  );

  const [editingClass, setEditingClass] = useState<ClassFeeOverviewItem | null>(null);
  const [editingStudentFee, setEditingStudentFee] = useState<ResolvedStudentFee | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [bannerMessage, setBannerMessage] = useState<string | null>(null);

  useEffect(() => {
    if (initialStudentHistoryId) {
      setHistoryStudentId(initialStudentHistoryId);
    }
  }, [initialStudentHistoryId]);

  const overviewQuery = useQuery({
    queryKey: ['fee-config-overview', referenceMonth, profile?.role],
    queryFn: async () => {
      const students = await qc.fetchQuery({
        queryKey: ['students', profile?.role],
        queryFn: () => listStudents(profile?.role),
        staleTime: 1000 * 30,
      });
      await syncStudentsToFeeBackend(profile, students);
      return fetchFeeConfigOverview(profile, referenceMonth);
    },
    enabled: Boolean(profile),
  });

  const classFeeMut = useMutation({
    mutationFn: (input: SetClassDefaultFeeInput) => saveClassDefaultFee(profile, input),
    onSuccess: async (saved) => {
      setSubmitError(null);
      setEditingClass(null);
      setBannerMessage(
        `${saved.classNameBn} এর ডিফল্ট মাসিক ফি ${formatBDT(
          saved.defaultMonthlyFeePaisa
        )} (${formatMonthYearBn(saved.effectiveFromMonth)} থেকে কার্যকর) সংরক্ষিত হয়েছে।`
      );
      await qc.invalidateQueries({ queryKey: ['fee-config-overview'] });
    },
    onError: (err) => {
      setSubmitError(err instanceof Error ? err.message : 'ডিফল্ট ফি সংরক্ষণ করা যায়নি।');
    },
  });

  const studentFeeMut = useMutation({
    mutationFn: (input: SetStudentFeeScheduleInput) => saveStudentFeeSchedule(profile, input),
    onSuccess: async (saved) => {
      setSubmitError(null);
      setEditingStudentFee(null);
      setBannerMessage(
        `${formatMonthYearBn(saved.effectiveFromMonth)} থেকে নিট মাসিক ফি ${formatBDT(
          saved.effectiveNetFeePaisa
        )} নির্ধারিত হয়েছে। পূর্ববর্তী কোনো বিল পরিবর্তিত হয়নি।`
      );
      await qc.invalidateQueries({ queryKey: ['fee-config-overview'] });
      await qc.invalidateQueries({ queryKey: ['student-fee-history'] });
    },
    onError: (err) => {
      setSubmitError(err instanceof Error ? err.message : 'শিক্ষার্থীর ফি সংরক্ষণ করা যায়নি।');
    },
  });

  const filteredStudentFees = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = overviewQuery.data?.studentFees ?? [];
    if (!q) return list;
    return list.filter(
      (item) =>
        item.fullNameBn.toLowerCase().includes(q) ||
        item.studentCode.toLowerCase().includes(q) ||
        item.classNameBn.toLowerCase().includes(q)
    );
  }, [overviewQuery.data, searchQuery]);

  if (historyStudentId) {
    return (
      <StudentFeeHistoryScreen
        studentId={historyStudentId}
        referenceMonth={referenceMonth}
        onBack={() => {
          setHistoryStudentId(null);
          onClearInitialStudentHistory?.();
        }}
      />
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <SectionHeader
          title="ফি কনফিগারেশন ও হার পরিচালনা"
          subtitle="শ্রেণিভিত্তিক ডিফল্ট ফি, স্বতন্ত্র কাস্টম ফি ওভাররাইড, পূর্ণ/আংশিক ছাড় এবং কার্যকর মাস"
        />

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <label htmlFor="fee-ref-month" className="text-xs font-semibold text-[#44594F] whitespace-nowrap">
            কার্যকর মাস:
          </label>
          <select
            id="fee-ref-month"
            value={referenceMonth}
            onChange={(e) => setReferenceMonth(e.target.value)}
            className="min-h-[44px] rounded-xl bg-white border border-[#CBD7D1] px-3 text-sm font-semibold text-[#0F1F18] focus:outline-none focus:border-[#0B5D3B]"
          >
            {MONTH_OPTIONS.map((month) => (
              <option key={month} value={month}>
                {formatMonthYearBn(month)}
              </option>
            ))}
          </select>
          {onOpenInvoiceGeneration && (
            <AppButton
              variant="primary"
              size="md"
              leftIcon={<FileText className="h-4 w-4" />}
              onClick={onOpenInvoiceGeneration}
            >
              মাসিক বিল তৈরি
            </AppButton>
          )}
        </div>
      </div>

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

      {overviewQuery.isPending ? (
        <LoadingState label="লোড হচ্ছে..." rows={5} />
      ) : overviewQuery.isError ? (
        <ErrorState
          title="ফি কনফিগারেশন লোড করা যায়নি"
          description={
            overviewQuery.error instanceof Error
              ? overviewQuery.error.message
              : 'সার্ভারের সাথে সংযোগ করতে সমস্যা হয়েছে।'
          }
          onRetry={() => void overviewQuery.refetch()}
        />
      ) : (
        <>
          {/* Backend-Calculated Summary Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
            <StatCard
              label="মাসিক নিট প্রাপ্য"
              value={formatBDT(overviewQuery.data.summary.totalMonthlyNetExpectedPaisa)}
              meta={`${formatMonthYearBn(referenceMonth)} · ${toBengaliDigits(
                overviewQuery.data.summary.totalConfiguredStudents
              )} জন`}
              tone="success"
              icon={<Wallet className="h-4 w-4" />}
            />
            <StatCard
              label="মোট মাসিক ছাড়"
              value={formatBDT(overviewQuery.data.summary.totalMonthlyWaiverPaisa)}
              meta={`আংশিক ${toBengaliDigits(
                overviewQuery.data.summary.partialWaiverCount
              )} · পূর্ণ ${toBengaliDigits(overviewQuery.data.summary.fullWaiverCount)}`}
              tone="warning"
            />
            <StatCard
              label="কাস্টম ফি ওভাররাইড"
              value={`${toBengaliDigits(overviewQuery.data.summary.customOverrideCount)} জন`}
              meta="শ্রেণি ফি-এর পরিবর্তে স্বতন্ত্র"
              icon={<SlidersHorizontal className="h-4 w-4" />}
            />
            <StatCard
              label="সম্পূর্ণ মওকুফ (৳ ০)"
              value={`${toBengaliDigits(overviewQuery.data.summary.fullWaiverCount)} জন`}
              meta="১০০% ফি ছাড়প্রাপ্ত"
              icon={<BadgePercent className="h-4 w-4" strokeWidth={1.75} />}
            />
          </div>

          <SegmentedControl
            ariaLabel="ফি কনফিগারেশন বিভাগ"
            options={SECTION_TABS}
            value={activeSection}
            onChange={setActiveSection}
          />

          {activeSection === 'classes' ? (
            <div className="space-y-3">
              <AppCard padded={false} className="divide-y divide-[#EDF2EF] overflow-hidden">
                {overviewQuery.data.classDefaults.map((cls) => (
                  <ListRow
                    key={cls.classNameBn}
                    leading={
                      <div className="h-10 w-10 rounded-xl bg-[#ECFDF5] text-[#0B5D3B] flex items-center justify-center">
                        <Layers className="h-4 w-4" aria-hidden="true" />
                      </div>
                    }
                    title={cls.classNameBn}
                    subtitle={`কার্যকর: ${formatMonthYearBn(
                      cls.effectiveFromMonth
                    )} · শিক্ষার্থী ${toBengaliDigits(
                      cls.activeStudentCount
                    )} জন · ওভাররাইড ${toBengaliDigits(
                      cls.customOverrideCount
                    )} জন · ইতিহাস ${toBengaliDigits(cls.historyCount)} টি`}
                    trailing={
                      <div className="flex items-center gap-3">
                        <div className="text-right">
                          <p className="text-sm font-semibold text-[#161D19] tabular-nums-bn">
                            {formatBDT(cls.currentDefaultFeePaisa)}
                          </p>
                          <p className="text-xs text-[#666E69]">মাসিক ডিফল্ট</p>
                        </div>
                        {canManageFees && (
                          <AppButton
                            variant="outline"
                            size="md"
                            onClick={() => {
                              setSubmitError(null);
                              setEditingClass(cls);
                            }}
                          >
                            পরিবর্তন
                          </AppButton>
                        )}
                      </div>
                    }
                  />
                ))}
              </AppCard>
            </div>
          ) : (
            <div className="space-y-3">
              <AppInput
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="শিক্ষার্থীর নাম, আইডি বা শ্রেণি দিয়ে খুঁজুন..."
                leftAdornment={<Search className="h-4 w-4" />}
              />

              {filteredStudentFees.length === 0 ? (
                <EmptyState
                  title="কোনো শিক্ষার্থী পাওয়া যায়নি"
                  description="অনুসন্ধান পরিবর্তন করে পুনরায় চেষ্টা করুন।"
                />
              ) : (
                <AppCard padded={false} className="divide-y divide-[#EDF2EF] overflow-hidden">
                  {filteredStudentFees.map((item) => {
                    const isFullWaiver =
                      item.feeMode === 'full_waiver' || item.waiverType === 'full';
                    const isPartialWaiver = item.waiverType === 'partial';
                    const statusTone = isFullWaiver
                      ? 'success'
                      : item.feeMode === 'custom_override' || isPartialWaiver
                        ? 'warning'
                        : 'neutral';
                    const statusLabel = isFullWaiver
                      ? 'সম্পূর্ণ মওকুফ (৳ ০)'
                      : isPartialWaiver
                        ? `আংশিক ছাড় (${formatBDT(item.waiverPaisa)})`
                        : FEE_MODE_LABELS[item.feeMode];

                    return (
                      <div
                        key={item.studentId}
                        className="px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-[#F2F6F4]/60 transition-colors"
                      >
                        <div className="min-w-0">
                          <p className="text-[15px] font-semibold text-[#0F1F18] truncate">
                            {item.fullNameBn}
                          </p>
                          <p className="mt-0.5 text-xs text-[#687C72] truncate tabular-nums-bn">
                            {item.studentCode} · {item.classNameBn} · শ্রেণি ফি{' '}
                            {formatBDT(item.classDefaultFeePaisa)} · কার্যকর{' '}
                            {formatMonthYearBn(item.effectiveFromMonth)}
                          </p>
                        </div>

                        <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                          <div className="text-left sm:text-right space-y-0.5">
                            <p className="text-base font-bold text-[#0B5D3B] tabular-nums-bn">
                              {formatBDT(item.netPayablePaisa)}
                            </p>
                            <StatusText tone={statusTone} label={statusLabel} />
                          </div>

                          <div className="flex items-center gap-2">
                            <AppButton
                              variant="outline"
                              size="md"
                              leftIcon={<History className="h-4 w-4" />}
                              onClick={() => setHistoryStudentId(item.studentId)}
                            >
                              ইতিহাস
                            </AppButton>
                            {canManageFees && (
                              <AppButton
                                variant="secondary"
                                size="md"
                                onClick={() => {
                                  setSubmitError(null);
                                  setEditingStudentFee(item);
                                }}
                              >
                                নির্ধারণ
                              </AppButton>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </AppCard>
              )}
            </div>
          )}

          <ClassDefaultFeeSheet
            classItem={editingClass}
            isSubmitting={classFeeMut.isPending}
            submitError={submitError}
            onClose={() => setEditingClass(null)}
            onSubmitPayload={(payload) => classFeeMut.mutate(payload)}
          />

          <StudentFeeScheduleSheet
            studentFee={editingStudentFee}
            isSubmitting={studentFeeMut.isPending}
            submitError={submitError}
            onClose={() => setEditingStudentFee(null)}
            onSubmitPayload={(payload) => studentFeeMut.mutate(payload)}
          />
        </>
      )}
    </div>
  );
}
