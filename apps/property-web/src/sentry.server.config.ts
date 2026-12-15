import * as Sentry from '@sentry/nextjs';
import { resolveSentryDsn, serverSentryOptions } from './lib/sentry';

const dsn = resolveSentryDsn(process.env.SENTRY_DSN, process.env.SENTRY_ENABLED);

if (dsn) {
  Sentry.init(serverSentryOptions(dsn));
}
