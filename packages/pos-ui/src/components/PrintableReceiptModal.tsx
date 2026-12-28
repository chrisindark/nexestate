'use client';

import React, { useEffect, useState } from 'react';
import { LockKeyholeOpen, Printer, Settings2, Usb } from 'lucide-react';
import type { PrintableReceipt } from '@nexestate/types';
import { kickPosCashDrawer, recordPosOrderPrint } from '@nexestate/api-client';
import { Button, Input, Modal, Select } from '@nexestate/ui';
import {
  connectWebSerialPrinter,
  isWebSerialSupported,
  loadPrinterConfig,
  printReceiptWithHardware,
  savePrinterConfig,
  triggerHardwareDrawerKick,
  type PosPrinterConfig,
  type PrinterTransport,
} from '../lib/escpos-printer';

interface PrintableReceiptModalProps {
  receipt: PrintableReceipt | null;
  businessId?: string;
  propertyName?: string | null;
  onClose: () => void;
  onPrintRecorded?: (ack: {
    orderId: string;
    receiptPrintCount: number;
    isDuplicate: boolean;
    lastPrintedAt: string;
  }) => void;
}

type PrintView = 'invoice' | 'receipt';

function getReceiptTitle(businessType: string): string {
  if (businessType === 'retail_fmcg') return 'Retail bill';
  if (businessType === 'food_beverage') return 'Food bill';
  return 'Sales receipt';
}

function isPositive(value: string | undefined): boolean {
  return Boolean(value && parseFloat(value) > 0);
}

export function PrintableReceiptModal({
  receipt,
  businessId,
  propertyName,
  onClose,
  onPrintRecorded,
}: PrintableReceiptModalProps) {
  const [view, setView] = useState<PrintView>('invoice');
  const [livePrintCount, setLivePrintCount] = useState<number>(
    receipt?.printCount ?? 0,
  );
  const [liveIsDuplicate, setLiveIsDuplicate] = useState<boolean>(
    Boolean(receipt?.isDuplicate) || (receipt?.printCount ?? 0) > 1,
  );
  const [isPrinting, setIsPrinting] = useState(false);
  const [isPairingPrinter, setIsPairingPrinter] = useState(false);
  const [isOpeningDrawer, setIsOpeningDrawer] = useState(false);
  const [showPrinterSetup, setShowPrinterSetup] = useState(false);
  const [printerConfig, setPrinterConfig] = useState<PosPrinterConfig>(() =>
    loadPrinterConfig(),
  );
  const [hardwareNotice, setHardwareNotice] = useState<string | null>(null);
  const resolvedProperty = propertyName || receipt?.propertyName || null;

  useEffect(() => {
    setLivePrintCount(receipt?.printCount ?? 0);
    setLiveIsDuplicate(
      Boolean(receipt?.isDuplicate) || (receipt?.printCount ?? 0) > 1,
    );
    setHardwareNotice(null);
    setView('invoice');
  }, [receipt?.orderId, receipt?.orderNumber, receipt?.printCount, receipt?.isDuplicate]);

  const updatePrinterConfig = (patch: Partial<PosPrinterConfig>) => {
    setPrinterConfig((prev) => savePrinterConfig({ ...prev, ...patch }));
  };

  // One attempt id per physical print try. A hardware failure voids its
  // reservation (FAILED) before the browser fallback reserves a fresh one,
  // so fallback printing never inflates the copy count.
  const createPrintAttemptId = (): string =>
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `attempt-${Date.now()}-${Math.floor(Math.random() * 1e9)}`;

  const handlePrint = async (overrideTransport?: PrinterTransport) => {
    if (!receipt) return;
    const effectiveConfig: PosPrinterConfig = overrideTransport
      ? { ...printerConfig, transport: overrideTransport }
      : printerConfig;
    const isBrowserPrint = effectiveConfig.transport === 'browser';
    // Browser print must be called synchronously inside the click gesture;
    // awaiting the audit API first loses user activation in Safari/WebKit
    // and some Chromium configurations, so the dialog silently never opens.
    if (isBrowserPrint) {
      window.print();
    }
    setIsPrinting(true);
    setHardwareNotice(null);
    const attemptId = createPrintAttemptId();
    let reserved = false;
    let effectiveCount = livePrintCount;
    let effectiveDuplicate = liveIsDuplicate;

    try {
      if (receipt.orderId) {
        try {
          const ack = await recordPosOrderPrint(
            receipt.orderId,
            {
              transport: effectiveConfig.transport,
              view,
              attemptId,
              outcome: 'RESERVED',
            },
            businessId,
          );
          reserved = true;
          effectiveCount = ack.receiptPrintCount;
          effectiveDuplicate = ack.isDuplicate;
          setLivePrintCount(ack.receiptPrintCount);
          setLiveIsDuplicate(ack.isDuplicate);
          onPrintRecorded?.(ack);
          if (effectiveConfig.transport === 'browser' && ack.isDuplicate) {
            await new Promise((resolve) => setTimeout(resolve, 35));
          }
        } catch {
          // Audit is unavailable: keep printing with the last known copy
          // number derived from the fetched receipt, and say so visibly.
          const base = receipt.printCount ?? livePrintCount;
          effectiveCount = base + 1;
          effectiveDuplicate = effectiveCount > 1;
          setHardwareNotice(
            'Print audit unavailable — printing with last known copy number; this copy may not be recorded.',
          );
        }
      }

      const hw = isBrowserPrint
        ? { ok: true }
        : await printReceiptWithHardware(receipt, effectiveConfig, {
            printCount: effectiveCount || 1,
            isDuplicate: effectiveDuplicate,
            view,
          });
      if (!hw.ok) {
        if (receipt.orderId && reserved) {
          await recordPosOrderPrint(
            receipt.orderId,
            {
              transport: effectiveConfig.transport,
              view,
              attemptId,
              outcome: 'FAILED',
            },
            businessId,
          ).catch(() => {});
          const restored = Math.max(0, effectiveCount - 1);
          setLivePrintCount(restored);
          setLiveIsDuplicate(restored > 1);
        }
        setHardwareNotice(
          hw.error ?? 'Hardware print failed. You can still print via browser.',
        );
      } else if (receipt.orderId && reserved) {
        // NOTE: for browser transport, printReceiptWithHardware resolves
        // after window.print() returns — browsers fire afterprint on
        // dialog cancel too, so a cancelled browser print still counts
        // as dispatched. There is no reliable cancel signal; hardware
        // transports above remain voidable on real dispatch failure.
        await recordPosOrderPrint(
          receipt.orderId,
          {
            transport: effectiveConfig.transport,
            view,
            attemptId,
            outcome: 'SUCCEEDED',
          },
          businessId,
        ).catch(() => {});
      }
    } finally {
      setIsPrinting(false);
    }
  };

  const handleKickDrawer = async () => {
    if (!businessId) return;
    setIsOpeningDrawer(true);
    setHardwareNotice(null);
    const reason = `Drawer check on bill ${receipt?.invoiceNumber || receipt?.orderNumber || ''}`;
    // Hardware first, audit second — the audit records the actual outcome
    // and transport instead of asserting a pulse that may never happen.
    let hwOk = false;
    let hwError = 'Browser printing cannot open the cash drawer.';
    if (printerConfig.transport !== 'browser') {
      const res = await triggerHardwareDrawerKick(printerConfig);
      hwOk = res.ok;
      hwError = res.error ?? 'Drawer pulse failed — check serial/bridge connection.';
    }
    const outcome = hwOk ? 'SUCCEEDED' : 'FAILED';
    let auditError: string | null = null;
    try {
      await kickPosCashDrawer(businessId, {
        reason,
        transport: printerConfig.transport,
        outcome,
      });
    } catch (err) {
      auditError =
        err instanceof Error ? err.message : 'Unable to audit drawer open.';
    }
    setHardwareNotice(
      hwOk
        ? 'Cash drawer pulse sent & audited.'
        : `Drawer pulse failed: ${hwError} (attempt audited).`,
    );
    if (auditError) {
      setHardwareNotice((prev) =>
        prev ? `${prev} Audit record failed: ${auditError}` : auditError,
      );
    }
    setIsOpeningDrawer(false);
  };

  if (!receipt) return null;

  const docHeading = getReceiptTitle(receipt.businessType);
  const missingTaxDetails =
    !receipt.sellerGstin || !receipt.sellerAddress || !receipt.placeOfSupply;
  const resolvedInvoiceNumber = receipt.invoiceNumber || receipt.orderNumber;

  return (
    <Modal
      open={Boolean(receipt)}
      onClose={onClose}
      title="Bill generated"
      description={`${receipt.documentTitle ?? (view === 'invoice' ? 'GST tax invoice' : docHeading)} · ${resolvedInvoiceNumber}`}
      size={view === 'invoice' ? 'lg' : 'sm'}
      dialogClassName={
        view === 'invoice' ? 'printable-receipt-dialog printable-invoice-dialog' : 'printable-receipt-dialog'
      }
      footer={
        <div className="w-full space-y-2.5 print:hidden">
          {hardwareNotice && (
            <div
              role="status"
              aria-live="polite"
              className="rounded-lg border border-amber-500/35 bg-amber-500/10 px-3 py-1.5 text-xs text-amber-200 flex items-center justify-between gap-2"
            >
              <span>{hardwareNotice}</span>
              {printerConfig.transport !== 'browser' && (
                <button
                  type="button"
                  onClick={() => void handlePrint('browser')}
                  className="underline font-medium shrink-0 cursor-pointer"
                >
                  Fallback: Browser Print
                </button>
              )}
            </div>
          )}

          {showPrinterSetup && (
            <div className="rounded-xl border border-zinc-800 bg-zinc-900/70 p-3 grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
              <div className="space-y-1">
                <label className="text-[11px] text-zinc-400">Print transport</label>
                <Select
                  aria-label="Printer transport"
                  value={printerConfig.transport}
                  onChange={(e) =>
                    updatePrinterConfig({
                      transport: e.target.value as PrinterTransport,
                    })
                  }
                  className="min-h-8 text-xs"
                >
                  <option value="browser">Browser Print Dialog</option>
                  <option value="web_serial">Web Serial (ESC/POS USB)</option>
                  <option value="escpos_bridge">Local ESC/POS Bridge</option>
                </Select>
              </div>
              <div className="space-y-1">
                <label className="text-[11px] text-zinc-400">Thermal roll width</label>
                <Select
                  aria-label="Thermal roll width"
                  value={String(printerConfig.paperWidthMm)}
                  onChange={(e) =>
                    updatePrinterConfig({
                      paperWidthMm: e.target.value === '58' ? 58 : 80,
                    })
                  }
                  className="min-h-8 text-xs"
                >
                  <option value="80">80mm (48 cols)</option>
                  <option value="58">58mm (32 cols)</option>
                </Select>
              </div>
              <div className="space-y-1">
                {printerConfig.transport === 'escpos_bridge' ? (
                  <>
                    <label
                      htmlFor="printer-bridge-url"
                      className="text-[11px] text-zinc-400"
                    >
                      Bridge URL (loopback only)
                    </label>
                    <Input
                      id="printer-bridge-url"
                      type="url"
                      value={printerConfig.bridgeUrl}
                      onChange={(e) =>
                        updatePrinterConfig({ bridgeUrl: e.target.value })
                      }
                      className="min-h-8 text-xs"
                    />
                  </>
                ) : printerConfig.transport === 'web_serial' &&
                  isWebSerialSupported() ? (
                  <div className="flex flex-col gap-1.5 pt-4">
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      disabled={isPairingPrinter}
                      loading={isPairingPrinter}
                      onClick={async () => {
                        setIsPairingPrinter(true);
                        try {
                          const res = await connectWebSerialPrinter(
                            printerConfig.baudRate,
                          );
                          setHardwareNotice(
                            res.ok
                              ? 'USB/Serial printer paired cleanly.'
                              : res.error ?? 'Could not pair serial port.',
                          );
                        } finally {
                          setIsPairingPrinter(false);
                        }
                      }}
                    >
                      <Usb className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Pair USB Printer</span>
                    </Button>
                  </div>
                ) : null}
              </div>
            </div>
          )}

          {showPrinterSetup && (
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 px-1 text-xs">
              <label className="inline-flex items-center gap-1.5 text-[11px] text-zinc-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={printerConfig.autoKickOnCash}
                  disabled={printerConfig.transport === 'browser'}
                  onChange={(e) =>
                    updatePrinterConfig({ autoKickOnCash: e.target.checked })
                  }
                />
                <span>Open drawer on cash sale at checkout</span>
              </label>
              {printerConfig.transport === 'browser' && (
                <span className="text-[11px] text-zinc-500">
                  Drawer kick needs Web Serial or Local Bridge mode.
                </span>
              )}
              {printerConfig.transport === 'web_serial' && (
                <label className="inline-flex items-center gap-1.5 text-[11px] text-zinc-400">
                  Baud rate
                  <Select
                    aria-label="Serial baud rate"
                    value={String(printerConfig.baudRate)}
                    onChange={(e) =>
                      updatePrinterConfig({
                        baudRate: Number(e.target.value) as PosPrinterConfig['baudRate'],
                      })
                    }
                    className="min-h-8 text-xs w-28"
                  >
                    <option value="9600">9600</option>
                    <option value="38400">38400</option>
                    <option value="115200">115200</option>
                  </Select>
                </label>
              )}
            </div>
          )}

          <div className="w-full flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <div className="flex items-center gap-1 p-0.5 rounded-lg bg-zinc-100 dark:bg-zinc-800">
                <button
                  type="button"
                  onClick={() => setView('invoice')}
                  aria-pressed={view === 'invoice'}
                  className={`px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors ${
                    view === 'invoice'
                      ? 'bg-white dark:bg-zinc-700 text-zinc-900 dark:text-zinc-100 shadow-sm'
                      : 'text-zinc-500 hover:text-zinc-800'
                  }`}
                >
                  Tax invoice
                </button>
                <button
                  type="button"
                  onClick={() => setView('receipt')}
                  aria-pressed={view === 'receipt'}
                  className={`px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors ${
                    view === 'receipt'
                      ? 'bg-white dark:bg-zinc-700 text-zinc-900 dark:text-zinc-100 shadow-sm'
                      : 'text-zinc-500 hover:text-zinc-800'
                  }`}
                >
                  Receipt
                </button>
              </div>
              <button
                type="button"
                onClick={() => setShowPrinterSetup((s) => !s)}
                aria-expanded={showPrinterSetup}
                className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border border-zinc-700 bg-zinc-900/70 text-[11px] text-zinc-300 hover:text-zinc-100 cursor-pointer"
              >
                <Settings2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Printer Setup</span>
              </button>
              {businessId && (
                <button
                  type="button"
                  disabled={isOpeningDrawer}
                  onClick={() => void handleKickDrawer()}
                  className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border border-zinc-700 bg-zinc-900/70 text-[11px] text-zinc-300 hover:text-zinc-100 cursor-pointer disabled:opacity-50"
                >
                  <LockKeyholeOpen className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Open Drawer</span>
                </button>
              )}
              {livePrintCount > 0 && (
                <span className="text-[11px] px-2 py-0.5 rounded-md bg-zinc-800 text-zinc-300">
                  {liveIsDuplicate
                    ? `DUPLICATE · Copy #${livePrintCount}`
                    : `Printed ${livePrintCount}×`}
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              <Button variant="secondary" size="md" onClick={onClose}>
                Done
              </Button>
              <Button
                variant="primary"
                size="md"
                loading={isPrinting}
                onClick={() => void handlePrint()}
              >
                <Printer className="w-4 h-4" aria-hidden="true" />
                <span>
                  {livePrintCount >= 1
                    ? `Reprint ${view === 'invoice' ? 'invoice' : 'receipt'} (Copy)`
                    : `Print ${view === 'invoice' ? 'invoice' : 'receipt'}`}
                </span>
              </Button>
            </div>
          </div>
        </div>
      }
    >
      {view === 'invoice' ? (
        <div className="printable-receipt-sheet printable-invoice-sheet rounded-xl bg-white text-zinc-900 p-6 sm:p-8 shadow-inner">
          <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4 pb-4 border-b-2 border-zinc-800">
            <div className="space-y-1">
              <div className="font-bold text-xl uppercase tracking-wide">{receipt.shopName}</div>
              {receipt.sellerAddress && (
                <div className="text-[11px] leading-relaxed whitespace-pre-line max-w-sm">
                  {receipt.sellerAddress}
                </div>
              )}
              <div className="text-[11px] font-semibold text-zinc-700">
                Tax ID: {receipt.sellerGstin || 'Not configured'}
              </div>
              {resolvedProperty && (
                <div className="text-[11px] text-zinc-600">{resolvedProperty}</div>
              )}
            </div>
            <div className="text-left sm:text-right space-y-1 text-[11px]">
              <div className="font-bold text-base uppercase tracking-widest">
                {receipt.documentTitle ||
                  (receipt.documentType === 'ESTIMATE'
                    ? 'Estimate / Non-Tax Bill'
                    : 'Tax Invoice')}
              </div>
              <div className="font-semibold text-zinc-900">No: {resolvedInvoiceNumber}</div>
              <div className="text-zinc-600">Date: {receipt.createdAtFormatted}</div>
              <div className="text-zinc-600">
                Place of supply: {receipt.placeOfSupply || 'Not configured'}
              </div>
              {receipt.customerName && (
                <div className="text-zinc-700">
                  Customer: {receipt.customerName}
                  {receipt.customerPhone ? ` (${receipt.customerPhone})` : ''}
                </div>
              )}
              {receipt.cashierName && (
                <div className="text-zinc-600">Cashier: {receipt.cashierName}</div>
              )}
              {receipt.status === 'VOIDED' && (
                <div className="inline-block px-2 py-0.5 bg-rose-100 text-rose-800 font-bold uppercase text-[10px] rounded">
                  Voided
                </div>
              )}
              {liveIsDuplicate && (
                <div className="inline-block px-2 py-0.5 border border-amber-600 bg-amber-100 text-amber-900 font-bold uppercase text-[10px] rounded">
                  DUPLICATE · Copy #{Math.max(2, livePrintCount)}
                </div>
              )}
            </div>
          </div>

          {missingTaxDetails && (
            <div className="mt-3 p-2 rounded border border-amber-300 bg-amber-50 text-amber-900 text-[10px]">
              Supplier tax ID, state and registered address are required on a compliant GST tax
              invoice. Add them using Shop &amp; GST in POS or under Businesses → Edit business.
            </div>
          )}
          {!receipt.isTaxInvoice && receipt.orderId && (
            <div className="mt-2 p-2 rounded border border-zinc-300 bg-zinc-50 text-zinc-700 text-[10px]">
              This older order has no sequential invoice number; its order number is shown instead.
            </div>
          )}

          <div className="mt-5">
            <div className="text-[11px] font-bold uppercase tracking-wide mb-2">
              Items
            </div>
            <table className="w-full border-collapse text-[11px] tabular-nums">
              <thead>
                <tr className="border-y border-zinc-300 text-zinc-600">
                  <th className="text-left py-1.5 w-8 font-semibold">#</th>
                  <th className="text-left py-1.5 font-semibold">Description</th>
                  <th className="text-left py-1.5 font-semibold">HSN/SAC</th>
                  <th className="text-right py-1.5 font-semibold">Qty</th>
                  <th className="text-right py-1.5 font-semibold">Rate</th>
                  <th className="text-right py-1.5 font-semibold">Amount</th>
                </tr>
              </thead>
              <tbody>
                {receipt.items.map((item, idx) => (
                  <tr key={idx} className="border-b border-zinc-200">
                    <td className="py-1.5 align-top text-zinc-500">{idx + 1}</td>
                    <td className="py-1.5 align-top">
                      <span className="font-medium">{item.productName}</span>
                      {item.itemType === 'custom_otc' && (
                        <span className="ml-1 text-[9px] uppercase text-zinc-500">[OTC]</span>
                      )}
                    </td>
                    <td className="py-1.5 align-top font-mono text-[10px]">
                      {item.hsnSacCode || '—'}
                    </td>
                    <td className="py-1.5 align-top text-right">{item.quantity}</td>
                    <td className="py-1.5 align-top text-right">
                      {item.gstRateBps ? `${item.gstRateBps / 100}%` : '—'}
                    </td>
                    <td className="py-1.5 align-top text-right font-semibold">
                      ₹{item.totalRupees}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {receipt.taxSummary.length > 0 && (
            <div className="mt-5">
              <div className="text-[11px] font-bold uppercase tracking-wide mb-2">
                HSN-wise tax summary
              </div>
              <table className="w-full border-collapse text-[11px] tabular-nums">
                <thead>
                  <tr className="border-y border-zinc-300 text-zinc-600">
                    <th className="text-left py-1.5 font-semibold">HSN/SAC</th>
                    <th className="text-right py-1.5 font-semibold">Rate</th>
                    <th className="text-right py-1.5 font-semibold">Taxable value</th>
                    <th className="text-right py-1.5 font-semibold">CGST</th>
                    <th className="text-right py-1.5 font-semibold">SGST</th>
                    <th className="text-right py-1.5 font-semibold">IGST</th>
                  </tr>
                </thead>
                <tbody>
                  {receipt.taxSummary.map((line, idx) => (
                    <tr key={idx} className="border-b border-zinc-200">
                      <td className="py-1.5 font-mono text-[10px]">{line.hsnSacCode || '—'}</td>
                      <td className="py-1.5 text-right">{line.gstRateBps / 100}%</td>
                      <td className="py-1.5 text-right">₹{line.taxableValueRupees}</td>
                      <td className="py-1.5 text-right">₹{line.cgstRupees}</td>
                      <td className="py-1.5 text-right">₹{line.sgstRupees}</td>
                      <td className="py-1.5 text-right">₹{line.igstRupees}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="mt-5 ml-auto w-full sm:w-72 space-y-1 text-[11px] tabular-nums">
            <div className="flex justify-between">
              <span className="text-zinc-600">Subtotal:</span>
              <span>₹{receipt.subtotalRupees}</span>
            </div>
            {isPositive(receipt.discountRupees) && (
              <div className="flex justify-between">
                <span className="text-zinc-600">Discount:</span>
                <span>-₹{receipt.discountRupees}</span>
              </div>
            )}
            {isPositive(receipt.cgstRupees) && (
              <div className="flex justify-between">
                <span className="text-zinc-600">CGST:</span>
                <span>₹{receipt.cgstRupees}</span>
              </div>
            )}
            {isPositive(receipt.sgstRupees) && (
              <div className="flex justify-between">
                <span className="text-zinc-600">SGST:</span>
                <span>₹{receipt.sgstRupees}</span>
              </div>
            )}
            {isPositive(receipt.igstRupees) && (
              <div className="flex justify-between">
                <span className="text-zinc-600">IGST:</span>
                <span>₹{receipt.igstRupees}</span>
              </div>
            )}
            {receipt.roundOffRupees && parseFloat(receipt.roundOffRupees) !== 0 && (
              <div className="flex justify-between">
                <span className="text-zinc-600">Round-off:</span>
                <span>
                  {parseFloat(receipt.roundOffRupees) > 0 ? '+' : ''}₹{receipt.roundOffRupees}
                </span>
              </div>
            )}
            <div className="flex justify-between font-bold text-sm text-zinc-950 border-t-2 border-zinc-800 pt-1.5">
              <span>Grand total:</span>
              <span>₹{receipt.totalRupees}</span>
            </div>
            {receipt.amountDueRupees && parseFloat(receipt.amountDueRupees) > 0 && (
              <>
                <div className="flex justify-between text-zinc-700">
                  <span>Paid:</span>
                  <span>₹{receipt.paidRupees ?? '0.00'}</span>
                </div>
                <div className="flex justify-between font-semibold text-amber-800">
                  <span>Balance due:</span>
                  <span>₹{receipt.amountDueRupees}</span>
                </div>
              </>
            )}
          </div>

          <div className="mt-4 text-[11px]">
            <span className="font-semibold">Amount in words: </span>
            <span className="capitalize">{receipt.amountInWords}</span>
          </div>

          <div className="mt-3 flex flex-wrap gap-x-8 gap-y-1 text-[11px] text-zinc-700">
            <div>
              <span className="text-zinc-500">Payment mode: </span>
              <span className="font-semibold">{receipt.paymentMethod}</span>
              {receipt.payments && receipt.payments.length > 1 && (
                <span className="ml-2 text-zinc-600">
                  (
                  {receipt.payments
                    .map(
                      (p) =>
                        `${p.paymentMethod} ₹${p.amountRupees}${
                          p.paymentState !== 'CAPTURED' ? ` [${p.paymentState}]` : ''
                        }`,
                    )
                    .join(' + ')}
                  )
                </span>
              )}
            </div>
            {receipt.cashTenderedRupees && (
              <div>
                <span className="text-zinc-500">Cash received: </span>₹{receipt.cashTenderedRupees}
              </div>
            )}
            {receipt.changeReturnedRupees && (
              <div>
                <span className="text-zinc-500">Change: </span>₹{receipt.changeReturnedRupees}
              </div>
            )}
          </div>

          <div className="mt-8 pt-4 border-t border-zinc-300 flex items-end justify-between gap-6 text-[10px] text-zinc-500">
            <div>Computer-generated tax invoice. Subject to jurisdiction.</div>
            <div className="text-right">
              <div className="border-t border-zinc-800 pt-1 w-40 text-zinc-800 font-semibold">
                Authorised signatory
              </div>
              <div className="mt-1">{receipt.shopName}</div>
            </div>
          </div>
        </div>
      ) : (
        <div className="printable-receipt-sheet rounded-xl bg-white text-zinc-900 font-mono text-xs p-4 shadow-inner">
          <div className="text-center space-y-1 pb-3 border-b border-dashed border-zinc-400">
            <div className="font-bold text-base uppercase tracking-wider">
              {receipt.shopName}
            </div>
            <div className="text-[11px] font-semibold tracking-wider text-zinc-700 uppercase">
              {docHeading}
            </div>
            {receipt.sellerAddress && (
              <div className="text-[10px] leading-snug text-zinc-700 whitespace-pre-line">
                {receipt.sellerAddress}
              </div>
            )}
            {receipt.sellerGstin && (
              <div className="text-[10px] font-semibold text-zinc-700">
                Tax ID: {receipt.sellerGstin}
              </div>
            )}
            {receipt.spaceIdentifier &&
              (receipt.spaceIdentifier !== 'Shop' || !receipt.sellerAddress) && (
                <div className="text-[11px] text-zinc-600 pt-0.5">
                  Location: {receipt.spaceIdentifier}
                </div>
              )}
            {resolvedProperty && (
              <div className="text-[11px] text-zinc-600">{resolvedProperty}</div>
            )}
            <div className="text-[11px] text-zinc-600 pt-1">
              Date: {receipt.createdAtFormatted}
            </div>
            <div className="text-[11px] font-semibold text-zinc-800">
              Bill No: {resolvedInvoiceNumber}
            </div>
            {receipt.customerName && (
              <div className="text-[11px] text-zinc-700">
                Customer: {receipt.customerName}
              </div>
            )}
            {receipt.cashierName && (
              <div className="text-[11px] text-zinc-700">
                Cashier: {receipt.cashierName}
              </div>
            )}
            {receipt.status === 'VOIDED' && (
              <div className="mt-1 inline-block px-2 py-0.5 bg-rose-100 text-rose-800 font-bold uppercase text-[10px] rounded">
                VOIDED
              </div>
            )}
            {liveIsDuplicate && (
              <div className="mt-1 inline-block px-2 py-0.5 border border-amber-600 bg-amber-100 text-amber-900 font-bold uppercase text-[10px] rounded">
                DUPLICATE · Copy #{Math.max(2, livePrintCount)}
              </div>
            )}
          </div>

          <div className="py-3 border-b border-dashed border-zinc-400 space-y-2">
            <div className="flex justify-between font-bold text-[11px] text-zinc-700 border-b border-zinc-200 pb-1">
              <span>Item</span>
              <span className="text-right">Qty × Rate = Amt</span>
            </div>
            {receipt.items.map((item, idx) => (
              <div key={idx} className="flex justify-between items-start gap-2 text-[11px]">
                <div className="flex-1 min-w-0">
                  <div className="font-medium text-zinc-900">
                    {item.productName}
                    {item.itemType === 'custom_otc' && (
                      <span className="ml-1 text-[9px] uppercase text-zinc-500">[OTC]</span>
                    )}
                  </div>
                  {((item.gstRateBps ?? 0) > 0 || item.hsnSacCode) && (
                    <div className="text-[9px] text-zinc-500">
                      {item.hsnSacCode ? `HSN ${item.hsnSacCode}` : ''}
                      {item.hsnSacCode && (item.gstRateBps ?? 0) > 0 ? ' · ' : ''}
                      {(item.gstRateBps ?? 0) > 0
                        ? `GST ${(item.gstRateBps ?? 0) / 100}%${item.taxInclusive === false ? ' excl' : ' incl'}`
                        : ''}
                    </div>
                  )}
                </div>
                <div className="text-right whitespace-nowrap text-zinc-700 tabular-nums">
                  {item.quantity} × ₹{item.unitPriceRupees} ={' '}
                  <span className="font-bold text-zinc-900">₹{item.totalRupees}</span>
                </div>
              </div>
            ))}
          </div>

          <div className="py-2.5 border-b border-dashed border-zinc-400 space-y-1 tabular-nums">
            <div className="flex justify-between text-xs">
              <span className="text-zinc-600">Subtotal:</span>
              <span>₹{receipt.subtotalRupees}</span>
            </div>
            {isPositive(receipt.discountRupees) && (
              <div className="flex justify-between text-xs">
                <span className="text-zinc-600">Discount:</span>
                <span>-₹{receipt.discountRupees}</span>
              </div>
            )}
            {isPositive(receipt.taxRupees) && (
              <div className="flex justify-between text-xs">
                <span className="text-zinc-600">Tax / GST:</span>
                <span>₹{receipt.taxRupees}</span>
              </div>
            )}
            {isPositive(receipt.includedTaxRupees) && (
              <div className="flex justify-between text-[11px] text-zinc-600">
                <span>Incl. GST (in price):</span>
                <span>₹{receipt.includedTaxRupees}</span>
              </div>
            )}
            {receipt.roundOffRupees && parseFloat(receipt.roundOffRupees) !== 0 && (
              <div className="flex justify-between text-xs">
                <span className="text-zinc-600">Round-off:</span>
                <span>
                  {parseFloat(receipt.roundOffRupees) > 0 ? '+' : ''}₹{receipt.roundOffRupees}
                </span>
              </div>
            )}
            <div className="flex justify-between font-bold text-sm text-zinc-950 pt-1 border-t border-zinc-300">
              <span>Total:</span>
              <span>₹{receipt.totalRupees}</span>
            </div>
            {receipt.amountDueRupees && parseFloat(receipt.amountDueRupees) > 0 && (
              <>
                <div className="flex justify-between text-xs text-zinc-700">
                  <span>Paid:</span>
                  <span>₹{receipt.paidRupees ?? '0.00'}</span>
                </div>
                <div className="flex justify-between text-xs font-bold text-amber-800">
                  <span>Balance due:</span>
                  <span>₹{receipt.amountDueRupees}</span>
                </div>
              </>
            )}
          </div>

          <div className="py-2.5 border-b border-dashed border-zinc-400 text-[11px] space-y-1 tabular-nums">
            <div className="flex justify-between">
              <span className="text-zinc-600">Payment mode:</span>
              <span className="font-bold">{receipt.paymentMethod}</span>
            </div>
            {receipt.payments && receipt.payments.length > 1 && (
              <div className="space-y-0.5 text-[10px] text-zinc-700">
                {receipt.payments.map((p, i) => (
                  <div key={i} className="flex justify-between">
                    <span>
                      {p.paymentMethod}
                      {p.paymentState !== 'CAPTURED' ? ` (${p.paymentState})` : ''}
                    </span>
                    <span>₹{p.amountRupees}</span>
                  </div>
                ))}
              </div>
            )}
            {receipt.cashTenderedRupees && (
              <div className="flex justify-between">
                <span className="text-zinc-600">Cash received:</span>
                <span>₹{receipt.cashTenderedRupees}</span>
              </div>
            )}
            {receipt.changeReturnedRupees && (
              <div className="flex justify-between font-bold text-zinc-900">
                <span className="font-bold text-zinc-900">Change returned:</span>
                <span>₹{receipt.changeReturnedRupees}</span>
              </div>
            )}
          </div>

          <div className="text-center pt-3 text-[11px] text-zinc-600 space-y-0.5">
            <div>Thank you! Visit again.</div>
            <div className="text-zinc-500">Nexestate POS</div>
          </div>
        </div>
      )}
    </Modal>
  );
}
