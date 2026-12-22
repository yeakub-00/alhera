import type { StudentCreatePayload, StudentStatus } from '../types';
import { bdtToPaisa, normalizeNumericInput } from './currency';
import {
  bulkStudentRowSchema,
  MADRASA_CLASSES,
  normalizeBdMobileNumber,
} from '../validation/studentSchema';

export const MAX_CSV_FILE_BYTES = 5 * 1024 * 1024; // 5 MB (supports .xlsx / .xls / .csv)
export const MAX_CSV_IMPORT_ROWS = 600;

export interface ParsedCsvRowResult {
  readonly rowNumber: number;
  readonly rawName: string;
  readonly rawFatherName: string;
  readonly rawClass: string;
  readonly rawPhone: string;
  readonly rawMonthlyFee: string;
  readonly payload: StudentCreatePayload | null;
  readonly errors: readonly string[];
}

export interface CsvParseSummary {
  readonly totalRows: number;
  readonly validRows: readonly ParsedCsvRowResult[];
  readonly invalidRows: readonly ParsedCsvRowResult[];
  readonly fatalError: string | null;
}

export interface SpreadsheetImportDefaults {
  readonly defaultClassNameBn?: string;
  readonly defaultMonthlyFeeBdt?: string;
}

/**
 * RFC-4180 compliant CSV parser supporting UTF-8 Bengali text, quoted values, and CRLF/LF.
 */
function parseCsvMatrix(rawText: string): string[][] {
  const text = rawText.replace(/^\uFEFF/, ''); // Strip UTF-8 BOM
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentCell = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    const next = text[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        currentCell += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        currentCell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      currentRow.push(currentCell.trim());
      currentCell = '';
    } else if (ch === '\r' && next === '\n') {
      currentRow.push(currentCell.trim());
      if (currentRow.some((cell) => cell.length > 0)) {
        rows.push(currentRow);
      }
      currentRow = [];
      currentCell = '';
      i += 1;
    } else if (ch === '\n' || ch === '\r') {
      currentRow.push(currentCell.trim());
      if (currentRow.some((cell) => cell.length > 0)) {
        rows.push(currentRow);
      }
      currentRow = [];
      currentCell = '';
    } else {
      currentCell += ch;
    }
  }

  currentRow.push(currentCell.trim());
  if (currentRow.some((cell) => cell.length > 0)) {
    rows.push(currentRow);
  }

  return rows;
}

type CanonicalField =
  | 'fullNameBn'
  | 'fatherNameBn'
  | 'guardianPhone'
  | 'classNameBn'
  | 'sectionNameBn'
  | 'admissionDate'
  | 'status'
  | 'isResidential'
  | 'customMonthlyFee'
  | 'customBoardingFee'
  | 'waiver';

const HEADER_ALIASES: Record<string, CanonicalField> = {
  student_name: 'fullNameBn',
  'student name': 'fullNameBn',
  name: 'fullNameBn',
  full_name: 'fullNameBn',
  'full name': 'fullNameBn',
  full_name_bn: 'fullNameBn',
  'শিক্ষার্থীর নাম': 'fullNameBn',
  'শিক্ষার্থীর পূর্ণ নাম': 'fullNameBn',
  'ছাত্রের নাম': 'fullNameBn',
  'নাম': 'fullNameBn',
  father_name: 'fatherNameBn',
  'father name': 'fatherNameBn',
  father_name_bn: 'fatherNameBn',
  fathers_name: 'fatherNameBn',
  "father's name": 'fatherNameBn',
  father: 'fatherNameBn',
  'পিতার নাম': 'fatherNameBn',
  'বাবার নাম': 'fatherNameBn',
  'পিতা': 'fatherNameBn',
  guardian_phone: 'guardianPhone',
  'guardian phone': 'guardianPhone',
  phone: 'guardianPhone',
  'phone number': 'guardianPhone',
  mobile: 'guardianPhone',
  'mobile number': 'guardianPhone',
  number: 'guardianPhone',
  contact: 'guardianPhone',
  'পিতা বা মাতার মোবাইল': 'guardianPhone',
  'পিতা/মাতার নম্বর': 'guardianPhone',
  'অভিভাবকের মোবাইল': 'guardianPhone',
  'মোবাইল': 'guardianPhone',
  'মোবাইল নম্বর': 'guardianPhone',
  'ফোন': 'guardianPhone',
  'নম্বর': 'guardianPhone',
  class: 'classNameBn',
  class_name: 'classNameBn',
  'class name': 'classNameBn',
  class_name_bn: 'classNameBn',
  'শ্রেণি': 'classNameBn',
  'শ্রেণী': 'classNameBn',
  'ক্লাস': 'classNameBn',
  'বিভাগ': 'classNameBn',
  section: 'sectionNameBn',
  section_name: 'sectionNameBn',
  'শাখা': 'sectionNameBn',
  admission_date: 'admissionDate',
  'ভর্তির তারিখ': 'admissionDate',
  status: 'status',
  'অবস্থা': 'status',
  is_residential: 'isResidential',
  residential: 'isResidential',
  'আবাসিক': 'isResidential',
  monthly_fee: 'customMonthlyFee',
  'monthly fee': 'customMonthlyFee',
  fee: 'customMonthlyFee',
  tuition_fee: 'customMonthlyFee',
  'tuition fee': 'customMonthlyFee',
  'মাসিক ফি': 'customMonthlyFee',
  'মাসিক বেতন': 'customMonthlyFee',
  'বেতন': 'customMonthlyFee',
  boarding_fee: 'customBoardingFee',
  'আবাসিক ফি': 'customBoardingFee',
  waiver: 'waiver',
  'ছাড়': 'waiver',
};

function resolveHeaderField(rawHeader: string): CanonicalField | null {
  const trimmed = rawHeader.trim();
  const normalized = trimmed.toLowerCase().replace(/[\s_-]+/g, ' ');
  if (HEADER_ALIASES[trimmed]) return HEADER_ALIASES[trimmed];
  if (HEADER_ALIASES[trimmed.toLowerCase()]) return HEADER_ALIASES[trimmed.toLowerCase()];
  if (HEADER_ALIASES[normalized]) return HEADER_ALIASES[normalized];

  // Fuzzy keyword fallback for custom Excel headers
  if (normalized.includes('পিতা') || normalized.includes('বাবা') || normalized.includes('father')) {
    if (normalized.includes('নম্বর') || normalized.includes('মোবাইল') || normalized.includes('phone') || normalized.includes('mobile') || normalized.includes('number')) {
      return 'guardianPhone';
    }
    return 'fatherNameBn';
  }
  if (
    normalized.includes('মোবাইল') ||
    normalized.includes('নম্বর') ||
    normalized.includes('ফোন') ||
    normalized.includes('phone') ||
    normalized.includes('mobile') ||
    normalized.includes('number') ||
    normalized.includes('contact')
  ) {
    return 'guardianPhone';
  }
  if (
    normalized.includes('বেতন') ||
    normalized.includes('fee') ||
    normalized.includes('tuition') ||
    normalized.includes('tution')
  ) {
    return 'customMonthlyFee';
  }
  if (normalized.includes('শ্রেণি') || normalized.includes('শ্রেণী') || normalized.includes('class') || normalized.includes('ক্লাস')) {
    return 'classNameBn';
  }
  if (normalized.includes('নাম') || normalized.includes('name')) {
    return 'fullNameBn';
  }
  return null;
}

function sanitizeFormulaPrefix(value: string): string {
  const trimmed = value.trim();
  if (/^[=+\-@\t\r]/.test(trimmed)) {
    return trimmed.replace(/^[=+\-@\t\r]+/, '').trim();
  }
  return trimmed;
}

function normalizeStatus(raw: string): StudentStatus {
  const lower = raw.trim().toLowerCase();
  if (lower === 'inactive' || lower === 'নিষ্ক্রিয়') return 'inactive';
  if (lower === 'transferred' || lower === 'বদলি') return 'transferred';
  return 'active';
}

function normalizeDate(raw: string): string {
  const ascii = normalizeNumericInput(raw.replace(/[/-]/g, '-'));
  const parts = raw
    .trim()
    .replace(/[০-৯]/g, (d) => normalizeNumericInput(d))
    .split(/[/-]/);
  if (parts.length === 3) {
    if (parts[0].length === 4) {
      return `${parts[0]}-${parts[1].padStart(2, '0')}-${parts[2].padStart(2, '0')}`;
    }
    if (parts[2].length === 4) {
      return `${parts[2]}-${parts[1].padStart(2, '0')}-${parts[0].padStart(2, '0')}`;
    }
  }
  return ascii || new Date().toISOString().slice(0, 10);
}

function normalizeBoolean(raw: string): boolean {
  const lower = raw.trim().toLowerCase();
  return lower === 'true' || lower === 'yes' || lower === '1' || lower === 'হ্যাঁ' || lower === 'আবাসিক';
}

const CLASS_ALIAS_MAP: Readonly<Record<string, string>> = {
  প্লে: 'প্লে',
  play: 'প্লে',
  নার্সারি: 'নার্সারি',
  nursery: 'নার্সারি',
  '১': '১ম শ্রেণি',
  '১ম': '১ম শ্রেণি',
  '১ম শ্রেণি': '১ম শ্রেণি',
  '1': '১ম শ্রেণি',
  'class 1': '১ম শ্রেণি',
  '২': '২য় শ্রেণি',
  '২য়': '২য় শ্রেণি',
  '২য় শ্রেণি': '২য় শ্রেণি',
  '2': '২য় শ্রেণি',
  'class 2': '২য় শ্রেণি',
  '৩': '৩য় শ্রেণি',
  '৩য়': '৩য় শ্রেণি',
  '৩য় শ্রেণি': '৩য় শ্রেণি',
  '3': '৩য় শ্রেণি',
  'class 3': '৩য় শ্রেণি',
  '৪': '৪র্থ শ্রেণি',
  '৪র্থ': '৪র্থ শ্রেণি',
  '৪র্থ শ্রেণি': '৪র্থ শ্রেণি',
  '4': '৪র্থ শ্রেণি',
  'class 4': '৪র্থ শ্রেণি',
  '৫': '৫ম শ্রেণি',
  '৫ম': '৫ম শ্রেণি',
  '৫ম শ্রেণি': '৫ম শ্রেণি',
  '5': '৫ম শ্রেণি',
  'class 5': '৫ম শ্রেণি',
  '৬': '৬ষ্ঠ শ্রেণি',
  '৬ষ্ঠ': '৬ষ্ঠ শ্রেণি',
  '৬ষ্ঠ শ্রেণি': '৬ষ্ঠ শ্রেণি',
  '6': '৬ষ্ঠ শ্রেণি',
  'class 6': '৬ষ্ঠ শ্রেণি',
  '৭': '৭ম শ্রেণি',
  '৭ম': '৭ম শ্রেণি',
  '৭ম শ্রেণি': '৭ম শ্রেণি',
  '7': '৭ম শ্রেণি',
  'class 7': '৭ম শ্রেণি',
  '৮': '৮ম শ্রেণি',
  '৮ম': '৮ম শ্রেণি',
  '৮ম শ্রেণি': '৮ম শ্রেণি',
  '8': '৮ম শ্রেণি',
  'class 8': '৮ম শ্রেণি',
  '৯': '৯ম শ্রেণি',
  '৯ম': '৯ম শ্রেণি',
  '৯ম শ্রেণি': '৯ম শ্রেণি',
  '9': '৯ম শ্রেণি',
  'class 9': '৯ম শ্রেণি',
  '১০': '১০ম শ্রেণি (দাখিল)',
  '১০ম': '১০ম শ্রেণি (দাখিল)',
  '১০ম শ্রেণি': '১০ম শ্রেণি (দাখিল)',
  '১০ম শ্রেণি (দাখিল)': '১০ম শ্রেণি (দাখিল)',
  '10': '১০ম শ্রেণি (দাখিল)',
  'class 10': '১০ম শ্রেণি (দাখিল)',
  dakhil: '১০ম শ্রেণি (দাখিল)',
  দাখিল: '১০ম শ্রেণি (দাখিল)',
};

function normalizeClassName(raw: string, fallbackClass: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return fallbackClass;
  const lower = trimmed.toLowerCase().replace(/\s+/g, ' ');
  return CLASS_ALIAS_MAP[trimmed] ?? CLASS_ALIAS_MAP[lower] ?? trimmed;
}

function rowLooksLikeDataWithoutHeaders(firstRow: string[]): boolean {
  // Check if any cell in firstRow looks like a BD phone number (with or without leading 0)
  return firstRow.some((cell) => /^01[3-9]\d{8}$/.test(normalizeBdMobileNumber(cell)));
}

function buildColumnMapFromHeaderlessRow(firstRow: string[]): Map<number, CanonicalField> {
  const map = new Map<number, CanonicalField>();
  const phoneColIdx = firstRow.findIndex((cell) =>
    /^01[3-9]\d{8}$/.test(normalizeBdMobileNumber(cell))
  );

  if (phoneColIdx === 1) {
    // [Name, Phone, Fee?, Class?]
    map.set(0, 'fullNameBn');
    map.set(1, 'guardianPhone');
    if (firstRow.length > 2) map.set(2, 'customMonthlyFee');
    if (firstRow.length > 3) map.set(3, 'classNameBn');
  } else if (phoneColIdx === 2) {
    // [Name, Father, Phone, Fee?, Class?]
    map.set(0, 'fullNameBn');
    map.set(1, 'fatherNameBn');
    map.set(2, 'guardianPhone');
    if (firstRow.length > 3) map.set(3, 'customMonthlyFee');
    if (firstRow.length > 4) map.set(4, 'classNameBn');
  }
  return map;
}

export function validateStudentMatrix(
  matrix: string[][],
  defaults: SpreadsheetImportDefaults = {}
): CsvParseSummary {
  const nonEmptyMatrix = matrix.filter((row) =>
    row.some((cell) => String(cell ?? '').trim().length > 0)
  );

  if (nonEmptyMatrix.length === 0) {
    return {
      totalRows: 0,
      validRows: [],
      invalidRows: [],
      fatalError: 'ফাইলে কোনো শিক্ষার্থীর তথ্য পাওয়া যায়নি।',
    };
  }

  const fallbackClass = defaults.defaultClassNameBn?.trim() || MADRASA_CLASSES[0];
  const fallbackFee = defaults.defaultMonthlyFeeBdt?.trim() || '0';

  const firstRow = (nonEmptyMatrix[0] ?? []).map((c) => String(c ?? '').trim());
  let columnMap = new Map<number, CanonicalField>();
  let dataRows: string[][] = [];
  let startRowNumber = 2;

  firstRow.forEach((rawHeader, index) => {
    const mapped = resolveHeaderField(rawHeader);
    if (mapped && !Array.from(columnMap.values()).includes(mapped)) {
      columnMap.set(index, mapped);
    }
  });

  const hasNameAndPhoneHeader =
    Array.from(columnMap.values()).includes('fullNameBn') &&
    Array.from(columnMap.values()).includes('guardianPhone');

  if (hasNameAndPhoneHeader) {
    if (nonEmptyMatrix.length < 2) {
      return {
        totalRows: 0,
        validRows: [],
        invalidRows: [],
        fatalError: 'হেডারের নিচে কমপক্ষে একজন শিক্ষার্থীর সারি থাকতে হবে।',
      };
    }
    dataRows = nonEmptyMatrix.slice(1);
    startRowNumber = 2;
  } else if (rowLooksLikeDataWithoutHeaders(firstRow)) {
    columnMap = buildColumnMapFromHeaderlessRow(firstRow);
    dataRows = nonEmptyMatrix;
    startRowNumber = 1;
  } else {
    return {
      totalRows: 0,
      validRows: [],
      invalidRows: [],
      fatalError:
        'ফাইলে "শিক্ষার্থীর নাম" এবং "মোবাইল নম্বর" কলাম পাওয়া যায়নি। অনুগ্রহ করে নমুনা Excel বা CSV ফরম্যাট দেখুন।',
    };
  }

  if (dataRows.length > MAX_CSV_IMPORT_ROWS) {
    return {
      totalRows: dataRows.length,
      validRows: [],
      invalidRows: [],
      fatalError: `একবারে সর্বোচ্চ ৬০০ জন শিক্ষার্থী আমদানি করা যাবে (ফাইলে ${dataRows.length} সারি রয়েছে)।`,
    };
  }

  const validRows: ParsedCsvRowResult[] = [];
  const invalidRows: ParsedCsvRowResult[] = [];
  const todayIso = new Date().toISOString().slice(0, 10);

  dataRows.forEach((cells, idx) => {
    const rowNumber = idx + startRowNumber;
    const record: Partial<Record<CanonicalField, string>> = {};
    columnMap.forEach((field, colIndex) => {
      record[field] = sanitizeFormulaPrefix(String(cells[colIndex] ?? ''));
    });

    const resolvedClass = normalizeClassName(record.classNameBn ?? '', fallbackClass);
    const rawFeeValue = (record.customMonthlyFee ?? '').trim();
    const resolvedFeeInput = rawFeeValue !== '' ? rawFeeValue : fallbackFee;

    const parsed = bulkStudentRowSchema.safeParse({
      fullNameBn: record.fullNameBn ?? '',
      fatherNameBn: record.fatherNameBn ?? '',
      guardianPhone: record.guardianPhone ?? '',
      classNameBn: resolvedClass,
      customMonthlyFeeInput: resolvedFeeInput,
    });

    if (parsed.success) {
      validRows.push({
        rowNumber,
        rawName: parsed.data.fullNameBn,
        rawFatherName: parsed.data.fatherNameBn || 'অভিভাবক',
        rawClass: parsed.data.classNameBn,
        rawPhone: parsed.data.guardianPhone,
        rawMonthlyFee: parsed.data.customMonthlyFeeInput,
        payload: {
          fullNameBn: parsed.data.fullNameBn,
          fatherNameBn: parsed.data.fatherNameBn || 'অভিভাবক',
          guardianPhone: parsed.data.guardianPhone,
          classNameBn: parsed.data.classNameBn,
          sectionNameBn: record.sectionNameBn ?? '',
          admissionDate: record.admissionDate ? normalizeDate(record.admissionDate) : todayIso,
          status: normalizeStatus(record.status ?? 'active'),
          isResidential: normalizeBoolean(record.isResidential ?? 'false'),
          customMonthlyFeePaisa: bdtToPaisa(Number(parsed.data.customMonthlyFeeInput)),
          customBoardingFeePaisa: bdtToPaisa(
            Number(normalizeNumericInput(record.customBoardingFee ?? '0') || '0')
          ),
          waiverPaisa: bdtToPaisa(Number(normalizeNumericInput(record.waiver ?? '0') || '0')),
        },
        errors: [],
      });
    } else {
      invalidRows.push({
        rowNumber,
        rawName: record.fullNameBn || '(নাম নেই)',
        rawFatherName: record.fatherNameBn || '—',
        rawClass: resolvedClass,
        rawPhone: record.guardianPhone || '(নম্বর নেই)',
        rawMonthlyFee: resolvedFeeInput,
        payload: null,
        errors: parsed.error.issues.map((issue) => issue.message),
      });
    }
  });

  return {
    totalRows: dataRows.length,
    validRows,
    invalidRows,
    fatalError: null,
  };
}

export async function extractMatrixFromSpreadsheetBuffer(buffer: ArrayBuffer): Promise<string[][]> {
  const XLSX = await import('xlsx');
  const workbook = XLSX.read(buffer, { type: 'array' });
  const firstSheetName = workbook.SheetNames[0];
  if (!firstSheetName) return [];
  const sheet = workbook.Sheets[firstSheetName];
  if (!sheet) return [];
  const rawMatrix = XLSX.utils.sheet_to_json<Array<string | number | boolean | null>>(sheet, {
    header: 1,
    raw: false,
    defval: '',
  });
  return rawMatrix.map((row) => row.map((cell) => String(cell ?? '').trim()));
}

export async function parseAndValidateSpreadsheetFile(
  file: File,
  defaults: SpreadsheetImportDefaults = {}
): Promise<{ matrix: string[][]; summary: CsvParseSummary }> {
  const lowerName = file.name.toLowerCase();
  let matrix: string[][];

  if (lowerName.endsWith('.csv') || file.type === 'text/csv') {
    const text = await file.text();
    matrix = parseCsvMatrix(text);
  } else {
    const buffer = await file.arrayBuffer();
    matrix = await extractMatrixFromSpreadsheetBuffer(buffer);
  }

  return {
    matrix,
    summary: validateStudentMatrix(matrix, defaults),
  };
}

export function parseAndValidateStudentsCsv(
  csvText: string,
  defaults: SpreadsheetImportDefaults = {}
): CsvParseSummary {
  const matrix = parseCsvMatrix(csvText);
  return validateStudentMatrix(matrix, defaults);
}

const SAMPLE_HEADERS = [
  'শিক্ষার্থীর নাম',
  'পিতার নাম',
  'পিতা বা মাতার মোবাইল',
  'মাসিক বেতন',
  'শ্রেণি',
];

const SAMPLE_ROWS = [
  ['মুহাম্মদ সালমান ফারসী', 'মোঃ আব্দুল কাদের', '01712345678', '1000', '১০ম শ্রেণি (দাখিল)'],
  ['মোঃ ইব্রাহীম খলিল', 'মোঃ নুরুল আমিন', '01812345679', '600', '৫ম শ্রেণি'],
  ['আবদুর রহমান', 'মোঃ শহিদুল ইসলাম', '01911223344', '300', 'প্লে'],
];

export function buildSampleStudentsCsv(): string {
  const escapeCell = (val: string) => `"${val.replace(/"/g, '""')}"`;
  const lines = [
    SAMPLE_HEADERS.map(escapeCell).join(','),
    ...SAMPLE_ROWS.map((row) => row.map(escapeCell).join(',')),
  ];

  return `\uFEFF${lines.join('\r\n')}`;
}

export async function buildSampleStudentsExcelBlob(): Promise<Blob> {
  const XLSX = await import('xlsx');
  const worksheet = XLSX.utils.aoa_to_sheet([SAMPLE_HEADERS, ...SAMPLE_ROWS]);
  worksheet['!cols'] = [
    { wch: 26 },
    { wch: 22 },
    { wch: 20 },
    { wch: 14 },
    { wch: 20 },
  ];
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Students');
  const bytes = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;
  return new Blob([bytes], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}
