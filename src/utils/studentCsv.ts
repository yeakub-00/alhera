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
  readonly classCounts: Readonly<Record<string, number>>;
}

export interface SpreadsheetImportDefaults {
  readonly defaultClassNameBn?: string;
  readonly defaultMonthlyFeeBdt?: string;
}

export interface SpreadsheetSheetMatrix {
  readonly sheetName: string;
  readonly rows: string[][];
}

/**
 * RFC-4180 compliant CSV parser supporting UTF-8 Bengali text, quoted values, and CRLF/LF.
 */
function parseCsvMatrix(rawText: string): string[][] {
  const text = rawText.replace(/^\uFEFF/, '');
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
  | 'serial'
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
  sl: 'serial',
  'sl.': 'serial',
  'sl no': 'serial',
  serial: 'serial',
  no: 'serial',
  roll: 'serial',
  'roll no': 'serial',
  'ক্রমিক': 'serial',
  'ক্রমিক নং': 'serial',
  'নং': 'serial',
  'রোল': 'serial',
  'রোল নং': 'serial',
  student_name: 'fullNameBn',
  'student name': 'fullNameBn',
  name: 'fullNameBn',
  full_name: 'fullNameBn',
  'full name': 'fullNameBn',
  full_name_bn: 'fullNameBn',
  'শিক্ষার্থীর নাম': 'fullNameBn',
  'শিক্ষার্থীর পূর্ণ নাম': 'fullNameBn',
  'ছাত্রের নাম': 'fullNameBn',
  'ছাত্রীর নাম': 'fullNameBn',
  'ছাত্র-ছাত্রীর নাম': 'fullNameBn',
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
  'বাবা': 'fatherNameBn',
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
  if (!trimmed) return null;
  const normalized = trimmed.toLowerCase().replace(/[\s_-]+/g, ' ');
  if (HEADER_ALIASES[trimmed]) return HEADER_ALIASES[trimmed];
  if (HEADER_ALIASES[trimmed.toLowerCase()]) return HEADER_ALIASES[trimmed.toLowerCase()];
  if (HEADER_ALIASES[normalized]) return HEADER_ALIASES[normalized];

  if (normalized.includes('ক্রমিক') || normalized.includes('রোল') || normalized === 'roll' || normalized === 'sl') {
    return 'serial';
  }
  if (normalized.includes('পিতা') || normalized.includes('বাবা') || normalized.includes('father')) {
    if (
      normalized.includes('নম্বর') ||
      normalized.includes('মোবাইল') ||
      normalized.includes('phone') ||
      normalized.includes('mobile') ||
      normalized.includes('number')
    ) {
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
  if (
    normalized.includes('শ্রেণি') ||
    normalized.includes('শ্রেণী') ||
    normalized.includes('class') ||
    normalized.includes('ক্লাস')
  ) {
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
  'play group': 'প্লে',
  নার্সারি: 'নার্সারি',
  nursery: 'নার্সারি',
  '১': '১ম শ্রেণি',
  '১ম': '১ম শ্রেণি',
  '১ম শ্রেণি': '১ম শ্রেণি',
  '১ম শ্রেণী': '১ম শ্রেণি',
  '1': '১ম শ্রেণি',
  '1st': '১ম শ্রেণি',
  one: '১ম শ্রেণি',
  'class 1': '১ম শ্রেণি',
  'class one': '১ম শ্রেণি',
  'class-1': '১ম শ্রেণি',
  '২': '২য় শ্রেণি',
  '২য়': '২য় শ্রেণি',
  '২য় শ্রেণি': '২য় শ্রেণি',
  '২য় শ্রেণি': '২য় শ্রেণি',
  '২য় শ্রেণী': '২য় শ্রেণি',
  '2': '২য় শ্রেণি',
  '2nd': '২য় শ্রেণি',
  two: '২য় শ্রেণি',
  'class 2': '২য় শ্রেণি',
  'class two': '২য় শ্রেণি',
  'class-2': '২য় শ্রেণি',
  '৩': '৩য় শ্রেণি',
  '৩য়': '৩য় শ্রেণি',
  '৩য় শ্রেণি': '৩য় শ্রেণি',
  '৩য় শ্রেণি': '৩য় শ্রেণি',
  '৩য় শ্রেণী': '৩য় শ্রেণি',
  '3': '৩য় শ্রেণি',
  '3rd': '৩য় শ্রেণি',
  three: '৩য় শ্রেণি',
  'class 3': '৩য় শ্রেণি',
  'class three': '৩য় শ্রেণি',
  'class-3': '৩য় শ্রেণি',
  '৪': '৪র্থ শ্রেণি',
  '৪র্থ': '৪র্থ শ্রেণি',
  '৪র্থ শ্রেণি': '৪র্থ শ্রেণি',
  '৪র্থ শ্রেণী': '৪র্থ শ্রেণি',
  '4': '৪র্থ শ্রেণি',
  '4th': '৪র্থ শ্রেণি',
  four: '৪র্থ শ্রেণি',
  'class 4': '৪র্থ শ্রেণি',
  'class four': '৪র্থ শ্রেণি',
  'class-4': '৪র্থ শ্রেণি',
  '৫': '৫ম শ্রেণি',
  '৫ম': '৫ম শ্রেণি',
  '৫ম শ্রেণি': '৫ম শ্রেণি',
  '৫ম শ্রেণী': '৫ম শ্রেণি',
  '5': '৫ম শ্রেণি',
  '5th': '৫ম শ্রেণি',
  five: '৫ম শ্রেণি',
  'class 5': '৫ম শ্রেণি',
  'class five': '৫ম শ্রেণি',
  'class-5': '৫ম শ্রেণি',
  '৬': '৬ষ্ঠ শ্রেণি',
  '৬ষ্ঠ': '৬ষ্ঠ শ্রেণি',
  '৬ষ্ঠ শ্রেণি': '৬ষ্ঠ শ্রেণি',
  '৬ষ্ঠ শ্রেণী': '৬ষ্ঠ শ্রেণি',
  '6': '৬ষ্ঠ শ্রেণি',
  '6th': '৬ষ্ঠ শ্রেণি',
  six: '৬ষ্ঠ শ্রেণি',
  'class 6': '৬ষ্ঠ শ্রেণি',
  'class six': '৬ষ্ঠ শ্রেণি',
  'class-6': '৬ষ্ঠ শ্রেণি',
  '৭': '৭ম শ্রেণি',
  '৭ম': '৭ম শ্রেণি',
  '৭ম শ্রেণি': '৭ম শ্রেণি',
  '৭ম শ্রেণী': '৭ম শ্রেণি',
  '7': '৭ম শ্রেণি',
  '7th': '৭ম শ্রেণি',
  seven: '৭ম শ্রেণি',
  'class 7': '৭ম শ্রেণি',
  'class seven': '৭ম শ্রেণি',
  'class-7': '৭ম শ্রেণি',
  '৮': '৮ম শ্রেণি',
  '৮ম': '৮ম শ্রেণি',
  '৮ম শ্রেণি': '৮ম শ্রেণি',
  '৮ম শ্রেণী': '৮ম শ্রেণি',
  '8': '৮ম শ্রেণি',
  '8th': '৮ম শ্রেণি',
  eight: '৮ম শ্রেণি',
  'class 8': '৮ম শ্রেণি',
  'class eight': '৮ম শ্রেণি',
  'class-8': '৮ম শ্রেণি',
  '৯': '৯ম শ্রেণি',
  '৯ম': '৯ম শ্রেণি',
  '৯ম শ্রেণি': '৯ম শ্রেণি',
  '৯ম শ্রেণী': '৯ম শ্রেণি',
  '9': '৯ম শ্রেণি',
  '9th': '৯ম শ্রেণি',
  nine: '৯ম শ্রেণি',
  'class 9': '৯ম শ্রেণি',
  'class nine': '৯ম শ্রেণি',
  'class-9': '৯ম শ্রেণি',
  '১০': '১০ম শ্রেণি (দাখিল)',
  '১০ম': '১০ম শ্রেণি (দাখিল)',
  '১০ম শ্রেণি': '১০ম শ্রেণি (দাখিল)',
  '১০ম শ্রেণী': '১০ম শ্রেণি (দাখিল)',
  '১০ম শ্রেণি (দাখিল)': '১০ম শ্রেণি (দাখিল)',
  '10': '১০ম শ্রেণি (দাখিল)',
  '10th': '১০ম শ্রেণি (দাখিল)',
  ten: '১০ম শ্রেণি (দাখিল)',
  'class 10': '১০ম শ্রেণি (দাখিল)',
  'class ten': '১০ম শ্রেণি (দাখিল)',
  'class-10': '১০ম শ্রেণি (দাখিল)',
  dakhil: '১০ম শ্রেণি (দাখিল)',
  দাখিল: '১০ম শ্রেণি (দাখিল)',
};

export function tryDetectClassName(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const normalized = trimmed.toLowerCase().replace(/[:\-_]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (CLASS_ALIAS_MAP[trimmed]) return CLASS_ALIAS_MAP[trimmed];
  if (CLASS_ALIAS_MAP[normalized]) return CLASS_ALIAS_MAP[normalized];

  // Try stripping common prefixes like "শ্রেণি:" or "Class:"
  const stripped = normalized
    .replace(/^(class|grade|শ্রেণি|শ্রেণী|ক্লাস)\s+/, '')
    .replace(/\s+(শ্রেণি|শ্রেণী|ক্লাস)$/, '')
    .trim();
  if (CLASS_ALIAS_MAP[stripped]) return CLASS_ALIAS_MAP[stripped];

  // Try matching standard class substrings (e.g. "৬ষ্ঠ শ্রেণির শিক্ষার্থী তালিকা")
  for (const [alias, canonical] of Object.entries(CLASS_ALIAS_MAP)) {
    if (alias.length >= 2 && (normalized === alias || normalized.includes(`${alias} `))) {
      return canonical;
    }
  }
  return null;
}

function normalizeClassName(raw: string, fallbackClass: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return fallbackClass;
  return tryDetectClassName(trimmed) ?? trimmed;
}

function isSingleClassHeadingRow(row: string[]): string | null {
  const nonEmpty = row.map((c) => c.trim()).filter(Boolean);
  if (nonEmpty.length !== 1) return null;
  const candidate = nonEmpty[0] ?? '';
  if (candidate.length > 45) return null;
  return tryDetectClassName(candidate);
}

function looksLikeNumericOnly(val: string): boolean {
  const ascii = normalizeNumericInput(val).trim();
  return /^\d+(\.\d+)?$/.test(ascii);
}

function looksLikePhone(val: string): boolean {
  return /^01[3-9]\d{8}$/.test(normalizeBdMobileNumber(val));
}

function buildColumnMapFromHeaderlessRow(sampleRow: string[]): Map<number, CanonicalField> {
  const map = new Map<number, CanonicalField>();
  const trimmed = sampleRow.map((c) => c.trim());
  const firstIsSerial = trimmed.length >= 2 && looksLikeNumericOnly(trimmed[0] ?? '') && !looksLikePhone(trimmed[0] ?? '');
  const offset = firstIsSerial ? 1 : 0;

  if (firstIsSerial) {
    map.set(0, 'serial');
  }

  const phoneColIdx = trimmed.findIndex((cell) => looksLikePhone(cell));
  if (phoneColIdx >= offset) {
    map.set(offset, 'fullNameBn');
    if (phoneColIdx === offset + 1) {
      map.set(phoneColIdx, 'guardianPhone');
      if (trimmed.length > phoneColIdx + 1) map.set(phoneColIdx + 1, 'classNameBn');
    } else if (phoneColIdx === offset + 2) {
      map.set(offset + 1, 'fatherNameBn');
      map.set(phoneColIdx, 'guardianPhone');
      if (trimmed.length > phoneColIdx + 1) map.set(phoneColIdx + 1, 'classNameBn');
    } else {
      map.set(offset + 1, 'fatherNameBn');
      map.set(phoneColIdx, 'guardianPhone');
    }
    return map;
  }

  // Name-only or [Name, Class?] or [Name, Father?, Class?] without phone!
  map.set(offset, 'fullNameBn');
  const col1 = trimmed[offset + 1] ?? '';
  const col2 = trimmed[offset + 2] ?? '';
  if (col1 && tryDetectClassName(col1)) {
    map.set(offset + 1, 'classNameBn');
  } else if (col1) {
    map.set(offset + 1, 'fatherNameBn');
    if (col2 && tryDetectClassName(col2)) {
      map.set(offset + 2, 'classNameBn');
    }
  }
  return map;
}

function processSingleMatrix(
  matrix: string[][],
  defaults: SpreadsheetImportDefaults,
  sheetClassHint: string | null,
  rowOffsetLabel: number
): { valid: ParsedCsvRowResult[]; invalid: ParsedCsvRowResult[]; total: number } {
  const nonEmptyMatrix = matrix.filter((row) =>
    row.some((cell) => String(cell ?? '').trim().length > 0)
  );
  if (nonEmptyMatrix.length === 0) {
    return { valid: [], invalid: [], total: 0 };
  }

  const fallbackClass = sheetClassHint || defaults.defaultClassNameBn?.trim() || MADRASA_CLASSES[0];
  const fallbackFee = defaults.defaultMonthlyFeeBdt?.trim() || '0';

  // Detect optional header row in first 3 rows (skipping possible class heading title row)
  let headerRowIdx = -1;
  let columnMap = new Map<number, CanonicalField>();
  let activeClass = fallbackClass;

  for (let i = 0; i < Math.min(3, nonEmptyMatrix.length); i += 1) {
    const row = (nonEmptyMatrix[i] ?? []).map((c) => String(c ?? '').trim());
    const headingClass = isSingleClassHeadingRow(row);
    if (headingClass) {
      activeClass = headingClass;
      continue;
    }
    const candidateMap = new Map<number, CanonicalField>();
    row.forEach((cell, colIdx) => {
      const mapped = resolveHeaderField(cell);
      if (mapped && !Array.from(candidateMap.values()).includes(mapped)) {
        candidateMap.set(colIdx, mapped);
      }
    });
    if (Array.from(candidateMap.values()).includes('fullNameBn')) {
      headerRowIdx = i;
      columnMap = candidateMap;
      break;
    }
  }

  let dataRows: string[][];
  let startRowNumber: number;

  if (headerRowIdx >= 0) {
    dataRows = nonEmptyMatrix.slice(headerRowIdx + 1);
    startRowNumber = rowOffsetLabel + headerRowIdx + 2;
  } else {
    // Headerless sheet — accept name-only / [SL, Name] / [Name, Class] / [Name, Father, Phone]!
    const firstDataRow = nonEmptyMatrix.find((r) => !isSingleClassHeadingRow(r)) ?? nonEmptyMatrix[0] ?? [];
    columnMap = buildColumnMapFromHeaderlessRow(firstDataRow.map((c) => String(c ?? '').trim()));
    dataRows = nonEmptyMatrix;
    startRowNumber = rowOffsetLabel + 1;
  }

  const valid: ParsedCsvRowResult[] = [];
  const invalid: ParsedCsvRowResult[] = [];
  const todayIso = new Date().toISOString().slice(0, 10);

  dataRows.forEach((cells, idx) => {
    const trimmedCells = cells.map((c) => String(c ?? '').trim());

    // Handle inline section header rows like "১ম শ্রেণি" or "Class 5"
    const sectionClass = isSingleClassHeadingRow(trimmedCells);
    if (sectionClass) {
      activeClass = sectionClass;
      return;
    }

    // Skip repeated header rows inside grouped sheets
    const rowHeaderCheck = trimmedCells.filter(Boolean).map(resolveHeaderField);
    if (
      rowHeaderCheck.length >= 2 &&
      rowHeaderCheck.includes('fullNameBn') &&
      (rowHeaderCheck.includes('serial') ||
        rowHeaderCheck.includes('fatherNameBn') ||
        rowHeaderCheck.includes('classNameBn') ||
        rowHeaderCheck.includes('guardianPhone'))
    ) {
      return;
    }

    const rowNumber = idx + startRowNumber;
    const record: Partial<Record<CanonicalField, string>> = {};
    columnMap.forEach((field, colIndex) => {
      if (field === 'serial') return;
      record[field] = sanitizeFormulaPrefix(trimmedCells[colIndex] ?? '');
    });

    const nameVal = (record.fullNameBn ?? '').trim();
    if (!nameVal) return; // Ignore empty spacer rows silently

    const resolvedClass = normalizeClassName(record.classNameBn ?? '', activeClass);
    const rawFeeValue = (record.customMonthlyFee ?? '').trim();
    const resolvedFeeInput = rawFeeValue !== '' ? rawFeeValue : fallbackFee;

    const parsed = bulkStudentRowSchema.safeParse({
      fullNameBn: nameVal,
      fatherNameBn: record.fatherNameBn ?? '',
      guardianPhone: record.guardianPhone ?? '',
      classNameBn: resolvedClass,
      customMonthlyFeeInput: resolvedFeeInput,
    });

    if (parsed.success) {
      valid.push({
        rowNumber,
        rawName: parsed.data.fullNameBn,
        rawFatherName: parsed.data.fatherNameBn,
        rawClass: parsed.data.classNameBn,
        rawPhone: parsed.data.guardianPhone,
        rawMonthlyFee: parsed.data.customMonthlyFeeInput,
        payload: {
          fullNameBn: parsed.data.fullNameBn,
          fatherNameBn: parsed.data.fatherNameBn,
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
      invalid.push({
        rowNumber,
        rawName: nameVal || '(নাম নেই)',
        rawFatherName: record.fatherNameBn || '',
        rawClass: resolvedClass,
        rawPhone: record.guardianPhone || '',
        rawMonthlyFee: resolvedFeeInput,
        payload: null,
        errors: parsed.error.issues.map((issue) => issue.message),
      });
    }
  });

  return { valid, invalid, total: valid.length + invalid.length };
}

export function validateStudentSheets(
  sheets: readonly SpreadsheetSheetMatrix[],
  defaults: SpreadsheetImportDefaults = {}
): CsvParseSummary {
  const validRows: ParsedCsvRowResult[] = [];
  const invalidRows: ParsedCsvRowResult[] = [];
  let totalRows = 0;

  for (const sheet of sheets) {
    const classFromSheetName = tryDetectClassName(sheet.sheetName);
    const res = processSingleMatrix(sheet.rows, defaults, classFromSheetName, 0);
    validRows.push(...res.valid);
    invalidRows.push(...res.invalid);
    totalRows += res.total;
  }

  if (totalRows === 0) {
    return {
      totalRows: 0,
      validRows: [],
      invalidRows: [],
      fatalError: 'ফাইলে কোনো শিক্ষার্থীর নাম পাওয়া যায়নি।',
      classCounts: {},
    };
  }

  if (totalRows > MAX_CSV_IMPORT_ROWS) {
    return {
      totalRows,
      validRows: [],
      invalidRows: [],
      fatalError: `একবারে সর্বোচ্চ ৬০০ জন শিক্ষার্থী আমদানি করা যাবে (ফাইলে ${totalRows} সারি রয়েছে)।`,
      classCounts: {},
    };
  }

  const classCounts: Record<string, number> = {};
  for (const r of validRows) {
    classCounts[r.rawClass] = (classCounts[r.rawClass] ?? 0) + 1;
  }

  return {
    totalRows,
    validRows,
    invalidRows,
    fatalError: null,
    classCounts,
  };
}

export function validateStudentMatrix(
  matrix: string[][],
  defaults: SpreadsheetImportDefaults = {}
): CsvParseSummary {
  return validateStudentSheets([{ sheetName: '', rows: matrix }], defaults);
}

export async function extractSheetsFromSpreadsheetBuffer(
  buffer: ArrayBuffer
): Promise<SpreadsheetSheetMatrix[]> {
  const XLSX = await import('xlsx');
  const workbook = XLSX.read(buffer, { type: 'array' });
  const result: SpreadsheetSheetMatrix[] = [];

  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName];
    if (!sheet) continue;
    const rawMatrix = XLSX.utils.sheet_to_json<Array<string | number | boolean | null>>(sheet, {
      header: 1,
      raw: false,
      defval: '',
    });
    const rows = rawMatrix.map((row) => row.map((cell) => String(cell ?? '').trim()));
    if (rows.some((r) => r.some((c) => c.length > 0))) {
      result.push({ sheetName, rows });
    }
  }
  return result;
}

export async function extractMatrixFromSpreadsheetBuffer(buffer: ArrayBuffer): Promise<string[][]> {
  const sheets = await extractSheetsFromSpreadsheetBuffer(buffer);
  return sheets[0]?.rows ?? [];
}

export async function parseAndValidateSpreadsheetFile(
  file: File,
  defaults: SpreadsheetImportDefaults = {}
): Promise<{ matrix: string[][]; sheets: SpreadsheetSheetMatrix[]; summary: CsvParseSummary }> {
  const lowerName = file.name.toLowerCase();
  let sheets: SpreadsheetSheetMatrix[];

  if (lowerName.endsWith('.csv') || file.type === 'text/csv') {
    const text = await file.text();
    const sheetHint = file.name.replace(/\.[^.]+$/, '');
    sheets = [{ sheetName: sheetHint, rows: parseCsvMatrix(text) }];
  } else {
    const buffer = await file.arrayBuffer();
    sheets = await extractSheetsFromSpreadsheetBuffer(buffer);
  }

  return {
    matrix: sheets[0]?.rows ?? [],
    sheets,
    summary: validateStudentSheets(sheets, defaults),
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
  'শ্রেণি',
  'পিতার নাম',
  'মোবাইল নম্বর',
  'মাসিক বেতন',
];

const SAMPLE_ROWS = [
  ['মুহাম্মদ সালমান ফারসী', '১০ম শ্রেণি (দাখিল)', 'মোঃ আব্দুল কাদের', '01712345678', '1000'],
  ['মোঃ ইব্রাহীম খলিল', '৫ম শ্রেণি', '', '', '600'],
  ['আবদুর রহমান', 'প্লে', '', '', '300'],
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
    { wch: 20 },
    { wch: 22 },
    { wch: 18 },
    { wch: 14 },
  ];
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Students');
  const bytes = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;
  return new Blob([bytes], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}
