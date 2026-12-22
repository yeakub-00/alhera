import { ScrollView, StyleSheet, Text } from 'react-native';
import { AppCard, EmptyView } from '@/components/ui';
import { colors, fonts, spacing } from '@/theme';

export default function DashboardTabScreen() {
  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <AppCard variant="primaryGradient">
        <Text style={styles.kicker}>মাসিক ফি সারসংক্ষেপ</Text>
        <Text style={styles.heroAmount}>৳ ০</Text>
        <Text style={styles.heroSub}>
          পরবর্তী ধাপে Supabase PostgreSQL থেকে সরাসরি হিসাব যুক্ত হবে
        </Text>
      </AppCard>
      <EmptyView
        title="ড্যাশবোর্ড কাঠামো প্রস্তুত"
        description="শিক্ষার্থী ও মাসিক পেমেন্ট মডিউল যুক্ত হলে এখানে মোট আদায়, বকেয়া এবং সাম্প্রতিক রসিদ দেখা যাবে।"
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.base, gap: spacing.base },
  kicker: { fontFamily: fonts.medium, fontSize: 13, color: '#D1FAE5' },
  heroAmount: {
    fontFamily: fonts.bold,
    fontSize: 32,
    color: colors.white,
    marginTop: spacing.xs,
  },
  heroSub: {
    fontFamily: fonts.regular,
    fontSize: 13,
    color: '#D1FAE5',
    marginTop: spacing.xs,
  },
});
