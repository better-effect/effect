import { all, map, recover } from '@better-effect/core';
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
import type { CodeLookup, Marker, MarkerText } from '@better-effect/zf-process-rules';
import { logTail } from './input-cut.ts';
import { failedRuns, inputFilesOf } from './inputs.ts';
import type { DiffRead, InputFile, TransitionRowView } from './inputs.ts';
import { linkedIssuesText } from './linked-issues.ts';
import { linkedBodies } from './linked-bodies.ts';
import type { LinkedBody } from './linked-bodies.ts';
import { nextQuestionText } from './next-question.ts';
import type { QuestionCache } from './next-question.ts';
import { readBranch } from './branch-inputs.ts';
import type { BranchFacts, RemoteHead } from './branch-inputs.ts';
import { groupFacts, removedAtOf } from './queue-group.ts';
import type { GroupFacts } from './queue-group.ts';
import { planChangesText, wantsPlanChanges } from './plan-changes.ts';
import { historyText, threadsText, wantsHistory, wantsThreads } from './thread-inputs.ts';

export const LOG_CONCURRENCY = 4;

export interface CollectInput {
  readonly state: WorkState;
  readonly snapshot: ItemSnapshot;
  readonly queue: QueueState | undefined;
  readonly markers: readonly Marker[];
  readonly markerTexts: readonly MarkerText[];
  readonly rows: readonly TransitionRowView[];
  readonly codes?: CodeLookup | undefined;
  readonly mainClone: string;
  readonly branch: string;
  readonly questionQueue: number;
  readonly questionCache?: QuestionCache;
  readonly questionWaitMs?: number;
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

function readDiff(git: GitPort, input: CollectInput, remote: RemoteHead): Op<DiffRead | undefined> {
  return op('read-diff')(async (ctx) => {
    if (!remote.ok) return { kind: 'unreadable', text: remote.detail };
    if (remote.value === undefined) return undefined;
    const range = `origin/main...origin/${input.branch}`;
    const { patch, names } = await ctx.use(
      all({
        patch: attemptGit(git.diff(input.mainClone, range, false)),
        names: attemptGit(git.diff(input.mainClone, range, true)),
      }),
    );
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
    if (input.state === 'decide') return new Map<number, string>();
    const runs = failedRuns(input.snapshot.pull?.checks ?? []);
    const texts = await ctx.use(
      all(
        runs.map((run) => readLog(tracker, run)),
        { concurrency: LOG_CONCURRENCY },
      ),
    );
    return new Map(runs.map((run, at) => [run, texts[at] ?? ''] as const));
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
    const { failedLogs, group } = await ctx.use(
      all({ failedLogs: checkLogs(tracker, input), group: groupOf(tracker, input) }),
    );
    for (const [run, text] of group?.logs ?? []) {
      if (!failedLogs.has(run)) failedLogs.set(run, text);
    }
    return { failedLogs, group };
  });
}

interface DiffAndBranch {
  readonly diff: DiffRead | undefined;
  readonly branch: BranchFacts | undefined;
}

function diffAndBranch(git: GitPort, input: CollectInput): Op<DiffAndBranch> {
  return op('diff-and-branch')(async (ctx) => {
    if (input.state === 'decide') return { diff: undefined, branch: undefined };
    const remote = await ctx.use(attemptGit(git.remoteHead(input.branch)));
    const diff = await ctx.use(readDiff(git, input, remote));
    const files = diff?.kind === 'diff' ? diff.files : [];
    const branch = await ctx.use(readBranch(git, { ...input, remote }, files));
    return { diff, branch };
  });
}

interface LinkedFacts {
  readonly text: string | undefined;
  readonly bodies: readonly LinkedBody[];
}

function linkedOf(tracker: IssueTrackerPort, input: CollectInput): Op<LinkedFacts> {
  return op('linked-of')(async (ctx) => {
    const text = await ctx.use(linkedIssuesText(tracker, input.markerTexts, input.snapshot));
    const bodies = await ctx.use(linkedBodies(tracker, input.markerTexts, input.snapshot));
    return { text, bodies };
  });
}

export const COLLECT_CONCURRENCY = 6;

export function collectInputs(
  tracker: IssueTrackerPort & PullRequestPort & MergeQueuePort,
  git: GitPort,
  input: CollectInput,
): Op<readonly InputFile[]> {
  return op('collect-inputs')(async (ctx) => {
    const pull = input.snapshot.pull?.number;
    const none = op('collect-none')(async () => Promise.resolve(undefined));
    const read = await ctx.use(
      all(
        {
          logs: readLogs(tracker, input),
          diff: diffAndBranch(git, input),
          linked: linkedOf(tracker, input),
          nextQuestion: nextQuestionText(
            tracker,
            input.questionQueue,
            input.questionCache,
            input.questionWaitMs,
          ),
          threads: wantsThreads(input.state, pull) ? threadsText(tracker, pull) : none,
          history: wantsHistory(input.state)
            ? historyText(tracker, input.snapshot.issue.number)
            : none,
          planChanges: wantsPlanChanges(input.state)
            ? planChangesText(git, input.mainClone, input.snapshot.issue.body)
            : none,
        },
        { concurrency: COLLECT_CONCURRENCY },
      ),
    );
    return inputFilesOf({
      ...input,
      failedLogs: read.logs.failedLogs,
      diff: read.diff.diff,
      branch: read.diff.branch,
      group: read.logs.group,
      linked: read.linked.text,
      linkedBodies: read.linked.bodies,
      nextQuestion: read.nextQuestion,
      threads: read.threads,
      history: read.history,
      planChanges: read.planChanges,
    });
  });
}
