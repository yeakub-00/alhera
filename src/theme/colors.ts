export const colors = {
  brand: {
    primary: '#0B5D3B',
    primaryDark: '#08472D',
    primaryDeep: '#053220',
    primarySoft: '#147A50',
    surfaceTint: '#ECFDF5',
    surfaceMuted: '#E6F4EE',
    borderTint: '#B7E2CF',
  },
  neutral: {
    canvas: '#F8FAF9',
    surface: '#FFFFFF',
    surfaceSubtle: '#F2F6F4',
    border: '#E2E9E5',
    borderStrong: '#CBD7D1',
    textPrimary: '#0F1F18',
    textSecondary: '#44594F',
    textMuted: '#687C72',
    white: '#FFFFFF',
  },
  semantic: {
    success: '#0E7A4A',
    successSurface: '#ECFDF5',
    warning: '#B45309',
    warningSurface: '#FFFBEB',
    danger: '#B91C1C',
    dangerSurface: '#FEF2F2',
    info: '#0369A1',
    infoSurface: '#F0F9FF',
  },
  gradients: {
    primaryHero: 'linear-gradient(135deg, #0B5D3B 0%, #08472D 60%, #063823 100%)',
    subtleSurface: 'linear-gradient(180deg, #FFFFFF 0%, #F7FAF8 100%)',
  },
} as const;

export type AppColors = typeof colors;
