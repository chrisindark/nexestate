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
  hideCostProfit?: boolean;
  scopes?: MemberScope[];
  sessionId?: string;
  issuedAt?: string;
  expiresAt?: string;
  /** Present when this request is being viewed under an admin impersonation. */
  impersonation?: {
    id: string;
    actorUserId: string;
    subjectUserId: string;
    supportTicketId?: string | null;
  };
}
