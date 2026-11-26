'use client';

import React, { useState, useMemo } from 'react';
import { Business, Product, CartItem, PrintableReceipt, PaymentMethod } from '../types';
import { checkoutOrder, fetchReceipt, formatPaise } from '../lib/api';
import { useBarcodeScanner } from '../hooks/useBarcodeScanner';
import { PrintableReceiptModal } from './PrintableReceiptModal';

interface PosViewProps {
  business: Business;
  products: Product[];
  onProductUpdated?: () => void;
}

export function PosView({ business, products, onProductUpdated }: PosViewProps) {
  const [cart, setCart] = useState<CartItem[]>([]);
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [manualBarcodeInput, setManualBarcodeInput] = useState<string>('');
  const [feedbackMessage, setFeedbackMessage] = useState<{ text: string; isError?: boolean } | null>(null);

  // Payment Modal State
  const [isPaymentOpen, setIsPaymentOpen] = useState<boolean>(false);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('CASH');
  const [cashTenderedRupees, setCashTenderedRupees] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

  // Receipt Modal State
  const [receipt, setReceipt] = useState<PrintableReceipt | null>(null);

  // Categories extraction
  const categories = useMemo(() => {
    const set = new Set<string>();
    products.forEach((p) => {
      if (p.category) set.add(p.category);
    });
    return ['All', ...Array.from(set)];
  }, [products]);

  // Filtered products for quick-select grid
  const filteredProducts = useMemo(() => {
    return products.filter((p) => {
      const matchesCategory = selectedCategory === 'All' || p.category === selectedCategory;
      const q = searchQuery.toLowerCase().trim();
      const matchesSearch =
        !q ||
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        (p.barcode && p.barcode.includes(q));
      return matchesCategory && matchesSearch;
    });
  }, [products, selectedCategory, searchQuery]);

  // Cart helper functions
  const addToCart = (product: Product, quantity = 1) => {
    setCart((prev) => {
      const existing = prev.find((item) => item.product.id === product.id);
      if (existing) {
        return prev.map((item) =>
          item.product.id === product.id ? { ...item, quantity: item.quantity + quantity } : item,
        );
      }
      return [...prev, { product, quantity }];
    });

    setFeedbackMessage({ text: `Added ${product.name} (Qty: ${quantity})` });
    setTimeout(() => setFeedbackMessage(null), 2500);
  };

  const updateQuantity = (productId: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((item) => {
          if (item.product.id === productId) {
            const newQty = item.quantity + delta;
            return newQty > 0 ? { ...item, quantity: newQty } : null;
          }
          return item;
        })
        .filter((item): item is CartItem => item !== null),
    );
  };

  const removeFromCart = (productId: string) => {
    setCart((prev) => prev.filter((item) => item.product.id !== productId));
  };

  const clearCart = () => {
    setCart([]);
  };

  // Barcode Handler (Global Hardware Scanner)
  const handleBarcodeScanned = (barcode: string) => {
    const matched = products.find((p) => p.barcode === barcode);
    if (matched) {
      addToCart(matched, 1);
    } else {
      setFeedbackMessage({
        text: `Barcode '${barcode}' not found in ${business.name}!`,
        isError: true,
      });
      setTimeout(() => setFeedbackMessage(null), 3500);
    }
  };

  useBarcodeScanner({
    onScan: handleBarcodeScanned,
    enabled: true,
  });

  const handleManualBarcodeSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const code = manualBarcodeInput.trim();
    if (!code) return;
    handleBarcodeScanned(code);
    setManualBarcodeInput('');
  };

  // Cart Calculations
  const subtotalPaise = useMemo(() => {
    return cart.reduce((acc, item) => acc + item.product.sellingPricePaise * item.quantity, 0);
  }, [cart]);

  const totalPaise = subtotalPaise; // Add tax or discount logic when configured

  const cashTenderedPaise = useMemo(() => {
    const val = parseFloat(cashTenderedRupees);
    return isNaN(val) ? 0 : Math.round(val * 100);
  }, [cashTenderedRupees]);

  const changeReturnedPaise = useMemo(() => {
    if (paymentMethod !== 'CASH' || cashTenderedPaise < totalPaise) return 0;
    return cashTenderedPaise - totalPaise;
  }, [paymentMethod, cashTenderedPaise, totalPaise]);

  // Checkout Action
  const handleCheckout = async () => {
    if (cart.length === 0) return;

    if (paymentMethod === 'CASH' && cashTenderedPaise < totalPaise) {
      alert('Cash tendered is less than total bill amount!');
      return;
    }

    setIsSubmitting(true);
    try {
      const order = await checkoutOrder(business.id, {
        paymentMethod,
        cashTenderedPaise: paymentMethod === 'CASH' ? cashTenderedPaise : undefined,
        items: cart.map((i) => ({ productId: i.product.id, quantity: i.quantity })),
      });

      // Fetch printable receipt
      const receiptData = await fetchReceipt(order.id);
      setReceipt(receiptData);

      // Reset
      setCart([]);
      setIsPaymentOpen(false);
      setCashTenderedRupees('');
      if (onProductUpdated) onProductUpdated();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Checkout failed';
      alert(`Error during checkout: ${msg}`);
    } finally {
      setIsSubmitting(false);
    }
  };

  const setExactCash = () => {
    setCashTenderedRupees((totalPaise / 100).toFixed(2));
  };

  const addCashAmount = (amount: number) => {
    const current = parseFloat(cashTenderedRupees) || 0;
    setCashTenderedRupees((current + amount).toFixed(2));
  };

  const isFmcgShop = business.businessType === 'retail_fmcg';

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* Printable Receipt Modal */}
      <PrintableReceiptModal receipt={receipt} onClose={() => setReceipt(null)} />

      {/* Left Column: Barcode & Product Grid */}
      <div className="lg:col-span-7 xl:col-span-8 space-y-4">
        {/* Barcode Scanner & Search Bar */}
        <div className="p-4 rounded-xl border border-zinc-800 bg-zinc-900/60 backdrop-blur space-y-3">
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse" />
              <span className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
                Hardware Barcode Scanner
              </span>
              <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 font-mono">
                Listening...
              </span>
            </div>
            {feedbackMessage && (
              <div
                className={`text-xs px-3 py-1 rounded-lg font-medium transition-all ${
                  feedbackMessage.isError
                    ? 'bg-rose-500/20 text-rose-300 border border-rose-500/30'
                    : 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                }`}
              >
                {feedbackMessage.text}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
            <form onSubmit={handleManualBarcodeSubmit} className="sm:col-span-6 flex gap-1.5">
              <div className="relative flex-1">
                <input
                  type="text"
                  placeholder="Scan or type barcode (e.g. 8901491101837)..."
                  value={manualBarcodeInput}
                  onChange={(e) => setManualBarcodeInput(e.target.value)}
                  className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-indigo-500 font-mono"
                />
              </div>
              <button
                type="submit"
                className="px-3 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium cursor-pointer transition-colors"
              >
                Scan
              </button>
            </form>

            <div className="sm:col-span-6">
              <input
                type="text"
                placeholder="Search products by name or SKU..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-indigo-500"
              />
            </div>
          </div>
        </div>

        {/* Category Tabs */}
        <div className="flex items-center gap-2 overflow-x-auto pb-1 scrollbar-thin">
          {categories.map((cat) => (
            <button
              key={cat}
              onClick={() => setSelectedCategory(cat)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-all cursor-pointer ${
                selectedCategory === cat
                  ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/30'
                  : 'bg-zinc-900/60 hover:bg-zinc-800 text-zinc-400 border border-zinc-800/80'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        {/* Product Quick-Select Grid */}
        <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-3 max-h-[620px] overflow-y-auto pr-1">
          {filteredProducts.map((p) => {
            const isLow = p.currentStock <= p.lowStockThreshold;
            return (
              <div
                key={p.id}
                onClick={() => addToCart(p, 1)}
                className="group relative p-3.5 rounded-xl border border-zinc-800 bg-zinc-900/40 hover:bg-zinc-800/60 hover:border-indigo-500/40 transition-all cursor-pointer flex flex-col justify-between space-y-2"
              >
                <div>
                  <div className="flex items-start justify-between gap-1">
                    <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-400">
                      {p.category}
                    </span>
                    <span
                      className={`text-[10px] font-medium px-1.5 py-0.5 rounded ${
                        isLow ? 'bg-amber-500/20 text-amber-300' : 'text-zinc-500'
                      }`}
                    >
                      Stock: {p.currentStock}
                    </span>
                  </div>
                  <h4 className="font-semibold text-xs text-white mt-1.5 leading-snug group-hover:text-indigo-300 transition-colors line-clamp-2">
                    {p.name}
                  </h4>
                  {p.barcode && (
                    <div className="text-[10px] font-mono text-zinc-500 mt-0.5">
                      Barcode: {p.barcode}
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-between pt-1 border-t border-zinc-800/60">
                  <span className="text-sm font-bold text-white">
                    {formatPaise(p.sellingPricePaise)}
                  </span>
                  <span className="text-[11px] font-medium text-indigo-400 group-hover:text-indigo-300">
                    + Add
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Right Column: Live Bill / Current Order */}
      <div className="lg:col-span-5 xl:col-span-4 flex flex-col justify-between rounded-2xl border border-zinc-800 bg-zinc-900/60 backdrop-blur p-5 shadow-xl min-h-[580px]">
        <div>
          {/* Bill Header */}
          <div className="flex items-center justify-between pb-3 border-b border-zinc-800">
            <div>
              <h3 className="font-bold text-base text-white">Current Bill</h3>
              <p className="text-xs text-zinc-400">
                {business.name} • {business.spaceName || 'Shop Space'}
              </p>
            </div>
            {cart.length > 0 && (
              <button
                onClick={clearCart}
                className="text-xs text-zinc-400 hover:text-rose-400 transition-colors cursor-pointer"
              >
                Clear
              </button>
            )}
          </div>

          {/* Cart Items List */}
          <div className="divide-y divide-zinc-800/60 max-h-[360px] overflow-y-auto my-3 pr-1">
            {cart.length === 0 ? (
              <div className="py-16 text-center space-y-2">
                <div className="w-10 h-10 mx-auto rounded-full bg-zinc-800/60 flex items-center justify-center text-zinc-500">
                  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M16 11V7a4 4 0 00-8 0v4M5 9h14l1 12H4L5 9z" />
                  </svg>
                </div>
                <div className="text-sm font-medium text-zinc-400">Bill is empty</div>
                <p className="text-xs text-zinc-500 max-w-xs mx-auto">
                  {isFmcgShop
                    ? 'Scan product barcode with scanner or click products on the left.'
                    : 'Tap on meal packs or items to add to this order.'}
                </p>
              </div>
            ) : (
              cart.map((item) => (
                <div key={item.product.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                  <div className="flex-1 pr-2">
                    <div className="font-semibold text-white">{item.product.name}</div>
                    <div className="text-zinc-500 font-mono">
                      {formatPaise(item.product.sellingPricePaise)} each
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      onClick={() => updateQuantity(item.product.id, -1)}
                      className="w-6 h-6 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-300 font-bold flex items-center justify-center transition-colors cursor-pointer"
                    >
                      -
                    </button>
                    <span className="w-6 text-center font-bold text-white text-xs">
                      {item.quantity}
                    </span>
                    <button
                      onClick={() => updateQuantity(item.product.id, 1)}
                      className="w-6 h-6 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-300 font-bold flex items-center justify-center transition-colors cursor-pointer"
                    >
                      +
                    </button>
                  </div>

                  <div className="w-16 text-right font-bold text-white">
                    {formatPaise(item.product.sellingPricePaise * item.quantity)}
                  </div>

                  <button
                    onClick={() => removeFromCart(item.product.id)}
                    className="p-1 text-zinc-500 hover:text-rose-400 transition-colors cursor-pointer"
                  >
                    ×
                  </button>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Bill Summary & Pay Button */}
        <div className="pt-4 border-t border-zinc-800 space-y-3">
          <div className="space-y-1.5 text-xs text-zinc-400">
            <div className="flex justify-between">
              <span>Items in Cart:</span>
              <span className="text-white font-medium">
                {cart.reduce((sum, i) => sum + i.quantity, 0)} items
              </span>
            </div>
            <div className="flex justify-between text-sm font-bold text-white pt-1 border-t border-zinc-800/60">
              <span>Total Payable:</span>
              <span className="text-emerald-400 text-lg">{formatPaise(totalPaise)}</span>
            </div>
          </div>

          <button
            disabled={cart.length === 0}
            onClick={() => setIsPaymentOpen(true)}
            className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 disabled:hover:bg-emerald-600 text-white font-bold text-sm shadow-lg shadow-emerald-600/20 transition-all cursor-pointer flex items-center justify-center gap-2"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 9V7a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2m2 4h10a2 2 0 002-2v-6a2 2 0 00-2-2H9a2 2 0 00-2 2v6a2 2 0 002 2zm7-5a2 2 0 11-4 0 2 2 0 014 0z" />
            </svg>
            Charge {formatPaise(totalPaise)} (Pay)
          </button>
        </div>
      </div>

      {/* Payment Modal */}
      {isPaymentOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-zinc-800 bg-zinc-900 p-6 shadow-2xl text-zinc-100 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-zinc-800">
              <div>
                <h3 className="font-bold text-lg text-white">Settle Payment</h3>
                <p className="text-xs text-zinc-400">{business.name}</p>
              </div>
              <button
                onClick={() => setIsPaymentOpen(false)}
                className="p-1 text-zinc-400 hover:text-white rounded-lg cursor-pointer"
              >
                ✕
              </button>
            </div>

            {/* Total Bill Amount Display */}
            <div className="p-4 rounded-xl bg-zinc-950 border border-zinc-800 text-center space-y-1">
              <span className="text-xs text-zinc-400 uppercase tracking-wider">Total Due</span>
              <div className="text-3xl font-extrabold text-emerald-400">{formatPaise(totalPaise)}</div>
            </div>

            {/* Payment Mode Selector */}
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-zinc-300">Payment Mode</label>
              <div className="grid grid-cols-3 gap-2">
                {(['CASH', 'UPI', 'CARD'] as PaymentMethod[]).map((mode) => (
                  <button
                    key={mode}
                    onClick={() => setPaymentMethod(mode)}
                    className={`py-2 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                      paymentMethod === mode
                        ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/30'
                        : 'bg-zinc-800 hover:bg-zinc-700 text-zinc-400'
                    }`}
                  >
                    {mode}
                  </button>
                ))}
              </div>
            </div>

            {/* Cash Calculations */}
            {paymentMethod === 'CASH' && (
              <div className="space-y-2 p-3 rounded-xl bg-zinc-800/40 border border-zinc-800">
                <div className="flex justify-between items-center text-xs">
                  <span className="text-zinc-300 font-medium">Cash Received from Customer:</span>
                  <button
                    onClick={setExactCash}
                    className="text-[11px] text-indigo-400 hover:text-indigo-300 underline cursor-pointer"
                  >
                    Exact Amount
                  </button>
                </div>

                <div className="relative">
                  <span className="absolute left-3 top-2.5 text-zinc-400 font-bold text-sm">₹</span>
                  <input
                    type="number"
                    step="0.01"
                    placeholder="0.00"
                    value={cashTenderedRupees}
                    onChange={(e) => setCashTenderedRupees(e.target.value)}
                    className="w-full bg-zinc-950 border border-zinc-700 rounded-lg pl-7 pr-3 py-2 text-sm text-white font-mono font-bold focus:outline-none focus:border-indigo-500"
                  />
                </div>

                {/* Quick Tender Buttons */}
                <div className="flex items-center gap-1.5 pt-1">
                  {[50, 100, 200, 500].map((amt) => (
                    <button
                      key={amt}
                      onClick={() => addCashAmount(amt)}
                      className="flex-1 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-[11px] text-zinc-300 font-mono transition-colors cursor-pointer"
                    >
                      +{amt}
                    </button>
                  ))}
                </div>

                {/* Change Due Output */}
                <div className="flex justify-between items-center pt-2 border-t border-zinc-700/60 text-xs">
                  <span className="text-zinc-400 font-medium">Change to Return:</span>
                  <span className="text-base font-extrabold text-amber-400 font-mono">
                    {formatPaise(changeReturnedPaise)}
                  </span>
                </div>
              </div>
            )}

            {paymentMethod === 'UPI' && (
              <div className="p-3 rounded-xl bg-zinc-800/40 border border-zinc-800 text-center space-y-1 text-xs text-zinc-300">
                <div className="font-semibold text-white">Scan Shop UPI QR Code</div>
                <p className="text-zinc-400 text-[11px]">
                  Customer can scan and pay ₹{(totalPaise / 100).toFixed(2)} on PhonePe/GPay/Paytm.
                </p>
              </div>
            )}

            {/* Submit Action */}
            <div className="pt-2 flex gap-2">
              <button
                onClick={() => setIsPaymentOpen(false)}
                className="flex-1 py-2.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-300 font-medium text-xs transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                disabled={isSubmitting}
                onClick={handleCheckout}
                className="flex-2 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-bold text-xs shadow-lg shadow-indigo-600/30 transition-all cursor-pointer flex items-center justify-center gap-1.5"
              >
                {isSubmitting ? 'Processing...' : 'Complete & Print Bill'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
