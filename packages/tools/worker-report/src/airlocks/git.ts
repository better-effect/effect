import { existsSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { airlockSync, causeOf, panic } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/kernel';
import type { WorkerReportError } from '../errors.ts';
import { failureOf } from '../failure-of.ts';
import type { GitRun } from '../model.ts';
import { execAnswer } from './exec.ts';

export const BROKEN_MARKS: readonly (readonly [string, string])[] = Object.freeze([
  Object.freeze(['index.lock', 'a lock file is left'] as const),
  Object.freeze(['rebase-merge', 'a rebase is in progress'] as const),
  Object.freeze(['rebase-apply', 'a rebase is in progress'] as const),
  Object.freeze(['MERGE_HEAD', 'a merge is in progress'] as const),
]);
export const GITDIR_LINE = Object.freeze(/^gitdir: (?<folder>.+)$/mu);

export function gitDirectoryOf(
  worktree: string,
): SyncResult<string | undefined, WorkerReportError> {
  return airlockSync(() => {
    const marker = join(worktree, '.git');
    if (!existsSync(marker)) return undefined;
    if (statSync(marker).isDirectory()) return marker;
    const folder = GITDIR_LINE.exec(readFileSync(marker, 'utf8'))?.groups?.['folder'];
    return folder === undefined ? undefined : resolve(worktree, folder.trim());
  }, failureOf);
}

export function brokenIn(gitDirectory: string): SyncResult<string | undefined, WorkerReportError> {
  return airlockSync(
    () => BROKEN_MARKS.find(([file]) => existsSync(join(gitDirectory, file)))?.[1],
    failureOf,
  );
}

export const gitRun: GitRun = async (directory, args) => {
  const answered = await execAnswer('git', ['-C', directory, ...args]);
  return answered.kind === 'ok' ? answered.value : panic(causeOf(answered));
};
