import { NamedError } from '@better-effect/kernel';
import { errorMessage, isBoolean, isString, propertyOf } from '@better-effect/kernel/guards';

export class PickError extends NamedError('PickError')<{
  readonly message: string;
  readonly cause?: unknown;
  readonly transient?: true;
}> {}

export class GhRateLimitError extends NamedError('GhRateLimitError')<{
  readonly message: string;
  readonly cause?: unknown;
  readonly transient: true;
  readonly secondary?: true;
  readonly retryAfter?: number;
}> {}

export type GhFailure = PickError | GhRateLimitError;

export const COLOR_VARIABLES: readonly string[] = Object.freeze([
  'FORCE_COLOR',
  'GH_FORCE_TTY',
  'CLICOLOR_FORCE',
]);

const RATE_LIMIT_TEXT: Readonly<RegExp> = Object.freeze(/rate limit/iu);
const SECONDARY_RATE_LIMIT_TEXT: Readonly<RegExp> = Object.freeze(/secondary rate limit/iu);
const RATE_LIMIT_STATUS: Readonly<RegExp> = Object.freeze(/\bHTTP (?:403|429)\b/u);
const TRANSIENT_TEXT: Readonly<RegExp> = Object.freeze(
  /\bHTTP 5\d\d\b|ECONNRESET|ETIMEDOUT|EAI_AGAIN|unexpected EOF|socket hang up/iu,
);

export const SECONDARY_RETRY_AFTER = 60_000;

export function plainEnvironment(): NodeJS.ProcessEnv {
  return Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !COLOR_VARIABLES.includes(name)),
  );
}

function textOf(thrown: unknown): string {
  return propertyOf(thrown, 'stderr', isString) ?? errorMessage(thrown);
}

function isSecondaryRateLimit(thrown: unknown): boolean {
  return SECONDARY_RATE_LIMIT_TEXT.test(textOf(thrown));
}

function isRateLimit(thrown: unknown): boolean {
  const text = textOf(thrown);
  return (
    SECONDARY_RATE_LIMIT_TEXT.test(text) ||
    (RATE_LIMIT_TEXT.test(text) && RATE_LIMIT_STATUS.test(text))
  );
}

function isTransient(thrown: unknown): boolean {
  return TRANSIENT_TEXT.test(textOf(thrown));
}

export function classify(args: readonly string[], thrown: unknown, limit?: number): GhFailure {
  if (limit !== undefined && propertyOf(thrown, 'killed', isBoolean) === true) {
    return new PickError({
      message: `gh ${args.join(' ')}: no end after ${String(limit)} ms`,
      cause: thrown,
    });
  }
  const message = `gh ${args.join(' ')}: ${errorMessage(thrown)}`;
  if (isSecondaryRateLimit(thrown)) {
    return new GhRateLimitError({
      message,
      cause: thrown,
      transient: true,
      secondary: true,
      retryAfter: SECONDARY_RETRY_AFTER,
    });
  }
  if (isRateLimit(thrown)) return new GhRateLimitError({ message, cause: thrown, transient: true });
  return isTransient(thrown)
    ? new PickError({ message, cause: thrown, transient: true })
    : new PickError({ message, cause: thrown });
}
