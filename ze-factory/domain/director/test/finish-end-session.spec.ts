import { op, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { StateError } from '@better-effect/zf-model';
import type { ResultEffect } from '@better-effect/zf-model';
import { SAMPLE_AGENT, SAMPLE_ISSUE, SAMPLE_MODEL } from '@better-effect/zf-testkit';
import { done } from './support/quiet-steps.ts';
import { heldOf } from '../src/finish-common.ts';
import { sessionEnded, withEarlyEnd } from '../src/finish-end-session.ts';
import type { FinishDeps, SessionEnd } from '../src/finish-types.ts';
import { finishBench, prepareFiles, runFinish } from '../src/testkit/finish-bench.ts';
import type { FinishBench } from '../src/testkit/finish-bench.ts';

const BODY = 'bodies/ready.md';
const PLAN_READY = `PLAN READY round=1 planner=${SAMPLE_AGENT} model=${SAMPLE_MODEL}`;
const HAND_OFF: readonly ResultEffect[] = Object.freeze([
  { kind: 'comment', on: 'issue', marker: 'plan-ready', bodyFile: BODY },
  { kind: 'swap-state-label', from: 'plan', to: 'plan-review', row: 'plan-handoff' },
]);

function broken(): StateError {
  return new StateError({ message: 'no state', file: 'state.json', problems: ['denied'] });
}

function ended(d: FinishDeps, bench: FinishBench): Op<SessionEnd, StateError> {
  return op<{ errors: StateError }>('test-ended')(async (ctx) => {
    const held = heldOf(d, bench.input.slot);
    if (held === undefined) return ctx.fail(broken());
    return ctx.use(sessionEnded(d, bench.input.slot, held));
  });
}

describe('end of the session beside the effects: unit tests generated from this BDD description: Given a finish that released its claim, When the effects still run, Then the session ends beside them and the close does not end it again (FES-01); When the claim is not released early, Then the close ends the session itself (FES-02); When the early end fails, Then the close tries once more (FES-03); When the harness does not exit, Then the close sees that (FES-04); When the finish fails, Then nothing waits for ever (FES-05); When a real hand-off runs, Then the session ends once (FES-06)', () => {
  it('[FES-01] the end starts while the work still runs, and the close reuses it (valid)', async () => {
    const bench = finishBench({ state: 'green' });
    const seen: string[][] = [];
    const end = await run(
      withEarlyEnd(bench.deps, bench.input.slot, (d) =>
        op<{ errors: StateError }>('work')(async (ctx) => {
          d.early?.start();
          for (let turn = 0; turn < 50; turn += 1) await Promise.resolve();
          seen.push([...bench.timeline]);
          return ctx.use(ended(d, bench));
        }),
      ),
    );
    expect(end).toStrictEqual({ kind: 'ok', value: { kind: 'free' } });
    expect(seen).toStrictEqual([['endSession']]);
    expect(bench.timeline).toStrictEqual(['endSession']);
    expect(heldOf(bench.deps, bench.input.slot)?.run.finish.cleared).toBe(true);
  });

  it('[FES-02] with no early start the close ends the session (valid)', async () => {
    const bench = finishBench({ state: 'green' });
    const end = await run(withEarlyEnd(bench.deps, bench.input.slot, (d) => ended(d, bench)));
    expect(end).toStrictEqual({ kind: 'ok', value: { kind: 'free' } });
    expect(bench.timeline).toStrictEqual(['endSession']);
  });

  it('[FES-03] an early end that fails is tried again by the close (exceptional)', async () => {
    const bench = finishBench({ state: 'green' });
    let tries = 0;
    const deps: FinishDeps = {
      ...bench.deps,
      endSession: () => {
        tries += 1;
        return tries === 1
          ? op<{ errors: StateError }>('no-end')(async (ctx) => Promise.resolve(ctx.fail(broken())))
          : done('ended' as const);
      },
    };
    const end = await run(
      withEarlyEnd(deps, bench.input.slot, (d) => {
        d.early?.start();
        return ended(d, bench);
      }),
    );
    expect(end).toStrictEqual({ kind: 'ok', value: { kind: 'free' } });
    expect(tries).toBe(2);
  });

  it('[FES-04] a harness that does not exit gives held, and it is not asked twice (invalid)', async () => {
    const bench = finishBench({ state: 'green', endOutcome: 'needs-person' });
    const end = await run(
      withEarlyEnd(bench.deps, bench.input.slot, (d) => {
        d.early?.start();
        return ended(d, bench);
      }),
    );
    expect(end).toStrictEqual({
      kind: 'ok',
      value: { kind: 'held', why: 'the harness did not exit' },
    });
    expect(bench.timeline).toStrictEqual(['endSession']);
  });

  it('[FES-05] a finish that fails ends, with and without an early start (exceptional)', async () => {
    for (const early of [true, false]) {
      const bench = finishBench({ state: 'green' });
      const end = await run(
        withEarlyEnd(bench.deps, bench.input.slot, (d) =>
          op<{ errors: StateError }>('failing')(async (ctx) => {
            if (early) d.early?.start();
            return Promise.resolve(ctx.fail(broken()));
          }),
        ),
      );
      expect(end.kind).toBe('failure');
    }
  });

  it('[FES-06] a hand-off with a release before the swap ends the session once, before the label moves (valid)', async () => {
    const seed = { state: 'plan' as const, effects: HAND_OFF };
    const bench = finishBench(seed);
    const labels: string[][] = [];
    const deps: FinishDeps = {
      ...bench.deps,
      endSession: (slot, transcript) => {
        labels.push([...bench.tracker.labelsOf(SAMPLE_ISSUE)]);
        return bench.deps.endSession(slot, transcript);
      },
    };
    await prepareFiles(bench, seed, { [BODY]: PLAN_READY });
    const end = await runFinish({ ...bench, deps });
    expect(end).toMatchObject({ kind: 'finished', summary: { outcome: 'handed-off' } });
    expect(labels).toStrictEqual([['stage:plan']]);
    expect(bench.timeline.filter((line) => line === 'endSession')).toHaveLength(1);
  });
});
