import path from 'node:path';
import { recover } from '@better-effect/core';
import { op } from '@better-effect/kernel';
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
  newestChangeOf,
  pathIsThere,
  readTextFile,
  removePathOf,
  renamePath,
  writeAtomicFile,
  writeStrayFile,
} from './airlocks/files-io.ts';
import {
  StateError,
  HOME_FILES,
  STATE_VERSION,
  runFolderOf,
  isAnswer,
  isDirectorState,
  stateProblems,
} from '@better-effect/zf-model';
import type { Answer } from '@better-effect/zf-model';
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
}

function through<Args extends readonly unknown[], A>(
  name: string,
  make: (...args: Args) => Op<A, StateError>,
  ...args: Args
): Op<A, StateError> {
  return op<{ errors: StateError }>(name)(async (ctx) => ctx.use(make(...args)));
}

function pidOf(text: string | undefined): number | undefined {
  const pid = Number.parseInt(text?.trim() ?? '', 10);
  return Number.isSafeInteger(pid) && pid > 0 ? pid : undefined;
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

function olderRunner(version: number): string {
  return `this state was written by an older runner (state version ${String(version)}); remove the file once no runner runs`;
}

function olderVersionOf(value: unknown): number | undefined {
  const version = isRecord(value) ? value['version'] : undefined;
  return typeof version === 'number' && version < STATE_VERSION ? version : undefined;
}

function stateStore(input: DirectorFilesInput): StateStore {
  const stateFile = path.join(input.home, HOME_FILES.state);
  const lockFile = path.join(input.home, HOME_FILES.lock);
  const claim = (): Op<boolean, StateError> =>
    through('lock-claim', createWithText, lockFile, String(input.pid), input.pid);
  const holderOf = (): Op<number | undefined, StateError> =>
    op<{ errors: StateError }>('lock-holder')(async (ctx) => {
      const pid = pidOf(await ctx.use(readTextFile(lockFile)));
      return pid !== undefined && input.isAlive(pid) ? pid : undefined;
    });
  return {
    read: () =>
      op<{ errors: StateError }>('state-read')(async (ctx) => {
        const text = await ctx.use(readTextFile(stateFile));
        if (text === undefined) return undefined;
        const parsed = parseJson(text);
        if (parsed.kind !== 'ok') return ctx.fail(invalid(stateFile, ['not JSON']));
        const older = olderVersionOf(parsed.value);
        if (older !== undefined) return ctx.fail(invalid(stateFile, [olderRunner(older)]));
        const problems = stateProblems(parsed.value);
        if (problems.length > 0 || !isDirectorState(parsed.value)) {
          return ctx.fail(invalid(stateFile, problems));
        }
        return parsed.value;
      }),
    write: (state) => homeWrite(input, stateFile, `${JSON.stringify(state, null, JSON_INDENT)}\n`),
    lock: () =>
      op<{ errors: StateError }>('state-lock')(async (ctx) => {
        await ctx.use(makeFolder(input.home, PRIVATE_FOLDER));
        if (await ctx.use(claim())) return 'locked';
        const live = await ctx.use(holderOf());
        if (live !== undefined) return { pid: live };
        await ctx.use(removePathOf(lockFile, false));
        if (await ctx.use(claim())) return 'locked';
        return { pid: pidOf(await ctx.use(readTextFile(lockFile))) ?? 0 };
      }),
    holder: holderOf,
    unlock: () =>
      op<{ errors: StateError }>('state-unlock')(async (ctx) => {
        const pid = pidOf(await ctx.use(readTextFile(lockFile)));
        if (pid === input.pid) await ctx.use(removePathOf(lockFile, false));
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
    newestChange: (dir) => through('run-folder-newest', newestChangeOf, dir),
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

export function directorFiles(input: DirectorFilesInput): DirectorFiles {
  return {
    readText: (file) => through('read-file', readTextFile, file),
    exists: (file) => {
      const there = through('exists', pathIsThere, file);
      return recover(there, { StateError: () => false });
    },
    answers: answerFile(input),
    stop: stopFile(input),
    state: stateStore(input),
    runs: runFolders(input),
    strays: strayFiles(),
    appendEvent: (line) =>
      op<{ errors: StateError }>('append-event')(async (ctx) => {
        await ctx.use(makeFolder(input.home, PRIVATE_FOLDER));
        await ctx.use(appendTextFile(path.join(input.home, HOME_FILES.events), `${line}\n`));
      }),
  };
}
