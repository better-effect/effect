import { accessOf } from './gh-access.ts';
import type { GhAccess } from './gh-access.ts';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { Cache } from './cache.ts';
import type { GhOptions } from './airlocks/gh.ts';
import { ghCallWithRetry } from './gh-retry.ts';
import { PickError } from './gh-support.ts';
import type { GhFailure } from './gh-support.ts';
import { CHECK_FIELDS, DONE_STATUS, PAGE, RUNNING_CHECKS } from './tracker-rows.ts';

export const EMPTY_CHECKS_GRACE = 600_000;

function firstSeenEmpty(repository: string, sha: string, cache: Cache): Op<number, GhFailure> {
  return op<{ errors: GhFailure }>('checks-first-empty')(async (ctx) => {
    const key = `${repository}/checks-empty-${sha}`;
    if (cache.firstTime !== undefined) return await ctx.use(cache.firstTime(key));
    const first = await ctx.use(
      cache.remember(key, undefined, () =>
        op('checks-empty-mark')(async (inner) => Promise.resolve(String(inner.now()))),
      ),
    );
    return Number(first);
  });
}

export function checkRunsDone(
  repository: string,
  sha: string,
  cache: Cache,
  access: GhAccess,
  gh: GhOptions = {},
): Op<string, GhFailure> {
  return op<{ errors: GhFailure }>('checks-done')(async (ctx) => {
    const out = await ctx.use(
      ghCallWithRetry(
        [
          'api',
          '--paginate',
          `repos/${repository}/commits/${sha}/check-runs?${PAGE}`,
          '--jq',
          CHECK_FIELDS,
        ],
        { ...accessOf(access), ...gh },
      ),
    );
    const statuses = out
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line !== '');
    const running = new PickError({ message: RUNNING_CHECKS });
    if (statuses.length > 0)
      return statuses.every((s) => s === DONE_STATUS) ? DONE_STATUS : ctx.fail(running);
    const first = await ctx.use(firstSeenEmpty(repository, sha, cache));
    return ctx.now() - first >= EMPTY_CHECKS_GRACE ? DONE_STATUS : ctx.fail(running);
  });
}
