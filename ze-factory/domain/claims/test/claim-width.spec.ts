import { describe, expect, it } from '@rstest/core';
import { op, panic } from '@better-effect/kernel';
import { NO_LIMIT, TrackerError } from '@better-effect/zf-model';
import { newestOf } from '@better-effect/zf-process-rules';
import { sampleSlot, sampleState } from '@better-effect/zf-testkit';
import { claimForFreeSlots } from '../src/candidates.ts';
import type { CandidatePorts } from '../src/candidates.ts';
import { markersOf } from '../src/claim-io.ts';
import { slotWidthOf } from '../src/claim-parallel.ts';
import type { ClaimTick } from '../src/claim-types.ts';
import { WIP_TEXT, candidateRig, redIssue } from '../src/testkit/candidate-rig.ts';
import type { CandidateRig } from '../src/testkit/candidate-rig.ts';

const COUNT = 8;
const NUMBERS: readonly number[] = Array.from({ length: COUNT }, (_, index) => index + 1);
const SLOW_EVENT = 'claim-pass-slowed';

interface Metered {
  readonly r: CandidateRig;
  readonly peak: () => number;
  readonly peakAfterLimit: () => number;
}

interface Asked {
  readonly walk: Partial<CandidatePorts>;
  readonly limitAt?: number;
  readonly refused?: 'lane';
}

function limitError(refused: Asked['refused']): TrackerError {
  return new TrackerError({
    message: 'secondary rate limit',
    class: 'rate-limited',
    status: 403,
    write: true,
    retryAfterMs: 5,
    ...(refused === undefined ? {} : { refused }),
  });
}

function metered({ walk, limitAt, refused }: Asked): Metered {
  const r = candidateRig({
    numbers: NUMBERS,
    issues: NUMBERS.map((n) => redIssue(n)),
    limitsText: WIP_TEXT,
    state: sampleState({
      slots: NUMBERS.map((n) =>
        sampleSlot({ slot: `mbp-worker-${String(n)}`, agentId: `octo/mbp/w${String(n)}` }),
      ),
    }),
  });
  const writing = new Set<string>();
  const after = new Set<string>();
  let [peak, peakAfter, creates] = [0, 0, 0];
  let isLimited = false;
  const createRef: CandidatePorts['tracker']['createRef'] = (ref, sha, places) =>
    op<{ errors: TrackerError }>('metered-create')(async (ctx) => {
      creates += 1;
      const isRefused = creates === limitAt;
      const key = ref.slice(ref.lastIndexOf('-') + 1);
      writing.add(key);
      if (isLimited) after.add(key);
      peak = Math.max(peak, writing.size);
      peakAfter = Math.max(peakAfter, after.size);
      await ctx.sleep(5);
      if (!isRefused) return ctx.use(r.tracker.createRef(ref, sha, places));
      isLimited = true;
      return ctx.fail(limitError(refused));
    });
  const postComment: CandidatePorts['tracker']['postComment'] = (issue, body) =>
    op<{ errors: TrackerError }>('metered-post')(async (ctx) => {
      await ctx.sleep(5);
      const made = await ctx.use(r.tracker.postComment(issue, body));
      writing.delete(String(issue));
      after.delete(String(issue));
      return made;
    });
  const tracker = { ...r.tracker, createRef, postComment };
  const clock = { ...r.ports.clock, sleep: async (): Promise<void> => Promise.resolve() };
  const ports = { ...r.ports, clock, laneWaitMs: 60_000, stopOnLimit: true, ...walk, tracker };
  return { r: { ...r, ports }, peak: () => peak, peakAfterLimit: () => peakAfter };
}

async function tick(r: CandidateRig): Promise<ClaimTick> {
  const result = await claimForFreeSlots(r.ports, { now: r.clock.now(), exclude: [] })({});
  if (result.kind !== 'ok') return panic(new Error(`tick did not return: ${result.kind}`));
  return result.value;
}

function slowEvents(r: CandidateRig): readonly unknown[] {
  return r.log.events.filter((each) => each.event === SLOW_EVENT).map((each) => each.detail);
}

function issuesOf(done: ClaimTick): readonly number[] {
  return done.claimed.map((each) => each.issue).toSorted((a, b) => a - b);
}

describe('claim width: unit tests generated from this BDD description: Given eight free slots and eight lines, When the claim pass runs, Then with parallelClaims at most that many claims are made at the same time (CPW-01), each claim has its own line, its own ref and the newest marker, and reads both back (CPW-02), a rate limit leaves one claim at a time for the rest of the pass and drops no claim (CPW-03), also when the write lane refuses it (CPW-04), without the key the width and the pass after a limit are as before (CPW-05), a smaller writeWidth still holds (CPW-06), and the key never widens the limit claim-parallel or a run with a cap on the items (CPW-07)', () => {
  it('[CPW-01] parallelClaims 3 makes three claims at the same time and never four (valid)', async () => {
    const m = metered({ walk: { parallelClaims: 3 } });
    expect(issuesOf(await tick(m.r))).toStrictEqual(NUMBERS);
    expect(m.peak()).toBe(3);
    expect(slowEvents(m.r)).toStrictEqual([]);
  });

  it('[CPW-02] two claims of one pass never take one item, and each reads its marker and its ref back (valid)', async () => {
    const m = metered({ walk: { parallelClaims: 4 } });
    const done = await tick(m.r);
    expect(issuesOf(done)).toStrictEqual(NUMBERS);
    expect(new Set(done.claimed.map((each) => each.slot)).size).toBe(COUNT);
    expect(new Set(m.r.tracker.refs()).size).toBe(COUNT);
    for (const each of done.claimed) {
      const { calls } = m.r.tracker;
      const posted = calls.findIndex(
        (call) => call.method === 'postComment' && call.args[0] === each.issue,
      );
      const back = calls.slice(posted + 1);
      expect(back.some((call) => call.method === 'comments' && call.args[0] === each.issue)).toBe(
        true,
      );
      expect(back.some((call) => call.method === 'claimRefs')).toBe(true);
      const newest = newestOf(markersOf(m.r.tracker.commentsOf(each.issue)));
      expect(newest?.kind === 'claim' ? newest.run : undefined).toBe(each.runId);
    }
  });

  it('[CPW-03] a rate limit on one claim leaves one claim at a time and every slot still claims (exceptional)', async () => {
    const m = metered({ walk: { parallelClaims: 3 }, limitAt: 3 });
    expect(issuesOf(await tick(m.r))).toStrictEqual(NUMBERS);
    expect([m.peak(), m.peakAfterLimit()]).toStrictEqual([3, 1]);
    expect(slowEvents(m.r)).toStrictEqual([{ from: 3, to: 1 }]);
  });

  it('[CPW-04] a refusal of the write lane slows the pass too (exceptional)', async () => {
    const m = metered({ walk: { parallelClaims: 3 }, limitAt: 3, refused: 'lane' });
    expect(issuesOf(await tick(m.r))).toStrictEqual(NUMBERS);
    expect([m.peak(), m.peakAfterLimit()]).toStrictEqual([3, 1]);
    expect(slowEvents(m.r)).toHaveLength(1);
  });

  it('[CPW-05] without the key, or with 0, the pass keeps its width and a limit does not slow it (invalid)', async () => {
    for (const walk of [{ writeWidth: 3 }, { writeWidth: 3, parallelClaims: 0 }]) {
      const m = metered({ walk, limitAt: 3 });
      expect(issuesOf(await tick(m.r))).toStrictEqual(NUMBERS);
      expect(m.peak()).toBe(3);
      expect(m.peakAfterLimit()).toBeGreaterThan(1);
      expect(slowEvents(m.r)).toStrictEqual([]);
    }
  });

  it('[CPW-06] the smaller of writeWidth and parallelClaims holds for the writes (valid)', async () => {
    const m = metered({ walk: { parallelClaims: 5, writeWidth: 2 } });
    expect(issuesOf(await tick(m.r))).toStrictEqual(NUMBERS);
    expect(m.peak()).toBe(2);
  });

  it('[CPW-07] the key only narrows the count of slots that the pass serves at once (valid, invalid)', () => {
    const wide = { limitsText: WIP_TEXT };
    const two = { limitsText: '- `claim-parallel`: 2. The slots at once.\n' };
    expect(slotWidthOf(wide, null)).toBe(NO_LIMIT);
    expect(slotWidthOf({ ...wide, parallelClaims: 0 }, null)).toBe(NO_LIMIT);
    expect(slotWidthOf({ ...wide, parallelClaims: 5 }, null)).toBe(5);
    expect(slotWidthOf({ ...two, parallelClaims: 5 }, null)).toBe(2);
    expect(slotWidthOf({ ...wide, parallelClaims: 5 }, 9)).toBe(1);
  });
});
