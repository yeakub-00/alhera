import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { AlertCircle, ArrowLeft, CheckCircle2, KeyRound, Mail } from 'lucide-react';
import { useAuth } from '../auth/AuthContext';
import { MadrasaLogoMark } from '../components/receipts';
import { AppButton, AppCard, AppInput } from '../components/ui';
import {
  forgotPasswordSchema,
  updatePasswordSchema,
  type ForgotPasswordFormValues,
  type UpdatePasswordFormValues,
} from '../validation/authSchema';

export interface ResetPasswordScreenProps {
  mode: 'request' | 'update';
  onBackToLogin: () => void;
}

export function ResetPasswordScreen({ mode, onBackToLogin }: ResetPasswordScreenProps) {
  const { requestPasswordReset, updatePassword, isPreviewAuthMode } = useAuth();
  const [completedMessage, setCompletedMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const requestForm = useForm<ForgotPasswordFormValues>({
    resolver: zodResolver(forgotPasswordSchema),
    defaultValues: { email: '' },
  });

  const updateForm = useForm<UpdatePasswordFormValues>({
    resolver: zodResolver(updatePasswordSchema),
    defaultValues: { password: '', confirmPassword: '' },
  });

  const handleRequestSubmit = async (values: ForgotPasswordFormValues) => {
    setErrorMessage(null);
    try {
      await requestPasswordReset(values.email);
      setCompletedMessage(
        isPreviewAuthMode
          ? `${values.email} ঠিকানায় পাসওয়ার্ড রিসেট অনুরোধ প্রিভিউ মোডে যাচাই হয়েছে। Supabase সংযুক্ত হলে এই ইমেইলে রিসেট লিংক পাঠানো হবে।`
          : `আপনার ইমেইল (${values.email}) এ পাসওয়ার্ড পুনরুদ্ধারের লিংক পাঠানো হয়েছে। অনুগ্রহ করে ইনবক্স বা স্প্যাম ফোল্ডার দেখুন।`
      );
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'রিসেট লিংক পাঠাতে সমস্যা হয়েছে।'
      );
    }
  };

  const handleUpdateSubmit = async (values: UpdatePasswordFormValues) => {
    setErrorMessage(null);
    try {
      await updatePassword(values.password);
      setCompletedMessage('আপনার নতুন পাসওয়ার্ড সফলভাবে হালনাগাদ হয়েছে। এখন লগইন করতে পারবেন।');
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'পাসওয়ার্ড পরিবর্তন করতে সমস্যা হয়েছে।'
      );
    }
  };

  return (
    <div className="min-h-screen bg-[#F6F7F6] flex items-center justify-center px-4 py-10">
      <div className="w-full max-w-md space-y-4">
        <button
          type="button"
          onClick={onBackToLogin}
          className="inline-flex items-center gap-2 min-h-[44px] text-sm font-medium text-[#0B5D3B] hover:underline cursor-pointer"
        >
          <ArrowLeft className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
          <span>লগইন পৃষ্ঠায় ফিরে যান</span>
        </button>

        <AppCard className="p-6 sm:p-7 space-y-5">
          <div className="flex items-center gap-3 pb-4 border-b border-[#E3E6E4]">
            <MadrasaLogoMark size="sm" />
            <div>
              <p className="text-base font-semibold text-[#161D19]">আল-হেরা দাখিল মাদ্রাসা</p>
              <p className="text-xs text-[#666E69]">ফি ম্যানেজার</p>
            </div>
          </div>

          <div>
            <h1 className="text-xl font-semibold text-[#161D19]">
              {mode === 'request' ? 'পাসওয়ার্ড পুনরুদ্ধার' : 'নতুন পাসওয়ার্ড সেট করুন'}
            </h1>
            <p className="mt-1 text-sm text-[#666E69] leading-relaxed">
              {mode === 'request'
                ? 'আপনার নিবন্ধিত ইমেইল ঠিকানা লিখুন। পাসওয়ার্ড পরিবর্তনের লিংক পাঠানো হবে'
                : 'কমপক্ষে ৮ অক্ষরের নতুন পাসওয়ার্ড দিন'}
            </p>
          </div>

          {errorMessage && (
            <div
              role="alert"
              className="flex items-start gap-2.5 p-3.5 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-xs font-medium text-[#B91C1C]"
            >
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{errorMessage}</span>
            </div>
          )}

          {completedMessage ? (
            <div className="space-y-4">
              <div className="flex items-start gap-2.5 p-4 rounded-xl bg-[#ECFDF5] border border-[#B7E2CF] text-sm text-[#0B5D3B]">
                <CheckCircle2 className="h-5 w-5 shrink-0 mt-0.5" aria-hidden="true" />
                <p className="leading-relaxed">{completedMessage}</p>
              </div>
              <AppButton fullWidth size="lg" onClick={onBackToLogin}>
                লগইন পৃষ্ঠায় যান
              </AppButton>
            </div>
          ) : mode === 'request' ? (
            <form
              onSubmit={requestForm.handleSubmit(handleRequestSubmit)}
              className="space-y-4"
              noValidate
            >
              <AppInput
                label="নিবন্ধিত ইমেইল ঠিকানা"
                type="email"
                autoComplete="email"
                placeholder="admin@madrasa.org"
                leftAdornment={<Mail className="h-4 w-4" />}
                error={requestForm.formState.errors.email?.message}
                {...requestForm.register('email')}
              />
              <AppButton
                type="submit"
                size="lg"
                fullWidth
                isLoading={requestForm.formState.isSubmitting}
              >
                রিসেট লিংক পাঠান
              </AppButton>
            </form>
          ) : (
            <form
              onSubmit={updateForm.handleSubmit(handleUpdateSubmit)}
              className="space-y-4"
              noValidate
            >
              <AppInput
                label="নতুন পাসওয়ার্ড"
                type="password"
                autoComplete="new-password"
                placeholder="কমপক্ষে ৮ অক্ষর"
                leftAdornment={<KeyRound className="h-4 w-4" />}
                error={updateForm.formState.errors.password?.message}
                {...updateForm.register('password')}
              />
              <AppInput
                label="নতুন পাসওয়ার্ড নিশ্চিত করুন"
                type="password"
                autoComplete="new-password"
                placeholder="পাসওয়ার্ডটি পুনরায় লিখুন"
                leftAdornment={<KeyRound className="h-4 w-4" />}
                error={updateForm.formState.errors.confirmPassword?.message}
                {...updateForm.register('confirmPassword')}
              />
              <AppButton
                type="submit"
                size="lg"
                fullWidth
                isLoading={updateForm.formState.isSubmitting}
              >
                পাসওয়ার্ড হালনাগাদ করুন
              </AppButton>
            </form>
          )}
        </AppCard>
      </div>
    </div>
  );
}
