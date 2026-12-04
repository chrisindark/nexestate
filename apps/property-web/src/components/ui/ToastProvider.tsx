'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import { IconButton } from './IconButton';

export type ToastVariant = 'success' | 'error' | 'info';

export interface ToastOptions {
  title: string;
  description?: string;
  variant?: ToastVariant;
  durationMs?: number;
}

interface ToastRecord extends Required<Pick<ToastOptions, 'title' | 'variant' | 'durationMs'>> {
  id: string;
  description?: string;
}

interface ToastContextValue {
  showToast: (options: ToastOptions) => string;
  success: (title: string, description?: string) => string;
  error: (title: string, description?: string) => string;
  info: (title: string, description?: string) => string;
  dismiss: (id: string) => void;
}

const ToastContext = createContext<ToastContextValue | undefined>(undefined);

const VARIANT_STYLES: Record<
  ToastVariant,
  { border: string; iconClass: string; Icon: typeof CheckCircle2 }
> = {
  success: {
    border: 'border-emerald-500/30',
    iconClass: 'text-emerald-400',
    Icon: CheckCircle2,
  },
  error: {
    border: 'border-rose-500/35',
    iconClass: 'text-rose-400',
    Icon: AlertCircle,
  },
  info: {
    border: 'border-zinc-700',
    iconClass: 'text-zinc-300',
    Icon: Info,
  },
};

function ToastItem({
  toast,
  onDismiss,
}: {
  toast: ToastRecord;
  onDismiss: (id: string) => void;
}) {
  const [paused, setPaused] = useState(false);
  const { border, iconClass, Icon } = VARIANT_STYLES[toast.variant];

  useEffect(() => {
    if (paused || toast.durationMs <= 0) return;
    const timer = window.setTimeout(() => {
      onDismiss(toast.id);
    }, toast.durationMs);
    return () => window.clearTimeout(timer);
  }, [paused, toast.durationMs, toast.id, onDismiss]);

  return (
    <div
      className={`pointer-events-auto w-full rounded-xl border bg-surface-1/95 backdrop-blur-md p-3.5 shadow-xl flex items-start gap-3 ${border}`}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      <Icon className={`w-4 h-4 mt-0.5 shrink-0 ${iconClass}`} aria-hidden="true" />
      <div className="flex-1 min-w-0 space-y-0.5">
        <p className="text-sm font-medium text-zinc-100 leading-snug">
          {toast.title}
        </p>
        {toast.description && (
          <p className="text-xs text-zinc-400 leading-relaxed">
            {toast.description}
          </p>
        )}
      </div>
      <IconButton
        aria-label="Dismiss notification"
        onClick={() => onDismiss(toast.id)}
        className="-mr-1 -mt-1 shrink-0"
      >
        <X className="w-4 h-4" aria-hidden="true" />
      </IconButton>
    </div>
  );
}

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastRecord[]>([]);
  const regionRef = useRef<HTMLDivElement>(null);
  const counterRef = useRef(0);

  const dismiss = useCallback((id: string) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const showToast = useCallback((options: ToastOptions): string => {
    const id = `toast-${++counterRef.current}`;
    const record: ToastRecord = {
      id,
      title: options.title,
      description: options.description,
      variant: options.variant ?? 'info',
      durationMs: options.durationMs ?? (options.variant === 'error' ? 6000 : 4500),
    };
    setToasts((prev) => [...prev.slice(-3), record]);
    return id;
  }, []);

  const success = useCallback(
    (title: string, description?: string) =>
      showToast({ title, description, variant: 'success' }),
    [showToast],
  );

  const error = useCallback(
    (title: string, description?: string) =>
      showToast({ title, description, variant: 'error' }),
    [showToast],
  );

  const info = useCallback(
    (title: string, description?: string) =>
      showToast({ title, description, variant: 'info' }),
    [showToast],
  );

  // Use native Popover Top-Layer when available so toasts stack cleanly without light-dismiss
  useEffect(() => {
    const el = regionRef.current;
    if (!el) return;
    if (typeof HTMLElement === 'undefined' || !Object.hasOwn(HTMLElement.prototype, 'popover')) {
      return;
    }

    const popoverEl = el as HTMLDivElement & {
      showPopover?: () => void;
      hidePopover?: () => void;
    };

    try {
      if (toasts.length > 0 && !el.matches(':popover-open')) {
        popoverEl.showPopover?.();
      } else if (toasts.length === 0 && el.matches(':popover-open')) {
        popoverEl.hidePopover?.();
      }
    } catch {
      // Ignore transient DOM state errors during unmount
    }
  }, [toasts.length]);

  const latestPolite = toasts.filter((t) => t.variant !== 'error').at(-1);
  const latestError = toasts.filter((t) => t.variant === 'error').at(-1);

  const value = useMemo(
    () => ({ showToast, success, error, info, dismiss }),
    [showToast, success, error, info, dismiss],
  );

  return (
    <ToastContext.Provider value={value}>
      {children}

      {/* Centralized live regions for screen reader announcements */}
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {latestPolite
          ? `${latestPolite.title}${latestPolite.description ? `. ${latestPolite.description}` : ''}`
          : ''}
      </div>
      <div className="sr-only" role="alert" aria-live="assertive" aria-atomic="true">
        {latestError
          ? `${latestError.title}${latestError.description ? `. ${latestError.description}` : ''}`
          : ''}
      </div>

      <div
        ref={regionRef}
        role="region"
        aria-label="Notifications"
        {...({ popover: 'manual' } as Record<string, unknown>)}
        className={`pointer-events-none fixed inset-auto bottom-20 right-4 left-4 sm:left-auto z-50 m-0 flex-col gap-2.5 border-0 bg-transparent p-0 w-auto sm:w-full sm:max-w-sm lg:bottom-4 ${
          toasts.length > 0 ? 'flex' : 'hidden'
        }`}
      >
        {toasts.map((toast) => (
          <ToastItem key={toast.id} toast={toast} onDismiss={dismiss} />
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error('useToast must be used within a ToastProvider');
  }
  return ctx;
}
