import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../../auth/AuthContext';
import {
  fetchIssuedReceiptForPayment,
  resolveCommittedReceipt,
} from '../../services/receiptService';
import type { CollectedPaymentReceipt } from '../../types';
import { ReceiptViewerModal } from '../receipts';
import { AppButton, BottomSheet, ErrorState, LoadingState } from '../ui';

export interface PaymentReceiptSheetProps {
  receipt: CollectedPaymentReceipt | null;
  onClose: () => void;
}

/**
 * Displays the official reproducible receipt strictly AFTER a payment is saved in the database.
 * Uses the immutable `issuedReceipt` snapshot attached by the server upon commit, or fetches
 * the persisted snapshot by `paymentId` if opened from historical records.
 */
export function PaymentReceiptSheet({ receipt, onClose }: PaymentReceiptSheetProps) {
  const { profile } = useAuth();
  const inlineIssued = resolveCommittedReceipt(receipt);

  const remoteReceiptQuery = useQuery({
    queryKey: ['issued-receipt-by-payment', receipt?.id, profile?.role],
    queryFn: () => fetchIssuedReceiptForPayment(profile, receipt!.id),
    enabled: Boolean(receipt && !inlineIssued && profile),
  });

  if (!receipt) return null;

  const resolvedReceipt = inlineIssued ?? remoteReceiptQuery.data ?? null;

  if (resolvedReceipt) {
    return (
      <ReceiptViewerModal
        receipt={resolvedReceipt}
        onClose={onClose}
        justIssuedBanner
      />
    );
  }

  return (
    <BottomSheet
      open={Boolean(receipt)}
      onClose={onClose}
      title="ফি আদায়ের স্থায়ী রসিদ"
      subtitle={`রসিদ নং: ${receipt.receiptNumber}`}
      footer={
        <AppButton variant="outline" fullWidth onClick={onClose}>
          বন্ধ করুন
        </AppButton>
      }
    >
      {remoteReceiptQuery.isPending ? (
        <LoadingState label="লোড হচ্ছে..." rows={3} />
      ) : (
        <ErrorState
          title="সংরক্ষিত রসিদ পাওয়া যায়নি"
          description={
            remoteReceiptQuery.error instanceof Error
              ? remoteReceiptQuery.error.message
              : 'পেমেন্ট ডাটাবেসে সংরক্ষিত হওয়ার পর রসিদ পাওয়া যাবে।'
          }
          onRetry={() => void remoteReceiptQuery.refetch()}
        />
      )}
    </BottomSheet>
  );
}
