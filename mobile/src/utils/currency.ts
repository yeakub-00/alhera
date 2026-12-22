const BENGALI_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'] as const;

export function toBengaliDigits(input: string | number): string {
  return String(input).replace(/\d/g, (digit) => BENGALI_DIGITS[Number(digit)] ?? digit);
}

export function bdtToPaisa(taka: number): number {
  if (!Number.isFinite(taka) || taka < 0) return 0;
  return Math.round(taka * 100);
}

export function formatBDT(paisa: number): string {
  const taka = Math.abs(paisa / 100);
  const formatted = new Intl.NumberFormat('en-IN', {
    maximumFractionDigits: 0,
  }).format(taka);
  return `${paisa < 0 ? '- ' : ''}৳ ${toBengaliDigits(formatted)}`;
}
