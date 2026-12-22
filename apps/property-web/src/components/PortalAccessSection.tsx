'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Check, Copy, ExternalLink, KeyRound, Plus, Trash2 } from 'lucide-react';
import {
  fetchPortalTokens,
  issuePortalToken,
  revokePortalToken,
} from '@/lib/api';
import {
  PORTAL_SUBJECT_TYPES,
  type IssuePortalTokenResponse,
  type PortalAccessToken,
  type PortalSubjectType,
} from '@/types';
import {
  Badge,
  Button,
  Card,
  Field,
  Input,
  Modal,
  Select,
  useToast,
} from '@/components/ui';

export function PortalAccessSection() {
  const toast = useToast();
  const [tokens, setTokens] = useState<PortalAccessToken[]>([]);
  const [renderedAtMs, setRenderedAtMs] = useState(0);
  const [open, setOpen] = useState(false);
  const [subjectType, setSubjectType] = useState<PortalSubjectType>('tenant');
  const [subjectId, setSubjectId] = useState('');
  const [expiryDays, setExpiryDays] = useState('30');
  const [sendEmail, setSendEmail] = useState(false);
  const [issuing, setIssuing] = useState(false);
  const [issued, setIssued] = useState<IssuePortalTokenResponse | null>(null);
  const [copied, setCopied] = useState(false);

  const loadTokens = useCallback(async () => {
    try {
      setTokens(await fetchPortalTokens());
      setRenderedAtMs(Date.now());
    } catch {
      // Feature flag may be disabled or user offline
    }
  }, []);

  useEffect(() => {
    void loadTokens();
  }, [loadTokens]);

  const handleIssue = async (e: React.FormEvent) => {
    e.preventDefault();
    setIssuing(true);
    try {
      const res = await issuePortalToken({
        subjectType,
        subjectId: subjectId.trim(),
        expiryDays: Math.max(1, Math.min(90, Number(expiryDays) || 30)),
        sendEmail,
      });
      setIssued(res);
      setOpen(false);
      setSubjectId('');
      await loadTokens();
      toast.success('Portal magic link created');
    } catch (err) {
      toast.error(
        'Could not issue portal link',
        err instanceof Error ? err.message : undefined,
      );
    } finally {
      setIssuing(false);
    }
  };

  const handleCopy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      toast.success('Portal link copied');
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      toast.error('Could not copy portal link');
    }
  };

  return (
    <Card padding="lg" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-start gap-2.5">
          <KeyRound className="w-4 h-4 text-emerald-400 mt-1 shrink-0" aria-hidden="true" />
          <div>
            <h2 className="text-sm font-semibold text-zinc-100">
              Self-Service Portal Magic Links
            </h2>
            <p className="text-xs text-zinc-400">
              Issue zero-seat, time-bounded portal links so tenants, lodge guests, and dorm residents can view dues, receipts, UPI links, and submit maintenance requests.
            </p>
          </div>
        </div>
        <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>
          <Plus className="w-3.5 h-3.5 mr-1.5" aria-hidden="true" />
          Issue portal link
        </Button>
      </div>

      {tokens.length > 0 && (
        <div className="space-y-2">
          {tokens.slice(0, 10).map((t) => {
            const revoked = Boolean(t.revokedAt);
            const expired =
              !revoked &&
              renderedAtMs > 0 &&
              new Date(t.expiresAt).getTime() < renderedAtMs;
            return (
              <div
                key={t.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-zinc-800/70 bg-zinc-950/50 px-3 py-2 text-xs"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium text-zinc-100">{t.subjectName}</span>
                  <Badge variant="neutral">{t.subjectType.replace('_', ' ')}</Badge>
                  <code className="text-zinc-500">{t.tokenPrefix}…</code>
                  <Badge variant={revoked ? 'danger' : expired ? 'neutral' : 'success'}>
                    {revoked ? 'revoked' : expired ? 'expired' : 'active'}
                  </Badge>
                </div>
                {!revoked && !expired && (
                  <Button
                    size="sm"
                    variant="secondary"
                    aria-label={`Revoke portal link for ${t.subjectName}`}
                    onClick={async () => {
                      await revokePortalToken(t.id);
                      toast.success('Portal link revoked');
                      await loadTokens();
                    }}
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  </Button>
                )}
              </div>
            );
          })}
        </div>
      )}

      <Modal open={open} onClose={() => setOpen(false)} title="Issue self-service portal link">
        <form onSubmit={handleIssue} className="space-y-4">
          <Field label="Recipient type">
            <Select
              value={subjectType}
              onChange={(e) => setSubjectType(e.target.value as PortalSubjectType)}
            >
              {PORTAL_SUBJECT_TYPES.map((st) => (
                <option key={st} value={st}>
                  {st.replace('_', ' ')}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Recipient ID" required hint="Tenant, guest, or dorm resident ID">
            <Input
              required
              value={subjectId}
              onChange={(e) => setSubjectId(e.target.value)}
            />
          </Field>
          <Field label="Valid for (days, 1-90)">
            <Input
              type="number"
              min={1}
              max={90}
              value={expiryDays}
              onChange={(e) => setExpiryDays(e.target.value)}
            />
          </Field>
          <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
            <input
              type="checkbox"
              checked={sendEmail}
              onChange={(e) => setSendEmail(e.target.checked)}
            />
            Send portal link via email (if email is on file)
          </label>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={issuing}>
              Create link
            </Button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(issued)} onClose={() => setIssued(null)} title="Portal link issued">
        {issued && (
          <div className="space-y-4">
            <p className="text-xs text-zinc-400">
              Share this link with {issued.token.subjectName}. Only its SHA-256 hash is stored on the server, so copy it now.
            </p>
            <div className="flex items-center gap-2 rounded-lg border border-zinc-800 bg-zinc-950 p-2.5">
              <span className="font-mono text-xs text-zinc-200 truncate flex-1">
                {issued.portalUrl}
              </span>
              <Button size="sm" variant="secondary" onClick={() => void handleCopy(issued.portalUrl)}>
                {copied ? <Check className="w-3.5 h-3.5" aria-hidden="true" /> : <Copy className="w-3.5 h-3.5" aria-hidden="true" />}
              </Button>
            </div>
            {issued.whatsappUrl && (
              <a
                href={issued.whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-medium text-white hover:bg-emerald-500"
              >
                Share on WhatsApp
                <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
              </a>
            )}
          </div>
        )}
      </Modal>
    </Card>
  );
}
