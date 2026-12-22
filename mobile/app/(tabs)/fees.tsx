import { useState } from 'react';
import {
  Alert,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { History, SlidersHorizontal } from 'lucide-react-native';
import { useAuth } from '@/auth/AuthContext';
import { hasPermission } from '@/auth/permissions';
import { AppButton, AppCard, AppInput, EmptyView, ErrorView, LoadingView } from '@/components/ui';
import {
  fetchClassFeeDefaults,
  fetchResolvedStudentFees,
  setClassDefaultFeeMobile,
  setStudentFeeScheduleMobile,
} from '@/services/feeConfigService';
import { colors, fonts, radius, spacing } from '@/theme';
import type { FeeAssignmentMode, ResolvedStudentFeeMobile, WaiverType } from '@/types/fees';
import { formatBDT } from '@/utils/currency';

const CURRENT_MONTH = '2026-12';

const FEE_MODE_LABEL: Record<FeeAssignmentMode, string> = {
  class_default: 'শ্রেণির ডিফল্ট ফি',
  custom_override: 'কাস্টম ফি ওভাররাইড',
  full_waiver: 'সম্পূর্ণ মওকুফ (৳ ০)',
};

export default function FeesScreen() {
  const router = useRouter();
  const qc = useQueryClient();
  const { profile } = useAuth();
  const canManageFees = hasPermission(profile?.role, 'fees:manage');

  const [section, setSection] = useState<'students' | 'classes'>('students');
  const [editingClass, setEditingClass] = useState<string | null>(null);
  const [classFeeTaka, setClassFeeTaka] = useState('800');
  const [classMonth, setClassMonth] = useState('2027-01');
  const [classNotes, setClassNotes] = useState('');

  const [editingStudent, setEditingStudent] = useState<ResolvedStudentFeeMobile | null>(null);
  const [feeMode, setFeeMode] = useState<FeeAssignmentMode>('custom_override');
  const [customFeeTaka, setCustomFeeTaka] = useState('800');
  const [waiverType, setWaiverType] = useState<WaiverType>('none');
  const [waiverTaka, setWaiverTaka] = useState('0');
  const [effectiveMonth, setEffectiveMonth] = useState('2027-01');
  const [reasonBn, setReasonBn] = useState('');

  const classQuery = useQuery({
    queryKey: ['mobile-class-fee-defaults'],
    queryFn: fetchClassFeeDefaults,
  });

  const studentFeesQuery = useQuery({
    queryKey: ['mobile-student-fees', CURRENT_MONTH],
    queryFn: () => fetchResolvedStudentFees(CURRENT_MONTH),
  });

  const classMutation = useMutation({
    mutationFn: setClassDefaultFeeMobile,
    onSuccess: async () => {
      setEditingClass(null);
      Alert.alert('সফল', 'শ্রেণির ডিফল্ট ফি সংরক্ষিত হয়েছে। পূর্ববর্তী বিল অপরিবর্তিত রয়েছে।');
      await qc.invalidateQueries({ queryKey: ['mobile-class-fee-defaults'] });
      await qc.invalidateQueries({ queryKey: ['mobile-student-fees'] });
    },
    onError: (err) => {
      Alert.alert('ত্রুটি', err instanceof Error ? err.message : 'সংরক্ষণ করা যায়নি।');
    },
  });

  const studentMutation = useMutation({
    mutationFn: setStudentFeeScheduleMobile,
    onSuccess: async () => {
      setEditingStudent(null);
      Alert.alert('সফল', 'শিক্ষার্থীর ফি হার সংরক্ষিত হয়েছে। পূর্ববর্তী বিল অপরিবর্তিত রয়েছে।');
      await qc.invalidateQueries({ queryKey: ['mobile-student-fees'] });
    },
    onError: (err) => {
      Alert.alert('ত্রুটি', err instanceof Error ? err.message : 'সংরক্ষণ করা যায়নি।');
    },
  });

  const latestByClass = Array.from(
    (classQuery.data ?? []).reduce((map, row) => {
      if (!map.has(row.class_name_bn)) {
        map.set(row.class_name_bn, row);
      }
      return map;
    }, new Map<string, (typeof classQuery.data extends Array<infer T> ? T : never)>()).values()
  );

  const openStudentEditor = (item: ResolvedStudentFeeMobile) => {
    setEditingStudent(item);
    setFeeMode(item.feeMode);
    setCustomFeeTaka(String(Math.round(item.baseFeePaisa / 100)));
    setWaiverType(item.waiverType);
    setWaiverTaka(String(Math.round(item.waiverPaisa / 100)));
    setEffectiveMonth('2027-01');
    setReasonBn('');
  };

  if (classQuery.isPending || studentFeesQuery.isPending) {
    return <LoadingView message="ব্যাকএন্ড থেকে ফি কাঠামো লোড হচ্ছে..." />;
  }

  if (classQuery.isError || studentFeesQuery.isError) {
    return (
      <ErrorView
        title="ফি কনফিগারেশন লোড করা যায়নি"
        description="ডাটাবেস সংযোগ যাচাই করে পুনরায় চেষ্টা করুন।"
        onRetry={() => {
          void classQuery.refetch();
          void studentFeesQuery.refetch();
        }}
      />
    );
  }

  return (
    <View style={styles.container}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.cardSpacing}>
          <AppButton
            label="মাসিক ফি ইনভয়েস প্রিভিউ ও তৈরি"
            onPress={() => router.push('/invoice-generation')}
          />
        </View>

        <View style={styles.segmentRow}>
          <Pressable
            onPress={() => setSection('students')}
            style={[styles.segmentBtn, section === 'students' && styles.segmentActive]}
          >
            <Text style={[styles.segmentText, section === 'students' && styles.segmentTextActive]}>
              শিক্ষার্থীভিত্তিক ফি ও ছাড়
            </Text>
          </Pressable>
          <Pressable
            onPress={() => setSection('classes')}
            style={[styles.segmentBtn, section === 'classes' && styles.segmentActive]}
          >
            <Text style={[styles.segmentText, section === 'classes' && styles.segmentTextActive]}>
              শ্রেণির ডিফল্ট ফি
            </Text>
          </Pressable>
        </View>

        {section === 'classes' ? (
          latestByClass.length === 0 ? (
            <EmptyView
              title="শ্রেণির ডিফল্ট ফি পাওয়া যায়নি"
              description="সুপাবেজে 004_fee_configuration.sql মাইগ্রেশন চালানোর পর শ্রেণিভিত্তিক হার প্রদর্শিত হবে।"
            />
          ) : (
            latestByClass.map((cls) => (
              <AppCard key={cls.id} style={styles.cardSpacing}>
                <View style={styles.rowBetween}>
                  <View style={styles.flexOne}>
                    <Text style={styles.titleText}>{cls.class_name_bn}</Text>
                    <Text style={styles.subText}>কার্যকর মাস: {cls.effective_from_month}</Text>
                  </View>
                  <View style={styles.rightCol}>
                    <Text style={styles.amountText}>
                      {formatBDT(cls.default_monthly_fee_paisa)}
                    </Text>
                    {canManageFees && (
                      <AppButton
                        label="পরিবর্তন"
                        variant="outline"
                        onPress={() => {
                          setEditingClass(cls.class_name_bn);
                          setClassFeeTaka(String(Math.round(cls.default_monthly_fee_paisa / 100)));
                          setClassMonth('2027-01');
                          setClassNotes('');
                        }}
                      />
                    )}
                  </View>
                </View>
              </AppCard>
            ))
          )
        ) : (studentFeesQuery.data ?? []).length === 0 ? (
          <EmptyView
            title="কোনো শিক্ষার্থী পাওয়া যায়নি"
            description="প্রথমে শিক্ষার্থী নিবন্ধন করুন অথবা সুপাবেজ সংযোগ যুক্ত করুন।"
          />
        ) : (
          (studentFeesQuery.data ?? []).map((item) => (
            <AppCard key={item.studentId} style={styles.cardSpacing}>
              <View style={styles.rowBetween}>
                <View style={styles.flexOne}>
                  <Text style={styles.titleText}>{item.fullNameBn}</Text>
                  <Text style={styles.subText}>
                    {item.studentCode} · {item.classNameBn}
                  </Text>
                  <Text style={styles.modeText}>
                    {FEE_MODE_LABEL[item.feeMode]} · কার্যকর {item.effectiveFromMonth}
                  </Text>
                </View>
                <Text style={styles.amountText}>{formatBDT(item.netPayablePaisa)}</Text>
              </View>

              <View style={styles.actionRow}>
                <Pressable
                  onPress={() =>
                    router.push({
                      pathname: '/student-fee-history/[studentId]',
                      params: { studentId: item.studentId },
                    })
                  }
                  style={styles.actionBtn}
                >
                  <History size={16} color={colors.primary} />
                  <Text style={styles.actionBtnText}>ফি ইতিহাস</Text>
                </Pressable>

                {canManageFees && (
                  <Pressable
                    onPress={() => openStudentEditor(item)}
                    style={[styles.actionBtn, styles.actionBtnPrimary]}
                  >
                    <SlidersHorizontal size={16} color="#FFFFFF" />
                    <Text style={[styles.actionBtnText, styles.actionBtnPrimaryText]}>
                      ফি নির্ধারণ
                    </Text>
                  </Pressable>
                )}
              </View>
            </AppCard>
          ))
        )}
      </ScrollView>

      {/* Class Default Fee Modal */}
      <Modal visible={Boolean(editingClass)} animationType="slide" transparent>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalSheet}>
            <Text style={styles.modalTitle}>শ্রেণির ডিফল্ট ফি নির্ধারণ ({editingClass})</Text>
            <AppInput
              label="মাসিক ডিফল্ট ফি (টাকা)"
              keyboardType="numeric"
              value={classFeeTaka}
              onChangeText={setClassFeeTaka}
            />
            <AppInput
              label="কার্যকর মাস (YYYY-MM)"
              value={classMonth}
              onChangeText={setClassMonth}
              placeholder="2027-01"
            />
            <AppInput
              label="মন্তব্য (ঐচ্ছিক)"
              value={classNotes}
              onChangeText={setClassNotes}
            />
            <View style={styles.modalActions}>
              <AppButton label="বাতিল" variant="outline" onPress={() => setEditingClass(null)} />
              <AppButton
                label="সংরক্ষণ"
                loading={classMutation.isPending}
                onPress={() => {
                  if (!editingClass) return;
                  const taka = Math.max(0, Number(classFeeTaka) || 0);
                  classMutation.mutate({
                    classNameBn: editingClass,
                    defaultMonthlyFeePaisa: Math.round(taka * 100),
                    effectiveFromMonth: classMonth.trim(),
                    notesBn: classNotes.trim(),
                  });
                }}
              />
            </View>
          </View>
        </View>
      </Modal>

      {/* Student Fee Schedule Modal */}
      <Modal visible={Boolean(editingStudent)} animationType="slide" transparent>
        <View style={styles.modalBackdrop}>
          <ScrollView contentContainerStyle={styles.modalScrollWrap}>
            <View style={styles.modalSheet}>
              <Text style={styles.modalTitle}>
                শিক্ষার্থীর ফি ও ছাড় ({editingStudent?.fullNameBn})
              </Text>

              <View style={styles.modeGrid}>
                {(['class_default', 'custom_override', 'full_waiver'] as FeeAssignmentMode[]).map(
                  (mode) => (
                    <Pressable
                      key={mode}
                      onPress={() => {
                        setFeeMode(mode);
                        if (mode === 'full_waiver') {
                          setWaiverType('full');
                          setWaiverTaka('0');
                        } else if (waiverType === 'full') {
                          setWaiverType('none');
                        }
                      }}
                      style={[styles.modeOption, feeMode === mode && styles.modeOptionActive]}
                    >
                      <Text
                        style={[
                          styles.modeOptionText,
                          feeMode === mode && styles.modeOptionTextActive,
                        ]}
                      >
                        {FEE_MODE_LABEL[mode]}
                      </Text>
                    </Pressable>
                  )
                )}
              </View>

              {feeMode === 'custom_override' && (
                <AppInput
                  label="কাস্টম মাসিক ফি (টাকা)"
                  keyboardType="numeric"
                  value={customFeeTaka}
                  onChangeText={setCustomFeeTaka}
                />
              )}

              {feeMode !== 'full_waiver' && (
                <>
                  <View style={styles.segmentRow}>
                    <Pressable
                      onPress={() => {
                        setWaiverType('none');
                        setWaiverTaka('0');
                      }}
                      style={[styles.segmentBtn, waiverType === 'none' && styles.segmentActive]}
                    >
                      <Text
                        style={[
                          styles.segmentText,
                          waiverType === 'none' && styles.segmentTextActive,
                        ]}
                      >
                        ছাড় নেই
                      </Text>
                    </Pressable>
                    <Pressable
                      onPress={() => setWaiverType('partial')}
                      style={[styles.segmentBtn, waiverType === 'partial' && styles.segmentActive]}
                    >
                      <Text
                        style={[
                          styles.segmentText,
                          waiverType === 'partial' && styles.segmentTextActive,
                        ]}
                      >
                        আংশিক ছাড়
                      </Text>
                    </Pressable>
                  </View>

                  {waiverType === 'partial' && (
                    <AppInput
                      label="আংশিক ছাড়ের পরিমাণ (টাকা)"
                      keyboardType="numeric"
                      value={waiverTaka}
                      onChangeText={setWaiverTaka}
                    />
                  )}
                </>
              )}

              <AppInput
                label="কার্যকর শুরুর মাস (YYYY-MM)"
                value={effectiveMonth}
                onChangeText={setEffectiveMonth}
                placeholder="2027-01"
              />
              <AppInput
                label="কারণ / মন্তব্য"
                value={reasonBn}
                onChangeText={setReasonBn}
                placeholder="যেমন: এতিম কোটা বা মুহতামিমের অনুমোদন"
              />

              <View style={styles.modalActions}>
                <AppButton
                  label="বাতিল"
                  variant="outline"
                  onPress={() => setEditingStudent(null)}
                />
                <AppButton
                  label="সংরক্ষণ"
                  loading={studentMutation.isPending}
                  onPress={() => {
                    if (!editingStudent) return;
                    studentMutation.mutate({
                      studentId: editingStudent.studentId,
                      feeMode,
                      customFeePaisa: Math.round((Number(customFeeTaka) || 0) * 100),
                      waiverType: feeMode === 'full_waiver' ? 'full' : waiverType,
                      waiverPaisa:
                        waiverType === 'partial' ? Math.round((Number(waiverTaka) || 0) * 100) : 0,
                      effectiveFromMonth: effectiveMonth.trim(),
                      reasonBn: reasonBn.trim(),
                    });
                  }}
                />
              </View>
            </View>
          </ScrollView>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.base, paddingBottom: spacing.xxl },
  cardSpacing: { marginBottom: spacing.md },
  flexOne: { flex: 1, paddingRight: spacing.sm },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  rightCol: { alignItems: 'flex-end', gap: spacing.xs },
  titleText: { fontFamily: fonts.bold, fontSize: 15, color: colors.textPrimary },
  subText: { fontFamily: fonts.regular, fontSize: 12, color: colors.textSecondary, marginTop: 2 },
  modeText: { fontFamily: fonts.medium, fontSize: 12, color: colors.primary, marginTop: 4 },
  amountText: { fontFamily: fonts.bold, fontSize: 16, color: colors.primary },
  segmentRow: {
    flexDirection: 'row',
    backgroundColor: '#E9EFEA',
    borderRadius: radius.md,
    padding: 4,
    marginBottom: spacing.md,
    gap: 4,
  },
  segmentBtn: {
    flex: 1,
    minHeight: 44,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.sm,
  },
  segmentActive: { backgroundColor: colors.surface },
  segmentText: { fontFamily: fonts.semiBold, fontSize: 12, color: colors.textSecondary },
  segmentTextActive: { color: colors.primary },
  actionRow: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.md },
  actionBtn: {
    flex: 1,
    minHeight: 44,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  actionBtnPrimary: { backgroundColor: colors.primary, borderColor: colors.primary },
  actionBtnText: { fontFamily: fonts.semiBold, fontSize: 13, color: colors.primary },
  actionBtnPrimaryText: { color: '#FFFFFF' },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 31, 24, 0.45)',
    justifyContent: 'flex-end',
  },
  modalScrollWrap: { flexGrow: 1, justifyContent: 'flex-end' },
  modalSheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    padding: spacing.lg,
    gap: spacing.md,
  },
  modalTitle: { fontFamily: fonts.bold, fontSize: 17, color: colors.textPrimary },
  modeGrid: { gap: spacing.xs },
  modeOption: {
    minHeight: 44,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
  },
  modeOptionActive: { borderColor: colors.primary, backgroundColor: '#ECFDF5' },
  modeOptionText: { fontFamily: fonts.semiBold, fontSize: 13, color: colors.textSecondary },
  modeOptionTextActive: { color: colors.primary },
  modalActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: spacing.sm },
});
