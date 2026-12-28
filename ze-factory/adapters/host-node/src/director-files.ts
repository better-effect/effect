import path from 'node:path';
import { recover } from '@better-effect/core';
import { DEFAULT_CLOCK, op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { isRecord } from '@better-effect/kernel/guards';
import { parseJson } from '@better-effect/tools-io';
import {
  appendTextFile,
  bytesOfFile,
  createWithText,
  isExecutableFile,
  listFolder,
  makeFolder,
  modifiedAtOf,
  newestChangeOf,
  pathIsThere,
  readTextFile,
  removePathOf,
  sizeOf,
  unlinkOwnedFile,
  renamePath,
  writeAtomicFile,
  writeSyncedFile,
  writeSyncedOffLoop,
  writeStrayFile,
} from './airlocks/files-io.ts';
import type { FileIdentity } from './airlocks/files-io.ts';
import { freeBytesOf } from './airlocks/disk.ts';
import { listRunsOf, runDirsOf } from './airlocks/run-list.ts';
import { readSafeFile } from './airlocks/safe-read.ts';
import { EVENTS_KEEP, EVENTS_ROTATE_BYTES, rotateEvents, tidyHome } from './home-tidy.ts';
import { lockTextOf, pidOf, sameProcess } from './pid-text.ts';
import { takeStale } from './stale-take.ts';

import {
  StateError,
  HOME_FILES,
  STATE_VERSION,
  runFolderOf,
  isAnswer,
  isDirectorState,
  isoOf,
  stateProblems,
} from '@better-effect/zf-model';
import type { Answer, DirectorState } from '@better-effect/zf-model';
import type {
  AnswerFile,
  DirectorFiles,
  RunFolderPort,
  StateStore,
  StopFilePort,
  StrayFilesPort,
} from '@better-effect/zf-ports';

export const PRIVATE_FOLDER = 0o700;
export const JSON_INDENT = 2;

export interface DirectorFilesInput {
  readonly home: string;
  readonly commonDir: string;
  readonly scratchFolder: string;
  readonly pid: number;
  readonly isAlive: (pid: number) => boolean;
  readonly startOf?: (pid: number) => string | undefined;
  readonly rotateBytes?: number;
  readonly keep?: number;
  readonly offLoop?: boolean;
}

function through<Args extends readonly unknown[], A>(
  name: string,
  make: (...args: Args) => Op<A, StateError>,
  ...args: Args
): Op<A, StateError> {
  return op<{ errors: StateError }>(name)(async (ctx) => ctx.use(make(...args)));
}

function homeWrite(input: DirectorFilesInput, file: string, text: string): Op<void, StateError> {
  return op<{ errors: StateError }>('home-write')(async (ctx) => {
    await ctx.use(makeFolder(input.home, PRIVATE_FOLDER));
    await ctx.use(writeAtomicFile(file, text, input.pid));
  });
}

function invalid(file: string, problems: readonly string[]): StateError {
  return new StateError({ message: `${file}: ${problems.join('; ')}`, file, problems });
}

function removeFix(file: string, backup?: string): string {
  return backup === undefined
    ? `remove ${file} once no runner runs`
    : `remove ${file} and ${backup} once no runner runs`;
}

const OLDEST_READABLE_VERSION = 2;

function olderRunner(version: number): string {
  return `this state was written by an older runner (state version ${String(version)}); remove the file once no runner runs`;
}

function newerRunner(version: number): string {
  return `this state was written by a newer runner (state version ${String(version)}); start that runner, or remove the file once no runner runs`;
}

interface Versioned {
  readonly problem: string | undefined;
  readonly value: unknown;
}

function versionedOf(value: unknown): Versioned {
  const version = isRecord(value) ? value['version'] : undefined;
  if (typeof version !== 'number' || !isRecord(value)) return { problem: undefined, value };
  if (version < OLDEST_READABLE_VERSION) return { problem: olderRunner(version), value };
  if (version > STATE_VERSION) return { problem: newerRunner(version), value };
  return { problem: undefined, value: { ...value, version: STATE_VERSION } };
}

type Decoded =
  | { readonly kind: 'ok'; readonly state: DirectorState }
  | { readonly kind: 'absent'; readonly problems: readonly string[] }
  | { readonly kind: 'broken'; readonly problems: readonly string[] }
  | { readonly kind: 'refused'; readonly problems: readonly string[] };

function decodeState(text: string | undefined): Decoded {
  if (text === undefined) return { kind: 'absent', problems: [] };
  const parsed = parseJson(text);
  if (parsed.kind !== 'ok') return { kind: 'broken', problems: ['not JSON'] };
  const { problem, value } = versionedOf(parsed.value);
  if (problem !== undefined) return { kind: 'refused', problems: [problem] };
  const problems = stateProblems(value);
  return problems.length > 0 || !isDirectorState(value)
    ? { kind: 'broken', problems }
    : { kind: 'ok', state: value };
}

function problemsOf(decoded: Decoded): readonly string[] {
  if (decoded.kind === 'ok') return [];
  return decoded.problems.length > 0 ? decoded.problems : ['invalid'];
}

function noteRestored(
  input: DirectorFilesInput,
  file: string,
  problems: readonly string[],
): Op<void, StateError> {
  const line = JSON.stringify({
    at: isoOf(DEFAULT_CLOCK.now()),
    event: 'state-restored',
    detail: { file, problems: problems.slice(0, 5) },
  });
  return op<{ errors: StateError }>('state-restored')(async (ctx) => {
    await ctx.use(makeFolder(input.home, PRIVATE_FOLDER));
    await ctx.use(appendTextFile(path.join(input.home, HOME_FILES.events), `${line}\n`));
  });
}

function stateStore(input: DirectorFilesInput): StateStore {
  const stateFile = path.join(input.home, HOME_FILES.state);
  const lockFile = path.join(input.home, HOME_FILES.lock);
  const backupFile = path.join(input.home, HOME_FILES.stateBackup);
  const startOf = (pid: number): string | undefined => input.startOf?.(pid);
  const heldBy = (text: string | undefined): boolean => {
    const pid = pidOf(text);
    return pid !== undefined && input.isAlive(pid) && sameProcess(text, startOf);
  };
  let owned: { readonly identity: FileIdentity; readonly text: string } | undefined;
  const claim = (): Op<boolean, StateError> => {
    const text = lockTextOf(input.pid, startOf(input.pid));
    return through(
      'lock-claim',
      createWithText,
      lockFile,
      text,
      input.pid,
      undefined,
      (identity) => {
        owned = { identity, text };
      },
    );
  };
  const holderOf = (): Op<number | undefined, StateError> =>
    op<{ errors: StateError }>('lock-holder')(async (ctx) => {
      const text = await ctx.use(readTextFile(lockFile));
      return heldBy(text) ? pidOf(text) : undefined;
    });
  const attempt = (): Op<'locked' | { readonly pid: number }, StateError> =>
    op<{ errors: StateError }>('state-lock-attempt')(async (ctx) => {
      await ctx.use(makeFolder(input.home, PRIVATE_FOLDER));
      if (await ctx.use(claim())) return 'locked';
      const text = await ctx.use(readTextFile(lockFile));
      const holder = pidOf(text);
      if (holder !== undefined && heldBy(text)) return { pid: holder };
      const taken =
        text === undefined
          ? 'free'
          : await ctx.use(takeStale(lockFile, text, input.pid, input.isAlive, startOf));
      if (taken === 'free' && (await ctx.use(claim()))) return 'locked';
      return { pid: pidOf(await ctx.use(readTextFile(lockFile))) ?? 0 };
    });
  return {
    read: () =>
      op<{ errors: StateError }>('state-read')(async (ctx) => {
        const main = decodeState(await ctx.use(readTextFile(stateFile)));
        if (main.kind === 'ok') return main.state;
        if (main.kind === 'refused') return ctx.fail(invalid(stateFile, main.problems));
        const saved = decodeState(await ctx.use(readTextFile(backupFile)));
        if (main.kind === 'absent' && saved.kind === 'absent') return undefined;
        if (saved.kind === 'ok') {
          const said = noteRestored(input, stateFile, problemsOf(main));
          await ctx.use(recover(said, { StateError: (): undefined => undefined }));
          return saved.state;
        }
        const fix = removeFix(stateFile, saved.kind === 'absent' ? undefined : backupFile);
        const named =
          saved.kind === 'absent'
            ? []
            : problemsOf(saved).map((problem) => `${backupFile}: ${problem}`);
        const own = main.kind === 'absent' ? ['the state file is missing'] : problemsOf(main);
        return ctx.fail(invalid(stateFile, [...own, ...named, fix]));
      }),
    write: (state) =>
      op<{ errors: StateError }>('state-write')(async (ctx) => {
        await ctx.use(makeFolder(input.home, PRIVATE_FOLDER));
        const text = `${JSON.stringify(state, null, JSON_INDENT)}\n`;
        const written = input.offLoop === true ? writeSyncedOffLoop : writeSyncedFile;
        await ctx.use(written(stateFile, backupFile, text, input.pid));
      }),
    lock: () =>
      op<{ errors: StateError }>('state-lock')(async (ctx) => {
        const locked = await ctx.use(attempt());
        if (locked === 'locked') {
          await ctx.use(
            tidyHome({
              home: input.home,
              isAlive: input.isAlive,
              startOf,
              rotateBytes: input.rotateBytes ?? EVENTS_ROTATE_BYTES,
              keep: input.keep ?? EVENTS_KEEP,
            }),
          );
        }
        return locked;
      }),
    holder: holderOf,
    unlock: () =>
      op<{ errors: StateError }>('state-unlock')(async (ctx) => {
        if (owned === undefined) return;
        const acquired = owned;
        if (!(await ctx.use(unlinkOwnedFile(lockFile, acquired.identity, acquired.text)))) {
          return ctx.fail(invalid(lockFile, ['lock ownership changed']));
        }
        if (owned === acquired) owned = undefined;
      }),
  };
}

function answerFile(input: DirectorFilesInput): AnswerFile {
  const file = path.join(input.home, HOME_FILES.answer);
  return {
    read: () => through('read-file', readTextFile, file),
    write: (answer: Answer) => {
      const text = `${JSON.stringify(answer, null, JSON_INDENT)}\n`;
      return isAnswer(answer)
        ? homeWrite(input, file, text)
        : op<{ errors: StateError }>('answer-refused')(async (ctx) =>
            Promise.resolve(ctx.fail(invalid(file, ['not an answer']))),
          );
    },
  };
}

function stopFile(input: DirectorFilesInput): StopFilePort {
  const file = path.join(input.home, HOME_FILES.stop);
  return {
    read: () => through('read-file', readTextFile, file),
    write: (text) => homeWrite(input, file, text),
    remove: () => through('remove-file', removePathOf, file, false),
  };
}

function runFolders(input: DirectorFilesInput): RunFolderPort {
  return {
    make: (runID) =>
      op<{ errors: StateError }>('run-folder-make')(async (ctx) => {
        const folder = runFolderOf(input.commonDir, input.scratchFolder, runID);
        await ctx.use(makeFolder(folder, PRIVATE_FOLDER));
        return folder;
      }),
    write: (dir, name, text) =>
      op<{ errors: StateError }>('run-folder-write')(async (ctx) => {
        const file = path.join(dir, name);
        await ctx.use(makeFolder(path.dirname(file), PRIVATE_FOLDER));
        await ctx.use(writeAtomicFile(file, text, input.pid));
      }),
    exists: (dir, name) => through('exists', pathIsThere, path.join(dir, name)),
    read: (dir, name) => through('read-file', readTextFile, path.join(dir, name)),
    readSafe: (dir, name, maxBytes) => through('read-safe', readSafeFile, dir, name, maxBytes),
    remove: (dir) => through('remove-folder', removePathOf, dir, true),
    append: (dir, name, text) =>
      op<{ errors: StateError }>('run-folder-append')(async (ctx) => {
        const file = path.join(dir, name);
        await ctx.use(makeFolder(path.dirname(file), PRIVATE_FOLDER));
        await ctx.use(appendTextFile(file, text));
      }),
    rename: (dir, from, to) =>
      through('run-folder-rename', renamePath, path.join(dir, from), path.join(dir, to)),
    list: (dir) => through('run-folder-list', listFolder, dir),
    newestChange: (dir, ignore) => through('run-folder-newest', newestChangeOf, dir, ignore ?? []),
    modifiedAt: (dir, name) => through('run-folder-modified', modifiedAtOf, path.join(dir, name)),
    listRuns: (root) => through('run-folder-list-runs', listRunsOf, root),
    runDirs: (root) => through('run-folder-run-dirs', runDirsOf, root),
  };
}

function strayFiles(): StrayFilesPort {
  return {
    copy: (from, to) =>
      op<{ errors: StateError }>('stray-copy')(async (ctx) => {
        const bytes = await ctx.use(bytesOfFile(from));
        const executable = await ctx.use(isExecutableFile(from));
        await ctx.use(writeStrayFile(to, bytes, { mode: PRIVATE_FOLDER, executable }));
      }),
    moveCopied: (from, copy) =>
      op<{ errors: StateError }>('stray-move-copied')(async (ctx) => {
        const file = await ctx.use(bytesOfFile(from));
        if (!file.equals(await ctx.use(bytesOfFile(copy)))) {
          return ctx.fail(invalid(from, [`the copy ${copy} differs from the file`]));
        }
        await ctx.use(removePathOf(from, false));
      }),
  };
}

function eventAppender(input: DirectorFilesInput): DirectorFiles['appendEvent'] {
  const file = path.join(input.home, HOME_FILES.events);
  const limit = input.rotateBytes ?? EVENTS_ROTATE_BYTES;
  const count: { bytes: number | undefined } = { bytes: undefined };
  return (line) =>
    op<{ errors: StateError }>('append-event')(async (ctx) => {
      await ctx.use(makeFolder(input.home, PRIVATE_FOLDER));
      const text = `${line}\n`;
      const size = Buffer.byteLength(text);
      count.bytes ??= await ctx.use(
        recover(sizeOf(file), { StateError: (): number | undefined => undefined }),
      );
      const known = count.bytes ?? 0;
      if (known > 0 && known + size > limit) {
        await ctx.use(rotateEvents(input.home, input.keep ?? EVENTS_KEEP));
        count.bytes = 0;
      }
      await ctx.use(appendTextFile(file, text));
      count.bytes = (count.bytes ?? 0) + size;
    });
}

export function directorFiles(input: DirectorFilesInput): DirectorFiles {
  return {
    readText: (file) => through('read-file', readTextFile, file),
    exists: (file) => {
      const there = through('exists', pathIsThere, file);
      return recover(there, { StateError: () => false });
    },
    freeBytes: (target) => {
      const free = through('free-bytes', freeBytesOf, target);
      return recover(free, { StateError: () => undefined });
    },
    answers: answerFile(input),
    stop: stopFile(input),
    state: stateStore(input),
    runs: runFolders(input),
    strays: strayFiles(),
    appendEvent: eventAppender(input),
  };
}
