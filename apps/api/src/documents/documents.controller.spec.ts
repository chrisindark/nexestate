import { UnauthorizedException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { DocumentsController } from './documents.controller.js';
import type { DocumentsService } from './documents.service.js';

const user: AuthenticatedUser = {
  userId: 'user-1',
  organizationId: 'org-1',
  email: 'owner@example.com',
  fullName: 'Owner',
  role: 'authenticated',
  memberRole: 'owner',
};

function setup() {
  const documents = {
    listDocuments: vi.fn(async () => []),
    createUploadIntent: vi.fn(async () => ({ uploadUrl: 'https://upload' })),
    confirmUpload: vi.fn(async () => ({ id: 'doc-1' })),
    getDownloadUrl: vi.fn(async () => ({ url: 'https://download' })),
    deleteDocument: vi.fn(async () => undefined),
    listSupportScreenshotsForAdmin: vi.fn(async () => []),
  };
  const controller = new DocumentsController(
    documents as unknown as DocumentsService,
  );
  return { controller, documents };
}

describe('DocumentsController', () => {
  it.each([
    [
      'listDocuments',
      (c: DocumentsController) => c.listDocuments(undefined, {} as never),
    ],
    [
      'createUploadIntent',
      (c: DocumentsController) => c.createUploadIntent(undefined, {} as never),
    ],
    [
      'confirmUpload',
      (c: DocumentsController) =>
        c.confirmUpload(undefined, { id: 'doc-1' }, {} as never),
    ],
    [
      'getDownloadUrl',
      (c: DocumentsController) => c.getDownloadUrl(undefined, { id: 'doc-1' }),
    ],
    [
      'deleteDocument',
      (c: DocumentsController) => c.deleteDocument(undefined, { id: 'doc-1' }),
    ],
  ])('requires authentication for %s', async (_name, call) => {
    const { controller } = setup();
    expect(() => call(controller)).toThrow(UnauthorizedException);
  });

  it('delegates document operations for authenticated users', async () => {
    const { controller, documents } = setup();

    await controller.listDocuments(user, { entityType: 'lease' } as never);
    await controller.createUploadIntent(user, {
      filename: 'a.pdf',
    } as never);
    await controller.confirmUpload(user, { id: 'doc-1' }, {
      uploadId: 'up-1',
    } as never);
    await controller.getDownloadUrl(user, { id: 'doc-1' });
    await controller.deleteDocument(user, { id: 'doc-1' });
    await controller.listSupportScreenshotsForAdmin({ id: 'ticket-1' });

    expect(documents.listDocuments).toHaveBeenCalledWith(user, {
      entityType: 'lease',
    });
    expect(documents.createUploadIntent).toHaveBeenCalledWith(user, {
      filename: 'a.pdf',
    });
    expect(documents.confirmUpload).toHaveBeenCalledWith(user, 'doc-1', {
      uploadId: 'up-1',
    });
    expect(documents.getDownloadUrl).toHaveBeenCalledWith(user, 'doc-1');
    expect(documents.deleteDocument).toHaveBeenCalledWith(user, 'doc-1');
    expect(documents.listSupportScreenshotsForAdmin).toHaveBeenCalledWith(
      'ticket-1',
    );
  });
});
