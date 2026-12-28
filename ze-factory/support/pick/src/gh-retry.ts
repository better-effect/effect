import { op } from '@better-effect/kernel';
import type { Op, PolicyInfo } from '@better-effect/kernel';
import { retry } from '@better-effect/schedule';
import { ghCall } from './airlocks/gh.ts';
import type { GhOptions } from './airlocks/gh.ts';
import { GhRateLimitError } from './gh-support.ts';
import type { GhFailure } from './gh-support.ts';

export const GH_RATE_LIMIT_RETRIES = 3;
export const GH_RATE_LIMIT_DELAY = 1000;
export const GH_TRANSIENT_DELAYS: readonly number[] = Object.freeze([2000, 6000]);
export const GH_TRANSIENT_JITTER = 1000;

function isPlainRateLimit(error: GhFailure): boolean {
  return error instanceof GhRateLimitError && error.secondary !== true;
}

function wantsRetry(error: GhFailure): boolean {
  return (
    (isPlainRateLimit(error) && !knownWait(error)) ||
    (!(error instanceof GhRateLimitError) && error.transient === true)
  );
}

function knownWait(error: GhFailure): boolean {
  return error instanceof GhRateLimitError && error.retryAfter !== undefined;
}

function delayOf(info: PolicyInfo<GhFailure>): number | undefined {
  const error = info.error;
  if (error === undefined) return undefined;
  if (isPlainRateLimit(error)) return GH_RATE_LIMIT_DELAY * 2 ** (info.attempt - 1);
  const base = GH_TRANSIENT_DELAYS[info.attempt - 1];
  return base === undefined ? undefined : base + Math.floor(info.random() * GH_TRANSIENT_JITTER);
}

export function ghCallWithRetry(
  args: readonly string[],
  options?: GhOptions,
): Op<string, GhFailure> {
  return op<{ errors: GhFailure }>('gh-call-with-retry')(async (ctx) =>
    ctx.use(
      retry(ghCall(args, options), {
        times: GH_RATE_LIMIT_RETRIES,
        policy: delayOf,
        retryOnError: wantsRetry,
      }),
    ),
  );
}
