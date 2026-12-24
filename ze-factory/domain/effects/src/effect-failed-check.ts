import { checkStateOf } from '@better-effect/zf-model';
import type { WorkState } from '@better-effect/zf-model';
import type { Gathered } from './effect-gather.ts';

const REVIEW_CHECKS: readonly string[] = Object.freeze(['Verdict', 'review/verdict']);
const AGGREGATE_CHECK = 'CI';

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
