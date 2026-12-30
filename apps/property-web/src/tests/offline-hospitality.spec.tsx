import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { SearchablePicker, ToastProvider } from '@nexestate/ui';
import {
  HospitalityOfflineSyncPill,
  isLikelyNetworkError,
  mergeById,
  QuickGuestModal,
  RevealIdModal,
} from '@nexestate/pos-ui';

describe('Hospitality fast flow & offline sync helpers', () => {
  it('merges delta sync records by id without losing untouched items', () => {
    const existing = [
      { id: 'r1', name: '101' },
      { id: 'r2', name: '102' },
    ];
    const delta = [
      { id: 'r2', name: '102-renovated' },
      { id: 'r3', name: '103' },
    ];
    expect(mergeById(existing, delta)).toEqual([
      { id: 'r1', name: '101' },
      { id: 'r2', name: '102-renovated' },
      { id: 'r3', name: '103' },
    ]);
  });

  it('classifies fetch/network failures correctly while ignoring HTTP conflict errors', () => {
    expect(isLikelyNetworkError(new TypeError('Failed to fetch'))).toBe(true);
    expect(isLikelyNetworkError(new Error('Network request failed'))).toBe(true);
    expect(isLikelyNetworkError(new Error('Room is already booked'))).toBe(false);
  });

  it('renders SearchablePicker, QuickGuestModal, RevealIdModal, and SyncPill cleanly', () => {
    const html = renderToStaticMarkup(
      <ToastProvider>
        <SearchablePicker
          options={[{ value: 'r1', label: '101 (deluxe)', sublabel: 'Floor 1' }]}
          value="r1"
          onChange={vi.fn()}
          onCreateNew={vi.fn()}
          createNewLabel="New guest"
        />
        <HospitalityOfflineSyncPill />
        <QuickGuestModal
          open
          onClose={vi.fn()}
          mode="lodge"
          onCreated={vi.fn()}
        />
        <RevealIdModal
          open
          onClose={vi.fn()}
          subjectName="Asha"
          onReveal={vi.fn()}
        />
      </ToastProvider>,
    );
    expect(html).toContain('New guest');
    expect(html).toContain('Synced');
    expect(html).toContain('Quick-add lodge guest');
    expect(html).toContain('AES-256-GCM');
    expect(html).toContain('Reveal ID · Asha');
  });
});
