import { CAP_DRAIN_CAUSE, STOP_CAUSE } from './director-fault.ts';
import type { EndReason, StopKind } from './model.ts';

export const CAP_STOP_CAUSE = 'cap-drain';
export const RUNNER_STOP_CAUSES = Object.freeze({
  'self-update': 'self-update-drain',
  breaker: 'breaker-drain',
  error: 'runner-error-drain',
} as const);
export const SELF_UPDATE_CUT_CAUSE = 'self-update-drain-timeout';

export interface StopSource {
  readonly kind: StopKind;
  readonly reason: EndReason | undefined;
}

export function stopCauseOf(signal: StopSource): string {
  const { kind, reason } = signal;
  if (reason === 'cap') return kind === 'now' ? CAP_DRAIN_CAUSE : CAP_STOP_CAUSE;
  if (reason === 'self-update' && kind === 'now') return SELF_UPDATE_CUT_CAUSE;
  if (reason === 'self-update' || reason === 'breaker' || reason === 'error') {
    return RUNNER_STOP_CAUSES[reason];
  }
  return STOP_CAUSE;
}

export function isRunnerStopCause(cause: string | undefined): boolean {
  return (
    cause === SELF_UPDATE_CUT_CAUSE ||
    Object.values(RUNNER_STOP_CAUSES).some((each) => each === cause)
  );
}
