import { useState, type ReactNode } from 'react';
import { ChevronRight, LogOut, Settings, UserCircle2 } from 'lucide-react';
import { useAuth } from '../auth/AuthContext';
import { canAccessRoute, ROLE_SHORT_LABELS } from '../auth/permissions';
import { MadrasaLogoMark } from '../components/receipts';
import { AppButton, BottomSheet } from '../components/ui';
import type { TabRoute } from '../types';
import { cn } from '../utils/cn';
import { ALL_ROUTES, SETTINGS_ROUTE, TAB_ROUTES } from './routes';

export interface AppShellProps {
  activeTab: TabRoute;
  onSelectTab: (tab: TabRoute) => void;
  headerAction?: ReactNode;
  children: ReactNode;
}

const GRID_COLS_BY_COUNT: Record<number, string> = {
  3: 'grid-cols-3',
  4: 'grid-cols-4',
  5: 'grid-cols-5',
};

export function AppShell({
  activeTab,
  onSelectTab,
  headerAction,
  children,
}: AppShellProps) {
  const { profile, signOut } = useAuth();
  const [accountSheetOpen, setAccountSheetOpen] = useState(false);
  const [logoutSheetOpen, setLogoutSheetOpen] = useState(false);
  const [isSigningOut, setIsSigningOut] = useState(false);

  const primaryRoutes = TAB_ROUTES.filter((route) => canAccessRoute(profile?.role, route.key));
  const canOpenSettings = canAccessRoute(profile?.role, 'settings');
  const isSettingsActive = activeTab === 'settings';

  const currentRoute =
    ALL_ROUTES.find((route) => route.key === activeTab) ?? TAB_ROUTES[0];

  const handleConfirmLogout = async () => {
    setIsSigningOut(true);
    try {
      await signOut();
    } finally {
      setIsSigningOut(false);
      setLogoutSheetOpen(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F6F7F6] text-[#161D19] flex flex-col lg:flex-row overflow-x-clip">
      {/* Desktop Left Navigation Rail */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 bg-white border-r border-[#E3E6E4] z-30">
        <div className="px-4 py-4 flex items-center gap-3 border-b border-[#E3E6E4]">
          <MadrasaLogoMark size="sm" />
          <div className="min-w-0">
            <span className="block text-[15px] font-semibold text-[#161D19] leading-tight truncate">
              মাদ্রাসা ফি ম্যানেজার
            </span>
            <span className="block text-xs font-normal text-[#666E69] mt-0.5 truncate">
              আল-হেরা দাখিল মাদ্রাসা
            </span>
          </div>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1" aria-label="প্রধান নেভিগেশন">
          {primaryRoutes.map((route) => {
            const Icon = route.icon;
            const isActive = route.key === activeTab;
            return (
              <button
                key={route.key}
                type="button"
                onClick={() => onSelectTab(route.key)}
                aria-current={isActive ? 'page' : undefined}
                className={cn(
                  'w-full min-h-[42px] px-3 py-2 rounded-[10px] flex items-center gap-3 text-[15px] font-medium transition-colors duration-150 cursor-pointer whitespace-nowrap',
                  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0B5D3B]',
                  isActive
                    ? 'bg-[#ECFDF5] text-[#0B5D3B]'
                    : 'text-[#4A524D] hover:bg-[#F1F2F1] hover:text-[#161D19]'
                )}
              >
                <Icon
                  className={cn('h-[18px] w-[18px] shrink-0', isActive ? 'text-[#0B5D3B]' : 'text-[#666E69]')}
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <span>{route.labelBn}</span>
              </button>
            );
          })}
        </nav>

        {/* Footer: Settings, Profile & Logout */}
        <div className="p-3 border-t border-[#E3E6E4] space-y-2.5">
          {canOpenSettings && (
            <button
              type="button"
              onClick={() => onSelectTab('settings')}
              aria-current={isSettingsActive ? 'page' : undefined}
              className={cn(
                'w-full min-h-[40px] px-3 py-2 rounded-[10px] flex items-center gap-3 text-sm font-medium transition-colors cursor-pointer',
                isSettingsActive
                  ? 'bg-[#ECFDF5] text-[#0B5D3B]'
                  : 'text-[#4A524D] hover:bg-[#F1F2F1] hover:text-[#161D19]'
              )}
            >
              <Settings
                className={cn(
                  'h-[18px] w-[18px] shrink-0',
                  isSettingsActive ? 'text-[#0B5D3B]' : 'text-[#666E69]'
                )}
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span>{SETTINGS_ROUTE.labelBn}</span>
            </button>
          )}

          {profile && (
            <div className="px-3 pt-1 min-w-0">
              <p className="text-sm font-medium text-[#161D19] truncate">
                {profile.fullNameBn}
              </p>
              <p className="mt-0.5 text-xs text-[#666E69] truncate tabular-nums-bn">
                {ROLE_SHORT_LABELS[profile.role]}
                {profile.phone ? ` · ${profile.phone}` : ''}
              </p>
            </div>
          )}

          <AppButton
            variant="outline"
            fullWidth
            size="md"
            leftIcon={<LogOut className="h-4 w-4" strokeWidth={1.75} />}
            onClick={() => setLogoutSheetOpen(true)}
          >
            লগআউট
          </AppButton>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col lg:pl-64 min-w-0">
        {/* Opaque Sticky Top Bar */}
        <header className="sticky top-0 z-30 h-14 bg-white border-b border-[#E3E6E4]">
          <div className="h-full max-w-6xl mx-auto px-4 lg:px-8 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <MadrasaLogoMark size="xs" className="lg:hidden" />
              <div className="min-w-0">
                <h1 className="text-base lg:text-lg font-semibold text-[#161D19] truncate">
                  {currentRoute.headerTitleBn}
                </h1>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {headerAction}
              <button
                type="button"
                onClick={() => setAccountSheetOpen(true)}
                aria-label="প্রোফাইল ও সেটিংস"
                aria-expanded={accountSheetOpen}
                className={cn(
                  'lg:hidden min-h-[44px] min-w-[44px] px-2 flex items-center justify-center rounded-[10px] transition-colors cursor-pointer',
                  isSettingsActive
                    ? 'bg-[#ECFDF5] text-[#0B5D3B]'
                    : 'text-[#4A524D] hover:bg-[#F1F2F1]'
                )}
              >
                <UserCircle2 className="h-5 w-5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              </button>
            </div>
          </div>
        </header>

        {/* Scrollable Screen Container */}
        <main className="flex-1 max-w-6xl w-full mx-auto px-4 lg:px-8 py-6 pb-24 lg:pb-10">
          {children}
        </main>
      </div>

      {/* Mobile Fixed Bottom Navigation */}
      <nav
        aria-label="নিচের নেভিগেশন"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-white border-t border-[#E3E6E4] pb-safe"
      >
        <div
          className={cn(
            'grid h-16 max-w-xl mx-auto',
            GRID_COLS_BY_COUNT[primaryRoutes.length] ?? 'grid-cols-5'
          )}
        >
          {primaryRoutes.map((route) => {
            const Icon = route.icon;
            const isActive = route.key === activeTab;
            return (
              <button
                key={route.key}
                type="button"
                onClick={() => onSelectTab(route.key)}
                aria-current={isActive ? 'page' : undefined}
                className={cn(
                  'min-h-[44px] flex flex-col items-center justify-center gap-1 transition-colors duration-150 cursor-pointer px-1',
                  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#0B5D3B]',
                  isActive ? 'text-[#0B5D3B]' : 'text-[#666E69] hover:text-[#161D19]'
                )}
              >
                <span
                  className={cn(
                    'flex items-center justify-center h-7 w-10 rounded-[8px] transition-colors duration-150',
                    isActive && 'bg-[#ECFDF5]'
                  )}
                >
                  <Icon
                    className="h-[18px] w-[18px]"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                </span>
                <span className="text-xs font-medium leading-none whitespace-nowrap">
                  {route.shortLabelBn}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Mobile Account & Admin Settings Sheet */}
      <BottomSheet
        open={accountSheetOpen}
        onClose={() => setAccountSheetOpen(false)}
        title="অ্যাকাউন্ট ও সেটিংস"
        subtitle={
          profile
            ? `${profile.fullNameBn} · ${ROLE_SHORT_LABELS[profile.role]}`
            : 'মাদ্রাসা ফি ম্যানেজার'
        }
        footer={
          <AppButton
            variant="danger"
            fullWidth
            leftIcon={<LogOut className="h-4 w-4" />}
            onClick={() => {
              setAccountSheetOpen(false);
              setLogoutSheetOpen(true);
            }}
          >
            লগআউট করুন
          </AppButton>
        }
      >
        <div className="space-y-4">
          {profile && (
            <div className="p-3.5 rounded-2xl bg-[#F2F6F4] space-y-0.5">
              <p className="text-sm font-bold text-[#0F1F18]">{profile.fullNameBn}</p>
              <p className="text-xs text-[#44594F] tabular-nums-bn">
                ভূমিকা: {ROLE_SHORT_LABELS[profile.role]}
                {profile.phone ? ` · ${profile.phone}` : ''}
                {profile.email ? ` · ${profile.email}` : ''}
              </p>
            </div>
          )}

          {canOpenSettings && (
            <button
              type="button"
              onClick={() => {
                onSelectTab('settings');
                setAccountSheetOpen(false);
              }}
              className={cn(
                'w-full min-h-[52px] px-4 py-3 rounded-2xl border border-[#E2E9E5] flex items-center justify-between gap-3 text-left transition-colors cursor-pointer',
                isSettingsActive
                  ? 'bg-[#ECFDF5] text-[#0B5D3B] border-[#A7F3D0]'
                  : 'bg-white text-[#0F1F18] hover:bg-[#F2F6F4]'
              )}
            >
              <div className="flex items-center gap-3 min-w-0">
                <Settings
                  className={cn(
                    'h-5 w-5 shrink-0',
                    isSettingsActive ? 'text-[#0B5D3B]' : 'text-[#687C72]'
                  )}
                  aria-hidden="true"
                />
                <span className="text-[15px] font-semibold truncate">
                  {SETTINGS_ROUTE.headerTitleBn}
                </span>
              </div>
              <ChevronRight className="h-4 w-4 text-[#687C72] shrink-0" aria-hidden="true" />
            </button>
          )}
        </div>
      </BottomSheet>

      {/* Logout Confirmation Bottom Sheet */}
      <BottomSheet
        open={logoutSheetOpen}
        onClose={() => setLogoutSheetOpen(false)}
        title="লগআউট নিশ্চিত করুন"
        subtitle={
          profile
            ? `${profile.fullNameBn} (${ROLE_SHORT_LABELS[profile.role]})`
            : undefined
        }
        footer={
          <div className="grid grid-cols-2 gap-3">
            <AppButton
              variant="outline"
              fullWidth
              onClick={() => setLogoutSheetOpen(false)}
              disabled={isSigningOut}
            >
              বাতিল
            </AppButton>
            <AppButton
              variant="danger"
              fullWidth
              isLoading={isSigningOut}
              onClick={handleConfirmLogout}
            >
              হ্যাঁ, লগআউট করুন
            </AppButton>
          </div>
        }
      >
        <p className="text-sm text-[#44594F] leading-relaxed">
          আপনি কি নিশ্চিতভাবে আপনার বর্তমান সেশন থেকে লগআউট করতে চান? পুনরায় প্রবেশের জন্য মোবাইল নম্বর অথবা ইমেইল ও পাসওয়ার্ড প্রয়োজন হবে।
        </p>
      </BottomSheet>
    </div>
  );
}
