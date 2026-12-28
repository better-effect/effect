import { all } from '@better-effect/core';
import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { RUN_FILES, timedBy } from '@better-effect/zf-model';
import type { StateError } from '@better-effect/zf-model';
import { holdsOf } from '@better-effect/zf-state';
import { heldOf, patchRun } from './finish-common.ts';
import type { Held } from './finish-common.ts';
import type { EarlyEnd, FinishDeps, SessionEnd } from './finish-types.ts';

const EARLY_PARALLEL = 2;

function heldWhy(outcome: 'needs-person' | 'deferred'): string {
  return outcome === 'needs-person'
    ? 'the harness did not exit'
    : 'the end of the harness was deferred';
}

function screenParked(d: FinishDeps, slot: string): boolean {
  return holdsOf(d.state.get()).some(
    (record) => record.scope === `slot:${slot}` && record.cause === 'start-screen',
  );
}

function endStep(d: FinishDeps, slot: string, held: Held): Op<SessionEnd, StateError> {
  return op<{ errors: StateError }>('finish-end-session')(async (ctx) => {
    if (held.run.finish.cleared) return { kind: 'free' };
    if (screenParked(d, slot)) {
      d.log.event({ slot, event: 'end-skipped-screen' });
      return { kind: 'free' };
    }
    const outcome = await ctx.use(d.endSession(slot, `${held.run.runDir}/${RUN_FILES.transcript}`));
    if (outcome === 'needs-person' || outcome === 'deferred') {
      return { kind: 'held', why: heldWhy(outcome) };
    }
    await ctx.use(
      patchRun(d, slot, (run) => ({ ...run, finish: { ...run.finish, cleared: true } })),
    );
    return { kind: 'free' };
  });
}

function timedEnd(d: FinishDeps, slot: string, held: Held): Op<SessionEnd, StateError> {
  return timedBy(d.meterOf?.(slot), 'close:session', endStep(d, slot, held));
}

export function sessionEnded(d: FinishDeps, slot: string, held: Held): Op<SessionEnd, StateError> {
  return op<{ errors: StateError }>('finish-session-ended')(async (ctx) => {
    const early = await d.early?.ended();
    return early ?? ctx.use(timedEnd(d, slot, held));
  });
}

export function withEarlyEnd<A>(
  d: FinishDeps,
  slot: string,
  work: (deps: FinishDeps) => Op<A, StateError>,
): Op<A, StateError> {
  return op<{ errors: StateError }>('finish-with-early-end')(async (ctx) => {
    const go = Promise.withResolvers<boolean>();
    const over = Promise.withResolvers<SessionEnd | undefined>();
    let started = false;
    const early: EarlyEnd = {
      start: () => {
        started = true;
        go.resolve(true);
      },
      ended: async () => (started ? over.promise : Promise.resolve(undefined)),
    };
    const ending = op('finish-early-end')(async (inner) => {
      let end: SessionEnd | undefined;
      try {
        const held = (await go.promise) ? heldOf(d, slot) : undefined;
        if (held === undefined) return;
        const done = await inner.use(settle(timedEnd(d, slot, held)));
        end = done.kind === 'ok' ? done.value : undefined;
      } finally {
        over.resolve(end);
      }
    });
    const main = op<{ errors: StateError }>('finish-main')(async (inner) => {
      try {
        return await inner.use(work({ ...d, early }));
      } finally {
        go.resolve(false);
      }
    });
    const { result } = await ctx.use(
      all({ result: main, end: ending }, { concurrency: EARLY_PARALLEL }),
    );
    return result;
  });
}
