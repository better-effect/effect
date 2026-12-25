import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { isArray, isString } from '@better-effect/kernel/guards';
import { parseJson } from '@better-effect/tools-io';
import { RUN_FILES } from '@better-effect/zf-model';
import type { StateError } from '@better-effect/zf-model';
import type { RunFiles } from '@better-effect/zf-state';

const STEPS_MAX_BYTES = 4096;

function fileOf(runDir: string): string {
  return `${runDir}/${RUN_FILES.treeSteps}`;
}

export function writeTreeSteps(
  files: RunFiles,
  runDir: string,
  steps: readonly string[] | undefined,
): Op<void, StateError> {
  return steps === undefined
    ? files.remove(fileOf(runDir))
    : files.writeText(fileOf(runDir), `${JSON.stringify(steps)}\n`);
}

export function readTreeSteps(
  files: RunFiles,
  runDir: string,
): Op<readonly string[] | undefined, StateError> {
  return op<{ errors: StateError }>('read-tree-steps')(async (ctx) => {
    const read = await ctx.use(files.readSafe(fileOf(runDir), STEPS_MAX_BYTES));
    if (read.kind === 'missing') return undefined;
    const parsed = read.kind === 'text' ? parseJson(read.text) : undefined;
    const value = parsed?.kind === 'ok' ? parsed.value : undefined;
    return isArray(value) && value.every((step) => isString(step)) ? value : [];
  });
}
