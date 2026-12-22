import { forwardRef, type InputHTMLAttributes } from 'react';
import { bdtToPaisa, formatBDT, normalizeNumericInput } from '../../utils/currency';
import { AppInput } from './AppInput';

export interface CurrencyInputProps
  extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'inputMode'> {
  label: string;
  value: string;
  error?: string;
  helperText?: string;
}

export const CurrencyInput = forwardRef<HTMLInputElement, CurrencyInputProps>(
  function CurrencyInput({ label, value, error, helperText, ...rest }, ref) {
    const normalized = normalizeNumericInput(value ?? '');
    const numericVal = normalized ? Number(normalized) : NaN;
    const livePreview =
      Number.isFinite(numericVal) && numericVal >= 0
        ? `নির্ধারিত পরিমাণ: ${formatBDT(bdtToPaisa(numericVal))}`
        : helperText;

    return (
      <AppInput
        ref={ref}
        label={label}
        type="text"
        inputMode="decimal"
        value={value}
        error={error}
        helperText={livePreview}
        leftAdornment={
          <span className="text-base font-bold text-[#0B5D3B] select-none">৳</span>
        }
        className="font-semibold tabular-nums-bn"
        {...rest}
      />
    );
  }
);
