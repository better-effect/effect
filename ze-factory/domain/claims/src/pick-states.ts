import { WORK_STATES, sameModelOrFamily } from '@better-effect/tools-pick';

export const PICK_STATES: readonly string[] = Object.freeze([...WORK_STATES, 'decide']);

const DECIDE_FREE_STATES: readonly string[] = Object.freeze([...WORK_STATES]);

export interface StateLimits {
  readonly line?: readonly string[] | undefined;
  readonly run?: readonly string[] | undefined;
}

export function statesOf(
  model: string,
  noDecision: readonly string[] = [],
  limits: StateLimits = {},
): readonly string[] {
  const base = noDecision.some((name) => sameModelOrFamily(name, model))
    ? DECIDE_FREE_STATES
    : PICK_STATES;
  const { line, run } = limits;
  return base.filter((state) => (line?.includes(state) ?? true) && (run?.includes(state) ?? true));
}
