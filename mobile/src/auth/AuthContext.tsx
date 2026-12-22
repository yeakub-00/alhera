import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import * as Linking from 'expo-linking';
import { queryClient } from '@/lib/queryClient';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import type { UserProfile, UserRole } from '@/types/auth';

interface ProfileRow {
  id: string;
  email: string;
  full_name_bn: string;
  phone: string | null;
  role: UserRole;
  is_active: boolean;
}

const LOCAL_PROFILES: Record<UserRole, UserProfile> = {
  admin: {
    id: 'local-admin-001',
    email: 'admin@madrasa.bd',
    fullNameBn: 'মাওলানা মাহমুদুল হাসান',
    phone: '01711000001',
    role: 'admin',
    isActive: true,
  },
  accountant: {
    id: 'local-accountant-002',
    email: 'accounts@madrasa.bd',
    fullNameBn: 'মোঃ সাইফুল ইসলাম',
    phone: '01711000002',
    role: 'accountant',
    isActive: true,
  },
  viewer: {
    id: 'local-viewer-003',
    email: 'viewer@madrasa.bd',
    fullNameBn: 'হাজী আব্দুল করিম',
    phone: '01711000003',
    role: 'viewer',
    isActive: true,
  },
};

export interface AuthContextValue {
  readonly profile: UserProfile | null;
  readonly isLoading: boolean;
  readonly isRecoveryMode: boolean;
  readonly isLocalMode: boolean;
  readonly authError: string | null;
  signIn(email: string, password: string): Promise<void>;
  signInLocalRole(role: UserRole): void;
  requestPasswordReset(email: string): Promise<void>;
  updatePassword(newPassword: string): Promise<void>;
  signOut(): Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(isSupabaseConfigured);
  const [isRecoveryMode, setIsRecoveryMode] = useState<boolean>(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const fetchProfile = useCallback(async (userId: string) => {
    const { data, error } = await supabase
      .from('user_profiles')
      .select('id, email, full_name_bn, phone, role, is_active')
      .eq('id', userId)
      .single<ProfileRow>();

    if (error || !data || !data.is_active) {
      await supabase.auth.signOut();
      setProfile(null);
      setAuthError('আপনার অ্যাকাউন্ট সক্রিয় নয় অথবা প্রোফাইল পাওয়া যায়নি। অ্যাডমিনের সাথে যোগাযোগ করুন।');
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

  useEffect(() => {
    if (!isSupabaseConfigured) {
      setIsLoading(false);
      return;
    }

    let active = true;

    const init = async () => {
      try {
        const { data } = await supabase.auth.getSession();
        if (!active) return;
        if (data.session?.user) {
          await fetchProfile(data.session.user.id);
        }
      } finally {
        if (active) setIsLoading(false);
      }
    };

    void init();

    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      if (!active) return;
      if (event === 'PASSWORD_RECOVERY') {
        setIsRecoveryMode(true);
      }
      if (event === 'SIGNED_OUT' || !session?.user) {
        setProfile(null);
        queryClient.clear();
        return;
      }
      if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED' || event === 'USER_UPDATED') {
        void fetchProfile(session.user.id);
      }
    });

    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, [fetchProfile]);

  const signIn = useCallback(
    async (email: string, password: string) => {
      setAuthError(null);
      const normalized = email.trim().toLowerCase();

      if (!isSupabaseConfigured) {
        const role: UserRole = normalized.includes('account')
          ? 'accountant'
          : normalized.includes('viewer')
            ? 'viewer'
            : 'admin';
        setProfile({ ...LOCAL_PROFILES[role], email: normalized || LOCAL_PROFILES[role].email });
        return;
      }

      const { data, error } = await supabase.auth.signInWithPassword({
        email: normalized,
        password,
      });
      if (error || !data.user) {
        const msg = 'ইমেইল অথবা পাসওয়ার্ড সঠিক নয়। অনুগ্রহ করে পুনরায় যাচাই করুন।';
        setAuthError(msg);
        throw new Error(msg);
      }
      await fetchProfile(data.user.id);
    },
    [fetchProfile]
  );

  const signInLocalRole = useCallback((role: UserRole) => {
    if (isSupabaseConfigured) return;
    setAuthError(null);
    setProfile(LOCAL_PROFILES[role]);
  }, []);

  const requestPasswordReset = useCallback(async (email: string) => {
    setAuthError(null);
    if (!isSupabaseConfigured) return;
    const redirectTo = Linking.createURL('/(auth)/update-password');
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim().toLowerCase(), {
      redirectTo,
    });
    if (error) {
      throw new Error('পাসওয়ার্ড রিসেট লিংক পাঠানো যায়নি। অনুগ্রহ করে পুনরায় চেষ্টা করুন।');
    }
  }, []);

  const updatePassword = useCallback(async (newPassword: string) => {
    if (!isSupabaseConfigured) {
      setIsRecoveryMode(false);
      return;
    }
    const { error } = await supabase.auth.updateUser({ password: newPassword });
    if (error) {
      throw new Error('নতুন পাসওয়ার্ড সংরক্ষণ করা যায়নি।');
    }
    setIsRecoveryMode(false);
  }, []);

  const signOut = useCallback(async () => {
    setIsRecoveryMode(false);
    if (isSupabaseConfigured) {
      await supabase.auth.signOut();
    }
    setProfile(null);
    queryClient.clear();
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      profile,
      isLoading,
      isRecoveryMode,
      isLocalMode: !isSupabaseConfigured,
      authError,
      signIn,
      signInLocalRole,
      requestPasswordReset,
      updatePassword,
      signOut,
    }),
    [profile, isLoading, isRecoveryMode, authError, signIn, signInLocalRole, requestPasswordReset, updatePassword, signOut]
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
