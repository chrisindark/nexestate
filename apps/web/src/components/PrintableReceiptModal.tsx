'use client';

import React from 'react';
import { Printer } from 'lucide-react';
import type { PrintableReceipt } from '@/types';
import { Button, Modal } from '@/components/ui';

interface PrintableReceiptModalProps {
  receipt: PrintableReceipt | null;
  propertyName?: string | null;
  onClose: () => void;
}

function getReceiptTitle(businessType: string): string {
  if (businessType === 'retail_fmcg') return 'Retail bill';
  if (businessType === 'food_beverage') return 'Food bill';
  return 'Sales receipt';
}

export function PrintableReceiptModal({
  receipt,
  propertyName,
  onClose,
}: PrintableReceiptModalProps) {
  const resolvedProperty = propertyName || receipt?.propertyName || null;

  const handlePrint = () => {
    window.print();
  };

  if (!receipt) return null;

  const docHeading = getReceiptTitle(receipt.businessType);

  return (
    <Modal
      open={Boolean(receipt)}
      onClose={onClose}
      title="Bill generated"
      description={`${docHeading} · ${receipt.orderNumber}`}
      size="sm"
      dialogClassName="printable-receipt-dialog"
      footer={
        <div className="w-full flex items-center justify-between gap-2 print:hidden">
          <Button variant="secondary" size="md" onClick={onClose}>
            Done
          </Button>
          <Button variant="primary" size="md" onClick={handlePrint}>
            <Printer className="w-4 h-4" aria-hidden="true" />
            <span>Print receipt</span>
          </Button>
        </div>
      }
    >
      <div className="printable-receipt-sheet rounded-xl bg-white text-zinc-900 font-mono text-xs p-4 shadow-inner">
        <div className="text-center space-y-1 pb-3 border-b border-dashed border-zinc-400">
          <div className="font-bold text-base uppercase tracking-wider">
            {receipt.shopName}
          </div>
          <div className="text-[11px] font-semibold tracking-wider text-zinc-700 uppercase">
            {docHeading}
          </div>
          {receipt.spaceIdentifier && (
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
            Bill No: {receipt.orderNumber}
          </div>
          {receipt.status === 'VOIDED' && (
            <div className="mt-1 inline-block px-2 py-0.5 bg-rose-100 text-rose-800 font-bold uppercase text-[10px] rounded">
              VOIDED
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
          {parseFloat(receipt.discountRupees) > 0 && (
            <div className="flex justify-between text-xs">
              <span className="text-zinc-600">Discount:</span>
              <span>-₹{receipt.discountRupees}</span>
            </div>
          )}
          {parseFloat(receipt.taxRupees) > 0 && (
            <div className="flex justify-between text-xs">
              <span className="text-zinc-600">Tax / GST:</span>
              <span>₹{receipt.taxRupees}</span>
            </div>
          )}
          {receipt.includedTaxRupees && parseFloat(receipt.includedTaxRupees) > 0 && (
            <div className="flex justify-between text-[11px] text-zinc-600">
              <span>Incl. GST (in price):</span>
              <span>₹{receipt.includedTaxRupees}</span>
            </div>
          )}
          <div className="flex justify-between font-bold text-sm text-zinc-950 pt-1 border-t border-zinc-300">
            <span>Total:</span>
            <span>₹{receipt.totalRupees}</span>
          </div>
        </div>

        <div className="py-2.5 border-b border-dashed border-zinc-400 text-[11px] space-y-1 tabular-nums">
          <div className="flex justify-between">
            <span className="text-zinc-600">Payment mode:</span>
            <span className="font-bold">{receipt.paymentMethod}</span>
          </div>
          {receipt.cashTenderedRupees && (
            <div className="flex justify-between">
              <span className="text-zinc-600">Cash received:</span>
              <span>₹{receipt.cashTenderedRupees}</span>
            </div>
          )}
          {receipt.changeReturnedRupees && (
            <div className="flex justify-between font-bold text-zinc-900">
              <span>Change returned:</span>
              <span>₹{receipt.changeReturnedRupees}</span>
            </div>
          )}
        </div>

        <div className="text-center pt-3 text-[11px] text-zinc-600 space-y-0.5">
          <div>Thank you! Visit again.</div>
          <div className="text-zinc-500">Nexestate POS</div>
        </div>
      </div>
    </Modal>
  );
}
