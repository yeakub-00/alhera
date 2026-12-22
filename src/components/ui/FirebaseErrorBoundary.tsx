import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { AppButton } from './AppButton';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export class FirebaseErrorBoundary extends Component<Props, State> {
  state: State = {
    hasError: false,
    message: '',
  };

  static getDerivedStateFromError(error: Error): State {
    let displayMessage =
      'অ্যাপ্লিকেশন পরিচালনায় একটি অপ্রত্যাশিত ত্রুটি দেখা দিয়েছে। অনুগ্রহ করে পুনরায় চেষ্টা করুন।';
    try {
      const parsed = JSON.parse(error.message) as { error?: string; operationType?: string };
      if (parsed && parsed.error) {
        if (parsed.error.toLowerCase().includes('permission')) {
          displayMessage =
            'ক্লাউড ডাটাবেসে এই কাজের অনুমতি নেই বা সেশন মেয়াদোত্তীর্ণ হয়েছে। অনুগ্রহ করে গুগল অ্যাকাউন্ট দিয়ে পুনরায় লগইন করুন।';
        } else {
          displayMessage = parsed.error;
        }
      }
    } catch {
      if (error.message) {
        displayMessage = error.message;
      }
    }
    return { hasError: true, message: displayMessage };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('Application ErrorBoundary caught:', error, info);
  }

  handleRetry = () => {
    this.setState({ hasError: false, message: '' });
    if (typeof window !== 'undefined') {
      window.location.reload();
    }
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#FBF9F5] flex items-center justify-center p-6">
          <div className="w-full max-w-md rounded-2xl bg-white border border-[#FECACA] p-6 space-y-4 shadow-sm text-center">
            <div className="mx-auto h-12 w-12 rounded-2xl bg-[#FEF2F2] text-[#B91C1C] flex items-center justify-center">
              <AlertTriangle className="h-6 w-6" aria-hidden="true" />
            </div>
            <div className="space-y-1.5">
              <h2 className="text-lg font-bold text-[#0F1F18]">সিস্টেম সতর্কবার্তা</h2>
              <p className="text-sm text-[#44594F] leading-relaxed">{this.state.message}</p>
            </div>
            <AppButton
              type="button"
              fullWidth
              leftIcon={<RefreshCw className="h-4 w-4" />}
              onClick={this.handleRetry}
            >
              পুনরায় লোড করুন
            </AppButton>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
