import { useMemo, useState } from 'react';
import {
  Alert,
  FlatList,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/auth/AuthContext';
import { hasPermission } from '@/auth/permissions';
import { StudentFormModal } from '@/components/students/StudentFormModal';
import {
  AppButton,
  AppCard,
  AppInput,
  EmptyView,
  ErrorView,
  LoadingView,
} from '@/components/ui';
import {
  archiveStudentRecord,
  bulkImportStudents,
  createStudentRecord,
  deleteStudentRecord,
  fetchStudents,
  updateStudentRecord,
} from '@/services/studentsService';
import { colors, fonts, radii, spacing } from '@/theme';
import type { StudentPayload, StudentRecord, StudentStatus } from '@/types/student';
import { formatBDT, toBengaliDigits } from '@/utils/currency';
import { parseStudentsCsvForMobile } from '@/utils/studentCsv';
import { MADRASA_CLASSES, STUDENT_STATUS_LABELS } from '@/validation/studentSchema';

type StatusFilter = 'all' | StudentStatus | 'archived';

const STATUS_FILTERS: readonly { key: StatusFilter; label: string }[] = [
  { key: 'all', label: 'সকল' },
  { key: 'active', label: 'সক্রিয়' },
  { key: 'inactive', label: 'নিষ্ক্রিয়' },
  { key: 'transferred', label: 'বদলি' },
  { key: 'archived', label: 'আর্কাইভ' },
];

export default function StudentsTabScreen() {
  const { profile } = useAuth();
  const qc = useQueryClient();
  const canManage = hasPermission(profile?.role, 'students:manage');

  const [search, setSearch] = useState('');
  const [selectedClass, setSelectedClass] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [detailStudent, setDetailStudent] = useState<StudentRecord | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editingStudent, setEditingStudent] = useState<StudentRecord | null>(null);

  const studentsQuery = useQuery({
    queryKey: ['mobile-students'],
    queryFn: fetchStudents,
  });

  const refresh = () => qc.invalidateQueries({ queryKey: ['mobile-students'] });

  const createMut = useMutation({
    mutationFn: createStudentRecord,
    onSuccess: async () => {
      setFormOpen(false);
      await refresh();
    },
    onError: (err) => Alert.alert('ত্রুটি', err instanceof Error ? err.message : 'সংরক্ষণ ব্যর্থ'),
  });

  const updateMut = useMutation({
    mutationFn: (v: { id: string; payload: StudentPayload }) => updateStudentRecord(v.id, v.payload),
    onSuccess: async () => {
      setFormOpen(false);
      setEditingStudent(null);
      await refresh();
    },
    onError: (err) => Alert.alert('ত্রুটি', err instanceof Error ? err.message : 'হালনাগাদ ব্যর্থ'),
  });

  const archiveMut = useMutation({
    mutationFn: (v: { id: string; archive: boolean }) => archiveStudentRecord(v.id, v.archive),
    onSuccess: async () => {
      setDetailStudent(null);
      await refresh();
    },
    onError: (err) => Alert.alert('ত্রুটি', err instanceof Error ? err.message : 'ব্যর্থ হয়েছে'),
  });

  const deleteMut = useMutation({
    mutationFn: deleteStudentRecord,
    onSuccess: async () => {
      setDetailStudent(null);
      await refresh();
    },
    onError: (err) => Alert.alert('মুছে ফেলা যাবে না', err instanceof Error ? err.message : 'ব্যর্থ'),
  });

  const importMut = useMutation({
    mutationFn: bulkImportStudents,
    onSuccess: async (count) => {
      Alert.alert('সফল', `${toBengaliDigits(count)} জন শিক্ষার্থী CSV থেকে আমদানি হয়েছে।`);
      await refresh();
    },
    onError: (err) => Alert.alert('আমদানি ব্যর্থ', err instanceof Error ? err.message : 'ত্রুটি'),
  });

  const handlePickCsv = async () => {
    const result = await DocumentPicker.getDocumentAsync({
      type: ['text/csv', 'text/comma-separated-values', '*/*'],
      copyToCacheDirectory: true,
    });
    if (result.canceled || !result.assets?.[0]) return;
    const content = await FileSystem.readAsStringAsync(result.assets[0].uri, {
      encoding: FileSystem.EncodingType.UTF8,
    });
    const parsed = parseStudentsCsvForMobile(content);
    if (parsed.error || parsed.validPayloads.length === 0) {
      Alert.alert('CSV ত্রুটি', parsed.error ?? 'কোনো বৈধ শিক্ষার্থী পাওয়া যায়নি।');
      return;
    }
    importMut.mutate(parsed.validPayloads);
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (studentsQuery.data ?? []).filter((s) => {
      if (statusFilter === 'archived') {
        if (!s.isArchived) return false;
      } else {
        if (s.isArchived) return false;
        if (statusFilter !== 'all' && s.status !== statusFilter) return false;
      }
      if (selectedClass !== 'all' && s.classNameBn !== selectedClass) return false;
      if (!q) return true;
      return (
        s.fullNameBn.toLowerCase().includes(q) ||
        s.studentCode.toLowerCase().includes(q) ||
        s.guardianPhone.includes(q)
      );
    });
  }, [studentsQuery.data, search, selectedClass, statusFilter]);

  return (
    <View style={styles.screen}>
      <View style={styles.toolbar}>
        <AppInput
          label="শিক্ষার্থী অনুসন্ধান"
          placeholder="নাম বা আইডি (MFM-2026-1001)..."
          value={search}
          onChangeText={setSearch}
        />

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterRow}>
          {STATUS_FILTERS.map((opt) => (
            <Pressable
              key={opt.key}
              onPress={() => setStatusFilter(opt.key)}
              style={[styles.filterTab, statusFilter === opt.key && styles.filterTabActive]}
            >
              <Text style={[styles.filterText, statusFilter === opt.key && styles.filterTextActive]}>
                {opt.label}
              </Text>
            </Pressable>
          ))}
        </ScrollView>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterRow}>
          <Pressable
            onPress={() => setSelectedClass('all')}
            style={[styles.filterTab, selectedClass === 'all' && styles.filterTabActive]}
          >
            <Text style={[styles.filterText, selectedClass === 'all' && styles.filterTextActive]}>
              সকল শ্রেণি
            </Text>
          </Pressable>
          {MADRASA_CLASSES.map((cls) => (
            <Pressable
              key={cls}
              onPress={() => setSelectedClass(cls)}
              style={[styles.filterTab, selectedClass === cls && styles.filterTabActive]}
            >
              <Text style={[styles.filterText, selectedClass === cls && styles.filterTextActive]}>
                {cls}
              </Text>
            </Pressable>
          ))}
        </ScrollView>

        {canManage ? (
          <View style={styles.actionsRow}>
            <View style={{ flex: 1 }}>
              <AppButton
                label="নতুন শিক্ষার্থী"
                onPress={() => {
                  setEditingStudent(null);
                  setFormOpen(true);
                }}
              />
            </View>
            <View style={{ flex: 1 }}>
              <AppButton
                label="CSV আমদানি"
                variant="outline"
                isLoading={importMut.isPending}
                onPress={() => void handlePickCsv()}
              />
            </View>
          </View>
        ) : null}
      </View>

      {studentsQuery.isPending ? (
        <LoadingView message="শিক্ষার্থী তালিকা লোড হচ্ছে..." />
      ) : studentsQuery.isError ? (
        <ErrorView onRetry={() => void studentsQuery.refetch()} />
      ) : (
        <FlatList
          data={filtered}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.listContent}
          ListEmptyComponent={
            <EmptyView
              title="কোনো শিক্ষার্থী পাওয়া যায়নি"
              description="অনুসন্ধান পরিবর্তন করুন অথবা নতুন শিক্ষার্থী যোগ করুন।"
            />
          }
          renderItem={({ item }) => (
            <Pressable onPress={() => setDetailStudent(item)}>
              <AppCard style={styles.rowCard}>
                <View style={styles.rowHeader}>
                  <Text style={styles.studentName}>{item.fullNameBn}</Text>
                  <Text style={styles.feeAmount}>
                    {formatBDT(
                      Math.max(
                        0,
                        item.customMonthlyFeePaisa + item.customBoardingFeePaisa - item.waiverPaisa
                      )
                    )}
                  </Text>
                </View>
                <Text style={styles.rowMeta}>
                  {item.studentCode} · পিতা: {item.fatherNameBn} · {item.classNameBn}
                </Text>
                <Text style={styles.rowMeta}>
                  মোবাইল: {toBengaliDigits(item.guardianPhone)} · ভর্তি: {item.admissionDate} ·{' '}
                  {item.isArchived ? 'আর্কাইভ' : STUDENT_STATUS_LABELS[item.status]}
                </Text>
              </AppCard>
            </Pressable>
          )}
        />
      )}

      {/* Student Details Modal */}
      <Modal
        visible={Boolean(detailStudent)}
        animationType="slide"
        onRequestClose={() => setDetailStudent(null)}
      >
        {detailStudent ? (
          <ScrollView contentContainerStyle={styles.detailContainer}>
            <AppCard style={styles.detailCard}>
              <Text style={styles.detailTitle}>{detailStudent.fullNameBn}</Text>
              <Text style={styles.rowMeta}>শিক্ষার্থী আইডি: {detailStudent.studentCode}</Text>
              <Text style={styles.rowMeta}>পিতার নাম: {detailStudent.fatherNameBn}</Text>
              <Text style={styles.rowMeta}>
                অভিভাবকের মোবাইল: {toBengaliDigits(detailStudent.guardianPhone)}
              </Text>
              <Text style={styles.rowMeta}>শ্রেণি: {detailStudent.classNameBn}</Text>
              <Text style={styles.rowMeta}>ভর্তির তারিখ: {detailStudent.admissionDate}</Text>
              <Text style={styles.rowMeta}>
                অবস্থা:{' '}
                {detailStudent.isArchived
                  ? 'আর্কাইভকৃত'
                  : STUDENT_STATUS_LABELS[detailStudent.status]}
              </Text>
              {detailStudent.hasFinancialHistory ? (
                <Text style={styles.notice}>
                  আর্থিক ইতিহাস থাকায় এই শিক্ষার্থী মুছে ফেলা যাবে না; প্রয়োজনে আর্কাইভ করুন।
                </Text>
              ) : null}

              {canManage ? (
                <View style={{ gap: spacing.sm, marginTop: spacing.md }}>
                  <AppButton
                    label="সম্পাদনা করুন"
                    onPress={() => {
                      const target = detailStudent;
                      setDetailStudent(null);
                      setEditingStudent(target);
                      setFormOpen(true);
                    }}
                  />
                  <AppButton
                    label={detailStudent.isArchived ? 'আর্কাইভ থেকে পুনরুদ্ধার' : 'আর্কাইভ করুন'}
                    variant="outline"
                    isLoading={archiveMut.isPending}
                    onPress={() =>
                      archiveMut.mutate({ id: detailStudent.id, archive: !detailStudent.isArchived })
                    }
                  />
                  {!detailStudent.hasFinancialHistory ? (
                    <AppButton
                      label="মুছে ফেলুন"
                      variant="danger"
                      isLoading={deleteMut.isPending}
                      onPress={() => deleteMut.mutate(detailStudent)}
                    />
                  ) : null}
                </View>
              ) : null}

              <AppButton
                label="বন্ধ করুন"
                variant="outline"
                onPress={() => setDetailStudent(null)}
              />
            </AppCard>
          </ScrollView>
        ) : null}
      </Modal>

      <StudentFormModal
        visible={formOpen}
        editingStudent={editingStudent}
        isSubmitting={createMut.isPending || updateMut.isPending}
        onClose={() => {
          setFormOpen(false);
          setEditingStudent(null);
        }}
        onSubmit={(payload) => {
          if (editingStudent) {
            updateMut.mutate({ id: editingStudent.id, payload });
          } else {
            createMut.mutate(payload);
          }
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  toolbar: { padding: spacing.base, gap: spacing.sm, backgroundColor: colors.surface, borderBottomWidth: 1, borderBottomColor: colors.border },
  filterRow: { gap: spacing.sm, paddingVertical: 2 },
  filterTab: {
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
    borderRadius: radii.md,
    backgroundColor: colors.surfaceSubtle,
  },
  filterTabActive: { backgroundColor: colors.primaryTint },
  filterText: { fontFamily: fonts.medium, fontSize: 12, color: colors.textSecondary },
  filterTextActive: { color: colors.primary, fontFamily: fonts.semiBold },
  actionsRow: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.xs },
  listContent: { padding: spacing.base, gap: spacing.sm },
  rowCard: { gap: 4 },
  rowHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: spacing.sm },
  studentName: { fontFamily: fonts.bold, fontSize: 15, color: colors.textPrimary, flex: 1 },
  feeAmount: { fontFamily: fonts.bold, fontSize: 14, color: colors.primary },
  rowMeta: { fontFamily: fonts.regular, fontSize: 12, color: colors.textSecondary },
  detailContainer: { padding: spacing.base, backgroundColor: colors.background, flexGrow: 1 },
  detailCard: { gap: spacing.sm, padding: spacing.lg },
  detailTitle: { fontFamily: fonts.bold, fontSize: 18, color: colors.textPrimary },
  notice: { fontFamily: fonts.medium, fontSize: 12, color: colors.primary, marginTop: spacing.xs },
});
