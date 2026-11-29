import { IsArray, IsBoolean, IsOptional, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';
import { PaymentAllocationItemDto } from './record-payment.dto.js';

export class AllocatePaymentDto {
  @IsOptional()
  @IsBoolean()
  autoAllocate?: boolean;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => PaymentAllocationItemDto)
  allocations?: PaymentAllocationItemDto[];
}
