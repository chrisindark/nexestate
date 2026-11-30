import { Type } from 'class-transformer';
import { IsArray, IsInt, IsNotEmpty, IsString, Min, ValidateNested } from 'class-validator';

export class RecipeIngredientDto {
  @IsString()
  @IsNotEmpty()
  ingredientProductId!: string;

  @IsInt()
  @Min(1)
  quantityPerUnit!: number;
}

export class SetOtcRecipeDto {
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => RecipeIngredientDto)
  ingredients!: RecipeIngredientDto[];
}
