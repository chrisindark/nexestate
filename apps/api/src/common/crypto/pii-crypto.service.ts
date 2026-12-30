import crypto from 'node:crypto';
import {
  Injectable,
  Logger,
  OnModuleInit,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  AppConfigService,
  DEV_PII_ENCRYPTION_KEY,
} from '../../config/configuration.js';

export interface EncryptedIdProof {
  encrypted: string;
  masked: string;
  hash: string;
  last4: string;
  keyVersion: number;
}

const PAN_RE = /^[A-Z]{5}\d{4}[A-Z]$/;
const AADHAAR_RE = /^\d{12}$/;
const ENC_PREFIX = 'enc:v1:';

export function normalizeIdValue(raw: string): string {
  return raw.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
}

export function maskIdProofValue(
  raw: string,
  idProofType?: string | null,
): string {
  const cleaned = normalizeIdValue(raw);
  if (!cleaned) return '••••';

  const typeLower = (idProofType ?? '').trim().toLowerCase();
  const last4 = cleaned.length >= 4 ? cleaned.slice(-4) : cleaned.slice(-2);

  if (
    AADHAAR_RE.test(cleaned) ||
    typeLower.includes('aadhaar') ||
    typeLower.includes('aadhar')
  ) {
    return `XXXX-XXXX-${cleaned.slice(-4)}`;
  }

  if (PAN_RE.test(cleaned) || typeLower === 'pan') {
    if (cleaned.length === 10) {
      return `${cleaned.slice(0, 2)}•••••${cleaned.slice(-3)}`;
    }
    return `••••••${last4}`;
  }

  if (cleaned.length <= 4) {
    return `••${cleaned.slice(-1)}`;
  }

  const hiddenCount = Math.min(8, Math.max(4, cleaned.length - 4));
  return `${'•'.repeat(hiddenCount)}${last4}`;
}

export function computePayloadHash(payload: unknown): string {
  return crypto
    .createHash('sha256')
    .update(JSON.stringify(payload))
    .digest('hex');
}

/**
 * Application-level envelope encryption & blind indexing for sensitive
 * government ID proof numbers (PAN, Aadhaar, Passport, DL, Voter ID).
 *
 * Uses AES-256-GCM for confidentiality + integrity and a separate
 * domain-separated HMAC-SHA256 subkey for deterministic exact-match lookup.
 * Mirrors the vetted crypto convention in TwoFactorService.
 */
@Injectable()
export class PiiCryptoService implements OnModuleInit {
  private readonly logger = new Logger(PiiCryptoService.name);
  private readonly encryptionKey: crypto.KeyObject;
  private readonly blindIndexKey: Uint8Array;
  private readonly keyVersion: number;
  private readonly rawSecret: string;

  constructor(private readonly config: AppConfigService) {
    const cfg = this.config.get('security', { infer: true });
    this.rawSecret = cfg.piiEncryptionKey;
    this.keyVersion = cfg.piiKeyVersion;
    this.encryptionKey = crypto.createSecretKey(
      crypto.scryptSync(this.rawSecret, 'nexestate-pii-enc-v1', 32),
    );
    this.blindIndexKey = crypto.scryptSync(
      this.rawSecret,
      'nexestate-pii-hash-v1',
      32,
    );
  }

  onModuleInit(): void {
    if (
      this.config.get('app.isProduction', { infer: true }) &&
      this.rawSecret === DEV_PII_ENCRYPTION_KEY
    ) {
      this.logger.error(
        'PII_ENCRYPTION_KEY is unset in production; set a long random value before storing customer ID numbers.',
      );
    }
  }

  encryptId(raw: string, idProofType?: string | null): EncryptedIdProof {
    const trimmed = raw.trim();
    const normalized = normalizeIdValue(trimmed);
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', this.encryptionKey, iv);
    const payload = Buffer.concat([
      cipher.update(trimmed, 'utf8'),
      cipher.final(),
    ]);
    const encrypted = `${ENC_PREFIX}${[
      iv.toString('base64url'),
      cipher.getAuthTag().toString('base64url'),
      payload.toString('base64url'),
    ].join('.')}`;

    return {
      encrypted,
      masked: maskIdProofValue(trimmed, idProofType),
      hash: this.hashForLookup(normalized),
      last4: normalized.length >= 4 ? normalized.slice(-4) : normalized,
      keyVersion: this.keyVersion,
    };
  }

  decryptId(ciphertext: string): string {
    const body = ciphertext.startsWith(ENC_PREFIX)
      ? ciphertext.slice(ENC_PREFIX.length)
      : ciphertext;
    const [ivPart, tagPart, payloadPart] = body.split('.');
    if (!ivPart || !tagPart || !payloadPart) {
      throw new ServiceUnavailableException(
        'Stored ID proof ciphertext is unreadable.',
      );
    }
    try {
      const decipher = crypto.createDecipheriv(
        'aes-256-gcm',
        this.encryptionKey,
        Buffer.from(ivPart, 'base64url'),
      );
      decipher.setAuthTag(Buffer.from(tagPart, 'base64url'));
      return Buffer.concat([
        decipher.update(Buffer.from(payloadPart, 'base64url')),
        decipher.final(),
      ]).toString('utf8');
    } catch {
      throw new ServiceUnavailableException(
        'Stored ID proof ciphertext could not be decrypted.',
      );
    }
  }

  hashForLookup(raw: string): string {
    const normalized = normalizeIdValue(raw);
    return crypto
      .createHmac('sha256', this.blindIndexKey)
      .update(normalized)
      .digest('hex');
  }

  mask(raw: string, idProofType?: string | null): string {
    return maskIdProofValue(raw, idProofType);
  }
}
