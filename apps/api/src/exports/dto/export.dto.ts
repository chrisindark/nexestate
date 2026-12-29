import { IsBoolean, IsIn, IsOptional } from 'class-validator';
import { ToOptionalBoolean } from '../../common/dto/query.dto.js';

export class RequestExportDto {
  /** Force a fresh export even if a succeeded snapshot exists today. */
  @IsOptional()
  @IsBoolean()
  force?: boolean;

  /**
   * Default `async`: returns 202 immediately with `pending` status and
   * executes in the background / via `/process` / `export-jobs` cron.
   */
  @IsOptional()
  @IsIn(['async', 'sync'])
  mode?: 'async' | 'sync';
}

export class GetExportQueryDto {
  @IsOptional()
  @ToOptionalBoolean()
  @IsBoolean()
  download?: boolean;
}
