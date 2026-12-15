import * as Sentry from '@sentry/nextjs';
import { browserSentryOptions, resolveSentryDsn } from './lib/sentry';

const dsn = resolveSentryDsn(
  process.env.NEXT_PUBLIC_SENTRY_DSN,
  process.env.NEXT_PUBLIC_SENTRY_ENABLED,
);

if (dsn) {
  Sentry.init(browserSentryOptions(dsn));
}

export const onRouterTransitionStart = Sentry.captureRouterTransitionStart;
