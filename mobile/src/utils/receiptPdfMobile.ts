import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import type { MobileIssuedReceipt, MobileReceiptLayout } from '@/services/receiptService';
import { formatBDT } from '@/utils/currency';

const METHOD_LABELS: Record<string, string> = {
  cash: 'নগদ',
  bkash: 'বিকাশ',
  nagad: 'নগদ (অ্যাপ)',
  bank: 'ব্যাংক',
  other: 'অন্যান্য',
};

function escapeHtml(value: string | null | undefined): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const CREST_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 80" width="52" height="52">
  <rect width="80" height="80" rx="18" fill="#0B5D3B"/>
  <path d="M40 13 C31 19 23 26 23 36 L23 58 L57 58 L57 36 C57 26 49 19 40 13 Z" fill="#08472D" stroke="#D1FAE5" stroke-width="1.6"/>
  <path d="M27 52 C32 49 36.5 49.5 40 53 C43.5 49.5 48 49 53 52 L53 38 C48 35.5 43.5 36.2 40 39.5 C36.5 36.2 32 35.5 27 38 Z" fill="#FFFFFF"/>
  <circle cx="40" cy="26" r="3.2" fill="#FDE68A"/>
</svg>`;

export function buildMobileReceiptHtml(
  receipt: MobileIssuedReceipt,
  layout: MobileReceiptLayout
): string {
  const isCompact = layout === 'compact';
  const methodLabel = METHOD_LABELS[receipt.paymentMethod] ?? receipt.paymentMethod;
  const monthsStr = receipt.billingMonths.join(', ') || '—';

  const allocRows = receipt.allocations
    .map(
      (a) => `
      <tr>
        <td>${escapeHtml(a.invoiceMonth)}</td>
        <td style="text-align:right;font-weight:700;color:#0B5D3B;">${escapeHtml(formatBDT(a.allocatedPaisa))}</td>
        <td style="text-align:right;">${escapeHtml(formatBDT(a.remainingDueAfterPaisa))}</td>
      </tr>`
    )
    .join('');

  return `<!DOCTYPE html>
<html lang="bn">
<head>
  <meta charset="UTF-8" />
  <link href="https://fonts.maateen.me/kalpurush/font.css" rel="stylesheet" />
  <style>
    @page { size: ${isCompact ? '80mm auto' : 'A4 portrait'}; margin: ${isCompact ? '4mm' : '12mm'}; }
    body { font-family: "Kalpurush", "Noto Sans Bengali", sans-serif; color: #0F1F18; margin: 0; padding: 0; line-height: 1.55; }
    .box { width: ${isCompact ? '72mm' : '184mm'}; margin: 0 auto; padding: ${isCompact ? '8px' : '22px'}; border: 1px solid #CBD7D1; border-radius: 10px; }
    .hdr { text-align: center; border-bottom: 2px solid #0B5D3B; padding-bottom: 10px; }
    h1 { color: #0B5D3B; font-size: ${isCompact ? '15px' : '23px'}; margin: 6px 0 2px; }
    .sub { color: #44594F; font-size: ${isCompact ? '11px' : '13.5px'}; margin: 2px 0; }
    .bar { background: #ECFDF5; color: #0B5D3B; padding: 8px 10px; border-radius: 6px; display: flex; justify-content: space-between; font-weight: 700; font-size: ${isCompact ? '12px' : '15px'}; margin-top: 10px; }
    .kv { display: flex; justify-content: space-between; padding: 5px 0; border-bottom: 1px dashed #E2E9E5; font-size: ${isCompact ? '12px' : '14.5px'}; }
    table { width: 100%; border-collapse: collapse; margin-top: 12px; font-size: ${isCompact ? '11.5px' : '14px'}; }
    th, td { padding: 6px; border-bottom: 1px solid #EDF2EF; text-align: left; }
    th { background: #F2F6F4; }
    .totals { margin-top: 12px; background: #F8FAF9; border: 1px solid #CBD7D1; border-radius: 8px; padding: 10px; }
    .tot-row { display: flex; justify-content: space-between; font-weight: 700; font-size: ${isCompact ? '13.5px' : '17px'}; margin: 4px 0; }
    .foot { margin-top: 14px; text-align: center; font-size: 11.5px; color: #687C72; }
  </style>
</head>
<body>
  <div class="box">
    <div class="hdr">
      ${CREST_SVG}
      <h1>${escapeHtml(receipt.madrasaNameBn)}</h1>
      <p class="sub">${escapeHtml(receipt.madrasaAddressBn)}</p>
      <p class="sub">ফোন: ${escapeHtml(receipt.madrasaPhoneBn)}</p>
    </div>
    <div class="bar">
      <span>ফি আদায়ের রসিদ</span>
      <span>${escapeHtml(receipt.receiptNumber)}</span>
    </div>
    <div class="kv"><span>শিক্ষার্থীর নাম</span><strong>${escapeHtml(receipt.studentNameBn)}</strong></div>
    <div class="kv"><span>শিক্ষার্থী আইডি</span><strong>${escapeHtml(receipt.studentCode)}</strong></div>
    <div class="kv"><span>শ্রেণি</span><strong>${escapeHtml(receipt.classNameBn)}</strong></div>
    <div class="kv"><span>তারিখ</span><strong>${escapeHtml(receipt.paymentDateIso.slice(0, 10))}</strong></div>
    <div class="kv"><span>বিলিং মাস</span><strong>${escapeHtml(monthsStr)}</strong></div>
    <div class="kv"><span>পেমেন্ট মাধ্যম</span><strong>${escapeHtml(methodLabel)}</strong></div>
    <div class="kv"><span>ট্রানজেকশন আইডি</span><strong>${escapeHtml(receipt.transactionRef || 'প্রযোজ্য নয়')}</strong></div>
    <div class="kv"><span>আদায়কারী</span><strong>${escapeHtml(receipt.receiverNameBn)}</strong></div>
    ${
      receipt.allocations.length > 0
        ? `<table><thead><tr><th>মাস</th><th style="text-align:right;">গৃহীত</th><th style="text-align:right;">অবশিষ্ট</th></tr></thead><tbody>${allocRows}</tbody></table>`
        : ''
    }
    <div class="totals">
      <div class="tot-row" style="color:#0B5D3B;"><span>প্রাপ্ত অর্থ</span><span>${escapeHtml(formatBDT(receipt.amountReceivedPaisa))}</span></div>
      <div class="tot-row" style="color:${receipt.remainingBalancePaisa > 0 ? '#B45309' : '#0B5D3B'};"><span>অবশিষ্ট বকেয়া</span><span>${escapeHtml(formatBDT(receipt.remainingBalancePaisa))}</span></div>
    </div>
    <p class="foot">${escapeHtml(receipt.footerNoteBn)}</p>
  </div>
</body>
</html>`;
}

export async function printReceiptMobile(
  receipt: MobileIssuedReceipt,
  layout: MobileReceiptLayout
): Promise<void> {
  const html = buildMobileReceiptHtml(receipt, layout);
  await Print.printAsync({ html });
}

export async function generateAndShareReceiptPdfMobile(
  receipt: MobileIssuedReceipt,
  layout: MobileReceiptLayout
): Promise<string> {
  const html = buildMobileReceiptHtml(receipt, layout);
  const { uri } = await Print.printToFileAsync({
    html,
    width: layout === 'compact' ? 227 : 595,
  });

  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(uri, {
      mimeType: 'application/pdf',
      dialogTitle: `রসিদ শেয়ার করুন (${receipt.receiptNumber})`,
      UTI: 'com.adobe.pdf',
    });
  }
  return uri;
}
