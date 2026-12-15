import { PartialType } from '@nestjs/swagger';
import { CreateSpaceDto } from './create-space.dto.js';

export class UpdateSpaceDto extends PartialType(CreateSpaceDto) {}
