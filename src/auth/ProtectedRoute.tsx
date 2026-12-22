import type { ReactNode } from 'react';
import { ShieldOff } from 'lucide-react';
import { AppButton, AppCard } from '../components/ui';
import type { AppPermission, UserRole } from '../types';
import { useAuth } from './AuthContext';
import { hasPermission, ROLE_SHORT_LABELS } from './permissions';

export interface ProtectedRouteProps {
  requiredPermission: AppPermission;
  allowedRoles?: readonly UserRole[];
  onGoBack?: () => void;
  children: ReactNode;
}

export function ProtectedRoute({
  requiredPermission,
  allowedRoles,
  onGoBack,
  children,
}: ProtectedRouteProps) {
  const { profile } = useAuth();

  const isRoleAllowed =
    Boolean(profile?.isActive) &&
    hasPermission(profile?.role, requiredPermission) &&
    (!allowedRoles || (profile ? allowedRoles.includes(profile.role) : false));

  if (!isRoleAllowed) {
    return (
      <div className="max-w-lg mx-auto py-8">
        <AppCard className="p-7 text-center flex flex-col items-center">
          <div className="h-12 w-12 rounded-2xl bg-[#FEF2F2] text-[#B91C1C] flex items-center justify-center mb-4">
            <ShieldOff className="h-6 w-6" aria-hidden="true" />
          </div>
          <h2 className="text-lg font-bold text-[#0F1F18]">
            এই পৃষ্ঠায় আপনার প্রবেশাধিকার নেই
          </h2>
          <p className="mt-2 text-sm text-[#44594F] leading-relaxed">
            আপনার বর্তমান ভূমিকা:{' '}
            <strong className="text-[#0F1F18]">
              {profile ? ROLE_SHORT_LABELS[profile.role] : 'অজানা'}
            </strong>
            । এই অংশে প্রবেশের অনুমতি নেই।
          </p>
          {onGoBack && (
            <div className="mt-5">
              <AppButton variant="outline" onClick={onGoBack}>
                ড্যাশবোর্ডে ফিরে যান
              </AppButton>
            </div>
          )}
        </AppCard>
      </div>
    );
  }

  return <>{children}</>;
}
