import { describe, expect, it } from 'vitest';
import type { OrganizationInvitation } from '@nexestate/types';
import { buildResendInvitationPayload } from '../lib/invite-resend';

const invitation: OrganizationInvitation = {
  id: 'inv-1',
  organizationId: 'org-1',
  email: 'staff@example.com',
  invitedRole: 'partner',
  roleTemplate: 'custom',
  scopes: [
    { module: 'pos', scopeType: 'organization', accessLevel: 'operate' },
    { module: 'finance', scopeType: 'business', scopeId: 'biz-1', accessLevel: 'manage' },
  ],
  status: 'pending',
  expiresAt: '2026-12-10T00:00:00.000Z',
  invitedBy: 'owner-1',
  createdAt: '2026-12-03T00:00:00.000Z',
};

describe('buildResendInvitationPayload', () => {
  it('preserves the original role, template, email and scopes', () => {
    expect(buildResendInvitationPayload(invitation)).toEqual({
      email: 'staff@example.com',
      roleTemplate: 'custom',
      invitedRole: 'partner',
      scopes: [
        { module: 'pos', scopeType: 'organization', scopeId: null, accessLevel: 'operate' },
        { module: 'finance', scopeType: 'business', scopeId: 'biz-1', accessLevel: 'manage' },
      ],
    });
  });
});
