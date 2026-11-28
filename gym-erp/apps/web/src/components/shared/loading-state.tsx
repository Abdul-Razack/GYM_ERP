import React from 'react';
import { cn } from '@/lib/utils';

export interface LoadingStateProps {
  label?: string;
  variant?: 'card' | 'inline';
  className?: string;
}

export function LoadingState({
  label = 'Loading...',
  variant = 'card',
  className,
}: LoadingStateProps) {
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center gap-3 text-slate-600',
        variant === 'card'
          ? 'min-h-40 rounded-xl border border-slate-200 bg-white p-8 shadow-xs'
          : 'min-h-24 p-4',
        className,
      )}
    >
      <progress aria-label={label} className="loading-spinner" />
      <p className="text-sm font-medium">{label}</p>
    </div>
  );
}

