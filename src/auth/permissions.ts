import type { AppPermission, TabRoute, UserRole } from '../types';

export interface RoleDescriptor {
  readonly role: UserRole;
  readonly labelBn: string;
  readonly summaryBn: string;
}

export const ROLE_DESCRIPTORS: Record<UserRole, RoleDescriptor> = {
  admin: {
    role: 'admin',
    labelBn: 'অ্যাডমিন (মুহতামিম / পরিচালক)',
    summaryBn:
      'সম্পূর্ণ নিয়ন্ত্রণ: শিক্ষার্থী ও ফি পরিচালনা, ছাড় ও রিফান্ড অনুমোদন, রিপোর্ট, ব্যবহারকারী ও সেটিংস।',
  },
  accountant: {
    role: 'accountant',
    labelBn: 'হিসাবরক্ষক (অ্যাকাউন্ট্যান্ট)',
    summaryBn:
      'শিক্ষার্থী দেখা, ফি আদায়, রসিদ তৈরি ও পেমেন্ট রিপোর্ট দেখা। পুরোনো পেমেন্ট পরিবর্তন বা মুছে ফেলা নিষিদ্ধ।',
  },
  viewer: {
    role: 'viewer',
    labelBn: 'পর্যবেক্ষক (শুধুমাত্র দেখার অনুমতি)',
    summaryBn: 'শুধুমাত্র ড্যাশবোর্ড, শিক্ষার্থী তালিকা ও আর্থিক প্রতিবেদন দেখার অনুমতি (কোনো পরিবর্তন নয়)।',
  },
};

export const ROLE_SHORT_LABELS: Record<UserRole, string> = {
  admin: 'অ্যাডমিন',
  accountant: 'হিসাবরক্ষক',
  viewer: 'পর্যবেক্ষক',
};

const ROLE_PERMISSIONS: Record<UserRole, ReadonlySet<AppPermission>> = {
  admin: new Set<AppPermission>([
    'dashboard:view',
    'students:view',
    'students:manage',
    'fees:manage',
    'payments:collect',
    'receipts:generate',
    'waivers_refunds:approve',
    'reports:view',
    'account:manage',
    'users:manage',
    'settings:manage',
  ]),
  accountant: new Set<AppPermission>([
    'dashboard:view',
    'students:view',
    'payments:collect',
    'receipts:generate',
    'reports:view',
    'account:manage',
  ]),
  viewer: new Set<AppPermission>([
    'dashboard:view',
    'students:view',
    'reports:view',
    'account:manage',
  ]),
};

export const ROUTE_REQUIRED_PERMISSION: Record<TabRoute, AppPermission> = {
  dashboard: 'dashboard:view',
  collect: 'payments:collect',
  students: 'students:view',
  billing: 'students:view',
  reports: 'reports:view',
  settings: 'account:manage',
};

export function hasPermission(role: UserRole | null | undefined, permission: AppPermission): boolean {
  if (!role) return false;
  return ROLE_PERMISSIONS[role].has(permission);
}

export function canAccessRoute(role: UserRole | null | undefined, route: TabRoute): boolean {
  return hasPermission(role, ROUTE_REQUIRED_PERMISSION[route]);
}

export function getAllowedRoutes(role: UserRole | null | undefined): TabRoute[] {
  const allRoutes: TabRoute[] = [
    'dashboard',
    'collect',
    'students',
    'billing',
    'reports',
    'settings',
  ];
  return allRoutes.filter((route) => canAccessRoute(role, route));
}

export function assertPermission(
  role: UserRole | null | undefined,
  permission: AppPermission
): void {
  if (!hasPermission(role, permission)) {
    throw new Error('অনুমতি নেই: আপনার বর্তমান ভূমিকায় এই কার্যক্রম পরিচালনার অধিকার নেই।');
  }
}
