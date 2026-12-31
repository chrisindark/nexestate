import { ConflictException, NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { AuditService } from '../audit/audit.service.js';
import type { PiiCryptoService } from '../common/crypto/pii-crypto.service.js';
import type { DatabaseService } from '../database/database.service.js';
import type { FunnelService } from '../funnel/funnel.service.js';
import { TenantsService } from './tenants.service.js';

function tenantRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'ten-1',
    organizationId: 'org-1',
    tenantType: 'individual',
    name: 'Asha',
    contactPerson: null,
    phone: '9999999999',
    alternatePhone: null,
    email: 'asha@example.com',
    idProofType: 'aadhaar',
    idProofMasked: 'XXXX-XXXX-1234',
    idProofLast4: '1234',
    idProofNumber: null,
    hasEncryptedId: true,
    permanentAddress: null,
    emergencyContactName: null,
    emergencyContactPhone: null,
    notes: null,
    taxId: null,
    taxStateName: null,
    status: 'active',
    activeLeaseCount: 1,
    outstandingPaise: 0,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-02T00:00:00.000Z',
    ...overrides,
  };
}

interface State {
  listRows: Record<string, unknown>[];
  byIdRows: Record<string, unknown>[];
  revealRows: Record<string, unknown>[];
  paginatedRows: Record<string, unknown>[];
  total: number;
  propertyRows: Record<string, unknown>[];
}

function makeState(): State {
  return {
    listRows: [],
    byIdRows: [tenantRow()],
    revealRows: [],
    paginatedRows: [],
    total: 0,
    propertyRows: [],
  };
}

function setup(
  options: {
    state?: State;
    piiCrypto?: Record<string, unknown>;
    audit?: boolean;
    withCache?: boolean;
  } = {},
) {
  const state = options.state ?? makeState();
  const tenantQuery = vi.fn(
    async (_orgId: string, sql: string, _params: unknown[] = []) => {
      if (sql.includes('SELECT DISTINCT b.property_id')) {
        return { rows: state.propertyRows };
      }
      if (sql.includes('SELECT id_proof_type, id_proof_encrypted')) {
        return { rows: state.revealRows };
      }
      if (sql.includes('UPDATE tenants')) {
        return { rows: [], rowCount: 1 };
      }
      if (sql.includes('INSERT INTO tenants')) {
        return { rows: [], rowCount: 1 };
      }
      if (sql.includes('COUNT(*)::int AS total')) {
        return { rows: [{ total: state.total }] };
      }
      if (sql.includes('LIMIT $')) {
        return { rows: state.paginatedRows };
      }
      if (sql.includes('GROUP BY t.id;')) {
        return { rows: state.byIdRows };
      }
      if (sql.includes('GROUP BY t.id')) {
        return { rows: state.listRows };
      }
      return { rows: [] };
    },
  );
  const db = { tenantQuery };
  const funnel = { recordMilestone: vi.fn(async () => undefined) };
  const cache = options.withCache
    ? {
        remember: vi.fn(
          async (
            _key: unknown,
            loader: () => Promise<unknown>,
          ): Promise<unknown> => loader(),
        ),
      }
    : undefined;
  const piiCrypto = options.piiCrypto as unknown as
    PiiCryptoService | undefined;
  const audit = options.audit
    ? { record: vi.fn(async () => undefined) }
    : undefined;
  const service = new TenantsService(
    db as unknown as DatabaseService,
    funnel as unknown as FunnelService,
    cache as never,
    piiCrypto,
    audit as unknown as AuditService | undefined,
  );
  return {
    service,
    tenantQuery,
    funnel,
    cache,
    audit: options.audit
      ? (audit as { record: ReturnType<typeof vi.fn> })
      : undefined,
    state,
  };
}

describe('TenantsService filtering and mapping', () => {
  it('builds filters for status, tenant type, search terms, and property scope', async () => {
    const piiCrypto = {
      hashForLookup: vi.fn((v: string) => `hash:${v}`),
    };
    const { service, tenantQuery } = setup({ piiCrypto });

    await service.getAllTenants('org-1', {
      status: 'active',
      tenantType: 'company',
      search: '  123456  ',
      allowedPropertyIds: ['prop-1'],
    });
    const first = tenantQuery.mock.calls.at(-1);
    expect(String(first?.[1])).toContain('t.status = $2');
    expect(String(first?.[1])).toContain('t.tenant_type = $3');
    expect(String(first?.[1])).toContain('t.id_proof_hash = $5');
    expect(String(first?.[1])).toContain('bl.property_id = ANY($6::text[])');
    expect(first?.[2]).toEqual([
      'org-1',
      'active',
      'company',
      '%123456%',
      'hash:123456',
      ['prop-1'],
    ]);

    await service.getAllTenants('org-1', { status: 'all', search: '1234' });
    const last4 = tenantQuery.mock.calls.at(-1);
    expect(String(last4?.[1])).not.toContain('t.status =');
    expect(String(last4?.[1])).toContain('t.id_proof_last4 = $3');
    expect(last4?.[2]).toEqual(['org-1', '%1234%', '1234']);

    await service.getAllTenants('org-1', { status: 'all', search: 'abc' });
    expect(String(tenantQuery.mock.calls.at(-1)?.[1])).not.toContain(
      'id_proof_hash',
    );
  });

  it('maps legacy plaintext IDs and fallback fields', async () => {
    const state = makeState();
    state.listRows = [
      tenantRow({
        idProofMasked: null,
        idProofLast4: null,
        idProofNumber: '1234 5678 9012',
        idProofType: 'aadhaar',
        hasEncryptedId: false,
        contactPerson: undefined,
        alternatePhone: undefined,
      }),
      tenantRow({
        idProofMasked: null,
        idProofLast4: null,
        idProofNumber: null,
        idProofType: null,
        hasEncryptedId: false,
        activeLeaseCount: undefined,
        outstandingPaise: undefined,
      }),
    ];
    const { service } = setup({ state });

    const rows = await service.getAllTenants('org-1');
    expect(rows[0]).toMatchObject({
      idProofMasked: expect.stringContaining('9012'),
      idProofLast4: '9012',
      hasIdProof: true,
      contactPerson: null,
    });
    expect(rows[1]).toMatchObject({
      idProofNumber: null,
      idProofMasked: null,
      idProofLast4: null,
      hasIdProof: false,
      activeLeaseCount: 0,
      outstandingPaise: 0,
    });
  });

  it('returns property ids for a tenant and paginated results', async () => {
    const state = makeState();
    state.propertyRows = [{ property_id: 'prop-1' }];
    state.total = 1;
    state.paginatedRows = [tenantRow()];
    const { service } = setup({ state });

    await expect(
      service.getPropertyIdsForTenant('org-1', 'ten-1'),
    ).resolves.toEqual(['prop-1']);

    const page = await service.getTenantsPaginated('org-1', {
      page: 1,
      limit: 20,
    });
    expect(page).toMatchObject({ total: 1, page: 1, limit: 20 });
    expect(page.items).toHaveLength(1);
  });

  it('returns tenant by id and throws when missing', async () => {
    const state = makeState();
    const { service } = setup({ state });
    await expect(
      service.getTenantById('org-1', 'ten-1'),
    ).resolves.toMatchObject({ id: 'ten-1' });

    state.byIdRows = [];
    await expect(service.getTenantById('org-1', 'missing')).rejects.toThrow(
      NotFoundException,
    );
  });

  it('uses the cache for cached reads when provided', async () => {
    const { service, cache } = setup({ withCache: true });
    await service.getAllTenants('org-1');
    await service.getTenantById('org-1', 'ten-1');
    await service.getTenantsPaginated('org-1', { page: 1, limit: 10 });
    expect(cache?.remember).toHaveBeenCalledTimes(3);
  });
});

describe('TenantsService mutations', () => {
  it('creates tenants with encrypted ID proof and trims fields', async () => {
    const piiCrypto = {
      encryptId: vi.fn(() => ({
        encrypted: 'cipher',
        masked: 'XXXX-1234',
        hash: 'hash',
        last4: '1234',
        keyVersion: 2,
      })),
    };
    const { service, tenantQuery, funnel } = setup({ piiCrypto });

    await service.createTenant('org-1', {
      tenantType: 'individual',
      name: ' Asha ',
      contactPerson: '  ',
      phone: ' 999 ',
      alternatePhone: ' ',
      email: ' a@b.c ',
      idProofType: ' aadhaar ',
      idProofNumber: ' 123412341234 ',
      permanentAddress: ' addr ',
      emergencyContactName: ' Ram ',
      emergencyContactPhone: ' 111 ',
      notes: ' note ',
      taxId: ' abc123 ',
      taxStateName: ' Karnataka ',
    } as never);

    const insert = tenantQuery.mock.calls.find((c) =>
      String(c[1]).includes('INSERT INTO tenants'),
    );
    expect(insert?.[2]).toEqual(
      expect.arrayContaining([
        'org-1',
        'individual',
        'Asha',
        null,
        '999',
        null,
        'a@b.c',
        'aadhaar',
        null,
        'cipher',
        'XXXX-1234',
        'hash',
        '1234',
        2,
        'addr',
        'Ram',
        '111',
        'note',
        'ABC123',
        'Karnataka',
        'active',
      ]),
    );
    expect(funnel.recordMilestone).toHaveBeenCalledWith(
      'org-1',
      'first_tenant_or_lease_created',
      expect.any(Object),
    );

    // Without PII crypto, ID is masked and stored in plaintext column.
    const plain = setup();
    await plain.service.createTenant('org-1', {
      tenantType: 'company',
      name: 'Acme',
      status: 'inactive',
      idProofType: 'pan',
      idProofNumber: 'ABCDE1234F',
    } as never);
    const plainInsert = plain.tenantQuery.mock.calls.find((c) =>
      String(c[1]).includes('INSERT INTO tenants'),
    );
    expect(plainInsert?.[2]).toEqual(
      expect.arrayContaining([
        'ABCDE1234F',
        null,
        expect.any(String),
        null,
        expect.any(String),
        1,
        'inactive',
      ]),
    );

    // No ID proof at all.
    const noId = setup();
    await noId.service.createTenant('org-1', {
      tenantType: 'individual',
      name: 'No Id',
    } as never);
    const noIdInsert = noId.tenantQuery.mock.calls.find((c) =>
      String(c[1]).includes('INSERT INTO tenants'),
    );
    expect(noIdInsert?.[2]?.slice(8, 15)).toEqual([
      null,
      null,
      null,
      null,
      null,
      null,
      1,
    ]);
  });

  it('reveals ID proof using encrypted, legacy, and masked fallbacks', async () => {
    const piiCrypto = { decryptId: vi.fn(() => '123412341234') };
    const state = makeState();
    state.revealRows = [
      {
        id_proof_type: 'aadhaar',
        id_proof_encrypted: 'cipher',
        id_proof_masked: null,
        id_proof_last4: '1234',
        id_proof_number: null,
      },
    ];
    const { service, audit } = setup({
      state,
      piiCrypto,
      audit: true,
    });

    const revealed = await service.revealTenantId('org-1', 'ten-1', ' audit ', {
      userId: 'u-1',
      organizationId: 'org-1',
      email: null,
      fullName: null,
      role: 'staff',
      memberRole: 'owner',
    });
    expect(revealed.idProofNumber).toBe('123412341234');
    expect(revealed.idProofMasked).toContain('1234');
    expect(audit?.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'pii.id_revealed',
        metadata: expect.objectContaining({ reason: 'audit', last4: '1234' }),
      }),
    );

    state.revealRows = [
      {
        id_proof_type: 'pan',
        id_proof_encrypted: null,
        id_proof_masked: 'MASKED',
        id_proof_last4: '1234',
        id_proof_number: 'ABCDE1234F',
      },
    ];
    const legacy = setup({ state });
    await expect(
      legacy.service.revealTenantId('org-1', 'ten-1', 'reason'),
    ).resolves.toMatchObject({
      idProofNumber: 'ABCDE1234F',
      idProofMasked: 'MASKED',
    });

    state.revealRows = [
      {
        id_proof_type: null,
        id_proof_encrypted: 'cipher',
        id_proof_masked: null,
        id_proof_last4: null,
        id_proof_number: null,
      },
    ];
    const noCrypto = setup({ state });
    await expect(
      noCrypto.service.revealTenantId('org-1', 'ten-1', 'reason'),
    ).resolves.toMatchObject({
      idProofNumber: null,
      idProofMasked: null,
    });

    state.revealRows = [];
    await expect(
      noCrypto.service.revealTenantId('org-1', 'missing', 'reason'),
    ).rejects.toThrow(NotFoundException);
  });

  it('updates every tenant field and ID proof mode', async () => {
    const piiCrypto = {
      encryptId: vi.fn(() => ({
        encrypted: 'cipher',
        masked: 'MASKED',
        hash: 'hash',
        last4: '1234',
        keyVersion: 1,
      })),
    };
    const { service, tenantQuery } = setup({ piiCrypto });
    await service.updateTenant('org-1', 'ten-1', {
      tenantType: 'company',
      name: ' Updated ',
      contactPerson: ' Ram ',
      phone: ' 999 ',
      alternatePhone: ' ',
      email: ' a@b.c ',
      idProofType: ' aadhaar ',
      idProofNumber: ' 123412341234 ',
      permanentAddress: ' addr ',
      emergencyContactName: ' Ram ',
      emergencyContactPhone: ' 111 ',
      notes: ' note ',
      taxId: ' abc ',
      taxStateName: ' Karnataka ',
      status: 'active',
    } as never);
    const update = tenantQuery.mock.calls.find((c) =>
      String(c[1]).includes('UPDATE tenants'),
    );
    expect(String(update?.[1])).toContain('id_proof_encrypted');
    expect(update?.[2]).toEqual(
      expect.arrayContaining([
        'company',
        'Updated',
        'Ram',
        '999',
        null,
        'a@b.c',
        'aadhaar',
        null,
        'cipher',
        'MASKED',
        'hash',
        '1234',
        1,
        'addr',
        '111',
        'note',
        'ABC',
        'Karnataka',
        'active',
        'org-1',
        'ten-1',
      ]),
    );

    // no pii crypto branch
    const plain = setup();
    await plain.service.updateTenant('org-1', 'ten-1', {
      idProofNumber: '123412341234',
    } as never);
    const plainUpdate = plain.tenantQuery.mock.calls.find((c) =>
      String(c[1]).includes('UPDATE tenants'),
    );
    expect(String(plainUpdate?.[1])).toContain('id_proof_number');
    expect(plainUpdate?.[2]).toEqual(
      expect.arrayContaining(['123412341234', expect.any(String), '1234']),
    );

    // clearing ID
    await plain.service.updateTenant('org-1', 'ten-1', {
      idProofNumber: '  ',
    } as never);
    const clearUpdate = plain.tenantQuery.mock.calls
      .filter((c) => String(c[1]).includes('UPDATE tenants'))
      .at(-1);
    expect(String(clearUpdate?.[1])).toContain('id_proof_hash = $4');

    // empty patch returns existing unchanged
    const updatesBefore = plain.tenantQuery.mock.calls.filter((c) =>
      String(c[1]).includes('UPDATE tenants'),
    ).length;
    await expect(
      plain.service.updateTenant('org-1', 'ten-1', {} as never),
    ).resolves.toMatchObject({ id: 'ten-1' });
    expect(
      plain.tenantQuery.mock.calls.filter((c) =>
        String(c[1]).includes('UPDATE tenants'),
      ).length,
    ).toBe(updatesBefore);
  });

  it('rejects deactivating or deleting tenants with active leases', async () => {
    const { service } = setup();
    await expect(
      service.updateTenant('org-1', 'ten-1', {
        status: 'inactive',
      } as never),
    ).rejects.toThrow(ConflictException);
    await expect(service.deleteTenant('org-1', 'ten-1')).rejects.toThrow(
      ConflictException,
    );

    const state = makeState();
    state.byIdRows = [tenantRow({ activeLeaseCount: 0 })];
    const free = setup({ state });
    await free.service.deleteTenant('org-1', 'ten-1');
    expect(
      free.tenantQuery.mock.calls.some((c) =>
        String(c[1]).includes("SET status = 'inactive'"),
      ),
    ).toBe(true);
  });
});
