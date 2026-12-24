import { DEFAULT_CLOCK } from '@better-effect/kernel';
import type { AuthorTrust } from '@better-effect/tools-pick';
import type { Command, GhBudgetConfig } from '@better-effect/zf-model';
import type { Exec, TrackerMethods, TrackerPort } from '@better-effect/zf-ports';
import { githubClaimRefs } from './github-claim-refs.ts';
import type { RemoteRefs } from './github-claim-refs.ts';
import { githubIssues } from './github-issues.ts';
import { githubMergeQueue } from './github-merge-queue.ts';
import { githubPullRequests } from './github-pull-requests.ts';
import { purposed } from './gh-tools.ts';
import type { GhRun } from './gh-tools.ts';
import { ghPace } from './gh-pace.ts';
import { runnerOf } from './tracker-run.ts';
import { graphEdit, heldReader } from './held-items.ts';
import type { HeldReader } from './held-items.ts';
import { etagStore } from './etag-file.ts';
import type { EtagMemory } from './etag-memory.ts';

export const TRACKER_LIMIT_MS = 60_000;

export interface TrackerInput {
  readonly repository: string;
  readonly command: Command;
  readonly remoteRefs: RemoteRefs;
  readonly bodyFolder: string;
  readonly exec: Exec;
  readonly trustedLogins: readonly string[];
  readonly timeout?: number;
  readonly budget?: Pick<GhBudgetConfig, 'cacheEntries' | 'reservePercent'> &
    Partial<Pick<GhBudgetConfig, 'etagSaveMs'>>;
  readonly etagFile?: string;
  readonly now?: () => number;
}

function trustOf(input: TrackerInput): AuthorTrust {
  return { trustedLogins: input.trustedLogins };
}

function methodsOf(input: TrackerInput, run: GhRun, held: HeldReader): TrackerMethods {
  const context = { run, repository: input.repository, trust: trustOf(input) };
  const pulls = { ...context, run: purposed(run, 'snapshot', 'finish') };
  const issues = githubIssues(context);
  return {
    ...issues,
    sweepLog: githubIssues({ ...context, run: purposed(run, 'sweep-log') }).sweepLog,
    editComment: graphEdit(purposed(run, 'beat'), held, issues.editComment),
    ...githubClaimRefs({
      ...context,
      run: purposed(run, 'claim-walk'),
      remoteRefs: input.remoteRefs,
    }),
    ...githubPullRequests(pulls),
    ...githubMergeQueue(pulls),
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
  if (budget === undefined) {
    const plain = runnerOf(common);
    const held = heldReader(purposed(plain, 'beat'), input.repository, trustOf(input));
    return { ...methodsOf(input, plain, held), heldItems: held.heldItems };
  }
  const pace = ghPace(budget.reservePercent);
  const now = input.now ?? (() => DEFAULT_CLOCK.now());
  const store = storeOf(input, budget, now);
  const conditional = { entries: budget.cacheEntries, ...store };
  const run = runnerOf({ ...common, conditional, pace });
  const held = heldReader(purposed(run, 'beat'), input.repository, trustOf(input));
  return {
    ...methodsOf(input, run, held),
    may: methodsOf(input, (args, options) => run(args, { ...options, priority: 'may' }), held),
    budget: () => pace.budget(now()),
    heldItems: held.heldItems,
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
