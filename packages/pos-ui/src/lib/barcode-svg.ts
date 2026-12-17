/**
 * Zero-dependency ISO/IEC 15417 (Code 128B) & GS1 EAN-13 barcode module encoder.
 * Outputs contiguous <rect> specs (merged dark runs) with quiet zones so
 * laser/CCD and smartphone camera scanners read printed labels cleanly.
 */

// Standard Code 128 symbol bar/space widths (indices 0..105 sum to 11; 106 = STOP, sums to 13).
export const CODE128_PATTERNS: readonly string[] = [
  '212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312', '132212', '221213',
  '221312', '231212', '112232', '122132', '122231', '113222', '123122', '123221', '223211', '221132',
  '221231', '213212', '223112', '312131', '311222', '321122', '321221', '312212', '322112', '322211',
  '212123', '212321', '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313',
  '231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121', '313121', '211331',
  '231131', '213113', '213311', '213131', '311123', '311321', '331121', '312113', '312311', '332111',
  '314111', '221411', '431111', '111224', '111422', '121124', '121421', '141122', '141221', '112214',
  '112412', '122114', '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111',
  '111242', '121142', '121241', '114212', '124112', '124211', '411212', '421112', '421211', '212141',
  '214121', '412121', '111143', '111341', '131141', '114113', '114311', '411113', '411311', '113141',
  '114131', '311141', '411131', '211412', '211214', '211232', '2331112',
];

const EAN13_PARITY = [
  'LLLLLL',
  'LLGLGG',
  'LLGGLG',
  'LLGGGL',
  'LGLLGG',
  'LGGLLG',
  'LGGGLL',
  'LGLGLG',
  'LGLGGL',
  'LGGLGL',
] as const;

const EAN13_L = [
  '0001101',
  '0011001',
  '0010011',
  '0111101',
  '0100011',
  '0110001',
  '0101111',
  '0111011',
  '0110111',
  '0001011',
] as const;

const EAN13_G = [
  '0100111',
  '0110011',
  '0011011',
  '0100001',
  '0011101',
  '0111001',
  '0000101',
  '0010001',
  '0001001',
  '0010111',
] as const;

const EAN13_R = [
  '1110010',
  '1100110',
  '1101100',
  '1000010',
  '1011100',
  '1001110',
  '1010000',
  '1000100',
  '1001000',
  '1110100',
] as const;

export type BarcodeSymbology = 'EAN13' | 'CODE128';

export interface BarcodeSvgSpec {
  symbology: BarcodeSymbology;
  value: string;
  totalModules: number;
  bars: Array<{ x: number; width: number }>;
}

export function isValidEan13(raw: string): boolean {
  if (!/^\d{13}$/.test(raw)) return false;
  let sum = 0;
  for (let i = 0; i < 12; i += 1) {
    const digit = Number(raw[i]);
    sum += i % 2 === 0 ? digit : digit * 3;
  }
  const expectedCheck = (10 - (sum % 10)) % 10;
  return expectedCheck === Number(raw[12]);
}

function patternToBits(pattern: string): string {
  let out = '';
  for (let i = 0; i < pattern.length; i += 1) {
    const width = Number(pattern[i]);
    out += (i % 2 === 0 ? '1' : '0').repeat(width);
  }
  return out;
}

function bitsToBars(bits: string, quietModules = 10): BarcodeSvgSpec['bars'] {
  const bars: Array<{ x: number; width: number }> = [];
  let i = 0;
  while (i < bits.length) {
    if (bits[i] === '1') {
      const start = i;
      while (i < bits.length && bits[i] === '1') {
        i += 1;
      }
      bars.push({ x: quietModules + start, width: i - start });
    } else {
      i += 1;
    }
  }
  return bars;
}

export function encodeEan13Bits(code: string): string {
  const firstDigit = Number(code[0]);
  const parity = EAN13_PARITY[firstDigit];
  let bits = '101'; // left guard
  for (let i = 1; i <= 6; i += 1) {
    const d = Number(code[i]);
    bits += parity[i - 1] === 'L' ? EAN13_L[d] : EAN13_G[d];
  }
  bits += '01010'; // center guard
  for (let i = 7; i <= 12; i += 1) {
    bits += EAN13_R[Number(code[i])];
  }
  bits += '101'; // right guard
  return bits;
}

export function encodeCode128BBits(raw: string): string {
  const sanitized = raw.replace(/[^\x20-\x7e]/g, '').slice(0, 48) || '0000';
  const startCode = 104; // Start Code B
  let checksum = startCode;
  let bits = patternToBits(CODE128_PATTERNS[startCode]);

  for (let i = 0; i < sanitized.length; i += 1) {
    const value = sanitized.charCodeAt(i) - 32;
    checksum += value * (i + 1);
    bits += patternToBits(CODE128_PATTERNS[value]);
  }

  const checkSymbol = checksum % 103;
  bits += patternToBits(CODE128_PATTERNS[checkSymbol]);
  bits += patternToBits(CODE128_PATTERNS[106]); // STOP
  return bits;
}

export function buildBarcodeSvgSpec(rawCode: string): BarcodeSvgSpec {
  const value = rawCode.trim();
  const quietModules = 10;

  if (isValidEan13(value)) {
    const bits = encodeEan13Bits(value);
    return {
      symbology: 'EAN13',
      value,
      totalModules: bits.length + quietModules * 2,
      bars: bitsToBars(bits, quietModules),
    };
  }

  const cleanValue = value.replace(/[^\x20-\x7e]/g, '').slice(0, 48) || '0000';
  const bits = encodeCode128BBits(cleanValue);
  return {
    symbology: 'CODE128',
    value: cleanValue,
    totalModules: bits.length + quietModules * 2,
    bars: bitsToBars(bits, quietModules),
  };
}
