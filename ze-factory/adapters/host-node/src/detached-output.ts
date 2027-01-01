import { err, ok, settleSync } from '@better-effect/kernel';
import type { OpResult } from '@better-effect/kernel';
import { errorMessage } from '@better-effect/kernel/guards';
import { ExecError } from '@better-effect/zf-model';
import type { ExecError as ExecErrorType } from '@better-effect/zf-model';
import type { ExecInput, ExecOutput } from '@better-effect/zf-ports';
import { jobFilesOf } from './detached-job.ts';
import type { JobEnd, LiveJob } from './detached-watch.ts';
import type { DetachedHost } from './detached-host.ts';
import { timeoutFailure } from './exec-failures.ts';

export function fault(
  input: ExecInput,
  why: string,
  reason: ExecErrorType['reason'],
): ExecErrorType {
  return new ExecError({
    message: `${input.command}: ${why}`,
    command: [input.command, ...input.args],
    reason,
  });
}

type Unfinished = Exclude<JobEnd, { readonly kind: 'exit' }>;

function endFault(input: ExecInput, end: Unfinished, limitMs: number): ExecErrorType {
  const { kind } = end;
  switch (kind) {
    case 'timeout':
      return timeoutFailure({ ...input, timeout: limitMs });
    case 'hung':
      return fault(
        input,
        `hung: no process of its tree changed in ${String(input.hang?.checkMs)} ms`,
        'timeout',
      );
    case 'too-large':
      return fault(input, 'output is larger than the limit', 'failed');
    case 'lost':
      return fault(input, 'its detached job ended with no exit file', 'failed');
    case 'left':
      return fault(input, 'left to the next runner', 'failed');
    case 'stopped':
      return fault(input, 'stopped, the run no longer owns its worktree', 'failed');
    default:
      return kind satisfies never;
  }
}

export function outputOf(
  host: DetachedHost,
  live: LiveJob,
  input: ExecInput,
  end: JobEnd,
): OpResult<ExecOutput, ExecErrorType> {
  const { folder, job } = live;
  const files = jobFilesOf(folder, job.id);
  const { logFile } = input;
  if (end.kind === 'left') return err(endFault(input, end, job.limitMs));
  if (logFile !== undefined) {
    const copied = settleSync(() => {
      host.append(files.log, logFile);
    });
    if (copied.kind !== 'ok') {
      const why = `its log cannot be written: ${errorMessage(copied.defect)}`;
      return err(fault(input, why, 'failed'));
    }
  }
  if (end.kind !== 'exit') return err(endFault(input, end, job.limitMs));
  if (end.exit.missing) return err(fault(input, 'the program is not found', 'not-installed'));
  const { code } = end.exit;
  if (logFile !== undefined) return ok({ code, stdout: '', stderr: '' });
  return ok({ code, stdout: host.read(files.log) ?? '', stderr: host.read(files.errors) ?? '' });
}
