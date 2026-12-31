import { err, fakeClock, ok } from '@better-effect/kernel';
import type { FakeClock, Op, OpResult, Result } from '@better-effect/kernel';
import {
  CORE_CODES,
  CoreError,
  DEFAULT_TUNING,
  StateError,
  holdPolicyOf,
} from '@better-effect/zf-model';
import type { DirectorState, HarnessID } from '@better-effect/zf-model';
import type { SessionHost } from '@better-effect/zf-session-host-contract';
import type { SessionDeps } from '../session-kit.ts';
import type { HarnessPlace } from '@better-effect/zf-harness-contract';
import { stateCell } from '@better-effect/zf-state';
import type { StateCell } from '@better-effect/zf-state';
import {
  fakeFiles,
  fakeLog,
  fakeTracker,
  SAMPLE_MAIN_CLONE,
  SAMPLE_REPOSITORY,
  SAMPLE_SWEEP_LOG,
  SAMPLE_TIME,
  sampleState,
} from '@better-effect/zf-testkit';
import type { FakeFiles, FakeLog, FakeTracker } from '@better-effect/zf-testkit';
import { FAKE_HARNESS_IDS, fakeHarness } from '@better-effect/zf-harness-contract/testkit';
import type { FakeSeed } from '@better-effect/zf-harness-contract/testkit';
import { fakeSessionHost } from '@better-effect/zf-testkit';
import type { FakeSessionHost, SessionHostSeed } from '@better-effect/zf-testkit';

export const HOME = '/home/octo/.better-effect/agent-director';
export const NX_CACHE = `${SAMPLE_MAIN_CLONE}/.nx/cache`;
export const SERVER = 'server-1';
export const RIG_PLACE: HarnessPlace = Object.freeze({
  root: `${SAMPLE_MAIN_CLONE}/.worktrees/issue-7`,
  writable: Object.freeze([`${SAMPLE_MAIN_CLONE}/.worktrees/issue-7`, HOME]),
  confine: true,
});
export const ANY_PROOF: Readonly<RegExp> = Object.freeze(/\b(claude|codex|opencode|grok)\b/u);

export type WrapCore = (base: FakeSessionHost) => SessionHost;

export interface RigOptions {
  readonly state?: DirectorState;
  readonly core?: SessionHostSeed;
  readonly harness?: Partial<Record<HarnessID, FakeSeed>>;
  readonly registered?: readonly HarnessID[];
  readonly shell?: 'posix' | 'fish';
  readonly wrap?: WrapCore;
  readonly noProof?: boolean;
  readonly placement?: string;
  readonly place?: HarnessPlace | null;
  readonly failWrite?: boolean;
  readonly seeded?: Readonly<Record<string, string>>;
  readonly checkNames?: SessionDeps['checkNames'];
}

export interface Rig {
  readonly deps: SessionDeps;
  readonly clock: FakeClock;
  readonly core: FakeSessionHost;
  readonly tracker: FakeTracker;
  readonly files: FakeFiles;
  readonly log: FakeLog;
  readonly cell: StateCell;
  readonly written: Map<string, string>;
}

function writer(
  written: Map<string, string>,
  refuse: boolean,
  path: string,
  text: string,
): Op<void, StateError> {
  return async () => {
    await Promise.resolve();
    if (refuse) return err(new StateError({ message: 'disk full', file: path, problems: [] }));
    written.set(path, text);
    return ok(undefined);
  };
}

const allowedNames: SessionDeps['checkNames'] = () => async () => Promise.resolve(ok({ log: 0 }));

function writtenOf(options: RigOptions): Map<string, string> {
  return new Map<string, string>(Object.entries(options.seeded ?? {}));
}

export function sessionRig(options: RigOptions = {}): Rig {
  const state = options.state ?? sampleState({ slots: [] });
  const clock = fakeClock({ now: SAMPLE_TIME, sleep: 'virtual' });
  const files = fakeFiles({ state });
  const log = fakeLog();
  const core = fakeSessionHost(options.core ?? { coreId: SERVER });
  const tracker = fakeTracker(
    { repository: SAMPLE_REPOSITORY, login: state.login, sweepLog: SAMPLE_SWEEP_LOG },
    clock,
  );
  const cell = stateCell(files.state, state);
  const seeds = options.harness ?? {};
  const written = writtenOf(options);
  const harnesses = (options.registered ?? FAKE_HARNESS_IDS).map((kind) =>
    fakeHarness(kind, {
      ...(options.noProof === true ? {} : { modelProof: ANY_PROOF }),
      ...seeds[kind],
    }),
  );
  const deps: SessionDeps = {
    core: options.wrap === undefined ? core : options.wrap(core),
    harnessOf: (id) => harnesses.find((harness) => harness.id === id),
    harnesses,
    vendorOf: (model) => model.split('-')[0],
    book: cell,
    clock,
    log,
    paths: { mainClone: SAMPLE_MAIN_CLONE, home: HOME, nxCache: NX_CACHE },
    shell: options.shell ?? 'posix',
    shellPath: options.shell === 'fish' ? '/usr/bin/fish' : '/bin/zsh',
    notices: new Set<string>(),
    placement: options.placement,
    placeOf: () => async () =>
      Promise.resolve(ok(options.place === null ? undefined : (options.place ?? RIG_PLACE))),
    writeText: (path, text) => writer(written, options.failWrite === true, path, text),
    readText: (path) => async () => Promise.resolve(ok(written.get(path))),
    times: DEFAULT_TUNING.sessions,
    parkPolicy: holdPolicyOf(DEFAULT_TUNING.breakers, 'slot:rig', 'start-screen'),
    checkNames: options.checkNames ?? allowedNames,
  };
  return { deps, clock, core, tracker, files, log, cell, written };
}

export async function drive<A>(work: Promise<A>, clock: FakeClock, step = 500): Promise<A> {
  const progress = { done: false };
  const tracked = (async (): Promise<A> => {
    try {
      return await work;
    } finally {
      progress.done = true;
    }
  })();
  while (!progress.done) await clock.advance(step);
  return tracked;
}

export function failure(code: string, message = `fake ${code}`): OpResult<never, CoreError> {
  return err(new CoreError({ message, code }));
}

export function failing(code: string): Op<never, CoreError> {
  return async () => Promise.resolve(failure(code));
}

export function notReady(): OpResult<never, CoreError> {
  return failure(CORE_CODES.notReady, 'the harness waits at a start screen');
}

export function valueOf<A, E>(result: Result<A, E>): A | undefined {
  return result.kind === 'ok' ? result.value : undefined;
}

export function callsOf(core: FakeSessionHost, method: string): readonly (readonly unknown[])[] {
  return core.calls.filter((call) => call.method === method).map((call) => call.args);
}

export function methodsOf(core: FakeSessionHost): readonly string[] {
  return core.calls.map((call) => call.method);
}
