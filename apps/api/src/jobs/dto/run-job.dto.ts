import { IsObject, IsOptional, IsString, MaxLength } from 'class-validator';
import { TrimOptionalString } from '../../common/dto/query.dto.js';

export class RunJobDto {
  @IsOptional()
  @TrimOptionalString()
  @IsString()
  @MaxLength(100)
  jobName?: string;

  @IsOptional()
  @TrimOptionalString()
  @IsString()
  @MaxLength(255)
  idempotencyKey?: string;

  @IsOptional()
  @IsObject()
  payload?: Record<string, unknown>;
}
