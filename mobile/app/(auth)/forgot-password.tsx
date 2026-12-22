import { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useAuth } from '@/auth/AuthContext';
import { AppButton, AppCard, AppInput } from '@/components/ui';
import { colors, fonts, spacing } from '@/theme';

const schema = z.object({
  email: z.string().trim().email('সঠিক ইমেইল ঠিকানা লিখুন'),
});

export default function ForgotPasswordScreen() {
  const { requestPasswordReset } = useAuth();
  const router = useRouter();
  const [sent, setSent] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const {
    control,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<z.infer<typeof schema>>({
    resolver: zodResolver(schema),
    defaultValues: { email: '' },
  });

  const onSubmit = async (values: z.infer<typeof schema>) => {
    setErrorMsg(null);
    try {
      await requestPasswordReset(values.email);
      setSent(true);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'রিসেট লিংক পাঠানো যায়নি।');
    }
  };

  return (
    <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
      <AppCard style={styles.card}>
        <Text style={styles.title}>পাসওয়ার্ড পুনরুদ্ধার করুন</Text>
        <Text style={styles.subtitle}>
          আপনার নিবন্ধিত ইমেইল ঠিকানা লিখুন। পাসওয়ার্ড রিসেটের নিরাপদ লিংক পাঠানো হবে।
        </Text>

        {errorMsg ? (
          <View style={styles.errorBox}>
            <Text style={styles.errorText}>{errorMsg}</Text>
          </View>
        ) : null}

        {sent ? (
          <View style={styles.successBox}>
            <Text style={styles.successText}>
              পাসওয়ার্ড পুনরুদ্ধারের লিংক আপনার ইমেইলে পাঠানো হয়েছে। ইনবক্স পরীক্ষা করুন।
            </Text>
            <AppButton label="লগইন পৃষ্ঠায় ফিরে যান" onPress={() => router.replace('/(auth)/login')} />
          </View>
        ) : (
          <>
            <Controller
              control={control}
              name="email"
              render={({ field }) => (
                <AppInput
                  label="ইমেইল ঠিকানা"
                  autoCapitalize="none"
                  keyboardType="email-address"
                  placeholder="admin@madrasa.org"
                  value={field.value}
                  onChangeText={field.onChange}
                  error={errors.email?.message}
                />
              )}
            />
            <AppButton
              label="রিসেট লিংক পাঠান"
              isLoading={isSubmitting}
              onPress={handleSubmit(onSubmit)}
            />
            <AppButton
              label="ফিরে যান"
              variant="outline"
              onPress={() => router.back()}
            />
          </>
        )}
      </AppCard>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flexGrow: 1,
    justifyContent: 'center',
    padding: spacing.base,
    backgroundColor: colors.background,
  },
  card: {
    gap: spacing.base,
    padding: spacing.lg,
  },
  title: {
    fontFamily: fonts.bold,
    fontSize: 18,
    color: colors.textPrimary,
  },
  subtitle: {
    fontFamily: fonts.regular,
    fontSize: 14,
    color: colors.textSecondary,
    lineHeight: 22,
  },
  errorBox: {
    backgroundColor: colors.dangerSurface,
    borderRadius: 12,
    padding: spacing.md,
  },
  errorText: {
    fontFamily: fonts.medium,
    fontSize: 13,
    color: colors.danger,
  },
  successBox: {
    gap: spacing.base,
  },
  successText: {
    fontFamily: fonts.medium,
    fontSize: 14,
    color: colors.primary,
    lineHeight: 22,
  },
});
