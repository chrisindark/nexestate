import type { PrintableReceipt } from '@nexestate/types';

export type PrinterTransport = 'browser' | 'web_serial' | 'escpos_bridge';

export interface PosPrinterConfig {
  transport: PrinterTransport;
  paperWidthMm: 58 | 80;
  baudRate: 9600 | 38400 | 115200;
  bridgeUrl: string;
  autoKickOnCash: boolean;
}

export const DEFAULT_PRINTER_CONFIG: PosPrinterConfig = {
  transport: 'browser',
  paperWidthMm: 80,
  baudRate: 9600,
  bridgeUrl: 'http://127.0.0.1:9100/print',
  autoKickOnCash: true,
};

const PRINTER_CONFIG_STORAGE_KEY = 'nexestate.pos.printer.v1';

/** Standard ESC/POS drawer kick command (ESC p m t1 t2 — pin 2, 50ms/500ms pulse). */
export const ESC_POS_DRAWER_KICK_BYTES = new Uint8Array([
  0x1b, 0x70, 0x00, 0x19, 0xfa,
]);

interface SerialPortLike {
  readable: unknown;
  writable: WritableStream<Uint8Array> | null;
  open: (options: { baudRate: number }) => Promise<void>;
  close?: () => Promise<void>;
}

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

/**
 * The bridge is a local companion process: only loopback HTTP/HTTPS URLs
 * without embedded credentials are accepted, so receipt payloads can
 * never be redirected to an arbitrary remote endpoint from this config.
 * Returns the normalized URL, or null when invalid.
 */
export function normalizeBridgeUrl(raw: string): string | null {
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    if (parsed.username || parsed.password) return null;
    if (!LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase())) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

export function isValidBridgeUrl(raw: string): boolean {
  return normalizeBridgeUrl(raw) !== null;
}

interface NavigatorWithSerial {
  serial?: {
    requestPort: () => Promise<SerialPortLike>;
    getPorts: () => Promise<SerialPortLike[]>;
  };
}

let cachedSerialPort: SerialPortLike | null = null;
let cachedSerialBaudRate: number | null = null;

// Serialize all hardware sends so a print and a drawer kick can never
// race for the serial writer lock.
let hardwareSendChain: Promise<unknown> = Promise.resolve();
function withHardwareLock<T>(fn: () => Promise<T>): Promise<T> {
  const run = hardwareSendChain.then(fn, fn);
  hardwareSendChain = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

function clearCachedSerialPort(): void {
  cachedSerialPort = null;
  cachedSerialBaudRate = null;
}

async function closeSerialPortQuietly(port: SerialPortLike): Promise<void> {
  try {
    await port.close?.();
  } catch {
    // Port may already be closed/disconnected.
  }
}

export function isWebSerialSupported(): boolean {
  if (typeof navigator === 'undefined') return false;
  return Boolean((navigator as unknown as NavigatorWithSerial).serial);
}

export function loadPrinterConfig(): PosPrinterConfig {
  if (typeof window === 'undefined') return { ...DEFAULT_PRINTER_CONFIG };
  try {
    const raw = window.localStorage.getItem(PRINTER_CONFIG_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PRINTER_CONFIG };
    const parsed = JSON.parse(raw) as Partial<PosPrinterConfig>;
    return {
      transport:
        parsed.transport === 'web_serial' || parsed.transport === 'escpos_bridge'
          ? parsed.transport
          : 'browser',
      paperWidthMm: parsed.paperWidthMm === 58 ? 58 : 80,
      baudRate:
        parsed.baudRate === 38400 || parsed.baudRate === 115200
          ? parsed.baudRate
          : 9600,
      bridgeUrl:
        typeof parsed.bridgeUrl === 'string' &&
        normalizeBridgeUrl(parsed.bridgeUrl)
          ? normalizeBridgeUrl(parsed.bridgeUrl)!
          : DEFAULT_PRINTER_CONFIG.bridgeUrl,
      autoKickOnCash:
        typeof parsed.autoKickOnCash === 'boolean'
          ? parsed.autoKickOnCash
          : true,
    };
  } catch {
    return { ...DEFAULT_PRINTER_CONFIG };
  }
}

export function savePrinterConfig(config: PosPrinterConfig): PosPrinterConfig {
  const normalized: PosPrinterConfig = {
    transport: config.transport,
    paperWidthMm: config.paperWidthMm === 58 ? 58 : 80,
    baudRate:
      config.baudRate === 38400 || config.baudRate === 115200
        ? config.baudRate
        : 9600,
    bridgeUrl:
      normalizeBridgeUrl(config.bridgeUrl) ?? DEFAULT_PRINTER_CONFIG.bridgeUrl,
    autoKickOnCash: Boolean(config.autoKickOnCash),
  };
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(
        PRINTER_CONFIG_STORAGE_KEY,
        JSON.stringify(normalized),
      );
    } catch {
      // Ignore storage quota / private mode issues
    }
  }
  return normalized;
}

export function buildDrawerKickBytes(): Uint8Array {
  return new Uint8Array(ESC_POS_DRAWER_KICK_BYTES);
}

function padPair(left: string, right: string, cols: number): string {
  const cleanLeft = left.replace(/[^\x20-\x7e]/g, ' ').trim();
  const cleanRight = right.replace(/[^\x20-\x7e]/g, ' ').trim();
  if (cleanLeft.length + 1 + cleanRight.length <= cols) {
    const gap = cols - cleanLeft.length - cleanRight.length;
    return `${cleanLeft}${' '.repeat(gap)}${cleanRight}`;
  }
  // Too wide for one line (e.g. long invoice numbers on 58mm): wrap the
  // right value onto its own right-aligned line instead of clipping.
  const rightPad = ' '.repeat(Math.max(0, cols - cleanRight.length));
  return `${cleanLeft}\n${rightPad}${cleanRight}`;
}

function sanitizeAscii(text: string): string {
  return text.replace(/[^\x20-\x7e\n]/g, ' ');
}

export function buildEscPosReceiptBytes(
  receipt: PrintableReceipt,
  options?: {
    paperWidthMm?: 58 | 80;
    printCount?: number;
    isDuplicate?: boolean;
    kickDrawer?: boolean;
    view?: 'invoice' | 'receipt';
  },
): Uint8Array {
  const isInvoiceView = options?.view === 'invoice';
  const cols = options?.paperWidthMm === 58 ? 32 : 48;
  const divider = '-'.repeat(cols);
  const printCount = options?.printCount ?? receipt.printCount ?? 1;
  const isDuplicate =
    Boolean(options?.isDuplicate ?? receipt.isDuplicate) || printCount > 1;
  const docTitle =
    receipt.documentTitle ||
    (receipt.documentType === 'ESTIMATE'
      ? 'ESTIMATE / NON-TAX BILL'
      : 'TAX INVOICE');

  const encoder = new TextEncoder();
  const chunks: number[] = [];
  const pushBytes = (...bytes: number[]) => chunks.push(...bytes);
  const pushText = (line: string) => {
    for (const b of encoder.encode(`${sanitizeAscii(line)}\n`)) {
      chunks.push(b);
    }
  };

  // ESC @ (initialize)
  pushBytes(0x1b, 0x40);
  // Center alignment + bold store header
  pushBytes(0x1b, 0x61, 0x01, 0x1b, 0x45, 0x01);
  pushText(receipt.shopName.toUpperCase());
  pushBytes(0x1b, 0x45, 0x00);

  if (receipt.sellerAddress) {
    for (const line of receipt.sellerAddress.split(/\r?\n/)) {
      if (line.trim()) pushText(line.trim());
    }
  }
  if (receipt.sellerGstin) {
    pushText(`Tax ID: ${receipt.sellerGstin}`);
  }
  pushText(docTitle.toUpperCase());

  if (isDuplicate) {
    pushBytes(0x1b, 0x45, 0x01);
    pushText(`*** DUPLICATE COPY #${Math.max(2, printCount)} ***`);
    pushBytes(0x1b, 0x45, 0x00);
  }
  if (receipt.status === 'VOIDED') {
    pushBytes(0x1b, 0x45, 0x01);
    pushText('*** VOIDED ***');
    pushBytes(0x1b, 0x45, 0x00);
  }

  // Left align body
  pushBytes(0x1b, 0x61, 0x00);
  pushText(divider);
  pushText(padPair(`No: ${receipt.invoiceNumber || receipt.orderNumber}`, receipt.createdAtFormatted, cols));
  if (isInvoiceView && receipt.placeOfSupply) {
    pushText(`Place of supply: ${receipt.placeOfSupply}`);
  }
  if (receipt.customerName) {
    pushText(
      `Customer: ${receipt.customerName}${receipt.customerPhone ? ` (${receipt.customerPhone})` : ''}`,
    );
  }
  if (receipt.cashierName) {
    pushText(`Cashier: ${receipt.cashierName}`);
  }
  pushText(divider);
  pushText(padPair('ITEM (QTY x RATE)', 'AMT (INR)', cols));
  pushText(divider);

  for (const item of receipt.items) {
    pushText(item.productName);
    pushText(
      padPair(
        `  ${item.quantity} x ${item.unitPriceRupees}`,
        `Rs.${item.totalRupees}`,
        cols,
      ),
    );
  }

  pushText(divider);
  pushText(padPair('Subtotal', `Rs.${receipt.subtotalRupees}`, cols));
  if (parseFloat(receipt.discountRupees) > 0) {
    pushText(padPair('Discount', `-Rs.${receipt.discountRupees}`, cols));
  }
  const hasGstSplit =
    parseFloat(receipt.cgstRupees ?? '0') > 0 ||
    parseFloat(receipt.sgstRupees ?? '0') > 0 ||
    parseFloat(receipt.igstRupees ?? '0') > 0;
  if (isInvoiceView && hasGstSplit) {
    if (parseFloat(receipt.cgstRupees ?? '0') > 0) {
      pushText(padPair('CGST', `Rs.${receipt.cgstRupees}`, cols));
    }
    if (parseFloat(receipt.sgstRupees ?? '0') > 0) {
      pushText(padPair('SGST', `Rs.${receipt.sgstRupees}`, cols));
    }
    if (parseFloat(receipt.igstRupees ?? '0') > 0) {
      pushText(padPair('IGST', `Rs.${receipt.igstRupees}`, cols));
    }
  } else if (parseFloat(receipt.taxRupees) > 0) {
    pushText(padPair('Tax / GST', `Rs.${receipt.taxRupees}`, cols));
  }
  if (isInvoiceView && receipt.taxSummary && receipt.taxSummary.length > 0) {
    pushText(divider);
    pushText('HSN-wise tax summary');
    for (const line of receipt.taxSummary) {
      pushText(
        padPair(
          `${line.hsnSacCode || '—'} @ ${line.gstRateBps / 100}%`,
          `Rs.${line.taxableValueRupees}`,
          cols,
        ),
      );
      const parts: string[] = [];
      if (parseFloat(line.cgstRupees) > 0)
        parts.push(`CGST Rs.${line.cgstRupees}`);
      if (parseFloat(line.sgstRupees) > 0)
        parts.push(`SGST Rs.${line.sgstRupees}`);
      if (parseFloat(line.igstRupees) > 0)
        parts.push(`IGST Rs.${line.igstRupees}`);
      if (parts.length > 0) pushText(`  ${parts.join(' · ')}`);
    }
  }
  if (
    receipt.roundOffRupees &&
    parseFloat(receipt.roundOffRupees) !== 0
  ) {
    const sign = parseFloat(receipt.roundOffRupees) > 0 ? '+' : '';
    pushText(padPair('Round-off', `${sign}Rs.${receipt.roundOffRupees}`, cols));
  }

  pushBytes(0x1b, 0x45, 0x01);
  pushText(padPair('TOTAL', `Rs.${receipt.totalRupees}`, cols));
  pushBytes(0x1b, 0x45, 0x00);

  if (receipt.amountDueRupees && parseFloat(receipt.amountDueRupees) > 0) {
    pushText(padPair('Paid', `Rs.${receipt.paidRupees ?? '0.00'}`, cols));
    pushText(padPair('Balance Due', `Rs.${receipt.amountDueRupees}`, cols));
  }

  if (isInvoiceView && receipt.amountInWords) {
    pushText(`Amount in words: ${receipt.amountInWords}`);
  }

  pushText(divider);
  pushText(padPair('Payment', receipt.paymentMethod, cols));
  if (receipt.payments && receipt.payments.length > 1) {
    for (const leg of receipt.payments) {
      pushText(padPair(`  ${leg.paymentMethod}`, `Rs.${leg.amountRupees}`, cols));
    }
  }
  if (receipt.cashTenderedRupees) {
    pushText(padPair('Cash Tendered', `Rs.${receipt.cashTenderedRupees}`, cols));
  }
  if (receipt.changeReturnedRupees) {
    pushText(padPair('Change', `Rs.${receipt.changeReturnedRupees}`, cols));
  }

  pushBytes(0x1b, 0x61, 0x01);
  pushText(divider);
  pushText('Thank you! Visit again.');
  pushText('Nexestate POS');
  pushBytes(0x0a, 0x0a, 0x0a);

  // Partial paper cut (GS V 66 0)
  pushBytes(0x1d, 0x56, 0x42, 0x00);

  if (options?.kickDrawer) {
    for (const b of ESC_POS_DRAWER_KICK_BYTES) {
      chunks.push(b);
    }
  }

  return new Uint8Array(chunks);
}

async function getOrOpenSerialPort(baudRate: number): Promise<SerialPortLike> {
  const serial = (navigator as unknown as NavigatorWithSerial).serial;
  if (!serial) {
    throw new Error(
      'Web Serial is not supported in this browser. Switch printer mode to Browser Print or use Chromium.',
    );
  }
  let port = cachedSerialPort;
  if (!port) {
    const known = await serial.getPorts();
    port = known[0] ?? (await serial.requestPort());
    cachedSerialPort = port;
    cachedSerialBaudRate = null;
  }
  if (port.writable && cachedSerialBaudRate !== baudRate) {
    // Baud rate is fixed at open(): reopen when it changed.
    await closeSerialPortQuietly(port);
  }
  if (!port.writable) {
    await port.open({ baudRate });
    cachedSerialBaudRate = baudRate;
  }
  return port;
}

export async function connectWebSerialPrinter(
  baudRate = 9600,
): Promise<{ ok: boolean; error?: string }> {
  try {
    const serial = (navigator as unknown as NavigatorWithSerial).serial;
    if (!serial) {
      return {
        ok: false,
        error: 'Web Serial is unavailable in this browser.',
      };
    }
    const port = await serial.requestPort();
    if (cachedSerialPort && cachedSerialPort !== port && cachedSerialPort.writable) {
      await closeSerialPortQuietly(cachedSerialPort);
    }
    cachedSerialPort = port;
    cachedSerialBaudRate = null;
    if (port.writable && cachedSerialBaudRate !== baudRate) {
      await closeSerialPortQuietly(port);
    }
    if (!port.writable) {
      await port.open({ baudRate });
      cachedSerialBaudRate = baudRate;
    }
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to connect serial printer.',
    };
  }
}

function sendBytesViaHardware(
  bytes: Uint8Array,
  config: PosPrinterConfig,
): Promise<{ ok: boolean; error?: string }> {
  return withHardwareLock(() => sendBytesViaHardwareLocked(bytes, config));
}

async function sendBytesViaHardwareLocked(
  bytes: Uint8Array,
  config: PosPrinterConfig,
): Promise<{ ok: boolean; error?: string }> {
  if (config.transport === 'web_serial') {
    try {
      const port = await getOrOpenSerialPort(config.baudRate);
      if (!port.writable) {
        throw new Error('Serial printer port is not writable.');
      }
      const writer = port.writable.getWriter();
      try {
        await writer.write(bytes);
      } finally {
        writer.releaseLock();
      }
      return { ok: true };
    } catch (err) {
      // Drop the cached port so the next attempt re-acquires it instead of
      // failing forever against a stale/disconnected device.
      clearCachedSerialPort();
      return {
        ok: false,
        error:
          err instanceof Error
            ? err.message
            : 'Failed writing ESC/POS bytes to Web Serial port.',
      };
    }
  }

  if (config.transport === 'escpos_bridge') {
    const url = normalizeBridgeUrl(config.bridgeUrl);
    if (!url) {
      return {
        ok: false,
        error:
          'Print bridge URL must be a loopback (localhost / 127.0.0.1) http(s) URL without credentials.',
      };
    }
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    try {
      let binary = '';
      for (const byte of bytes) {
        binary += String.fromCharCode(byte);
      }
      const base64 = btoa(binary);
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          encoding: 'escpos-base64',
          payload: base64,
        }),
        signal: controller.signal,
      });
      if (!res.ok) {
        return {
          ok: false,
          error: `Local print bridge responded with HTTP ${res.status}.`,
        };
      }
      return { ok: true };
    } catch (err) {
      return {
        ok: false,
        error:
          err instanceof Error && err.name === 'AbortError'
            ? 'Local print bridge timed out after 8s.'
            : err instanceof Error
              ? err.message
              : 'Could not reach local ESC/POS print bridge.',
      };
    } finally {
      clearTimeout(timeout);
    }
  }

  return { ok: true };
}

export async function printReceiptWithHardware(
  receipt: PrintableReceipt,
  config: PosPrinterConfig,
  options?: {
    printCount?: number;
    isDuplicate?: boolean;
    kickDrawer?: boolean;
    view?: 'invoice' | 'receipt';
  },
): Promise<{ ok: boolean; error?: string }> {
  if (config.transport === 'browser') {
    window.print();
    return { ok: true };
  }
  const bytes = buildEscPosReceiptBytes(receipt, {
    paperWidthMm: config.paperWidthMm,
    printCount: options?.printCount,
    isDuplicate: options?.isDuplicate,
    kickDrawer: options?.kickDrawer,
    view: options?.view,
  });
  return sendBytesViaHardware(bytes, config);
}

export async function triggerHardwareDrawerKick(
  config: PosPrinterConfig,
): Promise<{ ok: boolean; error?: string }> {
  if (config.transport === 'browser') {
    return {
      ok: false,
      error:
        'Hardware drawer kick requires Web Serial or a local ESC/POS bridge configured in Printer Setup.',
    };
  }
  return sendBytesViaHardware(buildDrawerKickBytes(), config);
}
