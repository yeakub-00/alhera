import { useEffect } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { AppButton, AppInput } from '@/components/ui';
import { colors, fonts, radii, spacing } from '@/theme';
import type { StudentPayload, StudentRecord, StudentStatus } from '@/types/student';
import { bdtToPaisa } from '@/utils/currency';
import {
  MADRASA_CLASSES,
  STUDENT_STATUS_LABELS,
  studentSchema,
  type StudentSchemaValues,
} from '@/validation/studentSchema';

export interface StudentFormModalProps {
  visible: boolean;
  editingStudent: StudentRecord | null;
  isSubmitting: boolean;
  onClose: () => void;
  onSubmit: (payload: StudentPayload) => void;
}

const STATUSES: readonly StudentStatus[] = ['active', 'inactive', 'transferred'];

export function StudentFormModal({
  visible,
  editingStudent,
  isSubmitting,
  onClose,
  onSubmit,
}: StudentFormModalProps) {
  const {
    control,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<StudentSchemaValues>({
    resolver: zodResolver(studentSchema),
    defaultValues: {
      fullNameBn: '',
      fatherNameBn: '',
      guardianPhone: '',
      classNameBn: MADRASA_CLASSES[0],
      sectionNameBn: '',
      admissionDate: new Date().toISOString().slice(0, 10),
      status: 'active',
      monthlyFeeTaka: 1200,
      boardingFeeTaka: 0,
      waiverTaka: 0,
      isResidential: false,
    },
  });

  useEffect(() => {
    if (!visible) return;
    if (editingStudent) {
      reset({
        fullNameBn: editingStudent.fullNameBn,
        fatherNameBn: editingStudent.fatherNameBn,
        guardianPhone: editingStudent.guardianPhone,
        classNameBn: editingStudent.classNameBn,
        sectionNameBn: editingStudent.sectionNameBn,
        admissionDate: editingStudent.admissionDate,
        status: editingStudent.status,
        monthlyFeeTaka: editingStudent.customMonthlyFeePaisa / 100,
        boardingFeeTaka: editingStudent.customBoardingFeePaisa / 100,
        waiverTaka: editingStudent.waiverPaisa / 100,
        isResidential: editingStudent.isResidential,
      });
    } else {
      reset({
        fullNameBn: '',
        fatherNameBn: '',
        guardianPhone: '',
        classNameBn: MADRASA_CLASSES[0],
        sectionNameBn: '',
        admissionDate: new Date().toISOString().slice(0, 10),
        status: 'active',
        monthlyFeeTaka: 1200,
        boardingFeeTaka: 0,
        waiverTaka: 0,
        isResidential: false,
      });
    }
  }, [visible, editingStudent, reset]);

  const handleValid = (values: StudentSchemaValues) => {
    onSubmit({
      fullNameBn: values.fullNameBn,
      fatherNameBn: values.fatherNameBn,
      guardianPhone: values.guardianPhone,
      classNameBn: values.classNameBn,
      sectionNameBn: values.sectionNameBn ?? '',
      admissionDate: values.admissionDate,
      status: values.status,
      isResidential: values.isResidential,
      customMonthlyFeePaisa: bdtToPaisa(values.monthlyFeeTaka),
      customBoardingFeePaisa: bdtToPaisa(values.boardingFeeTaka),
      waiverPaisa: bdtToPaisa(values.waiverTaka),
    });
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={styles.screen}>
        <View style={styles.header}>
          <Text style={styles.headerTitle}>
            {editingStudent ? 'শিক্ষার্থীর তথ্য সম্পাদনা' : 'নতুন শিক্ষার্থী নিবন্ধন'}
          </Text>
          <Pressable onPress={onClose} style={styles.closeBtn}>
            <Text style={styles.closeText}>বন্ধ</Text>
          </Pressable>
        </View>

        <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
          <Controller
            control={control}
            name="fullNameBn"
            render={({ field }) => (
              <AppInput
                label="শিক্ষার্থীর নাম *"
                placeholder="পূর্ণ নাম লিখুন"
                value={field.value}
                onChangeText={field.onChange}
                error={errors.fullNameBn?.message}
              />
            )}
          />

          <Controller
            control={control}
            name="fatherNameBn"
            render={({ field }) => (
              <AppInput
                label="পিতার নাম *"
                placeholder="পিতার পূর্ণ নাম লিখুন"
                value={field.value}
                onChangeText={field.onChange}
                error={errors.fatherNameBn?.message}
              />
            )}
          />

          <Controller
            control={control}
            name="guardianPhone"
            render={({ field }) => (
              <AppInput
                label="অভিভাবকের মোবাইল নম্বর *"
                keyboardType="phone-pad"
                placeholder="০১৭XXXXXXXX"
                value={field.value}
                onChangeText={field.onChange}
                error={errors.guardianPhone?.message}
              />
            )}
          />

          <Controller
            control={control}
            name="classNameBn"
            render={({ field }) => (
              <View style={styles.group}>
                <Text style={styles.label}>শ্রেণি / বিভাগ *</Text>
                <View style={styles.chipRow}>
                  {MADRASA_CLASSES.map((cls) => (
                    <Pressable
                      key={cls}
                      onPress={() => field.onChange(cls)}
                      style={[styles.chip, field.value === cls && styles.chipActive]}
                    >
                      <Text style={[styles.chipText, field.value === cls && styles.chipTextActive]}>
                        {cls}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              </View>
            )}
          />

          <Controller
            control={control}
            name="admissionDate"
            render={({ field }) => (
              <AppInput
                label="ভর্তির তারিখ (YYYY-MM-DD) *"
                placeholder="2026-01-15"
                value={field.value}
                onChangeText={field.onChange}
                error={errors.admissionDate?.message}
              />
            )}
          />

          <Controller
            control={control}
            name="status"
            render={({ field }) => (
              <View style={styles.group}>
                <Text style={styles.label}>অবস্থা *</Text>
                <View style={styles.chipRow}>
                  {STATUSES.map((st) => (
                    <Pressable
                      key={st}
                      onPress={() => field.onChange(st)}
                      style={[styles.chip, field.value === st && styles.chipActive]}
                    >
                      <Text style={[styles.chipText, field.value === st && styles.chipTextActive]}>
                        {STUDENT_STATUS_LABELS[st]}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              </View>
            )}
          />

          <Controller
            control={control}
            name="monthlyFeeTaka"
            render={({ field }) => (
              <AppInput
                label="মাসিক বেতন (৳)"
                prefixText="৳"
                keyboardType="numeric"
                value={String(field.value)}
                onChangeText={(txt) => field.onChange(Number(txt.replace(/[^0-9]/g, '')) || 0)}
                error={errors.monthlyFeeTaka?.message}
              />
            )}
          />

          <AppButton
            label={editingStudent ? 'পরিবর্তন সংরক্ষণ করুন' : 'শিক্ষার্থী সংরক্ষণ করুন'}
            isLoading={isSubmitting}
            onPress={handleSubmit(handleValid)}
          />
        </ScrollView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: spacing.base,
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  headerTitle: { fontFamily: fonts.bold, fontSize: 17, color: colors.textPrimary },
  closeBtn: { paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  closeText: { fontFamily: fonts.semiBold, fontSize: 14, color: colors.primary },
  body: { padding: spacing.base, gap: spacing.base, paddingBottom: spacing.xxl },
  group: { gap: spacing.sm },
  label: { fontFamily: fonts.medium, fontSize: 14, color: colors.textPrimary },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  chip: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radii.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  chipActive: { backgroundColor: colors.primaryTint, borderColor: colors.primary },
  chipText: { fontFamily: fonts.medium, fontSize: 13, color: colors.textSecondary },
  chipTextActive: { color: colors.primary, fontFamily: fonts.semiBold },
});
