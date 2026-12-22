import { useEffect } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  AppButton,
  AppInput,
  BottomSheet,
  CurrencyInput,
  SegmentedControl,
} from '../ui';
import type { CreateWaiverRequestInput, StudentFeeConfig } from '../../types';
import { bdtToPaisa, normalizeNumericInput } from '../../utils/currency';
import { formatMonthYearBn } from '../../utils/dates';
import { billingMonthToYearMonth } from '../../validation/invoiceSchema';
import {
  waiverRequestFormSchema,
  type WaiverRequestFormValues,
} from '../../validation/waiverSchema';

const EFFECTIVE_MONTH_OPTIONS = [
  '2026-12-01',
  '2027-01-01',
  '2027-02-01',
  '2027-03-01',
  '2027-04-01',
] as const;

const WAIVER_TYPE_OPTIONS = [
  { value: 'partial', label: 'আংশিক ছাড়' },
  { value: 'full', label: 'সম্পূর্ণ মওকুফ (১০০%)' },
] as const;

export interface WaiverRequestSheetProps {
  open: boolean;
  students: readonly StudentFeeConfig[];
  isAdmin: boolean;
  isSubmitting: boolean;
  submitError: string | null;
  onClose: () => void;
  onSubmitWaiver: (payload: CreateWaiverRequestInput) => void;
}

export function WaiverRequestSheet({
  open,
  students,
  isAdmin,
  isSubmitting,
  submitError,
  onClose,
  onSubmitWaiver,
}: WaiverRequestSheetProps) {
  const activeStudents = students.filter((s) => !s.isArchived);

  const {
    control,
    register,
    handleSubmit,
    watch,
    reset,
    formState: { errors },
  } = useForm<WaiverRequestFormValues>({
    resolver: zodResolver(waiverRequestFormSchema),
    defaultValues: {
      studentId: activeStudents[0]?.id ?? '',
      waiverType: 'partial',
      waiverAmountInput: '200',
      effectiveBillingMonth: '2027-01-01',
      reasonBn: '',
      approveImmediately: isAdmin,
    },
  });

  useEffect(() => {
    if (open) {
      reset({
        studentId: activeStudents[0]?.id ?? '',
        waiverType: 'partial',
        waiverAmountInput: '200',
        effectiveBillingMonth: '2027-01-01',
        reasonBn: '',
        approveImmediately: isAdmin,
      });
    }
  }, [open, isAdmin, reset]);

  const waiverType = watch('waiverType');

  const onSubmit = handleSubmit((values) => {
    const cleanNum = Number(normalizeNumericInput(values.waiverAmountInput ?? '0'));
    onSubmitWaiver({
      studentId: values.studentId,
      waiverType: values.waiverType,
      waiverPaisa: values.waiverType === 'full' ? 0 : bdtToPaisa(cleanNum || 0),
      effectiveBillingMonth: values.effectiveBillingMonth,
      reasonBn: values.reasonBn.trim(),
      approveImmediately: isAdmin && values.approveImmediately,
    });
  });

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title="নতুন ফি ছাড় / মওকুফ আবেদন"
      subtitle="কার্যকর মাস থেকে নতুন হার প্রযোজ্য হবে"
      footer={
        <div className="grid grid-cols-2 gap-3">
          <AppButton variant="outline" fullWidth disabled={isSubmitting} onClick={onClose}>
            বাতিল
          </AppButton>
          <AppButton
            variant="primary"
            fullWidth
            isLoading={isSubmitting}
            onClick={() => void onSubmit()}
          >
            {isAdmin ? 'সংরক্ষণ করুন' : 'অনুমোদনের জন্য জমা দিন'}
          </AppButton>
        </div>
      }
    >
      <form className="space-y-4" onSubmit={(e) => void onSubmit(e)}>
        {submitError && (
          <div
            role="alert"
            className="p-3.5 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-xs font-medium text-[#B91C1C]"
          >
            {submitError}
          </div>
        )}

        {/* Student Selector */}
        <div className="space-y-1.5">
          <label htmlFor="waiver-student-select" className="block text-sm font-medium text-[#0F1F18]">
            শিক্ষার্থী নির্বাচন করুন
          </label>
          <select
            id="waiver-student-select"
            {...register('studentId')}
            className="w-full min-h-[48px] rounded-xl bg-white border border-[#CBD7D1] px-3.5 text-sm text-[#0F1F18] focus:outline-none focus:border-[#0B5D3B]"
          >
            <option value="">-- শিক্ষার্থী বাছাই করুন --</option>
            {activeStudents.map((s) => (
              <option key={s.id} value={s.id}>
                {s.studentCode} — {s.fullNameBn} ({s.classNameBn})
              </option>
            ))}
          </select>
          {errors.studentId && (
            <p role="alert" className="text-xs font-medium text-[#B91C1C]">
              {errors.studentId.message}
            </p>
          )}
        </div>

        {/* Full vs Partial Waiver */}
        <div className="space-y-1.5">
          <span className="block text-sm font-medium text-[#0F1F18]">ছাড়ের ধরন</span>
          <Controller
            control={control}
            name="waiverType"
            render={({ field }) => (
              <SegmentedControl
                ariaLabel="ছাড়ের ধরন"
                options={WAIVER_TYPE_OPTIONS}
                value={field.value}
                onChange={field.onChange}
                className="w-full"
              />
            )}
          />
        </div>

        {/* Partial Waiver Amount */}
        {waiverType === 'partial' && (
          <Controller
            control={control}
            name="waiverAmountInput"
            render={({ field }) => (
              <CurrencyInput
                label="আংশিক ছাড়ের পরিমাণ (BDT)"
                placeholder="যেমন: ২০০"
                value={field.value ?? ''}
                onChange={(e) => field.onChange(e.target.value)}
                onBlur={field.onBlur}
                error={errors.waiverAmountInput?.message}
                helperText="মূল মাসিক ফি-এর কম পরিমাণ লিখুন"
              />
            )}
          />
        )}

        {/* Effective Billing Month (YYYY-MM-01) */}
        <div className="space-y-1.5">
          <label htmlFor="waiver-effective-month" className="block text-sm font-medium text-[#0F1F18]">
            কার্যকর বিলিং মাস (প্রথম দিন)
          </label>
          <select
            id="waiver-effective-month"
            {...register('effectiveBillingMonth')}
            className="w-full min-h-[48px] rounded-xl bg-white border border-[#CBD7D1] px-3.5 text-sm text-[#0F1F18] focus:outline-none focus:border-[#0B5D3B]"
          >
            {EFFECTIVE_MONTH_OPTIONS.map((m) => (
              <option key={m} value={m}>
                {formatMonthYearBn(billingMonthToYearMonth(m))} ({m})
              </option>
            ))}
          </select>
        </div>

        {/* Mandatory Waiver Reason */}
        <AppInput
          label="ফি ছাড়ের কারণ *"
          placeholder="যেমন: এতিম কোটা / অভিভাবকের আর্থিক অস্বচ্ছলতা / মেধা বৃত্তি"
          error={errors.reasonBn?.message}
          {...register('reasonBn')}
        />

        {/* Admin-Only Immediate Approval Toggle */}
        {isAdmin && (
          <label className="flex items-start gap-2.5 p-3.5 rounded-xl bg-[#ECFDF5] border border-[#B7E2CF] text-xs text-[#0B5D3B] cursor-pointer">
            <input
              type="checkbox"
              {...register('approveImmediately')}
              className="mt-0.5 h-4 w-4 accent-[#0B5D3B]"
            />
            <span className="leading-relaxed">
              অ্যাডমিন হিসেবে এই ফি ছাড়টি এখনই সরাসরি অনুমোদন ও কার্যকর মাস থেকে শিডিউলে যুক্ত করুন।
            </span>
          </label>
        )}
      </form>
    </BottomSheet>
  );
}
