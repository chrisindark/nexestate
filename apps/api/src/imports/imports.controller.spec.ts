import { UnauthorizedException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { ImportsController } from './imports.controller.js';
import type { ImportsService } from './imports.service.js';

const user: AuthenticatedUser = {
  userId: 'user-1',
  organizationId: 'org-1',
  email: 'owner@example.com',
  fullName: 'Owner',
  role: 'authenticated',
  memberRole: 'owner',
};

function setup() {
  const service = {
    listTemplates: vi.fn(() => [{ entityType: 'properties' }]),
    downloadTemplate: vi.fn(() => ({
      filename: 'properties.csv',
      contentType: 'text/csv',
      data: Buffer.from('csv'),
    })),
    executeImport: vi.fn(async () => ({ imported: 2 })),
  };
  const controller = new ImportsController(
    service as unknown as ImportsService,
  );
  return { controller, service };
}

describe('ImportsController', () => {
  it('requires authentication on all routes', () => {
    const { controller } = setup();
    const reply = { header: vi.fn() };
    expect(() => controller.listTemplates(undefined)).toThrow(
      UnauthorizedException,
    );
    expect(() =>
      controller.downloadTemplate(
        undefined,
        { entityType: 'properties' } as never,
        {} as never,
        reply,
      ),
    ).toThrow(UnauthorizedException);
    expect(() =>
      controller.executeImport('org-1', undefined, {} as never),
    ).toThrow(UnauthorizedException);
  });

  it('lists templates and downloads csv or explicit formats', () => {
    const { controller, service } = setup();
    const reply = { header: vi.fn() };

    expect(controller.listTemplates(user)).toEqual([
      { entityType: 'properties' },
    ]);

    controller.downloadTemplate(
      user,
      { entityType: 'properties' } as never,
      {} as never,
      reply,
    );
    expect(service.downloadTemplate).toHaveBeenLastCalledWith(
      user,
      'properties',
      'csv',
    );
    expect(reply.header).toHaveBeenCalledWith('Content-Type', 'text/csv');
    expect(reply.header).toHaveBeenCalledWith(
      'Content-Disposition',
      'attachment; filename="properties.csv"',
    );

    controller.downloadTemplate(
      user,
      { entityType: 'tenants' } as never,
      { format: 'xlsx' } as never,
      reply,
    );
    expect(service.downloadTemplate).toHaveBeenLastCalledWith(
      user,
      'tenants',
      'xlsx',
    );
  });

  it('delegates bulk import execution', async () => {
    const { controller, service } = setup();
    await expect(
      controller.executeImport('org-1', user, {
        entityType: 'properties',
      } as never),
    ).resolves.toEqual({ imported: 2 });
    expect(service.executeImport).toHaveBeenCalledWith('org-1', user, {
      entityType: 'properties',
    });
  });
});
