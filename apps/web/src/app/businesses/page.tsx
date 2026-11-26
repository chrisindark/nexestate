'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { Business, BusinessType, Space } from '../../types';
import {
  fetchBusinesses,
  createBusiness,
  deleteBusiness,
  fetchSpaces,
  assignSpaceToBusiness,
  terminateSpaceAssignment,
} from '../../lib/api';

export default function BusinessesPage() {
  const [businesses, setBusinesses] = useState<Business[]>([]);
  const [availableSpaces, setAvailableSpaces] = useState<Space[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Register Business Modal
  const [isRegisterModalOpen, setIsRegisterModalOpen] = useState(false);
  const [bizName, setBizName] = useState('');
  const [bizType, setBizType] = useState<BusinessType>('retail_fmcg');
  const [contactName, setContactName] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [registerError, setRegisterError] = useState<string | null>(null);

  // Assign Space Modal
  const [isAssignModalOpen, setIsAssignModalOpen] = useState(false);
  const [assigningBizId, setAssigningBizId] = useState<string>('');
  const [selectedSpaceId, setSelectedSpaceId] = useState<string>('');
  const [startDate, setStartDate] = useState<string>('');
  const [assignmentType, setAssignmentType] = useState<
    'lease' | 'internal_operation'
  >('lease');
  const [assignError, setAssignError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const [bizList, availSpaces] = await Promise.all([
        fetchBusinesses(),
        fetchSpaces({ status: 'available' }),
      ]);
      setBusinesses(bizList);
      setAvailableSpaces(availSpaces);
      if (availSpaces.length > 0 && !selectedSpaceId) {
        setSelectedSpaceId(availSpaces[0].id);
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to load businesses';
      setError(msg);
    } finally {
      setIsLoading(false);
    }
  }, [selectedSpaceId]);

  useEffect(() => {
    setStartDate(new Date().toISOString().split('T')[0]);
    loadData();
  }, [loadData]);

  const handleRegisterBusiness = async (e: React.FormEvent) => {
    e.preventDefault();
    setRegisterError(null);
    try {
      await createBusiness({
        name: bizName.trim(),
        businessType: bizType,
        contactName: contactName.trim() || undefined,
        contactPhone: contactPhone.trim() || undefined,
        status: 'active',
      });
      setIsRegisterModalOpen(false);
      setBizName('');
      setContactName('');
      setContactPhone('');
      await loadData();
    } catch (err: unknown) {
      setRegisterError(
        err instanceof Error ? err.message : 'Failed to register business',
      );
    }
  };

  const handleDeleteBusiness = async (id: string, name: string) => {
    if (!confirm(`Are you sure you want to delete business "${name}"? Any active space assignments will be terminated.`)) {
      return;
    }
    try {
      await deleteBusiness(id);
      await loadData();
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'Failed to delete business');
    }
  };

  const handleOpenAssignModal = (businessId: string) => {
    setAssigningBizId(businessId);
    setStartDate(new Date().toISOString().split('T')[0]);
    setAssignmentType('lease');
    setAssignError(null);
    if (availableSpaces.length > 0) {
      setSelectedSpaceId(availableSpaces[0].id);
    }
    setIsAssignModalOpen(true);
  };

  const handleAssignSpace = async (e: React.FormEvent) => {
    e.preventDefault();
    setAssignError(null);
    if (!selectedSpaceId) {
      setAssignError('Please select a space to assign');
      return;
    }
    try {
      await assignSpaceToBusiness(assigningBizId, {
        spaceId: selectedSpaceId,
        startDate,
        assignmentType,
      });
      setIsAssignModalOpen(false);
      await loadData();
    } catch (err: unknown) {
      setAssignError(
        err instanceof Error ? err.message : 'Failed to assign space',
      );
    }
  };

  const handleTerminateAssignment = async (
    businessId: string,
    assignmentId: string,
    spaceIdentifier: string,
  ) => {
    if (
      !confirm(
        `Terminate assignment for "${spaceIdentifier}"? This space will become available for new tenants or operations.`,
      )
    ) {
      return;
    }
    try {
      await terminateSpaceAssignment(businessId, assignmentId);
      await loadData();
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'Failed to terminate assignment');
    }
  };

  const businessTypeLabels: Record<
    BusinessType,
    { label: string; icon: string; bg: string; text: string }
  > = {
    retail_fmcg: {
      label: 'Retail Store / FMCG',
      icon: '🛍️',
      bg: 'bg-amber-500/10 border-amber-500/20',
      text: 'text-amber-400',
    },
    food_beverage: {
      label: 'Food & Beverage',
      icon: '🍲',
      bg: 'bg-rose-500/10 border-rose-500/20',
      text: 'text-rose-400',
    },
    lodge: {
      label: 'Lodge / Guesthouse',
      icon: '🛏️',
      bg: 'bg-purple-500/10 border-purple-500/20',
      text: 'text-purple-400',
    },
    dormitory: {
      label: 'Dormitory',
      icon: '🛌',
      bg: 'bg-teal-500/10 border-teal-500/20',
      text: 'text-teal-400',
    },
    service: {
      label: 'Service Provider',
      icon: '🔧',
      bg: 'bg-blue-500/10 border-blue-500/20',
      text: 'text-blue-400',
    },
    other: {
      label: 'General Commercial',
      icon: '💼',
      bg: 'bg-zinc-500/10 border-zinc-500/20',
      text: 'text-zinc-400',
    },
  };

  return (
    <main className="max-w-7xl mx-auto w-full px-4 sm:px-6 lg:px-8 py-8 flex-1">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-8">
        <div>
          <h1 className="text-2xl font-black tracking-tight text-white sm:text-3xl">
            Businesses & Space Assignments
          </h1>
          <p className="text-sm text-zinc-400 mt-1">
            Register on-site tenant businesses and map them to physical property spaces.
          </p>
        </div>

        <button
          onClick={() => {
            setBizName('');
            setContactName('');
            setContactPhone('');
            setRegisterError(null);
            setIsRegisterModalOpen(true);
          }}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold transition-all shadow-md active:scale-95"
        >
          <span>💼</span>
          <span>Register Business</span>
        </button>
      </div>

      {error && (
        <div className="mb-6 p-4 rounded-xl border border-rose-500/30 bg-rose-500/10 text-rose-300 text-xs">
          {error}
        </div>
      )}

      {/* Available Spaces Summary Banner */}
      <div className="mb-6 p-4 rounded-2xl border border-zinc-800 bg-zinc-900/40 flex items-center justify-between text-xs">
        <div className="flex items-center gap-3">
          <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse"></span>
          <span className="text-zinc-300 font-semibold">
            {availableSpaces.length} Unoccupied / Available Space(s) Ready for Assignment
          </span>
        </div>
        <span className="text-zinc-500">
          Assignments update physical occupancy status in real time
        </span>
      </div>

      {/* Businesses Grid */}
      {isLoading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {[1, 2].map((i) => (
            <div
              key={i}
              className="h-56 rounded-2xl bg-zinc-900/40 border border-zinc-800 animate-pulse"
            />
          ))}
        </div>
      ) : businesses.length === 0 ? (
        <div className="p-12 rounded-3xl border border-zinc-800 bg-zinc-900/40 text-center">
          <div className="text-4xl mb-3">💼</div>
          <h2 className="text-lg font-bold text-white mb-2">No Businesses Registered Yet</h2>
          <p className="text-xs text-zinc-400 max-w-md mx-auto mb-6">
            Register shops on rent, internal food outlets, guesthouses, or service businesses operating on your estate.
          </p>
          <button
            onClick={() => setIsRegisterModalOpen(true)}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold transition-all shadow-md active:scale-95"
          >
            <span>➕</span>
            <span>Register First Business</span>
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {businesses.map((biz) => {
            const typeMeta =
              businessTypeLabels[biz.businessType] || businessTypeLabels.other;
            const assignedSpaces = biz.assignedSpaces || [];

            return (
              <div
                key={biz.id}
                className="p-6 rounded-2xl border border-zinc-800 bg-zinc-900/60 flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-start justify-between gap-3 mb-3">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-xl bg-zinc-800 border border-zinc-700/60 flex items-center justify-center text-lg">
                        {typeMeta.icon}
                      </div>
                      <div>
                        <h2 className="text-base font-bold text-white">{biz.name}</h2>
                        <span
                          className={`inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full border font-semibold ${typeMeta.bg} ${typeMeta.text}`}
                        >
                          {typeMeta.label}
                        </span>
                      </div>
                    </div>

                    <button
                      onClick={() => handleDeleteBusiness(biz.id, biz.name)}
                      className="p-2 text-zinc-500 hover:text-rose-400 rounded-lg transition-colors"
                      title="Delete Business"
                    >
                      🗑️
                    </button>
                  </div>

                  {/* Contact Info */}
                  <div className="text-xs text-zinc-400 space-y-1 mb-5">
                    {biz.contactName && (
                      <div>
                        <span className="text-zinc-500">Contact Person:</span>{' '}
                        <span className="text-zinc-300">{biz.contactName}</span>
                      </div>
                    )}
                    {biz.contactPhone && (
                      <div>
                        <span className="text-zinc-500">Phone:</span>{' '}
                        <span className="font-mono text-zinc-300">
                          {biz.contactPhone}
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Assigned Spaces List */}
                  <div className="mb-4">
                    <div className="flex items-center justify-between text-xs font-semibold mb-2">
                      <span className="text-zinc-300">
                        Assigned Spaces ({assignedSpaces.length})
                      </span>
                      <button
                        onClick={() => handleOpenAssignModal(biz.id)}
                        disabled={availableSpaces.length === 0}
                        className="text-[11px] text-indigo-400 hover:text-indigo-300 font-bold disabled:opacity-40 disabled:hover:text-zinc-500"
                      >
                        + Assign Space
                      </button>
                    </div>

                    {assignedSpaces.length === 0 ? (
                      <div className="p-3 rounded-xl border border-dashed border-zinc-800 text-center text-xs text-zinc-500">
                        No physical spaces currently assigned to this business.
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {assignedSpaces.map((spc) => (
                          <div
                            key={spc.assignmentId}
                            className="p-3 rounded-xl bg-zinc-950/80 border border-zinc-800/80 flex items-center justify-between gap-3 text-xs"
                          >
                            <div className="flex items-center gap-2">
                              <span className="font-mono font-bold text-white bg-zinc-900 px-2 py-0.5 rounded border border-zinc-800">
                                {spc.identifier}
                              </span>
                              <span className="text-zinc-300 truncate max-w-[140px]">
                                {spc.displayName}
                              </span>
                              <span className="text-[10px] text-zinc-500 font-mono">
                                (Since {spc.startDate})
                              </span>
                            </div>

                            <button
                              onClick={() =>
                                handleTerminateAssignment(
                                  biz.id,
                                  spc.assignmentId,
                                  spc.identifier,
                                )
                              }
                              className="text-[11px] text-rose-400 hover:text-rose-300 font-semibold"
                            >
                              Release
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                <div className="pt-3 border-t border-zinc-800/80 text-[11px] text-zinc-500 flex items-center justify-between">
                  <span>Status: Active Tenant</span>
                  <span>ID: {biz.id}</span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Modal: Register Business */}
      {isRegisterModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-3xl bg-zinc-900 border border-zinc-800 p-6 shadow-2xl">
            <h3 className="text-base font-bold text-white mb-4">Register Business</h3>
            {registerError && (
              <div className="mb-4 p-2.5 rounded-xl bg-rose-500/10 text-rose-300 text-xs">
                {registerError}
              </div>
            )}
            <form onSubmit={handleRegisterBusiness} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-zinc-300 mb-1">
                  Business Name *
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Sri Krishna Snacks & FMCG"
                  value={bizName}
                  onChange={(e) => setBizName(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-950 border border-zinc-800 text-white text-xs focus:outline-none focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-300 mb-1">
                  Business Type *
                </label>
                <select
                  value={bizType}
                  onChange={(e) => setBizType(e.target.value as BusinessType)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-950 border border-zinc-800 text-white text-xs focus:outline-none focus:border-indigo-500"
                >
                  <option value="retail_fmcg">🛍️ Retail Store / FMCG Shop</option>
                  <option value="food_beverage">🍲 Food & Beverage / Eatery / Cafe</option>
                  <option value="lodge">🛏️ Lodge / Guesthouse Accommodation</option>
                  <option value="dormitory">🛌 Dormitory / Hostel</option>
                  <option value="service">🔧 Service Provider / Office</option>
                  <option value="other">💼 Other Commercial</option>
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-zinc-300 mb-1">
                    Contact Person
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. Ramesh Kumar"
                    value={contactName}
                    onChange={(e) => setContactName(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-950 border border-zinc-800 text-white text-xs focus:outline-none focus:border-indigo-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-zinc-300 mb-1">
                    Phone Number
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. +91 98450 11223"
                    value={contactPhone}
                    onChange={(e) => setContactPhone(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-950 border border-zinc-800 text-white text-xs focus:outline-none focus:border-indigo-500 font-mono"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3">
                <button
                  type="button"
                  onClick={() => setIsRegisterModalOpen(false)}
                  className="px-4 py-2 text-xs text-zinc-400 hover:text-white"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-bold"
                >
                  Register Business
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Assign Space */}
      {isAssignModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-3xl bg-zinc-900 border border-zinc-800 p-6 shadow-2xl">
            <h3 className="text-base font-bold text-white mb-4">Assign Space to Business</h3>
            {assignError && (
              <div className="mb-4 p-2.5 rounded-xl bg-rose-500/10 text-rose-300 text-xs">
                {assignError}
              </div>
            )}
            <form onSubmit={handleAssignSpace} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-zinc-300 mb-1">
                  Choose Available Space *
                </label>
                {availableSpaces.length === 0 ? (
                  <p className="text-xs text-amber-400">
                    No unoccupied spaces currently available. Add a new space or release an occupied space first.
                  </p>
                ) : (
                  <select
                    value={selectedSpaceId}
                    onChange={(e) => setSelectedSpaceId(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-950 border border-zinc-800 text-white text-xs focus:outline-none focus:border-indigo-500 font-mono"
                  >
                    {availableSpaces.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.identifier} — {s.displayName} ({s.propertyName || 'Property'} •{' '}
                        {s.floorName || 'Floor'})
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-zinc-300 mb-1">
                    Effective Start Date *
                  </label>
                  <input
                    type="date"
                    required
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-950 border border-zinc-800 text-white text-xs focus:outline-none focus:border-indigo-500 font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-zinc-300 mb-1">
                    Assignment Type
                  </label>
                  <select
                    value={assignmentType}
                    onChange={(e) =>
                      setAssignmentType(e.target.value as 'lease' | 'internal_operation')
                    }
                    className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-950 border border-zinc-800 text-white text-xs focus:outline-none focus:border-indigo-500"
                  >
                    <option value="lease">Lease (Rented Tenant)</option>
                    <option value="internal_operation">Owner Operated</option>
                  </select>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3">
                <button
                  type="button"
                  onClick={() => setIsAssignModalOpen(false)}
                  className="px-4 py-2 text-xs text-zinc-400 hover:text-white"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={availableSpaces.length === 0}
                  className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white rounded-xl text-xs font-bold"
                >
                  Confirm Assignment
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </main>
  );
}
