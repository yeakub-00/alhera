import { z } from 'zod';

const BENGALI_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'] as const;

export function normalizeDigitsForAuth(input: string): string {
  let out = input;
  for (let i = 0; i < BENGALI_DIGITS.length; i += 1) {
    out = out.replaceAll(BENGALI_DIGITS[i], String(i));
  }
  return out;
}

export function normalizeBdMobileNumber(raw: string): string | null {
  const ascii = normalizeDigitsForAuth(raw).trim().replace(/[\s\-().]/g, '');
  let candidate = ascii;
  if (candidate.startsWith('+8801')) {
    candidate = candidate.slice(3);
  } else if (candidate.startsWith('8801')) {
    candidate = candidate.slice(2);
  }
  return /^01[3-9]\d{8}$/.test(candidate) ? candidate : null;
}

export function isValidEmailOrBdMobile(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  if (trimmed.includes('@')) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed);
  }
  return normalizeBdMobileNumber(trimmed) !== null;
}

export const loginSchema = z.object({
  identifier: z
    .string()
    .trim()
    .min(1, 'মোবাইল নম্বর অথবা ইমেইল লিখুন')
    .refine(
      isValidEmailOrBdMobile,
      'সঠিক ১১ ডিজিটের মোবাইল নম্বর (০১৭...) অথবা ইমেইল ঠিকানা দিন'
    ),
  password: z
    .string()
    .min(6, 'পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে')
    .max(128, 'পাসওয়ার্ড সর্বোচ্চ ১২৮ অক্ষরের হতে পারবে'),
});

export const changeOwnCredentialsSchema = z
  .object({
    fullNameBn: z
      .string()
      .trim()
      .min(2, 'নাম কমপক্ষে ২ অক্ষরের হতে হবে')
      .max(100, 'নাম সর্বোচ্চ ১০০ অক্ষরের হতে পারবে'),
    phone: z
      .string()
      .trim()
      .refine(
        (val) => normalizeBdMobileNumber(val) !== null,
        'সঠিক ১১ ডিজিটের বাংলাদেশি মোবাইল নম্বর দিন (যেমন: ০১৭১১০০০০০১)'
      ),
    email: z
      .string()
      .trim()
      .refine(
        (val) => val === '' || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val),
        'সঠিক ইমেইল ঠিকানা দিন অথবা ঘরটি খালি রাখুন'
      ),
    currentPassword: z
      .string()
      .min(1, 'পরিবর্তন নিশ্চিত করতে বর্তমান পাসওয়ার্ড দিন'),
    newPassword: z
      .string()
      .refine(
        (val) => val === '' || val.length >= 6,
        'নতুন পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে'
      ),
    confirmNewPassword: z.string(),
  })
  .refine(
    (data) => !data.newPassword || data.newPassword === data.confirmNewPassword,
    {
      path: ['confirmNewPassword'],
      message: 'নতুন দুটি পাসওয়ার্ড মেলেনি',
    }
  );

export const createAccessUserSchema = z.object({
  fullNameBn: z.string().trim().max(100, 'নাম সর্বোচ্চ ১০০ অক্ষরের হতে পারবে').optional(),
  phone: z
    .string()
    .trim()
    .refine(
      (val) => normalizeBdMobileNumber(val) !== null,
      'সঠিক ১১ ডিজিটের মোবাইল নম্বর দিন (যেমন: ০১৮১২৩৪৫৬৭৮)'
    ),
  password: z
    .string()
    .min(6, 'পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে')
    .max(128, 'পাসওয়ার্ড সর্বোচ্চ ১২৮ অক্ষরের হতে পারবে'),
  role: z.enum(['admin', 'accountant', 'viewer']),
});

export const forgotPasswordSchema = z.object({
  email: z
    .string()
    .trim()
    .min(1, 'ইমেইল ঠিকানা লিখুন')
    .email('সঠিক ইমেইল ঠিকানা দিন'),
});

export const updatePasswordSchema = z
  .object({
    password: z
      .string()
      .min(8, 'নতুন পাসওয়ার্ড কমপক্ষে ৮ অক্ষরের হতে হবে')
      .max(128, 'পাসওয়ার্ড সর্বোচ্চ ১২৮ অক্ষরের হতে পারবে'),
    confirmPassword: z.string().min(1, 'পাসওয়ার্ডটি পুনরায় লিখুন'),
  })
  .refine((data) => data.password === data.confirmPassword, {
    path: ['confirmPassword'],
    message: 'দুটি পাসওয়ার্ড মেলেনি, অনুগ্রহ করে যাচাই করুন',
  });

export type LoginFormValues = z.infer<typeof loginSchema>;
export type ChangeOwnCredentialsFormValues = z.infer<typeof changeOwnCredentialsSchema>;
export type CreateAccessUserFormValues = z.infer<typeof createAccessUserSchema>;
export type ForgotPasswordFormValues = z.infer<typeof forgotPasswordSchema>;
export type UpdatePasswordFormValues = z.infer<typeof updatePasswordSchema>;
