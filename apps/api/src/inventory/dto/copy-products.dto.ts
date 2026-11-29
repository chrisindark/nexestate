import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
} from 'class-validator';

export class CopyProductsDto {
  @IsString()
  @IsNotEmpty()
  targetBusinessId!: string;

  @IsArray()
  @ArrayMinSize(1)
  @IsString({ each: true })
  productIds!: string[];

  @IsIn(['skip', 'update'])
  @IsOptional()
  onConflict?: 'skip' | 'update';

  @IsBoolean()
  @IsOptional()
  copyStock?: boolean;
}
