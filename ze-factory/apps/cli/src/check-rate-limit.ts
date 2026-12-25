import { map, orElse } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { isoOf } from '@better-effect/zf-model';
import type { FailureClass, TrackerError } from '@better-effect/zf-model';
import { constant, firstLine, lateLine, lineOf, within } from './check-line.ts';
import type { CheckID, CheckLimit, CheckLine } from './check-line.ts';

export const RATE_LIMIT_MIN_WAIT_MS = 5000;
export const RATE_LIMIT_UNKNOWN_MS = 60_000;

const PASSING: readonly FailureClass[] = Object.freeze(['outage', 'rate-limited']);

export interface GhRead {
  readonly line: CheckLine;
  readonly passing: boolean;
  readonly limited?: true;
}

interface Tried {
  readonly read: GhRead;
  readonly waitMs?: number;
}

function failedOf(error: TrackerError, line: CheckLine): Tried {
  if (error.class !== 'rate-limited') {
    return { read: { line, passing: PASSING.includes(error.class) } };
  }
  return {
    read: { line, passing: true, limited: true },
    waitMs: Math.max(error.retryAfterMs ?? RATE_LIMIT_UNKNOWN_MS, RATE_LIMIT_MIN_WAIT_MS),
  };
}

export function pastRateLimit(
  check: {
    readonly id: CheckID;
    readonly name: string;
    readonly fix: string;
    readonly limit: CheckLimit;
  },
  work: Op<CheckLine, TrackerError>,
): Op<GhRead> {
  return op('check-past-rate-limit')(async (ctx) => {
    const { id, name, fix, limit } = check;
    const late: Tried = { read: { line: lateLine(id, name, 'FAIL', limit), passing: true } };
    const answered = map(work, (line): Tried => ({ read: { line, passing: false } }));
    const tried = orElse(answered, (error) =>
      constant(
        'check-failed',
        failedOf(error, lineOf(id, name, 'FAIL', firstLine(error.message), fix)),
      ),
    );
    const until = ctx.now() + (limit.rateLimitMs ?? 0);
    for (;;) {
      const { read, waitMs } = await ctx.use(within(tried, late, limit));
      if (waitMs === undefined) return read;
      const at = ctx.now() + waitMs;
      if (at > until) return read;
      limit.say?.(
        `contribute: ${name} waits for the GitHub rate limit until ${isoOf(at)}, then it tries again`,
      );
      await ctx.sleep(waitMs);
    }
  });
}
