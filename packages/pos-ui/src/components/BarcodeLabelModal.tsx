'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Barcode, Printer } from 'lucide-react';
import type { Business, Product } from '@nexestate/types';
import { formatPaise } from '@nexestate/api-client';
import { Button, Input, Modal, Select } from '@nexestate/ui';
import { buildBarcodeSvgSpec } from '../lib/barcode-svg';
import { generateInternalBarcode } from '../lib/internal-barcode';

export type BarcodeLabelLayout = 'a4_24up' | 'a4_12up' | 'thermal_50x25';

export interface BarcodeLabelModalProps {
  open: boolean;
  business: Business;
  products: Product[];
  onClose: () => void;
}

interface LabelEntry {
  product: Product;
  code: string;
}

function labelCodeForProduct(product: Product): string {
  const persisted = product.barcode?.trim();
  if (persisted) return persisted;
  // Products without a manufacturer barcode print a valid internal EAN-13
  // (`200...`) rather than a Code-128 SKU fallback.
  return generateInternalBarcode(product.id);
}

export function BarcodeLabelModal({
  open,
  business,
  products,
  onClose,
}: BarcodeLabelModalProps) {
  const [layout, setLayout] = useState<BarcodeLabelLayout>('a4_24up');
  const [copiesByProduct, setCopiesByProduct] = useState<Record<string, number>>({});
  const [showShopName, setShowShopName] = useState(true);
  const [showSellingPrice, setShowSellingPrice] = useState(true);
  const [showMrp, setShowMrp] = useState(true);
  const [showPackSize, setShowPackSize] = useState(true);

  useEffect(() => {
    if (!open) return;
    setCopiesByProduct((prev) => {
      const next: Record<string, number> = {};
      for (const p of products) {
        next[p.id] = prev[p.id] ?? 1;
      }
      return next;
    });
  }, [open, products]);

  const plannedLabelCount = useMemo(
    () =>
      products.reduce(
        (sum, p) =>
          sum + Math.max(0, Math.min(99, copiesByProduct[p.id] ?? 1)),
        0,
      ),
    [products, copiesByProduct],
  );

  // Cap DOM/print payload size: a full-catalog "match stock" run can
  // otherwise expand to tens of thousands of SVG labels and freeze the tab.
  const MAX_EXPANDED_LABELS = 5000;
  const expandedLabels = useMemo<LabelEntry[]>(() => {
    const list: LabelEntry[] = [];
    for (const product of products) {
      const count = Math.max(0, Math.min(99, copiesByProduct[product.id] ?? 1));
      const code = labelCodeForProduct(product);
      for (let i = 0; i < count && list.length < MAX_EXPANDED_LABELS; i += 1) {
        list.push({ product, code });
      }
      if (list.length >= MAX_EXPANDED_LABELS) break;
    }
    return list;
  }, [products, copiesByProduct]);

  const setAllCopiesToStock = () => {
    const next: Record<string, number> = {};
    for (const p of products) {
      next[p.id] = Math.max(1, Math.min(99, Math.round(p.currentStock) || 1));
    }
    setCopiesByProduct(next);
  };

  const resetAllCopiesToOne = () => {
    const next: Record<string, number> = {};
    for (const p of products) {
      next[p.id] = 1;
    }
    setCopiesByProduct(next);
  };

  const handlePrint = () => {
    if (expandedLabels.length === 0) return;
    window.print();
  };

  if (!open) return null;

  const gridClass =
    layout === 'a4_24up'
      ? 'grid grid-cols-1 sm:grid-cols-3 gap-2.5 print:grid-cols-3 print:gap-2'
      : layout === 'a4_12up'
        ? 'grid grid-cols-1 sm:grid-cols-2 gap-3 print:grid-cols-2 print:gap-3'
        : 'flex flex-col items-center gap-3 print:block';

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Barcode & Shelf-Label Printing · ${business.name}`}
      description="Print scan-ready EAN-13 / Code 128 shelf tags and product stickers using your laser, inkjet, or thermal label printer."
      size="lg"
      dialogClassName={`printable-receipt-dialog printable-labels-dialog printable-labels-${layout}`}
      footer={
        <div className="w-full flex flex-wrap items-center justify-between gap-2 print:hidden">
          <div className="text-xs text-zinc-400 tabular-nums">
            {products.length} {products.length === 1 ? 'SKU' : 'SKUs'} ·{' '}
            <strong className="text-zinc-200">{expandedLabels.length}</strong>{' '}
            {expandedLabels.length === 1 ? 'label' : 'labels'} ready
            {plannedLabelCount > MAX_EXPANDED_LABELS && (
              <span className="text-amber-300">
                {' '}
                (showing first {MAX_EXPANDED_LABELS.toLocaleString('en-IN')} of{' '}
                {plannedLabelCount.toLocaleString('en-IN')} — print in batches)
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
              disabled={expandedLabels.length === 0}
              onClick={handlePrint}
            >
              <Printer className="w-4 h-4" aria-hidden="true" />
              <span>Print {expandedLabels.length} Labels</span>
            </Button>
          </div>
        </div>
      }
    >
      <div className="space-y-4">
        {/* Label Controls (hidden when printing) */}
        <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-3.5 space-y-3 print:hidden">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
            <div className="space-y-1">
              <label
                htmlFor="label-layout-select"
                className="text-xs font-medium text-zinc-300"
              >
                Label sheet / roll layout
              </label>
              <Select
                id="label-layout-select"
                value={layout}
                onChange={(e) => setLayout(e.target.value as BarcodeLabelLayout)}
                className="min-h-9 text-xs"
              >
                <option value="a4_24up">A4 Sticker Sheet (3 × 8 · 24-up)</option>
                <option value="a4_12up">A4 Wide Shelf Strips (2 × 6 · 12-up)</option>
                <option value="thermal_50x25">Thermal Barcode Roll (50 × 25 mm)</option>
              </Select>
            </div>
            <div className="flex flex-wrap items-center gap-2 justify-start sm:justify-end">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={resetAllCopiesToOne}
              >
                1 label / SKU
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={setAllCopiesToStock}
                title="Set label copies equal to each item's current stock quantity (max 99)"
              >
                Match stock qty
              </Button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-4 text-xs text-zinc-300">
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={showShopName}
                onChange={(e) => setShowShopName(e.target.checked)}
                className="accent-emerald-500 rounded"
              />
              <span>Shop name</span>
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={showSellingPrice}
                onChange={(e) => setShowSellingPrice(e.target.checked)}
                className="accent-emerald-500 rounded"
              />
              <span>Selling price</span>
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={showMrp}
                onChange={(e) => setShowMrp(e.target.checked)}
                className="accent-emerald-500 rounded"
              />
              <span>MRP</span>
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={showPackSize}
                onChange={(e) => setShowPackSize(e.target.checked)}
                className="accent-emerald-500 rounded"
              />
              <span>Pack size / unit</span>
            </label>
          </div>

          {/* Copy Counts per SKU */}
          <div className="max-h-40 overflow-y-auto divide-y divide-zinc-800/70 rounded-lg border border-zinc-800/80 bg-zinc-950/60">
            {products.map((p) => {
              const code = labelCodeForProduct(p);
              const copies = copiesByProduct[p.id] ?? 1;
              return (
                <div
                  key={p.id}
                  className="px-3 py-2 flex items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-medium text-zinc-100 truncate">{p.name}</div>
                    <div className="text-[11px] font-mono text-zinc-400">
                      {code} · {formatPaise(p.sellingPricePaise)} · Stock {p.currentStock}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="text-[11px] text-zinc-400">Qty</span>
                    <Input
                      type="number"
                      min={0}
                      max={99}
                      placeholder="0"
                      aria-label={`Label copies for ${p.name}`}
                      value={copies === 0 ? '' : String(copies)}
                      onChange={(e) => {
                        const val = Math.max(
                          0,
                          Math.min(99, Number.parseInt(e.target.value || '0', 10) || 0),
                        );
                        setCopiesByProduct((prev) => ({ ...prev, [p.id]: val }));
                      }}
                      className="w-16 min-h-8 text-xs text-center tabular-nums"
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Printable Label Preview Grid */}
        {expandedLabels.length === 0 ? (
          <div className="rounded-xl border border-zinc-800 bg-zinc-900/40 p-6 text-center text-xs text-zinc-400 print:hidden">
            <Barcode className="w-6 h-6 mx-auto mb-2 text-zinc-500" aria-hidden="true" />
            Increase label Qty above to 1 or more to preview and print shelf labels.
          </div>
        ) : (
          <div className="printable-receipt-sheet printable-labels-sheet rounded-xl bg-white text-zinc-950 p-4 print:p-0">
            <div className={gridClass}>
              {expandedLabels.map(({ product, code }, index) => {
                const spec = buildBarcodeSvgSpec(code);
                const hasDistinctMrp =
                  product.mrpPaise !== null &&
                  product.mrpPaise !== undefined &&
                  product.mrpPaise > product.sellingPricePaise;
                const isWide = layout === 'a4_12up';
                const isThermal = layout === 'thermal_50x25';

                return (
                  <div
                    key={`${product.id}-${index}`}
                    className={`barcode-label-card border border-zinc-300 rounded-md bg-white text-zinc-950 flex flex-col justify-between break-inside-avoid ${
                      isThermal
                        ? 'w-[50mm] min-h-[25mm] p-1.5 print:border-0 print:rounded-none print:page-break-after-always'
                        : isWide
                          ? 'p-3 min-h-[38mm]'
                          : 'p-2.5 min-h-[32mm]'
                    }`}
                  >
                    <div className="space-y-0.5">
                      {showShopName && (
                        <div className="text-[9px] font-bold uppercase tracking-wide text-zinc-600 truncate">
                          {business.name}
                        </div>
                      )}
                      <div
                        className={`font-bold text-zinc-950 leading-tight line-clamp-2 ${
                          isWide ? 'text-xs' : 'text-[11px]'
                        }`}
                      >
                        {product.name}
                      </div>
                      {showPackSize && (product.packSize || product.unit) && (
                        <div className="text-[9px] text-zinc-600 truncate">
                          {[product.brand, product.packSize || product.unit]
                            .filter(Boolean)
                            .join(' · ')}
                        </div>
                      )}
                    </div>

                    <div className="my-1 flex flex-col items-center">
                      <svg
                        role="img"
                        aria-label={`Barcode ${spec.value} (${spec.symbology})`}
                        viewBox={`0 0 ${spec.totalModules} 32`}
                        shapeRendering="crispEdges"
                        preserveAspectRatio="none"
                        className={`w-full ${isThermal ? 'h-7' : isWide ? 'h-10' : 'h-8'} bg-white`}
                      >
                        <rect
                          x={0}
                          y={0}
                          width={spec.totalModules}
                          height={32}
                          fill="#ffffff"
                        />
                        {spec.bars.map((bar, bi) => (
                          <rect
                            key={bi}
                            x={bar.x}
                            y={1}
                            width={bar.width}
                            height={30}
                            fill="#000000"
                          />
                        ))}
                      </svg>
                      <div className="text-[9px] font-mono tracking-wider text-zinc-900 leading-none mt-0.5">
                        {spec.value}
                      </div>
                    </div>

                    {(showSellingPrice || showMrp) && (
                      <div className="flex items-baseline justify-between gap-2 pt-0.5 border-t border-zinc-200 tabular-nums">
                        {showMrp &&
                        product.mrpPaise !== null &&
                        product.mrpPaise !== undefined ? (
                          <span
                            className={`text-[9px] text-zinc-600 ${
                              hasDistinctMrp ? 'line-through' : ''
                            }`}
                          >
                            MRP {formatPaise(product.mrpPaise)}
                          </span>
                        ) : (
                          <span className="text-[9px] font-mono text-zinc-500">
                            {product.sku}
                          </span>
                        )}
                        {showSellingPrice && (
                          <span
                            className={`font-extrabold text-zinc-950 ${
                              isWide ? 'text-sm' : 'text-xs'
                            }`}
                          >
                            {formatPaise(product.sellingPricePaise)}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
