import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { AppButton, AppCard, AppInput, BottomSheet } from '../ui';
import type { GenerateInvoicesInput, InvoicePreviewSummary } from '../../types';
import { formatBDT, toBengaliDigits } from '../../utils/currency';
import { formatMonthYearBn } from '../../utils/dates';
import {
  billingMonthToYearMonth,
  generateInvoicesSchema,
  type GenerateInvoicesFormValues,
} from '../../validation/invoiceSchema';

export interface InvoiceConfirmSheetProps {
  open: boolean;
  summary: InvoicePreviewSummary | null;
  excludedStudentIds: readonly string[];
  isSubmitting: boolean;
  submitError: string | null;
  onClose: () => void;
  onConfirm: (payload: GenerateInvoicesInput) => void;
}

export function InvoiceConfirmSheet({
  open,
  summary,
  excludedStudentIds,
  isSubmitting,
  submitError,
  onClose,
  onConfirm,
}: InvoiceConfirmSheetProps) {
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<GenerateInvoicesFormValues>({
    resolver: zodResolver(generateInvoicesSchema),
    defaultValues: {
      billingMonth: summary?.billingMonth ?? '2026-12-01',
      excludedStudentIds: [...excludedStudentIds],
      noteBn: '',
    },
  });

  useEffect(() => {
    if (open && summary) {
      reset({
        billingMonth: summary.billingMonth,
        excludedStudentIds: [...excludedStudentIds],
        noteBn: '',
      });
    }
  }, [open, summary, excludedStudentIds, reset]);

  if (!summary) return null;

  const monthLabelBn = formatMonthYearBn(billingMonthToYearMonth(summary.billingMonth));

  const submitForm = handleSubmit((values) => {
    onConfirm({
      billingMonth: values.billingMonth,
      excludedStudentIds: values.excludedStudentIds,
      noteBn: values.noteBn?.trim() || null,
    });
  });

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title="মাসিক ইনভয়েস তৈরি নিশ্চিত করুন"
      subtitle={`${monthLabelBn} · বিলিং তারিখ: ${toBengaliDigits(summary.billingMonth)}`}
      footer={
        <div className="grid grid-cols-2 gap-3">
          <AppButton
            variant="outline"
            fullWidth
            disabled={isSubmitting}
            onClick={onClose}
          >
            বাতিল
          </AppButton>
          <AppButton
            variant="primary"
            fullWidth
            isLoading={isSubmitting}
            disabled={summary.readyToGenerateCount === 0}
            onClick={() => void submitForm()}
          >
            নিশ্চিত ও তৈরি করুন
          </AppButton>
        </div>
      }
    >
      <form className="space-y-4" onSubmit={(e) => void submitForm(e)}>
        {submitError && (
          <div
            role="alert"
            className="p-3.5 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-xs font-medium text-[#B91C1C]"
          >
            {submitError}
          </div>
        )}

        {/* Final Preview Summary Breakdown */}
        <AppCard className="p-4 space-y-2.5 text-sm">
          <p className="text-xs font-bold text-[#687C72]">লেনদেন পূর্ববর্তী সারসংক্ষেপ</p>
          <div className="flex justify-between">
            <span className="text-[#44594F]">বিলিং মাস (প্রথম দিন)</span>
            <span className="font-semibold text-[#0F1F18] tabular-nums-bn">
              {monthLabelBn} ({summary.billingMonth})
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-[#44594F]">ইনভয়েস তৈরি হবে</span>
            <span className="font-bold text-[#0B5D3B] tabular-nums-bn">
              {toBengaliDigits(summary.readyToGenerateCount)} জন শিক্ষার্থী
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-[#44594F]">বাদ দেওয়া শিক্ষার্থী</span>
            <span className="font-semibold text-[#44594F] tabular-nums-bn">
              {toBengaliDigits(summary.excludedCount)} জন
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-[#44594F]">ইতোমধ্যে তৈরি</span>
            <span className="font-semibold text-[#44594F] tabular-nums-bn">
              {toBengaliDigits(summary.alreadyGeneratedCount)} জন
            </span>
          </div>
          <div className="h-px bg-[#E2E9E5]" />
          <div className="flex justify-between">
            <span className="text-[#44594F]">মোট মূল ফি</span>
            <span className="font-semibold tabular-nums-bn">
              {formatBDT(summary.totalGrossPaisa)}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-[#44594F]">অনুমোদিত মোট ছাড় / মওকুফ</span>
            <span className="font-semibold text-[#0B5D3B] tabular-nums-bn">
              - {formatBDT(summary.totalWaiverPaisa)}
            </span>
          </div>
          <div className="h-px bg-[#E2E9E5]" />
          <div className="flex justify-between text-base font-bold text-[#0F1F18]">
            <span>মোট তৈরিকৃত প্রাপ্য পরিমাণ</span>
            <span className="text-[#0B5D3B] tabular-nums-bn">
              {formatBDT(summary.totalNetPayablePaisa)}
            </span>
          </div>
        </AppCard>

        <AppInput
          label="ব্যাচ মন্তব্য (ঐচ্ছিক)"
          placeholder="যেমন: ডিসেম্বর ২০২৬ নিয়মিত মাসিক বেতন বিল"
          error={errors.noteBn?.message}
          {...register('noteBn')}
        />
      </form>
    </BottomSheet>
  );
}
