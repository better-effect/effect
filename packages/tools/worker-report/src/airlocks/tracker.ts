import { causeOf, op, panic, settle, settleSync } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { ghCall } from '@better-effect/tools-pick';
import type { GhFailure } from '@better-effect/tools-pick';
import { WorkerReportError } from '../errors.ts';
import type { Claim } from '../model.ts';

export const CLAIM_REF = Object.freeze(/^refs\/heads\/claim\/(?<stage>[a-z-]+)-(?<issue>\d+)$/u);
export const CLAIM_MARKER = Object.freeze(
  /^CLAIM stage=(?<stage>\S+) worker=(?<worker>\S+) .*?lease-until=(?<lease>\S+)/u,
);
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
    const found: Claim[] = [];
    for (const ref of lines(refs)) {
      const groups = CLAIM_REF.exec(ref)?.groups;
      if (groups === undefined) continue;
      const issue = Number(groups['issue']);
      const comments = await ctx.use(
        answerOf(read, [
          'api',
          '--paginate',
          `repos/${repository}/issues/${String(issue)}/comments?per_page=100`,
          '--jq',
          '.[] | .body | select(startswith("CLAIM ")) | @json',
        ]),
      );
      if (comments === undefined) continue;
      const claim = claimOf(issue, groups['stage'] ?? '', bodiesOf(comments));
      if (claim !== undefined) found.push(claim);
    }
    return found;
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
