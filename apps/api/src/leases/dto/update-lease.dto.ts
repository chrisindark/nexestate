import { OmitType, PartialType } from '@nestjs/swagger';
import { IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import { CreateLeaseDto } from './create-lease.dto.js';

export class UpdateLeaseDto extends PartialType(
  OmitType(CreateLeaseDto, [
    'leaseNumber',
    'depositPaidPaise',
    'status',
  ] as const),
) {
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, {
    message: 'effectiveFrom must be YYYY-MM-DD',
  })
  effectiveFrom?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  changeReason?: string;
}
