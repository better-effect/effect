import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { parseJson } from '@better-effect/tools-io';
import { RUN_FILES } from '@better-effect/zf-model';
import type { ResultFile, StateError } from '@better-effect/zf-model';
import type { RunFolderPort } from '@better-effect/zf-ports';
import { isWorkOrder } from './order-schema.ts';
import { RUNNER_FILE_MAX } from './result-files.ts';

export function runTargetsOf(
  files: Pick<RunFolderPort, 'readSafe'>,
  runDir: string,
  result: ResultFile,
): Op<readonly string[] | undefined, StateError> {
  return op<{ errors: StateError }>('run-targets-of-order')(async (ctx) => {
    if (result.requests?.some((request) => request.kind === 'run-target') !== true)
      return undefined;
    const read = await ctx.use(files.readSafe(runDir, RUN_FILES.order, RUNNER_FILE_MAX));
    if (read.kind !== 'text') return undefined;
    const parsed = parseJson(read.text);
    return parsed.kind === 'ok' && isWorkOrder(parsed.value) ? parsed.value.runTargets : undefined;
  });
}
