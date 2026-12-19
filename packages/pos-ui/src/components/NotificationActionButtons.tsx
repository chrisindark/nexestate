'use client';

import React, { useState } from 'react';
import { Mail, MessageCircle } from 'lucide-react';
import { sendNotification } from '@nexestate/api-client';
import type { NotificationTriggerType } from '@nexestate/types';
import { Button, useToast } from '@nexestate/ui';

export interface NotificationActionButtonsProps {
  triggerType: NotificationTriggerType;
  entityId: string;
  hasEmail?: boolean;
  emailTitle?: string;
  whatsAppTitle?: string;
  showEmail?: boolean;
  showWhatsApp?: boolean;
  whatsAppLabel?: string;
  emailLabel?: string;
}

export function NotificationActionButtons({
  triggerType,
  entityId,
  hasEmail = true,
  emailTitle = 'Send email notification',
  whatsAppTitle = 'Open pre-filled WhatsApp message (wa.me)',
  showEmail = true,
  showWhatsApp = true,
  whatsAppLabel = 'WhatsApp',
  emailLabel = 'Email',
}: NotificationActionButtonsProps) {
  const toast = useToast();
  const [sendingChannel, setSendingChannel] = useState<
    'email' | 'whatsapp_link' | null
  >(null);

  const executeNotification = async (
    channel: 'email' | 'whatsapp_link',
    action: () => Promise<unknown>,
    onSuccess?: (res: unknown) => void,
  ) => {
    setSendingChannel(channel);
    try {
      const res = await action();
      onSuccess?.(res);
    } catch (err: unknown) {
      toast.error(
        'Notification failed',
        err instanceof Error ? err.message : 'Please try again.',
      );
    } finally {
      setSendingChannel(null);
    }
  };

  const handleWhatsApp = async () => {
    setSendingChannel('whatsapp_link');
    try {
      const res = await sendNotification({
        triggerType,
        channel: 'whatsapp_link',
        entityId,
      });
      if (!res.whatsappUrl) {
        toast.info(
          'WhatsApp unavailable',
          'No valid phone number is available for this recipient.',
        );
        return;
      }
      if (typeof window !== 'undefined') {
        const opened = window.open(
          res.whatsappUrl,
          '_blank',
          'noopener,noreferrer',
        );
        if (!opened && navigator.clipboard) {
          await navigator.clipboard.writeText(res.whatsappUrl).catch(() => {});
          toast.info(
            'WhatsApp link copied',
            'Popup was blocked; the pre-filled wa.me link was copied to your clipboard.',
          );
          return;
        }
      }
      toast.success('WhatsApp message prepared');
    } catch (err: unknown) {
      toast.error(
        'Notification failed',
        err instanceof Error ? err.message : 'Please try again.',
      );
    } finally {
      setSendingChannel(null);
    }
  };

  const handleEmail = async () => {
    await executeNotification('email', async () => {
      const res = await sendNotification({
        triggerType,
        channel: 'email',
        entityId,
      });
      if (res.delivered) {
        toast.success('Email notification sent');
      } else if (res.skipped) {
        toast.info(
          'Email skipped',
          'Transactional mail (Brevo) is not configured in this environment.',
        );
      } else {
        toast.error('Email failed', res.error || 'Could not deliver email.');
      }
    });
  };

  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      {showWhatsApp && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          title={whatsAppTitle}
          loading={sendingChannel === 'whatsapp_link'}
          disabled={sendingChannel !== null && sendingChannel !== 'whatsapp_link'}
          onClick={() => void handleWhatsApp()}
        >
          <MessageCircle className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
          <span>{whatsAppLabel}</span>
        </Button>
      )}
      {showEmail && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          title={
            hasEmail
              ? emailTitle
              : 'Add an email address on the recipient profile to send email'
          }
          loading={sendingChannel === 'email'}
          disabled={
            !hasEmail || (sendingChannel !== null && sendingChannel !== 'email')
          }
          onClick={() => void handleEmail()}
        >
          <Mail className="h-3.5 w-3.5 text-zinc-300" aria-hidden="true" />
          <span>{emailLabel}</span>
        </Button>
      )}
    </span>
  );
}
