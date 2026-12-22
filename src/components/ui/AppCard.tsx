import type { HTMLAttributes, ReactNode } from 'react';
import { cn } from '../../utils/cn';

export type AppCardVariant = 'default' | 'subtle' | 'primaryGradient';

export interface AppCardProps extends HTMLAttributes<HTMLDivElement> {
  variant?: AppCardVariant;
  padded?: boolean;
  children: ReactNode;
}

const VARIANT_CLASSES: Record<AppCardVariant, string> = {
  default: 'bg-white border border-[#E3E6E4]',
  subtle: 'bg-[#F1F2F1] border border-[#E3E6E4]',
  primaryGradient:
    'bg-[#0B5D3B] text-white border border-[#08472D]',
};

export function AppCard({
  variant = 'default',
  padded = true,
  className,
  children,
  ...rest
}: AppCardProps) {
  return (
    <div
      className={cn(
        'rounded-2xl transition-colors duration-150',
        VARIANT_CLASSES[variant],
        padded && 'p-5',
        className
      )}
      {...rest}
    >
      {children}
    </div>
  );
}
