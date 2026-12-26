import { isNumber } from '@better-effect/kernel/guards';
import { DEFAULT_PLAN_REVIEW } from '@better-effect/zf-model';
import type { PlanReviewConfig } from '@better-effect/zf-model';
import { sectionRecordIn } from './cli-config-section.ts';

const KEY = 'planReview';

export function planReviewIn(
  root: unknown,
  problems: string[],
): { readonly planReview?: PlanReviewConfig } {
  const section = sectionRecordIn(root, KEY, problems);
  if (section === undefined) return {};
  const all: Readonly<Record<string, unknown>> = { ...DEFAULT_PLAN_REVIEW, ...section };
  const { movedBase, baseReturns } = all;
  const isKnown = movedBase === 'runner' || movedBase === 'session';
  const isCount = isNumber(baseReturns) && Number.isSafeInteger(baseReturns) && baseReturns >= 0;
  if (!isKnown) problems.push(`${KEY}.movedBase`);
  if (!isCount) problems.push(`${KEY}.baseReturns`);
  return isKnown && isCount ? { planReview: { movedBase, baseReturns } } : {};
}
