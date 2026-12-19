import { NamedError } from '@better-effect/kernel';
import { errorMessage, isBoolean, isString, propertyOf } from '@better-effect/kernel/guards';

export class PickError extends NamedError('PickError')<{
  readonly message: string;
  readonly cause?: unknown;
}> {}

export class GhRateLimitError extends NamedError('GhRateLimitError')<{
  readonly message: string;
  readonly cause?: unknown;
  readonly transient: true;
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

export function plainEnvironment(): NodeJS.ProcessEnv {
  return Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !COLOR_VARIABLES.includes(name)),
  );
}

function isRateLimit(thrown: unknown): boolean {
  const text = propertyOf(thrown, 'stderr', isString) ?? errorMessage(thrown);
  return (
    SECONDARY_RATE_LIMIT_TEXT.test(text) ||
    (RATE_LIMIT_TEXT.test(text) && RATE_LIMIT_STATUS.test(text))
  );
}

export function classify(args: readonly string[], thrown: unknown, limit?: number): GhFailure {
  if (limit !== undefined && propertyOf(thrown, 'killed', isBoolean) === true) {
    return new PickError({
      message: `gh ${args.join(' ')}: no end after ${String(limit)} ms`,
      cause: thrown,
    });
  }
  const message = `gh ${args.join(' ')}: ${errorMessage(thrown)}`;
  return isRateLimit(thrown)
    ? new GhRateLimitError({ message, cause: thrown, transient: true })
    : new PickError({ message, cause: thrown });
}
