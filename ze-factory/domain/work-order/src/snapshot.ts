import { all, mapError } from '@better-effect/core';
import { NamedError, op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { Blocker } from '@better-effect/tools-pick';
import type {
  ItemSnapshot,
  PullCheck,
  PullSnapshot,
  QueueState,
} from '@better-effect/zf-model/internal/documents.ts';
import type { TrackerError } from '@better-effect/zf-model/internal/errors.ts';
import type { FailureClass, WorkState } from '@better-effect/zf-model/internal/model.ts';
import type { TrackerPort } from '@better-effect/zf-ports/internal/tracker.ts';

export type CheckState = 'success' | 'failure' | 'pending' | 'skipped';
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
}> {}

const FAILED: readonly string[] = Object.freeze([
  'failure',
  'error',
  'timed_out',
  'cancelled',
  'action_required',
  'startup_failure',
  'stale',
]);
const PASSED: readonly string[] = Object.freeze(['success', 'neutral']);
const WAITING: readonly string[] = Object.freeze([
  'queued',
  'in_progress',
  'pending',
  'waiting',
  'requested',
  'expected',
]);
const SKIPPED = 'skipped';

export function checkStateOf(check: Pick<PullCheck, 'status'>): CheckState {
  const word = check.status.toLowerCase();
  if (FAILED.includes(word)) return 'failure';
  if (PASSED.includes(word)) return 'success';
  if (word === SKIPPED) return 'skipped';
  return 'pending';
}

function knownCheckWord(word: string): boolean {
  return (
    FAILED.includes(word) || PASSED.includes(word) || WAITING.includes(word) || word === SKIPPED
  );
}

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
    });
}

function viaRead<A>(read: SnapshotRead, source: Op<A, TrackerError>): Op<A, SnapshotUnreadable> {
  return mapError(source, unreadable(read));
}

function none<A>(): Op<A | undefined> {
  return op('snapshot-none')(async () => Promise.resolve(undefined));
}

function pullOf(tracker: TrackerPort, number: number | undefined) {
  return number === undefined
    ? all([none<PullSnapshot>(), none<never[]>()])
    : all([viaRead('pull', tracker.pull(number)), viaRead('pull', tracker.pullComments(number))]);
}

export function readSnapshot(
  tracker: TrackerPort,
  input: SnapshotInput,
): Op<ItemView, SnapshotUnreadable> {
  return op<{ errors: SnapshotUnreadable }>('read-snapshot')(async (ctx) => {
    const [issue, comments, blockers, pulled, queue] = await ctx.use(
      all([
        viaRead('issue', tracker.issue(input.issue)),
        viaRead('issue', tracker.comments(input.issue)),
        viaRead('dependencies', tracker.dependencies(input.issue)),
        pullOf(tracker, input.pull),
        input.state === 'merge' && input.pull !== undefined
          ? viaRead('queue-state', tracker.queueState(input.pull))
          : none<QueueState>(),
      ]),
    );
    const [pull, pullComments] = pulled;
    const blocking: readonly Blocker[] = blockers;
    return {
      snapshot: {
        issue,
        issueComments: comments.toSorted((a, b) => a.createdAt.localeCompare(b.createdAt)),
        pull: pull ?? undefined,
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
