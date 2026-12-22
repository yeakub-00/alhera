import type { StudentPayload, StudentStatus } from '@/types/student';
import { bdtToPaisa } from '@/utils/currency';
import { studentSchema } from '@/validation/studentSchema';

export interface MobileCsvResult {
  readonly validPayloads: StudentPayload[];
  readonly invalidRowNumbers: number[];
  readonly error: string | null;
}

function parseRows(raw: string): string[][] {
  const clean = raw.replace(/^\uFEFF/, '');
  return clean
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) =>
      line
        .split(/,(?=(?:(?:[^"]*"){2})*[^"]*$)/)
        .map((cell) => cell.trim().replace(/^"|"$/g, '').replace(/""/g, '"'))
    );
}

function parseStatus(val: string): StudentStatus {
  const lower = val.trim().toLowerCase();
  if (lower === 'inactive' || lower === 'নিষ্ক্রিয়') return 'inactive';
  if (lower === 'transferred' || lower === 'বদলি') return 'transferred';
  return 'active';
}

export function parseStudentsCsvForMobile(csvText: string): MobileCsvResult {
  const rows = parseRows(csvText);
  if (rows.length < 2) {
    return {
      validPayloads: [],
      invalidRowNumbers: [],
      error: 'CSV ফাইলে হেডারসহ কমপক্ষে একজন শিক্ষার্থীর তথ্য থাকতে হবে।',
    };
  }
  if (rows.length - 1 > 600) {
    return {
      validPayloads: [],
      invalidRowNumbers: [],
      error: 'একবারে সর্বোচ্চ ৬০০ জন শিক্ষার্থী আমদানি করা যাবে।',
    };
  }

  const validPayloads: StudentPayload[] = [];
  const invalidRowNumbers: number[] = [];
  const today = new Date().toISOString().slice(0, 10);

  for (let i = 1; i < rows.length; i += 1) {
    const r = rows[i] ?? [];
    const parsed = studentSchema.safeParse({
      fullNameBn: r[0] ?? '',
      fatherNameBn: r[1] ?? '',
      guardianPhone: r[2] ?? '',
      classNameBn: r[3] ?? '',
      sectionNameBn: r[4] ?? '',
      admissionDate: r[5] && /^\d{4}-\d{2}-\d{2}$/.test(r[5]) ? r[5] : today,
      status: parseStatus(r[6] ?? 'active'),
      isResidential: ['true', 'yes', '1', 'হ্যাঁ'].includes((r[7] ?? '').toLowerCase()),
      monthlyFeeTaka: Number(r[8] ?? 0) || 0,
      boardingFeeTaka: Number(r[9] ?? 0) || 0,
      waiverTaka: Number(r[10] ?? 0) || 0,
    });

    if (parsed.success) {
      validPayloads.push({
        fullNameBn: parsed.data.fullNameBn,
        fatherNameBn: parsed.data.fatherNameBn,
        guardianPhone: parsed.data.guardianPhone,
        classNameBn: parsed.data.classNameBn,
        sectionNameBn: parsed.data.sectionNameBn ?? '',
        admissionDate: parsed.data.admissionDate,
        status: parsed.data.status,
        isResidential: parsed.data.isResidential,
        customMonthlyFeePaisa: bdtToPaisa(parsed.data.monthlyFeeTaka),
        customBoardingFeePaisa: bdtToPaisa(parsed.data.boardingFeeTaka),
        waiverPaisa: bdtToPaisa(parsed.data.waiverTaka),
      });
    } else {
      invalidRowNumbers.push(i + 1);
    }
  }

  return { validPayloads, invalidRowNumbers, error: null };
}
