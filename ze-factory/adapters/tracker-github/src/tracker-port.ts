import { DEFAULT_CLOCK } from '@better-effect/kernel';
import type { AuthorTrust } from '@better-effect/tools-pick';
import { DEFAULT_GH_BUDGET } from '@better-effect/zf-model';
import type { Command, GhBudgetConfig } from '@better-effect/zf-model';
import type {
  CallPriority,
  CiRunsPort,
  Exec,
  GhRead,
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
import { batchedItems } from './held-batch.ts';
import { batchedEdits } from './edit-batch.ts';
import { etagStore } from './etag-file.ts';
import type { EtagMemory } from './etag-memory.ts';

export const TRACKER_LIMIT_MS = 60_000;
const EDIT_GAPS = 2;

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
    Partial<
      Pick<
        GhBudgetConfig,
        'etagSaveMs' | 'writeGapMs' | 'createsPerHour' | 'claimPercent' | 'firstPercent' | 'batchMs'
      >
    >;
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

function editOf(input: TrackerInput, run: GhRun, held: HeldReader): TrackerMethods['editComment'] {
  const context = { run, repository: input.repository, trust: trustOf(input) };
  const rest = githubIssues(context).editComment;
  const gapMs = batchMsOf(input) * EDIT_GAPS;
  return gapMs > 0
    ? batchedEdits({ run, nodeOf: held.nodeOf, rest, gapMs })
    : graphEdit(run, held, rest);
}

function batchMsOf(input: TrackerInput): number {
  return input.budget === undefined ? 0 : (input.budget.batchMs ?? DEFAULT_GH_BUDGET.batchMs);
}

type RefTools = Pick<ClaimRefsContext, 'writer' | 'room'>;

function methodsOf(
  input: TrackerInput,
  run: GhRun,
  editComment: TrackerMethods['editComment'],
  refs: RefTools,
): TrackerMethods {
  const context = { run, repository: input.repository, trust: trustOf(input) };
  return {
    ...githubIssues(context),
    editComment,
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
    const edit = editOf(input, plain, held);
    return {
      ...methodsOf(input, plain, edit, { writer, room: roomOf({ ...common, pause }) }),
      heldItems: held.heldItems,
      ciRuns,
      ...pausing,
    };
  }
  const pace = ghPace(budget.reservePercent, {
    claimPercent: budget.claimPercent ?? DEFAULT_GH_BUDGET.claimPercent,
    firstPercent: budget.firstPercent ?? DEFAULT_GH_BUDGET.firstPercent,
  });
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
  const edit = editOf(input, run, held);
  const viewOf = (priority: CallPriority): TrackerMethods =>
    methodsOf(input, (args, options) => run(args, { ...options, priority }), edit, refs);
  return {
    ...methodsOf(input, run, edit, refs),
    may: viewOf('may'),
    first: viewOf('first'),
    budget: () => pace.budget(now()),
    ciRuns: ciRunsOf(input, run),
    laneReport: () => lane.report(now()),
    ...(batchMsOf(input) > 0 ? { ghRead: ghReadOf(run) } : {}),
    heldItems: batchedItems(held.heldItems, batchMsOf(input)),
    ...pausing,
    ...(store === undefined ? {} : { flush: () => void store.flush() }),
  };
}

function ghReadOf(run: GhRun): GhRead {
  return (args, options) => run(args, { write: false, ...options });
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
