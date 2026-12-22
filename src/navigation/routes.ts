import {
  FileText,
  LayoutDashboard,
  Receipt,
  Settings,
  Users,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import type { TabRoute } from '../types';

export interface RouteDefinition {
  readonly key: TabRoute;
  readonly labelBn: string;
  readonly shortLabelBn: string;
  readonly headerTitleBn: string;
  readonly icon: LucideIcon;
}

/**
 * 5 clean, zero-overflow primary navigation sections covering every module
 * without cluttering the sidebar or mobile bottom bar.
 */
export const TAB_ROUTES: readonly RouteDefinition[] = [
  {
    key: 'dashboard',
    labelBn: 'ড্যাশবোর্ড',
    shortLabelBn: 'হোম',
    headerTitleBn: 'মাদ্রাসা ফি ম্যানেজার',
    icon: LayoutDashboard,
  },
  {
    key: 'collect',
    labelBn: 'ফি আদায়',
    shortLabelBn: 'ফি আদায়',
    headerTitleBn: 'শ্রেণি-ভিত্তিক ফি আদায়',
    icon: Wallet,
  },
  {
    key: 'students',
    labelBn: 'শিক্ষার্থী',
    shortLabelBn: 'শিক্ষার্থী',
    headerTitleBn: 'শিক্ষার্থী ব্যবস্থাপনা',
    icon: Users,
  },
  {
    key: 'billing',
    labelBn: 'বিল ও বকেয়া',
    shortLabelBn: 'বিল ও বকেয়া',
    headerTitleBn: 'মাসিক বিল, বকেয়া ও ফি কাঠামো',
    icon: FileText,
  },
  {
    key: 'reports',
    labelBn: 'রসিদ ও রিপোর্ট',
    shortLabelBn: 'রসিদ',
    headerTitleBn: 'রসিদ ও আর্থিক প্রতিবেদন',
    icon: Receipt,
  },
] as const;

export const SETTINGS_ROUTE: RouteDefinition = {
  key: 'settings',
  labelBn: 'সেটিংস',
  shortLabelBn: 'সেটিংস',
  headerTitleBn: 'প্রতিষ্ঠান ও ব্যবহারকারী সেটিংস',
  icon: Settings,
};

export const ALL_ROUTES: readonly RouteDefinition[] = [...TAB_ROUTES, SETTINGS_ROUTE];
