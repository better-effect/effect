import { randomBytes } from 'node:crypto';
import {
  closeSync,
  constants,
  copyFileSync,
  fstatSync,
  lstatSync,
  mkdtempSync,
  openSync,
  rmSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { airlockSync } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/kernel';
import { errorMessage } from '@better-effect/kernel/guards';
import { GitError } from '@better-effect/zf-model';

export const STAGE_PREFIX = 'zf-stage-';
export const STAGE_INDEX = 'index';
export const CHECK_INDEX = 'check-index';
const RANDOM_BYTES = 8;
const PRIVATE_FILE = 0o600;
const EXCLUSIVE_FLAGS =
  constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW;

export interface CreatedFile {
  readonly file: string;
  readonly ino: number;
}

function attempt<A>(what: string, call: () => A): SyncResult<A, GitError> {
  return airlockSync(
    call,
    (thrown) =>
      new GitError({
        message: `${what}: ${errorMessage(thrown)}`,
        args: [what],
        stderr: errorMessage(thrown),
      }),
  );
}

export function makeStageFolder(): SyncResult<string, GitError> {
  return attempt('make-stage-folder', () => mkdtempSync(path.join(tmpdir(), STAGE_PREFIX)));
}

export function copyIndexFile(from: string, to: string): SyncResult<void, GitError> {
  return attempt('copy-index', () => {
    rmSync(to, { force: true });
    copyFileSync(from, to, constants.COPYFILE_EXCL);
  });
}

export function removeStageFolder(folder: string): SyncResult<void, GitError> {
  return attempt('remove-stage-folder', () => {
    rmSync(folder, { recursive: true, force: true });
  });
}

export function removeFile(file: string): SyncResult<void, GitError> {
  return attempt('remove-file', () => {
    rmSync(file, { force: true });
  });
}

export function createExclusive(file: string): SyncResult<CreatedFile, GitError> {
  return attempt('create-exclusive', () => {
    const temp = `${file}.tmp-${randomBytes(RANDOM_BYTES).toString('hex')}`;
    const handle = openSync(temp, EXCLUSIVE_FLAGS, PRIVATE_FILE);
    try {
      return { file: temp, ino: fstatSync(handle).ino };
    } finally {
      closeSync(handle);
    }
  });
}

export function isSameRegularFile(created: CreatedFile): SyncResult<boolean, GitError> {
  return attempt('check-created-file', () => {
    const found = lstatSync(created.file, { throwIfNoEntry: false });
    return found !== undefined && found.isFile() && found.ino === created.ino && found.nlink === 1;
  });
}
