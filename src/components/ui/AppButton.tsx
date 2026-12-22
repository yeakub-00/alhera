import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { Loader2 } from 'lucide-react';
import { cn } from '../../utils/cn';

export type AppButtonVariant = 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger';
export type AppButtonSize = 'md' | 'lg';

export interface AppButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: AppButtonVariant;
  size?: AppButtonSize;
  fullWidth?: boolean;
  isLoading?: boolean;
  leftIcon?: ReactNode;
  rightIcon?: ReactNode;
}

const VARIANT_CLASSES: Record<AppButtonVariant, string> = {
  primary:
    'bg-[#0B5D3B] text-white hover:bg-[#08472D] active:scale-[0.98]',
  secondary:
    'bg-[#ECFDF5] text-[#0B5D3B] border border-[#C6E5D5] hover:bg-[#D1FAE5] active:scale-[0.98]',
  outline:
    'bg-white text-[#161D19] border border-[#CFD4D1] hover:bg-[#F1F2F1] active:scale-[0.98]',
  ghost:
    'bg-transparent text-[#0B5D3B] hover:bg-[#F1F2F1] active:scale-[0.98]',
  danger:
    'bg-[#B91C1C] text-white hover:bg-[#991B1B] active:scale-[0.98]',
};

const SIZE_CLASSES: Record<AppButtonSize, string> = {
  md: 'min-h-[44px] px-4 py-2 text-sm rounded-[10px]',
  lg: 'min-h-[48px] px-5 py-2.5 text-[15px] rounded-[10px]',
};

export function AppButton({
  variant = 'primary',
  size = 'md',
  fullWidth = false,
  isLoading = false,
  leftIcon,
  rightIcon,
  disabled,
  className,
  children,
  type = 'button',
  ...rest
}: AppButtonProps) {
  const isDisabled = disabled || isLoading;

  return (
    <button
      type={type}
      disabled={isDisabled}
      className={cn(
        'inline-flex items-center justify-center gap-2 font-medium transition-[background-color,border-color,color,transform] duration-150 cursor-pointer',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0B5D3B] focus-visible:ring-offset-2',
        'disabled:opacity-55 disabled:cursor-not-allowed disabled:active:scale-100',
        VARIANT_CLASSES[variant],
        SIZE_CLASSES[size],
        fullWidth
          ? 'w-full min-w-0 shrink whitespace-normal text-center leading-snug'
          : 'whitespace-nowrap shrink-0',
        className
      )}
      {...rest}
    >
      {isLoading ? (
        <Loader2 className="h-4 w-4 animate-spin shrink-0" aria-hidden="true" />
      ) : (
        leftIcon && <span className="shrink-0">{leftIcon}</span>
      )}
      <span>{children}</span>
      {!isLoading && rightIcon && <span className="shrink-0">{rightIcon}</span>}
    </button>
  );
}
