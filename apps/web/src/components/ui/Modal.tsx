'use client';

import React, { useEffect, useId, useRef } from 'react';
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

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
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
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      aria-describedby={description ? descriptionId : undefined}
      className={`m-0 mt-auto sm:m-auto w-full max-w-none ${SIZE_CLASSES[size]} max-h-[88dvh] rounded-t-2xl sm:rounded-2xl border border-zinc-800 bg-surface-1 p-0 text-zinc-100 shadow-2xl open:flex open:flex-col overflow-hidden ${dialogClassName}`.trim()}
      {...closedByProps}
    >
      <div className="flex items-start justify-between gap-4 border-b border-zinc-800/80 px-5 py-4 sm:px-6">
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

      <div className="flex-1 overflow-y-auto px-5 py-4 sm:px-6 sm:py-5">
        {children}
      </div>

      {footer && (
        <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-zinc-800/80 bg-zinc-950/50 px-5 py-3.5 sm:px-6">
          {footer}
        </div>
      )}
    </dialog>
  );
}
