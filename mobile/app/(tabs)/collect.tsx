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
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, CheckSquare, Square } from 'lucide-react-native';
import { ProtectedScreen } from '@/components/auth/ProtectedScreen';
import { AppButton, AppCard, AppInput, EmptyView, ErrorView, LoadingView } from '@/components/ui';
import {
  collectStudentFeeMobile,
  fetchOutstandingInvoicesMobile,
  searchStudentAccountsMobile,
} from '@/services/paymentService';
import { colors, fonts, radius, spacing } from '@/theme';
import type {
  MobileCollectedReceipt,
  MobilePaymentMethod,
  MobileStudentDueAccount,
} from '@/types/payments';
import { formatBDT } from '@/utils/currency';

const METHODS: readonly { value: MobilePaymentMethod; label: string }[] = [
  { value: 'cash', label: 'নগদ' },
  { value: 'bkash', label: 'বিকাশ' },
  { value: 'nagad', label: 'নগদ (অ্যাপ)' },
  { value: 'bank', label: 'ব্যাংক' },
  { value: 'other', label: 'অন্যান্য' },
];

export default function CollectTabScreen() {
  const qc = useQueryClient();
  const [search, setSearch] = useState('');
  const [selectedStudent, setSelectedStudent] = useState<MobileStudentDueAccount | null>(null);
  const [selectedInvoiceIds, setSelectedInvoiceIds] = useState<string[]>([]);
  const [amountTaka, setAmountTaka] = useState('');
  const [method, setMethod] = useState<MobilePaymentMethod>('cash');
  const [trxRef, setTrxRef] = useState('');
  const [noteBn, setNoteBn] = useState('');
  const [allowCredit, setAllowCredit] = useState(false);
  const [idempotencyKey, setIdempotencyKey] = useState(
    () => `mob-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
  );
  const [receipt, setReceipt] = useState<MobileCollectedReceipt | null>(null);

  const accountsQuery = useQuery({
    queryKey: ['mobile-payment-accounts', search],
    queryFn: () => searchStudentAccountsMobile(search),
  });

  const invoicesQuery = useQuery({
    queryKey: ['mobile-student-outstanding', selectedStudent?.studentId],
    queryFn: () => fetchOutstandingInvoicesMobile(selectedStudent!.studentId),
    enabled: Boolean(selectedStudent),
  });

  const collectMut = useMutation({
    mutationFn: () => {
      const amountPaisa = Math.round((Number(amountTaka) || 0) * 100);
      return collectStudentFeeMobile({
        studentId: selectedStudent!.studentId,
        invoiceIds: selectedInvoiceIds,
        amountPaisa,
        paymentMethod: method,
        transactionRef: method === 'cash' ? null : trxRef.trim() || null,
        noteBn: noteBn.trim() || null,
        idempotencyKey,
        allowExcessAsCredit: allowCredit,
      });
    },
    onSuccess: async (res) => {
      setReceipt(res);
      setAmountTaka('');
      setTrxRef('');
      setNoteBn('');
      setAllowCredit(false);
      setSelectedInvoiceIds([]);
      setIdempotencyKey(`mob-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`);
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['mobile-payment-accounts'] }),
        qc.invalidateQueries({ queryKey: ['mobile-student-outstanding'] }),
      ]);
    },
    onError: (err) => {
      Alert.alert('ত্রুটি', err instanceof Error ? err.message : 'পেমেন্ট সম্পন্ন করা যায়নি।');
    },
  });

  const outstanding = invoicesQuery.data ?? [];

  const totalSelectedDuePaisa = useMemo(
    () =>
      outstanding
        .filter((inv) => selectedInvoiceIds.includes(inv.id))
        .reduce((sum, inv) => sum + inv.remainingDuePaisa, 0),
    [outstanding, selectedInvoiceIds]
  );

  const toggleInvoice = (id: string) => {
    setSelectedInvoiceIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  return (
    <ProtectedScreen requiredPermission="payments:collect" allowedRoles={['admin', 'accountant']}>
      <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
        {!selectedStudent ? (
          <>
            <AppInput
              label="শিক্ষার্থী খুঁজুন (নাম বা আইডি)"
              value={search}
              onChangeText={setSearch}
              placeholder="যেমন: MFM-2026-1002"
            />

            {accountsQuery.isPending ? (
              <LoadingView message="শিক্ষার্থীদের বকেয়া হিসাব লোড হচ্ছে..." />
            ) : accountsQuery.isError ? (
              <ErrorView
                title="তথ্য লোড করা যায়নি"
                description="ডাটাবেস সংযোগ যাচাই করে পুনরায় চেষ্টা করুন।"
                onRetry={() => void accountsQuery.refetch()}
              />
            ) : (accountsQuery.data ?? []).length === 0 ? (
              <EmptyView
                title="কোনো শিক্ষার্থী পাওয়া যায়নি"
                description="সুপাবেজে 006_student_fee_collection.sql মাইগ্রেশন চালান এবং শিক্ষার্থী যুক্ত করুন।"
              />
            ) : (
              (accountsQuery.data ?? []).map((acc) => (
                <Pressable
                  key={acc.studentId}
                  onPress={() => {
                    setSelectedStudent(acc);
                    setSelectedInvoiceIds([]);
                    setAmountTaka('');
                    setIdempotencyKey(`mob-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`);
                  }}
                >
                  <AppCard style={styles.cardSpacing}>
                    <View style={styles.rowBetween}>
                      <View style={styles.flexOne}>
                        <Text style={styles.titleText}>{acc.fullNameBn}</Text>
                        <Text style={styles.subText}>
                          {acc.studentCode} · {acc.classNameBn}
                        </Text>
                      </View>
                      <View style={styles.rightCol}>
                        <Text style={styles.dueText}>{formatBDT(acc.totalOutstandingPaisa)}</Text>
                        <Text style={styles.subText}>{acc.outstandingCount} মাস বকেয়া</Text>
                      </View>
                    </View>
                  </AppCard>
                </Pressable>
              ))
            )}
          </>
        ) : (
          <>
            <Pressable onPress={() => setSelectedStudent(null)} style={styles.backRow}>
              <ArrowLeft size={18} color={colors.primary} />
              <Text style={styles.backText}>সকল শিক্ষার্থী</Text>
            </Pressable>

            <AppCard style={styles.heroCard}>
              <Text style={styles.heroTitle}>{selectedStudent.fullNameBn}</Text>
              <Text style={styles.heroSub}>
                {selectedStudent.studentCode} · {selectedStudent.classNameBn}
              </Text>
              <Text style={styles.heroAmount}>{formatBDT(totalSelectedDuePaisa)}</Text>
              <Text style={styles.heroSub}>
                নির্বাচিত {selectedInvoiceIds.length} মাসের মোট বকেয়া
              </Text>
            </AppCard>

            <Text style={styles.sectionTitle}>বকেয়া মাস নির্বাচন করুন</Text>
            {invoicesQuery.isPending ? (
              <LoadingView message="বকেয়া বিল লোড হচ্ছে..." />
            ) : outstanding.length === 0 ? (
              <EmptyView
                title="কোনো বকেয়া বিল নেই"
                description="এই শিক্ষার্থীর সকল মাসিক বিল পরিশোধিত রয়েছে।"
              />
            ) : (
              outstanding.map((inv) => {
                const checked = selectedInvoiceIds.includes(inv.id);
                return (
                  <Pressable key={inv.id} onPress={() => toggleInvoice(inv.id)}>
                    <AppCard style={styles.cardSpacing}>
                      <View style={styles.rowBetween}>
                        <View style={styles.leftRow}>
                          {checked ? (
                            <CheckSquare size={20} color={colors.primary} />
                          ) : (
                            <Square size={20} color={colors.textMuted} />
                          )}
                          <View>
                            <Text style={styles.titleText}>{inv.invoiceMonth}</Text>
                            <Text style={styles.subText}>
                              প্রাপ্য {formatBDT(inv.netPayablePaisa)} · পরিশোধ{' '}
                              {formatBDT(inv.totalPaidPaisa)}
                            </Text>
                          </View>
                        </View>
                        <Text style={styles.dueText}>{formatBDT(inv.remainingDuePaisa)}</Text>
                      </View>
                    </AppCard>
                  </Pressable>
                );
              })
            )}

            <AppCard style={styles.formCard}>
              <AppInput
                label="আদায়কৃত টাকার পরিমাণ (BDT)"
                keyboardType="numeric"
                value={amountTaka}
                onChangeText={setAmountTaka}
                placeholder="যেমন: 1500"
              />

              <Text style={styles.label}>পরিশোধের মাধ্যম</Text>
              <View style={styles.methodWrap}>
                {METHODS.map((m) => {
                  const active = method === m.value;
                  return (
                    <Pressable
                      key={m.value}
                      onPress={() => setMethod(m.value)}
                      style={[styles.methodBtn, active && styles.methodBtnActive]}
                    >
                      <Text style={[styles.methodText, active && styles.methodTextActive]}>
                        {m.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              {method !== 'cash' && (
                <AppInput
                  label="ট্রানজেকশন আইডি / রেফারেন্স"
                  value={trxRef}
                  onChangeText={setTrxRef}
                  placeholder="যেমন: BK9823410A"
                />
              )}

              <AppInput
                label="মন্তব্য (ঐচ্ছিক)"
                value={noteBn}
                onChangeText={setNoteBn}
                placeholder="অভিভাবকের নোট"
              />

              <AppButton
                label="ফি গ্রহণ নিশ্চিত ও রসিদ তৈরি"
                loading={collectMut.isPending}
                disabled={selectedInvoiceIds.length === 0 || Number(amountTaka) <= 0}
                onPress={() => {
                  Alert.alert(
                    'পেমেন্ট নিশ্চিত করুন',
                    `মোট ৳ ${amountTaka} টাকা গ্রহণ করে ${selectedInvoiceIds.length} টি বিলে বণ্টন করতে চান?`,
                    [
                      { text: 'বাতিল', style: 'cancel' },
                      { text: 'নিশ্চিত করুন', onPress: () => collectMut.mutate() },
                    ]
                  );
                }}
              />
            </AppCard>
          </>
        )}
      </ScrollView>

      {/* Unique Receipt Modal */}
      <Modal visible={Boolean(receipt)} transparent animationType="slide">
        <View style={styles.modalBackdrop}>
          <View style={styles.modalSheet}>
            <Text style={styles.modalTitle}>ফি আদায়ের অনন্য রসিদ</Text>
            {receipt && (
              <>
                <Text style={styles.receiptNo}>রসিদ নং: {receipt.receiptNumber}</Text>
                <Text style={styles.subText}>
                  মোট গৃহীত: {formatBDT(receipt.amountPaisa)} · বিলে বণ্টন:{' '}
                  {formatBDT(receipt.allocatedTotalPaisa)}
                </Text>
                {receipt.creditAddedPaisa > 0 && (
                  <Text style={styles.subText}>
                    অগ্রিম ক্রেডিট: {formatBDT(receipt.creditAddedPaisa)}
                  </Text>
                )}
              </>
            )}
            <AppButton label="সম্পন্ন" onPress={() => setReceipt(null)} />
          </View>
        </View>
      </Modal>
    </ProtectedScreen>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.base, paddingBottom: spacing.xxl, gap: spacing.sm },
  cardSpacing: { marginBottom: spacing.xs },
  formCard: { gap: spacing.md, marginTop: spacing.sm },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  leftRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  flexOne: { flex: 1, paddingRight: spacing.sm },
  rightCol: { alignItems: 'flex-end' },
  backRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: spacing.xs },
  backText: { fontFamily: fonts.semiBold, fontSize: 14, color: colors.primary },
  heroCard: { backgroundColor: colors.primary },
  heroTitle: { fontFamily: fonts.bold, fontSize: 17, color: '#FFFFFF' },
  heroAmount: { fontFamily: fonts.bold, fontSize: 26, color: '#FFFFFF', marginTop: 8 },
  heroSub: { fontFamily: fonts.regular, fontSize: 12, color: '#D1FAE5', marginTop: 2 },
  sectionTitle: { fontFamily: fonts.bold, fontSize: 14, color: colors.textPrimary, marginTop: 4 },
  titleText: { fontFamily: fonts.bold, fontSize: 14, color: colors.textPrimary },
  subText: { fontFamily: fonts.regular, fontSize: 12, color: colors.textSecondary, marginTop: 2 },
  dueText: { fontFamily: fonts.bold, fontSize: 15, color: '#B91C1C' },
  label: { fontFamily: fonts.semiBold, fontSize: 13, color: colors.textPrimary },
  methodWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  methodBtn: {
    minHeight: 44,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    justifyContent: 'center',
  },
  methodBtnActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  methodText: { fontFamily: fonts.semiBold, fontSize: 12, color: colors.textSecondary },
  methodTextActive: { color: '#FFFFFF' },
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
    gap: spacing.sm,
  },
  modalTitle: { fontFamily: fonts.bold, fontSize: 18, color: colors.textPrimary },
  receiptNo: { fontFamily: fonts.bold, fontSize: 15, color: colors.primary },
});
