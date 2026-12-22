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
import { useAuth } from '@/auth/AuthContext';
import { ProtectedScreen } from '@/components/auth/ProtectedScreen';
import {
  AppButton,
  AppCard,
  AppInput,
  EmptyView,
  ErrorView,
  LoadingView,
} from '@/components/ui';
import { fetchStudentsMobile } from '@/services/studentsService';
import {
  decideWaiverMobile,
  fetchArrearsMobile,
  fetchWaiversMobile,
  requestWaiverMobile,
  type MobileWaiverType,
} from '@/services/waiverArrearsService';
import { fetchReceiptHistoryMobile } from '@/services/receiptService';
import {
  generateAndShareReceiptPdfMobile,
  printReceiptMobile,
} from '@/utils/receiptPdfMobile';
import { colors, fonts, radius, spacing } from '@/theme';
import { formatBDT } from '@/utils/currency';

type SubTab = 'arrears' | 'waivers' | 'receipts';

const STATUS_LABELS = {
  pending: 'অপেক্ষমাণ',
  approved: 'অনুমোদিত',
  rejected: 'প্রত্যাখ্যাত',
} as const;

export default function ReportsTabScreen() {
  const { profile } = useAuth();
  const qc = useQueryClient();
  const isAdmin = profile?.role === 'admin';
  const canRequestWaiver = profile?.role === 'admin' || profile?.role === 'accountant';

  const [subTab, setSubTab] = useState<SubTab>('arrears');
  const [search, setSearch] = useState('');
  const [selectedClass, setSelectedClass] = useState('all');

  // New Waiver modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [selectedStudentId, setSelectedStudentId] = useState('');
  const [waiverType, setWaiverType] = useState<MobileWaiverType>('partial');
  const [waiverTaka, setWaiverTaka] = useState('');
  const [effectiveMonth, setEffectiveMonth] = useState('2027-01-01');
  const [reasonBn, setReasonBn] = useState('');

  const arrearsQuery = useQuery({
    queryKey: ['mobile-arrears', selectedClass, search],
    queryFn: () =>
      fetchArrearsMobile({
        className: selectedClass,
        search,
      }),
  });

  const waiversQuery = useQuery({
    queryKey: ['mobile-waivers'],
    queryFn: fetchWaiversMobile,
  });

  const receiptsQuery = useQuery({
    queryKey: ['mobile-receipts', search],
    queryFn: () => fetchReceiptHistoryMobile(search),
    enabled: subTab === 'receipts',
  });

  const studentsQuery = useQuery({
    queryKey: ['mobile-students-for-waiver'],
    queryFn: () => fetchStudentsMobile({}),
    enabled: modalOpen,
  });

  const classOptions = useMemo(() => {
    const set = new Set<string>();
    for (const item of arrearsQuery.data?.items ?? []) {
      set.add(item.classNameBn);
    }
    return ['all', ...Array.from(set)];
  }, [arrearsQuery.data]);

  const createWaiverMutation = useMutation({
    mutationFn: requestWaiverMobile,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['mobile-waivers'] });
      setModalOpen(false);
      setWaiverTaka('');
      setReasonBn('');
      Alert.alert('সফল', 'ফি ছাড়ের আবেদন সফলভাবে সংরক্ষিত হয়েছে।');
    },
    onError: (err: Error) => Alert.alert('ত্রুটি', err.message),
  });

  const decisionMutation = useMutation({
    mutationFn: decideWaiverMobile,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['mobile-waivers'] });
      Alert.alert('সফল', 'ছাড়ের সিদ্ধান্ত সংরক্ষিত হয়েছে।');
    },
    onError: (err: Error) => Alert.alert('ত্রুটি', err.message),
  });

  const handleSubmitWaiver = () => {
    if (!selectedStudentId) {
      Alert.alert('সতর্কতা', 'অনুগ্রহ করে একজন শিক্ষার্থী নির্বাচন করুন।');
      return;
    }
    if (reasonBn.trim().length < 5) {
      Alert.alert('সতর্কতা', 'ছাড়ের সুস্পষ্ট কারণ লিখুন (কমপক্ষে ৫ অক্ষর)।');
      return;
    }
    const paisa = waiverType === 'full' ? 0 : Math.round((Number(waiverTaka) || 0) * 100);
    if (waiverType === 'partial' && paisa <= 0) {
      Alert.alert('সতর্কতা', 'আংশিক ছাড়ের টাকার পরিমাণ শূন্যের চেয়ে বেশি হতে হবে।');
      return;
    }

    createWaiverMutation.mutate({
      studentId: selectedStudentId,
      waiverType,
      waiverAmountPaisa: paisa,
      effectiveBillingMonth: effectiveMonth,
      reasonBn: reasonBn.trim(),
      approveImmediately: isAdmin,
    });
  };

  return (
    <ProtectedScreen requiredPermission="reports:view">
      <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
        {/* Sub-tab Segmented Control */}
        <View style={styles.segmentRow}>
          <Pressable
            style={[styles.segmentBtn, subTab === 'arrears' && styles.segmentActive]}
            onPress={() => setSubTab('arrears')}
          >
            <Text style={[styles.segmentText, subTab === 'arrears' && styles.segmentTextActive]}>
              বকেয়া তালিকা
            </Text>
          </Pressable>
          <Pressable
            style={[styles.segmentBtn, subTab === 'waivers' && styles.segmentActive]}
            onPress={() => setSubTab('waivers')}
          >
            <Text style={[styles.segmentText, subTab === 'waivers' && styles.segmentTextActive]}>
              ফি ছাড়
            </Text>
          </Pressable>
          <Pressable
            style={[styles.segmentBtn, subTab === 'receipts' && styles.segmentActive]}
            onPress={() => setSubTab('receipts')}
          >
            <Text style={[styles.segmentText, subTab === 'receipts' && styles.segmentTextActive]}>
              রসিদ
            </Text>
          </Pressable>
        </View>

        {subTab === 'arrears' ? (
          <>
            <AppCard style={styles.heroCard}>
              <Text style={styles.heroLabel}>মোট বকেয়া পরিমাণ</Text>
              <Text style={styles.heroValue}>
                {formatBDT(arrearsQuery.data?.totalOutstandingPaisa ?? 0)}
              </Text>
              <Text style={styles.heroMeta}>
                বকেয়া মাস: {arrearsQuery.data?.totalUnpaidMonthsCount ?? 0} টি · পূর্ণ ছাড় বাদ:{' '}
                {arrearsQuery.data?.fullyWaivedExcludedCount ?? 0} টি
              </Text>
            </AppCard>

            <AppInput
              label="শিক্ষার্থী খুঁজুন"
              placeholder="নাম বা আইডি লিখুন..."
              value={search}
              onChangeText={setSearch}
            />

            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipRow}>
              {classOptions.map((cls) => (
                <Pressable
                  key={cls}
                  onPress={() => setSelectedClass(cls)}
                  style={[styles.chip, selectedClass === cls && styles.chipActive]}
                >
                  <Text style={[styles.chipText, selectedClass === cls && styles.chipTextActive]}>
                    {cls === 'all' ? 'সকল শ্রেণি' : cls}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>

            {arrearsQuery.isPending ? (
              <LoadingView message="বকেয়া তালিকা হিসাব হচ্ছে..." />
            ) : arrearsQuery.isError ? (
              <ErrorView
                message={arrearsQuery.error.message}
                onRetry={() => arrearsQuery.refetch()}
              />
            ) : !arrearsQuery.data?.items.length ? (
              <EmptyView
                title="কোনো বকেয়া পাওয়া যায়নি"
                description="সম্পূর্ণ ছাড়প্রাপ্ত ইনভয়েসগুলোকে কখনো বকেয়া হিসেবে গণনা করা হয় না।"
              />
            ) : (
              arrearsQuery.data.items.map((item) => (
                <AppCard key={item.invoiceId} style={styles.itemCard}>
                  <View style={styles.rowBetween}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.itemTitle}>{item.studentNameBn}</Text>
                      <Text style={styles.itemMeta}>
                        {item.studentCode} · {item.classNameBn} · {item.billingMonth}
                      </Text>
                    </View>
                    <View style={{ alignItems: 'flex-end' }}>
                      <Text style={styles.dueAmount}>
                        {formatBDT(item.outstandingBalancePaisa)}
                      </Text>
                      <Text style={styles.statusMeta}>
                        {item.arrearStatus === 'partial' ? 'আংশিক পরিশোধিত' : 'অপরিশোধিত'}
                      </Text>
                    </View>
                  </View>
                  <Text style={styles.formulaText}>
                    নিট: {formatBDT(item.netPayablePaisa)} − বরাদ্দ:{' '}
                    {formatBDT(item.successfulAllocationsPaisa)}
                    {item.refundReversalsPaisa > 0
                      ? ` + রিভার্সাল: ${formatBDT(item.refundReversalsPaisa)}`
                      : ''}
                  </Text>
                </AppCard>
              ))
            )}
          </>
        ) : subTab === 'receipts' ? (
          <>
            <AppInput
              label="রসিদ খুঁজুন"
              placeholder="রসিদ নং, শিক্ষার্থীর নাম বা আইডি..."
              value={search}
              onChangeText={setSearch}
            />
            {receiptsQuery.isPending ? (
              <LoadingView message="সংরক্ষিত রসিদ লোড হচ্ছে..." />
            ) : receiptsQuery.isError ? (
              <ErrorView
                message={receiptsQuery.error.message}
                onRetry={() => receiptsQuery.refetch()}
              />
            ) : !receiptsQuery.data?.length ? (
              <EmptyView
                title="কোনো রসিদ পাওয়া যায়নি"
                description="সফলভাবে পেমেন্ট সংরক্ষিত হওয়ার পর স্থায়ী বাংলা পিডিএফ রসিদ এখানে দেখা যাবে।"
              />
            ) : (
              receiptsQuery.data.map((rcpt) => (
                <AppCard key={rcpt.id} style={styles.itemCard}>
                  <View style={styles.rowBetween}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.itemTitle}>{rcpt.receiptNumber}</Text>
                      <Text style={styles.itemMeta}>
                        {rcpt.studentNameBn} ({rcpt.studentCode}) · {rcpt.classNameBn}
                      </Text>
                    </View>
                    <View style={{ alignItems: 'flex-end' }}>
                      <Text style={[styles.dueAmount, { color: colors.primary }]}>
                        {formatBDT(rcpt.amountReceivedPaisa)}
                      </Text>
                      <Text style={styles.statusMeta}>
                        বকেয়া: {formatBDT(rcpt.remainingBalancePaisa)}
                      </Text>
                    </View>
                  </View>
                  <Text style={styles.formulaText}>
                    আদায়কারী: {rcpt.receiverNameBn} · তারিখ: {rcpt.paymentDateIso.slice(0, 10)}
                  </Text>
                  <View style={styles.actionRow}>
                    <View style={{ flex: 1 }}>
                      <AppButton
                        title="A4 পিডিএফ শেয়ার"
                        onPress={() =>
                          void generateAndShareReceiptPdfMobile(rcpt, 'a4').catch((e: Error) =>
                            Alert.alert('ত্রুটি', e.message)
                          )
                        }
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <AppButton
                        title="কম্প্যাক্ট প্রিন্ট"
                        variant="outline"
                        onPress={() =>
                          void printReceiptMobile(rcpt, 'compact').catch((e: Error) =>
                            Alert.alert('ত্রুটি', e.message)
                          )
                        }
                      />
                    </View>
                  </View>
                </AppCard>
              ))
            )}
          </>
        ) : (
          <>
            {canRequestWaiver && (
              <AppButton
                title="নতুন ফি ছাড়ের আবেদন"
                onPress={() => setModalOpen(true)}
              />
            )}

            {waiversQuery.isPending ? (
              <LoadingView message="ফি ছাড়ের ইতিহাস লোড হচ্ছে..." />
            ) : waiversQuery.isError ? (
              <ErrorView
                message={waiversQuery.error.message}
                onRetry={() => waiversQuery.refetch()}
              />
            ) : !waiversQuery.data?.length ? (
              <EmptyView
                title="কোনো ফি ছাড়ের রেকর্ড নেই"
                description="পূর্ণ বা আংশিক ফি ছাড়ের আবেদন যুক্ত হলে এখানে ইতিহাস ও অনুমোদনের অবস্থা দেখা যাবে।"
              />
            ) : (
              waiversQuery.data.map((w) => (
                <AppCard key={w.id} style={styles.itemCard}>
                  <View style={styles.rowBetween}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.itemTitle}>{w.studentNameBn}</Text>
                      <Text style={styles.itemMeta}>
                        {w.studentCode} · {w.classNameBn} · কার্যকর: {w.effectiveBillingMonth}
                      </Text>
                    </View>
                    <Text style={styles.waiverBadge}>{STATUS_LABELS[w.approvalStatus]}</Text>
                  </View>
                  <Text style={styles.formulaText}>
                    ধরন: {w.waiverType === 'full' ? 'পূর্ণ ছাড় (১০০%)' : `আংশিক ছাড় (${formatBDT(w.waiverAmountPaisa)})`}
                  </Text>
                  <Text style={styles.reasonText}>কারণ: {w.reasonBn}</Text>

                  {isAdmin && w.approvalStatus === 'pending' && (
                    <View style={styles.actionRow}>
                      <View style={{ flex: 1 }}>
                        <AppButton
                          title="অনুমোদন করুন"
                          onPress={() =>
                            decisionMutation.mutate({
                              waiverId: w.id,
                              decision: 'approved',
                            })
                          }
                        />
                      </View>
                      <View style={{ flex: 1 }}>
                        <AppButton
                          title="প্রত্যাখ্যান"
                          variant="outline"
                          onPress={() =>
                            decisionMutation.mutate({
                              waiverId: w.id,
                              decision: 'rejected',
                              rejectionReasonBn: 'অ্যাডমিন কর্তৃক প্রত্যাখ্যাত',
                            })
                          }
                        />
                      </View>
                    </View>
                  )}
                </AppCard>
              ))
            )}
          </>
        )}

        {/* New Waiver Request Modal */}
        <Modal visible={modalOpen} animationType="slide" transparent>
          <View style={styles.modalBackdrop}>
            <View style={styles.modalCard}>
              <Text style={styles.modalTitle}>নতুন ফি ছাড়ের আবেদন</Text>

              <Text style={styles.fieldLabel}>শিক্ষার্থী নির্বাচন করুন</Text>
              <ScrollView style={styles.studentPicker}>
                {(studentsQuery.data ?? []).slice(0, 20).map((stu) => (
                  <Pressable
                    key={stu.id}
                    onPress={() => setSelectedStudentId(stu.id)}
                    style={[
                      styles.studentOption,
                      selectedStudentId === stu.id && styles.studentOptionActive,
                    ]}
                  >
                    <Text style={styles.studentOptionText}>
                      {stu.fullNameBn} ({stu.studentCode})
                    </Text>
                  </Pressable>
                ))}
              </ScrollView>

              <View style={styles.segmentRow}>
                <Pressable
                  style={[styles.segmentBtn, waiverType === 'partial' && styles.segmentActive]}
                  onPress={() => setWaiverType('partial')}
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
                <Pressable
                  style={[styles.segmentBtn, waiverType === 'full' && styles.segmentActive]}
                  onPress={() => setWaiverType('full')}
                >
                  <Text
                    style={[
                      styles.segmentText,
                      waiverType === 'full' && styles.segmentTextActive,
                    ]}
                  >
                    পূর্ণ ছাড় (৳ ০)
                  </Text>
                </Pressable>
              </View>

              {waiverType === 'partial' && (
                <AppInput
                  label="মাসিক ছাড়ের পরিমাণ (টাকা)"
                  keyboardType="numeric"
                  placeholder="যেমন: 300"
                  value={waiverTaka}
                  onChangeText={setWaiverTaka}
                />
              )}

              <AppInput
                label="কার্যকর মাস (YYYY-MM-01)"
                value={effectiveMonth}
                onChangeText={setEffectiveMonth}
              />

              <AppInput
                label="ছাড়ের কারণ"
                placeholder="যেমন: এতিম শিক্ষার্থী / আর্থিক অসচ্ছলতা"
                value={reasonBn}
                onChangeText={setReasonBn}
              />

              <View style={styles.actionRow}>
                <View style={{ flex: 1 }}>
                  <AppButton
                    title="বাতিল"
                    variant="outline"
                    onPress={() => setModalOpen(false)}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <AppButton
                    title={isAdmin ? 'অনুমোদনসহ সংরক্ষণ' : 'আবেদন পাঠান'}
                    loading={createWaiverMutation.isPending}
                    onPress={handleSubmitWaiver}
                  />
                </View>
              </View>
            </View>
          </View>
        </Modal>
      </ScrollView>
    </ProtectedScreen>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.base, gap: spacing.md, paddingBottom: 40 },
  segmentRow: {
    flexDirection: 'row',
    backgroundColor: colors.surfaceSubtle,
    borderRadius: radius.md,
    padding: 4,
    gap: 4,
  },
  segmentBtn: {
    flex: 1,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.sm,
  },
  segmentActive: { backgroundColor: colors.primary },
  segmentText: { fontFamily: fonts.semiBold, fontSize: 13, color: colors.textSecondary },
  segmentTextActive: { color: '#FFFFFF' },
  heroCard: { backgroundColor: colors.primary, padding: spacing.lg },
  heroLabel: { fontFamily: fonts.medium, fontSize: 12, color: '#D1FAE5' },
  heroValue: { fontFamily: fonts.bold, fontSize: 28, color: '#FFFFFF', marginTop: 4 },
  heroMeta: { fontFamily: fonts.regular, fontSize: 12, color: '#A7F3D0', marginTop: 6 },
  chipRow: { flexDirection: 'row' },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: '#FFFFFF',
    marginRight: 8,
  },
  chipActive: { backgroundColor: colors.primarySoft, borderColor: colors.primary },
  chipText: { fontFamily: fonts.medium, fontSize: 12, color: colors.textSecondary },
  chipTextActive: { color: colors.primary, fontFamily: fonts.semiBold },
  itemCard: { gap: 6 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 },
  itemTitle: { fontFamily: fonts.bold, fontSize: 15, color: colors.textPrimary },
  itemMeta: { fontFamily: fonts.regular, fontSize: 12, color: colors.textMuted, marginTop: 2 },
  dueAmount: { fontFamily: fonts.bold, fontSize: 15, color: colors.danger },
  statusMeta: { fontFamily: fonts.medium, fontSize: 11, color: colors.warning, marginTop: 2 },
  formulaText: { fontFamily: fonts.medium, fontSize: 12, color: colors.textSecondary, marginTop: 4 },
  reasonText: { fontFamily: fonts.regular, fontSize: 12, color: colors.textPrimary },
  waiverBadge: { fontFamily: fonts.semiBold, fontSize: 12, color: colors.primary },
  actionRow: { flexDirection: 'row', gap: 10, marginTop: 8 },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 31, 24, 0.5)',
    justifyContent: 'flex-end',
  },
  modalCard: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    padding: spacing.lg,
    gap: spacing.sm,
    maxHeight: '85%',
  },
  modalTitle: { fontFamily: fonts.bold, fontSize: 17, color: colors.textPrimary },
  fieldLabel: { fontFamily: fonts.semiBold, fontSize: 13, color: colors.textPrimary },
  studentPicker: { maxHeight: 130, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md },
  studentOption: { padding: 10, borderBottomWidth: 1, borderBottomColor: colors.borderSubtle },
  studentOptionActive: { backgroundColor: colors.primarySoft },
  studentOptionText: { fontFamily: fonts.medium, fontSize: 13, color: colors.textPrimary },
});
