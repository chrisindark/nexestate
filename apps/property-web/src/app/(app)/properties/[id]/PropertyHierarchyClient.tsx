'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  AlertCircle,
  Bed,
  BedDouble,
  Briefcase,
  Building2,
  ChevronDown,
  DoorOpen,
  FileText,
  Home,
  Landmark,
  Layers,
  Link2,
  Link2Off,
  MoreHorizontal,
  Pencil,
  PieChart,
  Plus,
  PowerOff,
  ShoppingBag,
  Trash2,
  Utensils,
  type LucideIcon,
} from 'lucide-react';
import type {
  Building,
  Business,
  Floor,
  Property,
  Space,
  SpaceStatus,
  SpaceType,
} from '@/types';
import {
  ApiError,
  assignSpaceToBusiness,
  createBuilding,
  createFloor,
  createSpace,
  deleteBuilding,
  deleteFloor,
  deleteSpace,
  fetchBuildings,
  fetchBusinesses,
  fetchFloors,
  fetchProperty,
  fetchSpaces,
  terminateSpaceAssignment,
  updateBuilding,
  updateFloor,
  updateProperty,
  updateSpace,
} from '@/lib/api';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Field,
  GuideSteps,
  IconButton,
  DateInput,
  Input,
  LinkButton,
  Menu,
  MenuAction,
  Modal,
  PageHeader,
  Select,
  Skeleton,
  Textarea,
  useConfirm,
  useToast,
  type BadgeVariant,
} from '@/components/ui';

const SPACE_TYPE_META: Record<
  SpaceType,
  { label: string; icon: LucideIcon; badgeVariant: BadgeVariant }
> = {
  commercial_retail: {
    label: 'Retail Shop',
    icon: ShoppingBag,
    badgeVariant: 'warning',
  },
  commercial_food: {
    label: 'Food & Beverage',
    icon: Utensils,
    badgeVariant: 'danger',
  },
  residential: {
    label: 'Residential Unit',
    icon: Home,
    badgeVariant: 'neutral',
  },
  accommodation: {
    label: 'Accommodation',
    icon: BedDouble,
    badgeVariant: 'accent',
  },
  lodge_room: {
    label: 'Lodge Room',
    icon: BedDouble,
    badgeVariant: 'accent',
  },
  dorm_bed: {
    label: 'Dormitory Bed',
    icon: Bed,
    badgeVariant: 'accent',
  },
  common_area: {
    label: 'Common Area',
    icon: Landmark,
    badgeVariant: 'neutral',
  },
};

const SPACE_STATUS_META: Record<
  SpaceStatus,
  { label: string; variant: BadgeVariant }
> = {
  available: { label: 'Available', variant: 'success' },
  occupied: { label: 'Occupied', variant: 'accent' },
  maintenance: { label: 'Maintenance', variant: 'warning' },
  inactive: { label: 'Inactive', variant: 'neutral' },
};

const BUILDING_STATUS_META: Record<
  Building['status'],
  { label: string; variant: BadgeVariant }
> = {
  active: { label: 'Active', variant: 'success' },
  maintenance: { label: 'Maintenance', variant: 'warning' },
  inactive: { label: 'Inactive', variant: 'neutral' },
};

// Friendly, human-readable label for a numeric floor level.
function floorLabel(value: number): string {
  if (value === 0) return 'Ground';
  if (value < 0) return `B${Math.abs(value)}`;
  const lastTwo = value % 100;
  if (lastTwo >= 11 && lastTwo <= 13) return `${value}th`;
  switch (value % 10) {
    case 1:
      return `${value}st`;
    case 2:
      return `${value}nd`;
    case 3:
      return `${value}rd`;
    default:
      return `${value}th`;
  }
}

function BuildingOverflowMenu({
  building,
  onEdit,
  onDeactivate,
}: {
  building: Building;
  onEdit: (b: Building) => void;
  onDeactivate: (b: Building) => void;
}) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);

  return (
    <>
      <IconButton
        ref={triggerRef}
        aria-label={`Actions for ${building.name}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={`building-actions-${building.id}`}
        variant="secondary"
        onClick={() => setOpen((prev) => !prev)}
      >
        <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
      </IconButton>

      <Menu
        open={open}
        onClose={() => setOpen(false)}
        title={`${building.name} actions`}
        triggerRef={triggerRef}
        id={`building-actions-${building.id}`}
        width={224}
      >
        <MenuAction icon={Pencil} label="Edit building" onClick={() => { setOpen(false); onEdit(building); }} />
        {building.status !== 'inactive' && (
          <MenuAction icon={PowerOff} label="Deactivate building" danger onClick={() => { setOpen(false); onDeactivate(building); }} />
        )}
      </Menu>
    </>
  );
}

export default function PropertyHierarchyClient({
  propertyId,
}: {
  propertyId: string;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const toast = useToast();
  const confirm = useConfirm();

  const [property, setProperty] = useState<Property | null>(null);
  const [buildings, setBuildings] = useState<Building[]>([]);
  const [propertySpaces, setPropertySpaces] = useState<Space[]>([]);
  const [businesses, setBusinesses] = useState<Business[]>([]);
  const [selectedBuildingId, setSelectedBuildingId] = useState<string>(
    () => searchParams.get('building') || '',
  );
  const [floors, setFloors] = useState<Floor[]>([]);
  const [spaces, setSpaces] = useState<Space[]>([]);
  const [floorsLoadedForBuildingId, setFloorsLoadedForBuildingId] = useState<string>('');
  const [collapsedFloorIds, setCollapsedFloorIds] = useState<Set<string>>(() => new Set());
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showStickyTitle, setShowStickyTitle] = useState(false);

  useEffect(() => {
    const handleScroll = () => setShowStickyTitle(window.scrollY > 120);
    handleScroll();
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  // Property Edit Modal State
  const [isPropertyModalOpen, setIsPropertyModalOpen] = useState(false);
  const [propForm, setPropForm] = useState({
    name: '',
    addressLine1: '',
    city: '',
    state: '',
    pincode: '',
    status: 'active' as 'active' | 'inactive',
  });
  const [propPincodeError, setPropPincodeError] = useState<string | null>(null);

  // Building Add/Edit Modal State
  const [isBuildingModalOpen, setIsBuildingModalOpen] = useState(false);
  const [editingBuilding, setEditingBuilding] = useState<Building | null>(null);
  const [buildingName, setBuildingName] = useState('');
  const [buildingStatus, setBuildingStatus] = useState<Building['status']>('active');

  // Floor Add/Edit Modal State
  const [isFloorModalOpen, setIsFloorModalOpen] = useState(false);
  const [editingFloor, setEditingFloor] = useState<Floor | null>(null);
  const [floorName, setFloorName] = useState('');
  const [floorNumber, setFloorNumber] = useState<string>('0');

  // Space Add/Edit Modal State
  const [isSpaceModalOpen, setIsSpaceModalOpen] = useState(false);
  const [editingSpace, setEditingSpace] = useState<Space | null>(null);
  const [spaceFloorId, setSpaceFloorId] = useState('');
  const [spaceIdentifier, setSpaceIdentifier] = useState('');
  const [spaceDisplayName, setSpaceDisplayName] = useState('');
  const [spaceType, setSpaceType] = useState<SpaceType>('commercial_retail');
  const [spaceStatus, setSpaceStatus] = useState<SpaceStatus>('available');
  const [spaceAreaSqFt, setSpaceAreaSqFt] = useState('');
  const [spaceNotes, setSpaceNotes] = useState('');

  // Assign Space Modal State
  const [assigningSpace, setAssigningSpace] = useState<Space | null>(null);
  const [assignBusinessId, setAssignBusinessId] = useState('');
  const [assignStartDate, setAssignStartDate] = useState('');
  const [assignType, setAssignType] = useState<'lease' | 'internal_operation'>('lease');

  // Shared modal submit/error state
  const [modalError, setModalError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const replacePropertyQuery = useCallback(
    (mutate: (params: URLSearchParams) => void) => {
      const params = new URLSearchParams(searchParams.toString());
      mutate(params);
      const query = params.toString();
      router.replace(
        query ? `/properties/${propertyId}?${query}` : `/properties/${propertyId}`,
        { scroll: false },
      );
    },
    [propertyId, router, searchParams],
  );

  const selectBuilding = useCallback(
    (buildingId: string) => {
      setSelectedBuildingId(buildingId);
      replacePropertyQuery((params) => {
        if (buildingId) {
          params.set('building', buildingId);
        } else {
          params.delete('building');
        }
      });
    },
    [replacePropertyQuery],
  );

  const clearNewParam = useCallback(() => {
    replacePropertyQuery((params) => params.delete('new'));
  }, [replacePropertyQuery]);

  // Stable property + buildings loader (never depends on selectedBuildingId)
  const loadPropertyAndBuildings = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const [propData, bldData, allPropSpaces, bizList] = await Promise.all([
        fetchProperty(propertyId),
        fetchBuildings(propertyId),
        fetchSpaces({ propertyId }).catch(() => [] as Space[]),
        fetchBusinesses().catch(() => [] as Business[]),
      ]);
      setProperty(propData);
      setBuildings(bldData);
      setPropertySpaces(allPropSpaces);
      setBusinesses(bizList);
      setSelectedBuildingId((prev) =>
        prev && bldData.some((b) => b.id === prev) ? prev : bldData[0]?.id || '',
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to load property';
      setError(msg);
    } finally {
      setIsLoading(false);
    }
  }, [propertyId]);

  const loadFloorsAndSpaces = useCallback(
    async (bId: string) => {
      if (!bId) return;
      try {
        const [floorData, spaceData, allPropSpaces, bizList] = await Promise.all([
          fetchFloors(bId),
          fetchSpaces({ buildingId: bId }),
          fetchSpaces({ propertyId }).catch(() => null),
          fetchBusinesses().catch(() => null),
        ]);
        setFloors(floorData);
        setSpaces(spaceData);
        if (allPropSpaces) setPropertySpaces(allPropSpaces);
        if (bizList) setBusinesses(bizList);
        setFloorsLoadedForBuildingId(bId);
      } catch (err: unknown) {
        toast.error(
          'Could not load floors and spaces',
          err instanceof Error ? err.message : 'Please try again.',
        );
        setFloorsLoadedForBuildingId(bId);
      }
    },
    [propertyId, toast],
  );

  useEffect(() => {
    loadPropertyAndBuildings();
  }, [loadPropertyAndBuildings]);

  useEffect(() => {
    if (selectedBuildingId) {
      loadFloorsAndSpaces(selectedBuildingId);
    } else {
      setFloors([]);
      setSpaces([]);
      setFloorsLoadedForBuildingId('');
    }
  }, [selectedBuildingId, loadFloorsAndSpaces]);

  // Modal openers
  const openEditPropertyModal = useCallback(() => {
    if (!property) return;
    setPropForm({
      name: property.name,
      addressLine1: property.addressLine1,
      city: property.city,
      state: property.state,
      pincode: property.pincode,
      status: property.status,
    });
    setPropPincodeError(null);
    setModalError(null);
    setIsPropertyModalOpen(true);
  }, [property]);

  const openCreateBuildingModal = useCallback(() => {
    setEditingBuilding(null);
    setBuildingName('');
    setBuildingStatus('active');
    setModalError(null);
    setIsBuildingModalOpen(true);
  }, []);

  const openEditBuildingModal = useCallback((b: Building) => {
    setEditingBuilding(b);
    setBuildingName(b.name);
    setBuildingStatus(b.status);
    setModalError(null);
    setIsBuildingModalOpen(true);
  }, []);

  const openCreateFloorModal = useCallback(
    (prefillName?: string, prefillNumber?: number) => {
      setEditingFloor(null);
      setFloorName(prefillName ?? (floors.length === 0 ? 'Ground Floor' : ''));
      setFloorNumber(String(prefillNumber ?? floors.length));
      setModalError(null);
      setIsFloorModalOpen(true);
    },
    [floors.length],
  );

  const openEditFloorModal = useCallback((f: Floor) => {
    setEditingFloor(f);
    setFloorName(f.name);
    setFloorNumber(String(f.floorNumber));
    setModalError(null);
    setIsFloorModalOpen(true);
  }, []);

  const openCreateSpaceModal = useCallback((floorId: string) => {
    setEditingSpace(null);
    setSpaceFloorId(floorId);
    setSpaceIdentifier('');
    setSpaceDisplayName('');
    setSpaceType('commercial_retail');
    setSpaceStatus('available');
    setSpaceAreaSqFt('');
    setSpaceNotes('');
    setModalError(null);
    setIsSpaceModalOpen(true);
  }, []);

  const openEditSpaceModal = useCallback((space: Space) => {
    setEditingSpace(space);
    setSpaceFloorId(space.floorId);
    setSpaceIdentifier(space.identifier);
    setSpaceDisplayName(space.displayName);
    setSpaceType(space.spaceType);
    setSpaceStatus(space.status);
    setSpaceAreaSqFt(space.areaSqFt != null ? String(space.areaSqFt) : '');
    setSpaceNotes(space.notes ?? '');
    setModalError(null);
    setIsSpaceModalOpen(true);
  }, []);

  const activeBusinesses = useMemo(
    () => businesses.filter((b) => b.status === 'active'),
    [businesses],
  );

  const openAssignModal = useCallback(
    (space: Space) => {
      setAssigningSpace(space);
      setAssignBusinessId(activeBusinesses[0]?.id || '');
      setAssignStartDate(new Date().toISOString().split('T')[0]);
      setAssignType('lease');
      setModalError(null);
    },
    [activeBusinesses],
  );

  // Deep-link ?new=building|floor|space handling
  useEffect(() => {
    const newParam = searchParams.get('new');
    if (!newParam || isLoading) return;

    if (newParam === 'building') {
      openCreateBuildingModal();
      clearNewParam();
      return;
    }

    if (newParam === 'floor') {
      if (!selectedBuildingId) {
        toast.info('Add a building first before creating a floor.');
        openCreateBuildingModal();
        clearNewParam();
        return;
      }
      if (floorsLoadedForBuildingId !== selectedBuildingId) return;
      openCreateFloorModal();
      clearNewParam();
      return;
    }

    if (newParam === 'space') {
      if (!selectedBuildingId) {
        toast.info('Add a building first before creating spaces.');
        openCreateBuildingModal();
        clearNewParam();
        return;
      }
      if (floorsLoadedForBuildingId !== selectedBuildingId) return;
      if (floors.length === 0) {
        toast.info('Add a floor first before creating spaces.');
        openCreateFloorModal('Ground Floor', 0);
      } else {
        openCreateSpaceModal(floors[0].id);
      }
      clearNewParam();
    }
  }, [
    searchParams,
    isLoading,
    selectedBuildingId,
    floorsLoadedForBuildingId,
    floors,
    clearNewParam,
    toast,
    openCreateBuildingModal,
    openCreateFloorModal,
    openCreateSpaceModal,
  ]);

  // Lookup assignmentId by spaceId from loaded businesses
  const assignmentBySpaceId = useMemo(() => {
    const map = new Map<string, { businessId: string; assignmentId: string }>();
    for (const biz of businesses) {
      for (const assigned of biz.assignedSpaces ?? []) {
        map.set(assigned.id, {
          businessId: biz.id,
          assignmentId: assigned.assignmentId,
        });
      }
    }
    return map;
  }, [businesses]);

  // Property-wide summary metrics
  const summaryStats = useMemo(() => {
    const totalBuildings = buildings.length;
    const totalFloors = buildings.reduce((acc, b) => acc + (b.floorCount ?? 0), 0);
    const totalSpaces = propertySpaces.length;
    const occupiedSpaces = propertySpaces.filter((s) => s.status === 'occupied').length;
    const occupancyPct =
      totalSpaces > 0 ? Math.round((occupiedSpaces / totalSpaces) * 100) : 0;

    return {
      totalBuildings,
      totalFloors,
      totalSpaces,
      occupiedSpaces,
      occupancyPct,
    };
  }, [buildings, propertySpaces]);

  // Submit Handlers
  const handleSaveProperty = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!property) return;
    setModalError(null);
    setPropPincodeError(null);

    const trimmedPincode = propForm.pincode.trim();
    if (!/^[A-Za-z0-9][A-Za-z0-9 -]{1,18}[A-Za-z0-9]$/.test(trimmedPincode)) {
      setPropPincodeError('Enter a valid postal code (3-20 alphanumeric characters).');
      return;
    }

    setIsSubmitting(true);
    try {
      const updated = await updateProperty(property.id, {
        name: propForm.name.trim(),
        addressLine1: propForm.addressLine1.trim(),
        city: propForm.city.trim(),
        state: propForm.state.trim(),
        pincode: trimmedPincode,
        status: propForm.status,
      });
      setProperty(updated);
      setIsPropertyModalOpen(false);
      toast.success(`Property "${updated.name}" updated`);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to update property';
      setModalError(msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSaveBuilding = async (e: React.FormEvent) => {
    e.preventDefault();
    setModalError(null);
    setIsSubmitting(true);
    try {
      if (editingBuilding) {
        const updated = await updateBuilding(editingBuilding.id, {
          name: buildingName.trim(),
          status: buildingStatus,
        });
        setIsBuildingModalOpen(false);
        setEditingBuilding(null);
        await loadPropertyAndBuildings();
        toast.success(`Building "${updated.name}" updated`);
      } else {
        const newBld = await createBuilding(propertyId, {
          name: buildingName.trim(),
          status: 'active',
        });
        setIsBuildingModalOpen(false);
        setBuildingName('');
        await loadPropertyAndBuildings();
        selectBuilding(newBld.id);
        toast.success(`Building "${newBld.name}" added`, 'Add your first floor next.');
        openCreateFloorModal('Ground Floor', 0);
      }
    } catch (err: unknown) {
      setModalError(
        err instanceof Error
          ? err.message
          : editingBuilding
            ? 'Failed to update building'
            : 'Failed to add building',
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeactivateBuilding = async (b: Building) => {
    const ok = await confirm({
      title: `Deactivate "${b.name}"?`,
      description:
        'This marks the building inactive. Existing floor and space records are retained.',
      confirmLabel: 'Deactivate',
      cancelLabel: 'Keep active',
      variant: 'danger',
    });
    if (!ok) return;

    try {
      await deleteBuilding(b.id);
      const remaining = buildings.filter((item) => item.id !== b.id);
      setBuildings(remaining);
      selectBuilding(remaining[0]?.id || '');
      toast.success(`Building "${b.name}" deactivated`);
      await loadPropertyAndBuildings();
    } catch (err: unknown) {
      toast.error(
        'Could not deactivate building',
        err instanceof Error ? err.message : 'Please try again.',
      );
    }
  };

  const handleSaveFloor = async (e: React.FormEvent) => {
    e.preventDefault();
    setModalError(null);
    const parsedNum = Number(floorNumber);
    if (!Number.isInteger(parsedNum)) {
      setModalError('Floor number must be a whole integer (e.g. 0, 1, -1).');
      return;
    }

    setIsSubmitting(true);
    try {
      if (editingFloor) {
        const updated = await updateFloor(editingFloor.id, {
          name: floorName.trim(),
          floorNumber: parsedNum,
          sortOrder: parsedNum,
        });
        setIsFloorModalOpen(false);
        setEditingFloor(null);
        await loadFloorsAndSpaces(selectedBuildingId);
        toast.success(`Floor "${updated.name}" updated`);
      } else {
        const newFloor = await createFloor(selectedBuildingId, {
          name: floorName.trim(),
          floorNumber: parsedNum,
          sortOrder: parsedNum,
        });
        setIsFloorModalOpen(false);
        setFloorName('');
        setFloorNumber(String(floors.length + 1));
        await Promise.all([
          loadFloorsAndSpaces(selectedBuildingId),
          loadPropertyAndBuildings(),
        ]);
        toast.success(`Floor "${newFloor.name}" added`, 'Add a space on this floor next.');
        openCreateSpaceModal(newFloor.id);
      }
    } catch (err: unknown) {
      setModalError(
        err instanceof Error
          ? err.message
          : editingFloor
            ? 'Failed to update floor'
            : 'Failed to add floor',
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeleteFloor = async (f: Floor) => {
    const ok = await confirm({
      title: `Delete floor "${f.name}"?`,
      description:
        'This permanently deletes an empty floor. Floors with active spaces, lease records, lodge rooms, or dormitory beds must be cleared first.',
      confirmLabel: 'Delete floor',
      cancelLabel: 'Cancel',
      variant: 'danger',
    });
    if (!ok) return;

    try {
      await deleteFloor(f.id);
      toast.success(`Floor "${f.name}" deleted`);
      await Promise.all([
        loadFloorsAndSpaces(selectedBuildingId),
        loadPropertyAndBuildings(),
      ]);
    } catch (err: unknown) {
      toast.error(
        'Could not delete floor',
        err instanceof Error ? err.message : 'Please try again.',
      );
    }
  };

  const handleSaveSpace = async (e: React.FormEvent) => {
    e.preventDefault();
    setModalError(null);

    const trimmedArea = spaceAreaSqFt.trim();
    const parsedArea = trimmedArea ? Number(trimmedArea) : undefined;
    if (parsedArea !== undefined && (Number.isNaN(parsedArea) || parsedArea < 0)) {
      setModalError('Area must be a non-negative number.');
      return;
    }

    setIsSubmitting(true);
    try {
      if (editingSpace) {
        const updated = await updateSpace(editingSpace.id, {
          identifier: spaceIdentifier.trim(),
          displayName: spaceDisplayName.trim() || spaceIdentifier.trim(),
          spaceType,
          status: editingSpace.assignedBusiness ? editingSpace.status : spaceStatus,
          areaSqFt: parsedArea !== undefined ? Math.round(parsedArea) : undefined,
          notes: spaceNotes.trim() || undefined,
        });
        setIsSpaceModalOpen(false);
        setEditingSpace(null);
        await loadFloorsAndSpaces(selectedBuildingId);
        toast.success(`Space "${updated.identifier}" updated`);
      } else {
        await createSpace(spaceFloorId, {
          identifier: spaceIdentifier.trim(),
          displayName: spaceDisplayName.trim() || spaceIdentifier.trim(),
          spaceType,
          status: 'available',
          areaSqFt: parsedArea !== undefined ? Math.round(parsedArea) : undefined,
          notes: spaceNotes.trim() || undefined,
        });
        setIsSpaceModalOpen(false);
        toast.success(`Space "${spaceIdentifier.trim()}" added`);
        await Promise.all([
          loadFloorsAndSpaces(selectedBuildingId),
          loadPropertyAndBuildings(),
        ]);
      }
    } catch (err: unknown) {
      setModalError(
        err instanceof Error
          ? err.message
          : editingSpace
            ? 'Failed to update space'
            : 'Failed to add space',
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeactivateSpace = async (space: Space) => {
    const ok = await confirm({
      title: `Deactivate space "${space.identifier}"?`,
      description:
        'This marks the space inactive. Spaces actively assigned to a business must be released before deactivating.',
      confirmLabel: 'Deactivate',
      cancelLabel: 'Keep active',
      variant: 'danger',
    });
    if (!ok) return;

    try {
      await deleteSpace(space.id);
      toast.success(`Space "${space.identifier}" deactivated`);
      await Promise.all([
        loadFloorsAndSpaces(selectedBuildingId),
        loadPropertyAndBuildings(),
      ]);
    } catch (err: unknown) {
      if (err instanceof ApiError && err.status === 409) {
        toast.error(
          'Space is actively assigned',
          `Release "${space.identifier}" from ${space.assignedBusiness?.name || 'its business'} before deactivating.`,
        );
      } else {
        toast.error(
          'Could not deactivate space',
          err instanceof Error ? err.message : 'Please try again.',
        );
      }
    }
  };

  const handleAssignSpace = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assigningSpace) return;
    setModalError(null);

    if (!assignBusinessId) {
      setModalError('Select a business to assign to this space.');
      return;
    }

    setIsSubmitting(true);
    try {
      await assignSpaceToBusiness(assignBusinessId, {
        spaceId: assigningSpace.id,
        startDate: assignStartDate,
        assignmentType: assignType,
      });
      const assignedLabel = assigningSpace.identifier;
      setAssigningSpace(null);
      toast.success(`Assigned business to "${assignedLabel}"`);
      await loadFloorsAndSpaces(selectedBuildingId);
    } catch (err: unknown) {
      setModalError(err instanceof Error ? err.message : 'Failed to assign business');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleReleaseSpace = async (space: Space) => {
    if (!space.assignedBusiness) return;
    const match = assignmentBySpaceId.get(space.id);
    if (!match) {
      toast.info(
        'Manage assignment in Businesses',
        'Open the Businesses page to release this space assignment.',
      );
      router.push('/businesses');
      return;
    }

    const ok = await confirm({
      title: `Release "${space.identifier}" from ${space.assignedBusiness.name}?`,
      description:
        'Space becomes available; the business stays registered. This ends the active assignment so the space can be assigned to another business or lease.',
      confirmLabel: 'Release space',
      cancelLabel: 'Keep assigned',
      variant: 'danger',
    });
    if (!ok) return;

    try {
      await terminateSpaceAssignment(match.businessId, match.assignmentId);
      toast.success(`Released "${space.identifier}"`);
      await loadFloorsAndSpaces(selectedBuildingId);
    } catch (err: unknown) {
      toast.error(
        'Could not release space',
        err instanceof Error ? err.message : 'Please try again.',
      );
    }
  };

  const toggleFloorCollapsed = (floorId: string) => {
    setCollapsedFloorIds((prev) => {
      const next = new Set(prev);
      if (next.has(floorId)) next.delete(floorId);
      else next.add(floorId);
      return next;
    });
  };

  const selectedBuilding = buildings.find((b) => b.id === selectedBuildingId);

  // First incomplete step is highlighted; -1 renders all steps as a simple orientation guide.
  const guideCurrent =
    !isLoading && property
      ? buildings.length === 0
        ? 0
        : summaryStats.totalFloors === 0
          ? 1
          : summaryStats.totalSpaces === 0
            ? 2
            : -1
      : 0;

  return (
    <main id="main-content" className="max-w-7xl mx-auto w-full px-4 sm:px-6 lg:px-8 py-8 flex-1 space-y-6">
      {showStickyTitle && property && (
        <div className="sticky top-14 z-30 -mx-4 mb-2 border-b border-zinc-800/90 bg-zinc-950/95 px-4 py-2.5 backdrop-blur-md sm:-mx-6 sm:px-6 sm:top-16 lg:-mx-8 lg:px-8 print:hidden">
          <div className="max-w-7xl mx-auto flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-2 text-xs text-zinc-400">
              <Link href="/properties" className="shrink-0 transition-colors hover:text-zinc-100">
                Properties
              </Link>
              <span aria-hidden="true">›</span>
              <span className="truncate text-sm font-semibold text-zinc-100">
                {property.name}
              </span>
            </div>
            <Badge variant={property.status === 'active' ? 'success' : 'neutral'} className="shrink-0">
              {property.status === 'active' ? 'Active' : 'Inactive'}
            </Badge>
          </div>
        </div>
      )}

      <PageHeader
        className="[&_nav]:gap-2 [&_nav]:text-sm [&_nav_svg]:h-4 [&_nav_svg]:w-4"
        breadcrumbs={[
          { label: 'Dashboard', href: '/dashboard' },
          { label: 'Properties', href: '/properties' },
          { label: property?.name || 'Property' },
        ]}
        title={property?.name || 'Property hierarchy'}
        description={
          property
            ? `${property.addressLine1}, ${property.city}, ${property.state} · ${property.pincode}`
            : 'Loading property details...'
        }
        actions={
          property && (
            <>
              <Badge
                variant={property.status === 'active' ? 'success' : 'neutral'}
                className="self-center"
              >
                {property.status === 'active' ? 'Active' : 'Inactive'}
              </Badge>
              <Button variant="secondary" size="md" onClick={openEditPropertyModal}>
                <Pencil className="w-4 h-4" aria-hidden="true" />
                <span>Edit property</span>
              </Button>
              <Button variant="primary" size="md" onClick={openCreateBuildingModal}>
                <Plus className="w-4 h-4" aria-hidden="true" />
                <span>Add building</span>
              </Button>
            </>
          )
        }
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
          <Button variant="secondary" size="sm" onClick={loadPropertyAndBuildings}>
            Retry
          </Button>
        </div>
      )}

      {/* Property Summary Strip */}
      {!isLoading && property && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <Card padding="sm">
            <div className="flex items-center justify-between text-zinc-400">
              <span className="text-xs font-medium">Buildings</span>
              <Building2 className="w-4 h-4 text-emerald-400" aria-hidden="true" />
            </div>
            <div className="mt-2 text-2xl font-bold text-zinc-100 tabular-nums">
              {summaryStats.totalBuildings}
            </div>
            <p className="mt-0.5 text-xs text-zinc-400">e.g. blocks or wings</p>
          </Card>

          <Card padding="sm">
            <div className="flex items-center justify-between text-zinc-400">
              <span className="text-xs font-medium">Floors</span>
              <Layers className="w-4 h-4 text-emerald-400" aria-hidden="true" />
            </div>
            <div className="mt-2 text-2xl font-bold text-zinc-100 tabular-nums">
              {summaryStats.totalFloors}
            </div>
            <p className="mt-0.5 text-xs text-zinc-400">Across property</p>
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
              {summaryStats.occupiedSpaces} occupied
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
            <progress
              className="nx-progress w-full h-1.5 mt-2"
              value={summaryStats.occupiedSpaces}
              max={Math.max(summaryStats.totalSpaces, 1)}
              aria-label="Property occupancy"
            />
          </Card>
        </div>
      )}

      {/* Hierarchy guide: Building -> Floor -> Space */}
      {!isLoading && property && (
        <GuideSteps
          title="How the hierarchy works"
          description="Buildings hold floors; floors hold spaces."
          current={guideCurrent}
          steps={[{ label: 'Building' }, { label: 'Floor' }, { label: 'Space' }]}
          className="max-w-3xl"
        />
      )}

      {/* Hierarchy Content */}
      {isLoading ? (
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {[1, 2, 3, 4].map((i) => (
              <Skeleton key={i} className="h-24 rounded-2xl" />
            ))}
          </div>
          <Skeleton className="h-64 rounded-2xl" />
        </div>
      ) : buildings.length === 0 ? (
        <EmptyState
          icon={Building2}
          title="No buildings added yet"
          description="Add the first building, wing, or block for this property before organizing floors and rentable spaces."
          primaryAction={
            <Button variant="primary" size="md" onClick={openCreateBuildingModal}>
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span>Add first building</span>
            </Button>
          }
        />
      ) : (
        <div className="space-y-6">
          {/* Building Tabs + Add Building Action */}
          <div className="flex items-center gap-2 overflow-x-auto pb-2 border-b border-zinc-800/80">
            <div
              role="group"
              aria-label="Buildings"
              className="flex items-center gap-2 shrink-0"
            >
              {buildings.map((b) => {
                const isSelected = b.id === selectedBuildingId;
                return (
                  <button
                    key={b.id}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => selectBuilding(b.id)}
                    className={`inline-flex items-center gap-2 min-h-11 sm:min-h-10 px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer border ${
                      isSelected
                        ? 'bg-emerald-500/12 text-emerald-300 border-emerald-500/30'
                        : 'bg-zinc-900/70 text-zinc-400 hover:text-zinc-100 hover:bg-zinc-900 border-zinc-800'
                    }`}
                  >
                    <Building2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>{b.name}</span>
                    <span className="px-1.5 py-0.5 rounded-full bg-zinc-950/80 border border-zinc-800 text-[11px] text-zinc-300 tabular-nums whitespace-nowrap">
                      {b.spaceCount ?? 0} {(b.spaceCount ?? 0) === 1 ? 'space' : 'spaces'}
                    </span>
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={openCreateBuildingModal}
              className="inline-flex items-center gap-1.5 min-h-11 sm:min-h-10 px-3.5 py-2 rounded-xl border border-dashed border-zinc-700 hover:border-emerald-500/50 text-xs font-medium text-zinc-300 hover:text-emerald-300 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Add building</span>
            </button>
          </div>

          {/* Selected Building Bar */}
          {selectedBuilding && (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2.5 min-w-0">
                <h2 className="text-lg font-semibold text-zinc-100 truncate">
                  {selectedBuilding.name}
                </h2>
                <Badge variant={BUILDING_STATUS_META[selectedBuilding.status].variant}>
                  {BUILDING_STATUS_META[selectedBuilding.status].label}
                </Badge>
                <span className="text-xs text-zinc-400 tabular-nums">
                  {floors.length} {floors.length === 1 ? 'floor' : 'floors'} · {spaces.length}{' '}
                  {spaces.length === 1 ? 'space' : 'spaces'}
                </span>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => openCreateFloorModal()}
                >
                  <Plus className="w-4 h-4" aria-hidden="true" />
                  <span>Add floor</span>
                </Button>
                <BuildingOverflowMenu
                  building={selectedBuilding}
                  onEdit={openEditBuildingModal}
                  onDeactivate={handleDeactivateBuilding}
                />
              </div>
            </div>
          )}

          {/* Floors & Spaces */}
          {floors.length === 0 ? (
            <EmptyState
              icon={Layers}
              title={`No floors in ${selectedBuilding?.name || 'this building'}`}
              description="Add a floor level such as Ground Floor (0), First Floor (1), or Basement (-1) to start defining spaces."
              primaryAction={
                <Button
                  variant="primary"
                  size="md"
                  onClick={() => openCreateFloorModal('Ground Floor', 0)}
                >
                  <Plus className="w-4 h-4" aria-hidden="true" />
                  <span>Add ground floor</span>
                </Button>
              }
            />
          ) : (
            <div className="space-y-4">
              {floors.map((floor) => {
                const floorSpaces = spaces.filter((s) => s.floorId === floor.id);
                const floorOccupied = floorSpaces.filter((s) => s.status === 'occupied').length;
                const isCollapsed = collapsedFloorIds.has(floor.id);
                const contentId = `floor-panel-${floor.id}`;

                return (
                  <Card key={floor.id} padding="none" className="overflow-hidden">
                    {/* Floor Header */}
                    <div className="px-4 py-3.5 sm:px-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-zinc-800/80">
                      <button
                        type="button"
                        aria-expanded={!isCollapsed}
                        aria-controls={contentId}
                        onClick={() => toggleFloorCollapsed(floor.id)}
                        className="flex items-center gap-3 text-left min-w-0 cursor-pointer group"
                      >
                        <ChevronDown
                          className={`w-4 h-4 text-zinc-400 shrink-0 transition-transform ${
                            isCollapsed ? '-rotate-90' : ''
                          }`}
                          aria-hidden="true"
                        />
                        <span className="min-w-12 h-8 px-1.5 rounded-lg bg-zinc-900 border border-zinc-800 flex items-center justify-center text-[11px] font-semibold text-zinc-200 tabular-nums shrink-0">
                          {floorLabel(floor.floorNumber)}
                        </span>
                        <div className="min-w-0">
                          <h3 className="text-sm sm:text-base font-semibold text-zinc-100 group-hover:text-emerald-400 transition-colors truncate">
                            {floor.name}
                          </h3>
                          <p className="text-xs text-zinc-400 tabular-nums">
                            {floorLabel(floor.floorNumber)} · floor {floor.floorNumber} ·{' '}
                            {floorSpaces.length}{' '}
                            {floorSpaces.length === 1 ? 'space' : 'spaces'} · {floorOccupied}{' '}
                            occupied
                          </p>
                        </div>
                      </button>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => openCreateSpaceModal(floor.id)}
                        >
                          <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Add space</span>
                        </Button>
                        <IconButton
                          aria-label={`Edit floor ${floor.name}`}
                          variant="secondary"
                          onClick={() => openEditFloorModal(floor)}
                        >
                          <Pencil className="w-4 h-4" aria-hidden="true" />
                        </IconButton>
                        <IconButton
                          aria-label={`Delete floor ${floor.name}`}
                          variant="danger"
                          onClick={() => handleDeleteFloor(floor)}
                        >
                          <Trash2 className="w-4 h-4" aria-hidden="true" />
                        </IconButton>
                      </div>
                    </div>

                    {/* Floor Spaces Grid */}
                    {!isCollapsed && (
                      <div id={contentId} className="p-4 sm:p-6">
                        {floorSpaces.length === 0 ? (
                          <div className="rounded-xl border border-dashed border-zinc-800 bg-zinc-950/50 px-4 py-8 text-center space-y-3">
                            <p className="text-sm text-zinc-400">
                              No spaces defined on {floor.name} yet.
                            </p>
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => openCreateSpaceModal(floor.id)}
                            >
                              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Add first space</span>
                            </Button>
                          </div>
                        ) : (
                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                            {floorSpaces.map((space) => {
                              const typeMeta =
                                SPACE_TYPE_META[space.spaceType] ||
                                SPACE_TYPE_META.commercial_retail;
                              const TypeIcon = typeMeta.icon;
                              const statusMeta =
                                SPACE_STATUS_META[space.status] ||
                                SPACE_STATUS_META.available;

                              return (
                                <div
                                  key={space.id}
                                  className="rounded-xl border border-zinc-800/90 bg-zinc-950/70 p-4 flex flex-col justify-between gap-4 hover:border-zinc-700/90 transition-colors"
                                >
                                  <div className="space-y-3">
                                    <div className="flex items-start justify-between gap-2">
                                      <span className="px-2 py-0.5 rounded-md border border-zinc-800 bg-zinc-900 font-mono text-xs font-semibold text-zinc-100">
                                        {space.identifier}
                                      </span>
                                      <Badge variant={statusMeta.variant}>
                                        {statusMeta.label}
                                      </Badge>
                                    </div>

                                    <div>
                                      <h4 className="text-sm font-semibold text-zinc-100 truncate">
                                        {space.displayName}
                                      </h4>
                                      <div className="mt-1.5 flex flex-wrap items-center gap-2">
                                        <Badge variant={typeMeta.badgeVariant}>
                                          <TypeIcon className="w-3 h-3" aria-hidden="true" />
                                          <span>{typeMeta.label}</span>
                                        </Badge>
                                        {space.areaSqFt != null && (
                                          <span className="text-xs text-zinc-400 font-mono tabular-nums">
                                            {space.areaSqFt} sq ft
                                          </span>
                                        )}
                                      </div>
                                      {space.notes && (
                                        <p className="mt-2 text-xs text-zinc-400 line-clamp-2">
                                          {space.notes}
                                        </p>
                                      )}
                                    </div>

                                    {space.accommodationLink && (
                                      <div className="rounded-lg border border-violet-500/25 bg-violet-500/[0.06] px-3 py-2 flex items-center justify-between gap-2">
                                        <div className="min-w-0">
                                          <span className="block text-[11px] text-violet-300/90">
                                            Linked {space.accommodationLink.kind === 'lodge_room' ? 'lodge room' : 'dormitory room'}
                                          </span>
                                          <span className="text-xs font-semibold text-zinc-100 truncate block">
                                            {space.accommodationLink.label}
                                          </span>
                                        </div>
                                        <BedDouble
                                          className="w-4 h-4 text-violet-300 shrink-0"
                                          aria-hidden="true"
                                        />
                                      </div>
                                    )}

                                    {space.assignedBusiness && (
                                      <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/[0.06] px-3 py-2 flex items-center justify-between gap-2">
                                        <div className="min-w-0">
                                          <span className="block text-[11px] text-emerald-400/90">
                                            Assigned business
                                          </span>
                                          <Link
                                            href="/businesses"
                                            className="text-xs font-semibold text-zinc-100 hover:text-emerald-300 truncate block"
                                          >
                                            {space.assignedBusiness.name}
                                          </Link>
                                        </div>
                                        <Briefcase
                                          className="w-4 h-4 text-emerald-400 shrink-0"
                                          aria-hidden="true"
                                        />
                                      </div>
                                    )}

                                    {space.activeLease && (
                                      <div className="rounded-lg border border-sky-500/25 bg-sky-500/[0.06] px-3 py-2 flex items-center justify-between gap-2">
                                        <div className="min-w-0">
                                          <span className="block text-[11px] text-sky-400/90">
                                            Active lease
                                          </span>
                                          <Link
                                            href="/leases"
                                            className="text-xs font-semibold text-zinc-100 hover:text-sky-300 truncate block"
                                          >
                                            {space.activeLease.leaseNumber} ·{' '}
                                            {space.activeLease.tenantName}
                                          </Link>
                                        </div>
                                        <FileText
                                          className="w-4 h-4 text-sky-400 shrink-0"
                                          aria-hidden="true"
                                        />
                                      </div>
                                    )}
                                  </div>

                                  <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-zinc-800/80">
                                    <div className="flex items-center gap-1.5">
                                      <Button
                                        variant="ghost"
                                        size="sm"
                                        onClick={() => openEditSpaceModal(space)}
                                      >
                                        <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                                        <span>Edit</span>
                                      </Button>
                                      {!space.assignedBusiness &&
                                        space.status !== 'inactive' &&
                                        space.status !== 'maintenance' &&
                                        !space.accommodationLink &&
                                        space.spaceType !== 'accommodation' &&
                                        space.spaceType !== 'lodge_room' &&
                                        space.spaceType !== 'dorm_bed' && (
                                          <Button
                                            variant="ghost"
                                            size="sm"
                                            onClick={() => openAssignModal(space)}
                                          >
                                            <Link2 className="w-3.5 h-3.5" aria-hidden="true" />
                                            <span>Assign</span>
                                          </Button>
                                        )}
                                    </div>

                                    {/* Destructive actions sit apart from safe actions. */}
                                    <div className="flex items-center gap-1 rounded-lg border border-rose-500/20 bg-rose-500/[0.05] p-0.5">
                                      {space.assignedBusiness && (
                                        <Button
                                          variant="ghost"
                                          size="sm"
                                          className="text-rose-300 hover:bg-rose-500/10 hover:text-rose-200"
                                          onClick={() => handleReleaseSpace(space)}
                                        >
                                          <Link2Off className="w-3.5 h-3.5" aria-hidden="true" />
                                          <span>Release</span>
                                        </Button>
                                      )}
                                      <Button
                                        variant="ghost"
                                        size="sm"
                                        className="text-rose-300 hover:bg-rose-500/10 hover:text-rose-200"
                                        disabled={Boolean(space.accommodationLink)}
                                        onClick={() => handleDeactivateSpace(space)}
                                      >
                                        <PowerOff className="w-3.5 h-3.5" aria-hidden="true" />
                                        <span>Deactivate</span>
                                      </Button>
                                    </div>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}
                  </Card>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Modal: Edit Property */}
      <Modal
        open={isPropertyModalOpen}
        onClose={() => setIsPropertyModalOpen(false)}
        title="Edit property"
        description="Update property name, address, or active status."
        size="md"
        footer={
          <>
            <Button
              variant="secondary"
              size="md"
              onClick={() => setIsPropertyModalOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              form="edit-property-form"
              variant="primary"
              size="md"
              loading={isSubmitting}
            >
              Save changes
            </Button>
          </>
        }
      >
        <form id="edit-property-form" onSubmit={handleSaveProperty} className="space-y-4">
          {modalError && (
            <div
              role="alert"
              className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-start gap-2"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{modalError}</span>
            </div>
          )}

          <Field label="Property / Complex Name" required>
            <Input
              name="name"
              required
              autoFocus
              value={propForm.name}
              onChange={(e) => setPropForm({ ...propForm, name: e.target.value })}
            />
          </Field>

          <Field label="Address Line 1" required>
            <Input
              name="addressLine1"
              required
              autoComplete="street-address"
              value={propForm.addressLine1}
              onChange={(e) => setPropForm({ ...propForm, addressLine1: e.target.value })}
            />
          </Field>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="City" required>
              <Input
                name="city"
                required
                value={propForm.city}
                onChange={(e) => setPropForm({ ...propForm, city: e.target.value })}
              />
            </Field>
            <Field label="State" required>
              <Input
                name="state"
                required
                value={propForm.state}
                onChange={(e) => setPropForm({ ...propForm, state: e.target.value })}
              />
            </Field>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Postal Code" required error={propPincodeError}>
              <Input
                name="pincode"
                type="text"
                autoComplete="postal-code"
                maxLength={20}
                required
                hasError={Boolean(propPincodeError)}
                className="font-mono tabular-nums"
                value={propForm.pincode}
                onChange={(e) => {
                  setPropForm({ ...propForm, pincode: e.target.value });
                  if (propPincodeError) setPropPincodeError(null);
                }}
              />
            </Field>

            <Field label="Status">
              <Select
                name="status"
                value={propForm.status}
                onChange={(e) =>
                  setPropForm({
                    ...propForm,
                    status: e.target.value as 'active' | 'inactive',
                  })
                }
              >
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
              </Select>
            </Field>
          </div>
        </form>
      </Modal>

      {/* Modal: Add / Edit Building */}
      <Modal
        open={isBuildingModalOpen}
        onClose={() => {
          setIsBuildingModalOpen(false);
          setEditingBuilding(null);
        }}
        title={editingBuilding ? 'Edit building' : 'Add building or wing'}
        description={
          editingBuilding
            ? 'Update the building name or operational status.'
            : 'Define a building, wing, or block within this property.'
        }
        size="sm"
        footer={
          <>
            <Button
              variant="secondary"
              size="md"
              onClick={() => {
                setIsBuildingModalOpen(false);
                setEditingBuilding(null);
              }}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              form="building-form"
              variant="primary"
              size="md"
              loading={isSubmitting}
            >
              {editingBuilding ? 'Save changes' : 'Save building'}
            </Button>
          </>
        }
      >
        <form id="building-form" onSubmit={handleSaveBuilding} className="space-y-4">
          {modalError && (
            <div
              role="alert"
              className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-start gap-2"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{modalError}</span>
            </div>
          )}

          <Field label="Building / Wing Name" required>
            <Input
              name="buildingName"
              required
              autoFocus
              placeholder="e.g. Main Commercial Block"
              value={buildingName}
              onChange={(e) => setBuildingName(e.target.value)}
            />
          </Field>

          {editingBuilding && (
            <Field label="Status">
              <Select
                name="buildingStatus"
                value={buildingStatus}
                onChange={(e) =>
                  setBuildingStatus(e.target.value as Building['status'])
                }
              >
                <option value="active">Active</option>
                <option value="maintenance">Maintenance</option>
                <option value="inactive">Inactive</option>
              </Select>
            </Field>
          )}
        </form>
      </Modal>

      {/* Modal: Add / Edit Floor */}
      <Modal
        open={isFloorModalOpen}
        onClose={() => {
          setIsFloorModalOpen(false);
          setEditingFloor(null);
        }}
        title={editingFloor ? 'Edit floor' : 'Add floor level'}
        description={
          editingFloor
            ? 'Update the floor name or numeric level.'
            : `Add a floor level to ${selectedBuilding?.name || 'this building'}.`
        }
        size="sm"
        footer={
          <>
            <Button
              variant="secondary"
              size="md"
              onClick={() => {
                setIsFloorModalOpen(false);
                setEditingFloor(null);
              }}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              form="floor-form"
              variant="primary"
              size="md"
              loading={isSubmitting}
            >
              {editingFloor ? 'Save changes' : 'Save floor'}
            </Button>
          </>
        }
      >
        <form id="floor-form" onSubmit={handleSaveFloor} className="space-y-4">
          {modalError && (
            <div
              role="alert"
              className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-start gap-2"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{modalError}</span>
            </div>
          )}

          <Field label="Floor Name" required>
            <Input
              name="floorName"
              required
              autoFocus
              placeholder="e.g. Ground Floor, 1st Floor"
              value={floorName}
              onChange={(e) => setFloorName(e.target.value)}
            />
          </Field>

          <Field
            label="Floor Number"
            required
            hint="Use 0 for Ground Floor, 1 for 1st Floor, -1 for Basement."
          >
            <Input
              name="floorNumber"
              type="number"
              required
              className="font-mono tabular-nums"
              value={floorNumber}
              onChange={(e) => setFloorNumber(e.target.value)}
            />
          </Field>
        </form>
      </Modal>

      {/* Modal: Add / Edit Space */}
      <Modal
        open={isSpaceModalOpen}
        onClose={() => {
          setIsSpaceModalOpen(false);
          setEditingSpace(null);
        }}
        title={editingSpace ? `Edit space ${editingSpace.identifier}` : 'Add new space'}
        description={
          editingSpace
            ? 'Update space details, dimensions, or availability status.'
            : 'Define a shop, residential unit, room, or utility space on this floor.'
        }
        size="lg"
        footer={
          <>
            <Button
              variant="secondary"
              size="md"
              onClick={() => {
                setIsSpaceModalOpen(false);
                setEditingSpace(null);
              }}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              form="space-form"
              variant="primary"
              size="md"
              loading={isSubmitting}
            >
              {editingSpace ? 'Save changes' : 'Save space'}
            </Button>
          </>
        }
      >
        <form id="space-form" onSubmit={handleSaveSpace} className="space-y-4">
          {modalError && (
            <div
              role="alert"
              className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-start gap-2"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{modalError}</span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field
              label="Space Identifier"
              required
              hint="The short code on the door or bill (e.g. SHOP-101)."
            >
              <Input
                name="identifier"
                required
                autoFocus
                placeholder="e.g. Shop G-01, Flat 101"
                className="font-mono"
                value={spaceIdentifier}
                onChange={(e) => setSpaceIdentifier(e.target.value)}
              />
            </Field>

            <Field
              label="Display Name"
              hint="What staff and customers see (e.g. Corner Retail Store)."
            >
              <Input
                name="displayName"
                placeholder="e.g. Corner Retail Store"
                value={spaceDisplayName}
                onChange={(e) => setSpaceDisplayName(e.target.value)}
              />
            </Field>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field
              label="Space Type"
              required
              hint={
                editingSpace?.accommodationLink
                  ? 'Linked to a lodge/dormitory room. Unlink the room from its module before changing the space type.'
                  : undefined
              }
            >
              <Select
                name="spaceType"
                value={spaceType}
                disabled={Boolean(editingSpace?.accommodationLink)}
                onChange={(e) => setSpaceType(e.target.value as SpaceType)}
              >
                {editingSpace &&
                  (editingSpace.spaceType === 'lodge_room' ||
                    editingSpace.spaceType === 'dorm_bed') && (
                    <option value={editingSpace.spaceType}>
                      {SPACE_TYPE_META[editingSpace.spaceType].label}
                    </option>
                  )}
                <option value="commercial_retail">Retail Shop (Stores, FMCG)</option>
                <option value="commercial_food">Food &amp; Beverage (Eatery, Cafe)</option>
                <option value="residential">Residential Unit (Flat / Apartment)</option>
                <option value="accommodation">Accommodation (Lodge / Dorm Room)</option>
                <option value="common_area">Common Area / Utility</option>
              </Select>
            </Field>

            {editingSpace ? (
              <Field
                label="Status"
                hint={
                  editingSpace.assignedBusiness || editingSpace.activeLease
                    ? 'Release the assigned business or active lease before changing status.'
                    : undefined
                }
              >
                <Select
                  name="spaceStatus"
                  value={spaceStatus}
                  disabled={Boolean(
                    editingSpace.assignedBusiness ||
                      editingSpace.activeLease ||
                      editingSpace.accommodationLink,
                  )}
                  onChange={(e) => setSpaceStatus(e.target.value as SpaceStatus)}
                >
                  <option value="available">Available</option>
                  <option value="occupied">Occupied</option>
                  <option value="maintenance">Maintenance</option>
                  <option value="inactive">Inactive</option>
                </Select>
              </Field>
            ) : (
              <Field label="Area (sq ft)">
                <Input
                  name="areaSqFt"
                  type="number"
                  min={0}
                  placeholder="e.g. 450"
                  className="font-mono tabular-nums"
                  value={spaceAreaSqFt}
                  onChange={(e) => setSpaceAreaSqFt(e.target.value)}
                />
              </Field>
            )}
          </div>

          {editingSpace && (
            <Field label="Area (sq ft)">
              <Input
                name="areaSqFt"
                type="number"
                min={0}
                placeholder="e.g. 450"
                className="font-mono tabular-nums"
                value={spaceAreaSqFt}
                onChange={(e) => setSpaceAreaSqFt(e.target.value)}
              />
            </Field>
          )}

          <Field label="Notes">
            <Textarea
              name="notes"
              placeholder="e.g. Main road facing, 3-phase power connection"
              value={spaceNotes}
              onChange={(e) => setSpaceNotes(e.target.value)}
            />
          </Field>
        </form>
      </Modal>

      {/* Modal: Assign Business to Space */}
      <Modal
        open={Boolean(assigningSpace)}
        onClose={() => setAssigningSpace(null)}
        title={
          assigningSpace
            ? `Assign business to ${assigningSpace.identifier}`
            : 'Assign business'
        }
        description="Assigning a business marks this space occupied until the assignment is released."
        size="md"
        footer={
          activeBusinesses.length > 0 ? (
            <>
              <Button
                variant="secondary"
                size="md"
                onClick={() => setAssigningSpace(null)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                form="assign-space-form"
                variant="primary"
                size="md"
                loading={isSubmitting}
              >
                Confirm assignment
              </Button>
            </>
          ) : (
            <Button
              variant="secondary"
              size="md"
              onClick={() => setAssigningSpace(null)}
            >
              Close
            </Button>
          )
        }
      >
        {activeBusinesses.length === 0 ? (
          <EmptyState
            icon={Briefcase}
            title="No active businesses yet"
            description="Register a business first so you can assign it to this physical space."
            primaryAction={
              <LinkButton href="/businesses?new=1" variant="primary" size="md">
                <Plus className="w-4 h-4" aria-hidden="true" />
                <span>Register business</span>
              </LinkButton>
            }
          />
        ) : (
          <form id="assign-space-form" onSubmit={handleAssignSpace} className="space-y-4">
            {modalError && (
              <div
                role="alert"
                className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-start gap-2"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{modalError}</span>
              </div>
            )}

            <Field label="Business" required>
              <Select
                name="businessId"
                required
                autoFocus
                value={assignBusinessId}
                onChange={(e) => setAssignBusinessId(e.target.value)}
              >
                {activeBusinesses.map((biz) => (
                  <option key={biz.id} value={biz.id}>
                    {biz.name}
                  </option>
                ))}
              </Select>
            </Field>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Field
                label="Start Date"
                required
                hint="Stored as YYYY-MM-DD in workspace time."
              >
                <DateInput
                  name="startDate"

                  required
                  value={assignStartDate}
                  onChange={(e) => setAssignStartDate(e.target.value)}
                />
              </Field>

              <Field label="Assignment Type" required>
                <Select
                  name="assignmentType"
                  value={assignType}
                  onChange={(e) =>
                    setAssignType(e.target.value as 'lease' | 'internal_operation')
                  }
                >
                  <option value="lease">External Tenant Lease</option>
                  <option value="internal_operation">Owner Operation</option>
                </Select>
              </Field>
            </div>
          </form>
        )}
      </Modal>
    </main>
  );
}
