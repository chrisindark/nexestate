import { Transform } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import {
  ToOptionalNumber,
  TrimOptionalString,
} from '../../common/dto/query.dto.js';
import {
  DOCUMENT_CATEGORIES,
  DOCUMENT_ENTITY_TYPES,
  type DocumentCategory,
  type DocumentEntityType,
} from '../../common/types.js';

export const VAULT_MAX_FILE_BYTES = 15 * 1024 * 1024;

export const VAULT_ALLOWED_MIME_TYPES = [
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/heic',
  'text/csv',
  'text/plain',
] as const;

const ID_RE = /^[A-Za-z0-9_-]+$/;
const SHA256_RE = /^[a-fA-F0-9]{64}$/;

function trimString({ value }: { value: unknown }): unknown {
  return typeof value === 'string' ? value.trim() : value;
}

export class CreateUploadIntentDto {
  @IsIn(DOCUMENT_ENTITY_TYPES)
  entityType!: DocumentEntityType;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(64)
  @Matches(ID_RE, { message: 'entityId contains invalid characters' })
  entityId?: string;

  @IsIn(DOCUMENT_CATEGORIES)
  category!: DocumentCategory;

  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  title!: string;

  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  fileName!: string;

  @Transform(trimString)
  @IsString()
  @IsIn(VAULT_ALLOWED_MIME_TYPES, {
    message:
      'Only PDF, PNG, JPEG, WebP, HEIC, CSV, and plain-text files are permitted in the vault.',
  })
  mimeType!: string;

  @IsInt()
  @Min(1)
  @Max(VAULT_MAX_FILE_BYTES)
  byteSize!: number;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(500)
  notes?: string;
}

export class ConfirmDocumentUploadDto {
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @Matches(SHA256_RE, { message: 'sha256 must be a 64-character hex digest' })
  sha256?: string;
}

export class ListDocumentsQueryDto {
  @IsOptional()
  @IsIn(DOCUMENT_ENTITY_TYPES)
  entityType?: DocumentEntityType;

  @IsOptional()
  @TrimOptionalString()
  @IsString()
  @MaxLength(64)
  @Matches(ID_RE, { message: 'entityId contains invalid characters' })
  entityId?: string;

  @IsOptional()
  @IsIn(DOCUMENT_CATEGORIES)
  category?: DocumentCategory;

  @IsOptional()
  @ToOptionalNumber()
  @IsInt()
  @Min(1)
  @Max(200)
  limit?: number;
}
