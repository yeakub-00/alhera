import { FileCheck2, Lock } from 'lucide-react';
import { AppCard, EmptyState, ListRow } from '../ui';
import type { InvoiceGenerationBatch } from '../../types';
import { formatBDT, toBengaliDigits } from '../../utils/currency';
import { formatMonthYearBn, formatShortDateBn } from '../../utils/dates';
import { billingMonthToYearMonth } from '../../validation/invoiceSchema';

export interface InvoiceBatchHistoryCardProps {
  batches: readonly InvoiceGenerationBatch[];
}

export function InvoiceBatchHistoryCard({ batches }: InvoiceBatchHistoryCardProps) {
  if (batches.length === 0) {
    return (
      <EmptyState
        title="এখনো কোনো ইনভয়েস ব্যাচ তৈরি হয়নি"
        description="মাস নির্বাচন করে প্রিভিউ যাচাইয়ের পর প্রথম মাসিক বিল ব্যাচ তৈরি করুন।"
        icon={<FileCheck2 className="h-6 w-6" />}
      />
    );
  }

  return (
    <AppCard padded={false} className="divide-y divide-[#EDF2EF] overflow-hidden">
      {batches.map((batch) => {
        const monthBn = formatMonthYearBn(billingMonthToYearMonth(batch.billingMonth));
        return (
          <ListRow
            key={batch.id}
            leading={
              <div className="h-10 w-10 rounded-xl bg-[#ECFDF5] text-[#0B5D3B] flex items-center justify-center">
                <Lock className="h-4 w-4" aria-hidden="true" />
              </div>
            }
            title={`${monthBn} (${batch.billingMonth})`}
            subtitle={`তৈরি: ${toBengaliDigits(batch.generatedCount)} জন · বাদ: ${toBengaliDigits(
              batch.excludedCount
            )} জন · পূর্বে তৈরি: ${toBengaliDigits(
              batch.skippedDuplicateCount
            )} জন · ছাড়: ${formatBDT(batch.totalWaiverPaisa)}${
              batch.noteBn ? ` · ${batch.noteBn}` : ''
            }`}
            trailing={
              <div className="text-right space-y-0.5">
                <p className="text-sm font-semibold text-[#0B5D3B] tabular-nums-bn">
                  {formatBDT(batch.totalNetPaisa)}
                </p>
                <p className="text-xs text-[#666E69]">
                  {formatShortDateBn(batch.createdAtIso.slice(0, 10))}
                </p>
              </div>
            }
          />
        );
      })}
    </AppCard>
  );
}
