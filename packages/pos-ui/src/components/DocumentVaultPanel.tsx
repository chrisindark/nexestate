'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ExternalLink,
  FileText,
  HardDrive,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  DocumentCategory,
  DocumentEntityType,
  OrgUsage,
  VaultDocument,
} from '@nexestate/types';
import {
  deleteVaultDocument,
  fetchDocuments,
  fetchOrganizationUsage,
  getDocumentDownloadUrl,
  uploadVaultFile,
  validateVaultFile,
} from '@nexestate/api-client';
import {
  Badge,
  Button,
  EmptyState,
  Field,
  Input,
  Select,
  Skeleton,
  useConfirm,
  useToast,
} from '@nexestate/ui';

export const VAULT_ENTITY_LABELS: Record<DocumentEntityType, string> = {
  tenant_kyc: 'Tenant KYC',
  lease: 'Signed Lease',
  lodge_guest_id: 'Guest Registration ID',
  dorm_resident_id: 'Dormitory Resident ID',
  expense_receipt: 'Expense Receipt',
  vendor_bill: 'Vendor Bill',
  support_ticket: 'Support Screenshot',
  general: 'General Workspace',
};

export const VAULT_CATEGORY_LABELS: Record<DocumentCategory, string> = {
  aadhaar_kyc: 'Government ID',
  pan_kyc: 'Tax ID',
  signed_agreement: 'Signed Agreement',
  passport_visa: 'Passport / Visa',
  form_c_id: 'Guest Registration ID',
  bill_receipt: 'Bill / Receipt',
  screenshot: 'Screenshot',
  other: 'Other Document',
};

function formatFileSize(bytes: number): string {
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }
  if (bytes >= 1024) {
    return `${Math.round(bytes / 1024)} KB`;
  }
  return `${bytes} B`;
}

export interface DocumentVaultPanelProps {
  entityType?: DocumentEntityType;
  entityId?: string;
  defaultCategory?: DocumentCategory;
  allowEntityFilter?: boolean;
  onStorageChanged?: () => void;
}

export function DocumentVaultPanel({
  entityType,
  entityId,
  defaultCategory = 'other',
  allowEntityFilter = false,
  onStorageChanged,
}: DocumentVaultPanelProps) {
  const toast = useToast();
  const confirm = useConfirm();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const loadGenerationRef = useRef(0);
  const [docs, setDocs] = useState<VaultDocument[]>([]);
  const [usage, setUsage] = useState<OrgUsage | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [filterEntityType, setFilterEntityType] = useState<
    DocumentEntityType | 'all'
  >(entityType ?? 'all');

  // Upload form
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploadTitle, setUploadTitle] = useState('');
  const [uploadCategory, setUploadCategory] =
    useState<DocumentCategory>(defaultCategory);
  const [uploadEntityType, setUploadEntityType] = useState<DocumentEntityType>(
    entityType ?? 'general',
  );
  const [uploadNotes, setUploadNotes] = useState('');
  const [uploading, setUploading] = useState(false);
  const [openingDocId, setOpeningDocId] = useState<string | null>(null);
  const [deletingDocId, setDeletingDocId] = useState<string | null>(null);

  const activeFilterType =
    entityType ?? (filterEntityType === 'all' ? undefined : filterEntityType);

  const loadData = useCallback(async () => {
    const generation = ++loadGenerationRef.current;
    setLoading(true);
    setErrorMsg(null);
    setDocs([]);
    // An entity-scoped panel without an entity id must never list every
    // entity's documents of that type.
    if (entityType && entityType !== 'general' && !entityId) {
      setLoading(false);
      return;
    }
    try {
      const [docRows, orgUsage] = await Promise.all([
        fetchDocuments({
          entityType: activeFilterType,
          entityId,
          limit: 100,
        }),
        // The storage meter is decorative; its absence must never block the list.
        fetchOrganizationUsage().catch(() => null),
      ]);
      if (generation !== loadGenerationRef.current) return;
      setDocs(docRows);
      setUsage(orgUsage);
    } catch (err) {
      if (generation !== loadGenerationRef.current) return;
      setErrorMsg(
        err instanceof Error ? err.message : 'Unable to load vault documents.',
      );
    } finally {
      if (generation === loadGenerationRef.current) {
        setLoading(false);
      }
    }
  }, [activeFilterType, entityId, entityType]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleFilePicked = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] ?? null;
    if (file) {
      const validationError = validateVaultFile(file);
      if (validationError) {
        setErrorMsg(validationError);
        setSelectedFile(null);
        e.target.value = '';
        return;
      }
      setErrorMsg(null);
    }
    setSelectedFile(file);
    if (file && !uploadTitle.trim()) {
      const stem = file.name.replace(/\.[^.]+$/, '');
      setUploadTitle(stem.slice(0, 120));
    }
  };

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (uploading) return;
    if (!selectedFile) {
      setErrorMsg('Choose a PDF, image, or CSV/text file first.');
      return;
    }
    const validationError = validateVaultFile(selectedFile);
    if (validationError) {
      setErrorMsg(validationError);
      return;
    }

    const effectiveEntityType = entityType ?? uploadEntityType;
    if (effectiveEntityType !== 'general' && !entityId) {
      setErrorMsg(
        `To attach directly to a ${VAULT_ENTITY_LABELS[effectiveEntityType]}, open the document vault from that record or upload as General Workspace.`,
      );
      return;
    }

    setUploading(true);
    setErrorMsg(null);
    try {
      await uploadVaultFile({
        file: selectedFile,
        entityType: effectiveEntityType,
        entityId,
        category: uploadCategory,
        title: uploadTitle.trim() || selectedFile.name,
        notes: uploadNotes.trim() || undefined,
      });
      setSelectedFile(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
      setUploadTitle('');
      setUploadNotes('');
      toast.success('Uploaded to Document Vault');
      await loadData();
      onStorageChanged?.();
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Upload to Document Vault failed.';
      setErrorMsg(msg);
      toast.error('Upload failed', msg);
    } finally {
      setUploading(false);
    }
  };

  const handleOpenDocument = async (doc: VaultDocument) => {
    if (openingDocId) return;
    // Open the blank tab synchronously in the click handler so popup
    // blockers cannot swallow it while the signed URL is fetched.
    const win = window.open('', '_blank');
    setOpeningDocId(doc.id);
    try {
      const link = await getDocumentDownloadUrl(doc.id);
      if (!win || win.closed) {
        toast.error(
          'Popup blocked',
          'Allow popups for this site to open vault files in a new tab.',
        );
        return;
      }
      win.location.href = link.downloadUrl;
      try {
        win.opener = null;
      } catch {
        // Navigation already detached the opener in supporting browsers.
      }
    } catch (err) {
      win?.close();
      toast.error(
        'Cannot open file',
        err instanceof Error ? err.message : 'Signed URL unavailable.',
      );
    } finally {
      setOpeningDocId(null);
    }
  };

  const handleDeleteDocument = async (doc: VaultDocument) => {
    if (deletingDocId) return;
    const ok = await confirm({
      title: 'Delete this document?',
      description: `"${doc.title}" will be permanently deleted from the vault. This cannot be undone.`,
      confirmLabel: 'Delete',
      variant: 'danger',
    });
    if (!ok) return;
    setDeletingDocId(doc.id);
    try {
      await deleteVaultDocument(doc.id);
      toast.success(`Deleted "${doc.title}"`);
      await loadData();
      onStorageChanged?.();
    } catch (err) {
      toast.error(
        'Delete failed',
        err instanceof Error ? err.message : 'Unable to delete document.',
      );
    } finally {
      setDeletingDocId(null);
    }
  };

  const storageMeter = usage?.usage?.storageMb;

  return (
    <div className="space-y-4">
      {storageMeter && (
        <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 text-zinc-300">
            <HardDrive className="w-4 h-4 text-emerald-400" aria-hidden="true" />
            <span>
              Vault Storage:{' '}
              <strong className="text-zinc-100">
                {storageMeter.used ?? 0} MB
              </strong>{' '}
              {storageMeter.limit !== null
                ? `/ ${storageMeter.limit >= 1024 ? `${(storageMeter.limit / 1024).toFixed(1)} GB` : `${storageMeter.limit} MB`}`
                : '(unlimited)'}
            </span>
          </div>
          <Badge variant="neutral">Private · org-vault</Badge>
        </div>
      )}

      {errorMsg && (
        <div
          role="alert"
          className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200"
        >
          {errorMsg}
        </div>
      )}

      {/* Upload Form */}
      <form
        onSubmit={handleUpload}
        className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-3.5 space-y-3"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label="File (PDF, PNG, JPEG, WebP, HEIC, CSV, TXT · max 15 MB)" required>
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,.png,.jpg,.jpeg,.webp,.heic,.csv,.txt"
              onChange={handleFilePicked}
              className="block w-full text-xs text-zinc-300 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border file:border-zinc-700 file:bg-zinc-800 file:text-xs file:font-medium file:text-zinc-100 hover:file:bg-zinc-700"
            />
          </Field>
          <Field label="Document Category">
            <Select
              value={uploadCategory}
              onChange={(e) =>
                setUploadCategory(e.target.value as DocumentCategory)
              }
              className="min-h-9 text-xs"
            >
              {Object.entries(VAULT_CATEGORY_LABELS).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </Select>
          </Field>
        </div>

        <div
          className={`grid grid-cols-1 gap-3 ${
            entityType ? 'sm:grid-cols-2' : 'sm:grid-cols-3'
          }`}
        >
          <Field label="Title" required>
            <Input
              type="text"
              value={uploadTitle}
              onChange={(e) => setUploadTitle(e.target.value)}
              placeholder="e.g. Government ID front & back scan"
              maxLength={200}
              required
            />
          </Field>
          {!entityType && (
            <Field label="Scope">
              <Select
                value={uploadEntityType}
                onChange={(e) =>
                  setUploadEntityType(e.target.value as DocumentEntityType)
                }
                className="min-h-9 text-xs"
              >
                <option value="general">General Workspace Document</option>
              </Select>
            </Field>
          )}
          <Field label="Notes (optional)">
            <Input
              type="text"
              value={uploadNotes}
              onChange={(e) => setUploadNotes(e.target.value)}
              placeholder="Verification reference or expiry date"
              maxLength={500}
            />
          </Field>
        </div>
        {!entityType && (
          <p className="text-[11px] text-zinc-500">
            Uploads here are saved as General Workspace documents. To attach
            a file to a specific tenant, lease, guest, expense, or vendor
            bill, open the vault from that record.
          </p>
        )}

        <div className="flex justify-end">
          <Button
            type="submit"
            variant="primary"
            size="sm"
            loading={uploading}
            disabled={!selectedFile}
          >
            <Upload className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Upload to Vault</span>
          </Button>
        </div>
      </form>

      {/* Filter Bar */}
      {allowEntityFilter && !entityType && (
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-zinc-300">
            Stored Documents ({docs.length})
          </span>
          <Select
            aria-label="Filter documents by type"
            value={filterEntityType}
            onChange={(e) =>
              setFilterEntityType(e.target.value as DocumentEntityType | 'all')
            }
            className="w-56 min-h-9 text-xs"
          >
            <option value="all">All permitted types</option>
            {Object.entries(VAULT_ENTITY_LABELS).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </Select>
        </div>
      )}

      {/* List */}
      {loading ? (
        <div className="space-y-2">
          <Skeleton className="h-14 rounded-xl" />
          <Skeleton className="h-14 rounded-xl" />
        </div>
      ) : docs.length === 0 ? (
        <EmptyState
          icon={FileText}
          title="No documents stored yet"
          description="Upload scanned KYC IDs, signed agreements, or receipts securely into your organization's private vault."
        />
      ) : (
        <div className="space-y-2">
          {docs.map((doc) => (
            <div
              key={doc.id}
              className="rounded-xl border border-zinc-800 bg-zinc-900/50 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
            >
              <div className="min-w-0 space-y-0.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-semibold text-zinc-100 truncate">
                    {doc.title}
                  </span>
                  <Badge variant="neutral">
                    {VAULT_CATEGORY_LABELS[doc.category] || doc.category}
                  </Badge>
                  {!entityType && (
                    <Badge variant="accent">
                      {VAULT_ENTITY_LABELS[doc.entityType] || doc.entityType}
                    </Badge>
                  )}
                </div>
                <div className="text-[11px] text-zinc-400">
                  {doc.fileName} · {formatFileSize(doc.byteSize)} ·{' '}
                  {new Date(doc.createdAt).toLocaleDateString('en-IN', {
                    timeZone: 'Asia/Kolkata',
                    day: '2-digit',
                    month: 'short',
                    year: 'numeric',
                  })}
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  loading={openingDocId === doc.id}
                  aria-label={`Open ${doc.title}`}
                  onClick={() => void handleOpenDocument(doc)}
                >
                  <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Open</span>
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  loading={deletingDocId === doc.id}
                  aria-label={`Delete ${doc.title}`}
                  onClick={() => void handleDeleteDocument(doc)}
                  title="Delete document"
                >
                  <Trash2
                    className="w-3.5 h-3.5 text-rose-400"
                    aria-hidden="true"
                  />
                </Button>
              </div>
            </div>
          ))}
          {docs.length >= 100 && (
            <p className="text-[11px] text-zinc-500">
              Showing the latest 100 documents — narrow the filter to find older files.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
