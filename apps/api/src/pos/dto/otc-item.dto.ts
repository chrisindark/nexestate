import { PartialType } from '@nestjs/swagger';
import {
  IsBoolean,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export class CreateOtcItemDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  name!: string;

  @IsString()
  @IsOptional()
  @MaxLength(128)
  category?: string;

  @IsInt()
  @Min(0)
  defaultPricePaise!: number;

  @IsInt()
  @Min(0)
  @Max(10000)
  @IsOptional()
  gstRateBps?: number;

  @IsBoolean()
  @IsOptional()
  taxInclusive?: boolean;

  @IsInt()
  @IsOptional()
  sortOrder?: number;
}

export class UpdateOtcItemDto extends PartialType(CreateOtcItemDto) {
  @IsBoolean()
  @IsOptional()
  isActive?: boolean;
}
