'use client';

import React, { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  AlertCircle,
  ArrowRight,
  Bed,
  BedDouble,
  Briefcase,
  Building2,
  DoorOpen,
  FileText,
  Hotel,
  Link2,
  Link2Off,
  MapPin,
  Pencil,
  Phone,
  Plus,
  PowerOff,
  Search,
  ShoppingBag,
  Store,
  User,
  Utensils,
  Wrench,
  type LucideIcon,
} from 'lucide-react';
import { useAuth } from '@/context/auth-context';
import { hasBusinessManageAccess, isModuleEnabled } from '@/lib/workspace-access';
import { getPosUrl } from '@/lib/cross-app';
import { ExternalAppLink } from '@/components/ExternalAppLink';
import type { Business, BusinessesSummary, BusinessType, Space } from '@/types';
import {
  assignSpaceToBusiness,
  createBusiness,
  deleteBusiness,
  fetchBusinessesPage,
  fetchBusinessesSummary,
  fetchSpaces,
  terminateSpaceAssignment,
  updateBusiness,
} from '@/lib/api';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Field,
  IconButton,
  DateInput,
  Input,
  LinkButton,
  Modal,
  PageHeader,
  Pagination,
  Select,
  Skeleton,
  useConfirm,
  useToast,
  type BadgeVariant,
} from '@/components/ui';

type StatusFilter = 'all' | 'active' | 'inactive';
type TypeFilter = 'all' | BusinessType;

const BUSINESS_TYPE_META: Record<
  BusinessType,
  { label: string; icon: LucideIcon; badgeVariant: BadgeVariant; example: string }
> = {
  retail_fmcg: {
    label: 'Retail Store / FMCG',
    icon: ShoppingBag,
    badgeVariant: 'warning',
    example: 'e.g. Grocery or clothing shop',
  },
  food_beverage: {
    label: 'Food & Beverage',
    icon: Utensils,
    badgeVariant: 'danger',
    example: 'e.g. Café or restaurant',
  },
  lodge: {
    label: 'Lodge / Guesthouse',
    icon: BedDouble,
    badgeVariant: 'accent',
    example: 'e.g. Hotel or guesthouse',
  },
  dormitory: {
    label: 'Dormitory',
    icon: Bed,
    badgeVariant: 'accent',
    example: 'e.g. Hostel or paying-guest room',
  },
  hotel: {
    label: 'Hotel',
    icon: Hotel,
    badgeVariant: 'accent',
    example: 'e.g. Hotel with rooms and front desk',
  },
  service: {
    label: 'Service / Office',
    icon: Wrench,
    badgeVariant: 'neutral',
    example: 'e.g. Office, clinic, or agency',
  },
  other: {
    label: 'General Commercial',
    icon: Briefcase,
    badgeVariant: 'neutral',
    example: 'e.g. Any other trade',
  },
};

function BusinessesPageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const toast = useToast();
  const confirm = useConfirm();
  const { profile } = useAuth();

  const propertiesEnabled = isModuleEnabled(profile, 'properties');
  const tenancyEnabled = isModuleEnabled(profile, 'tenancy');
  const businessesModuleEnabled = isModuleEnabled(profile, 'businesses');
  const canCreateBusiness = hasBusinessManageAccess(profile);

  const [businesses, setBusinesses] = useState<Business[]>([]);
  const [summary, setSummary] = useState<BusinessesSummary | null>(null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [allSpaces, setAllSpaces] = useState<Space[]>([]);
  const [availableSpaces, setAvailableSpaces] = useState<Space[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('all');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');

  // Register / Edit Business Modal
  const [isBusinessModalOpen, setIsBusinessModalOpen] = useState(false);
  const [editingBusiness, setEditingBusiness] = useState<Business | null>(null);
  const [bizName, setBizName] = useState('');
  const [bizType, setBizType] = useState<BusinessType>('retail_fmcg');
  const [bizStatus, setBizStatus] = useState<'active' | 'inactive'>('active');
  const [contactName, setContactName] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [gstin, setGstin] = useState('');
  const [address, setAddress] = useState('');
  const [stateName, setStateName] = useState('');
  const [businessFormError, setBusinessFormError] = useState<string | null>(null);
  const [isSavingBusiness, setIsSavingBusiness] = useState(false);

  // Assign Space Modal
  const [assigningBusiness, setAssigningBusiness] = useState<Business | null>(null);
  const [spaceSearch, setSpaceSearch] = useState('');
  const [selectedSpaceId, setSelectedSpaceId] = useState('');
  const [startDate, setStartDate] = useState('');
  const [assignmentType, setAssignmentType] = useState<'lease' | 'internal_operation'>('lease');
  const [assignError, setAssignError] = useState<string | null>(null);
  const [isAssigning, setIsAssigning] = useState(false);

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
      const [summaryData, bizPage, fullSpaces] = await Promise.all([
        fetchBusinessesSummary(),
        fetchBusinessesPage({
          page,
          limit: pageSize,
          search: debouncedSearch || undefined,
          businessType: typeFilter === 'all' ? undefined : typeFilter,
          status: statusFilter,
        }),
        propertiesEnabled ? fetchSpaces().catch(() => [] as Space[]) : Promise.resolve([] as Space[]),
      ]);
      const assignableSpaces = fullSpaces.filter(
        (sp) =>
          !sp.assignedBusiness &&
          sp.status !== 'inactive' &&
          sp.status !== 'maintenance' &&
          !sp.accommodationLink &&
          sp.spaceType !== 'accommodation' &&
          sp.spaceType !== 'lodge_room' &&
          sp.spaceType !== 'dorm_bed',
      );
      setSummary(summaryData);
      setBusinesses(bizPage.items);
      setTotal(bizPage.total);
      setTotalPages(bizPage.totalPages);
      if (bizPage.page !== page) {
        setPage(bizPage.page);
      }
      setAvailableSpaces(assignableSpaces);
      setAllSpaces(fullSpaces);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to load businesses';
      setError(msg);
    } finally {
      setIsLoading(false);
    }
  }, [page, pageSize, debouncedSearch, typeFilter, statusFilter, propertiesEnabled]);

  useEffect(() => {
    setStartDate(new Date().toISOString().split('T')[0]);
    loadData();
  }, [loadData]);

  const openRegisterModal = useCallback(() => {
    setEditingBusiness(null);
    setBizName('');
    setBizType('retail_fmcg');
    setBizStatus('active');
    setContactName('');
    setContactPhone('');
    setGstin('');
    setAddress('');
    setStateName('');
    setBusinessFormError(null);
    setIsBusinessModalOpen(true);
  }, []);

  const openEditModal = useCallback((biz: Business) => {
    setEditingBusiness(biz);
    setBizName(biz.name);
    setBizType(biz.businessType);
    setBizStatus(biz.status);
    setContactName(biz.contactName ?? '');
    setContactPhone(biz.contactPhone ?? '');
    setGstin(biz.gstin ?? '');
    setAddress(biz.address ?? '');
    setStateName(biz.stateName ?? '');
    setBusinessFormError(null);
    setIsBusinessModalOpen(true);
  }, []);

  const openAssignModal = useCallback(
    (biz: Business, spacesPool = availableSpaces) => {
      setAssigningBusiness(biz);
      setSpaceSearch('');
      setStartDate(new Date().toISOString().split('T')[0]);
      setAssignmentType('lease');
      setAssignError(null);
      setSelectedSpaceId(spacesPool[0]?.id || '');
      setIsAssigning(false);
    },
    [availableSpaces],
  );

  useEffect(() => {
    if (searchParams.get('new') === '1') {
      openRegisterModal();
      router.replace('/businesses', { scroll: false });
    }
  }, [searchParams, openRegisterModal, router]);

  // Map spaceId -> Space for property links
  const spaceById = useMemo(() => {
    const map = new Map<string, Space>();
    for (const s of allSpaces) {
      map.set(s.id, s);
    }
    return map;
  }, [allSpaces]);

  const summaryStats = useMemo(
    () => ({
      totalBusinesses: summary?.totalBusinesses ?? 0,
      activeCount: summary?.activeCount ?? 0,
      assignedCount: summary?.assignedCount ?? 0,
      availableCount: availableSpaces.length,
    }),
    [summary, availableSpaces.length],
  );

  const assignmentPairs = useMemo(
    () => summary?.assignmentPairs ?? [],
    [summary],
  );

  const filteredAvailableSpaces = useMemo(() => {
    const q = spaceSearch.trim().toLowerCase();
    if (!q) return availableSpaces;
    return availableSpaces.filter(
      (s) =>
        s.identifier.toLowerCase().includes(q) ||
        s.displayName.toLowerCase().includes(q) ||
        (s.propertyName && s.propertyName.toLowerCase().includes(q)) ||
        (s.floorName && s.floorName.toLowerCase().includes(q)),
    );
  }, [availableSpaces, spaceSearch]);

  const effectiveSelectedSpaceId = useMemo(() => {
    if (filteredAvailableSpaces.some((s) => s.id === selectedSpaceId)) {
      return selectedSpaceId;
    }
    return filteredAvailableSpaces[0]?.id || '';
  }, [filteredAvailableSpaces, selectedSpaceId]);

  const handleSaveBusiness = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusinessFormError(null);
    setIsSavingBusiness(true);

    try {
      if (editingBusiness) {
        const updated = await updateBusiness(editingBusiness.id, {
          name: bizName.trim(),
          businessType: bizType,
          contactName: contactName.trim() || undefined,
          contactPhone: contactPhone.trim() || undefined,
          gstin: gstin.trim() || undefined,
          address: address.trim() || undefined,
          stateName: stateName.trim() || undefined,
          status: bizStatus,
        });
        setIsBusinessModalOpen(false);
        setEditingBusiness(null);
        toast.success(`Business "${updated.name}" updated`);
        await loadData();
      } else {
        const created = await createBusiness({
          name: bizName.trim(),
          businessType: bizType,
          contactName: contactName.trim() || undefined,
          contactPhone: contactPhone.trim() || undefined,
          gstin: gstin.trim() || undefined,
          address: address.trim() || undefined,
          stateName: stateName.trim() || undefined,
          status: 'active',
        });
        setIsBusinessModalOpen(false);
        await loadData();
        if (availableSpaces.length > 0) {
          toast.success(
            `Business "${created.name}" registered`,
            'Assign an available space next.',
          );
          openAssignModal(created, availableSpaces);
        } else {
          toast.success(`Business "${created.name}" registered`);
        }
      }
    } catch (err: unknown) {
      setBusinessFormError(
        err instanceof Error
          ? err.message
          : editingBusiness
            ? 'Failed to update business'
            : 'Failed to register business',
      );
    } finally {
      setIsSavingBusiness(false);
    }
  };

  const handleDeactivateBusiness = async (biz: Business) => {
    const ok = await confirm({
      title: `Deactivate "${biz.name}"?`,
      description:
        'This marks the business inactive and releases any active space assignments so those spaces become available again.',
      confirmLabel: 'Deactivate',
      cancelLabel: 'Keep active',
      variant: 'danger',
    });
    if (!ok) return;

    try {
      await deleteBusiness(biz.id);
      toast.success(
        `Business "${biz.name}" deactivated`,
        'Any active space assignments have been released.',
      );
      await loadData();
    } catch (err: unknown) {
      toast.error(
        'Could not deactivate business',
        err instanceof Error ? err.message : 'Please try again.',
      );
    }
  };

  const handleAssignSpace = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assigningBusiness) return;
    setAssignError(null);

    if (!effectiveSelectedSpaceId) {
      setAssignError('Select an available space to assign.');
      return;
    }

    setIsAssigning(true);
    try {
      await assignSpaceToBusiness(assigningBusiness.id, {
        spaceId: effectiveSelectedSpaceId,
        startDate,
        assignmentType,
      });
      toast.success(`Space assigned to "${assigningBusiness.name}"`);
      setAssigningBusiness(null);
      await loadData();
    } catch (err: unknown) {
      setAssignError(err instanceof Error ? err.message : 'Failed to assign space');
    } finally {
      setIsAssigning(false);
    }
  };

  const handleReleaseAssignment = async (
    businessId: string,
    assignmentId: string,
    spaceIdentifier: string,
  ) => {
    const ok = await confirm({
      title: `Release "${spaceIdentifier}"?`,
      description:
        'This terminates the space assignment and marks the physical space available for new businesses or leases.',
      confirmLabel: 'Release space',
      cancelLabel: 'Keep assigned',
      variant: 'danger',
    });
    if (!ok) return;

    try {
      await terminateSpaceAssignment(businessId, assignmentId);
      toast.success(`Released space "${spaceIdentifier}"`);
      await loadData();
    } catch (err: unknown) {
      toast.error(
        'Could not release space assignment',
        err instanceof Error ? err.message : 'Please try again.',
      );
    }
  };

  const hasActiveFilters =
    searchQuery.trim() !== '' || typeFilter !== 'all' || statusFilter !== 'all';

  return (
    <main id="main-content" className="max-w-7xl mx-auto w-full px-4 sm:px-6 lg:px-8 py-8 flex-1 space-y-6">
      <PageHeader
        title={propertiesEnabled ? 'Businesses & Space Assignments' : 'Shops & Businesses'}
        description={
          propertiesEnabled
            ? 'Register tenant or owner-operated businesses, manage GST details, and link spaces.'
            : 'Register standalone shops with self-contained tax details and registered addresses—no properties required.'
        }
        actions={
          canCreateBusiness ? (
            <Button variant="primary" size="md" onClick={openRegisterModal}>
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span>Register business</span>
            </Button>
          ) : undefined
        }
      />

      {/* B1: Which list should I use? */}
      {tenancyEnabled && (
        <Card
          padding="sm"
          className="border-emerald-500/20 bg-emerald-500/[0.04]"
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm text-zinc-200 leading-relaxed">
              <span className="font-semibold text-zinc-100">Use Businesses</span> for shops you
              operate. <span className="font-semibold text-zinc-100">Use Tenants</span> for
              people/companies that rent from you.
            </p>
            <div className="flex flex-wrap gap-2 shrink-0">
              <LinkButton href="/businesses" variant="secondary" size="sm">
                Businesses
              </LinkButton>
              <LinkButton href="/tenants" variant="secondary" size="sm">
                Tenants
              </LinkButton>
            </div>
          </div>
        </Card>
      )}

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

      {/* Summary Strip */}
      {!isLoading && (
        <div className={`grid grid-cols-1 ${propertiesEnabled ? 'sm:grid-cols-3' : 'sm:grid-cols-2'} gap-3 sm:gap-4`}>
          <Card padding="sm">
            <div className="flex items-center justify-between text-zinc-400">
              <span className="text-xs font-medium">Businesses</span>
              <Briefcase className="w-4 h-4 text-emerald-400" aria-hidden="true" />
            </div>
            <div className="mt-2 text-2xl font-bold text-zinc-100 tabular-nums">
              {summaryStats.totalBusinesses}
            </div>
            <p className="mt-0.5 text-xs text-zinc-400 tabular-nums">
              {summaryStats.activeCount} active
            </p>
          </Card>

          {!propertiesEnabled ? (
            <Card padding="sm">
              <div className="flex items-center justify-between text-zinc-400">
                <span className="text-xs font-medium">Tax ID Configured</span>
                <Store className="w-4 h-4 text-emerald-400" aria-hidden="true" />
              </div>
              <div className="mt-2 text-2xl font-bold text-zinc-100 tabular-nums">
                {businesses.filter((b) => Boolean(b.gstin)).length}
              </div>
              <p className="mt-0.5 text-xs text-zinc-400">
                Standalone tax invoice ready
              </p>
            </Card>
          ) : (
            <>
              <Card padding="sm">
                <div className="flex items-center justify-between text-zinc-400">
                  <span className="text-xs font-medium">Assigned spaces</span>
                  <Link2 className="w-4 h-4 text-emerald-400" aria-hidden="true" />
                </div>
                <div className="mt-2 text-2xl font-bold text-zinc-100 tabular-nums">
                  {summaryStats.assignedCount}
                </div>
                {assignmentPairs.length > 0 ? (
                  <div className="mt-1.5 space-y-1">
                    {assignmentPairs.slice(0, 2).map((pair, index) => (
                      <div
                        key={`${pair.businessName}-${pair.identifier}-${index}`}
                        className="flex items-center gap-1.5 text-xs text-zinc-300"
                      >
                        <span className="truncate max-w-[110px]">{pair.businessName}</span>
                        <ArrowRight className="w-3 h-3 text-emerald-400 shrink-0" aria-hidden="true" />
                        <span className="font-mono font-semibold text-emerald-300">
                          {pair.identifier}
                        </span>
                      </div>
                    ))}
                    {assignmentPairs.length > 2 && (
                      <p className="text-[11px] text-zinc-500">
                        +{assignmentPairs.length - 2} more pairing(s)
                      </p>
                    )}
                  </div>
                ) : (
                  <p className="mt-0.5 text-xs text-zinc-400">Occupied by businesses</p>
                )}
              </Card>

              <Card padding="sm">
                <div className="flex items-center justify-between text-zinc-400">
                  <span className="text-xs font-medium">Available spaces</span>
                  <DoorOpen className="w-4 h-4 text-emerald-400" aria-hidden="true" />
                </div>
                <div className="mt-2 text-2xl font-bold text-zinc-100 tabular-nums">
                  {summaryStats.availableCount}
                </div>
                {availableSpaces.length > 0 ? (
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {availableSpaces.slice(0, 3).map((s) => (
                      <span
                        key={s.id}
                        className="px-1.5 py-0.5 rounded-md border border-zinc-800 bg-zinc-900 font-mono text-[11px] text-zinc-200"
                      >
                        {s.identifier}
                      </span>
                    ))}
                    {availableSpaces.length > 3 && (
                      <span className="text-[11px] text-zinc-500">
                        +{availableSpaces.length - 3} more
                      </span>
                    )}
                  </div>
                ) : (
                  <p className="mt-0.5 text-xs text-zinc-400">Ready for assignment</p>
                )}
              </Card>
            </>
          )}
        </div>
      )}

      {/* Search & Filter Toolbar */}
      {!isLoading && (summaryStats.totalBusinesses > 0 || businesses.length > 0 || hasActiveFilters) && (
        <search>
          <div className="flex flex-col md:flex-row items-stretch md:items-center gap-3">
            <div className="relative flex-1">
              <Search
                className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <Input
                type="search"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setPage(1);
                }}
                placeholder="Search by business, contact, or assigned space..."
                aria-label="Search businesses"
                className="pl-10"
              />
            </div>

            <div className="grid grid-cols-2 sm:flex items-center gap-2.5">
              <Select
                aria-label="Filter by business type"
                value={typeFilter}
                onChange={(e) => {
                  setTypeFilter(e.target.value as TypeFilter);
                  setPage(1);
                }}
                className="sm:w-48"
              >
                <option value="all">All types</option>
                <option value="retail_fmcg">Retail / FMCG</option>
                <option value="food_beverage">Food &amp; Beverage</option>
                <option value="lodge">Lodge / Guesthouse</option>
                <option value="dormitory">Dormitory</option>
                <option value="hotel">Hotel</option>
                <option value="service">Service / Office</option>
                <option value="other">General Commercial</option>
              </Select>

              <Select
                aria-label="Filter by status"
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value as StatusFilter);
                  setPage(1);
                }}
                className="sm:w-36"
              >
                <option value="all">All statuses</option>
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
              </Select>
            </div>
          </div>
        </search>
      )}

      {/* Businesses Grid */}
      {isLoading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {[1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="h-60 rounded-2xl" />
          ))}
        </div>
      ) : summaryStats.totalBusinesses === 0 && businesses.length === 0 && !hasActiveFilters ? (
        <EmptyState
          icon={Briefcase}
          title="No businesses registered yet"
          description={
            propertiesEnabled
              ? 'Register shops, food outlets, lodges, or tenant operations to assign them to your physical spaces.'
              : 'Register a standalone shop with its tax details and address—no property setup needed.'
          }
          primaryAction={
            canCreateBusiness ? (
              <Button variant="primary" size="md" onClick={openRegisterModal}>
                <Plus className="w-4 h-4" aria-hidden="true" />
                <span>Register your first business</span>
              </Button>
            ) : undefined
          }
        />
      ) : businesses.length === 0 ? (
        <EmptyState
          icon={Search}
          title="No matching businesses"
          description="No businesses match your current search or filter criteria."
          primaryAction={
            <Button
              variant="secondary"
              size="md"
              onClick={() => {
                setSearchQuery('');
                setDebouncedSearch('');
                setTypeFilter('all');
                setStatusFilter('all');
                setPage(1);
              }}
            >
              Clear filters
            </Button>
          }
        />
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {businesses.map((biz) => {
            const typeMeta =
              BUSINESS_TYPE_META[biz.businessType] || BUSINESS_TYPE_META.other;
            const TypeIcon = typeMeta.icon;
            const assignedSpaces = biz.assignedSpaces || [];

            return (
              <Card
                key={biz.id}
                padding="md"
                className="flex flex-col justify-between gap-5 hover:border-zinc-700/90 transition-colors"
              >
                <div className="space-y-4">
                  {/* Top Header */}
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-xl border border-zinc-800 bg-zinc-900 text-emerald-400 flex items-center justify-center shrink-0">
                        <TypeIcon className="w-5 h-5" aria-hidden="true" />
                      </div>
                      <div className="min-w-0 space-y-1">
                        <h2 className="text-base font-semibold text-zinc-100 truncate">
                          {biz.name}
                        </h2>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge variant={typeMeta.badgeVariant}>
                            {typeMeta.label}
                          </Badge>
                          <Badge
                            variant={biz.status === 'active' ? 'success' : 'neutral'}
                          >
                            {biz.status === 'active' ? 'Active' : 'Inactive'}
                          </Badge>
                        </div>
                      </div>
                    </div>

                    {hasBusinessManageAccess(profile, biz.id) && (
                      <div className="flex items-center gap-1 shrink-0">
                        <IconButton
                          aria-label={`Edit ${biz.name}`}
                          variant="secondary"
                          onClick={() => openEditModal(biz)}
                        >
                          <Pencil className="w-4 h-4" aria-hidden="true" />
                        </IconButton>
                        {biz.status === 'active' && (
                          <IconButton
                            aria-label={`Deactivate ${biz.name}`}
                            variant="danger"
                            onClick={() => handleDeactivateBusiness(biz)}
                          >
                            <PowerOff className="w-4 h-4" aria-hidden="true" />
                          </IconButton>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Contact & Self-Contained Invoice Details */}
                  <div className="space-y-1.5 text-xs text-zinc-400">
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
                      {biz.contactName ? (
                        <span className="inline-flex items-center gap-1.5 text-zinc-300">
                          <User className="w-3.5 h-3.5 text-zinc-500" aria-hidden="true" />
                          <span>{biz.contactName}</span>
                        </span>
                      ) : null}
                      {biz.contactPhone ? (
                        <span className="inline-flex items-center gap-1.5 font-mono text-zinc-300 tabular-nums">
                          <Phone className="w-3.5 h-3.5 text-zinc-500" aria-hidden="true" />
                          <span>{biz.contactPhone}</span>
                        </span>
                      ) : null}
                      {!biz.contactName && !biz.contactPhone && (
                        <span className="text-zinc-500">No contact details saved</span>
                      )}
                    </div>

                    {(biz.gstin || biz.address || biz.stateName) && (
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-zinc-400">
                        {biz.gstin && (
                          <span className="inline-flex items-center gap-1 font-mono text-zinc-300">
                            <FileText className="w-3 h-3 text-emerald-400" aria-hidden="true" />
                            <span>Tax ID {biz.gstin}</span>
                          </span>
                        )}
                        {(biz.address || biz.stateName) && (
                          <span className="inline-flex items-center gap-1 text-zinc-400">
                            <MapPin className="w-3 h-3 text-zinc-500 shrink-0" aria-hidden="true" />
                            <span>
                              {[biz.address, biz.stateName].filter(Boolean).join(', ')}
                            </span>
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Assigned Spaces (shown when Properties module or assignments exist) */}
                  {(propertiesEnabled || assignedSpaces.length > 0) ? (
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-medium text-zinc-300 tabular-nums">
                          Assigned spaces ({assignedSpaces.length})
                        </span>
                        {businessesModuleEnabled && hasBusinessManageAccess(profile, biz.id) && (
                          biz.status === 'active' ? (
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => openAssignModal(biz)}
                            >
                              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Assign space</span>
                            </Button>
                          ) : (
                            <Button
                              variant="ghost"
                              size="sm"
                              disabled
                              title="Activate this business to assign spaces"
                            >
                              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Assign space</span>
                            </Button>
                          )
                        )}
                      </div>

                    {biz.status !== 'active' && (
                      <p className="text-[11px] text-zinc-500">
                        Inactive businesses cannot take new spaces. Activate
                        this business to assign.
                      </p>
                    )}

                    {assignedSpaces.length === 0 ? (
                      <div className="rounded-xl border border-dashed border-zinc-800 bg-zinc-950/50 px-4 py-4 text-center text-xs text-zinc-400">
                        No spaces assigned yet.
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {assignedSpaces.map((spc) => {
                          const fullSpace = spaceById.get(spc.id);
                          const propertyHref = fullSpace?.propertyId
                            ? `/properties/${fullSpace.propertyId}`
                            : '/properties';
                          const ended =
                            spc.status === 'terminated' ||
                            spc.status === 'expired' ||
                            Boolean(spc.endDate && new Date(spc.endDate) <= new Date());

                          return (
                            <div
                              key={spc.assignmentId}
                              className="rounded-xl border border-zinc-800/80 bg-zinc-950/70 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                            >
                              <div className="flex flex-wrap items-center gap-2 min-w-0">
                                <Link
                                  href={propertyHref}
                                  className="px-2 py-0.5 rounded-md border border-zinc-800 bg-zinc-900 font-mono font-semibold text-zinc-100 hover:border-emerald-500/40 hover:text-emerald-300 transition-colors"
                                >
                                  {spc.identifier}
                                </Link>
                                <span className="text-zinc-200 truncate max-w-[160px]">
                                  {spc.displayName}
                                </span>
                                <span className="text-zinc-400 font-mono tabular-nums">
                                  Since {spc.startDate}
                                  {spc.endDate ? ` · Until ${spc.endDate}` : ''}
                                </span>
                                <span
                                  className={`inline-flex items-center rounded-full px-1.5 py-0.5 text-[11px] font-medium ${
                                    ended
                                      ? 'bg-zinc-800 text-zinc-300'
                                      : 'bg-emerald-500/10 text-emerald-300'
                                  }`}
                                >
                                  {ended ? 'Ended' : 'Ongoing'}
                                </span>
                              </div>

                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() =>
                                  handleReleaseAssignment(
                                    biz.id,
                                    spc.assignmentId,
                                    spc.identifier,
                                  )
                                }
                                className="text-rose-300 hover:text-rose-200 hover:bg-rose-500/10"
                              >
                                <Link2Off className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>Release</span>
                              </Button>
                            </div>
                          );
                        })}
                      </div>
                    )}
                    </div>
                  ) : (
                    <div className="rounded-xl border border-zinc-800/80 bg-zinc-950/50 px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs text-zinc-400">
                      <span className="inline-flex items-center gap-1.5">
                        <Store className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                        <span>Standalone shop (no property space linked)</span>
                      </span>
                      <ExternalAppLink
                        href={getPosUrl(`/pos/${encodeURIComponent(biz.id)}`)}
                        fallbackHref="/businesses"
                        className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-semibold text-zinc-100 transition-colors hover:bg-zinc-800"
                      >
                        <span>Open POS</span>
                      </ExternalAppLink>
                    </div>
                  )}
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
            itemLabel="Businesses per page"
          />
        </div>
      )}

      {/* Modal: Register / Edit Business */}
      <Modal
        open={isBusinessModalOpen}
        onClose={() => {
          setIsBusinessModalOpen(false);
          setEditingBusiness(null);
        }}
        title={editingBusiness ? 'Edit business' : 'Register business'}
        description={
          editingBusiness
            ? 'Update business details, GST invoice details, or active status.'
            : 'Add a retail shop, food outlet, lodge, or service business.'
        }
        size="md"
        footer={
          <>
            <Button
              variant="secondary"
              size="md"
              onClick={() => {
                setIsBusinessModalOpen(false);
                setEditingBusiness(null);
              }}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              form="business-form"
              variant="primary"
              size="md"
              loading={isSavingBusiness}
            >
              {editingBusiness ? 'Save changes' : 'Register business'}
            </Button>
          </>
        }
      >
        <form id="business-form" onSubmit={handleSaveBusiness} className="space-y-4">
          {businessFormError && (
            <div
              role="alert"
              className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-start gap-2"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{businessFormError}</span>
            </div>
          )}

          <Field label="Business Name" required>
            <Input
              name="businessName"
              required
              autoFocus
              placeholder="e.g. Sri Krishna Snacks & FMCG"
              value={bizName}
              onChange={(e) => setBizName(e.target.value)}
            />
          </Field>

          <div className="space-y-1.5">
            <p className="text-xs font-medium text-zinc-300">
              Business Type <span className="text-rose-400">*</span>
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {(Object.keys(BUSINESS_TYPE_META) as BusinessType[]).map((key) => {
                const meta = BUSINESS_TYPE_META[key];
                const Icon = meta.icon;
                const selected = bizType === key;
                return (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setBizType(key)}
                    className={`text-left p-3 rounded-xl border transition-colors cursor-pointer ${
                      selected
                        ? 'border-emerald-500 bg-emerald-500/10'
                        : 'border-zinc-800 bg-zinc-950 hover:border-zinc-700'
                    }`}
                  >
                    <Icon
                      className={`w-5 h-5 mb-2 ${selected ? 'text-emerald-400' : 'text-zinc-400'}`}
                      aria-hidden="true"
                    />
                    <div
                      className={`text-xs font-semibold ${selected ? 'text-emerald-200' : 'text-zinc-200'}`}
                    >
                      {meta.label}
                    </div>
                    <div className="text-[11px] text-zinc-400 mt-0.5">{meta.example}</div>
                  </button>
                );
              })}
            </div>
            <input type="hidden" name="businessType" value={bizType} />
          </div>

          {editingBusiness && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Field label="Status">
                <Select
                  name="businessStatus"
                  value={bizStatus}
                  onChange={(e) =>
                    setBizStatus(e.target.value as 'active' | 'inactive')
                  }
                >
                  <option value="active">Active</option>
                  <option value="inactive">Inactive</option>
                </Select>
              </Field>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Contact Person">
              <Input
                name="contactName"
                autoComplete="name"
                placeholder="e.g. Ramesh Kumar"
                value={contactName}
                onChange={(e) => setContactName(e.target.value)}
              />
            </Field>

            <Field label="Phone Number">
              <Input
                name="contactPhone"
                type="tel"
                autoComplete="tel"
                placeholder="e.g. +91 98450 11223"
                className="font-mono tabular-nums"
                value={contactPhone}
                onChange={(e) => setContactPhone(e.target.value)}
              />
            </Field>
          </div>

          <div className="pt-3 border-t border-zinc-800 space-y-3">
            <div>
              <p className="text-xs font-semibold text-zinc-200">GST invoice details</p>
              <p className="text-[11px] text-zinc-500 mt-0.5">
                Printed on POS tax invoices. Add these before issuing GST invoices.
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Field label="Tax ID (GSTIN)">
                <Input
                  name="gstin"
                  maxLength={15}
                  placeholder="e.g. 19AAACS1234A1Z5"
                  className="font-mono uppercase"
                  value={gstin}
                  onChange={(e) => setGstin(e.target.value.toUpperCase())}
                />
              </Field>
              <Field label="State">
                <Input
                  name="stateName"
                  placeholder="e.g. West Bengal"
                  value={stateName}
                  onChange={(e) => setStateName(e.target.value)}
                />
              </Field>
            </div>
            <Field label="Registered Address">
              <Input
                name="address"
                placeholder="Shop address, city, postal code"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
              />
            </Field>
          </div>
        </form>
      </Modal>

      {/* Modal: Assign Space */}
      <Modal
        open={Boolean(assigningBusiness)}
        onClose={() => setAssigningBusiness(null)}
        title={
          assigningBusiness
            ? `Assign space to ${assigningBusiness.name}`
            : 'Assign space'
        }
        description="Assigning a space marks it occupied until the assignment is released."
        size="md"
        footer={
          availableSpaces.length > 0 ? (
            <>
              <Button
                variant="secondary"
                size="md"
                onClick={() => setAssigningBusiness(null)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                form="assign-business-space-form"
                variant="primary"
                size="md"
                loading={isAssigning}
                disabled={!effectiveSelectedSpaceId}
              >
                Confirm assignment
              </Button>
            </>
          ) : (
            <Button
              variant="secondary"
              size="md"
              onClick={() => setAssigningBusiness(null)}
            >
              Close
            </Button>
          )
        }
      >
        {availableSpaces.length === 0 ? (
          <EmptyState
            icon={Building2}
            title="No available spaces"
            description="Every space is currently occupied or inactive. Add a new space in your property hierarchy or release an existing assignment."
            primaryAction={
              <LinkButton href="/properties" variant="primary" size="md">
                <Plus className="w-4 h-4" aria-hidden="true" />
                <span>Add a space</span>
              </LinkButton>
            }
          />
        ) : (
          <form
            id="assign-business-space-form"
            onSubmit={handleAssignSpace}
            className="space-y-4"
          >
            {assignError && (
              <div
                role="alert"
                className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-start gap-2"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{assignError}</span>
              </div>
            )}

            <Field label="Filter Available Spaces">
              <Input
                type="search"
                value={spaceSearch}
                onChange={(e) => setSpaceSearch(e.target.value)}
                placeholder="Type identifier, property, or floor..."
              />
            </Field>

            <Field
              label="Available Space"
              required
              hint={
                filteredAvailableSpaces.length === 0
                  ? 'No available spaces match your search filter.'
                  : `${filteredAvailableSpaces.length} available space(s) shown.`
              }
            >
              <Select
                name="spaceId"
                required
                value={effectiveSelectedSpaceId}
                onChange={(e) => setSelectedSpaceId(e.target.value)}
                className="font-mono"
              >
                {filteredAvailableSpaces.length === 0 ? (
                  <option value="">No matching spaces</option>
                ) : (
                  filteredAvailableSpaces.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.identifier} — {s.displayName} ({s.propertyName || 'Property'} ·{' '}
                      {s.floorName || 'Floor'}
                      {s.activeLease
                        ? ` · Active lease ${s.activeLease.leaseNumber} (${s.activeLease.tenantName})`
                        : ''}
                      )
                    </option>
                  ))
                )}
              </Select>
            </Field>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Field
                label="Effective Start Date"
                required
                hint="Stored as YYYY-MM-DD in workspace time."
              >
                <DateInput
                  name="startDate"

                  required
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                />
              </Field>

              <Field
                label="Assignment Type"
                required
                hint={
                  <>
                    <span className="block">
                      External Tenant Lease — someone else runs the shop.
                    </span>
                    <span className="block">Owner Operated — you run it.</span>
                  </>
                }
              >
                <Select
                  name="assignmentType"
                  value={assignmentType}
                  onChange={(e) =>
                    setAssignmentType(e.target.value as 'lease' | 'internal_operation')
                  }
                >
                  <option value="lease">External Tenant Lease</option>
                  <option value="internal_operation">Owner Operated</option>
                </Select>
              </Field>
            </div>
          </form>
        )}
      </Modal>
    </main>
  );
}

export default function BusinessesPage() {
  return (
    <Suspense
      fallback={
        <main id="main-content" className="max-w-7xl mx-auto w-full px-4 sm:px-6 lg:px-8 py-8 flex-1 space-y-6">
          <Skeleton className="h-16 rounded-2xl" />
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {[1, 2].map((i) => (
              <Skeleton key={i} className="h-56 rounded-2xl" />
            ))}
          </div>
        </main>
      }
    >
      <BusinessesPageContent />
    </Suspense>
  );
}
