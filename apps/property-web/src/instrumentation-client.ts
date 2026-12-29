import * as Sentry from '@sentry/nextjs';
import { publicEnv } from './lib/env';
import { browserSentryOptions, resolveSentryDsn } from './lib/sentry';

const dsn = resolveSentryDsn(
  publicEnv.NEXT_PUBLIC_SENTRY_DSN,
  publicEnv.NEXT_PUBLIC_SENTRY_ENABLED,
);

if (dsn) {
  Sentry.init(browserSentryOptions(dsn));
}

export const onRouterTransitionStart = Sentry.captureRouterTransitionStart;
