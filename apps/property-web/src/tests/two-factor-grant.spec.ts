import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  TWO_FACTOR_GRANT_STORAGE_KEY,
  clearTwoFactorGrant,
  getTwoFactorGrant,
  setTwoFactorGrant,
} from '@/lib/two-factor-grant';

function makeJwtWithExp(expSeconds: number): string {
  const encode = (obj: Record<string, unknown>) =>
    Buffer.from(JSON.stringify(obj)).toString('base64url');
  return `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ sub: 'u1', exp: expSeconds })}.sig`;
}

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, value);
    },
  };
}

describe('two-factor grant localStorage persistence', () => {
  const originalWindow = globalThis.window;

  beforeEach(() => {
    const localStorage = createMemoryStorage();
    const sessionStorage = createMemoryStorage();
    Object.defineProperty(globalThis, 'window', {
      value: { localStorage, sessionStorage },
      configurable: true,
      writable: true,
    });
  });

  afterEach(() => {
    if (originalWindow === undefined) {
      delete (globalThis as { window?: Window }).window;
    } else {
      Object.defineProperty(globalThis, 'window', {
        value: originalWindow,
        configurable: true,
        writable: true,
      });
    }
  });

  it('stores and retrieves valid grants from localStorage across tabs', () => {
    const futureExp = Math.floor(Date.now() / 1000) + 7 * 24 * 60 * 60;
    const token = makeJwtWithExp(futureExp);

    setTwoFactorGrant(token);

    expect(window.localStorage.getItem(TWO_FACTOR_GRANT_STORAGE_KEY)).toBe(token);
    expect(window.sessionStorage.getItem(TWO_FACTOR_GRANT_STORAGE_KEY)).toBeNull();
    expect(getTwoFactorGrant()).toBe(token);
  });

  it('migrates a valid legacy sessionStorage token into localStorage', () => {
    const futureExp = Math.floor(Date.now() / 1000) + 3600;
    const token = makeJwtWithExp(futureExp);
    window.sessionStorage.setItem(TWO_FACTOR_GRANT_STORAGE_KEY, token);

    expect(getTwoFactorGrant()).toBe(token);
    expect(window.localStorage.getItem(TWO_FACTOR_GRANT_STORAGE_KEY)).toBe(token);
    expect(window.sessionStorage.getItem(TWO_FACTOR_GRANT_STORAGE_KEY)).toBeNull();
  });

  it('clears expired tokens automatically instead of returning stale grants', () => {
    const pastExp = Math.floor(Date.now() / 1000) - 60;
    const expired = makeJwtWithExp(pastExp);
    window.localStorage.setItem(TWO_FACTOR_GRANT_STORAGE_KEY, expired);

    expect(getTwoFactorGrant()).toBeNull();
    expect(window.localStorage.getItem(TWO_FACTOR_GRANT_STORAGE_KEY)).toBeNull();
  });

  it('clears both localStorage and sessionStorage on clearTwoFactorGrant', () => {
    const futureExp = Math.floor(Date.now() / 1000) + 3600;
    const token = makeJwtWithExp(futureExp);
    window.localStorage.setItem(TWO_FACTOR_GRANT_STORAGE_KEY, token);
    window.sessionStorage.setItem(TWO_FACTOR_GRANT_STORAGE_KEY, token);

    clearTwoFactorGrant();

    expect(window.localStorage.getItem(TWO_FACTOR_GRANT_STORAGE_KEY)).toBeNull();
    expect(window.sessionStorage.getItem(TWO_FACTOR_GRANT_STORAGE_KEY)).toBeNull();
  });
});
