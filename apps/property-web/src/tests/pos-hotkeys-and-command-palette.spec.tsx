import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import {
  CommandPalette,
  DEFAULT_POS_HOTKEYS,
  PosHotkeysModal,
  getCategoryLabel,
  getDuplicatePosHotkeys,
  getPosInvoiceTemplateError,
  matchesPosHotkey,
  normalizePosHotkeyBinding,
} from '@nexestate/pos-ui';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => '/dashboard',
}));

describe('POS counter settings, hotkeys, and command palette UI helpers', () => {
  it('uses collision-free default POS hotkeys (does not collide with F9 Cash / F10 UPI)', () => {
    expect(DEFAULT_POS_HOTKEYS.focusSearch).toBe('F2');
    expect(DEFAULT_POS_HOTKEYS.holdOrder).toBe('F4');
    expect(DEFAULT_POS_HOTKEYS.clearCart).toBe('F7');
    expect(DEFAULT_POS_HOTKEYS.checkout).toBe('F8');
    expect(DEFAULT_POS_HOTKEYS.showHelp).toBe('?');
    expect(Object.values(DEFAULT_POS_HOTKEYS)).not.toContain('F9');
    expect(Object.values(DEFAULT_POS_HOTKEYS)).not.toContain('F10');
  });

  it('renders PosHotkeysModal dialog markup cleanly when closed', () => {
    const html = renderToStaticMarkup(
      <PosHotkeysModal
        open={false}
        onClose={vi.fn()}
        hotkeys={DEFAULT_POS_HOTKEYS}
      />,
    );
    expect(html).toContain('POS Keyboard Shortcuts');
    expect(html).toContain('<dialog');
    expect(html).not.toContain(' open=');
    expect(html).toContain('F7');
    expect(html).toContain('F9');
    expect(html).toContain('F10');
  });

  it('maps universal search result categories to human labels', () => {
    expect(getCategoryLabel('property')).toBe('Property');
    expect(getCategoryLabel('lodge_reservation')).toBe('Reservation');
    expect(getCategoryLabel('maintenance_ticket')).toBe('Ticket');
    expect(getCategoryLabel('product')).toBe('Product');
  });

  it('matches hotkeys with exact modifiers and supports Shift-generated symbols like ?', () => {
    const base = {
      key: '?',
      altKey: false,
      ctrlKey: false,
      shiftKey: true,
      metaKey: false,
    };
    expect(matchesPosHotkey(base, '?')).toBe(true);
    expect(matchesPosHotkey({ ...base, metaKey: true }, '?')).toBe(false);
    expect(matchesPosHotkey({ ...base, key: 'F2', shiftKey: false }, 'F2')).toBe(true);
    expect(matchesPosHotkey({ ...base, key: 'F2', metaKey: true, shiftKey: false }, 'F2')).toBe(false);
    expect(
      matchesPosHotkey(
        { key: 'k', altKey: false, ctrlKey: true, shiftKey: true, metaKey: false },
        'Ctrl+K',
      ),
    ).toBe(false);
    expect(
      matchesPosHotkey(
        { key: 'k', altKey: false, ctrlKey: true, shiftKey: true, metaKey: false },
        'Ctrl+Shift+K',
      ),
    ).toBe(true);
  });

  it('normalizes and flags duplicate hotkeys and emits clear format-template errors', () => {
    expect(normalizePosHotkeyBinding(' ctrl+k ')).toBe('Ctrl+K');
    expect(normalizePosHotkeyBinding('Hyper+K')).toBeNull();
    const duplicates = getDuplicatePosHotkeys({
      ...DEFAULT_POS_HOTKEYS,
      holdOrder: 'f2',
    });
    expect(duplicates).toEqual([
      { binding: 'F2', actions: ['focusSearch', 'holdOrder'] },
    ]);
    expect(getPosInvoiceTemplateError('{PREFIX}/{BOGUS}/{SEQ}', null)).toContain(
      'Unknown',
    );
    expect(getPosInvoiceTemplateError('{SEQ}', 'CAFE')).toContain('{DOC}');
    expect(getPosInvoiceTemplateError('{PREFIX}/{FY_SHORT}/{SEQ}', null)).toBeNull();
  });

  it('renders the command palette combobox with dynamic ARIA state and option ids', () => {
    const html = renderToStaticMarkup(
      <CommandPalette
        open
        onClose={vi.fn()}
        quickLinks={[
          {
            id: 'create:/rent?new=payment',
            label: 'Record rent payment',
            href: '/rent?new=payment',
          },
        ]}
      />,
    );
    expect(html).toContain('role="combobox"');
    expect(html).toContain('aria-autocomplete="list"');
    expect(html).toContain('aria-controls="command-palette-results"');
    expect(html).toContain('id="command-palette-option-0"');
    expect(html).toContain('aria-activedescendant="command-palette-option-0"');
    expect(html).toContain('Record rent payment');
  });
});
