import { describe, expect, it } from '@rstest/core';
import { op } from '../src/op.ts';
import { run } from '../src/run.ts';
import { abortController } from './support/abort-controller.ts';
import { NotFound, recordingSink } from './support/attempt-waituntil.ts';
import type { Ctx, Sink } from './support/attempt-waituntil.ts';
import { deferred } from './support/deferred.ts';
import { manualClock } from './support/manual-clock.ts';
import { early, flushAll, onAbort, throwNow } from './support/ops.ts';
import { collectUnhandled, settledProbe } from './support/unhandled.ts';
import { callWith } from './support/call.ts';

const readAttempt = op('readAttempt')(async ({ attempt }) => Promise.resolve(attempt));

describe('core/attempt-waituntil', () => {
  it('[DL-108] a first call sees attempt 1', async () => {
    expect(await readAttempt({})).toEqual({ kind: 'ok', value: 1 });
  });

  it('[DL-108] the run context can carry the attempt', async () => {
    const ctx: Ctx = { attempt: 3 };
    expect(await callWith(readAttempt, { attempt: 3 })).toEqual({ kind: 'ok', value: 3 });
    expect(await run(readAttempt, {}, ctx)).toEqual({ kind: 'ok', value: 3 });
  });

  it('[DL-108] the attempt does not change during one run', async () => {
    const clock = manualClock();
    const twice = op('twice')(async (ctx) => {
      const before = ctx.attempt;
      const waiting = ctx.sleep(10);
      await clock.advance(10);
      await waiting;
      return [before, ctx.attempt];
    });
    const ctx: Ctx = { attempt: 2, clock };
    expect(await callWith(twice, ctx)).toEqual({ kind: 'ok', value: [2, 2] });
  });

  it('[DL-108] an attempt that is not an integer of 1 or more is refused', async () => {
    let started = 0;
    const probe = op('probe')(async () => {
      started += 1;
      return Promise.resolve(1);
    });
    for (const attempt of [0, 1.5, Number.NaN]) {
      const ctx: Ctx = { attempt };
      const refused = early(callWith(probe, ctx));
      await expect(refused).rejects.toBeInstanceOf(RangeError);
      await expect(refused).rejects.toThrow('attempt');
    }
    expect(started).toBe(0);
  });

  it('[DL-108] [DL-210] a sub-op started with use reads the attempt of its parent', async () => {
    const parent = op('parent')(async (ctx) => {
      const child = await ctx.use(readAttempt);
      return [child, ctx.attempt];
    });
    const ctx: Ctx = { attempt: 3 };
    expect(await callWith(parent, ctx)).toEqual({ kind: 'ok', value: [3, 3] });
  });

  it('[DL-210] [regression] a child of a call without a run context reads attempt 1', async () => {
    const parent = op('parent')(async (ctx) => await ctx.use(readAttempt));
    expect(await parent({})).toEqual({ kind: 'ok', value: 1 });
  });

  it('[DL-210] a parent that has aborted cannot start a child with use', async () => {
    const controller = abortController();
    const reason = { why: 'stop' };
    let started = 0;
    const child = op('child')(async () => {
      started += 1;
      return Promise.resolve(1);
    });
    const parent = op('parent')(async (ctx) => {
      controller.abort(reason);
      return await ctx.use(child);
    });
    await expect(callWith(parent, { signal: controller.signal })).rejects.toBe(reason);
    expect(started).toBe(0);
  });

  it('[DL-102] the sink receives one promise per call, at once, and the body does not wait for it', async () => {
    const { sink, seen } = recordingSink();
    const gate = deferred<undefined>();
    let detachedStarted = false;
    const detached = op('detached')(async () => {
      detachedStarted = true;
      await gate.promise;
    });
    let seenDuringCall = -1;
    let startedDuringCall = false;
    const parent = op('parent')(async (ctx) => {
      ctx.waitUntil(detached);
      seenDuringCall = seen.length;
      startedDuringCall = detachedStarted;
      return Promise.resolve(7);
    });
    const ctx: Ctx = { waitUntil: sink };
    expect(await Promise.allSettled([callWith(parent, ctx)])).toStrictEqual([
      { status: 'fulfilled', value: { kind: 'ok', value: 7 } },
    ]);
    expect(seenDuringCall).toBe(1);
    expect(seen[0]).toBeInstanceOf(Promise);
    expect(startedDuringCall).toBe(true);
    const [first] = seen;
    expect(first === undefined ? undefined : settledProbe(first).isDone()).toBe(false);
    gate.resolve(undefined);
    await seen[0];
  });

  it('[DL-102] the detached op gets the same deps and the same clock and random', async () => {
    const { sink, seen } = recordingSink();
    const clock = manualClock(500);
    const random = (): number => 0.25;
    const detached = op<{ deps: { tag: string } }>('detached')(async (ctx) =>
      Promise.resolve([ctx.deps.tag, ctx.now(), ctx.random()]),
    );
    const parent = op<{ deps: { tag: string } }>('parent')(async (ctx) => {
      ctx.waitUntil(detached);
      return Promise.resolve(null);
    });
    const ctx: Ctx = { waitUntil: sink, clock, random };
    const called = await Promise.allSettled([callWith(parent, { ...ctx, deps: { tag: 'd' } })]);
    expect(called).toStrictEqual([{ status: 'fulfilled', value: { kind: 'ok', value: null } }]);
    expect(await seen[0]).toEqual({ kind: 'ok', value: ['d', 500, 0.25] });
  });

  it('[DL-102] the work promise resolves to the detached op’s Result', async () => {
    const { sink, seen } = recordingSink();
    const detached = op('detached')(async () => Promise.resolve(5));
    const parent = op('parent')(async (ctx) => {
      ctx.waitUntil(detached);
      return Promise.resolve(null);
    });
    expect(await Promise.allSettled([callWith(parent, { waitUntil: sink })])).toStrictEqual([
      { status: 'fulfilled', value: { kind: 'ok', value: null } },
    ]);
    expect(await seen[0]).toEqual({ kind: 'ok', value: 5 });
  });

  it('[DL-102] a typed failure of detached work is seen in the promise and does not touch the caller', async () => {
    const { sink, seen } = recordingSink();
    const error = new NotFound({ id: 'x' });
    const detached = op<{ errors: NotFound }>('detached')((ctx) => ctx.fail(error));
    const parent = op('parent')(async (ctx) => {
      ctx.waitUntil(detached);
      return Promise.resolve('done');
    });
    const unhandled = await collectUnhandled(async () => {
      expect(await Promise.allSettled([callWith(parent, { waitUntil: sink })])).toStrictEqual([
        { status: 'fulfilled', value: { kind: 'ok', value: 'done' } },
      ]);
      expect(await seen[0]).toEqual({ kind: 'failure', error });
    });
    expect(unhandled).toEqual([]);
  });

  it('[DL-102] a thrown value of detached work is a defect in the promise, never an unhandled rejection', async () => {
    const { sink, seen } = recordingSink();
    const boom = new Error('boom');
    const detached = op('detached')<never>(async () => Promise.reject(boom));
    const parent = op('parent')(async (ctx) => {
      ctx.waitUntil(detached);
      return Promise.resolve('done');
    });
    const unhandled = await collectUnhandled(async () => {
      expect(await Promise.allSettled([callWith(parent, { waitUntil: sink })])).toStrictEqual([
        { status: 'fulfilled', value: { kind: 'ok', value: 'done' } },
      ]);
      expect(await seen[0]).toEqual({ kind: 'defect', defect: boom });
    });
    expect(unhandled).toEqual([]);
  });

  it('[DL-102] aborting the caller does not abort detached work', async () => {
    const { sink, seen } = recordingSink();
    const gate = deferred<undefined>();
    const started = deferred<undefined>();
    let detachedSignal: AbortSignal | undefined;
    const detached = op('detached')(async ({ signal }) => {
      detachedSignal = signal;
      started.resolve(undefined);
      await gate.promise;
      return 'finished';
    });
    const parent = op('parent')(async (ctx) => {
      ctx.waitUntil(detached);
      const aborted = deferred<undefined>();
      onAbort(ctx.signal, () => {
        aborted.resolve(undefined);
      });
      await aborted.promise;
      return 'parent';
    });
    const controller = abortController();
    const running = run(
      parent,
      {},
      {
        signal: controller.signal,
        waitUntil: sink,
      },
    );
    await started.promise;
    controller.abort('stop');
    await running;
    expect(detachedSignal?.aborted).toBe(false);
    gate.resolve(undefined);
    expect(await seen[0]).toEqual({ kind: 'ok', value: 'finished' });
  });

  it('[DL-102] detached work can start more detached work through the same sink', async () => {
    const { sink, seen } = recordingSink();
    const inner = op('inner')(async () => Promise.resolve('in'));
    const outer = op('outer')(async (ctx) => {
      ctx.waitUntil(inner);
      return Promise.resolve('out');
    });
    const parent = op('parent')(async (ctx) => {
      ctx.waitUntil(outer);
      return Promise.resolve(null);
    });
    expect(await Promise.allSettled([callWith(parent, { waitUntil: sink })])).toStrictEqual([
      { status: 'fulfilled', value: { kind: 'ok', value: null } },
    ]);
    await flushAll();
    expect(seen).toHaveLength(2);
    expect(await seen[0]).toEqual({ kind: 'ok', value: 'out' });
    expect(await seen[1]).toEqual({ kind: 'ok', value: 'in' });
  });

  it('[DL-102] a sink that refuses (capacity) makes waitUntil throw the same value, and the op does not start', async () => {
    const full = new RangeError('background queue is full');
    let started = false;
    const detached = op('detached')(async () => {
      started = true;
      return Promise.resolve(1);
    });
    const parent = op('parent')(async (ctx) => {
      ctx.waitUntil(detached);
      return Promise.resolve(1);
    });
    const refuse: Sink = () => throwNow(full);
    const outcome = await run(parent, {}, { waitUntil: refuse });
    expect(outcome).toEqual({ kind: 'defect', defect: full });
    expect(started).toBe(false);
  });

  it('[DL-102] waitUntil on a context that is already aborted throws the abort reason', async () => {
    const { sink, seen } = recordingSink();
    let started = false;
    const detached = op('detached')(async () => {
      started = true;
      return Promise.resolve(1);
    });
    const parent = op('parent')(async (ctx) => {
      const aborted = deferred<undefined>();
      onAbort(ctx.signal, () => {
        aborted.resolve(undefined);
      });
      await aborted.promise;
      ctx.waitUntil(detached);
      return 1;
    });
    const controller = abortController();
    const running = callWith(parent, {
      signal: controller.signal,
      waitUntil: sink,
    });
    const probe = settledProbe(running);
    controller.abort('stop');
    await flushAll();
    expect(probe.isDone()).toBe(true);
    await expect(running).rejects.toBe('stop');
    expect(seen).toHaveLength(0);
    expect(started).toBe(false);
  });

  it('[DL-102] without a sink, run resolves only after the detached work has settled', async () => {
    const gate = deferred<undefined>();
    const detached = op('detached')(async () => {
      await gate.promise;
    });
    const parent = op('parent')(async (ctx) => {
      ctx.waitUntil(detached);
      return Promise.resolve(1);
    });
    const running = run(parent, {});
    const probe = settledProbe(running);
    await flushAll();
    expect(probe.isDone()).toBe(false);
    gate.resolve(undefined);
    expect(await running).toEqual({ kind: 'ok', value: 1 });
  });

  it('[DL-102] without a sink, a failing or throwing detached op does not change the run’s result', async () => {
    const detached = op('detached')<never>(async () => Promise.reject(new Error('boom')));
    const parent = op('parent')(async (ctx) => {
      ctx.waitUntil(detached);
      return Promise.resolve(1);
    });
    const unhandled = await collectUnhandled(async () => {
      expect(await run(parent, {})).toEqual({ kind: 'ok', value: 1 });
    });
    expect(unhandled).toEqual([]);
  });

  it('[DL-102] with a sink of the caller’s, run does not wait for detached work', async () => {
    const { sink, seen } = recordingSink();
    const gate = deferred<undefined>();
    const detached = op('detached')(async () => {
      await gate.promise;
    });
    const parent = op('parent')(async (ctx) => {
      ctx.waitUntil(detached);
      return Promise.resolve(1);
    });
    expect(await run(parent, {}, { waitUntil: sink })).toEqual({
      kind: 'ok',
      value: 1,
    });
    const [first] = seen;
    expect(first === undefined ? undefined : settledProbe(first).isDone()).toBe(false);
    gate.resolve(undefined);
    await seen[0];
  });

  it('[DL-102] [DL-210] the detached op reads the attempt of its caller', async () => {
    const { sink, seen } = recordingSink();
    const detached = op('detached')(async ({ attempt }) => Promise.resolve(attempt));
    const parent = op('parent')(async (ctx) => {
      ctx.waitUntil(detached);
      return Promise.resolve(ctx.attempt);
    });
    const ctx: Ctx = { attempt: 3, waitUntil: sink };
    expect(await Promise.allSettled([callWith(parent, ctx)])).toStrictEqual([
      { status: 'fulfilled', value: { kind: 'ok', value: 3 } },
    ]);
    expect(await seen[0]).toEqual({ kind: 'ok', value: 3 });
  });
});
