import {
  appendFileSync,
  chmodSync,
  closeSync,
  constants,
  fsyncSync,
  linkSync,
  lstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { open } from 'node:fs/promises';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { airlock, causeOf, op, panic, run, settleSync } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { errorCode } from '@better-effect/kernel/guards';
import type { StateError } from '@better-effect/zf-model';
import { stateErrorOf } from '@better-effect/zf-model';

const MISSING = 'ENOENT';
const TAKEN = 'EEXIST';
const PRIVATE_FILE = 0o600;
const PRIVATE_EXEC = 0o700;
const EXEC_BITS = 0o111;
const PRIVATE_WRITE = Object.freeze({ mode: PRIVATE_FILE });

export function readTextFile(file: string): Op<string | undefined, StateError> {
  return airlock<StateError>({
    classify: (thrown) => stateErrorOf(file, thrown),
    retryOnError: false,
  })(() => {
    const read = settleSync(() => readFileSync(file, 'utf8'));
    if (read.kind === 'ok') return read.value;
    return errorCode(read.defect) === MISSING ? undefined : panic(read.defect);
  });
}

const TEMP_TRIES = 8;
const TEMP_FLAGS = constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL;
const RANDOM_BYTES = 8;

export function writeTempFile(
  file: string,
  text: string,
  pid: number,
  names: () => string = () => randomBytes(RANDOM_BYTES).toString('hex'),
  sync = false,
): Op<string, StateError> {
  return airlock<StateError>({
    classify: (thrown) => stateErrorOf(file, thrown),
    retryOnError: false,
  })(() => {
    for (let attempt = 0; attempt < TEMP_TRIES; attempt += 1) {
      const temp = `${file}.tmp-${String(pid)}-${names()}`;
      const opened = settleSync(() => openSync(temp, TEMP_FLAGS, PRIVATE_FILE));
      if (opened.kind !== 'ok') {
        if (errorCode(opened.defect) === TAKEN) continue;
        return panic(opened.defect);
      }
      const written = settleSync(() => {
        writeFileSync(opened.value, text);
        if (sync) fsyncSync(opened.value);
      });
      closeSync(opened.value);
      if (written.kind === 'ok') return temp;
      rmSync(temp, { force: true });
      return panic(written.defect);
    }
    return panic(new TypeError(`no free temp name for ${file}`));
  });
}

function moveOver(temp: string, file: string): Op<void, StateError> {
  return airlock<StateError>({
    classify: (thrown) => stateErrorOf(file, thrown),
    retryOnError: false,
  })(() => {
    const moved = settleSync(() => {
      renameSync(temp, file);
    });
    if (moved.kind === 'ok') return;
    rmSync(temp, { force: true });
    panic(moved.defect);
  });
}

export function writeAtomicFile(
  file: string,
  text: string,
  pid: number,
  names?: () => string,
): Op<void, StateError> {
  return op<{ errors: StateError }>('write-atomic')(async (ctx) => {
    const temp = await ctx.use(writeTempFile(file, text, pid, names));
    await ctx.use(moveOver(temp, file));
  });
}

function moveOverKeeping(temp: string, file: string, backup: string): Op<void, StateError> {
  return airlock<StateError>({
    classify: (thrown) => stateErrorOf(file, thrown),
    retryOnError: false,
  })(() => {
    const kept = settleSync(() => {
      renameSync(file, backup);
    });
    if (kept.kind !== 'ok' && errorCode(kept.defect) !== MISSING) {
      rmSync(temp, { force: true });
      panic(kept.defect);
    }
    const moved = settleSync(() => {
      renameSync(temp, file);
    });
    if (moved.kind === 'ok') return;
    rmSync(temp, { force: true });
    if (kept.kind === 'ok') {
      settleSync(() => {
        renameSync(backup, file);
      });
    }
    panic(moved.defect);
  });
}

export function writeSyncedFile(
  file: string,
  backup: string,
  text: string,
  pid: number,
  names?: () => string,
): Op<void, StateError> {
  return op<{ errors: StateError }>('write-synced')(async (ctx) => {
    const temp = await ctx.use(writeTempFile(file, text, pid, names, true));
    await ctx.use(moveOverKeeping(temp, file, backup));
  });
}

function writeTempOffLoop(
  file: string,
  text: string,
  pid: number,
  names: () => string = () => randomBytes(RANDOM_BYTES).toString('hex'),
): Op<string, StateError> {
  const temp = `${file}.tmp-${String(pid)}-${names()}`;
  return airlock<StateError>({
    classify: (thrown) => stateErrorOf(file, thrown),
    retryOnError: false,
  })(async () => {
    const opened = await open(temp, TEMP_FLAGS, PRIVATE_FILE);
    let isWhole = false;
    try {
      await opened.writeFile(text);
      await opened.sync();
      isWhole = true;
    } finally {
      await opened.close();
      if (!isWhole) rmSync(temp, { force: true });
    }
    return temp;
  });
}

export function writeSyncedOffLoop(
  file: string,
  backup: string,
  text: string,
  pid: number,
  names?: () => string,
): Op<void, StateError> {
  const whole = op<{ errors: StateError }>('write-synced-whole')(async (ctx) => {
    const temp = await ctx.use(writeTempOffLoop(file, text, pid, names));
    await ctx.use(moveOverKeeping(temp, file, backup));
  });
  return op<{ errors: StateError }>('write-synced')(async (ctx) => {
    const written = await run(whole);
    if (written.kind === 'failure') return ctx.fail(written.error);
    if (written.kind !== 'ok') panic(causeOf(written));
  });
}

export function appendTextFile(file: string, text: string): Op<void, StateError> {
  return airlock<StateError>({
    classify: (thrown) => stateErrorOf(file, thrown),
    retryOnError: false,
  })(() => {
    appendFileSync(file, text, PRIVATE_WRITE);
  });
}

export function makeFolder(folder: string, mode: number): Op<void, StateError> {
  return airlock<StateError>({
    classify: (thrown) => stateErrorOf(folder, thrown),
    retryOnError: false,
  })(() => {
    mkdirSync(folder, { recursive: true, mode });
  });
}

export function removePathOf(target: string, recursive: boolean): Op<void, StateError> {
  return airlock<StateError>({
    classify: (thrown) => stateErrorOf(target, thrown),
    retryOnError: false,
  })(() => {
    rmSync(target, { recursive, force: true });
  });
}

export function pathIsThere(target: string): Op<boolean, StateError> {
  return airlock<StateError>({
    classify: (thrown) => stateErrorOf(target, thrown),
    retryOnError: false,
  })(() => settleSync(() => statSync(target)).kind === 'ok');
}

export interface FileIdentity {
  readonly dev: bigint;
  readonly ino: bigint;
  readonly birthtimeNs: bigint;
}

type OnLinked = (identity: FileIdentity) => void;

function fileChange(file: string, change: () => boolean): Op<boolean, StateError> {
  return airlock<StateError>({
    classify: (thrown) => stateErrorOf(file, thrown),
    retryOnError: false,
  })(change);
}

function linkOver(temp: string, file: string, linked?: OnLinked): Op<boolean, StateError> {
  return fileChange(file, () => {
    const made = settleSync(() => {
      const identity = linked === undefined ? undefined : lstatSync(temp, { bigint: true });
      linkSync(temp, file);
      if (identity !== undefined) linked?.(identity);
    });
    rmSync(temp, { force: true });
    if (made.kind === 'ok') return true;
    return errorCode(made.defect) === TAKEN ? false : panic(made.defect);
  });
}

export function createWithText(
  file: string,
  text: string,
  pid: number,
  names?: () => string,
  linked?: OnLinked,
): Op<boolean, StateError> {
  return op<{ errors: StateError }>('create-with-text')(async (ctx) => {
    const temp = await ctx.use(writeTempFile(file, text, pid, names));
    return ctx.use(linkOver(temp, file, linked));
  });
}

export function unlinkOwnedFile(
  file: string,
  identity: FileIdentity,
  text: string,
): Op<boolean, StateError> {
  return fileChange(file, () => {
    const current = lstatSync(file, { bigint: true });
    if (
      current.dev !== identity.dev ||
      current.ino !== identity.ino ||
      current.birthtimeNs !== identity.birthtimeNs ||
      readFileSync(file, 'utf8') !== text
    )
      return false;
    unlinkSync(file);
    return true;
  });
}

export function linkBack(from: string, to: string): Op<boolean, StateError> {
  return airlock<StateError>({
    classify: (thrown) => stateErrorOf(to, thrown),
    retryOnError: false,
  })(() => {
    const made = settleSync(() => {
      linkSync(from, to);
    });
    if (made.kind === 'ok') return true;
    return errorCode(made.defect) === TAKEN ? false : panic(made.defect);
  });
}

export function renamePath(from: string, to: string): Op<void, StateError> {
  return airlock<StateError>({
    classify: (thrown) => stateErrorOf(from, thrown),
    retryOnError: false,
  })(() => {
    renameSync(from, to);
  });
}

export function listFolder(folder: string): Op<readonly string[], StateError> {
  return airlock<StateError>({
    classify: (thrown) => stateErrorOf(folder, thrown),
    retryOnError: false,
  })(() => {
    const read = settleSync(() => readdirSync(folder));
    if (read.kind === 'ok') return read.value;
    return errorCode(read.defect) === MISSING ? [] : panic(read.defect);
  });
}

export function newestChangeOf(
  folder: string,
  ignore: readonly string[] = [],
): Op<number | undefined, StateError> {
  return airlock<StateError>({
    classify: (thrown) => stateErrorOf(folder, thrown),
    retryOnError: false,
  })(() => {
    const newer = (left: number | undefined, right: number | undefined): number | undefined => {
      if (left === undefined) return right;
      if (right === undefined) return left;
      return Math.max(left, right);
    };
    const newestIn = (from: string, skip: readonly string[]): number | undefined => {
      const read = settleSync(() => readdirSync(from, { withFileTypes: true }));
      if (read.kind !== 'ok') return undefined;
      let newest: number | undefined;
      for (const entry of read.value) {
        if (skip.includes(entry.name)) continue;
        const full = path.join(from, entry.name);
        const seen = settleSync(() => statSync(full).mtimeMs);
        const inner = entry.isDirectory() ? newestIn(full, []) : undefined;
        newest = newer(newer(newest, seen.kind === 'ok' ? seen.value : undefined), inner);
      }
      return newest;
    };
    return newestIn(folder, ignore);
  });
}

function statNumber(
  file: string,
  pick: (stats: { readonly size: number; readonly mtimeMs: number }) => number,
): Op<number | undefined, StateError> {
  return airlock<StateError>({
    classify: (thrown) => stateErrorOf(file, thrown),
    retryOnError: false,
  })(() => {
    const seen = settleSync(() => pick(statSync(file)));
    if (seen.kind === 'ok') return seen.value;
    return errorCode(seen.defect) === MISSING ? undefined : panic(seen.defect);
  });
}

export function sizeOf(file: string): Op<number | undefined, StateError> {
  return statNumber(file, (stats) => stats.size);
}

export function modifiedAtOf(file: string): Op<number | undefined, StateError> {
  return statNumber(file, (stats) => stats.mtimeMs);
}

export function bytesOfFile(file: string): Op<Buffer, StateError> {
  return airlock<StateError>({
    classify: (thrown) => stateErrorOf(file, thrown),
    retryOnError: false,
  })(() => {
    const handle = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW);
    try {
      return readFileSync(handle);
    } finally {
      closeSync(handle);
    }
  });
}

export function isExecutableFile(file: string): Op<boolean, StateError> {
  return airlock<StateError>({
    classify: (thrown) => stateErrorOf(file, thrown),
    retryOnError: false,
  })(() => (lstatSync(file).mode & EXEC_BITS) !== 0);
}

export function writeStrayFile(
  to: string,
  bytes: Buffer,
  input: { readonly mode: number; readonly executable: boolean },
): Op<void, StateError> {
  return airlock<StateError>({
    classify: (thrown) => stateErrorOf(to, thrown),
    retryOnError: false,
  })(() => {
    mkdirSync(path.dirname(to), { recursive: true, mode: input.mode });
    writeFileSync(to, bytes, PRIVATE_WRITE);
    chmodSync(to, input.executable ? PRIVATE_EXEC : PRIVATE_FILE);
  });
}
