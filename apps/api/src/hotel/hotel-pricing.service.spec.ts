import { describe, expect, it } from 'vitest';
import {
  computeHotelNightTax,
  HotelPricingService,
  resolveHotelTaxRateBps,
  type HotelCancellationTier,
  type HotelPricingRequest,
  type HotelRateRuleSnapshot,
  type HotelRoomTypePricing,
  type HotelTaxSettings,
} from './hotel-pricing.service.js';

const service = new HotelPricingService();

const slabSettings: HotelTaxSettings = { gstMode: 'slab' };

function makeRequest(
  overrides: Partial<HotelPricingRequest> & {
    roomType?: Partial<HotelRoomTypePricing>;
    stay?: Partial<HotelPricingRequest['stay']>;
  } = {},
): HotelPricingRequest {
  const { roomType, stay, ...rest } = overrides;
  return {
    settings: slabSettings,
    ...rest,
    roomType: {
      baseRatePaise: 100_000,
      baseOccupancy: 2,
      ...roomType,
    },
    stay: {
      checkInDate: '2026-12-01',
      checkOutDate: '2026-12-02',
      adults: 2,
      children: 0,
      extraBeds: 0,
      ...stay,
    },
  };
}

function rule(
  overrides: Partial<HotelRateRuleSnapshot> & {
    ruleKind: HotelRateRuleSnapshot['ruleKind'];
  },
): HotelRateRuleSnapshot {
  return {
    id: overrides.id ?? `${overrides.ruleKind}-rule`,
    ...overrides,
  };
}

describe('HotelPricingService – India GST boundaries and modes', () => {
  it('applies 5% GST at ₹7,499 and ₹7,500, and 18% only above ₹7,500', () => {
    const below = service.calculateNightlyRate({
      ...makeRequest({
        roomType: { baseRatePaise: 749_900 },
        stay: { checkInDate: '2026-12-01', checkOutDate: '2026-12-02' },
      }),
      stayDate: '2026-12-01',
    });
    expect(below.taxRateBps).toBe(500);
    expect(below.taxablePaise).toBe(749_900);
    expect(below.taxPaise).toBe(37_495);
    expect(below.cgstPaise).toBe(18_748);
    expect(below.sgstPaise).toBe(18_747);
    expect(below.igstPaise).toBe(0);
    expect(below.totalPaise).toBe(787_395);

    const atBoundary = service.calculateNightlyRate({
      ...makeRequest({
        roomType: { baseRatePaise: 750_000 },
        stay: { checkInDate: '2026-12-01', checkOutDate: '2026-12-02' },
      }),
      stayDate: '2026-12-01',
    });
    expect(atBoundary.taxRateBps).toBe(500);
    expect(atBoundary.taxablePaise).toBe(750_000);
    expect(atBoundary.taxPaise).toBe(37_500);
    expect(atBoundary.cgstPaise).toBe(18_750);
    expect(atBoundary.sgstPaise).toBe(18_750);
    expect(atBoundary.totalPaise).toBe(787_500);

    const above = service.calculateNightlyRate({
      ...makeRequest({
        roomType: { baseRatePaise: 750_100 },
        stay: { checkInDate: '2026-12-01', checkOutDate: '2026-12-02' },
      }),
      stayDate: '2026-12-01',
    });
    expect(above.taxRateBps).toBe(1800);
    expect(above.taxablePaise).toBe(750_100);
    expect(above.taxPaise).toBe(135_018);
    expect(above.cgstPaise).toBe(67_509);
    expect(above.sgstPaise).toBe(67_509);
    expect(above.totalPaise).toBe(885_118);
  });

  it('respects a custom threshold and configured slab rates', () => {
    const settings: HotelTaxSettings = {
      gstMode: 'slab',
      gstSlabThresholdPaise: 500_000,
      gstRateLowBps: 1200,
      gstRateHighBps: 2800,
    };
    expect(resolveHotelTaxRateBps(500_000, settings, {})).toBe(1200);
    expect(resolveHotelTaxRateBps(500_001, settings, {})).toBe(2800);

    const quote = service.quoteStay(
      makeRequest({
        settings,
        roomType: { baseRatePaise: 500_001 },
      }),
    );
    expect(quote.taxableAmountPaise).toBe(500_001);
    expect(quote.nights[0]?.taxRateBps).toBe(2800);
    // 500001 * 2800 / 10000 = 140000.28 -> 140000 paise
    expect(quote.nights[0]?.taxPaise).toBe(140_000);
    expect(quote.nights[0]?.cgstPaise).toBe(70_000);
    expect(quote.nights[0]?.sgstPaise).toBe(70_000);
    expect(quote.totalAmountPaise).toBe(640_001);
  });

  it('splits odd tax paise deterministically between CGST and SGST', () => {
    const split = computeHotelNightTax({
      taxablePaise: 749_900,
      taxRateBps: 500,
      isInterstate: false,
    });
    expect(split.taxPaise).toBe(37_495);
    expect(split.cgstPaise).toBe(18_748);
    expect(split.sgstPaise).toBe(18_747);
    expect(split.cgstPaise + split.sgstPaise).toBe(split.taxPaise);
    expect(split.totalPaise).toBe(787_395);
  });

  it('charges IGST for inter-state supply with zero CGST/SGST', () => {
    const nightly = service.calculateNightlyRate({
      ...makeRequest({
        stay: {
          checkInDate: '2026-12-01',
          checkOutDate: '2026-12-02',
          isInterstate: true,
        },
      }),
      stayDate: '2026-12-01',
    });
    expect(nightly.isInterstate).toBe(true);
    expect(nightly.taxRateBps).toBe(500);
    expect(nightly.taxPaise).toBe(5_000);
    expect(nightly.cgstPaise).toBe(0);
    expect(nightly.sgstPaise).toBe(0);
    expect(nightly.igstPaise).toBe(5_000);
    expect(nightly.totalPaise).toBe(105_000);
  });

  it('uses the fixed per-room-type bps override regardless of the slab threshold', () => {
    const quote = service.quoteStay(
      makeRequest({
        settings: { gstMode: 'fixed', gstSlabThresholdPaise: 750_000 },
        roomType: { baseRatePaise: 800_000, taxRateBps: 1200 },
      }),
    );
    expect(quote.nights[0]?.taxRateBps).toBe(1200);
    expect(quote.nights[0]?.taxPaise).toBe(96_000);
    expect(quote.nights[0]?.cgstPaise).toBe(48_000);
    expect(quote.nights[0]?.sgstPaise).toBe(48_000);
    expect(quote.totalAmountPaise).toBe(896_000);

    // Fixed mode without a room-type rate falls back to the configured low rate.
    expect(
      resolveHotelTaxRateBps(
        900_000,
        { gstMode: 'fixed' },
        { taxRateBps: null },
      ),
    ).toBe(500);
  });
});

describe('HotelPricingService – resolution order, rules and guardrails', () => {
  it('applies the exact documented nightly resolution order', () => {
    const request = makeRequest({
      stay: {
        checkInDate: '2026-12-01',
        checkOutDate: '2026-12-03',
        adults: 3,
        children: 2,
        childAges: [4, 10],
        extraBeds: 1,
      },
      roomType: {
        baseRatePaise: 200_000,
        baseOccupancy: 2,
        extraAdultPaise: 30_000,
        extraBedPaise: 50_000,
        childRatePaise: 20_000,
        freeChildAge: 5,
      },
      ratePlan: { modifierType: 'percentage', modifierValue: 1000 },
      mealPlan: { adultRatePaise: 5_000, childRatePaise: 3_000 },
      discount: { type: 'percentage', value: 1000 },
      rules: [
        rule({
          id: 'season-10pct',
          ruleKind: 'season',
          impactWay: 'increase',
          impactType: 'percentage',
          impactValue: 1000,
        }),
        rule({
          id: 'long-stay-100',
          ruleKind: 'long_stay',
          minLos: 2,
          impactWay: 'decrease',
          impactType: 'fixed_paise',
          impactValue: 10_000,
        }),
        rule({
          id: 'guardrail-floor',
          ruleKind: 'restriction',
          guardrailMinPaise: 215_000,
        }),
      ],
    });

    const quote = service.quoteStay(request);
    const night = quote.nights[0]!;

    expect(night.baseRatePaise).toBe(200_000);
    expect(night.seasonRuleAdjustmentPaise).toBe(20_000);
    expect(night.promoRuleAdjustmentPaise).toBe(-10_000);
    expect(night.guardrailAdjustmentPaise).toBe(5_000);
    expect(night.ratePlanAdjustmentPaise).toBe(21_500);
    expect(night.roomRatePaise).toBe(236_500);
    expect(night.mealPaise).toBe(18_000);
    expect(night.extraPaise).toBe(100_000);
    expect(night.subtotalPaise).toBe(354_500);
    expect(night.discountPaise).toBe(35_450);
    expect(night.taxablePaise).toBe(319_050);
    expect(night.taxRateBps).toBe(500);
    // 319050 * 5% = 15952.5 paise -> exact half-up 15953 paise
    expect(night.taxPaise).toBe(15_953);
    expect(night.cgstPaise).toBe(7_977);
    expect(night.sgstPaise).toBe(7_976);
    expect(night.totalPaise).toBe(335_003);
    expect(night.appliedRuleIds).toEqual(['season-10pct', 'long-stay-100']);

    expect(quote.nights).toHaveLength(2);
    expect(quote.baseTotalPaise).toBe(400_000);
    expect(quote.roomTotalPaise).toBe(473_000);
    expect(quote.mealTotalPaise).toBe(36_000);
    expect(quote.extraTotalPaise).toBe(200_000);
    expect(quote.discountTotalPaise).toBe(70_900);
    expect(quote.subtotalPaise).toBe(709_000);
    expect(quote.taxableAmountPaise).toBe(638_100);
    expect(quote.taxTotalPaise).toBe(31_906);
    expect(quote.cgstTotalPaise).toBe(15_954);
    expect(quote.sgstTotalPaise).toBe(15_952);
    expect(quote.igstTotalPaise).toBe(0);
    expect(quote.totalAmountPaise).toBe(670_006);
    expect(quote.nights.reduce((sum, item) => sum + item.totalPaise, 0)).toBe(
      quote.totalAmountPaise,
    );
  });

  it('applies overlapping rules by ascending priority so higher priority wins', () => {
    const quote = service.quoteStay(
      makeRequest({
        rules: [
          rule({
            id: 'low-priority',
            ruleKind: 'adjustment',
            impactWay: 'fixed_price',
            impactType: 'fixed_paise',
            impactValue: 120_000,
            priority: 1,
          }),
          rule({
            id: 'high-priority',
            ruleKind: 'adjustment',
            impactWay: 'fixed_price',
            impactType: 'fixed_paise',
            impactValue: 90_000,
            priority: 10,
          }),
        ],
      }),
    );
    const night = quote.nights[0]!;
    expect(night.appliedRuleIds).toEqual(['low-priority', 'high-priority']);
    expect(night.baseRatePaise).toBe(100_000);
    expect(night.seasonRuleAdjustmentPaise).toBe(-10_000);
    expect(night.roomRatePaise).toBe(90_000);
    expect(night.taxPaise).toBe(4_500);
    expect(night.totalPaise).toBe(94_500);
  });

  it('tie-breaks equal-priority overlapping rules by id then input order', () => {
    const quote = service.quoteStay(
      makeRequest({
        rules: [
          rule({
            id: 'rule-b',
            ruleKind: 'adjustment',
            impactWay: 'fixed_price',
            impactType: 'fixed_paise',
            impactValue: 110_000,
            priority: 5,
          }),
          rule({
            id: 'rule-a',
            ruleKind: 'adjustment',
            impactWay: 'fixed_price',
            impactType: 'fixed_paise',
            impactValue: 95_000,
            priority: 5,
          }),
        ],
      }),
    );
    expect(quote.nights[0]?.appliedRuleIds).toEqual(['rule-a', 'rule-b']);
    expect(quote.nights[0]?.roomRatePaise).toBe(110_000);
  });

  it('applies percentage increase/decrease and fixed adjustments deterministically', () => {
    const quote = service.quoteStay(
      makeRequest({
        roomType: { baseRatePaise: 500_001 },
        rules: [
          rule({
            id: 'season-increase',
            ruleKind: 'season',
            impactWay: 'increase',
            impactType: 'percentage',
            impactValue: 1000,
            priority: 1,
          }),
          rule({
            id: 'adjust-decrease',
            ruleKind: 'adjustment',
            impactWay: 'decrease',
            impactType: 'percentage',
            impactValue: 500,
            priority: 2,
          }),
        ],
      }),
    );
    // 500001 + 10% = 550001.1 -> 550001; then -5% = 522500.95 -> 522501
    // Both rules belong to the season/adjustment stage, so the recorded stage
    // adjustment is the net signed change: +50000 - 27500 = +22500.
    expect(quote.nights[0]?.seasonRuleAdjustmentPaise).toBe(22_500);
    expect(quote.nights[0]?.roomRatePaise).toBe(522_501);
  });

  it('clamps to guardrail floor and ceiling and intersects bounds across rules', () => {
    const floorQuote = service.quoteStay(
      makeRequest({
        rules: [
          rule({
            id: 'half-off',
            ruleKind: 'season',
            impactWay: 'decrease',
            impactType: 'percentage',
            impactValue: 5000,
          }),
          rule({
            id: 'floor-a',
            ruleKind: 'restriction',
            guardrailMinPaise: 70_000,
          }),
          rule({
            id: 'floor-b',
            ruleKind: 'restriction',
            guardrailMinPaise: 80_000,
          }),
        ],
      }),
    );
    expect(floorQuote.nights[0]?.roomRatePaise).toBe(80_000);
    expect(floorQuote.nights[0]?.guardrailAdjustmentPaise).toBe(30_000);

    const ceilingQuote = service.quoteStay(
      makeRequest({
        rules: [
          rule({
            id: 'double',
            ruleKind: 'season',
            impactWay: 'increase',
            impactType: 'percentage',
            impactValue: 10000,
          }),
          rule({
            id: 'ceiling-a',
            ruleKind: 'restriction',
            guardrailMaxPaise: 150_000,
          }),
          rule({
            id: 'ceiling-b',
            ruleKind: 'restriction',
            guardrailMaxPaise: 130_000,
          }),
        ],
      }),
    );
    expect(ceilingQuote.nights[0]?.roomRatePaise).toBe(130_000);
    expect(ceilingQuote.nights[0]?.guardrailAdjustmentPaise).toBe(-70_000);

    expect(() =>
      service.quoteStay(
        makeRequest({
          rules: [
            rule({
              id: 'floor',
              ruleKind: 'restriction',
              guardrailMinPaise: 120_000,
            }),
            rule({
              id: 'ceiling',
              ruleKind: 'restriction',
              guardrailMaxPaise: 110_000,
            }),
          ],
        }),
      ),
    ).toThrow(/Conflicting guardrail bounds/);
  });

  it('applies long-stay, early-bird and last-minute rules only when LOS qualifies', () => {
    const promos: HotelRateRuleSnapshot[] = [
      rule({
        id: 'long-stay-3',
        ruleKind: 'long_stay',
        minLos: 3,
        impactWay: 'decrease',
        impactType: 'fixed_paise',
        impactValue: 20_000,
      }),
      rule({
        id: 'early-bird',
        ruleKind: 'early_bird',
        impactWay: 'decrease',
        impactType: 'percentage',
        impactValue: 1000,
        priority: 1,
      }),
      rule({
        id: 'last-minute',
        ruleKind: 'last_minute',
        maxLos: 2,
        impactWay: 'increase',
        impactType: 'fixed_paise',
        impactValue: 5_000,
        priority: 2,
      }),
    ];

    const twoNights = service.quoteStay(
      makeRequest({
        stay: { checkInDate: '2026-12-01', checkOutDate: '2026-12-03' },
        rules: promos,
      }),
    );
    // early-bird -10% (100000 -> 90000), then last-minute +5000 -> 95000
    expect(twoNights.nights[0]?.roomRatePaise).toBe(95_000);
    expect(twoNights.nights[0]?.appliedRuleIds).toEqual([
      'early-bird',
      'last-minute',
    ]);

    const threeNights = service.quoteStay(
      makeRequest({
        stay: { checkInDate: '2026-12-01', checkOutDate: '2026-12-04' },
        rules: promos,
      }),
    );
    // long-stay qualifies and applies after priority-0? priority default 0:
    // long-stay (+0) first, then early-bird, then last-minute does NOT apply
    // because maxLos=2 excludes a 3-night stay.
    expect(threeNights.nights[0]?.appliedRuleIds).toEqual([
      'long-stay-3',
      'early-bird',
    ]);
    // 100000 - 20000 = 80000; -10% = 72000
    expect(threeNights.nights[0]?.roomRatePaise).toBe(72_000);
  });

  it('matches rules by date range, specific dates, weekdays and scope', () => {
    // 2026-12-05 is a Saturday (weekday 6).
    const weekdayRule = rule({
      id: 'weekend',
      ruleKind: 'adjustment',
      weekdays: [6, 0],
      impactWay: 'increase',
      impactType: 'fixed_paise',
      impactValue: 10_000,
    });
    const specificDateRule = rule({
      id: 'specific',
      ruleKind: 'season',
      specificDates: ['2026-12-06'],
      impactWay: 'increase',
      impactType: 'fixed_paise',
      impactValue: 20_000,
    });
    const otherRoomRule = rule({
      id: 'other-room',
      ruleKind: 'adjustment',
      roomTypeId: 'other-type',
      impactWay: 'increase',
      impactType: 'fixed_paise',
      impactValue: 30_000,
    });
    const inactiveRule = rule({
      id: 'inactive',
      ruleKind: 'adjustment',
      isActive: false,
      impactWay: 'increase',
      impactType: 'fixed_paise',
      impactValue: 40_000,
    });

    const quote = service.quoteStay(
      makeRequest({
        stay: {
          checkInDate: '2026-12-05',
          checkOutDate: '2026-12-07',
          roomTypeId: 'deluxe',
        },
        rules: [weekdayRule, specificDateRule, otherRoomRule, inactiveRule],
      }),
    );

    expect(quote.nights[0]?.stayDate).toBe('2026-12-05');
    expect(quote.nights[0]?.appliedRuleIds).toEqual(['weekend']);
    expect(quote.nights[0]?.roomRatePaise).toBe(110_000);

    expect(quote.nights[1]?.stayDate).toBe('2026-12-06');
    // Equal priority (0) tie-breaks by id ascending: 'specific' then 'weekend'.
    expect(quote.nights[1]?.appliedRuleIds).toEqual(['specific', 'weekend']);
    expect(quote.nights[1]?.roomRatePaise).toBe(130_000);
  });

  it('prices multi-night stays per night across seasons and conserves totals', () => {
    const seasonalRule = rule({
      id: 'new-year-season',
      ruleKind: 'season',
      startDate: '2026-12-31',
      endDate: '2027-01-01',
      impactWay: 'increase',
      impactType: 'percentage',
      impactValue: 2000,
    });

    const quote = service.quoteStay(
      makeRequest({
        stay: { checkInDate: '2026-12-30', checkOutDate: '2027-01-02' },
        rules: [seasonalRule],
      }),
    );

    expect(quote.nightsCount).toBe(3);
    expect(quote.nights.map((night) => night.stayDate)).toEqual([
      '2026-12-30',
      '2026-12-31',
      '2027-01-01',
    ]);
    expect(quote.nights.map((night) => night.roomRatePaise)).toEqual([
      100_000, 120_000, 120_000,
    ]);
    expect(quote.nights.map((night) => night.taxPaise)).toEqual([
      5_000, 6_000, 6_000,
    ]);
    expect(quote.nights.map((night) => night.totalPaise)).toEqual([
      105_000, 126_000, 126_000,
    ]);

    expect(quote.baseTotalPaise).toBe(300_000);
    expect(quote.roomTotalPaise).toBe(340_000);
    expect(quote.subtotalPaise).toBe(340_000);
    expect(quote.taxableAmountPaise).toBe(340_000);
    expect(quote.taxTotalPaise).toBe(17_000);
    expect(quote.cgstTotalPaise).toBe(8_500);
    expect(quote.sgstTotalPaise).toBe(8_500);
    expect(quote.totalAmountPaise).toBe(357_000);
    expect(quote.nights.reduce((sum, night) => sum + night.totalPaise, 0)).toBe(
      quote.totalAmountPaise,
    );
  });

  it('evaluates GST slab tax per night for a stay crossing the threshold', () => {
    const quote = service.quoteStay(
      makeRequest({
        roomType: { baseRatePaise: 750_000 },
        stay: { checkInDate: '2026-12-31', checkOutDate: '2027-01-02' },
        rules: [
          rule({
            id: 'new-year',
            ruleKind: 'season',
            startDate: '2027-01-01',
            endDate: '2027-01-01',
            impactWay: 'increase',
            impactType: 'fixed_paise',
            impactValue: 100,
          }),
        ],
      }),
    );
    expect(quote.nights[0]?.stayDate).toBe('2026-12-31');
    expect(quote.nights[0]?.taxRateBps).toBe(500);
    expect(quote.nights[0]?.taxPaise).toBe(37_500);
    expect(quote.nights[0]?.totalPaise).toBe(787_500);
    expect(quote.nights[1]?.stayDate).toBe('2027-01-01');
    expect(quote.nights[1]?.taxablePaise).toBe(750_100);
    expect(quote.nights[1]?.taxRateBps).toBe(1800);
    expect(quote.nights[1]?.taxPaise).toBe(135_018);
    expect(quote.nights[1]?.totalPaise).toBe(885_118);
    expect(quote.totalAmountPaise).toBe(1_672_618);
  });

  it('supports fixed-paise rate plan modifiers and fixed-paise discounts', () => {
    const quote = service.quoteStay(
      makeRequest({
        roomType: { baseRatePaise: 100_000 },
        ratePlan: { modifierType: 'fixed_paise', modifierValue: 25_000 },
        discount: { type: 'fixed_paise', value: 999_999 },
      }),
    );
    expect(quote.nights[0]?.ratePlanAdjustmentPaise).toBe(25_000);
    expect(quote.nights[0]?.roomRatePaise).toBe(125_000);
    // Discount cannot exceed the subtotal.
    expect(quote.nights[0]?.discountPaise).toBe(125_000);
    expect(quote.nights[0]?.taxablePaise).toBe(0);
    expect(quote.nights[0]?.taxPaise).toBe(0);
    expect(quote.nights[0]?.totalPaise).toBe(0);
  });

  it('does not mutate caller inputs (pure and side-effect free)', () => {
    const input = makeRequest({
      rules: [
        rule({
          id: 'season',
          ruleKind: 'season',
          impactWay: 'increase',
          impactType: 'percentage',
          impactValue: 1000,
        }),
      ],
    });
    const before = JSON.stringify(input);
    service.quoteStay(input);
    expect(JSON.stringify(input)).toBe(before);
  });

  it('rejects stays outside the check-in/check-out window when pricing a night', () => {
    expect(() =>
      service.calculateNightlyRate({
        ...makeRequest({
          stay: { checkInDate: '2026-12-01', checkOutDate: '2026-12-03' },
        }),
        stayDate: '2026-12-03',
      }),
    ).toThrow(/must fall within/);
  });
});

describe('HotelPricingService – restriction validation', () => {
  const baseStay = {
    checkInDate: '2026-12-01',
    checkOutDate: '2026-12-03',
  };

  it('allows a stay when no restriction is violated', () => {
    const result = service.validateRestrictions({
      ...baseStay,
      rules: [
        rule({
          id: 'min-2',
          ruleKind: 'restriction',
          startDate: '2026-12-01',
          endDate: '2026-12-02',
          minLos: 2,
          maxLos: 2,
        }),
      ],
    });
    expect(result).toEqual({ allowed: true, stayNights: 2, violations: [] });
  });

  it('rejects stop-sell on the affected night', () => {
    const result = service.validateRestrictions({
      ...baseStay,
      rules: [
        rule({
          id: 'stop-sell-2nd-night',
          ruleKind: 'restriction',
          startDate: '2026-12-02',
          endDate: '2026-12-02',
          stopSell: true,
        }),
      ],
    });
    expect(result.allowed).toBe(false);
    expect(result.violations).toHaveLength(1);
    expect(result.violations[0]).toMatchObject({
      code: 'stop_sell',
      stayDate: '2026-12-02',
      ruleId: 'stop-sell-2nd-night',
    });
  });

  it('rejects closed-to-arrival (CTA) on the check-in date', () => {
    const result = service.validateRestrictions({
      ...baseStay,
      rules: [
        rule({
          id: 'cta-arrival',
          ruleKind: 'restriction',
          specificDates: ['2026-12-01'],
          cta: true,
        }),
      ],
    });
    expect(result.allowed).toBe(false);
    expect(result.violations).toEqual([
      expect.objectContaining({
        code: 'cta',
        stayDate: '2026-12-01',
        ruleId: 'cta-arrival',
      }),
    ]);
  });

  it('rejects closed-to-departure (CTD) on the check-out date', () => {
    const result = service.validateRestrictions({
      ...baseStay,
      rules: [
        rule({
          id: 'ctd-departure',
          ruleKind: 'restriction',
          specificDates: ['2026-12-03'],
          ctd: true,
        }),
      ],
    });
    expect(result.allowed).toBe(false);
    expect(result.violations).toEqual([
      expect.objectContaining({
        code: 'ctd',
        stayDate: '2026-12-03',
        ruleId: 'ctd-departure',
      }),
    ]);
  });

  it('rejects stays below min_los and above max_los', () => {
    const minResult = service.validateRestrictions({
      ...baseStay,
      rules: [
        rule({
          id: 'min-3',
          ruleKind: 'restriction',
          startDate: '2026-12-01',
          endDate: '2026-12-01',
          minLos: 3,
        }),
      ],
    });
    expect(minResult.allowed).toBe(false);
    expect(minResult.violations[0]).toMatchObject({
      code: 'min_los',
      stayDate: '2026-12-01',
      ruleId: 'min-3',
      minLos: 3,
    });

    const maxResult = service.validateRestrictions({
      checkInDate: '2026-12-01',
      checkOutDate: '2026-12-05',
      rules: [
        rule({
          id: 'max-2',
          ruleKind: 'restriction',
          startDate: '2026-12-01',
          endDate: '2026-12-01',
          maxLos: 2,
        }),
      ],
    });
    expect(maxResult.allowed).toBe(false);
    expect(maxResult.violations[0]).toMatchObject({
      code: 'max_los',
      stayDate: '2026-12-01',
      ruleId: 'max-2',
      maxLos: 2,
    });
  });

  it('does not treat pricing-rule min_los as a booking restriction', () => {
    const result = service.validateRestrictions({
      ...baseStay,
      rules: [
        rule({
          id: 'long-stay-promo',
          ruleKind: 'long_stay',
          minLos: 5,
        }),
      ],
    });
    expect(result.allowed).toBe(true);
    expect(result.violations).toEqual([]);
  });

  it('scopes restrictions by room type and rate plan', () => {
    const result = service.validateRestrictions({
      ...baseStay,
      roomTypeId: 'deluxe',
      ratePlanId: 'flexible',
      rules: [
        rule({
          id: 'other-room-stop-sell',
          ruleKind: 'restriction',
          roomTypeId: 'suite',
          stopSell: true,
        }),
        rule({
          id: 'other-rate-plan-cta',
          ruleKind: 'restriction',
          ratePlanId: 'non-refundable',
          cta: true,
        }),
      ],
    });
    expect(result.allowed).toBe(true);
  });
});

describe('HotelPricingService – cancellation preview', () => {
  const brackets: HotelCancellationTier[] = [
    {
      label: '30+ days',
      minDaysBeforeCheckIn: 30,
      maxDaysBeforeCheckIn: null,
      refundPercentageBps: 10000,
    },
    {
      label: '7-29 days',
      minDaysBeforeCheckIn: 7,
      maxDaysBeforeCheckIn: 29,
      feePercentageBps: 2500,
    },
    {
      label: '2-6 days',
      minDaysBeforeCheckIn: 2,
      maxDaysBeforeCheckIn: 6,
      feeFlatPaise: 200_000,
    },
    {
      label: '0-1 days',
      minDaysBeforeCheckIn: 0,
      maxDaysBeforeCheckIn: 1,
      retentionNights: 1,
    },
  ];

  const baseInput = {
    checkInDate: '2026-12-20',
    checkOutDate: '2026-12-23',
    totalAmountPaise: 900_000,
  };

  it('selects cancellation brackets by inclusive days-before-check-in', () => {
    const free = service.previewCancellation({
      ...baseInput,
      cancellationDate: '2026-11-15', // 35 days before
      tiers: brackets,
    });
    expect(free.daysBeforeCheckIn).toBe(35);
    expect(free.matchedTierIndex).toBe(0);
    expect(free.feePaise).toBe(0);
    expect(free.refundableAmountPaise).toBe(900_000);
    expect(free.refundPaise).toBe(900_000);
    expect(free.additionalDuePaise).toBe(0);
    expect(free.isRefundable).toBe(true);

    // 29-day boundary stays in the 7-29 bracket (25% fee = 225000).
    const at29 = service.previewCancellation({
      ...baseInput,
      cancellationDate: '2026-11-21',
      tiers: brackets,
    });
    expect(at29.daysBeforeCheckIn).toBe(29);
    expect(at29.matchedTierIndex).toBe(1);
    expect(at29.feePaise).toBe(225_000);
    expect(at29.refundableAmountPaise).toBe(675_000);

    // 30 days moves up to the fully refundable bracket.
    const at30 = service.previewCancellation({
      ...baseInput,
      cancellationDate: '2026-11-20',
      tiers: brackets,
    });
    expect(at30.daysBeforeCheckIn).toBe(30);
    expect(at30.matchedTierIndex).toBe(0);
    expect(at30.feePaise).toBe(0);

    // 7 days -> 7-29 bracket; 6 days -> 2-6 flat fee bracket.
    const at7 = service.previewCancellation({
      ...baseInput,
      cancellationDate: '2026-12-13',
      tiers: brackets,
    });
    expect(at7.daysBeforeCheckIn).toBe(7);
    expect(at7.matchedTierIndex).toBe(1);
    expect(at7.feePaise).toBe(225_000);

    const at6 = service.previewCancellation({
      ...baseInput,
      cancellationDate: '2026-12-14',
      tiers: brackets,
    });
    expect(at6.daysBeforeCheckIn).toBe(6);
    expect(at6.matchedTierIndex).toBe(2);
    expect(at6.feePaise).toBe(200_000);
    expect(at6.refundableAmountPaise).toBe(700_000);

    // Day of check-in -> retention of 1 night out of 3 = 300000.
    const sameDay = service.previewCancellation({
      ...baseInput,
      cancellationDate: '2026-12-20',
      tiers: brackets,
    });
    expect(sameDay.daysBeforeCheckIn).toBe(0);
    expect(sameDay.matchedTierIndex).toBe(3);
    expect(sameDay.feePaise).toBe(300_000);
    expect(sameDay.refundableAmountPaise).toBe(600_000);
  });

  it('clamps late cancellations to day 0 and conserves exact paise', () => {
    const late = service.previewCancellation({
      ...baseInput,
      cancellationDate: '2026-12-22',
      tiers: brackets,
    });
    expect(late.daysBeforeCheckIn).toBe(0);
    expect(late.matchedTierIndex).toBe(3);
    expect(late.feePaise).toBe(300_000);
    expect(late.feePaise + late.refundableAmountPaise).toBe(
      late.totalAmountPaise,
    );

    const rounded = service.previewCancellation({
      checkInDate: '2026-12-20',
      checkOutDate: '2026-12-21',
      cancellationDate: '2026-12-20',
      totalAmountPaise: 100_001,
      tiers: [
        {
          minDaysBeforeCheckIn: 0,
          maxDaysBeforeCheckIn: 0,
          refundPercentageBps: 5000,
        },
      ],
    });
    // 100001 * 50% = 50000.5 -> refundable 50001, fee 50000.
    expect(rounded.refundableAmountPaise).toBe(50_001);
    expect(rounded.feePaise).toBe(50_000);
    expect(rounded.feePaise + rounded.refundableAmountPaise).toBe(100_001);
  });

  it('accounts for partial payments and additional cancellation fee due', () => {
    const unpaid = service.previewCancellation({
      ...baseInput,
      cancellationDate: '2026-12-10', // 10 days -> 25% fee = 225000
      paidAmountPaise: 100_000,
      tiers: brackets,
    });
    expect(unpaid.feePaise).toBe(225_000);
    expect(unpaid.refundableAmountPaise).toBe(675_000);
    expect(unpaid.refundPaise).toBe(0);
    expect(unpaid.additionalDuePaise).toBe(125_000);

    const paid = service.previewCancellation({
      ...baseInput,
      cancellationDate: '2026-12-10',
      paidAmountPaise: 800_000,
      tiers: brackets,
    });
    expect(paid.feePaise).toBe(225_000);
    expect(paid.refundPaise).toBe(575_000);
    expect(paid.additionalDuePaise).toBe(0);
  });

  it('treats unmatched cancellation windows as non-refundable', () => {
    const result = service.previewCancellation({
      ...baseInput,
      cancellationDate: '2026-12-18', // 2 days before, no matching tier below
      tiers: [
        {
          minDaysBeforeCheckIn: 7,
          maxDaysBeforeCheckIn: null,
          refundPercentageBps: 10000,
        },
      ],
    });
    expect(result.matchedTierIndex).toBeNull();
    expect(result.matchedTier).toBeNull();
    expect(result.feePaise).toBe(900_000);
    expect(result.refundableAmountPaise).toBe(0);
    expect(result.refundPaise).toBe(0);
    expect(result.isRefundable).toBe(false);
  });

  it('prefers the narrowest matching bracket deterministically', () => {
    const result = service.previewCancellation({
      ...baseInput,
      cancellationDate: '2026-12-10', // 10 days before
      tiers: [
        {
          label: 'broad',
          minDaysBeforeCheckIn: 0,
          maxDaysBeforeCheckIn: null,
          refundPercentageBps: 10000,
        },
        {
          label: 'specific',
          minDaysBeforeCheckIn: 7,
          maxDaysBeforeCheckIn: 14,
          refundPercentageBps: 5000,
        },
      ],
    });
    expect(result.matchedTier?.label).toBe('specific');
    expect(result.matchedTierIndex).toBe(1);
    expect(result.feePaise).toBe(450_000);
    expect(result.refundableAmountPaise).toBe(450_000);
  });
});
