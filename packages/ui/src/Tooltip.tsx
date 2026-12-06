'use client';

import React, {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';

export interface TooltipProps {
  label: string;
  description?: string;
  placement?: 'top' | 'bottom';
  disabled?: boolean;
  children: React.ReactElement<Record<string, unknown>>;
}

function mergeRefs<T>(
  ...refs: Array<React.Ref<T> | undefined>
): React.RefCallback<T> {
  return (node) => {
    for (const ref of refs) {
      if (!ref) continue;
      if (typeof ref === 'function') {
        ref(node);
      } else {
        (ref as React.MutableRefObject<T | null>).current = node;
      }
    }
  };
}

function supportsPopover(): boolean {
  return (
    typeof HTMLElement !== 'undefined' &&
    Object.hasOwn(HTMLElement.prototype, 'popover')
  );
}

/**
 * Accessible top-layer tooltip for desktop hover/focus and tablet/mobile focus
 * or long-press. Portaled into document.body with popover="manual" so scrollable
 * navbars and sticky headers cannot clip it.
 */
export function Tooltip({
  label,
  description,
  placement = 'bottom',
  disabled = false,
  children,
}: TooltipProps) {
  const tooltipId = useId();
  const [mounted, setMounted] = useState(false);
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number } | null>(null);

  const triggerRef = useRef<HTMLElement | null>(null);
  const tipRef = useRef<HTMLDivElement | null>(null);
  const openTimerRef = useRef<number | null>(null);
  const closeTimerRef = useRef<number | null>(null);
  const touchHoldTimerRef = useRef<number | null>(null);
  const touchAutoHideRef = useRef<number | null>(null);
  const touchStartPosRef = useRef<{ x: number; y: number } | null>(null);
  const longPressTriggeredRef = useRef(false);

  const clearTimers = useCallback(() => {
    if (openTimerRef.current !== null) {
      window.clearTimeout(openTimerRef.current);
      openTimerRef.current = null;
    }
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    if (touchHoldTimerRef.current !== null) {
      window.clearTimeout(touchHoldTimerRef.current);
      touchHoldTimerRef.current = null;
    }
    if (touchAutoHideRef.current !== null) {
      window.clearTimeout(touchAutoHideRef.current);
      touchAutoHideRef.current = null;
    }
  }, []);

  useEffect(() => {
    setMounted(true);
    return () => clearTimers();
  }, [clearTimers]);

  useEffect(() => {
    if (disabled) {
      clearTimers();
      setOpen(false);
    }
  }, [disabled, clearTimers]);

  const scheduleOpen = useCallback(
    (delayMs = 140) => {
      if (disabled) return;
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
        closeTimerRef.current = null;
      }
      if (open) return;
      if (openTimerRef.current !== null) {
        window.clearTimeout(openTimerRef.current);
      }
      openTimerRef.current = window.setTimeout(() => {
        openTimerRef.current = null;
        setOpen(true);
      }, delayMs);
    },
    [disabled, open],
  );

  const scheduleClose = useCallback((delayMs = 110) => {
    if (openTimerRef.current !== null) {
      window.clearTimeout(openTimerRef.current);
      openTimerRef.current = null;
    }
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
    }
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null;
      setOpen(false);
    }, delayMs);
  }, []);

  const hideNow = useCallback(() => {
    clearTimers();
    setOpen(false);
  }, [clearTimers]);

  // Sync top-layer popover state when supported
  useEffect(() => {
    const tip = tipRef.current;
    if (!tip || !supportsPopover()) return;
    const pop = tip as HTMLDivElement & {
      showPopover?: () => void;
      hidePopover?: () => void;
    };
    try {
      if (open && !tip.matches(':popover-open')) {
        pop.showPopover?.();
      } else if (!open && tip.matches(':popover-open')) {
        pop.hidePopover?.();
      }
    } catch {
      // Ignore transient DOM state errors during unmount
    }
  }, [open]);

  const updatePosition = useCallback(() => {
    const trigger = triggerRef.current;
    const tip = tipRef.current;
    if (!trigger || !tip) return;

    const triggerRect = trigger.getBoundingClientRect();
    const tipRect = tip.getBoundingClientRect();
    const margin = 8;
    const gap = 8;

    let top =
      placement === 'top'
        ? triggerRect.top - tipRect.height - gap
        : triggerRect.bottom + gap;

    if (placement === 'top' && top < margin) {
      top = triggerRect.bottom + gap;
    } else if (
      placement === 'bottom' &&
      top + tipRect.height > window.innerHeight - margin
    ) {
      top = Math.max(margin, triggerRect.top - tipRect.height - gap);
    }

    const centeredLeft =
      triggerRect.left + triggerRect.width / 2 - tipRect.width / 2;
    const maxLeft = Math.max(margin, window.innerWidth - tipRect.width - margin);
    const left = Math.min(Math.max(centeredLeft, margin), maxLeft);

    setCoords({ top, left });
  }, [placement]);

  useLayoutEffect(() => {
    if (!open) {
      setCoords(null);
      return;
    }
    updatePosition();
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        hideNow();
      }
    };
    const handleOutsidePointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (
        triggerRef.current?.contains(target) ||
        tipRef.current?.contains(target)
      ) {
        return;
      }
      hideNow();
    };
    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('pointerdown', handleOutsidePointerDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('pointerdown', handleOutsidePointerDown);
    };
  }, [open, hideNow]);

  const childProps = children.props;
  const existingRef = childProps.ref as React.Ref<HTMLElement> | undefined;

  const enhancedChild = React.cloneElement(children, {
    ref: mergeRefs(existingRef, triggerRef),
    'aria-describedby':
      (childProps['aria-describedby'] as string | undefined) ||
      (mounted ? tooltipId : undefined),
    onPointerEnter: (e: React.PointerEvent<HTMLElement>) => {
      (childProps.onPointerEnter as ((ev: React.PointerEvent<HTMLElement>) => void) | undefined)?.(e);
      if (e.pointerType !== 'touch') {
        scheduleOpen(140);
      }
    },
    onPointerLeave: (e: React.PointerEvent<HTMLElement>) => {
      (childProps.onPointerLeave as ((ev: React.PointerEvent<HTMLElement>) => void) | undefined)?.(e);
      if (e.pointerType !== 'touch') {
        scheduleClose(110);
      }
    },
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
      (childProps.onPointerDown as ((ev: React.PointerEvent<HTMLElement>) => void) | undefined)?.(e);
      if (e.pointerType === 'touch' && !disabled) {
        longPressTriggeredRef.current = false;
        touchStartPosRef.current = { x: e.clientX, y: e.clientY };
        if (touchHoldTimerRef.current !== null) {
          window.clearTimeout(touchHoldTimerRef.current);
        }
        touchHoldTimerRef.current = window.setTimeout(() => {
          touchHoldTimerRef.current = null;
          longPressTriggeredRef.current = true;
          setOpen(true);
          if (touchAutoHideRef.current !== null) {
            window.clearTimeout(touchAutoHideRef.current);
          }
          touchAutoHideRef.current = window.setTimeout(() => {
            touchAutoHideRef.current = null;
            setOpen(false);
          }, 2800);
        }, 380);
      }
    },
    onPointerMove: (e: React.PointerEvent<HTMLElement>) => {
      (childProps.onPointerMove as ((ev: React.PointerEvent<HTMLElement>) => void) | undefined)?.(e);
      if (
        e.pointerType === 'touch' &&
        touchStartPosRef.current &&
        touchHoldTimerRef.current !== null
      ) {
        const dx = Math.abs(e.clientX - touchStartPosRef.current.x);
        const dy = Math.abs(e.clientY - touchStartPosRef.current.y);
        if (dx > 8 || dy > 8) {
          window.clearTimeout(touchHoldTimerRef.current);
          touchHoldTimerRef.current = null;
        }
      }
    },
    onPointerUp: (e: React.PointerEvent<HTMLElement>) => {
      (childProps.onPointerUp as ((ev: React.PointerEvent<HTMLElement>) => void) | undefined)?.(e);
      if (touchHoldTimerRef.current !== null) {
        window.clearTimeout(touchHoldTimerRef.current);
        touchHoldTimerRef.current = null;
      }
      touchStartPosRef.current = null;
    },
    onPointerCancel: (e: React.PointerEvent<HTMLElement>) => {
      (childProps.onPointerCancel as ((ev: React.PointerEvent<HTMLElement>) => void) | undefined)?.(e);
      if (touchHoldTimerRef.current !== null) {
        window.clearTimeout(touchHoldTimerRef.current);
        touchHoldTimerRef.current = null;
      }
      touchStartPosRef.current = null;
    },
    onFocus: (e: React.FocusEvent<HTMLElement>) => {
      (childProps.onFocus as ((ev: React.FocusEvent<HTMLElement>) => void) | undefined)?.(e);
      if (!disabled && e.currentTarget.matches(':focus-visible')) {
        scheduleOpen(40);
      }
    },
    onBlur: (e: React.FocusEvent<HTMLElement>) => {
      (childProps.onBlur as ((ev: React.FocusEvent<HTMLElement>) => void) | undefined)?.(e);
      scheduleClose(80);
    },
    onClick: (e: React.MouseEvent<HTMLElement>) => {
      if (longPressTriggeredRef.current) {
        longPressTriggeredRef.current = false;
        e.preventDefault();
        return;
      }
      (childProps.onClick as ((ev: React.MouseEvent<HTMLElement>) => void) | undefined)?.(e);
      hideNow();
    },
  });

  const popoverAttrs = supportsPopover()
    ? ({ popover: 'manual' } as Record<string, unknown>)
    : {};

  return (
    <>
      {enhancedChild}
      {mounted &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={tipRef}
            id={tooltipId}
            role="tooltip"
            {...popoverAttrs}
            onPointerEnter={() => {
              if (closeTimerRef.current !== null) {
                window.clearTimeout(closeTimerRef.current);
                closeTimerRef.current = null;
              }
            }}
            onPointerLeave={() => scheduleClose(110)}
            className={`fixed z-[80] m-0 max-w-[min(18rem,calc(100vw-1rem))] rounded-xl border border-zinc-700/90 bg-zinc-900 px-3 py-2 text-left shadow-xl transition-opacity duration-150 ${
              open ? 'pointer-events-auto' : 'pointer-events-none hidden'
            }`}
            style={
              coords
                ? { top: coords.top, left: coords.left, opacity: 1 }
                : { top: -9999, left: -9999, opacity: 0 }
            }
          >
            <p className="text-xs font-semibold text-zinc-100 leading-snug">
              {label}
            </p>
            {description && (
              <p className="mt-0.5 text-[11px] text-zinc-400 leading-snug">
                {description}
              </p>
            )}
          </div>,
          document.body,
        )}
    </>
  );
}
