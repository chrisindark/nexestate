'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  FileText,
  MapPin,
  Pencil,
  Phone,
  Plus,
  ShoppingBag,
  Store,
  User,
} from 'lucide-react';
import type { Business } from '@/types';
import { fetchBusinesses } from '@/lib/api';
import { useAuth } from '@/context/auth-context';
import { hasBusinessManageAccess } from '@/lib/workspace-access';
import { BusinessProfileModal } from '@nexestate/pos-ui';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  LinkButton,
  PageHeader,
  Skeleton,
} from '@/components/ui';

export default function ShopsPage() {
  const { profile } = useAuth();
  const [businesses, setBusinesses] = useState<Business[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingBusiness, setEditingBusiness] = useState<Business | null>(null);

  const canCreate = hasBusinessManageAccess(profile);

  const loadShops = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await fetchBusinesses();
      setBusinesses(list);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to load shops.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadShops();
  }, [loadShops]);

  return (
    <main id="main-content" className="max-w-7xl mx-auto w-full px-4 sm:px-6 lg:px-8 py-6 flex-1 space-y-6">
      <PageHeader
        title="Shops & GST Details"
        description="Manage standalone retail outlets and cafes with self-contained tax details and invoice addresses."
        breadcrumbs={[
          { label: 'POS Counter', href: '/pos' },
          { label: 'Shops & GST' },
        ]}
        actions={
          canCreate ? (
            <Button
              variant="primary"
              size="md"
              onClick={() => {
                setEditingBusiness(null);
                setModalOpen(true);
              }}
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span>Register shop</span>
            </Button>
          ) : undefined
        }
      />

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm text-rose-200 flex items-center justify-between gap-3"
        >
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
          <Button variant="secondary" size="sm" onClick={loadShops}>
            Retry
          </Button>
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <Skeleton className="h-44 rounded-2xl" />
          <Skeleton className="h-44 rounded-2xl" />
        </div>
      ) : businesses.length === 0 ? (
        <EmptyState
          icon={Store}
          title="No shops registered yet"
          description="Register your shop with tax details and billing address—zero property setup required."
          primaryAction={
            canCreate ? (
              <Button
                variant="primary"
                size="md"
                onClick={() => {
                  setEditingBusiness(null);
                  setModalOpen(true);
                }}
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
                <span>Register your first shop</span>
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {businesses.map((shop) => (
            <Card key={shop.id} padding="md" className="flex flex-col justify-between gap-4">
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-xl border border-zinc-800 bg-zinc-900 text-emerald-400 flex items-center justify-center shrink-0">
                      <Store className="w-5 h-5" aria-hidden="true" />
                    </div>
                    <div className="min-w-0">
                      <h2 className="text-base font-semibold text-zinc-100 truncate">
                        {shop.name}
                      </h2>
                      <div className="flex flex-wrap items-center gap-1.5 mt-1">
                        <Badge variant={shop.status === 'active' ? 'success' : 'neutral'}>
                          {shop.status === 'active' ? 'Active' : 'Inactive'}
                        </Badge>
                        {shop.gstin && (
                          <Badge variant="neutral" className="font-mono">
                            Tax ID {shop.gstin}
                          </Badge>
                        )}
                      </div>
                    </div>
                  </div>

                  {hasBusinessManageAccess(profile, shop.id) && (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        setEditingBusiness(shop);
                        setModalOpen(true);
                      }}
                    >
                      <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Edit</span>
                    </Button>
                  )}
                </div>

                <div className="space-y-1.5 text-xs text-zinc-400">
                  {(shop.contactName || shop.contactPhone) && (
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                      {shop.contactName && (
                        <span className="inline-flex items-center gap-1.5 text-zinc-300">
                          <User className="w-3.5 h-3.5 text-zinc-500" aria-hidden="true" />
                          <span>{shop.contactName}</span>
                        </span>
                      )}
                      {shop.contactPhone && (
                        <span className="inline-flex items-center gap-1.5 font-mono text-zinc-300">
                          <Phone className="w-3.5 h-3.5 text-zinc-500" aria-hidden="true" />
                          <span>{shop.contactPhone}</span>
                        </span>
                      )}
                    </div>
                  )}

                  {(shop.address || shop.stateName) ? (
                    <div className="flex items-start gap-1.5 text-zinc-400">
                      <MapPin className="w-3.5 h-3.5 text-zinc-500 shrink-0 mt-0.5" aria-hidden="true" />
                      <span>
                        {[shop.address, shop.stateName].filter(Boolean).join(', ')}
                      </span>
                    </div>
                  ) : (
                    <div className="flex items-center gap-1.5 text-amber-300/90 text-[11px]">
                      <FileText className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>Add shop address and state before printing GST tax invoices.</span>
                    </div>
                  )}
                </div>
              </div>

              <div className="pt-3 border-t border-zinc-800/80 flex items-center justify-between gap-2">
                <LinkButton
                  href={`/pos/${encodeURIComponent(shop.id)}`}
                  variant="primary"
                  size="sm"
                >
                  <ShoppingBag className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Open POS Counter</span>
                </LinkButton>
                <LinkButton
                  href={`/checkout?businessId=${encodeURIComponent(shop.id)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  variant="secondary"
                  size="sm"
                >
                  <span>Checkout Tab</span>
                </LinkButton>
              </div>
            </Card>
          ))}
        </div>
      )}

      <BusinessProfileModal
        open={modalOpen}
        business={editingBusiness}
        onClose={() => setModalOpen(false)}
        onSaved={async () => {
          await loadShops();
        }}
      />
    </main>
  );
}
