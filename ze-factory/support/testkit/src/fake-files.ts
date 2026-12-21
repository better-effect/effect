import path from 'node:path';
import { err, ok } from '@better-effect/kernel';
import type { OpResult } from '@better-effect/kernel';
import { StateError } from '@better-effect/zf-model/internal/errors.ts';
import type { DirectorState } from '@better-effect/zf-model/internal/model.ts';
import type { DirectorFiles } from '@better-effect/zf-ports/internal/files.ts';

export interface FilesSeed {
  readonly texts?: Readonly<Record<string, string>>;
  readonly state?: DirectorState;
  readonly answer?: string;
  readonly lockPid?: number;
  readonly stop?: string;
  readonly pid?: number;
}

export interface FakeFiles extends DirectorFiles {
  readonly written: readonly DirectorState[];
  readonly events: readonly string[];
  runFiles: () => Readonly<Record<string, string>>;
  failNextWrite: () => void;
}

export const FAKE_PID = 4242;
export const FAKE_RUN_ROOT = '/fake/run';

function fault(file: string, message: string): StateError {
  return new StateError({ message, file, problems: [message] });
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
  const wrap =
    <A>(act: () => OpResult<A, StateError>) =>
    async (): Promise<OpResult<A, StateError>> =>
      Promise.resolve(act());
  const keyOf = (dir: string, name: string): string => path.join(dir, name);
  return {
    written,
    events,
    runFiles: () => Object.fromEntries(runs),
    failNextWrite: () => {
      failWrite = true;
    },
    readText: (file) => wrap(() => ok(seed.texts?.[file])),
    exists: (file) => async () =>
      Promise.resolve(ok(seed.texts?.[file] !== undefined || runs.has(file))),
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
          if (failWrite) {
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
      exists: (dir, name) => wrap(() => ok(runs.has(keyOf(dir, name)))),
      read: (dir, name) => wrap(() => ok(runs.get(keyOf(dir, name)))),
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
          ok(
            [...runs.keys()]
              .filter((key) => key.startsWith(`${dir}/`))
              .map((key) => key.slice(dir.length + 1))
              .filter((name) => !name.includes('/')),
          ),
        ),
      newestChange: (dir) =>
        wrap(() => ok([...runs.keys()].some((key) => key.startsWith(`${dir}/`)) ? 0 : undefined)),
    },
    appendEvent: (line) =>
      wrap(() => {
        events.push(line);
        return ok(undefined);
      }),
  };
}
