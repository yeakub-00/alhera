import { AppButton, AppCard, BottomSheet, StatusText } from '../ui';
import type {
  AllocationPreviewResponse,
  CollectionPaymentMethod,
  StudentFeeAccountSummary,
} from '../../types';
import { formatBDT, toBengaliDigits } from '../../utils/currency';
import { formatMonthYearBn } from '../../utils/dates';
import { PAYMENT_METHOD_LABELS } from '../../validation/paymentSchema';

const STATUS_BN = {
  paid: { label: 'পরিশোধিত', tone: 'success' as const },
  partial: { label: 'আংশিক পরিশোধ', tone: 'warning' as const },
  unpaid: { label: 'বকেয়া', tone: 'danger' as const },
};

export interface PaymentConfirmSheetProps {
  open: boolean;
  student: StudentFeeAccountSummary | null;
  preview: AllocationPreviewResponse | null;
  paymentMethod: CollectionPaymentMethod;
  transactionRef: string;
  noteBn: string;
  isSubmitting: boolean;
  submitError: string | null;
  onClose: () => void;
  onConfirm: () => void;
}

export function PaymentConfirmSheet({
  open,
  student,
  preview,
  paymentMethod,
  transactionRef,
  noteBn,
  isSubmitting,
  submitError,
  onClose,
  onConfirm,
}: PaymentConfirmSheetProps) {
  if (!student || !preview) return null;

  const feeItems = preview.feeItems ?? [];
  const previousDuePaisa = preview.previousDuePaisa ?? 0;
  const inTotalPaisa = preview.inTotalPaisa ?? preview.totalSelectedOutstandingPaisa;
  const dueAfterPaisa = preview.remainingBalanceAfterPaisa ?? 0;

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title="ফি আদায় নিশ্চিত করুন"
      subtitle={`${student.fullNameBn} · ${student.studentCode} (${student.classNameBn})`}
      footer={
        <div className="grid grid-cols-2 gap-3">
          <AppButton
            variant="outline"
            fullWidth
            disabled={isSubmitting}
            onClick={onClose}
          >
            বাতিল
          </AppButton>
          <AppButton
            variant="primary"
            fullWidth
            isLoading={isSubmitting}
            disabled={!preview.isValid}
            onClick={onConfirm}
          >
            নিশ্চিত ও রসিদ তৈরি করুন
          </AppButton>
        </div>
      }
    >
      <div className="space-y-4">
        {submitError && (
          <div
            role="alert"
            className="p-3.5 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-xs font-medium text-[#B91C1C]"
          >
            {submitError}
          </div>
        )}

        {/* Payment Summary */}
        <AppCard className="p-4 space-y-2.5 text-sm">
          {previousDuePaisa > 0 && (
            <div className="flex justify-between">
              <span className="text-[#44594F]">পূর্বের বকেয়া (Previous due)</span>
              <span className="font-semibold text-[#B91C1C] tabular-nums-bn">
                {formatBDT(previousDuePaisa)}
              </span>
            </div>
          )}
          <div className="flex justify-between">
            <span className="text-[#44594F]">সর্বমোট বিল (In Total)</span>
            <span className="font-semibold text-[#0F1F18] tabular-nums-bn">
              {formatBDT(inTotalPaisa)}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-[#44594F]">আদায়কৃত টাকা (Paid)</span>
            <span className="text-base font-bold text-[#0B5D3B] tabular-nums-bn">
              {formatBDT(preview.amountPaisa)}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-[#44594F]">পরিশোধের পর বকেয়া (Due)</span>
            <span
              className={`font-semibold tabular-nums-bn ${
                dueAfterPaisa > 0 ? 'text-[#B91C1C]' : 'text-[#0B5D3B]'
              }`}
            >
              {formatBDT(dueAfterPaisa)}
            </span>
          </div>
          {preview.creditAddedPaisa > 0 && (
            <div className="flex justify-between">
              <span className="text-[#44594F]">শিক্ষার্থীর অগ্রিম ক্রেডিট</span>
              <span className="font-semibold text-[#0B5D3B] tabular-nums-bn">
                {formatBDT(preview.creditAddedPaisa)}
              </span>
            </div>
          )}
          <div className="h-px bg-[#E2E9E5]" />
          {preview.tuitionMonthLabelBn && (
            <div className="flex justify-between">
              <span className="text-[#44594F]">মাসের নাম (Month)</span>
              <span className="font-semibold text-[#0F1F18]">{preview.tuitionMonthLabelBn}</span>
            </div>
          )}
          <div className="flex justify-between">
            <span className="text-[#44594F]">পরিশোধের মাধ্যম</span>
            <span className="font-semibold text-[#0F1F18]">
              {PAYMENT_METHOD_LABELS[paymentMethod]}
            </span>
          </div>
          {transactionRef.trim() !== '' && (
            <div className="flex justify-between">
              <span className="text-[#44594F]">ট্রানজেকশন আইডি</span>
              <span className="font-semibold text-[#0F1F18]">{transactionRef.trim()}</span>
            </div>
          )}
          {noteBn.trim() !== '' && (
            <div className="flex justify-between gap-4">
              <span className="text-[#44594F] shrink-0">মন্তব্য</span>
              <span className="font-medium text-[#0F1F18] text-right">{noteBn.trim()}</span>
            </div>
          )}
        </AppCard>

        {/* Itemized Fee Particulars Breakdown */}
        {feeItems.length > 0 && (
          <div className="space-y-2">
            <p className="text-xs font-bold text-[#687C72]">নির্বাচিত ফি খাতসমূহ (Particulars)</p>
            <AppCard padded={false} className="divide-y divide-[#EDF2EF] overflow-hidden">
              {feeItems.map((item) => (
                <div
                  key={item.key}
                  className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-medium text-[#161D19]">
                      {toBengaliDigits(item.slNo)}. {item.labelBn}
                      {item.monthLabelBn ? ` (${item.monthLabelBn})` : ''}
                    </p>
                    <p className="text-xs text-[#666E69]">{item.labelEn}</p>
                  </div>
                  <span className="text-sm font-semibold text-[#161D19] tabular-nums-bn shrink-0">
                    {formatBDT(item.amountPaisa)}
                  </span>
                </div>
              ))}
            </AppCard>
          </div>
        )}

        {/* Month-by-Month Allocation Breakdown (when monthly invoices are settled) */}
        {preview.allocations.length > 0 && (
          <div className="space-y-2">
            <p className="text-xs font-bold text-[#687C72]">মাসভিত্তিক ইনভয়েস বণ্টন বিবরণী</p>
            <AppCard padded={false} className="divide-y divide-[#EDF2EF] overflow-hidden">
              {preview.allocations.map((alloc) => {
                const statusMeta = STATUS_BN[alloc.newStatus];
                return (
                  <div
                    key={alloc.invoiceId}
                    className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-[#0F1F18]">
                        {formatMonthYearBn(alloc.invoiceMonth)}
                      </p>
                      <p className="text-[#687C72] tabular-nums-bn">
                        পরিশোধের পর বকেয়া: {formatBDT(alloc.remainingDueAfterPaisa)}
                      </p>
                    </div>
                    <div className="text-right space-y-0.5 shrink-0">
                      <p className="text-sm font-bold text-[#0B5D3B] tabular-nums-bn">
                        {formatBDT(alloc.allocatedPaisa)}
                      </p>
                      <StatusText tone={statusMeta.tone} label={statusMeta.label} />
                    </div>
                  </div>
                );
              })}
            </AppCard>
          </div>
        )}

      </div>
    </BottomSheet>
  );
}
