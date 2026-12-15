'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { LifeBuoy, Send } from 'lucide-react';
import { createSupportTicket, fetchSupportTickets } from '@nexestate/api-client';
import type { SupportTicket, SupportTicketStatus } from '@nexestate/types';
import {
  Badge,
  Button,
  Card,
  Checkbox,
  EmptyState,
  Field,
  Input,
  Skeleton,
  Textarea,
  useToast,
} from '@nexestate/ui';

const STATUS_BADGE: Record<
  SupportTicketStatus,
  { label: string; variant: 'accent' | 'warning' | 'success' | 'neutral' }
> = {
  open: { label: 'Open', variant: 'accent' },
  in_progress: { label: 'In progress', variant: 'warning' },
  resolved: { label: 'Resolved', variant: 'success' },
  closed: { label: 'Closed', variant: 'neutral' },
};

export interface SupportFormErrors {
  subject?: string;
  message?: string;
}

export function validateSupportTicketForm(values: {
  subject: string;
  message: string;
}): SupportFormErrors {
  const errors: SupportFormErrors = {};
  const subject = values.subject.trim();
  const message = values.message.trim();
  if (!subject) {
    errors.subject = 'Please enter a short subject.';
  } else if (subject.length > 200) {
    errors.subject = 'Subject must be 200 characters or fewer.';
  }
  if (!message) {
    errors.message = 'Please describe what happened or what you need help with.';
  } else if (message.length > 4000) {
    errors.message = 'Message must be 4,000 characters or fewer.';
  }
  return errors;
}

export function SupportSection() {
  const pathname = usePathname();
  const toast = useToast();

  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [consentSupportAccess, setConsentSupportAccess] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<SupportFormErrors>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const loadTickets = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const rows = await fetchSupportTickets();
      setTickets(rows);
    } catch (err: unknown) {
      setLoadError(
        err instanceof Error ? err.message : 'Could not load support tickets.',
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadTickets();
  }, [loadTickets]);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    const errors = validateSupportTicketForm({ subject, message });
    setFieldErrors(errors);
    setSubmitError(null);
    if (Object.keys(errors).length > 0) {
      return;
    }

    setSubmitting(true);
    try {
      const created = await createSupportTicket({
        subject: subject.trim(),
        message: message.trim(),
        route: pathname || '/help',
        consentSupportAccess,
      });
      setTickets((prev) => [created, ...prev]);
      setSubject('');
      setMessage('');
      setConsentSupportAccess(false);
      setFieldErrors({});
      toast.success('Support ticket submitted');
    } catch (err: unknown) {
      setSubmitError(
        err instanceof Error ? err.message : 'Could not submit support ticket.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Card id="support" padding="lg" className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-emerald-500/25 bg-emerald-500/10 text-emerald-400">
            <LifeBuoy className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <h2 className="text-lg font-semibold text-zinc-100">
              Contact support
            </h2>
            <p className="text-sm text-zinc-400">
              Send a message to the Nexestate team. Your workspace ID, request
              correlation ID, and app version are attached automatically.
            </p>
          </div>
        </div>
      </div>

      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        <Field label="Subject" required error={fieldErrors.subject}>
          {(controlProps) => (
            <Input
              {...controlProps}
              value={subject}
              onChange={(event) => {
                setSubject(event.target.value);
                if (fieldErrors.subject) {
                  setFieldErrors((prev) => ({ ...prev, subject: undefined }));
                }
              }}
              placeholder="e.g. Rent receipt total mismatch on Flat 201"
              maxLength={200}
              hasError={Boolean(fieldErrors.subject)}
            />
          )}
        </Field>

        <Field
          label="How can we help?"
          required
          error={fieldErrors.message}
          hint="Include what you expected vs. what happened. Do not paste passwords or secrets."
        >
          {(controlProps) => (
            <Textarea
              {...controlProps}
              rows={4}
              value={message}
              onChange={(event) => {
                setMessage(event.target.value);
                if (fieldErrors.message) {
                  setFieldErrors((prev) => ({ ...prev, message: undefined }));
                }
              }}
              placeholder="Describe the issue and the steps that led to it…"
              maxLength={4000}
              hasError={Boolean(fieldErrors.message)}
            />
          )}
        </Field>

        <Checkbox
          checked={consentSupportAccess}
          onChange={(event) => setConsentSupportAccess(event.target.checked)}
          label="Grant temporary support access for this ticket"
          description="Allows an audited platform administrator to view your workspace in read/support mode while investigating this ticket."
        />

        {submitError && (
          <p role="alert" className="text-xs font-medium text-rose-300">
            {submitError}
          </p>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-zinc-500">
            Attachments are not enabled yet — describe any errors in text above.
          </p>
          <Button type="submit" loading={submitting}>
            <Send className="h-4 w-4" aria-hidden="true" />
            <span>Submit ticket</span>
          </Button>
        </div>
      </form>

      <div className="space-y-3 border-t border-zinc-800/80 pt-5">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-zinc-100">
            Your workspace tickets
          </h3>
          {!loading && tickets.length > 0 && (
            <Badge variant="neutral">{tickets.length}</Badge>
          )}
        </div>

        {loading && (
          <div className="space-y-2.5" aria-label="Loading support tickets">
            <Skeleton className="h-16 w-full" />
            <Skeleton className="h-16 w-full" />
          </div>
        )}

        {!loading && loadError && (
          <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200 flex items-center justify-between gap-3">
            <span>{loadError}</span>
            <Button type="button" variant="secondary" size="sm" onClick={loadTickets}>
              Retry
            </Button>
          </div>
        )}

        {!loading && !loadError && tickets.length === 0 && (
          <EmptyState
            icon={LifeBuoy}
            title="No support tickets yet"
            description="Tickets submitted by members of this workspace will appear here."
          />
        )}

        {!loading && !loadError && tickets.length > 0 && (
          <div className="space-y-2.5">
            {tickets.map((ticket) => {
              const badge = STATUS_BADGE[ticket.status] ?? STATUS_BADGE.open;
              return (
                <div
                  key={ticket.id}
                  className="rounded-xl border border-zinc-800/80 bg-zinc-950/60 p-3.5 space-y-1.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm font-medium text-zinc-100">
                      {ticket.subject}
                    </p>
                    <Badge variant={badge.variant}>{badge.label}</Badge>
                  </div>
                  <p className="text-xs leading-relaxed text-zinc-300 whitespace-pre-wrap">
                    {ticket.message}
                  </p>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-zinc-500 font-mono">
                    <span>#{ticket.id.slice(0, 8)}</span>
                    <span>
                      {new Date(ticket.createdAt).toLocaleString('en-IN', {
                        timeZone: 'Asia/Kolkata',
                        dateStyle: 'medium',
                        timeStyle: 'short',
                      })}
                    </span>
                    {ticket.consentSupportAccess && (
                      <span className="text-emerald-400">
                        Support access consented
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </Card>
  );
}
