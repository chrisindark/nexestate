'use client';

import React from 'react';
import Link from 'next/link';

export interface ExternalAppLinkProps {
  href: string | null;
  fallbackHref: string;
  className?: string;
  title?: string;
  ariaLabel?: string;
  onClick?: () => void;
  children: React.ReactNode;
}

/**
 * Links to a sibling app (e.g. POS or PMS) in a new tab when its URL is
 * configured, and falls back to an in-app route so the entry point never
 * silently vanishes.
 */
export function ExternalAppLink({
  href,
  fallbackHref,
  className,
  title,
  ariaLabel,
  onClick,
  children,
}: ExternalAppLinkProps) {
  if (href) {
    return (
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className={className}
        title={title}
        aria-label={ariaLabel}
        onClick={onClick}
      >
        {children}
      </a>
    );
  }
  return (
    <Link
      href={fallbackHref}
      className={className}
      title={title}
      aria-label={ariaLabel}
      onClick={onClick}
    >
      {children}
    </Link>
  );
}
