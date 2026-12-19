import { NamedError } from '@better-effect/kernel';
import type { Result } from '@better-effect/kernel';
import type { ExitCode, FailureClass } from './model.ts';

export class CheckFailed extends NamedError('CheckFailed')<{
  readonly message: string;
  readonly check: string;
  readonly fix: string;
}> {}

export class UsageError extends NamedError('UsageError')<{ readonly message: string }> {}

export class WiringFault extends NamedError('WiringFault')<{ readonly message: string }> {}

export class Declined extends NamedError('Declined')<{ readonly message: string }> {}

export class PromptError extends NamedError('PromptError')<{ readonly message: string }> {}

export class DirectorRunning extends NamedError('DirectorRunning')<{
  readonly message: string;
  readonly pid: number;
}> {}

export class ExecError extends NamedError('ExecError')<{
  readonly message: string;
  readonly command: readonly string[];
  readonly reason: 'not-installed' | 'timeout' | 'failed';
}> {}

export class HerdrError extends NamedError('HerdrError')<{
  readonly message: string;
  readonly code: string;
}> {}

export class CoreError extends NamedError('CoreError')<{
  readonly message: string;
  readonly code: string;
}> {}

export class TrackerError extends NamedError('TrackerError')<{
  readonly message: string;
  readonly class: FailureClass;
  readonly status: number | undefined;
  readonly write: boolean;
}> {}

export class GitError extends NamedError('GitError')<{
  readonly message: string;
  readonly args: readonly string[];
  readonly stderr: string;
}> {}

export class StateError extends NamedError('StateError')<{
  readonly message: string;
  readonly file: string;
  readonly problems: readonly string[];
}> {}

export class ResultInvalid extends NamedError('ResultInvalid')<{
  readonly message: string;
  readonly problems: readonly string[];
}> {}

export class EffectRefused extends NamedError('EffectRefused')<{
  readonly message: string;
  readonly index: number;
  readonly kind: string;
  readonly reason: string;
}> {}

export class OwnershipLost extends NamedError('OwnershipLost')<{
  readonly message: string;
  readonly issue: number;
  readonly runId: string;
}> {}

export class GateFailed extends NamedError('GateFailed')<{
  readonly message: string;
  readonly gate: string;
  readonly log: string;
}> {}

export const HERDR_CODES = Object.freeze({
  notInstalled: 'not-installed',
  noAnswer: 'no-answer',
  badJson: 'bad-json',
  failed: 'failed',
  notFound: 'agent_not_found',
  timeout: 'timeout',
  notReady: 'agent_not_ready',
  blocked: 'agent_blocked',
  stalled: 'agent_prompt_stalled',
} as const);

export const CORE_CODES = Object.freeze({
  notInstalled: 'not-installed',
  noAnswer: 'no-answer',
  badJson: 'bad-json',
  failed: 'failed',
  notFound: 'not_found',
  finished: 'finished',
  blocked: 'blocked',
  statusMismatch: 'status_mismatch',
  nameTaken: 'name_taken',
  unavailable: 'unavailable',
  cancelled: 'cancelled',
  notOurs: 'not_ours',
  busy: 'busy',
  notReady: 'not_ready',
} as const);

export type DirectorFailure =
  | CheckFailed
  | UsageError
  | Declined
  | PromptError
  | DirectorRunning
  | StateError;

export function exitCodeOf(failure: DirectorFailure): ExitCode {
  switch (failure.name) {
    case 'CheckFailed':
    case 'PromptError':
      return 1;
    case 'UsageError':
      return 2;
    case 'Declined':
      return 3;
    case 'StateError':
      return 4;
    case 'DirectorRunning':
      return 5;
    default:
      return failure satisfies never;
  }
}

export function failLine(text: string, fix: string): string {
  return fix === '' ? `contribute: ${text}` : `contribute: ${text}. Fix: ${fix}`;
}

export function messageOf(result: Exclude<Result<unknown, unknown>, { kind: 'ok' }>): string {
  switch (result.kind) {
    case 'failure':
      return String(Reflect.get(Object(result.error), 'message'));
    case 'defect':
      return String(result.defect);
    case 'aborted':
      return String(result.reason);
    default:
      return result satisfies never;
  }
}
