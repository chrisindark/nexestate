import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { Business, PrintableReceipt } from '@/types';
import {
  PosToolbar,
  PrintableReceiptModal,
} from '@nexestate/pos-ui';
import {
  canViewBusinessesNav,
  hasBusinessManageAccess,
} from '@/lib/workspace-access';

describe('@nexestate/pos-ui extraction & standalone zero-property businesses', () => {
  it('renders PosToolbar with standalone GSTIN badge and parameterized checkout href', () => {
    const businesses: Business[] = [
      {
        id: 'biz-1',
        organizationId: 'org-1',
        name: 'Indiranagar Kirana',
        businessType: 'retail_fmcg',
        gstin: '29AABCU9603R1ZM',
        stateName: 'Karnataka',
        address: '100 Feet Road, Bengaluru 560038',
        status: 'active',
        assignedSpaces: [],
      },
    ];

    const html = renderToStaticMarkup(
      <PosToolbar
        businesses={businesses}
        selectedBusinessId="biz-1"
        onSelectBusiness={vi.fn()}
        activeTab="pos"
        onSelectTab={vi.fn()}
        productCount={12}
        checkoutHref="/checkout?businessId=biz-1"
        onEditShop={vi.fn()}
      />,
    );

    expect(html).toContain('GSTIN 29AABCU9603R1ZM');
    expect(html).toContain('/checkout?businessId=biz-1');
    expect(html).toContain('Shop &amp; GST');
  });

  it('renders PrintableReceiptModal for standalone zero-property businesses cleanly', () => {
    const receipt: PrintableReceipt = {
      shopName: 'Indiranagar Kirana',
      businessType: 'retail_fmcg',
      spaceIdentifier: 'Shop',
      orderNumber: 'ORD-001',
      invoiceNumber: 'INV-2026-0001',
      isTaxInvoice: true,
      status: 'COMPLETED',
      createdAtFormatted: '15 Dec 2026, 12:30 PM',
      sellerGstin: '29AABCU9603R1ZM',
      sellerAddress: '100 Feet Road, Bengaluru 560038',
      placeOfSupply: 'Karnataka',
      subtotalRupees: '100.00',
      taxRupees: '5.00',
      discountRupees: '0.00',
      totalRupees: '105.00',
      paymentMethod: 'UPI',
      cgstRupees: '2.50',
      sgstRupees: '2.50',
      igstRupees: '0.00',
      taxSummary: [],
      amountInWords: 'One Hundred Five Rupees Only',
      items: [
        {
          productName: 'Basmati Rice 1kg',
          quantity: 1,
          unitPriceRupees: '105.00',
          totalRupees: '105.00',
          gstRateBps: 500,
          taxInclusive: true,
        },
      ],
    };

    const html = renderToStaticMarkup(
      <PrintableReceiptModal receipt={receipt} onClose={vi.fn()} />,
    );

    expect(html).toContain('Indiranagar Kirana');
    expect(html).toContain('29AABCU9603R1ZM');
    expect(html).toContain('100 Feet Road, Bengaluru 560038');
    expect(html).not.toContain('Supplier GSTIN, state and registered address are required');
  });

  it('grants hasBusinessManageAccess to pos-only owners and pos:manage managers', () => {
    expect(
      hasBusinessManageAccess({
        role: 'owner',
        enabledModules: ['pos'],
      } as never),
    ).toBe(true);

    expect(
      hasBusinessManageAccess(
        {
          role: 'staff',
          enabledModules: ['pos'],
          scopes: [
            {
              scopeType: 'business',
              scopeId: 'biz-1',
              module: 'pos',
              accessLevel: 'manage',
            },
          ],
        } as never,
        'biz-1',
      ),
    ).toBe(true);

    expect(
      hasBusinessManageAccess(
        {
          role: 'staff',
          enabledModules: ['pos'],
          scopes: [
            {
              scopeType: 'organization',
              scopeId: null,
              module: 'pos',
              accessLevel: 'operate',
            },
          ],
        } as never,
        'biz-1',
      ),
    ).toBe(false);

    // Finance is read-only for the business registry: visibility without
    // manage rights (mirrors API BUSINESS_MANAGE_MODULES).
    const financeManager = {
      role: 'staff',
      enabledModules: ['finance'],
      scopes: [
        {
          scopeType: 'organization',
          scopeId: null,
          module: 'finance',
          accessLevel: 'manage',
        },
      ],
    } as never;
    expect(canViewBusinessesNav(financeManager)).toBe(true);
    expect(hasBusinessManageAccess(financeManager)).toBe(false);
    expect(hasBusinessManageAccess(financeManager, 'biz-1')).toBe(false);
  });
});
