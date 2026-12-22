import { z } from 'zod';
import { normalizeNumericInput } from '../utils/currency';

const nonNegativeAmountField = z
  .string()
  .transform((raw) => normalizeNumericInput(raw))
  .refine((val) => val !== '' && !Number.isNaN(Number(val)) && Number(val) >= 0, {
    message: 'বৈধ পরিমাণ (০ বা তার বেশি) লিখুন',
  });

export const studentFeeConfigSchema = z.object({
  fullNameBn: z.string().trim().min(2, 'শিক্ষার্থীর পূর্ণ নাম লিখুন'),
  guardianPhone: z
    .string()
    .transform((raw) => normalizeNumericInput(raw))
    .refine((val) => /^01[3-9]\d{8}$/.test(val), {
      message: 'সঠিক ১১ ডিজিটের বাংলাদেশি মোবাইল নম্বর দিন (যেমন: ০১৭XXXXXXXX)',
    }),
  classNameBn: z.string().min(1, 'শ্রেণি বা জামাত নির্বাচন করুন'),
  monthlyFeeInput: nonNegativeAmountField,
  boardingFeeInput: nonNegativeAmountField,
  waiverInput: nonNegativeAmountField,
});

export type StudentFeeConfigInput = z.input<typeof studentFeeConfigSchema>;
