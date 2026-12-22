import { z } from 'zod';
import type { StudentStatus } from '@/types/student';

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

const DIGIT_MAP: Record<string, string> = {
  '০': '0',
  '১': '1',
  '২': '2',
  '৩': '3',
  '৪': '4',
  '৫': '5',
  '৬': '6',
  '৭': '7',
  '৮': '8',
  '৯': '9',
};

export function normalizeDigits(value: string): string {
  return value.replace(/[০-৯]/g, (d) => DIGIT_MAP[d] ?? d).replace(/[^0-9]/g, '');
}

export const studentSchema = z.object({
  fullNameBn: z.string().trim().min(2, 'শিক্ষার্থীর পূর্ণ নাম লিখুন').max(120),
  fatherNameBn: z.string().trim().min(2, 'পিতার নাম লিখুন').max(120),
  guardianPhone: z
    .string()
    .trim()
    .transform((v) => normalizeDigits(v))
    .refine((v) => /^01[3-9]\d{8}$/.test(v), 'সঠিক ১১ ডিজিটের বাংলাদেশি মোবাইল নম্বর দিন'),
  classNameBn: z.string().trim().min(1, 'শ্রেণি নির্বাচন করুন').max(80),
  sectionNameBn: z.string().trim().max(60).optional().default(''),
  admissionDate: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'ভর্তির তারিখ YYYY-MM-DD ফরম্যাটে লিখুন'),
  status: z.enum(['active', 'inactive', 'transferred']),
  monthlyFeeTaka: z.number().min(0, 'মাসিক বেতন ০ বা তার বেশি হতে হবে').max(200000),
  boardingFeeTaka: z.number().min(0).max(200000).default(0),
  waiverTaka: z.number().min(0).max(200000).default(0),
  isResidential: z.boolean().default(false),
});

export type StudentSchemaValues = z.infer<typeof studentSchema>;
