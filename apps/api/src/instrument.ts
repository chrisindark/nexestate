import * as Sentry from '@sentry/nestjs';
import {
  readSentryDsn,
  resolveErrorsSampleRate,
  resolveTracesSampleRate,
  scrubSentryEvent,
} from './common/sentry.js';

const dsn = readSentryDsn();

// Import this module first from app.factory.ts so Sentry can instrument the
// modules that follow. With no DSN (or SENTRY_ENABLED=false) nothing is sent.
if (dsn) {
  Sentry.init({
    dsn,
    includeServerName: false,
    sampleRate: resolveErrorsSampleRate(),
    tracesSampleRate: resolveTracesSampleRate(),
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
      databaseQueryData: false,
      stackFrameVariables: false,
    },
    beforeSend: (event) => scrubSentryEvent(event),
  });
}
