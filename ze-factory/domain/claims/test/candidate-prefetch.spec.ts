import { describe, expect, it } from '@rstest/core';
import { ok, op, panic } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { TrackerError } from '@better-effect/zf-model';
import type { IssueSnapshot } from '@better-effect/zf-model';
import { claimForFreeSlots } from '../src/candidates.ts';
import { PREFETCH_LIMIT, prefetchSnapshots } from '../src/candidate-prefetch.ts';
import type { Prefetched } from '../src/candidate-prefetch.ts';
import type { CandidatePorts } from '../src/candidate-ports.ts';
import { tickReads } from '../src/tick-reads.ts';
import { candidateRig, redIssue } from '../src/testkit/candidate-rig.ts';
import type { CandidateRig } from '../src/testkit/candidate-rig.ts';

const NUMBERS = [1, 2, 3, 4, 5, 6, 7, 8];

interface Meter {
  readonly ports: CandidatePorts;
  readonly peak: () => number;
  readonly asked: () => readonly number[];
}

function meter(r: CandidateRig, failing: readonly number[] = []): Meter {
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
  return {
    ports: { ...r.ports, tracker: { ...r.tracker, issue } },
    peak: () => peak,
    asked: () => asked,
  };
}

function rigOf(): CandidateRig {
  return candidateRig({ numbers: NUMBERS, issues: NUMBERS.map((n) => redIssue(n)) });
}

async function prefetch(
  ports: CandidatePorts,
  numbers: readonly number[],
  limit?: number,
): Promise<Prefetched> {
  const lines = numbers.map((number) => ({ number, pull: undefined }));
  const result = await prefetchSnapshots(ports, lines, limit)({});
  if (result.kind !== 'ok') return panic(new Error(`prefetch did not return: ${result.kind}`));
  return result.value;
}

describe('candidate prefetch: unit tests generated from this BDD description: Given the first lines of a pick list, When the walk of a slot starts, Then the snapshots of at most the first five lines are read at once after one query that asks for all of them, a list with no line costs no call, one failed read does not fail the rest, and the walk uses a read that stands instead of reading the line again', () => {
  it('[ADPF-01] five lines are read at once, not one after the other (valid)', async () => {
    const r = rigOf();
    const m = meter(r);
    const found = await prefetch(m.ports, [1, 2, 3, 4, 5]);
    expect(found.size).toBe(PREFETCH_LIMIT);
    expect(m.peak()).toBe(PREFETCH_LIMIT);
    expect([...found.values()].every((read) => read.kind === 'ok')).toBe(true);
  });

  it('[ADPF-02] only the first five lines of a longer list are read, and a smaller limit is kept (valid)', async () => {
    const r = rigOf();
    const m = meter(r);
    const found = await prefetch(m.ports, NUMBERS);
    expect([...found.keys()]).toStrictEqual([1, 2, 3, 4, 5]);
    expect(m.asked()).toHaveLength(5);
    const few = await prefetch(meter(r).ports, NUMBERS, 2);
    expect([...few.keys()]).toStrictEqual([1, 2]);
  });

  it('[ADPF-03] an empty list reads nothing and gives an empty map (invalid)', async () => {
    const r = rigOf();
    const m = meter(r);
    const found = await prefetch(m.ports, []);
    expect(found.size).toBe(0);
    expect(m.asked()).toStrictEqual([]);
  });

  it('[ADPF-04] one failed read marks only its own line as failed (exceptional)', async () => {
    const r = rigOf();
    const m = meter(r, [3]);
    const found = await prefetch(m.ports, [1, 2, 3, 4, 5]);
    expect(found.get(3)?.kind).toBe('failed');
    expect([1, 2, 4, 5].map((n) => found.get(n)?.kind)).toStrictEqual(['ok', 'ok', 'ok', 'ok']);
  });

  it('[ADPF-06] the lines are asked in one query, and a line that the tick holds is not asked again (valid)', async () => {
    const r = rigOf();
    const asked: (readonly number[])[] = [];
    const prefetchOf = (numbers: readonly number[]): Op<void> => {
      asked.push(numbers);
      return async () => Promise.resolve(ok(undefined));
    };
    const ports = { ...r.ports, tracker: { ...r.tracker, prefetch: prefetchOf } };
    const memo = tickReads();
    const lines = [1, 2, 3].map((number) => ({ number, pull: undefined }));
    await prefetchSnapshots(ports, lines.slice(0, 2), 5, memo)({});
    await prefetchSnapshots(ports, lines, 5, memo)({});
    expect(asked).toStrictEqual([[1, 2], [3]]);
  });

  it('[ADPF-05] a tick that claims the first line reads the next lines at once and reads it no more than the claim re-reads it (valid)', async () => {
    const r = rigOf();
    const m = meter(r);
    const result = await claimForFreeSlots(m.ports, { now: r.clock.now(), exclude: [] })({});
    if (result.kind !== 'ok') return panic(new Error(`tick did not return: ${result.kind}`));
    expect(result.value.claimed.map((claimed) => claimed.issue)).toStrictEqual([1]);
    expect(m.asked().filter((n) => n === 1).length).toBeLessThanOrEqual(2);
    expect(m.peak()).toBeGreaterThan(1);
    expect(new Set(m.asked()).size).toBeLessThanOrEqual(PREFETCH_LIMIT);
  });
});
