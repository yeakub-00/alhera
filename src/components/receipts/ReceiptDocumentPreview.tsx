import {
  deriveRollNumberFromCode,
  FEE_PARTICULARS,
} from '../../constants/feeParticulars';
import type { IssuedFeeLineItem, IssuedReceiptRecord, ReceiptLayoutMode } from '../../types';
import { amountToBengaliWords, formatBDT, toBengaliDigits } from '../../utils/currency';
import { formatMonthYearBn, formatShortDateBn } from '../../utils/dates';
import { formatReceiptBillingMonthsBn } from '../../utils/receiptPdfGenerator';
import { PAYMENT_METHOD_LABELS } from '../../validation/paymentSchema';
import { MadrasaLogoMark } from './MadrasaLogoMark';

export interface ReceiptDocumentPreviewProps {
  receipt: IssuedReceiptRecord;
  layout: ReceiptLayoutMode;
}

function formatDateTimeBn(iso: string): string {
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
  // Fallback for legacy receipts without feeItems snapshot
  if (receipt.allocatedTotalPaisa > 0) {
    map.set('monthly_tuition_fee', {
      slNo: 6,
      key: 'monthly_tuition_fee',
      labelBn: 'মাসিক টিউশন ফি',
      labelEn: 'Monthly Tution Fee',
      amountPaisa: receipt.allocatedTotalPaisa,
      monthLabelBn: receipt.tuitionMonthLabelBn ?? formatReceiptBillingMonthsBn(receipt),
    });
  }
  return map;
}

export function ReceiptDocumentPreview({ receipt, layout }: ReceiptDocumentPreviewProps) {
  const monthsLabel = receipt.tuitionMonthLabelBn || formatReceiptBillingMonthsBn(receipt);
  const methodLabel = PAYMENT_METHOD_LABELS[receipt.paymentMethod] ?? receipt.paymentMethod;
  const dateTimeLabel = formatDateTimeBn(receipt.paymentDateIso);
  const dateOnlyLabel = formatShortDateBn(receipt.paymentDateIso.slice(0, 10));
  const rollLabel = toBengaliDigits(receipt.rollNo ?? deriveRollNumberFromCode(receipt.studentCode));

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

  if (layout === 'compact') {
    return (
      <div className="mx-auto w-full max-w-[340px] rounded-xl bg-white border border-dashed border-[#94A3B8] p-4 text-[#0F1F18] space-y-3 shadow-xs">
        {/* Compact Header */}
        <div className="flex flex-col items-center text-center pb-3 border-b border-dashed border-[#CBD7D1]">
          <MadrasaLogoMark size="sm" />
          <h3 className="mt-2 text-sm font-bold text-[#0B5D3B] leading-snug tracking-wide">
            {receipt.madrasaNameBn}
          </h3>
          <p className="mt-0.5 text-[11px] text-[#44594F] leading-snug">
            {receipt.madrasaAddressBn}
          </p>
          <p className="text-[11px] text-[#44594F]">মোবাইল: {receipt.madrasaPhoneBn}</p>
        </div>

        {/* Serial No & Money Receipt */}
        <div className="rounded-lg bg-[#ECFDF5] border border-[#B7E2CF] px-3 py-1.5 flex items-center justify-between text-xs">
          <span className="font-bold text-[#0B5D3B]">Money Receipt (মানি রসিদ)</span>
          <span className="font-bold text-[#0F1F18] tabular-nums-bn">
            Serial #{toBengaliDigits(receipt.receiptNumber)}
          </span>
        </div>

        {/* Key-Value Lines */}
        <div className="space-y-1.5 text-xs">
          <div className="flex justify-between gap-2 pb-1 border-b border-dashed border-[#EDF2EF]">
            <span className="text-[#687C72] shrink-0">Cadet Name (শিক্ষার্থী)</span>
            <span className="font-semibold text-right">{receipt.studentNameBn}</span>
          </div>
          <div className="flex justify-between gap-2 pb-1 border-b border-dashed border-[#EDF2EF]">
            <span className="text-[#687C72] shrink-0">Cadet No · Roll · Class</span>
            <span className="font-semibold text-right">
              {receipt.studentCode} · রোল {rollLabel} · {receipt.classNameBn}
            </span>
          </div>
          <div className="flex justify-between gap-2 pb-1 border-b border-dashed border-[#EDF2EF]">
            <span className="text-[#687C72] shrink-0">Date (তারিখ)</span>
            <span className="font-semibold text-right tabular-nums-bn">{dateTimeLabel}</span>
          </div>
          <div className="flex justify-between gap-2 pb-1 border-b border-dashed border-[#EDF2EF]">
            <span className="text-[#687C72] shrink-0">Month (মাস)</span>
            <span className="font-semibold text-right">{monthsLabel}</span>
          </div>
          <div className="flex justify-between gap-2 pb-1 border-b border-dashed border-[#EDF2EF]">
            <span className="text-[#687C72] shrink-0">মাধ্যম</span>
            <span className="font-semibold text-right">
              {methodLabel}
              {receipt.transactionRef ? ` (${receipt.transactionRef})` : ''}
            </span>
          </div>
          <div className="flex justify-between gap-2 pb-1 border-b border-dashed border-[#EDF2EF]">
            <span className="text-[#687C72] shrink-0">হিসাবরক্ষক</span>
            <span className="font-semibold text-right">{receipt.receiverNameBn}</span>
          </div>
        </div>

        {/* Active Itemized Particulars */}
        {activeItems.length > 0 ? (
          <div className="pt-1 space-y-1 text-xs">
            <p className="font-bold text-[#44594F]">খাতসমূহ (Particulars)</p>
            {activeItems.map((item) => (
              <div key={item.key} className="flex justify-between gap-2 tabular-nums-bn">
                <span className="text-[#0F1F18]">
                  {toBengaliDigits(item.slNo)}. {item.labelBn}
                  {item.monthLabelBn ? ` (${item.monthLabelBn})` : ''}
                </span>
                <span className="font-bold text-[#0B5D3B] shrink-0">
                  {formatBDT(item.amountPaisa)}
                </span>
              </div>
            ))}
          </div>
        ) : (
          receipt.allocations.length > 0 && (
            <div className="pt-1 space-y-1 text-xs">
              <p className="font-bold text-[#44594F]">মাসভিত্তিক বিবরণ</p>
              {receipt.allocations.map((alloc) => (
                <div key={alloc.invoiceId} className="flex justify-between tabular-nums-bn">
                  <span className="text-[#44594F]">{formatMonthYearBn(alloc.invoiceMonth)}</span>
                  <span className="font-bold text-[#0B5D3B]">{formatBDT(alloc.allocatedPaisa)}</span>
                </div>
              ))}
            </div>
          )
        )}

        {/* Totals */}
        <div className="rounded-lg bg-[#F8FAF9] border border-[#0B5D3B]/30 p-3 space-y-1.5 text-xs">
          {previousDuePaisa > 0 && (
            <div className="flex justify-between items-center tabular-nums-bn">
              <span className="text-[#44594F]">১৪. পূর্বের বকেয়া (Previous due)</span>
              <span className="font-semibold text-[#B45309]">{formatBDT(previousDuePaisa)}</span>
            </div>
          )}
          <div className="flex justify-between items-center tabular-nums-bn">
            <span className="text-[#44594F]">সর্বমোট (In Total)</span>
            <span className="font-semibold text-[#0F1F18]">{formatBDT(inTotalPaisa)}</span>
          </div>
          <div className="flex justify-between items-center text-sm font-bold text-[#0B5D3B] tabular-nums-bn pt-1 border-t border-[#E2E9E5]">
            <span>১৫. পরিশোধিত (Paid)</span>
            <span>{formatBDT(receipt.amountReceivedPaisa)}</span>
          </div>
          <div className="flex justify-between items-center font-bold tabular-nums-bn">
            <span className="text-[#44594F]">১৬. বকেয়া (Due)</span>
            <span className={receipt.remainingBalancePaisa > 0 ? 'text-[#B45309]' : 'text-[#0B5D3B]'}>
              {formatBDT(receipt.remainingBalancePaisa)}
            </span>
          </div>
          <p className="text-[11px] text-[#44594F] pt-1 border-t border-dashed border-[#CBD7D1]">
            <strong>কথায়:</strong> {inWordsText}
          </p>
        </div>

        <p className="text-[10px] text-center text-[#687C72] leading-relaxed pt-1 border-t border-dashed border-[#CBD7D1]">
          {receipt.footerNoteBn}
        </p>
      </div>
    );
  }

  // --- A4 Official AL-HERA DAKHIL MADRASAH Money Receipt Layout ---
  return (
    <div className="w-full rounded-2xl bg-white border-2 border-[#0B5D3B]/40 p-5 sm:p-6 text-[#0F1F18] space-y-4">
      {/* Institutional Header matching photo */}
      <div className="flex flex-col sm:flex-row sm:items-center gap-4 pb-3 border-b-2 border-[#0B5D3B]">
        <MadrasaLogoMark size="lg" />
        <div className="min-w-0 flex-1 text-center sm:text-left">
          <h3 className="text-xl sm:text-2xl font-bold text-[#0B5D3B] tracking-wide leading-tight">
            {receipt.madrasaNameBn}
          </h3>
          {receipt.madrasaTaglineBn && (
            <p className="text-xs font-medium text-[#44594F] mt-0.5">{receipt.madrasaTaglineBn}</p>
          )}
          <p className="text-xs sm:text-sm text-[#0F1F18] mt-1">{receipt.madrasaAddressBn}</p>
          <p className="text-xs sm:text-sm font-semibold text-[#0F1F18] mt-0.5">
            মোবাইল: {receipt.madrasaPhoneBn}
          </p>
        </div>
      </div>

      {/* Serial No | Money Receipt Pill | Date */}
      <div className="flex flex-wrap items-center justify-between gap-3 py-1">
        <div className="text-sm font-semibold text-[#44594F]">
          Serial No:{' '}
          <span className="text-base font-bold text-[#0F1F18] tabular-nums-bn">
            {toBengaliDigits(receipt.receiptNumber)}
          </span>
        </div>
        <div className="px-5 py-1 rounded-full border-2 border-[#0B5D3B] bg-[#ECFDF5] text-sm font-bold text-[#0B5D3B]">
          Money Receipt (মানি রসিদ)
        </div>
        <div className="text-sm font-semibold text-[#44594F] tabular-nums-bn">
          Date: <span className="font-bold text-[#0F1F18]">{dateOnlyLabel}</span>
        </div>
      </div>

      {/* Student Metadata Box matching photo (Cadet Name, Cadet No, Roll, Class, Month) */}
      <div className="rounded-xl border border-[#CBD7D1] bg-[#F8FAF9] px-4 py-3 space-y-2 text-sm">
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 border-b border-dashed border-[#D4DFD9] pb-2">
          <div className="sm:col-span-7 flex items-baseline gap-2">
            <span className="text-xs font-semibold text-[#687C72] shrink-0">
              Cadet Name (শিক্ষার্থী):
            </span>
            <span className="font-bold text-[#0F1F18]">{receipt.studentNameBn}</span>
          </div>
          <div className="sm:col-span-5 flex items-baseline gap-2 sm:justify-end">
            <span className="text-xs font-semibold text-[#687C72] shrink-0">Cadet No:</span>
            <span className="font-bold text-[#0F1F18] tabular-nums-bn">{receipt.studentCode}</span>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-12 gap-2 border-b border-dashed border-[#D4DFD9] pb-2">
          <div className="sm:col-span-3 flex items-baseline gap-1.5">
            <span className="text-xs font-semibold text-[#687C72] shrink-0">Roll:</span>
            <span className="font-bold text-[#0F1F18] tabular-nums-bn">{rollLabel}</span>
          </div>
          <div className="sm:col-span-4 flex items-baseline gap-1.5">
            <span className="text-xs font-semibold text-[#687C72] shrink-0">Class:</span>
            <span className="font-semibold text-[#0F1F18]">{receipt.classNameBn}</span>
          </div>
          <div className="col-span-2 sm:col-span-5 flex items-baseline gap-1.5 sm:justify-end">
            <span className="text-xs font-semibold text-[#687C72] shrink-0">Month (মাস):</span>
            <span className="font-bold text-[#0B5D3B]">{monthsLabel}</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#44594F]">
          <span>
            পরিশোধের মাধ্যম: <strong className="text-[#0F1F18]">{methodLabel}</strong>
            {receipt.transactionRef ? ` · Trx: ${receipt.transactionRef}` : ''}
          </span>
          <span>সময়: {dateTimeLabel}</span>
        </div>
      </div>

      {/* SL No. 1-13 + 14. Previous due, 15. Paid, 16. Due, In Total, In Words Table */}
      <div className="overflow-x-auto rounded-xl border border-[#94A3B8]">
        <table className="w-full text-sm border-collapse">
          <thead>
            <tr className="bg-[#ECFDF5] text-[#0B5D3B] text-xs font-bold border-b border-[#94A3B8]">
              <th className="text-center px-3 py-2 w-14 border-r border-[#CBD7D1]">SL No.</th>
              <th className="text-left px-3.5 py-2 border-r border-[#CBD7D1]">
                Particulars (খাতের বিবরণ)
              </th>
              <th className="text-right px-3.5 py-2 w-36">Amount (TK)</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#DCE5E0]">
            {FEE_PARTICULARS.map((def) => {
              const matched = itemMap.get(def.key);
              const hasValue = Boolean(matched && matched.amountPaisa > 0);
              return (
                <tr key={def.key} className={hasValue ? 'bg-[#F8FAF9]' : 'bg-white'}>
                  <td className="px-3 py-1.5 text-center font-semibold text-[#44594F] border-r border-[#DCE5E0] tabular-nums-bn">
                    {def.slNo}.
                  </td>
                  <td className="px-3.5 py-1.5 border-r border-[#DCE5E0]">
                    <span className="font-medium text-[#0F1F18]">{def.labelEn}</span>
                    <span className="ml-2 text-xs text-[#687C72]">({def.labelBn})</span>
                    {matched?.monthLabelBn && (
                      <span className="ml-1.5 text-xs font-semibold text-[#0B5D3B]">
                        · {matched.monthLabelBn}
                      </span>
                    )}
                  </td>
                  <td className="px-3.5 py-1.5 text-right font-bold tabular-nums-bn">
                    {hasValue ? (
                      <span className="text-[#0B5D3B]">{formatBDT(matched!.amountPaisa)}</span>
                    ) : (
                      <span className="text-[#CBD7D1]">—</span>
                    )}
                  </td>
                </tr>
              );
            })}

            {/* 14. Previous due */}
            <tr className="bg-[#FAFBFB] border-t-2 border-[#CBD7D1]">
              <td className="px-3 py-2 text-center font-semibold text-[#44594F] border-r border-[#DCE5E0]">
                14.
              </td>
              <td className="px-3.5 py-2 border-r border-[#DCE5E0] font-semibold text-[#0F1F18]">
                Previous due <span className="ml-1 text-xs font-normal text-[#687C72]">(পূর্বের বকেয়া)</span>
              </td>
              <td className="px-3.5 py-2 text-right font-bold tabular-nums-bn text-[#B45309]">
                {formatBDT(previousDuePaisa)}
              </td>
            </tr>

            {/* 15. Paid */}
            <tr className="bg-[#ECFDF5]/60">
              <td className="px-3 py-2 text-center font-semibold text-[#0B5D3B] border-r border-[#DCE5E0]">
                15.
              </td>
              <td className="px-3.5 py-2 border-r border-[#DCE5E0] font-bold text-[#0B5D3B]">
                Paid <span className="ml-1 text-xs font-normal text-[#44594F]">(পরিশোধিত)</span>
              </td>
              <td className="px-3.5 py-2 text-right font-bold text-base tabular-nums-bn text-[#0B5D3B]">
                {formatBDT(receipt.amountReceivedPaisa)}
              </td>
            </tr>

            {/* 16. Due */}
            <tr className="bg-[#FAFBFB]">
              <td className="px-3 py-2 text-center font-semibold text-[#44594F] border-r border-[#DCE5E0]">
                16.
              </td>
              <td className="px-3.5 py-2 border-r border-[#DCE5E0] font-semibold text-[#0F1F18]">
                Due <span className="ml-1 text-xs font-normal text-[#687C72]">(অবশিষ্ট বকেয়া)</span>
              </td>
              <td
                className={`px-3.5 py-2 text-right font-bold tabular-nums-bn ${
                  receipt.remainingBalancePaisa > 0 ? 'text-[#B91C1C]' : 'text-[#0B5D3B]'
                }`}
              >
                {formatBDT(receipt.remainingBalancePaisa)}
              </td>
            </tr>

            {/* In Total */}
            <tr className="bg-[#F2F6F4] border-t-2 border-[#94A3B8]">
              <td colSpan={2} className="px-3.5 py-2 font-bold text-[#0F1F18] border-r border-[#DCE5E0]">
                In Total : <span className="ml-1 text-xs font-medium text-[#44594F]">(সর্বমোট বিল)</span>
              </td>
              <td className="px-3.5 py-2 text-right font-bold text-base tabular-nums-bn text-[#0F1F18]">
                {formatBDT(inTotalPaisa)}
              </td>
            </tr>

            {/* In Words */}
            <tr className="bg-white border-t border-[#CBD7D1]">
              <td colSpan={3} className="px-3.5 py-2.5 text-sm">
                <span className="font-bold text-[#0F1F18]">In Words (কথায়) : </span>
                <span className="font-semibold text-[#0B5D3B]">{inWordsText}</span>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      {receipt.creditAddedPaisa > 0 && (
        <p className="text-xs font-semibold text-[#0B5D3B] bg-[#ECFDF5] border border-[#B7E2CF] rounded-lg px-3 py-2 tabular-nums-bn">
          অগ্রিম ক্রেডিট হিসেবে জমা: {formatBDT(receipt.creditAddedPaisa)}
        </p>
      )}

      {receipt.noteBn && (
        <p className="text-xs text-[#44594F]">
          <span className="font-semibold text-[#0F1F18]">মন্তব্য:</span> {receipt.noteBn}
        </p>
      )}

      {/* Signatures matching photo footer */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-6 pt-8 items-end text-center text-xs text-[#44594F]">
        <div className="border-t border-[#94A3B8] pt-2">
          Observer&apos;s Signature (পর্যবেক্ষকের স্বাক্ষর)
        </div>
        <div className="font-semibold italic text-[#0B5D3B] pb-1">
          NB. Please save the receipt
          <span className="block text-[11px] not-italic font-normal text-[#687C72] mt-0.5">
            (রসিদটি অনুগ্রহ করে সংরক্ষণ করুন)
          </span>
        </div>
        <div className="border-t border-[#94A3B8] pt-2">
          Accountant&apos;s Signature ({receipt.receiverNameBn})
        </div>
      </div>
    </div>
  );
}
