import { ConsoleLogger, type LoggerService } from '@nestjs/common';

const SECRET_PATTERNS: Array<[RegExp, string]> = [
  [/sb_secret_[A-Za-z0-9_-]+/g, 'sb_secret_[REDACTED]'],
  [/sb_publishable_[A-Za-z0-9_-]+/g, 'sb_publishable_[REDACTED]'],
  [/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]'],
  [/postgresql:\/\/[^@\s]+@/gi, 'postgresql://[REDACTED]@'],
  [/TURN_SHARED_SECRET=[^\s]+/gi, 'TURN_SHARED_SECRET=[REDACTED]'],
  [/TURN_STATIC_CREDENTIAL=[^\s]+/gi, 'TURN_STATIC_CREDENTIAL=[REDACTED]'],
  [/turn_secret=[^\s&]+/gi, 'turn_secret=[REDACTED]'],
  [/SUPABASE_SECRET_KEY=[^\s]+/gi, 'SUPABASE_SECRET_KEY=[REDACTED]'],
  [/SUPABASE_PUBLISHABLE_KEY=[^\s]+/gi, 'SUPABASE_PUBLISHABLE_KEY=[REDACTED]'],
  [/AI_PROVIDER_API_KEY=[^\s]+/gi, 'AI_PROVIDER_API_KEY=[REDACTED]'],
  [/BILLING_(?:RAZORPAY|STRIPE)_WEBHOOK_SECRET=[^\s]+/gi, 'BILLING_WEBHOOK_SECRET=[REDACTED]'],
  [/--static-auth-secret(?:=|\s+)[^\s]+/gi, '--static-auth-secret=[REDACTED]'],
  [/whsec_[A-Za-z0-9_-]+/g, 'whsec_[REDACTED]'],
  [/rzp_(live|test)_[A-Za-z0-9_-]+/g, 'rzp_$1_[REDACTED]'],
];

function formatRawLogInput(input: unknown): string {
  if (typeof input === 'string') {
    return input;
  }
  if (input instanceof Error) {
    const base = `${input.name}: ${input.message}`;
    const extras: string[] = [];
    if ('errors' in input && Array.isArray((input as { errors?: unknown }).errors)) {
      const sub = (input as { errors: unknown[] }).errors
        .map((entry) => formatRawLogInput(entry))
        .join('; ');
      if (sub) {
        extras.push(`errors=[${sub}]`);
      }
    }
    if ('cause' in input && input.cause !== undefined) {
      extras.push(`cause=${formatRawLogInput(input.cause)}`);
    }
    return extras.length > 0 ? `${base} (${extras.join(', ')})` : base;
  }
  return JSON.stringify(input ?? '') ?? String(input);
}

export function redactSecrets(input: unknown): string {
  const raw = formatRawLogInput(input);
  return SECRET_PATTERNS.reduce(
    (acc, [pattern, replacement]) => acc.replace(pattern, replacement),
    raw,
  );
}

/**
 * Structured logger that redacts known credential/token shapes before emitting to stdout/stderr.
 */
export class RedactedLogger extends ConsoleLogger implements LoggerService {
  log(message: unknown, context?: string): void {
    if (context !== undefined) {
      super.log(redactSecrets(message), context);
    } else {
      super.log(redactSecrets(message));
    }
  }

  warn(message: unknown, context?: string): void {
    if (context !== undefined) {
      super.warn(redactSecrets(message), context);
    } else {
      super.warn(redactSecrets(message));
    }
  }

  error(message: unknown, stackOrContext?: string, context?: string): void {
    const cleanMessage = redactSecrets(message);
    if (message instanceof Error) {
      if (stackOrContext === undefined && message.stack) {
        super.error(cleanMessage, redactSecrets(message.stack));
        return;
      }
      if (
        stackOrContext !== undefined &&
        context === undefined &&
        message.stack &&
        !stackOrContext.includes('\n')
      ) {
        super.error(cleanMessage, redactSecrets(message.stack), redactSecrets(stackOrContext));
        return;
      }
    }
    const cleanStackOrContext =
      stackOrContext !== undefined ? redactSecrets(stackOrContext) : undefined;
    if (context !== undefined) {
      super.error(cleanMessage, cleanStackOrContext, context);
    } else if (cleanStackOrContext !== undefined) {
      super.error(cleanMessage, cleanStackOrContext);
    } else {
      super.error(cleanMessage);
    }
  }

  debug(message: unknown, context?: string): void {
    if (context !== undefined) {
      super.debug(redactSecrets(message), context);
    } else {
      super.debug(redactSecrets(message));
    }
  }
}
