import type { PaisaAmount } from '../types';

const BENGALI_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'] as const;

const DIGIT_MAP_TO_ASCII: Record<string, string> = {
  '০': '0',
  '১': '1',
  '২': '2',
  '৩': '3',
  '৪': '4',
  '৫': '5',
  '৬': '6',
  '৭': '7',
  '৮': '8',
  '৯': '9',
};

export function toBengaliDigits(input: string | number): string {
  return String(input).replace(/\d/g, (digit) => BENGALI_DIGITS[Number(digit)] ?? digit);
}

export function normalizeNumericInput(input: string): string {
  return input
    .replace(/[০-৯]/g, (char) => DIGIT_MAP_TO_ASCII[char] ?? char)
    .replace(/[^0-9.]/g, '');
}

export function bdtToPaisa(taka: number): PaisaAmount {
  if (!Number.isFinite(taka) || taka < 0) {
    return 0;
  }
  return Math.round(taka * 100);
}

export function paisaToBdt(paisa: PaisaAmount): number {
  if (!Number.isFinite(paisa)) {
    return 0;
  }
  return paisa / 100;
}

/**
 * Formats integer paisa using Bangladeshi lakh/crore grouping and Bengali digits:
 * e.g. 12500000 paisa -> "৳ ১,২৫,০০০"
 */
export function formatBDT(paisa: PaisaAmount, options?: { showPaisa?: boolean }): string {
  const showPaisa = options?.showPaisa ?? false;
  const isNegative = paisa < 0;
  const absoluteTaka = Math.abs(paisaToBdt(paisa));

  const formatted = new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: showPaisa ? 2 : 0,
    maximumFractionDigits: showPaisa ? 2 : 0,
  }).format(absoluteTaka);

  const bengaliFormatted = toBengaliDigits(formatted);
  return `${isNegative ? '- ' : ''}৳ ${bengaliFormatted}`;
}

export function formatPercentBn(value: number): string {
  const clamped = Math.max(0, Math.min(100, Math.round(value)));
  return `${toBengaliDigits(clamped)}%`;
}

const BN_ONES = [
  '',
  'এক',
  'দুই',
  'তিন',
  'চার',
  'পাঁচ',
  'ছয়',
  'সাত',
  'আট',
  'নয়',
  'দশ',
  'এগারো',
  'বারো',
  'তেরো',
  'চৌদ্দ',
  'পনেরো',
  'ষোলো',
  'সতেরো',
  'আঠারো',
  'উনিশ',
  'বিশ',
  'একুশ',
  'বাইশ',
  'তেইশ',
  'চব্বিশ',
  'পঁচিশ',
  'ছাব্বিশ',
  'সাতাশ',
  'আটাশ',
  'ঊনত্রিশ',
  'ত্রিশ',
  'একত্রিশ',
  'বত্রিশ',
  'তেত্রিশ',
  'চৌত্রিশ',
  'পঁয়ত্রিশ',
  'ছত্রিশ',
  'সাঁইত্রিশ',
  'আটত্রিশ',
  'ঊনচল্লিশ',
  'চল্লিশ',
  'একচল্লিশ',
  'বিয়াল্লিশ',
  'তেতাল্লিশ',
  'চুয়াল্লিশ',
  'পঁয়তাল্লিশ',
  'ছেচল্লিশ',
  'সাতচল্লিশ',
  'আটচল্লিশ',
  'ঊনপঞ্চাশ',
  'পঞ্চাশ',
  'একান্ন',
  'বায়ান্ন',
  'তিপ্পান্ন',
  'চুয়ান্ন',
  'পঞ্চান্ন',
  'ছাপ্পান্ন',
  'সাতান্ন',
  'আটান্ন',
  'ঊনষাট',
  'ষাট',
  'একষট্টি',
  'বাষট্টি',
  'তেষট্টি',
  'চৌষট্টি',
  'পঁয়ষট্টি',
  'ছেষট্টি',
  'সাতষট্টি',
  'আটষট্টি',
  'ঊনসত্তর',
  'সত্তর',
  'একাত্তর',
  'বাহাত্তর',
  'তিয়াত্তর',
  'চুয়াত্তর',
  'পঁচাত্তর',
  'ছিয়াত্তর',
  'সাতাত্তর',
  'আটাত্তর',
  'ঊনআশি',
  'আশি',
  'একাশি',
  'বিরাশি',
  'তিরাশি',
  'চুরাশি',
  'পঁচাশি',
  'ছিয়াশি',
  'সাতাশি',
  'আটাশি',
  'ঊননব্বই',
  'নব্বই',
  'একানব্বই',
  'বিরানব্বই',
  'তিরানব্বই',
  'চুরানব্বই',
  'পঁচানব্বই',
  'ছিয়ানব্বই',
  'সাতানব্বই',
  'আটানব্বই',
  'নিরানব্বই',
] as const;

function intToBengaliWords(n: number): string {
  if (n <= 0) return 'শূন্য';
  const parts: string[] = [];

  const crore = Math.floor(n / 10_000_000);
  const remAfterCrore = n % 10_000_000;
  const lakh = Math.floor(remAfterCrore / 100_000);
  const remAfterLakh = remAfterCrore % 100_000;
  const thousand = Math.floor(remAfterLakh / 1_000);
  const remAfterThousand = remAfterLakh % 1_000;
  const hundred = Math.floor(remAfterThousand / 100);
  const underHundred = remAfterThousand % 100;

  if (crore > 0) parts.push(`${intToBengaliWords(crore)} কোটি`);
  if (lakh > 0) parts.push(`${BN_ONES[lakh] ?? intToBengaliWords(lakh)} লক্ষ`);
  if (thousand > 0) parts.push(`${BN_ONES[thousand] ?? intToBengaliWords(thousand)} হাজার`);
  if (hundred > 0) parts.push(`${BN_ONES[hundred]} শত`);
  if (underHundred > 0) parts.push(BN_ONES[underHundred]);

  return parts.join(' ').trim();
}

export function amountToBengaliWords(paisa: PaisaAmount): string {
  const wholeTaka = Math.max(0, Math.round(paisa / 100));
  if (wholeTaka === 0) return 'শূন্য টাকা মাত্র';
  return `${intToBengaliWords(wholeTaka)} টাকা মাত্র`;
}
