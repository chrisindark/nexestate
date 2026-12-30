'use client';

import React, { useEffect, useState } from 'react';
import { Eye, ShieldAlert } from 'lucide-react';
import type { RevealedIdProof } from '@nexestate/api-client';
import { Button, Field, Modal, Textarea, useToast } from '@nexestate/ui';

export interface RevealIdModalProps {
  open: boolean;
  onClose: () => void;
  subjectName: string;
  onReveal: (reason: string) => Promise<RevealedIdProof>;
}

const AUTO_CLEAR_SECONDS = 30;

export function RevealIdModal({
  open,
  onClose,
  subjectName,
  onReveal,
}: RevealIdModalProps) {
  const toast = useToast();
  const [reason, setReason] = useState('');
  const [loading, setLoading] = useState(false);
  const [revealed, setRevealed] = useState<RevealedIdProof | null>(null);
  const [secondsLeft, setSecondsLeft] = useState(AUTO_CLEAR_SECONDS);

  const handleClose = () => {
    setRevealed(null);
    setReason('');
    setSecondsLeft(AUTO_CLEAR_SECONDS);
    onClose();
  };

  useEffect(() => {
    if (!revealed || !open) return;
    setSecondsLeft(AUTO_CLEAR_SECONDS);
    const interval = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          setRevealed(null);
          return AUTO_CLEAR_SECONDS;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(interval);
  }, [revealed, open]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (reason.trim().length < 5) {
      toast.error('Reason required', 'Enter at least 5 characters.');
      return;
    }
    setLoading(true);
    try {
      const result = await onReveal(reason.trim());
      setRevealed(result);
    } catch (err: unknown) {
      toast.error(
        'Cannot reveal ID',
        err instanceof Error ? err.message : 'Request failed.',
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={handleClose}
      title={`Reveal ID · ${subjectName}`}
      description="Every reveal is permanently recorded in the organization audit log with your user ID, timestamp, and reason."
      footer={
        revealed ? (
          <Button variant="primary" onClick={handleClose}>
            Hide &amp; close
          </Button>
        ) : (
          <>
            <Button variant="ghost" onClick={handleClose}>
              Cancel
            </Button>
            <Button
              type="submit"
              form="reveal-pii-id-form"
              variant="danger"
              loading={loading}
            >
              <Eye className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Reveal ID</span>
            </Button>
          </>
        )
      }
    >
      {revealed ? (
        <div className="space-y-3 text-xs">
          <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 space-y-1.5">
            <div className="text-amber-200 font-medium">
              {revealed.idProofType || 'Government ID'}
            </div>
            <div className="font-mono text-lg font-bold tracking-wider text-white select-all">
              {revealed.idProofNumber || 'Not stored'}
            </div>
            <div className="text-[11px] text-amber-200/80">
              Auto-hides in {secondsLeft}s · Logged at{' '}
              {new Date(revealed.revealedAt).toLocaleTimeString('en-IN')}
            </div>
          </div>
        </div>
      ) : (
        <form id="reveal-pii-id-form" onSubmit={handleSubmit} className="space-y-3">
          <div className="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-100">
            <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-amber-300" aria-hidden="true" />
            <span>
              Break-glass access is restricted to managers and owners. Never share
              unmasked ID numbers over unencrypted chat.
            </span>
          </div>
          <Field label="Reason for viewing full ID" required>
            <Textarea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. Daily police register / Form-C verification"
              minLength={5}
              required
            />
          </Field>
        </form>
      )}
    </Modal>
  );
}
