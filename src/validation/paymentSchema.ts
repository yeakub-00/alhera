import { z } from 'zod';
import { normalizeNumericInput } from '../utils/currency';

export const PAYMENT_METHOD_LABELS = {
  cash: 'নগদ (ক্যাশ)',
  bkash: 'বিকাশ',
  nagad: 'নগদ (অ্যাপ)',
  bank: 'ব্যাংক',
  other: 'অন্যান্য',
  rocket: 'রকেট',
} as const;

export const COLLECTION_PAYMENT_METHODS = [
  { value: 'cash', label: 'নগদ' },
  { value: 'bkash', label: 'বিকাশ' },
  { value: 'nagad', label: 'নগদ (অ্যাপ)' },
  { value: 'bank', label: 'ব্যাংক' },
  { value: 'other', label: 'অন্যান্য' },
] as const;

export const REQUIRES_TRANSACTION_ID = new Set(['bkash', 'nagad', 'bank']);

export const collectFeeFormSchema = z
  .object({
    studentId: z.string().min(1, 'অনুগ্রহ করে একজন শিক্ষার্থী নির্বাচন করুন'),
    invoiceIds: z.array(z.string().min(1)).default([]),
    amountInput: z
      .string()
      .min(1, 'আদায়কৃত টাকার পরিমাণ লিখুন')
      .transform((raw) => normalizeNumericInput(raw))
      .refine((val) => val.length > 0 && !Number.isNaN(Number(val)), {
        message: 'বৈধ সংখ্যা লিখুন',
      })
      .refine((val) => Number(val) > 0, {
        message: 'টাকার পরিমাণ শূন্যের চেয়ে বেশি হতে হবে',
      })
      .refine((val) => Number(val) <= 500000, {
        message: 'এক লেনদেনে সর্বোচ্চ ৳ ৫,০০,০০০ পর্যন্ত গ্রহণযোগ্য',
      }),
    paymentMethod: z.enum(['cash', 'bkash', 'nagad', 'bank', 'other']),
    transactionRef: z
      .string()
      .trim()
      .max(64, 'ট্রানজেকশন আইডি সর্বোচ্চ ৬৪ অক্ষরের হতে পারবে')
      .optional()
      .or(z.literal('')),
    noteBn: z
      .string()
      .trim()
      .max(180, 'মন্তব্য সর্বোচ্চ ১৮০ অক্ষরের হতে পারবে')
      .optional()
      .or(z.literal('')),
    allowExcessAsCredit: z.boolean(),
  })
  .superRefine((data, ctx) => {
    if (
      REQUIRES_TRANSACTION_ID.has(data.paymentMethod) &&
      (!data.transactionRef || data.transactionRef.trim().length < 4)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['transactionRef'],
        message: 'বিকাশ, নগদ বা ব্যাংক পেমেন্টের জন্য ট্রানজেকশন আইডি আবশ্যক (কমপক্ষে ৪ অক্ষর)',
      });
    }
  });

export type CollectFeeFormInput = z.input<typeof collectFeeFormSchema>;
export type CollectFeeFormValidated = z.output<typeof collectFeeFormSchema>;

// Preserve backward-compatible alias if imported elsewhere
export const paymentFormSchema = collectFeeFormSchema;
export type PaymentFormInput = CollectFeeFormInput;
export type PaymentFormValidated = CollectFeeFormValidated;
