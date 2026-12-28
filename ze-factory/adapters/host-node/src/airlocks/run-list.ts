import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { airlock, op, settleSync } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { stateErrorOf } from '@better-effect/zf-model';
import type { StateError } from '@better-effect/zf-model';
import type { RunFolderInfo } from '@better-effect/zf-ports';
import { failedEnding } from '../run-ending.ts';

export const RUN_LIST_DEPTH = 4;
export const RUNS_PER_TURN = 5;
const MARK_FILE = 'run-id';
const ENDING_FILE = 'ending.json';
const LEGACY_SCRATCH = 'scratch-worktrees';

function guarded<A>(target: string, make: () => A): Op<A, StateError> {
  return airlock<StateError>({
    classify: (thrown) => stateErrorOf(target, thrown),
    retryOnError: false,
  })(make);
}

function runInfoOf(dir: string): Op<RunFolderInfo, StateError> {
  return guarded(dir, () => {
    const newestIn = (folder: string): number => {
      const modified = (target: string): number => {
        const seen = settleSync(() => statSync(target).mtimeMs);
        return seen.kind === 'ok' ? seen.value : 0;
      };
      const read = settleSync(() => readdirSync(folder, { withFileTypes: true }));
      let newest = modified(folder);
      if (read.kind !== 'ok') return newest;
      for (const entry of read.value) {
        if (entry.name === LEGACY_SCRATCH) continue;
        const full = path.join(folder, entry.name);
        newest = Math.max(newest, modified(full), entry.isDirectory() ? newestIn(full) : 0);
      }
      return newest;
    };
    const read = settleSync(() => readFileSync(path.join(dir, ENDING_FILE), 'utf8'));
    const ending = read.kind === 'ok' ? read.value : undefined;
    return { dir, changedAt: newestIn(dir), failed: failedEnding(ending) };
  });
}

export function runDirsOf(root: string): Op<readonly string[], StateError> {
  return guarded(root, () => {
    const found: string[] = [];
    const walk = (folder: string, depth: number): void => {
      const read = settleSync(() => readdirSync(folder, { withFileTypes: true }));
      if (read.kind !== 'ok') return;
      if (read.value.some((entry) => entry.name === MARK_FILE && entry.isFile())) {
        found.push(folder);
        return;
      }
      if (depth >= RUN_LIST_DEPTH) return;
      for (const entry of read.value) {
        if (entry.isDirectory()) walk(path.join(folder, entry.name), depth + 1);
      }
    };
    walk(root, 1);
    return found;
  });
}

export function listRunsOf(root: string): Op<readonly RunFolderInfo[], StateError> {
  return op<{ errors: StateError }>('run-list')(async (ctx) => {
    const found: RunFolderInfo[] = [];
    for (const [index, dir] of (await ctx.use(runDirsOf(root))).entries()) {
      if (index > 0 && index % RUNS_PER_TURN === 0) await ctx.sleep(0);
      found.push(await ctx.use(runInfoOf(dir)));
    }
    return found;
  });
}
