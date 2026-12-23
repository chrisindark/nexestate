'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  ArrowRight,
  Bed,
  BedDouble,
  Briefcase,
  Building2,
  FileText,
  Landmark,
  Package,
  Receipt,
  Search,
  ShoppingBag,
  Users,
  Wrench,
} from 'lucide-react';
import { fetchUniversalSearch } from '@nexestate/api-client';
import type { SearchResultCategory, SearchResultItem } from '@nexestate/types';
import { Badge, Modal } from '@nexestate/ui';

export interface CommandPaletteQuickLink {
  id: string;
  label: string;
  description?: string;
  href: string;
  keywords?: string;
}

export interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  quickLinks?: CommandPaletteQuickLink[];
}

const CATEGORY_LABELS: Record<SearchResultCategory, string> = {
  property: 'Property',
  building: 'Building',
  space: 'Space',
  tenant: 'Tenant',
  lease: 'Lease',
  business: 'Business',
  product: 'Product',
  order: 'Order',
  lodge_guest: 'Lodge Guest',
  lodge_reservation: 'Reservation',
  dorm_resident: 'Resident',
  maintenance_ticket: 'Ticket',
};

function categoryIcon(category: SearchResultCategory) {
  switch (category) {
    case 'property':
    case 'building':
    case 'space':
      return Building2;
    case 'tenant':
    case 'dorm_resident':
      return Users;
    case 'lease':
      return FileText;
    case 'business':
      return Briefcase;
    case 'product':
      return Package;
    case 'order':
      return Receipt;
    case 'lodge_guest':
    case 'lodge_reservation':
      return BedDouble;
    case 'maintenance_ticket':
      return Wrench;
    default:
      return ShoppingBag;
  }
}

export function getCategoryLabel(category: SearchResultCategory): string {
  return CATEGORY_LABELS[category] ?? category;
}

export function CommandPalette({
  open,
  onClose,
  quickLinks = [],
}: CommandPaletteProps) {
  const router = useRouter();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SearchResultItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const reqSeqRef = useRef(0);

  useEffect(() => {
    if (!open) {
      setQuery('');
      setResults([]);
      setError(null);
      setActiveIndex(0);
      return;
    }
    const timer = window.setTimeout(() => {
      inputRef.current?.focus();
    }, 20);
    return () => window.clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      reqSeqRef.current += 1;
      setResults([]);
      setLoading(false);
      setError(null);
      return;
    }

    const seq = ++reqSeqRef.current;
    setLoading(true);
    setError(null);
    // Clear the previous query's entity hits immediately so stale results
    // cannot be clicked or read while the new debounce/search is pending.
    setResults([]);
    const timer = window.setTimeout(async () => {
      try {
        const res = await fetchUniversalSearch(trimmed, 5);
        if (seq !== reqSeqRef.current) return;
        setResults(res.results);
      } catch (err) {
        if (seq !== reqSeqRef.current) return;
        setResults([]);
        setError(err instanceof Error ? err.message : 'Search failed.');
      } finally {
        if (seq === reqSeqRef.current) {
          setLoading(false);
        }
      }
    }, 200);

    return () => window.clearTimeout(timer);
  }, [open, query]);

  const filteredLinks = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return quickLinks;
    return quickLinks.filter(
      (link) =>
        link.label.toLowerCase().includes(q) ||
        (link.description ?? '').toLowerCase().includes(q) ||
        (link.keywords ?? '').toLowerCase().includes(q),
    );
  }, [quickLinks, query]);

  const items = useMemo(() => {
    const navItems = filteredLinks.map((link) => ({
      key: `nav:${link.id}`,
      kind: 'nav' as const,
      title: link.label,
      subtitle: link.description ?? null,
      badge: 'Navigate',
      href: link.href,
      category: null as SearchResultCategory | null,
    }));
    const entityItems = results.map((r) => ({
      key: `${r.category}:${r.id}`,
      kind: 'entity' as const,
      title: r.title,
      subtitle: r.subtitle,
      badge: getCategoryLabel(r.category),
      href: r.href,
      category: r.category,
    }));
    return [...entityItems, ...navItems];
  }, [filteredLinks, results]);

  useEffect(() => {
    setActiveIndex(0);
  }, [items.length, query]);

  const activeIdx =
    items.length === 0 ? -1 : Math.min(Math.max(activeIndex, 0), items.length - 1);
  const activeOptionId =
    activeIdx >= 0 ? `command-palette-option-${activeIdx}` : undefined;

  const navigateTo = (href: string) => {
    onClose();
    router.push(href);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (items.length > 0) {
        setActiveIndex((activeIdx + 1) % items.length);
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (items.length > 0) {
        setActiveIndex((activeIdx - 1 + items.length) % items.length);
      }
    } else if (e.key === 'Enter' && activeIdx >= 0 && items[activeIdx]) {
      e.preventDefault();
      navigateTo(items[activeIdx].href);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Search & Jump"
      description="Find properties, spaces, tenants, leases, products, bills, guests, residents, or maintenance tickets."
      size="lg"
    >
      <div className="space-y-3">
        <div className="relative">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-zinc-400"
            aria-hidden="true"
          />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Type at least 2 characters to search across your workspace..."
            aria-label="Universal workspace search"
            role="combobox"
            aria-expanded={open && items.length > 0}
            aria-controls="command-palette-results"
            aria-autocomplete="list"
            aria-activedescendant={activeOptionId}
            className="w-full rounded-xl border border-zinc-700 bg-zinc-950 pl-10 pr-16 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
          />
          <kbd className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 rounded border border-zinc-700 bg-zinc-900 px-1.5 py-0.5 text-[10px] font-mono text-zinc-400">
            ESC
          </kbd>
        </div>

        {error && (
          <p role="alert" className="text-xs text-rose-300 px-1">
            {error}
          </p>
        )}

        <div
          id="command-palette-results"
          role="listbox"
          className="max-h-80 overflow-y-auto divide-y divide-zinc-800/60 rounded-xl border border-zinc-800 bg-zinc-950/60"
        >
          {loading && query.trim().length >= 2 && (
            <div className="px-4 py-3 text-xs text-zinc-400">Searching...</div>
          )}

          {!loading && items.length === 0 && (
            <div className="px-4 py-8 text-center text-xs text-zinc-500">
              {query.trim().length < 2
                ? 'Start typing to search records, or pick a quick destination.'
                : `No matching records found for "${query.trim()}".`}
            </div>
          )}

          {items.map((item, idx) => {
            const Icon = item.category
              ? categoryIcon(item.category)
              : item.href.includes('finance')
                ? Landmark
                : item.href.includes('dorm')
                  ? Bed
                  : ArrowRight;
            const selected = idx === activeIdx;
            return (
              <button
                key={item.key}
                id={`command-palette-option-${idx}`}
                type="button"
                role="option"
                tabIndex={-1}
                aria-selected={selected}
                onMouseEnter={() => setActiveIndex(idx)}
                onClick={() => navigateTo(item.href)}
                className={`w-full flex items-center justify-between gap-3 px-3.5 py-2.5 text-left transition-colors ${
                  selected
                    ? 'bg-emerald-500/15 text-zinc-100'
                    : 'text-zinc-200 hover:bg-zinc-900'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <Icon
                    className={`h-4 w-4 shrink-0 ${
                      selected ? 'text-emerald-400' : 'text-zinc-400'
                    }`}
                    aria-hidden="true"
                  />
                  <div className="min-w-0">
                    <div className="text-sm font-medium truncate">
                      {item.title}
                    </div>
                    {item.subtitle && (
                      <div className="text-xs text-zinc-400 truncate">
                        {item.subtitle}
                      </div>
                    )}
                  </div>
                </div>
                <Badge variant={item.kind === 'entity' ? 'accent' : 'neutral'}>
                  {item.badge}
                </Badge>
              </button>
            );
          })}
        </div>

        <div className="flex items-center justify-between text-[11px] text-zinc-500 px-1">
          <span>Use ↑/↓ to navigate, Enter to jump</span>
          <span>⌘K / Ctrl+K</span>
        </div>
      </div>
    </Modal>
  );
}
