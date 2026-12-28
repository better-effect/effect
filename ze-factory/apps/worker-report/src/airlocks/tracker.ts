import { all } from '@better-effect/core';
import { causeOf, op, panic, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { ghCall } from '@better-effect/tools-pick';
import type { GhFailure } from '@better-effect/tools-pick';
import type { ClaimMarker } from '../cost-model.ts';
import { WorkerReportError } from '../errors.ts';
import {
  bodiesOf,
  CLAIM_REF,
  claimOf,
  HEAD_BRANCH,
  lines,
  MARKER_QUERY,
  MARKER_PAGES_AT_ONCE,
  markerPageOf,
  markerPath,
} from '../claims-parse.ts';
import type { MarkerPage } from '../claims-parse.ts';
import type { Claim } from '../model.ts';

export const CLAIM_CONCURRENCY = 6;
export type GhRead = (args: readonly string[]) => Op<string, GhFailure>;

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
