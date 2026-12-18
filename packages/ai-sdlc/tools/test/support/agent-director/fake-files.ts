import { err, ok } from '@better-effect/kernel';
import type { OpResult } from '@better-effect/kernel';
import { StateError } from '../../../agent-director/src/errors.ts';
import type { DirectorState } from '../../../agent-director/src/model.ts';
import type { DirectorFiles } from '../../../agent-director/src/ports.ts';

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
  const keyOf = (dir: string, name: string): string => `${dir}/${name}`;
  return {
    written,
    events,
    runFiles: () => Object.fromEntries(runs),
    failNextWrite: () => {
      failWrite = true;
    },
    readText: (path) => wrap(() => ok(seed.texts?.[path])),
    exists: (path) => async () =>
      Promise.resolve(ok(seed.texts?.[path] !== undefined || runs.has(path))),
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
          for (const key of runs.keys()) {
            if (key.startsWith(`${dir}/`)) runs.delete(key);
          }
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
