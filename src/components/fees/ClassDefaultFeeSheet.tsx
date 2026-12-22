import { useEffect } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { AlertCircle, History } from 'lucide-react';
import { AppButton, AppCard, AppInput, BottomSheet, CurrencyInput } from '../ui';
import type { ClassFeeOverviewItem, SetClassDefaultFeeInput } from '../../types';
import { bdtToPaisa, formatBDT, paisaToBdt } from '../../utils/currency';
import { formatMonthYearBn } from '../../utils/dates';
import {
  classDefaultFeeSchema,
  type ClassDefaultFeeFormInput,
  type ClassDefaultFeeFormValidated,
} from '../../validation/feeConfigSchema';

const EFFECTIVE_MONTH_CHOICES = [
  '2026-12',
  '2027-01',
  '2027-02',
  '2027-03',
  '2027-04',
  '2027-05',
  '2027-06',
] as const;

export interface ClassDefaultFeeSheetProps {
  classItem: ClassFeeOverviewItem | null;
  isSubmitting: boolean;
  submitError: string | null;
  onClose: () => void;
  onSubmitPayload: (payload: SetClassDefaultFeeInput) => void;
}

export function ClassDefaultFeeSheet({
  classItem,
  isSubmitting,
  submitError,
  onClose,
  onSubmitPayload,
}: ClassDefaultFeeSheetProps) {
  const {
    control,
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<ClassDefaultFeeFormInput, unknown, ClassDefaultFeeFormValidated>({
    resolver: zodResolver(classDefaultFeeSchema),
    defaultValues: {
      classNameBn: '',
      defaultMonthlyFeeInput: '0',
      effectiveFromMonth: '2027-01',
      noteBn: '',
    },
  });

  useEffect(() => {
    if (!classItem) return;
    reset({
      classNameBn: classItem.classNameBn,
      defaultMonthlyFeeInput: String(paisaToBdt(classItem.currentDefaultFeePaisa)),
      effectiveFromMonth: '2027-01',
      noteBn: '',
    });
  }, [classItem, reset]);

  if (!classItem) return null;

  const onValidSubmit = (validated: ClassDefaultFeeFormValidated) => {
    onSubmitPayload({
      classNameBn: validated.classNameBn,
      defaultMonthlyFeePaisa: bdtToPaisa(Number(validated.defaultMonthlyFeeInput)),
      effectiveFromMonth: validated.effectiveFromMonth,
      noteBn: validated.noteBn || null,
    });
  };

  return (
    <BottomSheet
      open={Boolean(classItem)}
      onClose={onClose}
      title={`${classItem.classNameBn} — ডিফল্ট মাসিক ফি`}
      subtitle={`বর্তমান হার: ${formatBDT(classItem.currentDefaultFeePaisa)} (কার্যকর: ${formatMonthYearBn(
        classItem.effectiveFromMonth
      )})`}
      footer={
        <div className="grid grid-cols-2 gap-3">
          <AppButton variant="outline" fullWidth onClick={onClose} disabled={isSubmitting}>
            বাতিল
          </AppButton>
          <AppButton
            type="submit"
            form="class-default-fee-form"
            fullWidth
            isLoading={isSubmitting}
          >
            নতুন হার সংরক্ষণ করুন
          </AppButton>
        </div>
      }
    >
      <form
        id="class-default-fee-form"
        onSubmit={handleSubmit(onValidSubmit)}
        className="space-y-4"
        noValidate
      >
        {submitError && (
          <div
            role="alert"
            className="flex items-start gap-2.5 p-3.5 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-xs font-medium text-[#B91C1C]"
          >
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{submitError}</span>
          </div>
        )}

        <Controller
          control={control}
          name="defaultMonthlyFeeInput"
          render={({ field }) => (
            <CurrencyInput
              label="নতুন ডিফল্ট মাসিক ফি (৳) *"
              placeholder="যেমন: ১০০০"
              value={field.value}
              onChange={field.onChange}
              onBlur={field.onBlur}
              error={errors.defaultMonthlyFeeInput?.message}
            />
          )}
        />

        <div className="space-y-1.5">
          <label
            htmlFor="class-effective-month"
            className="block text-sm font-medium text-[#0F1F18]"
          >
            কার্যকর শুরুর মাস *
          </label>
          <select
            id="class-effective-month"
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
          label="পরিবর্তনের কারণ / মন্তব্য (ঐচ্ছিক)"
          placeholder="যেমন: নতুন শিক্ষাবর্ষের ফি সমন্বয়"
          error={errors.noteBn?.message}
          {...register('noteBn')}
        />

        {classItem.history.length > 0 && (
          <div className="space-y-2 pt-1">
            <div className="flex items-center gap-1.5 text-xs font-bold text-[#44594F]">
              <History className="h-3.5 w-3.5 text-[#0B5D3B]" aria-hidden="true" />
              <span>এই শ্রেণির পূর্ববর্তী ফি হারের ইতিহাস</span>
            </div>
            <AppCard padded={false} className="divide-y divide-[#EDF2EF]">
              {classItem.history.map((item) => (
                <div key={item.id} className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs">
                  <div className="min-w-0">
                    <p className="font-semibold text-[#0F1F18]">
                      কার্যকর: {formatMonthYearBn(item.effectiveFromMonth)}
                    </p>
                    {item.noteBn && (
                      <p className="text-[#687C72] truncate">{item.noteBn}</p>
                    )}
                  </div>
                  <span className="font-bold text-[#0B5D3B] tabular-nums-bn shrink-0">
                    {formatBDT(item.defaultMonthlyFeePaisa)}
                  </span>
                </div>
              ))}
            </AppCard>
          </div>
        )}
      </form>
    </BottomSheet>
  );
}
