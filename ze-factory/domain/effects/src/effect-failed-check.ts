import { checkStateOf } from '@better-effect/zf-model';
import type { WorkState } from '@better-effect/zf-model';
import { VERDICT_CHECK } from '@better-effect/zf-work-order';
import type { Gathered } from './effect-gather.ts';

const VERDICT_JOB = 'Verdict';
const REVIEW_CHECKS: readonly string[] = Object.freeze([VERDICT_JOB, VERDICT_CHECK]);
const AGGREGATE_CHECK = 'CI';

export const REVIEW_ONLY_WHY =
  'no job of the PR failed: `Verdict` fails until this review approves the head, and `CI` fails with it. GREEN cannot repair that. Send no failed-check marker and no move to green for it: go on with the review (`ai-sdlc/responsibilities/code-review/review-code.md`), and approve or request changes';

export const RERUN_VERDICT_WHY =
  'rerun-verdict follows a success status. In merge it also goes alone, when `review/verdict` is a success on the head and the job `Verdict` is red';

function verdictJobStuck(g: Pick<Gathered, 'snapshot'>): boolean {
  const checks = g.snapshot.pull?.checks ?? [];
  const states = (name: string): readonly string[] =>
    checks.filter((check) => check.name === name).map(checkStateOf);
  const review = states(VERDICT_CHECK);
  return (
    review.length > 0 &&
    review.every((state) => state === 'success') &&
    states(VERDICT_JOB).includes('failure')
  );
}

export function rerunVerdictProblem(
  afterSuccess: boolean,
  state: WorkState,
  g: Pick<Gathered, 'snapshot'>,
): string | undefined {
  return afterSuccess || (state === 'merge' && verdictJobStuck(g)) ? undefined : RERUN_VERDICT_WHY;
}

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
