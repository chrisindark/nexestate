import { ForbiddenException, StreamableFile } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { AccountingController } from './accounting.controller.js';
import type { AccountingService } from './accounting.service.js';

const owner: AuthenticatedUser = {
  userId: 'user-1',
  organizationId: 'org-1',
  email: 'owner@example.com',
  fullName: 'Owner',
  role: 'authenticated',
  memberRole: 'owner',
};

const manager: AuthenticatedUser = {
  ...owner,
  userId: 'user-2',
  memberRole: 'manager',
  scopes: [],
};

function setup() {
  const service = {
    getTaxSummary: vi.fn(async () => ({ summary: true })),
    buildGstr1Summary: vi.fn(async () => ({ gstin: 'GSTIN1' })),
    exportAccountantPack: vi.fn(async () => ({
      filename: 'pack.zip',
      contentType: 'application/zip',
      buffer: Buffer.from('zip'),
    })),
    streamAccountingExport: vi.fn(() => ({
      filename: 'export.csv',
      contentType: 'text/csv',
      stream: Buffer.from('a,b').toString(),
    })),
  };
  const controller = new AccountingController(
    service as unknown as AccountingService,
  );
  return { controller, service };
}

describe('AccountingController', () => {
  it('allows owners to read tax summaries and GSTR-1 exports', async () => {
    const { controller, service } = setup();

    await expect(
      controller.getTaxSummary('org-1', owner, {
        businessId: 'biz-1',
      } as never),
    ).resolves.toEqual({ summary: true });
    await expect(
      controller.exportGstr1Json('org-1', owner, {
        businessId: 'biz-1',
      } as never),
    ).resolves.toEqual({ gstin: 'GSTIN1' });
    expect(service.getTaxSummary).toHaveBeenCalledWith('org-1', {
      businessId: 'biz-1',
    });
  });

  it('allows members with pos manage access for a business', async () => {
    const { controller, service } = setup();
    const posManager: AuthenticatedUser = {
      ...manager,
      scopes: [
        {
          id: 'msc-1',
          module: 'pos',
          scopeType: 'business',
          scopeId: 'biz-1',
          accessLevel: 'manage',
        },
      ],
    };

    await controller.getTaxSummary('org-1', posManager, {
      businessId: 'biz-1',
    } as never);

    expect(service.getTaxSummary).toHaveBeenCalled();
  });

  it('allows members with finance read access', async () => {
    const { controller } = setup();
    const financeReader: AuthenticatedUser = {
      ...manager,
      scopes: [
        {
          id: 'msc-2',
          module: 'finance',
          scopeType: 'organization',
          accessLevel: 'read',
        },
      ],
    };

    await expect(
      controller.getTaxSummary('org-1', financeReader, {} as never),
    ).resolves.toEqual({ summary: true });
  });

  it('forbids members with neither finance nor matching pos scope', async () => {
    const { controller, service } = setup();

    expect(() =>
      controller.getTaxSummary('org-1', manager, {
        businessId: 'biz-1',
      } as never),
    ).toThrow(ForbiddenException);
    expect(() =>
      controller.exportGstr1Json('org-1', manager, {} as never),
    ).toThrow(ForbiddenException);
    expect(service.getTaxSummary).not.toHaveBeenCalled();
  });

  it('returns streamable downloads for accountant packs and streams', async () => {
    const { controller } = setup();

    const pack = await controller.exportAccountantPack('org-1', owner, {
      businessId: 'biz-1',
    } as never);
    expect(pack).toBeInstanceOf(StreamableFile);

    const stream = controller.streamAccountingExport('org-1', owner, {
      businessId: 'biz-1',
    } as never);
    expect(stream).toBeInstanceOf(StreamableFile);
  });
});
