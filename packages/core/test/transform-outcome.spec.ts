import { describe, expect, it } from '@rstest/core';
import { op } from '../../kernel/src/op.ts';
import { run } from '../../kernel/src/run.ts';
import { map, mapError, orElse, tap } from '../src/transform.ts';
import type { Op } from '../../kernel/src/types.ts';
import { abortController } from '../../kernel/test/support/abort-controller.ts';
import { abortAware, flush, settledPlain, spy, throwNow } from '../../kernel/test/support/ops.ts';
import { returns, failsWith, throws } from './support/transform.ts';

describe('core/transform', () => {
  type Wrap = (
    source: Op<unknown, unknown>,
    spyFn: (value: unknown) => unknown,
  ) => Op<unknown, unknown>;
  const wraps: readonly { readonly name: string; readonly wrap: Wrap }[] = [
    { name: 'map', wrap: (source, f) => map(source, f) },
    { name: 'mapError', wrap: (source, f) => mapError(source, f) },
    { name: 'tap', wrap: (source, f) => tap(source, f) },
    { name: 'orElse', wrap: (source, f) => orElse(source, (v) => returns(f(v))) },
  ];

  for (const { name, wrap } of wraps) {
    it(`[B-Cause-coreconc01-04] no callback runs for a defect and the same thrown value comes out (${name})`, async () => {
      const x = new Error('X');
      const callback = spy((v: unknown) => v);
      const outcome = await settledPlain(wrap(throws(x), callback.fn));
      expect(outcome.kind).toBe('defect');
      expect(outcome.kind === 'defect' && Object.is(outcome.defect, x)).toBe(true);
      expect(callback.calls).toHaveLength(0);
    });

    it(`[B-Exit-coreconc02-02] no callback runs for an abort and the same reason comes out (${name})`, async () => {
      const reason = { why: 'R' };
      const controller = abortController();
      const callback = spy((v: unknown) => v);
      const pending = settledPlain(wrap(abortAware(), callback.fn), {
        signal: controller.signal,
      });
      await flush();
      controller.abort(reason);
      const outcome = await pending;
      expect(outcome.kind).toBe('aborted');
      expect(outcome.kind === 'aborted' && Object.is(outcome.reason, reason)).toBe(true);
      expect(callback.calls).toHaveLength(0);
    });
  }

  it('[B-Cause-coreconc01-04] mapError leaves an ok outcome untouched', async () => {
    const f = spy((e: never) => e);
    const outcome = await settledPlain(mapError(returns('v'), f.fn));
    expect(outcome).toStrictEqual({ kind: 'ok', value: 'v' });
    expect(f.calls).toHaveLength(0);
  });

  const boom = new Error('T');
  const throwingRows: readonly {
    readonly name: string;
    readonly build: () => Op<unknown, unknown>;
  }[] = [
    {
      name: 'map',
      build: () => map(returns(1), (): number => throwNow(boom)),
    },
    {
      name: 'mapError',
      build: () => mapError(failsWith('e'), (): string => throwNow(boom)),
    },
    {
      name: 'tap',
      build: () => tap(returns(1), () => throwNow(boom)),
    },
    {
      name: 'orElse',
      build: () => orElse(failsWith('e'), (): Op<never> => throwNow(boom)),
    },
  ];
  for (const row of throwingRows) {
    it(`[B-Effect-coreconc01-85] a throw inside a callback is a defect with that value (${row.name})`, async () => {
      const target = row.build();
      const outcome = await settledPlain(target);
      expect(outcome.kind).toBe('defect');
      expect(outcome.kind === 'defect' && Object.is(outcome.defect, boom)).toBe(true);
      const raw = await run(target, {});
      expect(raw.kind).toBe('defect');
      expect(raw.kind === 'defect' && Object.is(raw.defect, boom)).toBe(true);
    });
  }

  const rejectedRows: readonly {
    readonly name: string;
    readonly build: () => Op<unknown, unknown>;
  }[] = [
    { name: 'tap', build: () => tap(returns(1), async () => await Promise.reject(boom)) },
    {
      name: 'orElse',
      build: () => orElse(failsWith('e'), () => op('reject')(async () => Promise.reject(boom))),
    },
  ];
  for (const row of rejectedRows) {
    it(`[B-Result-coreother04-06] a rejection inside an asynchronous callback is a defect (${row.name})`, async () => {
      const outcome = await settledPlain(row.build());
      expect(outcome.kind).toBe('defect');
      expect(outcome.kind === 'defect' && Object.is(outcome.defect, boom)).toBe(true);
    });
  }

  it('[B-Effect-coreconc01-56] a callback that aborts its own run stops the next callback', async () => {
    const controller = abortController();
    const f1 = spy<[number], number>(() => {
      controller.abort('stop');
      return 2;
    });
    const f2 = spy((n: number) => n);
    const outcome = await settledPlain(map(map(returns(1), f1.fn), f2.fn), {
      signal: controller.signal,
    });
    expect(f1.calls).toHaveLength(1);
    expect(f2.calls).toHaveLength(0);
    expect(outcome).toStrictEqual({ kind: 'aborted', reason: 'stop' });
  });

  const guardRows = ['tap', 'map', 'orElse'] as const;
  for (const next of guardRows) {
    it(`[B-Effect-coreconc01-56] the abort check also guards tap, mapError and orElse (${next})`, async () => {
      const controller = abortController();
      const spyFn = spy((v: unknown) => v);
      let wrapped: Op<unknown, unknown>;
      if (next === 'orElse') {
        const inner = mapError(failsWith('x'), (e) => {
          controller.abort('stop');
          return e;
        });
        wrapped = orElse(inner, (v) => returns(spyFn.fn(v)));
      } else {
        const inner = map(returns(1), (n) => {
          controller.abort('stop');
          return n;
        });
        wrapped = next === 'tap' ? tap(inner, spyFn.fn) : map(inner, spyFn.fn);
      }
      const outcome = await settledPlain(wrapped, { signal: controller.signal });
      expect(spyFn.calls).toHaveLength(0);
      expect(outcome).toStrictEqual({ kind: 'aborted', reason: 'stop' });
    });
  }

  it('[B-Effect-coreconc01-56] [regression] a source that aborts its own run and fails stops the mapError callback', async () => {
    const controller = abortController();
    const rewrite = spy((error: string) => error);
    const source: Op<never, string> = op<{ errors: string }>('source')(({ fail }) => {
      controller.abort('stop');
      return fail('x');
    });
    const outcome = await settledPlain(mapError(source, rewrite.fn), { signal: controller.signal });
    expect(outcome).toStrictEqual({ kind: 'aborted', reason: 'stop' });
    expect(rewrite.calls).toHaveLength(0);
  });

  it('[B-Effect-coreconc01-90] twenty thousand nested orElse layers do not overflow the stack', async () => {
    const last = new Error('LAST');
    let layer: Op<never, number> = failsWith(0);
    for (let k = 1; k < 20_000; k += 1) {
      const below = layer;
      layer = orElse(below, (e) => failsWith(e + 1));
    }
    const chain = orElse(layer, (): never => throwNow(last));
    let finalized = 0;
    const body = op('body')(async ({ use }) => {
      try {
        return await use(chain);
      } finally {
        finalized += 1;
      }
    });
    const outcome = await settledPlain(body);
    expect(outcome.kind).toBe('defect');
    expect(outcome.kind === 'defect' && Object.is(outcome.defect, last)).toBe(true);
    expect(outcome.kind === 'defect' && outcome.defect instanceof RangeError).toBe(false);
    expect(finalized).toBe(1);
  });

  it('[B-Effect-coreconc01-90] a handler throw is a defect, so outer handlers are not reached', async () => {
    const t = new Error('T');
    const spyOuter = spy<[unknown], Op<string>>(() => returns('outer'));
    const outcome = await settledPlain(
      orElse(
        orElse(failsWith('e'), (): never => throwNow(t)),
        spyOuter.fn,
      ),
    );
    expect(outcome.kind).toBe('defect');
    expect(outcome.kind === 'defect' && Object.is(outcome.defect, t)).toBe(true);
    expect(spyOuter.calls).toHaveLength(0);
  });
});
