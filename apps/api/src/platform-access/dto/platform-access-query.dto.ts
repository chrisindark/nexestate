import { IsIn, IsOptional } from 'class-validator';
import { TrimOptionalString } from '../../common/dto/query.dto.js';
import type { AccountApprovalStatus } from '../platform-access.constants.js';

export class ListPlatformAccountsQueryDto {
  @IsOptional()
  @TrimOptionalString()
  @IsIn(['pending', 'approved', 'revoked'])
  status?: AccountApprovalStatus;
}
