import path from 'node:path';
import { all } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { RUN_FILES, tried } from '@better-effect/zf-model';
import type { DirectorConfig, RunRecord, StateError, UsageError } from '@better-effect/zf-model';
import { parseWorkOrder } from '@better-effect/zf-work-order';
import type { ContributeDeps } from './cli-types.ts';

const READS_WIDTH = 6;

function orderProblem(deps: ContributeDeps, run: RunRecord): Op<string | undefined> {
  return op('dry-start-order')(async (ctx) => {
    const name = `the run of #${String(run.issue)}`;
    const read = await ctx.use(tried(deps.files.readText(path.join(run.runDir, RUN_FILES.order))));
    if (!read.ok) return `${name}: its work order cannot be read: ${read.error.message}`;
    if (read.value === undefined) {
      return run.promptSentAt === null ? undefined : `${name}: its work order is missing`;
    }
    return parseWorkOrder(read.value) === undefined
      ? `${name}: the new code cannot read its work order`
      : undefined;
  });
}

export function dryStart(
  deps: ContributeDeps,
  config: Op<DirectorConfig, StateError | UsageError> | undefined,
): Op<readonly string[]> {
  return op('dry-start')(async (ctx) => {
    const problems: string[] = [];
    if (config !== undefined) {
      const decoded = await ctx.use(tried(config));
      if (!decoded.ok) problems.push(decoded.error.message);
    }
    const state = await ctx.use(tried(deps.files.state.read()));
    if (!state.ok) return [...problems, state.error.message];
    const runs = (state.value?.slots ?? []).flatMap(({ role, run }) =>
      role === 'worker' && run !== null ? [run] : [],
    );
    const found = await ctx.use(
      all(
        runs.map((run) => orderProblem(deps, run)),
        { concurrency: READS_WIDTH },
      ),
    );
    return [...problems, ...found.filter((problem) => problem !== undefined)];
  });
}
