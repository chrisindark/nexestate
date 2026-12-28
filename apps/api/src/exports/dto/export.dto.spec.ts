import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { describe, expect, it } from 'vitest';
import { GetExportQueryDto } from './export.dto.js';

describe('GetExportQueryDto validation', () => {
  it('accepts an omitted download param under whitelist validation', async () => {
    const dto = plainToInstance(GetExportQueryDto, {});
    expect(
      await validate(dto, { whitelist: true, forbidNonWhitelisted: true }),
    ).toHaveLength(0);
    expect(dto.download).toBeUndefined();
  });

  it('coerces download=true and download=false strings', async () => {
    for (const [input, expected] of [
      ['true', true],
      ['false', false],
    ] as const) {
      const dto = plainToInstance(GetExportQueryDto, { download: input });
      expect(
        await validate(dto, { whitelist: true, forbidNonWhitelisted: true }),
      ).toHaveLength(0);
      expect(dto.download).toBe(expected);
    }
  });
});
