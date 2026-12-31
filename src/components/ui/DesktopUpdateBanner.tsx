import { useEffect, useState } from 'react';
import { Download, Loader2, Sparkles, X } from 'lucide-react';
import { toBengaliDigits } from '../../utils/currency';

interface DesktopUpdaterState {
  status: 'idle' | 'available' | 'downloading' | 'installing' | 'error';
  version: string | null;
  percent: number;
  error: string | null;
}

interface DesktopUpdaterBridge {
  isDesktop: boolean;
  onStateChange: (cb: (state: DesktopUpdaterState) => void) => () => void;
  getState: () => Promise<DesktopUpdaterState>;
  checkNow: () => Promise<DesktopUpdaterState>;
  downloadAndInstall: () => Promise<DesktopUpdaterState>;
  dismiss: () => Promise<DesktopUpdaterState>;
}

declare global {
  interface Window {
    mfmDesktopUpdater?: DesktopUpdaterBridge;
  }
}

export function DesktopUpdateBanner() {
  const bridge = typeof window !== 'undefined' ? window.mfmDesktopUpdater : undefined;
  const [state, setState] = useState<DesktopUpdaterState>({
    status: 'idle',
    version: null,
    percent: 0,
    error: null,
  });

  useEffect(() => {
    if (!bridge) return;
    let active = true;
    void bridge.getState().then((s) => {
      if (active && s) setState(s);
    });
    const unsubscribe = bridge.onStateChange((next) => {
      if (active && next) setState(next);
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [bridge]);

  if (!bridge || state.status === 'idle') return null;

  return (
    <div className="sticky top-0 z-50 bg-[#0B5D3B] text-white px-4 py-2.5 shadow-md">
      <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-3 text-sm">
        <div className="flex items-center gap-2.5 min-w-0">
          {state.status === 'downloading' || state.status === 'installing' ? (
            <Loader2 className="h-4 w-4 animate-spin shrink-0 text-[#A7F3D0]" />
          ) : (
            <Sparkles className="h-4 w-4 shrink-0 text-[#A7F3D0]" />
          )}

          {state.status === 'available' && (
            <span className="font-medium">
              নতুন আপডেট এসেছে (v{state.version})! আপনার সব ডেটা নিরাপদ থাকবে।
            </span>
          )}
          {state.status === 'downloading' && (
            <span className="font-medium tabular-nums-bn">
              আপডেট ডাউনলোড হচ্ছে: {toBengaliDigits(state.percent)}% (শেষ হলেই একা একা রিস্টার্ট হয়ে আপডেট হবে)
            </span>
          )}
          {state.status === 'installing' && (
            <span className="font-medium">
              আপডেট ইনস্টল হচ্ছে — কয়েক সেকেন্ডের মধ্যে অ্যাপটি নিজেই চালু হবে...
            </span>
          )}
          {state.status === 'error' && (
            <span className="font-medium text-[#FEE2E2]">
              {state.error || 'আপডেট করতে সমস্যা হয়েছে।'}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {(state.status === 'available' || state.status === 'error') && (
            <button
              type="button"
              onClick={() => void bridge.downloadAndInstall()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-white px-3.5 py-1.5 text-xs font-bold text-[#0B5D3B] hover:bg-[#ECFDF5] cursor-pointer transition-colors"
            >
              <Download className="h-3.5 w-3.5" />
              <span>আপডেট করুন</span>
            </button>
          )}
          {(state.status === 'available' || state.status === 'error') && (
            <button
              type="button"
              aria-label="বন্ধ করুন"
              onClick={() => void bridge.dismiss()}
              className="p-1.5 rounded-lg text-white/80 hover:text-white hover:bg-white/10 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {state.status === 'downloading' && (
        <div className="max-w-6xl mx-auto mt-2 h-1.5 rounded-full bg-white/20 overflow-hidden">
          <div
            className="h-full bg-[#A7F3D0] transition-[width] duration-200"
            style={{ width: `${Math.max(3, state.percent)}%` }}
          />
        </div>
      )}
    </div>
  );
}
