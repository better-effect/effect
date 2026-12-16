import { describe, expect, it } from '@rstest/core';
import { op } from '../../kernel/src/op.ts';
import { settle } from '../../kernel/src/outcome.ts';
import { run } from '../../kernel/src/run.ts';
import { TimeoutLimitError } from '../../kernel/src/named-error.ts';
import { timeout } from '../src/timeout.ts';
import { returns } from './support/transform.ts';
import type { Op } from '../../kernel/src/types.ts';
import type { Idempotent } from '../src/idempotent.ts';
import { abortController } from '../../kernel/test/support/abort-controller.ts';
import { expectNotAssignable } from '../../kernel/test/support/expect-type.ts';
import { abortListenerCount } from '../../kernel/test/support/listeners.ts';
import { manualClock } from '../../kernel/test/support/manual-clock.ts';
import { waitForHostDelay } from '../../kernel/test/support/native-concurrency.ts';
import {
  abortAware,
  defectOf,
  delayed,
  flushAll,
  reasonOf,
  suppressedOf,
} from '../../kernel/test/support/ops.ts';
import {
  SPEC_TIMEOUT_MS,
  TEN_TURNS,
  expectTimeout,
  started,
  stoppingOnGate,
  timeoutMs,
  watching,
  withGate,
} from './support/timeout-fixtures.ts';

describe('core/timeout-options', () => {
  const invalidLimits: readonly number[] = [-1, -0.5, Number.NaN];
  for (const ms of invalidLimits) {
    it(`[B-Effect-coreconc01-46] a negative or NaN limit is a misuse defect: ${String(ms)}`, async () => {
      const clock = manualClock();
      let bodyCalls = 0;
      const body = op('body')(async () => {
        bodyCalls += 1;
        return Promise.resolve(1);
      });
      let built: Op<number, TimeoutLimitError> | undefined;
      expect(() => {
        built = timeout(body, ms);
      }).not.toThrow();
      expect(built).toBeDefined();
      const outcome = await run(timeout(body, ms), {}, { clock });
      expect(outcome.kind).toBe('defect');
      expect(defectOf(outcome)).toBeInstanceOf(RangeError);
      expect(bodyCalls).toBe(0);
      expect(clock.pending()).toBe(0);
    });
  }

  it(
    '[B-Effect-coreconc01-46] Infinity means no deadline',
    async () => {
      const clock = manualClock();
      const { pending } = await started(timeout(delayed(1_000_000, 1), Infinity), { clock });
      expect(clock.pending()).toBe(1);
      await clock.advance(1_000_000);
      expect(await pending).toStrictEqual({ kind: 'ok', value: 1 });
      expect(clock.pending()).toBe(0);
    },
    SPEC_TIMEOUT_MS,
  );

  it(
    '[B-Effect-coreconc01-51] caller abort during the op aborts the op with the caller reason and the run ends aborted with it',
    async () => {
      const clock = manualClock();
      const controller = abortController();
      const reasons: unknown[] = [];
      const before = abortListenerCount(controller.signal);
      const { pending } = await started(timeout(watching(60_000, reasons), 1_000), {
        clock,
        signal: controller.signal,
      });
      controller.abort('halt');
      const outcome = await pending;
      expect(outcome.kind).toBe('aborted');
      expect(reasonOf(outcome)).toBe('halt');
      expect(reasons).toStrictEqual(['halt']);
      expect(clock.pending()).toBe(0);
      expect(abortListenerCount(controller.signal)).toBe(before);
    },
    SPEC_TIMEOUT_MS,
  );

  it('[B-Effect-coreconc01-51] an already aborted caller signal means the op is never started', async () => {
    const clock = manualClock();
    const controller = abortController();
    controller.abort('gone');
    let bodyCalls = 0;
    const body = op('body')(async () => {
      bodyCalls += 1;
      return Promise.resolve(1);
    });
    const outcome = await run(timeout(body, 100), {}, { clock, signal: controller.signal });
    expect(outcome.kind).toBe('aborted');
    expect(reasonOf(outcome)).toBe('gone');
    expect(bodyCalls).toBe(0);
    expect(clock.pending()).toBe(0);
  });

  it(
    '[B-Effect-coreconc01-51] the deadline waits on the run clock, not on real timers',
    async () => {
      const clock = manualClock();
      const { pending, probe } = await started(timeout(abortAware(), 10), {
        clock,
      });
      await waitForHostDelay(50);
      expect(probe.isDone()).toBe(false);
      await clock.advance(10);
      expectTimeout(await pending, 10);
    },
    SPEC_TIMEOUT_MS,
  );

  it(
    '[B-Effect-coreconc01-45] TimeoutLimitError error carries the configured ms and a readable message',
    async () => {
      const made = new TimeoutLimitError({ ms: 250 });
      expect(made.name).toBe('TimeoutLimitError');
      expect(made.name).toBe('TimeoutLimitError');
      expect(made.ms).toBe(250);
      expect(made.message).toContain('250');
      expect(made).toBeInstanceOf(Error);
      const clock = manualClock();
      const { pending } = await started(timeout(abortAware(), 250), { clock });
      await clock.advance(250);
      const outcome = await pending;
      expectTimeout(outcome, 250);
      expect(outcome.kind === 'failure' ? outcome.error : undefined).toStrictEqual(made);
    },
    SPEC_TIMEOUT_MS,
  );

  it(
    '[B-Effect-coreconc01-45] caller abort while the aborted op is still stopping ends aborted, not TimeoutLimitError',
    async () => {
      await withGate(async (gate) => {
        const clock = manualClock();
        const controller = abortController();
        const { pending, probe } = await started(settle(timeout(stoppingOnGate(gate), 10)), {
          clock,
          signal: controller.signal,
        });
        await clock.advance(10);
        controller.abort('halt');
        await flushAll(TEN_TURNS);
        expect(probe.isDone()).toBe(false);
        gate.resolve(undefined);
        const outer = await pending;
        expect(outer.kind).toBe('ok');
        if (outer.kind !== 'ok') return;
        expect(outer.value.kind).toBe('aborted');
        expect(reasonOf(outer.value)).toBe('halt');
        const errors = suppressedOf(outer.value);
        expect(errors).toHaveLength(1);
        expect(errors?.[0]).toBeInstanceOf(TimeoutLimitError);
        expect(timeoutMs(errors?.[0])).toBe(10);
      });
    },
    SPEC_TIMEOUT_MS,
  );

  it(
    '[B-Effect-coreconc01-46] options come last and the deadline is a plain number of milliseconds',
    async () => {
      const clock = manualClock();
      const { pending } = await started(
        timeout(abortAware(), 100, { orElse: () => returns('fallback') }),
        {
          clock,
        },
      );
      await clock.advance(100);
      expect(await pending).toStrictEqual({ kind: 'ok', value: 'fallback' });
      expectNotAssignable<(target: Op<number>, ms: '100ms') => unknown, typeof timeout>();
      expectNotAssignable<
        (target: Op<number> & Idempotent, ms: '100ms') => unknown,
        typeof timeout
      >();
      expectNotAssignable<Parameters<typeof timeout>[2], () => number>();
    },
    SPEC_TIMEOUT_MS,
  );
});
