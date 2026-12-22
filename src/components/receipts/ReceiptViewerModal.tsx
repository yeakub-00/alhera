import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  MessageCircle,
  Printer,
  Share2,
} from 'lucide-react';
import { useAuth } from '../../auth/AuthContext';
import { listStudents } from '../../services/studentsService';
import { AppButton, BottomSheet, SegmentedControl } from '../ui';
import type { IssuedReceiptRecord, ReceiptLayoutMode } from '../../types';
import {
  downloadReceiptPdf,
  printReceiptDocument,
  shareReceiptDocument,
} from '../../utils/receiptPdfGenerator';
import {
  buildReceiptWhatsAppMessage,
  buildWhatsAppChatUrl,
} from '../../utils/whatsappHelper';
import { ReceiptDocumentPreview } from './ReceiptDocumentPreview';

const LAYOUT_OPTIONS: readonly { value: ReceiptLayoutMode; label: string }[] = [
  { value: 'a4', label: 'A4 আনুষ্ঠানিক' },
  { value: 'compact', label: 'কম্প্যাক্ট (৮০ মিমি)' },
];

export interface ReceiptViewerModalProps {
  receipt: IssuedReceiptRecord | null;
  onClose: () => void;
  defaultLayout?: ReceiptLayoutMode;
  justIssuedBanner?: boolean;
}

export function ReceiptViewerModal({
  receipt,
  onClose,
  defaultLayout = 'a4',
  justIssuedBanner = false,
}: ReceiptViewerModalProps) {
  const { profile } = useAuth();
  const [layout, setLayout] = useState<ReceiptLayoutMode>(defaultLayout);
  const [busyAction, setBusyAction] = useState<'pdf' | 'print' | 'share' | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [printPageUrl, setPrintPageUrl] = useState<string | null>(null);
  const [manualCopyText, setManualCopyText] = useState<string | null>(null);
  const manualTextareaRef = useRef<HTMLTextAreaElement | null>(null);

  const studentsQuery = useQuery({
    queryKey: ['students', profile?.role],
    queryFn: () => listStudents(profile?.role),
    enabled: Boolean(profile && receipt && !receipt.guardianPhone),
    staleTime: 60_000,
  });

  useEffect(() => {
    setLayout(defaultLayout);
    setFeedback(null);
    setErrorMsg(null);
    setPrintPageUrl(null);
    setManualCopyText(null);
  }, [receipt?.id, defaultLayout]);

  if (!receipt) return null;

  const resolvedPhone =
    receipt.guardianPhone ??
    studentsQuery.data?.find((s) => s.id === receipt.studentId)?.guardianPhone ??
    null;
  const whatsappUrl = buildWhatsAppChatUrl(resolvedPhone, buildReceiptWhatsAppMessage(receipt));

  const handleDownloadPdf = async () => {
    setBusyAction('pdf');
    setFeedback(null);
    setErrorMsg(null);
    setPrintPageUrl(null);
    try {
      const filename = await downloadReceiptPdf(receipt, layout);
      setFeedback(`বাংলা পিডিএফ ডাউনলোড সম্পন্ন হয়েছে: ${filename}`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'পিডিএফ তৈরি করতে সমস্যা হয়েছে।');
    } finally {
      setBusyAction(null);
    }
  };

  const handlePrint = async () => {
    setBusyAction('print');
    setFeedback(null);
    setErrorMsg(null);
    setPrintPageUrl(null);
    try {
      const result = await printReceiptDocument(receipt, layout);
      if (result.status === 'blocked_in_preview') {
        setPrintPageUrl(result.printPageUrl ?? null);
      } else {
        setFeedback(result.messageBn);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'প্রিন্ট প্রস্তুত করতে সমস্যা হয়েছে।');
    } finally {
      setBusyAction(null);
    }
  };

  const handleShare = async () => {
    setBusyAction('share');
    setFeedback(null);
    setErrorMsg(null);
    setPrintPageUrl(null);
    setManualCopyText(null);
    try {
      const result = await shareReceiptDocument(receipt, layout);
      setFeedback(result.messageBn);
      if (result.method === 'manual-copy' && result.summaryText) {
        setManualCopyText(result.summaryText);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'রসিদ শেয়ার করা যায়নি।');
    } finally {
      setBusyAction(null);
    }
  };

  const handleSelectManualCopy = () => {
    const el = manualTextareaRef.current;
    if (!el) return;
    el.focus();
    el.select();
    el.setSelectionRange(0, el.value.length);
  };

  return (
    <BottomSheet
      open={Boolean(receipt)}
      onClose={() => {
        setFeedback(null);
        setErrorMsg(null);
        setPrintPageUrl(null);
        setManualCopyText(null);
        onClose();
      }}
      title="ফি আদায়ের স্থায়ী রসিদ"
      subtitle={`রসিদ নং: ${receipt.receiptNumber} · স্থায়ীভাবে পুনরুৎপাদনযোগ্য`}
      footer={
        <div className="space-y-2">
          {printPageUrl && (
            <div className="rounded-xl bg-[#FFFBEB] border border-[#FDE68A] px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-[#92400E]">
              <p className="font-medium leading-snug">
                সরাসরি প্রিন্ট ব্লক হয়েছে — নতুন ট্যাবে প্রিন্ট করুন:
              </p>
              <a
                href={printPageUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-1.5 min-h-[34px] px-3 rounded-lg bg-[#0B5D3B] text-white font-semibold hover:bg-[#08472D] transition-colors shrink-0"
              >
                <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>নতুন ট্যাবে প্রিন্ট করুন</span>
              </a>
            </div>
          )}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <AppButton
              variant="primary"
              fullWidth
              className="px-2 sm:px-3"
              isLoading={busyAction === 'pdf'}
              disabled={busyAction !== null && busyAction !== 'pdf'}
              leftIcon={<Download className="h-4 w-4" />}
              onClick={() => void handleDownloadPdf()}
            >
              পিডিএফ
            </AppButton>
            <AppButton
              variant="outline"
              fullWidth
              className="px-2 sm:px-3"
              isLoading={busyAction === 'print'}
              disabled={busyAction !== null && busyAction !== 'print'}
              leftIcon={<Printer className="h-4 w-4" />}
              onClick={() => void handlePrint()}
            >
              প্রিন্ট
            </AppButton>
            {whatsappUrl ? (
              <a
                href={whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[44px] w-full px-2 sm:px-3 rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#16A34A]/40"
              >
                <MessageCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>হোয়াটসঅ্যাপ</span>
              </a>
            ) : (
              <span
                title="শিক্ষার্থীর অভিভাবকের মোবাইল নম্বর যুক্ত নেই"
                className="min-h-[44px] w-full px-2 sm:px-3 rounded-xl bg-[#EDF2EF] text-[#687C72] text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-not-allowed"
              >
                <MessageCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>নম্বর নেই</span>
              </span>
            )}
            <AppButton
              variant="secondary"
              fullWidth
              className="px-2 sm:px-3"
              isLoading={busyAction === 'share'}
              disabled={busyAction !== null && busyAction !== 'share'}
              leftIcon={<Share2 className="h-4 w-4" />}
              onClick={() => void handleShare()}
            >
              শেয়ার
            </AppButton>
          </div>
          <AppButton variant="ghost" fullWidth onClick={onClose}>
            বন্ধ করুন
          </AppButton>
        </div>
      }
    >
      <div className="space-y-4">
        {justIssuedBanner && (
          <div className="rounded-xl bg-[#ECFDF5] border border-[#B7E2CF] px-3.5 py-2.5 flex items-center gap-2.5 text-xs font-semibold text-[#0B5D3B]">
            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              {receipt.duplicateReplayed
                ? 'পূর্বের সংরক্ষিত পেমেন্টের স্থায়ী রসিদ পুনরায় দেখানো হচ্ছে (ডুপ্লিকেট প্রতিরোধ)।'
                : 'পেমেন্ট ডাটাবেসে সফলভাবে সংরক্ষিত হওয়ার পর এই রসিদটি তৈরি হয়েছে।'}
            </span>
          </div>
        )}

        {/* Layout Selector (A4 vs Compact 80mm) */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-semibold text-[#687C72]">রসিদ লেআউট নির্বাচন করুন</span>
          <SegmentedControl
            ariaLabel="রসিদ লেআউট"
            options={LAYOUT_OPTIONS}
            value={layout}
            onChange={setLayout}
          />
        </div>

        {feedback && (
          <div className="rounded-xl bg-[#ECFDF5] border border-[#B7E2CF] px-3.5 py-2.5 text-xs font-medium text-[#0B5D3B] leading-relaxed">
            {feedback}
          </div>
        )}

        {manualCopyText && (
          <div className="rounded-xl bg-[#F8FAF9] border border-[#CBD7D1] p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#0F1F18]">
                রসিদের শেয়ারযোগ্য বিবরণ
              </span>
              <button
                type="button"
                onClick={handleSelectManualCopy}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0B5D3B] hover:underline cursor-pointer"
              >
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                সব নির্বাচন করুন
              </button>
            </div>
            <textarea
              ref={manualTextareaRef}
              readOnly
              rows={6}
              value={manualCopyText}
              onClick={handleSelectManualCopy}
              aria-label="রসিদের শেয়ারযোগ্য বাংলা বিবরণ"
              className="w-full rounded-lg border border-[#CBD7D1] bg-white p-2.5 text-xs text-[#0F1F18] font-mono leading-relaxed focus:outline-none focus:border-[#0B5D3B]"
            />
          </div>
        )}

        {errorMsg && (
          <div className="rounded-xl bg-[#FEF2F2] border border-[#FECACA] px-3.5 py-2.5 text-xs font-medium text-[#B91C1C]">
            {errorMsg}
          </div>
        )}

        <ReceiptDocumentPreview receipt={receipt} layout={layout} />
      </div>
    </BottomSheet>
  );
}
