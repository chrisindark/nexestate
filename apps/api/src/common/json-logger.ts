import type { LoggerService } from '@nestjs/common';
import { getRequestContext } from './request-context.js';

export type StructuredLogLevel = 'debug' | 'info' | 'warn' | 'error' | 'fatal';

export interface JsonLoggerOptions {
  service?: string;
  environment?: string;
  level?: string;
  now?: () => Date;
  writeLine?: (level: StructuredLogLevel, line: string) => void;
}

const LEVEL_WEIGHTS: Record<StructuredLogLevel, number> = {
  debug: 20,
  info: 30,
  warn: 40,
  error: 50,
  fatal: 60,
};

const LEVEL_ALIASES: Record<string, StructuredLogLevel | 'silent'> = {
  debug: 'debug',
  verbose: 'debug',
  trace: 'debug',
  info: 'info',
  log: 'info',
  warn: 'warn',
  warning: 'warn',
  error: 'error',
  fatal: 'fatal',
  silent: 'silent',
};

const SENSITIVE_KEY_RE =
  /(authorization|cookie|password|passwd|secret|token|api[_-]?key|signature|credential)/i;

const SENSITIVE_STRING_PATTERNS: ReadonlyArray<[RegExp, string]> = [
  [/\bBearer\s+[A-Za-z0-9\-._~+/]+=*/gi, 'Bearer [REDACTED]'],
  [
    /([?&](?:token|access_token|refresh_token|api_key|apikey|secret|password|passwd)=)[^&\s]+/gi,
    '$1[REDACTED]',
  ],
  [
    /((?:postgres(?:ql)?|redis|rediss):\/\/[^:\s/]+:)[^@\s/]+(@)/gi,
    '$1[REDACTED]$2',
  ],
  [/\b[A-Z]{5}\d{4}[A-Z]\b/g, '[PAN_REDACTED]'],
  [/\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/g, '[AADHAAR_REDACTED]'],
];

export function redactLogString(text: string): string {
  let out = text;
  for (const [pattern, replacement] of SENSITIVE_STRING_PATTERNS) {
    out = out.replace(pattern, replacement);
  }
  return out;
}

const PROTECTED_ENTRY_KEYS = new Set([
  'timestamp',
  'level',
  'service',
  'environment',
  'context',
  'message',
  'stack',
  'correlationId',
  'method',
  'path',
  'userId',
  'actorUserId',
  'organizationId',
  'requestedOrganizationId',
  'impersonationId',
  'memberRole',
]);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

export function sanitizeLogValue(
  value: unknown,
  seen: WeakSet<object> = new WeakSet(),
  depth = 0,
): unknown {
  if (value === null) return null;
  if (typeof value === 'bigint') return value.toString();
  if (typeof value === 'function' || typeof value === 'symbol') {
    return String(value);
  }
  if (typeof value === 'string') return redactLogString(value);
  if (typeof value !== 'object') return value;
  if (value instanceof Date) return value.toISOString();
  if (value instanceof Error) {
    return {
      name: value.name,
      message: redactLogString(value.message),
      stack: value.stack ? redactLogString(value.stack) : value.stack,
    };
  }
  if (depth > 8) return '[Truncated]';
  if (seen.has(value)) return '[Circular]';
  seen.add(value);
  try {
    if (Array.isArray(value)) {
      return value.map((item) => sanitizeLogValue(item, seen, depth + 1));
    }
    const result: Record<string, unknown> = {};
    for (const [key, nested] of Object.entries(value)) {
      result[key] = SENSITIVE_KEY_RE.test(key)
        ? '[REDACTED]'
        : sanitizeLogValue(nested, seen, depth + 1);
    }
    return result;
  } finally {
    seen.delete(value);
  }
}

function isStackString(value: string): boolean {
  return /\n\s+at\s/.test(value);
}

function formatMessage(message: unknown): { message: string; stack?: string } {
  if (message instanceof Error) {
    return { message: message.message, stack: message.stack };
  }
  if (typeof message === 'string') return { message };
  try {
    const serialized = JSON.stringify(sanitizeLogValue(message));
    return { message: serialized ?? String(message) };
  } catch {
    return { message: String(message) };
  }
}

function safeStringify(entry: Record<string, unknown>): string {
  try {
    return JSON.stringify(entry);
  } catch {
    return JSON.stringify({
      timestamp: entry.timestamp,
      level: entry.level,
      service: entry.service,
      message: 'Log serialization error',
      raw_message: redactLogString(String(entry.message)),
    });
  }
}

function resolveMinLevel(rawLevel: string | undefined): number {
  const normalized = (rawLevel ?? 'info').trim().toLowerCase();
  const level = LEVEL_ALIASES[normalized] ?? 'info';
  if (level === 'silent') return Number.POSITIVE_INFINITY;
  return LEVEL_WEIGHTS[level];
}

export class JsonLogger implements LoggerService {
  private readonly service: string;
  private readonly environment: string;
  private readonly minWeight: number;
  private readonly now: () => Date;
  private readonly writeLine: (level: StructuredLogLevel, line: string) => void;

  constructor(options: JsonLoggerOptions = {}) {
    this.service =
      options.service?.trim() ||
      process.env.SERVICE_NAME?.trim() ||
      'nexestate-api';
    this.environment =
      options.environment?.trim() ||
      process.env.NODE_ENV?.trim() ||
      'development';
    this.minWeight = resolveMinLevel(options.level ?? process.env.LOG_LEVEL);
    this.now = options.now ?? (() => new Date());
    this.writeLine =
      options.writeLine ??
      ((level, line) => {
        const stream =
          level === 'error' || level === 'fatal'
            ? process.stderr
            : process.stdout;
        stream.write(`${line}\n`);
      });
  }

  log(message: unknown, ...optionalParams: unknown[]): void {
    this.emit('info', message, optionalParams);
  }

  warn(message: unknown, ...optionalParams: unknown[]): void {
    this.emit('warn', message, optionalParams);
  }

  error(message: unknown, ...optionalParams: unknown[]): void {
    this.emit('error', message, optionalParams);
  }

  debug(message: unknown, ...optionalParams: unknown[]): void {
    this.emit('debug', message, optionalParams);
  }

  verbose(message: unknown, ...optionalParams: unknown[]): void {
    this.emit('debug', message, optionalParams);
  }

  fatal(message: unknown, ...optionalParams: unknown[]): void {
    this.emit('fatal', message, optionalParams);
  }

  private emit(
    level: StructuredLogLevel,
    message: unknown,
    optionalParams: unknown[],
  ): void {
    if (LEVEL_WEIGHTS[level] < this.minWeight) return;

    const { message: text, stack: messageStack } = formatMessage(message);
    const params = [...optionalParams].filter((p) => p !== undefined);
    let context: string | undefined;
    let stack = messageStack;

    if (params.length > 0) {
      const last = params[params.length - 1];
      if (typeof last === 'string' && !isStackString(last)) {
        context = params.pop() as string;
      }
    }
    if (stack === undefined && params.length > 0) {
      const last = params[params.length - 1];
      if (typeof last === 'string' && isStackString(last)) {
        stack = params.pop() as string;
      }
    }

    const entry: Record<string, unknown> = {
      timestamp: this.now().toISOString(),
      level,
      service: this.service,
      environment: this.environment,
      message: redactLogString(text),
    };
    if (context) entry.context = context;

    const reqContext = getRequestContext();
    if (reqContext) {
      entry.correlationId = reqContext.correlationId;
      entry.method ??= reqContext.method;
      entry.path ??= reqContext.path;
      if (reqContext.userId) entry.userId = reqContext.userId;
      if (reqContext.actorUserId) entry.actorUserId = reqContext.actorUserId;
      if (reqContext.organizationId) {
        entry.organizationId = reqContext.organizationId;
      }
      if (reqContext.requestedOrganizationId) {
        entry.requestedOrganizationId = reqContext.requestedOrganizationId;
      }
      if (reqContext.impersonationId) {
        entry.impersonationId = reqContext.impersonationId;
      }
      if (reqContext.memberRole) entry.memberRole = reqContext.memberRole;
    }

    if (stack) entry.stack = redactLogString(stack);
    if (context) entry.context = redactLogString(context);

    if (params.length === 1 && isPlainObject(params[0])) {
      const metadata = sanitizeLogValue(params[0]) as Record<string, unknown>;
      for (const [key, value] of Object.entries(metadata)) {
        if (!PROTECTED_ENTRY_KEYS.has(key)) entry[key] = value;
      }
    } else if (params.length > 0) {
      entry.data = sanitizeLogValue(params);
    }

    this.writeLine(level, safeStringify(entry));
  }
}
