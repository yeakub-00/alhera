import { useEffect, useState } from 'react';
import { CheckCircle2, XCircle } from 'lucide-react';
import { AppButton, AppCard, AppInput, BottomSheet } from '../ui';
import type { DecideWaiverInput, FeeWaiverRecord } from '../../types';
import { formatBDT } from '../../utils/currency';
import { formatMonthYearBn } from '../../utils/dates';
import { billingMonthToYearMonth } from '../../validation/invoiceSchema';

export interface WaiverDecisionSheetProps {
  waiver: FeeWaiverRecord | null;
  isSubmitting: boolean;
  submitError: string | null;
  onClose: () => void;
  onDecide: (input: DecideWaiverInput) => void;
}

export function WaiverDecisionSheet({
  waiver,
  isSubmitting,
  submitError,
  onClose,
  onDecide,
}: WaiverDecisionSheetProps) {
  const [noteBn, setNoteBn] = useState('');

  useEffect(() => {
    if (waiver) setNoteBn('');
  }, [waiver]);

  if (!waiver) return null;

  const monthLabel = formatMonthYearBn(billingMonthToYearMonth(waiver.effectiveBillingMonth));

  return (
    <BottomSheet
      open={Boolean(waiver)}
      onClose={onClose}
      title="ফি ছাড় অনুমোদন / প্রত্যাখ্যান (অ্যাডমিন)"
      subtitle={`${waiver.fullNameBn} · ${waiver.studentCode} (${waiver.classNameBn})`}
      footer={
        <div className="grid grid-cols-2 gap-3">
          <AppButton
            variant="danger"
            fullWidth
            isLoading={isSubmitting}
            leftIcon={<XCircle className="h-4 w-4" />}
            onClick={() =>
              onDecide({
                waiverId: waiver.id,
                decision: 'rejected',
                decisionNoteBn: noteBn.trim() || null,
              })
            }
          >
            প্রত্যাখ্যান করুন
          </AppButton>
          <AppButton
            variant="primary"
            fullWidth
            isLoading={isSubmitting}
            leftIcon={<CheckCircle2 className="h-4 w-4" />}
            onClick={() =>
              onDecide({
                waiverId: waiver.id,
                decision: 'approved',
                decisionNoteBn: noteBn.trim() || null,
              })
            }
          >
            অনুমোদন করুন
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

        <AppCard className="p-4 space-y-2 text-sm">
          <div className="flex justify-between">
            <span className="text-[#687C72]">ছাড়ের ধরন</span>
            <span className="font-semibold text-[#0F1F18]">
              {waiver.waiverType === 'full' ? 'সম্পূর্ণ মওকুফ (১০০%)' : 'আংশিক ছাড়'}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-[#687C72]">মূল মাসিক ফি</span>
            <span className="font-semibold tabular-nums-bn">
              {formatBDT(waiver.baseFeePaisa)}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-[#687C72]">আবেদনকৃত ছাড়</span>
            <span className="font-bold text-[#0B5D3B] tabular-nums-bn">
              - {formatBDT(waiver.waiverPaisa)}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-[#687C72]">ছাড় পরবর্তী নিট ফি</span>
            <span className="font-bold text-[#0F1F18] tabular-nums-bn">
              {formatBDT(waiver.netAfterWaiverPaisa)}
            </span>
          </div>
          <div className="h-px bg-[#E2E9E5]" />
          <div className="flex justify-between">
            <span className="text-[#687C72]">কার্যকর বিলিং মাস</span>
            <span className="font-semibold text-[#0F1F18]">
              {monthLabel} ({waiver.effectiveBillingMonth})
            </span>
          </div>
          <div className="flex justify-between gap-4">
            <span className="text-[#687C72] shrink-0">কারণ</span>
            <span className="font-medium text-[#0F1F18] text-right">{waiver.reasonBn}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-[#687C72]">আবেদনকারী</span>
            <span className="font-medium text-[#0F1F18]">{waiver.requestedByNameBn}</span>
          </div>
        </AppCard>

        <AppInput
          label="অ্যাডমিনের মন্তব্য (ঐচ্ছিক)"
          placeholder="যেমন: পরিচালনা পর্ষদের সিদ্ধান্তে অনুমোদিত"
          value={noteBn}
          onChange={(e) => setNoteBn(e.target.value)}
        />
      </div>
    </BottomSheet>
  );
}
