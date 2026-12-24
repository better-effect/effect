import { describe, expect, it } from '@rstest/core';
import { panic } from '@better-effect/kernel';
import { claimForFreeSlots } from '../src/candidates.ts';
import type { ClaimTick } from '../src/claim-types.ts';
import { candidateRig } from '../src/testkit/candidate-rig.ts';
import type { CandidateRig } from '../src/testkit/candidate-rig.ts';
import { PICK_WAIT_MS } from '@better-effect/zf-model';
import { SAMPLE_SLOT } from '@better-effect/zf-testkit';

async function tick(r: CandidateRig): Promise<ClaimTick> {
  const result = await claimForFreeSlots(r.ports, { now: r.clock.now(), exclude: [] })({});
  if (result.kind !== 'ok')
    return panic(new Error(`claimForFreeSlots did not return: ${result.kind}`));
  return result.value;
}

function sessionOf(r: CandidateRig): string | undefined {
  return r.cell.get().slots.find((each) => each.slot === SAMPLE_SLOT)?.session.state;
}

function goneEvents(r: CandidateRig): number {
  return r.log.events.filter((event) => event.event === 'free-slot-terminal-gone').length;
}

describe('free-slot-gone: unit tests generated from this BDD description: Given a free worker slot whose terminal the session host no longer knows, When the claim tick reads the foreground of the slot, Then the session of the slot becomes not-started so the free-slot step reopens the terminal, one event says so, and the next tick does not say it again; and Given another host error, When the tick reads the host, Then the slot stays as it is and one warning per slot is logged until the host answers again; and Given a healthy idle shell, When the tick runs, Then the slot is free as before', () => {
  it('[ADFG-01] a free slot whose terminal is gone gets the session not-started and one event, once (valid)', async () => {
    const r = candidateRig();
    r.core.endTerminal(SAMPLE_SLOT, undefined);
    const first = await tick(r);
    expect(first.claimed).toStrictEqual([]);
    expect(sessionOf(r)).toBe('not-started');
    expect(r.cell.get().slots[0]?.session.clearedAt).toBeNull();
    const events = r.log.events.filter((event) => event.event === 'free-slot-terminal-gone');
    expect(events).toStrictEqual([
      { slot: SAMPLE_SLOT, event: 'free-slot-terminal-gone', detail: { code: 'not_found' } },
    ]);
    await tick(r);
    expect(goneEvents(r)).toBe(1);
    expect(r.reads.count).toBe(0);
  });

  it('[ADFG-02] a finished terminal answer is treated as gone as well (valid)', async () => {
    const r = candidateRig();
    r.core.exitHarness(SAMPLE_SLOT);
    r.core.failNext('foreground', 'finished');
    await tick(r);
    expect(sessionOf(r)).toBe('not-started');
    expect(goneEvents(r)).toBe(1);
  });

  it('[ADFG-03] a host timeout on the foreground read leaves the session as it is and warns once per slot until the host answers (exceptional)', async () => {
    const r = candidateRig({ numbers: [] });
    r.core.exitHarness(SAMPLE_SLOT);
    r.core.failAll('timeout');
    await tick(r);
    await tick(r);
    expect(sessionOf(r)).toBe('ready');
    expect(goneEvents(r)).toBe(0);
    expect(r.log.warnings).toHaveLength(1);
    r.core.failAll(undefined);
    expect((await tick(r)).idle).toStrictEqual([SAMPLE_SLOT]);
    await r.clock.advance(PICK_WAIT_MS + 1);
    r.core.failAll('timeout');
    await tick(r);
    expect(r.log.warnings).toHaveLength(2);
  });

  it('[ADFG-04] a failed foreground read after an answered agent read keeps the slot and warns (invalid)', async () => {
    const r = candidateRig();
    r.core.exitHarness(SAMPLE_SLOT);
    r.core.failNext('foreground', 'timeout');
    const result = await tick(r);
    expect(result.claimed).toStrictEqual([]);
    expect(sessionOf(r)).toBe('ready');
    expect(goneEvents(r)).toBe(0);
    expect(r.log.warnings).toHaveLength(1);
  });

  it('[ADFG-05] a healthy idle shell is free as before and writes no event (valid)', async () => {
    const r = candidateRig();
    r.core.exitHarness(SAMPLE_SLOT);
    const result = await tick(r);
    expect(result.claimed).toHaveLength(1);
    expect(sessionOf(r)).toBe('ready');
    expect(r.log.events.map((event) => event.event)).not.toContain('free-slot-terminal-gone');
    expect(r.log.warnings).toStrictEqual([]);
  });
});
