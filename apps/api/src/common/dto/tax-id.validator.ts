import { ValidateBy, type ValidationOptions } from 'class-validator';
import { isAcceptableTaxId, isValidGstin } from '../tax.util.js';

/**
 * Passes for empty values and non-GSTIN-shaped tax IDs (PAN, foreign IDs);
 * rejects 15-character GSTIN-shaped values that fail GSTIN format or the
 * mod-36 check digit. Pair with `@IsOptional()` so omitted/null values are skipped.
 */
export function IsAcceptableTaxId(validationOptions?: ValidationOptions) {
  return ValidateBy(
    {
      name: 'isAcceptableTaxId',
      validator: {
        validate(value: unknown): boolean {
          if (typeof value !== 'string') return true;
          return isAcceptableTaxId(value);
        },
      },
    },
    validationOptions ?? {
      message:
        'taxId must be a valid GSTIN (including check digit) when a 15-character GSTIN-style ID is entered',
    },
  );
}

/**
 * Strictly validates a 15-character Indian GSTIN including its mod-36 check digit.
 * Pair with `@IsOptional()` for nullable fields.
 */
export function IsValidGstin(validationOptions?: ValidationOptions) {
  return ValidateBy(
    {
      name: 'isValidGstin',
      validator: {
        validate(value: unknown): boolean {
          if (typeof value !== 'string') return false;
          const trimmed = value.trim();
          if (trimmed === '') return true;
          return isValidGstin(trimmed);
        },
      },
    },
    validationOptions ?? {
      message: 'Invalid 15-character GSTIN format or check digit',
    },
  );
}
