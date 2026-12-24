import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { airlock, settleSync } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { stateErrorOf } from '@better-effect/zf-model';
import type { StateError } from '@better-effect/zf-model';
import type { RunFolderInfo } from '@better-effect/zf-ports';
import { failedEnding } from '../run-ending.ts';

export const RUN_LIST_DEPTH = 4;
const MARK_FILE = 'run-id';
const ENDING_FILE = 'ending.json';
const LEGACY_SCRATCH = 'scratch-worktrees';

export function listRunsOf(root: string): Op<readonly RunFolderInfo[], StateError> {
  return airlock<StateError>({
    classify: (thrown) => stateErrorOf(root, thrown),
    retryOnError: false,
  })(() => {
    const found: RunFolderInfo[] = [];
    const modified = (target: string): number => {
      const seen = settleSync(() => statSync(target).mtimeMs);
      return seen.kind === 'ok' ? seen.value : 0;
    };
    const newestIn = (folder: string): number => {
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
    const endingOf = (folder: string): string | undefined => {
      const read = settleSync(() => readFileSync(path.join(folder, ENDING_FILE), 'utf8'));
      return read.kind === 'ok' ? read.value : undefined;
    };
    const walk = (folder: string, depth: number): void => {
      const read = settleSync(() => readdirSync(folder, { withFileTypes: true }));
      if (read.kind !== 'ok') return;
      if (read.value.some((entry) => entry.name === MARK_FILE && entry.isFile())) {
        found.push({
          dir: folder,
          changedAt: newestIn(folder),
          failed: failedEnding(endingOf(folder)),
        });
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
