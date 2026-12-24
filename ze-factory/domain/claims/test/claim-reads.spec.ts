import { describe, expect, it } from '@rstest/core';
import { op, panic } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { TrackerError } from '@better-effect/zf-model';
import { claimLine } from '@better-effect/zf-process-rules';
import { readAfterPost, ownMarkerIsUntrusted } from '../src/claim-after.ts';
import { claimItem } from '../src/claim.ts';
import type { ClaimInput, ClaimResult } from '../src/claim.ts';
import { readFresh } from '../src/claim-start.ts';
import { createCandidateMemory } from '../src/candidate-ports.ts';
import { MAIN_HEAD_FRESH_MS, mainHeadOf } from '../src/main-head.ts';
import { WORKER, rig } from '../src/testkit/claim-rig.ts';
import type { Rig } from '../src/testkit/claim-rig.ts';
import {
  SAMPLE_SLOT,
  SAMPLE_SHA,
  sampleIssue,
  samplePull,
  sampleSnapshot,
} from '@better-effect/zf-testkit';
import type { ClaimPorts } from '../src/claim-io.ts';

const ISSUE = 7;

function input(patch: Partial<ClaimInput> = {}): ClaimInput {
  return {
    slot: SAMPLE_SLOT,
    worker: WORKER,
    issue: ISSUE,
    state: 'red',
    pull: undefined,
    mode: 'fresh',
    seenClaimId: undefined,
    independence: null,
    snapshot: sampleSnapshot(),
    ...patch,
  };
}

function rigOf(): Rig {
  const r = rig({
    issues: [sampleIssue({ number: ISSUE, labels: ['stage:red'] })],
    pulls: [samplePull(5)],
  });
  return { ...r, ports: { ...r.ports, mainHead: createCandidateMemory().mainHead } };
}

function headCalls(r: Rig): number {
  return r.git.calls.filter((call) => call.method === 'remoteHead').length;
}

interface Peak {
  readonly ports: ClaimPorts;
  readonly peak: () => number;
}

function peaked(r: Rig): Peak {
  let inflight = 0;
  let peak = 0;
  const slow =
    <A, Args extends readonly unknown[]>(make: (...args: Args) => Op<A, TrackerError>) =>
    (...args: Args): Op<A, TrackerError> =>
      op<{ errors: TrackerError }>('slow-read')(async (ctx) => {
        inflight += 1;
        peak = Math.max(peak, inflight);
        await ctx.sleep(5);
        inflight -= 1;
        return ctx.use(make(...args));
      });
  const t = r.tracker;
  const tracker = {
    ...t,
    issue: slow(t.issue),
    comments: slow(t.comments),
    pull: slow(t.pull),
    assign: slow(t.assign),
    claimRefs: slow(t.claimRefs),
  };
  return { ports: { ...r.ports, tracker }, peak: () => peak };
}

async function claimed(ports: ClaimPorts): Promise<ClaimResult> {
  const result = await claimItem(ports, input())({});
  if (result.kind !== 'ok') return panic(new Error(`claimItem did not return: ${result.kind}`));
  return result.value;
}

describe('claim reads: unit tests generated from this BDD description: Given a claim of an item, When the runner reads the head of main and the fresh item, Then the head of main is read once for the claims of 30 seconds, the fresh reads and the reads after the post run at the same time, and a failure keeps its old meaning', () => {
  it('[ADCT-01] two claims in one half minute read the head of main once (valid)', async () => {
    const r = rigOf();
    await mainHeadOf(r.ports)({});
    const second = await mainHeadOf(r.ports)({});
    expect(second).toStrictEqual({ kind: 'ok', value: SAMPLE_SHA });
    expect(headCalls(r)).toBe(1);
  });

  it('[ADCT-02] two reads at the same moment share one call (valid)', async () => {
    const r = rigOf();
    const both = await Promise.all([mainHeadOf(r.ports)({}), mainHeadOf(r.ports)({})]);
    expect(both.map((each) => (each.kind === 'ok' ? each.value : each.kind))).toStrictEqual([
      SAMPLE_SHA,
      SAMPLE_SHA,
    ]);
    expect(headCalls(r)).toBe(1);
  });

  it('[ADCT-03] a head older than the fresh time is read again (exceptional)', async () => {
    const r = rigOf();
    await mainHeadOf(r.ports)({});
    await r.clock.advance(MAIN_HEAD_FRESH_MS + 1);
    await mainHeadOf(r.ports)({});
    expect(headCalls(r)).toBe(2);
  });

  it('[ADCT-04] a failed read is not kept, and the next claim reads again (exceptional)', async () => {
    const r = rigOf();
    r.git.failNext('remoteHead', 'offline');
    const first = await mainHeadOf(r.ports)({});
    expect(first).toStrictEqual({ kind: 'ok', value: undefined });
    const next = await mainHeadOf(r.ports)({});
    expect(next).toStrictEqual({ kind: 'ok', value: SAMPLE_SHA });
    expect(headCalls(r)).toBe(2);
  });

  it('[ADCT-05] the fresh item, comments and pull are read at once and the head sha comes from the pull (valid)', async () => {
    const m = peaked(rigOf());
    const done = await readFresh(m.ports, input({ pull: 5 }))({});
    expect(done.kind === 'ok' && done.value.ok ? done.value.value.headSha : undefined).toBe(
      samplePull(5).headSha,
    );
    expect(m.peak()).toBe(3);
  });

  it('[ADCT-06] with no pull only two reads are made, and the head sha is undefined (valid)', async () => {
    const m = peaked(rigOf());
    const done = await readFresh(m.ports, input())({});
    expect(done.kind === 'ok' && done.value.ok ? done.value.value.headSha : 'x').toBeUndefined();
    expect(m.peak()).toBe(2);
  });

  it('[ADCT-07] a failed read names its error in the old order: issue first, then comments, then the pull (invalid)', async () => {
    const r = rigOf();
    r.tracker.failNext('comments', 'permission-denied');
    r.tracker.failNext('pull', 'permission-denied');
    const done = await readFresh(r.ports, input({ pull: 5 }))({});
    expect(done.kind === 'ok' && !done.value.ok ? done.value.error.message : '').toContain(
      'comments',
    );
    const only = rigOf();
    only.tracker.failNext('pull', 'permission-denied');
    const second = await readFresh(only.ports, input({ pull: 5 }))({});
    expect(second.kind === 'ok' && !second.value.ok ? second.value.error.message : '').toContain(
      'pull',
    );
  });

  it('[ADCT-08] the assign, the comments and the refs after the post are read at once (valid)', async () => {
    const m = peaked(rigOf());
    const read = await readAfterPost(m.ports, sampleIssue({ number: ISSUE }))({});
    expect(read.kind === 'ok' ? read.value.assigned : false).toBe(true);
    expect(m.peak()).toBe(3);
  });

  it('[ADCT-09] a failed assign does not fail the claim and is logged as assign-failed (exceptional)', async () => {
    const r = rigOf();
    r.tracker.failNext('assign', 'permission-denied');
    const result = await claimed(r.ports);
    expect(result.kind).toBe('claimed');
    expect(r.log.events.map((event) => event.event)).toContain('assign-failed');
  });

  it('[ADCT-10] ownMarkerIsUntrusted is true only for the own comment read as untrusted, and false when the read failed (valid, invalid)', () => {
    const own = { id: 9, trusted: false };
    const make = (list: readonly { id: number; trusted: boolean }[]) => ({
      ok: true as const,
      value: list.map((each) => ({
        id: each.id,
        url: '',
        author: 'octo',
        createdAt: '',
        updatedAt: '',
        body: claimLine({
          stage: 'red',
          worker: 'a',
          model: 'm',
          leaseUntil: 'x',
          step: 's',
          head: undefined,
          run: 'r',
        }),
        trusted: each.trusted,
      })),
    });
    expect(ownMarkerIsUntrusted(make([own]), 9)).toBe(true);
    expect(ownMarkerIsUntrusted(make([{ id: 9, trusted: true }]), 9)).toBe(false);
    expect(ownMarkerIsUntrusted(make([own]), 10)).toBe(false);
    const down = new TrackerError({ message: 'down', class: 'outage', status: 502, write: false });
    expect(ownMarkerIsUntrusted({ ok: false, error: down }, 9)).toBe(false);
  });

  it('[ADCT-12] with no mainHead memory in the ports every claim reads the head of main (valid)', async () => {
    const r = rig({ issues: [sampleIssue({ number: ISSUE, labels: ['stage:red'] })] });
    await mainHeadOf(r.ports)({});
    await mainHeadOf(r.ports)({});
    expect(headCalls(r)).toBe(2);
  });

  it('[ADCT-11] a claim that the head of main cannot be read for is rejected as before (exceptional)', async () => {
    const r = rigOf();
    r.git.failNext('remoteHead', 'offline');
    const result = await claimed(r.ports);
    expect(result).toStrictEqual({ kind: 'rejected', code: 'unknown', why: 'no sha of main' });
  });
});
