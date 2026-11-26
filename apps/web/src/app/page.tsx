'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { DashboardSummary, Property } from '../types';
import { fetchDashboardSummary, fetchProperties } from '../lib/api';

export default function DashboardPage() {
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [properties, setProperties] = useState<Property[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = async () => {
    setIsLoading(true);
    setError(null);
    try {
      const [sumData, propData] = await Promise.all([
        fetchDashboardSummary(),
        fetchProperties(),
      ]);
      setSummary(sumData);
      setProperties(propData);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to connect to API';
      setError(msg);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const spaceTypeLabels: Record<string, { label: string; icon: string }> = {
    commercial_retail: { label: 'Retail Shop', icon: '🛍️' },
    commercial_food: { label: 'Commercial Food / Eatery', icon: '🍲' },
    residential: { label: 'Residential Unit', icon: '🏠' },
    lodge_room: { label: 'Lodge / Guest Room', icon: '🛏️' },
    dorm_bed: { label: 'Dormitory Bed Area', icon: '🛌' },
    common_area: { label: 'Common Area / Utility', icon: '🏛️' },
  };

  return (
    <main className="max-w-7xl mx-auto w-full px-4 sm:px-6 lg:px-8 py-8 flex-1">
      {/* Top Welcome & Actions Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-8">
        <div>
          <h1 className="text-2xl font-black tracking-tight text-white sm:text-3xl">
            Estate Overview
          </h1>
          <p className="text-sm text-zinc-400 mt-1">
            Real-time physical property hierarchy and business operational metrics.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <Link
            href="/properties"
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold transition-all shadow-lg shadow-indigo-600/20 active:scale-95"
          >
            <span>🏢</span>
            <span>Manage Properties</span>
          </Link>
          <Link
            href="/businesses"
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-bold transition-all border border-zinc-700/80 active:scale-95"
          >
            <span>💼</span>
            <span>Businesses & Leases</span>
          </Link>
        </div>
      </div>

      {/* Error Banner */}
      {error && (
        <div className="mb-6 p-4 rounded-xl border border-rose-500/30 bg-rose-500/10 text-rose-300 flex items-center justify-between gap-4 text-xs">
          <span>{error} — ensure backend API is running on port 4000.</span>
          <button
            onClick={loadData}
            className="px-3 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 text-rose-200 font-semibold transition-colors"
          >
            Retry
          </button>
        </div>
      )}

      {/* Loading Skeletons */}
      {isLoading ? (
        <div className="space-y-6">
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
            {[1, 2, 3, 4, 5].map((i) => (
              <div
                key={i}
                className="h-28 rounded-2xl bg-zinc-900/60 border border-zinc-800/80 animate-pulse"
              />
            ))}
          </div>
          <div className="h-64 rounded-2xl bg-zinc-900/60 border border-zinc-800/80 animate-pulse" />
        </div>
      ) : summary && summary.totalProperties === 0 ? (
        /* Clean Slate Empty State */
        <div className="p-8 sm:p-12 rounded-3xl border border-zinc-800/90 bg-gradient-to-b from-zinc-900/80 to-zinc-950 text-center">
          <div className="w-16 h-16 mx-auto mb-4 rounded-2xl bg-indigo-600/10 border border-indigo-500/20 flex items-center justify-center text-3xl">
            🏢
          </div>
          <h2 className="text-xl font-bold text-white mb-2">
            Your Property System is Ready
          </h2>
          <p className="text-sm text-zinc-400 max-w-lg mx-auto mb-6">
            You currently have 0 registered properties. Nexestate grounds your business in physical reality: first establish your properties, buildings, floors, and spaces.
          </p>
          <Link
            href="/properties"
            className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-bold transition-all shadow-lg shadow-indigo-600/30 active:scale-95"
          >
            <span>➕</span>
            <span>Add Your First Property</span>
          </Link>
        </div>
      ) : summary ? (
        /* Live Real-Data Dashboard */
        <div className="space-y-8">
          {/* Key Metrics Row */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
            <div className="p-5 rounded-2xl border border-zinc-800/80 bg-zinc-900/40 hover:border-zinc-700/80 transition-colors">
              <div className="flex items-center justify-between text-zinc-400 mb-2">
                <span className="text-xs font-semibold uppercase tracking-wider">Properties</span>
                <span className="text-lg">🏢</span>
              </div>
              <div className="text-3xl font-black text-white">{summary.totalProperties}</div>
              <div className="text-[11px] text-zinc-500 mt-1">Real estate estates</div>
            </div>

            <div className="p-5 rounded-2xl border border-zinc-800/80 bg-zinc-900/40 hover:border-zinc-700/80 transition-colors">
              <div className="flex items-center justify-between text-zinc-400 mb-2">
                <span className="text-xs font-semibold uppercase tracking-wider">Buildings</span>
                <span className="text-lg">🏛️</span>
              </div>
              <div className="text-3xl font-black text-white">{summary.totalBuildings}</div>
              <div className="text-[11px] text-zinc-500 mt-1">Wings & blocks</div>
            </div>

            <div className="p-5 rounded-2xl border border-zinc-800/80 bg-zinc-900/40 hover:border-zinc-700/80 transition-colors">
              <div className="flex items-center justify-between text-zinc-400 mb-2">
                <span className="text-xs font-semibold uppercase tracking-wider">Floors</span>
                <span className="text-lg">🪜</span>
              </div>
              <div className="text-3xl font-black text-white">{summary.totalFloors}</div>
              <div className="text-[11px] text-zinc-500 mt-1">Levels defined</div>
            </div>

            <div className="p-5 rounded-2xl border border-zinc-800/80 bg-zinc-900/40 hover:border-zinc-700/80 transition-colors">
              <div className="flex items-center justify-between text-zinc-400 mb-2">
                <span className="text-xs font-semibold uppercase tracking-wider">Total Spaces</span>
                <span className="text-lg">🚪</span>
              </div>
              <div className="text-3xl font-black text-white">{summary.totalSpaces}</div>
              <div className="text-[11px] text-zinc-500 mt-1">Shops, flats & units</div>
            </div>

            <div className="p-5 rounded-2xl border border-zinc-800/80 bg-zinc-900/40 hover:border-zinc-700/80 transition-colors col-span-2 sm:col-span-1">
              <div className="flex items-center justify-between text-zinc-400 mb-2">
                <span className="text-xs font-semibold uppercase tracking-wider">Businesses</span>
                <span className="text-lg">💼</span>
              </div>
              <div className="text-3xl font-black text-white">{summary.totalBusinesses}</div>
              <div className="text-[11px] text-zinc-500 mt-1">Active operations</div>
            </div>
          </div>

          {/* Spaces Occupancy Status & Distribution */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Occupancy Status Panel */}
            <div className="p-6 rounded-2xl border border-zinc-800/80 bg-zinc-900/40">
              <h2 className="text-base font-bold text-white mb-4 flex items-center justify-between">
                <span>Space Availability Status</span>
                <span className="text-xs font-normal text-zinc-400">
                  {summary.totalSpaces} spaces total
                </span>
              </h2>

              <div className="space-y-3">
                <div className="flex items-center justify-between p-3 rounded-xl bg-zinc-900/80 border border-zinc-800/60">
                  <div className="flex items-center gap-3">
                    <span className="w-3 h-3 rounded-full bg-emerald-500"></span>
                    <span className="text-xs font-semibold text-zinc-200">Available</span>
                  </div>
                  <span className="text-sm font-bold text-emerald-400">
                    {summary.spacesByStatus.available}
                  </span>
                </div>

                <div className="flex items-center justify-between p-3 rounded-xl bg-zinc-900/80 border border-zinc-800/60">
                  <div className="flex items-center gap-3">
                    <span className="w-3 h-3 rounded-full bg-indigo-500"></span>
                    <span className="text-xs font-semibold text-zinc-200">Occupied / Assigned</span>
                  </div>
                  <span className="text-sm font-bold text-indigo-400">
                    {summary.spacesByStatus.occupied}
                  </span>
                </div>

                <div className="flex items-center justify-between p-3 rounded-xl bg-zinc-900/80 border border-zinc-800/60">
                  <div className="flex items-center gap-3">
                    <span className="w-3 h-3 rounded-full bg-amber-500"></span>
                    <span className="text-xs font-semibold text-zinc-200">Under Maintenance</span>
                  </div>
                  <span className="text-sm font-bold text-amber-400">
                    {summary.spacesByStatus.maintenance}
                  </span>
                </div>
              </div>

              {/* Occupancy Rate Pill */}
              <div className="mt-6 pt-4 border-t border-zinc-800/80 flex items-center justify-between text-xs">
                <span className="text-zinc-400">Calculated Occupancy:</span>
                <span className="font-bold text-white font-mono">
                  {summary.totalSpaces > 0
                    ? `${Math.round((summary.spacesByStatus.occupied / summary.totalSpaces) * 100)}%`
                    : '0%'}
                </span>
              </div>
            </div>

            {/* Spaces by Type Panel */}
            <div className="lg:col-span-2 p-6 rounded-2xl border border-zinc-800/80 bg-zinc-900/40">
              <h2 className="text-base font-bold text-white mb-4">
                Spaces Distribution by Type
              </h2>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {Object.entries(summary.spacesByType).map(([typeKey, count]) => {
                  const meta = spaceTypeLabels[typeKey] || {
                    label: typeKey,
                    icon: '📦',
                  };

                  return (
                    <div
                      key={typeKey}
                      className="p-3.5 rounded-xl bg-zinc-900/60 border border-zinc-800/60 flex flex-col justify-between"
                    >
                      <div className="flex items-center justify-between text-lg mb-2">
                        <span>{meta.icon}</span>
                        <span className="text-base font-black text-white">{count}</span>
                      </div>
                      <div className="text-xs font-medium text-zinc-300 truncate">
                        {meta.label}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Properties Quick Drilldown */}
          <div className="p-6 rounded-2xl border border-zinc-800/80 bg-zinc-900/40">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-base font-bold text-white">Your Properties</h2>
              <Link
                href="/properties"
                className="text-xs text-indigo-400 hover:text-indigo-300 font-semibold"
              >
                View all &rarr;
              </Link>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {properties.map((p) => (
                <Link
                  key={p.id}
                  href={`/properties/${p.id}`}
                  className="p-4 rounded-xl border border-zinc-800 bg-zinc-900/80 hover:border-indigo-500/50 hover:bg-zinc-900 transition-all group block"
                >
                  <div className="flex items-start justify-between gap-2 mb-2">
                    <h3 className="text-sm font-bold text-white group-hover:text-indigo-400 transition-colors">
                      {p.name}
                    </h3>
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 font-medium">
                      Active
                    </span>
                  </div>
                  <p className="text-xs text-zinc-400 line-clamp-1 mb-3">
                    {p.addressLine1}, {p.city} - {p.pincode}
                  </p>
                  <div className="flex items-center gap-3 text-xs text-zinc-400 pt-3 border-t border-zinc-800/60">
                    <span>🏛️ {p.buildingCount ?? 0} buildings</span>
                    <span>•</span>
                    <span>🚪 {p.spaceCount ?? 0} spaces</span>
                  </div>
                </Link>
              ))}
            </div>
          </div>
        </div>
      ) : null}
    </main>
  );
}
