import { createHash } from 'node:crypto';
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
  readSync,
  rmSync,
  writeSync,
} from 'node:fs';
import path from 'node:path';
import { airlockSync, err, ok } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/kernel';
import { errorMessage } from '@better-effect/kernel/guards';
import { GitError } from '@better-effect/zf-model';
import { tokenOf } from '../stage-bytes.ts';

export const STAGE_FOLDER = 'zf-stage';
export const STAGE_PREFIX = 'run-';
export const STAGE_INDEX = 'index';
export const STAGE_PATCH = 'patch';
export const CHECK_INDEX = 'check-index';
const PNPM_MARKER = '.modules.yaml';
const PNPM_STORE = '.pnpm';
const COPY_CHUNK = 1 << 20;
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
    const source = openSync(from, constants.O_RDONLY);
    const target = openSync(to, PLACE_FLAGS, PRIVATE_FILE);
    return { source, target, token: tokenOf(fstatSync(target)) };
  });
  if (opened.kind !== 'ok') return opened;
  const { source, target, token } = opened.value;
  const written = attempt('place-write', () => {
    const chunk = Buffer.alloc(COPY_CHUNK);
    const before = createHash('sha256');
    let total = 0;
    for (let read = readSync(source, chunk, 0, COPY_CHUNK, null); read > 0;) {
      before.update(chunk.subarray(0, read));
      let done = 0;
      while (done < read) done += writeSync(target, chunk, done, read - done);
      total += read;
      read = readSync(source, chunk, 0, COPY_CHUNK, null);
    }
    fsyncSync(target);
    const after = createHash('sha256');
    let back = 0;
    for (let read = readSync(target, chunk, 0, COPY_CHUNK, 0); read > 0;) {
      after.update(chunk.subarray(0, read));
      back += read;
      read = readSync(target, chunk, 0, COPY_CHUNK, back);
    }
    return (
      back === total &&
      fstatSync(target).size === total &&
      before.digest('hex') === after.digest('hex')
    );
  });
  const closed = attempt('place-close', () => {
    closeSync(source);
    closeSync(target);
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

export function findNested(root: string, limitMs: number): SyncResult<Nested, GitError> {
  return attempt('find-nested-git', () => {
    const until = Date.now() + limitMs;
    const found: string[] = [];
    const pending = [''];
    for (let next = pending.pop(); next !== undefined; next = pending.pop()) {
      if (Date.now() > until) return { found, complete: false };
      const entries = readdirSync(path.join(root, next), { withFileTypes: true });
      const named = (entry: { readonly name: string }): boolean =>
        entry.name.toLowerCase() === '.git';
      const store =
        path.basename(next) === 'node_modules' &&
        entries.some((entry) => entry.name === PNPM_MARKER)
          ? PNPM_STORE
          : undefined;
      found.push(
        ...entries
          .filter((entry) => named(entry) && (next !== '' || entry.name !== '.git'))
          .map((entry) => path.join(next, entry.name)),
      );
      pending.push(
        ...entries
          .filter((entry) => entry.isDirectory() && !named(entry) && entry.name !== store)
          .map((entry) => path.join(next, entry.name)),
      );
      if (found.length > 0) break;
    }
    return { found, complete: true };
  });
}

export function removeStaleStages(common: string, maxAgeMs: number): SyncResult<number, GitError> {
  return attempt('remove-stale-stages', () => {
    const parent = path.join(common, STAGE_FOLDER);
    const limit = Date.now() - maxAgeMs;
    const stale = readdirSync(parent, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && entry.name.startsWith(STAGE_PREFIX))
      .map((entry) => path.join(parent, entry.name))
      .filter((folder) => lstatSync(folder).mtimeMs < limit);
    for (const folder of stale) rmSync(folder, { recursive: true, force: true });
    return stale.length;
  });
}

export type FileForm = 'regular' | 'executable' | 'other' | 'missing';
const EXECUTE_BITS = 0o111;

export function formOf(file: string): SyncResult<FileForm, GitError> {
  return attempt('file-form', () => {
    const found = lstatSync(file, { throwIfNoEntry: false });
    if (found === undefined) return 'missing';
    if (!found.isFile()) return 'other';
    return (found.mode & EXECUTE_BITS) === 0 ? 'regular' : 'executable';
  });
}
