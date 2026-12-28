import { describe, expect, it } from '@rstest/core';
import { filter, map, tap } from '../src/index.ts';
import type { Operator, Source } from '../src/index.ts';
import { flush, throwNow } from '../../kernel/test/support/ops.ts';
import { collectUnhandled, settledProbe } from '../../kernel/test/support/unhandled.ts';
import { DONE, collect, counting, held, scripted, start, stop } from './support/sources.ts';

type Work = (signal: AbortSignal) => Promise<number>;
type Item = IteratorResult<number, undefined>;

const HOLDERS: readonly (readonly [string, (work: Work) => Operator<number, number>])[] = [
  ['map', (work) => map(async (_value: number, _index, { signal }) => work(signal))],
  ['tap', (work) => tap(async (_value: number, _index, { signal }) => work(signal))],
];

function same(source: Source<number>): AsyncIterable<number> {
  return map((value: number) => value)(source);
}

function watched(
  reads: string[],
  answer: (key: string, count: number) => unknown,
): () => Promise<Item> {
  const result: Item = { done: false, value: 7 };
  const proxy = new Proxy(result, {
    get: (_target, key): unknown => {
      if (key !== 'done' && key !== 'value') return undefined;
      reads.push(key);
      return answer(key, reads.filter((read) => read === key).length);
    },
  });
  return async () => Promise.resolve(proxy);
}

async function failureOf(work: Promise<unknown>): Promise<unknown> {
  const [settled] = await Promise.allSettled([work]);
  return settled.status === 'rejected' ? settled.reason : undefined;
}

function partsOf(failure: unknown): readonly unknown[] {
  return failure instanceof SuppressedError ? [failure.error, failure.suppressed] : [];
}

describe('stream/iteration', () => {
  it('[STRM-10] each next pulls only what it needs, through a chain and through a filter', async () => {
    const log: string[] = [];
    const chain = tap(() => undefined)(filter(() => true)(same(counting(5, log))));
    const iterator = start(chain);
    expect(await iterator.next()).toStrictEqual({ done: false, value: 1 });
    await flush();
    expect(log).toStrictEqual(['pull 1']);
    expect(await iterator.next()).toStrictEqual({ done: false, value: 2 });
    await flush();
    expect(log).toStrictEqual(['pull 1', 'pull 2']);
    const dropped: string[] = [];
    const third = start(filter((value: number) => value === 3)(counting(5, dropped)));
    expect(await third.next()).toStrictEqual({ done: false, value: 3 });
    await flush();
    expect(dropped).toStrictEqual(['pull 1', 'pull 2', 'pull 3']);
  });

  it('[STRM-11] overlapping next calls settle in call order with the first two elements', async () => {
    const settled: string[] = [];
    const iterator = start(same(counting(3, [])));
    const read = async (name: string): Promise<unknown> => {
      const result = await iterator.next();
      settled.push(name);
      return result;
    };
    expect(await Promise.all([read('first'), read('second')])).toStrictEqual([
      { done: false, value: 1 },
      { done: false, value: 2 },
    ]);
    expect(settled).toStrictEqual(['first', 'second']);
  });

  it('[STRM-12] a break or a repeated return between pulls closes the source once', async () => {
    const broken: string[] = [];
    for await (const value of same(counting(5, broken))) {
      if (value === 2) break;
    }
    expect(broken).toStrictEqual(['pull 1', 'pull 2', 'close']);
    const { source, closes } = scripted(async () => Promise.resolve({ done: false, value: 1 }));
    const iterator = start(same(source));
    await iterator.next();
    expect(await stop(iterator)).toStrictEqual(DONE);
    expect(await stop(iterator)).toStrictEqual(DONE);
    expect(await iterator.next()).toStrictEqual(DONE);
    expect(closes()).toBe(1);
  });

  it('[STRM-13] a stop during a callback waits for the callback and then closes the source once', async () => {
    for (const [name, make] of HOLDERS) {
      for (const ending of ['resolves', 'rejects']) {
        const label = `${name} ${ending}`;
        const log: string[] = [];
        const gate = Promise.withResolvers<number>();
        const operator = make(async () => gate.promise);
        const unhandled = await collectUnhandled(async () => {
          const iterator = start(operator(counting(3, log)));
          const waiting = iterator.next();
          await flush();
          const returned = stop(iterator);
          const probes = [settledProbe(waiting), settledProbe(returned)];
          await flush();
          expect(
            probes.map((probe) => probe.isDone()),
            label,
          ).toStrictEqual([false, false]);
          expect(log, label).toStrictEqual(['pull 1']);
          if (ending === 'rejects') gate.reject(new Error('late'));
          else gate.resolve(1);
          expect(await Promise.all([returned, waiting]), label).toStrictEqual([DONE, DONE]);
          expect(log, label).toStrictEqual(['pull 1', 'close']);
        });
        expect(unhandled, label).toStrictEqual([]);
      }
    }
  });

  it('[STRM-14] a failed read passes its value on and the source is not closed again', async () => {
    const boom = new Error('boom');
    const { source, closes } = scripted(async () => Promise.reject(boom));
    const iterator = start(same(source));
    await expect(iterator.next()).rejects.toBe(boom);
    expect(await iterator.next()).toStrictEqual(DONE);
    expect(closes()).toBe(0);
  });

  it('[STRM-18] a stop aborts the signal of the running callback in the same turn', async () => {
    for (const [name, make] of HOLDERS) {
      const gate = Promise.withResolvers<number>();
      const signals: AbortSignal[] = [];
      const operator = make(async (signal) => {
        signals.push(signal);
        return gate.promise;
      });
      const iterator = start(operator([1, 2]));
      const waiting = iterator.next();
      await flush();
      expect(
        signals.map((signal) => signal.aborted),
        name,
      ).toStrictEqual([false]);
      const returned = stop(iterator);
      expect(
        signals.map((signal) => signal.aborted),
        name,
      ).toStrictEqual([true]);
      const reason: unknown = signals[0]?.reason;
      expect(reason, name).toHaveProperty('name', 'AbortError');
      gate.resolve(1);
      await Promise.all([returned, waiting]);
    }
  });

  it('[STRM-19] a stop during an open pull asks for the close at once and waits for the cleanup', async () => {
    const pull = Promise.withResolvers<Item>();
    const asked = scripted(async () => pull.promise);
    const open = start(same(same(asked.source)));
    const pending = open.next();
    await flush();
    const stopped = stop(open);
    await flush();
    expect(asked.closes()).toBe(1);
    pull.resolve({ done: false, value: 1 });
    expect(await Promise.all([stopped, pending])).toStrictEqual([DONE, DONE]);
    expect(asked.closes()).toBe(1);
    const log: string[] = [];
    const gate = Promise.withResolvers<number>();
    const source = held(gate.promise, () => {
      log.push('close');
    });
    const iterator = start(same(same(source)));
    const waiting = iterator.next();
    await flush();
    const returned = stop(iterator);
    const probes = [settledProbe(waiting), settledProbe(returned)];
    await flush();
    expect(probes.map((probe) => probe.isDone())).toStrictEqual([false, false]);
    expect(log).toStrictEqual([]);
    gate.resolve(1);
    expect(await Promise.all([returned, waiting])).toStrictEqual([DONE, DONE]);
    expect(log).toStrictEqual(['close']);
  });

  it('[STRM-21] a failed close between pulls rejects the return with that failure', async () => {
    const closeBoom = new Error('close');
    const { source, closes } = scripted(
      async () => Promise.resolve({ done: false, value: 1 }),
      async () => Promise.reject(closeBoom),
    );
    const iterator = start(same(source));
    await iterator.next();
    await expect(stop(iterator)).rejects.toBe(closeBoom);
    expect(await iterator.next()).toStrictEqual(DONE);
    expect(closes()).toBe(1);
  });

  it('[STRM-287-4] STRM-21 a failed close during an open pull rejects the return after the pull settles', async () => {
    const closeBoom = new Error('close');
    const gate = Promise.withResolvers<number>();
    const unhandled = await collectUnhandled(async () => {
      const iterator = start(same(held(gate.promise, () => throwNow(closeBoom))));
      const waiting = iterator.next();
      await flush();
      const returned = stop(iterator);
      const probe = settledProbe(returned);
      await flush();
      expect(probe.isDone()).toBe(false);
      gate.resolve(1);
      await expect(returned).rejects.toBe(closeBoom);
      expect(await waiting).toStrictEqual(DONE);
    });
    expect(unhandled).toStrictEqual([]);
  });

  it('[STRM-287-9] a failed close after a failed callback keeps both failures, the close first', async () => {
    const boom = new Error('boom');
    const closeBoom = new Error('close');
    const { source, closes } = scripted(
      async () => Promise.resolve({ done: false, value: 1 }),
      async () => Promise.reject(closeBoom),
    );
    const iterator = start(map(() => throwNow(boom))(source));
    const failure = await failureOf(iterator.next());
    expect(failure).toBeInstanceOf(SuppressedError);
    const [error, suppressed] = partsOf(failure);
    expect(error).toBe(closeBoom);
    expect(suppressed).toBe(boom);
    expect(closes()).toBe(1);
  });

  it('[STRM-22] each element has its own signal, and a later stop leaves the first one alone', async () => {
    const signals: AbortSignal[] = [];
    const gate = Promise.withResolvers<number>();
    const operator = map(async (value: number, _index, { signal }) => {
      signals.push(signal);
      return value === 1 ? value : gate.promise;
    });
    const iterator = start(operator([1, 2]));
    await iterator.next();
    const waiting = iterator.next();
    await flush();
    const returned = stop(iterator);
    gate.resolve(2);
    await Promise.all([returned, waiting]);
    expect(new Set(signals).size).toBe(2);
    expect(signals.map((signal) => signal.aborted)).toStrictEqual([false, true]);
  });

  it('[STRM-23] each field of an iterator result is read once, and value only when done is false', async () => {
    const changing: string[] = [];
    const flips = watched(changing, (key, count) => (key === 'done' ? count > 1 : 7));
    const iterator = start(same(scripted(flips).source));
    expect(await iterator.next()).toStrictEqual({ done: false, value: 7 });
    expect(changing).toStrictEqual(['done', 'value']);
    const ended: string[] = [];
    const ends = watched(ended, () => true);
    expect(await collect(same(scripted(ends).source))).toStrictEqual([]);
    expect(ended).toStrictEqual(['done']);
  });

  it('[STRM-287-5] STRM-23 a result field that throws rejects next with that value and closes nothing', async () => {
    const boom = new Error('boom');
    for (const field of ['done', 'value']) {
      const hostile = watched([], (key) => (key === field ? throwNow(boom) : false));
      const { source, closes } = scripted(hostile);
      const iterator = start(same(source));
      await expect(iterator.next(), field).rejects.toBe(boom);
      expect(await iterator.next(), field).toStrictEqual(DONE);
      expect(closes(), field).toBe(0);
    }
  });
});
