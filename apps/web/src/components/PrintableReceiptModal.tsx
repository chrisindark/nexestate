'use client';

import React from 'react';
import { PrintableReceipt } from '../types';

interface PrintableReceiptModalProps {
  receipt: PrintableReceipt | null;
  onClose: () => void;
}

export function PrintableReceiptModal({ receipt, onClose }: PrintableReceiptModalProps) {
  if (!receipt) return null;

  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="relative w-full max-w-md rounded-2xl border border-zinc-800 bg-zinc-900 p-6 shadow-2xl text-zinc-100 flex flex-col max-h-[90vh]">
        {/* Header Actions (hidden when printing) */}
        <div className="flex items-center justify-between pb-4 border-b border-zinc-800 print:hidden">
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse" />
            <h3 className="font-semibold text-lg text-white">Bill Generated</h3>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={handlePrint}
              className="px-4 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-medium text-sm flex items-center gap-1.5 shadow-lg shadow-indigo-600/30 transition-all cursor-pointer"
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 17h2a2 2 0 002-2v-4a2 2 0 00-2-2H5a2 2 0 00-2 2v4a2 2 0 002 2h2m2 4h6a2 2 0 002-2v-4a2 2 0 00-2-2H9a2 2 0 00-2 2v4a2 2 0 002 2zm8-12V5a2 2 0 00-2-2H9a2 2 0 00-2 2v4h10z" />
              </svg>
              Print Receipt
            </button>
            <button
              onClick={onClose}
              className="p-1.5 text-zinc-400 hover:text-white rounded-lg hover:bg-zinc-800 transition-colors cursor-pointer"
            >
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>
        </div>

        {/* Printable Thermal Receipt Box */}
        <div className="overflow-y-auto my-4 p-4 rounded-xl bg-white text-zinc-900 font-mono text-xs shadow-inner">
          <div className="text-center space-y-1 pb-3 border-b border-dashed border-zinc-400">
            <div className="font-bold text-base uppercase tracking-wider">{receipt.shopName}</div>
            <div className="text-[11px] text-zinc-600">Location: {receipt.spaceIdentifier}</div>
            <div className="text-[10px] text-zinc-500">Krishna Commercial Complex</div>
            <div className="text-[10px] text-zinc-500 pt-1">Date: {receipt.createdAtFormatted}</div>
            <div className="text-[10px] font-semibold text-zinc-700">Bill No: {receipt.orderNumber}</div>
          </div>

          {/* Line Items */}
          <div className="py-3 border-b border-dashed border-zinc-400 space-y-2">
            <div className="flex justify-between font-bold text-[11px] text-zinc-700 border-b border-zinc-200 pb-1">
              <span>Item Description</span>
              <span className="text-right">Qty x Price = Amt</span>
            </div>
            {receipt.items.map((item, i) => (
              <div key={i} className="flex justify-between items-start text-[11px]">
                <div className="flex-1 pr-2">
                  <div className="font-medium text-zinc-900">{item.productName}</div>
                </div>
                <div className="text-right whitespace-nowrap text-zinc-700">
                  {item.quantity} x ₹{item.unitPriceRupees} = <span className="font-bold text-zinc-900">₹{item.totalRupees}</span>
                </div>
              </div>
            ))}
          </div>

          {/* Totals */}
          <div className="py-2.5 border-b border-dashed border-zinc-400 space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-zinc-600">Subtotal:</span>
              <span>₹{receipt.subtotalRupees}</span>
            </div>
            {parseFloat(receipt.taxRupees) > 0 && (
              <div className="flex justify-between text-xs">
                <span className="text-zinc-600">Tax / GST:</span>
                <span>₹{receipt.taxRupees}</span>
              </div>
            )}
            <div className="flex justify-between font-bold text-sm text-zinc-950 pt-1 border-t border-zinc-300">
              <span>TOTAL AMOUNT:</span>
              <span>₹{receipt.totalRupees}</span>
            </div>
          </div>

          {/* Payment Details */}
          <div className="py-2.5 border-b border-dashed border-zinc-400 text-[11px] space-y-1">
            <div className="flex justify-between">
              <span className="text-zinc-600">Payment Mode:</span>
              <span className="font-bold">{receipt.paymentMethod}</span>
            </div>
            {receipt.cashTenderedRupees && (
              <div className="flex justify-between">
                <span className="text-zinc-600">Cash Received:</span>
                <span>₹{receipt.cashTenderedRupees}</span>
              </div>
            )}
            {receipt.changeReturnedRupees && (
              <div className="flex justify-between font-bold text-zinc-900">
                <span>Change Returned:</span>
                <span>₹{receipt.changeReturnedRupees}</span>
              </div>
            )}
          </div>

          {/* Footer */}
          <div className="text-center pt-3 text-[10px] text-zinc-500 space-y-0.5">
            <div>*** Thank You! Visit Again ***</div>
            <div className="text-[9px] text-zinc-400">Powered by Nexestate Shop System</div>
          </div>
        </div>

        {/* Modal Bottom Actions */}
        <div className="pt-2 flex justify-end gap-2 print:hidden">
          <button
            onClick={onClose}
            className="w-full py-2.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 font-medium text-sm transition-colors cursor-pointer"
          >
            Done (Close)
          </button>
        </div>
      </div>
    </div>
  );
}
