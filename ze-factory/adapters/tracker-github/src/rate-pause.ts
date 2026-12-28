import { asResult, op, panic } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { Command } from '@better-effect/zf-model';
import type { Exec, PauseEnds } from '@better-effect/zf-ports';
import type { GhThrottle } from './gh-answer.ts';

export const SECONDARY_WAIT_MS = 60_000;
const SECONDARY_TEXT: Readonly<RegExp> = Object.freeze(
  /submitted too quickly|secondary rate limit|abuse detection/iu,
);
const PRIMARY_TEXT: Readonly<RegExp> = Object.freeze(/API rate limit (?:already )?exceeded/iu);
const TOO_MANY_REQUESTS = 429;
export const PAUSE_MAX_MS = 3_600_000;
export const EVERY_BUCKET = 'all';
const BUCKET_NAME: Readonly<RegExp> = Object.freeze(/^[a-z_]{1,40}$/u);

export interface PauseInput {
  readonly command: Command;
  readonly exec: Exec;
  readonly timeout: number;
}

export interface LimitText {
  readonly text: string;
  readonly named: number | undefined;
  readonly bucket: string;
}

export interface RatePause {
  readonly remaining: (now: number, bucket: string) => number;
  readonly extend: (until: number, bucket: string) => void;
  readonly until: () => PauseEnds;
}

export function newPause(): RatePause {
  const until = new Map<string, number>();
  const endOf = (bucket: string): number => until.get(bucket) ?? 0;
  return {
    remaining: (now, bucket) => Math.max(endOf(bucket), endOf(EVERY_BUCKET)) - now,
    extend: (next, bucket) => {
      until.set(bucket, Math.max(endOf(bucket), next));
    },
    until: () => Object.fromEntries(until),
  };
}

export function isSecondary(text: string): boolean {
  return SECONDARY_TEXT.test(text);
}

export function isWriteLimit(
  text: string,
  status: number | undefined,
  throttle: Pick<GhThrottle, 'retryAfterMs' | 'remaining'> | undefined,
): boolean {
  if (PRIMARY_TEXT.test(text) || throttle?.remaining === 0) return false;
  const headed = throttle?.retryAfterMs !== undefined || throttle?.remaining !== undefined;
  return isSecondary(text) || status === TOO_MANY_REQUESTS || headed;
}

function resetFilter(bucket: string): string {
  const name = BUCKET_NAME.test(bucket) ? bucket : 'core';
  return `.resources.${name} | select(.remaining == 0) | .reset`;
}

export function resetWait(input: PauseInput, limit: LimitText): Op<number> {
  return op('rate-reset-wait')(async (ctx) => {
    if (limit.named !== undefined) return Math.min(limit.named, PAUSE_MAX_MS);
    if (isSecondary(limit.text)) return SECONDARY_WAIT_MS;
    const [program = '', ...fixed] = input.command;
    const result = await ctx.use(
      asResult(
        input.exec({
          command: program,
          args: [...fixed, 'api', 'rate_limit', '--jq', resetFilter(limit.bucket)],
          timeout: input.timeout,
        }),
      ),
    );
    if (result.kind === 'defect') return panic(result.defect);
    if (result.kind === 'aborted') return panic(result.reason);
    const reset =
      result.kind === 'ok' && result.value.code === 0
        ? Number(result.value.stdout.trim())
        : Number.NaN;
    const wait = reset * 1000 - ctx.now();
    return Number.isFinite(wait) && wait > 0 ? Math.min(wait, PAUSE_MAX_MS) : SECONDARY_WAIT_MS;
  });
}
