import type { AuthorTrust } from '@better-effect/tools-pick';
import type { Command, GhBudgetConfig } from '@better-effect/zf-model';
import type { Exec, TrackerPort } from '@better-effect/zf-ports';
import { githubClaimRefs } from './github-claim-refs.ts';
import type { RemoteRefs } from './github-claim-refs.ts';
import { githubIssues } from './github-issues.ts';
import { githubMergeQueue } from './github-merge-queue.ts';
import { githubPullRequests } from './github-pull-requests.ts';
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
  readonly budget?: GhBudgetConfig;
}

export function trackerPort(input: TrackerInput): TrackerPort {
  const { repository } = input;
  const timeout = input.timeout ?? TRACKER_LIMIT_MS;
  const common = { bodyFolder: input.bodyFolder, exec: input.exec, timeout };
  const conditional =
    input.budget === undefined ? {} : { conditional: { entries: input.budget.cacheEntries } };
  const run = runnerOf({ command: input.command, ...common, ...conditional });
  const trust: AuthorTrust = { trustedLogins: input.trustedLogins };
  const context = { run, repository, trust };
  return {
    ...githubIssues(context),
    ...githubClaimRefs({ ...context, remoteRefs: input.remoteRefs }),
    ...githubPullRequests(context),
    ...githubMergeQueue(context),
  };
}
