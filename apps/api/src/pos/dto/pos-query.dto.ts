import {
  IsBoolean,
  IsInt,
  IsOptional,
  Matches,
  Max,
  Min,
} from 'class-validator';
import {
  ToOptionalBoolean,
  ToOptionalNumber,
  TrimOptionalString,
} from '../../common/dto/query.dto.js';

export class PosOtcItemsQueryDto {
  @IsOptional()
  @ToOptionalBoolean()
  @IsBoolean()
  includeInactive?: boolean;
}

export class PosDailySummaryQueryDto {
  @IsOptional()
  @TrimOptionalString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'date must be YYYY-MM-DD' })
  date?: string;
}

export class PosCustomersQueryDto {
  @IsOptional()
  @TrimOptionalString()
  search?: string;
}

export class PosOrdersQueryDto {
  @IsOptional()
  @ToOptionalNumber()
  @IsInt()
  @Min(1)
  @Max(500)
  limit?: number;
}
