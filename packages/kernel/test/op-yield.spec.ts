import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { op } from '../src/op.ts';
import { run } from '../src/run.ts';
import type { OpContext } from '../src/types.ts';
import { abortController } from './support/abort-controller.ts';
import { expectEqual } from './support/expect-type.ts';
import { afterTask, hostWait, nextTask } from './support/host-timers.ts';

const scheduler = (): PropertyDescriptor | undefined =>
  Object.getOwnPropertyDescriptor(globalThis, 'scheduler');

describe('kernel/op yield', () => {
  it('[OY-01] ctx.yield resolves after one host turn when the op is not aborted', async () => {
    expectEqual<OpContext<never, object>['yield'], () => Promise<void>>();
    const log: string[] = [];
    afterTask(() => {
      log.push('timer');
    });
    const yielding = op('yielding')(async (ctx) => {
      await ctx.yield();
      log.push('resumed');
      return 'resumed';
    });
    expect(await run(yielding, {})).toStrictEqual({ kind: 'ok', value: 'resumed' });
    expect(log).toStrictEqual(['timer', 'resumed']);
  });

  it('[OY-02] ctx.yield rejects with the reason when the signal is aborted before the call', async () => {
    const controller = abortController();
    const body = op('body')(async (ctx) => {
      controller.abort('halt');
      await ctx.yield();
      return 'unreached';
    });
    expect(await run(body, {}, { signal: controller.signal })).toStrictEqual({
      kind: 'aborted',
      reason: 'halt',
    });
  });

  it('[OY-03] ctx.yield rejects with the reason when the abort comes during the yield', async () => {
    const controller = abortController();
    const seen: unknown[] = [];
    const body = op('body')(async (ctx) => {
      afterTask(() => {
        controller.abort('halt');
      });
      try {
        await ctx.yield();
      } catch (error: unknown) {
        seen.push(error);
      }
      return 'caught';
    });
    await run(body, {}, { signal: controller.signal });
    expect(seen).toStrictEqual(['halt']);
  });

  describe('[OY-04] a CPU loop with ctx.yield and no signal check', () => {
    let saved: PropertyDescriptor | undefined;
    beforeEach(() => {
      saved = scheduler();
    });
    afterEach(() => {
      if (saved === undefined) Reflect.deleteProperty(globalThis, 'scheduler');
      else Object.defineProperty(globalThis, 'scheduler', saved);
    });

    const hosts: readonly (readonly [string, unknown])[] = [
      ['fallback', undefined],
      ['platform', { yield: nextTask }],
    ];
    for (const [path, value] of hosts) {
      it(`[OY-04] stops when aborted after 20 ms on the ${path} path`, async () => {
        if (value === undefined) Reflect.deleteProperty(globalThis, 'scheduler');
        else
          Object.defineProperty(globalThis, 'scheduler', {
            value,
            configurable: true,
            writable: true,
          });
        const controller = abortController();
        let lastIndex = -1;
        const loop = op('loop')(async (ctx) => {
          for (let index = 0; index < 10_000_000; index += 1) {
            lastIndex = index;
            if (index % 1_000 === 999) await ctx.yield();
          }
          return 'done';
        });
        const pending = run(loop, {}, { signal: controller.signal });
        await hostWait(20);
        controller.abort('halt');
        expect(await pending).toStrictEqual({ kind: 'aborted', reason: 'halt' });
        expect(lastIndex).toBeLessThan(9_999_999);
      });
    }
  });
});
