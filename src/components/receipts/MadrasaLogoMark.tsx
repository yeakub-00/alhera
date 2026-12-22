import { cn } from '../../utils/cn';

export const MADRASA_LOGO_PATH = '/assets/al-hera-logo.png';

export interface MadrasaLogoMarkProps {
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}

const SIZE_CLASSES = {
  xs: 'h-9 w-9 p-0.5 rounded-lg',
  sm: 'h-11 w-11 p-0.5 rounded-xl',
  md: 'h-13 w-13 p-1 rounded-xl',
  lg: 'h-16 w-16 p-1 rounded-2xl',
  xl: 'h-20 w-20 p-1.5 rounded-2xl',
} as const;

export function MadrasaLogoMark({ size = 'md', className }: MadrasaLogoMarkProps) {
  return (
    <span
      className={cn(
        'inline-flex items-center justify-center shrink-0 bg-white border border-[#E2E9E5] shadow-xs overflow-hidden',
        SIZE_CLASSES[size],
        className
      )}
    >
      <img
        src={MADRASA_LOGO_PATH}
        alt="আল-হেরা দাখিল মাদ্রাসা লোগো"
        className="h-full w-full object-contain select-none"
        decoding="async"
      />
    </span>
  );
}
