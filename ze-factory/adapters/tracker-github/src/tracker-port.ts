import { DEFAULT_CLOCK } from '@better-effect/kernel';
import type { AuthorTrust } from '@better-effect/tools-pick';
import { DEFAULT_GH_BUDGET } from '@better-effect/zf-model';
import type { Command, GhBudgetConfig } from '@better-effect/zf-model';
import type {
  CallPriority,
  CiRunsPort,
  Exec,
  PauseEnds,
  TrackerMethods,
  TrackerPort,
} from '@better-effect/zf-ports';
import { githubCiRuns } from './github-ci-runs.ts';
import { githubClaimRefs } from './github-claim-refs.ts';
import type { ClaimRefsContext, RemoteRefs } from './github-claim-refs.ts';
import { claimRefWriter } from './claim-refs-by-git.ts';
import type { ClaimRefWrites } from './claim-refs-by-git.ts';
import { githubIssues } from './github-issues.ts';
import { githubMergeQueue } from './github-merge-queue.ts';
import { githubPullRequests } from './github-pull-requests.ts';
import type { GhRun } from './gh-tools.ts';
import { ghPace } from './gh-pace.ts';
import { writeLane } from './write-lane.ts';
import { newPause } from './rate-pause.ts';
import { roomOf, runnerOf } from './tracker-run.ts';
import { graphEdit, heldReader } from './held-items.ts';
import type { HeldReader } from './held-items.ts';
import { etagStore } from './etag-file.ts';
import type { EtagMemory } from './etag-memory.ts';

export const TRACKER_LIMIT_MS = 60_000;

export interface TrackerInput {
  readonly repository: string;
  readonly command: Command;
  readonly remoteRefs: RemoteRefs;
  readonly claimRefs?: ClaimRefWrites;
  readonly bodyFolder: string;
  readonly exec: Exec;
  readonly trustedLogins: readonly string[];
  readonly timeout?: number;
  readonly budget?: Pick<GhBudgetConfig, 'cacheEntries' | 'reservePercent'> &
    Partial<Pick<GhBudgetConfig, 'etagSaveMs' | 'writeGapMs' | 'createsPerHour'>>;
  readonly etagFile?: string;
  readonly now?: () => number;
}

function trustOf(input: TrackerInput): AuthorTrust {
  return { trustedLogins: input.trustedLogins };
}

function ciRunsOf(input: TrackerInput, run: GhRun): CiRunsPort {
  const low: GhRun = (args, options) => run(args, { ...options, priority: 'may' });
  return githubCiRuns({ run: low, repository: input.repository, trust: trustOf(input) });
}

type RefTools = Pick<ClaimRefsContext, 'writer' | 'room'>;

function methodsOf(
  input: TrackerInput,
  run: GhRun,
  held: HeldReader,
  refs: RefTools,
): TrackerMethods {
  const context = { run, repository: input.repository, trust: trustOf(input) };
  const issues = githubIssues(context);
  return {
    ...issues,
    editComment: graphEdit(run, held, issues.editComment),
    ...githubClaimRefs({ ...context, ...refs, remoteRefs: input.remoteRefs }),
    ...githubPullRequests(context),
    ...githubMergeQueue(context),
  };
}

export function trackerPort(input: TrackerInput): TrackerPort {
  const timeout = input.timeout ?? TRACKER_LIMIT_MS;
  const common = {
    command: input.command,
    bodyFolder: input.bodyFolder,
    exec: input.exec,
    timeout,
  };
  const { budget } = input;
  const pause = newPause();
  const writer = claimRefWriter(input.claimRefs);
  const pausing = {
    pausedUntil: pause.until,
    pauseUntil: (ends: PauseEnds): void => {
      for (const [bucket, until] of Object.entries(ends)) pause.extend(until, bucket);
    },
  };
  if (budget === undefined) {
    const plain = runnerOf({ ...common, pause });
    const held = heldReader(plain, input.repository, trustOf(input));
    const ciRuns = ciRunsOf(input, plain);
    return {
      ...methodsOf(input, plain, held, { writer, room: roomOf({ ...common, pause }) }),
      heldItems: held.heldItems,
      ciRuns,
      ...pausing,
    };
  }
  const pace = ghPace(budget.reservePercent);
  const now = input.now ?? (() => DEFAULT_CLOCK.now());
  const store = storeOf(input, budget, now);
  const conditional = { entries: budget.cacheEntries, ...store };
  const lane = writeLane({
    gapMs: budget.writeGapMs ?? DEFAULT_GH_BUDGET.writeGapMs,
    createsPerHour: budget.createsPerHour ?? DEFAULT_GH_BUDGET.createsPerHour,
  });
  const run = runnerOf({ ...common, conditional, pace, pause, lane });
  const refs: RefTools = { writer, room: roomOf({ ...common, pace, pause, lane }) };
  const held = heldReader(run, input.repository, trustOf(input));
  const viewOf = (priority: CallPriority): TrackerMethods =>
    methodsOf(input, (args, options) => run(args, { ...options, priority }), held, refs);
  return {
    ...methodsOf(input, run, held, refs),
    may: viewOf('may'),
    first: viewOf('first'),
    budget: () => pace.budget(now()),
    ciRuns: ciRunsOf(input, run),
    laneReport: () => lane.report(now()),
    heldItems: held.heldItems,
    ...pausing,
    ...(store === undefined ? {} : { flush: () => void store.flush() }),
  };
}

function storeOf(
  input: TrackerInput,
  budget: NonNullable<TrackerInput['budget']>,
  now: () => number,
): { readonly memory: EtagMemory; readonly flush: () => boolean } | undefined {
  const every = budget.etagSaveMs ?? 0;
  if (input.etagFile === undefined || every <= 0 || budget.cacheEntries < 1) return undefined;
  return etagStore({ file: input.etagFile, entries: budget.cacheEntries, saveEveryMs: every, now });
}
