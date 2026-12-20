import { ok, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { Usage, WorkOrder } from '../../../agent-director/src/documents.ts';
import type {
  FinishDeps,
  FinishRequest,
  FinishResult,
} from '../../../agent-director/src/finish-types.ts';
import { finishRun } from '../../../agent-director/src/finish.ts';
import type { StateError } from '../../../agent-director/src/errors.ts';
import type { FollowUp } from '../../../agent-director/src/follow-up-write.ts';
import { allowedEffectsOf } from '../../../agent-director/src/transitions.ts';
import { seedBench } from './effects-bench.ts';
import type { Bench, BenchSeed } from './effects-bench.ts';
import { fakeExec, fakeLog } from './fake-runtime.ts';
import type { ExecRule, FakeExec, FakeLog } from './fake-runtime.ts';
import { fakeCore } from './fake-core.ts';
import type { FakeCore } from './fake-core.ts';
import { SAMPLE_MAIN_CLONE, SAMPLE_RUN_DIR, sampleClaimed, sampleOrder } from './fixtures.ts';
import { NO_DENIED } from '../../../agent-director/src/guarded-env.ts';
import type { WorkState } from '../../../agent-director/src/model.ts';
import type { GitPort } from '../../../agent-director/src/ports.ts';

export const WORKTREE = '/work/wt';
export const SELF_RULE: ExecRule = {
  match: ['node', '--conditions=@better-effect/source'],
  output: { code: 0, stdout: 'worker-report: clean' },
};

export interface FinishSeed extends BenchSeed {
  readonly rules?: readonly ExecRule[];
  readonly usage?: Usage;
  readonly stoppedFlag?: boolean;
  readonly orderPatch?: Partial<WorkOrder>;
  readonly noOrder?: boolean;
  readonly resultText?: string;
  readonly listed?: boolean;
  readonly crash?: () => void;
}

export interface FinishBench extends Omit<Bench, 'deps'> {
  readonly deps: FinishDeps;
  readonly exec: FakeExec;
  readonly core: FakeCore;
  readonly log: FakeLog;
  readonly followUps: {
    readonly lines: readonly string[];
    readonly kind: string;
    readonly effectsDone: number;
  }[];
  readonly beatLog: string[];
  readonly running: Set<string>;
  readonly state: WorkState;
}

export function finishBench(seed: FinishSeed = {}): FinishBench {
  const state: WorkState = seed.state ?? 'plan';
  const b = seedBench({
    ...seed,
    state,
    git: {
      worktrees:
        seed.listed === false
          ? []
          : [{ path: WORKTREE, head: 'a'.repeat(40), branch: 'issue-3562' }],
      ...seed.git,
    },
  });
  const guarded: GitPort = {
    ...b.git,
    removeWorktree: (path, force) => {
      seed.crash?.();
      return b.git.removeWorktree(path, force);
    },
    markWorktree: (path, runID) => {
      seed.crash?.();
      return b.git.markWorktree(path, runID);
    },
  };
  const exec = fakeExec([...(seed.rules ?? []), SELF_RULE, { match: ['pnpm', 'nx', 'daemon'] }]);
  const core = fakeCore();
  const log = fakeLog();
  const followUps: {
    readonly lines: readonly string[];
    readonly kind: string;
    readonly effectsDone: number;
  }[] = [];
  const beatLog: string[] = [];
  const running = new Set<string>();
  const deps: FinishDeps = {
    ...b.deps,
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
      });
      const value: FollowUp = {
        kind: 'gate',
        runId: b.input.run.runId,
        round: followUps.length,
        file: '/f',
      };
      return async () => Promise.resolve(ok(value));
    },
    usageOf: () => async () => Promise.resolve(ok(seed.usage ?? { tokens: 100, cost: 1 })),
    continuePaused: () => async () => Promise.resolve(ok(sampleClaimed())),
    readText: () => async () => Promise.resolve(ok(undefined)),
    running,
    mainClone: SAMPLE_MAIN_CLONE,
    worktreesFolder: '.worktrees',
    cooldownMs: 1_800_000,
    stopped: () => seed.stoppedFlag ?? false,
    commands: {
      redScope: ['node', 'red-scope.ts'],
      cleanRoom: ['node', 'clean-room', '{mainClone}'],
      cacheFolder: '.nx/cache',
    },
    selfCheckCommand: ['node', 'worker-report.ts'],
    processFolder: 'ai-sdlc',
    token: () => async () => Promise.resolve(ok('tok')),
  };
  return { ...b, deps, exec, core, log, followUps, beatLog, running, state };
}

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
  for (const [name, text] of Object.entries(bodies))
    await run(bench.files.runs.write(SAMPLE_RUN_DIR, name, text));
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
