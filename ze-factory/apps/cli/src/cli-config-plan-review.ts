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
  if (!Object.hasOwn(section, 'movedBase')) return { planReview: DEFAULT_PLAN_REVIEW };
  const { movedBase } = section;
  if (movedBase === 'runner' || movedBase === 'session') return { planReview: { movedBase } };
  problems.push(`${KEY}.movedBase`);
  return {};
}
