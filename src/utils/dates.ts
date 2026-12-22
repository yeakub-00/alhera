import { toBengaliDigits } from './currency';

const BENGALI_MONTHS = [
  'জানুয়ারি',
  'ফেব্রুয়ারি',
  'মার্চ',
  'এপ্রিল',
  'মে',
  'জুন',
  'জুলাই',
  'আগস্ট',
  'সেপ্টেম্বর',
  'অক্টোবর',
  'নভেম্বর',
  'ডিসেম্বর',
] as const;

export function formatMonthYearBn(yearMonth: string): string {
  const [yearPart, monthPart] = yearMonth.split('-');
  const monthIndex = Number(monthPart) - 1;
  const monthName = BENGALI_MONTHS[monthIndex] ?? monthPart;
  return `${monthName} ${toBengaliDigits(yearPart ?? '')}`;
}

export function formatShortDateBn(isoString: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  const day = toBengaliDigits(date.getDate());
  const month = BENGALI_MONTHS[date.getMonth()];
  const year = toBengaliDigits(date.getFullYear());
  return `${day} ${month} ${year}`;
}
