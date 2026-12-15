'use client';

import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Upload,
} from 'lucide-react';
import type {
  Business,
  ImportDuplicateMode,
  ImportExecutionResult,
  ImportFileFormat,
  ImportStockMode,
} from '@/types';
import {
  downloadImportTemplate,
  executeBulkImport,
  fetchBusinesses,
} from '@/lib/api';
import {
  Badge,
  Button,
  Card,
  Field,
  PageHeader,
  Select,
  Skeleton,
  useToast,
} from '@/components/ui';

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return window.btoa(binary);
}

export default function PosImportPage() {
  const toast = useToast();
  const [businesses, setBusinesses] = useState<Business[]>([]);
  const [businessId, setBusinessId] = useState('');
  const [mode, setMode] = useState<ImportDuplicateMode>('upsert');
  const [stockMode, setStockMode] = useState<ImportStockMode>('set');
  const [fileName, setFileName] = useState<string | null>(null);
  const [format, setFormat] = useState<ImportFileFormat>('csv');
  const [csvText, setCsvText] = useState<string>('');
  const [xlsxBase64, setXlsxBase64] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState<'dry' | 'apply' | null>(null);
  const [result, setResult] = useState<ImportExecutionResult | null>(null);

  useEffect(() => {
    let active = true;
    fetchBusinesses()
      .then((list) => {
        if (!active) return;
        setBusinesses(list);
        if (list[0]) setBusinessId(list[0].id);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleDownload = async (fmt: ImportFileFormat) => {
    try {
      const blob = await downloadImportTemplate('products', fmt);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `nexestate-products-template.${fmt}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err: unknown) {
      toast.error(
        'Template download failed',
        err instanceof Error ? err.message : 'Please try again.',
      );
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setResult(null);
    setFileName(file.name);
    if (file.name.toLowerCase().endsWith('.xlsx')) {
      const buf = await file.arrayBuffer();
      setFormat('xlsx');
      setXlsxBase64(arrayBufferToBase64(buf));
      setCsvText('');
    } else {
      const text = await file.text();
      setFormat('csv');
      setCsvText(text);
      setXlsxBase64('');
    }
  };

  const runImport = async (dryRun: boolean) => {
    if (!businessId) {
      toast.error('Select a shop first');
      return;
    }
    if (!csvText && !xlsxBase64) {
      toast.error('Upload a CSV or .xlsx file first');
      return;
    }

    setRunning(dryRun ? 'dry' : 'apply');
    try {
      const res = await executeBulkImport({
        entityType: 'products',
        format,
        csvText: format === 'csv' ? csvText : undefined,
        xlsxBase64: format === 'xlsx' ? xlsxBase64 : undefined,
        dryRun,
        mode,
        stockMode,
        businessId,
      });
      setResult(res);
      if (dryRun) {
        toast.info('Dry-run complete', `${res.totalRows} rows checked.`);
      } else {
        toast.success(
          'Catalog imported',
          `Created ${res.createdCount}, updated ${res.updatedCount}, failed ${res.failedCount}.`,
        );
      }
    } catch (err: unknown) {
      toast.error(
        'Import failed',
        err instanceof Error ? err.message : 'Please check your file and try again.',
      );
    } finally {
      setRunning(null);
    }
  };

  return (
    <main id="main-content" className="max-w-5xl mx-auto w-full px-4 sm:px-6 lg:px-8 py-6 flex-1 space-y-6">
      <PageHeader
        title="Bulk Product Catalog Import"
        description="Download CSV or Excel (.xlsx) templates, dry-run validate rows, and import barcodes, pricing, GST rates, and opening stock."
        breadcrumbs={[
          { label: 'POS Counter', href: '/pos' },
          { label: 'Import Catalog' },
        ]}
      />

      {loading ? (
        <Skeleton className="h-64 rounded-2xl" />
      ) : (
        <Card padding="lg" className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <FileSpreadsheet className="w-5 h-5 text-emerald-400" aria-hidden="true" />
              <span className="text-sm font-semibold text-zinc-100">
                POS Product Sheet (.csv or .xlsx)
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" size="sm" onClick={() => void handleDownload('csv')}>
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                <span>CSV Template</span>
              </Button>
              <Button variant="secondary" size="sm" onClick={() => void handleDownload('xlsx')}>
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Excel (.xlsx) Template</span>
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Field label="Target Shop" required>
              <Select value={businessId} onChange={(e) => setBusinessId(e.target.value)}>
                {businesses.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Duplicate SKU Handling">
              <Select
                value={mode}
                onChange={(e) => setMode(e.target.value as ImportDuplicateMode)}
              >
                <option value="upsert">Update existing SKUs (upsert)</option>
                <option value="skip_existing">Skip existing SKUs</option>
              </Select>
            </Field>
            <Field label="Stock Update Mode">
              <Select
                value={stockMode}
                onChange={(e) => setStockMode(e.target.value as ImportStockMode)}
              >
                <option value="set">Replace stock count</option>
                <option value="add">Add to existing stock</option>
              </Select>
            </Field>
          </div>

          <div className="space-y-2">
            <label
              htmlFor="pos-import-file"
              className="block text-xs font-medium text-zinc-300"
            >
              Upload spreadsheet (.csv or .xlsx)
            </label>
            <input
              id="pos-import-file"
              type="file"
              accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              onChange={(e) => void handleFileChange(e)}
              className="block w-full text-xs text-zinc-300 file:mr-3 file:rounded-lg file:border file:border-zinc-700 file:bg-zinc-900 file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-zinc-200 hover:file:bg-zinc-800"
            />
            {fileName && (
              <p className="text-[11px] text-emerald-400">
                Loaded {fileName} ({format.toUpperCase()})
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              size="md"
              loading={running === 'dry'}
              disabled={running !== null || (!csvText && !xlsxBase64)}
              onClick={() => void runImport(true)}
            >
              Dry-Run Validate
            </Button>
            <Button
              variant="primary"
              size="md"
              loading={running === 'apply'}
              disabled={running !== null || (!csvText && !xlsxBase64)}
              onClick={() => void runImport(false)}
            >
              <Upload className="w-4 h-4" aria-hidden="true" />
              <span>Import Products</span>
            </Button>
          </div>
        </Card>
      )}

      {result && (
        <Card padding="lg" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              {result.failedCount === 0 ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-400" aria-hidden="true" />
              ) : (
                <AlertCircle className="w-4 h-4 text-amber-400" aria-hidden="true" />
              )}
              <span className="text-sm font-semibold text-zinc-100">
                {result.dryRun ? 'Dry-run validation summary' : 'Import results'}
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5 tabular-nums">
              <Badge variant="neutral">Rows: {result.totalRows}</Badge>
              <Badge variant="success">Create: {result.createdCount}</Badge>
              <Badge variant="accent">Update: {result.updatedCount}</Badge>
              {result.failedCount > 0 && (
                <Badge variant="danger">Errors: {result.failedCount}</Badge>
              )}
            </div>
          </div>

          {result.errors.length > 0 && (
            <div className="space-y-1.5 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200">
              {result.errors.map((err, idx) => (
                <div key={`${err.rowNumber}-${idx}`}>
                  Row {err.rowNumber}
                  {err.field ? ` (${err.field})` : ''}: {err.message}
                </div>
              ))}
            </div>
          )}
        </Card>
      )}
    </main>
  );
}
