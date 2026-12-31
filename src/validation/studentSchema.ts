import { z } from 'zod';
import type { StudentStatus } from '../types';
import { normalizeNumericInput } from '../utils/currency';

export const MADRASA_CLASSES = [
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

export const STUDENT_STATUS_LABELS: Record<StudentStatus, string> = {
  active: 'সক্রিয়',
  inactive: 'নিষ্ক্রিয়',
  transferred: 'বদলি',
};

export function normalizeBdMobileNumber(raw: string): string {
  const ascii = normalizeNumericInput(raw).replace(/[\s\-().+]/g, '');
  if (!ascii) return '';
  if (/^8801[3-9]\d{8}$/.test(ascii)) {
    return ascii.slice(2);
  }
  if (/^1[3-9]\d{8}$/.test(ascii)) {
    return `0${ascii}`;
  }
  return ascii;
}

const nonNegativeMoneyField = z
  .string()
  .optional()
  .default('0')
  .transform((raw) => {
    const cleaned = normalizeNumericInput((raw ?? '').trim());
    return cleaned === '' ? '0' : cleaned;
  })
  .refine((val) => !Number.isNaN(Number(val)) && Number(val) >= 0 && Number(val) <= 200000, {
    message: 'বৈধ টাকার পরিমাণ (০ থেকে ২,০০,০০০) লিখুন',
  });

export const studentFormSchema = z.object({
  fullNameBn: z
    .string()
    .trim()
    .min(2, 'শিক্ষার্থীর নাম কমপক্ষে ২ অক্ষরের হতে হবে')
    .max(120, 'নাম সর্বোচ্চ ১২০ অক্ষরের হতে পারবে'),
  fatherNameBn: z
    .string()
    .trim()
    .max(120, 'পিতার নাম সর্বোচ্চ ১২০ অক্ষরের হতে পারবে')
    .optional()
    .default(''),
  guardianPhone: z
    .string()
    .trim()
    .optional()
    .default('')
    .transform((raw) => normalizeBdMobileNumber(raw ?? ''))
    .refine((val) => val === '' || /^01[3-9]\d{8}$/.test(val), {
      message: 'পিতা বা মাতার সঠিক ১১ ডিজিটের মোবাইল নম্বর দিন (অথবা ফাঁকা রাখুন)',
    }),
  classNameBn: z
    .string()
    .trim()
    .min(1, 'শ্রেণি নির্বাচন করুন')
    .max(80, 'শ্রেণির নাম সর্বোচ্চ ৮০ অক্ষরের হতে পারবে')
    .default(MADRASA_CLASSES[0]),
  sectionNameBn: z
    .string()
    .trim()
    .max(60, 'শাখার নাম সর্বোচ্চ ৬০ অক্ষরের হতে পারবে')
    .optional()
    .default(''),
  admissionDate: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'সঠিক ভর্তির তারিখ নির্বাচন করুন (YYYY-MM-DD)')
    .refine((val) => !Number.isNaN(Date.parse(val)), {
      message: 'বৈধ তারিখ নির্বাচন করুন',
    })
    .optional()
    .default(() => new Date().toISOString().slice(0, 10)),
  status: z.enum(['active', 'inactive', 'transferred']).optional().default('active'),
  isResidential: z.boolean().optional().default(false),
  customMonthlyFeeInput: nonNegativeMoneyField,
  customBoardingFeeInput: nonNegativeMoneyField,
  waiverInput: nonNegativeMoneyField,
});

export const bulkStudentRowSchema = z.object({
  fullNameBn: z
    .string()
    .trim()
    .min(2, 'শিক্ষার্থীর নাম কমপক্ষে ২ অক্ষরের হতে হবে')
    .max(120, 'নাম সর্বোচ্চ ১২০ অক্ষরের হতে পারবে'),
  fatherNameBn: z
    .string()
    .trim()
    .max(120, 'পিতার নাম সর্বোচ্চ ১২০ অক্ষরের হতে পারবে')
    .optional()
    .default(''),
  guardianPhone: z
    .string()
    .trim()
    .optional()
    .default('')
    .transform((raw) => normalizeBdMobileNumber(raw ?? ''))
    .refine((val) => val === '' || /^01[3-9]\d{8}$/.test(val), {
      message: 'সঠিক ১১ ডিজিটের মোবাইল নম্বর দিন (অথবা ফাঁকা রাখুন)',
    }),
  classNameBn: z
    .string()
    .trim()
    .min(1, 'শ্রেণি নির্বাচন করুন')
    .max(80, 'শ্রেণির নাম সর্বোচ্চ ৮০ অক্ষরের হতে পারবে')
    .default(MADRASA_CLASSES[0]),
  customMonthlyFeeInput: nonNegativeMoneyField,
});

export type StudentFormInput = z.input<typeof studentFormSchema>;
export type StudentFormValidated = z.output<typeof studentFormSchema>;
