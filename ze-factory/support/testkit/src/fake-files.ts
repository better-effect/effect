import path from 'node:path';
import { err, ok } from '@better-effect/kernel';
import type { OpResult } from '@better-effect/kernel';
import { StateError } from '@better-effect/zf-model';
import type { DirectorState } from '@better-effect/zf-model';
import type { DirectorFiles, SafeRead } from '@better-effect/zf-ports';

export interface FilesSeed {
  readonly texts?: Readonly<Record<string, string>>;
  readonly state?: DirectorState;
  readonly answer?: string;
  readonly lockPid?: number;
  readonly stop?: string;
  readonly pid?: number;
  readonly strayFiles?: Readonly<Record<string, string>>;
  readonly special?: Readonly<Record<string, 'link' | 'fifo'>>;
  readonly freeBytes?: number | undefined;
  readonly changedAt?: Readonly<Record<string, number>>;
  readonly failedRuns?: readonly string[];
}

export interface FakeFiles extends DirectorFiles {
  readonly written: readonly DirectorState[];
  readonly events: readonly string[];
  readonly movedStrays: readonly string[];
  runFiles: () => Readonly<Record<string, string>>;
  failNextWrite: () => void;
  failAllWrites: (on: boolean) => void;
  failNextCopy: () => void;
}

export const FAKE_PID = 4242;
export const FAKE_RUN_ROOT = '/fake/run';

function fault(file: string, message: string): StateError {
  return new StateError({ message, file, problems: [message] });
}

function isOutside(name: string): boolean {
  return path.isAbsolute(name) || name.split('/').includes('..');
}

function safeReadOf(
  found: { readonly text: string | undefined; readonly special: 'link' | 'fifo' | undefined },
  maxBytes: number,
): SafeRead {
  if (found.special !== undefined) {
    return { kind: 'refused', why: found.special === 'link' ? 'link' : 'not-regular' };
  }
  if (found.text === undefined) return { kind: 'missing' };
  const size = Buffer.byteLength(found.text, 'utf8');
  return size > maxBytes
    ? { kind: 'refused', why: 'too-large' }
    : { kind: 'text', text: found.text, size };
}

export const FAKE_FREE_BYTES = 500 * 1024 * 1024 * 1024;

function freeOf(seed: FilesSeed): number | undefined {
  return Object.hasOwn(seed, 'freeBytes') ? seed.freeBytes : FAKE_FREE_BYTES;
}

export function fakeFiles(seed: FilesSeed = {}): FakeFiles {
  const pid = seed.pid ?? FAKE_PID;
  const written: DirectorState[] = [];
  const events: string[] = [];
  const runs = new Map<string, string>();
  let state = seed.state;
  let answer = seed.answer;
  let stop = seed.stop;
  let lockPid = seed.lockPid;
  let failWrite = false;
  let failEvery = false;
  let failCopy = false;
  const movedStrays: string[] = [];
  const strays = new Map<string, string>(Object.entries(seed.strayFiles ?? {}));
  const wrap =
    <A>(act: () => OpResult<A, StateError>) =>
    async (): Promise<OpResult<A, StateError>> =>
      Promise.resolve(act());
  const keyOf = (dir: string, name: string): string => path.join(dir, name);
  return {
    written,
    events,
    movedStrays,
    runFiles: () => Object.fromEntries(runs),
    failNextWrite: () => {
      failWrite = true;
    },
    failAllWrites: (on) => {
      failEvery = on;
    },
    failNextCopy: () => {
      failCopy = true;
    },
    readText: (file) => wrap(() => ok(seed.texts?.[file])),
    exists: (file) => async () =>
      Promise.resolve(ok(seed.texts?.[file] !== undefined || runs.has(file))),
    freeBytes: () => async () => Promise.resolve(ok(freeOf(seed))),
    answers: {
      read: () => wrap(() => ok(answer)),
      write: (next) =>
        wrap(() => {
          answer = JSON.stringify(next);
          return ok(undefined);
        }),
    },
    stop: {
      read: () => wrap(() => ok(stop)),
      write: (text) =>
        wrap(() => {
          stop = text;
          return ok(undefined);
        }),
      remove: () =>
        wrap(() => {
          stop = undefined;
          return ok(undefined);
        }),
    },
    state: {
      read: () => wrap(() => ok(state)),
      write: (next) =>
        wrap(() => {
          if (failWrite || failEvery) {
            failWrite = false;
            return err(fault('state.json', 'fake state write failed'));
          }
          written.push(next);
          state = next;
          return ok(undefined);
        }),
      lock: () =>
        wrap<'locked' | { readonly pid: number }>(() => {
          if (lockPid !== undefined) return ok({ pid: lockPid });
          lockPid = pid;
          return ok('locked');
        }),
      holder: () => wrap(() => ok(lockPid)),
      unlock: () =>
        wrap(() => {
          if (lockPid === pid) lockPid = undefined;
          return ok(undefined);
        }),
    },
    runs: {
      make: (runID) => wrap(() => ok(`${FAKE_RUN_ROOT}/${runID}`)),
      write: (dir, name, text) =>
        wrap(() => {
          runs.set(keyOf(dir, name), text);
          return ok(undefined);
        }),
      exists: (dir, name) =>
        wrap(() => {
          const key = keyOf(dir, name);
          return ok(runs.has(key) || [...runs.keys()].some((each) => each.startsWith(`${key}/`)));
        }),
      read: (dir, name) => wrap(() => ok(runs.get(keyOf(dir, name)))),
      readSafe: (dir, name, maxBytes) =>
        wrap(() => {
          if (isOutside(name)) return ok({ kind: 'refused', why: 'outside' });
          const key = keyOf(dir, name);
          return ok(safeReadOf({ text: runs.get(key), special: seed.special?.[key] }, maxBytes));
        }),
      remove: (dir) =>
        wrap(() => {
          runs.delete(dir);
          for (const key of runs.keys()) {
            if (key.startsWith(`${dir}/`)) runs.delete(key);
          }
          return ok(undefined);
        }),
      append: (dir, name, text) =>
        wrap(() => {
          const key = keyOf(dir, name);
          runs.set(key, `${runs.get(key) ?? ''}${text}`);
          return ok(undefined);
        }),
      rename: (dir, from, to) =>
        wrap(() => {
          const text = runs.get(keyOf(dir, from));
          if (text !== undefined) {
            runs.delete(keyOf(dir, from));
            runs.set(keyOf(dir, to), text);
          }
          return ok(undefined);
        }),
      list: (dir) =>
        wrap(() =>
          ok([
            ...new Set(
              [...runs.keys()]
                .filter((key) => key.startsWith(`${dir}/`))
                .map((key) => key.slice(dir.length + 1).split('/')[0] ?? ''),
            ),
          ]),
        ),
      newestChange: (dir, ignore = []) =>
        wrap(() =>
          ok(
            [...runs.keys()].some(
              (key) =>
                key.startsWith(`${dir}/`) &&
                !ignore.includes(key.slice(dir.length + 1).split('/')[0] ?? ''),
            )
              ? 0
              : undefined,
          ),
        ),
      modifiedAt: (dir, name) => wrap(() => ok(runs.has(keyOf(dir, name)) ? 0 : undefined)),
      listRuns: (root) =>
        wrap(() =>
          ok(
            [...runs.keys()]
              .filter((key) => key.startsWith(`${root}/`) && key.endsWith('/run-id'))
              .map((key) => key.slice(0, -'/run-id'.length))
              .map((dir) => ({
                dir,
                changedAt: seed.changedAt?.[dir] ?? 0,
                failed: seed.failedRuns?.includes(dir) ?? false,
              })),
          ),
        ),
      runDirs: (root) =>
        wrap(() =>
          ok(
            [...runs.keys()]
              .filter((key) => key.startsWith(`${root}/`) && key.endsWith('/run-id'))
              .map((key) => key.slice(0, -'/run-id'.length)),
          ),
        ),
    },
    strays: {
      copy: (from, to) =>
        wrap(() => {
          if (failCopy) {
            failCopy = false;
            return err(fault(from, 'fake copy failed'));
          }
          const text = strays.get(from);
          if (text === undefined) return err(fault(from, 'no such file'));
          runs.set(to, text);
          return ok(undefined);
        }),
      moveCopied: (from, copy) =>
        wrap(() => {
          const text = strays.get(from);
          if (text === undefined || runs.get(copy) !== text) {
            return err(fault(from, 'the copy differs from the file'));
          }
          strays.delete(from);
          movedStrays.push(from);
          return ok(undefined);
        }),
    },
    appendEvent: (line) =>
      wrap(() => {
        events.push(line);
        return ok(undefined);
      }),
  };
}
