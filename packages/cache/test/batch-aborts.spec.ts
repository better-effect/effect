import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { any, ok, op, shield } from '@better-effect/core';
import type { Op, Result } from '@better-effect/core';
import { isFunction } from '@better-effect/kernel/guards';
import { onAborted } from '@better-effect/kernel/internal';
import { fakeClock } from '@better-effect/test';
import { afterEach, describe, expect, it } from '@rstest/core';
import { batch, memo } from '../src/index.ts';
import { MISSING, answerOf, okFor, recording, textOf } from './support/batch.ts';
import { HOUR } from './support/memo-fixtures.ts';
import { call, deferred, flush, untilAborted } from './support/ops.ts';
import { start } from './support/scoped-call.ts';
import { stopWatching, watchUnhandled } from './support/stores.ts';

const WINDOW_MS = 10;
const LEFT = { kind: 'aborted', reason: 'left' };

interface LoaderStart {
  readonly keys: readonly number[];
  readonly signal: AbortSignal;
}

type Lookup = (key: number) => Op<string, Error>;

type Collector = (options: {
  readonly type: 'major';
  readonly execution: 'async';
}) => Promise<void>;

const isCollector = (value: unknown): value is Collector => isFunction(value);

async function collectGarbage(): Promise<void> {
  setFlagsFromString('--expose-gc');
  const collector: unknown = runInNewContext('gc');
  for (let round = 0; round < 3; round += 1) {
    if (isCollector(collector)) await collector({ type: 'major', execution: 'async' });
  }
}

interface ObjectKey {
  readonly id: number;
}

async function settledKey(get: (key: ObjectKey) => Op<string>): Promise<WeakRef<ObjectKey>> {
  const key = { id: 1 };
  expect(await call(get(key))).toStrictEqual({ kind: 'ok', value: 'v1' });
  return new WeakRef(key);
}

describe('cache/batch aborts', () => {
  afterEach(stopWatching);

  it('[B-Request-coreother04-05] a caller that leaves in the window takes its key with it', async () => {
    const clock = fakeClock();
    const { seen, load } = recording();
    const get = batch(load, { window: WINDOW_MS });
    const leaver = start(get(1), { clock });
    const stayer = start(get(2), { clock });
    await flush();
    leaver.abort('left');
    expect(await leaver.done).toStrictEqual(LEFT);
    await clock.advance(WINDOW_MS);
    expect(await stayer.done).toStrictEqual(okFor(2));
    expect(seen).toStrictEqual([[2]]);
  });

  it('[BCW-29] B-Request-coreother04-05 a key stays in the window while another caller waits for it', async () => {
    const clock = fakeClock();
    const { seen, load } = recording();
    const get = batch(load, { window: WINDOW_MS });
    const leaver = start(get(1), { clock });
    const stayer = start(get(1), { clock });
    await flush();
    leaver.abort('left');
    expect(await leaver.done).toStrictEqual(LEFT);
    await clock.advance(WINDOW_MS);
    expect(await stayer.done).toStrictEqual(okFor(1));
    expect(seen).toStrictEqual([[1]]);
  });

  it('[BCW-30] B-Request-coreother04-05 an empty window calls no loader, holds no timer and leaves nothing behind', async () => {
    const clock = fakeClock();
    const { seen, load } = recording();
    const get = batch(load, { window: WINDOW_MS });
    const leaver = start(get(1), { clock });
    await flush();
    expect(clock.pending()).toStrictEqual([WINDOW_MS]);
    leaver.abort('left');
    expect(await leaver.done).toStrictEqual(LEFT);
    await flush();
    expect(clock.pending()).toStrictEqual([]);
    await clock.advance(WINDOW_MS);
    expect(seen).toStrictEqual([]);
    const later = call(get(1), { clock });
    await flush();
    await clock.advance(WINDOW_MS);
    expect(await later).toStrictEqual(okFor(1));
    expect(seen).toStrictEqual([[1]]);
  });

  it('[BCW-01] the signal of a started loader aborts only with its last caller, and with that reason', async () => {
    const started = deferred<LoaderStart>();
    const get = batch<number, string, Error>(async (keys, { signal }) => {
      started.resolve({ keys, signal });
      return await untilAborted(signal);
    });
    const first = start(get(1));
    const second = start(get(2));
    const { keys, signal } = await started.promise;
    expect(keys).toStrictEqual([1, 2]);
    first.abort('first');
    expect(await first.done).toStrictEqual({ kind: 'aborted', reason: 'first' });
    expect(signal.aborted).toBe(false);
    second.abort('second');
    expect(await second.done).toStrictEqual({ kind: 'aborted', reason: 'second' });
    expect(signal.aborted).toBe(true);
    expect(signal.reason).toBe('second');
  });

  it('[BCW-39] two callers of one key keep the started loader until both have left', async () => {
    const started = deferred<LoaderStart>();
    const gate = deferred<undefined>();
    const get = batch<number, string, Error>(async (keys, { signal }) => {
      started.resolve({ keys, signal });
      await gate.promise;
      return keys.map((key) => answerOf(key));
    });
    const first = start(get(1));
    const second = start(get(1));
    const { keys, signal } = await started.promise;
    expect(keys).toStrictEqual([1]);
    first.abort('first');
    expect(await first.done).toStrictEqual({ kind: 'aborted', reason: 'first' });
    expect(signal.aborted).toBe(false);
    second.abort('second');
    expect(await second.done).toStrictEqual({ kind: 'aborted', reason: 'second' });
    expect(signal.aborted).toBe(true);
    expect(signal.reason).toBe('second');
    gate.resolve(undefined);
  });

  it('[BCW-31] callers that stay get their value after another caller left the started loader', async () => {
    const started = deferred<undefined>();
    const gate = deferred<undefined>();
    const get = batch<number, string, Error>(async (keys) => {
      started.resolve(undefined);
      await gate.promise;
      return keys.map((key) => answerOf(key));
    });
    const leaver = start(get(1));
    const stayer = start(get(2));
    await started.promise;
    leaver.abort('left');
    expect(await leaver.done).toStrictEqual(LEFT);
    gate.resolve(undefined);
    expect(await stayer.done).toStrictEqual(okFor(2));
  });

  it('[BCW-32] a caller whose signal is already aborted opens no window', async () => {
    const clock = fakeClock();
    const { seen, load } = recording();
    const get = batch(load, { window: WINDOW_MS });
    const outcome = await call(get(1), { clock, signal: AbortSignal.abort('left') });
    expect(outcome).toStrictEqual(LEFT);
    await flush();
    expect(clock.pending()).toStrictEqual([]);
    expect(seen).toStrictEqual([]);
  });

  async function afterLeaving(
    wrap: (lookup: Lookup) => Lookup,
  ): Promise<readonly (readonly number[])[]> {
    const clock = fakeClock();
    const { seen, load } = recording();
    const get = wrap(batch(load, { window: WINDOW_MS }));
    const leaver = start(get(1), { clock });
    await flush();
    leaver.abort('left');
    expect(await leaver.done).toStrictEqual(LEFT);
    const later = call(get(1), { clock });
    await flush();
    await clock.advance(WINDOW_MS);
    expect(await later).toStrictEqual(okFor(1));
    return seen;
  }

  it('[B-Request-coreother04-07] batch loads once after a caller leaves', async () => {
    expect(await afterLeaving((lookup) => lookup)).toStrictEqual([[1]]);
  });

  it('[BCW-33] B-Request-coreother04-07 memo over batch loads once after a caller leaves', async () => {
    expect(await afterLeaving((lookup) => memo(lookup))).toStrictEqual([[1]]);
  });

  it('[B-Request-coreother04-08] memo over batch drops the key of a caller that left and loads it when asked again', async () => {
    const clock = fakeClock();
    const { seen, load } = recording();
    const get = memo(batch(load, { window: WINDOW_MS }));
    const leaver = start(get(1), { clock });
    const stayer = start(get(2), { clock });
    await flush();
    leaver.abort('left');
    expect(await leaver.done).toStrictEqual(LEFT);
    await clock.advance(WINDOW_MS);
    expect(await stayer.done).toStrictEqual(okFor(2));
    const again = call(get(1), { clock });
    await flush();
    await clock.advance(WINDOW_MS);
    expect(await again).toStrictEqual(okFor(1));
    expect(seen).toStrictEqual([[2], [1]]);
  });

  async function sharedLoad(
    leaving: number,
    staying: number,
  ): Promise<readonly (readonly number[])[]> {
    const clock = fakeClock();
    const { seen, load } = recording();
    const get = memo(batch(load, { window: WINDOW_MS }));
    const callers = [start(get(1), { clock }), start(get(1), { clock })];
    await flush();
    callers[leaving]?.abort('left');
    expect(await callers[leaving]?.done).toStrictEqual(LEFT);
    await clock.advance(WINDOW_MS);
    expect(await callers[staying]?.done).toStrictEqual(okFor(1));
    expect(await call(get(1), { clock })).toStrictEqual(okFor(1));
    return seen;
  }

  it('[BCW-34] B-Request-coreother04-08 memo shares when the first caller leaves', async () => {
    expect(await sharedLoad(0, 1)).toStrictEqual([[1]]);
  });

  it('[BCW-35] B-Request-coreother04-08 memo shares when the second caller leaves', async () => {
    expect(await sharedLoad(1, 0)).toStrictEqual([[1]]);
  });

  it('[B-Request-coreother04-10] memo over batch keeps a typed failure', async () => {
    const { seen, load } = recording();
    const get = memo(batch(load));
    for (const outcome of [await call(get(-1)), await call(get(-1))]) {
      expect(outcome.kind === 'failure' && outcome.error).toBe(MISSING);
    }
    expect(seen).toStrictEqual([[-1]]);
  });

  it('[B-Request-coreother04-12] memo over batch never keeps an aborted load', async () => {
    const started = deferred<undefined>();
    const seen: (readonly number[])[] = [];
    const get = memo(
      batch<number, string, Error>(async (keys, { signal }) => {
        seen.push(keys);
        if (seen.length > 1) return keys.map((key) => answerOf(key));
        started.resolve(undefined);
        return await untilAborted(signal);
      }),
    );
    const leaver = start(get(1));
    await started.promise;
    leaver.abort('left');
    expect(await leaver.done).toStrictEqual(LEFT);
    expect(await call(get(1))).toStrictEqual(okFor(1));
    expect(seen).toStrictEqual([[1], [1]]);
  });

  async function fromListener(
    wrap: (lookup: Lookup) => Lookup,
  ): Promise<readonly (readonly number[])[]> {
    const clock = fakeClock();
    const { seen, load } = recording();
    const get = wrap(batch(load, { window: WINDOW_MS }));
    const retries: Promise<Result<string, Error>>[] = [];
    const retrying: Op<string, Error> = async (deps, ctx) => {
      const pending = get(1)(deps, ctx);
      onAborted(ctx?.signal, () => {
        retries.push(call(get(1), { clock }));
      });
      return await pending;
    };
    const leaver = start(retrying, { clock });
    await flush();
    leaver.abort('left');
    leaver.abort('left again');
    expect(await leaver.done).toStrictEqual(LEFT);
    await flush();
    await clock.advance(WINDOW_MS);
    expect(await Promise.all(retries)).toStrictEqual([okFor(1)]);
    return seen;
  }

  it('[B-Request-coreother04-14] batch serves the retry inside the abort listener', async () => {
    expect(await fromListener((lookup) => lookup)).toStrictEqual([[1]]);
  });

  it('[BCW-36] B-Request-coreother04-14 memo over batch serves the retry inside the abort listener', async () => {
    expect(await fromListener((lookup) => memo(lookup))).toStrictEqual([[1]]);
  });

  it('[B-Request-coreother04-15] memo over batch keeps the winner of competing sources, not the abort of the loser', async () => {
    const clock = fakeClock();
    const started = deferred<undefined>();
    let fastRuns = 0;
    let slowAborts = 0;
    const fast = (keys: readonly number[]): Op<readonly Result<string, Error>[]> =>
      op('fast')(async (ctx) => {
        fastRuns += 1;
        await ctx.sleep(WINDOW_MS, { signal: ctx.signal });
        return keys.map((key) => answerOf(key));
      });
    const slow = (keys: readonly number[]): Op<readonly Result<string, Error>[]> =>
      op('slow')(async (ctx) => {
        onAborted(ctx.signal, () => {
          slowAborts += 1;
        });
        started.resolve(undefined);
        await ctx.sleep(HOUR, { signal: ctx.signal });
        return keys.map(() => ok('slow'));
      });
    const get = memo(
      batch<number, string, Error>(
        async (keys, context) => await call(any([fast(keys), slow(keys)]), context),
      ),
    );
    const first = call(get(1), { clock });
    await started.promise;
    await flush();
    await clock.advance(WINDOW_MS);
    expect(await first).toStrictEqual(okFor(1));
    expect(await call(get(1), { clock })).toStrictEqual(okFor(1));
    expect(fastRuns).toBe(1);
    expect(slowAborts).toBe(1);
  });

  it('[B-Request-coreother04-06] a call inside shield reaches the loader, and its caller ends aborted after it', async () => {
    const clock = fakeClock();
    const { seen, load } = recording();
    const get = batch(load, { window: WINDOW_MS });
    const caller = start(shield(get(1)), { clock });
    await flush();
    caller.abort('left');
    await flush();
    expect(clock.pending()).toStrictEqual([WINDOW_MS]);
    expect(seen).toStrictEqual([]);
    await clock.advance(WINDOW_MS);
    expect(await caller.done).toStrictEqual(LEFT);
    expect(seen).toStrictEqual([[1]]);
  });

  it('[B-Request-coreother04-23] a settled call keeps no reference to its key', async () => {
    const get = batch<ObjectKey, string>(
      async (keys) => await Promise.resolve(keys.map(({ id }) => ok(textOf(id)))),
    );
    const key = await settledKey(get);
    await collectGarbage();
    expect(key.deref()).toBeUndefined();
    expect(await call(get({ id: 2 }))).toStrictEqual({ kind: 'ok', value: 'v2' });
  });

  it('[BCW-05] callers that all leave in the window cause no unhandled rejection', async () => {
    const unhandled = watchUnhandled();
    const clock = fakeClock();
    const { seen, load } = recording();
    const get = batch(load, { window: WINDOW_MS });
    const callers = [1, 1, 2].map((key) => start(get(key), { clock }));
    await flush();
    for (const caller of callers) caller.abort('left');
    expect(await Promise.all(callers.map(async ({ done }) => await done))).toStrictEqual([
      LEFT,
      LEFT,
      LEFT,
    ]);
    await flush();
    await clock.advance(WINDOW_MS);
    await flush();
    unhandled.stop();
    expect(seen).toStrictEqual([]);
    expect(unhandled.seen).toStrictEqual([]);
  });
});
