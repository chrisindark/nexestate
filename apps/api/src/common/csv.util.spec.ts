import { describe, expect, it } from 'vitest';
import {
  cleanOpenFoodFactsCategory,
  firstPresentValue,
  normalizeCsvHeader,
  parseCsvRecords,
  parseCsvTable,
} from './csv.util.js';

describe('CSV parsing with csv-parse', () => {
  it('keeps quoted commas, escaped quotes and embedded newlines', () => {
    const rows = parseCsvTable(
      'barcode,name\n8901,"Test, ""Special""\nPack"\n8902,Plain\n',
    );

    expect(rows).toEqual([
      ['barcode', 'name'],
      ['8901', 'Test, "Special"\nPack'],
      ['8902', 'Plain'],
    ]);
  });

  it('strips BOM, handles CRLF and auto-detects TSV', () => {
    expect(
      parseCsvTable('\uFEFFname\tcategory\r\nFirst\tSnacks\r\n\r\n'),
    ).toEqual([
      ['name', 'category'],
      ['First', 'Snacks'],
    ]);
  });

  it('drops empty rows and tolerates ragged rows', () => {
    expect(parseCsvTable('a,b,c\n1,2\n,,\n3,4,5\n')).toEqual([
      ['a', 'b', 'c'],
      ['1', '2'],
      ['3', '4', '5'],
    ]);
  });

  it('normalizes headers and maps records with row numbers', () => {
    const records = parseCsvRecords(
      'Product Name,Bar Code,Extra\nAlpha,8901,ignored\n\nBeta,8902,ignored\n',
    );

    expect(records).toEqual([
      {
        rowNumber: 2,
        values: {
          product_name: 'Alpha',
          bar_code: '8901',
          extra: 'ignored',
        },
      },
      {
        rowNumber: 3,
        values: {
          product_name: 'Beta',
          bar_code: '8902',
          extra: 'ignored',
        },
      },
    ]);
  });
});

describe('CSV domain helpers (unchanged)', () => {
  it('normalizes headers and picks the first present value', () => {
    expect(normalizeCsvHeader(' HSN/SAC Code ')).toBe('hsn_sac_code');
    expect(firstPresentValue({ code: '', ean: '8901' }, ['code', 'ean'])).toBe(
      '8901',
    );
  });

  it('keeps the leaf of an Open Food Facts category path', () => {
    expect(cleanOpenFoodFactsCategory('en:snacks, en:sweet-snacks')).toBe(
      'sweet snacks',
    );
  });
});
