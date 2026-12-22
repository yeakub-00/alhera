export type FeeParticularKey =
  | 'admission_form'
  | 'admission_fee'
  | 'session_fee'
  | 'accommodation_charge'
  | 'monthly_hostel_fee'
  | 'monthly_tuition_fee'
  | 'examination_fee'
  | 'madrasah_sports_dress'
  | 'book_khata_diary_syllabus'
  | 'study_tour'
  | 'magazine_generator_fee'
  | 'board_charge'
  | 'edu_culture_id_card';

export interface FeeParticularDefinition {
  readonly slNo: number;
  readonly key: FeeParticularKey;
  readonly labelBn: string;
  readonly labelEn: string;
  readonly supportsMonth?: boolean;
}

export const FEE_PARTICULARS: readonly FeeParticularDefinition[] = [
  {
    slNo: 1,
    key: 'admission_form',
    labelBn: 'ভর্তি ফরম',
    labelEn: 'Admission Form',
  },
  {
    slNo: 2,
    key: 'admission_fee',
    labelBn: 'ভর্তি ফি',
    labelEn: 'Admission Fee',
  },
  {
    slNo: 3,
    key: 'session_fee',
    labelBn: 'সেশন ফি',
    labelEn: 'Session Fee',
  },
  {
    slNo: 4,
    key: 'accommodation_charge',
    labelBn: 'আবাসন চার্জ',
    labelEn: 'Accommodation Charge',
  },
  {
    slNo: 5,
    key: 'monthly_hostel_fee',
    labelBn: 'মাসিক হোস্টেল ফি',
    labelEn: 'Monthly Hostel Fee',
    supportsMonth: true,
  },
  {
    slNo: 6,
    key: 'monthly_tuition_fee',
    labelBn: 'মাসিক টিউশন ফি',
    labelEn: 'Monthly Tution Fee',
    supportsMonth: true,
  },
  {
    slNo: 7,
    key: 'examination_fee',
    labelBn: 'পরীক্ষার ফি',
    labelEn: 'Examination Fee',
  },
  {
    slNo: 8,
    key: 'madrasah_sports_dress',
    labelBn: 'মাদ্রাসা ও স্পোর্টস ড্রেস',
    labelEn: 'Madrasah Dress, Sports Dress',
  },
  {
    slNo: 9,
    key: 'book_khata_diary_syllabus',
    labelBn: 'বই, খাতা, ডায়েরি, সিলেবাস',
    labelEn: 'Book, Khata, Diary, Syllabus',
  },
  {
    slNo: 10,
    key: 'study_tour',
    labelBn: 'শিক্ষা সফর',
    labelEn: 'Study Tour',
  },
  {
    slNo: 11,
    key: 'magazine_generator_fee',
    labelBn: 'ম্যাগাজিন / জেনারেটর ফি',
    labelEn: 'Magazine/Generator Fee',
  },
  {
    slNo: 12,
    key: 'board_charge',
    labelBn: 'বোর্ড চার্জ',
    labelEn: 'Board Charge',
  },
  {
    slNo: 13,
    key: 'edu_culture_id_card',
    labelBn: 'শিক্ষা ও সংস্কৃতি / আইডি কার্ড',
    labelEn: 'Edu. & Culture ID Card',
  },
] as const;

export const FEE_PARTICULAR_MAP: ReadonlyMap<FeeParticularKey, FeeParticularDefinition> = new Map(
  FEE_PARTICULARS.map((item) => [item.key, item])
);

export const BENGALI_MONTH_OPTIONS = [
  { value: '01', labelBn: 'জানুয়ারি' },
  { value: '02', labelBn: 'ফেব্রুয়ারি' },
  { value: '03', labelBn: 'মার্চ' },
  { value: '04', labelBn: 'এপ্রিল' },
  { value: '05', labelBn: 'মে' },
  { value: '06', labelBn: 'জুন' },
  { value: '07', labelBn: 'জুলাই' },
  { value: '08', labelBn: 'আগস্ট' },
  { value: '09', labelBn: 'সেপ্টেম্বর' },
  { value: '10', labelBn: 'অক্টোবর' },
  { value: '11', labelBn: 'নভেম্বর' },
  { value: '12', labelBn: 'ডিসেম্বর' },
] as const;

export const AL_HERA_MADRASA_INFO = {
  nameEn: 'AL-HERA DAKHIL MADRASAH',
  nameBn: 'আল-হেরা দাখিল মাদ্রাসা',
  taglineBn: 'আল-হেরা দাখিল মাদ্রাসা · প্লে থেকে ১০ম শ্রেণি (দাখিল)',
  addressBn: 'কোন্ডলবাগ (ঘোষবাগ), জিরাবো, আশুলিয়া, সাভার, ঢাকা।',
  phoneBn: '০১৯৯১২৯৯১৬৩, ০১৯৯০৮৭১৫২১',
  email: 'alhera.madrasah@gmail.com',
  footerNoteBn: 'বিঃদ্রঃ অনুগ্রহ করে রসিদটি সংরক্ষণ করুন (NB. Please save the receipt)',
} as const;

export function deriveRollNumberFromCode(studentCode: string): string {
  const parts = studentCode.split('-');
  const last = parts[parts.length - 1] ?? '';
  const digits = last.replace(/\D/g, '');
  if (!digits) return '—';
  // Convert trailing e.g. 1001 -> 01 or keep concise roll number
  const parsed = Number(digits);
  if (Number.isFinite(parsed) && parsed >= 1000) {
    return String(parsed % 1000).padStart(2, '0');
  }
  return digits;
}
