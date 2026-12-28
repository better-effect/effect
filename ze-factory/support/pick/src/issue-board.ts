import { orElse } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { Cache } from './cache.ts';
import type { GhOptions } from './airlocks/gh.ts';
import { accessOf } from './gh-access.ts';
import type { GhAccess } from './gh-access.ts';
import { ghCallWithRetry } from './gh-retry.ts';
import type { GhFailure } from './gh-support.ts';
import {
  rows,
  rowsOf,
  text,
  ISSUE_CHANGE_FIELDS,
  ISSUE_FIELDS,
  number,
  PAGE,
} from './tracker-rows.ts';
import type { Row } from './tracker-rows.ts';

export const FULL_REFRESH = 3_600_000;
export const FULL_READ_LIMIT = 300_000;
export const CLOSED_STATE = 'closed';

export function newestUpdate(found: readonly Row[]): string {
  let newest = '';
  for (const row of found) {
    const stamp = text(row, 'updated_at');
    if (stamp > newest) newest = stamp;
  }
  return newest;
}

export function mergeIssues(previous: readonly Row[], changes: readonly Row[]): readonly Row[] {
  const merged = new Map<number, Row>();
  for (const row of previous) merged.set(number(row, 'number'), row);
  for (const row of changes) {
    const key = number(row, 'number');
    if (text(row, 'state') === CLOSED_STATE) merged.delete(key);
    else merged.set(key, row);
  }
  return [...merged.values()];
}

function linesOf(found: readonly Row[]): string {
  return found.map((row) => JSON.stringify(row)).join('\n');
}

function previousRows(output: string | undefined): readonly Row[] {
  if (output === undefined) return [];
  const parsed = rows(output);
  return parsed.kind === 'ok' ? parsed.value : [];
}

export function issueBoardRead(
  repository: string,
  cache: Cache,
  access: GhAccess,
  key: string,
  gh: GhOptions = {},
): Op<string, GhFailure> {
  const fullKey = `${key}-full`;
  const full = op<{ errors: GhFailure }>('issues-full')(async (ctx) => {
    const output = await ctx.use(
      ghCallWithRetry(
        [
          'api',
          '--paginate',
          `repos/${repository}/issues?state=open&${PAGE}`,
          '--jq',
          ISSUE_FIELDS,
        ],
        { ...accessOf(access), timeoutMs: FULL_READ_LIMIT, ...gh },
      ),
    );
    await ctx.use(
      cache.remember(
        fullKey,
        undefined,
        () => op('full-mark')(async (inner) => Promise.resolve(String(inner.now()))),
        true,
      ),
    );
    return output;
  });
  const incremental = (previous: readonly Row[]): Op<string, GhFailure> =>
    op<{ errors: GhFailure }>('issues-incremental')(async (ctx) => {
      const since = newestUpdate(previous);
      const changes = await ctx.use(
        rowsOf(
          ghCallWithRetry(
            [
              'api',
              '--paginate',
              `repos/${repository}/issues?state=all&since=${since}&${PAGE}`,
              '--jq',
              ISSUE_CHANGE_FIELDS,
            ],
            { ...accessOf(access), ...gh },
          ),
        ),
      );
      return linesOf(mergeIssues(previous, changes));
    });
  return op<{ errors: GhFailure }>('issues-board-read')(async (ctx) => {
    const marked = Number(cache.peek?.(fullKey));
    const previous = previousRows(cache.peek?.(key));
    const recent = Number.isFinite(marked) && ctx.now() - marked < FULL_REFRESH;
    if (!recent || newestUpdate(previous) === '') return await ctx.use(full);
    return await ctx.use(orElse(incremental(previous), () => full));
  });
}
