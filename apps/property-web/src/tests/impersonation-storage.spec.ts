import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  IMPERSONATION_STORAGE_KEY,
  clearStoredImpersonationId,
  readStoredImpersonationId,
  writeStoredImpersonationId,
} from '../../../../packages/auth/src/impersonation';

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

describe('impersonation localStorage persistence', () => {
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

  it('stores and reads impersonation id in localStorage across tabs', () => {
    writeStoredImpersonationId('imp-123');

    expect(window.localStorage.getItem(IMPERSONATION_STORAGE_KEY)).toBe('imp-123');
    expect(window.sessionStorage.getItem(IMPERSONATION_STORAGE_KEY)).toBeNull();
    expect(readStoredImpersonationId()).toBe('imp-123');
  });

  it('migrates legacy sessionStorage impersonation id into localStorage', () => {
    window.sessionStorage.setItem(IMPERSONATION_STORAGE_KEY, 'imp-legacy');

    expect(readStoredImpersonationId()).toBe('imp-legacy');
    expect(window.localStorage.getItem(IMPERSONATION_STORAGE_KEY)).toBe('imp-legacy');
    expect(window.sessionStorage.getItem(IMPERSONATION_STORAGE_KEY)).toBeNull();
  });

  it('clears both localStorage and sessionStorage on clearStoredImpersonationId', () => {
    window.localStorage.setItem(IMPERSONATION_STORAGE_KEY, 'imp-123');
    window.sessionStorage.setItem(IMPERSONATION_STORAGE_KEY, 'imp-123');

    clearStoredImpersonationId();

    expect(window.localStorage.getItem(IMPERSONATION_STORAGE_KEY)).toBeNull();
    expect(window.sessionStorage.getItem(IMPERSONATION_STORAGE_KEY)).toBeNull();
  });
});
