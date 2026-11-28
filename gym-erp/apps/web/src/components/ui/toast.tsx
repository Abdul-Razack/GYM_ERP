'use client';

import React, { createContext, useCallback, useContext, useEffect, useId, useRef, useState } from 'react';
import { CheckCircle2, Info, X, AlertCircle } from 'lucide-react';
import { cn } from '@/lib/utils';

export type ToastVariant = 'success' | 'error' | 'info';

export interface ToastInput {
  variant?: ToastVariant;
  title: string;
  description?: string;
  durationMs?: number;
  action?: { label: string; onClick: () => void };
}

interface ToastItem extends Required<Pick<ToastInput, 'variant' | 'title'>> {
  id: string;
  description?: string;
  durationMs: number;
  action?: { label: string; onClick: () => void };
}

interface ToastContextValue {
  showToast: (toast: ToastInput) => void;
  dismissToast: (id: string) => void;
}

const ToastContext = createContext<ToastContextValue | undefined>(undefined);

const VARIANT_CLASSES: Record<ToastVariant, string> = {
  success: 'border-emerald-200 bg-emerald-50 text-emerald-950',
  error: 'border-rose-200 bg-rose-50 text-rose-950',
  info: 'border-slate-200 bg-white text-slate-900',
};

function ToastIcon({ variant }: { variant: ToastVariant }) {
  if (variant === 'success') {
    return <CheckCircle2 aria-hidden="true" className="h-4 w-4 shrink-0 text-emerald-700" />;
  }
  if (variant === 'error') {
    return <AlertCircle aria-hidden="true" className="h-4 w-4 shrink-0 text-rose-700" />;
  }
  return <Info aria-hidden="true" className="h-4 w-4 shrink-0 text-teal-700" />;
}

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [announcement, setAnnouncement] = useState('');
  const popoverRef = useRef<HTMLDivElement>(null);
  const timersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const regionId = useId();

  const clearTimer = useCallback((id: string) => {
    const existing = timersRef.current.get(id);
    if (existing) {
      clearTimeout(existing);
      timersRef.current.delete(id);
    }
  }, []);

  const dismissToast = useCallback(
    (id: string) => {
      clearTimer(id);
      setToasts((prev) => prev.filter((item) => item.id !== id));
    },
    [clearTimer],
  );

  const scheduleDismiss = useCallback(
    (item: ToastItem) => {
      if (item.durationMs <= 0) return;
      clearTimer(item.id);
      const timer = setTimeout(() => {
        dismissToast(item.id);
      }, item.durationMs);
      timersRef.current.set(item.id, timer);
    },
    [clearTimer, dismissToast],
  );

  useEffect(() => {
    const el = popoverRef.current;
    if (!el) return;

    const supportsPopover = typeof HTMLElement !== 'undefined' && Object.hasOwn(HTMLElement.prototype, 'popover');
    if (toasts.length > 0) {
      if (supportsPopover && 'showPopover' in el) {
        try {
          if (!el.matches(':popover-open')) {
            el.showPopover();
          }
        } catch {
          el.classList.add(':popover-open');
        }
      } else {
        el.classList.add(':popover-open');
      }
    } else {
      if (supportsPopover && 'hidePopover' in el) {
        try {
          if (el.matches(':popover-open')) {
            el.hidePopover();
          }
        } catch {
          el.classList.remove(':popover-open');
        }
      } else {
        el.classList.remove(':popover-open');
      }
    }
  }, [toasts.length]);

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      for (const timer of timers.values()) {
        clearTimeout(timer);
      }
      timers.clear();
    };
  }, []);

  const showToast = useCallback(
    (input: ToastInput) => {
      const item: ToastItem = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        variant: input.variant ?? 'info',
        title: input.title,
        description: input.description,
        durationMs: input.durationMs ?? 5000,
        action: input.action,
      };

      const spoken = input.description ? `${input.title}. ${input.description}` : input.title;
      if (typeof document !== 'undefined' && 'ariaNotify' in document) {
        try {
          (document as Document & { ariaNotify?: (msg: string) => void }).ariaNotify?.(spoken);
        } catch {
          setAnnouncement(spoken);
        }
      } else {
        setAnnouncement(spoken);
      }

      // Delay showing briefly if a modal dialog is closing on the same tick so top-layer order stays clear.
      const openModal = typeof document !== 'undefined' ? document.querySelector('dialog[open]') : null;
      const mountToast = () => {
        setToasts((prev) => [...prev.slice(-3), item]);
        scheduleDismiss(item);
      };

      if (openModal) {
        setTimeout(mountToast, 80);
      } else {
        mountToast();
      }
    },
    [scheduleDismiss],
  );

  return (
    <ToastContext.Provider value={{ showToast, dismissToast }}>
      {children}

      <p className="visually-hidden">Notification announcements</p>
      <div aria-live="polite" className="visually-hidden">
        {announcement}
      </div>

      <div
        ref={popoverRef}
        id={regionId}
        popover="manual"
        role="region"
        aria-label="Notifications"
        className="toast-popover space-y-2"
      >
        {toasts.map((item) => (
          <div
            key={item.id}
            onMouseEnter={() => clearTimer(item.id)}
            onMouseLeave={() => scheduleDismiss(item)}
            onFocusCapture={() => clearTimer(item.id)}
            onBlurCapture={() => scheduleDismiss(item)}
            className={cn(
              'flex w-80 max-w-full items-start gap-2.5 rounded-xl border p-3.5 shadow-lg',
              VARIANT_CLASSES[item.variant],
            )}
          >
            <span className="mt-0.5">
              <ToastIcon variant={item.variant} />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold leading-snug">{item.title}</p>
              {item.description ? (
                <p className="mt-0.5 text-xs leading-relaxed opacity-90">{item.description}</p>
              ) : null}
              {item.action ? (
                <button
                  type="button"
                  onClick={() => { item.action!.onClick(); dismissToast(item.id); }}
                  className="mt-1.5 rounded px-2 py-1 text-xs font-semibold ring-1 ring-current/30 hover:bg-black/5"
                >
                  {item.action.label}
                </button>
              ) : null}
            </div>
            <button
              type="button"
              aria-label="Close notification"
              onClick={() => dismissToast(item.id)}
              className="rounded p-1 text-current opacity-70 hover:bg-black/5 hover:opacity-100"
            >
              <X aria-hidden="true" className="h-4 w-4" />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error('useToast must be used within ToastProvider.');
  }
  return ctx;
}

