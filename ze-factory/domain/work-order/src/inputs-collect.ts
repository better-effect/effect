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
import { listsNoRedFiles } from '@better-effect/zf-process-rules';
import type { CodeLookup, Marker, MarkerText } from '@better-effect/zf-process-rules';
import { logTail } from './input-cut.ts';
import { failedRuns, inputFilesOf } from './inputs.ts';
import type { DiffRead, InputFile, TransitionRowView } from './inputs.ts';
import { linkedIssuesText, linkedRefsOf } from './linked-issues.ts';
import { linkedBodies } from './linked-bodies.ts';
import { nextQuestionText } from './next-question.ts';
import type { QuestionCache } from './next-question.ts';
import { readBranch } from './branch-inputs.ts';
import type { RemoteHead } from './branch-inputs.ts';
import { groupFacts, removedAtOf } from './queue-group.ts';
import type { GroupFacts } from './queue-group.ts';
import { fromKit } from './order-kit.ts';
import type { DiffAndBranch, KitAsk, LinkedFacts, LogFacts, OrderKit } from './order-kit.ts';
import { planChangesText, wantsPlanChanges } from './plan-changes.ts';
import { historyText, threadsText, wantsHistory, wantsThreads } from './thread-inputs.ts';

export const LOG_CONCURRENCY = 4;
const LOG_FAILED = 'request failed: ';
const MAIN = 'origin/main';
const LINKED_FAILED: Readonly<RegExp> = Object.freeze(/"(?:error|lastMarkerError)": "/u);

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
  readonly kit?: OrderKit | undefined;
}

function readLog(tracker: PullRequestPort, run: number): Op<string> {
  return recover(
    map(tracker.failedLog(run), (text) => logTail(text)),
    {
      TrackerError: (error: TrackerError): string =>
        `${LOG_FAILED}${error.class}: ${error.message}\n`,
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

function linkedOf(tracker: IssueTrackerPort, input: CollectInput): Op<LinkedFacts> {
  return op('linked-of')(async (ctx) => {
    const text = await ctx.use(linkedIssuesText(tracker, input.markerTexts, input.snapshot));
    const bodies = await ctx.use(linkedBodies(tracker, input.markerTexts, input.snapshot));
    return { text, bodies };
  });
}

export const COLLECT_CONCURRENCY = 6;

type Tracker = IssueTrackerPort & PullRequestPort & MergeQueuePort;

function logsAsk(tracker: Tracker, input: CollectInput): KitAsk<'logs'> {
  return {
    part: 'logs',
    print: JSON.stringify([
      input.state,
      failedRuns(input.snapshot.pull?.checks ?? []),
      input.queue ?? null,
    ]),
    good: ({ failedLogs }) =>
      [...failedLogs.values()].every((text) => !text.startsWith(LOG_FAILED)),
    make: readLogs(tracker, input),
  };
}

function diffAsk(
  git: GitPort,
  input: CollectInput,
  at: { readonly main: string | undefined; readonly fetched: string | undefined },
): KitAsk<'diff'> {
  const head = input.snapshot.pull?.headSha;
  const print = JSON.stringify([input.state, input.branch, head ?? null, at.main ?? null]);
  return {
    part: 'diff',
    print: at.main === undefined ? undefined : print,
    good: ({ diff, branch }) =>
      diff?.kind !== 'unreadable' &&
      branch?.error === undefined &&
      branch?.head === head &&
      (head === undefined || at.fetched === head),
    make: diffAndBranch(git, input),
  };
}

function linkedAsk(tracker: Tracker, input: CollectInput): KitAsk<'linked'> {
  const refs = linkedRefsOf(input.snapshot, input.markerTexts);
  return {
    part: 'linked',
    print: JSON.stringify(refs),
    good: ({ text, bodies }) =>
      bodies.every((body) => body.read) && !LINKED_FAILED.test(text ?? ''),
    make: linkedOf(tracker, input),
  };
}

function historyAsk(tracker: Tracker, input: CollectInput): KitAsk<'history'> {
  const { number, title, body } = input.snapshot.issue;
  return {
    part: 'history',
    print: JSON.stringify([number, title, body]),
    good: (text) => !text.includes('"edits": null'),
    make: historyText(tracker, number),
  };
}

function planChangesAsk(
  git: GitPort,
  input: CollectInput,
  main: string | undefined,
): KitAsk<'planChanges'> {
  const { body } = input.snapshot.issue;
  return {
    part: 'planChanges',
    print: main === undefined ? undefined : JSON.stringify([main, body]),
    good: (text) => !text.startsWith('not compared: git diff'),
    make: planChangesText(git, input.mainClone, body),
  };
}

interface Refs {
  readonly main: string | undefined;
  readonly fetched: string | undefined;
}

function refsOf(git: GitPort, input: CollectInput): Op<Refs> {
  return op('collect-refs')(async (ctx) => {
    if (input.kit === undefined) return { main: undefined, fetched: undefined };
    const { main, fetched } = await ctx.use(
      all({
        main: attemptGit(git.revParse(MAIN, input.mainClone)),
        fetched: attemptGit(git.revParse(`origin/${input.branch}`, input.mainClone)),
      }),
    );
    return {
      main: main.ok ? main.value : undefined,
      fetched: fetched.ok ? fetched.value : undefined,
    };
  });
}

function none(): Op<undefined> {
  return op('collect-none')(async () => Promise.resolve(undefined));
}

function planHasNoRed({ snapshot, markers }: CollectInput): boolean {
  const ready = markers.findLast((marker) => marker.key === 'plan-ready');
  return listsNoRedFiles(snapshot.issue.body, ready?.body);
}

function partsOf(tracker: Tracker, git: GitPort, input: CollectInput, refs: Refs) {
  const { kit, state } = input;
  return {
    logs: fromKit(kit, logsAsk(tracker, input)),
    diff: fromKit(kit, diffAsk(git, input, refs)),
    linked: fromKit(kit, linkedAsk(tracker, input)),
    history: wantsHistory(state) ? fromKit(kit, historyAsk(tracker, input)) : none(),
    planChanges: wantsPlanChanges(state, planHasNoRed(input))
      ? fromKit(kit, planChangesAsk(git, input, refs.main))
      : none(),
  };
}

export function fillInputs(tracker: Tracker, git: GitPort, input: CollectInput): Op<void> {
  return op('fill-inputs')(async (ctx) => {
    const refs = await ctx.use(refsOf(git, input));
    await ctx.use(all(partsOf(tracker, git, input, refs), { concurrency: COLLECT_CONCURRENCY }));
  });
}

export function collectInputs(
  tracker: Tracker,
  git: GitPort,
  input: CollectInput,
): Op<readonly InputFile[]> {
  return op('collect-inputs')(async (ctx) => {
    const pull = input.snapshot.pull?.number;
    const refs = await ctx.use(refsOf(git, input));
    const read = await ctx.use(
      all(
        {
          ...partsOf(tracker, git, input, refs),
          nextQuestion: nextQuestionText(
            tracker,
            input.questionQueue,
            input.questionCache,
            input.questionWaitMs,
          ),
          threads: wantsThreads(input.state, pull) ? threadsText(tracker, pull) : none(),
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
