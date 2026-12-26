import { ok, op, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import {
  DEFAULT_FROZEN_PATHS,
  DEFAULT_GATE_TIMES,
  DEFAULT_PLAN_BASE,
  DEFAULT_PREFLIGHT,
  DEFAULT_TUNING,
  MAX_GATE_ROUNDS,
  MAX_INPUT_ROUNDS,
  MAX_PAUSED_ROUNDS,
} from '@better-effect/zf-model';
import type {
  FollowUp,
  LocalGatesConfig,
  ResultEffect,
  RoundGate,
  Usage,
  WorkOrder,
  StateError,
  WorkState,
} from '@better-effect/zf-model';
import type {
  FinishDeps,
  FinishRequest,
  FinishResult,
  GateRuntime,
  UsageInput,
} from '../finish-types.ts';
import { finishRun } from '../finish.ts';
import { allowedEffectsOf } from '@better-effect/zf-effects';
import { seedBench } from '@better-effect/zf-effects/testkit';
import type { Bench, BenchSeed } from '@better-effect/zf-effects/testkit';
import {
  fakeExec,
  fakeLog,
  SAMPLE_ISSUE,
  SAMPLE_MAIN_CLONE,
  SAMPLE_PRICE_DATE,
  SAMPLE_RUN,
  SAMPLE_RUN_DIR,
  SAMPLE_SHA,
  sampleOrder,
  sampleUsage,
} from '@better-effect/zf-testkit';
import type { ExecRule, FakeExec, FakeLog } from '@better-effect/zf-testkit';
import { fakeSessionHost } from '@better-effect/zf-testkit';
import type { FakeSessionHost } from '@better-effect/zf-testkit';
import { sampleClaimed } from '@better-effect/zf-claims/testkit';
import type { ContinueResult } from '@better-effect/zf-claims';
import { memoryPassStore } from '@better-effect/zf-gates';
import type { GatePass, GatePassStore } from '@better-effect/zf-gates';
import type { HeavyQueue, HeavyRequest, Queued } from '@better-effect/zf-heavy-queue';
import { attempt, NO_DENIED, valueOp } from '@better-effect/zf-model';
import type { GitError } from '@better-effect/zf-model';
import type { GitPort } from '@better-effect/zf-ports';
import type { ProofVerdict } from '@better-effect/zf-work-order';
import type { EndOutcome } from '@better-effect/zf-sessions';
import { PLAN_BASE_GUIDE, PLAN_BASE_RULE, PLAN_BASE_TOOL, SELF_RULE } from './plan-base-rules.ts';

export const WORKTREE = '/work/wt';
export {
  PLAN_BASE_GUIDE,
  PLAN_BASE_PASS,
  PLAN_BASE_RULE,
  PLAN_BASE_TOOL,
  SELF_RULE,
} from './plan-base-rules.ts';
export interface FinishSeed extends BenchSeed {
  readonly rules?: readonly ExecRule[];
  readonly usage?: Usage;
  readonly usages?: readonly Usage[];
  readonly stoppedFlag?: boolean;
  readonly capCutFlag?: boolean;
  readonly orderPatch?: Partial<WorkOrder>;
  readonly noOrder?: boolean;
  readonly resultText?: string;
  readonly listed?: boolean;
  readonly crash?: () => void;
  readonly endOutcome?: EndOutcome;
  readonly queue?: HeavyQueue;
  readonly passes?: GatePassStore;
  readonly runner?: string;
  readonly remoteWaitsMs?: readonly number[];
  readonly texts?: Readonly<Record<string, string>>;
  readonly patchText?: string;
  readonly pausedRounds?: number;
  readonly continued?: ContinueResult;
  readonly localGates?: LocalGatesConfig;
  readonly closedFolders?: string;
  readonly gateLanes?: GateRuntime['lanes'];
  readonly lintParts?: GateRuntime['lintParts'];
  readonly questionsToQuorum?: boolean;
  readonly tools?: readonly string[];
  readonly proofs?: readonly ProofVerdict[];
}

export interface FinishBench extends Omit<Bench, 'deps'> {
  readonly deps: FinishDeps;
  readonly exec: FakeExec;
  readonly core: FakeSessionHost;
  readonly log: FakeLog;
  readonly followUps: {
    readonly lines: readonly string[];
    readonly kind: string;
    readonly effectsDone: number;
    readonly gate?: RoundGate;
  }[];
  readonly beatLog: string[];
  readonly timeline: string[];
  readonly ended: { readonly slot: string; readonly transcript: string }[];
  readonly queued: HeavyRequest[];
  readonly flags: { stopped: boolean; stopping: boolean; capCut: boolean };
  readonly usageReads: UsageInput[];
  readonly later: { readonly key: string; readonly work: Op<void, StateError> }[];
  readonly usageUnknown: Set<string>;
  readonly running: Set<string>;
  readonly state: WorkState;
}

export function memoryPasses(): GatePassStore & { readonly all: readonly GatePass[] } {
  const all: GatePass[] = [];
  const failures = memoryPassStore();
  return {
    all,
    read: () => valueOp([...all]),
    save: (pass) => {
      all.push(pass);
      return valueOp(undefined);
    },
    lastFailure: failures.lastFailure,
    saveFailure: failures.saveFailure,
  };
}

export function recordingQueue(queued: HeavyRequest[]): HeavyQueue {
  return {
    waitingSince: () => undefined,
    run: <A, E>(
      request: HeavyRequest,
      _cancelled: () => boolean,
      work: Op<A, E>,
    ): Op<Queued<A>, E> =>
      op<{ errors: E }>('recording-queue')(async (ctx): Promise<Queued<A>> => {
        queued.push(request);
        const value = await ctx.use(work);
        return { kind: 'ran', value, waitMs: 0, runMs: 0 };
      }),
  };
}

function flagsOf(seed: FinishSeed): { stopped: boolean; stopping: boolean; capCut: boolean } {
  return {
    stopped: seed.stoppedFlag ?? false,
    stopping: false,
    capCut: seed.capCutFlag ?? false,
  };
}

function remoteOf(seed: FinishSeed): Readonly<Record<string, string>> {
  const remote = seed.git?.remote ?? {
    [`issue-${String(SAMPLE_ISSUE)}`]: SAMPLE_SHA,
    main: SAMPLE_SHA,
  };
  const tracked = Object.entries(remote).map(([branch, sha]): [string, string] => [
    `origin/${branch}`,
    sha,
  ]);
  return { ...Object.fromEntries(tracked), ...remote };
}

function gitSeedOf(seed: FinishSeed): NonNullable<BenchSeed['git']> {
  return {
    worktrees:
      seed.listed === false ? [] : [{ path: WORKTREE, head: 'a'.repeat(40), branch: 'issue-3562' }],
    ...seed.git,
    remote: remoteOf(seed),
    ranges: {
      [`${SAMPLE_MAIN_CLONE} ${SAMPLE_SHA}..origin/issue-${String(SAMPLE_ISSUE)}`]: 0,
      ...seed.git?.ranges,
    },
    marks: seed.git?.marks ?? { [WORKTREE]: SAMPLE_RUN },
  };
}

function besideOf(seed: FinishSeed): Pick<GateRuntime, 'lanes' | 'lintParts'> {
  return {
    ...(seed.gateLanes === undefined ? {} : { lanes: seed.gateLanes }),
    ...(seed.lintParts === undefined ? {} : { lintParts: seed.lintParts }),
  };
}

function proofsOf({ proofs = [] }: FinishSeed): ProofVerdict[] {
  return [...proofs];
}

export function finishBench(seed: FinishSeed = {}): FinishBench {
  const state: WorkState = seed.state ?? 'plan';
  const b = seedBench({
    ...seed,
    state,
    run: { targetBranch: `issue-${String(SAMPLE_ISSUE)}`, ...seed.run },
    git: gitSeedOf(seed),
  });
  const timeline: string[] = [];
  const ended: { readonly slot: string; readonly transcript: string }[] = [];
  const guarded: GitPort = {
    ...b.git,
    processesIn: (path) => {
      timeline.push(`processesIn ${path}`);
      return b.git.processesIn(path);
    },
    removeWorktree: (path, force) => {
      seed.crash?.();
      timeline.push(`removeWorktree ${path}`);
      return b.git.removeWorktree(path, force);
    },
    placePatch: (from, to) =>
      op<{ errors: GitError }>('bench-place-patch')(async (ctx) => {
        const token = await ctx.use(b.git.placePatch(from, to));
        const at = to.lastIndexOf('/');
        await ctx.use(
          attempt(
            b.files.runs.write(to.slice(0, at), to.slice(at + 1), seed.patchText ?? 'diff\n'),
          ),
        );
        return token;
      }),
    markWorktree: (path, runID, instance) => {
      seed.crash?.();
      return b.git.markWorktree(path, runID, instance);
    },
  };
  const exec = fakeExec([...(seed.rules ?? []), PLAN_BASE_RULE, SELF_RULE, { match: ['kill'] }]);
  const core = fakeSessionHost();
  const log = fakeLog();
  const followUps: {
    readonly lines: readonly string[];
    readonly kind: string;
    readonly effectsDone: number;
    readonly gate?: RoundGate;
  }[] = [];
  const beatLog: string[] = [];
  const queued: HeavyRequest[] = [];
  const flags = flagsOf(seed);
  const usageReads: UsageInput[] = [];
  const later: { readonly key: string; readonly work: Op<void, StateError> }[] = [];
  const usageUnknown = new Set<string>();
  const gating: GateRuntime = {
    queue: seed.queue ?? recordingQueue(queued),
    passes: seed.passes ?? memoryPasses(),
    runner: () => valueOp(seed.runner),
    remoteWaitsMs: seed.remoteWaitsMs ?? [0, 0, 0],
    ...besideOf(seed),
  };
  const running = new Set<string>();
  const proofs = proofsOf(seed);
  const deps: FinishDeps = {
    ...b.deps,
    ...(seed.localGates === undefined ? {} : { localGates: seed.localGates }),
    log,
    git: guarded,
    exec,
    denied: NO_DENIED,
    core,
    beatOf: () => ({
      beatNow: () => {
        beatLog.push('beat');
        return async () => Promise.resolve(ok({ kind: 'beaten' as const, leaseUntil: 'x' }));
      },
      hold: (work) => {
        beatLog.push('hold');
        return work;
      },
      ownership: () => 'verified',
      stop: () => {
        beatLog.push('stop');
      },
    }),
    followUp: (input) => {
      followUps.push({
        lines: input.lines,
        kind: input.kind,
        effectsDone: input.effectsDone,
        ...(input.gate === undefined ? {} : { gate: input.gate }),
      });
      const value: FollowUp = {
        kind: 'gate',
        runId: b.input.run.runId,
        round: followUps.length,
        file: '/f',
      };
      return async () => Promise.resolve(ok(value));
    },
    usageOf: (input) => {
      usageReads.push(input);
      const script = seed.usages ?? [seed.usage ?? sampleUsage(100, 1)];
      const value = script[Math.min(usageReads.length, script.length) - 1] ?? sampleUsage(100, 1);
      return async () => Promise.resolve(ok(value));
    },
    later: (key, work) => {
      later.push({ key, work });
    },
    usageUnknown,
    unmarkedEnds: new Set<string>(),
    stopping: () => flags.stopping || flags.stopped,
    pricesChecked: SAMPLE_PRICE_DATE,
    continuePaused: () => async () =>
      Promise.resolve(ok(seed.continued ?? { kind: 'continued', claimed: sampleClaimed() })),
    endSession: (slot, transcript) => {
      timeline.push('endSession');
      ended.push({ slot, transcript });
      return async () => Promise.resolve(ok(seed.endOutcome ?? 'ended'));
    },
    readText: (file) => async () => Promise.resolve(ok(seed.texts?.[file] ?? benchText(file))),
    exists: (file) => async () =>
      Promise.resolve(
        ok(
          file === PLAN_BASE_TOOL ||
            file === PLAN_BASE_GUIDE ||
            seed.tools?.includes(file) === true,
        ),
      ),
    planTree: (_slot, sha) => valueOp({ kind: 'tree', path: `${SAMPLE_RUN_DIR}/tree-${sha}` }),
    proofGates: () => valueOp(proofs.shift() ?? { kind: 'no-patch' }),
    gating,
    running,
    releaseBy: new Map(),
    mainClone: SAMPLE_MAIN_CLONE,
    questionsToQuorum: seed.questionsToQuorum === true,
    worktreesFolder: '.worktrees',
    cooldownMs: 1_800_000,
    failureWindowMs: 86_400_000,
    pausedRounds: seed.pausedRounds ?? MAX_PAUSED_ROUNDS,
    rounds: { inputRounds: MAX_INPUT_ROUNDS, gateRounds: MAX_GATE_ROUNDS },
    stopped: () => flags.stopped,
    capCut: () => flags.capCut,
    commands: {
      redScope: ['node', '--conditions=@better-effect/source', 'red-scope.ts'],
      cleanRoom: ['node', 'clean-room', '{mainClone}'],
      cacheFolder: '.nx/cache',
      preflight: DEFAULT_PREFLIGHT,
      planBase: DEFAULT_PLAN_BASE,
      ...(seed.closedFolders === undefined ? {} : { closedFolders: seed.closedFolders }),
      frozenPaths: DEFAULT_FROZEN_PATHS,
    },
    selfCheckCommand: ['node', 'worker-report.ts'],
    processFolder: 'ai-sdlc',
    token: () => async () => Promise.resolve(ok('tok')),
    times: () => DEFAULT_GATE_TIMES,
    breakers: DEFAULT_TUNING.breakers,
    windows: { runnerWindowMs: 1_800_000, environmentWindowMs: 1_800_000 },
  };
  return {
    ...b,
    deps,
    exec,
    core,
    log,
    followUps,
    beatLog,
    timeline,
    ended,
    queued,
    flags,
    usageReads,
    later,
    usageUnknown,
    running,
    state,
  };
}

function benchText(file: string): string | undefined {
  if (file.endsWith('/.modules.yaml')) return 'layout: bench';
  if (file.endsWith('/repository.log')) return '✔  nx run tools:changed-lint';
  return undefined;
}

export const GREEN_HANDOFF: readonly ResultEffect[] = Object.freeze([
  Object.freeze({ kind: 'push' as const }),
  Object.freeze({
    kind: 'comment' as const,
    on: 'issue' as const,
    marker: 'verified',
    bodyFile: 'bodies/ready.md',
  }),
  Object.freeze({
    kind: 'swap-state-label' as const,
    from: 'green',
    to: 'plan-review',
    row: 'plan-verify',
  }),
]);

export const GREEN_READY_BODIES: Readonly<Record<string, string>> = Object.freeze({
  'bodies/ready.md': `VERIFIED sha=${SAMPLE_SHA} files=1 command="pnpm test" findings=0`,
});

export async function prepareFiles(
  bench: FinishBench,
  seed: FinishSeed,
  bodies: Readonly<Record<string, string>> = {},
): Promise<void> {
  const order = sampleOrder({
    state: bench.state,
    allowedEffects: allowedEffectsOf(bench.state),
    ...seed.orderPatch,
    worktree: { path: WORKTREE, branch: 'issue-3562', detached: false, baseSha: 'b'.repeat(40) },
  });
  if (seed.noOrder !== true)
    await run(bench.files.runs.write(SAMPLE_RUN_DIR, 'work-order.json', JSON.stringify(order)));
  await run(
    bench.files.runs.write(
      SAMPLE_RUN_DIR,
      'result.json',
      seed.resultText ?? JSON.stringify(bench.input.result),
    ),
  );
  await run(bench.files.runs.write(`${SAMPLE_RUN_DIR}/inputs`, 'issue.md', '# the issue\n'));
  for (const [name, text] of Object.entries(bodies))
    await run(bench.files.runs.write(SAMPLE_RUN_DIR, name, text));
  const inRun = `${SAMPLE_RUN_DIR}/`;
  for (const [file, text] of Object.entries(seed.texts ?? {})) {
    if (file.startsWith(inRun))
      await run(bench.files.runs.write(SAMPLE_RUN_DIR, file.slice(inRun.length), text));
  }
}

export async function runFinish(
  bench: FinishBench,
  request: Partial<FinishRequest> = {},
): Promise<FinishResult> {
  const outcome = await run(
    finishRun(bench.deps, { slot: bench.input.slot, from: 'result', stopping: 'none', ...request }),
  );
  return outcome.kind === 'ok' ? outcome.value : { kind: 'wait', why: `finishRun ${outcome.kind}` };
}

export function noop(): Op<void, StateError> {
  return async () => Promise.resolve(ok(undefined));
}
