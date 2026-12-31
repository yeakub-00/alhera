import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  CheckCircle2,
  Copy,
  Download,
  MessageCircle,
  Phone,
  Printer,
} from 'lucide-react';
import { useAuth } from '../../auth/AuthContext';
import { buildApiAuthHeaders } from '../../services/apiHeaders';
import { formatBDT, toBengaliDigits } from '../../utils/currency';
import { buildWhatsAppChatUrl } from '../../utils/whatsappHelper';
import { AppButton, AppCard, BottomSheet, EmptyState, ErrorState, LoadingState } from '../ui';

interface ClassUnpaidStat {
  classNameBn: string;
  totalStudents: number;
  paidCount: number;
  unpaidCount: number;
}

interface UnpaidStudentItem {
  id: string;
  studentCode: string;
  fullNameBn: string;
  fatherNameBn: string;
  guardianPhone: string;
  classNameBn: string;
  sectionNameBn: string;
  duePaisa: number;
}

interface UnpaidStudentsResponse {
  month: string;
  monthLabelBn: string;
  totalStudents: number;
  totalPaid: number;
  totalUnpaid: number;
  classes: ClassUnpaidStat[];
  unpaidStudents: UnpaidStudentItem[];
}

export interface UnpaidStudentsSheetProps {
  open: boolean;
  onClose: () => void;
}

function getRecentMonths(): Array<{ value: string; labelBn: string }> {
  const names = [
    'জানুয়ারি', 'ফেব্রুয়ারি', 'মার্চ', 'এপ্রিল', 'মে', 'জুন',
    'জুলাই', 'আগস্ট', 'সেপ্টেম্বর', 'অক্টোবর', 'নভেম্বর', 'ডিসেম্বর',
  ];
  const now = new Date();
  const list: Array<{ value: string; labelBn: string }> = [];
  for (let i = 0; i < 12; i += 1) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const val = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    list.push({
      value: val,
      labelBn: `${names[d.getMonth()]} ${toBengaliDigits(d.getFullYear())}`,
    });
  }
  return list;
}

export function UnpaidStudentsSheet({ open, onClose }: UnpaidStudentsSheetProps) {
  const { profile } = useAuth();
  const monthOptions = getRecentMonths();
  const [selectedMonth, setSelectedMonth] = useState<string>(monthOptions[0]?.value ?? '2026-12');
  const [selectedClass, setSelectedClass] = useState<string>('');
  const [copied, setCopied] = useState(false);

  const query = useQuery<UnpaidStudentsResponse>({
    queryKey: ['unpaid-students-report', selectedMonth, selectedClass],
    enabled: open,
    queryFn: async () => {
      const params = new URLSearchParams({ month: selectedMonth });
      if (selectedClass) params.set('className', selectedClass);
      const resp = await fetch(`/api/reports/unpaid-students?${params.toString()}`, {
        headers: buildApiAuthHeaders(profile),
      });
      const json = (await resp.json().catch(() => ({}))) as UnpaidStudentsResponse & {
        error?: string;
      };
      if (!resp.ok) throw new Error(json.error || 'তালিকা লোড করা যায়নি।');
      return json;
    },
  });

  const data = query.data;

  const buildShareText = () => {
    if (!data) return '';
    const title = selectedClass
      ? `বকেয়া তালিকা — ${selectedClass} (${data.monthLabelBn})`
      : `সকল শ্রেণির বকেয়া তালিকা (${data.monthLabelBn})`;
    const lines = [
      `আল-হেরা দাখিল মাদ্রাসা`,
      title,
      `মোট বাকি: ${toBengaliDigits(data.unpaidStudents.length)} জন`,
      '------------------------',
      ...data.unpaidStudents.map((st, idx) => {
        const parts = [`${toBengaliDigits(idx + 1)}. ${st.fullNameBn} (${st.classNameBn})`];
        if (st.fatherNameBn) parts.push(`পিতা: ${st.fatherNameBn}`);
        if (st.guardianPhone) parts.push(`মোবাইল: ${st.guardianPhone}`);
        if (st.duePaisa > 0) parts.push(formatBDT(st.duePaisa));
        return parts.join(' · ');
      }),
    ];
    return lines.join('\n');
  };

  const handleCopy = async () => {
    const text = buildShareText();
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore clipboard failures in restricted environments
    }
  };

  const handleExportExcel = async () => {
    if (!data || data.unpaidStudents.length === 0) return;
    const XLSX = await import('xlsx');
    const header = ['ক্রমিক', 'নাম', 'শ্রেণি', 'পিতার নাম', 'মোবাইল নম্বর', 'সম্ভাব্য বকেয়া (টাকা)'];
    const rows = data.unpaidStudents.map((s, idx) => [
      idx + 1,
      s.fullNameBn,
      s.classNameBn,
      s.fatherNameBn || '',
      s.guardianPhone || '',
      s.duePaisa > 0 ? Math.round(s.duePaisa / 100) : '',
    ]);
    const ws = XLSX.utils.aoa_to_sheet([header, ...rows]);
    ws['!cols'] = [{ wch: 8 }, { wch: 24 }, { wch: 16 }, { wch: 22 }, { wch: 16 }, { wch: 18 }];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Unpaid');
    const buf = XLSX.write(wb, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;
    const blob = new Blob([buf], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `unpaid-${selectedMonth}-${selectedClass || 'all'}.xlsx`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handlePrint = () => {
    if (!data) return;
    const win = window.open('', '_blank', 'width=800,height=900');
    if (!win) return;
    const rowsHtml = data.unpaidStudents
      .map(
        (s, i) => `
      <tr>
        <td style="border:1px solid #ccc;padding:6px;text-align:center;">${toBengaliDigits(i + 1)}</td>
        <td style="border:1px solid #ccc;padding:6px;">${s.fullNameBn}</td>
        <td style="border:1px solid #ccc;padding:6px;">${s.classNameBn}</td>
        <td style="border:1px solid #ccc;padding:6px;">${s.fatherNameBn || '—'}</td>
        <td style="border:1px solid #ccc;padding:6px;">${s.guardianPhone || '—'}</td>
        <td style="border:1px solid #ccc;padding:6px;text-align:right;">${s.duePaisa > 0 ? formatBDT(s.duePaisa) : '—'}</td>
      </tr>`
      )
      .join('');
    win.document.write(`<!doctype html><html lang="bn"><head><meta charset="utf-8"/><title>বেতন বাকি তালিকা</title></head><body style="font-family:sans-serif;padding:24px;">
      <h2 style="margin:0;text-align:center;">আল-হেরা দাখিল মাদ্রাসা</h2>
      <p style="margin:4px 0 14px;text-align:center;">${selectedClass ? `${selectedClass} — ` : 'সকল শ্রেণি — '}বেতন দেয়নি (${data.monthLabelBn}) · মোট: ${toBengaliDigits(data.unpaidStudents.length)} জন</p>
      <table style="width:100%;border-collapse:collapse;font-size:13px;">
        <thead><tr style="background:#f3f4f6;">
          <th style="border:1px solid #ccc;padding:6px;">ক্রমিক</th>
          <th style="border:1px solid #ccc;padding:6px;">শিক্ষার্থীর নাম</th>
          <th style="border:1px solid #ccc;padding:6px;">শ্রেণি</th>
          <th style="border:1px solid #ccc;padding:6px;">পিতার নাম</th>
          <th style="border:1px solid #ccc;padding:6px;">মোবাইল</th>
          <th style="border:1px solid #ccc;padding:6px;">টাকা</th>
        </tr></thead>
        <tbody>${rowsHtml}</tbody>
      </table>
      <script>window.onload=()=>window.print();</script>
    </body></html>`);
    win.document.close();
  };

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title="কে বেতন দেয়নি?"
      subtitle="শ্রেণি অনুযায়ী এক ক্লিকেই বকেয়া শিক্ষার্থীদের নাম, পিতার নাম ও নম্বর দেখুন"
      footer={
        <div className="flex flex-wrap items-center justify-end gap-2">
          <AppButton
            variant="outline"
            size="md"
            disabled={!data || data.unpaidStudents.length === 0}
            leftIcon={copied ? <CheckCircle2 className="h-4 w-4 text-[#0E7A4A]" /> : <Copy className="h-4 w-4" />}
            onClick={() => void handleCopy()}
          >
            {copied ? 'কপি হয়েছে!' : 'কপি করুন'}
          </AppButton>
          <AppButton
            variant="outline"
            size="md"
            disabled={!data || data.unpaidStudents.length === 0}
            leftIcon={<Download className="h-4 w-4" />}
            onClick={() => void handleExportExcel()}
          >
            Excel
          </AppButton>
          <AppButton
            variant="outline"
            size="md"
            disabled={!data || data.unpaidStudents.length === 0}
            leftIcon={<Printer className="h-4 w-4" />}
            onClick={handlePrint}
          >
            প্রিন্ট
          </AppButton>
        </div>
      }
    >
      <div className="space-y-4">
        {/* Month Selector + Overall Summary */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <select
            aria-label="মাস নির্বাচন করুন"
            value={selectedMonth}
            onChange={(e) => setSelectedMonth(e.target.value)}
            className="min-h-[42px] rounded-xl bg-white border border-[#CFD4D1] px-3 text-sm font-medium text-[#161D19]"
          >
            {monthOptions.map((m) => (
              <option key={m.value} value={m.value}>
                {m.labelBn}
              </option>
            ))}
          </select>

          {data && (
            <div className="flex items-center gap-3 text-xs font-semibold tabular-nums-bn">
              <span className="text-[#0E7A4A]">দিয়েছে: {toBengaliDigits(data.totalPaid)} জন</span>
              <span className="text-[#B91C1C]">দেয়নি: {toBengaliDigits(data.totalUnpaid)} জন</span>
            </div>
          )}
        </div>

        {/* 1-Click Class Filter Pills with unpaid counts */}
        {data && data.classes.length > 0 && (
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setSelectedClass('')}
              className={`rounded-full px-3 py-1.5 text-xs font-semibold border cursor-pointer tabular-nums-bn transition-colors ${
                selectedClass === ''
                  ? 'bg-[#0B5D3B] text-white border-[#0B5D3B]'
                  : 'bg-white text-[#161D19] border-[#CFD4D1] hover:bg-[#F1F2F1]'
              }`}
            >
              সব শ্রেণি ({toBengaliDigits(data.totalUnpaid)})
            </button>
            {data.classes.map((c) => (
              <button
                key={c.classNameBn}
                type="button"
                onClick={() => setSelectedClass(c.classNameBn)}
                className={`rounded-full px-3 py-1.5 text-xs font-semibold border cursor-pointer tabular-nums-bn transition-colors ${
                  selectedClass === c.classNameBn
                    ? 'bg-[#B91C1C] text-white border-[#B91C1C]'
                    : c.unpaidCount > 0
                    ? 'bg-[#FEF2F2] text-[#B91C1C] border-[#FECACA] hover:bg-[#FEE2E2]'
                    : 'bg-[#ECFDF5] text-[#065F46] border-[#A7F3D0]'
                }`}
              >
                {c.classNameBn} ({toBengaliDigits(c.unpaidCount)})
              </button>
            ))}
          </div>
        )}

        {/* List */}
        {query.isLoading ? (
          <LoadingState label="বেতন বাকি তালিকা তৈরি হচ্ছে..." rows={4} />
        ) : query.isError ? (
          <ErrorState
            title="তালিকা লোড করা যায়নি"
            message={query.error instanceof Error ? query.error.message : 'আবার চেষ্টা করুন।'}
            onRetry={() => void query.refetch()}
          />
        ) : !data || data.unpaidStudents.length === 0 ? (
          <EmptyState
            title="আলহামদুলিল্লাহ! সবাই বেতন দিয়েছেন"
            description="এই মাস ও শ্রেণিতে কোনো শিক্ষার্থীর বেতন বাকি নেই।"
            icon={<CheckCircle2 className="h-6 w-6 text-[#0E7A4A]" />}
          />
        ) : (
          <AppCard padded={false} className="divide-y divide-[#EDF2EF] max-h-[50vh] overflow-y-auto">
            {data.unpaidStudents.map((st, idx) => (
              <div
                key={st.id}
                className="px-4 py-3 flex items-center justify-between gap-3"
              >
                <div className="min-w-0 space-y-0.5">
                  <p className="text-sm font-semibold text-[#161D19] truncate">
                    {toBengaliDigits(idx + 1)}. {st.fullNameBn}
                  </p>
                  <p className="text-xs text-[#666E69] truncate">
                    {st.classNameBn}
                    {st.fatherNameBn ? ` · পিতা: ${st.fatherNameBn}` : ''}
                  </p>
                  {st.guardianPhone && (
                    <p className="text-xs font-medium text-[#0B5D3B] tabular-nums-bn">
                      {st.guardianPhone}
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {st.duePaisa > 0 && (
                    <span className="text-sm font-bold text-[#B91C1C] tabular-nums-bn">
                      {formatBDT(st.duePaisa)}
                    </span>
                  )}
                  {st.guardianPhone && (
                    <div className="flex items-center gap-1">
                      <a
                        href={`tel:${st.guardianPhone}`}
                        aria-label="কল করুন"
                        className="h-8 w-8 rounded-lg border border-[#CFD4D1] flex items-center justify-center text-[#0B5D3B] hover:bg-[#ECFDF5]"
                      >
                        <Phone className="h-3.5 w-3.5" />
                      </a>
                      {(() => {
                        const waUrl = buildWhatsAppChatUrl(
                          st.guardianPhone,
                          `আসসালামু আলাইকুম। ${st.fullNameBn} (${st.classNameBn})-এর ${data.monthLabelBn} মাসের বেতন বাকি রয়েছে। অনুগ্রহ করে পরিশোধ করুন। — আল-হেরা দাখিল মাদ্রাসা`
                        );
                        if (!waUrl) return null;
                        return (
                          <a
                            href={waUrl}
                            target="_blank"
                            rel="noreferrer"
                            aria-label="হোয়াটসঅ্যাপ মেসেজ"
                            className="h-8 w-8 rounded-lg border border-[#A7F3D0] bg-[#ECFDF5] flex items-center justify-center text-[#065F46] hover:bg-[#D1FAE5]"
                          >
                            <MessageCircle className="h-3.5 w-3.5" />
                          </a>
                        );
                      })()}
                    </div>
                  )}
                </div>
              </div>
            ))}
          </AppCard>
        )}
      </div>
    </BottomSheet>
  );
}
