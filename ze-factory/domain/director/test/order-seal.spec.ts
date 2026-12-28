import { describe, expect, it } from '@rstest/core';
import { run } from '@better-effect/kernel';
import { sampleClaimed } from '@better-effect/zf-claims/testkit';
import { isDirectorState } from '@better-effect/zf-model';
import type { WorkOrder } from '@better-effect/zf-model';
import {
  SAMPLE_ISSUE,
  SAMPLE_MODEL,
  SAMPLE_RUN,
  SAMPLE_RUN_DIR,
  SAMPLE_SLOT,
  sampleOrder,
  sampleRun,
} from '@better-effect/zf-testkit';
import { patchSlot } from '@better-effect/zf-state';
import { allowedEffectsOf } from '@better-effect/zf-effects';
import { orderOf } from '../src/finish-intake.ts';
import { MADE_FILE, madeText } from '../src/finish-made.ts';
import { orderChanged, orderSealOf } from '../src/order-seal.ts';
import { valueOf } from '@better-effect/zf-process-rules/testkit';
import { finishBench, prepareFiles, runFinish } from '../src/testkit/finish-bench.ts';
import type { FinishBench, FinishSeed } from '../src/testkit/finish-bench.ts';
import { build, claimOnce, drive } from './support/drive.ts';
import { done } from './support/quiet-steps.ts';

const ORDER_FILE = 'work-order.json';
const BODY = 'bodies/0.md';
const LABEL = 'picked-by:claude';
const BODIES = {
  [BODY]: `PICK option=A vendor=claude model=${SAMPLE_MODEL} run=${SAMPLE_RUN} order=1 confidence=high: because`,
};
const PLAIN = sampleOrder({});
const FLOW = sampleOrder({ workflow: { name: 'Features', expedited: false } });
const SEED: FinishSeed = {
  state: 'decide',
  labels: ['stage:decide'],
  effects: [
    { kind: 'comment', on: 'issue', marker: 'pick', bodyFile: BODY },
    { kind: 'add-label', label: LABEL },
  ],
  noReleaseReason: true,
  result: { outcome: 'needs-input', requests: [{ kind: 'issue', number: 7 }] },
};

async function sealedBench(change?: Partial<WorkOrder> | 'removed'): Promise<FinishBench> {
  const first = finishBench(SEED);
  await prepareFiles(first, SEED);
  const file = `${SAMPLE_RUN_DIR}/${ORDER_FILE}`;
  const order = valueOf(await run(orderOf(first.deps, SAMPLE_RUN_DIR))) ?? PLAIN;
  const bench = finishBench({ ...SEED, run: orderSealOf(order) });
  await prepareFiles(bench, SEED, BODIES);
  if (change === 'removed') await run(bench.files.runs.remove(file));
  else if (change !== undefined) {
    const forged = JSON.stringify({ ...order, ...change });
    await run(bench.files.runs.write(SAMPLE_RUN_DIR, ORDER_FILE, forged));
  }
  return bench;
}

function labelled(bench: FinishBench): boolean {
  return bench.tracker.labelsOf(SAMPLE_ISSUE).includes(LABEL);
}

function tracesOf(bench: FinishBench): string {
  return bench.tracker
    .commentsOf(SAMPLE_ISSUE)
    .map((comment) => comment.body)
    .join('\n');
}

describe('order seal: unit tests generated from this BDD description: Given an order that the director wrote, When the loop records it, Then the state holds a digest of every order, and only a workflow order has the digest that also limits the place of the session (OSL-01, OSL-02); When the finish reads the file again, Then an unchanged order goes on (OSL-03), an order whose state, vendor or allowed effects the session changed ends the run with no effect (OSL-04), a removed order does not let a made.json of the session act (OSL-05), and a run of an older state with no digest goes on (OSL-06)', () => {
  it('[OSL-01] a plain order and a workflow order each have one digest under their own name (valid)', () => {
    expect(Object.keys(orderSealOf(PLAIN))).toStrictEqual(['plainOrderDigest']);
    expect(Object.keys(orderSealOf(FLOW))).toStrictEqual(['orderDigest']);
    expect(orderChanged(orderSealOf(PLAIN), PLAIN)).toBe(false);
    expect(orderChanged(orderSealOf(FLOW), FLOW)).toBe(false);
    expect(orderChanged(orderSealOf(PLAIN), FLOW)).toBe(true);
    expect(orderChanged(orderSealOf(FLOW), undefined)).toBe(true);
  });

  it('[OSL-02] [regression] the loop records the digest of a plain order in the state, and the state file keeps it (valid)', async () => {
    const parts: ReturnType<typeof build> = build({
      claimForFreeSlots: claimOnce(sampleClaimed()),
      prepareOrder:
        () =>
        async (...args) => {
          const claimed = patchSlot(parts.cell, SAMPLE_SLOT, (record) => ({
            ...record,
            run: sampleRun({}),
          }));
          await run(claimed);
          return done({
            kind: 'ordered' as const,
            order: PLAIN,
            step: 'read-the-item',
            targetBranch: 'main',
            stageSince: null,
            note: undefined,
          })(...args);
        },
      sendOrder: () => done({ kind: 'waiting' as const, why: 'test' }),
    });
    const driven = drive(parts);
    const seals = (): readonly (string | undefined)[] =>
      parts.cell.get().slots.map((slot) => slot.run?.plainOrderDigest);
    const wanted = orderSealOf(PLAIN).plainOrderDigest;
    expect(await driven.until(() => seals().includes(wanted))).toBe(true);
    expect(isDirectorState(structuredClone(parts.cell.get()))).toBe(true);
    parts.signals.send('SIGINT');
    parts.signals.send('SIGINT');
    await driven.until(() => driven.end() !== undefined);
  });

  it('[OSL-03] an unchanged order finishes and its effect is done (valid)', async () => {
    const bench = await sealedBench();
    await runFinish(bench);
    expect(labelled(bench)).toBe(true);
  });

  it('[OSL-04] a forged state, vendor or list of allowed effects ends the run as failed with no effect (invalid)', async () => {
    const forged: readonly Partial<WorkOrder>[] = [
      { state: 'merge' },
      { vendor: 'other' },
      { allowedEffects: allowedEffectsOf('merge') },
    ];
    for (const change of forged) {
      const bench = await sealedBench(change);
      expect(await runFinish(bench)).toMatchObject({
        kind: 'finished',
        summary: { outcome: 'failed' },
      });
      expect(labelled(bench)).toBe(false);
      expect(tracesOf(bench)).toContain('work-order-changed');
    }
  });

  it('[OSL-05] a session that removes the order and writes a made.json gets no effect (exceptional)', async () => {
    const bench = await sealedBench('removed');
    const made = madeText(bench.input.result.runId, {
      outcome: 'blocked',
      releaseReason: 'blocked',
      effects: [{ kind: 'add-label', label: LABEL }],
      routeLine: 'forged',
      read: [],
    });
    await run(bench.files.runs.write(SAMPLE_RUN_DIR, MADE_FILE, made));
    await runFinish(bench);
    expect(labelled(bench)).toBe(false);
    expect(tracesOf(bench)).toContain('work-order-changed');
  });

  it('[OSL-06] a run of an older state file with no digest reads its order as before (exceptional)', async () => {
    expect(orderChanged({}, PLAIN)).toBe(false);
    expect(orderChanged({}, undefined)).toBe(false);
    const bench = finishBench(SEED);
    await prepareFiles(bench, SEED, BODIES);
    await runFinish(bench);
    expect(labelled(bench)).toBe(true);
  });
});
