import { causeOf, err, ok } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/kernel';
import { errorMessage, isRecord } from '@better-effect/kernel/guards';
import { parseJson } from '@better-effect/tools-io';
import { gh, PickError } from '@better-effect/tools-pick';
import { pause } from './airlocks/gh.ts';
import type { Link, OpenIssue } from './migration.ts';

export const PAGE = 'per_page=100';
export const OPEN_ISSUE_FIELDS =
  '.[] | select(.pull_request == null) | {number, body: (.body // "")}';
export const NUMBER_FIELDS = '.[].number';
export const RATE_LIMIT_TEXT = 'rate limit';
export const RATE_LIMIT_WAIT = 60;
export const POST_WAIT = 1;
export const POST_TRIES = 3;

type Step<A> = SyncResult<A, PickError>;

function lines(output: string): readonly string[] {
  return output.split('\n').filter((line) => line.trim() !== '');
}

export function openIssues(repository: string): Step<readonly OpenIssue[]> {
  const out = gh([
    'api',
    '--paginate',
    `repos/${repository}/issues?state=open&${PAGE}`,
    '--jq',
    OPEN_ISSUE_FIELDS,
  ]);
  if (out.kind !== 'ok') return out;
  const found: OpenIssue[] = [];
  for (const line of lines(out.value)) {
    const parsed = parseJson(line);
    if (parsed.kind !== 'ok')
      return err(new PickError({ message: `unreadable gh output: ${line}` }));
    const row = parsed.value;
    if (!isRecord(row)) continue;
    const number = row['number'];
    const body = row['body'];
    if (typeof number === 'number')
      found.push({ number, body: typeof body === 'string' ? body : '' });
  }
  return ok(found);
}

export function existingBlockers(repository: string, issue: number): ReadonlySet<number> {
  const out = gh([
    'api',
    '--paginate',
    `repos/${repository}/issues/${String(issue)}/dependencies/blocked_by?${PAGE}`,
    '--jq',
    NUMBER_FIELDS,
  ]);
  return new Set(out.kind === 'ok' ? lines(out.value).map(Number) : []);
}

export function issueId(repository: string, issue: number): Step<string> {
  const out = gh(['api', `repos/${repository}/issues/${String(issue)}`, '--jq', '.id']);
  return out.kind === 'ok' ? ok(out.value.trim()) : out;
}

function postLink(repository: string, link: Link, id: string): Step<string> {
  return gh([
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
  readonly openIssues: (repository: string) => Step<readonly OpenIssue[]>;
  readonly existingBlockers: (repository: string, issue: number) => ReadonlySet<number>;
  readonly issueId: (repository: string, issue: number) => Step<string>;
  readonly post: (repository: string, link: Link, id: string) => Step<string>;
  readonly pause: (seconds: number) => void;
}

export const TRACKER: Tracker = Object.freeze({
  openIssues,
  existingBlockers,
  issueId,
  post: postLink,
  pause: (seconds: number) => {
    pause(seconds);
  },
});

export function addLink(
  tracker: Tracker,
  repository: string,
  link: Link,
  id: string,
): Step<string> {
  let last: Step<string> = err(new PickError({ message: 'not tried' }));
  for (let attempt = 0; attempt < POST_TRIES; attempt += 1) {
    last = tracker.post(repository, link, id);
    if (last.kind === 'ok') {
      tracker.pause(POST_WAIT);
      return last;
    }
    if (!errorMessage(causeOf(last)).includes(RATE_LIMIT_TEXT)) return last;
    tracker.pause(RATE_LIMIT_WAIT);
  }
  return last;
}
