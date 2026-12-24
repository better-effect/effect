import { DEFAULT_CLOCK } from '@better-effect/kernel';
import type { AuthorTrust } from '@better-effect/tools-pick';
import type { Command, GhBudgetConfig } from '@better-effect/zf-model';
import type { Exec, TrackerMethods, TrackerPort } from '@better-effect/zf-ports';
import { githubClaimRefs } from './github-claim-refs.ts';
import type { RemoteRefs } from './github-claim-refs.ts';
import { githubIssues } from './github-issues.ts';
import { githubMergeQueue } from './github-merge-queue.ts';
import { githubPullRequests } from './github-pull-requests.ts';
import type { GhRun } from './gh-tools.ts';
import { ghPace } from './gh-pace.ts';
import { runnerOf } from './tracker-run.ts';

export const TRACKER_LIMIT_MS = 60_000;

export interface TrackerInput {
  readonly repository: string;
  readonly command: Command;
  readonly remoteRefs: RemoteRefs;
  readonly bodyFolder: string;
  readonly exec: Exec;
  readonly trustedLogins: readonly string[];
  readonly timeout?: number;
  readonly budget?: Pick<GhBudgetConfig, 'cacheEntries' | 'reservePercent'>;
  readonly now?: () => number;
}

function methodsOf(input: TrackerInput, run: GhRun): TrackerMethods {
  const trust: AuthorTrust = { trustedLogins: input.trustedLogins };
  const context = { run, repository: input.repository, trust };
  return {
    ...githubIssues(context),
    ...githubClaimRefs({ ...context, remoteRefs: input.remoteRefs }),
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
  if (budget === undefined) return methodsOf(input, runnerOf(common));
  const pace = ghPace(budget.reservePercent);
  const run = runnerOf({ ...common, conditional: { entries: budget.cacheEntries }, pace });
  const now = input.now ?? (() => DEFAULT_CLOCK.now());
  return {
    ...methodsOf(input, run),
    may: methodsOf(input, (args, options) => run(args, { ...options, priority: 'may' })),
    budget: () => pace.budget(now()),
  };
}
