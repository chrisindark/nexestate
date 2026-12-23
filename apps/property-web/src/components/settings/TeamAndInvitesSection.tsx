'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  MessageCircle,
  Pencil,
  Plus,
  RefreshCw,
  Shield,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import { useAuth } from '@/context/auth-context';
import {
  createInvitation,
  fetchBusinesses,
  fetchInvitations,
  fetchMembers,
  fetchProperties,
  removeMember,
  revokeInvitation,
  updateMember,
} from '@/lib/api';
import {
  canInviteTeamMembers,
  INVITE_TEMPLATE_META,
  isOwnerProfile,
  MODULE_CATALOG,
  ROLE_LABELS,
} from '@/lib/workspace-access';
import type {
  AccessLevel,
  AppModuleKey,
  Business,
  CreateInvitationResponse,
  InviteRoleTemplate,
  MemberRole,
  OrganizationInvitation,
  OrganizationMember,
  Property,
  ScopeType,
} from '@/types';
import { buildResendInvitationPayload } from '@/lib/invite-resend';
import {
  Badge,
  Button,
  Card,
  Checkbox,
  Field,
  IconButton,
  Input,
  Modal,
  Select,
  useConfirm,
  useToast,
} from '@/components/ui';

interface EditableScopeRow {
  module: AppModuleKey;
  scopeType: ScopeType;
  scopeId: string;
  accessLevel: AccessLevel;
}

export function TeamAndInvitesSection() {
  const toast = useToast();
  const confirm = useConfirm();
  const { profile } = useAuth();

  const isOwner = isOwnerProfile(profile);
  const canInvite = canInviteTeamMembers(profile);

  const [members, setMembers] = useState<OrganizationMember[]>([]);
  const [invitations, setInvitations] = useState<OrganizationInvitation[]>([]);
  const [businesses, setBusinesses] = useState<Business[]>([]);
  const [properties, setProperties] = useState<Property[]>([]);
  const [loading, setLoading] = useState(true);

  // Invite modal state
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteTemplate, setInviteTemplate] = useState<InviteRoleTemplate>('pos_cashier');
  const [inviteRoleOverride, setInviteRoleOverride] = useState<MemberRole>('staff');
  const [inviteBizIds, setInviteBizIds] = useState<string[]>([]);
  const [invitePropIds, setInvitePropIds] = useState<string[]>([]);
  const [customScopes, setCustomScopes] = useState<EditableScopeRow[]>([
    { module: 'pos', scopeType: 'organization', scopeId: '', accessLevel: 'operate' },
  ]);
  const [sendEmail, setSendEmail] = useState(true);
  const [inviting, setInviting] = useState(false);
  const [latestInviteResult, setLatestInviteResult] = useState<CreateInvitationResponse | null>(
    null,
  );
  const [copiedLink, setCopiedLink] = useState(false);
  const [resendingInviteId, setResendingInviteId] = useState<string | null>(null);

  // Edit member modal state
  const [editingMember, setEditingMember] = useState<OrganizationMember | null>(null);
  const [editRole, setEditRole] = useState<MemberRole>('staff');
  const [editHideCostProfit, setEditHideCostProfit] = useState(false);
  const [editScopes, setEditScopes] = useState<EditableScopeRow[]>([]);
  const [savingMember, setSavingMember] = useState(false);

  const loadTeam = useCallback(async () => {
    if (!canInvite) return;
    setLoading(true);
    try {
      const [invList, memList, bizList, propList] = await Promise.all([
        fetchInvitations().catch(() => [] as OrganizationInvitation[]),
        isOwner ? fetchMembers().catch(() => [] as OrganizationMember[]) : Promise.resolve([]),
        fetchBusinesses().catch(() => [] as Business[]),
        fetchProperties().catch(() => [] as Property[]),
      ]);
      setInvitations(invList);
      setMembers(memList);
      setBusinesses(bizList);
      setProperties(propList);
    } finally {
      setLoading(false);
    }
  }, [canInvite, isOwner]);

  useEffect(() => {
    loadTeam();
  }, [loadTeam, profile?.organizationId]);

  const entityNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const b of businesses) map.set(b.id, b.name);
    for (const p of properties) map.set(p.id, p.name);
    return map;
  }, [businesses, properties]);

  const availableTemplates = useMemo(() => {
    if (isOwner) return INVITE_TEMPLATE_META;
    // Partners can invite for entities they manage (not co_owner / accountant / custom org-wide)
    return INVITE_TEMPLATE_META.filter(
      (t) => t.template !== 'co_owner' && t.template !== 'accountant' && t.template !== 'custom',
    );
  }, [isOwner]);

  if (!profile || !canInvite) {
    return null;
  }

  const selectedTemplateMeta =
    availableTemplates.find((t) => t.template === inviteTemplate) ?? availableTemplates[0];

  const handleTemplateChange = (nextTemplate: InviteRoleTemplate) => {
    setInviteTemplate(nextTemplate);
    const meta = INVITE_TEMPLATE_META.find((t) => t.template === nextTemplate);
    if (meta) {
      setInviteRoleOverride(meta.defaultRole);
    }
  };

  const toggleId = (list: string[], setter: (v: string[]) => void, id: string, checked: boolean) => {
    if (checked) {
      setter(Array.from(new Set([...list, id])));
    } else {
      setter(list.filter((item) => item !== id));
    }
  };

  const formatScopeLabel = (scope: {
    module: AppModuleKey;
    scopeType: ScopeType;
    scopeId?: string | null;
    accessLevel: AccessLevel;
  }) => {
    const targetName =
      scope.scopeType === 'organization'
        ? 'All'
        : (scope.scopeId && entityNameMap.get(scope.scopeId)) || scope.scopeId || 'Scoped';
    return `${scope.module}:${scope.accessLevel} (${targetName})`;
  };

  const handleCreateInvitation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteEmail.trim()) return;
    setInviting(true);
    try {
      const result = await createInvitation({
        email: inviteEmail.trim(),
        roleTemplate: inviteTemplate,
        invitedRole: inviteRoleOverride,
        businessIds: inviteBizIds.length > 0 ? inviteBizIds : undefined,
        propertyIds: invitePropIds.length > 0 ? invitePropIds : undefined,
        scopes:
          inviteTemplate === 'custom'
            ? customScopes.map((s) => ({
                module: s.module,
                scopeType: s.scopeType,
                scopeId: s.scopeType === 'organization' ? null : s.scopeId || null,
                accessLevel: s.accessLevel,
              }))
            : undefined,
        sendEmail,
      });
      setLatestInviteResult(result);
      setCopiedLink(false);
      setInviteOpen(false);
      setInviteEmail('');
      setInviteBizIds([]);
      setInvitePropIds([]);
      toast.success('Invitation created', result.emailNote);
      await loadTeam();
    } catch (err: unknown) {
      toast.error(
        'Could not create invitation',
        err instanceof Error ? err.message : 'Please check selected entities and permissions.',
      );
    } finally {
      setInviting(false);
    }
  };

  const handleCopyInviteUrl = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedLink(true);
      toast.success('Invite link copied', 'Paste it directly into WhatsApp, SMS, or chat.');
      window.setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      toast.error('Copy failed', 'Select and copy the link manually.');
    }
  };

  const handleResendInvite = async (inv: OrganizationInvitation) => {
    setResendingInviteId(inv.id);
    try {
      const result = await createInvitation(buildResendInvitationPayload(inv));
      toast.success('Invitation resent', result.emailNote);
      await loadTeam();
    } catch (err: unknown) {
      toast.error(
        'Could not resend invitation',
        err instanceof Error ? err.message : 'Please try again.',
      );
    } finally {
      setResendingInviteId(null);
    }
  };

  const handleRevokeInvite = async (inv: OrganizationInvitation) => {
    const ok = await confirm({
      title: 'Revoke invitation?',
      description: `The invite link for ${inv.email} will stop working immediately.`,
      confirmLabel: 'Revoke invite',
      variant: 'danger',
    });
    if (!ok) return;
    try {
      await revokeInvitation(inv.id);
      toast.success('Invitation revoked');
      await loadTeam();
    } catch (err: unknown) {
      toast.error(
        'Could not revoke invitation',
        err instanceof Error ? err.message : 'Please try again.',
      );
    }
  };

  const openEditMember = (member: OrganizationMember) => {
    setEditingMember(member);
    setEditRole(member.role);
    setEditHideCostProfit(Boolean(member.hideCostProfit));
    setEditScopes(
      member.scopes.map((s) => ({
        module: s.module,
        scopeType: s.scopeType,
        scopeId: s.scopeId ?? '',
        accessLevel: s.accessLevel,
      })),
    );
  };

  const handleSaveMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingMember) return;
    setSavingMember(true);
    try {
      await updateMember(editingMember.id, {
        role: editRole,
        hideCostProfit: editRole === 'owner' ? false : editHideCostProfit,
        scopes:
          editRole === 'owner'
            ? []
            : editScopes.map((s) => ({
                module: s.module,
                scopeType: s.scopeType,
                scopeId: s.scopeType === 'organization' ? null : s.scopeId || null,
                accessLevel: s.accessLevel,
              })),
      });
      toast.success('Member updated');
      setEditingMember(null);
      await loadTeam();
    } catch (err: unknown) {
      toast.error(
        'Could not update member',
        err instanceof Error ? err.message : 'Please try again.',
      );
    } finally {
      setSavingMember(false);
    }
  };

  const handleRemoveMember = async (member: OrganizationMember) => {
    const ok = await confirm({
      title: 'Remove team member?',
      description: `${member.fullName || member.email || 'This user'} will lose access to this workspace.`,
      confirmLabel: 'Remove member',
      variant: 'danger',
    });
    if (!ok) return;
    try {
      await removeMember(member.id);
      toast.success('Member removed');
      await loadTeam();
    } catch (err: unknown) {
      toast.error(
        'Could not remove member',
        err instanceof Error ? err.message : 'Please try again.',
      );
    }
  };

  const pendingInvitations = invitations.filter((i) => i.status === 'pending');

  return (
    <>
      <Card padding="lg" className="space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <Users className="w-4 h-4 text-emerald-400 mt-1 shrink-0" aria-hidden="true" />
            <div>
              <h2 className="text-base font-semibold text-zinc-100">
                Team, Partners &amp; Co-Owners
              </h2>
              <p className="text-xs text-zinc-400 mt-0.5">
                Invite co-owners, entity partners, or staff with scoped access per business or property.
              </p>
            </div>
          </div>
          <Button
            variant="primary"
            size="sm"
            onClick={() => {
              setInviteTemplate(isOwner ? 'pos_cashier' : 'pos_cashier');
              setInviteRoleOverride('staff');
              setInviteOpen(true);
            }}
          >
            <UserPlus className="w-4 h-4" aria-hidden="true" />
            <span>Invite user</span>
          </Button>
        </div>

        {/* Shareable Invite Link & WhatsApp Card after creating an invitation */}
        {latestInviteResult && (
          <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/[0.06] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs sm:text-sm font-semibold text-emerald-200">
                Invite ready for {latestInviteResult.invitation.email}
              </div>
              <Badge variant={latestInviteResult.emailSent ? 'success' : 'neutral'}>
                {latestInviteResult.emailSent ? 'Email sent' : 'Share link'}
              </Badge>
            </div>
            <p className="text-xs text-zinc-300">{latestInviteResult.emailNote}</p>
            <div className="rounded-lg border border-zinc-800 bg-zinc-950/80 px-3 py-2 font-mono text-xs text-zinc-200 break-all">
              {latestInviteResult.inviteUrl}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => handleCopyInviteUrl(latestInviteResult.inviteUrl)}
              >
                {copiedLink ? (
                  <Check className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                ) : (
                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                <span>{copiedLink ? 'Copied!' : 'Copy invite link'}</span>
              </Button>
              <a
                href={latestInviteResult.whatsappShareUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-9 items-center gap-1.5 rounded-[10px] bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-emerald-500"
              >
                <MessageCircle className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Share via WhatsApp</span>
              </a>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setLatestInviteResult(null)}
              >
                Dismiss
              </Button>
            </div>
          </div>
        )}

        {/* Active Members (Owner View) */}
        {isOwner && (
          <div className="space-y-2.5">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
              Active Members ({members.length})
            </h3>
            {loading && members.length === 0 ? (
              <p className="text-xs text-zinc-400">Loading workspace members...</p>
            ) : (
              <div className="divide-y divide-zinc-800/80 rounded-xl border border-zinc-800/80 bg-zinc-950/50">
                {members.map((m) => (
                  <div
                    key={m.id}
                    className="p-3.5 flex flex-wrap items-center justify-between gap-3"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold text-zinc-100">
                          {m.fullName || m.email || m.userId}
                        </span>
                        <Badge variant={m.role === 'owner' ? 'accent' : 'neutral'}>
                          {m.isPrimaryOwner ? 'Primary Owner' : ROLE_LABELS[m.role] ?? m.role}
                        </Badge>
                        {m.role !== 'owner' && m.hideCostProfit && (
                          <Badge variant="warning">Cost hidden</Badge>
                        )}
                      </div>
                      {m.email && <p className="text-xs text-zinc-400">{m.email}</p>}
                      {m.role !== 'owner' && m.scopes.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 pt-1">
                          {m.scopes.map((sc) => (
                            <span
                              key={sc.id}
                              className="inline-flex items-center rounded-md border border-zinc-800 bg-zinc-900 px-2 py-0.5 text-[11px] text-zinc-300"
                            >
                              {formatScopeLabel(sc)}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    {!m.isPrimaryOwner && (
                      <div className="flex items-center gap-1.5 shrink-0">
                        <IconButton
                          aria-label={`Edit ${m.email ?? 'member'}`}
                          variant="secondary"
                          onClick={() => openEditMember(m)}
                        >
                          <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                        </IconButton>
                        <IconButton
                          aria-label={`Remove ${m.email ?? 'member'}`}
                          variant="danger"
                          onClick={() => handleRemoveMember(m)}
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </IconButton>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Pending Invitations */}
        <div className="space-y-2.5">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
            Pending Invitations ({pendingInvitations.length})
          </h3>
          {pendingInvitations.length === 0 ? (
            <p className="text-xs text-zinc-500">
              No pending invitations right now.
            </p>
          ) : (
            <div className="divide-y divide-zinc-800/80 rounded-xl border border-zinc-800/80 bg-zinc-950/50">
              {pendingInvitations.map((inv) => (
                <div
                  key={inv.id}
                  className="p-3.5 flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-medium text-zinc-100">{inv.email}</span>
                      <Badge variant="accent">
                        {ROLE_LABELS[inv.invitedRole] ?? inv.invitedRole}
                      </Badge>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {inv.scopes.slice(0, 4).map((sc, idx) => (
                        <span
                          key={idx}
                          className="inline-flex items-center rounded-md border border-zinc-800 bg-zinc-900 px-2 py-0.5 text-[11px] text-zinc-300"
                        >
                          {formatScopeLabel(sc)}
                        </span>
                      ))}
                      {inv.scopes.length > 4 && (
                        <span className="text-[11px] text-zinc-400">
                          +{inv.scopes.length - 4} more
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    {canInvite && (
                      <Button
                        variant="ghost"
                        size="sm"
                        loading={resendingInviteId === inv.id}
                        disabled={resendingInviteId !== null}
                        onClick={() => handleResendInvite(inv)}
                      >
                        <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                        Resend email
                      </Button>
                    )}
                    {isOwner && (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => handleRevokeInvite(inv)}
                      >
                        Revoke
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </Card>

      {/* Invite User Modal */}
      <Modal
        open={inviteOpen}
        onClose={() => setInviteOpen(false)}
        title="Invite Co-Owner, Partner, or Staff"
        description="Send an email invite and generate a shareable WhatsApp/direct link."
        size="lg"
      >
        <form onSubmit={handleCreateInvitation} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Recipient email" required>
              <Input
                type="email"
                required
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                placeholder="teammate@example.com"
              />
            </Field>

            <Field label="Role template" hint={selectedTemplateMeta?.description}>
              <Select
                value={inviteTemplate}
                onChange={(e) => handleTemplateChange(e.target.value as InviteRoleTemplate)}
              >
                {availableTemplates.map((t) => (
                  <option key={t.template} value={t.template}>
                    {t.label}
                  </option>
                ))}
              </Select>
            </Field>
          </div>

          {inviteTemplate !== 'co_owner' && (
            <Field label="Role label">
              <Select
                value={inviteRoleOverride}
                onChange={(e) => setInviteRoleOverride(e.target.value as MemberRole)}
              >
                {isOwner && <option value="owner">Owner (Full Access)</option>}
                <option value="partner">Partner (Co-owner of selected entities)</option>
                <option value="manager">Manager</option>
                {isOwner && <option value="accountant">Accountant</option>}
                <option value="staff">Staff</option>
              </Select>
            </Field>
          )}

          {/* Entity Picker for Business/Property scoped templates */}
          {(selectedTemplateMeta?.scopeKind === 'business' ||
            selectedTemplateMeta?.scopeKind === 'either_or_org') &&
            businesses.length > 0 && (
              <div className="space-y-2">
                <span className="block text-xs font-medium text-zinc-300">
                  Assign Businesses {selectedTemplateMeta.scopeKind === 'business' ? '(required)' : ''}
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-40 overflow-y-auto rounded-xl border border-zinc-800 bg-zinc-950/60 p-3">
                  {businesses.map((b) => (
                    <Checkbox
                      key={b.id}
                      checked={inviteBizIds.includes(b.id)}
                      onChange={(e) =>
                        toggleId(inviteBizIds, setInviteBizIds, b.id, e.target.checked)
                      }
                      label={b.name}
                    />
                  ))}
                </div>
              </div>
            )}

          {(selectedTemplateMeta?.scopeKind === 'property' ||
            selectedTemplateMeta?.scopeKind === 'either_or_org') &&
            properties.length > 0 && (
              <div className="space-y-2">
                <span className="block text-xs font-medium text-zinc-300">
                  Assign Properties {selectedTemplateMeta.scopeKind === 'property' ? '(required)' : '(optional)'}
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-40 overflow-y-auto rounded-xl border border-zinc-800 bg-zinc-950/60 p-3">
                  {properties.map((p) => (
                    <Checkbox
                      key={p.id}
                      checked={invitePropIds.includes(p.id)}
                      onChange={(e) =>
                        toggleId(invitePropIds, setInvitePropIds, p.id, e.target.checked)
                      }
                      label={p.name}
                    />
                  ))}
                </div>
              </div>
            )}

          {/* Custom Scope Builder (Owner Only) */}
          {inviteTemplate === 'custom' && (
            <div className="space-y-2.5 rounded-xl border border-zinc-800 bg-zinc-950/60 p-3.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-zinc-200 flex items-center gap-1.5">
                  <Shield className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                  <span>Custom module permissions</span>
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() =>
                    setCustomScopes((prev) => [
                      ...prev,
                      { module: 'pos', scopeType: 'organization', scopeId: '', accessLevel: 'read' },
                    ])
                  }
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Add rule</span>
                </Button>
              </div>
              {customScopes.map((row, idx) => (
                <div key={idx} className="grid grid-cols-1 sm:grid-cols-4 gap-2 items-center">
                  <Select
                    value={row.module}
                    onChange={(e) =>
                      setCustomScopes((prev) =>
                        prev.map((item, i) =>
                          i === idx ? { ...item, module: e.target.value as AppModuleKey } : item,
                        ),
                      )
                    }
                  >
                    {MODULE_CATALOG.map((m) => (
                      <option key={m.key} value={m.key}>
                        {m.label}
                      </option>
                    ))}
                  </Select>
                  <Select
                    value={row.scopeType}
                    onChange={(e) =>
                      setCustomScopes((prev) =>
                        prev.map((item, i) =>
                          i === idx
                            ? { ...item, scopeType: e.target.value as ScopeType, scopeId: '' }
                            : item,
                        ),
                      )
                    }
                  >
                    <option value="organization">Whole workspace</option>
                    <option value="business">Specific business</option>
                    <option value="property">Specific property</option>
                  </Select>
                  {row.scopeType === 'organization' ? (
                    <span className="text-xs text-zinc-500 px-2">All entities</span>
                  ) : (
                    <Select
                      value={row.scopeId}
                      onChange={(e) =>
                        setCustomScopes((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, scopeId: e.target.value } : item,
                          ),
                        )
                      }
                    >
                      <option value="">Select {row.scopeType}...</option>
                      {(row.scopeType === 'business' ? businesses : properties).map((ent) => (
                        <option key={ent.id} value={ent.id}>
                          {ent.name}
                        </option>
                      ))}
                    </Select>
                  )}
                  <div className="flex items-center gap-1.5">
                    <Select
                      value={row.accessLevel}
                      onChange={(e) =>
                        setCustomScopes((prev) =>
                          prev.map((item, i) =>
                            i === idx
                              ? { ...item, accessLevel: e.target.value as AccessLevel }
                              : item,
                          ),
                        )
                      }
                    >
                      <option value="read">View</option>
                      <option value="operate">Operate</option>
                      <option value="manage">Manage</option>
                    </Select>
                    {customScopes.length > 1 && (
                      <IconButton
                        aria-label="Remove scope rule"
                        variant="danger"
                        onClick={() =>
                          setCustomScopes((prev) => prev.filter((_, i) => i !== idx))
                        }
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      </IconButton>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}

          <Checkbox
            checked={sendEmail}
            onChange={(e) => setSendEmail(e.target.checked)}
            label="Send invitation email via Supabase Auth"
            description="You will always get a copyable link and WhatsApp share button either way."
          />

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setInviteOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={inviting}>
              Create invitation
            </Button>
          </div>
        </form>
      </Modal>

      {/* Edit Member Modal */}
      <Modal
        open={Boolean(editingMember)}
        onClose={() => setEditingMember(null)}
        title={`Edit Access: ${editingMember?.fullName || editingMember?.email || ''}`}
        size="lg"
      >
        <form onSubmit={handleSaveMember} className="space-y-4">
          <Field label="Role">
            <Select
              value={editRole}
              onChange={(e) => setEditRole(e.target.value as MemberRole)}
            >
              <option value="owner">Owner (Full Access)</option>
              <option value="partner">Partner</option>
              <option value="manager">Manager</option>
              <option value="accountant">Accountant</option>
              <option value="staff">Staff</option>
            </Select>
          </Field>

          {editRole !== 'owner' && (
            <Checkbox
              checked={editHideCostProfit}
              onChange={(e) => setEditHideCostProfit(e.target.checked)}
              label="Hide purchase cost & margin data"
              description="Enforced server-side on inventory products, stock movements, receivings, and cycle-count audits."
            />
          )}

          {editRole !== 'owner' && (
            <div className="space-y-2.5 rounded-xl border border-zinc-800 bg-zinc-950/60 p-3.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-zinc-200">Module scopes</span>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() =>
                    setEditScopes((prev) => [
                      ...prev,
                      { module: 'pos', scopeType: 'organization', scopeId: '', accessLevel: 'read' },
                    ])
                  }
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Add rule</span>
                </Button>
              </div>
              {editScopes.map((row, idx) => (
                <div key={idx} className="grid grid-cols-1 sm:grid-cols-4 gap-2 items-center">
                  <Select
                    value={row.module}
                    onChange={(e) =>
                      setEditScopes((prev) =>
                        prev.map((item, i) =>
                          i === idx ? { ...item, module: e.target.value as AppModuleKey } : item,
                        ),
                      )
                    }
                  >
                    {MODULE_CATALOG.map((m) => (
                      <option key={m.key} value={m.key}>
                        {m.label}
                      </option>
                    ))}
                  </Select>
                  <Select
                    value={row.scopeType}
                    onChange={(e) =>
                      setEditScopes((prev) =>
                        prev.map((item, i) =>
                          i === idx
                            ? { ...item, scopeType: e.target.value as ScopeType, scopeId: '' }
                            : item,
                        ),
                      )
                    }
                  >
                    <option value="organization">Whole workspace</option>
                    <option value="business">Specific business</option>
                    <option value="property">Specific property</option>
                  </Select>
                  {row.scopeType === 'organization' ? (
                    <span className="text-xs text-zinc-500 px-2">All entities</span>
                  ) : (
                    <Select
                      value={row.scopeId}
                      onChange={(e) =>
                        setEditScopes((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, scopeId: e.target.value } : item,
                          ),
                        )
                      }
                    >
                      <option value="">Select {row.scopeType}...</option>
                      {(row.scopeType === 'business' ? businesses : properties).map((ent) => (
                        <option key={ent.id} value={ent.id}>
                          {ent.name}
                        </option>
                      ))}
                    </Select>
                  )}
                  <div className="flex items-center gap-1.5">
                    <Select
                      value={row.accessLevel}
                      onChange={(e) =>
                        setEditScopes((prev) =>
                          prev.map((item, i) =>
                            i === idx
                              ? { ...item, accessLevel: e.target.value as AccessLevel }
                              : item,
                          ),
                        )
                      }
                    >
                      <option value="read">View</option>
                      <option value="operate">Operate</option>
                      <option value="manage">Manage</option>
                    </Select>
                    <IconButton
                      aria-label="Remove scope"
                      variant="danger"
                      onClick={() => setEditScopes((prev) => prev.filter((_, i) => i !== idx))}
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    </IconButton>
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setEditingMember(null)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={savingMember}>
              Save changes
            </Button>
          </div>
        </form>
      </Modal>
    </>
  );
}
