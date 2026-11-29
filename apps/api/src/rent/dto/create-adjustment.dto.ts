import { IsIn, IsInt, IsNotEmpty, IsString, MaxLength } from 'class-validator';

export class CreateAdjustmentDto {
  @IsIn(['waiver', 'discount', 'late_fee', 'correction'])
  adjustmentType: 'waiver' | 'discount' | 'late_fee' | 'correction';

  @IsInt()
  amountPaise: number;

  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  reason: string;
}
