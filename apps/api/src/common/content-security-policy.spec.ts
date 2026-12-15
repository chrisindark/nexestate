import { describe, expect, it } from 'vitest';
import { buildApiContentSecurityPolicy } from './content-security-policy.js';

describe('buildApiContentSecurityPolicy', () => {
  it('denies all content sources when Swagger UI is disabled', () => {
    const policy = buildApiContentSecurityPolicy(false);
    expect(policy.defaultSrc).toEqual(["'none'"]);
    expect(policy.objectSrc).toEqual(["'none'"]);
    expect(policy.frameAncestors).toEqual(["'none'"]);
    expect(policy.baseUri).toEqual(["'none'"]);
    expect(policy.formAction).toEqual(["'none'"]);
    expect(policy.scriptSrc).toBeUndefined();
  });

  it('allows only self-hosted Swagger UI assets when docs are enabled', () => {
    const policy = buildApiContentSecurityPolicy(true);
    expect(policy.defaultSrc).toEqual(["'self'"]);
    expect(policy.scriptSrc).toEqual(["'self'", "'unsafe-inline'"]);
    expect(policy.styleSrc).toEqual(["'self'", "'unsafe-inline'"]);
    expect(policy.imgSrc).toEqual(["'self'", 'data:']);
    expect(policy.connectSrc).toEqual(["'self'"]);
    expect(policy.objectSrc).toEqual(["'none'"]);
  });
});
