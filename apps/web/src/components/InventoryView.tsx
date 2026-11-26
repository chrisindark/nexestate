'use client';

import React, { useState } from 'react';
import { Business, Product } from '../types';
import { adjustStock, createProduct, formatPaise } from '../lib/api';

interface InventoryViewProps {
  business: Business;
  products: Product[];
  onRefresh: () => void;
}

export function InventoryView({ business, products, onRefresh }: InventoryViewProps) {
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [onlyLowStock, setOnlyLowStock] = useState(false);

  // Stock Adjustment Modal
  const [adjustingProduct, setAdjustingProduct] = useState<Product | null>(null);
  const [adjustDelta, setAdjustDelta] = useState<string>('10');
  const [adjustType, setAdjustType] = useState<'STOCK_IN' | 'STOCK_OUT' | 'DAMAGE' | 'ADJUSTMENT'>('STOCK_IN');
  const [adjustNotes, setAdjustNotes] = useState<string>('');
  const [isAdjusting, setIsAdjusting] = useState(false);

  // Add Product Modal
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [newProductName, setNewProductName] = useState('');
  const [newProductSku, setNewProductSku] = useState('');
  const [newProductBarcode, setNewProductBarcode] = useState('');
  const [newProductCategory, setNewProductCategory] = useState('Chips & Snacks');
  const [newCostRupees, setNewCostRupees] = useState('');
  const [newSellingRupees, setNewSellingRupees] = useState('');
  const [newStock, setNewStock] = useState('20');
  const [newUnit, setNewUnit] = useState('packet');
  const [isAdding, setIsAdding] = useState(false);

  const categories = Array.from(new Set(products.map((p) => p.category)));

  const filtered = products.filter((p) => {
    if (onlyLowStock && p.currentStock > p.lowStockThreshold) return false;
    if (selectedCategory !== 'All' && p.category !== selectedCategory) return false;
    if (searchTerm) {
      const q = searchTerm.toLowerCase();
      return (
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        (p.barcode && p.barcode.includes(q))
      );
    }
    return true;
  });

  const handleAdjustSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustingProduct) return;

    const delta = parseInt(adjustDelta, 10);
    if (isNaN(delta) || delta === 0) return;

    setIsAdjusting(true);
    try {
      await adjustStock(business.id, {
        productId: adjustingProduct.id,
        quantityDelta: adjustType === 'STOCK_IN' ? Math.abs(delta) : -Math.abs(delta),
        type: adjustType,
        notes: adjustNotes || 'Stock adjustment from web UI',
      });
      setAdjustingProduct(null);
      setAdjustNotes('');
      onRefresh();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Adjustment failed';
      alert(`Error adjusting stock: ${msg}`);
    } finally {
      setIsAdjusting(false);
    }
  };

  const handleAddProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    const costPaise = Math.round((parseFloat(newCostRupees) || 0) * 100);
    const sellingPaise = Math.round((parseFloat(newSellingRupees) || 0) * 100);
    const stock = parseInt(newStock, 10) || 0;

    setIsAdding(true);
    try {
      await createProduct(business.id, {
        name: newProductName,
        sku: newProductSku,
        barcode: newProductBarcode.trim() || undefined,
        category: newProductCategory,
        costPricePaise: costPaise,
        sellingPricePaise: sellingPaise,
        currentStock: stock,
        unit: newUnit,
      });

      setIsAddOpen(false);
      setNewProductName('');
      setNewProductSku('');
      setNewProductBarcode('');
      setNewCostRupees('');
      setNewSellingRupees('');
      onRefresh();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to add product';
      alert(`Error: ${msg}`);
    } finally {
      setIsAdding(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Controls */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 p-4 rounded-xl border border-zinc-800 bg-zinc-900/40">
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            placeholder="Search products by name, SKU, barcode..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-64 bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-1.5 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-indigo-500"
          />

          <select
            value={selectedCategory}
            onChange={(e) => setSelectedCategory(e.target.value)}
            className="bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-1.5 text-xs text-zinc-300 focus:outline-none"
          >
            <option value="All">All Categories</option>
            {categories.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>

          <label className="flex items-center gap-1.5 text-xs text-zinc-400 cursor-pointer pl-2">
            <input
              type="checkbox"
              checked={onlyLowStock}
              onChange={(e) => setOnlyLowStock(e.target.checked)}
              className="rounded bg-zinc-950 border-zinc-800 text-indigo-600 focus:ring-0"
            />
            <span>Low Stock Alert Only</span>
          </label>
        </div>

        <button
          onClick={() => setIsAddOpen(true)}
          className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-medium text-xs flex items-center justify-center gap-1.5 shadow-lg shadow-indigo-600/20 transition-all cursor-pointer"
        >
          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
          </svg>
          Add New Product
        </button>
      </div>

      {/* Inventory Table */}
      <div className="rounded-xl border border-zinc-800 bg-zinc-900/30 overflow-hidden shadow-xl">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-zinc-900/80 text-zinc-400 border-b border-zinc-800 font-semibold uppercase tracking-wider text-[10px]">
              <tr>
                <th className="py-3 px-4">Product Name</th>
                <th className="py-3 px-4">SKU / Barcode</th>
                <th className="py-3 px-4">Category</th>
                <th className="py-3 px-4 text-right">Cost Price</th>
                <th className="py-3 px-4 text-right">Selling Price</th>
                <th className="py-3 px-4 text-right">Stock</th>
                <th className="py-3 px-4 text-center">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/60 text-zinc-300">
              {filtered.map((p) => {
                const isLow = p.currentStock <= p.lowStockThreshold;
                return (
                  <tr key={p.id} className="hover:bg-zinc-800/30 transition-colors">
                    <td className="py-3 px-4 font-semibold text-white">
                      <div>{p.name}</div>
                      <span className="text-[10px] text-zinc-500 font-normal">Unit: {p.unit}</span>
                    </td>
                    <td className="py-3 px-4 font-mono text-[11px]">
                      <div>{p.sku}</div>
                      {p.barcode ? (
                        <div className="text-zinc-500 text-[10px]">EAN: {p.barcode}</div>
                      ) : (
                        <span className="text-zinc-600 text-[10px]">No Barcode</span>
                      )}
                    </td>
                    <td className="py-3 px-4">
                      <span className="px-2 py-0.5 rounded-full bg-zinc-800 text-zinc-400 text-[10px]">
                        {p.category}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-zinc-400">
                      {formatPaise(p.costPricePaise)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono font-bold text-white">
                      {formatPaise(p.sellingPricePaise)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono">
                      <span
                        className={`inline-block px-2 py-0.5 rounded font-bold ${
                          isLow
                            ? 'bg-rose-500/20 text-rose-300 border border-rose-500/30'
                            : 'bg-emerald-500/10 text-emerald-400'
                        }`}
                      >
                        {p.currentStock} {p.unit}s
                      </span>
                    </td>
                    <td className="py-3 px-4 text-center">
                      <button
                        onClick={() => setAdjustingProduct(p)}
                        className="px-2.5 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-[11px] font-medium transition-colors cursor-pointer"
                      >
                        Adjust Stock
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Adjust Stock Modal */}
      {adjustingProduct && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <form
            onSubmit={handleAdjustSubmit}
            className="w-full max-w-sm rounded-2xl border border-zinc-800 bg-zinc-900 p-6 shadow-2xl text-zinc-100 space-y-4"
          >
            <div className="flex items-center justify-between pb-2 border-b border-zinc-800">
              <h3 className="font-bold text-sm text-white">Stock Adjustment</h3>
              <button
                type="button"
                onClick={() => setAdjustingProduct(null)}
                className="text-zinc-400 hover:text-white"
              >
                ✕
              </button>
            </div>

            <div>
              <div className="text-xs font-semibold text-white">{adjustingProduct.name}</div>
              <div className="text-[11px] text-zinc-400">
                Current Stock: <span className="font-bold text-white">{adjustingProduct.currentStock}</span>
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-xs text-zinc-400">Movement Type</label>
              <select
                value={adjustType}
                onChange={(e) =>
                  setAdjustType(
                    e.target.value as 'STOCK_IN' | 'STOCK_OUT' | 'DAMAGE' | 'ADJUSTMENT',
                  )
                }
                className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-white"
              >
                <option value="STOCK_IN">Stock In (Supplier Restock / Purchase)</option>
                <option value="STOCK_OUT">Stock Out (Manual Transfer / Removal)</option>
                <option value="DAMAGE">Damaged / Expired Goods</option>
                <option value="ADJUSTMENT">Audit Count Correction</option>
              </select>
            </div>

            <div className="space-y-1">
              <label className="text-xs text-zinc-400">Quantity Units</label>
              <input
                type="number"
                min="1"
                required
                value={adjustDelta}
                onChange={(e) => setAdjustDelta(e.target.value)}
                className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-white font-mono"
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs text-zinc-400">Reason / Notes</label>
              <input
                type="text"
                placeholder="e.g. New delivery from distributor"
                value={adjustNotes}
                onChange={(e) => setAdjustNotes(e.target.value)}
                className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-white"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setAdjustingProduct(null)}
                className="px-3 py-1.5 rounded-lg bg-zinc-800 text-xs text-zinc-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isAdjusting}
                className="px-4 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-xs text-white font-bold"
              >
                {isAdjusting ? 'Saving...' : 'Update Stock'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Add Product Modal */}
      {isAddOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <form
            onSubmit={handleAddProduct}
            className="w-full max-w-md rounded-2xl border border-zinc-800 bg-zinc-900 p-6 shadow-2xl text-zinc-100 space-y-3"
          >
            <div className="flex items-center justify-between pb-2 border-b border-zinc-800">
              <h3 className="font-bold text-sm text-white">Add New Product to {business.name}</h3>
              <button type="button" onClick={() => setIsAddOpen(false)} className="text-zinc-400 hover:text-white">
                ✕
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="col-span-2 space-y-1">
                <label className="text-[11px] text-zinc-400">Product Name *</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Britannia Bourbon 150g"
                  value={newProductName}
                  onChange={(e) => setNewProductName(e.target.value)}
                  className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-1.5 text-xs text-white"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[11px] text-zinc-400">SKU Code *</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. BRIT-BOURB-150"
                  value={newProductSku}
                  onChange={(e) => setNewProductSku(e.target.value)}
                  className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-1.5 text-xs text-white font-mono"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[11px] text-zinc-400">Barcode (EAN/UPC)</label>
                <input
                  type="text"
                  placeholder="e.g. 8901063012999"
                  value={newProductBarcode}
                  onChange={(e) => setNewProductBarcode(e.target.value)}
                  className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-1.5 text-xs text-white font-mono"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[11px] text-zinc-400">Category</label>
                <input
                  type="text"
                  required
                  value={newProductCategory}
                  onChange={(e) => setNewProductCategory(e.target.value)}
                  className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-1.5 text-xs text-white"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[11px] text-zinc-400">Unit Type</label>
                <select
                  value={newUnit}
                  onChange={(e) => setNewUnit(e.target.value)}
                  className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-1.5 text-xs text-white"
                >
                  <option value="packet">packet</option>
                  <option value="piece">piece</option>
                  <option value="plate">plate</option>
                  <option value="pack">pack</option>
                  <option value="can">can</option>
                  <option value="bottle">bottle</option>
                </select>
              </div>

              <div className="space-y-1">
                <label className="text-[11px] text-zinc-400">Cost Price (₹)</label>
                <input
                  type="number"
                  step="0.01"
                  required
                  placeholder="25.00"
                  value={newCostRupees}
                  onChange={(e) => setNewCostRupees(e.target.value)}
                  className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-1.5 text-xs text-white font-mono"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[11px] text-zinc-400">Selling Price (₹) *</label>
                <input
                  type="number"
                  step="0.01"
                  required
                  placeholder="30.00"
                  value={newSellingRupees}
                  onChange={(e) => setNewSellingRupees(e.target.value)}
                  className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-1.5 text-xs text-white font-mono font-bold"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[11px] text-zinc-400">Initial Stock</label>
                <input
                  type="number"
                  min="0"
                  value={newStock}
                  onChange={(e) => setNewStock(e.target.value)}
                  className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-1.5 text-xs text-white font-mono"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-zinc-800">
              <button
                type="button"
                onClick={() => setIsAddOpen(false)}
                className="px-3 py-1.5 rounded-lg bg-zinc-800 text-xs text-zinc-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isAdding}
                className="px-4 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-xs text-white font-bold"
              >
                {isAdding ? 'Adding...' : 'Save Product'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
