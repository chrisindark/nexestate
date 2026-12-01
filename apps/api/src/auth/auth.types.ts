import type { AppModuleKey, MemberRole, MemberScope } from '../common/types.js';

export interface AuthenticatedUser {
  userId: string;
  organizationId: string;
  email: string | null;
  fullName: string | null;
  role: string | null;
  memberRole?: MemberRole;
  isPrimaryOwner?: boolean;
  enabledModules?: AppModuleKey[];
  scopes?: MemberScope[];
}
