import { err, fakeClock, ok } from '@better-effect/kernel';
import type { FakeClock, Op, OpResult, Result } from '@better-effect/kernel';
import { CORE_CODES, CoreError, StateError } from '../../../agent-director/src/errors.ts';
import type { DirectorState, HarnessID } from '../../../agent-director/src/model.ts';
import type { CorePort } from '../../../agent-director/src/ports.ts';
import type { SessionDeps } from '../../../agent-director/src/session-kit.ts';
import { stateCell } from '../../../agent-director/src/state-cell.ts';
import { checkSlotNames } from '../../../agent-director/src/sweep-log.ts';
import type { StateCell } from '../../../agent-director/src/state-cell.ts';
import { fakeFiles } from './fake-files.ts';
import type { FakeFiles } from './fake-files.ts';
import { FOUR_HARNESS_IDS, fakeHarness } from './fake-harness.ts';
import type { HarnessSeed } from './fake-harness.ts';
import { fakeCore } from './fake-core.ts';
import type { FakeCore, CoreSeed } from './fake-core.ts';
import { fakeLog } from './fake-runtime.ts';
import type { FakeLog } from './fake-runtime.ts';
import { fakeTracker } from './fake-tracker.ts';
import type { FakeTracker } from './fake-tracker.ts';
import {
  SAMPLE_MAIN_CLONE,
  SAMPLE_REPOSITORY,
  SAMPLE_SWEEP_LOG,
  SAMPLE_TIME,
  sampleState,
} from './fixtures.ts';

export const HOME = '/home/octo/.better-effect/agent-director';
export const NX_CACHE = `${SAMPLE_MAIN_CLONE}/.nx/cache`;
export const SERVER = 'server-1';
export const ANY_PROOF = /\b(claude|codex|opencode|grok)\b/u;

export type WrapCore = (base: FakeCore) => CorePort;

export interface RigOptions {
  readonly state?: DirectorState;
  readonly core?: CoreSeed;
  readonly harness?: Partial<Record<HarnessID, HarnessSeed>>;
  readonly registered?: readonly HarnessID[];
  readonly shell?: 'posix' | 'fish';
  readonly wrap?: WrapCore;
  readonly noProof?: boolean;
  readonly space?: string;
  readonly failWrite?: boolean;
}

export interface Rig {
  readonly deps: SessionDeps;
  readonly clock: FakeClock;
  readonly core: FakeCore;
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

export function sessionRig(options: RigOptions = {}): Rig {
  const state = options.state ?? sampleState({ slots: [] });
  const clock = fakeClock({ now: SAMPLE_TIME, sleep: 'virtual' });
  const files = fakeFiles({ state });
  const log = fakeLog();
  const core = fakeCore(options.core ?? { coreId: SERVER });
  const tracker = fakeTracker(
    { repository: SAMPLE_REPOSITORY, login: state.login, sweepLog: SAMPLE_SWEEP_LOG },
    clock,
  );
  const cell = stateCell(files.state, state);
  const seeds = options.harness ?? {};
  const written = new Map<string, string>();
  const harnesses = (options.registered ?? FOUR_HARNESS_IDS).map((kind) =>
    fakeHarness(kind, {
      ...(options.noProof === true ? {} : { modelProof: ANY_PROOF }),
      ...seeds[kind],
    }),
  );
  const deps: SessionDeps = {
    core: options.wrap === undefined ? core : options.wrap(core),
    harnessOf: (id) => harnesses.find((harness) => harness.kind === id),
    harnesses,
    vendorOf: (model) => model.split('-')[0],
    book: cell,
    clock,
    log,
    paths: { mainClone: SAMPLE_MAIN_CLONE, home: HOME, nxCache: NX_CACHE },
    shell: options.shell ?? 'posix',
    shellPath: options.shell === 'fish' ? '/usr/bin/fish' : '/bin/zsh',
    notices: new Set<string>(),
    space: options.space,
    writeText: (path, text) => writer(written, options.failWrite === true, path, text),
    checkNames: (input) => checkSlotNames({ tracker, book: cell, clock, log }, input),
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

export function callsOf(core: FakeCore, method: string): readonly (readonly unknown[])[] {
  return core.calls.filter((call) => call.method === method).map((call) => call.args);
}

export function methodsOf(core: FakeCore): readonly string[] {
  return core.calls.map((call) => call.method);
}
