import { Component, type ErrorInfo, type ReactNode } from 'react';
import { ErrorState } from './StateContainer';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('Application render error:', error, info.componentStack);
  }

  handleReset = () => {
    this.setState({ hasError: false });
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#F8FAF9] flex items-center justify-center p-6">
          <div className="w-full max-w-md">
            <ErrorState
              title="অ্যাপ্লিকেশন লোড করতে অপ্রত্যাশিত ত্রুটি হয়েছে"
              description="অনুগ্রহ করে পুনরায় চেষ্টা করুন। সমস্যা অব্যাহত থাকলে ব্রাউজার রিফ্রেশ করুন।"
              onRetry={this.handleReset}
            />
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
