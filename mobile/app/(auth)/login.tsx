import { useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useAuth } from '@/auth/AuthContext';
import { AppButton, AppCard, AppInput } from '@/components/ui';
import { colors, fonts, spacing } from '@/theme';

const loginSchema = z.object({
  email: z.string().trim().email('সঠিক ইমেইল ঠিকানা লিখুন'),
  password: z.string().min(6, 'পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে'),
});

type LoginValues = z.infer<typeof loginSchema>;

export default function LoginScreen() {
  const { signIn, authError } = useAuth();
  const router = useRouter();
  const [submitError, setSubmitError] = useState<string | null>(null);

  const {
    control,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: '', password: '' },
  });

  const onSubmit = async (values: LoginValues) => {
    setSubmitError(null);
    try {
      await signIn(values.email, values.password);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'লগইন সম্পন্ন হয়নি।');
    }
  };

  const errorBanner = submitError ?? authError;

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        contentContainerStyle={styles.container}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.brandBlock}>
          <Text style={styles.brandTitle}>মাদ্রাসা ফি ম্যানেজার</Text>
          <Text style={styles.brandSub}>নিরাপদ মাসিক বেতন ও হিসাব ব্যবস্থাপনা</Text>
        </View>

        <AppCard style={styles.card}>
          <Text style={styles.heading}>অ্যাকাউন্টে প্রবেশ করুন</Text>

          {errorBanner ? (
            <View style={styles.errorBox}>
              <Text style={styles.errorText}>{errorBanner}</Text>
            </View>
          ) : null}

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
                onBlur={field.onBlur}
                error={errors.email?.message}
              />
            )}
          />

          <Controller
            control={control}
            name="password"
            render={({ field }) => (
              <AppInput
                label="পাসওয়ার্ড"
                secureTextEntry
                placeholder="আপনার পাসওয়ার্ড লিখুন"
                value={field.value}
                onChangeText={field.onChange}
                onBlur={field.onBlur}
                error={errors.password?.message}
              />
            )}
          />

          <Pressable
            onPress={() => router.push('/(auth)/forgot-password')}
            style={styles.forgotLink}
          >
            <Text style={styles.forgotText}>পাসওয়ার্ড ভুলে গেছেন?</Text>
          </Pressable>

          <AppButton
            label="লগইন করুন"
            isLoading={isSubmitting}
            onPress={handleSubmit(onSubmit)}
          />
        </AppCard>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.background },
  container: {
    flexGrow: 1,
    justifyContent: 'center',
    padding: spacing.base,
    gap: spacing.lg,
  },
  brandBlock: {
    alignItems: 'center',
    gap: spacing.xs,
  },
  brandTitle: {
    fontFamily: fonts.bold,
    fontSize: 24,
    color: colors.primary,
  },
  brandSub: {
    fontFamily: fonts.regular,
    fontSize: 14,
    color: colors.textSecondary,
  },
  card: {
    gap: spacing.base,
    padding: spacing.lg,
  },
  heading: {
    fontFamily: fonts.bold,
    fontSize: 18,
    color: colors.textPrimary,
  },
  errorBox: {
    backgroundColor: colors.dangerSurface,
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: 12,
    padding: spacing.md,
  },
  errorText: {
    fontFamily: fonts.medium,
    fontSize: 13,
    color: colors.danger,
  },
  forgotLink: {
    alignSelf: 'flex-end',
    paddingVertical: spacing.xs,
  },
  forgotText: {
    fontFamily: fonts.semiBold,
    fontSize: 13,
    color: colors.primary,
  },
});
