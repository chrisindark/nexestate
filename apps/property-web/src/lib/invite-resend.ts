import type { OrganizationInvitation } from '@nexestate/types';

/** Reuse the original invite's role and scopes when sending a fresh link. */
export function buildResendInvitationPayload(invitation: OrganizationInvitation) {
  return {
    email: invitation.email,
    roleTemplate: invitation.roleTemplate,
    invitedRole: invitation.invitedRole,
    scopes: invitation.scopes.map((scope) => ({
      module: scope.module,
      scopeType: scope.scopeType,
      scopeId: scope.scopeType === 'organization' ? null : scope.scopeId ?? null,
      accessLevel: scope.accessLevel,
    })),
  };
}
