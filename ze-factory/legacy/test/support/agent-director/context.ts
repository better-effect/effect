import { err, fakeClock } from '@better-effect/kernel';
import type { FakeClock } from '@better-effect/kernel';
import { PickError } from '../../../pick/src/index.ts';
import type { LoopDeps } from '../../../agent-director/src/loop.ts';
import type { DirectorState, StartPlan } from '../../../agent-director/src/model.ts';
import { stateCell } from '../../../agent-director/src/state-cell.ts';
import type { StateCell } from '../../../agent-director/src/state-cell.ts';
import type { Steps } from '../../../agent-director/src/steps.ts';
import { fakeFiles, FAKE_PID } from './fake-files.ts';
import type { FakeFiles } from './fake-files.ts';
import { fakeGit } from './fake-git.ts';
import type { FakeGit } from './fake-git.ts';
import { fakeHarnesses } from './fake-harness.ts';
import { fakeCore } from './fake-core.ts';
import type { FakeCore } from './fake-core.ts';
import { fakeExec, fakeLog, fakeSignals } from './fake-runtime.ts';
import type { FakeExec, FakeLog, FakeSignals } from './fake-runtime.ts';
import { memoryAttempts } from './effects-bench.ts';
import { fakeSteps } from './fake-steps.ts';
import type { FakeSteps } from './fake-steps.ts';
import { fakeTelemetry } from './fake-telemetry.ts';
import { fakeTracker } from './fake-tracker.ts';
import type { FakeTracker } from './fake-tracker.ts';
import { SAMPLE_TIME, samplePlan, sampleState } from './fixtures.ts';

export interface TestOverrides {
  readonly steps?: Partial<Steps>;
  readonly now?: number;
  readonly state?: DirectorState;
  readonly texts?: Readonly<Record<string, string>>;
}

export interface TestDeps {
  readonly deps: LoopDeps;
  readonly plan: StartPlan;
  readonly clock: FakeClock;
  readonly core: FakeCore;
  readonly tracker: FakeTracker;
  readonly git: FakeGit;
  readonly files: FakeFiles;
  readonly log: FakeLog;
  readonly signals: FakeSignals;
  readonly exec: FakeExec;
  readonly steps: FakeSteps;
  readonly cell: StateCell;
}

export function testDeps(over: TestOverrides = {}): TestDeps {
  const clock = fakeClock({ now: over.now ?? SAMPLE_TIME, sleep: 'virtual' });
  const state = over.state ?? sampleState();
  const plan = samplePlan({ login: state.login, repository: state.repository });
  const core = fakeCore(state.coreId === null ? {} : { coreId: state.coreId });
  const tracker = fakeTracker(
    { repository: state.repository, login: state.login, sweepLog: state.sweepLog.issue },
    clock,
  );
  const git = fakeGit();
  const files = fakeFiles({
    state,
    pid: FAKE_PID,
    ...(over.texts === undefined ? {} : { texts: over.texts }),
  });
  const log = fakeLog();
  const signals = fakeSignals();
  const exec = fakeExec([]);
  const steps = fakeSteps(over.steps ?? {});
  const cell = stateCell(files.state, state);
  const attempts = memoryAttempts();
  const deps: LoopDeps = {
    clock,
    exec,
    files,
    signals,
    log,
    host: { pid: FAKE_PID, hostName: state.machine, userHome: '/home/octo' },
    env: {},
    harnesses: fakeHarnesses({}),
    steps: () => steps,
    tools: { otel: 'otel.ts', worker: 'worker.ts' },
    attempts: () => attempts,
    telemetry: fakeTelemetry().of,
    core: () => core,
    tracker: () => tracker,
    git: () => git,
    board: () => ({
      board: () => async () =>
        Promise.resolve(err(new PickError({ message: 'this world has no board' }))),
    }),
    cell,
  };
  return { deps, plan, clock, core, tracker, git, files, log, signals, exec, steps, cell };
}
