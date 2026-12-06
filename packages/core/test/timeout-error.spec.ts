import { describe, expect, it } from '@rstest/core';
import { op } from '../../kernel/src/op.ts';
import { recover } from '../src/recover.ts';
import { run } from '../../kernel/src/run.ts';
import { settle } from '../../kernel/src/outcome.ts';
import { timeout } from '../src/timeout.ts';
import type { Op, RunContext } from '../../kernel/src/types.ts';
import { manualClock } from '../../kernel/test/support/manual-clock.ts';
import { delayed, early, flushAll } from '../../kernel/test/support/ops.ts';

const SPEC_TIMEOUT_MS = 3000;

/**
 * The class is read through a dynamic import so that this file compiles before the rename. Until DL-114 is built
 * the export is missing and every test fails on the missing name, which is the reason this spec exists.
 */
interface ErrorClass {
  new (fields: { readonly ms: number; readonly message?: string }): Error;
}

function isErrorClass(value: unknown): value is ErrorClass {
  return typeof value === 'function' && Reflect.get(value, 'prototype') instanceof Error;
}

async function loadClass(): Promise<ErrorClass> {
  const loaded: Record<string, unknown> = await import('../src/index.ts');
  const found = loaded['TimeoutLimitError'];
  if (!isErrorClass(found)) {
    throw new Error('core does not export TimeoutLimitError');
  }
  return found;
}

async function started<A, E>(target: Op<A, E>, ctx?: RunContext) {
  const pending = early(run(target, {}, ctx));
  await flushAll();
  return { pending };
}

describe('core/timeout-error', () => {
  it('[DL-114] core exports TimeoutLimitError and no longer exports Timeout', async () => {
    const loaded: Record<string, unknown> = await import('../src/index.ts');
    const names = Object.keys(loaded);
    expect(names).toContain('TimeoutLimitError');
    expect(names).not.toContain('Timeout');
  });

  it('[DL-114] a TimeoutLimitError names its duration', async () => {
    const TimeoutLimitError = await loadClass();
    const error = new TimeoutLimitError({ ms: 1500 });
    expect(error).toBeInstanceOf(Error);
    expect(error).toBeInstanceOf(TimeoutLimitError);
    expect(error.name).toBe('TimeoutLimitError');
    expect(Reflect.get(error, 'ms')).toBe(1500);
    expect(Reflect.has(error, '_tag')).toBe(false);
  });

  it('[DL-114] the default message states the duration', async () => {
    const TimeoutLimitError = await loadClass();
    const error = new TimeoutLimitError({ ms: 1500 });
    expect(error.message).toBe('timed out after 1500 ms');
    expect(error.stack?.startsWith('TimeoutLimitError')).toBe(true);
  });

  it('[DL-114] an own message wins over the default', async () => {
    const TimeoutLimitError = await loadClass();
    const error = new TimeoutLimitError({ ms: 5, message: 'gave up' });
    expect(error.message).toBe('gave up');
    expect(Reflect.get(error, 'ms')).toBe(5);
  });

  it('[DL-114] wire form', async () => {
    const TimeoutLimitError = await loadClass();
    const error = new TimeoutLimitError({ ms: 1500 });
    const toJSON: unknown = Reflect.get(error, 'toJSON');
    expect(typeof toJSON).toBe('function');
    expect(JSON.parse(JSON.stringify(error))).toEqual({
      name: 'TimeoutLimitError',
      ms: 1500,
    });
    expect(JSON.stringify(error)).toBe('{"name":"TimeoutLimitError","ms":1500}');
  });

  it(
    '[DL-114] a deadline that passes first ends the op with a TimeoutLimitError',
    async () => {
      const TimeoutLimitError = await loadClass();
      const clock = manualClock();
      const { pending } = await started(timeout(delayed(60_000, 'slow'), 20), {
        clock,
      });
      await clock.advance(20);
      const outcome = await pending;
      expect(outcome.kind).toBe('failure');
      if (outcome.kind !== 'failure') return;
      expect(outcome.error).toBeInstanceOf(TimeoutLimitError);
      expect(outcome.error).toMatchObject({ name: 'TimeoutLimitError', ms: 20 });
    },
    SPEC_TIMEOUT_MS,
  );

  it(
    '[DL-114] the signal of the timed op is aborted with a TimeoutLimitError',
    async () => {
      const TimeoutLimitError = await loadClass();
      const clock = manualClock();
      const reasons: unknown[] = [];
      const watching = op('timeout-error-watch')(async (ctx) => {
        try {
          await ctx.sleep(60_000);
        } catch (thrown) {
          reasons.push(thrown);
          throw thrown;
        }
      });
      const { pending } = await started(settle(timeout(watching, 50)), { clock });
      await clock.advance(50);
      await pending;
      expect(reasons[0]).toBeInstanceOf(TimeoutLimitError);
      expect(reasons[0]).toMatchObject({ name: 'TimeoutLimitError', ms: 50 });
    },
    SPEC_TIMEOUT_MS,
  );

  it(
    '[DL-114] recover handles the failure by the new name',
    async () => {
      await loadClass();
      const clock = manualClock();
      const recovered = recover(timeout(delayed(60_000, 'slow'), 20), {
        TimeoutLimitError: (error) => error.ms,
      });
      const { pending } = await started(recovered, { clock });
      await clock.advance(20);
      expect(await pending).toEqual({ kind: 'ok', value: 20 });
    },
    SPEC_TIMEOUT_MS,
  );
});
