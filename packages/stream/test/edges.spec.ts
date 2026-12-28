import { describe, expect, it } from '@rstest/core';
import { fromReadableStream, map, toReadableStream } from '../src/index.ts';
import { flush, throwNow } from '../../kernel/test/support/ops.ts';
import { collectUnhandled, settledProbe } from '../../kernel/test/support/unhandled.ts';
import { DONE, chunks, collect, counting, scripted, start, stop } from './support/sources.ts';

type Controller = ReadableStreamDefaultController<number>;

const STEPS: readonly number[] = Array.from({ length: 31 }, (_value, index) => index);

interface Stopped {
  readonly returned: PromiseSettledResult<unknown>;
  readonly locked: boolean;
  readonly readSettled: boolean;
}

interface OpenedRead {
  readonly controllers: readonly Controller[];
  readonly stream: ReadableStream<number>;
  readonly iterator: AsyncIterator<number, unknown>;
  readonly reading: Promise<IteratorResult<number, unknown>>;
  readonly settled: Promise<PromiseSettledResult<IteratorResult<number, unknown>>[]>;
  readonly readSettled: () => boolean;
}

function openRead(): OpenedRead {
  const controllers: Controller[] = [];
  const stream = chunks((controller) => {
    controllers.push(controller);
  });
  const iterator = start(fromReadableStream(stream));
  const reading = iterator.next();
  const probe = settledProbe(reading);
  return {
    controllers,
    stream,
    iterator,
    reading,
    settled: Promise.allSettled([reading]),
    readSettled: () => probe.isDone(),
  };
}

async function stopAfter(count: number, act: (controller: Controller) => void): Promise<Stopped> {
  const opened = openRead();
  await flush();
  for (const controller of opened.controllers) act(controller);
  for (let step = 0; step < count; step += 1) {
    await Promise.resolve();
  }
  const readSettled = opened.readSettled();
  const [returned] = await Promise.allSettled([stop(opened.iterator)]);
  await opened.settled;
  return { returned, locked: opened.stream.locked, readSettled };
}

async function stopAfterRead(act: (controller: Controller) => void): Promise<Stopped> {
  const opened = openRead();
  await flush();
  for (const controller of opened.controllers) act(controller);
  await opened.settled;
  const [returned] = await Promise.allSettled([stop(opened.iterator)]);
  return { returned, locked: opened.stream.locked, readSettled: true };
}

function expectFailureStop(stopped: Stopped, boom: Error, label: string): void {
  expect(stopped.locked, label).toBe(false);
  if (stopped.readSettled) {
    expect(stopped.returned, label).toStrictEqual({ status: 'fulfilled', value: DONE });
    return;
  }
  if (stopped.returned.status === 'rejected') {
    expect(stopped.returned.reason, label).toBe(boom);
    return;
  }
  expect(stopped.returned, label).toStrictEqual({ status: 'fulfilled', value: DONE });
}

describe('stream/edges', () => {
  it('[STRM-15] toReadableStream reads once for each read and closes at the end', async () => {
    const log: string[] = [];
    const reader = toReadableStream(counting(2, log)).getReader();
    await flush();
    expect(log).toStrictEqual([]);
    expect(await reader.read()).toStrictEqual({ done: false, value: 1 });
    await flush();
    expect(log).toStrictEqual(['pull 1']);
    expect(await reader.read()).toStrictEqual({ done: false, value: 2 });
    expect(await reader.read()).toStrictEqual(DONE);
    expect(log).toStrictEqual(['pull 1', 'pull 2', 'close']);
  });

  it('[STRM-287-1] STRM-15 toReadableStream passes a failure on and closes the source once on cancel', async () => {
    const boom = new Error('boom');
    const failing = toReadableStream(map(() => throwNow(boom))([1])).getReader();
    await expect(failing.read()).rejects.toBe(boom);
    const log: string[] = [];
    const source = counting(3, log);
    const reader = toReadableStream(source).getReader();
    await reader.read();
    await reader.cancel();
    expect(log).toStrictEqual(['pull 1', 'close']);
    expect(source.closes()).toBe(1);
  });

  it('[STRM-287-8] a cancel aborts the running callback at once and waits for it and the close', async () => {
    const log: string[] = [];
    const callback = Promise.withResolvers<number>();
    const cleanup = Promise.withResolvers<undefined>();
    const signals: AbortSignal[] = [];
    let pulls = 0;
    const source = scripted(
      async () => {
        pulls += 1;
        log.push(`pull ${String(pulls)}`);
        return Promise.resolve({ done: false, value: pulls });
      },
      async () => {
        log.push('close');
        await cleanup.promise;
        return DONE;
      },
    );
    const unhandled = await collectUnhandled(async () => {
      const lookup = map(async (_value: number, _index, { signal }) => {
        signals.push(signal);
        return callback.promise;
      });
      const reader = toReadableStream(lookup(source.source)).getReader();
      const reading = reader.read();
      await flush();
      const cancelled = reader.cancel();
      expect(signals.map((signal) => signal.aborted)).toStrictEqual([true]);
      const pending = [settledProbe(reading), settledProbe(cancelled)];
      await flush();
      expect(pending.map((probe) => probe.isDone())).toStrictEqual([false, false]);
      expect(source.closes()).toBe(0);
      expect(log).toStrictEqual(['pull 1']);
      callback.resolve(1);
      await flush();
      const duringCleanup = [settledProbe(reading), settledProbe(cancelled)];
      await flush();
      expect(source.closes()).toBe(1);
      expect(duringCleanup.map((probe) => probe.isDone())).toStrictEqual([false, false]);
      cleanup.resolve(undefined);
      await cancelled;
      expect(log).toStrictEqual(['pull 1', 'close']);
      expect(await reading).toStrictEqual(DONE);
      expect(source.closes()).toBe(1);
    });
    expect(unhandled).toStrictEqual([]);
  });

  it('[STRM-16] a stream with no async iterator is read in order and unlocked at the end and on an error', async () => {
    const boom = new Error('boom');
    const full = chunks((controller) => {
      controller.enqueue(1);
      controller.enqueue(2);
      controller.close();
    });
    expect(await collect(fromReadableStream(full))).toStrictEqual([1, 2]);
    expect(full.locked).toBe(false);
    const broken = chunks((controller) => {
      controller.error(boom);
    });
    await expect(collect(fromReadableStream(broken))).rejects.toBe(boom);
    expect(broken.locked).toBe(false);
    const ordinary = new ReadableStream<number>({
      start(controller) {
        controller.enqueue(1);
        controller.enqueue(2);
        controller.close();
      },
    });
    expect(await collect(fromReadableStream(ordinary))).toStrictEqual([1, 2]);
    expect(ordinary.locked).toBe(false);
    const ordinaryBroken = new ReadableStream<number>({
      start(controller) {
        controller.error(boom);
      },
    });
    await expect(collect(fromReadableStream(ordinaryBroken))).rejects.toBe(boom);
    expect(ordinaryBroken.locked).toBe(false);
  });

  it('[STRM-287-2] STRM-16 a stop cancels the stream and keeps its lock until the cancel hook settles', async () => {
    const log: string[] = [];
    const gate = Promise.withResolvers<undefined>();
    const quiet = chunks(
      () => undefined,
      async () => {
        log.push('cancel');
        await gate.promise;
      },
    );
    const iterator = start(fromReadableStream(quiet));
    const waiting = iterator.next();
    await flush();
    const returned = stop(iterator);
    const probes = [settledProbe(waiting), settledProbe(returned)];
    await flush();
    expect(log).toStrictEqual(['cancel']);
    expect(probes.map((probe) => probe.isDone())).toStrictEqual([false, false]);
    expect(quiet.locked).toBe(true);
    gate.resolve(undefined);
    expect(await Promise.all([returned, waiting])).toStrictEqual([DONE, DONE]);
    expect(quiet.locked).toBe(false);
    expect(log).toStrictEqual(['cancel']);
  });

  it('[STRM-24] a return at any step after the end of a stream gives done and leaves it unlocked', async () => {
    for (const count of STEPS) {
      const stopped = await stopAfter(count, (controller) => {
        controller.close();
      });
      const label = `step ${String(count)}`;
      expect(stopped.returned, label).toStrictEqual({ status: 'fulfilled', value: DONE });
      expect(stopped.locked, label).toBe(false);
    }
  });

  it('[STRM-287-3] STRM-24 a return at any step after a failure gives done or that same failure', async () => {
    const boom = new Error('boom');
    for (const count of STEPS) {
      const stopped = await stopAfter(count, (controller) => {
        controller.error(boom);
      });
      expectFailureStop(stopped, boom, `step ${String(count)}`);
    }
    const late = await stopAfterRead((controller) => {
      controller.error(boom);
    });
    expect(late.returned, 'after the read settled').toStrictEqual({
      status: 'fulfilled',
      value: DONE,
    });
    expect(late.locked, 'after the read settled').toBe(false);
  });
});
