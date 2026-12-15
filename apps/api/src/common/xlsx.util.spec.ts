import { describe, expect, it } from 'vitest';
import { createZipArchive } from '../exports/zip.util.js';
import {
  buildCsvText,
  buildXlsxBuffer,
  parseTabularRecords,
  parseXlsxRecords,
} from './xlsx.util.js';

describe('xlsx.util (zero-dependency CSV + OOXML round-trip)', () => {
  it('round-trips headers, leading zeros, special characters, numbers, and booleans through XLSX', () => {
    const headers = ['name', 'pincode', 'floor_number', 'active', 'notes'];
    const rows = [
      ['Palm Grove & Sons', '056001', 0, true, 'Corner "Shop" <G-01>'],
      ['Sunrise Heights', '560038', 2, false, ''],
    ];

    const buf = buildXlsxBuffer([{ name: 'Properties', headers, rows }]);
    const parsed = parseXlsxRecords(buf);

    expect(parsed.sheetName).toBe('Properties');
    expect(parsed.headers).toEqual(headers);
    expect(parsed.records).toHaveLength(2);
    expect(parsed.records[0]).toEqual({
      rowNumber: 2,
      values: {
        name: 'Palm Grove & Sons',
        pincode: '056001',
        floor_number: '0',
        active: 'true',
        notes: 'Corner "Shop" <G-01>',
      },
    });
    expect(parsed.records[1]).toEqual({
      rowNumber: 3,
      values: {
        name: 'Sunrise Heights',
        pincode: '560038',
        floor_number: '2',
        active: 'false',
        notes: '',
      },
    });
  });

  it('parses sharedStrings.xml rich-text runs and sparse column coordinates created by Excel/LibreOffice', () => {
    const xlsx = createZipArchive([
      {
        name: 'xl/sharedStrings.xml',
        data:
          `<?xml version="1.0" encoding="UTF-8"?>` +
          `<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
          `<si><t>Name</t></si>` +
          `<si><t>City</t></si>` +
          `<si><r><t>Ben</t></r><r><t>galuru</t></r></si>` +
          `</sst>`,
      },
      {
        name: 'xl/workbook.xml',
        data: `<workbook><sheets><sheet name="Tenants" sheetId="1" r:id="rId1"/></sheets></workbook>`,
      },
      {
        name: 'xl/_rels/workbook.xml.rels',
        data: `<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>`,
      },
      {
        name: 'xl/worksheets/sheet1.xml',
        data:
          `<worksheet><sheetData>` +
          `<row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="s"><v>1</v></c></row>` +
          `<row r="2"><c r="A2" t="inlineStr"><is><t>Aarav</t></is></c><c r="C2" t="s"><v>2</v></c></row>` +
          `</sheetData></worksheet>`,
      },
    ]);

    const parsed = parseTabularRecords({
      format: 'xlsx',
      xlsxBase64: `data:application/vnd.openxmlformats-officedocument.spreadsheetml.sheet;base64,${xlsx.toString('base64')}`,
    });

    expect(parsed.sheetName).toBe('Tenants');
    expect(parsed.headers).toEqual(['name', 'city']);
    expect(parsed.records).toEqual([
      {
        rowNumber: 2,
        values: { name: 'Aarav', city: 'Bengaluru' },
      },
    ]);
  });

  it('round-trips CSV with commas and quotes identically', () => {
    const csv = buildCsvText(
      ['name', 'address_line1'],
      [['Metro Tower', '12, MG Road, "East Wing"']],
    );
    const parsed = parseTabularRecords({ format: 'csv', csvText: csv });
    expect(parsed.format).toBe('csv');
    expect(parsed.records[0].values).toEqual({
      name: 'Metro Tower',
      address_line1: '12, MG Road, "East Wing"',
    });
  });

  it('rejects malformed xlsx payloads cleanly', () => {
    expect(() =>
      parseTabularRecords({
        format: 'xlsx',
        xlsxBase64: Buffer.from('not-a-zip').toString('base64'),
      }),
    ).toThrow(/Invalid \.xlsx file/);
  });

  it('selects the data sheet by header overlap instead of a cover sheet', () => {
    const buf = buildXlsxBuffer([
      {
        name: 'Cover',
        headers: ['Welcome to Nexestate imports'],
        rows: [['Follow the steps in the guide before uploading.']],
      },
      {
        name: 'Properties',
        headers: ['name', 'pincode'],
        rows: [['Alpha Meadows', '560001']],
      },
    ]);

    const parsed = parseTabularRecords({
      format: 'xlsx',
      xlsxBase64: buf.toString('base64'),
      headerHints: ['name', 'address_line1', 'city', 'state', 'pincode'],
    });

    expect(parsed.sheetName).toBe('Properties');
    expect(parsed.records).toHaveLength(1);
    expect(parsed.records[0].values).toEqual({
      name: 'Alpha Meadows',
      pincode: '560001',
    });
  });

  it('rejects archives with excessive entry counts before inflating', () => {
    const entries = Array.from({ length: 65 }, (_, i) => ({
      name: `xl/worksheets/sheet${i + 1}.xml`,
      data: '<worksheet/>',
    }));
    const buf = createZipArchive(entries);

    expect(() => parseXlsxRecords(buf)).toThrow(/too many entries/);
  });
});
