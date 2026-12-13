import { describe, expect, it } from '@rstest/core';
import { op } from '../../kernel/src/op.ts';
import { settle } from '../../kernel/src/outcome.ts';
import { recover } from '../src/recover.ts';
import { run } from '../../kernel/src/run.ts';
import { shield } from '../src/shield.ts';
import { TimeoutLimitError } from '../../kernel/src/named-error.ts';
import { timeout } from '../src/timeout.ts';
import { returns } from './support/transform.ts';
import type { Op } from '../../kernel/src/types.ts';
import type { Deferred } from '../../kernel/test/support/deferred.ts';
import { manualClock } from '../../kernel/test/support/manual-clock.ts';
import { onResolved } from '../../kernel/test/support/native-concurrency.ts';
import {
  defectOf,
  delayed,
  failAfter,
  flushAll,
  onAbort,
  returning,
  suppressedOf,
  throwNow,
  throwing,
  untilAborted,
} from '../../kernel/test/support/ops.ts';
import { collectUnhandled } from '../../kernel/test/support/unhandled.ts';
import {
  SPEC_TIMEOUT_MS,
  TEN_TURNS,
  expectTimeout,
  started,
  timeoutMs,
  watching,
  withGate,
} from './support/timeout-fixtures.ts';

function ignoring<Value>(gate: Deferred<undefined>, value: Value): Op<Value> {
  return op('timeout-420')(async () => {
    await gate.promise;
    return value;
  });
}

describe('core/timeout', () => {
  it('[B-Effect-coreconc01-51] [B-TestClock-coreconc05-04] an op that finishes first clears the timer and leaves nothing pending', async () => {
    const clock = manualClock();
    expect(await run(timeout(returning(5), 60_000), {}, { clock })).toStrictEqual({
      kind: 'ok',
      value: 5,
    });
    expect(clock.pending()).toBe(0);
    await clock.advance(120_000);
    expect(clock.monotonic()).toBe(120_000);
    expect(clock.pending()).toBe(0);
  });

  it('[B-Effect-coreconc01-51] shield(timeout(noop, 20_000)) settles at once and leaves no timer', async () => {
    const clock = manualClock();
    expect(await run(shield(timeout(returning(undefined), 20_000)), {}, { clock })).toStrictEqual({
      kind: 'ok',
      value: undefined,
    });
    expect(clock.pending()).toBe(0);
  });

  it('[B-Effect-coreconc01-50] a typed failure of the op passes through untouched', async () => {
    const clock = manualClock();
    const { pending } = await started(timeout(failAfter(5, 'nope'), 100), {
      clock,
    });
    await clock.advance(5);
    expect(await pending).toStrictEqual({ kind: 'failure', error: 'nope' });
    expect(clock.pending()).toBe(0);
  });

  it('[B-Effect-coreconc01-51] a defect of the op passes through as a defect outcome with the same value', async () => {
    const clock = manualClock();
    const boom = new Error('boom');
    const outcome = await run(timeout(throwing(boom), 100), {}, { clock });
    expect(outcome.kind).toBe('defect');
    expect(defectOf(outcome)).toBe(boom);
    expect(clock.pending()).toBe(0);
  });

  it(
    '[B-Cause-coreconc01-06] deadline passes first, no orElse: typed TimeoutLimitError failure and the op is aborted',
    async () => {
      const clock = manualClock();
      const reasons: unknown[] = [];
      const { pending } = await started(timeout(watching(60_000, reasons), 50), { clock });
      await clock.advance(50);
      const outcome = await pending;
      expectTimeout(outcome, 50);
      const error = outcome.kind === 'failure' ? outcome.error : undefined;
      expect(error).toBeInstanceOf(Error);
      expect(error instanceof Error ? error.message : '').toContain('50');
      expect(reasons).toHaveLength(1);
      expect(reasons[0]).toBeInstanceOf(TimeoutLimitError);
      expect(timeoutMs(reasons[0])).toBe(50);
      expect(clock.pending()).toBe(0);
    },
    SPEC_TIMEOUT_MS,
  );

  it(
    '[B-Cause-coreconc01-06] the TimeoutLimitError failure can be told apart from other failures by tag',
    async () => {
      const clock = manualClock();
      const fastFailure = await started(timeout(failAfter(10, 'other'), 20), {
        clock,
      });
      await clock.advance(10);
      expect(await fastFailure.pending).toStrictEqual({
        kind: 'failure',
        error: 'other',
      });

      const slow = await started(settle(timeout(delayed(40, 'x'), 20)), {
        clock,
      });
      await clock.advance(20);
      const settled = await slow.pending;
      expect(settled.kind).toBe('ok');
      if (settled.kind !== 'ok') return;
      expectTimeout(settled.value, 20);
      const error = settled.value.kind === 'failure' ? settled.value.error : undefined;
      expect(JSON.stringify(error)).toBe('{"name":"TimeoutLimitError","ms":20}');
    },
    SPEC_TIMEOUT_MS,
  );

  it(
    '[B-Cause-coreconc01-06] the TimeoutLimitError failure is a plain typed failure that recover can handle by tag',
    async () => {
      const clock = manualClock();
      const recovered = recover(timeout(delayed(60_000, 'slow'), 20), {
        TimeoutLimitError: (error) => error.ms,
      });
      const { pending } = await started(recovered, { clock });
      await clock.advance(20);
      expect(await pending).toStrictEqual({ kind: 'ok', value: 20 });
    },
    SPEC_TIMEOUT_MS,
  );

  it(
    '[B-Cause-coreconc01-06] [B-Effect-coreconc01-02] an op that ignores its signal keeps timeout pending after the deadline until the op stops',
    async () => {
      await withGate(async (gate) => {
        const clock = manualClock();
        const { pending, probe } = await started(timeout(ignoring(gate, 'late'), 30), { clock });
        await clock.advance(30);
        await flushAll(TEN_TURNS);
        expect(probe.isDone()).toBe(false);
        gate.resolve(undefined);
        const outcome = await pending;
        expectTimeout(outcome, 30);
        expect(JSON.stringify(outcome)).not.toContain('late');
      });
    },
    SPEC_TIMEOUT_MS,
  );

  it(
    '[B-Effect-coreconc01-02] timeout waits for the asynchronous abort cleanup of the op before it settles',
    async () => {
      await withGate(async (gate) => {
        const clock = manualClock();
        const log: string[] = [];
        const target = op('target')(async (ctx) => {
          onAbort(ctx.signal, () => {
            onResolved(gate.promise, () => {
              log.push('cleanup-done');
            });
          });
          try {
            await untilAborted(ctx.signal);
          } finally {
            await gate.promise;
          }
        });
        const { pending, probe } = await started(timeout(target, 10), {
          clock,
        });
        await clock.advance(10);
        await flushAll(TEN_TURNS);
        expect(probe.isDone()).toBe(false);
        expect(log).not.toContain('cleanup-done');
        gate.resolve(undefined);
        const outcome = await pending;
        expect(log).toContain('cleanup-done');
        expectTimeout(outcome, 10);
      });
    },
    SPEC_TIMEOUT_MS,
  );

  it(
    '[B-Effect-coreconc01-02] a late value of an op that was told to stop is discarded and nothing is left unhandled',
    async () => {
      await withGate(async (gate) => {
        const clock = manualClock();
        const seen = await collectUnhandled(async () => {
          const { pending } = await started(timeout(ignoring(gate, 'late'), 10), { clock });
          await clock.advance(10);
          gate.resolve(undefined);
          expectTimeout(await pending, 10);
        });
        expect(seen).toStrictEqual([]);
      });
    },
    SPEC_TIMEOUT_MS,
  );

  it(
    '[B-Effect-coreconc01-02] an op that fails with its own typed failure after the deadline still ends as TimeoutLimitError',
    async () => {
      await withGate(async (gate) => {
        const clock = manualClock();
        const target = op<{ errors: string }>('target')(async (ctx) => {
          await gate.promise;
          return ctx.fail('too late');
        });
        const { pending } = await started(timeout(target, 10), { clock });
        await clock.advance(10);
        gate.resolve(undefined);
        expectTimeout(await pending, 10);
      });
    },
    SPEC_TIMEOUT_MS,
  );

  it(
    '[B-Effect-coreconc01-02] a defect of an op that stops after the deadline is reported, with the TimeoutLimitError kept as errors',
    async () => {
      await withGate(async (gate) => {
        const clock = manualClock();
        const late = new Error('late-defect');
        const target = op('target')<never>(async () => {
          await gate.promise;
          return throwNow(late);
        });
        const seen = await collectUnhandled(async () => {
          const { pending } = await started(settle(timeout(target, 10)), {
            clock,
          });
          await clock.advance(10);
          gate.resolve(undefined);
          const outer = await pending;
          expect(outer.kind).toBe('ok');
          if (outer.kind !== 'ok') return;
          expect(outer.value.kind).toBe('defect');
          expect(defectOf(outer.value)).toBe(late);
          const errors = suppressedOf(outer.value);
          expect(errors).toHaveLength(1);
          expect(errors?.[0]).toBeInstanceOf(TimeoutLimitError);
          expect(timeoutMs(errors?.[0])).toBe(10);
        });
        expect(seen).toStrictEqual([]);
      });
    },
    SPEC_TIMEOUT_MS,
  );

  it(
    '[B-Effect-coreconc01-02] the abort rejection of a cooperative op is consumed by timeout and nothing is unhandled',
    async () => {
      const clock = manualClock();
      const seen = await collectUnhandled(async () => {
        const { pending } = await started(timeout(delayed(60_000, 'x'), 10), {
          clock,
        });
        await clock.advance(10);
        expectTimeout(await pending, 10);
      });
      expect(seen).toStrictEqual([]);
    },
    SPEC_TIMEOUT_MS,
  );

  it(
    '[B-Effect-coreconc01-53] timeout over a shielded op waits for the shielded source, then fails TimeoutLimitError with the value discarded',
    async () => {
      await withGate(async (gate) => {
        const clock = manualClock();
        let finished = false;
        const src = op('src')(async () => {
          await gate.promise;
          finished = true;
          return 'src-value';
        });
        const { pending, probe } = await started(timeout(shield(src), 10), {
          clock,
        });
        await clock.advance(10);
        await flushAll(TEN_TURNS);
        expect(probe.isDone()).toBe(false);
        gate.resolve(undefined);
        const outcome = await pending;
        expectTimeout(outcome, 10);
        expect(finished).toBe(true);
        expect(JSON.stringify(outcome)).not.toContain('src-value');
      });
    },
    SPEC_TIMEOUT_MS,
  );

  it('[B-Effect-coreconc01-46] an op that can complete without waiting wins over a 0 ms deadline', async () => {
    const clock = manualClock();
    let called = 0;
    const outcome = await run(
      timeout(returning('now'), 0, {
        orElse: () => {
          called += 1;
          return returns('fallback');
        },
      }),
      {},
      { clock },
    );
    expect(outcome).toStrictEqual({ kind: 'ok', value: 'now' });
    expect(called).toBe(0);
  });
});
