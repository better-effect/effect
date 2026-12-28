import { describe, expect, it } from '@rstest/core';
import { filter, map, tap } from '../src/index.ts';
import type { Operator, Source } from '../src/index.ts';
import { flush, throwNow } from '../../kernel/test/support/ops.ts';
import { DONE, chunks, collect, counting, start, stop } from './support/sources.ts';

async function* oneToThree(): AsyncGenerator<number, undefined> {
  for (const value of [1, 2, 3]) {
    yield await Promise.resolve(value);
  }
  return undefined;
}

describe('stream/operators', () => {
  it('[STRM-01] [regression] the entry exports exactly the three operators and the two edges', async () => {
    const entry = await import('../src/index.ts');
    expect(Object.keys(entry).toSorted()).toStrictEqual([
      'filter',
      'fromReadableStream',
      'map',
      'tap',
      'toReadableStream',
    ]);
  });

  it('[B-Stream-coreconc04-09] map and filter keep the source order over each kind of source', async () => {
    const keep = filter((value: number | undefined) => value !== undefined);
    const plusTen = map((value: number) => (value % 2 === 0 ? value + 10 : undefined));
    const plusOne = map(async (value: number) =>
      Promise.resolve(value % 2 === 0 ? value + 1 : undefined),
    );
    const same = map((value: number) => value);
    expect(await collect(keep(plusTen([1, 2, 3, 4])))).toStrictEqual([12, 14]);
    expect(await collect(keep(plusOne([1, 2, 3, 4])))).toStrictEqual([3, 5]);
    expect(await collect(keep(plusOne(new Set([1, 2, 3, 4]))))).toStrictEqual([3, 5]);
    expect(await collect(same(counting(3, [])))).toStrictEqual([1, 2, 3]);
    expect(await collect(same(oneToThree()))).toStrictEqual([1, 2, 3]);
    const hidden = chunks((controller) => {
      controller.enqueue(1);
      controller.enqueue(2);
      controller.close();
    });
    expect(await collect(same(hidden))).toStrictEqual([1, 2]);
    expect(hidden.locked).toBe(false);
    expect(await collect(map((letter: string) => letter)('abc'))).toStrictEqual(['a', 'b', 'c']);
    expect(await collect(same([]))).toStrictEqual([]);
  });

  it('[STRM-287-6] B-Stream-coreconc04-09 filter passes the promises of a sync iterable on as they are', async () => {
    const promises = [Promise.resolve(1), Promise.resolve(2)];
    const kept = await collect(filter<Promise<number>>(() => true)(promises));
    expect(kept).toHaveLength(promises.length);
    expect(kept.map((value, index) => value === promises[index])).toStrictEqual([true, true]);
  });

  it('[STRM-04] nothing is read before the first next, and each iteration opens the source again', async () => {
    const log: string[] = [];
    const source: Source<number> = {
      [Symbol.asyncIterator]: () => {
        log.push('open');
        return counting(2, log)[Symbol.asyncIterator]();
      },
    };
    const mapped = map((value: number) => value * 2)(source);
    await flush();
    expect(log).toStrictEqual([]);
    const idle = start(mapped);
    await flush();
    expect(log.filter((entry) => entry !== 'open')).toStrictEqual([]);
    await stop(idle);
    log.length = 0;
    expect(await collect(mapped)).toStrictEqual([2, 4]);
    expect(await collect(mapped)).toStrictEqual([2, 4]);
    expect(log.filter((entry) => entry === 'open')).toHaveLength(2);
  });

  it('[B-Stream-coreconc04-10] the index counts each source element and restarts for each iteration', async () => {
    const letters = ['a', 'b', 'c', 'd', 'e'];
    const seen: number[] = [];
    const firstTwo = filter((_letter: string, index) => {
      seen.push(index);
      return index < 2;
    })(letters);
    expect(await collect(firstTwo)).toStrictEqual(['a', 'b']);
    expect(await collect(firstTwo)).toStrictEqual(['a', 'b']);
    expect(seen).toStrictEqual([0, 1, 2, 3, 4, 0, 1, 2, 3, 4]);
    const positions = map((_letter: string, index) => index)(letters);
    expect(await collect(positions)).toStrictEqual([0, 1, 2, 3, 4]);
    expect(await collect(positions)).toStrictEqual([0, 1, 2, 3, 4]);
    const tapped: number[] = [];
    const watched = tap((_letter: string, index) => tapped.push(index))(letters);
    await collect(watched);
    await collect(watched);
    expect(tapped).toStrictEqual([0, 1, 2, 3, 4, 0, 1, 2, 3, 4]);
  });

  it('[STRM-06] map awaits the promise of its callback and runs one callback at a time', async () => {
    let running = 0;
    let most = 0;
    const slow = map(async (value: number) => {
      running += 1;
      most = Math.max(most, running);
      await flush();
      running -= 1;
      return value * 2;
    });
    const iterator = start(slow([1, 2, 3]));
    const results = await Promise.all([iterator.next(), iterator.next(), iterator.next()]);
    expect(results.map((result) => result.value)).toStrictEqual([2, 4, 6]);
    expect(most).toBe(1);
  });

  it('[B-Stream-coreconc04-50] tap runs its effect once for each element and passes the elements on', async () => {
    let sum = 0;
    const add = tap((value: number) => {
      sum += value;
    });
    expect(await collect(add([1, 1, 2, 3, 5, 8]))).toStrictEqual([1, 1, 2, 3, 5, 8]);
    expect(sum).toBe(20);
    const order: string[] = [];
    const slow = tap(async (value: number) => {
      order.push(`start ${String(value)}`);
      await flush();
      order.push(`end ${String(value)}`);
    });
    for await (const value of slow([1, 2])) order.push(`got ${String(value)}`);
    expect(order).toStrictEqual(['start 1', 'end 1', 'got 1', 'start 2', 'end 2', 'got 2']);
  });

  it('[STRM-287-7] B-Stream-coreconc04-50 tap does not run ahead of a consumer that stops after three elements', async () => {
    const log: string[] = [];
    const seen: number[] = [];
    const source = counting(5, log);
    for await (const value of tap((item: number) => seen.push(item))(source)) {
      if (value === 3) break;
    }
    expect(seen).toStrictEqual([1, 2, 3]);
    expect(log).toStrictEqual(['pull 1', 'pull 2', 'pull 3', 'close']);
    expect(source.closes()).toBe(1);
  });

  it('[STRM-09] a failing callback passes its value on, closes the source once and ends', async () => {
    const boom = new Error('boom');
    const failing: readonly (readonly [string, Operator<number, unknown>])[] = [
      ['map throws', map(() => throwNow(boom))],
      ['filter throws', filter(() => throwNow(boom))],
      ['tap throws', tap(() => throwNow(boom))],
      ['map rejects', map(async () => Promise.reject(boom))],
      ['tap rejects', tap(async () => Promise.reject(boom))],
    ];
    for (const [name, operator] of failing) {
      const log: string[] = [];
      const source = counting(3, log);
      const iterator = start(operator(source));
      await expect(iterator.next(), name).rejects.toBe(boom);
      expect(await iterator.next(), name).toStrictEqual(DONE);
      expect(log, name).toStrictEqual(['pull 1', 'close']);
      expect(source.closes(), name).toBe(1);
    }
  });
});
