import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  AlertCircle,
  CheckCircle2,
  Cloud,
  CloudOff,
  Download,
  Eye,
  EyeOff,
  KeyRound,
  Mail,
  Phone,
  RefreshCw,
  ShieldCheck,
  Trash2,
  User,
  UserPlus,
  Users,
} from 'lucide-react';
import { useAuth } from '../auth/AuthContext';
import { useFirebaseSync } from '../auth/FirebaseSyncContext';
import { hasPermission, ROLE_SHORT_LABELS } from '../auth/permissions';
import { OfflineSyncCard } from '../components/settings/OfflineSyncCard';
import {
  AppButton,
  AppCard,
  AppInput,
  BottomSheet,
  ErrorState,
  ListRow,
  LoadingState,
  SectionHeader,
  StatusText,
} from '../components/ui';
import { signInWithGooglePopup } from '../lib/firebase';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import {
  createAccessUserOnServer,
  listAccessUsersOnServer,
  updateAccessUserOnServer,
} from '../services/authService';
import {
  createCloudStaffInvite,
  deleteCloudStaffInvite,
  listCloudStaffInvites,
  toggleCloudStaffInvite,
  type CloudStaffInvite,
} from '../services/firestoreSyncService';
import type { UserProfile, UserRole } from '../types';
import {
  changeOwnCredentialsSchema,
  createAccessUserSchema,
  normalizeBdMobileNumber,
  type ChangeOwnCredentialsFormValues,
  type CreateAccessUserFormValues,
} from '../validation/authSchema';

interface ProfileRow {
  id: string;
  email: string | null;
  full_name_bn: string;
  phone: string | null;
  role: UserRole;
  is_active: boolean;
}

export function SettingsScreen() {
  const { profile, updateOwnCredentials } = useAuth();
  const {
    firebaseUser,
    cloudAuthorized,
    isCloudAdmin,
    isSyncing,
    lastSyncedAtIso,
    syncError,
    syncNow,
    disconnectCloud,
  } = useFirebaseSync();
  const qc = useQueryClient();
  const canManageUsers = hasPermission(profile?.role, 'users:manage');

  // --- Cloud Sync & Gmail Invite state ---
  const [cloudFeedback, setCloudFeedback] = useState<{
    tone: 'success' | 'error';
    message: string;
  } | null>(null);
  const [isConnectingGoogle, setIsConnectingGoogle] = useState(false);
  const [inviteSheetOpen, setInviteSheetOpen] = useState(false);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteNameBn, setInviteNameBn] = useState('');
  const [inviteRole, setInviteRole] = useState<UserRole>('accountant');

  // --- Self-credential form state ---
  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [selfFeedback, setSelfFeedback] = useState<{
    tone: 'success' | 'error';
    message: string;
  } | null>(null);

  const selfForm = useForm<ChangeOwnCredentialsFormValues>({
    resolver: zodResolver(changeOwnCredentialsSchema),
    defaultValues: {
      fullNameBn: profile?.fullNameBn ?? '',
      phone: profile?.phone ?? '',
      email: profile?.email ?? '',
      currentPassword: '',
      newPassword: '',
      confirmNewPassword: '',
    },
  });

  useEffect(() => {
    if (!profile) return;
    selfForm.reset({
      fullNameBn: profile.fullNameBn,
      phone: profile.phone ?? '',
      email: profile.email ?? '',
      currentPassword: '',
      newPassword: '',
      confirmNewPassword: '',
    });
  }, [profile, selfForm]);

  const onSaveOwnCredentials = async (values: ChangeOwnCredentialsFormValues) => {
    setSelfFeedback(null);
    try {
      const normalizedPhone = normalizeBdMobileNumber(values.phone) ?? values.phone.trim();
      await updateOwnCredentials({
        currentPassword: values.currentPassword,
        fullNameBn: values.fullNameBn.trim(),
        phone: normalizedPhone,
        email: values.email.trim() === '' ? null : values.email.trim(),
        newPassword: values.newPassword ? values.newPassword : undefined,
      });

      selfForm.setValue('currentPassword', '');
      selfForm.setValue('newPassword', '');
      selfForm.setValue('confirmNewPassword', '');

      setSelfFeedback({
        tone: 'success',
        message:
          'আপনার লগইন তথ্য ও পাসওয়ার্ড সফলভাবে পরিবর্তন হয়েছে। এখন থেকে নতুন তথ্য দিয়েই প্রবেশ করতে পারবেন।',
      });
      void qc.invalidateQueries({ queryKey: ['admin-user-profiles'] });
    } catch (err) {
      setSelfFeedback({
        tone: 'error',
        message: err instanceof Error ? err.message : 'তথ্য সংরক্ষণ করা যায়নি।',
      });
    }
  };

  // --- Team access management state (Admin only) ---
  const [teamFeedback, setTeamFeedback] = useState<{
    tone: 'success' | 'error';
    message: string;
  } | null>(null);
  const [createSheetOpen, setCreateSheetOpen] = useState(false);
  const [showCreatePassword, setShowCreatePassword] = useState(false);

  const [editingMember, setEditingMember] = useState<UserProfile | null>(null);
  const [editName, setEditName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editRole, setEditRole] = useState<UserRole>('accountant');
  const [editNewPassword, setEditNewPassword] = useState('');
  const [showEditPassword, setShowEditPassword] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  const createUserForm = useForm<CreateAccessUserFormValues>({
    resolver: zodResolver(createAccessUserSchema),
    defaultValues: {
      fullNameBn: '',
      phone: '',
      password: '',
      role: 'accountant',
    },
  });

  const usersQuery = useQuery({
    queryKey: ['admin-user-profiles', profile?.id],
    enabled: canManageUsers && Boolean(profile),
    retry: 1,
    queryFn: async (): Promise<UserProfile[]> => {
      if (!supabase) {
        return listAccessUsersOnServer();
      }
      const { data, error } = await supabase
        .from('user_profiles')
        .select('id, email, full_name_bn, phone, role, is_active')
        .order('created_at', { ascending: true });

      if (error) {
        throw new Error('ব্যবহারকারী তালিকা লোড করতে সমস্যা হয়েছে।');
      }

      return ((data ?? []) as ProfileRow[]).map((row) => ({
        id: row.id,
        email: row.email,
        fullNameBn: row.full_name_bn,
        phone: row.phone,
        role: row.role,
        isActive: row.is_active,
      }));
    },
  });

  const createUserMutation = useMutation({
    mutationFn: async (values: CreateAccessUserFormValues) => {
      if (supabase) {
        throw new Error('Supabase মোডে নতুন ব্যবহারকারী Supabase ড্যাশবোর্ড থেকে যোগ করতে হবে।');
      }
      const normalizedPhone = normalizeBdMobileNumber(values.phone) ?? values.phone.trim();
      return createAccessUserOnServer({
        fullNameBn: values.fullNameBn?.trim() || undefined,
        phone: normalizedPhone,
        password: values.password,
        role: values.role,
      });
    },
    onSuccess: (created) => {
      setTeamFeedback({
        tone: 'success',
        message: `${created.fullNameBn} (${created.phone ?? ''})-কে সফলভাবে এক্সেস দেওয়া হয়েছে। তিনি এখন এই নম্বর ও পাসওয়ার্ড দিয়ে লগইন করতে পারবেন।`,
      });
      createUserForm.reset({ fullNameBn: '', phone: '', password: '', role: 'accountant' });
      setCreateSheetOpen(false);
      void qc.invalidateQueries({ queryKey: ['admin-user-profiles'] });
    },
    onError: (err) => {
      setTeamFeedback({
        tone: 'error',
        message: err instanceof Error ? err.message : 'নতুন এক্সেস দেওয়া যায়নি।',
      });
    },
  });

  const updateUserMutation = useMutation({
    mutationFn: async (input: {
      userId: string;
      fullNameBn?: string;
      phone?: string;
      role?: UserRole;
      isActive?: boolean;
      newPassword?: string;
    }) => {
      if (supabase) {
        const { error } = await supabase.rpc('admin_set_user_role', {
          p_target_user_id: input.userId,
          p_new_role: input.role ?? 'accountant',
          p_is_active: input.isActive ?? true,
        });
        if (error) throw new Error(error.message);
        return null;
      }
      return updateAccessUserOnServer(input.userId, {
        fullNameBn: input.fullNameBn,
        phone: input.phone,
        role: input.role,
        isActive: input.isActive,
        newPassword: input.newPassword,
      });
    },
    onSuccess: () => {
      setTeamFeedback({
        tone: 'success',
        message: 'ব্যবহারকারীর এক্সেস ও তথ্য সফলভাবে হালনাগাদ হয়েছে।',
      });
      setEditingMember(null);
      setEditNewPassword('');
      setEditError(null);
      void qc.invalidateQueries({ queryKey: ['admin-user-profiles'] });
    },
    onError: (err) => {
      const msg = err instanceof Error ? err.message : 'তথ্য হালনাগাদ করা যায়নি।';
      if (editingMember) {
        setEditError(msg);
      } else {
        setTeamFeedback({ tone: 'error', message: msg });
      }
    },
  });

  const openEditMember = (member: UserProfile) => {
    setEditingMember(member);
    setEditName(member.fullNameBn);
    setEditPhone(member.phone ?? '');
    setEditRole(member.role);
    setEditNewPassword('');
    setShowEditPassword(false);
    setEditError(null);
  };

  const handleSaveEditMember = () => {
    if (!editingMember) return;
    setEditError(null);

    const normalizedPhone = normalizeBdMobileNumber(editPhone);
    if (!normalizedPhone) {
      setEditError('সঠিক ১১ ডিজিটের মোবাইল নম্বর দিন।');
      return;
    }
    if (editName.trim().length < 2) {
      setEditError('নাম কমপক্ষে ২ অক্ষরের হতে হবে।');
      return;
    }
    if (editNewPassword && editNewPassword.length < 6) {
      setEditError('নতুন পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।');
      return;
    }

    updateUserMutation.mutate({
      userId: editingMember.id,
      fullNameBn: editName.trim(),
      phone: normalizedPhone,
      role: editRole,
      newPassword: editNewPassword || undefined,
    });
  };

  const cloudInvitesQuery = useQuery({
    queryKey: ['cloud-staff-invites', firebaseUser?.uid],
    enabled: Boolean(firebaseUser && cloudAuthorized && isCloudAdmin),
    queryFn: listCloudStaffInvites,
  });

  const createInviteMutation = useMutation({
    mutationFn: async () => {
      if (!firebaseUser) throw new Error('প্রথমে গুগল অ্যাকাউন্ট সংযুক্ত করুন।');
      return createCloudStaffInvite({
        ownerUid: firebaseUser.uid,
        email: inviteEmail,
        fullNameBn: inviteNameBn,
        role: inviteRole,
      });
    },
    onSuccess: (created: CloudStaffInvite) => {
      setCloudFeedback({
        tone: 'success',
        message: `${created.fullNameBn} (${created.email})-এর জন্য গুগল এক্সেস আমন্ত্রণ সংরক্ষিত হয়েছে।`,
      });
      setInviteEmail('');
      setInviteNameBn('');
      setInviteRole('accountant');
      setInviteSheetOpen(false);
      void qc.invalidateQueries({ queryKey: ['cloud-staff-invites'] });
    },
    onError: (err) => {
      setCloudFeedback({
        tone: 'error',
        message: err instanceof Error ? err.message : 'আমন্ত্রণ তৈরি করা যায়নি।',
      });
    },
  });

  const toggleInviteMutation = useMutation({
    mutationFn: ({ id, nextActive }: { id: string; nextActive: boolean }) =>
      toggleCloudStaffInvite(id, nextActive),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['cloud-staff-invites'] });
    },
    onError: (err) => {
      setCloudFeedback({
        tone: 'error',
        message: err instanceof Error ? err.message : 'অবস্থা পরিবর্তন করা যায়নি।',
      });
    },
  });

  const deleteInviteMutation = useMutation({
    mutationFn: (id: string) => deleteCloudStaffInvite(id),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['cloud-staff-invites'] });
    },
    onError: (err) => {
      setCloudFeedback({
        tone: 'error',
        message: err instanceof Error ? err.message : 'আমন্ত্রণ মুছে ফেলা যায়নি।',
      });
    },
  });

  const handleConnectGoogle = async () => {
    setCloudFeedback(null);
    setIsConnectingGoogle(true);
    try {
      await signInWithGooglePopup();
      setCloudFeedback({
        tone: 'success',
        message: 'গুগল অ্যাকাউন্ট সংযুক্ত হয়েছে — এখন ফায়ারবেস ক্লাউডে স্বয়ংক্রিয় ব্যাকআপ ও সিঙ্ক সক্রিয়।',
      });
    } catch (err) {
      setCloudFeedback({
        tone: 'error',
        message: err instanceof Error ? err.message : 'গুগল সংযোগ সম্পন্ন করা যায়নি।',
      });
    } finally {
      setIsConnectingGoogle(false);
    }
  };

  const handleRunSync = async (direction: 'two_way' | 'pull') => {
    setCloudFeedback(null);
    try {
      await syncNow(direction);
      setCloudFeedback({
        tone: 'success',
        message:
          direction === 'pull'
            ? 'ক্লাউড ডাটাবেস থেকে সর্বশেষ তথ্য সফলভাবে আনা হয়েছে।'
            : 'লোকাল ও ক্লাউড ডাটাবেস সফলভাবে সিঙ্ক হয়েছে।',
      });
    } catch (err) {
      setCloudFeedback({
        tone: 'error',
        message: err instanceof Error ? err.message : 'সিঙ্ক সম্পন্ন করা যায়নি।',
      });
    }
  };

  return (
    <div className="space-y-8 max-w-4xl">
      {/* Offline Syncthing Sync & 1-Click Backup (shown only in offline desktop/mobile sync mode) */}
      <OfflineSyncCard />

      {/* Section 0: Firebase Cloud Sync & Multi-Device Backup */}
      <section className="space-y-4">
        <SectionHeader
          title="ফায়ারবেস ক্লাউড ব্যাকআপ"
          subtitle="সব ডিভাইসে শিক্ষার্থী, ফি, রসিদ ও হিসাব নিরাপদে সিঙ্ক রাখুন"
        />

        <AppCard className="p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div
                className={
                  cloudAuthorized
                    ? 'h-11 w-11 rounded-xl bg-[#ECFDF5] text-[#0B5D3B] flex items-center justify-center shrink-0'
                    : 'h-11 w-11 rounded-xl bg-[#F3F7F4] text-[#687C72] flex items-center justify-center shrink-0'
                }
              >
                {cloudAuthorized ? (
                  <Cloud className="h-5 w-5" aria-hidden="true" />
                ) : (
                  <CloudOff className="h-5 w-5" aria-hidden="true" />
                )}
              </div>
              <div className="min-w-0">
                <p className="text-sm sm:text-base font-bold text-[#0F1F18] truncate">
                  {firebaseUser?.email
                    ? `সংযুক্ত গুগল অ্যাকাউন্ট: ${firebaseUser.email}`
                    : 'ক্লাউড সিঙ্ক এখনো সংযুক্ত নয়'}
                </p>
                <p className="text-xs text-[#687C72] mt-0.5 tabular-nums-bn">
                  {lastSyncedAtIso
                    ? `সর্বশেষ সিঙ্ক: ${new Date(lastSyncedAtIso).toLocaleTimeString('bn-BD', {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}`
                    : 'Google দিয়ে সংযুক্ত হলে সব তথ্য ক্লাউডে স্থায়ীভাবে সংরক্ষিত হবে'}
                </p>
              </div>
            </div>

            <StatusText
              tone={cloudAuthorized ? 'success' : 'warning'}
              label={cloudAuthorized ? 'ক্লাউড সক্রিয়' : 'অসংযুক্ত'}
            />
          </div>

          {(cloudFeedback || syncError) && (
            <div
              role="alert"
              className={
                cloudFeedback?.tone === 'success' && !syncError
                  ? 'flex items-start gap-2.5 p-3.5 rounded-xl bg-[#ECFDF5] border border-[#B7E2CF] text-xs font-medium text-[#0B5D3B]'
                  : 'flex items-start gap-2.5 p-3.5 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-xs font-medium text-[#B91C1C]'
              }
            >
              {cloudFeedback?.tone === 'success' && !syncError ? (
                <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
              ) : (
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
              )}
              <span className="leading-relaxed">{syncError ?? cloudFeedback?.message}</span>
            </div>
          )}

          {!firebaseUser || !cloudAuthorized ? (
            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <p className="text-xs text-[#44594F] max-w-xl leading-relaxed">
                অ্যাডমিন বা অনুমোদিত হিসাবরক্ষকের গুগল অ্যাকাউন্ট দিয়ে সংযুক্ত হলে সব মোবাইল ও কম্পিউটারে ডেটা একসাথে হালনাগাদ থাকবে।
              </p>
              <AppButton
                type="button"
                size="md"
                isLoading={isConnectingGoogle}
                onClick={() => void handleConnectGoogle()}
              >
                Google অ্যাকাউন্ট সংযুক্ত করুন
              </AppButton>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              <AppButton
                type="button"
                size="md"
                leftIcon={<RefreshCw className="h-4 w-4" />}
                isLoading={isSyncing}
                onClick={() => void handleRunSync('two_way')}
              >
                এখনই ক্লাউডে সিঙ্ক করুন
              </AppButton>
              <AppButton
                type="button"
                variant="outline"
                size="md"
                leftIcon={<Download className="h-4 w-4" />}
                disabled={isSyncing}
                onClick={() => void handleRunSync('pull')}
              >
                ক্লাউড থেকে আনুন
              </AppButton>
              <AppButton
                type="button"
                variant="ghost"
                size="md"
                disabled={isSyncing}
                onClick={() => void disconnectCloud()}
              >
                সংযোগ বিচ্ছিন্ন করুন
              </AppButton>
            </div>
          )}

          {/* Admin-only Cloud Staff Gmail Invites */}
          {cloudAuthorized && isCloudAdmin && (
            <div className="pt-4 border-t border-[#EDF2EF] space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-bold text-[#0F1F18]">
                    ক্লাউড স্টাফ জিমেইল অনুমোদন
                  </p>
                  <p className="text-xs text-[#687C72]">
                    অন্যান্য হিসাবরক্ষকের জিমেইল যোগ করলে তারাও নিজের ফোনে Google দিয়ে ক্লাউডে প্রবেশ করতে পারবেন
                  </p>
                </div>
                <AppButton
                  type="button"
                  variant="secondary"
                  size="md"
                  leftIcon={<Mail className="h-4 w-4" />}
                  onClick={() => {
                    setCloudFeedback(null);
                    setInviteSheetOpen(true);
                  }}
                >
                  জিমেইল আমন্ত্রণ যোগ করুন
                </AppButton>
              </div>

              {cloudInvitesQuery.data && cloudInvitesQuery.data.length > 0 && (
                <div className="divide-y divide-[#EDF2EF] rounded-xl border border-[#E2EAE4] overflow-hidden">
                  {cloudInvitesQuery.data.map((inv) => (
                    <ListRow
                      key={inv.id}
                      title={inv.fullNameBn}
                      subtitle={`${inv.email} · ${ROLE_SHORT_LABELS[inv.role]}`}
                      trailing={
                        <div className="flex items-center gap-2">
                          <StatusText
                            tone={inv.isActive ? 'success' : 'danger'}
                            label={inv.isActive ? 'সক্রিয়' : 'বন্ধ'}
                          />
                          <AppButton
                            type="button"
                            variant="ghost"
                            size="md"
                            disabled={toggleInviteMutation.isPending}
                            onClick={() =>
                              toggleInviteMutation.mutate({
                                id: inv.id,
                                nextActive: !inv.isActive,
                              })
                            }
                          >
                            {inv.isActive ? 'বন্ধ' : 'চালু'}
                          </AppButton>
                          <AppButton
                            type="button"
                            variant="ghost"
                            size="md"
                            aria-label="আমন্ত্রণ মুছুন"
                            disabled={deleteInviteMutation.isPending}
                            onClick={() => deleteInviteMutation.mutate(inv.id)}
                          >
                            <Trash2 className="h-4 w-4 text-[#B91C1C]" />
                          </AppButton>
                        </div>
                      }
                    />
                  ))}
                </div>
              )}
            </div>
          )}
        </AppCard>
      </section>

      {/* Section 1: My Account & Security (In-App Credential Change) */}
      <section className="space-y-4">
        <SectionHeader
          title="আমার লগইন ও নিরাপত্তা"
          subtitle="যেকোনো সময় নিজের নাম, মোবাইল নম্বর, ইমেইল এবং পাসওয়ার্ড এখান থেকেই পরিবর্তন করুন"
        />

        <AppCard className="p-5 sm:p-6 space-y-5 border-[#E2EAE4]">
          {profile && (
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#EDF2EF]">
              <div className="flex items-center gap-3 min-w-0">
                <div className="h-11 w-11 rounded-xl bg-[#ECFDF5] text-[#0B5D3B] flex items-center justify-center shrink-0">
                  <ShieldCheck className="h-5 w-5" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <p className="text-base font-bold text-[#0F1F18] truncate">
                    {profile.fullNameBn}
                  </p>
                  <p className="text-xs text-[#687C72] tabular-nums-bn truncate">
                    ভূমিকা: {ROLE_SHORT_LABELS[profile.role]}
                    {profile.phone ? ` · ${profile.phone}` : ''}
                  </p>
                </div>
              </div>
            </div>
          )}

          {selfFeedback && (
            <div
              role="alert"
              className={
                selfFeedback.tone === 'success'
                  ? 'flex items-start gap-2.5 p-3.5 rounded-xl bg-[#ECFDF5] border border-[#B7E2CF] text-xs font-medium text-[#0B5D3B]'
                  : 'flex items-start gap-2.5 p-3.5 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-xs font-medium text-[#B91C1C]'
              }
            >
              {selfFeedback.tone === 'success' ? (
                <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
              ) : (
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
              )}
              <span className="leading-relaxed">{selfFeedback.message}</span>
            </div>
          )}

          <form
            onSubmit={selfForm.handleSubmit(onSaveOwnCredentials)}
            className="space-y-4"
            noValidate
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <AppInput
                label="আপনার নাম"
                type="text"
                placeholder="যেমন: প্রধান শিক্ষক"
                leftAdornment={<User className="h-4 w-4" />}
                error={selfForm.formState.errors.fullNameBn?.message}
                {...selfForm.register('fullNameBn')}
              />

              <AppInput
                label="লগইন মোবাইল নম্বর"
                type="text"
                inputMode="tel"
                placeholder="০১৭XXXXXXXX"
                leftAdornment={<Phone className="h-4 w-4" />}
                className="tabular-nums-bn"
                error={selfForm.formState.errors.phone?.message}
                {...selfForm.register('phone')}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <AppInput
                label="ইমেইল ঠিকানা (ঐচ্ছিক)"
                type="email"
                placeholder="admin@example.com"
                leftAdornment={<Mail className="h-4 w-4" />}
                error={selfForm.formState.errors.email?.message}
                {...selfForm.register('email')}
              />

              <AppInput
                label="নতুন পাসওয়ার্ড (বদলাতে চাইলে লিখুন)"
                type={showNewPassword ? 'text' : 'password'}
                autoComplete="new-password"
                placeholder="কমপক্ষে ৬ অক্ষর"
                leftAdornment={<KeyRound className="h-4 w-4" />}
                rightAdornment={
                  <button
                    type="button"
                    onClick={() => setShowNewPassword((p) => !p)}
                    aria-label={showNewPassword ? 'পাসওয়ার্ড লুকান' : 'পাসওয়ার্ড দেখুন'}
                    className="min-h-[44px] min-w-[44px] -mr-2 flex items-center justify-center text-[#687C72] hover:text-[#0F1F18] cursor-pointer"
                  >
                    {showNewPassword ? (
                      <EyeOff className="h-4 w-4" />
                    ) : (
                      <Eye className="h-4 w-4" />
                    )}
                  </button>
                }
                error={selfForm.formState.errors.newPassword?.message}
                {...selfForm.register('newPassword')}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <AppInput
                label="নতুন পাসওয়ার্ড নিশ্চিত করুন"
                type={showNewPassword ? 'text' : 'password'}
                autoComplete="new-password"
                placeholder="নতুন পাসওয়ার্ড আবার লিখুন"
                leftAdornment={<KeyRound className="h-4 w-4" />}
                error={selfForm.formState.errors.confirmNewPassword?.message}
                {...selfForm.register('confirmNewPassword')}
              />

              <AppInput
                label="বর্তমান পাসওয়ার্ড (পরিবর্তন নিশ্চিত করতে আবশ্যিক)"
                type={showCurrentPassword ? 'text' : 'password'}
                autoComplete="current-password"
                placeholder="আপনার বর্তমান পাসওয়ার্ড দিন"
                leftAdornment={<KeyRound className="h-4 w-4" />}
                rightAdornment={
                  <button
                    type="button"
                    onClick={() => setShowCurrentPassword((p) => !p)}
                    aria-label={showCurrentPassword ? 'পাসওয়ার্ড লুকান' : 'পাসওয়ার্ড দেখুন'}
                    className="min-h-[44px] min-w-[44px] -mr-2 flex items-center justify-center text-[#687C72] hover:text-[#0F1F18] cursor-pointer"
                  >
                    {showCurrentPassword ? (
                      <EyeOff className="h-4 w-4" />
                    ) : (
                      <Eye className="h-4 w-4" />
                    )}
                  </button>
                }
                error={selfForm.formState.errors.currentPassword?.message}
                {...selfForm.register('currentPassword')}
              />
            </div>

            <div className="pt-1 flex justify-end">
              <AppButton
                type="submit"
                size="lg"
                isLoading={selfForm.formState.isSubmitting}
              >
                আমার তথ্য ও পাসওয়ার্ড সংরক্ষণ করুন
              </AppButton>
            </div>
          </form>
        </AppCard>
      </section>

      {/* Section 2: Grant Access to Others (Admin Only) */}
      {canManageUsers && (
        <section className="space-y-4">
          <SectionHeader
            title="অন্যকে এক্সেস দিন"
            subtitle={
              isSupabaseConfigured
                ? 'অনুমোদিত ব্যবহারকারীদের তালিকা ও এক্সেস নিয়ন্ত্রণ'
                : cloudAuthorized && isCloudAdmin
                  ? 'স্থায়ী অ্যাক্সেসের জন্য উপরের "জিমেইল আমন্ত্রণ যোগ করুন" ব্যবহার করুন; অথবা মোবাইল ও পাসওয়ার্ড সেট করুন'
                  : 'সহকর্মী বা হিসাবরক্ষককে মোবাইল নম্বর ও পাসওয়ার্ড দিয়ে এক্সেস দিন'
            }
            action={
              !isSupabaseConfigured ? (
                <AppButton
                  size="md"
                  leftIcon={<UserPlus className="h-4 w-4" />}
                  onClick={() => {
                    setTeamFeedback(null);
                    setCreateSheetOpen(true);
                  }}
                >
                  নতুন এক্সেস যোগ করুন
                </AppButton>
              ) : undefined
            }
          />

          {teamFeedback && (
            <div
              role="alert"
              className={
                teamFeedback.tone === 'success'
                  ? 'flex items-start gap-2.5 p-3.5 rounded-xl bg-[#ECFDF5] border border-[#B7E2CF] text-xs font-medium text-[#0B5D3B]'
                  : 'flex items-start gap-2.5 p-3.5 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-xs font-medium text-[#B91C1C]'
              }
            >
              {teamFeedback.tone === 'success' ? (
                <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
              ) : (
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
              )}
              <span className="leading-relaxed">{teamFeedback.message}</span>
            </div>
          )}

          {usersQuery.isPending ? (
            <LoadingState label="অনুমোদিত ব্যবহারকারী তালিকা লোড হচ্ছে..." rows={3} />
          ) : usersQuery.isError ? (
            <ErrorState
              title="ব্যবহারকারী তালিকা পাওয়া যায়নি"
              description={
                usersQuery.error instanceof Error
                  ? usersQuery.error.message
                  : 'সার্ভার বা ইন্টারনেট সংযোগে সাময়িক ত্রুটি দেখা দিয়েছে। অনুগ্রহ করে পুনরায় চেষ্টা করুন।'
              }
              onRetry={() => void usersQuery.refetch()}
            />
          ) : (
            <AppCard padded={false} className="divide-y divide-[#EDF2EF] overflow-hidden border-[#E2EAE4]">
              {usersQuery.data.map((member) => {
                const isSelf = member.id === profile?.id;
                return (
                  <ListRow
                    key={member.id}
                    leading={
                      <div className="h-10 w-10 rounded-xl bg-[#ECFDF5] text-[#0B5D3B] flex items-center justify-center shrink-0">
                        <Users className="h-4 w-4" aria-hidden="true" />
                      </div>
                    }
                    title={`${member.fullNameBn}${isSelf ? ' (আপনি)' : ''}`}
                    subtitle={`${member.phone ?? member.email ?? 'নম্বর নেই'} · ${ROLE_SHORT_LABELS[member.role]}`}
                    trailing={
                      <div className="flex flex-wrap items-center justify-end gap-2">
                        <StatusText
                          tone={member.isActive ? 'success' : 'danger'}
                          label={member.isActive ? 'সক্রিয়' : 'নিষ্ক্রিয়'}
                        />
                        {!isSupabaseConfigured && (
                          <AppButton
                            type="button"
                            variant="outline"
                            size="md"
                            onClick={() => openEditMember(member)}
                          >
                            পাসওয়ার্ড / তথ্য
                          </AppButton>
                        )}
                        {!isSelf && (
                          <AppButton
                            type="button"
                            variant={member.isActive ? 'ghost' : 'secondary'}
                            size="md"
                            disabled={updateUserMutation.isPending}
                            onClick={() => {
                              setTeamFeedback(null);
                              updateUserMutation.mutate({
                                userId: member.id,
                                isActive: !member.isActive,
                              });
                            }}
                          >
                            {member.isActive ? 'বন্ধ করুন' : 'চালু করুন'}
                          </AppButton>
                        )}
                      </div>
                    }
                  />
                );
              })}
            </AppCard>
          )}
        </section>
      )}

      {/* Create New Access User Sheet */}
      <BottomSheet
        open={createSheetOpen}
        onClose={() => setCreateSheetOpen(false)}
        title="নতুন ব্যবহারকারীকে এক্সেস দিন"
        subtitle="শুধু মোবাইল নম্বর ও পাসওয়ার্ড দিলেই নতুন অ্যাকাউন্ট তৈরি হয়ে যাবে"
        footer={
          <div className="grid grid-cols-2 gap-3">
            <AppButton
              type="button"
              variant="outline"
              fullWidth
              onClick={() => setCreateSheetOpen(false)}
              disabled={createUserMutation.isPending}
            >
              বাতিল
            </AppButton>
            <AppButton
              type="submit"
              form="create-access-user-form"
              fullWidth
              isLoading={createUserMutation.isPending}
            >
              এক্সেস তৈরি করুন
            </AppButton>
          </div>
        }
      >
        <form
          id="create-access-user-form"
          onSubmit={createUserForm.handleSubmit((vals) => createUserMutation.mutate(vals))}
          className="space-y-4"
          noValidate
        >
          <AppInput
            label="মোবাইল নম্বর (আবশ্যিক)"
            type="text"
            inputMode="tel"
            placeholder="যেমন: ০১৮১২৩৪৫৬৭৮"
            leftAdornment={<Phone className="h-4 w-4" />}
            className="tabular-nums-bn"
            error={createUserForm.formState.errors.phone?.message}
            {...createUserForm.register('phone')}
          />

          <AppInput
            label="পাসওয়ার্ড (আবশ্যিক)"
            type={showCreatePassword ? 'text' : 'password'}
            autoComplete="new-password"
            placeholder="কমপক্ষে ৬ অক্ষরের পাসওয়ার্ড দিন"
            leftAdornment={<KeyRound className="h-4 w-4" />}
            rightAdornment={
              <button
                type="button"
                onClick={() => setShowCreatePassword((p) => !p)}
                aria-label={showCreatePassword ? 'পাসওয়ার্ড লুকান' : 'পাসওয়ার্ড দেখুন'}
                className="min-h-[44px] min-w-[44px] -mr-2 flex items-center justify-center text-[#687C72] hover:text-[#0F1F18] cursor-pointer"
              >
                {showCreatePassword ? (
                  <EyeOff className="h-4 w-4" />
                ) : (
                  <Eye className="h-4 w-4" />
                )}
              </button>
            }
            error={createUserForm.formState.errors.password?.message}
            {...createUserForm.register('password')}
          />

          <AppInput
            label="নাম (ঐচ্ছিক)"
            type="text"
            placeholder="যেমন: মোঃ আব্দুল্লাহ"
            leftAdornment={<User className="h-4 w-4" />}
            error={createUserForm.formState.errors.fullNameBn?.message}
            {...createUserForm.register('fullNameBn')}
          />

          <div className="space-y-1.5">
            <label
              htmlFor="create-access-role"
              className="block text-sm font-medium text-[#0F1F18]"
            >
              এক্সেসের ধরন
            </label>
            <select
              id="create-access-role"
              className="w-full min-h-[48px] rounded-xl border border-[#CBD7D1] bg-white px-3.5 text-[15px] text-[#0F1F18] focus:outline-none focus:border-[#0B5D3B]"
              {...createUserForm.register('role')}
            >
              <option value="accountant">সাধারণ এক্সেস (ফি আদায়, শিক্ষার্থী ও রসিদ)</option>
              <option value="admin">পূর্ণ অ্যাডমিন এক্সেস (সব নিয়ন্ত্রণ)</option>
              <option value="viewer">শুধুমাত্র দেখার এক্সেস</option>
            </select>
          </div>
        </form>
      </BottomSheet>

      {/* Edit / Reset User Access Sheet */}
      <BottomSheet
        open={Boolean(editingMember)}
        onClose={() => {
          setEditingMember(null);
          setEditError(null);
        }}
        title="ব্যবহারকারীর তথ্য ও পাসওয়ার্ড পরিবর্তন"
        subtitle={editingMember ? `${editingMember.fullNameBn} (${editingMember.phone ?? ''})` : undefined}
        footer={
          <div className="grid grid-cols-2 gap-3">
            <AppButton
              type="button"
              variant="outline"
              fullWidth
              onClick={() => {
                setEditingMember(null);
                setEditError(null);
              }}
              disabled={updateUserMutation.isPending}
            >
              বাতিল
            </AppButton>
            <AppButton
              type="button"
              fullWidth
              isLoading={updateUserMutation.isPending}
              onClick={handleSaveEditMember}
            >
              সংরক্ষণ করুন
            </AppButton>
          </div>
        }
      >
        <div className="space-y-4">
          {editError && (
            <div
              role="alert"
              className="flex items-start gap-2.5 p-3.5 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-xs font-medium text-[#B91C1C]"
            >
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{editError}</span>
            </div>
          )}

          <AppInput
            label="নাম"
            type="text"
            value={editName}
            onChange={(e) => setEditName(e.target.value)}
            leftAdornment={<User className="h-4 w-4" />}
          />

          <AppInput
            label="মোবাইল নম্বর"
            type="text"
            inputMode="tel"
            value={editPhone}
            onChange={(e) => setEditPhone(e.target.value)}
            leftAdornment={<Phone className="h-4 w-4" />}
            className="tabular-nums-bn"
          />

          <div className="space-y-1.5">
            <label
              htmlFor="edit-member-role"
              className="block text-sm font-medium text-[#0F1F18]"
            >
              এক্সেসের ধরন
            </label>
            <select
              id="edit-member-role"
              value={editRole}
              onChange={(e) => setEditRole(e.target.value as UserRole)}
              className="w-full min-h-[48px] rounded-xl border border-[#CBD7D1] bg-white px-3.5 text-[15px] text-[#0F1F18] focus:outline-none focus:border-[#0B5D3B]"
            >
              <option value="accountant">সাধারণ এক্সেস (হিসাবরক্ষক)</option>
              <option value="admin">পূর্ণ অ্যাডমিন এক্সেস</option>
              <option value="viewer">শুধুমাত্র দেখার এক্সেস</option>
            </select>
          </div>

          <AppInput
            label="নতুন পাসওয়ার্ড সেট করুন (ঐচ্ছিক)"
            type={showEditPassword ? 'text' : 'password'}
            autoComplete="new-password"
            value={editNewPassword}
            onChange={(e) => setEditNewPassword(e.target.value)}
            placeholder="বদলাতে চাইলে কমপক্ষে ৬ অক্ষর লিখুন"
            leftAdornment={<KeyRound className="h-4 w-4" />}
            rightAdornment={
              <button
                type="button"
                onClick={() => setShowEditPassword((p) => !p)}
                aria-label={showEditPassword ? 'পাসওয়ার্ড লুকান' : 'পাসওয়ার্ড দেখুন'}
                className="min-h-[44px] min-w-[44px] -mr-2 flex items-center justify-center text-[#687C72] hover:text-[#0F1F18] cursor-pointer"
              >
                {showEditPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            }
          />
        </div>
      </BottomSheet>

      {/* Cloud Gmail Staff Invite BottomSheet */}
      <BottomSheet
        open={inviteSheetOpen}
        onClose={() => setInviteSheetOpen(false)}
        title="ক্লাউড স্টাফ জিমেইল আমন্ত্রণ"
        subtitle="অনুমোদিত জিমেইল ঠিকানা দিলে স্টাফ নিজস্ব ডিভাইস থেকে Google দিয়ে লগইন ও সিঙ্ক করতে পারবেন"
        footer={
          <div className="grid grid-cols-2 gap-3">
            <AppButton
              type="button"
              variant="outline"
              fullWidth
              onClick={() => setInviteSheetOpen(false)}
              disabled={createInviteMutation.isPending}
            >
              বাতিল
            </AppButton>
            <AppButton
              type="button"
              fullWidth
              isLoading={createInviteMutation.isPending}
              onClick={() => createInviteMutation.mutate()}
            >
              আমন্ত্রণ সংরক্ষণ করুন
            </AppButton>
          </div>
        }
      >
        <div className="space-y-4">
          <AppInput
            label="স্টাফের নাম (বাংলায়)"
            type="text"
            placeholder="যেমন: হিসাবরক্ষক"
            value={inviteNameBn}
            onChange={(e) => setInviteNameBn(e.target.value)}
            leftAdornment={<User className="h-4 w-4" />}
          />
          <AppInput
            label="জিমেইল / ইমেইল ঠিকানা"
            type="email"
            placeholder="staff@gmail.com"
            value={inviteEmail}
            onChange={(e) => setInviteEmail(e.target.value)}
            leftAdornment={<Mail className="h-4 w-4" />}
          />
          <div className="space-y-1.5">
            <label
              htmlFor="cloud-invite-role"
              className="block text-sm font-medium text-[#0F1F18]"
            >
              ভূমিকা
            </label>
            <select
              id="cloud-invite-role"
              value={inviteRole}
              onChange={(e) => setInviteRole(e.target.value as UserRole)}
              className="w-full min-h-[48px] rounded-xl border border-[#CBD7D1] bg-white px-3.5 text-[15px] text-[#0F1F18] focus:outline-none focus:border-[#0B5D3B]"
            >
              <option value="accountant">হিসাবরক্ষক (ফি আদায়, খরচ ও রসিদ)</option>
              <option value="admin">পূর্ণ অ্যাডমিন (সকল নিয়ন্ত্রণ)</option>
              <option value="viewer">শুধুমাত্র পর্যবেক্ষক</option>
            </select>
          </div>
        </div>
      </BottomSheet>
    </div>
  );
}
