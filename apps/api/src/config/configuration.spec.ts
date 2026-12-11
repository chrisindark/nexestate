import { describe, expect, it } from 'vitest';
import { resolveJwtIssuer } from './configuration.js';

const project = 'https://project.supabase.co';

describe('resolveJwtIssuer', () => {
  it('derives the Supabase issuer from the Supabase URL', () => {
    expect(resolveJwtIssuer('', project, undefined)).toBe(`${project}/auth/v1`);
    expect(resolveJwtIssuer('', `${project}/`, undefined)).toBe(
      `${project}/auth/v1`,
    );
  });

  it('derives the issuer from the JWKS URL', () => {
    expect(
      resolveJwtIssuer(
        `${project}/auth/v1/.well-known/jwks.json`,
        '',
        undefined,
      ),
    ).toBe(`${project}/auth/v1`);
  });

  it('prefers an explicit issuer and strips trailing slashes', () => {
    expect(
      resolveJwtIssuer(
        `${project}/auth/v1/.well-known/jwks.json`,
        project,
        'https://auth.example.com/auth/v1/',
      ),
    ).toBe('https://auth.example.com/auth/v1');
  });

  it('returns undefined when nothing can be derived', () => {
    expect(
      resolveJwtIssuer('https://jwks.example.com/keys', '', undefined),
    ).toBeUndefined();
    expect(resolveJwtIssuer('', '', '   ')).toBeUndefined();
  });
});
