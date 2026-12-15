import { describe, expect, it } from 'vitest';
import { buildContentSecurityPolicy } from '@/lib/csp';

const productionOptions = {
  apiUrl: 'https://api.nexestate.example',
  supabaseUrl: 'https://project.supabase.co',
  sentryDsn: 'https://public-key@o123.ingest.sentry.io/456',
  proxyApi: true,
  isDevelopment: false,
};

function directives(policy: string): Map<string, string[]> {
  return new Map(
    policy
      .split(';')
      .filter(Boolean)
      .map((entry) => {
        const [name, ...values] = entry.trim().split(' ');
        return [name, values];
      }),
  );
}

describe('buildContentSecurityPolicy', () => {
  it('locks down framing, objects, and the base URI', () => {
    const policy = directives(buildContentSecurityPolicy(productionOptions));
    expect(policy.get('default-src')).toEqual(["'self'"]);
    expect(policy.get('frame-ancestors')).toEqual(["'none'"]);
    expect(policy.get('frame-src')).toEqual(["'none'"]);
    expect(policy.get('object-src')).toEqual(["'none'"]);
    expect(policy.get('base-uri')).toEqual(["'self'"]);
    expect(policy.get('form-action')).toEqual(["'self'"]);
  });

  it('allows inline Next.js bootstrap code without eval in production', () => {
    const policy = directives(buildContentSecurityPolicy(productionOptions));
    expect(policy.get('script-src')).toEqual(["'self'", "'unsafe-inline'"]);
    expect(policy.get('style-src')).toEqual(["'self'", "'unsafe-inline'"]);
  });

  it('allows only the Supabase and Sentry origins it actually uses', () => {
    const policy = directives(buildContentSecurityPolicy(productionOptions));
    expect(policy.get('connect-src')).toEqual([
      "'self'",
      'https://project.supabase.co',
      'https://o123.ingest.sentry.io',
    ]);
  });

  it('adds the API origin only when browser calls bypass the same-origin proxy', () => {
    const direct = directives(
      buildContentSecurityPolicy({ ...productionOptions, proxyApi: false }),
    );
    expect(direct.get('connect-src')).toContain(
      'https://api.nexestate.example',
    );

    const proxied = directives(buildContentSecurityPolicy(productionOptions));
    expect(proxied.get('connect-src')).not.toContain(
      'https://api.nexestate.example',
    );
  });

  it('ignores blank or non-HTTP configuration values', () => {
    const policy = directives(
      buildContentSecurityPolicy({
        apiUrl: 'not a url',
        supabaseUrl: 'javascript:alert(1)',
        sentryDsn: '   ',
        proxyApi: false,
        isDevelopment: false,
      }),
    );
    expect(policy.get('connect-src')).toEqual(["'self'"]);
  });

  it('deduplicates an origin shared by more than one service', () => {
    const policy = directives(
      buildContentSecurityPolicy({
        ...productionOptions,
        supabaseUrl: 'https://project.supabase.co',
        sentryDsn: 'https://project.supabase.co/1',
      }),
    );
    expect(
      policy
        .get('connect-src')
        ?.filter((origin) => origin === 'https://project.supabase.co'),
    ).toHaveLength(1);
  });

  it('permits eval and websockets only in development', () => {
    const policy = directives(
      buildContentSecurityPolicy({ ...productionOptions, isDevelopment: true }),
    );
    expect(policy.get('script-src')).toContain("'unsafe-eval'");
    expect(policy.get('connect-src')).toEqual(
      expect.arrayContaining(['ws:', 'wss:']),
    );

    const production = directives(
      buildContentSecurityPolicy(productionOptions),
    );
    expect(production.get('script-src')).not.toContain("'unsafe-eval'");
    expect(production.get('connect-src')).not.toContain('ws:');
  });
});
