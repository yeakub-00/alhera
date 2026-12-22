export type UserRole = 'admin' | 'accountant' | 'viewer';

export type AppPermission =
  | 'dashboard:view'
  | 'students:view'
  | 'students:manage'
  | 'fees:manage'
  | 'payments:collect'
  | 'receipts:generate'
  | 'waivers_refunds:approve'
  | 'reports:view'
  | 'users:manage'
  | 'settings:manage';

export interface UserProfile {
  readonly id: string;
  readonly email: string;
  readonly fullNameBn: string;
  readonly phone: string | null;
  readonly role: UserRole;
  readonly isActive: boolean;
}
