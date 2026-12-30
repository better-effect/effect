import { describe, expect, it } from '@rstest/core';
import { op, panic } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { TrackerError } from '@better-effect/zf-model';
import type { SlotRecord, TrackerComment } from '@better-effect/zf-model';
import { fakeSessionHost, sampleIssue, sampleRun, sampleSlot } from '@better-effect/zf-testkit';
import { sampleState } from '@better-effect/zf-testkit';
import { RECOVER_FACTS_WIDTH, recoverAll, resolvePending } from '../src/recover.ts';
import type { RecoverAction, RecoverPorts } from '../src/recover.ts';
import { rig } from '../src/testkit/claim-rig.ts';
import type { Rig } from '../src/testkit/claim-rig.ts';

const COUNT = 9;

function slotsOf(count: number): readonly SlotRecord[] {
  return Array.from({ length: count }, (_, index) => {
    const n = index + 1;
    return sampleSlot({
      slot: `mbp-worker-${String(n)}`,
      agentId: `octo/mbp/w${String(n)}`,
      phase: 'claimed',
      run: sampleRun({
        issue: 100 + n,
        state: 'red',
        claimRef: `claim/red-${String(100 + n)}`,
        claimCommentId: null,
        runId: `octo/mbp/w${String(n)}@20261218T090000Z`,
      }),
    });
  });
}

interface Metered {
  readonly ports: RecoverPorts;
  readonly r: Rig;
  readonly peak: () => number;
  readonly calls: (name: string) => number;
}

function metered(count: number, failing = false): Metered {
  const slots = slotsOf(count);
  const r = rig({
    state: sampleState({ slots: [...slots] }),
    issues: slots.map((slot) =>
      sampleIssue({ number: slot.run?.issue ?? 0, labels: ['stage:red'] }),
    ),
  });
  let inflight = 0;
  let peak = 0;
  const counts = new Map<string, number>();
  const comments = (n: number): Op<readonly TrackerComment[], TrackerError> =>
    op<{ errors: TrackerError }>('slow-comments')(async (ctx) => {
      counts.set('comments', (counts.get('comments') ?? 0) + 1);
      inflight += 1;
      peak = Math.max(peak, inflight);
      await ctx.sleep(5);
      inflight -= 1;
      if (failing) {
        return ctx.fail(
          new TrackerError({ message: 'down', class: 'outage', status: 502, write: false }),
        );
      }
      return ctx.use(r.tracker.comments(n));
    });
  const claimRefs = (): Op<readonly string[], TrackerError> =>
    op<{ errors: TrackerError }>('counted-refs')(async (ctx) => {
      counts.set('claimRefs', (counts.get('claimRefs') ?? 0) + 1);
      return ctx.use(r.tracker.claimRefs());
    });
  const ports: RecoverPorts = {
    ...r.ports,
    tracker: { ...r.tracker, comments, claimRefs },
    core: fakeSessionHost(),
    breakerMs: 300_000,
    clear: () => op('fake-clear')(async () => Promise.resolve('cleared')),
    onContinue: () => undefined,
  };
  return { ports, r, peak: () => peak, calls: (name) => counts.get(name) ?? 0 };
}

async function recovered(m: Metered): Promise<readonly RecoverAction[]> {
  const result = await recoverAll(m.ports, { now: m.r.clock.now() })({});
  if (result.kind !== 'ok') return panic(new Error(`recoverAll did not return: ${result.kind}`));
  return result.value;
}

describe('recover facts: unit tests generated from this BDD description: Given many recorded runs at the start, When the runner recovers them, Then the facts of the runs are read at the same time up to a small width, the plans are carried out in slot order, the claim refs are not listed, and a failed read of one run changes only that run', () => {
  it('[ADRY-01] the facts of nine runs are read at once up to the width, and the actions keep the slot order (valid)', async () => {
    const m = metered(COUNT);
    const actions = await recovered(m);
    expect(m.peak()).toBe(RECOVER_FACTS_WIDTH);
    expect(m.calls('comments')).toBe(COUNT);
    expect(actions.map((action) => action.slot)).toStrictEqual(
      slotsOf(COUNT).map((slot) => slot.slot),
    );
  });

  it('[ADRY-02] no claim refs are listed for the facts of a run (valid)', async () => {
    const m = metered(3);
    await recovered(m);
    const slot = m.r.cell.get().slots[0];
    if (slot === undefined) return panic(new Error('no slot'));
    await resolvePending(m.ports, slot)({});
    expect(m.calls('claimRefs')).toBe(0);
  });

  it('[ADRY-03] no run gives no read and no action (invalid)', async () => {
    const m = metered(0);
    expect(await recovered(m)).toStrictEqual([]);
    expect(m.calls('comments')).toBe(0);
  });

  it('[ADRY-04] when the comments of every run fail to read, each run waits or drops by its own facts and the walk goes on (exceptional)', async () => {
    const m = metered(4, true);
    const actions = await recovered(m);
    expect(actions).toHaveLength(4);
    expect(actions.every((action) => action.kind === 'wait' || action.kind === 'drop')).toBe(true);
  });
});
