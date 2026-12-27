import { sameModelOrFamily, topFamilyOf, WORK_STATES } from '@better-effect/tools-pick';

export const PICK_STATES: readonly string[] = Object.freeze([...WORK_STATES, 'decide']);

const DECIDE_FREE_STATES: readonly string[] = Object.freeze([...WORK_STATES]);

export function statesOf(
  model: string,
  noDecision: readonly string[] = [],
  topModels?: readonly string[],
): readonly string[] {
  const excluded = noDecision.some((name) => sameModelOrFamily(name, model));
  const barred = topModels !== undefined && topFamilyOf(model, topModels) === undefined;
  return excluded || barred ? DECIDE_FREE_STATES : PICK_STATES;
}
