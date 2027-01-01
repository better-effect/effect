import { fakeClock, ok, op, run, settle } from '@better-effect/kernel';
import type { FakeClock, Op, Result } from '@better-effect/kernel';
import type { IssueSnapshot, CoreError, DirectorState, StartPlan } from '@better-effect/zf-model';
import type { AttemptLedger, DirectorFiles } from '@better-effect/zf-ports';
import type { DirectorEnd, LoopDeps } from '@better-effect/zf-director';
import { runDirector, stepsOf } from '@better-effect/zf-director';
import { TICK_MS } from '@better-effect/zf-model';
import type { SessionHost } from '@better-effect/zf-session-host-contract';
import { sourceOf } from '@better-effect/zf-claims/testkit';
import {
  fakeFiles,
  FAKE_PID,
  fakeGit,
  fakeExec,
  fakeLog,
  fakeSignals,
  fakeTracker,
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
  isDoubleOrder,
  modelDouble,
  realTables,
} from '@better-effect/zf-testkit';
import type {
  FakeFiles,
  FakeGit,
  FakeExec,
  FakeLog,
  FakeSignals,
  FakeTracker,
  TrackerSeed,
  DoubleOrder,
  DoubleOutput,
  DoubleScript,
} from '@better-effect/zf-testkit';
import { fakeHarnesses } from '@better-effect/zf-harness-contract/testkit';
import { HERDR_NAME, HERDR_WORKER_RULES } from '@better-effect/zf-session-host-herdr';
import { fakeSessionHost } from '@better-effect/zf-testkit';
import type { FakeSessionHost } from '@better-effect/zf-testkit';
import { fakeTelemetry } from '@better-effect/zf-director/testkit';
import { memoryLanes } from '@better-effect/zf-heavy-queue';
import { JOBS } from '@better-effect/zf-registry';

export const WORK_MS = 20_000;
const FLUSHES = 6;
const TICKS = 120;
const CONFIG = sampleConfig();
const PLAN_BASE_WORDS: readonly string[] = Object.freeze(
  CONFIG.planBase.map((word) => word.replaceAll('{mainClone}', SAMPLE_MAIN_CLONE)),
);
const PLAN_BASE_PASS = 'plan-base-check: no listed file changed on main since the plan base 1.';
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
  readonly jobPlugins?: LoopDeps['jobPlugins'];
}

export interface World {
  readonly clock: FakeClock;
  readonly tracker: FakeTracker;
  readonly git: FakeGit;
  readonly core: FakeSessionHost;
  readonly inner: FakeSessionHost;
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

const GIT_FILE_END = '/.git';
const FAKE_GIT_DIR = '/fake/main/.git/worktrees/tree';

function withGitFiles(files: FakeFiles): DirectorFiles {
  return {
    ...files,
    readText: (file) =>
      file.endsWith(GIT_FILE_END)
        ? async () => Promise.resolve(ok(`gitdir: ${FAKE_GIT_DIR}\n`))
        : files.readText(file),
  };
}

function modelOf(line: string): string {
  const found = /'(?:--model|-m)' '([^']*)'/u.exec(line);
  return found?.[1] ?? '';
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

interface CoreKit {
  readonly options: WorldOptions;
  readonly clock: FakeClock;
  readonly files: FakeFiles;
  readonly inner: FakeSessionHost;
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

function startProof(kit: CoreKit, name: string, text: string): Op<void, CoreError> {
  const { options, inner } = kit;
  return op<{ errors: CoreError }>('e2e-start-proof')(async (ctx) => {
    const started = await ctx.use(inner.agent(name));
    if (started === undefined) return;
    inner.setScreen(
      name,
      options.proof === false ? 'no proof' : `core-double model ${modelOf(text)}`,
    );
  });
}

function workTurn(kit: CoreKit, name: string): Op<void> {
  const { options, clock, files, turns, pending } = kit;
  return op('e2e-work-turn')(async (ctx) => {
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

function promptOf(kit: CoreKit, name: string, text: string): Op<void, CoreError> {
  const { inner } = kit;
  return op<{ errors: CoreError }>('e2e-prompt')(async (ctx) => {
    const before = await ctx.use(inner.agent(name));
    await ctx.use(inner.send(name, text));
    if (before === undefined) {
      await ctx.use(startProof(kit, name, text));
      return;
    }
    if (!text.startsWith('/')) await ctx.use(workTurn(kit, name));
  });
}

function doubleCore(kit: CoreKit): FakeSessionHost {
  const { clock, inner, pending } = kit;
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
    terminals: () => {
      for (const name of pending.keys()) finishTurn(name);
      return inner.terminals();
    },
    send: (name, text) => promptOf(kit, name, text),
  };
}

function planOf(options: WorldOptions): StartPlan {
  const base = samplePlan({
    coreDouble: true,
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
        [PLAN_BASE_WORDS[2] ?? '']: '',
        [PLAN_BASE_WORDS[4] ?? '']: '',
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
  readonly inner: FakeSessionHost;
  readonly turns: Map<string, number>;
  readonly pending: Map<string, number>;
} {
  return {
    inner:
      options.reuse?.inner ??
      fakeSessionHost({
        coreId: 'server-1',
        name: HERDR_NAME,
        workerRules: HERDR_WORKER_RULES,
      }),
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
  const core = doubleCore({ options, clock, files, inner, turns, pending });
  const signals = fakeSignals();
  const log = fakeLog();
  const exec = fakeExec([
    {
      match: Object.freeze([
        'node',
        '--conditions=@better-effect/source',
        PLAN_BASE_WORDS[2] ?? '',
      ]),
      output: Object.freeze({ code: 0, stdout: PLAN_BASE_PASS }),
    },
  ]);
  const reads = { count: 0 };
  const ledger = attempts();
  const source = sourceOf(
    { tracker },
    () => options.issues.map((issue) => issue.number),
    reads,
    undefined,
  );
  const deps: LoopDeps = {
    clock,
    exec,
    files: withGitFiles(files),
    signals,
    log,
    host: { pid: FAKE_PID, hostName: 'mbp', userHome: '/home/octo' },
    env: {},
    harnesses: fakeHarnesses({}),
    jobPlugins: options.jobPlugins ?? JOBS,
    steps: stepsOf,
    tools: { otel: 'otel.ts', worker: 'worker.ts' },
    core: (): SessionHost => core,
    tracker: () => tracker,
    git: () => git,
    board: () => source,
    attempts: () => ledger,
    lanes: memoryLanes,
    telemetry: fakeTelemetry().of,
    token: () => async () => Promise.resolve(ok('tok')),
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
    core,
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
