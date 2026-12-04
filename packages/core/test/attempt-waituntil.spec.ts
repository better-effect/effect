/* eslint-disable @typescript-eslint/unbound-method -- OpContext members are methods meant to be destructured by bodies */
import { describe, expect, it } from '@rstest/core';
import { op } from '../src/op.ts';
import { run } from '../src/run.ts';
import { NamedError } from '../src/named-error.ts';
import type { Result } from '../src/result.ts';
import type { Op, RunContext } from '../src/types.ts';
import { deferred } from './support/deferred.ts';
import { manualClock } from './support/manual-clock.ts';
import { flushAll, untilAborted } from './support/ops.ts';
import { collectUnhandled, settledProbe } from './support/unhandled.ts';

class NotFound extends NamedError('NotFound')<{ id: string }> {}

type Work = Promise<Result<unknown, unknown>>;
type Sink = (work: Work) => void;
function recordingSink(): {
  readonly sink: Sink;
  readonly seen: Work[];
} {
  const seen: Work[] = [];
  return {
    sink: (work) => {
      seen.push(work);
    },
    seen,
  };
}

// The new RunContext fields, written as the final API says (`attempt`, `waitUntil`).
type Ctx = RunContext & {
  readonly attempt?: number;
  readonly waitUntil?: Sink;
  readonly shutdown?: AbortSignal;
  readonly detachGraceMs?: number;
};

const readAttempt = op('readAttempt')(({ attempt }) => Promise.resolve(attempt));

describe('core/attempt-waituntil', () => {
  // ---------------------------------------------------------------- attempt

  it('[DL-108] a first call sees attempt 1', async () => {
    expect(await readAttempt({})).toEqual({ kind: 'ok', value: 1 });
  });

  it('[DL-108] the run context can carry the attempt', async () => {
    const ctx: Ctx = { attempt: 3 };
    expect(await readAttempt({}, ctx)).toEqual({ kind: 'ok', value: 3 });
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
    expect(await twice({}, ctx)).toEqual({ kind: 'ok', value: [2, 2] });
  });

  it('[DL-108] an attempt that is not an integer of 1 or more is refused', async () => {
    let started = 0;
    const probe = op('probe')(() => {
      started += 1;
      return Promise.resolve(1);
    });
    for (const attempt of [0, 1.5, Number.NaN]) {
      const ctx: Ctx = { attempt };
      const caught: unknown = await probe({}, ctx).then(
        () => undefined,
        (thrown: unknown) => thrown,
      );
      expect(caught).toBeInstanceOf(RangeError);
      expect((caught as RangeError).message).toContain('attempt');
    }
    expect(started).toBe(0);
  });

  it('[DL-108] a sub-op started with use begins again at attempt 1', async () => {
    const parent = op('parent')(async ({ use, attempt }) => {
      const child = await use(readAttempt);
      return [child, attempt];
    });
    const ctx: Ctx = { attempt: 3 };
    expect(await parent({}, ctx)).toEqual({ kind: 'ok', value: [1, 3] });
  });

  // ---------------------------------------------------------------- waitUntil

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
    const parent = op('parent')(({ waitUntil }) => {
      waitUntil(detached);
      seenDuringCall = seen.length;
      startedDuringCall = detachedStarted;
      return Promise.resolve(7);
    });
    const ctx: Ctx = { waitUntil: sink };
    expect(await parent({}, ctx)).toEqual({ kind: 'ok', value: 7 });
    expect(seenDuringCall).toBe(1);
    expect(seen[0]).toBeInstanceOf(Promise);
    expect(startedDuringCall).toBe(true);
    expect(settledProbe(seen[0] as Work).isDone()).toBe(false);
    gate.resolve(undefined);
    await seen[0];
  });

  it('[DL-102] the detached op gets the same deps and the same clock and random', async () => {
    const { sink, seen } = recordingSink();
    const clock = manualClock(500);
    const random = (): number => 0.25;
    const detached = op<{ deps: { tag: string } }>('detached')(({ deps, now, random: roll }) =>
      Promise.resolve([deps.tag, now(), roll()]),
    );
    const parent = op<{ deps: { tag: string } }>('parent')(({ waitUntil }) => {
      waitUntil(detached);
      return Promise.resolve(null);
    });
    const ctx: Ctx = { waitUntil: sink, clock, random };
    await parent({ tag: 'd' }, ctx);
    expect(await seen[0]).toEqual({ kind: 'ok', value: ['d', 500, 0.25] });
  });

  it('[DL-102] the work promise resolves to the detached op’s Result', async () => {
    const { sink, seen } = recordingSink();
    const detached = op('detached')(() => Promise.resolve(5));
    const parent = op('parent')(({ waitUntil }) => {
      waitUntil(detached);
      return Promise.resolve(null);
    });
    await parent({}, { waitUntil: sink });
    expect(await seen[0]).toEqual({ kind: 'ok', value: 5 });
  });

  it('[DL-102] a typed failure of detached work is seen in the promise and does not touch the caller', async () => {
    const { sink, seen } = recordingSink();
    const error = new NotFound({ id: 'x' });
    const detached = op<{ errors: NotFound }>('detached')(({ fail }) => fail(error));
    const parent = op('parent')(({ waitUntil }) => {
      waitUntil(detached);
      return Promise.resolve('done');
    });
    const unhandled = await collectUnhandled(async () => {
      expect(await parent({}, { waitUntil: sink })).toEqual({
        kind: 'ok',
        value: 'done',
      });
      expect(await seen[0]).toEqual({ kind: 'failure', error });
    });
    expect(unhandled).toEqual([]);
  });

  it('[DL-102] a thrown value of detached work is a defect in the promise, never an unhandled rejection', async () => {
    const { sink, seen } = recordingSink();
    const boom = new Error('boom');
    const detached = op('detached')<never>(() => Promise.reject(boom));
    const parent = op('parent')(({ waitUntil }) => {
      waitUntil(detached);
      return Promise.resolve('done');
    });
    const unhandled = await collectUnhandled(async () => {
      expect(await parent({}, { waitUntil: sink })).toEqual({
        kind: 'ok',
        value: 'done',
      });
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
    const parent = op('parent')(async ({ waitUntil, signal }) => {
      waitUntil(detached);
      await new Promise<void>((resolve) => {
        signal.addEventListener(
          'abort',
          () => {
            resolve();
          },
          { once: true },
        );
      });
      return 'parent';
    });
    const controller = new AbortController();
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
    const inner = op('inner')(() => Promise.resolve('in'));
    const outer = op('outer')(({ waitUntil }) => {
      waitUntil(inner);
      return Promise.resolve('out');
    });
    const parent = op('parent')(({ waitUntil }) => {
      waitUntil(outer);
      return Promise.resolve(null);
    });
    await parent({}, { waitUntil: sink });
    await flushAll();
    expect(seen.length).toBe(2);
    expect(await seen[0]).toEqual({ kind: 'ok', value: 'out' });
    expect(await seen[1]).toEqual({ kind: 'ok', value: 'in' });
  });

  it('[DL-102] a sink that refuses (capacity) makes waitUntil throw the same value, and the op does not start', async () => {
    const full = new RangeError('background queue is full');
    let started = false;
    const detached = op('detached')(() => {
      started = true;
      return Promise.resolve(1);
    });
    const parent = op('parent')(({ waitUntil }) => {
      waitUntil(detached);
      return Promise.resolve(1);
    });
    const refuse: Sink = () => {
      throw full;
    };
    const outcome = await run(parent, {}, { waitUntil: refuse });
    expect(outcome).toEqual({ kind: 'defect', defect: full });
    expect(started).toBe(false);
  });

  it('[DL-102] waitUntil on a context that is already aborted throws the abort reason', async () => {
    const { sink, seen } = recordingSink();
    let started = false;
    const detached = op('detached')(() => {
      started = true;
      return Promise.resolve(1);
    });
    let thrown: unknown;
    const parent = op('parent')(async ({ waitUntil, signal }) => {
      await new Promise<void>((resolve) => {
        signal.addEventListener(
          'abort',
          () => {
            resolve();
          },
          { once: true },
        );
      });
      try {
        waitUntil(detached);
      } catch (caught) {
        thrown = caught;
      }
      return 1;
    });
    const controller = new AbortController();
    const running = parent(
      {},
      {
        signal: controller.signal,
        waitUntil: sink,
      },
    );
    controller.abort('stop');
    await running.catch(() => undefined);
    expect(thrown).toBe('stop');
    expect(seen.length).toBe(0);
    expect(started).toBe(false);
  });

  it('[DL-102] without a sink, run resolves only after the detached work has settled', async () => {
    const gate = deferred<undefined>();
    const detached = op('detached')(async () => {
      await gate.promise;
    });
    const parent = op('parent')(({ waitUntil }) => {
      waitUntil(detached);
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
    const detached = op('detached')<never>(() => Promise.reject(new Error('boom')));
    const parent = op('parent')(({ waitUntil }) => {
      waitUntil(detached);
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
    const parent = op('parent')(({ waitUntil }) => {
      waitUntil(detached);
      return Promise.resolve(1);
    });
    expect(await run(parent, {}, { waitUntil: sink })).toEqual({
      kind: 'ok',
      value: 1,
    });
    expect(settledProbe(seen[0] as Work).isDone()).toBe(false);
    gate.resolve(undefined);
    await seen[0];
  });

  it('[DL-102] the detached op sees attempt 1', async () => {
    const { sink, seen } = recordingSink();
    const detached = op('detached')(({ attempt }) => Promise.resolve(attempt));
    const parent = op('parent')(({ waitUntil, attempt }) => {
      waitUntil(detached);
      return Promise.resolve(attempt);
    });
    const ctx: Ctx = { attempt: 3, waitUntil: sink };
    expect(await parent({}, ctx)).toEqual({ kind: 'ok', value: 3 });
    expect(await seen[0]).toEqual({ kind: 'ok', value: 1 });
  });

  it('[DL-102] a sub-op started with use reaches the same sink', async () => {
    const { sink, seen } = recordingSink();
    const detached = op('detached')(() => Promise.resolve('later'));
    const child = op('child')(({ waitUntil }) => {
      waitUntil(detached);
      return Promise.resolve(null);
    });
    const parent = op('parent')(async ({ use }) => {
      await use(child);
      return 'parent';
    });
    expect(await parent({}, { waitUntil: sink })).toEqual({
      kind: 'ok',
      value: 'parent',
    });
    expect(seen.length).toBe(1);
    expect(await seen[0]).toEqual({ kind: 'ok', value: 'later' });
  });

  it('[DL-102] without a sink, run also waits for detached work that a use child started', async () => {
    const gate = deferred<undefined>();
    const detached = op('detached')(async () => {
      await gate.promise;
    });
    const child = op('child')(({ waitUntil }) => {
      waitUntil(detached);
      return Promise.resolve(null);
    });
    const parent = op('parent')(async ({ use }) => {
      await use(child);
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
    const outer = op('outer')(async ({ waitUntil }) => {
      await first.promise;
      waitUntil(inner);
    });
    const parent = op('parent')(({ waitUntil }) => {
      waitUntil(outer);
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

  it('[B-Effect-coreconc01-06] the join keeps the caller’s context object', async () => {
    const gate = deferred<undefined>();
    const detached = op('detached')(async () => {
      await gate.promise;
    });
    const inner = op('inner')(({ waitUntil }) => {
      waitUntil(detached);
      return Promise.resolve(1);
    });
    const seenContexts: unknown[] = [];
    const spy: Op<number> = (deps, received) => {
      seenContexts.push(received);
      return inner(deps, received);
    };
    const ctx: Ctx = {};
    const running = run(spy, {}, ctx);
    const probe = settledProbe(running);
    await flushAll();
    expect(seenContexts).toHaveLength(1);
    expect(seenContexts[0]).toBe(ctx);
    expect(probe.isDone()).toBe(false);
    gate.resolve(undefined);
    expect(await running).toEqual({ kind: 'ok', value: 1 });
  });

  it('[DL-102] only an op is accepted', async () => {
    const fine = op('fine')(() => Promise.resolve(1));
    const failing = op<{ errors: NotFound }>('failing')(({ fail }) =>
      fail(new NotFound({ id: 'x' })),
    );
    const needsTag = op<{ deps: { tag: string } }>('needsTag')(({ deps }) =>
      Promise.resolve(deps.tag),
    );
    const { sink, seen } = recordingSink();
    const parent = op('parent')(({ waitUntil }) => {
      waitUntil(fine);
      return Promise.resolve(null);
    });
    // Never called: only the compiler looks at these bodies.
    const refused = op('refused')(({ waitUntil }) => {
      // @ts-expect-error a promise is not an op
      waitUntil(Promise.resolve(1));
      // @ts-expect-error a plain function is not an op
      waitUntil(() => 1);
      return Promise.resolve(null);
    });
    const typedError = op('typedError')(({ waitUntil }) => {
      waitUntil(failing);
      return Promise.resolve(null);
    });
    const missingDeps = op('missingDeps')(({ waitUntil }) => {
      // @ts-expect-error the context declares no deps, the detached op needs { tag }
      waitUntil(needsTag);
      return Promise.resolve(null);
    });
    const wrongDeps = op<{ deps: { other: number } }>('wrongDeps')(({ waitUntil }) => {
      // @ts-expect-error the context declares { other }, the detached op needs { tag }
      waitUntil(needsTag);
      return Promise.resolve(null);
    });
    const declaredDeps = op<{ deps: { tag: string } }>('declaredDeps')(({ waitUntil }) => {
      waitUntil(needsTag);
      return Promise.resolve(null);
    });
    expect(typeof refused).toBe('function');
    expect(typeof typedError).toBe('function');
    expect(typeof missingDeps).toBe('function');
    expect(typeof wrongDeps).toBe('function');
    expect(typeof declaredDeps).toBe('function');
    await parent({}, { waitUntil: sink });
    expect(seen.length).toBe(1);
  });
  // ---------------------------------------------------------------- owner signal and grace (user decision S4-15)

  it('[DL-102] detached work gets the owner’s signal, not a fresh one', async () => {
    const { sink, seen } = recordingSink();
    const owner = new AbortController();
    const started = deferred<undefined>();
    let detachedSignal: AbortSignal | undefined;
    const detached = op('detached')(async ({ signal }) => {
      detachedSignal = signal;
      started.resolve(undefined);
      return await untilAborted(signal);
    });
    const parent = op('parent')(({ waitUntil }) => {
      waitUntil(detached);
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
    const controller = new AbortController();
    const started = deferred<undefined>();
    let detachedSignal: AbortSignal | undefined;
    const detached = op('detached')(async ({ signal }) => {
      detachedSignal = signal;
      started.resolve(undefined);
      return await untilAborted(signal);
    });
    const parent = op('parent')(({ waitUntil }) => {
      waitUntil(detached);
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
    const t = await cancelledRun({});
    t.controller.abort('stop');
    await t.clock.advance(29_999);
    expect(t.aborted()).toBe(false);
    expect(t.probe.isDone()).toBe(false);
    await t.clock.advance(1);
    expect(t.aborted()).toBe(true);
    expect(await t.running).toEqual({ kind: 'ok', value: 'parent' });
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
    const parent = op('parent')(({ waitUntil }) => {
      waitUntil(detached);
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
    const detached = op('detached')(() => {
      started = true;
      return Promise.resolve(1);
    });
    let thrown: unknown;
    const parent = op('parent')(({ waitUntil }) => {
      try {
        waitUntil(detached);
      } catch (caught) {
        thrown = caught;
      }
      return Promise.resolve(1);
    });
    await parent({});
    expect(thrown).toBeInstanceOf(TypeError);
    expect(started).toBe(false);
  });

  it('[DL-102] waitUntil after the op has settled is a defect', async () => {
    const detached = op('detached')(() => Promise.resolve(1));
    const kept: { fn?: (sub: Op<unknown, unknown>) => void } = {};
    const parent = op('parent')(({ waitUntil }) => {
      kept.fn = waitUntil;
      return Promise.resolve(1);
    });
    const { sink, seen } = recordingSink();
    await run(parent, {}, { waitUntil: sink });
    expect(() => kept.fn?.(detached)).toThrow(TypeError);
    expect(seen.length).toBe(0);
    // A joining run: the list is gone once the run resolved.
    await run(parent, {});
    expect(() => kept.fn?.(detached)).toThrow(TypeError);
  });
  it('[DL-102] the detached op sees the owner’s abort reason when the grace period ends', async () => {
    const clock = manualClock();
    const controller = new AbortController();
    const started = deferred<undefined>();
    let seenReason: unknown;
    const detached = op('detached')(async ({ signal }) => {
      started.resolve(undefined);
      try {
        return await untilAborted(signal);
      } catch (caught) {
        seenReason = signal.reason;
        throw caught;
      }
    });
    const parent = op('parent')(({ waitUntil }) => {
      waitUntil(detached);
      return Promise.resolve(1);
    });
    const running = run(parent, {}, { clock, signal: controller.signal });
    await started.promise;
    controller.abort('stop');
    await clock.advance(30_000);
    expect(await running).toEqual({ kind: 'ok', value: 1 });
    expect(seenReason).toBe('stop');
  });

  it('[DL-102] two runs on one context object do not end each other’s grace', async () => {
    const clock = manualClock();
    const controller = new AbortController();
    const shared: Ctx = { clock, signal: controller.signal, detachGraceMs: 50 };
    const quick = op('quick')(() => Promise.resolve(1));
    const gate = deferred<undefined>();
    const started = deferred<undefined>();
    let detachedSignal: AbortSignal | undefined;
    const detached = op('detached')(async ({ signal }) => {
      detachedSignal = signal;
      started.resolve(undefined);
      return await untilAborted(signal);
    });
    const parent = op('parent')(async ({ waitUntil }) => {
      await gate.promise;
      waitUntil(detached);
      return 2;
    });
    // B starts while A is still running on the same object; A ends before B detaches anything.
    const a = run(quick, {}, shared);
    const b = run(parent, {}, shared);
    expect(await a).toEqual({ kind: 'ok', value: 1 });
    gate.resolve(undefined);
    await started.promise;
    controller.abort('stop');
    await clock.advance(50);
    expect(detachedSignal?.aborted).toBe(true);
    expect(await b).toEqual({ kind: 'ok', value: 2 });
  });

  it('[DL-102] an invalid grace period is a defect, not a hang', async () => {
    const detached = op('detached')(() => Promise.resolve(1));
    const parent = op('parent')(({ waitUntil }) => {
      waitUntil(detached);
      return Promise.resolve(1);
    });
    for (const detachGraceMs of [Number.NaN, -1]) {
      const result = await run(parent, {}, { detachGraceMs });
      expect(result.kind).toBe('defect');
    }
  });
});
