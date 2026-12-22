import { map, recover } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attemptGit } from '@better-effect/zf-model';
import type { ItemSnapshot, QueueState, TrackerError, WorkState } from '@better-effect/zf-model';
import type {
  GitPort,
  IssueTrackerPort,
  MergeQueuePort,
  PullRequestPort,
} from '@better-effect/zf-ports';
import type { Marker, MarkerText } from '@better-effect/zf-process-rules';
import { logTail } from './input-cut.ts';
import { failedRuns, inputFilesOf } from './inputs.ts';
import type { DiffRead, InputFile, TransitionRowView } from './inputs.ts';
import { linkedIssuesText } from './linked-issues.ts';
import { nextQuestionText } from './next-question.ts';
import { readBranch } from './branch-inputs.ts';
import { groupFacts, removedAtOf } from './queue-group.ts';
import type { GroupFacts } from './queue-group.ts';
import { historyText, threadsText, wantsHistory, wantsThreads } from './thread-inputs.ts';

export interface CollectInput {
  readonly state: WorkState;
  readonly snapshot: ItemSnapshot;
  readonly queue: QueueState | undefined;
  readonly markers: readonly Marker[];
  readonly markerTexts: readonly MarkerText[];
  readonly rows: readonly TransitionRowView[];
  readonly mainClone: string;
  readonly branch: string;
  readonly questionQueue: number;
}

function readLog(tracker: PullRequestPort, run: number): Op<string> {
  return recover(
    map(tracker.failedLog(run), (text) => logTail(text)),
    {
      TrackerError: (error: TrackerError): string =>
        `request failed: ${error.class}: ${error.message}\n`,
    },
  );
}

function readDiff(git: GitPort, input: CollectInput): Op<DiffRead | undefined> {
  return op('read-diff')(async (ctx) => {
    const remote = await ctx.use(attemptGit(git.remoteHead(input.branch)));
    if (!remote.ok) return { kind: 'unreadable', text: remote.detail };
    if (remote.value === undefined) return undefined;
    const range = `origin/main...origin/${input.branch}`;
    const patch = await ctx.use(attemptGit(git.diff(input.mainClone, range, false)));
    const names = await ctx.use(attemptGit(git.diff(input.mainClone, range, true)));
    if (!patch.ok) return { kind: 'unreadable', text: patch.detail };
    if (!names.ok) return { kind: 'unreadable', text: names.detail };
    return {
      kind: 'diff',
      patch: patch.value,
      files: names.value.split('\n').filter((l) => l !== ''),
    };
  });
}

interface LogFacts {
  readonly failedLogs: Map<number, string>;
  readonly group: GroupFacts | undefined;
}

function checkLogs(
  tracker: IssueTrackerPort & PullRequestPort,
  input: CollectInput,
): Op<Map<number, string>> {
  return op('check-logs')(async (ctx) => {
    const logs = new Map<number, string>();
    if (input.state === 'decide') return logs;
    for (const run of failedRuns(input.snapshot.pull?.checks ?? [])) {
      logs.set(run, await ctx.use(readLog(tracker, run)));
    }
    return logs;
  });
}

function groupOf(
  tracker: IssueTrackerPort & PullRequestPort & MergeQueuePort,
  input: CollectInput,
): Op<GroupFacts | undefined> {
  return op('group-of')(async (ctx) => {
    const removedAt = input.queue === undefined ? undefined : removedAtOf(input.queue);
    const pullNumber = input.snapshot.pull?.number;
    if (removedAt === undefined || pullNumber === undefined) return undefined;
    return await ctx.use(
      groupFacts(tracker, pullNumber, removedAt, (run) => readLog(tracker, run)),
    );
  });
}

function readLogs(
  tracker: IssueTrackerPort & PullRequestPort & MergeQueuePort,
  input: CollectInput,
): Op<LogFacts> {
  return op('read-logs')(async (ctx) => {
    const failedLogs = await ctx.use(checkLogs(tracker, input));
    const group = await ctx.use(groupOf(tracker, input));
    for (const [run, text] of group?.logs ?? []) {
      if (!failedLogs.has(run)) failedLogs.set(run, text);
    }
    return { failedLogs, group };
  });
}

export function collectInputs(
  tracker: IssueTrackerPort & PullRequestPort & MergeQueuePort,
  git: GitPort,
  input: CollectInput,
): Op<readonly InputFile[]> {
  return op('collect-inputs')(async (ctx) => {
    const { failedLogs, group } = await ctx.use(readLogs(tracker, input));
    const diff = input.state === 'decide' ? undefined : await ctx.use(readDiff(git, input));
    const files = diff?.kind === 'diff' ? diff.files : [];
    const branch =
      input.state === 'decide' ? undefined : await ctx.use(readBranch(git, input, files));
    const linked = await ctx.use(linkedIssuesText(tracker, input.markerTexts, input.snapshot));
    const nextQuestion = await ctx.use(nextQuestionText(tracker, input.questionQueue));
    const pull = input.snapshot.pull?.number;
    const threads = wantsThreads(input.state, pull)
      ? await ctx.use(threadsText(tracker, pull))
      : undefined;
    const history = wantsHistory(input.state)
      ? await ctx.use(historyText(tracker, input.snapshot.issue.number))
      : undefined;
    return inputFilesOf({
      ...input,
      failedLogs,
      diff,
      branch,
      group,
      linked,
      nextQuestion,
      threads,
      history,
    });
  });
}
