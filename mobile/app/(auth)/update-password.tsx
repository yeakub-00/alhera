import { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useAuth } from '@/auth/AuthContext';
import { AppButton, AppCard, AppInput } from '@/components/ui';
import { colors, fonts, spacing } from '@/theme';

const schema = z
  .object({
    password: z.string().min(8, 'নতুন পাসওয়ার্ড কমপক্ষে ৮ অক্ষরের হতে হবে'),
    confirmPassword: z.string().min(1, 'পাসওয়ার্ডটি পুনরায় লিখুন'),
  })
  .refine((data) => data.password === data.confirmPassword, {
    path: ['confirmPassword'],
    message: 'দুটি পাসওয়ার্ড মেলেনি',
  });

export default function UpdatePasswordScreen() {
  const { updatePassword } = useAuth();
  const router = useRouter();
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const {
    control,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<z.infer<typeof schema>>({
    resolver: zodResolver(schema),
    defaultValues: { password: '', confirmPassword: '' },
  });

  const onSubmit = async (values: z.infer<typeof schema>) => {
    setErrorMsg(null);
    try {
      await updatePassword(values.password);
      router.replace('/(tabs)');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'পাসওয়ার্ড পরিবর্তন করা যায়নি।');
    }
  };

  return (
    <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
      <AppCard style={styles.card}>
        <Text style={styles.title}>নতুন পাসওয়ার্ড সেট করুন</Text>

        {errorMsg ? (
          <View style={styles.errorBox}>
            <Text style={styles.errorText}>{errorMsg}</Text>
          </View>
        ) : null}

        <Controller
          control={control}
          name="password"
          render={({ field }) => (
            <AppInput
              label="নতুন পাসওয়ার্ড"
              secureTextEntry
              placeholder="কমপক্ষে ৮ অক্ষর"
              value={field.value}
              onChangeText={field.onChange}
              error={errors.password?.message}
            />
          )}
        />

        <Controller
          control={control}
          name="confirmPassword"
          render={({ field }) => (
            <AppInput
              label="নতুন পাসওয়ার্ড নিশ্চিত করুন"
              secureTextEntry
              placeholder="পুনরায় লিখুন"
              value={field.value}
              onChangeText={field.onChange}
              error={errors.confirmPassword?.message}
            />
          )}
        />

        <AppButton
          label="পাসওয়ার্ড হালনাগাদ করুন"
          isLoading={isSubmitting}
          onPress={handleSubmit(onSubmit)}
        />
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
});
