import type { IssuedReceiptRecord } from '../types/receipts';
import { formatBDT, toBengaliDigits } from './currency';
import { formatShortDateBn } from './dates';

/**
 * Normalizes a Bangladeshi phone number into international WhatsApp digits (8801XXXXXXXXX).
 * Returns null if no valid 11-digit Bangladeshi mobile number is found.
 */
export function formatPhoneForWhatsApp(rawPhone: string | null | undefined): string | null {
  if (!rawPhone) return null;
  const ascii = rawPhone
    .replace(/[০-৯]/g, (ch) => String('০১২৩৪৫৬৭৮৯'.indexOf(ch)))
    .replace(/[\s\-().+]/g, '');

  if (/^8801[3-9]\d{8}$/.test(ascii)) {
    return ascii;
  }
  if (/^01[3-9]\d{8}$/.test(ascii)) {
    return `88${ascii}`;
  }
  if (/^1[3-9]\d{8}$/.test(ascii)) {
    return `880${ascii}`;
  }
  return null;
}

export function buildWhatsAppChatUrl(
  rawPhone: string | null | undefined,
  messageText: string
): string | null {
  const waDigits = formatPhoneForWhatsApp(rawPhone);
  if (!waDigits) return null;
  return `https://wa.me/${waDigits}?text=${encodeURIComponent(messageText)}`;
}

export function buildReceiptWhatsAppMessage(receipt: IssuedReceiptRecord): string {
  const dateText = formatShortDateBn(receipt.paymentDateIso.slice(0, 10));
  const itemsText =
    receipt.feeItems && receipt.feeItems.length > 0
      ? receipt.feeItems
          .map(
            (item) =>
              `• ${item.labelBn}${item.monthLabelBn ? ` (${item.monthLabelBn})` : ''}: ${formatBDT(
                item.amountPaisa
              )}`
          )
          .join('\n')
      : receipt.tuitionMonthLabelBn
        ? `• মাসিক টিউশন ফি (${receipt.tuitionMonthLabelBn}): ${formatBDT(
            receipt.amountReceivedPaisa
          )}`
        : '';

  const lines = [
    `আসসালামু আলাইকুম,`,
    `*${receipt.madrasaNameBn}*`,
    `রসিদ নং: *#${toBengaliDigits(receipt.receiptNumber)}* · তারিখ: ${dateText}`,
    `শিক্ষার্থী: *${receipt.studentNameBn}* (${receipt.classNameBn})`,
    itemsText,
    `জমাকৃত টাকা: *${formatBDT(receipt.amountReceivedPaisa)}*`,
    receipt.remainingBalancePaisa > 0
      ? `অবশিষ্ট বকেয়া: *${formatBDT(receipt.remainingBalancePaisa)}*`
      : `অবস্থা: *সম্পূর্ণ পরিশোধিত (বকেয়া নেই)*`,
    `রসিদটি সংরক্ষণ করার জন্য অনুরোধ করা হলো। জাযাকাল্লাহু খাইরান।`,
  ].filter(Boolean);

  return lines.join('\n');
}

export function buildDueReminderWhatsAppMessage(params: {
  madrasaNameBn?: string;
  studentNameBn: string;
  classNameBn: string;
  dueAmountPaisa: number;
  monthLabelBn?: string | null;
  unpaidMonthsCount?: number;
}): string {
  const madrasaName = params.madrasaNameBn ?? 'AL-HERA DAKHIL MADRASAH';
  const lines = [
    `আসসালামু আলাইকুম,`,
    `*${madrasaName}* থেকে জানানো যাচ্ছে যে,`,
    `শিক্ষার্থী *${params.studentNameBn}* (${params.classNameBn})-এর${
      params.monthLabelBn ? ` ${params.monthLabelBn}সহ` : ''
    }${
      params.unpaidMonthsCount && params.unpaidMonthsCount > 1
        ? ` মোট ${toBengaliDigits(params.unpaidMonthsCount)} মাসের`
        : ''
    } বকেয়া ফি *${formatBDT(params.dueAmountPaisa)}* অপরিশোধিত রয়েছে।`,
    `সুবিধামতো সময়ে মাদ্রাসার হিসাব শাখায় অথবা বিকাশ/নগদের মাধ্যমে বকেয়া পরিশোধ করার জন্য বিনীত অনুরোধ করা হলো।`,
    `জাযাকাল্লাহু খাইরান।`,
  ];
  return lines.join('\n');
}
