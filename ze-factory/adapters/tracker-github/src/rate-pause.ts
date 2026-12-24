import { asResult, op, panic } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { Command } from '@better-effect/zf-model';
import type { Exec } from '@better-effect/zf-ports';
import type { GhThrottle } from './gh-answer.ts';

export const SECONDARY_WAIT_MS = 60_000;
const SECONDARY_TEXT: Readonly<RegExp> = Object.freeze(
  /submitted too quickly|secondary rate limit|abuse detection/iu,
);
const PRIMARY_TEXT: Readonly<RegExp> = Object.freeze(/API rate limit (?:already )?exceeded/iu);
const TOO_MANY_REQUESTS = 429;
const RESET_FILTER =
  '[.resources.core, .resources.graphql] | map(select(.remaining == 0).reset) | max';

export function isSecondary(text: string): boolean {
  return SECONDARY_TEXT.test(text);
}

export function isWriteLimit(
  text: string,
  status: number | undefined,
  throttle: Pick<GhThrottle, 'retryAfterMs' | 'remaining'> | undefined,
): boolean {
  if (isSecondary(text)) return true;
  if (PRIMARY_TEXT.test(text) || throttle?.remaining === 0) return false;
  const headed = throttle?.retryAfterMs !== undefined || throttle?.remaining !== undefined;
  return status === TOO_MANY_REQUESTS || headed;
}

export interface PauseInput {
  readonly command: Command;
  readonly exec: Exec;
  readonly timeout: number;
}

export interface RatePause {
  readonly remaining: (now: number) => number;
  readonly extend: (until: number) => void;
}

export function newPause(): RatePause {
  let until = 0;
  return {
    remaining: (now) => until - now,
    extend: (next) => {
      until = Math.max(until, next);
    },
  };
}

export function resetWait(input: PauseInput, text: string, named: number | undefined): Op<number> {
  return op('rate-reset-wait')(async (ctx) => {
    if (named !== undefined) return named;
    if (isSecondary(text)) return SECONDARY_WAIT_MS;
    const [program = '', ...fixed] = input.command;
    const result = await ctx.use(
      asResult(
        input.exec({
          command: program,
          args: [...fixed, 'api', 'rate_limit', '--jq', RESET_FILTER],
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
    return Number.isFinite(wait) && wait > 0 ? wait : SECONDARY_WAIT_MS;
  });
}
