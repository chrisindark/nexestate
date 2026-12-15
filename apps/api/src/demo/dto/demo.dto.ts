import { IsIn, IsOptional } from 'class-validator';
import { DEMO_MODES, type DemoMode } from '../demo.types.js';

export class SeedDemoDto {
  @IsOptional()
  @IsIn(DEMO_MODES)
  mode?: DemoMode;
}
