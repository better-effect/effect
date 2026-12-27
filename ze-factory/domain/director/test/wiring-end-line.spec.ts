import { describe, expect, it } from '@rstest/core';
import { panic, run } from '@better-effect/kernel';
import type { Op, Result } from '@better-effect/kernel';
import { serialLock } from '@better-effect/zf-model';
import {
  SAMPLE_MAIN_CLONE,
  SAMPLE_SWEEP_LOG,
  sampleConfig,
  sampleKnowledge,
  sampleState,
} from '@better-effect/zf-testkit';
import { newMemory } from '../src/loop-context.ts';
import type { WiringContext } from '../src/loop-context.ts';
import type { EndAllInput } from '../src/steps.ts';
import { stepsOf } from '../src/wiring.ts';
import { testDeps, testHeavy } from './support/context.ts';

const END_LINE =
  'CONTRIBUTE END 2026-12-18T10:00:00Z start=octo/mbp@20261218T100000Z login=octo machine=mbp reason=drain runs=3 outcomes=completed:1,failed:1 live-claims=9 usage-unknown=2';

function contextOf() {
  const base = testDeps({
    state: sampleState({
      counters: { runs: 3, prsOpened: 0, failedAt: [] },
      sweepLog: { issue: SAMPLE_SWEEP_LOG, startCommentId: 700, endCommentId: null },
    }),
    plan: { config: sampleConfig() },
  });
  const c: WiringContext = {
    plan: base.plan,
    deps: base.deps,
    core: base.core,
    tracker: base.tracker,
    git: base.git,
    cell: base.cell,
    knowledge: sampleKnowledge(),
    lock: serialLock(),
    heavy: testHeavy(base),
    memory: newMemory(),
    commonDir: `${SAMPLE_MAIN_CLONE}/.git`,
  };
  return { base, steps: stepsOf(c) };
}

function endInput(): EndAllInput {
  const summary = { slot: 'mbp-worker-1', state: 'red', minutes: 5, tokens: 10 };
  return {
    reason: 'drain',
    ledger: [
      { ...summary, issue: 7, outcome: 'completed' },
      { ...summary, issue: 8, outcome: 'failed' },
    ],
    live: [{ issue: 9, ref: 'claim/red-9', leaseUntil: '2026-12-18T10:30:00Z' }],
    runs: { abortOf: () => undefined, beatOf: () => undefined },
    usageUnknown: 2,
  };
}

async function valueOf<A, E>(operation: Op<A, E>): Promise<A> {
  const result: Result<A, unknown> = await run(operation);
  return result.kind === 'ok' ? result.value : panic(new Error(`op ended as ${result.kind}`));
}

function logBodies(context: ReturnType<typeof contextOf>): readonly string[] {
  return context.base.tracker.commentsOf(SAMPLE_SWEEP_LOG).map((comment) => comment.body);
}

function notPosted(context: ReturnType<typeof contextOf>) {
  return context.base.log.events.filter((event) => event.event === 'end-line-not-posted');
}

describe('the end line of the runner goes from the end step to the sweep log', () => {
  it('[ZEL-01] [regression] the end step posts one end line to the sweep log and saves its comment id', async () => {
    const t = contextOf();
    await valueOf(t.steps.endAll(endInput()));
    expect(logBodies(t)).toStrictEqual([END_LINE]);
    expect(t.base.cell.get().sweepLog.endCommentId).toBe(1000);
    expect(t.base.log.said).toStrictEqual([]);
    expect(notPosted(t)).toStrictEqual([]);
  });

  it('[ZEL-02] [regression] a second end step posts no second end line', async () => {
    const t = contextOf();
    await valueOf(t.steps.endAll(endInput()));
    await valueOf(t.steps.endAll({ ...endInput(), reason: 'error' }));
    expect(logBodies(t)).toStrictEqual([END_LINE]);
    expect(t.base.tracker.calls.filter((call) => call.method === 'postComment')).toHaveLength(1);
    expect(notPosted(t)).toStrictEqual([]);
  });

  it('[ZEL-03] [regression] a refused end line comment is printed and logged as not posted', async () => {
    const t = contextOf();
    t.base.tracker.failNext('postComment', 'permission-denied');
    await valueOf(t.steps.endAll(endInput()));
    expect(logBodies(t)).toStrictEqual([]);
    expect(t.base.cell.get().sweepLog.endCommentId).toBeNull();
    expect(t.base.log.said).toStrictEqual([END_LINE, END_LINE]);
    expect(notPosted(t)).toStrictEqual([
      {
        event: 'end-line-not-posted',
        detail: { line: END_LINE, why: 'fake postComment failed: permission-denied' },
      },
      { event: 'end-line-not-posted', detail: { reason: 'drain' } },
    ]);
  });
});
