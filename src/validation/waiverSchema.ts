import { z } from 'zod';
import { normalizeNumericInput } from '../utils/currency';
import { BILLING_MONTH_FIRST_DAY_REGEX } from './invoiceSchema';

export const WAIVER_STATUS_LABELS = {
  pending: 'অনুমোদনের অপেক্ষায়',
  approved: 'অনুমোদিত',
  rejected: 'প্রত্যাখ্যাত',
} as const;

export const waiverRequestFormSchema = z
  .object({
    studentId: z.string().min(1, 'অনুগ্রহ করে একজন শিক্ষার্থী নির্বাচন করুন'),
    waiverType: z.enum(['full', 'partial']),
    waiverAmountInput: z.string().optional().or(z.literal('')),
    effectiveBillingMonth: z
      .string()
      .regex(
        BILLING_MONTH_FIRST_DAY_REGEX,
        'কার্যকর বিলিং মাস অবশ্যই মাসের প্রথম দিন (YYYY-MM-01) হতে হবে'
      ),
    reasonBn: z
      .string()
      .trim()
      .min(3, 'ছাড়ের কারণ কমপক্ষে ৩ অক্ষরে লিখুন')
      .max(240, 'ছাড়ের কারণ সর্বোচ্চ ২৪০ অক্ষরের হতে পারবে'),
    approveImmediately: z.boolean(),
  })
  .superRefine((data, ctx) => {
    if (data.waiverType === 'partial') {
      const clean = normalizeNumericInput(data.waiverAmountInput ?? '');
      const amount = Number(clean);
      if (!clean || Number.isNaN(amount) || amount <= 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['waiverAmountInput'],
          message: 'আংশিক ছাড়ের পরিমাণ শূন্যের চেয়ে বেশি হতে হবে',
        });
      }
    }
  });

export type WaiverRequestFormValues = z.infer<typeof waiverRequestFormSchema>;
