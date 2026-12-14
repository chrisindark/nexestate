function serializeCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  let str: string;
  if (value instanceof Date) {
    str = value.toISOString();
  } else if (
    typeof value === 'string' ||
    typeof value === 'number' ||
    typeof value === 'boolean' ||
    typeof value === 'bigint'
  ) {
    str = String(value);
  } else {
    str = JSON.stringify(value);
  }
  // Spreadsheet formula injection: a cell whose first non-space character
  // is =, +, -, @, | or % is executed as a formula by Excel/Sheets. The
  // export is opened by the workspace owner, but values are member-entered,
  // so neutralize such cells with a leading apostrophe.
  const firstChar = str.trimStart().charAt(0);
  if (typeof value === 'string' && '=+-@|%'.includes(firstChar)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replaceAll('"', '""')}"`;
  }
  return str;
}

export function rowsToCsv(
  rows: Array<Record<string, unknown>>,
  columns?: string[],
): string {
  const headers =
    columns && columns.length > 0
      ? columns
      : rows.length > 0
        ? Object.keys(rows[0]!)
        : [];
  if (headers.length === 0) return '';

  const lines = [headers.map((h) => serializeCell(h)).join(',')];
  for (const row of rows) {
    lines.push(headers.map((col) => serializeCell(row[col])).join(','));
  }
  return `${lines.join('\r\n')}\r\n`;
}
