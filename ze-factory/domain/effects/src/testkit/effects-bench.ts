import { fakeClock, ok, run } from '@better-effect/kernel';
import type { FakeClock, Op } from '@better-effect/kernel';
import type {
  ResultEffect,
  ResultFile,
  TrackerComment,
  IssueSnapshot,
  PullSnapshot,
  ReviewThread,
  StateError,
  RetryBudget,
  RunRecord,
  WorkState,
  DirectorState,
} from '@better-effect/zf-model';
import type { AttemptLedger } from '@better-effect/zf-ports';
import type {
  EffectDeps,
  EffectEnd,
  EffectInput,
  Eligibility,
  PushPlan,
  ReleaseOutcome,
} from '../effect-types.ts';
import { runEffects } from '../effects.ts';
import { releasePlan } from '../transitions.ts';
import { tableOf } from '@better-effect/zf-process-rules';
import { stateCell } from '@better-effect/zf-state';
import type { StateCell } from '@better-effect/zf-state';
import {
  fakeFiles,
  fakeGit,
  fakeLog,
  fakeTracker,
  SAMPLE_AGENT,
  SAMPLE_ISSUE,
  SAMPLE_MODEL,
  SAMPLE_REPOSITORY,
  SAMPLE_RUN,
  SAMPLE_RUN_DIR,
  SAMPLE_SHA,
  SAMPLE_TIME,
  sampleIssue,
  sampleOrder,
  sampleResult,
  sampleRun,
  sampleSlot,
  sampleState,
} from '@better-effect/zf-testkit';
import type {
  FakeFiles,
  FakeGit,
  FakeLog,
  FilesSeed,
  GitSeed,
  FakeTracker,
} from '@better-effect/zf-testkit';

export const CLAIM_ID = 900;
export const LOGIN = 'octo';
export const BUDGETS: RetryBudget = Object.freeze({
  outage: 3,
  'rate-limited': 3,
  'ambiguous-write': 3,
  stale: 1,
  'credentials-lost': 1,
  'permission-denied': 1,
  'invalid-transition': 1,
  unrecognized: 2,
});

export interface BenchSeed {
  readonly state?: WorkState;
  readonly effects?: readonly ResultEffect[];
  readonly bodies?: Readonly<Record<string, string>>;
  readonly labels?: readonly string[];
  readonly comments?: readonly TrackerComment[];
  readonly pulls?: readonly PullSnapshot[];
  readonly pullLabels?: Readonly<Record<number, readonly string[]>>;
  readonly git?: GitSeed;
  readonly run?: Partial<RunRecord>;
  readonly result?: Partial<ResultFile>;
  readonly eligibility?: Eligibility;
  readonly release?: ReleaseOutcome;
  readonly caps?: Partial<DirectorState['caps']>;
  readonly counters?: Partial<DirectorState['counters']>;
  readonly issue?: Partial<IssueSnapshot>;
  readonly noClaim?: boolean;
  readonly noReleaseReason?: boolean;
  readonly refs?: readonly string[];
  readonly noWorktree?: boolean;
  readonly threads?: Readonly<Record<number, number>>;
  readonly reviewThreads?: Readonly<Record<number, readonly ReviewThread[]>>;
  readonly decisions?: Readonly<Record<number, string>>;
  readonly push?: PushPlan | 'none';
  readonly special?: Readonly<Record<string, 'link' | 'fifo'>>;
  readonly otherIssues?: readonly IssueSnapshot[];
  readonly authors?: Readonly<Record<number, string>>;
}

function filesSeedOf(state: DirectorState, seed: BenchSeed): FilesSeed {
  return seed.special === undefined ? { state } : { state, special: seed.special };
}

function issuesOf(seed: BenchSeed, state: WorkState): readonly IssueSnapshot[] {
  return [
    sampleIssue({ labels: seed.labels ?? [`stage:${state}`], ...seed.issue }),
    ...(seed.otherIssues ?? []),
  ];
}

function pushPlanOf(seed: BenchSeed): { readonly push?: PushPlan } {
  if (seed.push === 'none') return {};
  return { push: seed.push ?? { kind: 'gated', sha: seed.git?.head ?? SAMPLE_SHA } };
}

export function claimComment(id = CLAIM_ID, owner = SAMPLE_RUN, stage = 'plan'): TrackerComment {
  return {
    id,
    url: `https://github.com/${SAMPLE_REPOSITORY}/issues/${String(SAMPLE_ISSUE)}#issuecomment-${String(id)}`,
    author: LOGIN,
    createdAt: '2026-12-18T09:59:00Z',
    updatedAt: '2026-12-18T09:59:00Z',
    body: `CLAIM stage=${stage} worker=${SAMPLE_AGENT} model=${SAMPLE_MODEL} lease-until=2026-12-18T10:30:00Z step=x head=none run=${owner}`,
    trusted: true,
  };
}

export function memoryAttempts(): AttemptLedger & {
  readonly counts: () => Readonly<Record<string, number>>;
} {
  const counts = new Map<string, number>();
  const key = (issue: number, action: string): string => `${String(issue)}.${action}`;
  const done =
    <A>(value: A): Op<A, StateError> =>
    async () =>
      Promise.resolve(ok(value));
  return {
    counts: () => Object.fromEntries(counts),
    count: (issue, action) => {
      const next = (counts.get(key(issue, action)) ?? 0) + 1;
      counts.set(key(issue, action), next);
      return done(next);
    },
    read: (issue, action) => done(counts.get(key(issue, action)) ?? 0),
    clear: (issue, action) => {
      counts.delete(key(issue, action));
      return done(undefined);
    },
    clearItem: (issue) => {
      for (const name of counts.keys()) {
        if (name.startsWith(`${String(issue)}.`)) counts.delete(name);
      }
      return done(undefined);
    },
  };
}

function withoutReason(made: ResultFile, strip: boolean): ResultFile {
  return strip
    ? {
        version: 1,
        runId: made.runId,
        outcome: made.outcome,
        step: made.step,
        summary: made.summary,
        effects: made.effects,
        trace: made.trace,
        ...(made.requests === undefined ? {} : { requests: made.requests }),
      }
    : made;
}

export interface Bench {
  readonly deps: EffectDeps;
  readonly input: EffectInput;
  readonly tracker: FakeTracker;
  readonly git: FakeGit;
  readonly files: FakeFiles;
  readonly cell: StateCell;
  readonly attempts: ReturnType<typeof memoryAttempts>;
  readonly releases: string[];
  readonly beats: number[];
  readonly eligibilityCalls: number[];
  readonly clock: FakeClock;
  readonly log: FakeLog;
  readonly runDir: string;
}

export function seedBench(seed: BenchSeed = {}): Bench {
  const state = seed.state ?? 'plan';
  const clock = fakeClock({ now: SAMPLE_TIME, sleep: 'virtual' });
  const worktree = `/work/wt`;
  const effects = seed.effects ?? [];
  const base = sampleState({
    caps: {
      only: null,
      maxItems: null,
      maxItemsPerSlot: null,
      maxMinutes: null,
      maxPrs: null,
      ...seed.caps,
    },
    counters: { runs: 0, prsOpened: 0, failedAt: [], ...seed.counters },
  });
  const runRecord = sampleRun({
    state,
    claimCommentId: CLAIM_ID,
    head: '',
    worktree: {
      path: worktree,
      name: 'wt',
      branch: `issue-${String(SAMPLE_ISSUE)}`,
      detached: false,
      scratch: false,
      madeByThisRun: true,
    },
    ...seed.run,
  });
  const initial = {
    ...base,
    slots: [sampleSlot({ phase: 'finishing', run: runRecord })],
  };
  const files = fakeFiles(filesSeedOf(initial, seed));
  const cell = stateCell(files.state, initial);
  const tracker = fakeTracker(
    {
      repository: SAMPLE_REPOSITORY,
      login: LOGIN,
      issues: issuesOf(seed, state),
      authors: seed.authors,
      pulls: seed.pulls ?? [],
      pullLabels: seed.pullLabels,
      refs: seed.refs ?? [runRecord.claimRef],
      threads: seed.threads,
      reviewThreads: seed.reviewThreads,
      decisions: seed.decisions,
      comments: {
        [SAMPLE_ISSUE]: [
          ...(seed.noClaim === true ? [] : [claimComment(CLAIM_ID, SAMPLE_RUN, state)]),
          ...(seed.comments ?? []),
        ],
      },
    },
    clock,
  );
  const git = fakeGit({
    commits: 1,
    remote: { [`issue-${String(SAMPLE_ISSUE)}`]: SAMPLE_SHA, main: SAMPLE_SHA },
    head: SAMPLE_SHA,
    ...seed.git,
  });
  const log = fakeLog();
  const attempts = memoryAttempts();
  const releases: string[] = [];
  const beats: number[] = [];
  const eligibilityCalls: number[] = [];
  const deps: EffectDeps = {
    tracker,
    git,
    files: files.runs,
    attempts,
    clock,
    log,
    state: cell,
    budgets: BUDGETS,
    table: tableOf(),
    repository: SAMPLE_REPOSITORY,
    env: { PATH: '/bin' },
    login: LOGIN,
    breakerMs: 1_800_000,
    wait: () => 0,
    eligibility: () => {
      eligibilityCalls.push(1);
      return seed.eligibility ?? { answer: 'yes', independence: null };
    },
    release: (reason) => {
      releases.push(reason);
      return async () => Promise.resolve(ok(seed.release ?? 'released'));
    },
    beatNow: () => {
      beats.push(1);
      return async () => Promise.resolve(ok(undefined));
    },
  };
  const made = sampleResult({
    outcome: 'handed-off',
    releaseReason: 'handoff',
    effects,
    ...seed.result,
  });
  const result = withoutReason(made, seed.noReleaseReason === true);
  const order = sampleOrder({
    state,
    worktree:
      seed.noWorktree === true
        ? null
        : {
            path: worktree,
            branch: `issue-${String(SAMPLE_ISSUE)}`,
            detached: false,
            baseSha: SAMPLE_SHA,
          },
  });
  const input: EffectInput = {
    slot: sampleSlot().slot,
    run: runRecord,
    order,
    result,
    plan: releasePlan(result.effects, tableOf(), result),
    ...pushPlanOf(seed),
  };
  return {
    deps,
    input,
    tracker,
    git,
    files,
    cell,
    attempts,
    releases,
    beats,
    eligibilityCalls,
    clock,
    log,
    runDir: SAMPLE_RUN_DIR,
  };
}

export async function writeBodies(
  bench: Bench,
  bodies: Readonly<Record<string, string>>,
): Promise<void> {
  for (const [name, text] of Object.entries(bodies)) {
    await run(bench.files.runs.write(bench.runDir, name, text));
  }
}

export async function runBench(
  bench: Bench,
  bodies: Readonly<Record<string, string>> = {},
): Promise<EffectEnd> {
  await writeBodies(bench, bodies);
  const outcome = await run(runEffects(bench.deps, bench.input));
  if (outcome.kind !== 'ok')
    return {
      kind: 'failed',
      index: -1,
      cause: `runEffects ${outcome.kind}`,
      retry: undefined,
      stop: undefined,
    };
  return outcome.value;
}

export function runOf(bench: Bench): RunRecord | undefined {
  return bench.cell.get().slots[0]?.run ?? undefined;
}
