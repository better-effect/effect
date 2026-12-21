import type { Command } from '@better-effect/zf-model';
import type { Exec, TrackerPort } from '@better-effect/zf-ports';
import { githubClaimRefs } from './github-claim-refs.ts';
import { githubIssues } from './github-issues.ts';
import { githubMergeQueue } from './github-merge-queue.ts';
import { githubPullRequests } from './github-pull-requests.ts';
import { runnerOf } from './tracker-run.ts';

export const TRACKER_LIMIT_MS = 60_000;

export interface TrackerInput {
  readonly repository: string;
  readonly command: Command;
  readonly git: Command;
  readonly mainClone: string;
  readonly bodyFolder: string;
  readonly exec: Exec;
  readonly timeout?: number;
}

export function trackerPort(input: TrackerInput): TrackerPort {
  const { repository } = input;
  const timeout = input.timeout ?? TRACKER_LIMIT_MS;
  const common = { bodyFolder: input.bodyFolder, exec: input.exec, timeout };
  const run = runnerOf({ command: input.command, ...common });
  const git = runnerOf({ command: input.git, ...common });
  const context = { run, repository };
  return {
    ...githubIssues(context),
    ...githubClaimRefs({ ...context, git, mainClone: input.mainClone }),
    ...githubPullRequests(context),
    ...githubMergeQueue(context),
  };
}
