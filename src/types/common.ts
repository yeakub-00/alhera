export type TabRoute =
  | 'dashboard'
  | 'collect'
  | 'students'
  | 'billing'
  | 'reports'
  | 'settings';

export type BillingSubTab = 'arrears' | 'invoices' | 'fees';
export type ReportsSubTab = 'receipts' | 'summary';

export type ScreenPreviewState = 'ready' | 'loading' | 'empty' | 'error';

export type SemanticTone = 'success' | 'warning' | 'danger' | 'neutral';

export interface SelectOption<T extends string = string> {
  value: T;
  label: string;
}
