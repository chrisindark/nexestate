import type { INestApplication } from '@nestjs/common';
import { Logger } from '@nestjs/common';

const PROCESS_LISTENERS_KEY = Symbol.for(
  'nexestate.api.processErrorListenersRegistered',
);

export interface ProcessListenerOptions {
  exitOnUncaught?: boolean;
  shutdownTimeoutMs?: number;
}

export function registerProcessListeners(
  app: INestApplication,
  options: ProcessListenerOptions = {},
): void {
  const globalStore = globalThis as Record<symbol, boolean | undefined>;
  if (globalStore[PROCESS_LISTENERS_KEY]) {
    return;
  }
  globalStore[PROCESS_LISTENERS_KEY] = true;

  const logger = new Logger('Process');
  const exitOnUncaught = options.exitOnUncaught ?? true;
  const shutdownTimeoutMs = options.shutdownTimeoutMs ?? 5000;

  process.on('unhandledRejection', (reason: unknown) => {
    const message = reason instanceof Error ? reason.message : String(reason);
    logger.error(
      `Unhandled promise rejection: ${message}`,
      reason instanceof Error ? reason.stack : undefined,
    );
  });

  process.on('uncaughtException', (error: Error, origin: string) => {
    logger.fatal(
      `Uncaught exception (${origin}): ${error.message}`,
      error.stack,
    );

    if (!exitOnUncaught) {
      return;
    }

    const forceTimer = setTimeout(() => {
      process.exit(1);
    }, shutdownTimeoutMs);
    forceTimer.unref();

    void app
      .close()
      .catch((closeErr: unknown) => {
        logger.error(
          `Error closing application during uncaughtException shutdown: ${
            closeErr instanceof Error ? closeErr.message : String(closeErr)
          }`,
        );
      })
      .finally(() => {
        clearTimeout(forceTimer);
        process.exit(1);
      });
  });
}
