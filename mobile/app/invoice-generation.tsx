import { useMemo, useState } from 'react';
import {
  Alert,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Stack } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckSquare, Lock, Square } from 'lucide-react-native';
import { useAuth } from '@/auth/AuthContext';
import { hasPermission } from '@/auth/permissions';
import { AppButton, AppCard, AppInput, EmptyView, ErrorView, LoadingView } from '@/components/ui';
import {
  generateMonthlyInvoicesMobile,
  previewMonthlyInvoicesMobile,
} from '@/services/invoiceService';
import { colors, fonts, radius, spacing } from '@/theme';
import { formatBDT } from '@/utils/currency';

const BILLING_MONTHS = [
  { value: '2026-12-01', label: 'ডিসেম্বর ২০২৬' },
  { value: '2027-01-01', label: 'জানুয়ারি ২০২৭' },
  { value: '2027-02-01', label: 'ফেব্রুয়ারি ২০২৭' },
  { value: '2027-03-01', label: 'মার্চ ২০২৭' },
] as const;

export default function InvoiceGenerationMobileScreen() {
  const qc = useQueryClient();
  const { profile } = useAuth();
  const canGenerate = hasPermission(profile?.role, 'fees:manage');

  const [billingMonth, setBillingMonth] = useState<string>('2026-12-01');
  const [excludedIds, setExcludedIds] = useState<string[]>([]);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [noteBn, setNoteBn] = useState('');

  const previewQuery = useQuery({
    queryKey: ['mobile-invoice-preview', billingMonth, excludedIds],
    queryFn: () => previewMonthlyInvoicesMobile(billingMonth, excludedIds),
  });

  const generateMut = useMutation({
    mutationFn: () =>
      generateMonthlyInvoicesMobile({
        billingMonth,
        excludedStudentIds: excludedIds,
        noteBn: noteBn.trim() || null,
      }),
    onSuccess: async (res) => {
      setConfirmOpen(false);
      setExcludedIds([]);
      setNoteBn('');
      Alert.alert(
        'মাসিক বিল তৈরি সম্পন্ন',
        `${res.generatedCount} জন শিক্ষার্থীর জন্য মোট ${formatBDT(
          res.totalNetPaisa
        )} টাকার ইনভয়েস সফলভাবে তৈরি হয়েছে।`
      );
      await qc.invalidateQueries({ queryKey: ['mobile-invoice-preview'] });
    },
    onError: (err) => {
      Alert.alert('ত্রুটি', err instanceof Error ? err.message : 'বিল তৈরি করা যায়নি।');
    },
  });

  const items = previewQuery.data ?? [];

  const totals = useMemo(() => {
    let readyCount = 0;
    let lockedCount = 0;
    let totalNetPaisa = 0;
    let totalWaiverPaisa = 0;

    for (const item of items) {
      if (item.alreadyGenerated) {
        lockedCount += 1;
      } else if (!item.isExcluded) {
        readyCount += 1;
        totalNetPaisa += item.netPayablePaisa;
        totalWaiverPaisa += item.waiverPaisa;
      }
    }
    return { readyCount, lockedCount, totalNetPaisa, totalWaiverPaisa };
  }, [items]);

  const toggleStudent = (studentId: string, alreadyGenerated: boolean) => {
    if (!canGenerate || alreadyGenerated) return;
    setExcludedIds((prev) =>
      prev.includes(studentId) ? prev.filter((id) => id !== studentId) : [...prev, studentId]
    );
  };

  return (
    <>
      <Stack.Screen
        options={{
          headerShown: true,
          title: 'মাসিক ফি ইনভয়েস তৈরি',
          headerTitleStyle: { fontFamily: fonts.bold, fontSize: 17, color: colors.textPrimary },
          headerStyle: { backgroundColor: colors.surface },
        }}
      />
      <View style={styles.container}>
        <ScrollView contentContainerStyle={styles.content}>
          {/* Month Picker (First Day of Month: YYYY-MM-01) */}
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.monthRow}>
            {BILLING_MONTHS.map((m) => {
              const active = billingMonth === m.value;
              return (
                <Pressable
                  key={m.value}
                  onPress={() => {
                    setBillingMonth(m.value);
                    setExcludedIds([]);
                  }}
                  style={[styles.monthChip, active && styles.monthChipActive]}
                >
                  <Text style={[styles.monthChipText, active && styles.monthChipTextActive]}>
                    {m.label}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>

          {/* Hero Preview Summary */}
          <AppCard style={styles.heroCard}>
            <Text style={styles.heroLabel}>প্রত্যাশিত মোট বিল ({billingMonth})</Text>
            <Text style={styles.heroAmount}>{formatBDT(totals.totalNetPaisa)}</Text>
            <Text style={styles.heroMeta}>
              নির্বাচিত {totals.readyCount} জন · লকড {totals.lockedCount} জন · ছাড়{' '}
              {formatBDT(totals.totalWaiverPaisa)}
            </Text>
            {canGenerate && (
              <View style={styles.heroCtaWrap}>
                <AppButton
                  label={`প্রিভিউ নিশ্চিত ও তৈরি (${totals.readyCount})`}
                  variant="outline"
                  disabled={totals.readyCount === 0}
                  onPress={() => setConfirmOpen(true)}
                />
              </View>
            )}
          </AppCard>

          {previewQuery.isPending ? (
            <LoadingView message="প্রিভিউ হিসাব হচ্ছে..." />
          ) : previewQuery.isError ? (
            <ErrorView
              title="প্রিভিউ লোড করা যায়নি"
              description="ডাটাবেস সংযোগ যাচাই করে পুনরায় চেষ্টা করুন।"
              onRetry={() => void previewQuery.refetch()}
            />
          ) : items.length === 0 ? (
            <EmptyView
              title="কোনো সক্রিয় শিক্ষার্থী পাওয়া যায়নি"
              description="সুপাবেজে 005_monthly_invoice_generation.sql মাইগ্রেশন চালান এবং সক্রিয় শিক্ষার্থী যুক্ত করুন।"
            />
          ) : (
            items.map((item) => {
              const selected = !item.alreadyGenerated && !item.isExcluded;
              return (
                <Pressable
                  key={item.studentId}
                  onPress={() => toggleStudent(item.studentId, item.alreadyGenerated)}
                >
                  <AppCard
                    style={[styles.studentCard, item.isExcluded && styles.studentCardMuted]}
                  >
                    <View style={styles.rowBetween}>
                      <View style={styles.leftRow}>
                        {item.alreadyGenerated ? (
                          <Lock size={18} color={colors.primary} />
                        ) : selected ? (
                          <CheckSquare size={20} color={colors.primary} />
                        ) : (
                          <Square size={20} color={colors.textMuted} />
                        )}
                        <View style={styles.flexOne}>
                          <Text style={styles.studentName}>{item.fullNameBn}</Text>
                          <Text style={styles.studentSub}>
                            {item.studentCode} · {item.classNameBn}
                          </Text>
                          <Text style={styles.studentSub}>
                            মূল {formatBDT(item.grossFeePaisa)} · ছাড়{' '}
                            {formatBDT(item.waiverPaisa)}
                          </Text>
                        </View>
                      </View>
                      <View style={styles.rightCol}>
                        <Text style={styles.amountText}>{formatBDT(item.netPayablePaisa)}</Text>
                        <Text style={styles.statusText}>
                          {item.alreadyGenerated
                            ? 'ইতোমধ্যে তৈরি'
                            : item.isExcluded
                              ? 'বাদ দেওয়া'
                              : 'প্রস্তুত'}
                        </Text>
                      </View>
                    </View>
                  </AppCard>
                </Pressable>
              );
            })
          )}
        </ScrollView>

        {/* Confirmation Modal */}
        <Modal visible={confirmOpen} transparent animationType="slide">
          <View style={styles.modalBackdrop}>
            <View style={styles.modalSheet}>
              <Text style={styles.modalTitle}>ইনভয়েস জেনারেশন নিশ্চিত করুন</Text>
              <Text style={styles.modalSub}>
                বিলিং তারিখ: {billingMonth} · নির্বাচিত শিক্ষার্থী: {totals.readyCount} জন · মোট
                প্রাপ্য: {formatBDT(totals.totalNetPaisa)}
              </Text>
              <AppInput
                label="ব্যাচ মন্তব্য (ঐচ্ছিক)"
                value={noteBn}
                onChangeText={setNoteBn}
                placeholder="যেমন: নিয়মিত মাসিক বিল"
              />
              <View style={styles.modalActions}>
                <AppButton
                  label="বাতিল"
                  variant="outline"
                  onPress={() => setConfirmOpen(false)}
                />
                <AppButton
                  label="নিশ্চিত করুন"
                  loading={generateMut.isPending}
                  onPress={() => generateMut.mutate()}
                />
              </View>
            </View>
          </View>
        </Modal>
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.base, paddingBottom: spacing.xxl },
  monthRow: { marginBottom: spacing.md },
  monthChip: {
    minHeight: 44,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    justifyContent: 'center',
    marginRight: spacing.sm,
  },
  monthChipActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  monthChipText: { fontFamily: fonts.semiBold, fontSize: 13, color: colors.textSecondary },
  monthChipTextActive: { color: '#FFFFFF' },
  heroCard: { backgroundColor: colors.primary, marginBottom: spacing.md },
  heroLabel: { fontFamily: fonts.medium, fontSize: 12, color: '#D1FAE5' },
  heroAmount: { fontFamily: fonts.bold, fontSize: 28, color: '#FFFFFF', marginTop: 4 },
  heroMeta: { fontFamily: fonts.regular, fontSize: 12, color: '#D1FAE5', marginTop: 4 },
  heroCtaWrap: { marginTop: spacing.md },
  studentCard: { marginBottom: spacing.sm },
  studentCardMuted: { opacity: 0.65 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  leftRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm, flex: 1 },
  flexOne: { flex: 1 },
  rightCol: { alignItems: 'flex-end', marginLeft: spacing.sm },
  studentName: { fontFamily: fonts.bold, fontSize: 14, color: colors.textPrimary },
  studentSub: { fontFamily: fonts.regular, fontSize: 12, color: colors.textSecondary, marginTop: 2 },
  amountText: { fontFamily: fonts.bold, fontSize: 15, color: colors.primary },
  statusText: { fontFamily: fonts.medium, fontSize: 11, color: colors.textSecondary, marginTop: 2 },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 31, 24, 0.45)',
    justifyContent: 'flex-end',
  },
  modalSheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    padding: spacing.lg,
    gap: spacing.md,
  },
  modalTitle: { fontFamily: fonts.bold, fontSize: 17, color: colors.textPrimary },
  modalSub: { fontFamily: fonts.regular, fontSize: 13, color: colors.textSecondary },
  modalActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: spacing.sm },
});
