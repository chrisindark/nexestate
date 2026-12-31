'use client';

import React, { Suspense, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  AlertCircle,
  Building2,
  Eye,
  FileText,
  FolderLock,
  Mail,
  Pencil,
  Phone,
  Plus,
  PowerOff,
  Search,
  User,
  Users,
} from 'lucide-react';
import type { Tenant, TenantStatus, TenantType } from '@/types';
import { EntityDocumentsModal, RevealIdModal } from '@nexestate/pos-ui';
import {
  createTenant,
  deleteTenant,
  fetchTenantsPage,
  formatPaise,
  revealTenantId,
  updateTenant,
} from '@/lib/api';
import { useAuth } from '@/context/auth-context';
import { hasModuleAccess } from '@/lib/workspace-access';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Field,
  GuideSteps,
  IconButton,
  Input,
  LinkButton,
  Modal,
  PageHeader,
  Pagination,
  Select,
  Skeleton,
  Textarea,
  useConfirm,
  useToast,
} from '@/components/ui';

type TypeFilter = 'all' | TenantType;
type StatusFilter = 'all' | TenantStatus;

const PRIVATE_RECORD_HINT =
  'Used only for your records and lease documents; not shown to tenants.';

function TenantsPageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const toast = useToast();
  const confirm = useConfirm();
  const { profile } = useAuth();
  const canManageTenancy = hasModuleAccess(profile, 'tenancy', 'manage');

  const [tenants, setTenants] = useState<Tenant[]>([]);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('all');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('active');

  // Create / Edit Tenant Modal
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingTenant, setEditingTenant] = useState<Tenant | null>(null);
  const [tenantType, setTenantType] = useState<TenantType>('individual');
  const [name, setName] = useState('');
  const [contactPerson, setContactPerson] = useState('');
  const [phone, setPhone] = useState('');
  const [alternatePhone, setAlternatePhone] = useState('');
  const [email, setEmail] = useState('');
  const [idProofType, setIdProofType] = useState('aadhaar');
  const [idProofNumber, setIdProofNumber] = useState('');
  const [permanentAddress, setPermanentAddress] = useState('');
  const [emergencyContactName, setEmergencyContactName] = useState('');
  const [emergencyContactPhone, setEmergencyContactPhone] = useState('');
  const [taxId, setTaxId] = useState('');
  const [taxStateName, setTaxStateName] = useState('');
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [docsTenant, setDocsTenant] = useState<Tenant | null>(null);
  const [revealTenantTarget, setRevealTenantTarget] = useState<Tenant | null>(null);

  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (!trimmed) {
      setDebouncedSearch('');
      return;
    }
    const timer = window.setTimeout(() => {
      setDebouncedSearch(trimmed);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [searchQuery]);

  const loadData = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const pageData = await fetchTenantsPage({
        page,
        limit: pageSize,
        status: statusFilter,
        tenantType: typeFilter === 'all' ? undefined : typeFilter,
        search: debouncedSearch || undefined,
      });
      setTenants(pageData.items);
      setTotal(pageData.total);
      setTotalPages(pageData.totalPages);
      if (pageData.page !== page) {
        setPage(pageData.page);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to load tenants right now.');
    } finally {
      setIsLoading(false);
    }
  }, [page, pageSize, statusFilter, typeFilter, debouncedSearch]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const openCreateModal = useCallback(() => {
    setEditingTenant(null);
    setTenantType('individual');
    setName('');
    setContactPerson('');
    setPhone('');
    setAlternatePhone('');
    setEmail('');
    setIdProofType('aadhaar');
    setIdProofNumber('');
    setPermanentAddress('');
    setEmergencyContactName('');
    setEmergencyContactPhone('');
    setTaxId('');
    setTaxStateName('');
    setNotes('');
    setFormError(null);
    setIsModalOpen(true);
  }, []);

  useEffect(() => {
    if (searchParams.get('new') === '1') {
      openCreateModal();
      router.replace('/tenants');
    }
  }, [searchParams, openCreateModal, router]);

  const openEditModal = (t: Tenant) => {
    setEditingTenant(t);
    setTenantType(t.tenantType);
    setName(t.name);
    setContactPerson(t.contactPerson || '');
    setPhone(t.phone || '');
    setAlternatePhone(t.alternatePhone || '');
    setEmail(t.email || '');
    setIdProofType(t.idProofType || 'aadhaar');
    setIdProofNumber('');
    setPermanentAddress(t.permanentAddress || '');
    setEmergencyContactName(t.emergencyContactName || '');
    setEmergencyContactPhone(t.emergencyContactPhone || '');
    setTaxId(t.taxId || '');
    setTaxStateName(t.taxStateName || '');
    setNotes(t.notes || '');
    setFormError(null);
    setIsModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setFormError('Tenant name is required.');
      return;
    }

    setIsSaving(true);
    setFormError(null);
    try {
      if (editingTenant) {
        await updateTenant(editingTenant.id, {
          tenantType,
          name: name.trim(),
          contactPerson: contactPerson.trim() || null,
          phone: phone.trim() || null,
          alternatePhone: alternatePhone.trim() || null,
          email: email.trim() || null,
          idProofType:
            idProofNumber.trim() || editingTenant.hasIdProof
              ? idProofType
              : undefined,
          idProofNumber: idProofNumber.trim() || undefined,
          permanentAddress: permanentAddress.trim() || null,
          emergencyContactName: emergencyContactName.trim() || null,
          emergencyContactPhone: emergencyContactPhone.trim() || null,
          taxId: taxId.trim().toUpperCase() || null,
          taxStateName: taxStateName.trim() || null,
          notes: notes.trim() || null,
        });
        toast.success('Tenant updated', name.trim());
      } else {
        await createTenant({
          tenantType,
          name: name.trim(),
          contactPerson: contactPerson.trim() || undefined,
          phone: phone.trim() || undefined,
          alternatePhone: alternatePhone.trim() || undefined,
          email: email.trim() || undefined,
          idProofType: idProofNumber.trim() ? idProofType : undefined,
          idProofNumber: idProofNumber.trim() || undefined,
          permanentAddress: permanentAddress.trim() || undefined,
          emergencyContactName: emergencyContactName.trim() || undefined,
          emergencyContactPhone: emergencyContactPhone.trim() || undefined,
          taxId: taxId.trim().toUpperCase() || undefined,
          taxStateName: taxStateName.trim() || undefined,
          notes: notes.trim() || undefined,
        });
        toast.success('Tenant added', name.trim());
      }
      setIsModalOpen(false);
      await loadData();
    } catch (err: unknown) {
      setFormError(err instanceof Error ? err.message : 'Unable to save tenant.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeactivate = async (t: Tenant) => {
    const ok = await confirm({
      title: `Deactivate ${t.name}?`,
      description:
        'Deactivating removes the tenant from active selection. Tenants with active leases cannot be deactivated until those leases end.',
      confirmLabel: 'Deactivate',
      variant: 'danger',
    });
    if (!ok) return;

    try {
      await deleteTenant(t.id);
      toast.success('Tenant deactivated', t.name);
      await loadData();
    } catch (err: unknown) {
      toast.error(
        'Cannot deactivate tenant',
        err instanceof Error ? err.message : 'Request failed.',
      );
    }
  };

  const hasActiveFilters =
    debouncedSearch !== '' || typeFilter !== 'all' || statusFilter !== 'active';

  return (
    <main
      id="main-content"
      className="max-w-7xl mx-auto w-full px-4 sm:px-6 lg:px-8 py-8 flex-1 space-y-6"
    >
      <PageHeader
        title="Tenants"
        description="Directory of residential and commercial tenants, contact details, and balances."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <LinkButton href="/leases?new=1" variant="secondary" size="sm">
              <FileText className="w-4 h-4" aria-hidden="true" />
              <span>New lease</span>
            </LinkButton>
            <Button variant="primary" size="sm" onClick={openCreateModal}>
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span>Add tenant</span>
            </Button>
          </div>
        }
      />

      {/* T1: three-step path from tenant to rent bills */}
      <GuideSteps
        title="How rent tracking works"
        description="Start here, then move to leases and billing."
        current={0}
        steps={[
          { label: 'Add tenant', href: '/tenants?new=1' },
          { label: 'Create lease', href: '/leases?new=1' },
          { label: 'Generate rent bills', href: '/rent' },
        ]}
      />

      {error && (
        <div
          role="alert"
          className="p-4 rounded-xl border border-rose-500/30 bg-rose-500/10 text-rose-200 text-sm flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex items-center gap-2.5">
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
          <Button variant="secondary" size="sm" onClick={loadData}>
            Retry
          </Button>
        </div>
      )}

      {/* Search & Filters */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search
            className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <Input
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setPage(1);
            }}
            placeholder="Search by name, contact person, phone, or email..."
            className="pl-10"
            aria-label="Search tenants"
          />
        </div>
        <div className="flex gap-2">
          <Select
            value={typeFilter}
            onChange={(e) => {
              setTypeFilter(e.target.value as TypeFilter);
              setPage(1);
            }}
            aria-label="Filter by tenant type"
            className="sm:w-44"
          >
            <option value="all">All types</option>
            <option value="individual">Individual</option>
            <option value="company">Company</option>
          </Select>
          <Select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value as StatusFilter);
              setPage(1);
            }}
            aria-label="Filter by status"
            className="sm:w-36"
          >
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
            <option value="all">All statuses</option>
          </Select>
        </div>
      </div>

      {isLoading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-48 rounded-2xl" />
          ))}
        </div>
      ) : tenants.length === 0 ? (
        <EmptyState
          icon={Users}
          title={!hasActiveFilters ? 'No tenants added yet' : 'No matching tenants'}
          description={
            !hasActiveFilters
              ? 'Add residential residents or commercial business tenants before creating leases and tracking rent.'
              : 'Try adjusting your search or filter criteria.'
          }
          primaryAction={
            !hasActiveFilters ? (
              <Button variant="primary" size="lg" onClick={openCreateModal}>
                <Plus className="w-4 h-4" aria-hidden="true" />
                <span>Add your first tenant</span>
              </Button>
            ) : (
              <Button
                variant="secondary"
                size="md"
                onClick={() => {
                  setSearchQuery('');
                  setDebouncedSearch('');
                  setTypeFilter('all');
                  setStatusFilter('active');
                  setPage(1);
                }}
              >
                Clear filters
              </Button>
            )
          }
        />
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {tenants.map((t) => {
            const outstanding = t.outstandingPaise ?? 0;
            return (
              <Card
                key={t.id}
                padding="md"
                className="flex flex-col justify-between gap-4 hover:border-zinc-700 transition-colors"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2.5 min-w-0">
                      <div className="w-9 h-9 rounded-xl bg-zinc-900 border border-zinc-800 flex items-center justify-center shrink-0 text-emerald-400">
                        {t.tenantType === 'company' ? (
                          <Building2 className="w-4 h-4" aria-hidden="true" />
                        ) : (
                          <User className="w-4 h-4" aria-hidden="true" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <h2 className="text-sm font-semibold text-zinc-100 truncate">
                          {t.name}
                        </h2>
                        <div className="flex items-center gap-2 mt-0.5">
                          <Badge variant={t.tenantType === 'company' ? 'accent' : 'neutral'}>
                            {t.tenantType === 'company' ? 'Company' : 'Individual'}
                          </Badge>
                          {t.status === 'inactive' && <Badge variant="danger">Inactive</Badge>}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      {canManageTenancy && (t.hasIdProof || t.idProofMasked || t.idProofNumber) && (
                        <IconButton
                          aria-label={`Reveal ID for ${t.name}`}
                          title="Reveal full ID (audit logged)"
                          onClick={() => setRevealTenantTarget(t)}
                        >
                          <Eye className="w-3.5 h-3.5 text-amber-300" aria-hidden="true" />
                        </IconButton>
                      )}
                      <IconButton
                        aria-label={`KYC documents for ${t.name}`}
                        title="KYC Documents (Government ID / Tax ID / Agreement)"
                        onClick={() => setDocsTenant(t)}
                      >
                        <FolderLock className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                      </IconButton>
                      <IconButton
                        aria-label={`Edit ${t.name}`}
                        onClick={() => openEditModal(t)}
                      >
                        <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                      </IconButton>
                      {t.status === 'active' && (
                        <IconButton
                          aria-label={`Deactivate ${t.name}`}
                          onClick={() => handleDeactivate(t)}
                        >
                          <PowerOff className="w-3.5 h-3.5 text-rose-400" aria-hidden="true" />
                        </IconButton>
                      )}
                    </div>
                  </div>

                  <div className="space-y-1.5 text-xs text-zinc-400">
                    {t.contactPerson && (
                      <p className="truncate">Contact: {t.contactPerson}</p>
                    )}
                    {t.phone && (
                      <p className="flex items-center gap-1.5">
                        <Phone className="w-3.5 h-3.5 text-zinc-500 shrink-0" aria-hidden="true" />
                        <span className="font-mono">{t.phone}</span>
                      </p>
                    )}
                    {t.email && (
                      <p className="flex items-center gap-1.5 truncate">
                        <Mail className="w-3.5 h-3.5 text-zinc-500 shrink-0" aria-hidden="true" />
                        <span className="truncate">{t.email}</span>
                      </p>
                    )}
                    {(t.idProofMasked || t.idProofNumber) && (
                      <p className="text-[11px] text-zinc-500 uppercase tracking-wide">
                        {t.idProofType || 'ID'}:{' '}
                        <span className="font-mono">{t.idProofMasked || t.idProofNumber}</span>
                      </p>
                    )}
                  </div>
                </div>

                <div className="pt-3 border-t border-zinc-800/80 flex items-center justify-between gap-2 text-xs">
                  <div>
                    <span className="text-zinc-400">Active leases: </span>
                    <span className="font-semibold text-zinc-100 tabular-nums">
                      {t.activeLeaseCount ?? 0}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    {outstanding > 0 ? (
                      <Link
                        href={`/rent?tenantId=${t.id}`}
                        className="font-semibold text-amber-300 hover:text-amber-200 tabular-nums"
                      >
                        Due {formatPaise(outstanding)}
                      </Link>
                    ) : (
                      <span className="text-emerald-400 font-medium">Settled</span>
                    )}
                  </div>
                </div>
              </Card>
            );
          })}
          </div>

          <Pagination
            page={page}
            totalPages={totalPages}
            total={total}
            pageSize={pageSize}
            onPageChange={setPage}
            onPageSizeChange={(nextSize) => {
              setPageSize(nextSize);
              setPage(1);
            }}
            itemLabel="Tenants per page"
          />
        </div>
      )}

      {/* Create / Edit Modal */}
      <Modal
        open={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title={editingTenant ? `Edit ${editingTenant.name}` : 'Add tenant'}
        description="Store individual or commercial tenant identity separately from leases."
        size="lg"
        footer={
          <>
            <Button variant="ghost" onClick={() => setIsModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" form="tenant-form" variant="primary" loading={isSaving}>
              {editingTenant ? 'Save changes' : 'Create tenant'}
            </Button>
          </>
        }
      >
        <form id="tenant-form" onSubmit={handleSave} className="space-y-4">
          {formError && (
            <div
              role="alert"
              className="p-3 rounded-xl border border-rose-500/30 bg-rose-500/10 text-rose-200 text-xs"
            >
              {formError}
            </div>
          )}

          <div className="space-y-1.5">
            <p className="text-xs font-medium text-zinc-300">
              Tenant type <span className="text-rose-400">*</span>
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                type="button"
                aria-pressed={tenantType === 'individual'}
                onClick={() => setTenantType('individual')}
                className={`text-left p-3 rounded-xl border transition-colors cursor-pointer ${
                  tenantType === 'individual'
                    ? 'border-emerald-500 bg-emerald-500/10'
                    : 'border-zinc-800 bg-zinc-950 hover:border-zinc-700'
                }`}
              >
                <User
                  className={`w-4 h-4 mb-1.5 ${tenantType === 'individual' ? 'text-emerald-400' : 'text-zinc-400'}`}
                  aria-hidden="true"
                />
                <div className="text-xs font-semibold text-zinc-100">Individual</div>
                <div className="text-[11px] text-zinc-400 mt-0.5">
                  A person renting a home or shop
                </div>
              </button>
              <button
                type="button"
                aria-pressed={tenantType === 'company'}
                onClick={() => setTenantType('company')}
                className={`text-left p-3 rounded-xl border transition-colors cursor-pointer ${
                  tenantType === 'company'
                    ? 'border-emerald-500 bg-emerald-500/10'
                    : 'border-zinc-800 bg-zinc-950 hover:border-zinc-700'
                }`}
              >
                <Building2
                  className={`w-4 h-4 mb-1.5 ${tenantType === 'company' ? 'text-emerald-400' : 'text-zinc-400'}`}
                  aria-hidden="true"
                />
                <div className="text-xs font-semibold text-zinc-100">Company</div>
                <div className="text-[11px] text-zinc-400 mt-0.5">
                  A business or organization renting space
                </div>
              </button>
            </div>
            <input type="hidden" name="tenantType" value={tenantType} />
          </div>

          <Field
            label={tenantType === 'company' ? 'Legal / Business name' : 'Full name'}
            required
          >
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={tenantType === 'company' ? 'Sri Krishna Enterprises' : 'Arjun Menon'}
              required
            />
          </Field>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Primary phone">
              <Input
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+91 98450 12345"
              />
            </Field>
            <Field label="Email address">
              <Input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="tenant@example.in"
              />
            </Field>
          </div>

          {tenantType === 'company' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Field label="Authorized contact person">
                <Input
                  value={contactPerson}
                  onChange={(e) => setContactPerson(e.target.value)}
                  placeholder="Ramesh Kumar"
                />
              </Field>
              <Field label="Alternate phone">
                <Input
                  value={alternatePhone}
                  onChange={(e) => setAlternatePhone(e.target.value)}
                  placeholder="+91 98450 67890"
                />
              </Field>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="ID proof type" hint={PRIVATE_RECORD_HINT}>
              <Select value={idProofType} onChange={(e) => setIdProofType(e.target.value)}>
                <option value="aadhaar">Government ID</option>
                <option value="pan">Tax ID</option>
                <option value="gstin">Business Tax ID</option>
                <option value="passport">Passport</option>
                <option value="other">Other</option>
              </Select>
            </Field>
            <Field label="ID proof number" hint={PRIVATE_RECORD_HINT}>
              <div className="space-y-1">
                <Input
                  value={idProofNumber}
                  onChange={(e) => setIdProofNumber(e.target.value)}
                  placeholder={
                    editingTenant && (editingTenant.idProofMasked || editingTenant.idProofNumber)
                      ? 'Leave blank to keep current ID'
                      : 'Masked / Reference ID'
                  }
                  autoComplete="off"
                />
                {editingTenant && (editingTenant.idProofMasked || editingTenant.idProofNumber) && (
                  <p className="text-[11px] text-zinc-500">
                    Current: <span className="font-mono">{editingTenant.idProofMasked || editingTenant.idProofNumber}</span>.
                    Enter a new value to replace it.
                  </p>
                )}
              </div>
            </Field>
          </div>

          <Field label="Permanent / Registered address">
            <Textarea
              value={permanentAddress}
              onChange={(e) => setPermanentAddress(e.target.value)}
              placeholder="Street, city, state, postal code"
            />
          </Field>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Emergency contact name" hint={PRIVATE_RECORD_HINT}>
              <Input
                value={emergencyContactName}
                onChange={(e) => setEmergencyContactName(e.target.value)}
              />
            </Field>
            <Field label="Emergency contact phone" hint={PRIVATE_RECORD_HINT}>
              <Input
                value={emergencyContactPhone}
                onChange={(e) => setEmergencyContactPhone(e.target.value)}
              />
            </Field>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Business Tax ID / GSTIN" hint="Optional — used to tag B2B tax invoices">
              <Input
                value={taxId}
                onChange={(e) => setTaxId(e.target.value.toUpperCase())}
                placeholder="e.g. 29AABCU9603R1ZM"
                className="font-mono uppercase"
                maxLength={32}
              />
            </Field>
            <Field label="Tax State / Region" hint="Optional — for inter-state vs. intra-state split">
              <Input
                value={taxStateName}
                onChange={(e) => setTaxStateName(e.target.value)}
                placeholder="e.g. Karnataka"
                maxLength={64}
              />
            </Field>
          </div>

          <Field label="Notes">
            <Textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Optional tenant notes"
            />
          </Field>
        </form>
      </Modal>

      <EntityDocumentsModal
        open={Boolean(docsTenant)}
        title={`KYC & Paperwork · ${docsTenant?.name ?? ''}`}
        entityType="tenant_kyc"
        entityId={docsTenant?.id ?? ''}
        defaultCategory="aadhaar_kyc"
        onClose={() => setDocsTenant(null)}
      />

      <RevealIdModal
        open={Boolean(revealTenantTarget)}
        onClose={() => setRevealTenantTarget(null)}
        subjectName={revealTenantTarget?.name ?? ''}
        onReveal={(reason) => revealTenantId(revealTenantTarget!.id, reason)}
      />
    </main>
  );
}

export default function TenantsPage() {
  return (
    <Suspense
      fallback={
        <div className="max-w-7xl mx-auto w-full px-4 sm:px-6 lg:px-8 py-8 space-y-4">
          <Skeleton className="h-10 w-48" />
          <Skeleton className="h-48 rounded-2xl" />
        </div>
      }
    >
      <TenantsPageContent />
    </Suspense>
  );
}
