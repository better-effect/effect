import { describe, expect, it } from '@rstest/core';
import { op } from '../../kernel/src/op.ts';
import { settle } from '../../kernel/src/outcome.ts';
import { provide } from '../src/provide.ts';
import { run } from '../../kernel/src/run.ts';
import { timeout } from '../src/timeout.ts';
import { returns } from './support/transform.ts';
import type { Op } from '../../kernel/src/types.ts';
import { abortController } from '../../kernel/test/support/abort-controller.ts';
import { manualClock } from '../../kernel/test/support/manual-clock.ts';
import {
  abortAware,
  defectOf,
  delayed,
  early,
  failing,
  flushAll,
  onAbort,
  throwNow,
  untilAborted,
} from '../../kernel/test/support/ops.ts';
import {
  SPEC_TIMEOUT_MS,
  TEN_TURNS,
  expectTimeout,
  stoppingOnGate,
  withGate,
} from './support/timeout-fixtures.ts';
import { started } from './support/started.ts';

function neverWithLog(log: string[], label = 'never'): Op<void> {
  return op('timeout-440')(async (ctx) => {
    onAbort(ctx.signal, () => {
      log.push(`${label}:aborted`);
    });
    try {
      await untilAborted(ctx.signal);
    } finally {
      log.push(`${label}:cleanup`);
    }
  });
}

describe('core/timeout-fallback', () => {
  it(
    '[B-Effect-coreconc01-45] deadline 0 with a never-ending op calls orElse once per run, after the op has stopped',
    async () => {
      const clock = manualClock();
      const log: string[] = [];
      const token = { id: 'T' };
      const guarded = timeout(neverWithLog(log), 0, {
        orElse: () => {
          log.push('fallback');
          return returns(token);
        },
      });
      const first = await started(guarded, { clock });
      await clock.advance(0);
      const outcome = await first.pending;
      expect(outcome.kind).toBe('ok');
      expect(outcome.kind === 'ok' ? outcome.value : undefined).toBe(token);
      expect(log).toStrictEqual(['never:aborted', 'never:cleanup', 'fallback']);
      const second = await started(guarded, { clock });
      await clock.advance(0);
      const again = await second.pending;
      expect(again.kind === 'ok' ? again.value : undefined).toBe(token);
      expect(log.filter((entry) => entry === 'fallback')).toHaveLength(2);
    },
    SPEC_TIMEOUT_MS,
  );

  it(
    '[B-Effect-coreconc01-45] orElse is called at the deadline while the aborted op is still stopping',
    async () => {
      await withGate(async (gate) => {
        const clock = manualClock();
        let called = 0;
        const guarded = timeout(stoppingOnGate(gate), 10, {
          orElse: () => {
            called += 1;
            return returns('fallback');
          },
        });
        const { pending, probe } = await started(guarded, { clock });
        await clock.advance(10);
        await flushAll(TEN_TURNS);
        expect(called).toBe(1);
        expect(probe.isDone()).toBe(true);
        expect(await pending).toStrictEqual({ kind: 'ok', value: 'fallback' });
        gate.resolve(undefined);
      });
    },
    SPEC_TIMEOUT_MS,
  );

  it(
    '[B-Effect-coreconc01-50] orElse returning a plain value replaces the op after the deadline',
    async () => {
      const clock = manualClock();
      const { pending } = await started(
        timeout(delayed(60_000, 'slow'), 10, { orElse: () => returns(undefined) }),
        { clock },
      );
      await clock.advance(10);
      expect(await pending).toStrictEqual({ kind: 'ok', value: undefined });
      expect(clock.pending()).toBe(0);
    },
    SPEC_TIMEOUT_MS,
  );

  it(
    '[B-Effect-coreconc01-47] once the fallback has started, the op cannot win',
    async () => {
      await withGate(async (gate) => {
        const clock = manualClock();
        const log: string[] = [];
        let sourceSignal: AbortSignal | undefined;
        let fallbackAborted = false;
        const source = op('source')(async (ctx) => {
          sourceSignal = ctx.signal;
          await ctx.sleep(10);
          log.push('source-continued');
          return 'source';
        });
        const fallbackOp = op('fallbackOp')(async (ctx) => {
          onAbort(ctx.signal, () => {
            fallbackAborted = true;
          });
          await gate.promise;
          return 'fallback';
        });
        const { pending } = await started(timeout(source, 5, { orElse: () => fallbackOp }), {
          clock,
        });
        await clock.advance(5);
        expect(sourceSignal?.aborted).toBe(true);
        expect(log).toStrictEqual([]);
        await clock.advance(10);
        gate.resolve(undefined);
        expect(await pending).toStrictEqual({ kind: 'ok', value: 'fallback' });
        expect(log).toStrictEqual([]);
        expect(fallbackAborted).toBe(false);
      });
    },
    SPEC_TIMEOUT_MS,
  );

  it(
    '[B-Effect-coreconc01-47] orElse returning an op that fails ends in that typed failure',
    async () => {
      const clock = manualClock();
      const { pending } = await started(
        timeout(abortAware(), 10, { orElse: () => failing('fallback-failed') }),
        { clock },
      );
      await clock.advance(10);
      expect(await pending).toStrictEqual({
        kind: 'failure',
        error: 'fallback-failed',
      });
    },
    SPEC_TIMEOUT_MS,
  );

  it(
    '[B-Effect-coreconc01-48] source and fallback see the caller deps, a provide inside the op does not leak',
    async () => {
      const clock = manualClock();
      const tags: string[] = [];
      const inner = op<{ deps: { tag: string } }>('inner')(async (ctx) => {
        tags.push(ctx.deps.tag);
        await untilAborted(ctx.signal);
      });
      const source = provide(inner, { tag: 'inner' });
      const fallback = op<{ deps: { tag: string } }>('fallback')(async (ctx) => {
        tags.push(ctx.deps.tag);
        return Promise.resolve('done');
      });
      const guarded = timeout(source, 10, { orElse: () => fallback });
      const whole = op<{ deps: { tag: string } }>('whole')(async (ctx) => {
        const value = await ctx.use(guarded);
        tags.push(`after:${ctx.deps.tag}`);
        return value;
      });
      const pending = early(run(whole, { tag: 'caller' }, { clock }));
      await flushAll();
      await clock.advance(10);
      expect(await pending).toStrictEqual({ kind: 'ok', value: 'done' });
      expect(tags).toStrictEqual(['inner', 'caller', 'after:caller']);
    },
    SPEC_TIMEOUT_MS,
  );

  it(
    '[B-Effect-coreconc01-48] the fallback receives the caller signal and clock',
    async () => {
      await withGate(async (gate) => {
        const clock = manualClock(1234);
        const controller = abortController();
        let sourceSignal: AbortSignal | undefined;
        let fallbackSignal: AbortSignal | undefined;
        let seenNow: number | undefined;
        const source = op('source')(async (ctx) => {
          sourceSignal = ctx.signal;
          await untilAborted(ctx.signal);
        });
        const fallback = op('fallback')(async (ctx) => {
          fallbackSignal = ctx.signal;
          seenNow = ctx.now();
          await gate.promise;
          return 'done';
        });
        const { pending } = await started(timeout(source, 10, { orElse: () => fallback }), {
          clock,
          signal: controller.signal,
        });
        await clock.advance(10);
        expect(fallbackSignal).toBeDefined();
        expect(fallbackSignal).not.toBe(sourceSignal);
        expect(sourceSignal?.aborted).toBe(true);
        expect(fallbackSignal?.aborted).toBe(false);
        expect(seenNow).toBe(clock.now());
        controller.abort('stop');
        expect(fallbackSignal?.aborted).toBe(true);
        gate.resolve(undefined);
        await pending;
      });
    },
    SPEC_TIMEOUT_MS,
  );

  it(
    '[B-Effect-coreconc01-49] caller abort while the fallback runs aborts the fallback and ends aborted',
    async () => {
      const clock = manualClock();
      const controller = abortController();
      const log: string[] = [];
      let calls = 0;
      const fallback = op('fallback')(async (ctx) => {
        try {
          await untilAborted(ctx.signal);
        } finally {
          log.push('fallback-cleanup');
        }
      });
      const { pending } = await started(
        settle(
          timeout(neverWithLog(log, 'source'), 10, {
            orElse: () => {
              calls += 1;
              return fallback;
            },
          }),
        ),
        { clock, signal: controller.signal },
      );
      await clock.advance(10);
      controller.abort('halt');
      const outer = await pending;
      expect(outer.kind).toBe('ok');
      if (outer.kind !== 'ok') return;
      expect(outer.value).toStrictEqual({ kind: 'aborted', reason: 'halt' });
      expect(log).toContain('fallback-cleanup');
      expect(log.indexOf('source:cleanup')).toBeLessThan(log.indexOf('fallback-cleanup'));
      expect(calls).toBe(1);
    },
    SPEC_TIMEOUT_MS,
  );

  it(
    '[B-Effect-coreconc01-50] orElse that throws is a defect',
    async () => {
      const clock = manualClock();
      const broke = new Error('fallback-broke');
      const { pending } = await started(
        timeout(abortAware(), 10, {
          orElse: () => throwNow(broke),
        }),
        { clock },
      );
      await clock.advance(10);
      const outcome = await pending;
      expect(outcome.kind).toBe('defect');
      expect(defectOf(outcome)).toBe(broke);
    },
    SPEC_TIMEOUT_MS,
  );

  it(
    '[B-Effect-coreconc01-50] without orElse the source is aborted at the deadline and the result is the TimeoutLimitError failure',
    async () => {
      const clock = manualClock();
      let listenerRuns = 0;
      const source = op('source')(async (ctx) => {
        onAbort(ctx.signal, () => {
          listenerRuns += 1;
        });
        await untilAborted(ctx.signal);
      });
      const { pending } = await started(timeout(source, 10), { clock });
      await clock.advance(10);
      expectTimeout(await pending, 10);
      expect(listenerRuns).toBe(1);
    },
    SPEC_TIMEOUT_MS,
  );

  it(
    '[B-Effect-coreconc01-45] orElse is called with no argument and this is undefined',
    async () => {
      const clock = manualClock();
      const seen: { count: number; self: unknown }[] = [];
      function orElseFn(this: unknown, ...args: unknown[]): Op<number> {
        seen.push({ count: args.length, self: this });
        return returns(1);
      }
      const { pending } = await started(timeout(abortAware(), 1, { orElse: orElseFn }), { clock });
      await clock.advance(1);
      await pending;
      expect(seen).toHaveLength(1);
      expect(seen[0]?.count).toBe(0);
      expect(seen[0]?.self).toBeUndefined();
    },
    SPEC_TIMEOUT_MS,
  );
});
