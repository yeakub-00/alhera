import { useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FolderSync,
  RefreshCw,
  Upload,
} from 'lucide-react';
import { useAuth } from '../../auth/AuthContext';
import { buildApiAuthHeaders } from '../../services/apiHeaders';
import { AppButton, AppCard } from '../ui';

interface SyncStatusResponse {
  enabled: boolean;
  mode: string;
  dataDir: string;
  deviceCode: string;
  totalRecords: number;
  collections: Record<string, number>;
  conflictFilesCount: number;
  lastScanMs: number;
  lastChangeMs: number;
  lastError: string | null;
}

export function OfflineSyncCard() {
  const { profile } = useAuth();
  const qc = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [busyAction, setBusyAction] = useState<'refresh' | 'backup' | 'restore' | null>(null);
  const [feedback, setFeedback] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);

  const { data: status, refetch } = useQuery<SyncStatusResponse>({
    queryKey: ['offline-sync-status'],
    queryFn: async () => {
      const resp = await fetch('/api/sync/status', {
        headers: buildApiAuthHeaders(profile),
      });
      if (!resp.ok) throw new Error('status failed');
      return (await resp.json()) as SyncStatusResponse;
    },
    refetchInterval: 10000,
    retry: false,
  });

  if (!status?.enabled) return null;

  const isAdmin = profile?.role === 'admin';

  const handleRefresh = async () => {
    setBusyAction('refresh');
    setFeedback(null);
    try {
      const resp = await fetch('/api/sync/refresh', {
        method: 'POST',
        headers: buildApiAuthHeaders(profile),
      });
      if (!resp.ok) throw new Error('সিঙ্ক রিফ্রেশ করা যায়নি।');
      await refetch();
      await qc.invalidateQueries();
      setFeedback({ tone: 'ok', text: 'লোকাল ফোল্ডার থেকে সর্বশেষ ডেটা রিফ্রেশ হয়েছে।' });
    } catch (err) {
      setFeedback({
        tone: 'err',
        text: err instanceof Error ? err.message : 'রিফ্রেশ ব্যর্থ হয়েছে।',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleBackup = async () => {
    setBusyAction('backup');
    setFeedback(null);
    try {
      const resp = await fetch('/api/sync/backup', {
        headers: buildApiAuthHeaders(profile),
      });
      if (!resp.ok) throw new Error('ব্যাকআপ ডাউনলোড করা যায়নি।');
      const blob = await resp.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const dateTag = new Date().toISOString().slice(0, 10);
      a.href = url;
      a.download = `madrasa-backup-${dateTag}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setFeedback({ tone: 'ok', text: 'সম্পূর্ণ অফলাইন ব্যাকআপ ফাইল সেভ হয়েছে।' });
    } catch (err) {
      setFeedback({
        tone: 'err',
        text: err instanceof Error ? err.message : 'ব্যাকআপ ব্যর্থ হয়েছে।',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleRestoreFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBusyAction('restore');
    setFeedback(null);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as unknown;
      const resp = await fetch('/api/sync/restore', {
        method: 'POST',
        headers: buildApiAuthHeaders(profile),
        body: JSON.stringify(parsed),
      });
      const json = (await resp.json().catch(() => ({}))) as {
        restored?: number;
        skippedOlder?: number;
        error?: string;
      };
      if (!resp.ok) {
        throw new Error(json.error || 'ব্যাকআপ রিস্টোর করা যায়নি।');
      }
      await refetch();
      await qc.invalidateQueries();
      setFeedback({
        tone: 'ok',
        text: `ব্যাকআপ সফলভাবে মার্জ হয়েছে (নতুন/আপডেট: ${json.restored ?? 0}, পুরোনো স্কিপ: ${json.skippedOlder ?? 0})।`,
      });
    } catch (err) {
      setFeedback({
        tone: 'err',
        text: err instanceof Error ? err.message : 'অবৈধ ব্যাকআপ ফাইল।',
      });
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <AppCard className="p-5 space-y-4 border-[#A7F3D0] bg-[#F0FDF4]/60">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="h-10 w-10 rounded-xl bg-[#0B5D3B]/10 flex items-center justify-center text-[#0B5D3B] shrink-0">
            <FolderSync className="h-5 w-5" />
          </div>
          <div className="space-y-0.5">
            <h3 className="text-sm font-semibold text-[#0F1F18]">
              অফলাইন লোকাল সিঙ্ক (Syncthing)
            </h3>
            <p className="text-xs text-[#4B5563]">
              ডিভাইস কোড: <span className="font-semibold text-[#0B5D3B]">{status.deviceCode}</span>{' '}
              · মোট রেকর্ড: <span className="font-semibold">{status.totalRecords}</span>
              {status.conflictFilesCount > 0 && (
                <span className="text-[#B45309]">
                  {' '}
                  · কনফ্লিক্ট অটো-মার্জড: {status.conflictFilesCount}
                </span>
              )}
            </p>
            <p className="text-[11px] text-[#6B7280] break-all">
              সিঙ্ক ফোল্ডার: <code>{status.dataDir}</code>
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <AppButton
            size="md"
            variant="outline"
            isLoading={busyAction === 'refresh'}
            leftIcon={<RefreshCw className="h-4 w-4" />}
            onClick={() => void handleRefresh()}
          >
            সিঙ্ক রিফ্রেশ
          </AppButton>
          {isAdmin && (
            <>
              <AppButton
                size="md"
                variant="outline"
                isLoading={busyAction === 'backup'}
                leftIcon={<Download className="h-4 w-4" />}
                onClick={() => void handleBackup()}
              >
                ব্যাকআপ ডাউনলোড
              </AppButton>
              <AppButton
                size="md"
                variant="outline"
                isLoading={busyAction === 'restore'}
                leftIcon={<Upload className="h-4 w-4" />}
                onClick={() => fileInputRef.current?.click()}
              >
                ব্যাকআপ রিস্টোর
              </AppButton>
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,application/json"
                className="hidden"
                onChange={(e) => void handleRestoreFile(e)}
              />
            </>
          )}
        </div>
      </div>

      {feedback && (
        <div
          className={`flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium ${
            feedback.tone === 'ok'
              ? 'bg-[#DCFCE7] text-[#166534]'
              : 'bg-[#FEE2E2] text-[#991B1B]'
          }`}
        >
          {feedback.tone === 'ok' ? (
            <CheckCircle2 className="h-4 w-4 shrink-0" />
          ) : (
            <AlertCircle className="h-4 w-4 shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}
    </AppCard>
  );
}
