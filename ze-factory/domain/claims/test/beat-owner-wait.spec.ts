import { describe, expect, it } from '@rstest/core';
import type { Op } from '@better-effect/kernel';
import { BEAT_INTERVAL_MS, beatInputOf, startBeat } from '../src/beat.ts';
import type { BeatInput } from '../src/beat.ts';
import { giveUpAt, ownerWaitMs } from '../src/beat-lease.ts';
import { claimLine } from '@better-effect/zf-process-rules';
import { TrackerError, isoOf } from '@better-effect/zf-model';
import type { TrackerComment } from '@better-effect/zf-model';
import { patchSlot } from '@better-effect/zf-state';
import type { BeatEnd } from '../src/claim-types.ts';
import { OTHER_AGENT, claimBody, comment, rig } from '../src/testkit/claim-rig.ts';
import type { Rig } from '../src/testkit/claim-rig.ts';
import { sampleClaimed } from '../src/testkit/sample-claimed.ts';
import {
  SAMPLE_AGENT,
  SAMPLE_MODEL,
  SAMPLE_RUN,
  SAMPLE_SLOT,
  SAMPLE_TIME,
  sampleIssue,
  sampleRun,
  sampleSlot,
  sampleState,
} from '@better-effect/zf-testkit';

const ISSUE = 7;
const REF = 'claim/red-7';
const CLAIM_ID = 100;
const MIN = 60_000;
const LEASE = '2026-12-18T10:30:00Z';
const OTHER_RUN = `${OTHER_AGENT}@20261218T100500Z`;

function ownBody(): string {
  return claimLine({
    stage: 'red',
    worker: SAMPLE_AGENT,
    model: SAMPLE_MODEL,
    leaseUntil: LEASE,
    step: 'claim-an-item',
    head: undefined,
    run: SAMPLE_RUN,
  });
}

function seeded(extra: readonly ReturnType<typeof comment>[] = []): Rig {
  return rig({
    state: sampleState({
      slots: [
        sampleSlot({
          phase: 'running',
          run: sampleRun({ issue: ISSUE, state: 'red', claimRef: REF, claimCommentId: CLAIM_ID }),
        }),
      ],
    }),
    issues: [sampleIssue({ number: ISSUE, labels: ['stage:red'] })],
    comments: { [ISSUE]: [comment(CLAIM_ID, isoOf(SAMPLE_TIME), ownBody()), ...extra] },
    refs: [REF],
  });
}

function inputOf(r: Rig, ends: BeatEnd[], patch: Partial<BeatInput> = {}): BeatInput {
  const claimed = sampleClaimed({
    issue: ISSUE,
    state: 'red',
    claimRef: REF,
    claimCommentId: CLAIM_ID,
  });
  return {
    ...beatInputOf({ ...r.ports, core: r.core, cell: r.cell, breakerMs: 5 * MIN }, claimed, (end) =>
      ends.push(end),
    ),
    ...patch,
  };
}

async function flush(): Promise<void> {
  for (let turn = 0; turn < 300; turn += 1) await Promise.resolve();
}

async function pass(r: Rig, ms: number): Promise<void> {
  await r.clock.advance(ms);
  await flush();
}

function names(r: Rig, method: string): number {
  return r.tracker.calls.filter((call) => call.method === method).length;
}

function eventsOf(r: Rig, name: string): readonly unknown[] {
  return r.log.events.filter((event) => event.event === name).map((event) => event.detail);
}

async function leaseNearEnd(r: Rig): Promise<void> {
  await patchSlot(r.cell, SAMPLE_SLOT, (slot) => ({
    ...slot,
    run: slot.run === null ? null : { ...slot.run, leaseUntil: isoOf(SAMPLE_TIME + 30_000) },
  }))({});
}

function limitedUntil(r: Rig, resetAt: number, reads: { count: number }): BeatInput['tracker'] {
  const comments = (issue: number): Op<readonly TrackerComment[], TrackerError> => {
    reads.count += 1;
    if (r.clock.now() >= resetAt) return r.tracker.comments(issue);
    const error = new TrackerError({
      message: 'gh api: paused until the rate limit resets',
      class: 'rate-limited',
      status: undefined,
      write: false,
      retryAfterMs: resetAt - r.clock.now(),
    });
    return async () => Promise.resolve({ kind: 'failure', error });
  };
  return { ...r.tracker, comments };
}

describe('beat owner wait: unit tests generated from this BDD description: Given a beat whose reads of the claim owner fail because the tracker is rate limited or down, When the lease reaches its margin or passes, Then the beat does not end the run, writes nothing, logs one ownership-unknown event that names the class and says it waits, reads again at the reset time of the rate limit, logs ownership-known when a read works, and ends the run as ownership-lost when another run took the claim meanwhile; a lost credential still ends the run', () => {
  it('[OWB-01] rate-limited reads past the end of the lease end nothing, write nothing and log one waiting event (valid)', async () => {
    const r = seeded();
    const ends: BeatEnd[] = [];
    const handle = startBeat(inputOf(r, ends));
    for (let each = 0; each < 400; each += 1) r.tracker.failNext('comments', 'rate-limited');
    for (let minute = 0; minute < 90; minute += 1) await pass(r, MIN);
    expect(ends).toStrictEqual([]);
    expect(handle.ownership()).toBe('unknown');
    expect(eventsOf(r, 'ownership-unknown')).toMatchObject([
      { cause: 'ownership-unknown: rate-limited', waiting: true },
    ]);
    expect(names(r, 'editComment') + names(r, 'postComment') + names(r, 'deleteRef')).toBe(0);
    expect(r.core.calls.filter((call) => call.method === 'keys')).toHaveLength(0);
    handle.stop();
  });

  it('[OWB-02] a rate limit with a reset time is read again at the reset and not before, then the lease moves on (valid)', async () => {
    const r = seeded();
    const ends: BeatEnd[] = [];
    const reads = { count: 0 };
    const resetAt = SAMPLE_TIME + BEAT_INTERVAL_MS + 20 * MIN;
    const handle = startBeat(inputOf(r, ends, { tracker: limitedUntil(r, resetAt, reads) }));
    await flush();
    await pass(r, BEAT_INTERVAL_MS);
    expect(reads.count).toBe(1);
    for (let minute = 0; minute < 19; minute += 1) await pass(r, MIN);
    expect(reads.count).toBe(1);
    await pass(r, MIN);
    expect(reads.count).toBe(2);
    expect(names(r, 'editComment')).toBe(1);
    expect(handle.ownership()).toBe('verified');
    expect(ends).toStrictEqual([]);
    handle.stop();
  });

  it('[OWB-03] a working read after the waiting event beats and logs ownership-known with the count of failed reads (valid)', async () => {
    const r = seeded();
    const ends: BeatEnd[] = [];
    await leaseNearEnd(r);
    const handle = startBeat(inputOf(r, ends));
    r.tracker.failNext('comments', 'outage');
    r.tracker.failNext('comments', 'outage');
    await handle.beatNow()({});
    await handle.beatNow()({});
    expect(eventsOf(r, 'ownership-unknown')).toMatchObject([
      { reads: 1, cause: 'ownership-unknown: outage', waiting: true },
    ]);
    const next = await handle.beatNow()({});
    expect(next.kind === 'ok' ? next.value.kind : '').toBe('beaten');
    expect(eventsOf(r, 'ownership-known')).toStrictEqual([{ reads: 2 }]);
    expect(names(r, 'editComment')).toBe(1);
    expect(ends).toStrictEqual([]);
    handle.stop();
  });

  it('[OWB-04] the lease ends during the outage and another run claims the item: the next read ends the run as ownership-lost, with no write (exceptional)', async () => {
    const taken: TrackerComment = comment(
      300,
      isoOf(SAMPLE_TIME + 35 * MIN),
      claimBody({ stage: 'red', run: OTHER_RUN, leaseUntil: '2026-12-18T11:05:00Z' }),
    );
    const r = seeded([taken]);
    const ends: BeatEnd[] = [];
    await leaseNearEnd(r);
    const handle = startBeat(inputOf(r, ends));
    for (let each = 0; each < 3; each += 1) r.tracker.failNext('comments', 'rate-limited');
    for (let each = 0; each < 3; each += 1) await handle.beatNow()({});
    expect(ends).toStrictEqual([]);
    const next = await handle.beatNow()({});
    expect(next.kind === 'ok' ? next.value.kind : '').toBe('lost');
    expect(ends.map((end) => end.kind)).toStrictEqual(['ownership-lost']);
    expect(names(r, 'editComment') + names(r, 'postComment') + names(r, 'deleteRef')).toBe(0);
    expect(r.tracker.refs()).toStrictEqual([REF]);
    handle.stop();
  });

  it('[OWB-05] a lost credential after a rate limit still ends the run as ownership-unknown with its class (invalid)', async () => {
    const r = seeded();
    const ends: BeatEnd[] = [];
    await leaseNearEnd(r);
    const handle = startBeat(inputOf(r, ends));
    r.tracker.failNext('comments', 'rate-limited');
    r.tracker.failNext('comments', 'credentials-lost');
    r.tracker.failNext('comments', 'credentials-lost');
    for (let each = 0; each < 3; each += 1) await handle.beatNow()({});
    expect(ends).toStrictEqual([
      { kind: 'ownership-unknown', why: 'ownership-unknown: credentials-lost' },
    ]);
    expect(names(r, 'editComment')).toBe(0);
    handle.stop();
  });

  it('[OWB-06] ownerWaitMs takes a reset time in the future, else the margin cap, else the base with a floor (valid, invalid, exceptional)', () => {
    const leaseEnd = Date.parse(LEASE);
    const at = giveUpAt(leaseEnd);
    const base = { base: 5 * MIN, leaseEnd };
    expect(ownerWaitMs({ ...base, now: at - 10 * MIN, retryAt: at + 20 * MIN })).toBe(30 * MIN);
    expect(ownerWaitMs({ ...base, now: at - 2 * MIN, retryAt: undefined })).toBe(2 * MIN);
    expect(ownerWaitMs({ ...base, now: at - 2 * MIN, retryAt: at - 3 * MIN })).toBe(2 * MIN);
    expect(ownerWaitMs({ ...base, now: at + MIN, retryAt: undefined })).toBe(5 * MIN);
    expect(ownerWaitMs({ base: 0, leaseEnd, now: at + MIN, retryAt: undefined })).toBe(30_000);
  });

  it('[OWB-07] beats whose lease edit was never sent count no failure: one lost credential after them does not end the run (exceptional)', async () => {
    const r = seeded();
    const ends: BeatEnd[] = [];
    const error = new TrackerError({
      message: 'write lane',
      class: 'rate-limited',
      status: undefined,
      write: true,
      refused: 'lane',
      retryAfterMs: MIN,
    });
    let refusals = 3;
    const editComment: BeatInput['tracker']['editComment'] = (id, body) => {
      refusals -= 1;
      return refusals < 0
        ? r.tracker.editComment(id, body)
        : async () => Promise.resolve({ kind: 'failure', error });
    };
    const handle = startBeat(inputOf(r, ends, { tracker: { ...r.tracker, editComment } }));
    for (let each = 0; each < 3; each += 1) {
      const held = await handle.beatNow()({});
      expect(held).toMatchObject({ kind: 'ok', value: { kind: 'unknown', failures: 0 } });
    }
    r.tracker.failNext('comments', 'credentials-lost');
    expect(await handle.beatNow()({})).toMatchObject({ value: { kind: 'unknown', failures: 1 } });
    expect(ends).toStrictEqual([]);
    expect(await handle.beatNow()({})).toMatchObject({ value: { kind: 'beaten' } });
    handle.stop();
  });

  it('[OWB-08] a lease edit whose answer was lost counts one failure, also when the read after it was never sent (exceptional)', async () => {
    const r = seeded();
    const paused = new TrackerError({
      message: 'paused',
      class: 'rate-limited',
      status: undefined,
      write: false,
      refused: 'paused',
    });
    let sent = false;
    const tracker: BeatInput['tracker'] = {
      ...r.tracker,
      editComment: (id, body) => {
        sent = true;
        r.tracker.failNext('editComment', 'ambiguous-write');
        return r.tracker.editComment(id, body);
      },
      comments: (issue) =>
        sent
          ? async () => Promise.resolve({ kind: 'failure', error: paused })
          : r.tracker.comments(issue),
    };
    const handle = startBeat(inputOf(r, [], { tracker }));
    expect(await handle.beatNow()({})).toMatchObject({ value: { kind: 'unknown', failures: 1 } });
    handle.stop();
  });

  it('[OWB-09] a beat on a machine with no gh ends the run at the lease margin and does not wait on (exceptional)', async () => {
    const r = seeded();
    const ends: BeatEnd[] = [];
    await leaseNearEnd(r);
    const error = new TrackerError({
      message: 'spawn gh',
      class: 'unrecognized',
      status: undefined,
      write: false,
      refused: 'local',
    });
    const comments: BeatInput['tracker']['comments'] = () => async () =>
      Promise.resolve({ kind: 'failure', error });
    const handle = startBeat(inputOf(r, ends, { tracker: { ...r.tracker, comments } }));
    await handle.beatNow()({});
    expect(ends.map((end) => end.kind)).toStrictEqual(['ownership-unknown']);
    handle.stop();
  });
});
