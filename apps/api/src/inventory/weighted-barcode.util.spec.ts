import { describe, expect, it } from 'vitest';
import { parseWeightedBarcode } from './weighted-barcode.util.js';

function appendCheckDigit(body: string): string {
  let sum = 0;
  for (let i = 0; i < body.length; i++) {
    const digit = Number(body[i]);
    const weight = (body.length - i) % 2 === 1 ? 3 : 1;
    sum += digit * weight;
  }
  return `${body}${(10 - (sum % 10)) % 10}`;
}

describe('parseWeightedBarcode', () => {
  it('parses a valid weight-embedded EAN-13 barcode', () => {
    const code = appendCheckDigit('210012300750'); // item 00123, 750g
    const res = parseWeightedBarcode(code, {
      enabled: true,
      prefix: '21',
      mode: 'weight_grams',
      itemCodeDigits: 5,
      valueDigits: 5,
    });
    expect(res).toEqual({
      itemCode: '00123',
      mode: 'weight_grams',
      rawValue: 750,
      weightGrams: 750,
      weightKg: 0.75,
    });
  });

  it('parses a valid price-embedded barcode and rejects invalid check digit', () => {
    const valid = appendCheckDigit('220045614950'); // ₹149.50 (14950 paise)
    expect(
      parseWeightedBarcode(valid, {
        enabled: true,
        prefix: '22',
        mode: 'price_paise',
        itemCodeDigits: 5,
        valueDigits: 5,
      })?.overridePricePaise,
    ).toBe(14_950);

    const bad = `${valid.slice(0, -1)}${(Number(valid.at(-1)) + 1) % 10}`;
    expect(
      parseWeightedBarcode(bad, {
        enabled: true,
        prefix: '22',
        mode: 'price_paise',
        itemCodeDigits: 5,
        valueDigits: 5,
      }),
    ).toBeNull();
  });
});
