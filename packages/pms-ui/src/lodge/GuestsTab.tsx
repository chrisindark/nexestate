'use client';

import React, { useState } from 'react';
import { Eye, FolderLock, UserPlus, Users } from 'lucide-react';
import type { LodgeGuest } from '@nexestate/types';
import { revealLodgeGuestId } from '@nexestate/api-client';
import { EntityDocumentsModal, RevealIdModal } from '@nexestate/pos-ui';
import { Badge, Button, Card, EmptyState, Input } from '@nexestate/ui';

export interface GuestsTabProps {
  guests: LodgeGuest[];
  guestSearch: string;
  onGuestSearchChange: (value: string) => void;
  canManageLodge: boolean;
  onAddGuest: () => void;
  onOpenGuestIds: (guestId: string, name: string) => void;
}

export function GuestsTab({
  guests,
  guestSearch,
  onGuestSearchChange,
  canManageLodge,
  onAddGuest,
  onOpenGuestIds,
}: GuestsTabProps) {
  const [revealTarget, setRevealTarget] = useState<{ id: string; name: string } | null>(null);
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <Input
          value={guestSearch}
          onChange={(e) => onGuestSearchChange(e.target.value)}
          placeholder="Search guest by name, phone, or ID proof..."
          className="max-w-sm"
        />
      </div>
      {guests.length === 0 ? (
        <EmptyState
          icon={Users}
          title="No guests recorded yet"
          description="Add a guest profile to create lodge reservations and track stay history."
          primaryAction={
            <Button variant="primary" size="lg" onClick={onAddGuest}>
              <UserPlus className="w-4 h-4" aria-hidden="true" />
              <span>Add first guest</span>
            </Button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {guests.map((g) => (
            <Card key={g.id} padding="md" className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold text-zinc-100">{g.name}</span>
                <div className="flex items-center gap-1.5">
                  <Badge variant="neutral">{g.totalStaysCount ?? 0} stays</Badge>
                  <Button variant="ghost" size="sm" onClick={() => onOpenGuestIds(g.id, g.name)}>
                    <FolderLock className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                    <span>IDs</span>
                  </Button>
                </div>
              </div>
              {g.phone && <div className="text-xs text-zinc-400">{g.phone}</div>}
              {(g.idProofMasked || g.idProofNumber) && (
                <div className="flex items-center justify-between gap-2 text-xs text-zinc-400">
                  <span className="font-mono">
                    {g.idProofType || 'ID'}: {g.idProofMasked || g.idProofNumber}
                  </span>
                  {canManageLodge && (
                    <Button variant="ghost" size="sm" onClick={() => setRevealTarget({ id: g.id, name: g.name })}>
                      <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Reveal</span>
                    </Button>
                  )}
                </div>
              )}
              {g.address && <div className="text-xs text-zinc-500">{g.address}</div>}
            </Card>
          ))}
        </div>
      )}
      <RevealIdModal
        open={Boolean(revealTarget)}
        onClose={() => setRevealTarget(null)}
        subjectName={revealTarget?.name ?? ''}
        onReveal={(reason) => revealLodgeGuestId(revealTarget!.id, reason)}
      />
    </div>
  );
}

export interface GuestIdVaultTarget {
  id: string;
  name: string;
}

export interface GuestIdVaultModalProps {
  target: GuestIdVaultTarget | null;
  onClose: () => void;
}

export function GuestIdVaultModal({ target, onClose }: GuestIdVaultModalProps) {
  return (
    <EntityDocumentsModal
      open={Boolean(target)}
      title={`Guest ID · ${target?.name ?? ''}`}
      entityType="lodge_guest_id"
      entityId={target?.id ?? ''}
      defaultCategory="form_c_id"
      onClose={onClose}
    />
  );
}
