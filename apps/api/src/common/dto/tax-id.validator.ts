import { ValidateBy, type ValidationOptions } from 'class-validator';
import { isAcceptableTaxId } from '../tax.util.js';

/**
 * Passes for empty values and non-GSTIN-shaped tax IDs (PAN, foreign IDs);
 * rejects 15-character GSTIN-shaped values that fail GSTIN format.
 * Pair with `@IsOptional()` so omitted/null values are skipped entirely.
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
        'taxId must be a valid GSTIN when a 15-character GSTIN-style ID is entered',
    },
  );
}
