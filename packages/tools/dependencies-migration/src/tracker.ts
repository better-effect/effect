import { map, orElse } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { isRecord } from '@better-effect/kernel/guards';
import { retry } from '@better-effect/schedule';
import { parseJson } from '@better-effect/tools-io';
import { ghCall, PickError } from '@better-effect/tools-pick';
import type { GhFailure } from '@better-effect/tools-pick';
import type { Link, OpenIssue } from './migration.ts';

export const PAGE = 'per_page=100';
export const OPEN_ISSUE_FIELDS =
  '.[] | select(.pull_request == null) | {number, body: (.body // "")}';
export const NUMBER_FIELDS = '.[].number';
export const RATE_LIMIT_WAIT = 60_000;
export const POST_WAIT = 1_000;
export const POST_TRIES = 3;

function lines(output: string): readonly string[] {
  return output.split('\n').filter((line) => line.trim() !== '');
}

export function openIssues(repository: string): Op<readonly OpenIssue[], GhFailure> {
  return op<{ errors: GhFailure }>('open-issues')(async (ctx) => {
    const out = await ctx.use(
      ghCall([
        'api',
        '--paginate',
        `repos/${repository}/issues?state=open&${PAGE}`,
        '--jq',
        OPEN_ISSUE_FIELDS,
      ]),
    );
    const found: OpenIssue[] = [];
    for (const line of lines(out)) {
      const parsed = parseJson(line);
      if (parsed.kind !== 'ok') {
        return ctx.fail(new PickError({ message: `unreadable gh output: ${line}` }));
      }
      const row = parsed.value;
      if (!isRecord(row)) continue;
      const number = row['number'];
      const body = row['body'];
      if (typeof number === 'number')
        found.push({ number, body: typeof body === 'string' ? body : '' });
    }
    return found;
  });
}

export function existingBlockers(repository: string, issue: number): Op<ReadonlySet<number>> {
  return orElse(
    map(
      ghCall([
        'api',
        '--paginate',
        `repos/${repository}/issues/${String(issue)}/dependencies/blocked_by?${PAGE}`,
        '--jq',
        NUMBER_FIELDS,
      ]),
      (out): ReadonlySet<number> => new Set(lines(out).map(Number)),
    ),
    () => op('no-blockers')(async () => Promise.resolve<ReadonlySet<number>>(new Set())),
  );
}

export function issueNodeOf(repository: string, issue: number): Op<string, GhFailure> {
  return map(ghCall(['api', `repos/${repository}/issues/${String(issue)}`, '--jq', '.id']), (out) =>
    out.trim(),
  );
}

function postLink(repository: string, link: Link, id: string): Op<string, GhFailure> {
  return ghCall([
    'api',
    '-X',
    'POST',
    `repos/${repository}/issues/${String(link.issue)}/dependencies/blocked_by`,
    '-F',
    `issue_id=${id}`,
    '--jq',
    '.number',
  ]);
}

export interface Tracker {
  readonly openIssues: (repository: string) => Op<readonly OpenIssue[], GhFailure>;
  readonly existingBlockers: (repository: string, issue: number) => Op<ReadonlySet<number>>;
  readonly issueNodeOf: (repository: string, issue: number) => Op<string, GhFailure>;
  readonly post: (repository: string, link: Link, id: string) => Op<string, GhFailure>;
}

export const TRACKER: Tracker = Object.freeze({
  openIssues,
  existingBlockers,
  issueNodeOf,
  post: postLink,
});

export function addLink(
  tracker: Tracker,
  repository: string,
  link: Link,
  id: string,
): Op<string, GhFailure> {
  return op<{ errors: GhFailure }>('add-link')(async (ctx) => {
    const posted = await ctx.use(
      retry(tracker.post(repository, link, id), {
        times: POST_TRIES - 1,
        delay: RATE_LIMIT_WAIT,
        retryOnError: 'GhRateLimitError',
      }),
    );
    await ctx.sleep(POST_WAIT);
    return posted;
  });
}
