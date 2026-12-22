import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { colors, fonts, spacing } from '@/theme';
import { AppButton } from './AppButton';
import { AppCard } from './AppCard';

export function LoadingView({ message = 'তথ্য লোড হচ্ছে...' }: { message?: string }) {
  return (
    <View style={styles.centered}>
      <ActivityIndicator size="large" color={colors.primary} />
      <Text style={styles.description}>{message}</Text>
    </View>
  );
}

export function EmptyView({
  title,
  description,
  actionLabel,
  onAction,
}: {
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <AppCard style={styles.card}>
      <Text style={styles.title}>{title}</Text>
      <Text style={styles.description}>{description}</Text>
      {actionLabel && onAction ? (
        <View style={styles.actionWrap}>
          <AppButton label={actionLabel} onPress={onAction} />
        </View>
      ) : null}
    </AppCard>
  );
}

export function ErrorView({
  title = 'তথ্য আনতে সমস্যা হয়েছে',
  description = 'ইন্টারনেট বা সার্ভার সংযোগ পরীক্ষা করে পুনরায় চেষ্টা করুন।',
  onRetry,
}: {
  title?: string;
  description?: string;
  onRetry?: () => void;
}) {
  return (
    <AppCard style={[styles.card, styles.errorCard]}>
      <Text style={styles.title}>{title}</Text>
      <Text style={styles.description}>{description}</Text>
      {onRetry ? (
        <View style={styles.actionWrap}>
          <AppButton label="পুনরায় চেষ্টা করুন" variant="outline" onPress={onRetry} />
        </View>
      ) : null}
    </AppCard>
  );
}

const styles = StyleSheet.create({
  centered: {
    paddingVertical: spacing.xxl,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.md,
  },
  card: {
    alignItems: 'center',
    paddingVertical: spacing.xl,
    paddingHorizontal: spacing.lg,
    gap: spacing.sm,
  },
  errorCard: {
    backgroundColor: colors.dangerSurface,
    borderColor: '#FECACA',
  },
  title: {
    fontFamily: fonts.bold,
    fontSize: 16,
    color: colors.textPrimary,
    textAlign: 'center',
  },
  description: {
    fontFamily: fonts.regular,
    fontSize: 14,
    color: colors.textSecondary,
    textAlign: 'center',
    lineHeight: 22,
  },
  actionWrap: {
    marginTop: spacing.sm,
  },
});
