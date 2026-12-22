import { z } from 'zod';

export const paymentSchema = z
  .object({
    studentId: z.string().uuid('সঠিক শিক্ষার্থী নির্বাচন করুন'),
    invoiceId: z.string().uuid('সঠিক মাসিক বিল নির্বাচন করুন'),
    amountTaka: z.number().positive('টাকার পরিমাণ শূন্যের চেয়ে বেশি হতে হবে'),
    paymentMethod: z.enum(['cash', 'bkash', 'nagad', 'rocket', 'bank']),
    transactionRef: z.string().trim().max(64).optional(),
    noteBn: z.string().trim().max(180).optional(),
  })
  .superRefine((data, ctx) => {
    if (data.paymentMethod !== 'cash' && (!data.transactionRef || data.transactionRef.length < 4)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['transactionRef'],
        message: 'ডিজিটাল পেমেন্টের জন্য ট্রানজেকশন রেফারেন্স নম্বর আবশ্যক',
      });
    }
  });

export type PaymentSchemaValues = z.infer<typeof paymentSchema>;
