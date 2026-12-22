import type { WeightedBarcodeMode } from '../common/types.js';

export interface WeightedBarcodeRuleConfig {
  enabled: boolean;
  prefix: string;
  mode: WeightedBarcodeMode;
  itemCodeDigits: number;
  valueDigits: number;
}

export interface ParsedWeightedBarcode {
  itemCode: string;
  mode: WeightedBarcodeMode;
  rawValue: number;
  weightGrams?: number;
  weightKg?: number;
  overridePricePaise?: number;
}

/**
 * Parses EAN-13 scale/price-embedded barcodes such as `21IIIIWWWWWC`:
 *   prefix (2-3 digits) + itemCode (itemCodeDigits) + embedded value (valueDigits) + check digit (1).
 * Returns null if the rule is disabled, prefix doesn't match, length doesn't match,
 * or the EAN check digit fails.
 */
export function parseWeightedBarcode(
  rawBarcode: string,
  rule: WeightedBarcodeRuleConfig | null | undefined,
): ParsedWeightedBarcode | null {
  if (!rule || !rule.enabled) return null;
  const code = rawBarcode.trim();
  if (!/^\d+$/.test(code)) return null;
  const expectedLength =
    rule.prefix.length + rule.itemCodeDigits + rule.valueDigits + 1;
  if (code.length !== expectedLength) return null;
  if (!code.startsWith(rule.prefix)) return null;

  // Verify EAN-13/variable-length GS1 mod-10 check digit
  let sum = 0;
  for (let i = 0; i < code.length - 1; i++) {
    const digit = Number(code[i]);
    const weight = (code.length - 1 - i) % 2 === 1 ? 3 : 1;
    sum += digit * weight;
  }
  const checkDigit = (10 - (sum % 10)) % 10;
  if (checkDigit !== Number(code[code.length - 1])) {
    return null;
  }

  const itemStart = rule.prefix.length;
  const itemEnd = itemStart + rule.itemCodeDigits;
  const valueEnd = itemEnd + rule.valueDigits;
  const itemCode = code.slice(itemStart, itemEnd);
  const rawValue = Number.parseInt(code.slice(itemEnd, valueEnd), 10);

  if (rule.mode === 'weight_grams') {
    return {
      itemCode,
      mode: 'weight_grams',
      rawValue,
      weightGrams: rawValue,
      weightKg: rawValue / 1000,
    };
  }
  return {
    itemCode,
    mode: 'price_paise',
    rawValue,
    overridePricePaise: rawValue,
  };
}
