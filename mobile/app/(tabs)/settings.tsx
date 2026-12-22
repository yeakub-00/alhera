import { ScrollView, StyleSheet, Text } from 'react-native';
import { useAuth } from '@/auth/AuthContext';
import { ROLE_LABELS_BN } from '@/auth/permissions';
import { ProtectedScreen } from '@/components/auth/ProtectedScreen';
import { AppButton, AppCard } from '@/components/ui';
import { colors, fonts, spacing } from '@/theme';

export default function SettingsTabScreen() {
  const { profile, signOut } = useAuth();

  return (
    <ProtectedScreen requiredPermission="settings:manage" allowedRoles={['admin']}>
      <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
        <AppCard style={styles.card}>
          <Text style={styles.title}>অ্যাডমিন অ্যাকাউন্ট ও সেটিংস</Text>
          {profile ? (
            <Text style={styles.meta}>
              {profile.fullNameBn} · {ROLE_LABELS_BN[profile.role]} ({profile.email})
            </Text>
          ) : null}
          <AppButton label="লগআউট করুন" variant="danger" onPress={() => void signOut()} />
        </AppCard>
      </ScrollView>
    </ProtectedScreen>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.base },
  card: { gap: spacing.md },
  title: { fontFamily: fonts.bold, fontSize: 16, color: colors.textPrimary },
  meta: { fontFamily: fonts.regular, fontSize: 13, color: colors.textSecondary },
});
