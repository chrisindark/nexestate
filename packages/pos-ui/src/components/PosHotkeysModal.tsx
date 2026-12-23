'use client';

import React from 'react';
import type { PosCounterHotkeys } from '@nexestate/types';
import { Button, Modal } from '@nexestate/ui';

export const DEFAULT_POS_HOTKEYS: PosCounterHotkeys = {
  focusSearch: 'F2',
  holdOrder: 'F4',
  clearCart: 'F7',
  checkout: 'F8',
  showHelp: '?',
};

export interface PosHotkeysModalProps {
  open: boolean;
  onClose: () => void;
  hotkeys: PosCounterHotkeys;
}

export function PosHotkeysModal({
  open,
  onClose,
  hotkeys,
}: PosHotkeysModalProps) {
  const rows: Array<{ label: string; keyLabel: string; note?: string }> = [
    { label: 'Focus barcode / item search', keyLabel: hotkeys.focusSearch },
    { label: 'Hold / park current bill', keyLabel: hotkeys.holdOrder },
    { label: 'Clear current cart', keyLabel: hotkeys.clearCart },
    { label: 'Open payment / checkout modal', keyLabel: hotkeys.checkout },
    { label: 'Show this cheat sheet', keyLabel: hotkeys.showHelp },
    { label: 'Instant Cash checkout (default)', keyLabel: 'F9' },
    { label: 'Instant UPI checkout (default)', keyLabel: 'F10' },
    { label: 'Dismiss dropdown / refocus scanner', keyLabel: 'Esc' },
  ];

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="POS Keyboard Shortcuts"
      description="Customize hotkey bindings anytime in POS Operations."
      size="sm"
      footer={
        <Button type="button" variant="secondary" size="sm" onClick={onClose}>
          Close
        </Button>
      }
    >
      <div className="divide-y divide-zinc-800/80 rounded-xl border border-zinc-800 bg-zinc-950/60">
        {rows.map((row) => (
          <div
            key={row.label}
            className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs"
          >
            <span className="text-zinc-200">{row.label}</span>
            <kbd className="rounded-md border border-zinc-700 bg-zinc-900 px-2 py-0.5 font-mono text-[11px] font-semibold text-emerald-300">
              {row.keyLabel}
            </kbd>
          </div>
        ))}
      </div>
    </Modal>
  );
}
