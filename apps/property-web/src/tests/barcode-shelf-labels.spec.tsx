import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { Business, Product } from '@nexestate/types';
import {
  BarcodeLabelModal,
  buildBarcodeSvgSpec,
  CODE128_PATTERNS,
  encodeCode128BBits,
  encodeEan13Bits,
  generateInternalBarcode,
  isInternalEan13,
  isValidEan13,
} from '@nexestate/pos-ui';

describe('Slice 2G Barcode & Shelf-Label Printing (POS-P2)', () => {
  it('validates Code 128 symbol widths and encodes EAN-13 + Code 128B cleanly', () => {
    // Every Code 128 symbol (0..105) must sum to 11 modules; STOP (106) sums to 13
    for (let i = 0; i < 106; i += 1) {
      const sum = CODE128_PATTERNS[i]
        .split('')
        .reduce((acc, ch) => acc + Number(ch), 0);
      expect(sum).toBe(11);
    }
    const stopSum = CODE128_PATTERNS[106]
      .split('')
      .reduce((acc, ch) => acc + Number(ch), 0);
    expect(stopSum).toBe(13);

    // Valid GS1 EAN-13 (13 digits with valid check digit): 95 modules + 2*10 quiet zones = 115
    expect(isValidEan13('8901058852424')).toBe(true);
    expect(isValidEan13('8901058852429')).toBe(false);
    expect(encodeEan13Bits('8901058852424')).toHaveLength(95);

    // Known-good vectors cross-verified by decoding with ZXing's EAN13 /
    // Code128 readers (independent implementation): these bit strings
    // must decode back to the source values in any conforming scanner.
    expect(encodeEan13Bits('5901234123457')).toBe(
      '10100010110100111011001100100110111101001110101010110011011011001000010101110010011101000100101',
    );
    expect(encodeCode128BBits('HELLO')).toBe(
      '110100100001100010100010001101000100011011101000110111010001110110110001010001100011101011',
    );

    const eanSpec = buildBarcodeSvgSpec('8901058852424');
    expect(eanSpec.symbology).toBe('EAN13');
    expect(eanSpec.totalModules).toBe(115);
    expect(eanSpec.bars.length).toBeGreaterThan(20);

    // Non-EAN SKU falls back cleanly to Code 128B
    const skuBits = encodeCode128BBits('NES-ATTA-5KG');
    expect(skuBits.startsWith('11010010000')).toBe(true); // Start B
    expect(skuBits.endsWith('1100011101011')).toBe(true); // STOP
    const skuSpec = buildBarcodeSvgSpec('NES-ATTA-5KG');
    expect(skuSpec.symbology).toBe('CODE128');
    expect(skuSpec.value).toBe('NES-ATTA-5KG');
  });

  it('renders BarcodeLabelModal with inline SVG barcodes, MRP, and generated internal EAN-13 for missing barcodes', () => {
    const business: Business = {
      id: 'biz-1',
      organizationId: 'org-1',
      name: 'Annapurna Supermart',
      businessType: 'retail_fmcg',
      status: 'active',
      assignedSpaces: [],
    };
    const products: Product[] = [
      {
        id: 'prod-1',
        businessId: 'biz-1',
        name: 'Tata Salt 1kg',
        sku: 'TATA-SALT-1KG',
        barcode: '8901058852424',
        category: 'Staples',
        costPricePaise: 2200,
        mrpPaise: 3000,
        sellingPricePaise: 2800,
        gstRateBps: 0,
        taxInclusive: true,
        packSize: '1 kg',
        currentStock: 25,
        lowStockThreshold: 5,
        unit: 'pack',
        isActive: true,
      },
      {
        id: 'prod-2',
        businessId: 'biz-1',
        name: 'Fresh Besan 500g',
        sku: 'BESAN-500G',
        category: 'Flour',
        costPricePaise: 4500,
        sellingPricePaise: 6000,
        gstRateBps: 0,
        taxInclusive: true,
        currentStock: 10,
        lowStockThreshold: 2,
        unit: 'pack',
        isActive: true,
      },
    ];

    const html = renderToStaticMarkup(
      <BarcodeLabelModal
        open
        business={business}
        products={products}
        onClose={vi.fn()}
      />,
    );

    expect(html).toContain('Annapurna Supermart');
    expect(html).toContain('Tata Salt 1kg');
    expect(html).toContain('Barcode 8901058852424 (EAN13)');
    expect(html).toContain('MRP ₹30.00');
    expect(html).toContain('₹28.00');
    const internalCode = generateInternalBarcode('prod-2');
    expect(isValidEan13(internalCode)).toBe(true);
    expect(isInternalEan13(internalCode)).toBe(true);
    expect(html).toContain(`Barcode ${internalCode} (EAN13)`);
    expect(html).not.toContain('BESAN-500G (CODE128)');
    expect(html).toContain('Print 2 Labels');
  });
});
