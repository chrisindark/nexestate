import { Injectable } from '@nestjs/common';
import {
  addDaysYmd,
  diffDaysBetween,
  parseYmd,
  toYmdString,
} from '../common/date.util.js';
import { computeStayNights } from '../common/stay.util.js';

/**
 * Deterministic, side-effect-free hotel pricing engine.
 *
 * Nightly resolution order (roadmap M1.2, Section 5):
 *   1. Base rate / occupancy baseline (room type base rate for the night)
 *   2. Season / adjustment rules (rule_kind: season | adjustment)
 *   3. Long-stay / early-bird / last-minute rules
 *   4. Guardrail floor / ceiling clamping
 *   5. Rate-plan modifier
 *   6. Meal plan
 *   7. Extra adult / extra bed / chargeable child
 *   8. Voucher / manual discount
 *   9. Tax (India slab mode `<= threshold` vs `> threshold`, or fixed bps;
 *      intra-state CGST+SGST vs inter-state IGST)
 *
 * Conventions:
 *   - All monetary values are integer paise (1 INR = 100 paise). Arithmetic
 *     uses BigInt ratios with half-up rounding so there is zero float drift
 *     and `sum(nightly totals) === stay total`.
 *   - Tax rates and percentage modifiers are basis points (500 = 5%,
 *     1800 = 18%, 10000 = 100%).
 *   - Rules within the same pricing stage are applied in ascending priority
 *     (and then ascending id, then input order), so a higher-priority rule is
 *     applied last and takes precedence when rules overlap. This matters for
 *     `fixed_price`, where the highest-priority matching rule wins.
 *   - Stage-2 pricing rules (long_stay / early_bird / last_minute) and any
 *     other pricing rule that sets minLos/maxLos only apply when the stay
 *     length falls inside those bounds. Restriction rules (ruleKind
 *     'restriction') enforce stop-sell, CTA, CTD and min/max LOS separately in
 *     `validateRestrictions`.
 *   - Rule date matching requires all provided selectors to match: date range
 *     (inclusive), specificDates (if non-empty) and weekdays (if non-empty,
 *     0 = Sunday ... 6 = Saturday).
 */

export type HotelGstMode = 'slab' | 'fixed';

export interface HotelTaxSettings {
  gstMode: HotelGstMode;
  /** Threshold in paise; default 750000 (₹7,500). */
  gstSlabThresholdPaise?: number | null;
  /** Low slab rate in bps; default 500 (5%). */
  gstRateLowBps?: number | null;
  /** High slab rate in bps; default 1800 (18%). */
  gstRateHighBps?: number | null;
}

export interface HotelRoomTypePricing {
  baseRatePaise: number;
  baseOccupancy: number;
  extraAdultPaise?: number | null;
  extraBedPaise?: number | null;
  childRatePaise?: number | null;
  freeChildAge?: number | null;
  /** Used when settings.gstMode === 'fixed'. */
  taxRateBps?: number | null;
}

export type HotelRatePlanModifierType = 'percentage' | 'fixed_paise';

export interface HotelRatePlanPricing {
  modifierType: HotelRatePlanModifierType;
  /** bps for percentage (-10000..10000), or additive paise for fixed_paise. */
  modifierValue: number;
}

export interface HotelMealPlanPricing {
  adultRatePaise?: number | null;
  childRatePaise?: number | null;
}

export type HotelRateRuleKind =
  | 'season'
  | 'adjustment'
  | 'restriction'
  | 'long_stay'
  | 'early_bird'
  | 'last_minute';

export type HotelRateRuleImpactWay = 'increase' | 'decrease' | 'fixed_price';
export type HotelRateRuleImpactType = 'percentage' | 'fixed_paise';

export interface HotelRateRuleSnapshot {
  id?: string | null;
  name?: string | null;
  roomTypeId?: string | null;
  ratePlanId?: string | null;
  ruleKind: HotelRateRuleKind;
  impactWay?: HotelRateRuleImpactWay | null;
  impactType?: HotelRateRuleImpactType | null;
  impactValue?: number | null;
  startDate?: string | null;
  endDate?: string | null;
  specificDates?: string[] | null;
  /** 0 = Sunday ... 6 = Saturday. */
  weekdays?: Array<number | string> | null;
  minLos?: number | null;
  maxLos?: number | null;
  cta?: boolean;
  ctd?: boolean;
  stopSell?: boolean;
  priority?: number | null;
  guardrailMinPaise?: number | null;
  guardrailMaxPaise?: number | null;
  isActive?: boolean;
}

export type HotelDiscountType = 'percentage' | 'fixed_paise';

export interface HotelDiscountInput {
  type: HotelDiscountType;
  /** bps for percentage (0..10000), or paise per night for fixed_paise. */
  value: number;
}

export interface HotelPricingStay {
  checkInDate: string;
  checkOutDate: string;
  adults: number;
  children?: number;
  /**
   * Optional child ages. When supplied, its length must equal `children`;
   * children with age <= roomType.freeChildAge are not charged. Without ages,
   * all children are treated as chargeable.
   */
  childAges?: number[];
  extraBeds?: number;
  roomTypeId?: string | null;
  ratePlanId?: string | null;
  isInterstate?: boolean;
}

export interface HotelPricingRequest {
  stay: HotelPricingStay;
  roomType: HotelRoomTypePricing;
  settings: HotelTaxSettings;
  ratePlan?: HotelRatePlanPricing | null;
  mealPlan?: HotelMealPlanPricing | null;
  rules?: HotelRateRuleSnapshot[];
  discount?: HotelDiscountInput | null;
}

export interface HotelNightlyPricingRequest extends HotelPricingRequest {
  stayDate: string;
}

export interface HotelNightlyRate {
  stayDate: string;
  /** Room-type base rate before any rules. */
  baseRatePaise: number;
  /** Signed change from season/adjustment rules (stage 2). */
  seasonRuleAdjustmentPaise: number;
  /** Signed change from long-stay/early-bird/last-minute rules (stage 3). */
  promoRuleAdjustmentPaise: number;
  /** Signed change from floor/ceiling clamping (stage 4). */
  guardrailAdjustmentPaise: number;
  /** Signed change from the rate-plan modifier (stage 5). */
  ratePlanAdjustmentPaise: number;
  /** Final room rate for the night after stage 5 (snapshot base_rate_paise). */
  roomRatePaise: number;
  mealPaise: number;
  extraPaise: number;
  discountPaise: number;
  /** roomRatePaise + mealPaise + extraPaise */
  subtotalPaise: number;
  /** subtotalPaise - discountPaise */
  taxablePaise: number;
  taxRateBps: number;
  taxPaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  /** taxablePaise + taxPaise */
  totalPaise: number;
  isInterstate: boolean;
  appliedRuleIds: string[];
}

export interface HotelStayQuote {
  checkInDate: string;
  checkOutDate: string;
  nightsCount: number;
  roomTypeId: string | null;
  ratePlanId: string | null;
  isInterstate: boolean;
  nights: HotelNightlyRate[];
  baseTotalPaise: number;
  roomTotalPaise: number;
  extraTotalPaise: number;
  mealTotalPaise: number;
  discountTotalPaise: number;
  /** roomTotalPaise + extraTotalPaise + mealTotalPaise */
  subtotalPaise: number;
  taxableAmountPaise: number;
  taxTotalPaise: number;
  cgstTotalPaise: number;
  sgstTotalPaise: number;
  igstTotalPaise: number;
  totalAmountPaise: number;
}

export type HotelRestrictionViolationCode =
  'stop_sell' | 'cta' | 'ctd' | 'min_los' | 'max_los';

export interface HotelRestrictionCheckInput {
  checkInDate: string;
  checkOutDate: string;
  roomTypeId?: string | null;
  ratePlanId?: string | null;
  rules?: HotelRateRuleSnapshot[];
}

export interface HotelRestrictionViolation {
  code: HotelRestrictionViolationCode;
  stayDate: string;
  ruleId: string | null;
  ruleName: string | null;
  minLos?: number;
  maxLos?: number;
  message: string;
}

export interface HotelRestrictionValidation {
  allowed: boolean;
  stayNights: number;
  violations: HotelRestrictionViolation[];
}

export interface HotelCancellationTier {
  id?: string | null;
  label?: string | null;
  /** Inclusive minimum days before check-in (0 = day of check-in). */
  minDaysBeforeCheckIn: number;
  /** Inclusive maximum days before check-in; null/undefined = unbounded. */
  maxDaysBeforeCheckIn?: number | null;
  /** Refund percentage of the reservation total in bps (10000 = 100%). */
  refundPercentageBps?: number | null;
  /** Cancellation fee percentage of the reservation total in bps. */
  feePercentageBps?: number | null;
  /** Flat cancellation fee in paise (clamped to the reservation total). */
  feeFlatPaise?: number | null;
  /** Retained nights charged as a fraction of the stay total. */
  retentionNights?: number | null;
}

export interface HotelCancellationPreviewInput {
  checkInDate: string;
  checkOutDate: string;
  cancellationDate: string;
  totalAmountPaise: number;
  paidAmountPaise?: number;
  tiers: HotelCancellationTier[];
}

export interface HotelCancellationPreview {
  checkInDate: string;
  checkOutDate: string;
  cancellationDate: string;
  stayNights: number;
  daysBeforeCheckIn: number;
  matchedTierIndex: number | null;
  matchedTier: HotelCancellationTier | null;
  totalAmountPaise: number;
  paidAmountPaise: number;
  feePaise: number;
  refundableAmountPaise: number;
  refundPaise: number;
  additionalDuePaise: number;
  isRefundable: boolean;
}

interface RuleScope {
  roomTypeId: string | null;
  ratePlanId: string | null;
}

interface NormalizedPricingRequest {
  checkInDate: string;
  checkOutDate: string;
  nights: number;
  adults: number;
  children: number;
  chargeableChildren: number;
  extraBeds: number;
  baseRatePaise: number;
  baseOccupancy: number;
  extraAdultPaise: number;
  extraBedPaise: number;
  childRatePaise: number;
  mealAdultPaise: number;
  mealChildPaise: number;
  scope: RuleScope;
}

function assertSafeInteger(value: number, name: string): number {
  if (!Number.isSafeInteger(value)) {
    throw new RangeError(`${name} must be a safe integer.`);
  }
  return value;
}

function assertNonNegativeSafeInt(value: number, name: string): number {
  assertSafeInteger(value, name);
  if (value < 0) {
    throw new RangeError(`${name} must be >= 0.`);
  }
  return value;
}

function assertPositiveSafeInt(value: number, name: string): number {
  assertSafeInteger(value, name);
  if (value <= 0) {
    throw new RangeError(`${name} must be > 0.`);
  }
  return value;
}

function assertBps(value: number, name: string, min = 0, max = 10000): number {
  assertSafeInteger(value, name);
  if (value < min || value > max) {
    throw new RangeError(`${name} must be between ${min} and ${max} bps.`);
  }
  return value;
}

function clampBps(value: number | null | undefined, fallback: number): number {
  const candidate = value ?? fallback;
  if (!Number.isFinite(candidate)) return fallback;
  return Math.max(0, Math.min(10000, Math.round(candidate)));
}

function toSafePaise(value: bigint, name: string): number {
  if (value < 0n) {
    throw new RangeError(`${name} resolved to a negative paise value.`);
  }
  if (value > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new RangeError(`${name} exceeds the safe integer paise range.`);
  }
  return Number(value);
}

/** Exact half-up integer division for arbitrary-size integers. */
function roundHalfUpRatio(numerator: bigint, denominator: bigint): bigint {
  if (denominator <= 0n) {
    throw new RangeError('Denominator must be positive.');
  }
  const negative = numerator < 0n;
  const abs = negative ? -numerator : numerator;
  const rounded = (abs * 2n + denominator) / (2n * denominator);
  return negative ? -rounded : rounded;
}

/**
 * Multiply paise by a basis-point factor (10000 = 1x) with exact half-up
 * rounding and no floating-point arithmetic.
 */
function multiplyByBpsFactor(
  amountPaise: number,
  factorBps: number,
  name: string,
): number {
  const safeAmount = assertNonNegativeSafeInt(amountPaise, name);
  const safeFactor = assertSafeInteger(factorBps, `${name} factor`);
  if (safeAmount === 0 || safeFactor === 0) return 0;
  const result = roundHalfUpRatio(
    BigInt(safeAmount) * BigInt(safeFactor),
    10000n,
  );
  return toSafePaise(result, name);
}

function multiplyPaiseByQuantity(
  unitPaise: number,
  quantity: number,
  name: string,
): number {
  const safeUnit = assertNonNegativeSafeInt(unitPaise, name);
  const safeQuantity = assertNonNegativeSafeInt(quantity, `${name} quantity`);
  if (safeUnit === 0 || safeQuantity === 0) return 0;
  return toSafePaise(BigInt(safeUnit) * BigInt(safeQuantity), name);
}

function normalizeDate(value: string | null | undefined, name: string): string {
  if (!value || typeof value !== 'string') {
    throw new Error(`${name} is required.`);
  }
  const normalized = toYmdString(value);
  if (!normalized) {
    throw new Error(`${name} is required.`);
  }
  return normalized;
}

function normalizeOptionalDate(
  value: string | null | undefined,
): string | null {
  if (!value) return null;
  return toYmdString(value);
}

function weekdayOf(ymd: string): number {
  const { year, month, day } = parseYmd(ymd);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

function normalizeWeekdays(
  values: Array<number | string> | null | undefined,
): number[] {
  if (!values || values.length === 0) return [];
  return values
    .map((value) => (typeof value === 'number' ? value : Number(value)))
    .filter(
      (value): value is number =>
        Number.isInteger(value) && value >= 0 && value <= 6,
    );
}

function ruleMatchesDateAndScope(
  rule: HotelRateRuleSnapshot,
  stayDate: string,
  scope: RuleScope,
): boolean {
  if (rule.isActive === false) return false;

  if (rule.roomTypeId && rule.roomTypeId !== scope.roomTypeId) return false;
  if (rule.ratePlanId && rule.ratePlanId !== scope.ratePlanId) return false;

  const startDate = normalizeOptionalDate(rule.startDate);
  if (startDate && stayDate < startDate) return false;
  const endDate = normalizeOptionalDate(rule.endDate);
  if (endDate && stayDate > endDate) return false;

  const specificDates = (rule.specificDates ?? [])
    .map((date) => normalizeOptionalDate(date))
    .filter((date): date is string => date !== null);
  if (specificDates.length > 0 && !specificDates.includes(stayDate)) {
    return false;
  }

  const weekdays = normalizeWeekdays(rule.weekdays);
  if (weekdays.length > 0 && !weekdays.includes(weekdayOf(stayDate))) {
    return false;
  }

  return true;
}

function ruleQualifiesForStayLength(
  rule: HotelRateRuleSnapshot,
  nights: number,
): boolean {
  if (rule.minLos !== null && rule.minLos !== undefined) {
    const minLos = assertNonNegativeSafeInt(rule.minLos, 'rule.minLos');
    if (nights < minLos) return false;
  }
  if (rule.maxLos !== null && rule.maxLos !== undefined) {
    const maxLos = assertNonNegativeSafeInt(rule.maxLos, 'rule.maxLos');
    if (nights > maxLos) return false;
  }
  return true;
}

function sortRulesForApplication(
  rules: HotelRateRuleSnapshot[],
): HotelRateRuleSnapshot[] {
  return rules
    .map((rule, index) => ({ rule, index }))
    .sort((a, b) => {
      const priorityDiff = (a.rule.priority ?? 0) - (b.rule.priority ?? 0);
      if (priorityDiff !== 0) return priorityDiff;
      const idA = a.rule.id ?? '';
      const idB = b.rule.id ?? '';
      if (idA !== idB) return idA < idB ? -1 : 1;
      return a.index - b.index;
    })
    .map(({ rule }) => rule);
}

function hasRuleImpact(rule: HotelRateRuleSnapshot): boolean {
  return Boolean(rule.impactWay && rule.impactType);
}

function applyRuleImpact(
  amountPaise: number,
  rule: HotelRateRuleSnapshot,
): number {
  if (!hasRuleImpact(rule)) return amountPaise;

  const value = assertNonNegativeSafeInt(
    rule.impactValue ?? 0,
    `rule(${rule.id ?? rule.name ?? 'unnamed'}).impactValue`,
  );

  if (rule.impactWay === 'fixed_price') {
    return value;
  }

  if (rule.impactType === 'percentage') {
    if (rule.impactWay === 'increase') {
      return multiplyByBpsFactor(
        amountPaise,
        10000 + value,
        'rule percentage increase',
      );
    }
    const decreaseBps = Math.min(value, 10000);
    return multiplyByBpsFactor(
      amountPaise,
      10000 - decreaseBps,
      'rule percentage decrease',
    );
  }

  if (rule.impactWay === 'increase') {
    return toSafePaise(
      BigInt(amountPaise) + BigInt(value),
      'rule fixed increase',
    );
  }
  return Math.max(0, amountPaise - value);
}

function applyRatePlanModifier(
  amountPaise: number,
  ratePlan: HotelRatePlanPricing,
): number {
  if (ratePlan.modifierType === 'percentage') {
    const modifierBps = assertBps(
      ratePlan.modifierValue,
      'ratePlan.modifierValue',
      -10000,
      10000,
    );
    const factor = Math.max(0, 10000 + modifierBps);
    return multiplyByBpsFactor(
      amountPaise,
      factor,
      'rate plan percentage modifier',
    );
  }
  const modifierPaise = assertNonNegativeSafeInt(
    ratePlan.modifierValue,
    'ratePlan.modifierValue',
  );
  return toSafePaise(
    BigInt(amountPaise) + BigInt(modifierPaise),
    'rate plan fixed modifier',
  );
}

function resolveDiscountPaise(
  amountPaise: number,
  discount: HotelDiscountInput | null | undefined,
): number {
  if (!discount) return 0;
  if (amountPaise <= 0) return 0;

  if (discount.type === 'percentage') {
    const bps = assertBps(discount.value, 'discount.value', 0, 10000);
    return Math.min(
      amountPaise,
      multiplyByBpsFactor(amountPaise, bps, 'discount'),
    );
  }

  const flatPaise = assertNonNegativeSafeInt(discount.value, 'discount.value');
  return Math.min(amountPaise, flatPaise);
}

export function resolveHotelTaxRateBps(
  taxablePaise: number,
  settings: HotelTaxSettings,
  roomType: Pick<HotelRoomTypePricing, 'taxRateBps'>,
): number {
  const safeTaxable = assertNonNegativeSafeInt(taxablePaise, 'taxablePaise');

  if (settings.gstMode === 'fixed') {
    if (roomType.taxRateBps !== null && roomType.taxRateBps !== undefined) {
      return clampBps(roomType.taxRateBps, 0);
    }
    return clampBps(settings.gstRateLowBps, 500);
  }

  const threshold = assertNonNegativeSafeInt(
    settings.gstSlabThresholdPaise ?? 750_000,
    'settings.gstSlabThresholdPaise',
  );
  const lowBps = clampBps(settings.gstRateLowBps, 500);
  const highBps = clampBps(settings.gstRateHighBps, 1800);

  return safeTaxable <= threshold ? lowBps : highBps;
}

interface HotelTaxSplit {
  taxRateBps: number;
  taxablePaise: number;
  taxPaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  totalPaise: number;
  isInterstate: boolean;
}

export function computeHotelNightTax(params: {
  taxablePaise: number;
  taxRateBps: number;
  isInterstate: boolean;
}): HotelTaxSplit {
  const taxablePaise = assertNonNegativeSafeInt(
    params.taxablePaise,
    'taxablePaise',
  );
  const taxRateBps = clampBps(params.taxRateBps, 0);
  const isInterstate = Boolean(params.isInterstate);

  let taxPaise = 0;
  if (taxablePaise > 0 && taxRateBps > 0) {
    taxPaise = toSafePaise(
      roundHalfUpRatio(BigInt(taxablePaise) * BigInt(taxRateBps), 10000n),
      'taxPaise',
    );
  }

  let cgstPaise = 0;
  let sgstPaise = 0;
  let igstPaise = 0;

  if (isInterstate) {
    igstPaise = taxPaise;
  } else {
    // Odd paise goes to CGST (matches the repo-wide tax.util split behavior).
    cgstPaise = Math.floor(taxPaise / 2) + (taxPaise % 2);
    sgstPaise = taxPaise - cgstPaise;
  }

  return {
    taxRateBps,
    taxablePaise,
    taxPaise,
    cgstPaise,
    sgstPaise,
    igstPaise,
    totalPaise: taxablePaise + taxPaise,
    isInterstate,
  };
}

function normalizePricingRequest(
  request: HotelPricingRequest,
): NormalizedPricingRequest {
  const checkInDate = normalizeDate(request.stay.checkInDate, 'checkInDate');
  const checkOutDate = normalizeDate(request.stay.checkOutDate, 'checkOutDate');
  const nights = computeStayNights(checkInDate, checkOutDate);

  const adults = assertPositiveSafeInt(request.stay.adults, 'adults');
  const children = assertNonNegativeSafeInt(
    request.stay.children ?? 0,
    'children',
  );

  let childAges: number[] | undefined;
  if (request.stay.childAges !== undefined) {
    if (request.stay.childAges.length !== children) {
      throw new RangeError('childAges length must match children.');
    }
    childAges = request.stay.childAges.map((age, index) =>
      assertNonNegativeSafeInt(age, `childAges[${index}]`),
    );
  }

  const freeChildAge = assertNonNegativeSafeInt(
    request.roomType.freeChildAge ?? 0,
    'roomType.freeChildAge',
  );
  const chargeableChildren = childAges
    ? childAges.filter((age) => age > freeChildAge).length
    : children;

  const extraBeds = assertNonNegativeSafeInt(
    request.stay.extraBeds ?? 0,
    'extraBeds',
  );
  const baseOccupancy = assertPositiveSafeInt(
    request.roomType.baseOccupancy,
    'roomType.baseOccupancy',
  );
  const baseRatePaise = assertNonNegativeSafeInt(
    request.roomType.baseRatePaise,
    'roomType.baseRatePaise',
  );
  const extraAdultPaise = assertNonNegativeSafeInt(
    request.roomType.extraAdultPaise ?? 0,
    'roomType.extraAdultPaise',
  );
  const extraBedPaise = assertNonNegativeSafeInt(
    request.roomType.extraBedPaise ?? 0,
    'roomType.extraBedPaise',
  );
  const childRatePaise = assertNonNegativeSafeInt(
    request.roomType.childRatePaise ?? 0,
    'roomType.childRatePaise',
  );

  const mealAdultPaise = assertNonNegativeSafeInt(
    request.mealPlan?.adultRatePaise ?? 0,
    'mealPlan.adultRatePaise',
  );
  const mealChildPaise = assertNonNegativeSafeInt(
    request.mealPlan?.childRatePaise ?? 0,
    'mealPlan.childRatePaise',
  );

  return {
    checkInDate,
    checkOutDate,
    nights,
    adults,
    children,
    chargeableChildren,
    extraBeds,
    baseRatePaise,
    baseOccupancy,
    extraAdultPaise,
    extraBedPaise,
    childRatePaise,
    mealAdultPaise,
    mealChildPaise,
    scope: {
      roomTypeId: request.stay.roomTypeId ?? null,
      ratePlanId: request.stay.ratePlanId ?? null,
    },
  };
}

function priceNight(
  request: HotelPricingRequest,
  normalized: NormalizedPricingRequest,
  stayDate: string,
): HotelNightlyRate {
  const rules = request.rules ?? [];
  const matchedRules = rules.filter((rule) =>
    ruleMatchesDateAndScope(rule, stayDate, normalized.scope),
  );

  const pricingRules = matchedRules.filter(
    (rule) =>
      rule.ruleKind !== 'restriction' &&
      ruleQualifiesForStayLength(rule, normalized.nights),
  );

  const stageSeasonAndAdjustment = sortRulesForApplication(
    pricingRules.filter(
      (rule) => rule.ruleKind === 'season' || rule.ruleKind === 'adjustment',
    ),
  );
  const stagePromos = sortRulesForApplication(
    pricingRules.filter(
      (rule) =>
        rule.ruleKind === 'long_stay' ||
        rule.ruleKind === 'early_bird' ||
        rule.ruleKind === 'last_minute',
    ),
  );

  const appliedRuleIds: string[] = [];

  let current = normalized.baseRatePaise;
  let seasonRuleAdjustmentPaise = 0;
  for (const rule of stageSeasonAndAdjustment) {
    if (!hasRuleImpact(rule)) continue;
    const before = current;
    current = applyRuleImpact(current, rule);
    seasonRuleAdjustmentPaise += current - before;
    if (rule.id) appliedRuleIds.push(rule.id);
  }

  let promoRuleAdjustmentPaise = 0;
  for (const rule of stagePromos) {
    if (!hasRuleImpact(rule)) continue;
    const before = current;
    current = applyRuleImpact(current, rule);
    promoRuleAdjustmentPaise += current - before;
    if (rule.id) appliedRuleIds.push(rule.id);
  }

  // Guardrails come from every date/scope-applicable rule (restriction rules
  // contribute bounds regardless of stay length; pricing rules only when their
  // LOS bounds qualify).
  const guardrailRules = matchedRules.filter(
    (rule) =>
      rule.ruleKind === 'restriction' ||
      ruleQualifiesForStayLength(rule, normalized.nights),
  );

  let guardrailFloor: number | null = null;
  let guardrailCeiling: number | null = null;
  for (const rule of guardrailRules) {
    if (
      rule.guardrailMinPaise !== null &&
      rule.guardrailMinPaise !== undefined
    ) {
      const min = assertNonNegativeSafeInt(
        rule.guardrailMinPaise,
        'rule.guardrailMinPaise',
      );
      guardrailFloor =
        guardrailFloor === null ? min : Math.max(guardrailFloor, min);
    }
    if (
      rule.guardrailMaxPaise !== null &&
      rule.guardrailMaxPaise !== undefined
    ) {
      const max = assertNonNegativeSafeInt(
        rule.guardrailMaxPaise,
        'rule.guardrailMaxPaise',
      );
      guardrailCeiling =
        guardrailCeiling === null ? max : Math.min(guardrailCeiling, max);
    }
  }

  if (
    guardrailFloor !== null &&
    guardrailCeiling !== null &&
    guardrailFloor > guardrailCeiling
  ) {
    throw new RangeError(
      `Conflicting guardrail bounds: floor ${guardrailFloor} > ceiling ${guardrailCeiling}.`,
    );
  }

  let afterGuardrail = current;
  if (guardrailFloor !== null && afterGuardrail < guardrailFloor) {
    afterGuardrail = guardrailFloor;
  }
  if (guardrailCeiling !== null && afterGuardrail > guardrailCeiling) {
    afterGuardrail = guardrailCeiling;
  }
  const guardrailAdjustmentPaise = afterGuardrail - current;
  current = afterGuardrail;

  let ratePlanAdjustmentPaise = 0;
  if (request.ratePlan) {
    const before = current;
    current = applyRatePlanModifier(current, request.ratePlan);
    ratePlanAdjustmentPaise = current - before;
  }
  const roomRatePaise = current;

  const mealPaise =
    multiplyPaiseByQuantity(
      normalized.mealAdultPaise,
      normalized.adults,
      'meal plan adult charge',
    ) +
    multiplyPaiseByQuantity(
      normalized.mealChildPaise,
      normalized.chargeableChildren,
      'meal plan child charge',
    );

  const extraAdults = Math.max(0, normalized.adults - normalized.baseOccupancy);
  const extraPaise =
    multiplyPaiseByQuantity(
      normalized.extraAdultPaise,
      extraAdults,
      'extra adult charge',
    ) +
    multiplyPaiseByQuantity(
      normalized.extraBedPaise,
      normalized.extraBeds,
      'extra bed charge',
    ) +
    multiplyPaiseByQuantity(
      normalized.childRatePaise,
      normalized.chargeableChildren,
      'child charge',
    );

  const subtotalPaise = roomRatePaise + mealPaise + extraPaise;
  const discountPaise = resolveDiscountPaise(subtotalPaise, request.discount);
  const taxablePaise = subtotalPaise - discountPaise;

  const taxRateBps = resolveHotelTaxRateBps(
    taxablePaise,
    request.settings,
    request.roomType,
  );
  const tax = computeHotelNightTax({
    taxablePaise,
    taxRateBps,
    isInterstate: Boolean(request.stay.isInterstate),
  });

  return {
    stayDate,
    baseRatePaise: normalized.baseRatePaise,
    seasonRuleAdjustmentPaise,
    promoRuleAdjustmentPaise,
    guardrailAdjustmentPaise,
    ratePlanAdjustmentPaise,
    roomRatePaise,
    mealPaise,
    extraPaise,
    discountPaise,
    subtotalPaise,
    taxablePaise,
    taxRateBps: tax.taxRateBps,
    taxPaise: tax.taxPaise,
    cgstPaise: tax.cgstPaise,
    sgstPaise: tax.sgstPaise,
    igstPaise: tax.igstPaise,
    totalPaise: tax.totalPaise,
    isInterstate: tax.isInterstate,
    appliedRuleIds,
  };
}

@Injectable()
export class HotelPricingService {
  /**
   * Deterministically price one night of a stay following the documented
   * resolution order. Pure: no DB, IO, clock, or mutation of inputs.
   */
  calculateNightlyRate(request: HotelNightlyPricingRequest): HotelNightlyRate {
    const normalized = normalizePricingRequest(request);
    const stayDate = normalizeDate(request.stayDate, 'stayDate');
    parseYmd(stayDate);
    if (
      stayDate < normalized.checkInDate ||
      stayDate >= normalized.checkOutDate
    ) {
      throw new RangeError(
        `stayDate ${stayDate} must fall within [${normalized.checkInDate}, ${normalized.checkOutDate}).`,
      );
    }
    return priceNight(request, normalized, stayDate);
  }

  /**
   * Price every night of a stay, aggregate the totals and preserve the
   * invariant `sum(nights[].totalPaise) === totalAmountPaise`.
   */
  quoteStay(request: HotelPricingRequest): HotelStayQuote {
    const normalized = normalizePricingRequest(request);
    const nights: HotelNightlyRate[] = [];

    for (let index = 0; index < normalized.nights; index += 1) {
      const stayDate = addDaysYmd(normalized.checkInDate, index);
      nights.push(priceNight(request, normalized, stayDate));
    }

    let baseTotalPaise = 0;
    let roomTotalPaise = 0;
    let extraTotalPaise = 0;
    let mealTotalPaise = 0;
    let discountTotalPaise = 0;
    let subtotalPaise = 0;
    let taxableAmountPaise = 0;
    let taxTotalPaise = 0;
    let cgstTotalPaise = 0;
    let sgstTotalPaise = 0;
    let igstTotalPaise = 0;
    let totalAmountPaise = 0;

    for (const night of nights) {
      baseTotalPaise += night.baseRatePaise;
      roomTotalPaise += night.roomRatePaise;
      extraTotalPaise += night.extraPaise;
      mealTotalPaise += night.mealPaise;
      discountTotalPaise += night.discountPaise;
      subtotalPaise += night.subtotalPaise;
      taxableAmountPaise += night.taxablePaise;
      taxTotalPaise += night.taxPaise;
      cgstTotalPaise += night.cgstPaise;
      sgstTotalPaise += night.sgstPaise;
      igstTotalPaise += night.igstPaise;
      totalAmountPaise += night.totalPaise;
    }

    return {
      checkInDate: normalized.checkInDate,
      checkOutDate: normalized.checkOutDate,
      nightsCount: normalized.nights,
      roomTypeId: normalized.scope.roomTypeId,
      ratePlanId: normalized.scope.ratePlanId,
      isInterstate: Boolean(request.stay.isInterstate),
      nights,
      baseTotalPaise,
      roomTotalPaise,
      extraTotalPaise,
      mealTotalPaise,
      discountTotalPaise,
      subtotalPaise,
      taxableAmountPaise,
      taxTotalPaise,
      cgstTotalPaise,
      sgstTotalPaise,
      igstTotalPaise,
      totalAmountPaise,
    };
  }

  /**
   * Validate stop-sell, closed-to-arrival, closed-to-departure, min LOS and
   * max LOS restrictions across the requested stay.
   */
  validateRestrictions(
    input: HotelRestrictionCheckInput,
  ): HotelRestrictionValidation {
    const checkInDate = normalizeDate(input.checkInDate, 'checkInDate');
    const checkOutDate = normalizeDate(input.checkOutDate, 'checkOutDate');
    const stayNights = computeStayNights(checkInDate, checkOutDate);
    const scope: RuleScope = {
      roomTypeId: input.roomTypeId ?? null,
      ratePlanId: input.ratePlanId ?? null,
    };
    const rules = input.rules ?? [];
    const violations: HotelRestrictionViolation[] = [];

    const pushViolation = (
      code: HotelRestrictionViolationCode,
      stayDate: string,
      rule: HotelRateRuleSnapshot,
      message: string,
      extra?: { minLos?: number; maxLos?: number },
    ) => {
      violations.push({
        code,
        stayDate,
        ruleId: rule.id ?? null,
        ruleName: rule.name ?? null,
        ...extra,
        message,
      });
    };

    for (let index = 0; index < stayNights; index += 1) {
      const stayDate = addDaysYmd(checkInDate, index);
      for (const rule of rules) {
        if (!ruleMatchesDateAndScope(rule, stayDate, scope)) continue;

        if (rule.stopSell) {
          pushViolation(
            'stop_sell',
            stayDate,
            rule,
            `Stop sell is active on ${stayDate}.`,
          );
        }

        if (rule.ruleKind !== 'restriction') continue;

        if (rule.minLos !== null && rule.minLos !== undefined) {
          const minLos = assertNonNegativeSafeInt(rule.minLos, 'rule.minLos');
          if (stayNights < minLos) {
            pushViolation(
              'min_los',
              stayDate,
              rule,
              `Minimum stay is ${minLos} night(s); requested ${stayNights}.`,
              { minLos },
            );
          }
        }

        if (rule.maxLos !== null && rule.maxLos !== undefined) {
          const maxLos = assertNonNegativeSafeInt(rule.maxLos, 'rule.maxLos');
          if (stayNights > maxLos) {
            pushViolation(
              'max_los',
              stayDate,
              rule,
              `Maximum stay is ${maxLos} night(s); requested ${stayNights}.`,
              { maxLos },
            );
          }
        }
      }
    }

    for (const rule of rules) {
      if (rule.cta && ruleMatchesDateAndScope(rule, checkInDate, scope)) {
        pushViolation(
          'cta',
          checkInDate,
          rule,
          `Closed to arrival on ${checkInDate}.`,
        );
      }
      if (rule.ctd && ruleMatchesDateAndScope(rule, checkOutDate, scope)) {
        pushViolation(
          'ctd',
          checkOutDate,
          rule,
          `Closed to departure on ${checkOutDate}.`,
        );
      }
    }

    return {
      allowed: violations.length === 0,
      stayNights,
      violations,
    };
  }

  /**
   * Preview the cancellation fee and refund from tiered cancellation brackets.
   * Tiers match inclusive days-before-check-in bounds; days are computed from
   * `cancellationDate` to `checkInDate` and clamped at 0 for same-day/late
   * cancellations. Unmatched windows default to non-refundable (full fee).
   */
  previewCancellation(
    input: HotelCancellationPreviewInput,
  ): HotelCancellationPreview {
    const checkInDate = normalizeDate(input.checkInDate, 'checkInDate');
    const checkOutDate = normalizeDate(input.checkOutDate, 'checkOutDate');
    const cancellationDate = normalizeDate(
      input.cancellationDate,
      'cancellationDate',
    );
    const stayNights = computeStayNights(checkInDate, checkOutDate);
    const daysBeforeCheckIn = Math.max(
      0,
      diffDaysBetween(cancellationDate, checkInDate),
    );

    const totalAmountPaise = assertNonNegativeSafeInt(
      input.totalAmountPaise,
      'totalAmountPaise',
    );
    const paidAmountPaise =
      input.paidAmountPaise === undefined || input.paidAmountPaise === null
        ? totalAmountPaise
        : assertNonNegativeSafeInt(input.paidAmountPaise, 'paidAmountPaise');

    const tiers = input.tiers ?? [];
    for (const tier of tiers) {
      assertNonNegativeSafeInt(
        tier.minDaysBeforeCheckIn,
        'tier.minDaysBeforeCheckIn',
      );
      if (
        tier.maxDaysBeforeCheckIn !== null &&
        tier.maxDaysBeforeCheckIn !== undefined
      ) {
        assertNonNegativeSafeInt(
          tier.maxDaysBeforeCheckIn,
          'tier.maxDaysBeforeCheckIn',
        );
        if (tier.maxDaysBeforeCheckIn < tier.minDaysBeforeCheckIn) {
          throw new RangeError(
            'tier.maxDaysBeforeCheckIn must be >= tier.minDaysBeforeCheckIn.',
          );
        }
      }
    }

    const matches = tiers
      .map((tier, index) => ({ tier, index }))
      .filter(({ tier }) => {
        const max = tier.maxDaysBeforeCheckIn;
        return (
          daysBeforeCheckIn >= tier.minDaysBeforeCheckIn &&
          (max === null || max === undefined || daysBeforeCheckIn <= max)
        );
      })
      .sort((a, b) => {
        const minDiff =
          b.tier.minDaysBeforeCheckIn - a.tier.minDaysBeforeCheckIn;
        if (minDiff !== 0) return minDiff;
        const aMax = a.tier.maxDaysBeforeCheckIn ?? Number.POSITIVE_INFINITY;
        const bMax = b.tier.maxDaysBeforeCheckIn ?? Number.POSITIVE_INFINITY;
        if (aMax !== bMax) return aMax - bMax;
        return a.index - b.index;
      });

    const matched = matches[0] ?? null;
    let feePaise: number;
    if (!matched) {
      // No bracket covers this window: default to non-refundable.
      feePaise = totalAmountPaise;
    } else {
      const tier = matched.tier;
      if (
        tier.refundPercentageBps !== null &&
        tier.refundPercentageBps !== undefined
      ) {
        const refundBps = assertBps(
          tier.refundPercentageBps,
          'tier.refundPercentageBps',
          0,
          10000,
        );
        const refundable = multiplyByBpsFactor(
          totalAmountPaise,
          refundBps,
          'cancellation refundable amount',
        );
        feePaise = totalAmountPaise - refundable;
      } else if (
        tier.feeFlatPaise !== null &&
        tier.feeFlatPaise !== undefined
      ) {
        const flatFee = assertNonNegativeSafeInt(
          tier.feeFlatPaise,
          'tier.feeFlatPaise',
        );
        feePaise = Math.min(totalAmountPaise, flatFee);
      } else if (
        tier.feePercentageBps !== null &&
        tier.feePercentageBps !== undefined
      ) {
        const feeBps = assertBps(
          tier.feePercentageBps,
          'tier.feePercentageBps',
          0,
          10000,
        );
        const computed = multiplyByBpsFactor(
          totalAmountPaise,
          feeBps,
          'cancellation fee',
        );
        feePaise = Math.min(totalAmountPaise, computed);
      } else if (
        tier.retentionNights !== null &&
        tier.retentionNights !== undefined
      ) {
        const retentionNights = assertNonNegativeSafeInt(
          tier.retentionNights,
          'tier.retentionNights',
        );
        const retained = Math.min(stayNights, retentionNights);
        if (retained === 0) {
          feePaise = 0;
        } else if (retained >= stayNights) {
          feePaise = totalAmountPaise;
        } else {
          feePaise = toSafePaise(
            roundHalfUpRatio(
              BigInt(totalAmountPaise) * BigInt(retained),
              BigInt(stayNights),
            ),
            'cancellation fee',
          );
        }
      } else {
        feePaise = 0;
      }
    }

    feePaise = Math.max(0, Math.min(totalAmountPaise, feePaise));
    const refundableAmountPaise = totalAmountPaise - feePaise;
    const refundPaise = Math.min(
      Math.max(0, paidAmountPaise - feePaise),
      refundableAmountPaise,
    );
    const additionalDuePaise = Math.max(0, feePaise - paidAmountPaise);

    return {
      checkInDate,
      checkOutDate,
      cancellationDate,
      stayNights,
      daysBeforeCheckIn,
      matchedTierIndex: matched ? matched.index : null,
      matchedTier: matched ? matched.tier : null,
      totalAmountPaise,
      paidAmountPaise,
      feePaise,
      refundableAmountPaise,
      refundPaise,
      additionalDuePaise,
      isRefundable: refundableAmountPaise > 0,
    };
  }
}
