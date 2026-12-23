import { describe, expect, it } from 'vitest';
import { computeDenominationTotalPaise } from './denomination.util.js';

describe('computeDenominationTotalPaise', () => {
  it('computes exact INR denomination total in integer paise', () => {
    const res = computeDenominationTotalPaise({
      '500': 3,
      '200': 2,
      '50': 1,
      '10': 4,
      '1': 5,
    });
    // 1500 + 400 + 50 + 40 + 5 = ₹1995.00
    expect(res.totalPaise).toBe(199_500);
    expect(res.counts).toEqual({
      '500': 3,
      '200': 2,
      '50': 1,
      '10': 4,
      '1': 5,
    });
  });

  it('ignores negative, fractional, and zero entries', () => {
    expect(
      computeDenominationTotalPaise({ '500': -1, '100': 1.5, '20': 0 }),
    ).toEqual({ counts: {}, totalPaise: 0 });
  });
});
