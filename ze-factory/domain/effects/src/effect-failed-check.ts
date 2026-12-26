import { checkStateOf } from '@better-effect/zf-model';
import type { PullCheck, WorkState } from '@better-effect/zf-model';
import { approvedVerdict } from '@better-effect/zf-process-rules';
import { VERDICT_CHECK } from '@better-effect/zf-work-order';
import type { Gathered } from './effect-gather.ts';

const VERDICT_JOB = 'Verdict';
const REVIEW_CHECKS: readonly string[] = Object.freeze([VERDICT_JOB, VERDICT_CHECK]);
const AGGREGATE_CHECK = 'CI';
const LATEST = Number.POSITIVE_INFINITY;
const EARLIEST = Number.NEGATIVE_INFINITY;
const UNPROVEN_WHY =
  'no proof that Verdict started before the success of review/verdict, so a re-run could repeat: read its log';

export const REVIEW_ONLY_WHY =
  'no job of the PR failed: `Verdict` fails until this review approves the head, and `CI` fails with it. GREEN cannot repair that. Send no failed-check marker and no move to green for it: go on with the review (`ai-sdlc/responsibilities/code-review/review-code.md`), and approve or request changes';

export function reviewOnlyFailure(
  key: string,
  state: WorkState,
  g: Pick<Gathered, 'snapshot'>,
): string | undefined {
  if (key !== 'failed-check' || state !== 'code-review') return undefined;
  const failed = (g.snapshot.pull?.checks ?? [])
    .filter((check) => checkStateOf(check) === 'failure')
    .map((check) => check.name);
  const review = failed.some((name) => REVIEW_CHECKS.includes(name));
  const other = failed.some((name) => name !== AGGREGATE_CHECK && !REVIEW_CHECKS.includes(name));
  return review && !other ? REVIEW_ONLY_WHY : undefined;
}

function timeOf(check: PullCheck, unread: number): number {
  const at = Date.parse(check.at ?? '');
  return Number.isFinite(at) ? at : unread;
}

function newestOf(checks: readonly PullCheck[], name: string): PullCheck | undefined {
  const named = checks.filter((check) => check.name === name);
  return named.toSorted((a, b) => timeOf(a, LATEST) - timeOf(b, LATEST)).at(-1);
}

function checksProblem(checks: readonly PullCheck[]): string | undefined {
  const status = newestOf(checks, VERDICT_CHECK);
  if (status === undefined || checkStateOf(status) !== 'success') {
    return 'the head has no success of review/verdict';
  }
  const job = newestOf(checks, VERDICT_JOB);
  if (job === undefined || checkStateOf(job) !== 'failure') return 'the job Verdict is not red';
  return timeOf(job, LATEST) < timeOf(status, EARLIEST) ? undefined : UNPROVEN_WHY;
}

export function verdictRerunProblem(
  gathered: Pick<Gathered, 'snapshot' | 'markers'>,
): string | undefined {
  const { pull } = gathered.snapshot;
  if (pull === undefined) return 'the item has no pull request';
  const approved = approvedVerdict(gathered.markers, 'code-review')?.fields.get('sha');
  if (approved !== pull.headSha) {
    return 'rerun-verdict follows a success status, or needs an approved head';
  }
  const queued = gathered.markers.some(
    (marker) => marker.key === 'queued' && marker.fields.get('sha') === pull.headSha,
  );
  return queued
    ? 'a QUEUED marker names this head: read the log of Verdict'
    : checksProblem(pull.checks);
}
