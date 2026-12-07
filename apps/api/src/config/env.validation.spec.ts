import { describe, expect, it } from 'vitest';
import { validateEnv } from './env.validation.js';

describe('validateEnv', () => {
  it('accepts empty environment and empty string overrides', () => {
    expect(validateEnv({})).toEqual({});
    expect(
      validateEnv({
        PORT: '',
        SIGNUP_GATE_MODE: '',
        SUPABASE_URL: '',
      }),
    ).toEqual({
      PORT: '',
      SIGNUP_GATE_MODE: '',
      SUPABASE_URL: '',
    });
  });

  it('accepts valid typed env overrides', () => {
    const valid = {
      PORT: '4000',
      THROTTLE_TTL_MS: '60000',
      THROTTLE_LIMIT: '120',
      SIGNUP_GATE_MODE: 'invite_only',
      SUPABASE_URL: 'http://localhost:54321',
      APP_URL: 'https://nexestate.example.com',
    };
    expect(validateEnv(valid)).toEqual(valid);
  });

  it('rejects malformed port, gate mode, or URL values', () => {
    expect(() => validateEnv({ PORT: 'abc' })).toThrow(
      /Invalid environment configuration/,
    );
    expect(() => validateEnv({ PORT: '70000' })).toThrow(
      /Invalid environment configuration/,
    );
    expect(() => validateEnv({ SIGNUP_GATE_MODE: 'bogus' })).toThrow(
      /Invalid environment configuration/,
    );
    expect(() => validateEnv({ SUPABASE_URL: 'not-a-url' })).toThrow(
      /Invalid environment configuration/,
    );
  });
});
