'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ExternalAppLink } from '@/components/ExternalAppLink';
import { getPosUrl } from '@/lib/cross-app';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Play,
  Upload,
} from 'lucide-react';
import {
  downloadImportTemplate,
  executeBulkImport,
  fetchBusinesses,
  fetchImportTemplates,
} from '@/lib/api';
import { useAuth } from '@/context/auth-context';
import { hasModuleAccess } from '@/lib/workspace-access';
import type {
  Business,
  ImportDuplicateMode,
  ImportEntityType,
  ImportExecutionResult,
  ImportFileFormat,
  ImportStockMode,
  ImportTemplateMetadata,
} from '@/types';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Field,
  LinkButton,
  Select,
  Skeleton,
  Textarea,
  useToast,
} from '@/components/ui';

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return window.btoa(binary);
}

const ACTION_BADGE: Record<
  'create' | 'update' | 'skip' | 'error',
  { label: string; variant: 'success' | 'accent' | 'neutral' | 'danger' }
> = {
  create: { label: 'Create', variant: 'success' },
  update: { label: 'Update', variant: 'accent' },
  skip: { label: 'Skip', variant: 'neutral' },
  error: { label: 'Error', variant: 'danger' },
};

export interface GuidedImporterProps {
  initialEntityType?: ImportEntityType;
  onEntityChange?: (entity: ImportEntityType) => void;
}

export function GuidedImporter({
  initialEntityType,
  onEntityChange,
}: GuidedImporterProps) {
  const { profile } = useAuth();
  const toast = useToast();

  const [templates, setTemplates] = useState<ImportTemplateMetadata[]>([]);
  const [businesses, setBusinesses] = useState<Business[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const initialEntityRef = useRef(initialEntityType);
  const [selectedEntity, setSelectedEntity] =
    useState<ImportEntityType>('properties');
  const [format, setFormat] = useState<ImportFileFormat>('csv');
  const [fileName, setFileName] = useState<string | null>(null);
  const [csvText, setCsvText] = useState('');
  const [xlsxBase64, setXlsxBase64] = useState('');
  const [mode, setMode] = useState<ImportDuplicateMode>('skip_existing');
  const [stockMode, setStockMode] = useState<ImportStockMode>('set');
  const [businessId, setBusinessId] = useState('');

  const [busyAction, setBusyAction] = useState<
    'preview' | 'commit' | 'template' | null
  >(null);
  const [result, setResult] = useState<ImportExecutionResult | null>(null);
  const [completedCounts, setCompletedCounts] = useState<
    Partial<Record<ImportEntityType, number>>
  >({});

  const loadMetadata = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const canPosManage = hasModuleAccess(profile, 'pos', 'manage');
      const [tplList, allBusinesses] = await Promise.all([
        fetchImportTemplates(),
        canPosManage
          ? fetchBusinesses().catch(() => [] as Business[])
          : Promise.resolve([] as Business[]),
      ]);
      const bizList = allBusinesses.filter((b) => b.status !== 'inactive');
      setTemplates(tplList);
      setBusinesses(bizList);
      if (bizList.length > 0) {
        setBusinessId((prev) => prev || bizList[0].id);
      }

      if (tplList.length > 0) {
        const requestedEntity = initialEntityRef.current;
        const preferred =
          requestedEntity &&
          tplList.some((t) => t.entityType === requestedEntity)
            ? requestedEntity
            : tplList[0].entityType;
        setSelectedEntity(preferred);
        setMode(preferred === 'products' ? 'upsert' : 'skip_existing');
      }
    } catch (err: unknown) {
      setLoadError(
        err instanceof Error
          ? err.message
          : 'Could not load onboarding import templates.',
      );
    } finally {
      setLoading(false);
    }
  }, [profile]);

  useEffect(() => {
    void loadMetadata();
  }, [loadMetadata]);

  const activeTemplate = useMemo(
    () => templates.find((t) => t.entityType === selectedEntity) ?? null,
    [templates, selectedEntity],
  );

  const resetDraft = (nextEntity?: ImportEntityType) => {
    setCsvText('');
    setXlsxBase64('');
    setFileName(null);
    setResult(null);
    setFormat('csv');
    if (nextEntity) {
      setMode(nextEntity === 'products' ? 'upsert' : 'skip_existing');
    }
  };

  const handleSelectEntity = (entity: ImportEntityType) => {
    setSelectedEntity(entity);
    resetDraft(entity);
    onEntityChange?.(entity);
  };

  const handleDownloadTemplate = async (dlFormat: ImportFileFormat) => {
    if (!activeTemplate) return;
    setBusyAction('template');
    try {
      const blob = await downloadImportTemplate(
        activeTemplate.entityType,
        dlFormat,
      );
      const url = window.URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `nexestate-${activeTemplate.entityType}-template.${dlFormat}`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.URL.revokeObjectURL(url);
    } catch (err: unknown) {
      toast.error(
        'Template download failed',
        err instanceof Error ? err.message : 'Please try again.',
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    // Matches the API caps (csvText <= 5M chars, xlsxBase64 <= 8M chars
    // ~= 6 MB binary); reject before reading the whole file into memory.
    if (file.size > 6_000_000) {
      toast.error(
        'File too large',
        'Imports are limited to about 6 MB. Split large registers into smaller files and import them in batches.',
      );
      e.target.value = '';
      return;
    }
    setResult(null);
    setFileName(file.name);

    const lower = file.name.toLowerCase();
    if (lower.endsWith('.xlsx')) {
      const buffer = await file.arrayBuffer();
      setFormat('xlsx');
      setXlsxBase64(arrayBufferToBase64(buffer));
      setCsvText('');
    } else {
      const text = await file.text();
      setFormat('csv');
      setCsvText(text);
      setXlsxBase64('');
    }
  };

  const handleLoadSample = () => {
    if (!activeTemplate) return;
    setFormat('csv');
    setFileName(`sample-${activeTemplate.entityType}.csv`);
    setXlsxBase64('');
    setCsvText(activeTemplate.sampleCsv);
    setResult(null);
  };

  const hasPayload =
    (format === 'xlsx' && xlsxBase64.trim().length > 0) ||
    (format === 'csv' && csvText.trim().length > 0);

  const runImport = async (dryRun: boolean) => {
    if (!activeTemplate || !hasPayload) return;
    if (activeTemplate.entityType === 'products' && !businessId) {
      toast.error(
        'Select a business first',
        'Create an active POS shop or business before importing products.',
      );
      return;
    }

    setBusyAction(dryRun ? 'preview' : 'commit');
    try {
      const res = await executeBulkImport({
        entityType: activeTemplate.entityType,
        format,
        csvText: format === 'csv' ? csvText : undefined,
        xlsxBase64: format === 'xlsx' ? xlsxBase64 : undefined,
        dryRun,
        mode,
        stockMode:
          activeTemplate.entityType === 'products' ? stockMode : undefined,
        businessId:
          activeTemplate.entityType === 'products' ? businessId : undefined,
      });
      setResult(res);

      if (dryRun) {
        toast.info(
          'Validation preview ready',
          `${res.createdCount + res.updatedCount} ready to apply, ${res.skippedCount} skipped, ${res.failedCount} with row errors.`,
        );
      } else {
        const applied = res.createdCount + res.updatedCount;
        if (applied > 0) {
          setCompletedCounts((prev) => ({
            ...prev,
            [res.entityType]: (prev[res.entityType] ?? 0) + applied,
          }));
        }
        toast.success(
          'Bulk import complete',
          `Created ${res.createdCount}, updated ${res.updatedCount}, skipped ${res.skippedCount}, errors ${res.failedCount}.`,
        );
      }
    } catch (err: unknown) {
      toast.error(
        dryRun ? 'Validation failed' : 'Import failed',
        err instanceof Error ? err.message : 'Please check your file and retry.',
      );
    } finally {
      setBusyAction(null);
    }
  };

  if (loading) {
    return (
      <Card padding="lg" className="space-y-4">
        <Skeleton className="h-7 w-56" />
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-44 w-full" />
      </Card>
    );
  }

  if (loadError) {
    return (
      <Card padding="lg">
        <EmptyState
          icon={AlertTriangle}
          title="Could not load importer"
          description={loadError}
          primaryAction={
            <Button variant="secondary" onClick={() => void loadMetadata()}>
              Retry
            </Button>
          }
        />
      </Card>
    );
  }

  if (!activeTemplate || templates.length === 0) {
    return (
      <Card padding="lg">
        <EmptyState
          icon={FileSpreadsheet}
          title="No import permissions"
          description="You need manage access to Properties, Tenancy, or POS Inventory to run bulk imports."
          primaryAction={
            <LinkButton href="/dashboard" variant="secondary">
              Back to dashboard
            </LinkButton>
          }
        />
      </Card>
    );
  }

  const applicableCount =
    result && result.dryRun
      ? result.createdCount + result.updatedCount
      : 0;

  return (
    <div className="space-y-6">
      {/* Ordered Guided Pipeline */}
      <Card padding="lg" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-zinc-100">
              Guided migration order
            </h2>
            <p className="text-xs text-zinc-400 mt-0.5">
              For property portfolios, upload in order so spaces resolve properties/buildings and leases resolve spaces/tenants. POS shops can jump straight to POS Products.
            </p>
          </div>
          <Badge variant="accent">CSV &amp; Excel (.xlsx)</Badge>
        </div>

        <div
          className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5"
          role="tablist"
          aria-label="Import entity steps"
        >
          {templates.map((tpl, idx) => {
            const active = tpl.entityType === selectedEntity;
            const doneCount = completedCounts[tpl.entityType] ?? 0;
            return (
              <button
                key={tpl.entityType}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => handleSelectEntity(tpl.entityType)}
                className={`text-left rounded-xl border p-3 transition-colors cursor-pointer ${
                  active
                    ? 'border-emerald-500/60 bg-emerald-500/10 text-zinc-100'
                    : 'border-zinc-800/80 bg-zinc-950/50 text-zinc-300 hover:border-zinc-700 hover:bg-zinc-900/60'
                }`}
              >
                <div className="flex items-center justify-between gap-1.5 text-[11px] font-medium text-zinc-400">
                  <span>Step {idx + 1}</span>
                  {doneCount > 0 && (
                    <span className="inline-flex items-center gap-1 text-emerald-400">
                      <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                      {doneCount}
                    </span>
                  )}
                </div>
                <div className="mt-1 text-sm font-semibold">{tpl.label}</div>
              </button>
            );
          })}
        </div>
      </Card>

      {/* Template, Columns & Upload Controls */}
      <Card padding="lg" className="space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <FileSpreadsheet
                className="w-4 h-4 text-emerald-400"
                aria-hidden="true"
              />
              <h2 className="text-base font-semibold text-zinc-100">
                {activeTemplate.label}
              </h2>
            </div>
            <p className="text-sm text-zinc-400 mt-1">
              {activeTemplate.description}
            </p>
            {activeTemplate.dependsOn.length > 0 && (
              <p className="text-xs text-amber-300/90 mt-1">
                Depends on:{' '}
                {activeTemplate.dependsOn
                  .map(
                    (dep) =>
                      templates.find((t) => t.entityType === dep)?.label ?? dep,
                  )
                  .join(' -> ')}
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              loading={busyAction === 'template'}
              onClick={() => void handleDownloadTemplate('csv')}
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>CSV template</span>
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              loading={busyAction === 'template'}
              onClick={() => void handleDownloadTemplate('xlsx')}
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Excel (.xlsx) template</span>
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={handleLoadSample}
            >
              <span>Load sample rows</span>
            </Button>
          </div>
        </div>

        {/* Column Reference */}
        <div className="rounded-xl border border-zinc-800/80 bg-zinc-950/60 p-3.5 space-y-2 text-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-semibold text-zinc-200 mr-1">Required:</span>
            {activeTemplate.requiredColumns.map((col) => (
              <code
                key={col}
                className="rounded bg-emerald-500/10 border border-emerald-500/30 px-1.5 py-0.5 text-emerald-300"
              >
                {col}
              </code>
            ))}
          </div>
          {activeTemplate.optionalColumns.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-semibold text-zinc-400 mr-1">Optional:</span>
              {activeTemplate.optionalColumns.map((col) => (
                <code
                  key={col}
                  className="rounded bg-zinc-900 border border-zinc-800 px-1.5 py-0.5 text-zinc-400"
                >
                  {col}
                </code>
              ))}
            </div>
          )}
        </div>

        {/* Upload + Options */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <Field
            label="Upload CSV or Excel (.xlsx) file"
            hint={
              fileName
                ? `Loaded: ${fileName} (${format.toUpperCase()})`
                : 'Accepts .csv, .tsv, or .xlsx files up to 5,000 rows'
            }
          >
            <label className="flex items-center justify-center gap-2 rounded-xl border border-dashed border-zinc-700 bg-zinc-950/60 px-4 py-2.5 text-sm font-medium text-zinc-200 hover:border-emerald-500/60 hover:bg-zinc-900/70 transition-colors cursor-pointer">
              <Upload className="w-4 h-4 text-emerald-400" aria-hidden="true" />
              <span>{fileName ? 'Replace file' : 'Choose .csv or .xlsx'}</span>
              <input
                type="file"
                accept=".csv,.tsv,.txt,.xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
                onChange={(e) => void handleFileChange(e)}
                className="sr-only"
              />
            </label>
          </Field>

          <Field
            label="Duplicate rows"
            hint="How matching records already in your workspace are handled"
          >
            <Select
              value={mode}
              onChange={(e) => {
                setMode(e.target.value as ImportDuplicateMode);
                setResult(null);
              }}
            >
              <option value="skip_existing">Skip existing matches</option>
              {selectedEntity !== 'leases' && (
                <option value="upsert">Update existing matches</option>
              )}
            </Select>
          </Field>

          {selectedEntity === 'products' ? (
            <Field label="Target POS shop / business">
              <Select
                value={businessId}
                onChange={(e) => {
                  setBusinessId(e.target.value);
                  setResult(null);
                }}
              >
                {businesses.length === 0 ? (
                  <option value="">No active business found</option>
                ) : (
                  businesses.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))
                )}
              </Select>
            </Field>
          ) : (
            <div className="flex items-end pb-1">
              <p className="text-xs text-zinc-500">
                Always run <strong className="text-zinc-300">Validate &amp; Preview</strong> first to check row errors before writing to your workspace.
              </p>
            </div>
          )}
        </div>

        {selectedEntity === 'products' && (
          <div className="max-w-xs">
            <Field label="Stock update rule (for matching SKUs)">
              <Select
                value={stockMode}
                onChange={(e) => {
                  setStockMode(e.target.value as ImportStockMode);
                  setResult(null);
                }}
              >
                <option value="set">Set stock to uploaded value</option>
                <option value="add">Add uploaded quantity to stock</option>
              </Select>
            </Field>
          </div>
        )}

        <Field
          label="Or paste CSV / TSV rows directly"
          hint={
            format === 'xlsx'
              ? 'An Excel (.xlsx) file is loaded above — pasting text here switches to CSV mode.'
              : undefined
          }
        >
          <Textarea
            rows={5}
            value={csvText}
            onChange={(e) => {
              if (e.target.value.length > 5_000_000) return;
              setFormat('csv');
              setXlsxBase64('');
              setCsvText(e.target.value);
              setResult(null);
            }}
            placeholder={activeTemplate.sampleCsv}
            className="font-mono text-xs"
          />
        </Field>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <Button
              type="button"
              variant="secondary"
              size="md"
              loading={busyAction === 'preview'}
              disabled={!hasPayload || busyAction !== null}
              onClick={() => void runImport(true)}
            >
              <Play className="w-4 h-4" aria-hidden="true" />
              <span>Validate &amp; preview (dry-run)</span>
            </Button>

            <Button
              type="button"
              variant="primary"
              size="md"
              loading={busyAction === 'commit'}
              disabled={
                !hasPayload ||
                busyAction !== null ||
                Boolean(result?.quotaCheck?.exceeded) ||
                (result?.dryRun === true && applicableCount === 0)
              }
              onClick={() => void runImport(false)}
            >
              <span>
                {result?.dryRun
                  ? `Confirm & import ${applicableCount} row${applicableCount === 1 ? '' : 's'}`
                  : `Import ${activeTemplate.label}`}
              </span>
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </Button>
          </div>

          <ExternalAppLink
            href={selectedEntity === 'products' ? getPosUrl('/pos') : null}
            fallbackHref={
              selectedEntity === 'products'
                ? '/businesses'
                : selectedEntity === 'tenants' || selectedEntity === 'leases'
                  ? `/${selectedEntity}`
                  : '/properties'
            }
            className="text-xs font-medium text-emerald-400 hover:text-emerald-300"
          >
            View {activeTemplate.label} &rarr;
          </ExternalAppLink>
        </div>
      </Card>

      {/* Dry-run Preview & Per-Row Errors */}
      {result && (
        <Card padding="lg" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <h2 className="text-base font-semibold text-zinc-100">
                {result.dryRun
                  ? 'Dry-run validation preview (no data written)'
                  : 'Import results'}
              </h2>
              <Badge variant={result.dryRun ? 'accent' : 'success'}>
                {result.dryRun ? 'Dry run' : 'Committed'}
              </Badge>
            </div>
            <span className="text-xs text-zinc-400">
              Format: {result.format.toUpperCase()} · Total rows:{' '}
              {result.totalRows}
            </span>
          </div>

          {/* Summary KPIs */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
            <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/5 p-3">
              <div className="text-xs text-zinc-400">
                {result.dryRun ? 'Ready to create' : 'Created'}
              </div>
              <div className="text-xl font-bold text-emerald-400">
                {result.createdCount}
              </div>
            </div>
            <div className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-3">
              <div className="text-xs text-zinc-400">
                {result.dryRun ? 'Ready to update' : 'Updated'}
              </div>
              <div className="text-xl font-bold text-zinc-100">
                {result.updatedCount}
              </div>
            </div>
            <div className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-3">
              <div className="text-xs text-zinc-400">Skipped</div>
              <div className="text-xl font-bold text-zinc-300">
                {result.skippedCount}
              </div>
            </div>
            <div className="rounded-xl border border-rose-500/25 bg-rose-500/5 p-3">
              <div className="text-xs text-zinc-400">Row errors</div>
              <div className="text-xl font-bold text-rose-400">
                {result.failedCount}
              </div>
            </div>
          </div>

          {result.quotaCheck && result.quotaCheck.limit !== null && (
            <div
              className={`rounded-xl border px-3.5 py-2.5 text-xs ${
                result.quotaCheck.exceeded
                  ? 'border-rose-500/40 bg-rose-500/10 text-rose-200'
                  : 'border-zinc-800 bg-zinc-950/60 text-zinc-300'
              }`}
            >
              Quota check ({result.quotaCheck.resource}):{' '}
              <strong>{result.quotaCheck.used}</strong> already used of{' '}
              <strong>{result.quotaCheck.limit}</strong> plan limit (+
              {result.quotaCheck.requestedNew} new).
            </div>
          )}

          {result.errors.length > 0 && (
            <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3.5 space-y-2">
              <div className="text-xs font-semibold text-rose-200">
                Row-level errors ({result.errors.length})
              </div>
              <ul className="space-y-1 text-xs text-rose-100 max-h-48 overflow-y-auto">
                {result.errors.map((err, idx) => (
                  <li key={`${err.rowNumber}-${idx}`}>
                    <strong>Row {err.rowNumber}</strong>
                    {err.identifier ? ` (${err.identifier})` : ''}
                    {err.field ? ` [${err.field}]` : ''}: {err.message}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {result.previewRows.length > 0 && (
            <div className="overflow-x-auto rounded-xl border border-zinc-800/80">
              <table className="w-full text-left text-xs">
                <thead className="bg-zinc-950/90 text-zinc-400 uppercase tracking-wider">
                  <tr>
                    <th className="px-3 py-2.5">Row</th>
                    <th className="px-3 py-2.5">Status</th>
                    <th className="px-3 py-2.5">Identifier</th>
                    <th className="px-3 py-2.5">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/70">
                  {result.previewRows.map((row) => {
                    const badge = ACTION_BADGE[row.action];
                    return (
                      <tr key={`${row.rowNumber}-${row.identifier}`}>
                        <td className="px-3 py-2 text-zinc-400">
                          {row.rowNumber}
                        </td>
                        <td className="px-3 py-2">
                          <Badge variant={badge.variant}>{badge.label}</Badge>
                        </td>
                        <td className="px-3 py-2 font-medium text-zinc-100">
                          {row.identifier}
                        </td>
                        <td className="px-3 py-2 text-zinc-300">
                          {row.error ? (
                            <span className="text-rose-300">{row.error}</span>
                          ) : (
                            row.summary
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}
    </div>
  );
}
