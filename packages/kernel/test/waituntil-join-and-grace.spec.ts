import { describe, expect, it } from '@rstest/core';
import { op } from '../src/op.ts';
import { run } from '../src/run.ts';
import type { Op } from '../src/types.ts';
import { abortController } from './support/abort-controller.ts';
import { NotFound, recordingSink } from './support/attempt-waituntil.ts';
import type { Ctx } from './support/attempt-waituntil.ts';
import { deferred } from './support/deferred.ts';
import { manualClock } from './support/manual-clock.ts';
import { flushAll, untilAborted } from './support/ops.ts';
import { settledProbe } from './support/unhandled.ts';
import { asOp, callWith } from './support/call.ts';
import type { CallObject } from './support/call.ts';

describe('core/attempt-waituntil', () => {
  it('[DL-102] a sub-op started with use reaches the same sink', async () => {
    const { sink, seen } = recordingSink();
    const detached = op('detached')(async () => Promise.resolve('later'));
    const child = op('child')(async (ctx) => {
      ctx.waitUntil(detached);
      return Promise.resolve(null);
    });
    const parent = op('parent')(async (ctx) => {
      await ctx.use(child);
      return 'parent';
    });
    expect(await Promise.allSettled([callWith(parent, { waitUntil: sink })])).toStrictEqual([
      { status: 'fulfilled', value: { kind: 'ok', value: 'parent' } },
    ]);
    expect(seen).toHaveLength(1);
    expect(await seen[0]).toEqual({ kind: 'ok', value: 'later' });
  });

  it('[DL-102] without a sink, run also waits for detached work that a use child started', async () => {
    const gate = deferred<undefined>();
    const detached = op('detached')(async () => {
      await gate.promise;
    });
    const child = op('child')(async (ctx) => {
      ctx.waitUntil(detached);
      return Promise.resolve(null);
    });
    const parent = op('parent')(async (ctx) => {
      await ctx.use(child);
      return 'parent';
    });
    const running = run(parent, {});
    const probe = settledProbe(running);
    await flushAll();
    expect(probe.isDone()).toBe(false);
    gate.resolve(undefined);
    expect(await running).toEqual({ kind: 'ok', value: 'parent' });
  });

  it('[DL-102] without a sink, run also waits for detached work that was started during the join', async () => {
    const first = deferred<undefined>();
    const second = deferred<undefined>();
    const inner = op('inner')(async () => {
      await second.promise;
    });
    const outer = op('outer')(async (ctx) => {
      await first.promise;
      ctx.waitUntil(inner);
    });
    const parent = op('parent')(async (ctx) => {
      ctx.waitUntil(outer);
      return Promise.resolve('parent');
    });
    const running = run(parent, {});
    const probe = settledProbe(running);
    await flushAll();
    first.resolve(undefined);
    await flushAll();
    expect(probe.isDone()).toBe(false);
    second.resolve(undefined);
    expect(await running).toEqual({ kind: 'ok', value: 'parent' });
  });

  it("[B-Effect-coreconc01-06] the join keeps the caller's context fields and never writes to it", async () => {
    const gate = deferred<undefined>();
    const detached = op('detached')(async () => {
      await gate.promise;
    });
    const inner = op('inner')(async (ctx) => {
      ctx.waitUntil(detached);
      return Promise.resolve(1);
    });
    const seenContexts: CallObject[] = [];
    const spy = asOp(async (received) => {
      if (received !== undefined) seenContexts.push(received);
      return callWith(inner, received);
    });
    const marker = Symbol('marker');
    const ctx: Ctx & { readonly extra: string; readonly [marker]: number } = {
      extra: 'preserved',
      [marker]: 7,
    };
    const snapshot = Object.getOwnPropertyDescriptors(ctx);
    const running = run(spy, {}, ctx);
    const probe = settledProbe(running);
    await flushAll();
    expect(seenContexts).toHaveLength(1);
    expect(seenContexts[0]).not.toBe(ctx);
    expect(seenContexts[0]).toMatchObject({ extra: 'preserved' });
    expect(Reflect.get(seenContexts[0] ?? {}, marker)).toBe(7);
    expect(Object.getOwnPropertyDescriptors(ctx)).toEqual(snapshot);
    expect(Reflect.ownKeys(ctx)).toEqual(Reflect.ownKeys(snapshot));
    expect(probe.isDone()).toBe(false);
    gate.resolve(undefined);
    expect(await running).toEqual({ kind: 'ok', value: 1 });
    expect(Object.getOwnPropertyDescriptors(ctx)).toEqual(snapshot);
    expect(Reflect.ownKeys(ctx)).toEqual(Reflect.ownKeys(snapshot));
  });

  it('[DL-102] only an op is accepted', async () => {
    const fine = op('fine')(async () => Promise.resolve(1));
    const failing = op<{ errors: NotFound }>('failing')((ctx) =>
      ctx.fail(new NotFound({ id: 'x' })),
    );
    const needsTag = op<{ deps: { tag: string } }>('needsTag')(async ({ deps }) =>
      Promise.resolve(deps.tag),
    );
    const { sink, seen } = recordingSink();
    const parent = op('parent')(async (ctx) => {
      ctx.waitUntil(fine);
      return Promise.resolve(null);
    });
    const refused = op('refused')(async (ctx) => {
      // @ts-expect-error -- a promise is not an op
      ctx.waitUntil(Promise.resolve(1));
      // @ts-expect-error -- a plain function is not an op
      ctx.waitUntil(() => 1);
      return Promise.resolve(null);
    });
    const typedError = op('typedError')(async (ctx) => {
      ctx.waitUntil(failing);
      return Promise.resolve(null);
    });
    const missingDeps = op('missingDeps')(async (ctx) => {
      // @ts-expect-error -- the context declares no deps, the detached op needs { tag }
      ctx.waitUntil(needsTag);
      return Promise.resolve(null);
    });
    const wrongDeps = op<{ deps: { other: number } }>('wrongDeps')(async (ctx) => {
      // @ts-expect-error -- the context declares { other }, the detached op needs { tag }
      ctx.waitUntil(needsTag);
      return Promise.resolve(null);
    });
    const declaredDeps = op<{ deps: { tag: string } }>('declaredDeps')(async (ctx) => {
      ctx.waitUntil(needsTag);
      return Promise.resolve(null);
    });
    expect(typeof refused).toBe('function');
    expect(typeof typedError).toBe('function');
    expect(typeof missingDeps).toBe('function');
    expect(typeof wrongDeps).toBe('function');
    expect(typeof declaredDeps).toBe('function');
    expect(await Promise.allSettled([callWith(parent, { waitUntil: sink })])).toStrictEqual([
      { status: 'fulfilled', value: { kind: 'ok', value: null } },
    ]);
    expect(seen).toHaveLength(1);
  });

  it('[DL-102] detached work gets the owner’s signal, not a fresh one', async () => {
    const { sink, seen } = recordingSink();
    const owner = abortController();
    const started = deferred<undefined>();
    let detachedSignal: AbortSignal | undefined;
    const detached = op('detached')(async ({ signal }) => {
      detachedSignal = signal;
      started.resolve(undefined);
      return await untilAborted(signal);
    });
    const parent = op('parent')(async (ctx) => {
      ctx.waitUntil(detached);
      return Promise.resolve(1);
    });
    const ctx: Ctx = { waitUntil: sink, shutdown: owner.signal };
    expect(await run(parent, {}, ctx)).toEqual({ kind: 'ok', value: 1 });
    await started.promise;
    expect(detachedSignal).toBe(owner.signal);
    expect(detachedSignal?.aborted).toBe(false);
    owner.abort('bye');
    expect(await seen[0]).toEqual({ kind: 'aborted', reason: 'bye' });
  });

  async function cancelledRun(options: { readonly detachGraceMs?: number }) {
    const clock = manualClock();
    const controller = abortController();
    const started = deferred<undefined>();
    let detachedSignal: AbortSignal | undefined;
    const detached = op('detached')(async ({ signal }) => {
      detachedSignal = signal;
      started.resolve(undefined);
      return await untilAborted(signal);
    });
    const parent = op('parent')(async (ctx) => {
      ctx.waitUntil(detached);
      return Promise.resolve('parent');
    });
    const ctx: Ctx = { clock, signal: controller.signal, ...options };
    const running = run(parent, {}, ctx);
    await started.promise;
    return {
      clock,
      controller,
      running,
      probe: settledProbe(running),
      aborted: () => detachedSignal?.aborted,
    };
  }

  it('[DL-102] with no sink and the owner cancelled, detached work gets a grace period and is then aborted', async () => {
    const cancelled = await cancelledRun({});
    cancelled.controller.abort('stop');
    await cancelled.clock.advance(29_999);
    expect(cancelled.aborted()).toBe(false);
    expect(cancelled.probe.isDone()).toBe(false);
    await cancelled.clock.advance(1);
    expect(cancelled.aborted()).toBe(true);
    expect(await cancelled.running).toEqual({ kind: 'ok', value: 'parent' });
  });

  it('[DL-102] the grace period is configurable and Infinity waits', async () => {
    const short = await cancelledRun({ detachGraceMs: 100 });
    short.controller.abort('stop');
    await short.clock.advance(99);
    expect(short.aborted()).toBe(false);
    await short.clock.advance(1);
    expect(short.aborted()).toBe(true);
    await short.running;

    const forever = await cancelledRun({ detachGraceMs: Infinity });
    forever.controller.abort('stop');
    await forever.clock.advance(1_000_000_000);
    expect(forever.aborted()).toBe(false);
    expect(forever.probe.isDone()).toBe(false);
  });

  it('[DL-102] nothing cancelled means no deadline', async () => {
    const clock = manualClock();
    const gate = deferred<undefined>();
    let detachedSignal: AbortSignal | undefined;
    const detached = op('detached')(async ({ signal }) => {
      detachedSignal = signal;
      await gate.promise;
    });
    const parent = op('parent')(async (ctx) => {
      ctx.waitUntil(detached);
      return Promise.resolve(1);
    });
    const running = run(parent, {}, { clock });
    const probe = settledProbe(running);
    await clock.advance(10 * 3_600_000);
    expect(detachedSignal?.aborted).toBe(false);
    expect(probe.isDone()).toBe(false);
    gate.resolve(undefined);
    expect(await running).toEqual({ kind: 'ok', value: 1 });
  });

  it('[DL-102] waitUntil with no sink and no run is a programming error', async () => {
    let started = false;
    const detached = op('detached')(async () => {
      started = true;
      return Promise.resolve(1);
    });
    const parent = op('parent')(async (ctx) => {
      ctx.waitUntil(detached);
      return Promise.resolve(1);
    });
    await expect(parent({})).rejects.toBeInstanceOf(TypeError);
    expect(started).toBe(false);
  });

  it('[DL-102] waitUntil after the op has settled is a defect', async () => {
    const detached = op('detached')(async () => Promise.resolve(1));
    const kept: { fn?: (sub: Op<unknown, unknown>) => void } = {};
    const parent = op('parent')(async (ctx) => {
      kept.fn = (sub) => {
        ctx.waitUntil(sub);
      };
      return Promise.resolve(1);
    });
    const { sink, seen } = recordingSink();
    await run(parent, {}, { waitUntil: sink });
    expect(() => kept.fn?.(detached)).toThrow(TypeError);
    expect(seen).toHaveLength(0);
    await run(parent, {});
    expect(() => kept.fn?.(detached)).toThrow(TypeError);
  });
  it('[DL-102] the detached op sees the owner’s abort reason when the grace period ends', async () => {
    const clock = manualClock();
    const controller = abortController();
    const started = deferred<undefined>();
    let detachedSignal: AbortSignal | undefined;
    const detached = op('detached')(async (ctx) => {
      detachedSignal = ctx.signal;
      started.resolve(undefined);
      return await untilAborted(ctx.signal);
    });
    const parent = op('parent')(async (ctx) => {
      ctx.waitUntil(detached);
      return Promise.resolve(1);
    });
    const running = run(parent, {}, { clock, signal: controller.signal });
    await started.promise;
    controller.abort('stop');
    await clock.advance(30_000);
    expect(await running).toEqual({ kind: 'ok', value: 1 });
    expect(detachedSignal?.reason).toBe('stop');
  });

  it('[DL-102] two runs on one context object do not end each other’s grace', async () => {
    const clock = manualClock();
    const controller = abortController();
    const shared: Ctx = { clock, signal: controller.signal, detachGraceMs: 50 };
    const quick = op('quick')(async () => Promise.resolve(1));
    const gate = deferred<undefined>();
    const started = deferred<undefined>();
    let detachedSignal: AbortSignal | undefined;
    const detached = op('detached')(async ({ signal }) => {
      detachedSignal = signal;
      started.resolve(undefined);
      return await untilAborted(signal);
    });
    const parent = op('parent')(async (ctx) => {
      await gate.promise;
      ctx.waitUntil(detached);
      return 2;
    });
    const quickRun = run(quick, {}, shared);
    const parentRun = run(parent, {}, shared);
    expect(await quickRun).toEqual({ kind: 'ok', value: 1 });
    gate.resolve(undefined);
    await started.promise;
    controller.abort('stop');
    await clock.advance(50);
    expect(detachedSignal?.aborted).toBe(true);
    expect(await parentRun).toEqual({ kind: 'ok', value: 2 });
  });

  it('[DL-102] an invalid grace period is a defect, not a hang', async () => {
    const detached = op('detached')(async () => Promise.resolve(1));
    const parent = op('parent')(async (ctx) => {
      ctx.waitUntil(detached);
      return Promise.resolve(1);
    });
    for (const detachGraceMs of [Number.NaN, -1]) {
      const result = await run(parent, {}, { detachGraceMs });
      expect(result.kind).toBe('defect');
    }
  });
});
