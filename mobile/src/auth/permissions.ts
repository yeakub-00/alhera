import type { AppPermission, UserRole } from '@/types/auth';

export const ROLE_LABELS_BN: Record<UserRole, string> = {
  admin: 'অ্যাডমিন',
  accountant: 'হিসাবরক্ষক',
  viewer: 'পর্যবেক্ষক',
};

const PERMISSION_MAP: Record<UserRole, ReadonlySet<AppPermission>> = {
  admin: new Set<AppPermission>([
    'dashboard:view',
    'students:view',
    'students:manage',
    'fees:manage',
    'payments:collect',
    'receipts:generate',
    'waivers_refunds:approve',
    'reports:view',
    'users:manage',
    'settings:manage',
  ]),
  accountant: new Set<AppPermission>([
    'dashboard:view',
    'students:view',
    'payments:collect',
    'receipts:generate',
    'reports:view',
  ]),
  viewer: new Set<AppPermission>(['dashboard:view', 'students:view', 'reports:view']),
};

export function hasPermission(
  role: UserRole | null | undefined,
  permission: AppPermission
): boolean {
  if (!role) return false;
  return PERMISSION_MAP[role].has(permission);
}
