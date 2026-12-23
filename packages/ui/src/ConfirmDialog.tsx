'use client';

import React, {
  Suspense,
  createContext,
  useCallback,
  useContext,
  useRef,
  useState,
} from 'react';
import { Button } from './Button';
import { Modal } from './Modal';

export interface ConfirmOptions {
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: 'danger' | 'primary';
}

type ConfirmFn = (options: ConfirmOptions) => Promise<boolean>;

const ConfirmContext = createContext<ConfirmFn | undefined>(undefined);

export function ConfirmProvider({ children }: { children: React.ReactNode }) {
  const [request, setRequest] = useState<ConfirmOptions | null>(null);
  const resolverRef = useRef<((value: boolean) => void) | null>(null);

  const resolveAndClose = useCallback((result: boolean) => {
    const resolver = resolverRef.current;
    resolverRef.current = null;
    setRequest(null);
    if (resolver) resolver(result);
  }, []);

  const confirm = useCallback<ConfirmFn>((options) => {
    if (resolverRef.current) {
      resolverRef.current(false);
      resolverRef.current = null;
    }
    return new Promise<boolean>((resolve) => {
      resolverRef.current = resolve;
      setRequest(options);
    });
  }, []);

  const isDanger = request?.variant === 'danger';

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}

      {/* Modal reads usePathname; Suspense lets static prerender stream it in. */}
      <Suspense fallback={null}>
        <Modal
          open={Boolean(request)}
        onClose={() => resolveAndClose(false)}
        title={request?.title || ''}
        size="sm"
        footer={
          <>
            <Button
              variant="secondary"
              size="md"
              autoFocus={isDanger}
              onClick={() => resolveAndClose(false)}
            >
              {request?.cancelLabel || 'Cancel'}
            </Button>
            <Button
              variant={isDanger ? 'danger' : 'primary'}
              size="md"
              autoFocus={!isDanger}
              onClick={() => resolveAndClose(true)}
            >
              {request?.confirmLabel || 'Confirm'}
            </Button>
          </>
        }
      >
        <p className="text-sm text-zinc-300 leading-relaxed">
          {request?.description}
        </p>
        </Modal>
      </Suspense>
    </ConfirmContext.Provider>
  );
}

export function useConfirm(): ConfirmFn {
  const ctx = useContext(ConfirmContext);
  if (!ctx) {
    throw new Error('useConfirm must be used within a ConfirmProvider');
  }
  return ctx;
}
