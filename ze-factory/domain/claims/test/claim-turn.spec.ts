import { describe, expect, it } from '@rstest/core';
import { op, panic, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { claimTurns } from '../src/claim-turn.ts';
import type { ClaimTurns } from '../src/claim-turn.ts';

interface Walk {
  readonly kind: 'claimed' | 'outage' | 'cut';
}

const OPEN = Object.freeze({
  refuses: (): Walk | undefined => undefined,
  shuts: (walked: Walk) => walked.kind === 'outage',
});

function counted(kind: Walk['kind'], seen: { now: number; peak: number; ran: number }): Op<Walk> {
  return op('test-turn')(async (ctx) => {
    seen.now += 1;
    seen.ran += 1;
    seen.peak = Math.max(seen.peak, seen.now);
    await ctx.sleep(1);
    seen.now -= 1;
    return { kind };
  });
}

async function kindsOf(works: readonly Op<Walk>[]): Promise<readonly string[]> {
  const results = await Promise.all(works.map(async (work) => run(work)));
  return results.map((result) => (result.kind === 'ok' ? result.value.kind : result.kind));
}

function refusesWhenShut(turns: ClaimTurns): typeof OPEN {
  return { ...OPEN, refuses: () => (turns.shut() ? { kind: 'cut' } : undefined) };
}

describe('claim turns: unit tests generated from this BDD description: Given a width and claims that want to write, When they take their turns, Then at most that many write at one time and each of them runs (CTU-01), a width of 0 has no queue (CTU-02), a claim that finds the tracker shut stops each claim behind it before it writes (CTU-03), and a claim that breaks gives its turn back (CTU-04), and turns that slow down let the claims in work end and then go one at a time (CTU-05)', () => {
  it('[CTU-01] ten claims with width 3 all run, at most three at one time (valid)', async () => {
    const turns = claimTurns(3);
    const seen = { now: 0, peak: 0, ran: 0 };
    const works = Array.from({ length: 10 }, () => turns.take(counted('claimed', seen), OPEN));
    expect(new Set(await kindsOf(works))).toStrictEqual(new Set(['claimed']));
    expect([seen.ran, seen.peak]).toStrictEqual([10, 3]);
  });

  it('[CTU-02] width 0 runs all claims at one time, as before (valid)', async () => {
    const turns = claimTurns(0);
    const seen = { now: 0, peak: 0, ran: 0 };
    await kindsOf(Array.from({ length: 10 }, () => turns.take(counted('claimed', seen), OPEN)));
    expect(seen.peak).toBe(10);
  });

  it('[CTU-03] after an outage no waiting claim writes (invalid)', async () => {
    const turns = claimTurns(1);
    const seen = { now: 0, peak: 0, ran: 0 };
    const input = refusesWhenShut(turns);
    const works = Array.from({ length: 5 }, () => turns.take(counted('outage', seen), input));
    expect(await kindsOf(works)).toStrictEqual(['outage', 'cut', 'cut', 'cut', 'cut']);
    expect(seen.ran).toBe(1);
  });

  it('[CTU-05] after a slow down the claims in work end and each later claim runs alone (valid)', async () => {
    const turns = claimTurns(3);
    const seen = { now: 0, peak: 0, ran: 0 };
    const first = Array.from({ length: 3 }, () => turns.take(counted('claimed', seen), OPEN));
    const later = { now: 0, peak: 0, ran: 0 };
    const rest = Array.from({ length: 6 }, () => turns.take(counted('claimed', later), OPEN));
    const all = kindsOf([...first, ...rest]);
    turns.slow();
    expect(new Set(await all)).toStrictEqual(new Set(['claimed']));
    expect([seen.peak, later.ran, later.peak]).toStrictEqual([3, 6, 1]);
  });

  it('[CTU-04] a claim that breaks ends as a defect and the next claim still gets its turn (exceptional)', async () => {
    const turns = claimTurns(1);
    const seen = { now: 0, peak: 0, ran: 0 };
    const broken = op('test-broken')(async (ctx): Promise<Walk> => {
      await ctx.sleep(0);
      return panic(new Error('broken'));
    });
    const kinds = await kindsOf([
      turns.take(broken, OPEN),
      turns.take(counted('claimed', seen), OPEN),
    ]);
    expect(kinds).toStrictEqual(['defect', 'claimed']);
  });
});
