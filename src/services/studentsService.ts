import { assertPermission } from '../auth/permissions';
import { getAccessToken } from '../auth/tokenMemory';
import { supabase } from '../lib/supabase';
import type {
  StudentCreatePayload,
  StudentFeeConfig,
  StudentStatus,
  StudentUpdatePayload,
  UserRole,
} from '../types';

interface SupabaseStudentRow {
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
  archived_at: string | null;
  is_residential: boolean;
  custom_monthly_fee_paisa: number;
  custom_boarding_fee_paisa: number;
  waiver_paisa: number;
  is_active: boolean;
}

function buildStudentApiHeaders(includeJson = true): Record<string, string> {
  const headers: Record<string, string> = {};
  if (includeJson) {
    headers['Content-Type'] = 'application/json';
  }
  const token = getAccessToken();
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

async function parseStudentApiResponse<T>(res: Response, fallbackMsg: string): Promise<T> {
  const payload = (await res.json().catch(() => ({}))) as { error?: string } & T;
  if (!res.ok) {
    throw new Error(
      payload.error ?? `${fallbackMsg} (সার্ভার ত্রুটি: ${res.status} — পুনরায় চেষ্টা করুন)`
    );
  }
  return payload;
}

function mapRowToStudent(
  row: SupabaseStudentRow,
  financialCounts: ReadonlyMap<string, number>
): StudentFeeConfig {
  const recordCount = financialCounts.get(row.id) ?? 0;
  const status: StudentStatus = row.status ?? (row.is_active ? 'active' : 'inactive');
  const isArchived = Boolean(row.is_archived);

  return {
    id: row.id,
    studentCode: row.student_code,
    fullNameBn: row.full_name_bn,
    fatherNameBn: row.father_name_bn || row.guardian_name_bn || '',
    guardianNameBn: row.guardian_name_bn || row.father_name_bn || '',
    guardianPhone: row.guardian_phone,
    classNameBn: row.class_name_bn,
    sectionNameBn: row.section_name_bn ?? '',
    admissionDate: row.admission_date ?? new Date().toISOString().slice(0, 10),
    status,
    isArchived,
    archivedAtIso: row.archived_at ?? null,
    isResidential: Boolean(row.is_residential),
    customMonthlyFeePaisa: Number(row.custom_monthly_fee_paisa ?? 0),
    customBoardingFeePaisa: Number(row.custom_boarding_fee_paisa ?? 0),
    waiverPaisa: Number(row.waiver_paisa ?? 0),
    isActive: status === 'active' && !isArchived,
    hasFinancialHistory: recordCount > 0,
    financialRecordCount: recordCount,
  };
}

function localizeDatabaseError(error: { message?: string; code?: string } | null): Error {
  const code = error?.code ?? '';
  const msg = error?.message ?? '';

  if (code === '23505') {
    return new Error('এই শিক্ষার্থী আইডি ইতিমধ্যে ব্যবহৃত হয়েছে। অনুগ্রহ করে পুনরায় চেষ্টা করুন।');
  }
  if (code === '42501') {
    return new Error('অনুমতি নেই: আপনার বর্তমান ভূমিকায় এই কার্যক্রম অনুমোদিত নয়।');
  }
  if (msg.includes('আর্থিক লেনদেন') || msg.includes('অনুমতি নেই')) {
    return new Error(msg);
  }
  return new Error('ডাটাবেস কার্যক্রম সম্পন্ন করতে সমস্যা হয়েছে। অনুগ্রহ করে পুনরায় চেষ্টা করুন।');
}

export async function listStudents(role: UserRole | null | undefined): Promise<StudentFeeConfig[]> {
  assertPermission(role, 'students:view');

  if (!supabase) {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 15000);
    let res: Response;
    try {
      res = await fetch('/api/students', {
        method: 'GET',
        headers: buildStudentApiHeaders(false),
        signal: controller.signal,
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        throw new Error('সার্ভার থেকে উত্তর আসতে দেরি হচ্ছে। আবার চেষ্টা করুন।');
      }
      throw new Error('সার্ভারের সাথে সংযোগ স্থাপন করা যায়নি। কিছুক্ষণ পর আবার চেষ্টা করুন।');
    } finally {
      window.clearTimeout(timer);
    }
    if (res.status >= 502 && res.status <= 504) {
      throw new Error('সার্ভার সাময়িকভাবে ব্যস্ত (502)। অনুগ্রহ করে পুনরায় চেষ্টা করুন।');
    }
    const data = await parseStudentApiResponse<{ students: StudentFeeConfig[] }>(
      res,
      'শিক্ষার্থী তালিকা লোড করা যায়নি।'
    );
    return data.students;
  }

  const [studentsRes, paymentsRes, invoicesRes] = await Promise.all([
    supabase
      .from('students')
      .select(
        'id, student_code, full_name_bn, father_name_bn, guardian_name_bn, guardian_phone, class_name_bn, section_name_bn, admission_date, status, is_archived, archived_at, is_residential, custom_monthly_fee_paisa, custom_boarding_fee_paisa, waiver_paisa, is_active'
      )
      .order('created_at', { ascending: false }),
    supabase.from('payments').select('student_id'),
    supabase.from('monthly_invoices').select('student_id'),
  ]);

  if (studentsRes.error) {
    throw localizeDatabaseError(studentsRes.error);
  }

  const counts = new Map<string, number>();
  for (const p of (paymentsRes.data ?? []) as Array<{ student_id: string }>) {
    counts.set(p.student_id, (counts.get(p.student_id) ?? 0) + 1);
  }
  for (const inv of (invoicesRes.data ?? []) as Array<{ student_id: string }>) {
    counts.set(inv.student_id, (counts.get(inv.student_id) ?? 0) + 1);
  }

  return ((studentsRes.data ?? []) as SupabaseStudentRow[]).map((row) =>
    mapRowToStudent(row, counts)
  );
}

export async function createStudent(
  role: UserRole | null | undefined,
  payload: StudentCreatePayload
): Promise<StudentFeeConfig> {
  assertPermission(role, 'students:manage');

  if (!supabase) {
    const res = await fetch('/api/students', {
      method: 'POST',
      headers: buildStudentApiHeaders(true),
      body: JSON.stringify(payload),
    });
    const data = await parseStudentApiResponse<{ student: StudentFeeConfig }>(
      res,
      'শিক্ষার্থী সংরক্ষণ করা যায়নি।'
    );
    return data.student;
  }

  const { data, error } = await supabase
    .from('students')
    .insert({
      student_code: '',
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
    .select(
      'id, student_code, full_name_bn, father_name_bn, guardian_name_bn, guardian_phone, class_name_bn, section_name_bn, admission_date, status, is_archived, archived_at, is_residential, custom_monthly_fee_paisa, custom_boarding_fee_paisa, waiver_paisa, is_active'
    )
    .single<SupabaseStudentRow>();

  if (error || !data) {
    throw localizeDatabaseError(error);
  }

  return mapRowToStudent(data, new Map());
}

export async function updateStudent(
  role: UserRole | null | undefined,
  payload: StudentUpdatePayload
): Promise<StudentFeeConfig> {
  assertPermission(role, 'students:manage');

  if (!supabase) {
    const res = await fetch(`/api/students/${encodeURIComponent(payload.id)}`, {
      method: 'PUT',
      headers: buildStudentApiHeaders(true),
      body: JSON.stringify(payload),
    });
    const data = await parseStudentApiResponse<{ student: StudentFeeConfig }>(
      res,
      'শিক্ষার্থীর তথ্য হালনাগাদ করা যায়নি।'
    );
    return data.student;
  }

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
    .eq('id', payload.id)
    .select(
      'id, student_code, full_name_bn, father_name_bn, guardian_name_bn, guardian_phone, class_name_bn, section_name_bn, admission_date, status, is_archived, archived_at, is_residential, custom_monthly_fee_paisa, custom_boarding_fee_paisa, waiver_paisa, is_active'
    )
    .single<SupabaseStudentRow>();

  if (error || !data) {
    throw localizeDatabaseError(error);
  }

  return mapRowToStudent(data, new Map());
}

export async function archiveStudent(
  role: UserRole | null | undefined,
  studentId: string,
  archive: boolean
): Promise<StudentFeeConfig> {
  assertPermission(role, 'students:manage');

  if (!supabase) {
    const res = await fetch(`/api/students/${encodeURIComponent(studentId)}/archive`, {
      method: 'POST',
      headers: buildStudentApiHeaders(true),
      body: JSON.stringify({ archive }),
    });
    const data = await parseStudentApiResponse<{ student: StudentFeeConfig }>(
      res,
      'শিক্ষার্থীর আর্কাইভ অবস্থা পরিবর্তন করা যায়নি।'
    );
    return data.student;
  }

  const { data, error } = await supabase.rpc('archive_student_tx', {
    p_student_id: studentId,
    p_archive: archive,
  });

  if (error || !data) {
    throw localizeDatabaseError(error);
  }

  return mapRowToStudent(data as SupabaseStudentRow, new Map());
}

export async function deleteStudentWithoutHistory(
  role: UserRole | null | undefined,
  student: StudentFeeConfig
): Promise<void> {
  assertPermission(role, 'students:manage');

  if (student.hasFinancialHistory) {
    throw new Error(
      'আর্থিক লেনদেন বা মাসিক বিল থাকা শিক্ষার্থীকে মুছে ফেলা যাবে না। অনুগ্রহ করে আর্কাইভ করুন।'
    );
  }

  if (!supabase) {
    const res = await fetch(`/api/students/${encodeURIComponent(student.id)}`, {
      method: 'DELETE',
      headers: buildStudentApiHeaders(false),
    });
    await parseStudentApiResponse<{ ok: boolean }>(res, 'শিক্ষার্থী মুছে ফেলা যায়নি।');
    return;
  }

  const { error } = await supabase.from('students').delete().eq('id', student.id);
  if (error) {
    throw localizeDatabaseError(error);
  }
}

export interface BulkImportStudentsResult {
  students: StudentFeeConfig[];
  createdCount: number;
  updatedCount: number;
}

export async function importStudentsFromCsv(
  role: UserRole | null | undefined,
  payloads: readonly StudentCreatePayload[]
): Promise<BulkImportStudentsResult> {
  assertPermission(role, 'students:manage');

  if (payloads.length === 0) {
    throw new Error('আমদানির জন্য কোনো বৈধ শিক্ষার্থীর তথ্য পাওয়া যায়নি।');
  }

  if (!supabase) {
    const res = await fetch('/api/students/bulk-import', {
      method: 'POST',
      headers: buildStudentApiHeaders(true),
      body: JSON.stringify({ students: payloads }),
    });
    const data = await parseStudentApiResponse<{
      students: StudentFeeConfig[];
      createdCount?: number;
      updatedCount?: number;
    }>(res, 'শিক্ষার্থী তালিকা আমদানি করা যায়নি।');
    return {
      students: data.students,
      createdCount: data.createdCount ?? data.students.length,
      updatedCount: data.updatedCount ?? 0,
    };
  }

  const rpcRows = payloads.map((p) => ({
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

  const { data, error } = await supabase.rpc('bulk_import_students_tx', {
    p_rows: rpcRows,
  });

  if (error) {
    throw localizeDatabaseError(error);
  }

  const students = ((data ?? []) as SupabaseStudentRow[]).map((row) =>
    mapRowToStudent(row, new Map())
  );
  return { students, createdCount: students.length, updatedCount: 0 };
}
