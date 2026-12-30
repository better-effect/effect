import { describe, expect, it } from '@rstest/core';
import { ok } from '@better-effect/kernel';
import type { BeatHandle } from '@better-effect/zf-claims';
import { newMemory } from '../src/loop-context.ts';
import { ownershipNow, ownershipOf } from '../src/loop-owner.ts';

type Status = ReturnType<BeatHandle['ownership']>;

function beatOf(
  first: Status,
  after: Status,
): { readonly beat: BeatHandle; readonly beats: () => number } {
  let status = first;
  let beats = 0;
  const beat: BeatHandle = {
    beatNow: () => async () => {
      beats += 1;
      status = after;
      return Promise.resolve(ok({ kind: 'beaten' as const, leaseUntil: '2026-12-24T05:00:00Z' }));
    },
    hold: (work) => work,
    ownership: () => status,
    stop: () => undefined,
  };
  return { beat, beats: () => beats };
}

async function now(memory: ReturnType<typeof newMemory>, recheck: boolean): Promise<string> {
  const result = await ownershipNow(memory, 'hd-worker-6', recheck)({});
  return result.kind === 'ok' ? result.value : result.kind;
}

describe('the ownership before a send: unit tests generated from this BDD description: Given a slot whose beat may know or not know the ownership of its run, When the loop sends an order or a follow-up, Then an unknown ownership is read again once with a fresh beat before the send is held, a known ownership sends no extra read, a slot with no beat stays unknown, and a held follow-up does not read again on each tick', () => {
  it('[OWN-01] an unknown ownership is read again once, and a verified answer lets the send go (valid)', async () => {
    const memory = newMemory();
    const { beat, beats } = beatOf('unknown', 'verified');
    memory.beats.set('hd-worker-6', beat);
    expect(await now(memory, true)).toBe('own');
    expect(beats()).toBe(1);
  });

  it('[OWN-02] a known ownership sends no extra beat, and a lost one stays lost (valid)', async () => {
    const memory = newMemory();
    const own = beatOf('verified', 'verified');
    memory.beats.set('hd-worker-6', own.beat);
    expect(await now(memory, true)).toBe('own');
    expect(own.beats()).toBe(0);
    memory.beats.set('hd-worker-6', beatOf('lost', 'lost').beat);
    expect(await now(memory, true)).toBe('lost');
  });

  it('[OWN-03] no recheck for a held follow-up, and a slot with no beat stays unknown (invalid)', async () => {
    const memory = newMemory();
    const { beat, beats } = beatOf('unknown', 'verified');
    memory.beats.set('hd-worker-6', beat);
    expect(await now(memory, false)).toBe('unknown');
    expect(beats()).toBe(0);
    expect(ownershipOf(newMemory(), 'hd-worker-6')).toBe('unknown');
    expect(await now(newMemory(), true)).toBe('unknown');
  });

  it('[OWN-04] a recheck that still cannot read keeps the ownership unknown, so the send is held (exceptional)', async () => {
    const memory = newMemory();
    const { beat, beats } = beatOf('unknown', 'unknown');
    memory.beats.set('hd-worker-6', beat);
    expect(await now(memory, true)).toBe('unknown');
    expect(beats()).toBe(1);
  });
});
