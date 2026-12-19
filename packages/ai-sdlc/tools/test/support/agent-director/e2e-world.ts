import { fakeClock, op, run, settle } from '@better-effect/kernel';
import type { FakeClock, Op, Result } from '@better-effect/kernel';
import type { IssueSnapshot } from '../../../agent-director/src/documents.ts';
import type { HerdrError } from '../../../agent-director/src/errors.ts';
import type { AttemptLedger } from '../../../agent-director/src/effect-ledger.ts';
import type { DirectorEnd, LoopDeps } from '../../../agent-director/src/loop-context.ts';
import { runDirector } from '../../../agent-director/src/loop.ts';
import { TICK_MS } from '../../../agent-director/src/model.ts';
import type { DirectorState, StartPlan } from '../../../agent-director/src/model.ts';
import type { HerdrPort } from '../../../agent-director/src/ports.ts';
import { stepsOf } from '../../../agent-director/src/wiring.ts';
import { sourceOf } from './candidate-rig.ts';
import { fakeFiles, FAKE_PID } from './fake-files.ts';
import type { FakeFiles } from './fake-files.ts';
import { fakeGit } from './fake-git.ts';
import type { FakeGit } from './fake-git.ts';
import { fakeHarnesses } from './fake-harness.ts';
import { fakeHerdr } from './fake-herdr.ts';
import type { FakeHerdr } from './fake-herdr.ts';
import { fakeExec, fakeLog, fakeSignals } from './fake-runtime.ts';
import type { FakeExec, FakeLog, FakeSignals } from './fake-runtime.ts';
import { fakeTracker } from './fake-tracker.ts';
import type { FakeTracker, TrackerSeed } from './fake-tracker.ts';
import {
  sampleConfig,
  sampleFlags,
  samplePlan,
  SAMPLE_MAIN_CLONE,
  SAMPLE_REPOSITORY,
  SAMPLE_SHA,
  SAMPLE_SWEEP_LOG,
  SAMPLE_TIME,
  sampleIssue,
  sampleVendorPolicy,
} from './fixtures.ts';
import { isDoubleOrder, modelDouble } from './model-double.ts';
import type { DoubleOrder, DoubleOutput, DoubleScript } from './model-double.ts';
import { realTables } from './real-tables.ts';

export const WORK_MS = 20_000;
const FLUSHES = 6;
const TICKS = 120;
const CONFIG = sampleConfig();
const WIP_TEXT = '- `wip-plan`: 15. The WIP limit.\n- `wip-code`: 10. The WIP limit.\n';

export interface WorldOptions {
  readonly issues: readonly IssueSnapshot[];
  readonly script?: (issue: number, turn: number) => DoubleScript;
  readonly plan?: Partial<StartPlan>;
  readonly state?: DirectorState;
  readonly workers?: number;
  readonly reuse?: World;
  readonly proof?: boolean;
  readonly seed?: Pick<TrackerSeed, 'comments' | 'refs'>;
  readonly ghCalls?: () => number;
}

export interface World {
  readonly clock: FakeClock;
  readonly tracker: FakeTracker;
  readonly git: FakeGit;
  readonly herdr: FakeHerdr;
  readonly inner: FakeHerdr;
  readonly files: FakeFiles;
  readonly log: FakeLog;
  readonly signals: FakeSignals;
  readonly exec: FakeExec;
  readonly plan: StartPlan;
  readonly turns: Map<string, number>;
  readonly pending: Map<string, number>;
  readonly end: () => DirectorEnd | undefined;
  readonly failure: () => string | undefined;
  readonly start: () => void;
  readonly until: (condition: () => boolean, limit?: number) => Promise<boolean>;
  readonly comments: (issue: number) => readonly string[];
  readonly finished: () => Promise<void> | undefined;
}

function attempts(): AttemptLedger {
  const counts = new Map<string, number>();
  const key = (issue: number, action: string): string => `${String(issue)}.${action}`;
  const done = async <A>(value: A) => Promise.resolve({ kind: 'ok' as const, value });
  return {
    read: (issue, action) => async () => done(counts.get(key(issue, action)) ?? 0),
    count: (issue, action) => async () => {
      const next = (counts.get(key(issue, action)) ?? 0) + 1;
      counts.set(key(issue, action), next);
      return done(next);
    },
    clear: (issue, action) => async () => {
      counts.delete(key(issue, action));
      return done(undefined);
    },
    clearItem: (issue) => async () => {
      for (const name of counts.keys())
        if (name.startsWith(`${String(issue)}.`)) counts.delete(name);
      return done(undefined);
    },
  };
}

function modelOf(args: readonly string[]): string {
  const at = args.indexOf('--model');
  return at >= 0 ? (args[at + 1] ?? '') : '';
}

function orderOf(files: FakeFiles, runID: string): { dir: string; order: DoubleOrder } | undefined {
  const found = Object.entries(files.runFiles()).find(
    ([name]) => name.endsWith('/work-order.json') && name.includes(`/${runID}/`),
  );
  if (found === undefined) return undefined;
  const dir = found[0].slice(0, found[0].lastIndexOf('/'));
  const parsed: unknown = JSON.parse(found[1]);
  return isDoubleOrder(parsed) ? { dir, order: parsed } : undefined;
}

interface HerdrKit {
  readonly options: WorldOptions;
  readonly clock: FakeClock;
  readonly files: FakeFiles;
  readonly inner: FakeHerdr;
  readonly turns: Map<string, number>;
  readonly pending: Map<string, number>;
}

function writeOutput(files: FakeFiles, dir: string, output: DoubleOutput): Op<void> {
  const written: [string, string][] = Object.entries(output.files);
  if (output.result !== undefined) written.push(['result.json', output.result]);
  return op('e2e-write-output')(async (ctx) => {
    for (const [file, body] of written) await ctx.use(settle(files.runs.write(dir, file, body)));
  });
}

function promptOf(kit: HerdrKit, name: string, text: string): ReturnType<FakeHerdr['prompt']> {
  const { options, clock, files, inner, turns, pending } = kit;
  return op<{ errors: HerdrError }>('e2e-prompt')(async (ctx) => {
    await ctx.use(inner.prompt(name, text));
    const runID = files.written.at(-1)?.slots.find((item) => item.slot === name)?.run?.runId;
    const made = runID === undefined ? undefined : orderOf(files, runID);
    if (made === undefined || runID === undefined) return;
    const turn = (turns.get(runID) ?? 0) + 1;
    turns.set(runID, turn);
    const script = (options.script ?? (() => 'handoff'))(made.order.issue.number, turn);
    pending.set(name, clock.now() + WORK_MS);
    await ctx.use(writeOutput(files, made.dir, modelDouble(made.order, script, turn)));
  });
}

function doubleHerdr(kit: HerdrKit): FakeHerdr {
  const { options, clock, inner, pending } = kit;
  const finishTurn = (name: string): void => {
    const due = pending.get(name);
    if (due === undefined || clock.now() < due) return;
    pending.delete(name);
    inner.setStatus(name, 'idle');
  };
  return {
    ...inner,
    agent: (name) => {
      finishTurn(name);
      return inner.agent(name);
    },
    agents: () => {
      for (const name of pending.keys()) finishTurn(name);
      return inner.agents();
    },
    startAgent: (input) =>
      op<{ errors: HerdrError }>('e2e-start-agent')(async (ctx) => {
        const started = await ctx.use(inner.startAgent(input));
        const proof =
          options.proof === false ? 'no proof' : `herdr-double model ${modelOf(input.args)}`;
        inner.setScreen(input.name, 'visible', proof);
        inner.setScreen(input.name, 'recent-unwrapped', proof);
        return started;
      }),
    prompt: (name, text) => promptOf(kit, name, text),
  };
}

function planOf(options: WorldOptions): StartPlan {
  const base = samplePlan({
    herdrDouble: true,
    flags: sampleFlags({ once: false }),
    answer: {
      version: 1,
      login: 'octo',
      machine: 'mbp',
      prefix: 'mbp',
      lines: [{ harness: 'claude', model: 'claude-sonnet-5-5', workers: options.workers ?? 1 }],
      jobs: [],
      savedAt: '2026-12-18T10:00:00Z',
    },
    ...options.plan,
  });
  return { ...base, vendorPolicy: sampleVendorPolicy() };
}

function trackerOf(options: WorldOptions, clock: FakeClock): FakeTracker {
  return (
    options.reuse?.tracker ??
    fakeTracker(
      {
        repository: SAMPLE_REPOSITORY,
        login: 'octo',
        issues: options.issues,
        sweepLog: SAMPLE_SWEEP_LOG,
        ...options.seed,
      },
      clock,
    )
  );
}

function filesOf(options: WorldOptions): FakeFiles {
  const tables = realTables();
  return (
    options.reuse?.files ??
    fakeFiles({
      ...(options.state === undefined ? {} : { state: options.state }),
      pid: FAKE_PID,
      texts: {
        [`${SAMPLE_MAIN_CLONE}/${CONFIG.limitsFile}`]: WIP_TEXT,
        [`${SAMPLE_MAIN_CLONE}/${CONFIG.markersFile}`]: '- `claim`: `CLAIM stage=<state>`.',
        [`${SAMPLE_MAIN_CLONE}/${CONFIG.transitionFiles[0] ?? ''}`]: tables[0] ?? '',
        [`${SAMPLE_MAIN_CLONE}/${CONFIG.transitionFiles[1] ?? ''}`]: tables[1] ?? '',
      },
    })
  );
}

function gitOf(options: WorldOptions): FakeGit {
  return options.reuse?.git ?? fakeGit({ remote: { main: SAMPLE_SHA, 'origin/main': SAMPLE_SHA } });
}

function sharedOf(options: WorldOptions): {
  readonly inner: FakeHerdr;
  readonly turns: Map<string, number>;
  readonly pending: Map<string, number>;
} {
  return {
    inner: options.reuse?.inner ?? fakeHerdr({ serverId: 'server-1' }),
    turns: options.reuse?.turns ?? new Map<string, number>(),
    pending: options.reuse?.pending ?? new Map<string, number>(),
  };
}

export function e2eWorld(options: WorldOptions): World {
  const clock = fakeClock({ now: options.reuse?.clock.now() ?? SAMPLE_TIME, sleep: 'virtual' });
  const plan = planOf(options);
  const tracker = trackerOf(options, clock);
  const git = gitOf(options);
  const files = filesOf(options);
  const { inner, turns, pending } = sharedOf(options);
  const herdr = doubleHerdr({ options, clock, files, inner, turns, pending });
  const signals = fakeSignals();
  const log = fakeLog();
  const exec = fakeExec([]);
  const reads = { count: 0 };
  const source = sourceOf(
    { tracker },
    () => options.issues.map((issue) => issue.number),
    reads,
    undefined,
  );
  const deps: LoopDeps = {
    clock,
    exec,
    files,
    signals,
    log,
    host: { pid: FAKE_PID, hostName: 'mbp', userHome: '/home/octo' },
    env: {},
    harnesses: fakeHarnesses({}),
    steps: stepsOf,
    tools: { otel: 'otel.ts', worker: 'worker.ts' },
    herdr: (): HerdrPort => herdr,
    tracker: () => tracker,
    git: () => git,
    board: () => source,
    attempts: attempts(),
    ...(options.ghCalls === undefined ? {} : { ghCalls: options.ghCalls }),
  };
  let end: DirectorEnd | undefined;
  let failure: string | undefined;
  let running: Promise<void> | undefined;
  const flush = async (): Promise<void> => {
    for (let count = 0; count < FLUSHES; count += 1) await clock.advance(0);
  };
  const tick = async (): Promise<void> => {
    await flush();
    await clock.advance(TICK_MS);
    await flush();
  };
  return {
    clock,
    tracker,
    git,
    herdr,
    inner,
    files,
    log,
    signals,
    exec,
    plan,
    turns,
    pending,
    end: () => end,
    failure: () => failure,
    start: () => {
      running = (async (): Promise<void> => {
        const result: Result<DirectorEnd, unknown> = await run(
          runDirector(plan, deps),
          {},
          { clock },
        );
        if (result.kind === 'ok') end = result.value;
        else failure = result.kind;
      })();
    },
    until: async (condition, limit = TICKS) => {
      for (let count = 0; count < limit && !condition(); count += 1) await tick();
      return condition();
    },
    finished: async () => running,
    comments: (issue) => tracker.commentsOf(issue).map((comment) => comment.body),
  };
}

export { sampleIssue };
