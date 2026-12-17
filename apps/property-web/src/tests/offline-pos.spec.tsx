import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { Business } from '@nexestate/types';
import {
  buildProvisionalOfflineReceipt,
  findCorruptOfflineMutationReason,
  isNetworkSyncError,
  normalizeOfflineTerminalPrefix,
  PosToolbar,
  rewriteCheckoutPayloadWithIdMap,
  type OfflineMutation,
} from '@nexestate/pos-ui';

describe('Slice 2F IndexedDB offline POS helpers and UI', () => {
  it('classifies network errors separately from 4xx domain conflicts', () => {
    expect(isNetworkSyncError(new TypeError('Failed to fetch'))).toBe(true);
    expect(isNetworkSyncError({ status: 503, message: 'Unavailable' })).toBe(true);
    expect(isNetworkSyncError({ status: 409, message: 'Insufficient stock' })).toBe(false);
    expect(isNetworkSyncError(new Error('Cashier PIN expired'))).toBe(false);
    // A statused error stays a domain rejection even offline (jsdom has no
    // navigator.onLine=false, so this asserts status precedence directly),
    // and a bare TypeError from malformed local data is NOT a network error.
    expect(
      isNetworkSyncError(
        Object.assign(new Error('Conflict'), { status: 409 }),
      ),
    ).toBe(false);
    expect(
      isNetworkSyncError(new TypeError("Cannot read properties of undefined (reading 'find')")),
    ).toBe(false);
  });

  it('flags damaged queued records for quarantine instead of wedging the flush', () => {
    const baseCheckout = {
      id: 'mq-1',
      kind: 'checkout' as const,
      businessId: 'biz-1',
      clientIdempotencyKey: 'pos-off-1',
      offlineCreatedAt: '2026-12-16T10:00:00.000Z',
      terminalPrefix: 'OFF1',
      provisionalRef: 'OFF-OFF1-0001',
      totalPaise: 1000,
      paymentLabel: 'CASH',
      status: 'pending' as const,
      attempts: 0,
      createdAt: '2026-12-16T10:00:00.000Z',
      printableReceiptPreview: {} as never,
      payload: {
        paymentMethod: 'CASH' as const,
        items: [{ productId: 'prod-1', quantity: 1 }],
      },
    };
    expect(findCorruptOfflineMutationReason(baseCheckout as OfflineMutation)).toBeNull();

    const missingItems = {
      ...baseCheckout,
      payload: { paymentMethod: 'CASH' as const },
    };
    expect(findCorruptOfflineMutationReason(missingItems as never)).toContain(
      'no items',
    );

    const badQty = {
      ...baseCheckout,
      payload: {
        paymentMethod: 'CASH' as const,
        items: [{ productId: 'prod-1', quantity: 0 }],
      },
    };
    expect(findCorruptOfflineMutationReason(badQty as never)).toContain(
      'invalid item quantity',
    );

    const badCreate = {
      id: 'mq-2',
      kind: 'create_product' as const,
      businessId: 'biz-1',
      localProductId: 'offprod-1',
      payload: { name: 'No SKU item' },
      createdAt: '2026-12-16T10:00:00.000Z',
      status: 'pending' as const,
      attempts: 0,
    };
    expect(findCorruptOfflineMutationReason(badCreate as never)).toContain(
      'no SKU',
    );
  });

  it('rewrites offline temp productIds cleanly while preserving server SKUs', () => {
    const original = {
      paymentMethod: 'CASH' as const,
      items: [
        { itemType: 'inventory' as const, productId: 'offprod-123', quantity: 2 },
        { itemType: 'inventory' as const, productId: 'prod-real-99', quantity: 1 },
        {
          itemType: 'custom_otc' as const,
          customName: 'Loose Sugar',
          unitPricePaise: 4500,
          quantity: 1,
        },
      ],
    };

    const rewritten = rewriteCheckoutPayloadWithIdMap(original, {
      'offprod-123': 'prod-server-456',
    });
    expect(rewritten.changed).toBe(true);
    expect(rewritten.payload.items[0].productId).toBe('prod-server-456');
    expect(rewritten.payload.items[1].productId).toBe('prod-real-99');
    expect(rewritten.payload.items[2].customName).toBe('Loose Sugar');

    expect(normalizeOfflineTerminalPrefix('tab-01!!')).toBe('TAB-01');
  });

  it('builds a complete provisional offline receipt preview', () => {
    const business: Business = {
      id: 'biz-1',
      organizationId: 'org-1',
      name: 'Nandi Stores',
      businessType: 'retail_fmcg',
      gstin: '29AABCU9603R1ZM',
      stateName: 'Karnataka',
      status: 'active',
      assignedSpaces: [],
    };
    const receipt = buildProvisionalOfflineReceipt({
      business,
      provisionalRef: 'OFF-TAB01-0001',
      terminalPrefix: 'TAB01',
      offlineCreatedAt: '2026-12-16T12:00:00.000Z',
      cashierName: 'Meera',
      lineItems: [
        {
          productName: 'Edited Reference Tea 250g',
          itemType: 'inventory',
          gstRateBps: 500,
          taxInclusive: true,
          quantity: 2,
          unitPricePaise: 12000,
          totalPaise: 24000,
        },
      ],
      subtotalPaise: 24000,
      discountPaise: 0,
      taxPaise: 0,
      roundOffPaise: 0,
      totalPaise: 24000,
      paidPaise: 24000,
      amountDuePaise: 0,
      paymentMethod: 'CASH',
      cashTenderedPaise: 30000,
      changeReturnedPaise: 6000,
    });

    expect(receipt.invoiceNumber).toBe('OFF-TAB01-0001');
    expect(receipt.documentTitle).toBe('Provisional Offline Bill');
    expect(receipt.isTaxInvoice).toBe(false);
    expect(receipt.totalRupees).toBe('240.00');
    expect(receipt.changeReturnedRupees).toBe('60.00');
    expect(receipt.items[0].productName).toBe('Edited Reference Tea 250g');
  });

  it('renders offline sync indicators accurately in PosToolbar', () => {
    const businesses: Business[] = [
      {
        id: 'biz-1',
        organizationId: 'org-1',
        name: 'Nandi Stores',
        businessType: 'retail_fmcg',
        status: 'active',
        assignedSpaces: [],
      },
    ];

    const offlinePendingHtml = renderToStaticMarkup(
      <PosToolbar
        businesses={businesses}
        selectedBusinessId="biz-1"
        onSelectBusiness={vi.fn()}
        activeTab="pos"
        onSelectTab={vi.fn()}
        isOnline={false}
        offlinePendingCount={3}
        offlineConflictCount={0}
        onOpenOfflineSync={vi.fn()}
      />,
    );
    expect(offlinePendingHtml).toContain('Sync (3)');

    const conflictHtml = renderToStaticMarkup(
      <PosToolbar
        businesses={businesses}
        selectedBusinessId="biz-1"
        onSelectBusiness={vi.fn()}
        activeTab="pos"
        onSelectTab={vi.fn()}
        isOnline={true}
        offlinePendingCount={1}
        offlineConflictCount={2}
        onOpenOfflineSync={vi.fn()}
      />,
    );
    expect(conflictHtml).toContain('2 Conflicts');
  });
});
