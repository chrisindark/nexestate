'use client';

import React from 'react';
import type { DocumentCategory, DocumentEntityType } from '@nexestate/types';
import { Button, Modal } from '@nexestate/ui';
import { DocumentVaultPanel } from './DocumentVaultPanel';

export interface EntityDocumentsModalProps {
  open: boolean;
  title: string;
  description?: string;
  entityType: DocumentEntityType;
  entityId: string;
  defaultCategory?: DocumentCategory;
  onClose: () => void;
  onStorageChanged?: () => void;
}

export function EntityDocumentsModal({
  open,
  title,
  description,
  entityType,
  entityId,
  defaultCategory = 'other',
  onClose,
  onStorageChanged,
}: EntityDocumentsModalProps) {
  if (!open) return null;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      description={
        description ??
        'Encrypted at rest in your private Supabase org-vault bucket.'
      }
      size="lg"
      footer={
        <div className="flex justify-end w-full">
          <Button type="button" variant="secondary" size="sm" onClick={onClose}>
            Close
          </Button>
        </div>
      }
    >
      <DocumentVaultPanel
        key={`${entityType}:${entityId}`}
        entityType={entityType}
        entityId={entityId}
        defaultCategory={defaultCategory}
        onStorageChanged={onStorageChanged}
      />
    </Modal>
  );
}
