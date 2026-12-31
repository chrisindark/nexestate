import { ServiceUnavailableException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import type { AppConfigService } from '../../config/configuration.js';
import { maskIdProofValue, PiiCryptoService } from './pii-crypto.service.js';

function makeService(secret = 'test-pii-secret-key-at-least-32-chars!!') {
  const config = {
    get: (key: string) => {
      if (key === 'security') {
        return { piiEncryptionKey: secret, piiKeyVersion: 1 };
      }
      if (key === 'app.isProduction') return false;
      return undefined;
    },
  } as unknown as AppConfigService;
  return new PiiCryptoService(config);
}

describe('PiiCryptoService', () => {
  it('encrypts and decrypts government ID numbers with versioned AES-256-GCM', () => {
    const svc = makeService();
    const res = svc.encryptId('ABCDE1234F', 'PAN');
    expect(res.encrypted.startsWith('enc:v1:')).toBe(true);
    expect(res.encrypted).not.toContain('ABCDE1234F');
    expect(res.masked).toBe('AB•••••34F');
    expect(res.last4).toBe('234F');
    expect(res.keyVersion).toBe(1);
    expect(svc.decryptId(res.encrypted)).toBe('ABCDE1234F');
  });

  it('produces unique ciphertexts per call but deterministic normalized blind hashes', () => {
    const svc = makeService();
    const a = svc.encryptId('2345 6789 4821', 'Aadhaar');
    const b = svc.encryptId('234567894821', 'Aadhaar');
    expect(a.encrypted).not.toBe(b.encrypted);
    expect(a.hash).toBe(b.hash);
    expect(svc.hashForLookup('2345-6789-4821')).toBe(a.hash);
  });

  it('rejects tampered ciphertext and mismatched decryption keys', () => {
    const svc = makeService('key-one-secret-value-at-least-32-chars!');
    const other = makeService('key-two-secret-value-at-least-32-chars!');
    const res = svc.encryptId('Z9876543', 'Passport');

    expect(() => other.decryptId(res.encrypted)).toThrow(
      ServiceUnavailableException,
    );
    const parts = res.encrypted.split('.');
    const tampered = Buffer.from(parts[2], 'base64url');
    tampered[0] ^= 0xff;
    parts[2] = tampered.toString('base64url');
    expect(() => svc.decryptId(parts.join('.'))).toThrow(
      ServiceUnavailableException,
    );
  });

  it('masks Aadhaar, PAN, passport, and short ID values cleanly', () => {
    expect(maskIdProofValue('2345 6789 4821', 'Aadhaar')).toBe(
      'XXXX-XXXX-4821',
    );
    expect(maskIdProofValue('ABCDE1234F', 'PAN')).toBe('AB•••••34F');
    expect(maskIdProofValue('M8765432', 'Passport')).toBe('••••5432');
    expect(maskIdProofValue('123', 'Other')).toBe('••3');
  });
});
