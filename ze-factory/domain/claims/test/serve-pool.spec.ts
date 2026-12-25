import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { op, panic } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { TrackerError } from '@better-effect/zf-model';
import type { IssueSnapshot, SlotRecord, StateError } from '@better-effect/zf-model';
import { sampleSlot, sampleState } from '@better-effect/zf-testkit';
import { NO_LIMIT } from '@better-effect/zf-process-rules';
import { claimParallelOf } from '../src/claim-parallel.ts';
import { claimForFreeSlots } from '../src/candidates.ts';
import type { Shared, SlotWalk } from '../src/candidate-walk.ts';
import { flowStateOf } from '../src/flow-cap.ts';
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
    flow: flowStateOf(read.value.board),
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
  limitsText: string = WIDE,
): {
  readonly r: CandidateRig;
  readonly peak: () => number;
  readonly asked: () => readonly number[];
} {
  const numbers = Array.from({ length: count }, (_, index) => index + 1);
  const r = candidateRig({
    numbers,
    issues: numbers.map((n) => redIssue(n)),
    limitsText,
    state: sampleState({ slots: [...slotsOf(count)] }),
  });
  let inflight = 0;
  let peak = 0;
  const asked: number[] = [];
  const issue = (n: number): Op<IssueSnapshot, TrackerError> =>
    op<{ errors: TrackerError }>('metered-issue')(async (ctx) => {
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

describe('serve pool: unit tests generated from this BDD description: Given the free slots of a claim tick and the limit claim-parallel, When the runner serves the slots, Then it serves up to that many at the same time, each line is taken by one slot only, a stop by an outage or a fatal fault ends the launch of the rest, a run with a cap on the items serves one after the other, a missing or bad limit keeps the serial walk, and the word off serves all free slots at the same time', () => {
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

  it('[ADPQ-14] the word off serves every free slot at the same time, and a cap on the items still gives one (valid, invalid)', async () => {
    const off = '- `claim-parallel`: off. Every free slot at once.\n';
    expect(claimParallelOf(off, null)).toBe(NO_LIMIT);
    expect(claimParallelOf(off, 5)).toBe(1);
    const { r, peak } = peakRig(8, [], `${WIP_TEXT}${off}`);
    await tick(r);
    expect(peak()).toBe(8);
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

  it('[ADPQ-05] an outage stops the launch of the slots that did not start and keeps the claims made (exceptional)', async () => {
    const p = probe((slot) =>
      slot.slot === 'mbp-worker-2'
        ? { kind: 'outage', failure: 'outage' }
        : { kind: 'claimed', claimed: claimedOf(slot) },
    );
    const done = await pool(slotsOf(6), 2, p);
    expect(done.terminal).toStrictEqual({ kind: 'outage', failure: 'outage' });
    expect(p.started()).toStrictEqual(['mbp-worker-1', 'mbp-worker-2']);
    expect(done.claimed.map((each) => each.slot)).toStrictEqual(['mbp-worker-1']);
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

  it('[ADPQ-07] a cut walk or an empty room starts no more slots (exceptional)', async () => {
    const cut = probe(() => ({ kind: 'cut' }));
    const first = await pool(slotsOf(4), 1, cut);
    expect(cut.started()).toStrictEqual(['mbp-worker-1']);
    expect(first.claimed).toHaveLength(0);
    const none = probe(() => ({ kind: 'none' }));
    const closed = await pool(slotsOf(3), 3, none, { hasRoom: () => false });
    expect(none.started()).toStrictEqual([]);
    expect(closed.idle).toStrictEqual([]);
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
});
