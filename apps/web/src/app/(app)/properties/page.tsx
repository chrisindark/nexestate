'use client';

import React, { Suspense, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  AlertCircle,
  ArrowRight,
  Building2,
  ChevronDown,
  DoorOpen,
  Layers,
  MapPin,
  Pencil,
  PieChart,
  Plus,
  PowerOff,
  Search,
} from 'lucide-react';
import type { Property, Space } from '@/types';
import {
  createProperty,
  deleteProperty,
  fetchProperties,
  fetchSpaces,
  updateProperty,
} from '@/lib/api';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Field,
  IconButton,
  Input,
  LinkButton,
  Modal,
  PageHeader,
  Select,
  Skeleton,
  useConfirm,
  useToast,
} from '@/components/ui';

type StatusFilter = 'all' | 'active' | 'inactive';
type SortOption = 'newest' | 'name-asc' | 'spaces-desc' | 'occupancy-desc';

interface PropertyFormState {
  name: string;
  addressLine1: string;
  city: string;
  state: string;
  pincode: string;
}

const EMPTY_FORM: PropertyFormState = {
  name: '',
  addressLine1: '',
  city: 'Bengaluru',
  state: 'Karnataka',
  pincode: '',
};

function PropertyActionsMenu({
  property,
  onEdit,
  onDeactivate,
}: {
  property: Property;
  onEdit: (property: Property) => void;
  onDeactivate: (property: Property) => void;
}) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (e: PointerEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };

    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  return (
    <div ref={containerRef} className="relative">
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        aria-label={`Actions for ${property.name}`}
        onClick={() => setOpen((prev) => !prev)}
        className="inline-flex items-center justify-center gap-1.5 min-h-9 px-3 rounded-[10px] border border-zinc-800 bg-zinc-900/70 hover:bg-zinc-800 text-zinc-300 hover:text-white transition-colors cursor-pointer text-xs font-semibold"
      >
        <span>Actions</span>
        <ChevronDown
          className={`w-3.5 h-3.5 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`}
          aria-hidden="true"
        />
      </button>

      {open && (
        <div
          id={menuId}
          role="menu"
          aria-label={`${property.name} actions`}
          className="absolute right-0 bottom-full mb-2 w-48 rounded-xl border border-zinc-800 bg-surface-1 p-1.5 shadow-2xl z-30"
        >
          <Link
            href={`/properties/${property.id}`}
            role="menuitem"
            onClick={() => setOpen(false)}
            className="flex items-center gap-2.5 px-3 py-2 min-h-10 rounded-lg text-xs font-medium text-zinc-200 hover:bg-zinc-900 hover:text-white transition-colors"
          >
            <Building2 className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
            <span>View hierarchy</span>
          </Link>

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false);
              onEdit(property);
            }}
            className="w-full flex items-center gap-2.5 px-3 py-2 min-h-10 rounded-lg text-xs font-medium text-zinc-200 hover:bg-zinc-900 hover:text-white transition-colors cursor-pointer text-left"
          >
            <Pencil className="w-4 h-4 text-zinc-400 shrink-0" aria-hidden="true" />
            <span>Edit property</span>
          </button>

          {property.status === 'active' && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                onDeactivate(property);
              }}
              className="w-full flex items-center gap-2.5 px-3 py-2 min-h-10 rounded-lg text-xs font-medium text-rose-300 hover:bg-rose-500/10 transition-colors cursor-pointer text-left"
            >
              <PowerOff className="w-4 h-4 text-rose-400 shrink-0" aria-hidden="true" />
              <span>Deactivate</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function PropertiesPageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const toast = useToast();
  const confirm = useConfirm();

  const [properties, setProperties] = useState<Property[]>([]);
  const [spaces, setSpaces] = useState<Space[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [sortBy, setSortBy] = useState<SortOption>('newest');

  // Create / Edit Modal
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingProperty, setEditingProperty] = useState<Property | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [pincodeError, setPincodeError] = useState<string | null>(null);
  const [formData, setFormData] = useState<PropertyFormState>(EMPTY_FORM);

  const loadData = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const [propData, spaceData] = await Promise.all([
        fetchProperties(),
        fetchSpaces().catch(() => [] as Space[]),
      ]);
      setProperties(propData);
      setSpaces(spaceData);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to load properties';
      setError(msg);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const openCreateModal = useCallback(() => {
    setEditingProperty(null);
    setFormData(EMPTY_FORM);
    setFormError(null);
    setPincodeError(null);
    setIsModalOpen(true);
  }, []);

  const openEditModal = useCallback((property: Property) => {
    setEditingProperty(property);
    setFormData({
      name: property.name,
      addressLine1: property.addressLine1,
      city: property.city,
      state: property.state,
      pincode: property.pincode,
    });
    setFormError(null);
    setPincodeError(null);
    setIsModalOpen(true);
  }, []);

  useEffect(() => {
    if (searchParams.get('new') === '1') {
      openCreateModal();
      router.replace('/properties', { scroll: false });
    }
  }, [searchParams, openCreateModal, router]);

  // Occupancy metrics per property from active spaces
  const occupancyByProperty = useMemo(() => {
    const map = new Map<string, { occupied: number; total: number }>();
    for (const space of spaces) {
      if (!space.propertyId || space.status === 'inactive') continue;
      const entry = map.get(space.propertyId) ?? { occupied: 0, total: 0 };
      entry.total += 1;
      if (space.status === 'occupied') {
        entry.occupied += 1;
      }
      map.set(space.propertyId, entry);
    }
    return map;
  }, [spaces]);

  const summaryStats = useMemo(() => {
    const totalProperties = properties.length;
    const totalBuildings = properties.reduce((acc, p) => acc + (p.buildingCount ?? 0), 0);
    const totalSpaces = properties.reduce((acc, p) => acc + (p.spaceCount ?? 0), 0);
    const totalOccupied = Array.from(occupancyByProperty.values()).reduce(
      (acc, v) => acc + v.occupied,
      0,
    );
    const occupancyPct =
      totalSpaces > 0 ? Math.round((totalOccupied / totalSpaces) * 100) : 0;

    return {
      totalProperties,
      totalBuildings,
      totalSpaces,
      totalOccupied,
      occupancyPct,
    };
  }, [properties, occupancyByProperty]);

  const filteredProperties = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();

    const list = properties.filter((p) => {
      if (statusFilter !== 'all' && p.status !== statusFilter) {
        return false;
      }
      if (!query) return true;
      return (
        p.name.toLowerCase().includes(query) ||
        p.city.toLowerCase().includes(query) ||
        p.state.toLowerCase().includes(query) ||
        p.addressLine1.toLowerCase().includes(query) ||
        p.pincode.toLowerCase().includes(query)
      );
    });

    const sorted = [...list];
    sorted.sort((a, b) => {
      if (sortBy === 'name-asc') {
        return a.name.localeCompare(b.name);
      }
      if (sortBy === 'spaces-desc') {
        return (b.spaceCount ?? 0) - (a.spaceCount ?? 0);
      }
      if (sortBy === 'occupancy-desc') {
        const occA = occupancyByProperty.get(a.id);
        const occB = occupancyByProperty.get(b.id);
        const pctA =
          (a.spaceCount ?? 0) > 0 && occA
            ? occA.occupied / (a.spaceCount ?? 1)
            : 0;
        const pctB =
          (b.spaceCount ?? 0) > 0 && occB
            ? occB.occupied / (b.spaceCount ?? 1)
            : 0;
        return pctB - pctA;
      }
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });

    return sorted;
  }, [properties, searchQuery, statusFilter, sortBy, occupancyByProperty]);

  const handleSubmitProperty = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setPincodeError(null);

    const trimmedPincode = formData.pincode.trim();
    if (!/^[1-9][0-9]{5}$/.test(trimmedPincode)) {
      setPincodeError('Enter a valid 6-digit Indian PIN code (e.g. 560001).');
      return;
    }

    const payload = {
      name: formData.name.trim(),
      addressLine1: formData.addressLine1.trim(),
      city: formData.city.trim(),
      state: formData.state.trim(),
      pincode: trimmedPincode,
    };

    setIsSubmitting(true);
    try {
      if (editingProperty) {
        const updated = await updateProperty(editingProperty.id, payload);
        setIsModalOpen(false);
        setEditingProperty(null);
        toast.success(`Property "${updated.name}" updated`);
        await loadData();
      } else {
        const created = await createProperty(payload);
        setIsModalOpen(false);
        setFormData(EMPTY_FORM);
        toast.success(
          `Property "${created.name}" created`,
          'Add your first building next.',
        );
        router.push(`/properties/${created.id}?new=building`);
      }
    } catch (err: unknown) {
      const msg =
        err instanceof Error
          ? err.message
          : editingProperty
            ? 'Failed to update property'
            : 'Failed to create property';
      setFormError(msg);
      toast.error(
        editingProperty ? 'Could not update property' : 'Could not create property',
        msg,
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeactivateProperty = async (property: Property) => {
    const ok = await confirm({
      title: `Deactivate "${property.name}"?`,
      description:
        'This marks the property inactive and hides it from active operations. Existing buildings, floors, spaces, and historical records are retained.',
      confirmLabel: 'Deactivate',
      cancelLabel: 'Keep active',
      variant: 'danger',
    });
    if (!ok) return;

    try {
      await deleteProperty(property.id);
      toast.success(
        `Property "${property.name}" deactivated`,
        'Historical records remain intact.',
      );
      await loadData();
    } catch (err: unknown) {
      toast.error(
        'Could not deactivate property',
        err instanceof Error ? err.message : 'Please try again.',
      );
    }
  };

  const hasActiveFilters = searchQuery.trim() !== '' || statusFilter !== 'all';

  return (
    <main id="main-content" className="max-w-7xl mx-auto w-full px-4 sm:px-6 lg:px-8 py-8 flex-1 space-y-6">
      <PageHeader
        title="Properties"
        description="Manage your properties, buildings, floors, and rentable spaces."
        actions={
          <Button variant="primary" size="md" onClick={openCreateModal}>
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>Add property</span>
          </Button>
        }
      />

      {/* Error Banner */}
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

      {/* Portfolio Summary Strip */}
      {!isLoading && properties.length > 0 && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <Card padding="sm">
            <div className="flex items-center justify-between text-zinc-400">
              <span className="text-xs font-medium">Properties</span>
              <Building2 className="w-4 h-4 text-emerald-400" aria-hidden="true" />
            </div>
            <div className="mt-2 text-2xl font-bold text-zinc-100 tabular-nums">
              {summaryStats.totalProperties}
            </div>
            <p className="mt-0.5 text-xs text-zinc-400">Active properties</p>
          </Card>

          <Card padding="sm">
            <div className="flex items-center justify-between text-zinc-400">
              <span className="text-xs font-medium">Buildings</span>
              <Layers className="w-4 h-4 text-emerald-400" aria-hidden="true" />
            </div>
            <div className="mt-2 text-2xl font-bold text-zinc-100 tabular-nums">
              {summaryStats.totalBuildings}
            </div>
            <p className="mt-0.5 text-xs text-zinc-400">e.g. blocks or wings</p>
          </Card>

          <Card padding="sm">
            <div className="flex items-center justify-between text-zinc-400">
              <span className="text-xs font-medium">Spaces</span>
              <DoorOpen className="w-4 h-4 text-emerald-400" aria-hidden="true" />
            </div>
            <div className="mt-2 text-2xl font-bold text-zinc-100 tabular-nums">
              {summaryStats.totalSpaces}
            </div>
            <p className="mt-0.5 text-xs text-zinc-400 tabular-nums">
              {summaryStats.totalOccupied} occupied
            </p>
          </Card>

          <Card padding="sm">
            <div className="flex items-center justify-between text-zinc-400">
              <span className="text-xs font-medium">Occupancy</span>
              <PieChart className="w-4 h-4 text-emerald-400" aria-hidden="true" />
            </div>
            <div className="mt-2 text-2xl font-bold text-zinc-100 tabular-nums">
              {summaryStats.occupancyPct}%
            </div>
            <p className="mt-0.5 text-xs text-zinc-400 tabular-nums">
              {summaryStats.totalOccupied} / {summaryStats.totalSpaces} spaces
            </p>
          </Card>
        </div>
      )}

      {/* Search, Filter & Sort Toolbar */}
      {!isLoading && properties.length > 0 && (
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
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search by property name, city, or PIN code..."
                aria-label="Search properties"
                className="pl-10"
              />
            </div>

            <div
              role="group"
              aria-label="Filter and sort"
              className="grid grid-cols-2 sm:flex sm:items-center gap-2.5"
            >
              <span className="col-span-2 sm:mr-1 text-xs font-medium text-zinc-400 shrink-0">
                Filter &amp; sort
              </span>

              <Select
                aria-label="Filter by status"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
                className="w-full sm:w-36"
              >
                <option value="all">All statuses</option>
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
              </Select>

              <Select
                aria-label="Sort properties"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as SortOption)}
                className="w-full sm:w-44"
              >
                <option value="newest">Newest first</option>
                <option value="name-asc">Name (A–Z)</option>
                <option value="spaces-desc">Most spaces</option>
                <option value="occupancy-desc">Highest occupancy</option>
              </Select>
            </div>
          </div>
        </search>
      )}

      {/* Content */}
      {isLoading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {[1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-56 rounded-2xl" />
          ))}
        </div>
      ) : properties.length === 0 ? (
        <EmptyState
          icon={Building2}
          title="No properties registered yet"
          description="Add your first property to model its buildings, floors, and rentable or operational spaces."
          primaryAction={
            <Button variant="primary" size="md" onClick={openCreateModal}>
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span>Add your first property</span>
            </Button>
          }
        />
      ) : filteredProperties.length === 0 ? (
        <EmptyState
          icon={Search}
          title="No matching properties"
          description='No properties match your current search or status filter. Try "Pune" or "560001".'
          primaryAction={
            <Button
              variant="secondary"
              size="md"
              onClick={() => {
                setSearchQuery('');
                setStatusFilter('all');
              }}
            >
              Clear filters
            </Button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {filteredProperties.map((property) => {
            const totalSpaces = property.spaceCount ?? 0;
            const occStats = occupancyByProperty.get(property.id);
            const occupiedCount = occStats?.occupied ?? 0;
            const occPct =
              totalSpaces > 0 ? Math.round((occupiedCount / totalSpaces) * 100) : 0;

            return (
              <Card
                key={property.id}
                padding="md"
                className="flex flex-col justify-between gap-5 hover:border-zinc-700/90 transition-colors"
              >
                <div className="space-y-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <Link
                        href={`/properties/${property.id}`}
                        className="text-base font-semibold text-zinc-100 hover:text-emerald-400 transition-colors line-clamp-1"
                      >
                        {property.name}
                      </Link>
                      <p className="mt-1 text-xs text-zinc-400 flex items-start gap-1.5 leading-relaxed">
                        <MapPin
                          className="w-3.5 h-3.5 text-zinc-500 shrink-0 mt-0.5"
                          aria-hidden="true"
                        />
                        <span>
                          {property.addressLine1}, {property.city}, {property.state}{' '}
                          <span className="font-mono text-zinc-300 tabular-nums">
                            {property.pincode}
                          </span>
                        </span>
                      </p>
                    </div>

                    <Badge
                      variant={property.status === 'active' ? 'success' : 'neutral'}
                      className="shrink-0"
                    >
                      {property.status === 'active' ? 'Active' : 'Inactive'}
                    </Badge>
                  </div>

                  {/* Counts & Occupancy */}
                  <div className="rounded-xl border border-zinc-800/80 bg-zinc-950/60 p-3.5 space-y-3">
                    <div className="grid grid-cols-2 gap-3 text-xs">
                      <div>
                        <span className="text-zinc-400 block">Buildings</span>
                        <span className="mt-0.5 block text-base font-semibold text-zinc-100 tabular-nums">
                          {property.buildingCount ?? 0}
                        </span>
                      </div>
                      <div>
                        <span className="text-zinc-400 block">Spaces</span>
                        <span className="mt-0.5 block text-base font-semibold text-zinc-100 tabular-nums">
                          {totalSpaces}
                        </span>
                      </div>
                    </div>

                    <div className="space-y-1.5 pt-2 border-t border-zinc-800/70">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-zinc-400">Occupancy</span>
                        <span className="text-zinc-200 font-medium tabular-nums">
                          {occupiedCount} / {totalSpaces} ({occPct}%)
                        </span>
                      </div>
                      <progress
                        className="nx-progress w-full h-1.5"
                        value={occupiedCount}
                        max={Math.max(totalSpaces, 1)}
                        aria-label={`${property.name} occupancy`}
                      />
                    </div>
                  </div>
                </div>

                {/* Actions */}
                <div className="flex items-center justify-between gap-2.5 pt-3 border-t border-zinc-800/80">
                  <LinkButton
                    href={`/properties/${property.id}`}
                    variant="secondary"
                    size="sm"
                    className="flex-1"
                  >
                    <span>Explore hierarchy</span>
                    <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </LinkButton>

                  <IconButton
                    aria-label={`Edit ${property.name}`}
                    variant="secondary"
                    onClick={() => openEditModal(property)}
                  >
                    <Pencil className="w-4 h-4" aria-hidden="true" />
                  </IconButton>

                  <PropertyActionsMenu
                    property={property}
                    onEdit={openEditModal}
                    onDeactivate={handleDeactivateProperty}
                  />
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {!isLoading && hasActiveFilters && filteredProperties.length > 0 && (
        <p className="text-xs text-zinc-400 tabular-nums">
          Showing {filteredProperties.length} of {properties.length} properties
        </p>
      )}

      {/* Create / Edit Property Modal */}
      <Modal
        open={isModalOpen}
        onClose={() => {
          setIsModalOpen(false);
          setEditingProperty(null);
        }}
        title={editingProperty ? 'Edit property' : 'Register new property'}
        description={
          editingProperty
            ? 'Update the property name and address details.'
            : 'Add a physical property to begin organizing buildings, floors, and spaces.'
        }
        size="md"
        footer={
          <>
            <Button
              variant="secondary"
              size="md"
              onClick={() => {
                setIsModalOpen(false);
                setEditingProperty(null);
              }}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              form="property-form"
              variant="primary"
              size="md"
              loading={isSubmitting}
            >
              {editingProperty ? 'Save changes' : 'Create property'}
            </Button>
          </>
        }
      >
        <form id="property-form" onSubmit={handleSubmitProperty} className="space-y-4">
          {formError && (
            <div
              role="alert"
              className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-start gap-2"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{formError}</span>
            </div>
          )}

          <Field label="Property / Complex Name" required>
            <Input
              name="name"
              type="text"
              required
              autoFocus
              placeholder="e.g. John Paul Complex"
              value={formData.name}
              onChange={(e) => setFormData({ ...formData, name: e.target.value })}
            />
          </Field>

          <Field label="Address Line 1" required>
            <Input
              name="addressLine1"
              type="text"
              required
              autoComplete="street-address"
              placeholder="e.g. New Malgodown Road"
              value={formData.addressLine1}
              onChange={(e) =>
                setFormData({ ...formData, addressLine1: e.target.value })
              }
            />
          </Field>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="City" required>
              <Input
                name="city"
                type="text"
                required
                autoComplete="city-address"
                placeholder="e.g. Cuttack"
                value={formData.city}
                onChange={(e) => setFormData({ ...formData, city: e.target.value })}
              />
            </Field>
            <Field label="State" required>
              <Input
                name="state"
                type="text"
                required
                autoComplete="city-address"
                placeholder="e.g. Odisha"
                value={formData.state}
                onChange={(e) => setFormData({ ...formData, state: e.target.value })}
              />
            </Field>
          </div>

          <Field
            label="PIN Code"
            required
            hint="6-digit Indian postal code"
            error={pincodeError}
          >
            <Input
              name="pincode"
              type="text"
              inputMode="numeric"
              autoComplete="postal-code"
              required
              maxLength={6}
              hasError={Boolean(pincodeError)}
              placeholder="e.g. 560001"
              className="font-mono tabular-nums"
              value={formData.pincode}
              onChange={(e) => {
                setFormData({ ...formData, pincode: e.target.value });
                if (pincodeError) setPincodeError(null);
              }}
            />
          </Field>
        </form>
      </Modal>
    </main>
  );
}

export default function PropertiesPage() {
  return (
    <Suspense
      fallback={
        <main className="max-w-7xl mx-auto w-full px-4 sm:px-6 lg:px-8 py-8 flex-1">
          <Skeleton className="h-64 rounded-2xl" />
        </main>
      }
    >
      <PropertiesPageContent />
    </Suspense>
  );
}
