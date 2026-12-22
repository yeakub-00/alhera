import { useEffect, useState } from 'react';
import { ArrowLeft, Printer } from 'lucide-react';
import { AppButton, AppCard, EmptyState, LoadingState } from '../ui';
import {
  fetchReportPrintSnapshot,
  loadReportPrintSnapshot,
  printReportHtmlDocument,
} from '../../utils/reportExportHelper';

export interface StandalonePrintReportPageProps {
  snapshotKey: string;
  onExitPrintMode: () => void;
}

export function StandalonePrintReportPage({
  snapshotKey,
  onExitPrintMode,
}: StandalonePrintReportPageProps) {
  const [snapshot, setSnapshot] = useState<{ titleBn: string; html: string } | null>(() =>
    loadReportPrintSnapshot(snapshotKey)
  );
  const [isLoadingSnapshot, setIsLoadingSnapshot] = useState<boolean>(
    () => !loadReportPrintSnapshot(snapshotKey)
  );
  const [printMessage, setPrintMessage] = useState<string | null>(null);

  useEffect(() => {
    if (snapshot) {
      setIsLoadingSnapshot(false);
      return;
    }
    let active = true;
    setIsLoadingSnapshot(true);
    void fetchReportPrintSnapshot(snapshotKey).then((loaded) => {
      if (!active) return;
      if (loaded) setSnapshot(loaded);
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
      void printReportHtmlDocument(snapshot.titleBn, snapshot.html).then((result) => {
        if (active && result.status === 'blocked_in_preview') {
          setPrintMessage(
            'এই উইন্ডোতে প্রিন্ট ব্লক করা আছে — অনুগ্রহ করে ব্রাউজারের মেনু থেকে Print অথবা Ctrl+P চাপুন।'
          );
        }
      });
    }, 250);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [snapshot]);

  if (isLoadingSnapshot) {
    return (
      <div className="min-h-screen bg-[#F6F7F6] flex items-center justify-center p-6">
        <div className="w-full max-w-md">
          <LoadingState label="প্রতিবেদন লোড হচ্ছে..." rows={4} />
        </div>
      </div>
    );
  }

  if (!snapshot) {
    return (
      <div className="min-h-screen bg-[#F6F7F6] flex items-center justify-center p-6">
        <div className="w-full max-w-md">
          <EmptyState
            title="প্রিন্ট করার প্রতিবেদন পাওয়া যায়নি"
            description="প্রতিবেদনের তথ্য পাওয়া যায়নি অথবা মেয়াদ শেষ হয়েছে। মূল পাতা থেকে আবার প্রিন্ট চাপুন।"
            actionLabel="অ্যাপে ফিরে যান"
            onAction={onExitPrintMode}
          />
        </div>
      </div>
    );
  }

  const bodyMatch = /<body[^>]*>([\s\S]*?)<\/body>/i.exec(snapshot.html);
  const styleMatch = /<style[^>]*>([\s\S]*?)<\/style>/i.exec(snapshot.html);
  const previewBody = bodyMatch?.[1] ?? snapshot.html;
  const rawPreviewStyle = (styleMatch?.[1] ?? '')
    .replace(/@page\s*\{[\s\S]*?\}/g, '')
    .replace(/\bbody\b/g, '#mfm-report-preview')
    .replace(/(^|\})\s*\*\s*\{/g, '$1 #mfm-report-preview, #mfm-report-preview * {');

  const handlePrintNow = async () => {
    setPrintMessage(null);
    const result = await printReportHtmlDocument(snapshot.titleBn, snapshot.html);
    if (result.status === 'blocked_in_preview') {
      setPrintMessage('প্রিন্ট ডায়ালগ খুলতে ব্রাউজারের Print মেনু অথবা Ctrl+P ব্যবহার করুন।');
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
              <p className="text-sm font-bold text-[#0F1F18]">{snapshot.titleBn}</p>
              <p className="text-xs text-[#687C72]">A4 প্রিন্ট প্রিভিউ</p>
            </div>
          </div>

          <AppButton
            variant="primary"
            size="md"
            leftIcon={<Printer className="h-4 w-4" />}
            onClick={() => void handlePrintNow()}
          >
            প্রিন্ট করুন
          </AppButton>
        </div>
      </header>

      <main className="max-w-4xl mx-auto p-4 sm:p-6 space-y-4">
        {printMessage && (
          <AppCard className="print:hidden p-3.5 bg-[#FFFBEB] border-[#FDE68A] text-xs font-medium text-[#92400E]">
            {printMessage}
          </AppCard>
        )}
        <div
          id="mfm-report-preview"
          className="bg-white rounded-2xl border border-[#E2E9E5] p-4 shadow-sm overflow-x-auto"
        >
          <style>{rawPreviewStyle}</style>
          <div dangerouslySetInnerHTML={{ __html: previewBody }} />
        </div>
      </main>
    </div>
  );
}
