import { BadRequestException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { AuditService } from '../audit/audit.service.js';
import type { DatabaseService } from '../database/database.service.js';
import {
  UtilitiesService,
  calculateUtilityAmountPaise,
} from './utilities.service.js';

describe('calculateUtilityAmountPaise', () => {
  it('computes exact integer-paise amounts with half-up rounding', () => {
    // 12.345 kWh at ₹8.50 (850 paise) + ₹100 (10000 paise) fixed = 10493.25 -> 10493 + 10000 = 20493 paise
    expect(calculateUtilityAmountPaise(12_345, 850, 10_000)).toBe(20_493);
    // 0.500 kWh at 101 paise = 50.5 -> 51 paise
    expect(calculateUtilityAmountPaise(500, 101, 0)).toBe(51);
  });
});

describe('UtilitiesService', () => {
  it('rejects negative consumption readings', async () => {
    const client = {
      query: vi.fn().mockResolvedValueOnce({
        rows: [
          {
            id: 'mtr-1',
            last_reading_milli: 250_000,
            rate_per_unit_paise: 800,
            fixed_charge_paise: 0,
            is_active: true,
          },
        ],
      }),
    };
    const db = {
      tenantTransaction: vi.fn(
        async (_orgId: string, fn: (c: typeof client) => unknown) => fn(client),
      ),
    } as unknown as DatabaseService;
    const audit = { record: vi.fn() } as unknown as AuditService;
    const service = new UtilitiesService(db, audit);

    await expect(
      service.recordReading('org-1', {
        meterId: 'mtr-1',
        periodStart: '2026-11-01',
        periodEnd: '2026-11-30',
        currentReadingMilli: 249_000,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
