import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { RUN_FILES } from '@better-effect/zf-model';
import type { StateError, WorkOrder } from '@better-effect/zf-model';
import type { StatePack } from '@better-effect/zf-process-rules';
import type { RunFiles } from '@better-effect/zf-state';
import { renderFollowUp } from './follow-up-text.ts';
import type { FollowUpCause } from './follow-up-text.ts';
import { writeTreeSteps } from './order-steps.ts';
import { RESULT_SCHEMA } from './result-schema.ts';
import { renderOrder } from './work-order-text.ts';

const JSON_INDENT = 2;

export function writeOrder(
  files: RunFiles,
  order: WorkOrder,
  pack?: StatePack,
  steps?: readonly string[],
): Op<void, StateError> {
  const dir = order.runDir;
  return op<{ errors: StateError }>('write-order')(async (ctx) => {
    await ctx.use(files.remove(`${dir}/${RUN_FILES.result}`));
    await ctx.use(files.remove(`${dir}/${RUN_FILES.resultTemp}`));
    await ctx.use(
      files.writeText(
        `${dir}/${RUN_FILES.order}`,
        `${JSON.stringify(order, undefined, JSON_INDENT)}\n`,
      ),
    );
    await ctx.use(
      files.writeText(`${dir}/${RUN_FILES.orderText}`, renderOrder(order, pack, steps)),
    );
    await ctx.use(writeTreeSteps(files, dir, steps));
    await ctx.use(
      files.writeText(
        order.resultSchema,
        `${JSON.stringify(RESULT_SCHEMA, undefined, JSON_INDENT)}\n`,
      ),
    );
  });
}

export function nextFollowUpIndex(names: readonly string[]): number {
  const found = names
    .map((name) => /^work-order-(\d+)\.md$/u.exec(name)?.[1])
    .filter((digits): digits is string => digits !== undefined)
    .map(Number);
  return Math.max(1, ...found) + 1;
}

export function writeFollowUp(
  files: RunFiles,
  order: WorkOrder,
  cause: FollowUpCause,
): Op<{ readonly k: number; readonly path: string }, StateError> {
  const dir = order.runDir;
  return op<{ errors: StateError }>('write-follow-up')(async (ctx) => {
    const k = nextFollowUpIndex(await ctx.use(files.list(dir)));
    if (await ctx.use(files.exists(`${dir}/${RUN_FILES.result}`))) {
      await ctx.use(
        files.rename(`${dir}/${RUN_FILES.result}`, `${dir}/result-${String(k - 1)}.json`),
      );
    }
    await ctx.use(files.remove(`${dir}/${RUN_FILES.resultTemp}`));
    const path = `${dir}/work-order-${String(k)}.md`;
    await ctx.use(files.writeText(path, renderFollowUp(order, k, cause)));
    return { k, path };
  });
}

export const followUpOf = writeFollowUp;
