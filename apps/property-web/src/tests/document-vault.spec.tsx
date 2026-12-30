import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { ConfirmProvider, ToastProvider } from '@nexestate/ui';
import { validateVaultFile, VAULT_MAX_FILE_BYTES } from '@nexestate/api-client';
import {
  DocumentVaultPanel,
  EntityDocumentsModal,
  SupportSection,
  VAULT_CATEGORY_LABELS,
  VAULT_ENTITY_LABELS,
} from '@nexestate/pos-ui';

vi.mock('next/navigation', () => ({
  usePathname: () => '/help',
}));

describe('Slice 4A Document Vault & Support Screenshots (P2.4)', () => {
  it('exposes complete entity and category labels matching 040_document_vault.sql', () => {
    expect(Object.keys(VAULT_ENTITY_LABELS)).toEqual([
      'tenant_kyc',
      'lease',
      'lodge_guest_id',
      'dorm_resident_id',
      'expense_receipt',
      'vendor_bill',
      'support_ticket',
      'general',
    ]);
    expect(Object.keys(VAULT_CATEGORY_LABELS)).toEqual([
      'aadhaar_kyc',
      'pan_kyc',
      'signed_agreement',
      'passport_visa',
      'form_c_id',
      'bill_receipt',
      'screenshot',
      'other',
    ]);
  });

  it('renders DocumentVaultPanel and EntityDocumentsModal cleanly', () => {
    const panelHtml = renderToStaticMarkup(
      <ToastProvider>
        <ConfirmProvider>
          <DocumentVaultPanel allowEntityFilter />
        </ConfirmProvider>
      </ToastProvider>,
    );
    expect(panelHtml).toContain('Upload to Vault');
    expect(panelHtml).toContain('Filter documents by type');

    const modalHtml = renderToStaticMarkup(
      <ToastProvider>
        <ConfirmProvider>
          <EntityDocumentsModal
            open
            title="KYC Documents · Ramesh"
            entityType="tenant_kyc"
            entityId="ten-1"
            defaultCategory="aadhaar_kyc"
            onClose={vi.fn()}
          />
        </ConfirmProvider>
      </ToastProvider>,
    );
    expect(modalHtml).toContain('KYC Documents');
    expect(modalHtml).toContain('Government ID');
  });

  it('validates vault file selections against the server limits', () => {
    expect(
      validateVaultFile({ size: 1024, type: 'application/pdf' }),
    ).toBeNull();
    expect(
      validateVaultFile({ size: VAULT_MAX_FILE_BYTES, type: 'image/png' }),
    ).toBeNull();
    expect(
      validateVaultFile({
        size: VAULT_MAX_FILE_BYTES + 1,
        type: 'image/png',
      }),
    ).toContain('15 MB');
    expect(validateVaultFile({ size: 0, type: 'image/png' })).toContain(
      'empty',
    );
    expect(
      validateVaultFile({ size: 1024, type: 'text/html' }),
    ).toContain('not permitted');
    expect(validateVaultFile({ size: 1024, type: '' })).toContain(
      'not permitted',
    );
  });

  it('renders SupportSection with screenshot attachment input', () => {
    const html = renderToStaticMarkup(
      <ToastProvider>
        <SupportSection />
      </ToastProvider>,
    );
    expect(html).toContain('Attach screenshot');
    expect(html).toContain('Document Vault');
    expect(html).not.toContain('Attachments are not enabled yet');
  });
});
