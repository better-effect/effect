import { orElse } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { isoOf } from '@better-effect/zf-model';
import type { TrackerError } from '@better-effect/zf-model';
import { constant, firstLine, lateLine, lineOf, within } from './check-line.ts';
import type { CheckID, CheckLimit, CheckLine } from './check-line.ts';

export const RATE_LIMIT_MIN_WAIT_MS = 5000;
export const RATE_LIMIT_UNKNOWN_MS = 60_000;

interface Limited {
  readonly waitMs: number;
  readonly line: CheckLine;
}

function limitedOf(error: TrackerError, line: CheckLine): CheckLine | Limited {
  if (error.class !== 'rate-limited') return line;
  const waitMs = Math.max(error.retryAfterMs ?? RATE_LIMIT_UNKNOWN_MS, RATE_LIMIT_MIN_WAIT_MS);
  return { waitMs, line };
}

export function pastRateLimit(
  check: {
    readonly id: CheckID;
    readonly name: string;
    readonly fix: string;
    readonly limit: CheckLimit;
  },
  work: Op<CheckLine, TrackerError>,
): Op<CheckLine> {
  return op('check-past-rate-limit')(async (ctx) => {
    const { id, name, fix, limit } = check;
    const late: CheckLine | Limited = lateLine(id, name, 'FAIL', limit);
    const tried: Op<CheckLine | Limited> = orElse(work, (error) =>
      constant(
        'check-failed',
        limitedOf(error, lineOf(id, name, 'FAIL', firstLine(error.message), fix)),
      ),
    );
    const until = ctx.now() + (limit.rateLimitMs ?? 0);
    for (;;) {
      const found = await ctx.use(within(tried, late, limit));
      if (!('waitMs' in found)) return found;
      const at = ctx.now() + found.waitMs;
      if (at > until) return found.line;
      limit.say?.(
        `contribute: ${name} waits for the GitHub rate limit until ${isoOf(at)}, then it tries again`,
      );
      await ctx.sleep(found.waitMs);
    }
  });
}
