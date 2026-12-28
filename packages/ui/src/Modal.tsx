'use client';

import React, { Suspense, useEffect, useId, useRef } from 'react';
import { usePathname } from 'next/navigation';
import { X } from 'lucide-react';
import { IconButton } from './IconButton';

export type ModalSize = 'sm' | 'md' | 'lg' | 'xl';

const SIZE_CLASSES: Record<ModalSize, string> = {
  sm: 'sm:max-w-sm',
  md: 'sm:max-w-md',
  lg: 'sm:max-w-lg',
  xl: 'sm:max-w-xl',
};

export interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  size?: ModalSize;
  closeOnBackdrop?: boolean;
  hideCloseButton?: boolean;
  blockClose?: boolean;
  dialogClassName?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
}

function isOutsideRect(e: PointerEvent, el: HTMLElement): boolean {
  const rect = el.getBoundingClientRect();
  return (
    e.clientX < rect.left ||
    e.clientX > rect.right ||
    e.clientY < rect.top ||
    e.clientY > rect.bottom
  );
}

function ModalRouteCloseWatcher({
  dialogRef,
  onCloseRef,
}: {
  dialogRef: React.RefObject<HTMLDialogElement | null>;
  onCloseRef: React.RefObject<() => void>;
}) {
  const pathname = usePathname();
  const prevPathnameRef = useRef(pathname);

  useEffect(() => {
    if (prevPathnameRef.current !== pathname) {
      prevPathnameRef.current = pathname;
      if (dialogRef.current?.open) {
        dialogRef.current.close();
      } else {
        onCloseRef.current();
      }
    }
  }, [pathname, dialogRef, onCloseRef]);

  return null;
}

export function Modal({
  open,
  onClose,
  title,
  description,
  size = 'md',
  closeOnBackdrop = true,
  hideCloseButton = false,
  blockClose = false,
  dialogClassName = '',
  children,
  footer,
}: ModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descriptionId = useId();
  const onCloseRef = useRef(onClose);
  const suppressCloseRef = useRef(false);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const syncModalState = () => {
      if (open) {
        // Reset stale `open` attribute left by bfcache/Activity if not in top layer.
        if (dialog.open && !dialog.matches(':modal')) {
          suppressCloseRef.current = true;
          dialog.close();
        }
        if (!dialog.open) {
          try {
            dialog.showModal();
          } catch {
            // Ignore if dialog is disconnected or inside a hidden subtree.
          }
        }
      } else if (dialog.open) {
        suppressCloseRef.current = true;
        dialog.close();
      }
    };

    syncModalState();

    const handlePageShow = (event: PageTransitionEvent) => {
      if (event.persisted) {
        syncModalState();
      }
    };

    const handlePopState = () => {
      if (!open) return;
      if (dialog.open) {
        dialog.close();
      } else {
        onCloseRef.current();
      }
    };

    window.addEventListener('pageshow', handlePageShow);
    window.addEventListener('popstate', handlePopState);

    return () => {
      window.removeEventListener('pageshow', handlePageShow);
      window.removeEventListener('popstate', handlePopState);
      // Do not call dialog.close() here: unmounting the dialog already removes
      // it from the top layer, and closing it queues an async `close` event
      // that would call onClose during StrictMode remounts and immediately
      // dismiss a freshly opened (conditionally mounted) modal.
    };
  }, [open]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || !blockClose) return;
    const handleCancel = (event: Event) => event.preventDefault();
    dialog.addEventListener('cancel', handleCancel);
    return () => dialog.removeEventListener('cancel', handleCancel);
  }, [blockClose]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleClose = () => {
      if (suppressCloseRef.current) {
        suppressCloseRef.current = false;
        return;
      }
      onCloseRef.current();
    };

    dialog.addEventListener('close', handleClose);
    return () => {
      dialog.removeEventListener('close', handleClose);
    };
  }, []);

  // Fallback light-dismiss for browsers without <dialog closedby="any">
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || !closeOnBackdrop) return;
    if (typeof HTMLDialogElement !== 'undefined' && 'closedBy' in HTMLDialogElement.prototype) {
      return;
    }

    let pressedOutside = false;
    const handlePointerDown = (e: PointerEvent) => {
      pressedOutside = isOutsideRect(e, dialog);
    };
    const handlePointerUp = (e: PointerEvent) => {
      if (pressedOutside && isOutsideRect(e, dialog) && dialog.open) {
        dialog.close();
      }
      pressedOutside = false;
    };

    dialog.addEventListener('pointerdown', handlePointerDown);
    dialog.addEventListener('pointerup', handlePointerUp);
    return () => {
      dialog.removeEventListener('pointerdown', handlePointerDown);
      dialog.removeEventListener('pointerup', handlePointerUp);
    };
  }, [closeOnBackdrop]);

  const closedByProps = {
    closedby: closeOnBackdrop ? 'any' : 'closerequest',
  } as Record<string, unknown>;

  return (
    <>
      {open && (
        <Suspense fallback={null}>
          <ModalRouteCloseWatcher dialogRef={dialogRef} onCloseRef={onCloseRef} />
        </Suspense>
      )}
      <dialog
      ref={dialogRef}
      data-nx-modal=""
      aria-labelledby={titleId}
      aria-describedby={description ? descriptionId : undefined}
      className={`m-0 mt-auto sm:m-auto w-full max-w-[100dvw] ${SIZE_CLASSES[size]} min-w-0 max-h-[calc(100dvh-max(0.75rem,env(safe-area-inset-top)))] sm:max-h-[88dvh] rounded-t-2xl sm:rounded-2xl border-t sm:border border-zinc-800 bg-surface-1 p-0 text-zinc-100 shadow-2xl open:flex open:flex-col overflow-hidden ${dialogClassName}`.trim()}
      {...closedByProps}
    >
      <div className="shrink-0 min-w-0 flex items-start justify-between gap-4 border-b border-zinc-800/80 px-5 py-3.5 sm:px-6 sm:py-4">
        <div className="space-y-1 min-w-0">
          <h1
            id={titleId}
            className="text-base sm:text-lg font-semibold text-zinc-100 leading-snug"
          >
            {title}
          </h1>
          {description && (
            <p
              id={descriptionId}
              className="text-xs sm:text-sm text-zinc-400 text-pretty"
            >
              {description}
            </p>
          )}
        </div>
        {!hideCloseButton && (
          <IconButton
            aria-label="Close dialog"
            onClick={() => dialogRef.current?.close()}
            className="shrink-0 -mr-1.5 -mt-1"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </IconButton>
        )}
      </div>

      <div className="flex-1 min-h-0 min-w-0 overflow-y-auto overflow-x-hidden overscroll-contain px-5 py-4 sm:px-6 sm:py-5">
        {children}
      </div>

      {footer && (
        <div className="shrink-0 min-w-0 flex flex-wrap items-center justify-end gap-2.5 border-t border-zinc-800/80 bg-zinc-950/50 px-5 pt-3.5 pb-[calc(0.875rem+env(safe-area-inset-bottom))] sm:px-6 sm:py-3.5">
          {footer}
        </div>
      )}
    </dialog>
    </>
  );
}
