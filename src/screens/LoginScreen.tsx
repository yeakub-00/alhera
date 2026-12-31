import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { AlertCircle, Eye, EyeOff, HardDrive, KeyRound, Phone, User } from 'lucide-react';
import { useAuth } from '../auth/AuthContext';
import { MadrasaLogoMark } from '../components/receipts';
import { AppButton, AppCard, AppInput } from '../components/ui';
import { loginSchema, type LoginFormValues } from '../validation/authSchema';

export interface LoginScreenProps {
  onOpenForgotPassword: () => void;
}

export function LoginScreen({ onOpenForgotPassword }: LoginScreenProps) {
  const { signInWithPassword, signInWithGoogle, isPreviewAuthMode, authError, clearAuthError } =
    useAuth();
  const [showPassword, setShowPassword] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isGoogleSubmitting, setIsGoogleSubmitting] = useState(false);
  const [isGoogleRedirecting, setIsGoogleRedirecting] = useState(false);
  const [offlineSyncEnabled, setOfflineSyncEnabled] = useState(false);
  const [needsFirstAdminSetup, setNeedsFirstAdminSetup] = useState(false);
  const [setupName, setSetupName] = useState('প্রধান অ্যাডমিন');
  const [setupPhone, setSetupPhone] = useState('');
  const [setupPassword, setSetupPassword] = useState('');
  const [isSettingUp, setIsSettingUp] = useState(false);

  useEffect(() => {
    let active = true;
    fetch('/api/auth/setup-status')
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { offlineSyncEnabled?: boolean; needsSetup?: boolean } | null) => {
        if (!active || !data) return;
        setOfflineSyncEnabled(Boolean(data.offlineSyncEnabled));
        setNeedsFirstAdminSetup(Boolean(data.needsSetup));
      })
      .catch(() => {
        // Ignore when endpoint unavailable
      });
    return () => {
      active = false;
    };
  }, []);

  const handleFirstAdminSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    clearAuthError();
    if (!setupPhone.trim() || setupPassword.length < 6) {
      setSubmitError('সঠিক ১১ ডিজিটের মোবাইল নম্বর এবং কমপক্ষে ৬ অক্ষরের পাসওয়ার্ড দিন।');
      return;
    }
    setIsSettingUp(true);
    try {
      const resp = await fetch('/api/auth/setup-first-admin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullNameBn: setupName.trim() || 'প্রধান অ্যাডমিন',
          phone: setupPhone.trim(),
          password: setupPassword,
        }),
      });
      const json = (await resp.json().catch(() => ({}))) as { error?: string };
      if (!resp.ok) {
        throw new Error(json.error || 'অ্যাডমিন অ্যাকাউন্ট তৈরি করা যায়নি।');
      }
      setNeedsFirstAdminSetup(false);
      await signInWithPassword(setupPhone.trim(), setupPassword);
    } catch (err) {
      setSubmitError(
        err instanceof Error ? err.message : 'অ্যাডমিন অ্যাকাউন্ট তৈরি করা যায়নি।'
      );
    } finally {
      setIsSettingUp(false);
    }
  };

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: {
      identifier: '',
      password: '',
    },
  });

  const onSubmit = async (values: LoginFormValues) => {
    setSubmitError(null);
    clearAuthError();
    try {
      await signInWithPassword(values.identifier, values.password);
    } catch (err) {
      setSubmitError(
        err instanceof Error ? err.message : 'লগইন সম্পন্ন করা যায়নি। পুনরায় চেষ্টা করুন।'
      );
    }
  };

  const handleGoogleLogin = async () => {
    setSubmitError(null);
    clearAuthError();
    setIsGoogleSubmitting(true);
    setIsGoogleRedirecting(false);
    let navigatingAway = false;
    try {
      const result = await signInWithGoogle();
      if (result === 'redirecting') {
        navigatingAway = true;
        setIsGoogleRedirecting(true);
      }
    } catch (err) {
      setSubmitError(
        err instanceof Error ? err.message : 'গুগল অ্যাকাউন্ট দিয়ে লগইন সম্পন্ন করা যায়নি।'
      );
    } finally {
      if (!navigatingAway) {
        setIsGoogleSubmitting(false);
        setIsGoogleRedirecting(false);
      }
    }
  };

  const activeError = submitError ?? authError;
  const busy = isSubmitting || isGoogleSubmitting;

  return (
    <div className="min-h-screen bg-[#F6F7F6] flex flex-col items-center justify-center px-4 py-8">
      <div className="w-full max-w-[400px] space-y-6">
        {/* Clean Centered Madrasa Branding */}
        <div className="flex flex-col items-center text-center space-y-3">
          <MadrasaLogoMark size="xl" />
          <div className="space-y-1">
            <h1 className="text-2xl font-semibold text-[#161D19]">
              আল-হেরা দাখিল মাদ্রাসা
            </h1>
            <p className="text-xs text-[#666E69]">
              ঘোষবাগ, জিরাবো, আশুলিয়া, ঢাকা · ফি ম্যানেজার
            </p>
          </div>
        </div>

        {/* Single Clean Login Card */}
        <AppCard className="p-6 sm:p-7 space-y-5">
          {activeError && (
            <div
              role="alert"
              className="flex items-start gap-2.5 p-3.5 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-xs font-medium text-[#B91C1C]"
            >
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span className="leading-relaxed">{activeError}</span>
            </div>
          )}

          {offlineSyncEnabled && (
            <div className="flex items-center justify-center gap-1.5 rounded-lg bg-[#ECFDF5] border border-[#A7F3D0] px-3 py-1.5 text-[11px] font-medium text-[#065F46]">
              <HardDrive className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>অফলাইন লোকাল সিঙ্ক মোড (ইন্টারনেট ছাড়াই চলবে)</span>
            </div>
          )}

          {needsFirstAdminSetup ? (
            <form onSubmit={(e) => void handleFirstAdminSetup(e)} className="space-y-4" noValidate>
              <div className="text-center space-y-1">
                <h2 className="text-sm font-semibold text-[#161D19]">
                  প্রথমবার অ্যাডমিন অ্যাকাউন্ট তৈরি করুন
                </h2>
                <p className="text-xs text-[#666E69]">
                  এই অ্যাকাউন্টটি আপনার লোকাল <code>MadrasaData</code> ফোল্ডারে সেভ থাকবে।
                </p>
              </div>
              <AppInput
                label="অ্যাডমিনের নাম"
                type="text"
                value={setupName}
                onChange={(e) => setSetupName(e.target.value)}
                placeholder="প্রধান অ্যাডমিন"
                leftAdornment={<User className="h-4 w-4" />}
              />
              <AppInput
                label="মোবাইল নম্বর"
                type="text"
                inputMode="tel"
                value={setupPhone}
                onChange={(e) => setSetupPhone(e.target.value)}
                placeholder="017XXXXXXXX"
                leftAdornment={<Phone className="h-4 w-4" />}
                className="tabular-nums-bn"
              />
              <AppInput
                label="পাসওয়ার্ড (কমপক্ষে ৬ অক্ষর)"
                type={showPassword ? 'text' : 'password'}
                value={setupPassword}
                onChange={(e) => setSetupPassword(e.target.value)}
                placeholder="নতুন পাসওয়ার্ড লিখুন"
                leftAdornment={<KeyRound className="h-4 w-4" />}
                rightAdornment={
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'পাসওয়ার্ড লুকান' : 'পাসওয়ার্ড দেখুন'}
                    className="min-h-[44px] min-w-[44px] -mr-2 flex items-center justify-center text-[#687C72] hover:text-[#0F1F18] cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                }
              />
              <AppButton type="submit" size="lg" fullWidth isLoading={isSettingUp}>
                অ্যাডমিন তৈরি করে শুরু করুন
              </AppButton>
            </form>
          ) : (
            <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
              <AppInput
                label="মোবাইল নম্বর অথবা ইমেইল"
                type="text"
                inputMode="email"
                autoComplete="username"
                placeholder="০১৭XXXXXXXX অথবা ইমেইল"
                leftAdornment={<Phone className="h-4 w-4" />}
                className="tabular-nums-bn"
                error={errors.identifier?.message}
                {...register('identifier')}
              />

              <AppInput
                label="পাসওয়ার্ড"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                placeholder="পাসওয়ার্ড লিখুন"
                leftAdornment={<KeyRound className="h-4 w-4" />}
                rightAdornment={
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'পাসওয়ার্ড লুকান' : 'পাসওয়ার্ড দেখুন'}
                    className="min-h-[44px] min-w-[44px] -mr-2 flex items-center justify-center text-[#687C72] hover:text-[#0F1F18] cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                }
                error={errors.password?.message}
                {...register('password')}
              />

              {!isPreviewAuthMode && !offlineSyncEnabled && (
                <div className="flex justify-end -mt-1">
                  <button
                    type="button"
                    onClick={onOpenForgotPassword}
                    className="text-xs font-semibold text-[#0B5D3B] hover:underline py-1 cursor-pointer"
                  >
                    পাসওয়ার্ড ভুলে গেছেন?
                  </button>
                </div>
              )}

              <AppButton
                type="submit"
                size="lg"
                fullWidth
                isLoading={isSubmitting}
                disabled={busy && !isSubmitting}
              >
                লগইন করুন
              </AppButton>

              {!offlineSyncEnabled && (
                <>
                  <div className="flex items-center gap-3 py-0.5">
                    <div className="h-px flex-1 bg-[#E3E6E4]" />
                    <span className="text-xs text-[#666E69]">অথবা</span>
                    <div className="h-px flex-1 bg-[#E3E6E4]" />
                  </div>

                  <AppButton
                    type="button"
                    variant="outline"
                    size="lg"
                    fullWidth
                    isLoading={isGoogleSubmitting}
                    disabled={busy && !isGoogleSubmitting}
                    onClick={() => void handleGoogleLogin()}
                  >
                    <span className="inline-flex items-center gap-2">
                      <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                        <path
                          fill="#4285F4"
                          d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                        />
                        <path
                          fill="#34A853"
                          d="M12 24c3.3 0 6.08-1.09 8.1-2.96l-3.88-3.05c-1.1.74-2.51 1.18-4.22 1.18-3.24 0-5.99-2.19-6.97-5.13H1.03v3.14C3.04 21.18 7.21 24 12 24Z"
                        />
                        <path
                          fill="#FBBC05"
                          d="M5.03 14.04c-.25-.74-.39-1.53-.39-2.34s.14-1.6.39-2.34V6.22H1.03C.37 7.53 0 9.01 0 11.7s.37 4.17 1.03 5.48l4-3.14Z"
                        />
                        <path
                          fill="#EA4335"
                          d="M12 4.75c1.8 0 3.41.62 4.68 1.84l3.51-3.51C18.07 1.19 15.3 0 12 0 7.21 0 3.04 2.82 1.03 6.98l4 3.14c.98-2.94 3.73-5.37 6.97-5.37Z"
                        />
                      </svg>
                      <span>
                        {isGoogleRedirecting ? 'গুগল লগইনে যাওয়া হচ্ছে...' : 'Google দিয়ে লগইন'}
                      </span>
                    </span>
                  </AppButton>
                </>
              )}
            </form>
          )}
        </AppCard>
      </div>
    </div>
  );
}
