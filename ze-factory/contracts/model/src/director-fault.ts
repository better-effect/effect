import type { Cooldown, DirectorFailures } from './model.ts';

export const FAILURES_BEFORE_SKIP = 2;
export const FAILURES_IN_TOTAL = 3;
export const STOP_CAUSE = 'stopped-by-a-person';
export const SELF_CHECK_CAUSE = 'self-check-failed';
export const BLOCKED_DIALOG_RUNNING = 'blocked-dialog-running';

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
  'work-order-missing',
  'route-invalid',
  'run-folder-unwritable',
  'run-folder-unreadable',
  'snapshot-unreadable',
  'release-unknown',
  SELF_CHECK_CAUSE,
  'not-eligible',
  'died',
  'outage',
  'rate-limited',
  'ambiguous-write',
  'credentials-lost',
  'permission-denied',
  'stale',
  'unrecognized',
]);

export const DIRECTOR_SIDE_PREFIXES: readonly string[] = Object.freeze([
  'prepare-failed',
  'base-unavailable',
  'ownership-unknown',
  'defect:',
  'gate-failed: git',
  'gate-failed: gate-token:',
  'gate-failed: gate-output:',
]);

export function isDirectorSideCause(cause: string | undefined): boolean {
  if (cause === undefined) return false;
  return (
    DIRECTOR_SIDE_CAUSES.includes(cause) ||
    DIRECTOR_SIDE_PREFIXES.some((prefix) => cause.startsWith(prefix))
  );
}

export interface FailureCounts {
  readonly model: number;
  readonly director: number;
  readonly directorCause: string | undefined;
}

export function countsOf(cooldown: Cooldown): FailureCounts {
  return {
    model: cooldown.failures,
    director: cooldown.director?.count ?? 0,
    directorCause: cooldown.director?.cause,
  };
}

export function directorFailuresAfter(
  old: DirectorFailures | undefined,
  cause: string,
): DirectorFailures {
  return { count: (old?.count ?? 0) + 1, cause };
}

export function skipWhyOf(cooldown: Cooldown): string | undefined {
  const counts = countsOf(cooldown);
  if (counts.model >= FAILURES_BEFORE_SKIP) return `failed ${String(counts.model)} times`;
  if (counts.director >= FAILURES_BEFORE_SKIP) {
    return `the agent-director failed ${String(counts.director)} times: ${counts.directorCause ?? cooldown.why}`;
  }
  const total = counts.model + counts.director;
  return total >= FAILURES_IN_TOTAL
    ? `failed ${String(total)} times: the model ${String(counts.model)}, the agent-director ${String(counts.director)}`
    : undefined;
}
