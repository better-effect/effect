import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { op, panic } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { TrackerError, isoOf } from '@better-effect/zf-model';
import type { IssueSnapshot, SlotRecord, StateError } from '@better-effect/zf-model';
import { sampleSlot, sampleState } from '@better-effect/zf-testkit';
import { claimParallelOf } from '../src/claim-parallel.ts';
import { CLAIM_PASS_LIMIT_MS, SLOT_WALK_LIMIT_MS, claimForFreeSlots } from '../src/candidates.ts';
import type { Shared, SlotWalk } from '../src/candidate-walk.ts';
import type { Claimed, ClaimTick } from '../src/claim-types.ts';
import { tickReads } from '../src/tick-reads.ts';
import { servePool } from '../src/serve-pool.ts';
import type { PoolResult } from '../src/serve-pool.ts';
import { WIP_TEXT, candidateRig, redIssue } from '../src/testkit/candidate-rig.ts';
import { sampleClaimed } from '../src/testkit/sample-claimed.ts';
import type { CandidateRig } from '../src/testkit/candidate-rig.ts';

const REAL_FILE = readFileSync(
  path.join(import.meta.dirname, '../../../../ai-sdlc/common-knowledge/limits.md'),
  'utf8',
);
const WIDE = `${WIP_TEXT}- \`claim-parallel\`: 6. The runner serves at most this many free slots at the same time.\n`;

function slotsOf(count: number): readonly SlotRecord[] {
  return Array.from({ length: count }, (_, index) =>
    sampleSlot({
      slot: `mbp-worker-${String(index + 1)}`,
      agentId: `octo/mbp/w${String(index + 1)}`,
    }),
  );
}

async function sharedOf(extra: Partial<Shared> = {}): Promise<Shared> {
  const r = candidateRig({ numbers: [1], issues: [redIssue(1)] });
  const read = await r.ports.source.board(0)({});
  if (read.kind !== 'ok') return panic(new Error(`board did not return: ${read.kind}`));
  return {
    now: 0,
    board: read.value.board,
    details: read.value.details,
    wip: { 'wip-plan': { kind: 'valid', value: 1 }, 'wip-code': { kind: 'valid', value: 1 } },
    reserved: new Set(),
    reads: tickReads(),
    ...extra,
  };
}

interface Probe {
  readonly serve: (slot: SlotRecord) => Op<SlotWalk, StateError>;
  readonly peak: () => number;
  readonly started: () => readonly string[];
}

function probe(walk: (slot: SlotRecord) => SlotWalk): Probe {
  let inflight = 0;
  let peak = 0;
  const started: string[] = [];
  return {
    serve: (slot) =>
      op<{ errors: StateError }>('probe-serve')(async (ctx) => {
        started.push(slot.slot);
        inflight += 1;
        peak = Math.max(peak, inflight);
        await ctx.sleep(slot.slot === 'mbp-worker-1' ? 20 : 5);
        inflight -= 1;
        return walk(slot);
      }),
    peak: () => peak,
    started: () => started,
  };
}

function claimedOf(slot: SlotRecord): Claimed {
  return sampleClaimed({ slot: slot.slot });
}

async function pool(
  free: readonly SlotRecord[],
  width: number,
  p: Probe,
  extra: { readonly hasRoom?: () => boolean; readonly shared?: Shared } = {},
): Promise<PoolResult> {
  const shared = extra.shared ?? (await sharedOf());
  const result = await servePool(shared, {
    free,
    width,
    hasRoom: extra.hasRoom ?? (() => true),
    serve: p.serve,
  })({});
  if (result.kind !== 'ok') return panic(new Error(`pool did not return: ${result.kind}`));
  return result.value;
}

function peakRig(
  count: number,
  failing: readonly number[] = [],
  slowMs = 0,
): {
  readonly r: CandidateRig;
  readonly peak: () => number;
  readonly asked: () => readonly number[];
} {
  const numbers = Array.from({ length: count }, (_, index) => index + 1);
  const r = candidateRig({
    numbers,
    issues: numbers.map((n) => redIssue(n)),
    limitsText: WIDE,
    state: sampleState({ slots: [...slotsOf(count)] }),
  });
  let inflight = 0;
  let peak = 0;
  const asked: number[] = [];
  const slow = { done: false };
  const issue = (n: number): Op<IssueSnapshot, TrackerError> =>
    op<{ errors: TrackerError }>('metered-issue')(async (ctx) => {
      if (slowMs > 0 && !slow.done) {
        slow.done = true;
        await r.clock.advance(slowMs);
      }
      asked.push(n);
      inflight += 1;
      peak = Math.max(peak, inflight);
      await ctx.sleep(5);
      inflight -= 1;
      if (failing.includes(n)) {
        return ctx.fail(
          new TrackerError({ message: 'down', class: 'outage', status: 502, write: false }),
        );
      }
      return ctx.use(r.tracker.issue(n));
    });
  const ports = { ...r.ports, tracker: { ...r.tracker, issue } };
  return { r: { ...r, ports }, peak: () => peak, asked: () => asked };
}

async function tick(r: CandidateRig): Promise<ClaimTick> {
  const result = await claimForFreeSlots(r.ports, { now: r.clock.now(), exclude: [] })({});
  if (result.kind !== 'ok') return panic(new Error(`tick did not return: ${result.kind}`));
  return result.value;
}

describe('serve pool: unit tests generated from this BDD description: Given the free slots of a claim tick and the limit claim-parallel, When the runner serves the slots, Then it serves up to that many at the same time, each line is taken by one slot only, an outage defers its own slot only, a rate limit or a fatal fault ends the launch of the rest, a slot that is cut does not stop the next slots, the first slot of a pass rotates, a run with a cap on the items serves one after the other, and a missing or bad limit keeps the serial walk', () => {
  it('[ADPQ-01] claim-parallel is read from the limits text with no upper ceiling (valid)', () => {
    expect(claimParallelOf(WIDE, null)).toBe(6);
    expect(claimParallelOf('- `claim-parallel`: 400. Big.\n', null)).toBe(400);
  });

  it('[ADPQ-02] a missing, zero or bad line gives one, and a cap on the items gives one (invalid)', () => {
    expect(claimParallelOf(WIP_TEXT, null)).toBe(1);
    expect(claimParallelOf('- `claim-parallel`: 0. None.\n', null)).toBe(1);
    expect(claimParallelOf('- `claim-parallel`: many. Bad.\n', null)).toBe(1);
    expect(claimParallelOf(WIDE, 5)).toBe(1);
  });

  it('[ADPQ-03] the pool serves up to width slots at once and returns the claimed and idle slots in slot order (valid)', async () => {
    const free = slotsOf(6);
    const p = probe((slot) =>
      slot.slot.endsWith('2') ? { kind: 'none' } : { kind: 'claimed', claimed: claimedOf(slot) },
    );
    const done = await pool(free, 3, p);
    expect(p.peak()).toBe(3);
    expect(done.claimed.map((each) => each.slot)).toStrictEqual([
      'mbp-worker-1',
      'mbp-worker-3',
      'mbp-worker-4',
      'mbp-worker-5',
      'mbp-worker-6',
    ]);
    expect(done.idle).toStrictEqual(['mbp-worker-2']);
    expect(done.terminal).toBeUndefined();
  });

  it('[ADPQ-04] width one serves one slot after the other (valid)', async () => {
    const p = probe((slot) => ({ kind: 'claimed', claimed: claimedOf(slot) }));
    const done = await pool(slotsOf(4), 1, p);
    expect(p.peak()).toBe(1);
    expect(done.claimed).toHaveLength(4);
  });

  it('[ADPQ-05] an outage of one slot defers that slot only, and the pool serves the other slots (exceptional)', async () => {
    const p = probe((slot) =>
      slot.slot === 'mbp-worker-2'
        ? { kind: 'outage', failure: 'outage' }
        : { kind: 'claimed', claimed: claimedOf(slot) },
    );
    const done = await pool(slotsOf(6), 2, p);
    expect(done.terminal).toBeUndefined();
    expect(p.started()).toHaveLength(6);
    expect(done.deferred.map((each) => each.slot)).toStrictEqual(['mbp-worker-2']);
    expect(done.claimed).toHaveLength(5);
    expect(done.left).toStrictEqual([]);
  });

  it('[ADPQ-06] the first terminal result stays when a later one comes (exceptional)', async () => {
    const p = probe((slot) =>
      slot.slot === 'mbp-worker-2'
        ? { kind: 'fatal', fatal: 'credentials-lost' }
        : { kind: 'outage', failure: 'rate-limited' },
    );
    const done = await pool(slotsOf(2), 2, p);
    expect(done.terminal).toStrictEqual({ kind: 'fatal', fatal: 'credentials-lost' });
  });

  it('[ADPQ-07] a cut walk of one slot does not stop the next slots, and an empty room or a stop starts no slot (exceptional)', async () => {
    const cut = probe((slot) =>
      slot.slot === 'mbp-worker-1'
        ? { kind: 'cut' }
        : { kind: 'claimed', claimed: claimedOf(slot) },
    );
    const first = await pool(slotsOf(4), 1, cut);
    expect(cut.started()).toHaveLength(4);
    expect(first.claimed).toHaveLength(3);
    expect(first.left.map((each) => each.slot)).toStrictEqual(['mbp-worker-1']);
    const none = probe(() => ({ kind: 'none' }));
    const closed = await pool(slotsOf(3), 3, none, { hasRoom: () => false });
    expect(none.started()).toStrictEqual([]);
    expect(closed.idle).toStrictEqual([]);
    expect(closed.left).toHaveLength(3);
    const gone = probe(() => ({ kind: 'none' }));
    const stopped = await sharedOf({ keepGoing: () => false });
    await pool(slotsOf(3), 3, gone, { shared: stopped });
    expect(gone.started()).toStrictEqual([]);
  });

  it('[ADPQ-08] each claimed slot is announced when it settles (valid)', async () => {
    const seen: string[] = [];
    const shared = await sharedOf({ onClaimed: (claimed) => seen.push(claimed.slot) });
    const p = probe((slot) => ({ kind: 'claimed', claimed: claimedOf(slot) }));
    await pool(slotsOf(3), 3, p, { shared });
    expect(seen.toSorted((a, b) => a.localeCompare(b))).toStrictEqual([
      'mbp-worker-1',
      'mbp-worker-2',
      'mbp-worker-3',
    ]);
  });

  it('[ADPQ-09] a tick with claim-parallel 6 claims one different line for each slot while the reads overlap (valid)', async () => {
    const { r, peak } = peakRig(6);
    const result = await tick(r);
    expect(result.claimed.map((each) => each.issue).toSorted((a, b) => a - b)).toStrictEqual([
      1, 2, 3, 4, 5, 6,
    ]);
    expect(new Set(result.claimed.map((each) => each.slot)).size).toBe(6);
    expect(peak()).toBeGreaterThan(5);
  });

  it('[ADPQ-10] two slots and one line give one claim, never two (exceptional)', async () => {
    const r = candidateRig({
      numbers: [1],
      issues: [redIssue(1)],
      limitsText: WIDE,
      state: sampleState({ slots: [...slotsOf(2)] }),
    });
    const result = await tick(r);
    expect(result.claimed).toHaveLength(1);
    expect(result.idle).toHaveLength(1);
  });

  it('[ADPQ-11] an outage in one read ends the tick as an outage tick for the slots that did not claim (exceptional)', async () => {
    const { r } = peakRig(4, [1, 2, 3, 4]);
    const result = await tick(r);
    expect(result.boardFailure).toBe('outage');
    expect(result.claimed).toHaveLength(0);
  });

  it('[ADPQ-12] a run with a cap on the items serves one slot after the other and stops at the cap (exceptional)', async () => {
    const numbers = [1, 2, 3, 4];
    const base = sampleState({ slots: [...slotsOf(4)] });
    const r = candidateRig({
      numbers,
      issues: numbers.map((n) => redIssue(n)),
      limitsText: WIDE,
      state: {
        ...base,
        caps: { ...base.caps, maxItems: 2 },
        counters: { ...base.counters, runs: 1 },
      },
    });
    const result = await tick(r);
    expect(result.claimed.length).toBeLessThanOrEqual(1);
  });

  it('[ADPQ-13] the real limits file gives a width above one (valid)', () => {
    expect(claimParallelOf(REAL_FILE, null)).toBeGreaterThan(1);
  });

  it('[ADPQ-14] a rate limit stops the launch of the slots that did not start, and a fatal fault that comes later replaces it (exceptional)', async () => {
    const limited = probe((slot) =>
      slot.slot === 'mbp-worker-2'
        ? { kind: 'outage', failure: 'rate-limited' }
        : { kind: 'claimed', claimed: claimedOf(slot) },
    );
    const done = await pool(slotsOf(6), 2, limited);
    expect(done.terminal).toStrictEqual({ kind: 'outage', failure: 'rate-limited' });
    expect(limited.started()).toStrictEqual(['mbp-worker-1', 'mbp-worker-2']);
    expect(done.claimed.map((each) => each.slot)).toStrictEqual(['mbp-worker-1']);
    expect(done.left).toHaveLength(4);
    const both = probe((slot) =>
      slot.slot === 'mbp-worker-1'
        ? { kind: 'fatal', fatal: 'credentials-lost' }
        : { kind: 'outage', failure: 'rate-limited' },
    );
    const worse = await pool(slotsOf(2), 2, both);
    expect(worse.terminal).toStrictEqual({ kind: 'fatal', fatal: 'credentials-lost' });
  });

  it('[ADPQ-15] [regression] one pass serves 22 free slots when the board has 22 lines (valid)', async () => {
    const { r } = peakRig(22);
    const result = await tick(r);
    expect(new Set(result.claimed.map((each) => each.slot)).size).toBe(22);
    expect(new Set(result.claimed.map((each) => each.issue)).size).toBe(22);
    expect(result.boardFailure).toBeUndefined();
  });

  it('[ADPQ-16] [regression] a first slot that uses up its five minutes is cut alone: the last slots are still served, and the next pass starts at the cut slot (exceptional)', async () => {
    const { r } = peakRig(4, [], SLOT_WALK_LIMIT_MS + 1000);
    const serial = { ...r, ports: { ...r.ports, limitsText: WIP_TEXT } };
    const result = await tick(serial);
    expect(result.claimed.map((each) => each.slot)).toStrictEqual([
      'mbp-worker-2',
      'mbp-worker-3',
      'mbp-worker-4',
    ]);
    expect(r.cell.get().slots[0]?.nextPickAt).toBeNull();
    expect(r.memory.rotation.from).toBe('mbp-worker-1');
  });

  it('[ADPQ-17] [regression] an outage in the read of one slot defers that slot for the breaker wait, and the other slots claim in the same pass (exceptional)', async () => {
    const { r } = peakRig(4, [1]);
    const now = r.clock.now();
    const result = await tick(r);
    expect(result.claimed.map((each) => each.issue).toSorted((a, b) => a - b)).toStrictEqual([
      2, 3, 4,
    ]);
    expect(result.boardFailure).toBeUndefined();
    const waits = r.cell.get().slots.filter((slot) => slot.run === null);
    expect(waits.map((slot) => slot.nextPickAt)).toStrictEqual([
      isoOf(now + r.ports.limits.breaker),
    ]);
  });

  it('[ADPQ-19] [regression] a pass that is over its ten minutes starts no new slot walk: the slots that did not start keep no wait, and the next pass starts at the first of them (exceptional)', async () => {
    const { r } = peakRig(4, [], CLAIM_PASS_LIMIT_MS + 1000);
    const serial = { ...r, ports: { ...r.ports, limitsText: WIP_TEXT } };
    const result = await tick(serial);
    expect(result.claimed).toStrictEqual([]);
    expect(result.idle).toStrictEqual([]);
    expect(result.boardFailure).toBeUndefined();
    expect(r.cell.get().slots.map((slot) => slot.nextPickAt)).toStrictEqual([
      null,
      null,
      null,
      null,
    ]);
    expect(r.memory.rotation.from).toBe('mbp-worker-1');
  });

  it('[ADPQ-20] [regression] the breaker wait of a deferred slot starts at the time the pass ends, not at the time it started (exceptional)', async () => {
    const { r } = peakRig(4, [1], 60_000);
    const now = r.clock.now();
    const result = await claimForFreeSlots(r.ports, { now, exclude: [] })({});
    expect(result.kind).toBe('ok');
    const waits = r.cell.get().slots.filter((slot) => slot.run === null);
    expect(waits.map((slot) => slot.nextPickAt)).toStrictEqual([
      isoOf(now + 60_000 + r.ports.limits.breaker),
    ]);
  });

  it('[ADPQ-18] [regression] the slot that a pass serves first moves on by one slot with each full pass (valid)', async () => {
    const order: string[] = [];
    const base = candidateRig({
      numbers: [],
      issues: [],
      state: sampleState({ slots: [...slotsOf(3)] }),
    });
    const r: CandidateRig = {
      ...base,
      ports: {
        ...base.ports,
        slotStates: (slot) => {
          order.push(slot);
          return undefined;
        },
      },
    };
    const firsts: (string | undefined)[] = [];
    for (let pass = 0; pass < 4; pass += 1) {
      order.length = 0;
      const result = await tick(r);
      expect(result.idle).toHaveLength(3);
      firsts.push(order[0]);
      await r.clock.advance(r.ports.limits.pickWait);
    }
    expect(firsts).toStrictEqual(['mbp-worker-1', 'mbp-worker-2', 'mbp-worker-3', 'mbp-worker-1']);
  });
});
