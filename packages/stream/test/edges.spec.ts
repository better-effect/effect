import { describe, expect, it } from '@rstest/core';
import { fromReadableStream, map, toReadableStream } from '../src/index.ts';
import { flush, throwNow } from '../../kernel/test/support/ops.ts';
import { collectUnhandled, settledProbe } from '../../kernel/test/support/unhandled.ts';
import { DONE, chunks, collect, counting, start, stop } from './support/sources.ts';

type Controller = ReadableStreamDefaultController<number>;

const STEPS: readonly number[] = Array.from({ length: 31 }, (_value, index) => index);

interface Stopped {
  readonly returned: PromiseSettledResult<unknown>;
  readonly locked: boolean;
}

async function microtasks(count: number): Promise<void> {
  for (let index = 0; index < count; index += 1) await Promise.resolve();
}

async function stopAfter(count: number, act: (controller: Controller) => void): Promise<Stopped> {
  const controllers: Controller[] = [];
  const stream = chunks((controller) => {
    controllers.push(controller);
  });
  const iterator = start(fromReadableStream(stream));
  const waiting = Promise.allSettled([iterator.next()]);
  await flush();
  for (const controller of controllers) act(controller);
  await microtasks(count);
  const [returned] = await Promise.allSettled([stop(iterator)]);
  await waiting;
  return { returned, locked: stream.locked };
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
    const reader = toReadableStream(counting(3, log)).getReader();
    await reader.read();
    await reader.cancel();
    expect(log).toStrictEqual(['pull 1', 'close']);
  });

  it('[STRM-287-8] a cancel aborts the running callback at once and waits for it and the close', async () => {
    const log: string[] = [];
    const gate = Promise.withResolvers<number>();
    const signals: AbortSignal[] = [];
    const unhandled = await collectUnhandled(async () => {
      const lookup = map(async (_value: number, _index, { signal }) => {
        signals.push(signal);
        return gate.promise;
      });
      const reader = toReadableStream(lookup(counting(3, log))).getReader();
      const reading = reader.read();
      await flush();
      const cancelled = reader.cancel();
      expect(signals.map((signal) => signal.aborted)).toStrictEqual([true]);
      const probe = settledProbe(cancelled);
      await flush();
      expect(probe.isDone()).toBe(false);
      expect(log).toStrictEqual(['pull 1']);
      gate.resolve(1);
      await cancelled;
      expect(log).toStrictEqual(['pull 1', 'close']);
      expect(await reading).toStrictEqual(DONE);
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
      expect(stopped, `step ${String(count)}`).toStrictEqual({
        returned: { status: 'fulfilled', value: DONE },
        locked: false,
      });
    }
  });

  it('[STRM-287-3] STRM-24 a return at any step after a failure gives done or that same failure', async () => {
    const boom = new Error('boom');
    for (const count of STEPS) {
      const { returned, locked } = await stopAfter(count, (controller) => {
        controller.error(boom);
      });
      const label = `step ${String(count)}`;
      if (returned.status === 'rejected') expect(returned.reason, label).toBe(boom);
      else expect(returned.value, label).toStrictEqual(DONE);
      expect(locked, label).toBe(false);
    }
  });
});
