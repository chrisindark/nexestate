import type { PosCounterHotkeys } from '@nexestate/types';

export const POS_DOCUMENT_TOKENS = [
  '{DOC}',
  '{PREFIX}',
  '{TERMINAL}',
  '{FY}',
  '{FY_SHORT}',
  '{YYYY}',
  '{YY}',
  '{MM}',
  '{DD}',
  '{SEQ}',
] as const;

const TOKEN_SET = new Set<string>(POS_DOCUMENT_TOKENS);
const TEMPLATE_CHARS = /^[A-Za-z0-9_{}/.-]+$/;

export function getPosInvoiceTemplateError(
  template: string | null | undefined,
  customPrefix?: string | null,
): string | null {
  const trimmed = template?.trim();
  if (!trimmed) return null;
  if (!TEMPLATE_CHARS.test(trimmed)) {
    return 'Format template may only contain letters, numbers, and - _ / . separators plus {TOKENS}.';
  }
  const tokens = Array.from(trimmed.matchAll(/\{([^{}]*)\}/g), (m) => m[0]);
  const stripped = trimmed.replace(/\{[^{}]*\}/g, '');
  if (/[{}]/.test(stripped)) {
    return 'Format template has unmatched braces.';
  }
  for (const token of tokens) {
    if (!TOKEN_SET.has(token)) {
      return `Unknown format template token ${token}. Allowed: ${POS_DOCUMENT_TOKENS.join(' ')}.`;
    }
  }
  if (!trimmed.includes('{SEQ}')) {
    return 'Format template must include {SEQ} so each document number is unique.';
  }
  const prefix = customPrefix?.trim();
  if (prefix) {
    if (!trimmed.includes('{DOC}')) {
      return 'When a custom invoice prefix is set, the format template must include {DOC} so invoices, estimates, and credit notes never collide.';
    }
  } else if (
    !trimmed.includes('{DOC}') &&
    !trimmed.includes('{PREFIX}')
  ) {
    return 'Format template must include {DOC} or {PREFIX} to distinguish document types.';
  }
  return null;
}

/**
 * Normalizes a hotkey binding to the same canonical form the API stores
 * (modifier order Ctrl+Alt+Shift+Meta, uppercase single letters).
 * Returns null when the binding is not recognized.
 */
export function normalizePosHotkeyBinding(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const parts = trimmed.split('+').map((p) => p.trim());
  const keyToken = parts.pop() ?? '';
  if (!keyToken) return null;

  let key: string;
  if (/^F([1-9]|1[0-2])$/i.test(keyToken)) {
    key = keyToken.toUpperCase();
  } else if (
    keyToken.length === 1 &&
    /[\x21-\x7e]/.test(keyToken) &&
    keyToken !== '+'
  ) {
    key = /[a-z]/i.test(keyToken) ? keyToken.toUpperCase() : keyToken;
  } else if (
    [
      'Escape',
      'Enter',
      'Tab',
      'Space',
      'Backspace',
      'Delete',
      'ArrowUp',
      'ArrowDown',
      'ArrowLeft',
      'ArrowRight',
    ].some((name) => name.toLowerCase() === keyToken.toLowerCase())
  ) {
    key = keyToken.charAt(0).toUpperCase() + keyToken.slice(1).toLowerCase();
  } else {
    return null;
  }

  const modifiers = new Set<string>();
  for (const part of parts) {
    const lower = part.toLowerCase();
    if (lower === 'ctrl' || lower === 'control') modifiers.add('Ctrl');
    else if (lower === 'alt' || lower === 'option') modifiers.add('Alt');
    else if (lower === 'shift') modifiers.add('Shift');
    else if (lower === 'meta' || lower === 'cmd' || lower === 'command') {
      modifiers.add('Meta');
    } else {
      return null;
    }
  }
  return [
    ...['Ctrl', 'Alt', 'Shift', 'Meta'].filter((m) => modifiers.has(m)),
    key,
  ].join('+');
}

export function getDuplicatePosHotkeys(
  hotkeys: PosCounterHotkeys,
): Array<{ binding: string; actions: string[] }> {
  const byBinding = new Map<string, string[]>();
  for (const [action, raw] of Object.entries(hotkeys)) {
    if (typeof raw !== 'string' || !raw.trim()) continue;
    const normalized = normalizePosHotkeyBinding(raw);
    if (!normalized) continue;
    const list = byBinding.get(normalized) ?? [];
    list.push(action);
    byBinding.set(normalized, list);
  }
  return Array.from(byBinding.entries())
    .filter(([, actions]) => actions.length > 1)
    .map(([binding, actions]) => ({ binding, actions }));
}
