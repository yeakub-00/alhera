import { forwardRef, useId, type InputHTMLAttributes, type ReactNode } from 'react';
import { cn } from '../../utils/cn';

export interface AppInputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  helperText?: string;
  error?: string;
  leftAdornment?: ReactNode;
  rightAdornment?: ReactNode;
}

export const AppInput = forwardRef<HTMLInputElement, AppInputProps>(function AppInput(
  {
    label,
    helperText,
    error,
    leftAdornment,
    rightAdornment,
    className,
    id,
    ...rest
  },
  ref
) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const errorId = `${inputId}-error`;
  const helperId = `${inputId}-helper`;

  return (
    <div className="w-full space-y-1.5">
      {label && (
        <label
          htmlFor={inputId}
          className="block text-sm font-medium text-[#161D19]"
        >
          {label}
        </label>
      )}
      <div
        className={cn(
          'flex items-center min-h-[46px] rounded-[10px] bg-white border px-3.5 transition-[border-color,box-shadow] duration-150',
          error
            ? 'border-[#B91C1C] focus-within:ring-2 focus-within:ring-[#B91C1C]/20'
            : 'border-[#CFD4D1] focus-within:border-[#0B5D3B] focus-within:ring-2 focus-within:ring-[#0B5D3B]/15'
        )}
      >
        {leftAdornment && (
          <span className="mr-2.5 text-[#666E69] shrink-0">{leftAdornment}</span>
        )}
        <input
          ref={ref}
          id={inputId}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? errorId : helperText ? helperId : undefined}
          className={cn(
            'w-full bg-transparent py-2 text-[15px] text-[#161D19] placeholder:text-[#767F79] focus:outline-none',
            className
          )}
          {...rest}
        />
        {rightAdornment && (
          <span className="ml-2.5 text-[#666E69] shrink-0">{rightAdornment}</span>
        )}
      </div>
      {error ? (
        <p id={errorId} role="alert" className="text-xs font-medium text-[#B91C1C]">
          {error}
        </p>
      ) : helperText ? (
        <p id={helperId} className="text-xs text-[#666E69]">
          {helperText}
        </p>
      ) : null}
    </div>
  );
});
