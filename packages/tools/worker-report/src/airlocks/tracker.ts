import { all } from '@better-effect/core';
import { causeOf, op, panic, settle, settleSync } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { ghCall } from '@better-effect/tools-pick';
import type { GhFailure } from '@better-effect/tools-pick';
import { isRecord } from '@better-effect/kernel/guards';
import type { ClaimMarker } from '../cost-model.ts';
import { WorkerReportError } from '../errors.ts';
import type { Claim } from '../model.ts';

export const CLAIM_REF = Object.freeze(/^refs\/heads\/claim\/(?<stage>[a-z-]+)-(?<issue>\d+)$/u);
export const CLAIM_MARKER = Object.freeze(
  /^CLAIM stage=(?<stage>\S+) worker=(?<worker>\S+) .*?lease-until=(?<lease>\S+)/u,
);
export const CLAIM_CONCURRENCY = 6;
export const MARKER_PAGE_SIZE = 100;
export const MARKER_PAGES_AT_ONCE = 20;
export const HEAD_BRANCH = Object.freeze(/^issue-(?<issue>\d+)$/u);

export type GhRead = (args: readonly string[]) => Op<string, GhFailure>;

function lines(text: string): readonly string[] {
  return text.split('\n').filter((line) => line !== '');
}

export function claimOf(
  issue: number,
  stage: string,
  bodies: readonly string[],
): Claim | undefined {
  const groups = bodies
    .map((body) => CLAIM_MARKER.exec(body)?.groups)
    .findLast((found) => found?.['stage'] === stage);
  if (groups === undefined) return undefined;
  const lease = Date.parse(groups['lease'] ?? '');
  return {
    issue,
    stage,
    worker: groups['worker'] ?? '',
    leaseUntil: Number.isNaN(lease) ? 0 : lease,
  };
}

function bodiesOf(text: string): readonly string[] {
  return lines(text).flatMap((line) => {
    const parsed = settleSync((): unknown => JSON.parse(line));
    return parsed.kind === 'ok' && typeof parsed.value === 'string' ? [parsed.value] : [];
  });
}

function answerOf(read: GhRead, args: readonly string[]): Op<string | undefined> {
  return op('read-answer')(async (ctx) => {
    const done = await ctx.use(settle(read(args)));
    if (done.kind === 'ok') return done.value;
    return done.kind === 'failure' ? undefined : panic(causeOf(done));
  });
}

export function claims(
  repository: string,
  read: GhRead = ghCall,
): Op<readonly Claim[], WorkerReportError> {
  return op<{ errors: WorkerReportError }>('claims')(async (ctx) => {
    const refs = await ctx.use(
      answerOf(read, [
        'api',
        '--paginate',
        `repos/${repository}/git/matching-refs/heads/claim`,
        '--jq',
        '.[].ref',
      ]),
    );
    if (refs === undefined) {
      return ctx.fail(new WorkerReportError({ message: 'the claim refs cannot be read' }));
    }
    const wanted = lines(refs).flatMap((ref) => {
      const groups = CLAIM_REF.exec(ref)?.groups;
      return groups === undefined
        ? []
        : [{ issue: Number(groups['issue']), stage: groups['stage'] ?? '' }];
    });
    const answered = await ctx.use(
      all(
        wanted.map(({ issue, stage }) =>
          op('claim-comments')(async (inner) => {
            const comments = await inner.use(
              answerOf(read, [
                'api',
                '--paginate',
                `repos/${repository}/issues/${String(issue)}/comments?per_page=100`,
                '--jq',
                '.[] | .body | select(startswith("CLAIM ")) | @json',
              ]),
            );
            return comments === undefined ? undefined : claimOf(issue, stage, bodiesOf(comments));
          }),
        ),
        { concurrency: CLAIM_CONCURRENCY },
      ),
    );
    return answered.filter((claim) => claim !== undefined);
  });
}

export function pullsByIssue(
  repository: string,
  read: GhRead = ghCall,
): Op<ReadonlyMap<number, number>> {
  return op('pulls-by-issue')(async (ctx) => {
    const listed = await ctx.use(
      answerOf(read, [
        'api',
        '--paginate',
        `repos/${repository}/pulls?state=open&per_page=100`,
        '--jq',
        '.[] | "\\(.number) \\(.head.ref)"',
      ]),
    );
    const pulls = new Map<number, number>();
    if (listed === undefined) return pulls;
    for (const line of lines(listed)) {
      const [number = '', branch = ''] = line.split(' ');
      const issue = HEAD_BRANCH.exec(branch)?.groups?.['issue'];
      if (issue !== undefined) pulls.set(Number(issue), Number(number));
    }
    return pulls;
  });
}

export const MARKER_QUERY =
  '(length | "#\\(.)"), (.[] | select(.body | test("^(CLAIM|RELEASED) ")) | {issue: (.issue_url | split("/") | last | tonumber), created: .created_at, updated: .updated_at, body: (.body | split("\\n")[0])} | @json)';
export const COUNT_MARK = Object.freeze(/^#(?<count>\d+)$/u);

function markerOf(line: string): readonly ClaimMarker[] {
  const parsed = settleSync((): unknown => JSON.parse(line));
  if (parsed.kind !== 'ok' || !isRecord(parsed.value)) return [];
  const { issue, created, updated, body } = parsed.value;
  if (typeof issue !== 'number' || typeof body !== 'string') return [];
  const createdAt = typeof created === 'string' ? Date.parse(created) : Number.NaN;
  const updatedAt = typeof updated === 'string' ? Date.parse(updated) : Number.NaN;
  if (Number.isNaN(createdAt)) return [];
  return [
    { issue, createdAt, updatedAt: Number.isNaN(updatedAt) ? createdAt : updatedAt, line: body },
  ];
}

export function markersOf(text: string): readonly ClaimMarker[] {
  return lines(text).flatMap((line) => markerOf(line));
}

interface MarkerPage {
  readonly markers: readonly ClaimMarker[];
  readonly last: boolean;
}

export function markerPageOf(text: string): MarkerPage {
  const count = COUNT_MARK.exec(lines(text)[0] ?? '')?.groups?.['count'];
  return {
    markers: markersOf(text),
    last: count === undefined || Number(count) < MARKER_PAGE_SIZE,
  };
}

const markerPath = (repository: string, since: number, page: number): string =>
  `repos/${repository}/issues/comments?since=${new Date(since).toISOString()}&per_page=${String(MARKER_PAGE_SIZE)}&page=${String(page)}`;

const markerPage = (
  repository: string,
  since: number,
  page: number,
  read: GhRead,
): Op<MarkerPage | undefined> =>
  op('marker-page')(async (ctx) => {
    const text = await ctx.use(
      answerOf(read, ['api', markerPath(repository, since, page), '--jq', MARKER_QUERY]),
    );
    return text === undefined ? undefined : markerPageOf(text);
  });

export function claimMarkers(
  repository: string,
  since: number,
  read: GhRead = ghCall,
): Op<readonly ClaimMarker[], WorkerReportError> {
  return op<{ errors: WorkerReportError }>('claim-markers')(async (ctx) => {
    const failed = (): never =>
      ctx.fail(new WorkerReportError({ message: 'the claim markers cannot be read' }));
    const first = await ctx.use(markerPage(repository, since, 1, read));
    if (first === undefined) return failed();
    const markers: ClaimMarker[] = [...first.markers];
    let last = first.last;
    let next = 2;
    while (!last) {
      const pages = Array.from({ length: MARKER_PAGES_AT_ONCE }, (_, index) => next + index);
      const answered = await ctx.use(
        all(
          pages.map((page) => markerPage(repository, since, page, read)),
          { concurrency: MARKER_PAGES_AT_ONCE },
        ),
      );
      for (const page of answered) {
        if (page === undefined) return failed();
        markers.push(...page.markers);
        last ||= page.last;
      }
      next += MARKER_PAGES_AT_ONCE;
    }
    return markers;
  });
}

export function pullOfIssue(
  repository: string,
  issue: number,
  read: GhRead = ghCall,
): Op<number | undefined> {
  return op('pull-of-issue')(async (ctx) => {
    const owner = repository.split('/')[0] ?? '';
    const path = `repos/${repository}/pulls?state=all&head=${owner}:issue-${String(issue)}&per_page=100`;
    const text = await ctx.use(answerOf(read, ['api', '--paginate', path, '--jq', '.[].number']));
    const first = Number(lines(text ?? '')[0]);
    return Number.isInteger(first) && first > 0 ? first : undefined;
  });
}
