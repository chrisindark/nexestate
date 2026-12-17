'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { LifeBuoy, Paperclip, Send, ExternalLink } from 'lucide-react';
import {
  createSupportTicket,
  fetchDocuments,
  fetchSupportTickets,
  getDocumentDownloadUrl,
  uploadVaultFile,
  validateVaultFile,
} from '@nexestate/api-client';
import type { SupportTicket, SupportTicketStatus, VaultDocument } from '@nexestate/types';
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
  const [screenshotFile, setScreenshotFile] = useState<File | null>(null);
  const [ticketAttachments, setTicketAttachments] = useState<
    Record<string, VaultDocument[]>
  >({});
  const [loadingAttachId, setLoadingAttachId] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<SupportFormErrors>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const screenshotInputRef = useRef<HTMLInputElement | null>(null);
  const [openingAttachId, setOpeningAttachId] = useState<string | null>(null);
  const [attachRetry, setAttachRetry] = useState<{
    ticketId: string;
    error: string;
  } | null>(null);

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
    if (submittingRef.current) return;
    const errors = validateSupportTicketForm({ subject, message });
    setFieldErrors(errors);
    setSubmitError(null);
    if (Object.keys(errors).length > 0) {
      return;
    }

    submittingRef.current = true;
    setSubmitting(true);
    try {
      const created = await createSupportTicket({
        subject: subject.trim(),
        message: message.trim(),
        route: pathname || '/help',
        consentSupportAccess,
      });

      let attachError: string | null = null;
      if (screenshotFile) {
        try {
          const uploaded = await uploadVaultFile({
            file: screenshotFile,
            entityType: 'support_ticket',
            entityId: created.id,
            category: 'screenshot',
            title: `Screenshot: ${created.subject.slice(0, 120)}`,
          });
          setTicketAttachments((prev) => ({
            ...prev,
            [created.id]: [uploaded],
          }));
        } catch (err) {
          attachError =
            err instanceof Error ? err.message : 'Screenshot upload failed.';
        }
      }

      setTickets((prev) => [created, ...prev]);
      setSubject('');
      setMessage('');
      setConsentSupportAccess(false);
      setFieldErrors({});
      if (attachError) {
        // Keep the picked file so the cashier can retry the attachment
        // against the ticket that was just created.
        setAttachRetry({ ticketId: created.id, error: attachError });
        toast.error(
          'Ticket submitted — screenshot not attached',
          attachError,
        );
      } else {
        setScreenshotFile(null);
        setAttachRetry(null);
        if (screenshotInputRef.current) screenshotInputRef.current.value = '';
        toast.success('Support ticket submitted');
      }
    } catch (err: unknown) {
      setSubmitError(
        err instanceof Error ? err.message : 'Could not submit support ticket.',
      );
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  const handleRetryScreenshotAttach = async () => {
    if (!attachRetry || !screenshotFile || submittingRef.current) return;
    submittingRef.current = true;
    setSubmitting(true);
    try {
      const uploaded = await uploadVaultFile({
        file: screenshotFile,
        entityType: 'support_ticket',
        entityId: attachRetry.ticketId,
        category: 'screenshot',
        title: `Screenshot: ${subject.trim().slice(0, 120) || screenshotFile.name}`,
      });
      setTicketAttachments((prev) => ({
        ...prev,
        [attachRetry.ticketId]: [
          uploaded,
          ...(prev[attachRetry.ticketId] ?? []),
        ],
      }));
      setScreenshotFile(null);
      setAttachRetry(null);
      if (screenshotInputRef.current) screenshotInputRef.current.value = '';
      toast.success('Screenshot attached');
    } catch (err: unknown) {
      const msg =
        err instanceof Error ? err.message : 'Screenshot upload failed.';
      setAttachRetry((prev) => (prev ? { ...prev, error: msg } : prev));
      toast.error('Screenshot upload failed', msg);
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  const handleDiscardRetainedScreenshot = () => {
    setScreenshotFile(null);
    setAttachRetry(null);
    if (screenshotInputRef.current) screenshotInputRef.current.value = '';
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

        {attachRetry && (
          <div
            role="alert"
            className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-3 py-2.5 text-xs text-rose-200 flex flex-wrap items-center justify-between gap-2"
          >
            <span>
              Screenshot was not attached to your ticket: {attachRetry.error}
            </span>
            <span className="flex items-center gap-1.5">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                loading={submitting}
                onClick={() => void handleRetryScreenshotAttach()}
              >
                Retry upload (keeps file: {screenshotFile?.name})
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={handleDiscardRetainedScreenshot}
              >
                Discard file
              </Button>
            </span>
          </div>
        )}

        <div className="space-y-1.5">
          <label
            htmlFor="support-screenshot-input"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-300"
          >
            <Paperclip className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
            <span>Attach screenshot (optional · PNG, JPEG, WebP · max 15 MB)</span>
          </label>
          <input
            ref={screenshotInputRef}
            id="support-screenshot-input"
            type="file"
            accept="image/png,image/jpeg,image/webp"
            onChange={(e) => {
              const file = e.target.files?.[0] ?? null;
              if (file) {
                const validationError = validateVaultFile(file);
                if (validationError) {
                  toast.error('Invalid screenshot file', validationError);
                  e.target.value = '';
                  setScreenshotFile(null);
                  return;
                }
              }
              setScreenshotFile(file);
            }}
            className="block w-full text-xs text-zinc-300 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border file:border-zinc-700 file:bg-zinc-800 file:text-xs file:font-medium file:text-zinc-100 hover:file:bg-zinc-700"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-zinc-500">
            Screenshots are stored privately in your organization&apos;s Document Vault.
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
                    <button
                      type="button"
                      disabled={loadingAttachId === ticket.id}
                      aria-expanded={ticketAttachments[ticket.id] !== undefined}
                      aria-label={`Screenshots for ${ticket.subject}`}
                      onClick={async () => {
                        setLoadingAttachId(ticket.id);
                        try {
                          const list = await fetchDocuments({
                            entityType: 'support_ticket',
                            entityId: ticket.id,
                          });
                          setTicketAttachments((prev) => ({
                            ...prev,
                            [ticket.id]: list,
                          }));
                        } catch (err) {
                          toast.error(
                            'Could not load screenshots',
                            err instanceof Error
                              ? err.message
                              : 'Unable to load ticket attachments.',
                          );
                        } finally {
                          setLoadingAttachId(null);
                        }
                      }}
                      className="text-zinc-400 hover:text-zinc-200 underline cursor-pointer disabled:opacity-60"
                    >
                      {loadingAttachId === ticket.id ? 'Loading...' : 'Screenshots'}
                    </button>
                  </div>
                  {ticketAttachments[ticket.id] && (
                    <div className="flex flex-wrap gap-2 pt-1">
                      {ticketAttachments[ticket.id].length === 0 ? (
                        <span className="text-[11px] text-zinc-500">
                          No screenshots attached.
                        </span>
                      ) : (
                        ticketAttachments[ticket.id].map((att) => (
                          <button
                            key={att.id}
                            type="button"
                            disabled={openingAttachId === att.id}
                            aria-label={`Open screenshot ${att.fileName}`}
                            onClick={async () => {
                              if (openingAttachId) return;
                              const win = window.open('', '_blank');
                              setOpeningAttachId(att.id);
                              try {
                                const dl =
                                  await getDocumentDownloadUrl(att.id);
                                if (!win || win.closed) {
                                  toast.error(
                                    'Popup blocked',
                                    'Allow popups for this site to open screenshots.',
                                  );
                                  return;
                                }
                                win.location.href = dl.downloadUrl;
                                try {
                                  win.opener = null;
                                } catch {
                                  // Navigation detached the opener already.
                                }
                              } catch (err) {
                                win?.close();
                                toast.error(
                                  'Cannot open screenshot',
                                  err instanceof Error
                                    ? err.message
                                    : 'Signed URL unavailable.',
                                );
                              } finally {
                                setOpeningAttachId(null);
                              }
                            }}
                            className="inline-flex items-center gap-1 rounded-md border border-zinc-700 bg-zinc-900 px-2 py-1 text-[11px] text-emerald-300 hover:bg-zinc-800 cursor-pointer disabled:opacity-60"
                          >
                            <ExternalLink className="h-3 w-3" aria-hidden="true" />
                            <span>
                              {openingAttachId === att.id
                                ? 'Opening…'
                                : att.fileName}
                            </span>
                          </button>
                        ))
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </Card>
  );
}
