import path from 'node:path';
import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { RUN_FILES, jobFolderOf, privateFolderOf } from '@better-effect/zf-model';
import type { DirectorState, StateError } from '@better-effect/zf-model';
import type { Log, RunFolderInfo, RunFolderPort } from '@better-effect/zf-ports';
import { DAY_MS } from './housekeeping.ts';

const GIT_MARK = '.git';

export interface RunFolderRule {
  readonly live: ReadonlySet<string>;
  readonly now: number;
  readonly days: number;
  readonly failedDays: number;
}
export interface RunFolderInput extends RunFolderRule {
  readonly runs: RunFolderPort;
  readonly root: string;
  readonly home: string;
  readonly log: Log;
}

export function liveRunDirs(state: DirectorState): ReadonlySet<string> {
  return new Set(state.slots.flatMap((slot) => (slot.run === null ? [] : [slot.run.runDir])));
}

export function runFoldersPastRetention(
  rows: readonly RunFolderInfo[],
  rule: RunFolderRule,
): readonly RunFolderInfo[] {
  return rows.filter((row) => {
    if (rule.live.has(row.dir)) return false;
    const keepMs = (row.failed ? rule.failedDays : rule.days) * DAY_MS;
    return rule.now - row.changedAt >= keepMs;
  });
}

function holdsLegacyScratch(runs: RunFolderPort, dir: string): Op<boolean, StateError> {
  return op<{ errors: StateError }>('housekeeping-legacy-scratch')(async (task) => {
    const folder = path.join(dir, RUN_FILES.scratchFolder);
    if (!(await task.use(runs.exists(dir, RUN_FILES.scratchFolder)))) return false;
    for (const name of await task.use(runs.list(folder))) {
      if (await task.use(runs.exists(path.join(folder, name), GIT_MARK))) return true;
    }
    return false;
  });
}

function removeRun(input: RunFolderInput, dir: string): Op<void, StateError> {
  return op<{ errors: StateError }>('housekeeping-remove-run')(async (task) => {
    const runID = path.relative(input.root, dir);
    if (runID !== '') {
      await task.use(input.runs.remove(jobFolderOf(input.home, runID)));
      await task.use(input.runs.remove(privateFolderOf(input.home, runID)));
    }
    await task.use(input.runs.remove(dir));
  });
}

export function removeOldRunFolders(input: RunFolderInput): Op<number, StateError> {
  return op<{ errors: StateError }>('housekeeping-run-folders')(async (task) => {
    const rows = await task.use(input.runs.listRuns(input.root));
    let removed = 0;
    for (const row of runFoldersPastRetention(rows, input)) {
      const kept = await task.use(settle(holdsLegacyScratch(input.runs, row.dir)));
      if (kept.kind !== 'ok' || kept.value) continue;
      const gone = await task.use(settle(removeRun(input, row.dir)));
      if (gone.kind !== 'ok') continue;
      removed += 1;
      input.log.event({
        event: 'run-folder-removed',
        detail: {
          dir: row.dir,
          failed: row.failed,
          ageDays: Math.floor((input.now - row.changedAt) / DAY_MS),
        },
      });
    }
    return removed;
  });
}
