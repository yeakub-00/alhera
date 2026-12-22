export const colors = {
  primary: '#0B5D3B',
  primaryDark: '#08472D',
  primaryDeep: '#063823',
  primarySoft: '#ECFDF5',
  primaryTint: '#ECFDF5',
  background: '#F8FAF9',
  surface: '#FFFFFF',
  surfaceSubtle: '#F2F6F4',
  border: '#E2E9E5',
  borderSubtle: '#EDF2EF',
  borderStrong: '#CBD7D1',
  textPrimary: '#0F1F18',
  textSecondary: '#44594F',
  textMuted: '#687C72',
  white: '#FFFFFF',
  success: '#0E7A4A',
  warning: '#B45309',
  danger: '#B91C1C',
  dangerSurface: '#FEF2F2',
} as const;

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  base: 16,
  lg: 20,
  xl: 24,
  xxl: 32,
} as const;

export const radii = {
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
} as const;

export const radius = radii;

/**
 * Kalpurush Unicode Bengali font family mapped across all weights for Android mobile,
 * paired with slightly larger fontSize tokens (+1–2px) for optimal optical clarity.
 */
export const fonts = {
  regular: 'Kalpurush',
  medium: 'Kalpurush',
  semiBold: 'Kalpurush',
  bold: 'Kalpurush',
} as const;

export const fontSizes = {
  xs: 13,
  sm: 14,
  base: 16,
  md: 17,
  lg: 19,
  xl: 22,
  display: 30,
} as const;

export const theme = {
  colors,
  spacing,
  radii,
  radius,
  fonts,
  fontSizes,
} as const;
