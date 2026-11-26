'use client';

import React, { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import {
  Property,
  Building,
  Floor,
  Space,
  SpaceType,
  SpaceStatus,
} from '../../../types';
import {
  fetchProperty,
  fetchBuildings,
  createBuilding,
  deleteBuilding,
  fetchFloors,
  createFloor,
  deleteFloor,
  fetchSpaces,
  createSpace,
  deleteSpace,
} from '../../../lib/api';

export default function PropertyHierarchyClient({
  propertyId,
}: {
  propertyId: string;
}) {
  const [property, setProperty] = useState<Property | null>(null);
  const [buildings, setBuildings] = useState<Building[]>([]);
  const [selectedBuildingId, setSelectedBuildingId] = useState<string>('');
  const [floors, setFloors] = useState<Floor[]>([]);
  const [spaces, setSpaces] = useState<Space[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Modals state
  const [isBuildingModalOpen, setIsBuildingModalOpen] = useState(false);
  const [buildingName, setBuildingName] = useState('');

  const [isFloorModalOpen, setIsFloorModalOpen] = useState(false);
  const [floorName, setFloorName] = useState('');
  const [floorNumber, setFloorNumber] = useState(0);

  const [isSpaceModalOpen, setIsSpaceModalOpen] = useState(false);
  const [spaceFloorId, setSpaceFloorId] = useState('');
  const [spaceIdentifier, setSpaceIdentifier] = useState('');
  const [spaceDisplayName, setSpaceDisplayName] = useState('');
  const [spaceType, setSpaceType] = useState<SpaceType>('commercial_retail');
  const [spaceAreaSqFt, setSpaceAreaSqFt] = useState<string>('');
  const [spaceNotes, setSpaceNotes] = useState('');
  const [modalError, setModalError] = useState<string | null>(null);

  const loadPropertyAndBuildings = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const [propData, bldData] = await Promise.all([
        fetchProperty(propertyId),
        fetchBuildings(propertyId),
      ]);
      setProperty(propData);
      setBuildings(bldData);
      if (bldData.length > 0 && !selectedBuildingId) {
        setSelectedBuildingId(bldData[0].id);
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to load property';
      setError(msg);
    } finally {
      setIsLoading(false);
    }
  }, [propertyId, selectedBuildingId]);

  const loadFloorsAndSpaces = useCallback(async (bId: string) => {
    if (!bId) return;
    try {
      const [floorData, spaceData] = await Promise.all([
        fetchFloors(bId),
        fetchSpaces({ buildingId: bId }),
      ]);
      setFloors(floorData);
      setSpaces(spaceData);
    } catch (err: unknown) {
      console.error('Error loading floors/spaces:', err);
    }
  }, []);

  useEffect(() => {
    loadPropertyAndBuildings();
  }, [loadPropertyAndBuildings]);

  useEffect(() => {
    if (selectedBuildingId) {
      loadFloorsAndSpaces(selectedBuildingId);
    } else {
      setFloors([]);
      setSpaces([]);
    }
  }, [selectedBuildingId, loadFloorsAndSpaces]);

  // Actions
  const handleCreateBuilding = async (e: React.FormEvent) => {
    e.preventDefault();
    setModalError(null);
    try {
      const newBld = await createBuilding(propertyId, {
        name: buildingName.trim(),
        status: 'active',
      });
      setIsBuildingModalOpen(false);
      setBuildingName('');
      await loadPropertyAndBuildings();
      setSelectedBuildingId(newBld.id);
    } catch (err: unknown) {
      setModalError(err instanceof Error ? err.message : 'Failed to add building');
    }
  };

  const handleDeleteBuilding = async (bId: string, bName: string) => {
    if (!confirm(`Are you sure you want to delete building "${bName}"?`)) return;
    try {
      await deleteBuilding(bId);
      const remaining = buildings.filter((b) => b.id !== bId);
      setBuildings(remaining);
      setSelectedBuildingId(remaining[0]?.id || '');
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'Failed to delete building');
    }
  };

  const handleCreateFloor = async (e: React.FormEvent) => {
    e.preventDefault();
    setModalError(null);
    try {
      await createFloor(selectedBuildingId, {
        name: floorName.trim(),
        floorNumber: Number(floorNumber),
        sortOrder: Number(floorNumber),
      });
      setIsFloorModalOpen(false);
      setFloorName('');
      setFloorNumber(floors.length);
      await loadFloorsAndSpaces(selectedBuildingId);
    } catch (err: unknown) {
      setModalError(err instanceof Error ? err.message : 'Failed to add floor');
    }
  };

  const handleDeleteFloor = async (fId: string, fName: string) => {
    if (!confirm(`Are you sure you want to delete floor "${fName}"?`)) return;
    try {
      await deleteFloor(fId);
      await loadFloorsAndSpaces(selectedBuildingId);
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'Failed to delete floor');
    }
  };

  const handleOpenSpaceModal = (floorId: string) => {
    setSpaceFloorId(floorId);
    setSpaceIdentifier('');
    setSpaceDisplayName('');
    setSpaceType('commercial_retail');
    setSpaceAreaSqFt('');
    setSpaceNotes('');
    setModalError(null);
    setIsSpaceModalOpen(true);
  };

  const handleCreateSpace = async (e: React.FormEvent) => {
    e.preventDefault();
    setModalError(null);
    try {
      await createSpace(spaceFloorId, {
        identifier: spaceIdentifier.trim(),
        displayName: spaceDisplayName.trim() || spaceIdentifier.trim(),
        spaceType,
        status: 'available',
        areaSqFt: spaceAreaSqFt ? Number(spaceAreaSqFt) : undefined,
        notes: spaceNotes ? spaceNotes.trim() : undefined,
      });
      setIsSpaceModalOpen(false);
      await loadFloorsAndSpaces(selectedBuildingId);
    } catch (err: unknown) {
      setModalError(err instanceof Error ? err.message : 'Failed to add space');
    }
  };

  const handleDeleteSpace = async (sId: string, sIdentifier: string) => {
    if (!confirm(`Are you sure you want to delete space "${sIdentifier}"?`)) return;
    try {
      await deleteSpace(sId);
      await loadFloorsAndSpaces(selectedBuildingId);
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'Failed to delete space');
    }
  };

  const spaceTypeBadges: Record<
    SpaceType,
    { label: string; bg: string; text: string; icon: string }
  > = {
    commercial_retail: {
      label: 'Retail',
      bg: 'bg-amber-500/10 border-amber-500/20',
      text: 'text-amber-400',
      icon: '🛍️',
    },
    commercial_food: {
      label: 'Food & Beverage',
      bg: 'bg-rose-500/10 border-rose-500/20',
      text: 'text-rose-400',
      icon: '🍲',
    },
    residential: {
      label: 'Residential',
      bg: 'bg-blue-500/10 border-blue-500/20',
      text: 'text-blue-400',
      icon: '🏠',
    },
    lodge_room: {
      label: 'Lodge Room',
      bg: 'bg-purple-500/10 border-purple-500/20',
      text: 'text-purple-400',
      icon: '🛏️',
    },
    dorm_bed: {
      label: 'Dorm Bed',
      bg: 'bg-teal-500/10 border-teal-500/20',
      text: 'text-teal-400',
      icon: '🛌',
    },
    common_area: {
      label: 'Common Area',
      bg: 'bg-zinc-500/10 border-zinc-500/20',
      text: 'text-zinc-400',
      icon: '🏛️',
    },
  };

  const spaceStatusBadges: Record<
    SpaceStatus,
    { label: string; bg: string; text: string }
  > = {
    available: {
      label: 'Available',
      bg: 'bg-emerald-500/10 border-emerald-500/20',
      text: 'text-emerald-400',
    },
    occupied: {
      label: 'Occupied',
      bg: 'bg-indigo-500/10 border-indigo-500/20',
      text: 'text-indigo-400',
    },
    maintenance: {
      label: 'Maintenance',
      bg: 'bg-amber-500/10 border-amber-500/20',
      text: 'text-amber-400',
    },
    inactive: {
      label: 'Inactive',
      bg: 'bg-zinc-500/10 border-zinc-500/20',
      text: 'text-zinc-500',
    },
  };

  const selectedBuilding = buildings.find((b) => b.id === selectedBuildingId);

  return (
    <main className="max-w-7xl mx-auto w-full px-4 sm:px-6 lg:px-8 py-8 flex-1">
      {/* Breadcrumb Navigation */}
      <div className="flex items-center gap-2 text-xs text-zinc-500 mb-4 font-medium">
        <Link href="/" className="hover:text-zinc-300">
          Dashboard
        </Link>
        <span>/</span>
        <Link href="/properties" className="hover:text-zinc-300">
          Properties
        </Link>
        <span>/</span>
        <span className="text-zinc-300">{property?.name || 'Loading...'}</span>
      </div>

      {/* Property Header Banner */}
      {property && (
        <div className="mb-8 p-6 rounded-3xl border border-zinc-800 bg-zinc-900/60 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-3 mb-1">
              <h1 className="text-2xl font-black text-white">{property.name}</h1>
              <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 font-medium">
                Active Estate
              </span>
            </div>
            <p className="text-xs text-zinc-400">
              {property.addressLine1}, {property.city}, {property.state} -{' '}
              <span className="font-mono text-zinc-300">{property.pincode}</span>
            </p>
          </div>

          <div className="flex items-center gap-3">
            <button
              onClick={() => {
                setBuildingName('');
                setModalError(null);
                setIsBuildingModalOpen(true);
              }}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold transition-all shadow-md active:scale-95"
            >
              <span>🏛️</span>
              <span>Add Building / Wing</span>
            </button>
          </div>
        </div>
      )}

      {error && (
        <div className="mb-6 p-4 rounded-xl border border-rose-500/30 bg-rose-500/10 text-rose-300 text-xs">
          {error}
        </div>
      )}

      {/* Hierarchy Explorer Body */}
      {isLoading ? (
        <div className="h-64 rounded-3xl bg-zinc-900/40 border border-zinc-800 animate-pulse" />
      ) : buildings.length === 0 ? (
        <div className="p-12 rounded-3xl border border-zinc-800 bg-zinc-900/40 text-center">
          <div className="text-4xl mb-3">🏛️</div>
          <h2 className="text-lg font-bold text-white mb-2">No Buildings Defined Yet</h2>
          <p className="text-xs text-zinc-400 max-w-md mx-auto mb-6">
            A property contains one or more buildings or wings (e.g. "Main Commercial Wing", "Residential Tower", "Rear Eatery Block").
          </p>
          <button
            onClick={() => {
              setBuildingName('');
              setModalError(null);
              setIsBuildingModalOpen(true);
            }}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold transition-all shadow-md active:scale-95"
          >
            <span>➕</span>
            <span>Add Building Wing</span>
          </button>
        </div>
      ) : (
        <div className="space-y-6">
          {/* Building Tabs */}
          <div className="flex items-center gap-2 overflow-x-auto pb-2 border-b border-zinc-800">
            {buildings.map((b) => {
              const isSelected = b.id === selectedBuildingId;
              return (
                <div key={b.id} className="flex items-center">
                  <button
                    onClick={() => setSelectedBuildingId(b.id)}
                    className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold transition-all whitespace-nowrap ${
                      isSelected
                        ? 'bg-indigo-600 text-white shadow-md'
                        : 'bg-zinc-900/80 text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800'
                    }`}
                  >
                    <span>🏛️</span>
                    <span>{b.name}</span>
                  </button>
                  {isSelected && (
                    <button
                      onClick={() => handleDeleteBuilding(b.id, b.name)}
                      className="ml-1 p-2 text-zinc-500 hover:text-rose-400 rounded-lg"
                      title="Delete Building"
                    >
                      &times;
                    </button>
                  )}
                </div>
              );
            })}
          </div>

          {/* Building Controls & Floor Header */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="text-lg font-black text-white">
                {selectedBuilding?.name} Floors & Spaces
              </h2>
              <p className="text-xs text-zinc-400">
                Configure vertical floors and physical spaces (shops, flats, rooms).
              </p>
            </div>

            <button
              onClick={() => {
                setFloorName('');
                setFloorNumber(floors.length);
                setModalError(null);
                setIsFloorModalOpen(true);
              }}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-bold transition-all border border-zinc-700/80 active:scale-95 self-start"
            >
              <span>🪜</span>
              <span>Add Floor</span>
            </button>
          </div>

          {/* Floors & Spaces Tree */}
          {floors.length === 0 ? (
            <div className="p-8 rounded-2xl border border-zinc-800/80 bg-zinc-900/30 text-center">
              <div className="text-3xl mb-2">🪜</div>
              <h3 className="text-sm font-bold text-white mb-1">No Floors on this Building</h3>
              <p className="text-xs text-zinc-400 mb-4">
                Add your first floor level (e.g. "Ground Floor", "1st Floor").
              </p>
              <button
                onClick={() => {
                  setFloorName('Ground Floor');
                  setFloorNumber(0);
                  setModalError(null);
                  setIsFloorModalOpen(true);
                }}
                className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold"
              >
                + Add Ground Floor
              </button>
            </div>
          ) : (
            <div className="space-y-6">
              {floors.map((floor) => {
                const floorSpaces = spaces.filter((s) => s.floorId === floor.id);

                return (
                  <div
                    key={floor.id}
                    className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-6 overflow-hidden"
                  >
                    {/* Floor Header Bar */}
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-zinc-800/80 mb-5">
                      <div className="flex items-center gap-3">
                        <span className="w-8 h-8 rounded-lg bg-zinc-800 flex items-center justify-center text-sm font-bold text-zinc-200">
                          {floor.floorNumber}
                        </span>
                        <div>
                          <h3 className="text-sm font-bold text-white">{floor.name}</h3>
                          <span className="text-[11px] text-zinc-400">
                            {floorSpaces.length} space(s) registered
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => handleOpenSpaceModal(floor.id)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600/20 hover:bg-indigo-600/30 text-indigo-300 border border-indigo-500/30 text-xs font-semibold transition-colors"
                        >
                          <span>➕</span>
                          <span>Add Space</span>
                        </button>
                        <button
                          onClick={() => handleDeleteFloor(floor.id, floor.name)}
                          className="p-1.5 text-zinc-500 hover:text-rose-400 rounded-lg transition-colors"
                          title="Delete Floor"
                        >
                          🗑️
                        </button>
                      </div>
                    </div>

                    {/* Spaces Grid on this Floor */}
                    {floorSpaces.length === 0 ? (
                      <div className="py-6 text-center text-xs text-zinc-500 border border-dashed border-zinc-800/80 rounded-xl">
                        No spaces on this floor yet. Click "Add Space" to create a shop, flat, room, or bed area.
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                        {floorSpaces.map((space) => {
                          const typeBadge =
                            spaceTypeBadges[space.spaceType] || spaceTypeBadges.commercial_retail;
                          const statusBadge =
                            spaceStatusBadges[space.status] || spaceStatusBadges.available;

                          return (
                            <div
                              key={space.id}
                              className="p-4 rounded-xl border border-zinc-800/80 bg-zinc-950/60 flex flex-col justify-between hover:border-zinc-700/80 transition-colors"
                            >
                              <div>
                                <div className="flex items-start justify-between gap-2 mb-2">
                                  <span className="text-xs font-black font-mono text-white bg-zinc-900 px-2 py-0.5 rounded border border-zinc-800">
                                    {space.identifier}
                                  </span>
                                  <span
                                    className={`text-[10px] px-2 py-0.5 rounded-full border font-semibold ${statusBadge.bg} ${statusBadge.text}`}
                                  >
                                    {statusBadge.label}
                                  </span>
                                </div>

                                <h4 className="text-sm font-bold text-zinc-200 mb-2 truncate">
                                  {space.displayName}
                                </h4>

                                <div className="flex items-center gap-2 mb-3">
                                  <span
                                    className={`inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-md border font-medium ${typeBadge.bg} ${typeBadge.text}`}
                                  >
                                    <span>{typeBadge.icon}</span>
                                    <span>{typeBadge.label}</span>
                                  </span>
                                  {space.areaSqFt && (
                                    <span className="text-[10px] text-zinc-400 font-mono">
                                      {space.areaSqFt} sq ft
                                    </span>
                                  )}
                                </div>

                                {/* Active Business Assignment Banner */}
                                {space.assignedBusiness && (
                                  <div className="p-2 rounded-lg bg-indigo-950/40 border border-indigo-500/30 text-xs mb-3">
                                    <span className="text-zinc-400 block text-[10px] uppercase font-semibold">
                                      Occupant Business:
                                    </span>
                                    <span className="font-bold text-indigo-300">
                                      {space.assignedBusiness.name}
                                    </span>
                                  </div>
                                )}
                              </div>

                              <div className="flex items-center justify-end pt-2 border-t border-zinc-900 mt-2">
                                <button
                                  onClick={() => handleDeleteSpace(space.id, space.identifier)}
                                  className="text-[11px] text-zinc-500 hover:text-rose-400 transition-colors"
                                >
                                  Remove
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Modal: Add Building */}
      {isBuildingModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-3xl bg-zinc-900 border border-zinc-800 p-6 shadow-2xl">
            <h3 className="text-base font-bold text-white mb-4">Add Building / Wing</h3>
            {modalError && (
              <div className="mb-4 p-2.5 rounded-xl bg-rose-500/10 text-rose-300 text-xs">
                {modalError}
              </div>
            )}
            <form onSubmit={handleCreateBuilding} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-zinc-300 mb-1">
                  Building / Wing Name *
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Main Commercial Block"
                  value={buildingName}
                  onChange={(e) => setBuildingName(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-950 border border-zinc-800 text-white text-xs focus:outline-none focus:border-indigo-500"
                />
              </div>
              <div className="flex items-center justify-end gap-2 pt-3">
                <button
                  type="button"
                  onClick={() => setIsBuildingModalOpen(false)}
                  className="px-4 py-2 text-xs text-zinc-400 hover:text-white"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-bold"
                >
                  Save Building
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Add Floor */}
      {isFloorModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-3xl bg-zinc-900 border border-zinc-800 p-6 shadow-2xl">
            <h3 className="text-base font-bold text-white mb-4">Add Floor Level</h3>
            {modalError && (
              <div className="mb-4 p-2.5 rounded-xl bg-rose-500/10 text-rose-300 text-xs">
                {modalError}
              </div>
            )}
            <form onSubmit={handleCreateFloor} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-zinc-300 mb-1">
                  Floor Name *
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Ground Floor, 1st Floor, Basement"
                  value={floorName}
                  onChange={(e) => setFloorName(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-950 border border-zinc-800 text-white text-xs focus:outline-none focus:border-indigo-500"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-zinc-300 mb-1">
                  Floor Number (Numeric) *
                </label>
                <input
                  type="number"
                  required
                  value={floorNumber}
                  onChange={(e) => setFloorNumber(Number(e.target.value))}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-950 border border-zinc-800 text-white text-xs focus:outline-none focus:border-indigo-500"
                />
                <span className="text-[10px] text-zinc-500 mt-1 block">
                  Use 0 for Ground Floor, 1 for 1st Floor, -1 for Basement.
                </span>
              </div>
              <div className="flex items-center justify-end gap-2 pt-3">
                <button
                  type="button"
                  onClick={() => setIsFloorModalOpen(false)}
                  className="px-4 py-2 text-xs text-zinc-400 hover:text-white"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-bold"
                >
                  Save Floor
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Add Space */}
      {isSpaceModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
          <div className="w-full max-w-lg rounded-3xl bg-zinc-900 border border-zinc-800 p-6 shadow-2xl">
            <h3 className="text-base font-bold text-white mb-4">Register New Space</h3>
            {modalError && (
              <div className="mb-4 p-2.5 rounded-xl bg-rose-500/10 text-rose-300 text-xs">
                {modalError}
              </div>
            )}
            <form onSubmit={handleCreateSpace} className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-zinc-300 mb-1">
                    Space Identifier *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Shop G-01, Flat 101"
                    value={spaceIdentifier}
                    onChange={(e) => setSpaceIdentifier(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-950 border border-zinc-800 text-white text-xs focus:outline-none focus:border-indigo-500 font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-zinc-300 mb-1">
                    Display Name
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. Corner Retail Store"
                    value={spaceDisplayName}
                    onChange={(e) => setSpaceDisplayName(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-950 border border-zinc-800 text-white text-xs focus:outline-none focus:border-indigo-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-300 mb-1">
                  Space Type *
                </label>
                <select
                  value={spaceType}
                  onChange={(e) => setSpaceType(e.target.value as SpaceType)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-950 border border-zinc-800 text-white text-xs focus:outline-none focus:border-indigo-500"
                >
                  <option value="commercial_retail">🛍️ Retail Shop (Stores, FMCG)</option>
                  <option value="commercial_food">🍲 Commercial Food (Eatery, Cafe)</option>
                  <option value="residential">🏠 Residential Unit (Flat / Apartment)</option>
                  <option value="lodge_room">🛏️ Lodge / Guesthouse Room</option>
                  <option value="dorm_bed">🛌 Dormitory Bed Area</option>
                  <option value="common_area">🏛️ Common Area / Utility</option>
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-zinc-300 mb-1">
                    Area (Square Feet)
                  </label>
                  <input
                    type="number"
                    placeholder="e.g. 450"
                    value={spaceAreaSqFt}
                    onChange={(e) => setSpaceAreaSqFt(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-950 border border-zinc-800 text-white text-xs focus:outline-none focus:border-indigo-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-zinc-300 mb-1">
                    Notes
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. Main road facing"
                    value={spaceNotes}
                    onChange={(e) => setSpaceNotes(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-950 border border-zinc-800 text-white text-xs focus:outline-none focus:border-indigo-500"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3">
                <button
                  type="button"
                  onClick={() => setIsSpaceModalOpen(false)}
                  className="px-4 py-2 text-xs text-zinc-400 hover:text-white"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-bold"
                >
                  Save Space
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </main>
  );
}
