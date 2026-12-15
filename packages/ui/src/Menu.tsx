'use client';

import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { createPortal } from 'react-dom';
import { X, type LucideIcon } from 'lucide-react';
import { IconButton } from './IconButton';

const SHEET_QUERY = '(max-width: 1023px) and (orientation: portrait)';

function isPortraitSheet(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia(SHEET_QUERY).matches
  );
}

export interface MenuProps {
  open: boolean;
  onClose: () => void;
  title: string;
  triggerRef: React.RefObject<HTMLElement | null>;
  id?: string;
  align?: 'start' | 'end';
  width?: number;
  className?: string;
  children: React.ReactNode;
}

/**
 * One menu surface for the whole app: an anchored popover on larger screens and
 * a full-screen sheet in portrait. Rendered in a portal so sticky/backdrop-blur
 * ancestors cannot clip it or become its containing block.
 */
export function Menu({
  open,
  onClose,
  title,
  triggerRef,
  id,
  align = 'end',
  width = 240,
  className = '',
  children,
}: MenuProps) {
  const generatedId = useId();
  const menuId = id ?? generatedId;
  const panelRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<{
    top?: number;
    bottom?: number;
    left: number;
    width: number;
    maxHeight?: number;
  } | null>(null);
  const closeRef = useRef(onClose);
  const pathname = usePathname();
  const prevPathnameRef = useRef(pathname);

  useEffect(() => {
    closeRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (prevPathnameRef.current !== pathname) {
      prevPathnameRef.current = pathname;
      if (open) {
        closeRef.current();
      }
    }
  }, [pathname, open]);

  const dismiss = useCallback(() => {
    closeRef.current();
    triggerRef.current?.focus();
  }, [triggerRef]);

  useEffect(() => {
    if (!open) return;

    const updatePosition = () => {
      const trigger = triggerRef.current;
      if (!trigger) return;
      const rect = trigger.getBoundingClientRect();
      const panelWidth = Math.min(width, window.innerWidth - 16);
      const left =
        align === 'end'
          ? Math.min(Math.max(rect.right - panelWidth, 8), window.innerWidth - panelWidth - 8)
          : Math.min(Math.max(rect.left, 8), window.innerWidth - panelWidth - 8);
      const spaceBelow = window.innerHeight - rect.bottom - 16;
      const spaceAbove = rect.top - 16;
      if (spaceBelow < 220 && spaceAbove > spaceBelow) {
        setPosition({
          bottom: window.innerHeight - rect.top + 8,
          left,
          width: panelWidth,
          maxHeight: Math.max(140, spaceAbove),
        });
      } else {
        setPosition({
          top: rect.bottom + 8,
          left,
          width: panelWidth,
          maxHeight: Math.max(140, spaceBelow),
        });
      }
    };

    updatePosition();
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [open, align, width, triggerRef]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        dismiss();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [open, dismiss]);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (isPortraitSheet()) return;
      const panel = panelRef.current;
      const target = event.target as Node;
      if (panel?.contains(target) || triggerRef.current?.contains(target)) return;
      closeRef.current();
    };
    document.addEventListener('pointerdown', handlePointerDown);
    return () => document.removeEventListener('pointerdown', handlePointerDown);
  }, [open, triggerRef]);

  useEffect(() => {
    if (!open) return;
    const previouslyFocused = document.activeElement as HTMLElement | null;
    if (isPortraitSheet()) {
      document.body.style.overflow = 'hidden';
      panelRef.current?.focus({ preventScroll: true });
    }
    return () => {
      document.body.style.overflow = '';
      previouslyFocused?.focus?.({ preventScroll: true });
    };
  }, [open]);

  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <>
      <div className="nx-menu-backdrop hidden" aria-hidden="true" onClick={onClose} />
      <div
        ref={panelRef}
        id={menuId}
        role="dialog"
        aria-label={title}
        aria-modal={isPortraitSheet() || undefined}
        tabIndex={-1}
        className={`nx-menu-panel fixed z-[70] max-h-[calc(100dvh-4rem)] overflow-y-auto overscroll-contain rounded-2xl border border-zinc-800 bg-surface-1 p-1.5 shadow-2xl outline-none ${className}`}
        style={
          position
            ? {
                top: position.top,
                bottom: position.bottom,
                left: position.left,
                width: position.width,
                maxHeight: position.maxHeight,
              }
            : undefined
        }
      >
        <div className="nx-menu-sheet-header hidden items-center justify-between gap-3 border-b border-zinc-800 px-4 py-3">
          <span className="min-w-0 truncate text-sm font-semibold text-zinc-100">{title}</span>
          <IconButton aria-label="Close menu" onClick={onClose} className="-mr-2 shrink-0">
            <X className="h-4 w-4" aria-hidden="true" />
          </IconButton>
        </div>
        <div className="nx-menu-content" role="menu" aria-label={title}>
          {children}
        </div>
      </div>
    </>,
    document.body,
  );
}

interface MenuItemCommonProps {
  icon?: LucideIcon;
  label: React.ReactNode;
  description?: string;
  active?: boolean;
  danger?: boolean;
  onClick?: () => void;
  className?: string;
}

function menuItemClasses({
  active = false,
  danger = false,
  className = '',
}: Pick<MenuItemCommonProps, 'active' | 'danger' | 'className'>): string {
  const tone = danger
    ? 'text-rose-300 bg-rose-500/10 hover:bg-rose-500/15'
    : active
      ? 'text-emerald-300 bg-emerald-500/10 hover:bg-emerald-500/15'
      : 'text-zinc-200 bg-transparent hover:bg-zinc-900 hover:text-white';
  return `nx-menu-item flex w-full items-center gap-3 rounded-xl px-3 py-2.5 min-h-11 text-left text-sm font-medium transition-colors cursor-pointer ${tone} ${className}`.trim();
}

export interface MenuLinkProps extends MenuItemCommonProps {
  href: string;
}

export function MenuLink({ icon: Icon, label, description, href, onClick, ...rest }: MenuLinkProps) {
  return (
    <Link href={href} role="menuitem" onClick={onClick} className={menuItemClasses(rest)}>
      {Icon && <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />}
      <span className="min-w-0">
        <span className="block truncate">{label}</span>
        {description && <span className="block truncate text-[11px] font-normal text-zinc-400">{description}</span>}
      </span>
    </Link>
  );
}

export interface MenuActionProps extends MenuItemCommonProps {
  disabled?: boolean;
}

export function MenuAction({
  icon: Icon,
  label,
  description,
  disabled = false,
  onClick,
  ...rest
}: MenuActionProps) {
  return (
    <button
      type="button"
      role="menuitem"
      disabled={disabled}
      onClick={onClick}
      className={`${menuItemClasses(rest)} disabled:cursor-not-allowed disabled:opacity-50 text-left`}
    >
      {Icon && <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />}
      <span className="min-w-0">
        <span className="block truncate">{label}</span>
        {description && <span className="block truncate text-[11px] font-normal text-zinc-400">{description}</span>}
      </span>
    </button>
  );
}

export function MenuSectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <p className="nx-menu-label px-3 pb-1.5 pt-2 text-[11px] font-semibold uppercase tracking-wide text-zinc-500">
      {children}
    </p>
  );
}

export function MenuDivider() {
  return <div className="my-1.5 border-t border-zinc-800/80" />;
}
