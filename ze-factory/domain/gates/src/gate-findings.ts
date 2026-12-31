import type { GateFinding } from '@better-effect/zf-model';
import type { GateName } from './gate-parse.ts';
import type { Step } from './gate-types.ts';

export const PR_SIZE_TASK = 'tools:pr-size';
export const PR_SIZE_EXIT =
  'The PR is larger than the size limit. A smaller PR is a change of the plan: hand the item back to plan with the plan-gap hand-off, with no push.';
export const RED_SCOPE_UNREAD_EXIT =
  'The approved red-files list of the plan was not read. Move these files to GREEN, or answer blocked: a person must add the stage=plan-review line to the verdict (ze-factory/docs/runner/gates.md).';
export const OUTSIDE_EXIT =
  'These specs are outside your change, and each of them failed again when it ran alone. When they fail on origin/main too, end with `blocked` and a cause that starts with `environment:`: the runner retries the item later and counts nothing against you, and it needs no record. Otherwise fix the change that breaks them.';
export const NO_STUBS_AT_RED_NOTE =
  'The group no-stubs is not checked at RED: its FAIL in the log is expected.';

export function findingOf(what: string, logs: readonly string[] = [], exit?: string): GateFinding {
  return { what, logs, exit };
}

export function findingsFollowUp(gate: GateName, findings: readonly GateFinding[]): Step {
  return { kind: 'follow-up', gate, findings };
}
