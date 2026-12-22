import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { Lock } from 'lucide-react-native';
import { AppCard, EmptyView, ErrorView, LoadingView } from '@/components/ui';
import { fetchStudentFeeHistoryMobile } from '@/services/feeConfigService';
import { colors, fonts, radius, spacing } from '@/theme';
import { formatBDT } from '@/utils/currency';

const CURRENT_MONTH = '2026-12';

const INVOICE_STATUS_BN: Record<string, string> = {
  paid: 'পরিশোধিত',
  partial: 'আংশিক পরিশোধিত',
  unpaid: 'বকেয়া',
  waived: 'সম্পূর্ণ মওকুফ',
};

export default function StudentFeeHistoryMobileScreen() {
  const { studentId } = useLocalSearchParams<{ studentId: string }>();

  const query = useQuery({
    queryKey: ['mobile-student-fee-history', studentId],
    queryFn: () => fetchStudentFeeHistoryMobile(String(studentId), CURRENT_MONTH),
    enabled: Boolean(studentId),
  });

  return (
    <>
      <Stack.Screen
        options={{
          headerShown: true,
          title: 'শিক্ষার্থীর ফি ইতিহাস',
          headerTitleStyle: { fontFamily: fonts.bold, fontSize: 17, color: colors.textPrimary },
          headerStyle: { backgroundColor: colors.surface },
        }}
      />
      <View style={styles.container}>
        {query.isPending ? (
          <LoadingView message="শিক্ষার্থীর ফি ইতিহাস লোড হচ্ছে..." />
        ) : query.isError ? (
          <ErrorView
            title="ফি ইতিহাস লোড করা যায়নি"
            description={
              query.error instanceof Error ? query.error.message : 'অজানা ত্রুটি ঘটেছে।'
            }
            onRetry={() => void query.refetch()}
          />
        ) : (
          <ScrollView contentContainerStyle={styles.content}>
            <AppCard style={styles.heroCard}>
              <Text style={styles.heroTitle}>{query.data.student.full_name_bn}</Text>
              <Text style={styles.heroMeta}>
                {query.data.student.student_code} · {query.data.student.class_name_bn}
              </Text>
              <Text style={styles.heroAmount}>
                {formatBDT(query.data.currentFee.netPayablePaisa)}
              </Text>
              <Text style={styles.heroSub}>
                বর্তমান নিট মাসিক ফি (কার্যকর {query.data.currentFee.effectiveFromMonth})
              </Text>
            </AppCard>

            <Text style={styles.sectionTitle}>সংরক্ষিত ফি হারের ইতিহাস</Text>
            {query.data.schedules.length === 0 ? (
              <EmptyView
                title="স্বতন্ত্র কোনো পরিবর্তন নেই"
                description="বর্তমানে শ্রেণির ডিফল্ট মাসিক ফি কার্যকর রয়েছে।"
              />
            ) : (
              query.data.schedules.map((entry) => (
                <AppCard key={entry.id} style={styles.cardSpacing}>
                  <View style={styles.rowBetween}>
                    <Text style={styles.itemTitle}>কার্যকর: {entry.effective_from_month}</Text>
                    <Text style={styles.amountText}>
                      {formatBDT(entry.effective_net_fee_paisa)}
                    </Text>
                  </View>
                  <Text style={styles.itemSub}>
                    ভিত্তি ফি: {formatBDT(entry.base_fee_paisa)} · ছাড়:{' '}
                    {formatBDT(entry.waiver_paisa)}
                  </Text>
                  {entry.reason_bn ? <Text style={styles.reasonText}>{entry.reason_bn}</Text> : null}
                </AppCard>
              ))
            )}

            <Text style={styles.sectionTitle}>পূর্ববর্তী মাসিক বিল (অপরিবর্তনীয়)</Text>
            {query.data.invoices.length === 0 ? (
              <EmptyView
                title="কোনো পূর্ববর্তী বিল নেই"
                description="এই শিক্ষার্থীর এখনো কোনো মাসিক ইনভয়েস তৈরি হয়নি।"
              />
            ) : (
              query.data.invoices.map((inv) => (
                <AppCard key={inv.id} style={styles.cardSpacing}>
                  <View style={styles.rowBetween}>
                    <View style={styles.lockRow}>
                      <Lock size={14} color={colors.primary} />
                      <Text style={styles.itemTitle}>{inv.billing_month}</Text>
                    </View>
                    <Text style={styles.amountText}>{formatBDT(inv.net_payable_paisa)}</Text>
                  </View>
                  <Text style={styles.itemSub}>
                    পরিশোধ: {formatBDT(inv.paid_paisa)} · অবস্থা:{' '}
                    {INVOICE_STATUS_BN[inv.status] ?? inv.status}
                  </Text>
                </AppCard>
              ))
            )}
          </ScrollView>
        )}
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.base, paddingBottom: spacing.xxl },
  heroCard: { backgroundColor: colors.primary, marginBottom: spacing.lg },
  heroTitle: { fontFamily: fonts.bold, fontSize: 18, color: '#FFFFFF' },
  heroMeta: { fontFamily: fonts.regular, fontSize: 13, color: '#D1FAE5', marginTop: 2 },
  heroAmount: { fontFamily: fonts.bold, fontSize: 28, color: '#FFFFFF', marginTop: spacing.md },
  heroSub: { fontFamily: fonts.medium, fontSize: 12, color: '#D1FAE5', marginTop: 2 },
  sectionTitle: {
    fontFamily: fonts.bold,
    fontSize: 15,
    color: colors.textPrimary,
    marginTop: spacing.sm,
    marginBottom: spacing.sm,
  },
  cardSpacing: { marginBottom: spacing.sm, borderRadius: radius.lg },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  lockRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  itemTitle: { fontFamily: fonts.semiBold, fontSize: 14, color: colors.textPrimary },
  itemSub: { fontFamily: fonts.regular, fontSize: 12, color: colors.textSecondary, marginTop: 4 },
  reasonText: { fontFamily: fonts.medium, fontSize: 12, color: colors.textSecondary, marginTop: 4 },
  amountText: { fontFamily: fonts.bold, fontSize: 15, color: colors.primary },
});
