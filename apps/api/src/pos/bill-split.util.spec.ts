import { describe, expect, it } from 'vitest';
import {
  allocateMinorUnits,
  splitBillByWeights,
  splitBillEvenly,
} from './bill-split.util.js';

describe('bill-split minor-unit allocation', () => {
  it('splits ₹100.00 three ways with zero paisa drift', () => {
    const shares = allocateMinorUnits(10_000, [1, 1, 1]);
    expect(shares).toEqual([3334, 3333, 3333]);
    expect(shares.reduce((a, b) => a + b, 0)).toBe(10_000);
  });

  it('guarantees subtotal, tax, discount, and total reconcile exactly', () => {
    const split = splitBillEvenly({
      subtotalPaise: 50_001,
      taxPaise: 2_501,
      discountPaise: 1_000,
      sharesCount: 3,
    });
    expect(split.reduce((a, s) => a + s.subtotalPaise, 0)).toBe(50_001);
    expect(split.reduce((a, s) => a + s.taxPaise, 0)).toBe(2_501);
    expect(split.reduce((a, s) => a + s.discountPaise, 0)).toBe(1_000);
    expect(split.reduce((a, s) => a + s.totalPaise, 0)).toBe(
      50_001 + 2_501 - 1_000,
    );
  });

  it('supports proportional weights across seats/guests', () => {
    const split = splitBillByWeights({
      subtotalPaise: 10_000,
      taxPaise: 500,
      discountPaise: 0,
      weights: [2, 1, 1],
      labels: ['Table A', 'Table B', 'Table C'],
    });
    expect(split[0].totalPaise).toBe(5250);
    expect(split[1].totalPaise).toBe(2625);
    expect(split[2].totalPaise).toBe(2625);
  });
});
