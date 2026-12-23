export interface PosHotkeyEventLike {
  key: string;
  altKey: boolean;
  ctrlKey: boolean;
  shiftKey: boolean;
  metaKey: boolean;
}

const NAMED_ALIASES: Record<string, string[]> = {
  escape: ['escape', 'esc'],
  enter: ['enter'],
  tab: ['tab'],
  space: [' ', 'space', 'spacebar'],
  backspace: ['backspace'],
  delete: ['delete', 'del'],
  arrowup: ['arrowup', 'up'],
  arrowdown: ['arrowdown', 'down'],
  arrowleft: ['arrowleft', 'left'],
  arrowright: ['arrowright', 'right'],
};

/**
 * Matches a keyboard event against a binding like "F2", "?", "Ctrl+K", or
 * "Ctrl+Shift+P". Modifiers are matched exactly (meta/alt/ctrl always, shift
 * for function keys and letters) so extra held modifiers do not trigger
 * unrelated actions.
 */
export function matchesPosHotkey(
  e: PosHotkeyEventLike,
  binding: string | null | undefined,
): boolean {
  const trimmed = binding?.trim();
  if (!trimmed) return false;
  const parts = trimmed.split('+').map((p) => p.trim());
  const keyToken = parts.pop() ?? '';
  if (!keyToken) return false;

  let needAlt = false;
  let needCtrl = false;
  let needShift = false;
  let needMeta = false;
  for (const part of parts) {
    const lower = part.toLowerCase();
    if (lower === 'alt' || lower === 'option') needAlt = true;
    else if (lower === 'ctrl' || lower === 'control') needCtrl = true;
    else if (lower === 'shift') needShift = true;
    else if (lower === 'meta' || lower === 'cmd' || lower === 'command') {
      needMeta = true;
    } else {
      return false;
    }
  }
  if (
    needAlt !== e.altKey ||
    needCtrl !== e.ctrlKey ||
    needMeta !== e.metaKey
  ) {
    return false;
  }

  const target = keyToken.toLowerCase();
  const eventKey = e.key.toLowerCase();
  const aliases = NAMED_ALIASES[target];
  const keyMatches = aliases
    ? aliases.includes(eventKey)
    : eventKey === target;
  if (!keyMatches) return false;

  // Letters and named/function keys require exact Shift state. Printable
  // punctuation such as "?" inherently arrives with Shift held, so do not
  // reject it when the binding itself is the resulting character.
  const isAlpha = /^[a-z]$/i.test(keyToken);
  const isNamed = Boolean(aliases) || /^f([1-9]|1[0-2])$/i.test(keyToken);
  const isPrintableSymbol =
    keyToken.length === 1 && !isAlpha && /[\x21-\x7e]/.test(keyToken);
  if (isAlpha || isNamed || !isPrintableSymbol) {
    return needShift === e.shiftKey;
  }
  return true;
}
