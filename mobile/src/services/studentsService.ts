import { supabase } from '@/lib/supabase';
import type { StudentPayload, StudentRecord, StudentStatus } from '@/types/student';

interface StudentRow {
  id: string;
  student_code: string;
  full_name_bn: string;
  father_name_bn: string | null;
  guardian_name_bn: string;
  guardian_phone: string;
  class_name_bn: string;
  section_name_bn: string | null;
  admission_date: string | null;
  status: StudentStatus | null;
  is_archived: boolean | null;
  is_residential: boolean;
  custom_monthly_fee_paisa: number;
  custom_boarding_fee_paisa: number;
  waiver_paisa: number;
  is_active: boolean;
}

const SELECT_COLUMNS =
  'id, student_code, full_name_bn, father_name_bn, guardian_name_bn, guardian_phone, class_name_bn, section_name_bn, admission_date, status, is_archived, is_residential, custom_monthly_fee_paisa, custom_boarding_fee_paisa, waiver_paisa, is_active';

function toRecord(row: StudentRow, counts: Map<string, number>): StudentRecord {
  const count = counts.get(row.id) ?? 0;
  return {
    id: row.id,
    studentCode: row.student_code,
    fullNameBn: row.full_name_bn,
    fatherNameBn: row.father_name_bn || row.guardian_name_bn || '',
    guardianPhone: row.guardian_phone,
    classNameBn: row.class_name_bn,
    sectionNameBn: row.section_name_bn ?? '',
    admissionDate: row.admission_date ?? new Date().toISOString().slice(0, 10),
    status: row.status ?? (row.is_active ? 'active' : 'inactive'),
    isArchived: Boolean(row.is_archived),
    isResidential: Boolean(row.is_residential),
    customMonthlyFeePaisa: Number(row.custom_monthly_fee_paisa ?? 0),
    customBoardingFeePaisa: Number(row.custom_boarding_fee_paisa ?? 0),
    waiverPaisa: Number(row.waiver_paisa ?? 0),
    hasFinancialHistory: count > 0,
    financialRecordCount: count,
  };
}

export async function fetchStudents(): Promise<StudentRecord[]> {
  const [studentsRes, paymentsRes, invoicesRes] = await Promise.all([
    supabase.from('students').select(SELECT_COLUMNS).order('created_at', { ascending: false }),
    supabase.from('payments').select('student_id'),
    supabase.from('monthly_invoices').select('student_id'),
  ]);

  if (studentsRes.error) {
    throw new Error('শিক্ষার্থী তালিকা লোড করতে সমস্যা হয়েছে।');
  }

  const counts = new Map<string, number>();
  for (const p of (paymentsRes.data ?? []) as Array<{ student_id: string }>) {
    counts.set(p.student_id, (counts.get(p.student_id) ?? 0) + 1);
  }
  for (const inv of (invoicesRes.data ?? []) as Array<{ student_id: string }>) {
    counts.set(inv.student_id, (counts.get(inv.student_id) ?? 0) + 1);
  }

  return ((studentsRes.data ?? []) as StudentRow[]).map((row) => toRecord(row, counts));
}

export async function createStudentRecord(payload: StudentPayload): Promise<StudentRecord> {
  const { data, error } = await supabase
    .from('students')
    .insert({
      student_code: '', // PostgreSQL trigger auto-generates unique MFM-YYYY-NNNN
      full_name_bn: payload.fullNameBn,
      father_name_bn: payload.fatherNameBn,
      guardian_name_bn: payload.fatherNameBn,
      guardian_phone: payload.guardianPhone,
      class_name_bn: payload.classNameBn,
      section_name_bn: payload.sectionNameBn,
      admission_date: payload.admissionDate,
      status: payload.status,
      is_residential: payload.isResidential,
      custom_monthly_fee_paisa: payload.customMonthlyFeePaisa,
      custom_boarding_fee_paisa: payload.customBoardingFeePaisa,
      waiver_paisa: payload.waiverPaisa,
      is_archived: false,
    })
    .select(SELECT_COLUMNS)
    .single<StudentRow>();

  if (error || !data) {
    throw new Error(error?.message ?? 'শিক্ষার্থী সংরক্ষণ করা যায়নি।');
  }
  return toRecord(data, new Map());
}

export async function updateStudentRecord(
  id: string,
  payload: StudentPayload
): Promise<StudentRecord> {
  const { data, error } = await supabase
    .from('students')
    .update({
      full_name_bn: payload.fullNameBn,
      father_name_bn: payload.fatherNameBn,
      guardian_name_bn: payload.fatherNameBn,
      guardian_phone: payload.guardianPhone,
      class_name_bn: payload.classNameBn,
      section_name_bn: payload.sectionNameBn,
      admission_date: payload.admissionDate,
      status: payload.status,
      is_residential: payload.isResidential,
      custom_monthly_fee_paisa: payload.customMonthlyFeePaisa,
      custom_boarding_fee_paisa: payload.customBoardingFeePaisa,
      waiver_paisa: payload.waiverPaisa,
    })
    .eq('id', id)
    .select(SELECT_COLUMNS)
    .single<StudentRow>();

  if (error || !data) {
    throw new Error(error?.message ?? 'শিক্ষার্থীর তথ্য হালনাগাদ করা যায়নি।');
  }
  return toRecord(data, new Map());
}

export async function archiveStudentRecord(id: string, archive: boolean): Promise<void> {
  const { error } = await supabase.rpc('archive_student_tx', {
    p_student_id: id,
    p_archive: archive,
  });
  if (error) {
    throw new Error(error.message);
  }
}

export async function deleteStudentRecord(student: StudentRecord): Promise<void> {
  if (student.hasFinancialHistory) {
    throw new Error(
      'আর্থিক লেনদেন থাকা শিক্ষার্থীকে মুছে ফেলা যাবে না। অনুগ্রহ করে আর্কাইভ করুন।'
    );
  }
  const { error } = await supabase.from('students').delete().eq('id', student.id);
  if (error) {
    throw new Error(error.message);
  }
}

export async function bulkImportStudents(payloads: StudentPayload[]): Promise<number> {
  const rows = payloads.map((p) => ({
    full_name_bn: p.fullNameBn,
    father_name_bn: p.fatherNameBn,
    guardian_name_bn: p.fatherNameBn,
    guardian_phone: p.guardianPhone,
    class_name_bn: p.classNameBn,
    section_name_bn: p.sectionNameBn,
    admission_date: p.admissionDate,
    status: p.status,
    is_residential: p.isResidential,
    custom_monthly_fee_paisa: p.customMonthlyFeePaisa,
    custom_boarding_fee_paisa: p.customBoardingFeePaisa,
    waiver_paisa: p.waiverPaisa,
  }));

  const { data, error } = await supabase.rpc('bulk_import_students_tx', { p_rows: rows });
  if (error) {
    throw new Error(error.message);
  }
  return Array.isArray(data) ? data.length : payloads.length;
}
