import { useEffect, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { AlertCircle } from 'lucide-react';
import { useAuth } from '../../auth/AuthContext';
import { previewStudentFeeCalculation } from '../../services/feeConfigService';
import type {
  FeeAssignmentMode,
  ResolvedStudentFee,
  SetStudentFeeScheduleInput,
  WaiverType,
} from '../../types';
import { bdtToPaisa, formatBDT, normalizeNumericInput, paisaToBdt } from '../../utils/currency';
import { formatMonthYearBn } from '../../utils/dates';
import {
  studentFeeScheduleSchema,
  type StudentFeeScheduleFormInput,
  type StudentFeeScheduleFormValidated,
} from '../../validation/feeConfigSchema';
import {
  AppButton,
  AppCard,
  AppInput,
  BottomSheet,
  CurrencyInput,
  SegmentedControl,
} from '../ui';

const MODE_OPTIONS: readonly { value: FeeAssignmentMode; label: string }[] = [
  { value: 'class_default', label: 'শ্রেণি ফি' },
  { value: 'custom_override', label: 'কাস্টম ফি' },
  { value: 'full_waiver', label: 'সম্পূর্ণ মওকুফ (৳ ০)' },
];

const WAIVER_OPTIONS: readonly { value: WaiverType; label: string }[] = [
  { value: 'none', label: 'ছাড় নেই' },
  { value: 'partial', label: 'আংশিক ছাড়' },
];

const EFFECTIVE_MONTH_CHOICES = [
  '2026-12',
  '2027-01',
  '2027-02',
  '2027-03',
  '2027-04',
  '2027-05',
  '2027-06',
] as const;

export interface StudentFeeScheduleSheetProps {
  studentFee: ResolvedStudentFee | null;
  isSubmitting: boolean;
  submitError: string | null;
  onClose: () => void;
  onSubmitPayload: (payload: SetStudentFeeScheduleInput) => void;
}

export function StudentFeeScheduleSheet({
  studentFee,
  isSubmitting,
  submitError,
  onClose,
  onSubmitPayload,
}: StudentFeeScheduleSheetProps) {
  const { profile } = useAuth();
  const [backendPreview, setBackendPreview] = useState<{
    baseFeePaisa: number;
    waiverPaisa: number;
    netPayablePaisa: number;
  } | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);

  const {
    control,
    register,
    handleSubmit,
    watch,
    reset,
    formState: { errors },
  } = useForm<StudentFeeScheduleFormInput, unknown, StudentFeeScheduleFormValidated>({
    resolver: zodResolver(studentFeeScheduleSchema),
    defaultValues: {
      studentId: '',
      feeMode: 'class_default',
      customFeeInput: '0',
      waiverType: 'none',
      waiverInput: '0',
      effectiveFromMonth: '2027-01',
      reasonBn: '',
    },
  });

  useEffect(() => {
    if (!studentFee) return;
    reset({
      studentId: studentFee.studentId,
      feeMode: studentFee.feeMode,
      customFeeInput: String(paisaToBdt(studentFee.baseFeePaisa)),
      waiverType: studentFee.waiverType === 'full' ? 'none' : studentFee.waiverType,
      waiverInput: String(paisaToBdt(studentFee.waiverPaisa)),
      effectiveFromMonth: '2027-01',
      reasonBn: '',
    });
    setBackendPreview({
      baseFeePaisa: studentFee.baseFeePaisa,
      waiverPaisa: studentFee.waiverPaisa,
      netPayablePaisa: studentFee.netPayablePaisa,
    });
    setPreviewError(null);
  }, [studentFee, reset]);

  const feeMode = watch('feeMode');
  const customFeeInput = watch('customFeeInput');
  const waiverType = watch('waiverType');
  const waiverInput = watch('waiverInput');
  const effectiveFromMonth = watch('effectiveFromMonth');

  // Authoritative backend calculation preview (never hardcoded in UI)
  useEffect(() => {
    if (!studentFee || !profile) return;

    const timer = window.setTimeout(async () => {
      const customFeeTaka = Number(normalizeNumericInput(customFeeInput || '0')) || 0;
      const waiverTaka = Number(normalizeNumericInput(waiverInput || '0')) || 0;
      const resolvedWaiverType: WaiverType = feeMode === 'full_waiver' ? 'full' : waiverType;

      try {
        const result = await previewStudentFeeCalculation(profile, {
          studentId: studentFee.studentId,
          feeMode,
          customFeePaisa: bdtToPaisa(customFeeTaka),
          waiverType: resolvedWaiverType,
          waiverPaisa: resolvedWaiverType === 'partial' ? bdtToPaisa(waiverTaka) : 0,
          effectiveFromMonth,
          reasonBn: null,
        });
        setPreviewError(null);
        setBackendPreview({
          baseFeePaisa: result.baseFeePaisa,
          waiverPaisa: result.waiverPaisa,
          netPayablePaisa: result.netPayablePaisa,
        });
      } catch (err) {
        setPreviewError(err instanceof Error ? err.message : null);
      }
    }, 180);

    return () => window.clearTimeout(timer);
  }, [
    studentFee,
    profile,
    feeMode,
    customFeeInput,
    waiverType,
    waiverInput,
    effectiveFromMonth,
  ]);

  if (!studentFee) return null;

  const handleValid = (validated: StudentFeeScheduleFormValidated) => {
    const resolvedWaiverType: WaiverType =
      validated.feeMode === 'full_waiver' ? 'full' : validated.waiverType;

    onSubmitPayload({
      studentId: validated.studentId,
      feeMode: validated.feeMode,
      customFeePaisa: bdtToPaisa(Number(validated.customFeeInput)),
      waiverType: resolvedWaiverType,
      waiverPaisa:
        resolvedWaiverType === 'partial' ? bdtToPaisa(Number(validated.waiverInput)) : 0,
      effectiveFromMonth: validated.effectiveFromMonth,
      reasonBn: validated.reasonBn || null,
    });
  };

  return (
    <BottomSheet
      open={Boolean(studentFee)}
      onClose={onClose}
      title={`${studentFee.fullNameBn} — ফি নির্ধারণ`}
      subtitle={`${studentFee.studentCode} · ${studentFee.classNameBn} (শ্রেণি ডিফল্ট: ${formatBDT(
        studentFee.classDefaultFeePaisa
      )})`}
      footer={
        <div className="grid grid-cols-2 gap-3">
          <AppButton variant="outline" fullWidth onClick={onClose} disabled={isSubmitting}>
            বাতিল
          </AppButton>
          <AppButton
            type="submit"
            form="student-fee-schedule-form"
            fullWidth
            isLoading={isSubmitting}
            disabled={Boolean(previewError)}
          >
            ফি নির্ধারণ সংরক্ষণ করুন
          </AppButton>
        </div>
      }
    >
      <form
        id="student-fee-schedule-form"
        onSubmit={handleSubmit(handleValid)}
        className="space-y-4"
        noValidate
      >
        {(submitError || previewError) && (
          <div
            role="alert"
            className="flex items-start gap-2.5 p-3.5 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-xs font-medium text-[#B91C1C]"
          >
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{submitError ?? previewError}</span>
          </div>
        )}

        {/* Fee Mode Selection */}
        <div className="space-y-1.5">
          <span className="block text-sm font-medium text-[#0F1F18]">ফি নির্ধারণের ধরন *</span>
          <Controller
            control={control}
            name="feeMode"
            render={({ field }) => (
              <SegmentedControl
                ariaLabel="ফি নির্ধারণের ধরন"
                options={MODE_OPTIONS}
                value={field.value}
                onChange={field.onChange}
                className="w-full justify-between"
              />
            )}
          />
        </div>

        {/* Custom Fee Override Input */}
        {feeMode === 'custom_override' && (
          <Controller
            control={control}
            name="customFeeInput"
            render={({ field }) => (
              <CurrencyInput
                label="স্বতন্ত্র মাসিক ফি (শ্রেণি ফি ওভাররাইড) *"
                placeholder="যেমন: ৫০০ বা ৮০০"
                value={field.value}
                onChange={field.onChange}
                onBlur={field.onBlur}
                error={errors.customFeeInput?.message}
              />
            )}
          />
        )}

        {/* Partial Waiver Controls (Available for both Class Default and Custom Override) */}
        {feeMode !== 'full_waiver' && (
          <div className="space-y-3">
            <div className="space-y-1.5">
              <span className="block text-sm font-medium text-[#0F1F18]">বিশেষ ছাড়</span>
              <Controller
                control={control}
                name="waiverType"
                render={({ field }) => (
                  <SegmentedControl
                    ariaLabel="ছাড়ের ধরন"
                    options={WAIVER_OPTIONS}
                    value={field.value === 'full' ? 'none' : field.value}
                    onChange={field.onChange}
                  />
                )}
              />
            </div>

            {waiverType === 'partial' && (
              <Controller
                control={control}
                name="waiverInput"
                render={({ field }) => (
                  <CurrencyInput
                    label="আংশিক ছাড়ের পরিমাণ (৳) *"
                    placeholder="যেমন: ২০০ বা ৩০০"
                    value={field.value}
                    onChange={field.onChange}
                    onBlur={field.onBlur}
                    error={errors.waiverInput?.message}
                  />
                )}
              />
            )}
          </div>
        )}

        {/* Effective Starting Month */}
        <div className="space-y-1.5">
          <label
            htmlFor="student-effective-month"
            className="block text-sm font-medium text-[#0F1F18]"
          >
            কার্যকর শুরুর মাস *
          </label>
          <select
            id="student-effective-month"
            className="w-full min-h-[48px] rounded-xl bg-white border border-[#CBD7D1] px-3.5 text-[15px] text-[#0F1F18] focus:outline-none focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15"
            {...register('effectiveFromMonth')}
          >
            {EFFECTIVE_MONTH_CHOICES.map((m) => (
              <option key={m} value={m}>
                {formatMonthYearBn(m)}
              </option>
            ))}
          </select>
          {errors.effectiveFromMonth && (
            <p role="alert" className="text-xs font-medium text-[#B91C1C]">
              {errors.effectiveFromMonth.message}
            </p>
          )}
        </div>

        <AppInput
          label="কারণ / অনুমোদন নোট (ঐচ্ছিক)"
          placeholder="যেমন: এতিম কোটা বা অভিভাবকের আবেদন অনুযায়ী"
          error={errors.reasonBn?.message}
          {...register('reasonBn')}
        />

        {/* Backend-Computed Preview Summary */}
        {backendPreview && (
          <AppCard variant="subtle" className="p-4 space-y-2 text-sm">
            <p className="text-xs font-bold text-[#687C72]">
              সার্ভার হিসাবকৃত মাসিক প্রাপ্য ({formatMonthYearBn(effectiveFromMonth)} থেকে)
            </p>
            <div className="flex justify-between">
              <span className="text-[#44594F]">মূল মাসিক ফি</span>
              <span className="font-semibold tabular-nums-bn">
                {formatBDT(backendPreview.baseFeePaisa)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#44594F]">ছাড় / মওকুফ</span>
              <span className="font-semibold text-[#0B5D3B] tabular-nums-bn">
                - {formatBDT(backendPreview.waiverPaisa)}
              </span>
            </div>
            <div className="h-px bg-[#CBD7D1]/70" />
            <div className="flex justify-between text-base font-bold text-[#0F1F18]">
              <span>নিট মাসিক বেতন</span>
              <span className="text-[#0B5D3B] tabular-nums-bn">
                {formatBDT(backendPreview.netPayablePaisa)}
              </span>
            </div>
          </AppCard>
        )}
      </form>
    </BottomSheet>
  );
}
