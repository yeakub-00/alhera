import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, CalendarClock, CheckCircle2, History, Lock, SlidersHorizontal } from 'lucide-react';
import { useAuth } from '../auth/AuthContext';
import { hasPermission } from '../auth/permissions';
import { StudentFeeScheduleSheet } from '../components/fees';
import {
  AppButton,
  AppCard,
  EmptyState,
  ErrorState,
  LoadingState,
  SectionHeader,
  StatusText,
} from '../components/ui';
import {
  fetchStudentFeeHistory,
  saveStudentFeeSchedule,
} from '../services/feeConfigService';
import type { SetStudentFeeScheduleInput } from '../types';
import { formatBDT } from '../utils/currency';
import { formatMonthYearBn, formatShortDateBn } from '../utils/dates';
import { FEE_MODE_LABELS, WAIVER_TYPE_LABELS } from '../validation/feeConfigSchema';

export interface StudentFeeHistoryScreenProps {
  studentId: string;
  referenceMonth: string;
  onBack: () => void;
}

const INVOICE_STATUS_MAP = {
  paid: { tone: 'success', label: 'পরিশোধিত' },
  partial: { tone: 'warning', label: 'আংশিক' },
  unpaid: { tone: 'danger', label: 'বকেয়া' },
} as const;

export function StudentFeeHistoryScreen({
  studentId,
  referenceMonth,
  onBack,
}: StudentFeeHistoryScreenProps) {
  const { profile } = useAuth();
  const qc = useQueryClient();
  const canManageFees = hasPermission(profile?.role, 'fees:manage');

  const [scheduleSheetOpen, setScheduleSheetOpen] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [successNotice, setSuccessNotice] = useState<string | null>(null);

  const historyQuery = useQuery({
    queryKey: ['student-fee-history', studentId, referenceMonth],
    queryFn: () => fetchStudentFeeHistory(profile, studentId, referenceMonth),
    enabled: Boolean(profile && studentId),
  });

  const saveScheduleMut = useMutation({
    mutationFn: (input: SetStudentFeeScheduleInput) => saveStudentFeeSchedule(profile, input),
    onSuccess: async (saved) => {
      setSubmitError(null);
      setScheduleSheetOpen(false);
      setSuccessNotice(
        `${formatMonthYearBn(saved.effectiveFromMonth)} থেকে নতুন মাসিক ফি ${formatBDT(
          saved.effectiveNetFeePaisa
        )} সংরক্ষিত হয়েছে। পূর্বের সকল বিল অপরিবর্তিত রয়েছে।`
      );
      await qc.invalidateQueries({ queryKey: ['student-fee-history', studentId] });
      await qc.invalidateQueries({ queryKey: ['fee-config-overview'] });
    },
    onError: (err) => {
      setSubmitError(err instanceof Error ? err.message : 'নতুন ফি সংরক্ষণ করা যায়নি।');
    },
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 min-h-[44px] text-sm font-semibold text-[#0B5D3B] hover:underline cursor-pointer"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>তালিকায় ফিরে যান</span>
        </button>

        {canManageFees && historyQuery.data && (
          <AppButton
            leftIcon={<SlidersHorizontal className="h-4 w-4" />}
            onClick={() => {
              setSubmitError(null);
              setScheduleSheetOpen(true);
            }}
          >
            নতুন ফি / ছাড় নির্ধারণ
          </AppButton>
        )}
      </div>

      {successNotice && (
        <AppCard className="p-3.5 bg-[#ECFDF5] border-[#B7E2CF] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-sm font-medium text-[#0B5D3B]">
            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{successNotice}</span>
          </div>
          <button
            type="button"
            onClick={() => setSuccessNotice(null)}
            className="text-xs font-semibold text-[#0B5D3B] hover:underline shrink-0 cursor-pointer"
          >
            বন্ধ করুন
          </button>
        </AppCard>
      )}

      {historyQuery.isPending ? (
        <LoadingState label="শিক্ষার্থীর ফি ইতিহাস লোড হচ্ছে..." rows={4} />
      ) : historyQuery.isError ? (
        <ErrorState
          title="ফি ইতিহাস পাওয়া যায়নি"
          description={
            historyQuery.error instanceof Error
              ? historyQuery.error.message
              : 'তথ্য লোড করতে সমস্যা হয়েছে।'
          }
          onRetry={() => void historyQuery.refetch()}
        />
      ) : (
        <>
          {/* Student Current Effective Rate Hero Card */}
          <AppCard variant="primaryGradient" className="p-6">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-5">
              <div>
                <p className="text-xs font-medium text-[#D1FAE5]">
                  {historyQuery.data.studentCode} · {historyQuery.data.classNameBn} · পিতা:{' '}
                  {historyQuery.data.fatherNameBn}
                </p>
                <h2 className="mt-1 text-2xl font-bold text-white">
                  {historyQuery.data.fullNameBn}
                </h2>
                <p className="mt-3 text-xs text-[#D1FAE5]">
                  বর্তমান কার্যকর মাসিক প্রাপ্য ({formatMonthYearBn(referenceMonth)})
                </p>
                <p className="mt-1 text-3xl sm:text-4xl font-bold tabular-nums-bn">
                  {formatBDT(historyQuery.data.currentResolved.netPayablePaisa)}
                </p>
              </div>

              <div className="space-y-1.5 text-xs text-[#D1FAE5] md:text-right">
                <p>
                  ধরন:{' '}
                  <strong className="text-white">
                    {FEE_MODE_LABELS[historyQuery.data.currentResolved.feeMode]}
                  </strong>
                </p>
                <p className="tabular-nums-bn">
                  শ্রেণির ডিফল্ট ফি: {formatBDT(historyQuery.data.currentResolved.classDefaultFeePaisa)}{' '}
                  · ছাড়: {formatBDT(historyQuery.data.currentResolved.waiverPaisa)}
                </p>
                <p>
                  কার্যকর শুরু:{' '}
                  {formatMonthYearBn(historyQuery.data.currentResolved.effectiveFromMonth)}
                </p>
              </div>
            </div>

            {historyQuery.data.currentResolved.upcomingSchedule && (
              <div className="mt-5 pt-4 border-t border-white/15 flex items-center gap-2 text-xs text-[#ECFDF5]">
                <CalendarClock className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>
                  আসন্ন নির্ধারিত পরিবর্তন:{' '}
                  <strong>
                    {formatMonthYearBn(
                      historyQuery.data.currentResolved.upcomingSchedule.effectiveFromMonth
                    )}
                  </strong>{' '}
                  থেকে{' '}
                  <strong className="tabular-nums-bn">
                    {formatBDT(
                      historyQuery.data.currentResolved.upcomingSchedule.effectiveNetFeePaisa
                    )}
                  </strong>
                </span>
              </div>
            )}
          </AppCard>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Section 1: Preserved Historical Fee Rates */}
            <div className="lg:col-span-7 space-y-3">
              <SectionHeader
                title="ঐতিহাসিক ফি হারের ক্রম (সংরক্ষিত)"
                subtitle="প্রতিটি ফি পরিবর্তন ও ছাড়ের পূর্ণ ইতিহাস সংরক্ষিত থাকে"
              />

              {historyQuery.data.schedules.length === 0 ? (
                <EmptyState
                  title="কোনো স্বতন্ত্র ফি ইতিহাস নেই"
                  description="এই শিক্ষার্থী বর্তমানে শ্রেণির নির্ধারিত ডিফল্ট মাসিক ফি অনুসরণ করছে।"
                  icon={<History className="h-6 w-6" />}
                />
              ) : (
                <AppCard padded={false} className="divide-y divide-[#EDF2EF] overflow-hidden">
                  {historyQuery.data.schedules.map((entry) => (
                    <div key={entry.id} className="p-4 flex items-start justify-between gap-4">
                      <div className="min-w-0 space-y-1">
                        <p className="text-sm font-bold text-[#0F1F18]">
                          কার্যকর: {formatMonthYearBn(entry.effectiveFromMonth)} ·{' '}
                          {FEE_MODE_LABELS[entry.feeMode]}
                        </p>
                        <p className="text-xs text-[#44594F] tabular-nums-bn">
                          মূল ফি {formatBDT(entry.baseFeePaisa)} ·{' '}
                          {WAIVER_TYPE_LABELS[entry.waiverType]} ({formatBDT(entry.waiverPaisa)})
                        </p>
                        {entry.reasonBn && (
                          <p className="text-xs text-[#687C72] leading-relaxed">{entry.reasonBn}</p>
                        )}
                        <p className="text-xs text-[#666E69]">
                          নির্ধারণকারী: {entry.createdByNameBn} · {formatShortDateBn(entry.createdAtIso)}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="text-base font-semibold text-[#0B5D3B] tabular-nums-bn">
                          {formatBDT(entry.effectiveNetFeePaisa)}
                        </p>
                        <p className="text-xs text-[#666E69]">নিট মাসিক</p>
                      </div>
                    </div>
                  ))}
                </AppCard>
              )}
            </div>

            {/* Section 2: Locked Immutable Past Invoices */}
            <div className="lg:col-span-5 space-y-3">
              <SectionHeader
                title="বিগত মাসের বিল"
              />

              {historyQuery.data.immutablePastInvoices.length === 0 ? (
                <AppCard variant="subtle" className="p-5 text-xs text-[#44594F] leading-relaxed">
                  এই শিক্ষার্থীর পূর্ববর্তী কোনো মাসের বিল এখনো তৈরি হয়নি।
                </AppCard>
              ) : (
                <AppCard padded={false} className="divide-y divide-[#EDF2EF] overflow-hidden">
                  {historyQuery.data.immutablePastInvoices.map((inv) => {
                    const st = INVOICE_STATUS_MAP[inv.status];
                    return (
                      <div key={inv.id} className="p-4 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-[#0F1F18] flex items-center gap-1.5">
                            <Lock className="h-3.5 w-3.5 text-[#0B5D3B] shrink-0" aria-hidden="true" />
                            <span>{formatMonthYearBn(inv.invoiceMonth)}</span>
                          </p>
                          <p className="mt-0.5 text-xs text-[#687C72] tabular-nums-bn">
                            মূল {formatBDT(inv.grossFeePaisa)} · ছাড় {formatBDT(inv.waiverPaisa)}
                          </p>
                        </div>
                        <div className="text-right shrink-0 space-y-0.5">
                          <p className="text-sm font-bold text-[#0F1F18] tabular-nums-bn">
                            {formatBDT(inv.netPayablePaisa)}
                          </p>
                          <StatusText tone={st.tone} label={st.label} />
                        </div>
                      </div>
                    );
                  })}
                </AppCard>
              )}

            </div>
          </div>

          <StudentFeeScheduleSheet
            studentFee={scheduleSheetOpen ? historyQuery.data.currentResolved : null}
            isSubmitting={saveScheduleMut.isPending}
            submitError={submitError}
            onClose={() => setScheduleSheetOpen(false)}
            onSubmitPayload={(payload) => saveScheduleMut.mutate(payload)}
          />
        </>
      )}
    </div>
  );
}
