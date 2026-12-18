import { err, fakeClock } from '@better-effect/kernel';
import type { FakeClock, Op, OpResult, Result } from '@better-effect/kernel';
import { HERDR_CODES, HerdrError } from '../../../agent-director/src/errors.ts';
import type { DirectorState, HarnessKind } from '../../../agent-director/src/model.ts';
import type { HerdrPort } from '../../../agent-director/src/ports.ts';
import type { SessionDeps } from '../../../agent-director/src/session-kit.ts';
import { stateCell } from '../../../agent-director/src/state-cell.ts';
import type { StateCell } from '../../../agent-director/src/state-cell.ts';
import { fakeFiles } from './fake-files.ts';
import type { FakeFiles } from './fake-files.ts';
import { fakeHarness } from './fake-harness.ts';
import type { HarnessSeed } from './fake-harness.ts';
import { fakeHerdr } from './fake-herdr.ts';
import type { FakeHerdr, HerdrSeed } from './fake-herdr.ts';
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

export type WrapHerdr = (base: FakeHerdr) => HerdrPort;

export interface RigOptions {
  readonly state?: DirectorState;
  readonly herdr?: HerdrSeed;
  readonly harness?: Partial<Record<HarnessKind, HarnessSeed>>;
  readonly shell?: 'posix' | 'fish';
  readonly wrap?: WrapHerdr;
  readonly noProof?: boolean;
}

export interface Rig {
  readonly deps: SessionDeps;
  readonly clock: FakeClock;
  readonly herdr: FakeHerdr;
  readonly tracker: FakeTracker;
  readonly files: FakeFiles;
  readonly log: FakeLog;
  readonly cell: StateCell;
}

export function sessionRig(options: RigOptions = {}): Rig {
  const state = options.state ?? sampleState({ slots: [] });
  const clock = fakeClock({ now: SAMPLE_TIME, sleep: 'virtual' });
  const files = fakeFiles({ state });
  const log = fakeLog();
  const herdr = fakeHerdr(options.herdr ?? { serverId: SERVER });
  const tracker = fakeTracker(
    { repository: SAMPLE_REPOSITORY, login: state.login, sweepLog: SAMPLE_SWEEP_LOG },
    clock,
  );
  const cell = stateCell(files.state, state);
  const seeds = options.harness ?? {};
  const deps: SessionDeps = {
    herdr: options.wrap === undefined ? herdr : options.wrap(herdr),
    tracker,
    harnessOf: (kind) =>
      fakeHarness(kind, {
        ...(options.noProof === true ? {} : { modelProof: ANY_PROOF }),
        ...seeds[kind],
      }),
    vendorOf: (model) => model.split('-')[0],
    book: cell,
    clock,
    log,
    paths: { mainClone: SAMPLE_MAIN_CLONE, home: HOME, nxCache: NX_CACHE },
    shell: options.shell ?? 'posix',
    notices: new Set<string>(),
  };
  return { deps, clock, herdr, tracker, files, log, cell };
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

export function failure(code: string, message = `fake ${code}`): OpResult<never, HerdrError> {
  return err(new HerdrError({ message, code }));
}

export function failing(code: string): Op<never, HerdrError> {
  return async () => Promise.resolve(failure(code));
}

export function notReady(): OpResult<never, HerdrError> {
  return failure(HERDR_CODES.notReady, 'the harness waits at a start screen');
}

export function valueOf<A, E>(result: Result<A, E>): A | undefined {
  return result.kind === 'ok' ? result.value : undefined;
}

export function callsOf(herdr: FakeHerdr, method: string): readonly (readonly unknown[])[] {
  return herdr.calls.filter((call) => call.method === method).map((call) => call.args);
}

export function methodsOf(herdr: FakeHerdr): readonly string[] {
  return herdr.calls.map((call) => call.method);
}
