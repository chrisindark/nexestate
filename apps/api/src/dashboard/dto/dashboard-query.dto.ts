import { Transform } from 'class-transformer';
import { IsArray, IsIn, IsOptional } from 'class-validator';
import {
  DASHBOARD_SECTIONS,
  type DashboardSection,
} from '../../common/types.js';

export class DashboardOverviewQueryDto {
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => {
    if (value === undefined || value === null) return undefined;
    if (Array.isArray(value)) {
      const items = value
        .flatMap((v) => String(v).split(','))
        .map((s) => s.trim())
        .filter(Boolean);
      return items.length > 0 ? [...new Set(items)] : undefined;
    }
    if (typeof value === 'string') {
      const items = value
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      return items.length > 0 ? [...new Set(items)] : undefined;
    }
    return value;
  })
  @IsArray()
  @IsIn(DASHBOARD_SECTIONS, {
    each: true,
    message: `sections must only contain: ${DASHBOARD_SECTIONS.join(', ')}`,
  })
  sections?: DashboardSection[];
}
