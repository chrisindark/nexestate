import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Business, PosCashier, PosCashierSession, PrintableReceipt } from '@/types';
import {
  clearPosCashierSession,
  getPosCashierSession,
  getPosCashierToken,
  setPosCashierSession,
} from '@nexestate/api-client';
import { PosToolbar, PrintableReceiptModal } from '@nexestate/pos-ui';

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, value);
    },
  };
}

function makeFakeJwt(expSecondsFromEpoch: number): string {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString(
    'base64url',
  );
  const payload = Buffer.from(
    JSON.stringify({ sub: 'cashier-1', exp: expSecondsFromEpoch }),
  ).toString('base64url');
  return `${header}.${payload}.sig`;
}

describe('Cashier PIN quick-login UI & token helpers (Slice 2C)', () => {
  const originalWindow = globalThis.window;

  const business: Business = {
    id: 'biz-1',
    organizationId: 'org-1',
    name: 'Indiranagar Kirana',
    businessType: 'retail_fmcg',
    gstin: '29AABCU9603R1ZM',
    stateName: 'Karnataka',
    address: '100 Feet Road, Bengaluru 560038',
    status: 'active',
    assignedSpaces: [],
  };

  const cashier: PosCashier = {
    id: 'cashier-1',
    organizationId: 'org-1',
    businessId: 'biz-1',
    displayName: 'Priya Sharma',
    role: 'cashier',
    isActive: true,
  };

  const manager: PosCashier = {
    id: 'cashier-2',
    organizationId: 'org-1',
    businessId: 'biz-1',
    displayName: 'Rohan Nair',
    role: 'manager',
    isActive: true,
  };

  beforeEach(() => {
    Object.defineProperty(globalThis, 'window', {
      value: { localStorage: createMemoryStorage() },
      configurable: true,
      writable: true,
    });
  });

  afterEach(() => {
    Object.defineProperty(globalThis, 'window', {
      value: originalWindow,
      configurable: true,
      writable: true,
    });
  });

  it('renders PIN Required and Staff & PINs controls when PIN gating is active and unlocked session is missing', () => {
    const html = renderToStaticMarkup(
      <PosToolbar
        businesses={[business]}
        selectedBusinessId="biz-1"
        onSelectBusiness={vi.fn()}
        activeTab="pos"
        onSelectTab={vi.fn()}
        requireCashierPin
        hasConfiguredCashiers
        onOpenCashierPin={vi.fn()}
        onManageCashiers={vi.fn()}
      />,
    );

    expect(html).toContain('PIN Required');
    expect(html).toContain('Staff &amp; PINs');
  });

  it('renders active cashier and manager badges with lock control in PosToolbar', () => {
    const cashierHtml = renderToStaticMarkup(
      <PosToolbar
        businesses={[business]}
        selectedBusinessId="biz-1"
        onSelectBusiness={vi.fn()}
        activeTab="pos"
        onSelectTab={vi.fn()}
        activeCashier={cashier}
        onOpenCashierPin={vi.fn()}
        onLockCashier={vi.fn()}
      />,
    );
    expect(cashierHtml).toContain('Priya Sharma');
    expect(cashierHtml).toContain('Lock cashier session');
    expect(cashierHtml).not.toContain('· Mgr');

    const managerHtml = renderToStaticMarkup(
      <PosToolbar
        businesses={[business]}
        selectedBusinessId="biz-1"
        onSelectBusiness={vi.fn()}
        activeTab="pos"
        onSelectTab={vi.fn()}
        activeCashier={manager}
        onOpenCashierPin={vi.fn()}
        onLockCashier={vi.fn()}
      />,
    );
    expect(managerHtml).toContain('Rohan Nair');
    expect(managerHtml).toContain('· Mgr');
  });

  it('prints attributed cashier name on PrintableReceiptModal tax invoices', () => {
    const receipt: PrintableReceipt = {
      shopName: 'Indiranagar Kirana',
      businessType: 'retail_fmcg',
      spaceIdentifier: 'Shop',
      orderNumber: 'ORD-007',
      invoiceNumber: 'INV-2026-0007',
      isTaxInvoice: true,
      status: 'COMPLETED',
      createdAtFormatted: '15 Dec 2026, 02:15 PM',
      cashierName: 'Priya Sharma',
      sellerGstin: '29AABCU9603R1ZM',
      sellerAddress: '100 Feet Road, Bengaluru 560038',
      placeOfSupply: 'Karnataka',
      subtotalRupees: '100.00',
      taxRupees: '5.00',
      discountRupees: '0.00',
      totalRupees: '105.00',
      paymentMethod: 'CASH',
      cgstRupees: '2.50',
      sgstRupees: '2.50',
      igstRupees: '0.00',
      taxSummary: [],
      amountInWords: 'One Hundred Five Rupees Only',
      items: [],
    };

    const html = renderToStaticMarkup(
      <PrintableReceiptModal receipt={receipt} onClose={vi.fn()} />,
    );

    expect(html).toContain('Cashier: Priya Sharma');
  });

  it('stores, reads, clears, and auto-expires POS cashier sessions in localStorage', () => {
    const validSession: PosCashierSession = {
      token: makeFakeJwt(Math.floor(Date.now() / 1000) + 3600),
      expiresAt: new Date(Date.now() + 3600 * 1000).toISOString(),
      cashier,
    };

    setPosCashierSession('biz-1', validSession);
    expect(getPosCashierSession('biz-1')?.cashier.displayName).toBe('Priya Sharma');
    expect(getPosCashierToken('biz-1')).toBe(validSession.token);

    clearPosCashierSession('biz-1');
    expect(getPosCashierSession('biz-1')).toBeNull();
    expect(getPosCashierToken('biz-1')).toBeNull();

    const expiredSession: PosCashierSession = {
      token: makeFakeJwt(Math.floor(Date.now() / 1000) - 60),
      expiresAt: new Date(Date.now() - 60 * 1000).toISOString(),
      cashier,
    };
    setPosCashierSession('biz-1', expiredSession);
    expect(getPosCashierSession('biz-1')).toBeNull();
    expect(getPosCashierToken('biz-1')).toBeNull();
  });
});
