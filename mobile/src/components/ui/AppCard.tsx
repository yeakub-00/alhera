import type { ReactNode } from 'react';
import { StyleSheet, View, type ViewProps } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { colors, radii, spacing } from '@/theme';

export interface AppCardProps extends ViewProps {
  variant?: 'default' | 'subtle' | 'primaryGradient';
  padded?: boolean;
  children: ReactNode;
}

export function AppCard({
  variant = 'default',
  padded = true,
  style,
  children,
  ...rest
}: AppCardProps) {
  if (variant === 'primaryGradient') {
    return (
      <LinearGradient
        colors={[colors.primary, colors.primaryDark, colors.primaryDeep]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={[styles.card, padded && styles.padded, style]}
      >
        {children}
      </LinearGradient>
    );
  }

  return (
    <View
      style={[
        styles.card,
        variant === 'subtle' ? styles.subtle : styles.default,
        padded && styles.padded,
        style,
      ]}
      {...rest}
    >
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: radii.lg,
    overflow: 'hidden',
  },
  default: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  subtle: {
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.border,
  },
  padded: {
    padding: spacing.base,
  },
});
