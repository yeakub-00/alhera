import { Alert, Pressable } from 'react-native';
import { Tabs } from 'expo-router';
import {
  BarChart3,
  LayoutDashboard,
  LogOut,
  Settings,
  SlidersHorizontal,
  Users,
  Wallet,
} from 'lucide-react-native';
import { useAuth } from '@/auth/AuthContext';
import { hasPermission } from '@/auth/permissions';
import { colors, fonts, spacing } from '@/theme';

export default function TabsLayout() {
  const { profile, signOut } = useAuth();
  const canCollect = hasPermission(profile?.role, 'payments:collect');
  const canManageSettings = hasPermission(profile?.role, 'settings:manage');

  const confirmLogout = () => {
    Alert.alert('লগআউট নিশ্চিত করুন', 'আপনি কি বর্তমান সেশন থেকে লগআউট করতে চান?', [
      { text: 'বাতিল', style: 'cancel' },
      { text: 'লগআউট', style: 'destructive', onPress: () => void signOut() },
    ]);
  };

  return (
    <Tabs
      screenOptions={{
        headerStyle: {
          backgroundColor: colors.surface,
        },
        headerTitleStyle: {
          fontFamily: fonts.bold,
          fontSize: 18,
          color: colors.textPrimary,
        },
        headerShadowVisible: false,
        headerRight: () => (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="লগআউট"
            onPress={confirmLogout}
            style={{ paddingHorizontal: spacing.base, paddingVertical: spacing.sm }}
          >
            <LogOut color={colors.textSecondary} size={20} />
          </Pressable>
        ),
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.textMuted,
        tabBarLabelStyle: {
          fontFamily: fonts.semiBold,
          fontSize: 11,
          marginBottom: 4,
        },
        tabBarStyle: {
          backgroundColor: colors.surface,
          borderTopColor: colors.border,
          height: 64,
          paddingTop: 6,
        },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: 'ড্যাশবোর্ড',
          headerTitle: 'মাদ্রাসা ফি ম্যানেজার',
          tabBarIcon: ({ color, size }) => (
            <LayoutDashboard color={color} size={size - 2} />
          ),
        }}
      />
      <Tabs.Screen
        name="students"
        options={{
          title: 'শিক্ষার্থী',
          headerTitle: 'শিক্ষার্থী তালিকা',
          tabBarIcon: ({ color, size }) => <Users color={color} size={size - 2} />,
        }}
      />
      <Tabs.Screen
        name="fees"
        options={{
          title: 'ফি হার',
          headerTitle: 'ফি কনফিগারেশন ও হার',
          tabBarIcon: ({ color, size }) => (
            <SlidersHorizontal color={color} size={size - 2} />
          ),
        }}
      />
      <Tabs.Screen
        name="collect"
        options={{
          title: 'ফি আদায়',
          headerTitle: 'মাসিক ফি গ্রহণ',
          href: canCollect ? '/(tabs)/collect' : null,
          tabBarIcon: ({ color, size }) => <Wallet color={color} size={size - 2} />,
        }}
      />
      <Tabs.Screen
        name="reports"
        options={{
          title: 'রিপোর্ট',
          headerTitle: 'আর্থিক প্রতিবেদন',
          tabBarIcon: ({ color, size }) => (
            <BarChart3 color={color} size={size - 2} />
          ),
        }}
      />
      <Tabs.Screen
        name="settings"
        options={{
          title: 'সেটিংস',
          headerTitle: 'প্রতিষ্ঠান ও সেটিংস',
          href: canManageSettings ? '/(tabs)/settings' : null,
          tabBarIcon: ({ color, size }) => (
            <Settings color={color} size={size - 2} />
          ),
        }}
      />
    </Tabs>
  );
}
