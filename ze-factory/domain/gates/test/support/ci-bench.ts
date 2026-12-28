import { err, ok, op } from '@better-effect/kernel';
import type { Clock, Op } from '@better-effect/kernel';
import { DEFAULT_GATE_EXECUTOR, TrackerError } from '@better-effect/zf-model';
import type { GateExecutorConfig } from '@better-effect/zf-model';
import type {
  CiJob,
  CiRun,
  CiRunsPort,
  CiStep,
  GateAsk,
  GateExecutor,
} from '@better-effect/zf-ports';
import { FAKE_SHA, SAMPLE_REPOSITORY, fakeGit, fakeLog } from '@better-effect/zf-testkit';
import type { FakeGit, GitSeed } from '@better-effect/zf-testkit';
import { ciExecutor } from '../../src/ci-executor.ts';
import { gateBranchOf } from '../../src/ci-trust.ts';
import { LINT_TYPES_AFFECTED_COMMAND } from '../../src/gate-parse.ts';
import { WORKTREE } from './gate-bench.ts';

export const CI_CONFIG: GateExecutorConfig = Object.freeze({
  ...DEFAULT_GATE_EXECUTOR,
  kind: 'ci',
});
export const ISSUE = 3570;
export const BRANCH = gateBranchOf({ stage: 'green', issue: ISSUE });
const CI_ROOT = '/home/runner/work/effect/effect';
export const LINT_RED_SECTION = [
  'runner-gate: lint-types',
  `runner-gate-root: ${CI_ROOT}`,
  '> nx run core:lint',
  '',
  `${CI_ROOT}/packages/core/src/a.ts`,
  '  3:7  error  Unexpected any  no-explicit-any',
  '',
  'Failed tasks:',
  '',
  '- core:lint',
].join('\n');
export const LINT_RED_LOG = LINT_RED_SECTION.split('\n')
  .slice(2)
  .join('\n')
  .replaceAll(CI_ROOT, WORKTREE);

export function runRow(patch: Partial<CiRun> = {}): CiRun {
  return {
    id: 41,
    path: CI_CONFIG.workflow,
    event: 'push',
    headSha: FAKE_SHA,
    headBranch: BRANCH,
    headRepository: SAMPLE_REPOSITORY,
    ...patch,
  };
}

export function stepRow(name: string, conclusion = 'success'): CiStep {
  return { name, done: conclusion !== '', conclusion };
}

export function jobRow(steps: readonly CiStep[], patch: Partial<CiJob> = {}): CiJob {
  return { id: 7, headSha: FAKE_SHA, started: true, done: true, steps, ...patch };
}

export function trackerFault(patch: Partial<TrackerError> = {}): TrackerError {
  const { refused } = patch;
  return new TrackerError({
    message: 'gh: HTTP 502',
    class: patch.class ?? 'outage',
    status: undefined,
    write: false,
    ...(refused === undefined ? {} : { refused }),
  });
}

type Reply<A> = A | TrackerError;

export interface CiSeed {
  readonly runs?: readonly Reply<readonly CiRun[]>[];
  readonly jobs?: readonly Reply<readonly CiJob[]>[];
  readonly log?: Reply<string>;
  readonly git?: GitSeed;
  readonly config?: Partial<GateExecutorConfig>;
  readonly holdsWorkflow?: boolean;
  readonly workflowText?: string;
  readonly tweak?: (git: FakeGit) => void;
  readonly cancel?: 'fails' | 'absent';
}

function replied<A>(replies: readonly Reply<A>[], at: number, none: A): Op<A, TrackerError> {
  const reply = replies[Math.min(at, replies.length - 1)] ?? none;
  return op<{ errors: TrackerError }>('fake-ci-reply')(async (ctx) =>
    Promise.resolve(reply instanceof TrackerError ? ctx.fail(reply) : reply),
  );
}

export function movingClock(): Clock & { readonly slept: number[] } {
  let time = 1_800_000_000_000;
  const slept: number[] = [];
  return {
    slept,
    now: () => time,
    sleep: async (ms) => {
      slept.push(ms);
      time += ms;
      return Promise.resolve();
    },
  };
}

export interface CiBench {
  readonly executor: GateExecutor;
  readonly calls: readonly string[];
  readonly git: FakeGit;
  readonly deleted: readonly string[];
  readonly cancelled: readonly number[];
  readonly log: ReturnType<typeof fakeLog>;
  readonly clock: ReturnType<typeof movingClock>;
}

export function ciBench(seed: CiSeed = {}): CiBench {
  const calls: string[] = [];
  const count = { runs: 0, jobs: 0 };
  const ci: CiRunsPort = {
    runsOf: (sha) => {
      calls.push(`runs ${sha}`);
      count.runs += 1;
      return replied(seed.runs ?? [], count.runs - 1, []);
    },
    jobsOf: (runID) => {
      calls.push(`jobs ${String(runID)}`);
      count.jobs += 1;
      return replied(seed.jobs ?? [], count.jobs - 1, []);
    },
    jobLog: (jobID) => {
      calls.push(`log ${String(jobID)}`);
      return replied([seed.log ?? ''], 0, '');
    },
  };
  const config = { ...CI_CONFIG, ...seed.config };
  const git = fakeGit({
    ...seed.git,
    files:
      seed.holdsWorkflow === false
        ? {}
        : { [`${FAKE_SHA}:${config.workflow}`]: seed.workflowText ?? 'name: x' },
  });
  seed.tweak?.(git);
  const deleted: string[] = [];
  const cancelled: number[] = [];
  const log = fakeLog();
  const cancelRun: CiRunsPort['cancelRun'] = (runID) => async () => {
    cancelled.push(runID);
    return Promise.resolve(seed.cancel === 'fails' ? err(trackerFault()) : ok(undefined));
  };
  const executor = ciExecutor({
    ci,
    git,
    deleteRef: (ref) => async () => {
      deleted.push(ref);
      return Promise.resolve(ok('deleted' as const));
    },
    cancelRun: seed.cancel === 'absent' ? undefined : cancelRun,
    log,
    repository: SAMPLE_REPOSITORY,
    config,
  });
  return { executor, calls, git, deleted, cancelled, log, clock: movingClock() };
}

export function askOf(patch: Partial<GateAsk> = {}): GateAsk {
  return {
    stage: 'green',
    issue: ISSUE,
    gate: 'lint-types',
    step: 'lint-types',
    command: LINT_TYPES_AFFECTED_COMMAND,
    worktree: WORKTREE,
    stopped: () => false,
    ...patch,
  };
}
