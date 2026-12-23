import { describe, expect, it } from 'vitest';
import { isDaypartActive } from './pos-cafe-ops.service.js';

describe('isDaypartActive', () => {
  it('matches standard intraday and overnight daypart windows', () => {
    expect(isDaypartActive('07:00:00', '11:00:00', '09:30')).toBe(true);
    expect(isDaypartActive('07:00:00', '11:00:00', '14:00')).toBe(false);
    expect(isDaypartActive('22:00:00', '02:00:00', '23:15')).toBe(true);
    expect(isDaypartActive('22:00:00', '02:00:00', '01:00')).toBe(true);
    expect(isDaypartActive('22:00:00', '02:00:00', '12:00')).toBe(false);
  });
});
