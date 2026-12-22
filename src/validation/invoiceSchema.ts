import { z } from 'zod';

export const BILLING_MONTH_FIRST_DAY_REGEX = /^\d{4}-(0[1-9]|1[0-2])-01$/;

export const billingMonthSchema = z
  .string()
  .trim()
  .regex(
    BILLING_MONTH_FIRST_DAY_REGEX,
    'বিলিং মাস অবশ্যই মাসের প্রথম দিন (YYYY-MM-01) ফরম্যাটে হতে হবে।'
  );

export const generateInvoicesSchema = z.object({
  billingMonth: billingMonthSchema,
  excludedStudentIds: z.array(z.string().min(1)).max(600),
  noteBn: z
    .string()
    .trim()
    .max(200, 'মন্তব্য সর্বোচ্চ ২০০ অক্ষরের মধ্যে রাখুন।')
    .optional()
    .or(z.literal('')),
});

export type GenerateInvoicesFormValues = z.infer<typeof generateInvoicesSchema>;

/**
 * Converts a YYYY-MM month string to the canonical first-day-of-month DATE value (YYYY-MM-01).
 */
export function toFirstDayOfMonth(yearMonth: string): string {
  const clean = yearMonth.trim().slice(0, 7);
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(clean)) {
    return '2026-12-01';
  }
  return `${clean}-01`;
}

/**
 * Extracts YYYY-MM from a canonical YYYY-MM-01 billing_month value for Bengali month formatting.
 */
export function billingMonthToYearMonth(billingMonth: string): string {
  return billingMonth.trim().slice(0, 7);
}
