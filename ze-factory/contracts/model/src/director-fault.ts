import { FAILURE_CLASSES } from './constants.ts';
import type { Cooldown, DirectorFailures } from './model.ts';

export const FAILURES_BEFORE_SKIP = 2;
export const STOP_CAUSE = 'stopped-by-a-person';
export const NO_WORK_CAUSE = 'no-result-no-work';

export const DIRECTOR_SIDE_CAUSES: readonly string[] = Object.freeze([
  'session-not-ready',
  'session-lost',
  'prompt-not-accepted',
  'prompt-not-delivered',
  'blocked-dialog',
  'unsafe-line',
  'start-needs-person',
  'start-exited',
  'worktree-add-failed',
  'no-worktree-name',
  'order-invalid',
  'run-folder-unwritable',
  'run-folder-unreadable',
  'snapshot-unreadable',
  'work-order-missing',
  'route-invalid',
  'not-eligible',
  'release-unknown',
  'effect-refused',
  'effect-refused-after-release',
  'died',
  NO_WORK_CAUSE,
  STOP_CAUSE,
  ...FAILURE_CLASSES,
]);

export const DIRECTOR_SIDE_PREFIXES: readonly string[] = Object.freeze([
  'prepare-failed',
  'base-unavailable',
  'ownership-unknown',
  'defect:',
  'gate-failed: git:',
]);

export function isDirectorSideCause(cause: string | undefined): boolean {
  if (cause === undefined) return false;
  return (
    DIRECTOR_SIDE_CAUSES.includes(cause) ||
    DIRECTOR_SIDE_PREFIXES.some((prefix) => cause.startsWith(prefix))
  );
}

export interface FailureCount {
  readonly model: number;
  readonly director: number;
  readonly directorCause: string | undefined;
}

export function countedFailures(cooldown: Cooldown, fingerprint: string | undefined): FailureCount {
  const stored = cooldown.director;
  const oldDirectorEntry = stored === undefined && isDirectorSideCause(cooldown.why);
  const current =
    stored !== undefined && fingerprint !== undefined && stored.fingerprint === fingerprint;
  return {
    model: oldDirectorEntry ? 0 : cooldown.failures,
    director: current ? stored.count : 0,
    directorCause: current ? stored.cause : undefined,
  };
}

export function directorFailuresAfter(
  old: DirectorFailures | undefined,
  input: { readonly cause: string; readonly fingerprint: string },
): DirectorFailures {
  const same = old?.fingerprint === input.fingerprint;
  return {
    count: (same ? old.count : 0) + 1,
    fingerprint: input.fingerprint,
    cause: input.cause,
  };
}

export function skipWhyOf(cooldown: Cooldown, fingerprint: string | undefined): string | undefined {
  const counted = countedFailures(cooldown, fingerprint);
  if (counted.model >= FAILURES_BEFORE_SKIP) return `failed ${String(counted.model)} times`;
  return counted.director >= FAILURES_BEFORE_SKIP
    ? `the agent-director failed ${String(counted.director)} times: ${counted.directorCause ?? cooldown.why}`
    : undefined;
}
