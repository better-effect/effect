import { attempt } from '../airlocks/attempt.ts';
import { ExitCode } from '../exit-codes.ts';
import { formatChanged, formatRecord } from './format-stage.ts';
import { StageFailure, exitCodeOf, stageFailureExit, writeRecord } from './run.ts';
import type { Run } from './run.ts';
import { errorMessage } from '@better-effect/kernel/guards';
import { notImplemented } from '@better-effect/kernel';

export const runPipeline: (run: Run) => Promise<ExitCode> = notImplemented;

export async function failRun(run: Run, cause: unknown): Promise<ExitCode> {
  const code = exitCodeOf([
    ...run.results,
    cause instanceof StageFailure ? stageFailureExit(cause) : ExitCode.INTERNAL,
  ]);
  run.notes.push(errorMessage(cause));
  await attempt(async () => formatChanged(run));
  const written = await attempt(async () => writeRecord(run, code));
  if (written.kind === 'ok') await attempt(async () => formatRecord(run));
  return code;
}
