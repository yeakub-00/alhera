import { AlertCircle, CheckCircle2, Clock, MinusCircle } from 'lucide-react';
import type { SemanticTone } from '../../types';
import { cn } from '../../utils/cn';

export interface StatusTextProps {
  tone: SemanticTone;
  label: string;
  className?: string;
}

const TONE_MAP: Record<SemanticTone, { color: string; Icon: typeof CheckCircle2 }> = {
  success: { color: 'text-[#0B5D3B]', Icon: CheckCircle2 },
  warning: { color: 'text-[#92400E]', Icon: Clock },
  danger: { color: 'text-[#B91C1C]', Icon: AlertCircle },
  neutral: { color: 'text-[#666E69]', Icon: MinusCircle },
};

/**
 * Semantic status indicator pairing icon + color + Bengali text (never color-only, never pill capsule).
 */
export function StatusText({ tone, label, className }: StatusTextProps) {
  const { color, Icon } = TONE_MAP[tone];
  return (
    <span className={cn('inline-flex items-center gap-1 text-xs font-medium', color, className)}>
      <Icon className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
}
