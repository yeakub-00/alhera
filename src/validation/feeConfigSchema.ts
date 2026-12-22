import { z } from 'zod';
import type { FeeAssignmentMode, WaiverType } from '../types';
import { normalizeNumericInput } from '../utils/currency';

export const FEE_MODE_LABELS: Record<FeeAssignmentMode, string> = {
  class_default: 'শ্রেণি নির্ধারিত ফি',
  custom_override: 'স্বতন্ত্র কাস্টম ফি',
  full_waiver: 'সম্পূর্ণ মওকুফ (৳ ০)',
};

export const WAIVER_TYPE_LABELS: Record<WaiverType, string> = {
  none: 'কোনো ছাড় নেই',
  partial: 'আংশিক ছাড়',
  full: 'সম্পূর্ণ মওকুফ (১০০%)',
};

const nonNegativeTakaField = z
  .string()
  .transform((raw) => {
    const cleaned = normalizeNumericInput(raw.trim());
    return cleaned === '' ? '0' : cleaned;
  })
  .refine((val) => !Number.isNaN(Number(val)) && Number(val) >= 0 && Number(val) <= 200000, {
    message: 'বৈধ টাকার পরিমাণ (০ থেকে ২,০০,০০০) লিখুন',
  });

const yearMonthField = z
  .string()
  .trim()
  .regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'সঠিক কার্যকর শুরুর মাস নির্বাচন করুন (YYYY-MM)');

export const classDefaultFeeSchema = z.object({
  classNameBn: z.string().trim().min(1, 'শ্রেণি নির্বাচন করুন'),
  defaultMonthlyFeeInput: nonNegativeTakaField,
  effectiveFromMonth: yearMonthField,
  noteBn: z.string().trim().max(180, 'মন্তব্য সর্বোচ্চ ১৮০ অক্ষরের হতে পারবে').optional().default(''),
});

export const studentFeeScheduleSchema = z
  .object({
    studentId: z.string().min(1, 'শিক্ষার্থী নির্বাচন করুন'),
    feeMode: z.enum(['class_default', 'custom_override', 'full_waiver']),
    customFeeInput: nonNegativeTakaField,
    waiverType: z.enum(['none', 'partial', 'full']),
    waiverInput: nonNegativeTakaField,
    effectiveFromMonth: yearMonthField,
    reasonBn: z
      .string()
      .trim()
      .max(200, 'কারণ বা মন্তব্য সর্বোচ্চ ২০০ অক্ষরের হতে পারবে')
      .optional()
      .default(''),
  })
  .superRefine((data, ctx) => {
    if (data.feeMode !== 'full_waiver' && data.waiverType === 'partial') {
      const waiver = Number(data.waiverInput);
      if (waiver <= 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['waiverInput'],
          message: 'আংশিক ছাড়ের পরিমাণ শূন্যের চেয়ে বেশি হতে হবে',
        });
      }
      if (data.feeMode === 'custom_override' && waiver > Number(data.customFeeInput)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['waiverInput'],
          message: 'ছাড়ের পরিমাণ নির্ধারিত কাস্টম ফি-এর চেয়ে বেশি হতে পারবে না',
        });
      }
    }
  });

export type ClassDefaultFeeFormInput = z.input<typeof classDefaultFeeSchema>;
export type ClassDefaultFeeFormValidated = z.output<typeof classDefaultFeeSchema>;
export type StudentFeeScheduleFormInput = z.input<typeof studentFeeScheduleSchema>;
export type StudentFeeScheduleFormValidated = z.output<typeof studentFeeScheduleSchema>;
