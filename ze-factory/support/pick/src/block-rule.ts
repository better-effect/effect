import { AUTHOR_STATES, DECISION_LABEL, BLOCKED_REASON, isModelDecision } from './model.ts';
import type { Blocker } from './model.ts';

export function blockReason(state: string, found: readonly Blocker[]): string | undefined {
  const open = found.filter((blocker) => blocker.open && !isModelDecision(blocker));
  if (!AUTHOR_STATES.includes(state)) {
    return open.length > 0 ? 'Open dependencies prevent review or decision' : undefined;
  }
  return open.some((blocker) => !blocker.labels.includes(DECISION_LABEL))
    ? 'Open dependency other than a decision'
    : undefined;
}

export function decisionHolds(
  state: string,
  reason: string | undefined,
  blockers: readonly Blocker[],
): boolean {
  return (
    AUTHOR_STATES.includes(state) &&
    reason === BLOCKED_REASON &&
    blockers.some(
      (blocker) =>
        blocker.open && blocker.labels.includes(DECISION_LABEL) && !isModelDecision(blocker),
    )
  );
}
