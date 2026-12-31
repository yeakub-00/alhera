import { lazy, Suspense, useEffect, useState } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { AuthProvider, useAuth } from './auth/AuthContext';
import { FirebaseSyncProvider } from './auth/FirebaseSyncContext';
import { canAccessRoute, hasPermission } from './auth/permissions';
import { ProtectedRoute } from './auth/ProtectedRoute';
import { AppButton, LoadingState } from './components/ui';
import { DesktopUpdateBanner } from './components/ui/DesktopUpdateBanner';
import { FirebaseErrorBoundary } from './components/ui/FirebaseErrorBoundary';
import { AppShell } from './navigation/AppShell';
import { queryClient } from './services/queryClient';
import type {
  AuthScreenView,
  BillingSubTab,
  ReportsSubTab,
  TabRoute,
} from './types';

const StandalonePrintReceiptPage = lazy(() =>
  import('./components/receipts/StandalonePrintReceiptPage').then((m) => ({
    default: m.StandalonePrintReceiptPage,
  }))
);
const StandalonePrintReportPage = lazy(() =>
  import('./components/receipts/StandalonePrintReportPage').then((m) => ({
    default: m.StandalonePrintReportPage,
  }))
);
const BillingHubScreen = lazy(() =>
  import('./screens/BillingHubScreen').then((m) => ({ default: m.BillingHubScreen }))
);
const CollectFeeScreen = lazy(() =>
  import('./screens/CollectFeeScreen').then((m) => ({ default: m.CollectFeeScreen }))
);
const DashboardScreen = lazy(() =>
  import('./screens/DashboardScreen').then((m) => ({ default: m.DashboardScreen }))
);
const LoginScreen = lazy(() =>
  import('./screens/LoginScreen').then((m) => ({ default: m.LoginScreen }))
);
const ReportsReceiptsHubScreen = lazy(() =>
  import('./screens/ReportsReceiptsHubScreen').then((m) => ({
    default: m.ReportsReceiptsHubScreen,
  }))
);
const ResetPasswordScreen = lazy(() =>
  import('./screens/ResetPasswordScreen').then((m) => ({
    default: m.ResetPasswordScreen,
  }))
);
const SettingsScreen = lazy(() =>
  import('./screens/SettingsScreen').then((m) => ({ default: m.SettingsScreen }))
);
const StudentsScreen = lazy(() =>
  import('./screens/StudentsScreen').then((m) => ({ default: m.StudentsScreen }))
);

function ScreenFallback({ label = 'পাতা লোড হচ্ছে...' }: { label?: string }) {
  return (
    <div className="py-6">
      <LoadingState label={label} rows={3} />
    </div>
  );
}

function FullPageFallback({ label = 'পাতা লোড হচ্ছে...' }: { label?: string }) {
  return (
    <div className="min-h-screen bg-[#F8FAF9] flex items-center justify-center p-6">
      <div className="w-full max-w-md">
        <LoadingState label={label} rows={2} />
      </div>
    </div>
  );
}

function scrollToTopInstant() {
  if (typeof window !== 'undefined') {
    window.scrollTo({ top: 0, behavior: 'auto' });
  }
}

function AuthenticatedWorkspace() {
  const { profile, isLoading, isRecoveryMode, exitRecoveryMode } = useAuth();
  const [activeTab, setActiveTab] = useState<TabRoute>('dashboard');
  const [billingSubTab, setBillingSubTab] = useState<BillingSubTab>('arrears');
  const [reportsSubTab, setReportsSubTab] = useState<ReportsSubTab>('receipts');
  const [authView, setAuthView] = useState<AuthScreenView>('login');
  const [feeHistoryStudentId, setFeeHistoryStudentId] = useState<string | null>(null);

  useEffect(() => {
    if (profile && !canAccessRoute(profile.role, activeTab)) {
      setActiveTab('dashboard');
    }
  }, [profile, activeTab]);

  useEffect(() => {
    scrollToTopInstant();
  }, [activeTab]);

  if (isLoading) {
    return <FullPageFallback label="নিরাপদ সেশন যাচাই হচ্ছে..." />;
  }

  if (isRecoveryMode) {
    return (
      <Suspense fallback={<FullPageFallback />}>
        <ResetPasswordScreen
          mode="update"
          onBackToLogin={() => {
            exitRecoveryMode();
            setAuthView('login');
          }}
        />
      </Suspense>
    );
  }

  if (!profile) {
    if (authView === 'forgot-password') {
      return (
        <Suspense fallback={<FullPageFallback />}>
          <ResetPasswordScreen
            mode="request"
            onBackToLogin={() => setAuthView('login')}
          />
        </Suspense>
      );
    }
    return (
      <Suspense fallback={<FullPageFallback />}>
        <LoginScreen onOpenForgotPassword={() => setAuthView('forgot-password')} />
      </Suspense>
    );
  }

  const canCollectPayments = hasPermission(profile.role, 'payments:collect');

  const navigateTo = (tab: TabRoute, subTab?: BillingSubTab | ReportsSubTab) => {
    if (tab !== 'billing') {
      setFeeHistoryStudentId(null);
    }
    if (tab === 'billing' && (subTab === 'arrears' || subTab === 'invoices' || subTab === 'fees')) {
      setBillingSubTab(subTab);
    }
    if (tab === 'reports' && (subTab === 'receipts' || subTab === 'summary')) {
      setReportsSubTab(subTab);
    }
    setActiveTab(tab);
    scrollToTopInstant();
  };

  const openStudentFeeHistory = (studentId: string) => {
    setFeeHistoryStudentId(studentId);
    setBillingSubTab('fees');
    setActiveTab('billing');
    scrollToTopInstant();
  };

  const renderProtectedScreen = () => {
    switch (activeTab) {
      case 'dashboard':
        return (
          <ProtectedRoute requiredPermission="dashboard:view">
            <DashboardScreen onNavigate={navigateTo} />
          </ProtectedRoute>
        );
      case 'collect':
        return (
          <ProtectedRoute
            requiredPermission="payments:collect"
            allowedRoles={['admin', 'accountant']}
            onGoBack={() => navigateTo('dashboard')}
          >
            <CollectFeeScreen />
          </ProtectedRoute>
        );
      case 'students':
        return (
          <ProtectedRoute
            requiredPermission="students:view"
            onGoBack={() => navigateTo('dashboard')}
          >
            <StudentsScreen onOpenStudentFeeHistory={openStudentFeeHistory} />
          </ProtectedRoute>
        );
      case 'billing':
        return (
          <ProtectedRoute
            requiredPermission="students:view"
            onGoBack={() => navigateTo('dashboard')}
          >
            <BillingHubScreen
              activeSubTab={billingSubTab}
              onChangeSubTab={(next) => {
                if (next !== 'fees') setFeeHistoryStudentId(null);
                setBillingSubTab(next);
              }}
              initialStudentHistoryId={feeHistoryStudentId}
              onClearInitialStudentHistory={() => setFeeHistoryStudentId(null)}
              onOpenStudentFeeHistory={openStudentFeeHistory}
              onNavigateToCollect={canCollectPayments ? () => navigateTo('collect') : undefined}
            />
          </ProtectedRoute>
        );
      case 'reports':
        return (
          <ProtectedRoute
            requiredPermission="reports:view"
            onGoBack={() => navigateTo('dashboard')}
          >
            <ReportsReceiptsHubScreen
              activeSubTab={reportsSubTab}
              onChangeSubTab={setReportsSubTab}
              onNavigateToCollect={canCollectPayments ? () => navigateTo('collect') : undefined}
            />
          </ProtectedRoute>
        );
      case 'settings':
        return (
          <ProtectedRoute
            requiredPermission="account:manage"
            onGoBack={() => navigateTo('dashboard')}
          >
            <SettingsScreen />
          </ProtectedRoute>
        );
    }
  };

  return (
    <AppShell
      activeTab={activeTab}
      onSelectTab={(tab) => navigateTo(tab)}
      headerAction={
        canCollectPayments && activeTab !== 'collect' ? (
          <AppButton
            size="md"
            leftIcon={<Plus className="h-4 w-4" />}
            onClick={() => navigateTo('collect')}
          >
            ফি আদায়
          </AppButton>
        ) : undefined
      }
    >
      <Suspense fallback={<ScreenFallback />}>{renderProtectedScreen()}</Suspense>
    </AppShell>
  );
}

export default function App() {
  const [printSnapshotKey, setPrintSnapshotKey] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    return new URLSearchParams(window.location.search).get('printReceipt');
  });
  const [printReportKey, setPrintReportKey] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    return new URLSearchParams(window.location.search).get('printReport');
  });

  if (printSnapshotKey) {
    return (
      <Suspense fallback={<FullPageFallback label="প্রিন্ট রসিদ প্রস্তুত হচ্ছে..." />}>
        <StandalonePrintReceiptPage
          snapshotKey={printSnapshotKey}
          onExitPrintMode={() => {
            setPrintSnapshotKey(null);
            if (typeof window !== 'undefined') {
              window.history.replaceState({}, '', window.location.pathname);
            }
          }}
        />
      </Suspense>
    );
  }

  if (printReportKey) {
    return (
      <Suspense fallback={<FullPageFallback label="প্রিন্ট প্রতিবেদন প্রস্তুত হচ্ছে..." />}>
        <StandalonePrintReportPage
          snapshotKey={printReportKey}
          onExitPrintMode={() => {
            setPrintReportKey(null);
            if (typeof window !== 'undefined') {
              window.history.replaceState({}, '', window.location.pathname);
            }
          }}
        />
      </Suspense>
    );
  }

  return (
    <FirebaseErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <FirebaseSyncProvider>
            <DesktopUpdateBanner />
            <AuthenticatedWorkspace />
          </FirebaseSyncProvider>
        </AuthProvider>
      </QueryClientProvider>
    </FirebaseErrorBoundary>
  );
}
