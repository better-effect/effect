import { describe, expect, it } from '@rstest/core';
import { beatInputOf, startBeat } from '../src/beat.ts';
import type { BeatInput } from '../src/beat.ts';
import {
  GIVE_UP_MARGIN_MS,
  giveUpAt,
  giveUpDue,
  leaseEndOf,
  retryWait,
} from '../src/beat-lease.ts';
import { claimLine } from '@better-effect/zf-process-rules';
import { isoOf } from '@better-effect/zf-model';
import type { BeatEnd } from '../src/claim-types.ts';
import { comment, rig } from '../src/testkit/claim-rig.ts';
import type { Rig } from '../src/testkit/claim-rig.ts';
import { sampleClaimed } from '../src/testkit/sample-claimed.ts';
import {
  SAMPLE_AGENT,
  SAMPLE_MODEL,
  SAMPLE_RUN,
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
const LEASE_END = Date.parse(LEASE);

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

function seeded(): Rig {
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
    comments: { [ISSUE]: [comment(CLAIM_ID, isoOf(SAMPLE_TIME), ownBody())] },
    refs: [REF],
  });
}

function inputOf(r: Rig, ends: BeatEnd[], stamps: number[] = []): BeatInput {
  const claimed = sampleClaimed({
    issue: ISSUE,
    state: 'red',
    claimRef: REF,
    claimCommentId: CLAIM_ID,
  });
  return beatInputOf(
    { ...r.ports, core: r.core, cell: r.cell, breakerMs: 5 * MIN },
    claimed,
    (end) => {
      ends.push(end);
      stamps.push(r.clock.now());
    },
  );
}

async function flush(): Promise<void> {
  for (let turn = 0; turn < 300; turn += 1) await Promise.resolve();
}

async function pass(r: Rig, ms: number): Promise<void> {
  await r.clock.advance(ms);
  await flush();
}

describe('beat lease: unit tests generated from this BDD description: Given a beat that cannot read the ownership of its claim, When the reads fail, Then the beat keeps trying while the lease still has more than a minute left, ends the run once when the margin is reached for a class that is not outage or rate-limited, ends a lost credential after its budget, and caps its wait so that the last try is made before the margin', () => {
  it('[ADLB-01] leaseEndOf reads an ISO time and falls back for a missing or bad one (valid)', () => {
    expect(leaseEndOf(LEASE, 5)).toBe(LEASE_END);
    expect(leaseEndOf(undefined, 5)).toBe(5);
    expect(leaseEndOf('not a time', 5)).toBe(5);
  });

  it('[ADLB-02] giveUpDue waits for the margin for every class but a lost credential (valid)', () => {
    const base = { failures: 1, budget: 2, leaseEnd: LEASE_END };
    const early = LEASE_END - GIVE_UP_MARGIN_MS - 1;
    expect(giveUpDue({ ...base, failed: 'permission-denied', now: early })).toBe(false);
    expect(giveUpDue({ ...base, failed: 'unrecognized', now: early })).toBe(false);
    expect(giveUpDue({ ...base, failed: undefined, now: early })).toBe(false);
    expect(giveUpDue({ ...base, failed: 'outage', now: giveUpAt(LEASE_END) })).toBe(true);
    expect(giveUpDue({ ...base, failed: 'outage', now: LEASE_END + MIN })).toBe(true);
  });

  it('[ADLB-03] a lost credential ends after its budget, with a lease that is far from its end (exceptional)', () => {
    const base = { failed: 'credentials-lost', budget: 2, now: 0, leaseEnd: LEASE_END } as const;
    expect(giveUpDue({ ...base, failures: 1 })).toBe(false);
    expect(giveUpDue({ ...base, failures: 2 })).toBe(true);
  });

  it('[ADLB-04] retryWait caps the wait at the margin and never gives a negative wait (exceptional)', () => {
    const at = giveUpAt(LEASE_END);
    expect(retryWait({ base: 5 * MIN, now: at - 2 * MIN, leaseEnd: LEASE_END })).toBe(2 * MIN);
    expect(retryWait({ base: 30_000, now: at - 2 * MIN, leaseEnd: LEASE_END })).toBe(30_000);
    expect(retryWait({ base: 30_000, now: at + MIN, leaseEnd: LEASE_END })).toBe(0);
  });

  it('[ADLB-05] one permission-denied read with 30 minutes of lease left does not end the run, and the next good read beats (valid)', async () => {
    const r = seeded();
    const ends: BeatEnd[] = [];
    const handle = startBeat(inputOf(r, ends));
    r.tracker.failNext('comments', 'permission-denied');
    await handle.beatNow()({});
    expect(handle.ownership()).toBe('unknown');
    expect(ends).toStrictEqual([]);
    const next = await handle.beatNow()({});
    expect(next.kind === 'ok' ? next.value.kind : '').toBe('beaten');
    expect(handle.ownership()).toBe('verified');
    handle.stop();
  });

  it('[ADLB-06] two unrecognized reads in a row do not end the run while the lease is valid (valid)', async () => {
    const r = seeded();
    const ends: BeatEnd[] = [];
    const handle = startBeat(inputOf(r, ends));
    r.tracker.failNext('comments', 'unrecognized');
    r.tracker.failNext('comments', 'unrecognized');
    await handle.beatNow()({});
    await handle.beatNow()({});
    expect(ends).toStrictEqual([]);
    handle.stop();
  });

  it('[ADLB-07] unrecognized reads for the whole lease end the run once, before the lease ends and not before the margin (exceptional)', async () => {
    const r = seeded();
    const ends: BeatEnd[] = [];
    const endedAt: number[] = [];
    const handle = startBeat(inputOf(r, ends, endedAt));
    for (let each = 0; each < 200; each += 1) r.tracker.failNext('comments', 'unrecognized');
    for (let minute = 0; minute < 31; minute += 1) await pass(r, MIN);
    expect(ends).toHaveLength(1);
    expect(ends[0]?.kind).toBe('ownership-unknown');
    const at = endedAt[0] ?? 0;
    expect(at).toBeLessThan(LEASE_END);
    expect(at).toBeGreaterThanOrEqual(giveUpAt(LEASE_END));
    handle.stop();
  });

  it('[ADLB-08] two lost-credential reads end the run at once (exceptional)', async () => {
    const r = seeded();
    const ends: BeatEnd[] = [];
    const handle = startBeat(inputOf(r, ends));
    r.tracker.failNext('comments', 'credentials-lost');
    r.tracker.failNext('comments', 'credentials-lost');
    await handle.beatNow()({});
    expect(ends).toStrictEqual([]);
    await handle.beatNow()({});
    expect(ends).toStrictEqual([
      { kind: 'ownership-unknown', why: 'ownership-unknown: credentials-lost' },
    ]);
    handle.stop();
  });

  it('[ADLB-09] a beaten lease moves the margin, so a later outage is judged by the new lease (valid)', async () => {
    const r = seeded();
    const ends: BeatEnd[] = [];
    const handle = startBeat(inputOf(r, ends));
    await pass(r, 20 * MIN);
    const beaten = await handle.beatNow()({});
    expect(beaten.kind === 'ok' ? beaten.value.kind : '').toBe('beaten');
    await pass(r, 19 * MIN);
    r.tracker.failNext('comments', 'outage');
    await handle.beatNow()({});
    expect(ends).toStrictEqual([]);
    handle.stop();
  });
});
