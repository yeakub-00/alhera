import { getAccessToken } from '../auth/tokenMemory';
import {
  deriveRollNumberFromCode,
  FEE_PARTICULARS,
} from '../constants/feeParticulars';
import type { IssuedFeeLineItem, IssuedReceiptRecord, ReceiptLayoutMode } from '../types';
import { billingMonthToYearMonth } from '../validation/invoiceSchema';
import { PAYMENT_METHOD_LABELS } from '../validation/paymentSchema';
import { amountToBengaliWords, formatBDT, toBengaliDigits } from './currency';
import { formatMonthYearBn, formatShortDateBn } from './dates';

export const MADRASA_LOGO_PATH = '/assets/al-hera-logo.png';

export function getAbsoluteMadrasaLogoUrl(): string {
  const origin =
    typeof window !== 'undefined' && window.location?.origin ? window.location.origin : '';
  return `${origin}${MADRASA_LOGO_PATH}`;
}

/**
 * Fallback Vector Madrasa Crest Logo used only if the primary PNG image fails to load.
 */
export const MADRASA_CREST_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 80" width="80" height="80">
  <rect width="80" height="80" rx="18" fill="#0B5D3B"/>
  <rect x="4" y="4" width="72" height="72" rx="14" fill="none" stroke="#A7F3D0" stroke-opacity="0.45" stroke-width="1.5"/>
  <path d="M40 13 C31 19 23 26 23 36 L23 58 L57 58 L57 36 C57 26 49 19 40 13 Z" fill="#08472D" stroke="#D1FAE5" stroke-width="1.6"/>
  <path d="M27 52 C32 49 36.5 49.5 40 53 C43.5 49.5 48 49 53 52 L53 38 C48 35.5 43.5 36.2 40 39.5 C36.5 36.2 32 35.5 27 38 Z" fill="#FFFFFF"/>
  <line x1="40" y1="39.5" x2="40" y2="53" stroke="#0B5D3B" stroke-width="1.6"/>
  <circle cx="40" cy="26" r="3.2" fill="#FDE68A"/>
  <path d="M22 63 L58 63" stroke="#A7F3D0" stroke-width="2" stroke-linecap="round"/>
</svg>`;

const MADRASA_CREST_DATA_URI = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
  MADRASA_CREST_SVG
)}`;

function escapeHtml(value: string | null | undefined): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatReceiptBillingMonthsBn(receipt: IssuedReceiptRecord): string {
  if (receipt.tuitionMonthLabelBn && receipt.tuitionMonthLabelBn.trim()) {
    return receipt.tuitionMonthLabelBn.trim();
  }
  const months =
    receipt.billingMonths.length > 0
      ? receipt.billingMonths
      : receipt.allocations.map((a) => a.billingMonth);

  if (months.length === 0) return '—';
  return months
    .map((m) => formatMonthYearBn(billingMonthToYearMonth(m)))
    .join(', ');
}

function formatPaymentDateTimeBn(iso: string): string {
  const datePart = formatShortDateBn(iso.slice(0, 10));
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return datePart;
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${datePart} · ${toBengaliDigits(hh)}:${toBengaliDigits(mm)}`;
}

function resolveLineItemsMap(receipt: IssuedReceiptRecord): Map<string, IssuedFeeLineItem> {
  const map = new Map<string, IssuedFeeLineItem>();
  if (receipt.feeItems && receipt.feeItems.length > 0) {
    for (const item of receipt.feeItems) {
      map.set(item.key, item);
    }
    return map;
  }
  if (receipt.allocatedTotalPaisa > 0) {
    map.set('monthly_tuition_fee', {
      slNo: 6,
      key: 'monthly_tuition_fee',
      labelBn: 'মাসিক টিউশন ফি',
      labelEn: 'Monthly Tution Fee',
      amountPaisa: receipt.allocatedTotalPaisa,
      monthLabelBn: formatReceiptBillingMonthsBn(receipt),
    });
  }
  return map;
}

function resolveFinancialFields(receipt: IssuedReceiptRecord) {
  const itemMap = resolveLineItemsMap(receipt);
  const activeItems = FEE_PARTICULARS.map((def) => itemMap.get(def.key)).filter(
    (item): item is IssuedFeeLineItem => Boolean(item && item.amountPaisa > 0)
  );
  const previousDuePaisa = receipt.previousDuePaisa ?? 0;
  const inTotalPaisa =
    receipt.inTotalPaisa ??
    Math.max(
      receipt.amountReceivedPaisa + receipt.remainingBalancePaisa,
      previousDuePaisa + activeItems.reduce((s, i) => s + i.amountPaisa, 0)
    );
  const inWordsText = amountToBengaliWords(receipt.amountReceivedPaisa);
  const rollLabel = toBengaliDigits(receipt.rollNo ?? deriveRollNumberFromCode(receipt.studentCode));
  return { itemMap, activeItems, previousDuePaisa, inTotalPaisa, inWordsText, rollLabel };
}

/**
 * Builds a complete, XSS-escaped Bengali Unicode HTML document for printing
 * in either A4 (210mm) or Compact Thermal (80mm) layout.
 */
export function buildPrintableReceiptHtml(
  receipt: IssuedReceiptRecord,
  layout: ReceiptLayoutMode
): string {
  const isCompact = layout === 'compact';
  const monthsText = formatReceiptBillingMonthsBn(receipt);
  const methodLabel = PAYMENT_METHOD_LABELS[receipt.paymentMethod] ?? receipt.paymentMethod;
  const dateOnlyText = formatShortDateBn(receipt.paymentDateIso.slice(0, 10));
  const dateTimeText = formatPaymentDateTimeBn(receipt.paymentDateIso);
  const { itemMap, activeItems, previousDuePaisa, inTotalPaisa, inWordsText, rollLabel } =
    resolveFinancialFields(receipt);

  const fontBaseUrl =
    typeof window !== 'undefined' && window.location?.origin ? window.location.origin : '';
  const logoUrl = escapeHtml(`${fontBaseUrl}${MADRASA_LOGO_PATH}`);

  if (isCompact) {
    const compactRowsHtml = activeItems
      .map(
        (item) => `
      <tr>
        <td>${escapeHtml(toBengaliDigits(item.slNo))}. ${escapeHtml(item.labelBn)}${
          item.monthLabelBn ? ` (${escapeHtml(item.monthLabelBn)})` : ''
        }</td>
        <td class="num">${escapeHtml(formatBDT(item.amountPaisa))}</td>
      </tr>`
      )
      .join('');

    return `<!DOCTYPE html>
<html lang="bn">
<head>
  <meta charset="UTF-8" />
  <title>Money Receipt #${escapeHtml(receipt.receiptNumber)}</title>
  <style>
    @font-face {
      font-family: "Kalpurush";
      src: url("${fontBaseUrl}/fonts/kalpurush.ttf") format("truetype");
      font-weight: 400 700;
      font-style: normal;
      font-display: block;
    }
    @page { size: 80mm auto; margin: 4mm; }
    * { box-sizing: border-box; }
    body {
      margin: 0; padding: 0;
      font-family: "Kalpurush", "SolaimanLipi", "Noto Sans Bengali", sans-serif;
      color: #0F1F18; background: #FFFFFF; line-height: 1.45;
      -webkit-print-color-adjust: exact; print-color-adjust: exact;
    }
    .sheet { width: 72mm; margin: 0 auto; padding: 8px; border: 1px dashed #94A3B8; border-radius: 6px; }
    .header { text-align: center; padding-bottom: 8px; border-bottom: 2px solid #0B5D3B; }
    .logo { width: 52px; height: 52px; margin: 0 auto 6px; display: flex; align-items: center; justify-content: center; background: #FFFFFF; }
    .logo img { width: 100%; height: 100%; object-fit: contain; display: block; }
    .madrasa-name { font-size: 14px; font-weight: 700; color: #0B5D3B; margin: 0; }
    .madrasa-sub { font-size: 10.5px; color: #44594F; margin: 2px 0 0; }
    .title-bar { display: flex; justify-content: space-between; margin-top: 8px; padding: 5px 8px; background: #ECFDF5; border: 1px solid #B7E2CF; border-radius: 6px; font-size: 11px; font-weight: 700; color: #0B5D3B; }
    .kv { margin-top: 8px; font-size: 11px; }
    .kv-row { display: flex; justify-content: space-between; gap: 6px; padding: 3px 0; border-bottom: 1px dashed #E2E9E5; }
    .kv-label { color: #687C72; }
    .kv-val { font-weight: 600; text-align: right; }
    table { width: 100%; border-collapse: collapse; margin-top: 8px; font-size: 11px; }
    th { background: #F2F6F4; color: #44594F; text-align: left; padding: 4px; border-bottom: 1px solid #CBD7D1; }
    td { padding: 4px; border-bottom: 1px solid #EDF2EF; }
    .num { text-align: right; font-variant-numeric: tabular-nums; font-weight: 700; }
    .totals { margin-top: 8px; padding: 7px; background: #F8FAF9; border: 1px solid #CBD7D1; border-radius: 6px; font-size: 11.5px; }
    .t-row { display: flex; justify-content: space-between; padding: 2px 0; }
    .t-paid { font-size: 13px; font-weight: 700; color: #0B5D3B; border-top: 1px solid #E2E9E5; margin-top: 3px; padding-top: 4px; }
    .words { margin-top: 5px; font-size: 10.5px; border-top: 1px dashed #CBD7D1; padding-top: 4px; }
    .footer-note { margin-top: 8px; padding-top: 6px; border-top: 1px dashed #CBD7D1; text-align: center; font-size: 9.5px; color: #687C72; }
  </style>
</head>
<body>
  <div class="sheet">
    <div class="header">
      <div class="logo"><img src="${logoUrl}" alt="AL-HERA DAKHIL MADRASAH Logo" /></div>
      <h1 class="madrasa-name">${escapeHtml(receipt.madrasaNameBn)}</h1>
      <p class="madrasa-sub">${escapeHtml(receipt.madrasaAddressBn)}</p>
      <p class="madrasa-sub">মোবাইল: ${escapeHtml(receipt.madrasaPhoneBn)}</p>
    </div>
    <div class="title-bar">
      <span>Money Receipt</span>
      <span>Serial #${escapeHtml(toBengaliDigits(receipt.receiptNumber))}</span>
    </div>
    <div class="kv">
      <div class="kv-row"><span class="kv-label">Cadet Name</span><span class="kv-val">${escapeHtml(receipt.studentNameBn)}</span></div>
      <div class="kv-row"><span class="kv-label">Cadet No / Roll</span><span class="kv-val">${escapeHtml(receipt.studentCode)} · রোল ${escapeHtml(rollLabel)}</span></div>
      <div class="kv-row"><span class="kv-label">Class</span><span class="kv-val">${escapeHtml(receipt.classNameBn)}</span></div>
      <div class="kv-row"><span class="kv-label">Month</span><span class="kv-val">${escapeHtml(monthsText)}</span></div>
      <div class="kv-row"><span class="kv-label">Date</span><span class="kv-val">${escapeHtml(dateTimeText)}</span></div>
      <div class="kv-row"><span class="kv-label">মাধ্যম</span><span class="kv-val">${escapeHtml(methodLabel)}${receipt.transactionRef ? ` (${escapeHtml(receipt.transactionRef)})` : ''}</span></div>
    </div>
    ${
      activeItems.length > 0
        ? `<table>
      <thead><tr><th>Particulars</th><th class="num">TK</th></tr></thead>
      <tbody>${compactRowsHtml}</tbody>
    </table>`
        : ''
    }
    <div class="totals">
      ${previousDuePaisa > 0 ? `<div class="t-row"><span>১৪. পূর্বের বকেয়া</span><span class="num">${escapeHtml(formatBDT(previousDuePaisa))}</span></div>` : ''}
      <div class="t-row"><span>সর্বমোট (In Total)</span><span class="num">${escapeHtml(formatBDT(inTotalPaisa))}</span></div>
      <div class="t-row t-paid"><span>১৫. পরিশোধিত (Paid)</span><span class="num">${escapeHtml(formatBDT(receipt.amountReceivedPaisa))}</span></div>
      <div class="t-row"><span>১৬. বকেয়া (Due)</span><span class="num">${escapeHtml(formatBDT(receipt.remainingBalancePaisa))}</span></div>
      <div class="words"><strong>কথায়:</strong> ${escapeHtml(inWordsText)}</div>
    </div>
    <div class="footer-note">${escapeHtml(receipt.footerNoteBn)}</div>
  </div>
</body>
</html>`;
  }

  // --- A4 Official AL-HERA DAKHIL MADRASAH Money Receipt HTML ---
  const a4ParticularRowsHtml = FEE_PARTICULARS.map((def) => {
    const matched = itemMap.get(def.key);
    const hasVal = Boolean(matched && matched.amountPaisa > 0);
    return `
      <tr class="${hasVal ? 'row-active' : ''}">
        <td class="sl">${def.slNo}.</td>
        <td>
          <strong>${escapeHtml(def.labelEn)}</strong>
          <span class="bn-sub">(${escapeHtml(def.labelBn)})</span>
          ${
            matched?.monthLabelBn
              ? `<span class="mo-tag">· ${escapeHtml(matched.monthLabelBn)}</span>`
              : ''
          }
        </td>
        <td class="num">${hasVal ? escapeHtml(formatBDT(matched!.amountPaisa)) : '<span class="muted">—</span>'}</td>
      </tr>`;
  }).join('');

  return `<!DOCTYPE html>
<html lang="bn">
<head>
  <meta charset="UTF-8" />
  <title>Money Receipt #${escapeHtml(receipt.receiptNumber)} — ${escapeHtml(receipt.madrasaNameBn)}</title>
  <style>
    @font-face {
      font-family: "Kalpurush";
      src: url("${fontBaseUrl}/fonts/kalpurush.ttf") format("truetype");
      font-weight: 400 700;
      font-style: normal;
      font-display: block;
    }
    @page { size: A4 portrait; margin: 10mm; }
    * { box-sizing: border-box; }
    body {
      margin: 0; padding: 0;
      font-family: "Kalpurush", "SolaimanLipi", "Noto Sans Bengali", sans-serif;
      color: #0F1F18; background: #FFFFFF; line-height: 1.4;
      -webkit-print-color-adjust: exact; print-color-adjust: exact;
    }
    .sheet {
      width: 190mm; margin: 0 auto; padding: 18px 22px;
      border: 2px solid #0B5D3B; border-radius: 12px;
    }
    .header {
      display: flex; align-items: center; gap: 16px;
      padding-bottom: 10px; border-bottom: 2px solid #0B5D3B;
    }
    .logo { width: 72px; height: 72px; flex-shrink: 0; display: flex; align-items: center; justify-content: center; background: #FFFFFF; }
    .logo img { width: 100%; height: 100%; object-fit: contain; display: block; }
    .header-text { flex: 1; text-align: center; }
    .madrasa-name { font-size: 22px; font-weight: 700; color: #0B5D3B; margin: 0; letter-spacing: 0.5px; }
    .madrasa-sub { font-size: 13px; color: #2D3D35; margin: 2px 0 0; }
    .sub-strip {
      display: flex; justify-content: space-between; align-items: center;
      margin-top: 10px; font-size: 14px;
    }
    .pill-title {
      padding: 4px 18px; border-radius: 999px;
      border: 2px solid #0B5D3B; background: #ECFDF5;
      color: #0B5D3B; font-weight: 700; font-size: 15px;
    }
    .student-box {
      margin-top: 10px; padding: 10px 14px;
      background: #F8FAF9; border: 1px solid #94A3B8; border-radius: 10px;
      font-size: 13.5px;
    }
    .student-row {
      display: flex; justify-content: space-between; gap: 12px;
      padding: 4px 0; border-bottom: 1px dashed #CBD7D1;
    }
    .student-row:last-child { border-bottom: none; padding-bottom: 0; }
    .lbl { color: #687C72; font-weight: 600; }
    .val { font-weight: 700; color: #0F1F18; }
    table {
      width: 100%; border-collapse: collapse; margin-top: 12px;
      border: 1.5px solid #64748B; font-size: 13.5px;
    }
    th {
      background: #ECFDF5; color: #0B5D3B; font-weight: 700;
      padding: 7px 10px; border: 1px solid #94A3B8; text-align: left;
    }
    td { padding: 5px 10px; border: 1px solid #CBD7D1; }
    .sl { width: 48px; text-align: center; font-weight: 700; color: #44594F; }
    .num { text-align: right; font-variant-numeric: tabular-nums; font-weight: 700; width: 135px; }
    .bn-sub { color: #687C72; font-size: 12px; margin-left: 6px; }
    .mo-tag { color: #0B5D3B; font-size: 12px; font-weight: 700; margin-left: 6px; }
    .muted { color: #CBD7D1; font-weight: 400; }
    .row-active { background: #F8FAF9; }
    .row-summary { background: #FAFBFB; font-weight: 700; }
    .row-paid { background: #ECFDF5; color: #0B5D3B; font-weight: 700; font-size: 14.5px; }
    .row-total { background: #F2F6F4; font-weight: 700; font-size: 14.5px; }
    .signatures {
      display: grid; grid-template-columns: 1fr 1fr 1fr; align-items: end;
      gap: 20px; margin-top: 38px; text-align: center; font-size: 12.5px; color: #44594F;
    }
    .sig-box { border-top: 1px solid #64748B; padding-top: 5px; }
    .nb-note { font-weight: 700; font-style: italic; color: #0B5D3B; }
  </style>
</head>
<body>
  <div class="sheet">
    <div class="header">
      <div class="logo"><img src="${logoUrl}" alt="AL-HERA DAKHIL MADRASAH Logo" /></div>
      <div class="header-text">
        <h1 class="madrasa-name">${escapeHtml(receipt.madrasaNameBn)}</h1>
        ${receipt.madrasaTaglineBn ? `<p class="madrasa-sub">${escapeHtml(receipt.madrasaTaglineBn)}</p>` : ''}
        <p class="madrasa-sub">${escapeHtml(receipt.madrasaAddressBn)}</p>
        <p class="madrasa-sub"><strong>মোবাইল: ${escapeHtml(receipt.madrasaPhoneBn)}</strong></p>
      </div>
    </div>

    <div class="sub-strip">
      <div>Serial No: <strong>${escapeHtml(toBengaliDigits(receipt.receiptNumber))}</strong></div>
      <div class="pill-title">Money Receipt (মানি রসিদ)</div>
      <div>Date: <strong>${escapeHtml(dateOnlyText)}</strong></div>
    </div>

    <div class="student-box">
      <div class="student-row">
        <div><span class="lbl">Cadet Name:</span> <span class="val">${escapeHtml(receipt.studentNameBn)}</span></div>
        <div><span class="lbl">Cadet No:</span> <span class="val">${escapeHtml(receipt.studentCode)}</span></div>
      </div>
      <div class="student-row">
        <div><span class="lbl">Roll:</span> <span class="val">${escapeHtml(rollLabel)}</span></div>
        <div><span class="lbl">Class:</span> <span class="val">${escapeHtml(receipt.classNameBn)}</span></div>
        <div><span class="lbl">Month:</span> <span class="val" style="color:#0B5D3B">${escapeHtml(monthsText)}</span></div>
      </div>
      <div class="student-row" style="font-size:12px;">
        <div><span class="lbl">পরিশোধের মাধ্যম:</span> <span class="val">${escapeHtml(methodLabel)}${receipt.transactionRef ? ` · Trx: ${escapeHtml(receipt.transactionRef)}` : ''}</span></div>
        <div><span class="lbl">সময়:</span> <span class="val">${escapeHtml(dateTimeText)}</span></div>
      </div>
    </div>

    <table>
      <thead>
        <tr>
          <th class="sl">SL No.</th>
          <th>Particulars (খাতের বিবরণ)</th>
          <th class="num">Amount (TK)</th>
        </tr>
      </thead>
      <tbody>
        ${a4ParticularRowsHtml}
        <tr class="row-summary">
          <td class="sl">14.</td>
          <td>Previous due <span class="bn-sub">(পূর্বের বকেয়া)</span></td>
          <td class="num" style="color:#B45309">${escapeHtml(formatBDT(previousDuePaisa))}</td>
        </tr>
        <tr class="row-paid">
          <td class="sl">15.</td>
          <td>Paid <span class="bn-sub">(পরিশোধিত)</span></td>
          <td class="num">${escapeHtml(formatBDT(receipt.amountReceivedPaisa))}</td>
        </tr>
        <tr class="row-summary">
          <td class="sl">16.</td>
          <td>Due <span class="bn-sub">(অবশিষ্ট বকেয়া)</span></td>
          <td class="num" style="color:${receipt.remainingBalancePaisa > 0 ? '#B91C1C' : '#0B5D3B'}">${escapeHtml(formatBDT(receipt.remainingBalancePaisa))}</td>
        </tr>
        <tr class="row-total">
          <td colspan="2">In Total : <span class="bn-sub">(সর্বমোট বিল)</span></td>
          <td class="num">${escapeHtml(formatBDT(inTotalPaisa))}</td>
        </tr>
        <tr>
          <td colspan="3"><strong>In Words (কথায়) :</strong> <span style="color:#0B5D3B;font-weight:700">${escapeHtml(inWordsText)}</span></td>
        </tr>
      </tbody>
    </table>

    ${
      receipt.noteBn
        ? `<p style="margin:8px 0 0;font-size:12px;color:#44594F;"><strong>মন্তব্য:</strong> ${escapeHtml(receipt.noteBn)}</p>`
        : ''
    }

    <div class="signatures">
      <div class="sig-box">Observer's Signature (পর্যবেক্ষকের স্বাক্ষর)</div>
      <div class="nb-note">NB. Please save the receipt<br/><span style="font-size:11px;font-style:normal;font-weight:400;color:#687C72">অনুগ্রহ করে রসিদটি সংরক্ষণ করুন</span></div>
      <div class="sig-box">Accountant's Signature (${escapeHtml(receipt.receiverNameBn)})</div>
    </div>
  </div>
</body>
</html>`;
}

function extractBodyAndStyleFromHtml(html: string): { styleCss: string; bodyHtml: string } {
  const styleMatch = /<style[^>]*>([\s\S]*?)<\/style>/i.exec(html);
  const bodyMatch = /<body[^>]*>([\s\S]*?)<\/body>/i.exec(html);
  return {
    styleCss: styleMatch?.[1] ?? '',
    bodyHtml: bodyMatch?.[1] ?? html,
  };
}

function scopeCssForPrintPortal(rawCss: string): string {
  // Keep @font-face and @page global, scope selectors to #mfm-print-portal so screen UI is untouched
  const lines: string[] = [];
  let stripped = rawCss;
  const atRules: string[] = [];

  stripped = stripped.replace(/@font-face\s*\{[\s\S]*?\}/g, (match) => {
    atRules.push(match);
    return '';
  });
  stripped = stripped.replace(/@page\s*\{[\s\S]*?\}/g, (match) => {
    atRules.push(match);
    return '';
  });

  lines.push(...atRules);

  // Prefix remaining rule blocks with #mfm-print-portal
  const ruleRegex = /([^{}]+)\{([^{}]*)\}/g;
  let m: RegExpExecArray | null;
  while ((m = ruleRegex.exec(stripped)) !== null) {
    const rawSelectors = m[1].trim();
    const body = m[2];
    if (!rawSelectors) continue;
    const scopedSelectors = rawSelectors
      .split(',')
      .map((sel) => {
        const s = sel.trim();
        if (!s) return '';
        if (s === 'body') return '#mfm-print-portal';
        if (s === '*') return '#mfm-print-portal, #mfm-print-portal *';
        return `#mfm-print-portal ${s}`;
      })
      .filter(Boolean)
      .join(', ');
    if (scopedSelectors) {
      lines.push(`${scopedSelectors} { ${body} }`);
    }
  }

  return lines.join('\n');
}

const PRINT_SNAPSHOT_PREFIX = 'mfm_print_snapshot_';

if (typeof document !== 'undefined' && document.fonts) {
  void document.fonts.load('24px "Kalpurush"').catch(() => {});
}
if (typeof Image !== 'undefined') {
  const preloadLogo = new Image();
  preloadLogo.src = MADRASA_LOGO_PATH;
}

export function saveReceiptPrintSnapshot(
  receipt: IssuedReceiptRecord,
  layout: ReceiptLayoutMode
): string {
  const key = `${receipt.receiptNumber}-${Date.now().toString(36)}`;
  try {
    if (typeof localStorage !== 'undefined') {
      const existingKeys = Object.keys(localStorage)
        .filter((k) => k.startsWith(PRINT_SNAPSHOT_PREFIX))
        .sort();
      while (existingKeys.length >= 6) {
        const oldest = existingKeys.shift();
        if (oldest) localStorage.removeItem(oldest);
      }
      localStorage.setItem(
        `${PRINT_SNAPSHOT_PREFIX}${key}`,
        JSON.stringify({ receipt, layout })
      );
    }
  } catch {
    // Ignore storage quota errors cleanly
  }
  if (typeof window === 'undefined') return `?printReceipt=${encodeURIComponent(key)}`;
  return `${window.location.origin}${window.location.pathname}?printReceipt=${encodeURIComponent(key)}`;
}

export function loadReceiptPrintSnapshot(
  key: string
): { receipt: IssuedReceiptRecord; layout: ReceiptLayoutMode } | null {
  if (!key || typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(`${PRINT_SNAPSHOT_PREFIX}${key}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as {
      receipt?: IssuedReceiptRecord;
      layout?: ReceiptLayoutMode;
    };
    if (!parsed?.receipt?.id || !parsed?.receipt?.receiptNumber) return null;
    return {
      receipt: parsed.receipt,
      layout: parsed.layout === 'compact' ? 'compact' : 'a4',
    };
  } catch {
    return null;
  }
}

export async function saveReceiptPrintSnapshotAsync(
  receipt: IssuedReceiptRecord,
  layout: ReceiptLayoutMode
): Promise<string> {
  const localUrl = saveReceiptPrintSnapshot(receipt, layout);
  try {
    const token = getAccessToken();
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetch('/api/print-snapshots', {
      method: 'POST',
      headers,
      body: JSON.stringify({ kind: 'receipt', receipt, layout }),
    });
    if (res.ok) {
      const data = (await res.json()) as { key?: string };
      if (data?.key && typeof window !== 'undefined') {
        return `${window.location.origin}${window.location.pathname}?printReceipt=${encodeURIComponent(data.key)}`;
      }
    }
  } catch {
    // Fall back to localStorage URL cleanly
  }
  return localUrl;
}

export async function fetchReceiptPrintSnapshot(
  key: string
): Promise<{ receipt: IssuedReceiptRecord; layout: ReceiptLayoutMode } | null> {
  const local = loadReceiptPrintSnapshot(key);
  if (local) return local;
  if (!key) return null;
  try {
    const token = getAccessToken();
    const headers: Record<string, string> = {};
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetch(`/api/print-snapshots/${encodeURIComponent(key)}`, {
      headers,
    });
    if (!res.ok) return null;
    const parsed = (await res.json()) as {
      receipt?: IssuedReceiptRecord;
      layout?: ReceiptLayoutMode;
    };
    if (!parsed?.receipt?.id || !parsed?.receipt?.receiptNumber) return null;
    return {
      receipt: parsed.receipt,
      layout: parsed.layout === 'compact' ? 'compact' : 'a4',
    };
  } catch {
    return null;
  }
}

export interface PrintReceiptResult {
  status: 'printed' | 'blocked_in_preview';
  printPageUrl?: string;
  messageBn: string;
}

/**
 * Prints the receipt synchronously via an in-document @media print portal so browser
 * user-activation is preserved. Never triggers a PDF download when Print is clicked.
 */
export async function printReceiptDocument(
  receipt: IssuedReceiptRecord,
  layout: ReceiptLayoutMode
): Promise<PrintReceiptResult> {
  const html = buildPrintableReceiptHtml(receipt, layout);
  const { styleCss, bodyHtml } = extractBodyAndStyleFromHtml(html);
  const scopedCss = scopeCssForPrintPortal(styleCss);

  const existingPortal = document.getElementById('mfm-print-portal');
  if (existingPortal) {
    existingPortal.remove();
  }

  const portal = document.createElement('div');
  portal.id = 'mfm-print-portal';
  portal.setAttribute('aria-hidden', 'true');
  portal.innerHTML = `<style>${scopedCss}</style>${bodyHtml}`;
  document.body.classList.add('mfm-printing-portal');
  document.body.appendChild(portal);

  let beforePrintFired = false;
  let cleanedUp = false;

  const cleanupPortal = () => {
    if (cleanedUp) return;
    cleanedUp = true;
    window.removeEventListener('beforeprint', onBeforePrint);
    window.removeEventListener('afterprint', onAfterPrint);
    document.body.classList.remove('mfm-printing-portal');
    portal.remove();
  };

  const onBeforePrint = () => {
    beforePrintFired = true;
  };

  const onAfterPrint = () => {
    window.setTimeout(cleanupPortal, 150);
  };

  window.addEventListener('beforeprint', onBeforePrint);
  window.addEventListener('afterprint', onAfterPrint);

  // Call window.print() synchronously before any await so browser user-activation is never lost.
  const startedAt = Date.now();
  let printThrew = false;
  try {
    window.focus();
    window.print();
  } catch {
    printThrew = true;
  }
  const syncElapsedMs = Date.now() - startedAt;

  await new Promise<void>((resolve) => window.setTimeout(resolve, 250));

  const inIframe = (() => {
    try {
      return window.self !== window.top;
    } catch {
      return true;
    }
  })();

  if ((!inIframe && !printThrew) || beforePrintFired || syncElapsedMs > 80) {
    // Safety cleanup if browser omits afterprint event
    window.setTimeout(cleanupPortal, 60_000);
    return {
      status: 'printed',
      messageBn: 'প্রিন্ট প্রিভিউ প্রস্তুত ও প্রিন্ট ডায়ালগ খোলা হয়েছে।',
    };
  }

  // Sandboxed preview iframe blocked window.print() — save server-backed snapshot for new tab (never download PDF)
  cleanupPortal();
  const printPageUrl = await saveReceiptPrintSnapshotAsync(receipt, layout);
  return {
    status: 'blocked_in_preview',
    printPageUrl,
    messageBn:
      'প্রিভিউ উইন্ডোতে ব্রাউজার সরাসরি প্রিন্ট ব্লক করেছে — প্রিন্ট করতে "নতুন ট্যাবে প্রিন্ট করুন" বাটনে ক্লিক করুন।',
  };
}

function loadSvgImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (value: HTMLImageElement | null) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    const img = new Image();
    img.onload = () => finish(img);
    img.onerror = () => finish(null);
    window.setTimeout(() => finish(null), 2500);
    img.src = src;
  });
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines.length > 0 ? lines : ['—'];
}

/**
 * Renders a razor-sharp Bengali Unicode PDF (A4 or 80mm Compact) using browser HarfBuzz
 * text shaping with self-hosted Kalpurush Unicode font, then packages into a genuine PDF binary.
 */
export async function generateBengaliReceiptPdfBlob(
  receipt: IssuedReceiptRecord,
  layout: ReceiptLayoutMode
): Promise<{ blob: Blob; filename: string }> {
  if (typeof document !== 'undefined' && document.fonts) {
    await Promise.allSettled([
      document.fonts.load('24px "Kalpurush"'),
      document.fonts.load('700 28px "Kalpurush"'),
      document.fonts.ready,
    ]);
  }

  const fontStack = '"Kalpurush", "SolaimanLipi", "Noto Sans Bengali", sans-serif';
  const isCompact = layout === 'compact';
  const logoImg =
    (await loadSvgImage(MADRASA_LOGO_PATH)) ?? (await loadSvgImage(MADRASA_CREST_DATA_URI));

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('পিডিএফ ক্যানভাস তৈরি করা যায়নি।');
  }

  const monthsText = formatReceiptBillingMonthsBn(receipt);
  const methodLabel = PAYMENT_METHOD_LABELS[receipt.paymentMethod] ?? receipt.paymentMethod;
  const dateOnlyText = formatShortDateBn(receipt.paymentDateIso.slice(0, 10));
  const dateTimeText = formatPaymentDateTimeBn(receipt.paymentDateIso);
  const { itemMap, activeItems, previousDuePaisa, inTotalPaisa, inWordsText, rollLabel } =
    resolveFinancialFields(receipt);

  if (!isCompact) {
    // --- A4 High-DPI Layout (1240 x 1754 px -> 210mm x 297mm) ---
    const W = 1240;
    const H = 1754;
    canvas.width = W;
    canvas.height = H;

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, W, H);

    // Outer frame
    ctx.strokeStyle = '#0B5D3B';
    ctx.lineWidth = 4;
    ctx.strokeRect(48, 48, W - 96, H - 96);

    // Header
    if (logoImg) {
      ctx.drawImage(logoImg, 78, 66, 114, 114);
    }

    ctx.textAlign = 'center';
    ctx.fillStyle = '#0B5D3B';
    ctx.font = `700 40px ${fontStack}`;
    ctx.fillText(receipt.madrasaNameBn, W / 2 + 24, 108, W - 260);

    ctx.fillStyle = '#44594F';
    ctx.font = `500 22px ${fontStack}`;
    if (receipt.madrasaTaglineBn) {
      ctx.fillText(receipt.madrasaTaglineBn, W / 2 + 24, 138, W - 260);
    }
    ctx.fillStyle = '#0F1F18';
    ctx.font = `500 22px ${fontStack}`;
    ctx.fillText(receipt.madrasaAddressBn, W / 2 + 24, 168, W - 260);
    ctx.font = `700 22px ${fontStack}`;
    ctx.fillText(`মোবাইল: ${receipt.madrasaPhoneBn}`, W / 2 + 24, 198, W - 260);
    ctx.textAlign = 'left';

    // Divider
    ctx.fillStyle = '#0B5D3B';
    ctx.fillRect(80, 218, W - 160, 3);

    // Serial No | Money Receipt | Date strip
    let y = 258;
    ctx.fillStyle = '#44594F';
    ctx.font = `600 24px ${fontStack}`;
    ctx.fillText(`Serial No: ${toBengaliDigits(receipt.receiptNumber)}`, 84, y);

    ctx.fillStyle = '#ECFDF5';
    ctx.fillRect(W / 2 - 170, y - 34, 340, 48);
    ctx.strokeStyle = '#0B5D3B';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(W / 2 - 170, y - 34, 340, 48);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#0B5D3B';
    ctx.font = `700 26px ${fontStack}`;
    ctx.fillText('Money Receipt (মানি রসিদ)', W / 2, y);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#0F1F18';
    ctx.font = `600 24px ${fontStack}`;
    ctx.fillText(`Date: ${dateOnlyText}`, W - 84, y);
    ctx.textAlign = 'left';

    // Student Info Box
    y = 290;
    ctx.fillStyle = '#F8FAF9';
    ctx.fillRect(80, y, W - 160, 128);
    ctx.strokeStyle = '#94A3B8';
    ctx.lineWidth = 2;
    ctx.strokeRect(80, y, W - 160, 128);

    ctx.font = `700 24px ${fontStack}`;
    ctx.fillStyle = '#0F1F18';
    ctx.fillText(`Cadet Name: ${receipt.studentNameBn}`, 104, y + 36, 620);
    ctx.textAlign = 'right';
    ctx.fillText(`Cadet No: ${receipt.studentCode}`, W - 104, y + 36, 380);
    ctx.textAlign = 'left';

    ctx.strokeStyle = '#CBD7D1';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(100, y + 52);
    ctx.lineTo(W - 100, y + 52);
    ctx.moveTo(100, y + 92);
    ctx.lineTo(W - 100, y + 92);
    ctx.stroke();

    ctx.font = `600 23px ${fontStack}`;
    ctx.fillText(`Roll: ${rollLabel}`, 104, y + 80);
    ctx.fillText(`Class: ${receipt.classNameBn}`, 330, y + 80, 340);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#0B5D3B';
    ctx.fillText(`Month: ${monthsText}`, W - 104, y + 80, 400);
    ctx.textAlign = 'left';

    ctx.fillStyle = '#44594F';
    ctx.font = `500 20px ${fontStack}`;
    ctx.fillText(
      `মাধ্যম: ${methodLabel}${receipt.transactionRef ? ` · Trx: ${receipt.transactionRef}` : ''}`,
      104,
      y + 116
    );
    ctx.textAlign = 'right';
    ctx.fillText(`সময়: ${dateTimeText}`, W - 104, y + 116);
    ctx.textAlign = 'left';

    // Numbered Table (SL 1..13 + 14..16 + In Total + In Words)
    y = 436;
    const tableLeft = 80;
    const tableW = W - 160;
    const slW = 86;
    const amtW = 240;
    const partX = tableLeft + slW;
    const amtLineX = tableLeft + tableW - amtW;

    // Table header
    ctx.fillStyle = '#ECFDF5';
    ctx.fillRect(tableLeft, y, tableW, 44);
    ctx.strokeStyle = '#64748B';
    ctx.lineWidth = 2;
    ctx.strokeRect(tableLeft, y, tableW, 44);

    ctx.fillStyle = '#0B5D3B';
    ctx.font = `700 22px ${fontStack}`;
    ctx.textAlign = 'center';
    ctx.fillText('SL No.', tableLeft + slW / 2, y + 29);
    ctx.textAlign = 'left';
    ctx.fillText('Particulars (খাতের বিবরণ)', partX + 16, y + 29);
    ctx.textAlign = 'right';
    ctx.fillText('Amount (TK)', tableLeft + tableW - 18, y + 29);
    ctx.textAlign = 'left';
    y += 44;

    const rowH = 42;
    for (const def of FEE_PARTICULARS) {
      const matched = itemMap.get(def.key);
      const hasVal = Boolean(matched && matched.amountPaisa > 0);
      if (hasVal) {
        ctx.fillStyle = '#F8FAF9';
        ctx.fillRect(tableLeft, y, tableW, rowH);
      }
      ctx.strokeStyle = '#CBD7D1';
      ctx.lineWidth = 1.2;
      ctx.strokeRect(tableLeft, y, tableW, rowH);

      // vertical dividers
      ctx.beginPath();
      ctx.moveTo(partX, y);
      ctx.lineTo(partX, y + rowH);
      ctx.moveTo(amtLineX, y);
      ctx.lineTo(amtLineX, y + rowH);
      ctx.stroke();

      ctx.textAlign = 'center';
      ctx.fillStyle = '#44594F';
      ctx.font = `700 21px ${fontStack}`;
      ctx.fillText(`${def.slNo}.`, tableLeft + slW / 2, y + 28);

      ctx.textAlign = 'left';
      ctx.fillStyle = '#0F1F18';
      ctx.font = `600 21px ${fontStack}`;
      const labelStr = `${def.labelEn} (${def.labelBn})${
        matched?.monthLabelBn ? ` · ${matched.monthLabelBn}` : ''
      }`;
      ctx.fillText(labelStr, partX + 16, y + 28, amtLineX - partX - 32);

      ctx.textAlign = 'right';
      ctx.fillStyle = hasVal ? '#0B5D3B' : '#CBD7D1';
      ctx.font = `700 22px ${fontStack}`;
      ctx.fillText(
        hasVal ? formatBDT(matched!.amountPaisa) : '—',
        tableLeft + tableW - 18,
        y + 28
      );
      ctx.textAlign = 'left';
      y += rowH;
    }

    const summaryRows: Array<{
      sl: string;
      label: string;
      val: string;
      bg: string;
      color: string;
    }> = [
      {
        sl: '14.',
        label: 'Previous due (পূর্বের বকেয়া)',
        val: formatBDT(previousDuePaisa),
        bg: '#FAFBFB',
        color: '#B45309',
      },
      {
        sl: '15.',
        label: 'Paid (পরিশোধিত)',
        val: formatBDT(receipt.amountReceivedPaisa),
        bg: '#ECFDF5',
        color: '#0B5D3B',
      },
      {
        sl: '16.',
        label: 'Due (অবশিষ্ট বকেয়া)',
        val: formatBDT(receipt.remainingBalancePaisa),
        bg: '#FAFBFB',
        color: receipt.remainingBalancePaisa > 0 ? '#B91C1C' : '#0B5D3B',
      },
    ];

    for (const sr of summaryRows) {
      ctx.fillStyle = sr.bg;
      ctx.fillRect(tableLeft, y, tableW, 44);
      ctx.strokeStyle = '#94A3B8';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(tableLeft, y, tableW, 44);
      ctx.beginPath();
      ctx.moveTo(partX, y);
      ctx.lineTo(partX, y + 44);
      ctx.moveTo(amtLineX, y);
      ctx.lineTo(amtLineX, y + 44);
      ctx.stroke();

      ctx.textAlign = 'center';
      ctx.fillStyle = sr.color;
      ctx.font = `700 22px ${fontStack}`;
      ctx.fillText(sr.sl, tableLeft + slW / 2, y + 29);

      ctx.textAlign = 'left';
      ctx.fillStyle = '#0F1F18';
      ctx.fillText(sr.label, partX + 16, y + 29);

      ctx.textAlign = 'right';
      ctx.fillStyle = sr.color;
      ctx.fillText(sr.val, tableLeft + tableW - 18, y + 29);
      ctx.textAlign = 'left';
      y += 44;
    }

    // In Total row
    ctx.fillStyle = '#F2F6F4';
    ctx.fillRect(tableLeft, y, tableW, 46);
    ctx.strokeStyle = '#64748B';
    ctx.lineWidth = 2;
    ctx.strokeRect(tableLeft, y, tableW, 46);
    ctx.beginPath();
    ctx.moveTo(amtLineX, y);
    ctx.lineTo(amtLineX, y + 46);
    ctx.stroke();

    ctx.fillStyle = '#0F1F18';
    ctx.font = `700 24px ${fontStack}`;
    ctx.fillText('In Total : (সর্বমোট বিল)', tableLeft + 18, y + 31);
    ctx.textAlign = 'right';
    ctx.fillText(formatBDT(inTotalPaisa), tableLeft + tableW - 18, y + 31);
    ctx.textAlign = 'left';
    y += 46;

    // In Words row
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(tableLeft, y, tableW, 56);
    ctx.strokeStyle = '#64748B';
    ctx.lineWidth = 2;
    ctx.strokeRect(tableLeft, y, tableW, 56);
    ctx.fillStyle = '#0F1F18';
    ctx.font = `700 22px ${fontStack}`;
    ctx.fillText('In Words (কথায়) :', tableLeft + 18, y + 35);
    ctx.fillStyle = '#0B5D3B';
    ctx.fillText(inWordsText, tableLeft + 235, y + 35, tableW - 255);
    y += 74;

    if (receipt.noteBn) {
      ctx.fillStyle = '#44594F';
      ctx.font = `500 21px ${fontStack}`;
      ctx.fillText(`মন্তব্য: ${receipt.noteBn}`, tableLeft, y + 10, tableW);
    }

    // Signatures at bottom
    const sigY = H - 156;
    ctx.strokeStyle = '#64748B';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(96, sigY);
    ctx.lineTo(396, sigY);
    ctx.moveTo(W - 396, sigY);
    ctx.lineTo(W - 96, sigY);
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.fillStyle = '#44594F';
    ctx.font = `600 20px ${fontStack}`;
    ctx.fillText("Observer's Signature", 246, sigY + 30);
    ctx.fillText('(পর্যবেক্ষকের স্বাক্ষর)', 246, sigY + 54);

    ctx.fillStyle = '#0B5D3B';
    ctx.font = `700 21px ${fontStack}`;
    ctx.fillText('NB. Please save the receipt', W / 2, sigY + 26);
    ctx.fillStyle = '#687C72';
    ctx.font = `400 18px ${fontStack}`;
    ctx.fillText('অনুগ্রহ করে রসিদটি সংরক্ষণ করুন', W / 2, sigY + 52);

    ctx.fillStyle = '#44594F';
    ctx.font = `600 20px ${fontStack}`;
    ctx.fillText("Accountant's Signature", W - 246, sigY + 30);
    ctx.fillText(`(${receipt.receiverNameBn})`, W - 246, sigY + 54);
    ctx.textAlign = 'left';

    const { jsPDF } = await import('jspdf');
    const imgData = canvas.toDataURL('image/png');
    const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    pdf.addImage(imgData, 'PNG', 0, 0, 210, 297, undefined, 'FAST');
    return {
      blob: pdf.output('blob'),
      filename: `Money-Receipt-${receipt.receiptNumber}-A4.pdf`,
    };
  }

  // --- Compact Thermal Layout (80mm width -> 640px high-DPI canvas) ---
  const W = 640;
  const rowsCount = Math.max(activeItems.length, receipt.allocations.length);
  const dynamicH = 980 + rowsCount * 38 + (receipt.noteBn ? 44 : 0);
  canvas.width = W;
  canvas.height = dynamicH;

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, W, dynamicH);

  ctx.strokeStyle = '#CBD7D1';
  ctx.lineWidth = 2;
  ctx.strokeRect(18, 18, W - 36, dynamicH - 36);

  let y = 44;
  if (logoImg) {
    ctx.drawImage(logoImg, W / 2 - 44, y, 88, 88);
    y += 102;
  }

  ctx.textAlign = 'center';
  ctx.fillStyle = '#0B5D3B';
  ctx.font = `700 27px ${fontStack}`;
  const nameLines = wrapTextLines(ctx, receipt.madrasaNameBn, W - 80);
  nameLines.forEach((line) => {
    ctx.fillText(line, W / 2, y + 20);
    y += 32;
  });

  ctx.fillStyle = '#44594F';
  ctx.font = `400 18px ${fontStack}`;
  const addrLines = wrapTextLines(ctx, receipt.madrasaAddressBn, W - 80);
  addrLines.forEach((line) => {
    ctx.fillText(line, W / 2, y + 10);
    y += 24;
  });
  ctx.fillText(`মোবাইল: ${receipt.madrasaPhoneBn}`, W / 2, y + 10);
  y += 34;

  // Banner
  ctx.fillStyle = '#ECFDF5';
  ctx.fillRect(36, y, W - 72, 48);
  ctx.fillStyle = '#0B5D3B';
  ctx.font = `700 21px ${fontStack}`;
  ctx.fillText(`Money Receipt · Serial #${toBengaliDigits(receipt.receiptNumber)}`, W / 2, y + 32);
  y += 70;

  ctx.textAlign = 'left';
  const kvRows: Array<[string, string]> = [
    ['Cadet Name', receipt.studentNameBn],
    ['Cadet No / Roll', `${receipt.studentCode} · রোল ${rollLabel}`],
    ['Class', receipt.classNameBn],
    ['Month', monthsText],
    ['Date', dateTimeText],
    ['মাধ্যম', methodLabel],
    ['হিসাবরক্ষক', receipt.receiverNameBn],
  ];

  for (const [k, v] of kvRows) {
    ctx.fillStyle = '#687C72';
    ctx.font = `500 19px ${fontStack}`;
    ctx.fillText(k, 40, y);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#0F1F18';
    ctx.font = `600 19px ${fontStack}`;
    ctx.fillText(v, W - 40, y, W - 220);
    ctx.textAlign = 'left';

    ctx.strokeStyle = '#EDF2EF';
    ctx.beginPath();
    ctx.moveTo(40, y + 12);
    ctx.lineTo(W - 40, y + 12);
    ctx.stroke();
    y += 36;
  }

  // Active itemized lines
  if (activeItems.length > 0) {
    y += 6;
    ctx.fillStyle = '#44594F';
    ctx.font = `700 19px ${fontStack}`;
    ctx.fillText('খাতসমূহ (Particulars)', 40, y);
    y += 30;
    for (const item of activeItems) {
      ctx.fillStyle = '#0F1F18';
      ctx.font = `500 19px ${fontStack}`;
      ctx.fillText(
        `${toBengaliDigits(item.slNo)}. ${item.labelBn}${
          item.monthLabelBn ? ` (${item.monthLabelBn})` : ''
        }`,
        40,
        y,
        W - 210
      );
      ctx.textAlign = 'right';
      ctx.fillStyle = '#0B5D3B';
      ctx.font = `700 19px ${fontStack}`;
      ctx.fillText(formatBDT(item.amountPaisa), W - 40, y);
      ctx.textAlign = 'left';
      y += 32;
    }
  }

  // Highlighted Totals
  y += 12;
  ctx.fillStyle = '#F8FAF9';
  ctx.fillRect(36, y, W - 72, 160);
  ctx.strokeStyle = '#0B5D3B';
  ctx.lineWidth = 2;
  ctx.strokeRect(36, y, W - 72, 160);

  ctx.fillStyle = '#44594F';
  ctx.font = `600 19px ${fontStack}`;
  ctx.fillText('সর্বমোট (In Total)', 52, y + 32);
  ctx.textAlign = 'right';
  ctx.fillText(formatBDT(inTotalPaisa), W - 52, y + 32);
  ctx.textAlign = 'left';

  ctx.fillStyle = '#0B5D3B';
  ctx.font = `700 24px ${fontStack}`;
  ctx.fillText('১৫. পরিশোধিত (Paid)', 52, y + 68);
  ctx.textAlign = 'right';
  ctx.fillText(formatBDT(receipt.amountReceivedPaisa), W - 52, y + 68);
  ctx.textAlign = 'left';

  ctx.fillStyle = receipt.remainingBalancePaisa > 0 ? '#B45309' : '#0B5D3B';
  ctx.font = `700 20px ${fontStack}`;
  ctx.fillText('১৬. বকেয়া (Due)', 52, y + 102);
  ctx.textAlign = 'right';
  ctx.fillText(formatBDT(receipt.remainingBalancePaisa), W - 52, y + 102);
  ctx.textAlign = 'left';

  ctx.fillStyle = '#0F1F18';
  ctx.font = `600 17px ${fontStack}`;
  ctx.fillText(`কথায়: ${inWordsText}`, 52, y + 138, W - 104);

  y += 190;
  ctx.textAlign = 'center';
  ctx.fillStyle = '#687C72';
  ctx.font = `400 17px ${fontStack}`;
  const footerLines = wrapTextLines(ctx, receipt.footerNoteBn, W - 80);
  footerLines.forEach((line) => {
    ctx.fillText(line, W / 2, y);
    y += 24;
  });

  const { jsPDF } = await import('jspdf');
  const heightMm = Math.round((dynamicH / W) * 80);
  const imgData = canvas.toDataURL('image/png');
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: [80, heightMm] });
  pdf.addImage(imgData, 'PNG', 0, 0, 80, heightMm, undefined, 'FAST');

  return {
    blob: pdf.output('blob'),
    filename: `Money-Receipt-${receipt.receiptNumber}-compact.pdf`,
  };
}

export async function downloadReceiptPdf(
  receipt: IssuedReceiptRecord,
  layout: ReceiptLayoutMode
): Promise<string> {
  const { blob, filename } = await generateBengaliReceiptPdfBlob(receipt, layout);
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.rel = 'noopener';
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  window.setTimeout(() => {
    link.remove();
    URL.revokeObjectURL(url);
  }, 3000);
  return filename;
}

export function buildShareableReceiptSummaryBn(receipt: IssuedReceiptRecord): string {
  const monthsText = formatReceiptBillingMonthsBn(receipt);
  const methodLabel = PAYMENT_METHOD_LABELS[receipt.paymentMethod] ?? receipt.paymentMethod;
  const { activeItems, previousDuePaisa, inTotalPaisa, inWordsText, rollLabel } =
    resolveFinancialFields(receipt);

  const itemLines = activeItems.map(
    (item) =>
      `  ${toBengaliDigits(item.slNo)}. ${item.labelBn}${
        item.monthLabelBn ? ` (${item.monthLabelBn})` : ''
      }: ${formatBDT(item.amountPaisa)}`
  );

  return [
    `${receipt.madrasaNameBn}`,
    `${receipt.madrasaAddressBn} | মোবাইল: ${receipt.madrasaPhoneBn}`,
    `────────────────────`,
    `Money Receipt · Serial No: ${toBengaliDigits(receipt.receiptNumber)}`,
    `Cadet Name: ${receipt.studentNameBn} (${receipt.studentCode})`,
    `Roll: ${rollLabel} · Class: ${receipt.classNameBn}`,
    `Month: ${monthsText}`,
    `Date: ${formatPaymentDateTimeBn(receipt.paymentDateIso)}`,
    ...(itemLines.length > 0 ? ['খাতসমূহ:', ...itemLines] : []),
    previousDuePaisa > 0 ? `১৪. পূর্বের বকেয়া: ${formatBDT(previousDuePaisa)}` : null,
    `সর্বমোট (In Total): ${formatBDT(inTotalPaisa)}`,
    `১৫. পরিশোধিত (Paid): ${formatBDT(receipt.amountReceivedPaisa)} (${methodLabel})`,
    `১৬. বকেয়া (Due): ${formatBDT(receipt.remainingBalancePaisa)}`,
    `কথায়: ${inWordsText}`,
    receipt.transactionRef ? `ট্রানজেকশন আইডি: ${receipt.transactionRef}` : null,
    `হিসাবরক্ষক: ${receipt.receiverNameBn}`,
  ]
    .filter(Boolean)
    .join('\n');
}

function tryLegacyCopyToClipboard(text: string): boolean {
  if (typeof document === 'undefined') return false;
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'fixed';
  textarea.style.top = '-9999px';
  textarea.style.left = '-9999px';
  textarea.style.opacity = '0';
  document.body.appendChild(textarea);

  try {
    textarea.focus();
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    textarea.remove();
  }
}

export async function shareReceiptDocument(
  receipt: IssuedReceiptRecord,
  layout: ReceiptLayoutMode
): Promise<{
  method: 'native-pdf' | 'native-text' | 'clipboard' | 'manual-copy';
  summaryText?: string;
  messageBn: string;
}> {
  const summaryText = buildShareableReceiptSummaryBn(receipt);
  const title = `Money Receipt #${receipt.receiptNumber}`;

  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      const { blob, filename } = await generateBengaliReceiptPdfBlob(receipt, layout);
      const pdfFile = new File([blob], filename, { type: 'application/pdf' });
      if (typeof navigator.canShare === 'function' && navigator.canShare({ files: [pdfFile] })) {
        await navigator.share({
          title,
          text: summaryText,
          files: [pdfFile],
        });
        return {
          method: 'native-pdf',
          messageBn: 'বাংলা পিডিএফ রসিদ সফলভাবে শেয়ার করা হয়েছে।',
        };
      }
      await navigator.share({ title, text: summaryText });
      return {
        method: 'native-text',
        messageBn: 'রসিদের সারসংক্ষেপ সফলভাবে শেয়ার করা হয়েছে।',
      };
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return { method: 'native-text', messageBn: 'শেয়ার বাতিল করা হয়েছে।' };
      }
      // Fall through cleanly to clipboard copy
    }
  }

  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(summaryText);
      return {
        method: 'clipboard',
        messageBn:
          'রসিদের সম্পূর্ণ বাংলা বিবরণ ক্লিপবোর্ডে কপি হয়েছে — হোয়াটসঅ্যাপ বা মেসেজে পেস্ট করে পাঠাতে পারবেন।',
      };
    } catch {
      // Clipboard API blocked in iframe permissions policy; try execCommand fallback
    }
  }

  if (tryLegacyCopyToClipboard(summaryText)) {
    return {
      method: 'clipboard',
      messageBn:
        'রসিদের সম্পূর্ণ বাংলা বিবরণ ক্লিপবোর্ডে কপি হয়েছে — হোয়াটসঅ্যাপ বা মেসেজে পেস্ট করে পাঠাতে পারবেন।',
    };
  }

  return {
    method: 'manual-copy',
    summaryText,
    messageBn:
      'সরাসরি ক্লিপবোর্ড কপি সীমাবদ্ধ থাকায় নিচের বক্স থেকে রসিদের বিবরণ কপি করুন অথবা পিডিএফ ডাউনলোড করুন।',
  };
}
