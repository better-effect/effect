import { describe, expect, it } from '@rstest/core';
import { op, panic } from '@better-effect/kernel';
import { TrackerError } from '@better-effect/zf-model';
import type { QueueState, TrackerComment } from '@better-effect/zf-model';
import type { MergeQueuePort } from '@better-effect/zf-ports';
import { SAMPLE_SHA, samplePull, sampleSnapshot } from '@better-effect/zf-testkit';
import { claimForFreeSlots } from '../src/candidates.ts';
import type { ClaimTick } from '../src/claim-types.ts';
import { QUEUED_MARKER_KEEP_MS, queuedWhyOf } from '../src/candidate-queued.ts';
import { comment } from '../src/testkit/claim-rig.ts';
import { candidateRig, redIssue } from '../src/testkit/candidate-rig.ts';
import type { CandidateRig } from '../src/testkit/candidate-rig.ts';

const PULL = 9;
const WAIT_MS = 300_000;
const NEW_HEAD = 'd'.repeat(40);
const MARKED_AT = '2026-12-18T09:55:00Z';
const MARKED = Date.parse(MARKED_AT);
const IN_QUEUE = `PR #${String(PULL)} is in the merge queue`;
const WAITS = `PR #${String(PULL)} was queued and waits for the merge queue`;
const MERGED = `PR #${String(PULL)} was merged by the merge queue`;

const LOST = new TrackerError({
  message: 'HTTP 403',
  class: 'permission-denied',
  status: 403,
  write: false,
});

type Read = QueueState | 'lost';

function queueOf(patch: Partial<QueueState> = {}): QueueState {
  return { state: 'OPEN', headSha: SAMPLE_SHA, entry: null, events: [], ...patch };
}

const ENTERED = queueOf({ entry: 'QUEUED' });
const REMOVED = queueOf({
  events: [
    { kind: 'added', at: '2026-12-18T09:55:10Z', reason: null, beforeSha: null },
    { kind: 'removed', at: '2026-12-18T09:58:00Z', reason: 'FAILED_CHECKS', beforeSha: null },
  ],
});

function queuedMark(sha = SAMPLE_SHA): TrackerComment {
  return comment(1, MARKED_AT, `QUEUED sha=${sha}\nthe next step waits on the merge`);
}

function whyOf(queue: QueueState, comments: readonly TrackerComment[], now = MARKED + 60_000) {
  const snapshot = { ...sampleSnapshot(), pull: samplePull(PULL), issueComments: comments };
  return queuedWhyOf(queue, snapshot, now);
}

interface Bed {
  readonly r: CandidateRig;
  readonly reads: number[];
  readonly now: { read: Read };
  readonly tick: () => Promise<ClaimTick>;
}

function bed(read: Read, queueWaitMs: number | undefined, state = 'merge'): Bed {
  const pull = samplePull(PULL, {
    branch: 'issue-7',
    body: 'Closes #7',
    checks: [{ name: 'CI', status: 'success', link: '', runId: null }],
  });
  const r = candidateRig({
    issues: [redIssue(7, [`stage:${state}`])],
    pulls: [pull],
    boardPulls: [{ ...pull, sameRepository: true }],
  });
  const reads: number[] = [];
  const now = { read };
  const mergeQueue: Pick<MergeQueuePort, 'queueState'> = {
    queueState: (pr) =>
      op<{ errors: TrackerError }>('queue-state')(async (ctx) => {
        reads.push(pr);
        const answer = now.read;
        return Promise.resolve(answer === 'lost' ? ctx.fail(LOST) : answer);
      }),
  };
  const ports = {
    ...r.ports,
    mergeQueue,
    ...(queueWaitMs === undefined ? {} : { queueWaitMs }),
  };
  const tick = async (): Promise<ClaimTick> => {
    const input = { now: r.clock.now(), exclude: [] };
    const result = await claimForFreeSlots(ports, input)({});
    return result.kind === 'ok' ? result.value : panic(new Error(`no answer: ${result.kind}`));
  };
  return { r, reads, now, tick };
}

function skipsOf(r: CandidateRig): readonly unknown[] {
  return r.log.events.filter((e) => e.event === 'line-skipped').map((e) => e.detail);
}

describe('a merge line whose PR is in the merge queue: unit tests generated from this BDD description: Given an issue in the state merge and a queue wait, When a free slot reaches the line, Then a PR with a queue entry is not claimed, and the queue is read again only after the wait (CQUE-01, CQUE-02); When the queue removed the PR, Then the line is claimed after the wait (CQUE-03); When the read fails, the PR has no entry, the wait is off or the state is another one, Then the line is claimed as before (CQUE-04 to CQUE-06); and Given a queue state and the QUEUED markers, When the reason is built, Then a young marker of the same head covers an entry that is not there yet and a merge, while an old marker, another head, an untrusted marker and a removal give no reason (CQUE-07 to CQUE-10)', () => {
  it('[CQUE-01] a PR with a queue entry is not claimed, makes no ref, and one event names the reason (valid)', async () => {
    const b = bed(ENTERED, WAIT_MS);
    const result = await b.tick();
    expect(result.claimed).toStrictEqual([]);
    expect(b.reads).toStrictEqual([PULL]);
    expect(b.r.tracker.calls.map((call) => call.method)).not.toContain('createRef');
    expect(skipsOf(b.r)).toStrictEqual([{ issue: 7, why: IN_QUEUE, code: 'cooldown' }]);
  });

  it('[CQUE-02] inside the wait no tick reads the queue or the item again, and after the wait one tick reads it once more (valid)', async () => {
    const b = bed(ENTERED, 2 * WAIT_MS);
    await b.tick();
    const before = b.r.tracker.calls.length;
    await b.r.clock.advance(WAIT_MS + 1000);
    expect((await b.tick()).claimed).toStrictEqual([]);
    expect(b.reads).toHaveLength(1);
    expect(b.r.tracker.calls.slice(before).map((call) => call.method)).not.toContain('pull');
    await b.r.clock.advance(WAIT_MS + 1000);
    expect((await b.tick()).claimed).toStrictEqual([]);
    expect(b.reads).toHaveLength(2);
    expect(skipsOf(b.r)).toHaveLength(2);
  });

  it('[CQUE-03] a PR that the queue removed is claimed after the wait (valid)', async () => {
    const b = bed(ENTERED, WAIT_MS);
    await b.tick();
    b.now.read = REMOVED;
    await b.r.clock.advance(WAIT_MS + 1000);
    expect((await b.tick()).claimed).toMatchObject([{ issue: 7, state: 'merge' }]);
  });

  it('[CQUE-04] a queue state that cannot be read lets the claim go on (exceptional)', async () => {
    const b = bed('lost', WAIT_MS);
    expect((await b.tick()).claimed).toHaveLength(1);
    expect(b.reads).toStrictEqual([PULL]);
  });

  it('[CQUE-05] a PR with no entry and no marker is claimed (valid)', async () => {
    expect((await bed(queueOf(), WAIT_MS).tick()).claimed).toHaveLength(1);
  });

  it('[CQUE-06] with the wait off or absent, and for a line in another state, the queue is not read and the line is claimed as before (invalid)', async () => {
    for (const wait of [0, undefined]) {
      const b = bed(ENTERED, wait);
      expect((await b.tick()).claimed).toHaveLength(1);
      expect(b.reads).toStrictEqual([]);
    }
    const red = bed(ENTERED, WAIT_MS, 'red');
    expect((await red.tick()).claimed).toHaveLength(1);
    expect(red.reads).toStrictEqual([]);
  });

  it('[CQUE-07] a young marker of the same head waits for an entry that is not there yet and for the close after a merge (valid)', () => {
    expect(whyOf(queueOf(), [queuedMark()])).toBe(WAITS);
    expect(whyOf(queueOf({ state: 'MERGED' }), [queuedMark()])).toBe(MERGED);
    expect(whyOf(ENTERED, [])).toBe(IN_QUEUE);
  });

  it('[CQUE-08] a marker that reached its age gives no reason, so a lost auto merge and a merged PR with an open issue go back to the route (invalid)', () => {
    const late = MARKED + QUEUED_MARKER_KEEP_MS;
    expect(whyOf(queueOf(), [queuedMark()], late - 1)).toBe(WAITS);
    expect(whyOf(queueOf(), [queuedMark()], late)).toBeUndefined();
    expect(whyOf(queueOf({ state: 'MERGED' }), [queuedMark()], late)).toBeUndefined();
    expect(whyOf(queueOf({ state: 'MERGED' }), [])).toBeUndefined();
  });

  it('[CQUE-09] a removal, a marker of another head and a queue that read another head give no reason (invalid)', () => {
    expect(whyOf(REMOVED, [queuedMark()])).toBeUndefined();
    expect(whyOf(ENTERED, [queuedMark(NEW_HEAD)])).toBeUndefined();
    expect(whyOf({ ...ENTERED, headSha: NEW_HEAD }, [queuedMark()])).toBeUndefined();
  });

  it('[CQUE-10] an untrusted marker counts as no marker, and an item with no PR gives no reason (exceptional)', () => {
    expect(whyOf(queueOf(), [{ ...queuedMark(), trusted: false }])).toBeUndefined();
    const bare = { ...sampleSnapshot(), pull: undefined, issueComments: [queuedMark()] };
    expect(queuedWhyOf(ENTERED, bare, MARKED)).toBeUndefined();
  });
});
