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
  | 'account:manage'
  | 'users:manage'
  | 'settings:manage';

export interface UserProfile {
  readonly id: string;
  readonly email: string | null;
  readonly fullNameBn: string;
  readonly phone: string | null;
  readonly role: UserRole;
  readonly isActive: boolean;
}

export interface DemoCredentialHint {
  readonly hasDefaultDemo: boolean;
  readonly demoPhone: string | null;
  readonly demoEmail: string | null;
  readonly demoPassword: string | null;
}

export interface UpdateOwnCredentialsPayload {
  readonly currentPassword: string;
  readonly fullNameBn?: string;
  readonly phone?: string;
  readonly email?: string | null;
  readonly newPassword?: string;
}

export interface CreateAccessUserPayload {
  readonly fullNameBn?: string;
  readonly phone: string;
  readonly email?: string | null;
  readonly password: string;
  readonly role?: UserRole;
}

export interface UpdateAccessUserPayload {
  readonly fullNameBn?: string;
  readonly phone?: string;
  readonly email?: string | null;
  readonly role?: UserRole;
  readonly isActive?: boolean;
  readonly newPassword?: string;
}

export type AuthScreenView = 'login' | 'forgot-password' | 'update-password';
