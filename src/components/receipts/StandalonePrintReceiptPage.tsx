import { useEffect, useState } from 'react';
import { ArrowLeft, Printer } from 'lucide-react';
import { AppButton, AppCard, EmptyState, LoadingState, SegmentedControl } from '../ui';
import type { IssuedReceiptRecord, ReceiptLayoutMode } from '../../types';
import {
  fetchReceiptPrintSnapshot,
  loadReceiptPrintSnapshot,
  printReceiptDocument,
} from '../../utils/receiptPdfGenerator';
import { ReceiptDocumentPreview } from './ReceiptDocumentPreview';

const LAYOUT_OPTIONS: readonly { value: ReceiptLayoutMode; label: string }[] = [
  { value: 'a4', label: 'A4 আনুষ্ঠানিক' },
  { value: 'compact', label: 'কম্প্যাক্ট (৮০ মিমি)' },
];

export interface StandalonePrintReceiptPageProps {
  snapshotKey: string;
  onExitPrintMode: () => void;
}

export function StandalonePrintReceiptPage({
  snapshotKey,
  onExitPrintMode,
}: StandalonePrintReceiptPageProps) {
  const [snapshot, setSnapshot] = useState<{
    receipt: IssuedReceiptRecord;
    layout: ReceiptLayoutMode;
  } | null>(() => loadReceiptPrintSnapshot(snapshotKey));
  const [isLoadingSnapshot, setIsLoadingSnapshot] = useState<boolean>(() => !loadReceiptPrintSnapshot(snapshotKey));
  const [layout, setLayout] = useState<ReceiptLayoutMode>(snapshot?.layout ?? 'a4');
  const [printMessage, setPrintMessage] = useState<string | null>(null);

  useEffect(() => {
    if (snapshot) {
      setIsLoadingSnapshot(false);
      return;
    }
    let active = true;
    setIsLoadingSnapshot(true);
    void fetchReceiptPrintSnapshot(snapshotKey).then((loaded) => {
      if (!active) return;
      if (loaded) {
        setSnapshot(loaded);
        setLayout(loaded.layout);
      }
      setIsLoadingSnapshot(false);
    });
    return () => {
      active = false;
    };
  }, [snapshotKey, snapshot]);

  useEffect(() => {
    if (!snapshot) return;
    let active = true;

    const timer = window.setTimeout(() => {
      if (!active) return;
      void printReceiptDocument(snapshot.receipt, layout).then((result) => {
        if (active && result.status === 'blocked_in_preview') {
          setPrintMessage(
            'এই উইন্ডোতে প্রিন্ট ব্লক করা আছে — অনুগ্রহ করে ব্রাউজারের মেনু থেকে Print বা Ctrl+P চাপুন।'
          );
        }
      });
    }, 250);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [snapshot, layout]);

  if (isLoadingSnapshot) {
    return (
      <div className="min-h-screen bg-[#F6F7F6] flex items-center justify-center p-6">
        <div className="w-full max-w-md">
          <LoadingState label="রসিদ লোড হচ্ছে..." rows={4} />
        </div>
      </div>
    );
  }

  if (!snapshot) {
    return (
      <div className="min-h-screen bg-[#F6F7F6] flex items-center justify-center p-6">
        <div className="w-full max-w-md">
          <EmptyState
            title="প্রিন্ট করার রসিদ পাওয়া যায়নি"
            description="রসিদের তথ্য পাওয়া যায়নি অথবা মেয়াদ শেষ হয়েছে। মূল পাতা থেকে আবার প্রিন্ট চাপুন।"
            actionLabel="অ্যাপে ফিরে যান"
            onAction={onExitPrintMode}
          />
        </div>
      </div>
    );
  }

  const handlePrintNow = async () => {
    setPrintMessage(null);
    const result = await printReceiptDocument(snapshot.receipt, layout);
    if (result.status === 'blocked_in_preview') {
      setPrintMessage(
        'প্রিন্ট ডায়ালগ খুলতে ব্রাউজারের Print মেনু অথবা Ctrl+P ব্যবহার করুন।'
      );
    }
  };

  return (
    <div className="min-h-screen bg-[#F8FAF9]">
      <header className="print:hidden sticky top-0 z-20 bg-white border-b border-[#E2E9E5] px-4 py-3">
        <div className="max-w-4xl mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <AppButton
              variant="ghost"
              size="md"
              leftIcon={<ArrowLeft className="h-4 w-4" />}
              onClick={onExitPrintMode}
            >
              ফিরে যান
            </AppButton>
            <div>
              <p className="text-sm font-bold text-[#0F1F18]">
                রসিদ প্রিন্ট · #{snapshot.receipt.receiptNumber}
              </p>
              <p className="text-xs text-[#687C72]">{snapshot.receipt.studentNameBn}</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <SegmentedControl
              ariaLabel="প্রিন্ট লেআউট"
              options={LAYOUT_OPTIONS}
              value={layout}
              onChange={setLayout}
            />
            <AppButton
              variant="primary"
              size="md"
              leftIcon={<Printer className="h-4 w-4" />}
              onClick={() => void handlePrintNow()}
            >
              প্রিন্ট করুন
            </AppButton>
          </div>
        </div>
      </header>

      <main className="max-w-4xl mx-auto p-4 sm:p-6 space-y-4">
        {printMessage && (
          <AppCard className="print:hidden p-3.5 bg-[#FFFBEB] border-[#FDE68A] text-xs font-medium text-[#92400E]">
            {printMessage}
          </AppCard>
        )}
        <ReceiptDocumentPreview receipt={snapshot.receipt} layout={layout} />
      </main>
    </div>
  );
}
