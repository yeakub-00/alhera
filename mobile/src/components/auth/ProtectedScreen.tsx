import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useAuth } from '@/auth/AuthContext';
import { hasPermission, ROLE_LABELS_BN } from '@/auth/permissions';
import { AppButton, AppCard } from '@/components/ui';
import { colors, fonts, spacing } from '@/theme';
import type { AppPermission, UserRole } from '@/types/auth';

export interface ProtectedScreenProps {
  requiredPermission: AppPermission;
  allowedRoles?: readonly UserRole[];
  children: ReactNode;
}

export function ProtectedScreen({
  requiredPermission,
  allowedRoles,
  children,
}: ProtectedScreenProps) {
  const { profile } = useAuth();
  const router = useRouter();

  const permitted =
    Boolean(profile?.isActive) &&
    hasPermission(profile?.role, requiredPermission) &&
    (!allowedRoles || (profile ? allowedRoles.includes(profile.role) : false));

  if (!permitted) {
    return (
      <View style={styles.container}>
        <AppCard style={styles.card}>
          <Text style={styles.title}>এই পৃষ্ঠায় আপনার প্রবেশাধিকার নেই</Text>
          <Text style={styles.body}>
            আপনার বর্তমান ভূমিকা: {profile ? ROLE_LABELS_BN[profile.role] : 'অজানা'}। এই কার্যক্রম ডাটাবেস RLS নীতিমালা দ্বারা সংরক্ষিত।
          </Text>
          <AppButton
            label="ড্যাশবোর্ডে ফিরে যান"
            variant="outline"
            onPress={() => router.replace('/(tabs)')}
          />
        </AppCard>
      </View>
    );
  }

  return <>{children}</>;
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
    padding: spacing.base,
    justifyContent: 'center',
  },
  card: {
    gap: spacing.md,
    alignItems: 'center',
    paddingVertical: spacing.xl,
  },
  title: {
    fontFamily: fonts.bold,
    fontSize: 17,
    color: colors.textPrimary,
    textAlign: 'center',
  },
  body: {
    fontFamily: fonts.regular,
    fontSize: 14,
    color: colors.textSecondary,
    textAlign: 'center',
    lineHeight: 22,
  },
});
