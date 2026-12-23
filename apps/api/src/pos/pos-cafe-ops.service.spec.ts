import { describe, expect, it } from 'vitest';
import { isDaypartActive, PosCafeOpsService } from './pos-cafe-ops.service.js';

describe('isDaypartActive', () => {
  it('matches standard intraday and overnight daypart windows', () => {
    expect(isDaypartActive('07:00:00', '11:00:00', '09:30')).toBe(true);
    expect(isDaypartActive('07:00:00', '11:00:00', '14:00')).toBe(false);
    expect(isDaypartActive('22:00:00', '02:00:00', '23:15')).toBe(true);
    expect(isDaypartActive('22:00:00', '02:00:00', '01:00')).toBe(true);
    expect(isDaypartActive('22:00:00', '02:00:00', '12:00')).toBe(false);
  });
});

describe('counter settings hotkey normalization', () => {
  it('normalizes valid bindings and rejects unknown keys', () => {
    expect(PosCafeOpsService.normalizeHotkeyBinding(' ctrl+k ')).toBe('Ctrl+K');
    expect(PosCafeOpsService.normalizeHotkeyBinding('f2')).toBe('F2');
    expect(PosCafeOpsService.normalizeHotkeyBinding('?')).toBe('?');
    expect(PosCafeOpsService.normalizeHotkeyBinding('Shift+?')).toBe('Shift+?');
    expect(PosCafeOpsService.normalizeHotkeyBinding('Ctrl+Alt+Delete')).toBe(
      'Ctrl+Alt+Delete',
    );
    expect(PosCafeOpsService.normalizeHotkeyBinding('Hyper+K')).toBeNull();
    expect(PosCafeOpsService.normalizeHotkeyBinding('F13')).toBeNull();
    expect(PosCafeOpsService.normalizeHotkeyBinding('Ctrl+')).toBeNull();
  });
});
