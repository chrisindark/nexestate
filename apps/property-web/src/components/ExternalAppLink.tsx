'use client';

import React from 'react';
import Link from 'next/link';

export interface ExternalAppLinkProps {
  href: string | null;
  fallbackHref: string;
  className?: string;
  title?: string;
  children: React.ReactNode;
}

/**
 * Links to a sibling app (e.g. POS) in a new tab when its URL is configured,
 * and falls back to an in-app route so the entry point never silently vanishes.
 */
export function ExternalAppLink({
  href,
  fallbackHref,
  className,
  title,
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
      >
        {children}
      </a>
    );
  }
  return (
    <Link href={fallbackHref} className={className} title={title}>
      {children}
    </Link>
  );
}
