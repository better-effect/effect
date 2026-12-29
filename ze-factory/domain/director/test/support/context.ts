import { err, fakeClock, ok } from '@better-effect/kernel';
import type { FakeClock } from '@better-effect/kernel';
import { PickError } from '@better-effect/tools-pick';
import type { LoopDeps } from '../../src/loop-context.ts';
import type { DirectorState, StartPlan } from '@better-effect/zf-model';
import { stateCell } from '@better-effect/zf-state';
import type { StateCell } from '@better-effect/zf-state';
import type { Steps } from '../../src/steps.ts';
import {
  fakeFiles,
  FAKE_PID,
  fakeGit,
  fakeExec,
  fakeLog,
  fakeSignals,
  fakeTracker,
  SAMPLE_TIME,
  samplePlan,
  sampleState,
} from '@better-effect/zf-testkit';
import type {
  GitSeed,
  FakeFiles,
  FakeGit,
  FakeExec,
  FakeLog,
  FakeSignals,
  FakeTracker,
} from '@better-effect/zf-testkit';
import { fakeHarnesses } from '@better-effect/zf-harness-contract/testkit';
import { fakeSessionHost } from '@better-effect/zf-testkit';
import type { FakeTerminal } from '@better-effect/zf-testkit';
import type { FakeSessionHost } from '@better-effect/zf-testkit';
import { heavyQueue, memoryLanes } from '@better-effect/zf-heavy-queue';
import type { HeavyQueue } from '@better-effect/zf-heavy-queue';
import { memoryAttempts } from '@better-effect/zf-effects/testkit';
import { SAMPLE_JOBS } from '@better-effect/zf-jobs/testkit';
import { fakeSteps } from './fake-steps.ts';
import type { FakeSteps } from './fake-steps.ts';
import { fakeTelemetry } from '../../src/testkit/fake-telemetry.ts';

export interface TestOverrides {
  readonly steps?: Partial<Steps>;
  readonly now?: number;
  readonly state?: DirectorState;
  readonly texts?: Readonly<Record<string, string>>;
  readonly special?: Readonly<Record<string, 'link' | 'fifo'>>;
  readonly git?: GitSeed;
  readonly plan?: Partial<StartPlan>;
  readonly terminals?: readonly FakeTerminal[];
  readonly harnesses?: LoopDeps['harnesses'];
}

export interface TestDeps {
  readonly deps: LoopDeps;
  readonly plan: StartPlan;
  readonly clock: FakeClock;
  readonly core: FakeSessionHost;
  readonly tracker: FakeTracker;
  readonly git: FakeGit;
  readonly files: FakeFiles;
  readonly log: FakeLog;
  readonly signals: FakeSignals;
  readonly exec: FakeExec;
  readonly steps: FakeSteps;
  readonly cell: StateCell;
}

export function testHeavy(base: Pick<TestDeps, 'clock' | 'log'>): HeavyQueue {
  return heavyQueue(
    {
      clock: base.clock,
      log: base.log,
      lanes: memoryLanes(1),
      shortLanes: memoryLanes(1),
      pid: FAKE_PID,
      home: '/h',
    },
    { width: 1, slowWaitMs: 60_000 },
  );
}

export function testDeps(over: TestOverrides = {}): TestDeps {
  const clock = fakeClock({ now: over.now ?? SAMPLE_TIME, sleep: 'virtual' });
  const state = over.state ?? sampleState();
  const plan = samplePlan({
    login: state.login,
    repository: state.repository,
    ...over.plan,
  });
  const core = fakeSessionHost({
    ...(state.coreId === null ? {} : { coreId: state.coreId }),
    ...(over.terminals === undefined ? {} : { terminals: over.terminals }),
  });
  const tracker = fakeTracker(
    { repository: state.repository, login: state.login, sweepLog: state.sweepLog.issue },
    clock,
  );
  const git = fakeGit(over.git);
  const files = fakeFiles({
    state,
    pid: FAKE_PID,
    ...(over.texts === undefined ? {} : { texts: over.texts }),
    ...(over.special === undefined ? {} : { special: over.special }),
  });
  const log = fakeLog();
  const signals = fakeSignals();
  const exec = fakeExec([]);
  const steps = fakeSteps(over.steps ?? {});
  const cell = stateCell(files.state, state, { keepOnFailure: true });
  const attempts = memoryAttempts();
  const deps: LoopDeps = {
    clock,
    exec,
    files,
    signals,
    log,
    host: { pid: FAKE_PID, hostName: state.machine, userHome: '/home/octo' },
    env: {},
    harnesses: over.harnesses ?? fakeHarnesses({}),
    jobPlugins: SAMPLE_JOBS,
    steps: () => steps,
    tools: { otel: 'otel.ts', worker: 'worker.ts' },
    attempts: () => attempts,
    lanes: memoryLanes,
    telemetry: fakeTelemetry().of,
    core: () => core,
    tracker: () => tracker,
    git: () => git,
    board: () => ({
      board: () => async () =>
        Promise.resolve(err(new PickError({ message: 'this world has no board' }))),
    }),
    token: () => async () => Promise.resolve(ok('tok')),
    cell,
  };
  return { deps, plan, clock, core, tracker, git, files, log, signals, exec, steps, cell };
}
