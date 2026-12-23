import { WORK_STATES } from '@better-effect/tools-pick';

export const PICK_STATES: readonly string[] = Object.freeze([...WORK_STATES, 'decide']);

const DECIDE_FREE_STATES: readonly string[] = Object.freeze([...WORK_STATES]);

export function statesOf(model: string, noDecision: readonly string[] = []): readonly string[] {
  return noDecision.includes(model) ? DECIDE_FREE_STATES : PICK_STATES;
}
