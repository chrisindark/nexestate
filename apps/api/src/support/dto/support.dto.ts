import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { TrimOptionalString } from '../../common/dto/query.dto.js';
import {
  SUPPORT_TICKET_STATUSES,
  type SupportTicketStatus,
} from '../support.constants.js';

function trimString({ value }: { value: unknown }): unknown {
  return typeof value === 'string' ? value.trim() : value;
}

export class CreateSupportTicketDto {
  @Transform(trimString)
  @IsString()
  @IsNotEmpty({ message: 'Subject is required.' })
  @MaxLength(200)
  subject!: string;

  @Transform(trimString)
  @IsString()
  @IsNotEmpty({ message: 'Please describe the issue or question.' })
  @MaxLength(4000)
  message!: string;

  @IsOptional()
  @TrimOptionalString()
  @IsString()
  @MaxLength(255)
  route?: string;

  @IsOptional()
  @IsBoolean()
  consentSupportAccess?: boolean;
}

export class UpdateSupportTicketStatusDto {
  @IsIn(SUPPORT_TICKET_STATUSES)
  status!: SupportTicketStatus;
}

export class ListSupportTicketsQueryDto {
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toLowerCase() || undefined : value,
  )
  @IsIn(SUPPORT_TICKET_STATUSES)
  status?: SupportTicketStatus;
}
