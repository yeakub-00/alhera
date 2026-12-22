import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { onIdTokenChanged, type User as FirebaseUser } from 'firebase/auth';
import {
  auth,
  consumeGoogleRedirectResult,
  getFirebaseAuthErrorCode,
  signInWithGooglePopupOrRedirect,
  signOutFirebase,
} from '../lib/firebase';
import { supabase } from '../lib/supabase';
import {
  fetchCurrentUserOnServer,
  loginWithGoogleTokenOnServer,
  loginWithServer,
  logoutFromServer,
  updateOwnCredentialsOnServer,
} from '../services/authService';
import { ensureCloudStaffAuthorization } from '../services/firestoreSyncService';
import { queryClient } from '../services/queryClient';
import type { UpdateOwnCredentialsPayload, UserProfile, UserRole } from '../types';
import { clearAccessToken, getAccessToken, setAccessToken } from './tokenMemory';

interface ProfileRow {
  id: string;
  email: string | null;
  full_name_bn: string;
  phone: string | null;
  role: UserRole;
  is_active: boolean;
}

export type GoogleSignInResult = 'signed_in' | 'redirecting' | 'cancelled';

export interface AuthContextValue {
  readonly profile: UserProfile | null;
  readonly isLoading: boolean;
  readonly isRecoveryMode: boolean;
  readonly isPreviewAuthMode: boolean;
  readonly authError: string | null;
  signInWithPassword(identifier: string, password: string): Promise<void>;
  signInWithGoogle(): Promise<GoogleSignInResult>;
  updateOwnCredentials(payload: UpdateOwnCredentialsPayload): Promise<UserProfile>;
  requestPasswordReset(email: string): Promise<void>;
  updatePassword(newPassword: string): Promise<void>;
  signOut(): Promise<void>;
  clearAuthError(): void;
  exitRecoveryMode(): void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function mapAuthErrorToBengali(message: string): string {
  const lower = message.toLowerCase();
  if (lower.includes('invalid login credentials')) {
    return 'মোবাইল নম্বর/ইমেইল অথবা পাসওয়ার্ড সঠিক নয়। অনুগ্রহ করে পুনরায় যাচাই করুন।';
  }
  if (lower.includes('email not confirmed')) {
    return 'আপনার ইমেইল ঠিকানা এখনো যাচাই করা হয়নি। ইনবক্স পরীক্ষা করুন।';
  }
  if (lower.includes('rate limit') || lower.includes('too many requests')) {
    return 'অতিরিক্ত চেষ্টার কারণে সাময়িকভাবে স্থগিত করা হয়েছে। কিছুক্ষণ পর আবার চেষ্টা করুন।';
  }
  if (lower.includes('network') || lower.includes('fetch')) {
    return 'ইন্টারনেট সংযোগে সমস্যা হয়েছে। সংযোগ পরীক্ষা করে পুনরায় চেষ্টা করুন।';
  }
  return message || 'প্রবেশ প্রক্রিয়ায় ত্রুটি হয়েছে। অনুগ্রহ করে আবার চেষ্টা করুন।';
}

const MAIN_APP_ORIGIN_URL = 'https://alhera-ashen.vercel.app/';

function isPopupSoftCancel(error: unknown): boolean {
  const code = getFirebaseAuthErrorCode(error);
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return true;
  }
  const message = error instanceof Error ? error.message.toLowerCase() : '';
  return (
    message.includes('popup-closed-by-user') ||
    message.includes('cancelled-popup-request')
  );
}

function mapFirebaseGoogleErrorToBengali(error: unknown): string {
  const code = getFirebaseAuthErrorCode(error);
  const raw = error instanceof Error ? error.message : '';
  const lower = raw.toLowerCase();

  if (code === 'auth/unauthorized-domain' || lower.includes('unauthorized-domain')) {
    return `এই ডোমেইন থেকে গুগল লগইন অনুমোদিত নয়। অনুগ্রহ করে মূল ঠিকানা (${MAIN_APP_ORIGIN_URL}) থেকে অ্যাপটি খুলুন।`;
  }
  if (code === 'auth/network-request-failed' || lower.includes('network-request-failed')) {
    return 'ইন্টারনেট সংযোগে সমস্যা হয়েছে। সংযোগ পরীক্ষা করে পুনরায় চেষ্টা করুন।';
  }
  if (code === 'auth/web-storage-unsupported' || lower.includes('web-storage-unsupported')) {
    return 'আপনার ব্রাউজারে কুকিজ বা স্টোরেজ বন্ধ করা আছে। অনুগ্রহ করে Chrome বা Safari ব্যবহার করুন।';
  }
  if (code === 'auth/popup-blocked' || lower.includes('popup-blocked')) {
    return 'ব্রাউজার পপআপ ব্লক করেছে। পপআপ অনুমতি দিয়ে অথবা মূল ঠিকানা থেকে আবার চেষ্টা করুন।';
  }
  return raw || 'গুগল অ্যাকাউন্ট দিয়ে প্রবেশ করা যায়নি।';
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isRecoveryMode, setIsRecoveryMode] = useState<boolean>(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const authModeRef = useRef<'google' | 'password' | null>(null);
  const manualSignInActiveRef = useRef<boolean>(false);
  const bootstrapCompletedRef = useRef<boolean>(false);

  const loadUserProfile = useCallback(async (userId: string) => {
    if (!supabase) return;

    const { data, error } = await supabase
      .from('user_profiles')
      .select('id, email, full_name_bn, phone, role, is_active')
      .eq('id', userId)
      .single<ProfileRow>();

    if (error || !data) {
      await supabase.auth.signOut();
      setProfile(null);
      setAuthError('আপনার ব্যবহারকারী প্রোফাইল পাওয়া যায়নি। অ্যাডমিনের সাথে যোগাযোগ করুন।');
      return;
    }

    if (!data.is_active) {
      await supabase.auth.signOut();
      setProfile(null);
      setAuthError('আপনার অ্যাকাউন্টটি নিষ্ক্রিয় করা হয়েছে। অনুগ্রহ করে অ্যাডমিনের সাথে যোগাযোগ করুন।');
      return;
    }

    setAuthError(null);
    setProfile({
      id: data.id,
      email: data.email,
      fullNameBn: data.full_name_bn,
      phone: data.phone,
      role: data.role,
      isActive: data.is_active,
    });
  }, []);

  const completeGoogleAuthSession = useCallback(
    async (
      fbUser: FirebaseUser,
      options?: { forceRefresh?: boolean; throwOnUnauthorized?: boolean }
    ): Promise<boolean> => {
      const cloudAuth = await ensureCloudStaffAuthorization(fbUser);
      if (!cloudAuth.authorized) {
        await signOutFirebase().catch(() => undefined);
        clearAccessToken();
        authModeRef.current = null;
        setProfile(null);
        const msg =
          cloudAuth.reasonBn ?? 'এই গুগল অ্যাকাউন্টটি মাদ্রাসার জন্য অনুমোদিত নয়।';
        setAuthError(msg);
        if (options?.throwOnUnauthorized) {
          throw new Error(msg);
        }
        return false;
      }

      const idToken = await fbUser.getIdToken(options?.forceRefresh ?? false);
      const result = await loginWithGoogleTokenOnServer(idToken);
      // Store the real Google-signed Firebase ID token so every serverless instance can verify it
      authModeRef.current = 'google';
      bootstrapCompletedRef.current = true;
      setAccessToken(idToken);
      setIsRecoveryMode(false);
      setAuthError(null);
      setProfile(result.user);
      return true;
    },
    []
  );

  useEffect(() => {
    const client = supabase;
    if (!client) {
      let mounted = true;
      let redirectCheckDone = false;
      let latestAuthEventUser: FirebaseUser | null | undefined = undefined;
      let bootstrapInFlight = false;

      const runInitialBootstrap = async (fbUser: FirebaseUser | null) => {
        if (!mounted || bootstrapCompletedRef.current || bootstrapInFlight || manualSignInActiveRef.current) {
          return;
        }
        bootstrapInFlight = true;
        bootstrapCompletedRef.current = true;

        try {
          if (fbUser) {
            await completeGoogleAuthSession(fbUser);
            return;
          }

          // No persistent Firebase user — check stored mobile/email password session token
          const storedToken = getAccessToken();
          if (storedToken) {
            const { user, status } = await fetchCurrentUserOnServer(storedToken);
            if (!mounted) return;
            if (user) {
              authModeRef.current =
                storedToken.split('.').length === 3 && !storedToken.startsWith('mfm1.')
                  ? 'google'
                  : 'password';
              setAuthError(null);
              setProfile(user);
              return;
            }
            if (status === 401 || status === 403) {
              clearAccessToken();
            }
          }
        } catch {
          // Network or cold-start error: do not destructively clear Firebase persistence
        } finally {
          bootstrapInFlight = false;
          if (mounted) {
            setIsLoading(false);
          }
        }
      };

      const checkRedirectAndBootstrap = async () => {
        try {
          const redirectedUser = await consumeGoogleRedirectResult();
          if (!mounted) return;
          redirectCheckDone = true;

          if (redirectedUser) {
            await runInitialBootstrap(redirectedUser);
            return;
          }
        } catch (err) {
          if (!mounted) return;
          redirectCheckDone = true;
          if (!isPopupSoftCancel(err)) {
            setAuthError(mapFirebaseGoogleErrorToBengali(err));
          }
        }

        if (!mounted) return;
        if (latestAuthEventUser !== undefined) {
          await runInitialBootstrap(latestAuthEventUser);
        }
      };

      void checkRedirectAndBootstrap();

      const unsubscribe = onIdTokenChanged(auth, async (fbUser) => {
        if (!mounted) return;

        latestAuthEventUser = fbUser;

        // If user is actively completing a manual Google popup login, let signInWithGoogle handle state.
        if (manualSignInActiveRef.current) {
          return;
        }

        // Subsequent Firebase token refreshes while already signed in with Google
        if (bootstrapCompletedRef.current) {
          if (fbUser && authModeRef.current === 'google') {
            try {
              const refreshedToken = await fbUser.getIdToken();
              if (mounted) {
                setAccessToken(refreshedToken);
              }
            } catch {
              // Keep existing token; next refresh or user action will retry
            }
          }
          return;
        }

        if (!redirectCheckDone) {
          return;
        }

        await runInitialBootstrap(fbUser);
      });

      return () => {
        mounted = false;
        unsubscribe();
      };
    }

    let mounted = true;

    const bootstrapSession = async () => {
      try {
        const { data, error } = await client.auth.getSession();
        if (!mounted) return;
        if (error) {
          setAuthError('সেশন যাচাই করতে সমস্যা হয়েছে। পুনরায় লগইন করুন।');
          setProfile(null);
          return;
        }
        if (data.session?.user) {
          await loadUserProfile(data.session.user.id);
        } else {
          setProfile(null);
        }
      } finally {
        if (mounted) {
          setIsLoading(false);
        }
      }
    };

    void bootstrapSession();

    const { data: listener } = client.auth.onAuthStateChange((event, session) => {
      if (!mounted) return;

      if (event === 'PASSWORD_RECOVERY') {
        setIsRecoveryMode(true);
      }

      if (event === 'SIGNED_OUT' || !session?.user) {
        setProfile(null);
        clearAccessToken();
        queryClient.clear();
        return;
      }

      if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED' || event === 'USER_UPDATED') {
        void loadUserProfile(session.user.id);
      }
    });

    return () => {
      mounted = false;
      listener.subscription.unsubscribe();
    };
  }, [completeGoogleAuthSession, loadUserProfile]);

  const signInWithPassword = useCallback(
    async (identifier: string, password: string) => {
      setAuthError(null);

      if (!supabase) {
        try {
          const result = await loginWithServer(identifier.trim(), password);
          authModeRef.current = 'password';
          setAccessToken(result.accessToken);
          setIsRecoveryMode(false);
          setProfile(result.user);
          return;
        } catch (err) {
          clearAccessToken();
          const msg =
            err instanceof Error
              ? err.message
              : 'মোবাইল নম্বর/ইমেইল অথবা পাসওয়ার্ড সঠিক নয়।';
          setAuthError(msg);
          throw new Error(msg);
        }
      }

      const normalizedEmail = identifier.trim().toLowerCase();
      const { data, error } = await supabase.auth.signInWithPassword({
        email: normalizedEmail,
        password,
      });

      if (error || !data.user) {
        const localized = mapAuthErrorToBengali(error?.message ?? '');
        setAuthError(localized);
        throw new Error(localized);
      }

      await loadUserProfile(data.user.id);
    },
    [loadUserProfile]
  );

  const signInWithGoogle = useCallback(async (): Promise<GoogleSignInResult> => {
    setAuthError(null);
    manualSignInActiveRef.current = true;
    try {
      const outcome = await signInWithGooglePopupOrRedirect();
      if (outcome.status === 'redirecting') {
        return 'redirecting';
      }

      await completeGoogleAuthSession(outcome.user, {
        forceRefresh: true,
        throwOnUnauthorized: true,
      });
      return 'signed_in';
    } catch (err) {
      if (isPopupSoftCancel(err)) {
        // User manually closed the popup — keep it a calm cancel with no redirect or error.
        setAuthError(null);
        return 'cancelled';
      }
      const msg = mapFirebaseGoogleErrorToBengali(err);
      setAuthError(msg);
      throw new Error(msg);
    } finally {
      manualSignInActiveRef.current = false;
    }
  }, [completeGoogleAuthSession]);

  const updateOwnCredentials = useCallback(
    async (payload: UpdateOwnCredentialsPayload): Promise<UserProfile> => {
      setAuthError(null);

      if (!supabase) {
        const result = await updateOwnCredentialsOnServer(payload);
        if (result.accessToken) {
          setAccessToken(result.accessToken);
        }
        setProfile(result.user);
        return result.user;
      }

      if (!profile) {
        throw new Error('অনুমোদিত সেশন পাওয়া যায়নি।');
      }
      if (payload.newPassword) {
        const { error } = await supabase.auth.updateUser({ password: payload.newPassword });
        if (error) {
          throw new Error(mapAuthErrorToBengali(error.message));
        }
      }
      const nextProfile: UserProfile = {
        ...profile,
        fullNameBn: payload.fullNameBn?.trim() || profile.fullNameBn,
        phone: payload.phone?.trim() || profile.phone,
        email: payload.email !== undefined ? payload.email : profile.email,
      };
      setProfile(nextProfile);
      return nextProfile;
    },
    [profile]
  );

  const requestPasswordReset = useCallback(async (email: string) => {
    setAuthError(null);

    if (!supabase) {
      throw new Error(
        'পাসওয়ার্ড ভুলে গেলে প্রধান অ্যাডমিনকে জানান অথবা গুগল অ্যাকাউন্ট দিয়ে লগইন করে সেটিংস থেকে নতুন পাসওয়ার্ড সেট করুন।'
      );
    }

    const redirectTo = `${window.location.origin}/`;
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim().toLowerCase(), {
      redirectTo,
    });

    if (error) {
      const localized = mapAuthErrorToBengali(error.message);
      setAuthError(localized);
      throw new Error(localized);
    }
  }, []);

  const updatePassword = useCallback(async (newPassword: string) => {
    setAuthError(null);

    if (!supabase) {
      setIsRecoveryMode(false);
      return;
    }

    const { error } = await supabase.auth.updateUser({ password: newPassword });
    if (error) {
      const localized = mapAuthErrorToBengali(error.message);
      setAuthError(localized);
      throw new Error(localized);
    }
    setIsRecoveryMode(false);
  }, []);

  const signOut = useCallback(async () => {
    setAuthError(null);
    setIsRecoveryMode(false);
    if (supabase) {
      await supabase.auth.signOut();
    } else {
      await logoutFromServer();
    }
    await signOutFirebase().catch(() => undefined);
    authModeRef.current = null;
    clearAccessToken();
    setProfile(null);
    queryClient.clear();
  }, []);

  const clearAuthError = useCallback(() => setAuthError(null), []);
  const exitRecoveryMode = useCallback(() => setIsRecoveryMode(false), []);

  const value = useMemo<AuthContextValue>(
    () => ({
      profile,
      isLoading,
      isRecoveryMode,
      isPreviewAuthMode: false,
      authError,
      signInWithPassword,
      signInWithGoogle,
      updateOwnCredentials,
      requestPasswordReset,
      updatePassword,
      signOut,
      clearAuthError,
      exitRecoveryMode,
    }),
    [
      profile,
      isLoading,
      isRecoveryMode,
      authError,
      signInWithPassword,
      signInWithGoogle,
      updateOwnCredentials,
      requestPasswordReset,
      updatePassword,
      signOut,
      clearAuthError,
      exitRecoveryMode,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
