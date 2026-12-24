import { errorCode, errorMessage } from '@better-effect/kernel/guards';
import { ExecError } from '@better-effect/zf-model';
import type { ExecInput } from '@better-effect/zf-ports';

export const EXEC_OUTPUT_LIMIT = 268_435_456;
const MISSING_PROGRAM = 'ENOENT';

function commandOf(input: ExecInput): readonly string[] {
  return [input.command, ...input.args];
}

export function timeoutFailure(input: ExecInput): ExecError {
  return new ExecError({
    message: `${input.command}: no end after ${String(input.timeout)} ms`,
    command: commandOf(input),
    reason: 'timeout',
  });
}

export function failureOf(input: ExecInput, thrown: unknown): ExecError {
  if (thrown instanceof ExecError) return thrown;
  const missing = errorCode(thrown) === MISSING_PROGRAM;
  return new ExecError({
    message: `${input.command}: ${errorMessage(thrown)}`,
    command: commandOf(input),
    reason: missing || input.command === '' ? 'not-installed' : 'failed',
  });
}

export function limitFailure(input: ExecInput): ExecError {
  return new ExecError({
    message: `${input.command}: output is larger than ${String(EXEC_OUTPUT_LIMIT)} bytes`,
    command: commandOf(input),
    reason: 'failed',
  });
}

export function hangFailure(input: ExecInput, checkMs: number): ExecError {
  return new ExecError({
    message: `${input.command}: hung: no process of its tree changed in ${String(checkMs)} ms`,
    command: commandOf(input),
    reason: 'timeout',
  });
}

export function logFailure(input: ExecInput, thrown: unknown): ExecError {
  return new ExecError({
    message: `${input.command}: its log cannot be written: ${errorMessage(thrown)}`,
    command: commandOf(input),
    reason: 'failed',
  });
}

export function stoppedFailure(input: ExecInput): ExecError {
  return new ExecError({
    message: `${input.command}: stopped, the run no longer owns its worktree`,
    command: commandOf(input),
    reason: 'failed',
  });
}
