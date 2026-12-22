import { useEffect, useState } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { AuthProvider, useAuth } from './auth/AuthContext';
import { FirebaseSyncProvider } from './auth/FirebaseSyncContext';
import { canAccessRoute, hasPermission } from './auth/permissions';
import { ProtectedRoute } from './auth/ProtectedRoute';
import {
  StandalonePrintReceiptPage,
  StandalonePrintReportPage,
} from './components/receipts';
import { AppButton, LoadingState } from './components/ui';
import { FirebaseErrorBoundary } from './components/ui/FirebaseErrorBoundary';
import { AppShell } from './navigation/AppShell';
import { BillingHubScreen } from './screens/BillingHubScreen';
import { CollectFeeScreen } from './screens/CollectFeeScreen';
import { DashboardScreen } from './screens/DashboardScreen';
import { LoginScreen } from './screens/LoginScreen';
import { ReportsReceiptsHubScreen } from './screens/ReportsReceiptsHubScreen';
import { ResetPasswordScreen } from './screens/ResetPasswordScreen';
import { SettingsScreen } from './screens/SettingsScreen';
import { StudentsScreen } from './screens/StudentsScreen';
import { queryClient } from './services/queryClient';
import type {
  AuthScreenView,
  BillingSubTab,
  ReportsSubTab,
  TabRoute,
} from './types';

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

  if (isLoading) {
    return (
      <div className="min-h-screen bg-[#F8FAF9] flex items-center justify-center p-6">
        <div className="w-full max-w-md">
          <LoadingState label="নিরাপদ সেশন যাচাই হচ্ছে..." rows={2} />
        </div>
      </div>
    );
  }

  if (isRecoveryMode) {
    return (
      <ResetPasswordScreen
        mode="update"
        onBackToLogin={() => {
          exitRecoveryMode();
          setAuthView('login');
        }}
      />
    );
  }

  if (!profile) {
    if (authView === 'forgot-password') {
      return (
        <ResetPasswordScreen
          mode="request"
          onBackToLogin={() => setAuthView('login')}
        />
      );
    }
    return <LoginScreen onOpenForgotPassword={() => setAuthView('forgot-password')} />;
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
  };

  const openStudentFeeHistory = (studentId: string) => {
    setFeeHistoryStudentId(studentId);
    setBillingSubTab('fees');
    setActiveTab('billing');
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
            onGoBack={() => setActiveTab('dashboard')}
          >
            <CollectFeeScreen />
          </ProtectedRoute>
        );
      case 'students':
        return (
          <ProtectedRoute
            requiredPermission="students:view"
            onGoBack={() => setActiveTab('dashboard')}
          >
            <StudentsScreen onOpenStudentFeeHistory={openStudentFeeHistory} />
          </ProtectedRoute>
        );
      case 'billing':
        return (
          <ProtectedRoute
            requiredPermission="students:view"
            onGoBack={() => setActiveTab('dashboard')}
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
              onNavigateToCollect={canCollectPayments ? () => setActiveTab('collect') : undefined}
            />
          </ProtectedRoute>
        );
      case 'reports':
        return (
          <ProtectedRoute
            requiredPermission="reports:view"
            onGoBack={() => setActiveTab('dashboard')}
          >
            <ReportsReceiptsHubScreen
              activeSubTab={reportsSubTab}
              onChangeSubTab={setReportsSubTab}
              onNavigateToCollect={canCollectPayments ? () => setActiveTab('collect') : undefined}
            />
          </ProtectedRoute>
        );
      case 'settings':
        return (
          <ProtectedRoute
            requiredPermission="account:manage"
            onGoBack={() => setActiveTab('dashboard')}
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
            onClick={() => setActiveTab('collect')}
          >
            ফি আদায়
          </AppButton>
        ) : undefined
      }
    >
      {renderProtectedScreen()}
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
      <StandalonePrintReceiptPage
        snapshotKey={printSnapshotKey}
        onExitPrintMode={() => {
          setPrintSnapshotKey(null);
          if (typeof window !== 'undefined') {
            window.history.replaceState({}, '', window.location.pathname);
          }
        }}
      />
    );
  }

  if (printReportKey) {
    return (
      <StandalonePrintReportPage
        snapshotKey={printReportKey}
        onExitPrintMode={() => {
          setPrintReportKey(null);
          if (typeof window !== 'undefined') {
            window.history.replaceState({}, '', window.location.pathname);
          }
        }}
      />
    );
  }

  return (
    <FirebaseErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <FirebaseSyncProvider>
            <AuthenticatedWorkspace />
          </FirebaseSyncProvider>
        </AuthProvider>
      </QueryClientProvider>
    </FirebaseErrorBoundary>
  );
}
