import { run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { serialLock } from '@better-effect/zf-model';
import { SAMPLE_RUN_DIR, sampleKnowledge, sampleOrder } from '@better-effect/zf-testkit';
import { newMemory } from '../src/loop-context.ts';
import type { WiringContext } from '../src/loop-context.ts';
import { orderOfRun } from '../src/wiring-finish.ts';
import { testDeps, testHeavy } from './support/context.ts';

function contextOf(special: 'link' | 'fifo' | undefined): WiringContext {
  const base = testDeps(
    special === undefined ? {} : { special: { [`${SAMPLE_RUN_DIR}/work-order.json`]: special } },
  );
  return {
    plan: base.plan,
    deps: base.deps,
    core: base.core,
    tracker: base.tracker,
    git: base.git,
    cell: base.cell,
    knowledge: sampleKnowledge({}),
    lock: serialLock(),
    heavy: testHeavy(base),
    memory: newMemory(),
    commonDir: '/clone/.git',
  };
}

async function orderIn(c: WiringContext, text: string | undefined) {
  if (text !== undefined)
    await run(c.deps.files.runs.write(SAMPLE_RUN_DIR, 'work-order.json', text));
  const read = await run(orderOfRun(c, SAMPLE_RUN_DIR));
  return read.kind === 'ok' ? read.value : 'failed';
}

describe('safe order reads of the wiring: unit tests generated from this BDD description: Given a run folder that a model could write to, When the wiring reads work-order.json, Then a regular file gives the order (WOS-01), and no file, a link, a FIFO or a file above the cap gives no order and never hangs (WOS-02, WOS-03)', () => {
  it('[WOS-01] a regular work-order.json is parsed into the order (valid)', async () => {
    const order = sampleOrder({});
    const found = await orderIn(contextOf(undefined), JSON.stringify(order));
    expect(found === 'failed' ? undefined : found?.issue).toStrictEqual(order.issue);
  });

  it('[WOS-02] a work-order.json that is a link or a FIFO gives no order (exceptional)', async () => {
    for (const kind of ['link', 'fifo'] as const) {
      expect(await orderIn(contextOf(kind), JSON.stringify(sampleOrder({})))).toBeUndefined();
    }
  });

  it('[WOS-03] no file and a file above the cap give no order (invalid)', async () => {
    expect(await orderIn(contextOf(undefined), undefined)).toBeUndefined();
    expect(await orderIn(contextOf(undefined), 'x'.repeat(4_194_305))).toBeUndefined();
  });
});
