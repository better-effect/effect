import { all, mapError } from '@better-effect/core';
import { NamedError, op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { checkStateOf, knownCheckWord } from '@better-effect/zf-model';
import type {
  Blocker,
  CheckState,
  EndedPull,
  ItemSnapshot,
  PullSnapshot,
  QueueState,
  TrackerError,
  FailureClass,
  WorkState,
} from '@better-effect/zf-model';
import type { IssueTrackerPort, MergeQueuePort, PullRequestPort } from '@better-effect/zf-ports';
import { PULL_STATES } from '@better-effect/zf-process-rules';
import { prefetchItems, watchedOf } from '@better-effect/zf-ports';

export { checkStateOf };
export type { CheckState };
export type SnapshotRead = 'issue' | 'pull' | 'dependencies' | 'queue-state';
export interface ItemView {
  readonly snapshot: ItemSnapshot;
  readonly queue: QueueState | undefined;
}
export interface SnapshotInput {
  readonly issue: number;
  readonly pull: number | undefined;
  readonly state: WorkState;
  readonly claimRefs: readonly string[];
  readonly now: number;
}

export class SnapshotUnreadable extends NamedError('SnapshotUnreadable')<{
  readonly message: string;
  readonly read: SnapshotRead;
  readonly failure: FailureClass;
  readonly retryAfterMs?: number;
}> {}

export function unknownCheckWords(pull: PullSnapshot | undefined): readonly string[] {
  const words = (pull?.checks ?? [])
    .map((check) => check.status.toLowerCase())
    .filter((word) => word !== '' && !knownCheckWord(word));
  return [...new Set(words)];
}

export function checksOfState(
  pull: PullSnapshot | undefined,
  state: CheckState,
): readonly string[] {
  return (pull?.checks ?? []).filter((check) => checkStateOf(check) === state).map((c) => c.name);
}

function unreadable(read: SnapshotRead): (error: TrackerError) => SnapshotUnreadable {
  return (error) =>
    new SnapshotUnreadable({
      message: `${read} cannot be read: ${error.message}`,
      read,
      failure: error.class,
      ...(error.retryAfterMs === undefined ? {} : { retryAfterMs: error.retryAfterMs }),
    });
}

function viaRead<A>(read: SnapshotRead, source: Op<A, TrackerError>): Op<A, SnapshotUnreadable> {
  return mapError(source, unreadable(read));
}

function none<A>(): Op<A | undefined> {
  return op('snapshot-none')(async () => Promise.resolve(undefined));
}

function pullOf(tracker: PullRequestPort, number: number | undefined) {
  return number === undefined
    ? all([none<PullSnapshot>(), none<never[]>()])
    : all([viaRead('pull', tracker.pull(number)), viaRead('pull', tracker.pullComments(number))]);
}

function endedOf(
  tracker: PullRequestPort,
  input: SnapshotInput,
): Op<EndedPull | undefined, SnapshotUnreadable> {
  if (input.pull !== undefined || !PULL_STATES.includes(input.state)) return none<EndedPull>();
  return viaRead('pull', tracker.endedPullOf(`issue-${String(input.issue)}`));
}

export function readSnapshot(
  port: IssueTrackerPort & PullRequestPort & MergeQueuePort,
  input: SnapshotInput,
): Op<ItemView, SnapshotUnreadable> {
  const tracker = watchedOf(port);
  return op<{ errors: SnapshotUnreadable }>('read-snapshot')(async (ctx) => {
    const pullNumber = input.pull;
    await ctx.use(prefetchItems(port, [input.issue], [input.issue], true));
    const [issue, comments, blockers, pulled, queue, ended] = await ctx.use(
      all([
        viaRead('issue', tracker.issue(input.issue)),
        viaRead('issue', tracker.comments(input.issue)),
        viaRead('dependencies', tracker.dependencies(input.issue)),
        pullOf(tracker, pullNumber),
        input.state === 'merge' && pullNumber !== undefined
          ? viaRead('queue-state', tracker.queueState(pullNumber))
          : none<QueueState>(),
        endedOf(tracker, input),
      ]),
    );
    const [pull, pullComments] = pulled;
    const blocking: readonly Blocker[] = blockers;
    return {
      snapshot: {
        issue,
        issueComments: comments.toSorted((a, b) => a.createdAt.localeCompare(b.createdAt)),
        pull: pull ?? undefined,
        ...(ended === undefined ? {} : { endedPull: ended }),
        pullComments: (pullComments ?? []).toSorted((a, b) =>
          a.createdAt.localeCompare(b.createdAt),
        ),
        blockers: blocking,
        claimRefs: input.claimRefs,
        readAt: input.now,
      },
      queue: queue ?? undefined,
    };
  });
}
