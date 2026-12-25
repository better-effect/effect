import { all } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { errorText, readOf } from '@better-effect/zf-model';
import type { GroupRun, QueueState } from '@better-effect/zf-model';
import type { MergeQueuePort } from '@better-effect/zf-ports';

export const GROUP_LOG_LIMIT = 10;
export const GROUP_LOG_CONCURRENCY = 4;
const FAILED_CONCLUSIONS: readonly string[] = Object.freeze([
  'failure',
  'timed_out',
  'cancelled',
  'startup_failure',
]);

export interface GroupCheck extends GroupRun {
  readonly logOmitted?: true;
}

export interface GroupFacts {
  readonly checks: readonly GroupCheck[] | { readonly error: string };
  readonly logs: ReadonlyMap<number, string>;
}

export function removedAtOf(queue: QueueState): string | undefined {
  const newest = queue.events.at(-1);
  return newest?.kind === 'removed' ? newest.at : undefined;
}

function failedOf(runs: readonly GroupRun[]): readonly number[] {
  const ids = runs
    .filter((run) => FAILED_CONCLUSIONS.includes(run.conclusion))
    .map((run) => run.runId)
    .filter((id): id is number => id !== null);
  return [...new Set(ids)];
}

export function groupFacts(
  tracker: MergeQueuePort,
  pull: number,
  removedAt: string,
  readLog: (run: number) => Op<string>,
): Op<GroupFacts> {
  return op('group-runs')(async (ctx) => {
    const read = await ctx.use(readOf(tracker.groupRuns(pull, removedAt)));
    if (!read.ok) return { checks: { error: errorText(read.error) }, logs: new Map() };
    const wanted = failedOf(read.value).slice(0, GROUP_LOG_LIMIT);
    const texts = await ctx.use(
      all(
        wanted.map((run) => readLog(run)),
        { concurrency: GROUP_LOG_CONCURRENCY },
      ),
    );
    const logs = new Map(wanted.map((run, at) => [run, texts[at] ?? ''] as const));
    const checks = read.value.map((run) =>
      run.runId !== null &&
      FAILED_CONCLUSIONS.includes(run.conclusion) &&
      !wanted.includes(run.runId)
        ? { ...run, logOmitted: true as const }
        : run,
    );
    return { checks, logs };
  });
}
