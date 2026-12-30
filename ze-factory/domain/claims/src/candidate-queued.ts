import type { Board, Pick } from '@better-effect/tools-pick';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { sameSha, skipOf } from '@better-effect/zf-model';
import type { ItemSnapshot, QueueState, Skip } from '@better-effect/zf-model';
import type { CandidateMemory, CandidatePorts } from './candidate-ports.ts';
import { tried } from './claim-io.ts';

export const QUEUED_MARKER_KEEP_MS = 1_800_000;
const QUEUED_LINE: Readonly<RegExp> = Object.freeze(/^QUEUED sha=(\S+)/u);

export interface QueuedWait {
  readonly head: string;
  readonly until: number;
  readonly skip: Skip;
}

interface QueuedMark {
  readonly sha: string;
  readonly at: number;
}

function queuedMarkOf(snapshot: ItemSnapshot): QueuedMark | undefined {
  return snapshot.issueComments
    .flatMap((comment) => {
      const sha = comment.trusted ? QUEUED_LINE.exec(comment.body)?.[1] : undefined;
      return sha === undefined ? [] : [{ sha, at: Date.parse(comment.createdAt) }];
    })
    .toSorted((a, b) => a.at - b.at)
    .at(-1);
}

function wasRemoved(queue: QueueState): boolean {
  return queue.events.toSorted((a, b) => a.at.localeCompare(b.at)).at(-1)?.kind === 'removed';
}

export function queuedWhyOf(
  queue: QueueState,
  snapshot: ItemSnapshot,
  now: number,
): string | undefined {
  const { pull } = snapshot;
  if (pull === undefined || !sameSha(queue.headSha, pull.headSha)) return undefined;
  const mark = queuedMarkOf(snapshot);
  if (mark !== undefined && !sameSha(mark.sha, pull.headSha)) return undefined;
  const name = `PR #${String(pull.number)}`;
  if (queue.entry !== null) return `${name} is in the merge queue`;
  if (mark === undefined || now - mark.at >= QUEUED_MARKER_KEEP_MS) return undefined;
  if (queue.state === 'MERGED') return `${name} was merged by the merge queue`;
  return wasRemoved(queue) ? undefined : `${name} was queued and waits for the merge queue`;
}

export function knownQueued(
  memory: CandidateMemory,
  asked: { readonly board: Board; readonly line: Pick; readonly now: number },
): Skip | undefined {
  const { board, line, now } = asked;
  const found = memory.queued.get(line.number);
  if (found === undefined) return undefined;
  const head = board.pulls.find((pull) => pull.number === line.pull)?.headSha;
  const moved = head !== undefined && !sameSha(head, found.head);
  if (line.state === 'merge' && !moved && found.until > now) return found.skip;
  memory.queued.delete(line.number);
  return undefined;
}

export function queuedSkipOf(
  ports: CandidatePorts,
  input: { readonly line: Pick; readonly snapshot: ItemSnapshot },
): Op<Skip | undefined> {
  return op('candidate-queued')(async (ctx) => {
    const { mergeQueue } = ports;
    const waitMs = ports.queueWaitMs ?? 0;
    const { pull } = input.snapshot;
    if (mergeQueue === undefined || waitMs <= 0) return undefined;
    if (input.line.state !== 'merge' || pull === undefined) return undefined;
    const read = await ctx.use(tried(ports, () => mergeQueue.queueState(pull.number)));
    if (!read.ok) return undefined;
    const now = ports.clock.now();
    const why = queuedWhyOf(read.value, input.snapshot, now);
    if (why === undefined) return undefined;
    const skip = skipOf('cooldown', why);
    const wait = { head: pull.headSha, until: now + waitMs, skip };
    ports.memory.queued.set(input.line.number, wait);
    return skip;
  });
}
