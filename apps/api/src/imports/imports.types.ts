import type { AppModuleKey } from '../common/types.js';

export const IMPORT_ENTITY_TYPES = [
  'properties',
  'buildings',
  'spaces',
  'tenants',
  'leases',
  'products',
] as const;

export type ImportEntityType = (typeof IMPORT_ENTITY_TYPES)[number];

export type ImportFileFormat = 'csv' | 'xlsx';
export type ImportDuplicateMode = 'skip_existing' | 'upsert';
export type ImportStockMode = 'set' | 'add';

export interface ImportRowError {
  rowNumber: number;
  identifier?: string;
  field?: string;
  message: string;
}

export interface ImportPreviewRow {
  rowNumber: number;
  action: 'create' | 'update' | 'skip' | 'error';
  identifier: string;
  summary: string;
  error?: string;
}

export interface ImportQuotaSummary {
  resource: 'properties' | 'spaces' | null;
  used: number;
  limit: number | null;
  requestedNew: number;
  exceeded: boolean;
}

export interface ImportExecutionResult {
  entityType: ImportEntityType;
  format: ImportFileFormat;
  dryRun: boolean;
  mode: ImportDuplicateMode;
  totalRows: number;
  createdCount: number;
  updatedCount: number;
  skippedCount: number;
  failedCount: number;
  errors: ImportRowError[];
  previewRows: ImportPreviewRow[];
  quotaCheck: ImportQuotaSummary | null;
}

export interface ImportTemplateMetadata {
  entityType: ImportEntityType;
  stepOrder: number;
  label: string;
  description: string;
  requiredModule: AppModuleKey;
  dependsOn: ImportEntityType[];
  requiredColumns: string[];
  optionalColumns: string[];
  sampleCsv: string;
}
