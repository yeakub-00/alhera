import { getAccessToken } from '../auth/tokenMemory';
import { AL_HERA_MADRASA_INFO } from '../constants/feeParticulars';
import type { CashbookReportResponse, ExpenseRecord } from '../types/expenses';
import type { ArrearInvoiceItem } from '../types/waiversArrears';
import { formatBDT, paisaToBdt, toBengaliDigits } from './currency';
import { formatMonthYearBn, formatShortDateBn } from './dates';
import { getAbsoluteMadrasaLogoUrl } from './receiptPdfGenerator';
import { billingMonthToYearMonth } from '../validation/invoiceSchema';
import { PAYMENT_METHOD_LABELS } from '../validation/paymentSchema';
import { EXPENSE_CATEGORY_LABELS } from '../types/expenses';

function paisaToTakaNumber(paisa: number): number {
  return Math.round(paisaToBdt(paisa) * 100) / 100;
}

const REPORT_PRINT_SNAPSHOT_PREFIX = 'mfm_report_print_snapshot_';

function escapeHtml(value: string | null | undefined): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

function sanitizeFilenamePart(value: string): string {
  const cleaned = value
    .trim()
    .replace(/\s+/g, '-')
    .replace(/[^a-zA-Z0-9\u0980-\u09FF_-]/g, '');
  return cleaned || 'all';
}

export interface PrintReportResult {
  status: 'printed' | 'blocked_in_preview';
  printPageUrl?: string;
  messageBn: string;
}

export function saveReportPrintSnapshot(titleBn: string, html: string): string {
  const key = `rep-${Date.now().toString(36)}`;
  try {
    if (typeof localStorage !== 'undefined') {
      const existingKeys = Object.keys(localStorage)
        .filter((k) => k.startsWith(REPORT_PRINT_SNAPSHOT_PREFIX))
        .sort();
      while (existingKeys.length >= 4) {
        const oldest = existingKeys.shift();
        if (oldest) localStorage.removeItem(oldest);
      }
      localStorage.setItem(
        `${REPORT_PRINT_SNAPSHOT_PREFIX}${key}`,
        JSON.stringify({ titleBn, html })
      );
    }
  } catch {
    // Ignore storage quota errors gracefully
  }
  if (typeof window === 'undefined') return `?printReport=${encodeURIComponent(key)}`;
  return `${window.location.origin}${window.location.pathname}?printReport=${encodeURIComponent(key)}`;
}

export function loadReportPrintSnapshot(
  key: string
): { titleBn: string; html: string } | null {
  if (!key || typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(`${REPORT_PRINT_SNAPSHOT_PREFIX}${key}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { titleBn?: string; html?: string };
    if (!parsed?.html) return null;
    return {
      titleBn: parsed.titleBn ?? 'প্রিন্ট প্রতিবেদন',
      html: parsed.html,
    };
  } catch {
    return null;
  }
}

export async function saveReportPrintSnapshotAsync(
  titleBn: string,
  html: string
): Promise<string> {
  const localUrl = saveReportPrintSnapshot(titleBn, html);
  try {
    const token = getAccessToken();
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetch('/api/print-snapshots', {
      method: 'POST',
      headers,
      body: JSON.stringify({ kind: 'report', titleBn, html }),
    });
    if (res.ok) {
      const data = (await res.json()) as { key?: string };
      if (data?.key && typeof window !== 'undefined') {
        return `${window.location.origin}${window.location.pathname}?printReport=${encodeURIComponent(data.key)}`;
      }
    }
  } catch {
    // Fall back to localStorage URL cleanly
  }
  return localUrl;
}

export async function fetchReportPrintSnapshot(
  key: string
): Promise<{ titleBn: string; html: string } | null> {
  const local = loadReportPrintSnapshot(key);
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
    const parsed = (await res.json()) as { titleBn?: string; html?: string };
    if (!parsed?.html) return null;
    return {
      titleBn: parsed.titleBn ?? 'প্রিন্ট প্রতিবেদন',
      html: parsed.html,
    };
  } catch {
    return null;
  }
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

export async function printReportHtmlDocument(
  titleBn: string,
  html: string
): Promise<PrintReportResult> {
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
    window.setTimeout(cleanupPortal, 60_000);
    return {
      status: 'printed',
      messageBn: 'প্রিন্ট প্রিভিউ প্রস্তুত ও প্রিন্ট ডায়ালগ খোলা হয়েছে।',
    };
  }

  cleanupPortal();
  const printPageUrl = await saveReportPrintSnapshotAsync(titleBn, html);
  return {
    status: 'blocked_in_preview',
    printPageUrl,
    messageBn:
      'প্রিভিউ উইন্ডোতে সরাসরি প্রিন্ট ব্লক করা আছে — প্রিন্ট করতে "নতুন ট্যাবে প্রিন্ট করুন" বাটনে ক্লিক করুন।',
  };
}

// ==================== DUE LIST EXCEL & A4 PRINT ====================

export async function exportDueListToExcel(
  items: readonly ArrearInvoiceItem[],
  meta: {
    classNameBn: string;
    billingMonth: string;
    totalOutstandingPaisa: number;
  }
): Promise<string> {
  const XLSX = await import('xlsx');
  const rows = items.map((item, idx) => ({
    'ক্রম': idx + 1,
    'শিক্ষার্থী আইডি': item.studentCode,
    'শিক্ষার্থীর নাম': item.fullNameBn,
    'পিতার নাম': item.fatherNameBn || '—',
    'অভিভাবকের মোবাইল': item.guardianPhone || '—',
    'শ্রেণি': item.classNameBn,
    'বকেয়া মাস': formatMonthYearBn(item.invoiceMonth),
    'নিট বিল (৳)': paisaToTakaNumber(item.netPayablePaisa),
    'পরিশোধিত (৳)': paisaToTakaNumber(item.successfulAllocationsPaisa),
    'রিভার্সাল/সমন্বয় (৳)': paisaToTakaNumber(item.refundReversalsPaisa),
    'বকেয়া (৳)': paisaToTakaNumber(item.outstandingBalancePaisa),
    'অবস্থা': item.arrearStatus === 'partial' ? 'আংশিক পরিশোধিত' : 'অপরিশোধিত',
  }));

  rows.push({
    'ক্রম': items.length + 1,
    'শিক্ষার্থী আইডি': '',
    'শিক্ষার্থীর নাম': 'সর্বমোট বকেয়া',
    'পিতার নাম': '',
    'অভিভাবকের মোবাইল': '',
    'শ্রেণি': meta.classNameBn === 'all' ? 'সকল শ্রেণি' : meta.classNameBn,
    'বকেয়া মাস':
      meta.billingMonth === 'all'
        ? 'সকল মাস'
        : formatMonthYearBn(billingMonthToYearMonth(meta.billingMonth)),
    'নিট বিল (৳)': paisaToTakaNumber(items.reduce((s, r) => s + r.netPayablePaisa, 0)),
    'পরিশোধিত (৳)': paisaToTakaNumber(
      items.reduce((s, r) => s + r.successfulAllocationsPaisa, 0)
    ),
    'রিভার্সাল/সমন্বয় (৳)': paisaToTakaNumber(
      items.reduce((s, r) => s + r.refundReversalsPaisa, 0)
    ),
    'বকেয়া (৳)': paisaToTakaNumber(meta.totalOutstandingPaisa),
    'অবস্থা': `${items.length} টি বিল`,
  });

  const classMap = new Map<string, { bills: number; students: Set<string>; totalPaisa: number }>();
  for (const item of items) {
    const entry = classMap.get(item.classNameBn) ?? {
      bills: 0,
      students: new Set<string>(),
      totalPaisa: 0,
    };
    entry.bills += 1;
    entry.students.add(item.studentId);
    entry.totalPaisa += item.outstandingBalancePaisa;
    classMap.set(item.classNameBn, entry);
  }

  const classSummaryRows = Array.from(classMap.entries()).map(([cls, info]) => ({
    'শ্রেণি': cls,
    'শিক্ষার্থী সংখ্যা': info.students.size,
    'বকেয়া বিল সংখ্যা': info.bills,
    'মোট বকেয়া (৳)': paisaToTakaNumber(info.totalPaisa),
  }));

  const wb = XLSX.utils.book_new();
  const wsMain = XLSX.utils.json_to_sheet(rows);
  wsMain['!cols'] = [
    { wch: 6 },
    { wch: 16 },
    { wch: 24 },
    { wch: 22 },
    { wch: 16 },
    { wch: 16 },
    { wch: 16 },
    { wch: 13 },
    { wch: 13 },
    { wch: 16 },
    { wch: 13 },
    { wch: 16 },
  ];
  XLSX.utils.book_append_sheet(wb, wsMain, 'বকেয়া তালিকা');

  const wsSummary = XLSX.utils.json_to_sheet(classSummaryRows);
  wsSummary['!cols'] = [{ wch: 20 }, { wch: 18 }, { wch: 18 }, { wch: 16 }];
  XLSX.utils.book_append_sheet(wb, wsSummary, 'শ্রেণি সারসংক্ষেপ');

  const filename = `AL-HERA-Due-List-${sanitizeFilenamePart(
    meta.classNameBn
  )}-${sanitizeFilenamePart(meta.billingMonth)}-${todayIsoDate()}.xlsx`;
  XLSX.writeFile(wb, filename);
  return filename;
}

export function buildDueListPrintHtml(
  items: readonly ArrearInvoiceItem[],
  meta: {
    classNameBn: string;
    billingMonth: string;
    totalOutstandingPaisa: number;
    madrasaNameBn?: string;
    addressBn?: string;
    phoneBn?: string;
  }
): string {
  const madrasaName = meta.madrasaNameBn ?? AL_HERA_MADRASA_INFO.nameEn;
  const address = meta.addressBn ?? AL_HERA_MADRASA_INFO.addressBn;
  const phone = meta.phoneBn ?? AL_HERA_MADRASA_INFO.phoneBn;
  const classLabel = meta.classNameBn === 'all' ? 'সকল শ্রেণি' : meta.classNameBn;
  const monthLabel =
    meta.billingMonth === 'all'
      ? 'সকল বকেয়া মাস'
      : formatMonthYearBn(billingMonthToYearMonth(meta.billingMonth));

  const rowsHtml = items
    .map(
      (item, idx) => `
      <tr>
        <td class="sl">${escapeHtml(toBengaliDigits(idx + 1))}</td>
        <td>
          <strong>${escapeHtml(item.fullNameBn)}</strong><br/>
          <span class="sub">${escapeHtml(item.studentCode)} · পিতা: ${escapeHtml(
            item.fatherNameBn || '—'
          )}</span>
        </td>
        <td>${escapeHtml(item.guardianPhone || '—')}</td>
        <td>${escapeHtml(item.classNameBn)}</td>
        <td>${escapeHtml(formatMonthYearBn(item.invoiceMonth))}</td>
        <td class="num">${escapeHtml(formatBDT(item.netPayablePaisa))}</td>
        <td class="num">${escapeHtml(formatBDT(item.successfulAllocationsPaisa))}</td>
        <td class="num due">${escapeHtml(formatBDT(item.outstandingBalancePaisa))}</td>
      </tr>`
    )
    .join('');

  return `<!DOCTYPE html>
<html lang="bn">
<head>
  <meta charset="UTF-8" />
  <title>বকেয়া তালিকা · ${escapeHtml(classLabel)}</title>
  <style>
    @page { size: A4 portrait; margin: 12mm; }
    * { box-sizing: border-box; }
    body { font-family: "Kalpurush", "Noto Sans Bengali", system-ui, sans-serif; color: #0F1F18; margin: 0; padding: 0; background: #fff; }
    .sheet { max-width: 780px; margin: 0 auto; padding: 14px 18px; }
    .header { display: flex; align-items: center; gap: 14px; border-bottom: 2px solid #0B5D3B; padding-bottom: 10px; }
    .logo { width: 68px; height: 68px; flex-shrink: 0; display: flex; align-items: center; justify-content: center; background: #FFFFFF; }
    .logo img { width: 100%; height: 100%; object-fit: contain; display: block; }
    .header-text { flex: 1; text-align: center; }
    .title-main { font-size: 20px; font-weight: 700; color: #0B5D3B; margin: 0; }
    .title-sub { font-size: 12px; color: #44594F; margin: 2px 0 0; }
    .banner { display: flex; justify-content: space-between; align-items: center; margin: 10px 0; padding: 8px 12px; background: #ECFDF5; border: 1px solid #A7F3D0; border-radius: 8px; font-size: 12.5px; }
    .banner strong { color: #0B5D3B; }
    table { width: 100%; border-collapse: collapse; margin-top: 8px; font-size: 12px; }
    th { background: #ECFDF5; color: #0B5D3B; font-weight: 700; padding: 6px 8px; border: 1px solid #94A3B8; text-align: left; }
    td { padding: 5px 8px; border: 1px solid #CBD7D1; vertical-align: top; }
    .sl { width: 34px; text-align: center; font-weight: 700; }
    .num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; font-weight: 600; }
    .due { color: #B91C1C; font-weight: 700; }
    .sub { font-size: 11px; color: #687C72; }
    .total-row { background: #F2F6F4; font-weight: 700; font-size: 13px; }
    .sigs { display: flex; justify-content: space-between; margin-top: 34px; font-size: 12px; color: #44594F; }
    .sig { width: 200px; text-align: center; border-top: 1px solid #64748B; padding-top: 5px; }
  </style>
</head>
<body>
  <div class="sheet">
    <div class="header">
      <div class="logo"><img src="${escapeHtml(getAbsoluteMadrasaLogoUrl())}" alt="AL-HERA DAKHIL MADRASAH Logo" /></div>
      <div class="header-text">
        <h1 class="title-main">${escapeHtml(madrasaName)}</h1>
        <p class="title-sub">${escapeHtml(address)} · মোবাইল: ${escapeHtml(phone)}</p>
        <p class="title-sub" style="font-weight:700;color:#0B5D3B;margin-top:4px;">শিক্ষার্থীদের বকেয়া ফি তালিকা (Due List)</p>
      </div>
    </div>
    <div class="banner">
      <div>শ্রেণি: <strong>${escapeHtml(classLabel)}</strong> · মাস: <strong>${escapeHtml(monthLabel)}</strong></div>
      <div>বিল সংখ্যা: <strong>${escapeHtml(toBengaliDigits(items.length))} টি</strong> · মোট বকেয়া: <strong style="color:#B91C1C">${escapeHtml(formatBDT(meta.totalOutstandingPaisa))}</strong></div>
      <div>তারিখ: <strong>${escapeHtml(formatShortDateBn(todayIsoDate()))}</strong></div>
    </div>
    <table>
      <thead>
        <tr>
          <th class="sl">ক্রম</th>
          <th>শিক্ষার্থী ও পিতার নাম</th>
          <th>অভিভাবকের মোবাইল</th>
          <th>শ্রেণি</th>
          <th>মাস</th>
          <th class="num">নিট বিল</th>
          <th class="num">জমা</th>
          <th class="num">বকেয়া</th>
        </tr>
      </thead>
      <tbody>
        ${rowsHtml}
        <tr class="total-row">
          <td colspan="7" style="text-align:right">সর্বমোট বকেয়া পরিমাণ :</td>
          <td class="num due">${escapeHtml(formatBDT(meta.totalOutstandingPaisa))}</td>
        </tr>
      </tbody>
    </table>
    <div class="sigs">
      <div class="sig">হিসাবরক্ষকের স্বাক্ষর</div>
      <div class="sig">অধ্যক্ষ / মুহতামিম</div>
    </div>
  </div>
</body>
</html>`;
}

export async function printDueListA4(
  items: readonly ArrearInvoiceItem[],
  meta: {
    classNameBn: string;
    billingMonth: string;
    totalOutstandingPaisa: number;
    madrasaNameBn?: string;
    addressBn?: string;
    phoneBn?: string;
  }
): Promise<PrintReportResult> {
  const html = buildDueListPrintHtml(items, meta);
  return printReportHtmlDocument('বকেয়া তালিকা (A4)', html);
}

// ==================== CASHBOOK EXCEL & A4 PRINT ====================

export async function exportCashbookToExcel(
  report: CashbookReportResponse,
  expenses: readonly ExpenseRecord[],
  meta: {
    periodLabelBn: string;
  }
): Promise<string> {
  const XLSX = await import('xlsx');
  const summaryRows = [
    { 'বিবরণ': 'সময়কাল', 'মান / পরিমাণ': meta.periodLabelBn },
    { 'বিবরণ': 'মোট ফি আদায় (আয়)', 'মান / পরিমাণ': paisaToTakaNumber(report.totalIncomePaisa) },
    { 'বিবরণ': 'নগদ ফি আদায়', 'মান / পরিমাণ': paisaToTakaNumber(report.cashIncomePaisa) },
    { 'বিবরণ': 'ডিজিটাল/ব্যাংক ফি আদায়', 'মান / পরিমাণ': paisaToTakaNumber(report.digitalIncomePaisa) },
    { 'বিবরণ': 'মোট মাদ্রাসা খরচ (ব্যয়)', 'মান / পরিমাণ': paisaToTakaNumber(report.totalExpensePaisa) },
    { 'বিবরণ': 'নগদ খরচ', 'মান / পরিমাণ': paisaToTakaNumber(report.cashExpensePaisa) },
    { 'বিবরণ': 'ডিজিটাল/ব্যাংক খরচ', 'মান / পরিমাণ': paisaToTakaNumber(report.digitalExpensePaisa) },
    { 'বিবরণ': 'নিট ক্যাশ ব্যালেন্স (আয় − ব্যয়)', 'মান / পরিমাণ': paisaToTakaNumber(report.netBalancePaisa) },
    { 'বিবরণ': 'হাতে নগদ স্থিতি (নগদ আয় − নগদ ব্যয়)', 'মান / পরিমাণ': paisaToTakaNumber(report.netCashInHandPaisa) },
  ];

  const ledgerRows = report.entries.map((entry, idx) => ({
    'ক্রম': idx + 1,
    'তারিখ': formatShortDateBn(entry.dateIso.slice(0, 10)),
    'ধরন': entry.entryType === 'income' ? 'আয় (ফি আদায়)' : 'ব্যয় (খরচ)',
    'রেফারেন্স নং': entry.referenceNo,
    'বিবরণ': entry.titleBn,
    'শিক্ষার্থী / প্রাপক': entry.partyBn,
    'মাধ্যম / খাত': entry.categoryOrMethodBn,
    'আয় (৳)': entry.entryType === 'income' ? paisaToTakaNumber(entry.amountPaisa) : 0,
    'ব্যয় (৳)': entry.entryType === 'expense' ? paisaToTakaNumber(entry.amountPaisa) : 0,
    'লিপিবদ্ধকারী': entry.recordedByNameBn,
  }));

  const expenseRows = expenses.map((exp, idx) => ({
    'ক্রম': idx + 1,
    'ভাউচার নং': exp.voucherNumber,
    'তারিখ': formatShortDateBn(exp.expenseDate),
    'খাত': EXPENSE_CATEGORY_LABELS[exp.category] ?? exp.category,
    'খরচের বিবরণ': exp.titleBn,
    'কাকে প্রদান': exp.paidToBn || '—',
    'মাধ্যম': PAYMENT_METHOD_LABELS[exp.paymentMethod] ?? exp.paymentMethod,
    'পরিমাণ (৳)': paisaToTakaNumber(exp.amountPaisa),
    'মন্তব্য': exp.noteBn || '',
    'হিসাবরক্ষক': exp.recordedByNameBn,
  }));

  const wb = XLSX.utils.book_new();
  const wsSummary = XLSX.utils.json_to_sheet(summaryRows);
  wsSummary['!cols'] = [{ wch: 36 }, { wch: 24 }];
  XLSX.utils.book_append_sheet(wb, wsSummary, 'ক্যাশবুক সারসংক্ষেপ');

  const wsLedger = XLSX.utils.json_to_sheet(ledgerRows);
  wsLedger['!cols'] = [
    { wch: 6 },
    { wch: 15 },
    { wch: 15 },
    { wch: 18 },
    { wch: 26 },
    { wch: 22 },
    { wch: 22 },
    { wch: 13 },
    { wch: 13 },
    { wch: 18 },
  ];
  XLSX.utils.book_append_sheet(wb, wsLedger, 'সমন্বিত লেজার');

  const wsExpenses = XLSX.utils.json_to_sheet(expenseRows);
  wsExpenses['!cols'] = [
    { wch: 6 },
    { wch: 14 },
    { wch: 15 },
    { wch: 24 },
    { wch: 26 },
    { wch: 20 },
    { wch: 14 },
    { wch: 13 },
    { wch: 22 },
    { wch: 18 },
  ];
  XLSX.utils.book_append_sheet(wb, wsExpenses, 'খরচের ভাউচার');

  const filename = `AL-HERA-Cashbook-${todayIsoDate()}.xlsx`;
  XLSX.writeFile(wb, filename);
  return filename;
}

export function buildCashbookPrintHtml(
  report: CashbookReportResponse,
  meta: {
    periodLabelBn: string;
    madrasaNameBn?: string;
    addressBn?: string;
    phoneBn?: string;
  }
): string {
  const madrasaName = meta.madrasaNameBn ?? AL_HERA_MADRASA_INFO.nameEn;
  const address = meta.addressBn ?? AL_HERA_MADRASA_INFO.addressBn;
  const phone = meta.phoneBn ?? AL_HERA_MADRASA_INFO.phoneBn;

  const categoryRowsHtml = report.expenseByCategory
    .map(
      (cat) => `
      <tr>
        <td>${escapeHtml(cat.labelBn)}</td>
        <td class="num">${escapeHtml(toBengaliDigits(cat.count))} টি</td>
        <td class="num due">${escapeHtml(formatBDT(cat.totalPaisa))}</td>
      </tr>`
    )
    .join('');

  const ledgerRowsHtml = report.entries
    .map(
      (entry, idx) => `
      <tr>
        <td class="sl">${escapeHtml(toBengaliDigits(idx + 1))}</td>
        <td>${escapeHtml(formatShortDateBn(entry.dateIso.slice(0, 10)))}</td>
        <td><strong>${escapeHtml(entry.referenceNo)}</strong></td>
        <td>
          <strong>${escapeHtml(entry.titleBn)}</strong><br/>
          <span class="sub">${escapeHtml(entry.partyBn)} · ${escapeHtml(entry.categoryOrMethodBn)}</span>
        </td>
        <td class="num inc">${entry.entryType === 'income' ? escapeHtml(formatBDT(entry.amountPaisa)) : '—'}</td>
        <td class="num due">${entry.entryType === 'expense' ? escapeHtml(formatBDT(entry.amountPaisa)) : '—'}</td>
      </tr>`
    )
    .join('');

  return `<!DOCTYPE html>
<html lang="bn">
<head>
  <meta charset="UTF-8" />
  <title>আয়-ব্যয় ও ক্যাশবুক · ${escapeHtml(meta.periodLabelBn)}</title>
  <style>
    @page { size: A4 portrait; margin: 12mm; }
    * { box-sizing: border-box; }
    body { font-family: "Kalpurush", "Noto Sans Bengali", system-ui, sans-serif; color: #0F1F18; margin: 0; padding: 0; background: #fff; }
    .sheet { max-width: 780px; margin: 0 auto; padding: 14px 18px; }
    .header { display: flex; align-items: center; gap: 14px; border-bottom: 2px solid #0B5D3B; padding-bottom: 10px; }
    .logo { width: 68px; height: 68px; flex-shrink: 0; display: flex; align-items: center; justify-content: center; background: #FFFFFF; }
    .logo img { width: 100%; height: 100%; object-fit: contain; display: block; }
    .header-text { flex: 1; text-align: center; }
    .title-main { font-size: 20px; font-weight: 700; color: #0B5D3B; margin: 0; }
    .title-sub { font-size: 12px; color: #44594F; margin: 2px 0 0; }
    .kpis { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin: 12px 0; }
    .kpi { border: 1px solid #CBD7D1; border-radius: 8px; padding: 8px 10px; background: #F8FAF9; }
    .kpi-lbl { font-size: 11px; color: #687C72; }
    .kpi-val { font-size: 15px; font-weight: 700; margin-top: 2px; font-variant-numeric: tabular-nums; }
    .inc { color: #0B5D3B; }
    .due { color: #B91C1C; }
    .sec-title { font-size: 13px; font-weight: 700; color: #0B5D3B; margin: 14px 0 6px; }
    table { width: 100%; border-collapse: collapse; font-size: 12px; }
    th { background: #ECFDF5; color: #0B5D3B; font-weight: 700; padding: 6px 8px; border: 1px solid #94A3B8; text-align: left; }
    td { padding: 5px 8px; border: 1px solid #CBD7D1; vertical-align: top; }
    .sl { width: 34px; text-align: center; font-weight: 700; }
    .num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; font-weight: 700; }
    .sub { font-size: 11px; color: #687C72; }
    .total-row { background: #F2F6F4; font-weight: 700; }
    .sigs { display: flex; justify-content: space-between; margin-top: 34px; font-size: 12px; color: #44594F; }
    .sig { width: 200px; text-align: center; border-top: 1px solid #64748B; padding-top: 5px; }
  </style>
</head>
<body>
  <div class="sheet">
    <div class="header">
      <div class="logo"><img src="${escapeHtml(getAbsoluteMadrasaLogoUrl())}" alt="AL-HERA DAKHIL MADRASAH Logo" /></div>
      <div class="header-text">
        <h1 class="title-main">${escapeHtml(madrasaName)}</h1>
        <p class="title-sub">${escapeHtml(address)} · মোবাইল: ${escapeHtml(phone)}</p>
        <p class="title-sub" style="font-weight:700;color:#0B5D3B;margin-top:4px;">আয়-ব্যয় ও ক্যাশবুক প্রতিবেদন · ${escapeHtml(meta.periodLabelBn)}</p>
      </div>
    </div>

    <div class="kpis">
      <div class="kpi">
        <div class="kpi-lbl">মোট ফি আদায় (${escapeHtml(toBengaliDigits(report.incomeCount))} টি)</div>
        <div class="kpi-val inc">${escapeHtml(formatBDT(report.totalIncomePaisa))}</div>
      </div>
      <div class="kpi">
        <div class="kpi-lbl">মোট খরচ (${escapeHtml(toBengaliDigits(report.expenseCount))} টি)</div>
        <div class="kpi-val due">${escapeHtml(formatBDT(report.totalExpensePaisa))}</div>
      </div>
      <div class="kpi">
        <div class="kpi-lbl">নিট ব্যালেন্স</div>
        <div class="kpi-val ${report.netBalancePaisa >= 0 ? 'inc' : 'due'}">${escapeHtml(formatBDT(report.netBalancePaisa))}</div>
      </div>
      <div class="kpi">
        <div class="kpi-lbl">হাতে নগদ স্থিতি</div>
        <div class="kpi-val">${escapeHtml(formatBDT(report.netCashInHandPaisa))}</div>
      </div>
    </div>

    ${
      report.expenseByCategory.length > 0
        ? `<div class="sec-title">খাতভিত্তিক মাদ্রাসা খরচ</div>
    <table>
      <thead>
        <tr>
          <th>খরচের খাত</th>
          <th class="num">ভাউচার</th>
          <th class="num">মোট ব্যয়</th>
        </tr>
      </thead>
      <tbody>
        ${categoryRowsHtml}
      </tbody>
    </table>`
        : ''
    }

    <div class="sec-title">সমন্বিত আয়-ব্যয় লেজার</div>
    <table>
      <thead>
        <tr>
          <th class="sl">ক্রম</th>
          <th>তারিখ</th>
          <th>রেফারেন্স</th>
          <th>বিবরণ ও মাধ্যম/খাত</th>
          <th class="num">আয় (৳)</th>
          <th class="num">ব্যয় (৳)</th>
        </tr>
      </thead>
      <tbody>
        ${ledgerRowsHtml || '<tr><td colspan="6" style="text-align:center;color:#687C72;">এই সময়কালে কোনো লেনদেন নেই</td></tr>'}
        <tr class="total-row">
          <td colspan="4" style="text-align:right">সর্বমোট আয় ও ব্যয় :</td>
          <td class="num inc">${escapeHtml(formatBDT(report.totalIncomePaisa))}</td>
          <td class="num due">${escapeHtml(formatBDT(report.totalExpensePaisa))}</td>
        </tr>
      </tbody>
    </table>

    <div class="sigs">
      <div class="sig">হিসাবরক্ষকের স্বাক্ষর</div>
      <div class="sig">অধ্যক্ষ / মুহতামিম</div>
    </div>
  </div>
</body>
</html>`;
}

export async function printCashbookA4(
  report: CashbookReportResponse,
  meta: {
    periodLabelBn: string;
    madrasaNameBn?: string;
    addressBn?: string;
    phoneBn?: string;
  }
): Promise<PrintReportResult> {
  const html = buildCashbookPrintHtml(report, meta);
  return printReportHtmlDocument(`ক্যাশবুক · ${meta.periodLabelBn}`, html);
}
