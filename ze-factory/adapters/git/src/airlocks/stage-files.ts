import {
  closeSync,
  constants,
  copyFileSync,
  fstatSync,
  fsyncSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readdirSync,
  readFileSync,
  readSync,
  rmSync,
  writeSync,
} from 'node:fs';
import path from 'node:path';
import { airlockSync, err, ok } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/kernel';
import { errorMessage } from '@better-effect/kernel/guards';
import { GitError } from '@better-effect/zf-model';
import { hashOf, tokenOf } from '../stage-bytes.ts';

export const STAGE_FOLDER = 'zf-stage';
export const STAGE_PREFIX = 'run-';
export const STAGE_INDEX = 'index';
export const STAGE_PATCH = 'patch';
export const CHECK_INDEX = 'check-index';
const PRIVATE_FILE = 0o600;
const PRIVATE_FOLDER = 0o700;
const PLACE_FLAGS = constants.O_RDWR | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW;

export interface Nested {
  readonly found: readonly string[];
  readonly complete: boolean;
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

export function makeStageFolder(common: string): SyncResult<string, GitError> {
  return attempt('make-stage-folder', () => {
    const parent = path.join(common, STAGE_FOLDER);
    mkdirSync(parent, { recursive: true, mode: PRIVATE_FOLDER });
    return mkdtempSync(path.join(parent, STAGE_PREFIX));
  });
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

export function placeFile(from: string, to: string): SyncResult<string, GitError> {
  const opened = attempt('place-open', () => {
    const bytes = readFileSync(from);
    const handle = openSync(to, PLACE_FLAGS, PRIVATE_FILE);
    return { bytes, handle, token: tokenOf(fstatSync(handle)) };
  });
  if (opened.kind !== 'ok') return opened;
  const { bytes, handle, token } = opened.value;
  const written = attempt('place-write', () => {
    let done = 0;
    while (done < bytes.length) done += writeSync(handle, bytes, done, bytes.length - done);
    fsyncSync(handle);
    const back = Buffer.alloc(bytes.length);
    const read = bytes.length === 0 ? 0 : readSync(handle, back, 0, bytes.length, 0);
    return (
      fstatSync(handle).size === bytes.length &&
      read === bytes.length &&
      hashOf(back) === hashOf(bytes)
    );
  });
  const closed = attempt('place-close', () => {
    closeSync(handle);
  });
  if (written.kind === 'ok' && written.value && closed.kind === 'ok') return ok(token);
  dropPlaced(to, token);
  return written.kind === 'failure'
    ? written
    : err(
        new GitError({
          message: `place-file: ${to} does not hold the bytes of ${from}`,
          args: ['place-file'],
          stderr: 'the bytes read back differ',
        }),
      );
}

export function dropPlaced(file: string, token: string): SyncResult<boolean, GitError> {
  return attempt('drop-placed-file', () => {
    const found = lstatSync(file, { throwIfNoEntry: false });
    if (found === undefined || !found.isFile() || tokenOf(found) !== token) return false;
    rmSync(file, { force: true });
    return true;
  });
}

export function findNested(
  root: string,
  skip: readonly string[],
  limitMs: number,
): SyncResult<Nested, GitError> {
  return attempt('find-nested-git', () => {
    const until = Date.now() + limitMs;
    const found: string[] = [];
    const pending = [''];
    for (let next = pending.pop(); next !== undefined; next = pending.pop()) {
      if (Date.now() > until) return { found, complete: false };
      const entries = readdirSync(path.join(root, next), { withFileTypes: true });
      const named = (entry: { readonly name: string }): boolean =>
        entry.name.toLowerCase() === '.git';
      found.push(
        ...entries
          .filter((entry) => named(entry) && (next !== '' || entry.name !== '.git'))
          .map((entry) => path.join(next, entry.name)),
      );
      pending.push(
        ...entries
          .filter((entry) => entry.isDirectory() && !named(entry) && !skip.includes(entry.name))
          .map((entry) => path.join(next, entry.name)),
      );
      if (found.length > 0) break;
    }
    return { found, complete: true };
  });
}
