import { BadRequestException } from '@nestjs/common';
import { inflateRawSync } from 'node:zlib';
import { createZipArchive } from '../exports/zip.util.js';
import { normalizeCsvHeader, parseCsvTable } from './csv.util.js';

export interface TabularRecord {
  rowNumber: number;
  values: Record<string, string>;
}

export interface XlsxSheetInput {
  name: string;
  headers: string[];
  rows: Array<Array<string | number | boolean | null | undefined>>;
}

export interface ParsedXlsxResult {
  sheetName: string;
  table: string[][];
}

export interface ParsedTabularRecordsResult {
  format: 'csv' | 'xlsx';
  sheetName?: string;
  headers: string[];
  records: TabularRecord[];
}

const DEFAULT_MAX_ROWS = 5000;
const MAX_XML_ENTRY_BYTES = 16 * 1024 * 1024; // 16 MiB uncompressed XML guard
const MAX_ZIP_ENTRIES = 64;
const MAX_TOTAL_UNCOMPRESSED_BYTES = 32 * 1024 * 1024; // aggregate inflation guard
const MAX_COLUMNS = 256;
const ZIP_EOCD_SIG = 0x06054b50;
const ZIP_CD_SIG = 0x02014b50;
const ZIP_LOCAL_SIG = 0x04034b50;

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function unescapeXml(value: string): string {
  return value.replace(
    /&(#x[0-9a-fA-F]+|#[0-9]+|amp|lt|gt|quot|apos);/g,
    (_full, entity: string) => {
      if (entity === 'amp') return '&';
      if (entity === 'lt') return '<';
      if (entity === 'gt') return '>';
      if (entity === 'quot') return '"';
      if (entity === 'apos') return "'";
      if (entity.startsWith('#x') || entity.startsWith('#X')) {
        const code = Number.parseInt(entity.slice(2), 16);
        return Number.isFinite(code) && code >= 0 && code <= 0x10ffff
          ? String.fromCodePoint(code)
          : '';
      }
      if (entity.startsWith('#')) {
        const code = Number.parseInt(entity.slice(1), 10);
        return Number.isFinite(code) && code >= 0 && code <= 0x10ffff
          ? String.fromCodePoint(code)
          : '';
      }
      return '';
    },
  );
}

export function escapeCsvCell(
  value: string | number | boolean | null | undefined,
): string {
  if (value === null || value === undefined) return '';
  const text = String(value);
  if (
    text.includes(',') ||
    text.includes('"') ||
    text.includes('\n') ||
    text.includes('\r')
  ) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

export function buildCsvText(
  headers: string[],
  rows: Array<Array<string | number | boolean | null | undefined>>,
): string {
  const lines = [headers.map((h) => escapeCsvCell(h)).join(',')];
  for (const row of rows) {
    lines.push(headers.map((_, idx) => escapeCsvCell(row[idx])).join(','));
  }
  return lines.join('\r\n');
}

function colIndexToLetters(index: number): string {
  let n = index + 1;
  let out = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

function colLettersToIndex(letters: string): number {
  let idx = 0;
  const upper = letters.toUpperCase();
  for (let i = 0; i < upper.length; i += 1) {
    const code = upper.charCodeAt(i);
    if (code < 65 || code > 90) break;
    idx = idx * 26 + (code - 64);
  }
  return Math.max(0, idx - 1);
}

function sanitizeSheetName(name: string, fallbackIndex: number): string {
  const cleaned = name
    .replace(/[\\/*?:[\]]/g, ' ')
    .trim()
    .slice(0, 31);
  return cleaned || `Sheet${fallbackIndex}`;
}

/**
 * Generates a standard OOXML (.xlsx) workbook using zero third-party deps
 * via Node's built-in ZIP builder (`createZipArchive`). Uses `inlineStr` cells
 * so leading zeros (pincodes, phone numbers, EAN barcodes) are preserved intact.
 */
export function buildXlsxBuffer(
  sheets: XlsxSheetInput[],
  now: Date = new Date(),
): Buffer {
  if (sheets.length === 0) {
    throw new BadRequestException('At least one worksheet is required.');
  }

  const normalizedSheets = sheets.map((s, idx) => ({
    name: sanitizeSheetName(s.name, idx + 1),
    headers: s.headers,
    rows: s.rows,
  }));

  const entries: Array<{ name: string; data: string }> = [
    {
      name: '[Content_Types].xml',
      data:
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
        `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
        `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
        `<Default Extension="xml" ContentType="application/xml"/>` +
        `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
        `<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>` +
        normalizedSheets
          .map(
            (_, idx) =>
              `<Override PartName="/xl/worksheets/sheet${idx + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
          )
          .join('') +
        `</Types>`,
    },
    {
      name: '_rels/.rels',
      data:
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
        `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
        `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>` +
        `</Relationships>`,
    },
    {
      name: 'xl/workbook.xml',
      data:
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
        `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
        `<sheets>` +
        normalizedSheets
          .map(
            (sheet, idx) =>
              `<sheet name="${escapeXml(sheet.name)}" sheetId="${idx + 1}" r:id="rId${idx + 1}"/>`,
          )
          .join('') +
        `</sheets>` +
        `</workbook>`,
    },
    {
      name: 'xl/_rels/workbook.xml.rels',
      data:
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
        `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
        normalizedSheets
          .map(
            (_, idx) =>
              `<Relationship Id="rId${idx + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${idx + 1}.xml"/>`,
          )
          .join('') +
        `<Relationship Id="rId${normalizedSheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
        `</Relationships>`,
    },
    {
      name: 'xl/styles.xml',
      data:
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
        `<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
        `<fonts count="2">` +
        `<font><sz val="11"/><name val="Calibri"/></font>` +
        `<font><b/><sz val="11"/><name val="Calibri"/></font>` +
        `</fonts>` +
        `<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>` +
        `<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>` +
        `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>` +
        `<cellXfs count="2">` +
        `<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>` +
        `<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>` +
        `</cellXfs>` +
        `</styleSheet>`,
    },
  ];

  normalizedSheets.forEach((sheet, idx) => {
    const allRows = [sheet.headers, ...sheet.rows];
    const rowXml = allRows
      .map((row, rowIndex) => {
        const excelRow = rowIndex + 1;
        const styleAttr = rowIndex === 0 ? ` s="1"` : '';
        const cells = sheet.headers
          .map((_, colIndex) => {
            const val = row[colIndex];
            if (val === null || val === undefined || val === '') {
              return '';
            }
            const ref = `${colIndexToLetters(colIndex)}${excelRow}`;
            if (typeof val === 'number' && Number.isFinite(val)) {
              return `<c r="${ref}"${styleAttr}><v>${val}</v></c>`;
            }
            if (typeof val === 'boolean') {
              return `<c r="${ref}" t="b"${styleAttr}><v>${val ? 1 : 0}</v></c>`;
            }
            const strVal = String(val);
            const preserve = /^\s|\s$/.test(strVal)
              ? ' xml:space="preserve"'
              : '';
            return `<c r="${ref}" t="inlineStr"${styleAttr}><is><t${preserve}>${escapeXml(strVal)}</t></is></c>`;
          })
          .filter(Boolean)
          .join('');
        return `<row r="${excelRow}">${cells}</row>`;
      })
      .join('');

    entries.push({
      name: `xl/worksheets/sheet${idx + 1}.xml`,
      data:
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
        `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
        `<sheetData>${rowXml}</sheetData>` +
        `</worksheet>`,
    });
  });

  return createZipArchive(entries, now);
}

function readZipEntries(buffer: Buffer): Map<string, Buffer> {
  if (buffer.length < 22) {
    throw new BadRequestException('Invalid .xlsx file: archive is too small.');
  }

  // Search backward for EOCD signature
  const minOffset = Math.max(0, buffer.length - 65557);
  let eocdOffset = -1;
  for (let pos = buffer.length - 22; pos >= minOffset; pos -= 1) {
    if (buffer.readUInt32LE(pos) === ZIP_EOCD_SIG) {
      eocdOffset = pos;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new BadRequestException(
      'Invalid .xlsx file: could not locate ZIP directory.',
    );
  }

  const totalEntries = buffer.readUInt16LE(eocdOffset + 10);
  if (totalEntries > MAX_ZIP_ENTRIES) {
    throw new BadRequestException(
      `Invalid .xlsx file: archive has too many entries (${totalEntries}).`,
    );
  }
  const cdOffset = buffer.readUInt32LE(eocdOffset + 16);
  if (cdOffset >= buffer.length) {
    throw new BadRequestException(
      'Invalid .xlsx file: corrupt central directory offset.',
    );
  }

  const entries = new Map<string, Buffer>();
  let totalUncompressed = 0;
  let cursor = cdOffset;

  for (let i = 0; i < totalEntries; i += 1) {
    if (cursor + 46 > buffer.length) break;
    if (buffer.readUInt32LE(cursor) !== ZIP_CD_SIG) {
      throw new BadRequestException(
        'Invalid .xlsx file: corrupt central directory entry.',
      );
    }
    const method = buffer.readUInt16LE(cursor + 10);
    const compressedSize = buffer.readUInt32LE(cursor + 20);
    const uncompressedSize = buffer.readUInt32LE(cursor + 24);
    const nameLen = buffer.readUInt16LE(cursor + 28);
    const extraLen = buffer.readUInt16LE(cursor + 30);
    const commentLen = buffer.readUInt16LE(cursor + 32);
    const localOffset = buffer.readUInt32LE(cursor + 42);

    const nameEnd = cursor + 46 + nameLen;
    if (nameEnd > buffer.length) break;
    const fileName = buffer.toString('utf8', cursor + 46, nameEnd);
    cursor = nameEnd + extraLen + commentLen;

    if (fileName.endsWith('/')) continue;
    if (uncompressedSize > MAX_XML_ENTRY_BYTES) {
      throw new BadRequestException(
        `Spreadsheet entry '${fileName}' exceeds maximum allowed size.`,
      );
    }
    totalUncompressed += uncompressedSize;
    if (totalUncompressed > MAX_TOTAL_UNCOMPRESSED_BYTES) {
      throw new BadRequestException(
        'Spreadsheet expands beyond the maximum allowed total size.',
      );
    }

    if (localOffset + 30 > buffer.length) {
      throw new BadRequestException(
        'Invalid .xlsx file: corrupt local file header.',
      );
    }
    if (buffer.readUInt32LE(localOffset) !== ZIP_LOCAL_SIG) {
      throw new BadRequestException(
        'Invalid .xlsx file: invalid local file signature.',
      );
    }
    const localNameLen = buffer.readUInt16LE(localOffset + 26);
    const localExtraLen = buffer.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > buffer.length) {
      throw new BadRequestException(
        'Invalid .xlsx file: truncated compressed entry.',
      );
    }

    const compressedSlice = buffer.subarray(dataStart, dataEnd);
    let content: Buffer;
    if (method === 0) {
      content = compressedSlice;
    } else if (method === 8) {
      try {
        content = inflateRawSync(compressedSlice, {
          maxOutputLength: MAX_XML_ENTRY_BYTES,
        });
      } catch {
        throw new BadRequestException(
          'Invalid .xlsx file: corrupt compressed data.',
        );
      }
    } else {
      throw new BadRequestException(
        `Unsupported ZIP compression method (${method}) in .xlsx file.`,
      );
    }

    entries.set(fileName.replace(/^\/+/, ''), content);
  }

  return entries;
}

function getAttr(attrText: string, name: string): string | undefined {
  const regex = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`);
  const match = regex.exec(attrText);
  return match ? unescapeXml(match[1] ?? match[2] ?? '') : undefined;
}

function parseSharedStrings(xml: string): string[] {
  const strings: string[] = [];
  const siRegex =
    /<(?:[a-zA-Z0-9_-]+:)?si\b[^>]*>([\s\S]*?)<\/(?:[a-zA-Z0-9_-]+:)?si>/g;
  const tRegex =
    /<(?:[a-zA-Z0-9_-]+:)?t\b[^>]*>([\s\S]*?)<\/(?:[a-zA-Z0-9_-]+:)?t>/g;
  let siMatch: RegExpExecArray | null;
  while ((siMatch = siRegex.exec(xml)) !== null) {
    const inner = siMatch[1];
    let combined = '';
    let tMatch: RegExpExecArray | null;
    tRegex.lastIndex = 0;
    while ((tMatch = tRegex.exec(inner)) !== null) {
      combined += unescapeXml(tMatch[1]);
    }
    strings.push(combined);
  }
  return strings;
}

function resolveWorksheetPaths(
  entries: Map<string, Buffer>,
): Array<{ sheetName: string; sheetPath: string }> {
  const workbookBuf = entries.get('xl/workbook.xml');
  const relsBuf = entries.get('xl/_rels/workbook.xml.rels');

  if (workbookBuf && relsBuf) {
    const workbookXml = workbookBuf.toString('utf8');
    const relsXml = relsBuf.toString('utf8');

    const relTargets = new Map<string, string>();
    const relRegex =
      /<(?:[a-zA-Z0-9_-]+:)?Relationship\b([^>]*?)\/?>(?:<\/(?:[a-zA-Z0-9_-]+:)?Relationship>)?/g;
    let relMatch: RegExpExecArray | null;
    while ((relMatch = relRegex.exec(relsXml)) !== null) {
      const attrs = relMatch[1];
      const id = getAttr(attrs, 'Id');
      const target = getAttr(attrs, 'Target');
      if (id && target) {
        const cleanTarget = target.replace(/^\/+/, '');
        relTargets.set(
          id,
          cleanTarget.startsWith('xl/') ? cleanTarget : `xl/${cleanTarget}`,
        );
      }
    }

    const sheetRegex =
      /<(?:[a-zA-Z0-9_-]+:)?sheet\b([^>]*?)\/?>(?:<\/(?:[a-zA-Z0-9_-]+:)?sheet>)?/g;
    const sheets: Array<{ sheetName: string; sheetPath: string }> = [];
    let sheetMatch: RegExpExecArray | null;
    while ((sheetMatch = sheetRegex.exec(workbookXml)) !== null) {
      const attrs = sheetMatch[1];
      const name = getAttr(attrs, 'name') || 'Sheet1';
      const rId = getAttr(attrs, 'r:id') ?? getAttr(attrs, 'id');
      if (rId && relTargets.has(rId)) {
        const path = relTargets.get(rId)!;
        if (entries.has(path)) {
          sheets.push({ sheetName: name, sheetPath: path });
        }
      }
    }
    if (sheets.length > 0) {
      return sheets;
    }
  }

  const fallback = [...entries.keys()]
    .filter((key) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(key))
    .sort()
    .map((key) => ({ sheetName: 'Sheet1', sheetPath: key }));
  if (fallback.length > 0) {
    return fallback;
  }

  throw new BadRequestException(
    'Invalid .xlsx file: no worksheet XML found inside archive.',
  );
}

export interface ParseXlsxOptions {
  /** Exact worksheet name to parse (case-insensitive); falls back to first. */
  sheetName?: string;
  /**
   * Known import column names. When provided, the worksheet whose header
   * row overlaps most is selected — this skips cover/instruction sheets
   * that spreadsheet exports often place first.
   */
  headerHints?: readonly string[];
}

function parseWorksheetXml(
  sheetXml: string,
  sharedStrings: string[],
  maxRows: number,
  firstRowOnly: boolean,
): string[][] {
  const table: string[][] = [];
  const rowRegex =
    /<(?:[a-zA-Z0-9_-]+:)?row\b[^>]*>([\s\S]*?)<\/(?:[a-zA-Z0-9_-]+:)?row>/g;
  const cellRegex =
    /<(?:[a-zA-Z0-9_-]+:)?c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:[a-zA-Z0-9_-]+:)?c>)/g;
  const vRegex =
    /<(?:[a-zA-Z0-9_-]+:)?v\b[^>]*>([\s\S]*?)<\/(?:[a-zA-Z0-9_-]+:)?v>/;
  const tAllRegex =
    /<(?:[a-zA-Z0-9_-]+:)?t\b[^>]*>([\s\S]*?)<\/(?:[a-zA-Z0-9_-]+:)?t>/g;

  let rowMatch: RegExpExecArray | null;
  while ((rowMatch = rowRegex.exec(sheetXml)) !== null) {
    const rowBody = rowMatch[1];
    const rowCells: string[] = [];
    let sequentialCol = 0;

    let cellMatch: RegExpExecArray | null;
    cellRegex.lastIndex = 0;
    while ((cellMatch = cellRegex.exec(rowBody)) !== null) {
      const attrs = cellMatch[1];
      const cellBody = cellMatch[2] ?? '';
      const refAttr = getAttr(attrs, 'r');
      const colMatch = refAttr ? /^([A-Za-z]+)\d+$/.exec(refAttr) : null;
      const colIdx = colMatch ? colLettersToIndex(colMatch[1]) : sequentialCol;
      sequentialCol = colIdx + 1;
      if (colIdx >= MAX_COLUMNS) {
        if (firstRowOnly) break;
        throw new BadRequestException(
          `Spreadsheet exceeds maximum limit of ${MAX_COLUMNS} columns per upload.`,
        );
      }

      const cellType = getAttr(attrs, 't') ?? '';
      let value = '';

      if (cellType === 'inlineStr') {
        let tMatch: RegExpExecArray | null;
        tAllRegex.lastIndex = 0;
        while ((tMatch = tAllRegex.exec(cellBody)) !== null) {
          value += unescapeXml(tMatch[1]);
        }
      } else {
        const vMatch = vRegex.exec(cellBody);
        const rawVal = vMatch ? unescapeXml(vMatch[1]) : '';
        if (cellType === 's') {
          const idx = Number.parseInt(rawVal, 10);
          value =
            Number.isFinite(idx) && idx >= 0 && idx < sharedStrings.length
              ? sharedStrings[idx]
              : '';
        } else if (cellType === 'b') {
          value =
            rawVal === '1' || rawVal.toLowerCase() === 'true'
              ? 'true'
              : 'false';
        } else {
          value = rawVal;
        }
      }

      rowCells[colIdx] = value.trim();
    }

    for (let i = 0; i < rowCells.length; i += 1) {
      if (rowCells[i] === undefined) rowCells[i] = '';
    }

    if (rowCells.some((cell) => cell !== '')) {
      table.push(rowCells);
      if (firstRowOnly) return table;
      if (table.length > maxRows + 1) {
        throw new BadRequestException(
          `Spreadsheet exceeds maximum limit of ${maxRows} data rows per upload.`,
        );
      }
    }
  }

  return table;
}

export function parseXlsxBuffer(
  buffer: Buffer,
  maxRows: number = DEFAULT_MAX_ROWS,
  options: ParseXlsxOptions = {},
): ParsedXlsxResult {
  const entries = readZipEntries(buffer);
  const sharedBuf = entries.get('xl/sharedStrings.xml');
  const sharedStrings = sharedBuf
    ? parseSharedStrings(sharedBuf.toString('utf8'))
    : [];

  const sheets = resolveWorksheetPaths(entries);
  let chosen = sheets[0];

  if (options.sheetName) {
    const wanted = options.sheetName.trim().toLowerCase();
    chosen =
      sheets.find((s) => s.sheetName.trim().toLowerCase() === wanted) ?? chosen;
  } else if (options.headerHints && options.headerHints.length > 0) {
    const hints = new Set(
      options.headerHints.map(normalizeCsvHeader).filter(Boolean),
    );
    let bestScore = -1;
    for (const sheet of sheets) {
      const xml = entries.get(sheet.sheetPath)?.toString('utf8') ?? '';
      const firstRow =
        parseWorksheetXml(xml, sharedStrings, maxRows, true)[0] ?? [];
      const score = firstRow
        .map(normalizeCsvHeader)
        .filter((h) => hints.has(h)).length;
      if (score > bestScore) {
        bestScore = score;
        chosen = sheet;
      }
    }
  }

  const sheetXml = entries.get(chosen.sheetPath)?.toString('utf8') ?? '';
  return {
    sheetName: chosen.sheetName,
    table: parseWorksheetXml(sheetXml, sharedStrings, maxRows, false),
  };
}

function tableToRecords(
  table: string[][],
  maxRows: number,
): { headers: string[]; records: TabularRecord[] } {
  if (table.length < 2) {
    return {
      headers: table[0]?.map(normalizeCsvHeader).filter(Boolean) ?? [],
      records: [],
    };
  }
  if (table.length - 1 > maxRows) {
    throw new BadRequestException(
      `Import file exceeds maximum limit of ${maxRows} data rows per upload.`,
    );
  }

  const headers = table[0].map(normalizeCsvHeader);
  if (headers.length > MAX_COLUMNS) {
    throw new BadRequestException(
      `Import file exceeds maximum limit of ${MAX_COLUMNS} columns per upload.`,
    );
  }
  const records: TabularRecord[] = [];
  for (let i = 1; i < table.length; i += 1) {
    const row = table[i];
    const values: Record<string, string> = {};
    for (let col = 0; col < headers.length; col += 1) {
      const key = headers[col];
      if (!key) continue;
      values[key] = (row[col] ?? '').trim();
    }
    records.push({ rowNumber: i + 1, values });
  }
  return {
    headers: headers.filter(Boolean),
    records,
  };
}

export function parseXlsxRecords(
  buffer: Buffer,
  maxRows: number = DEFAULT_MAX_ROWS,
  options: ParseXlsxOptions = {},
): { sheetName: string; headers: string[]; records: TabularRecord[] } {
  const { sheetName, table } = parseXlsxBuffer(buffer, maxRows, options);
  const { headers, records } = tableToRecords(table, maxRows);
  return { sheetName, headers, records };
}

export function parseTabularRecords(input: {
  format?: 'csv' | 'xlsx';
  csvText?: string;
  xlsxBase64?: string;
  maxRows?: number;
  headerHints?: readonly string[];
}): ParsedTabularRecordsResult {
  const maxRows = input.maxRows ?? DEFAULT_MAX_ROWS;
  const format =
    input.format ??
    (input.xlsxBase64 && input.xlsxBase64.trim().length > 0 ? 'xlsx' : 'csv');

  if (format === 'xlsx') {
    const raw = input.xlsxBase64?.trim();
    if (!raw) {
      throw new BadRequestException(
        'Provide xlsxBase64 content when importing an Excel (.xlsx) file.',
      );
    }
    const base64Payload = raw.includes(',') ? raw.split(',')[1] : raw;
    const buffer = Buffer.from(base64Payload, 'base64');
    if (buffer.length === 0) {
      throw new BadRequestException('Uploaded Excel (.xlsx) file is empty.');
    }
    const { sheetName, headers, records } = parseXlsxRecords(buffer, maxRows, {
      headerHints: input.headerHints,
    });
    return { format: 'xlsx', sheetName, headers, records };
  }

  const csvText = input.csvText;
  if (!csvText || !csvText.trim()) {
    throw new BadRequestException(
      'Provide csvText content when importing a CSV/TSV file.',
    );
  }
  const table = parseCsvTable(csvText);
  const { headers, records } = tableToRecords(table, maxRows);
  return { format: 'csv', headers, records };
}
