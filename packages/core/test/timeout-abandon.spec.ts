import { afterEach, describe, expect, it, rs } from '@rstest/core';
import { op } from '../../kernel/src/op.ts';
import { settle } from '../../kernel/src/outcome.ts';
import { scope } from '../../kernel/src/scope.ts';
import { TimeoutLimitError } from '../../kernel/src/named-error.ts';
import { timeout } from '../src/timeout.ts';
import type { HookFields, Op, RunHook } from '../../kernel/src/types.ts';
import type { Deferred } from '../../kernel/test/support/deferred.ts';
import { abortController } from '../../kernel/test/support/abort-controller.ts';
import { observeLinks } from '../../kernel/test/support/listeners.ts';
import { manualClock } from '../../kernel/test/support/manual-clock.ts';
import { flushAll, onAbort, returning } from '../../kernel/test/support/ops.ts';
import { abandonedOf } from '../../kernel/test/support/scope.ts';
import {
  SPEC_TIMEOUT_MS,
  TEN_TURNS,
  expectTimeout,
  stoppingOnGate,
  withGate,
} from './support/timeout-fixtures.ts';
import { started } from './support/started.ts';

const DEADLINE_MS = 30;
const ABANDON_AFTER_MS = 100;
const BODY = 'body';

function ignoringSignal(gate: Deferred<undefined>): Op<string> {
  return op('ignores-signal')(async () => {
    await gate.promise;
    return 'late';
  });
}

function timedOut(ms: number): unknown[] {
  return [{ kind: 'ok', value: { kind: 'failure', error: { name: 'TimeoutLimitError', ms } } }];
}

describe('core/timeout-abandon', () => {
  afterEach(() => {
    rs.restoreAllMocks();
  });

  it(
    '[TAB-01] an op that ignores its signal: timeout ends with TimeoutLimitError at the deadline',
    async () => {
      await withGate(async (gate) => {
        const clock = manualClock();
        const reasons: unknown[] = [];
        const target = op('ignores-signal')(async (ctx) => {
          onAbort(ctx.signal, () => {
            reasons.push(ctx.signal.reason);
          });
          await gate.promise;
          return 'late';
        });
        const { pending, probe } = await started(timeout(target, DEADLINE_MS), { clock });
        await clock.advance(DEADLINE_MS);
        await flushAll(TEN_TURNS);
        expect(probe.isDone()).toBe(true);
        expectTimeout(await pending, DEADLINE_MS);
        expect(reasons).toHaveLength(1);
        expect(reasons[0]).toBeInstanceOf(TimeoutLimitError);
      });
    },
    SPEC_TIMEOUT_MS,
  );

  it(
    '[TAB-02] the enclosing scope waits for the abandoned run, after the child task has settled at the deadline',
    async () => {
      await withGate(async (gate) => {
        const clock = manualClock();
        const seen: unknown[] = [];
        const outer = scope(async (children) => {
          const task = children.spawn(settle(timeout(ignoringSignal(gate), DEADLINE_MS)));
          seen.push(await task.done);
          return BODY;
        });
        const { pending, probe } = await started(outer, { clock });
        await clock.advance(DEADLINE_MS);
        await flushAll(TEN_TURNS);
        expect(seen).toMatchObject(timedOut(DEADLINE_MS));
        expect(probe.isDone()).toBe(false);
        gate.resolve(undefined);
        expect(await pending).toStrictEqual({ kind: 'ok', value: BODY });
      });
    },
    SPEC_TIMEOUT_MS,
  );

  it(
    '[TAB-03] abandonAfter ends the scope with AbandonedWork naming the abandoned op',
    async () => {
      await withGate(async (gate) => {
        const clock = manualClock();
        const seen: unknown[] = [];
        const outer = scope(
          async (children) => {
            const task = children.spawn(settle(timeout(ignoringSignal(gate), DEADLINE_MS)));
            seen.push(await task.done);
            return BODY;
          },
          { abandonAfter: ABANDON_AFTER_MS },
        );
        const { pending, probe } = await started(outer, { clock });
        await clock.advance(DEADLINE_MS);
        await flushAll(TEN_TURNS);
        expect(seen).toMatchObject(timedOut(DEADLINE_MS));
        expect(probe.isDone()).toBe(false);
        await clock.advance(ABANDON_AFTER_MS);
        const abandoned = abandonedOf(await pending);
        expect(abandoned.names).toStrictEqual(['ignores-signal']);
        expect(abandoned.ms).toBe(ABANDON_AFTER_MS);
      });
    },
    SPEC_TIMEOUT_MS,
  );

  it(
    '[TAB-04] [regression] a timeout used through ctx.use in a scope child keeps that scope pending until the op stops',
    async () => {
      await withGate(async (gate) => {
        const clock = manualClock();
        const seen: unknown[] = [];
        const user = op('uses-timeout')(async (ctx) =>
          ctx.use(settle(timeout(ignoringSignal(gate), DEADLINE_MS))),
        );
        const outer = scope(async (children) => {
          const task = children.spawn(user);
          seen.push(await task.done);
          return BODY;
        });
        const { pending, probe } = await started(outer, { clock });
        await clock.advance(DEADLINE_MS);
        await flushAll(TEN_TURNS);
        expect(probe.isDone()).toBe(false);
        gate.resolve(undefined);
        expect(await pending).toStrictEqual({ kind: 'ok', value: BODY });
        expect(seen).toMatchObject(timedOut(DEADLINE_MS));
      });
    },
    SPEC_TIMEOUT_MS,
  );

  it(
    '[TAB-05] an op that honours its signal: the same TimeoutLimitError at the deadline, and the scope ends after its abort cleanup',
    async () => {
      await withGate(async (gate) => {
        const clock = manualClock();
        const seen: unknown[] = [];
        const outer = scope(async (children) => {
          const task = children.spawn(settle(timeout(stoppingOnGate(gate), DEADLINE_MS)));
          seen.push(await task.done);
          return BODY;
        });
        const { pending, probe } = await started(outer, { clock });
        await clock.advance(DEADLINE_MS);
        await flushAll(TEN_TURNS);
        expect(seen).toMatchObject(timedOut(DEADLINE_MS));
        expect(probe.isDone()).toBe(false);
        gate.resolve(undefined);
        expect(await pending).toStrictEqual({ kind: 'ok', value: BODY });
      });
    },
    SPEC_TIMEOUT_MS,
  );

  it(
    '[TAB-06] [regression] an op that ends before the deadline gives its value through a scope child',
    async () => {
      const clock = manualClock();
      const seen: unknown[] = [];
      const outer = scope(async (children) => {
        const task = children.spawn(settle(timeout(returning('early'), DEADLINE_MS)));
        seen.push(await task.done);
        return BODY;
      });
      const { pending } = await started(outer, { clock });
      expect(await pending).toStrictEqual({ kind: 'ok', value: BODY });
      expect(seen).toStrictEqual([{ kind: 'ok', value: { kind: 'ok', value: 'early' } }]);
      expect(clock.pending()).toBe(0);
    },
    SPEC_TIMEOUT_MS,
  );

  it(
    '[TAB-07] [regression] a runHook field with the adopt key does not stop the scope from waiting',
    async () => {
      await withGate(async (gate) => {
        const clock = manualClock();
        const key: symbol = Symbol.for('@better-effect/kernel/adopt');
        const fields: HookFields = { [key]: undefined };
        const runHook: RunHook = async (_name, deps, _ctx, next) => next(deps, fields);
        const outer = scope(async (children) => {
          const task = children.spawn(settle(timeout(ignoringSignal(gate), DEADLINE_MS)));
          await task.done;
          return BODY;
        });
        const { pending, probe } = await started(outer, { clock, runHook });
        await clock.advance(DEADLINE_MS);
        await flushAll(TEN_TURNS);
        expect(probe.isDone()).toBe(false);
        gate.resolve(undefined);
        expect(await pending).toStrictEqual({ kind: 'ok', value: BODY });
      });
    },
    SPEC_TIMEOUT_MS,
  );

  it(
    '[TAB-08] a timeout that has ended leaves no listener for its caller while the op still runs',
    async () => {
      await withGate(async (gate) => {
        const listenerCount = observeLinks();
        const clock = manualClock();
        const { signal } = abortController();
        const { pending } = await started(timeout(ignoringSignal(gate), DEADLINE_MS), {
          clock,
          signal,
        });
        const during = listenerCount(signal);
        await clock.advance(DEADLINE_MS);
        expectTimeout(await pending, DEADLINE_MS);
        expect({ during, after: listenerCount(signal) }).toStrictEqual({ during: 1, after: 0 });
      });
    },
    SPEC_TIMEOUT_MS,
  );
});
