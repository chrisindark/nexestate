import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { describe, expect, it } from 'vitest';
import {
  AccountingQueryDto,
  AccountingPackExportQueryDto,
} from './accounting-query.dto.js';

describe('AccountingQueryDto validation', () => {
  it('accepts an optional businessId without triggering whitelist rejection', async () => {
    const dto = plainToInstance(AccountingQueryDto, {
      fromDate: '2026-12-01',
      toDate: '2026-12-31',
      businessId: 'biz-1',
    });
    const errors = await validate(dto, {
      whitelist: true,
      forbidNonWhitelisted: true,
    });
    expect(errors).toHaveLength(0);
    expect(dto.businessId).toBe('biz-1');
  });

  it('accepts omitted businessId and trims empty strings to undefined', async () => {
    const omitted = plainToInstance(AccountingQueryDto, {});
    expect(
      await validate(omitted, { whitelist: true, forbidNonWhitelisted: true }),
    ).toHaveLength(0);
    expect(omitted.businessId).toBeUndefined();

    const empty = plainToInstance(AccountingQueryDto, { businessId: '   ' });
    expect(
      await validate(empty, { whitelist: true, forbidNonWhitelisted: true }),
    ).toHaveLength(0);
    expect(empty.businessId).toBeUndefined();
  });

  it('validates pack export format alongside inherited fields', async () => {
    const dto = plainToInstance(AccountingPackExportQueryDto, {
      businessId: 'biz-1',
      format: 'xlsx',
    });
    expect(
      await validate(dto, { whitelist: true, forbidNonWhitelisted: true }),
    ).toHaveLength(0);
  });
});
