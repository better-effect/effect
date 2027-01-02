import { panic, settleSync } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { abortController } from '../../kernel/test/support/abort-controller.ts';
import { flush } from '../../kernel/test/support/ops.ts';
import { settledProbe } from '../../kernel/test/support/unhandled.ts';
import type {
  ChannelOptions,
  CloseOptions,
  ReceiveOptions,
  SendOptions,
  TryReceiveAllOptions,
} from '../src/index.ts';
import { channel } from '../src/index.ts';

function thrownNow(thunk: () => unknown): unknown {
  const settled = settleSync(thunk);
  return settled.kind === 'defect' ? settled.defect : undefined;
}

function failingField<T extends object>(
  empty: T,
  field: keyof T & string,
  error: Error,
): { readonly options: T; readonly reads: () => number } {
  let reads = 0;
  const options = new Proxy<T>(empty, {
    get: (_target, key): undefined => {
      if (key !== field) return undefined;
      reads += 1;
      return panic(error);
    },
  });
  return { options, reads: () => reads };
}

describe('sync/channel', () => {
  it('[channel:3] each option is read once and a throwing read moves nothing', async () => {
    let overflowReads = 0;
    const dropping = channel<number>(1, {
      get overflow(): 'drop' | 'wait' {
        overflowReads += 1;
        return overflowReads === 1 ? 'drop' : 'wait';
      },
    });
    expect(dropping.trySend(7)).toBe(true);
    expect(dropping.trySend(8)).toBe(false);
    expect(dropping.tryReceive()).toBe(7);
    expect(overflowReads).toBe(1);

    let handOffReads = 0;
    const sliding = channel<number>(0, {
      overflow: 'slide',
      get handOff(): 'first' {
        handOffReads += 1;
        return 'first';
      },
    });
    expect(sliding.trySend(7)).toBe(true);
    expect(sliding.size).toBe(0);
    expect(handOffReads).toBe(1);

    let signalReads = 0;
    const roomy = channel<number>(1);
    const live = abortController();
    await expect(
      roomy.send(7, {
        get signal(): AbortSignal {
          signalReads += 1;
          return live.signal;
        },
      }),
    ).resolves.toBe(true);
    expect(signalReads).toBe(1);
    expect(roomy.tryReceive()).toBe(7);

    let maxReads = 0;
    const queued = channel<number>(2);
    expect(queued.trySend(7)).toBe(true);
    expect(queued.trySend(8)).toBe(true);
    expect(
      queued.tryReceiveAll({
        get max(): number {
          maxReads += 1;
          return maxReads === 1 ? 1 : 2;
        },
      }),
    ).toStrictEqual([7]);
    expect(queued.tryReceive()).toBe(8);
    expect(maxReads).toBe(1);

    let reasonReads = 0;
    let discardReads = 0;
    const closing = channel<number>(1);
    expect(closing.trySend(7)).toBe(true);
    expect(
      closing.close({
        get reason(): string {
          reasonReads += 1;
          return reasonReads === 1 ? 'kept' : 'changed';
        },
        get discard(): boolean {
          discardReads += 1;
          return discardReads > 1;
        },
      }),
    ).toBe(true);
    expect([reasonReads, discardReads, closing.closeReason]).toStrictEqual([1, 1, 'kept']);
    expect(closing.tryReceive()).toBe(7);

    const inner = Symbol('inner');
    const outer = Symbol('outer');
    const reentered = channel<number>(1);
    expect(
      reentered.close({
        get reason(): unknown {
          reentered.close({ reason: inner });
          return outer;
        },
      }),
    ).toBe(false);
    expect(reentered.closeReason).toBe(inner);

    const boom = new Error('overflow read');
    expect(
      thrownNow(() =>
        channel<number>(1, {
          get overflow(): 'wait' {
            return panic(boom);
          },
        }),
      ),
    ).toBe(boom);

    const signalBoom = new Error('signal read');
    const empty = channel<number>(1);
    await expect(
      empty.send(8, {
        get signal(): AbortSignal {
          return panic(signalBoom);
        },
      }),
    ).rejects.toBe(signalBoom);
    expect(empty.tryReceive()).toBeUndefined();
    expect(empty.trySend(7)).toBe(true);
    await expect(
      empty.receive({
        get signal(): AbortSignal {
          return panic(signalBoom);
        },
      }),
    ).rejects.toBe(signalBoom);
    expect(empty.tryReceive()).toBe(7);

    let receiveReads = 0;
    const fed = channel<number>(1);
    expect(fed.trySend(7)).toBe(true);
    await expect(
      fed.receive({
        get signal(): AbortSignal {
          receiveReads += 1;
          return live.signal;
        },
      }),
    ).resolves.toBe(7);
    expect(receiveReads).toBe(1);

    const modeBag: { overflow: 'drop' | 'wait' } = { overflow: 'drop' };
    const modes = channel<number>(1, modeBag);
    modeBag.overflow = 'wait';
    expect(modes.trySend(1)).toBe(true);
    const refused = modes.send(2);
    const refusedProbe = settledProbe(refused);
    await flush();
    expect(refusedProbe.isDone()).toBe(true);
    await expect(refused).resolves.toBe(false);

    const handBag: { overflow: 'slide'; handOff: 'first' | 'newest' } = {
      overflow: 'slide',
      handOff: 'newest',
    };
    const newest = channel<number>(0, handBag);
    handBag.handOff = 'first';
    const replaced = newest.receive();
    const later = newest.receive();
    expect(newest.trySend(1)).toBe(true);
    expect(newest.trySend(2)).toBe(true);
    await expect(replaced).resolves.toBe(2);
    expect(newest.close()).toBe(true);
    await expect(later).resolves.toBeUndefined();

    const sendKept = abortController();
    const sendSwapped = abortController();
    let sendSignal = sendKept.signal;
    let sendReads = 0;
    const sending = channel<number>(0).send(7, {
      get signal(): AbortSignal {
        sendReads += 1;
        return sendSignal;
      },
    });
    const sendingProbe = settledProbe(sending);
    expect(sendReads).toBe(1);
    await flush();
    expect(sendingProbe.isDone()).toBe(false);
    sendSignal = sendSwapped.signal;
    sendSwapped.abort(Symbol('swapped'));
    const sendReason = Symbol('send');
    sendKept.abort(sendReason);
    await expect(sending).rejects.toBe(sendReason);
    expect(sendReads).toBe(1);

    const readKept = abortController();
    const readSwapped = abortController();
    let readSignal = readKept.signal;
    let readReads = 0;
    const reading = channel<number>(0).receive({
      get signal(): AbortSignal {
        readReads += 1;
        return readSignal;
      },
    });
    const readingProbe = settledProbe(reading);
    expect(readReads).toBe(1);
    await flush();
    expect(readingProbe.isDone()).toBe(false);
    readSignal = readSwapped.signal;
    readSwapped.abort(Symbol('swapped'));
    const readReason = Symbol('read');
    readKept.abort(readReason);
    await expect(reading).rejects.toBe(readReason);
    expect(readReads).toBe(1);

    const same = new Error('option read');
    expect(
      thrownNow(() =>
        channel<number>(0, {
          overflow: 'slide',
          get handOff(): 'first' {
            return panic(same);
          },
        }),
      ),
    ).toBe(same);
    const retried = channel<number>(2);
    expect(retried.trySend(7)).toBe(true);
    expect(retried.trySend(8)).toBe(true);
    expect(
      thrownNow(() =>
        retried.tryReceiveAll({
          get max(): number {
            return panic(same);
          },
        }),
      ),
    ).toBe(same);
    expect(retried.size).toBe(2);
    expect(
      thrownNow(() =>
        retried.close({
          get reason(): string {
            return panic(same);
          },
        }),
      ),
    ).toBe(same);
    expect([retried.closed, retried.closeReason]).toStrictEqual([false, undefined]);
    expect(retried.tryReceiveAll()).toStrictEqual([7, 8]);
    expect(retried.close({ reason: 'retry' })).toBe(true);
    expect(retried.closeReason).toBe('retry');

    const grown = channel<number>(3);
    expect(grown.trySend(1)).toBe(true);
    expect(grown.trySend(2)).toBe(true);
    expect(
      grown.tryReceiveAll({
        get max(): number {
          grown.trySend(3);
          return 10;
        },
      }),
    ).toStrictEqual([1, 2, 3]);
    expect(grown.size).toBe(0);

    const trapped = new Error('proxy read');
    const overflow = failingField<ChannelOptions>({}, 'overflow', trapped);
    expect(thrownNow(() => channel<number>(1, overflow.options))).toBe(trapped);
    expect(overflow.reads()).toBe(1);
    const handOff = failingField<ChannelOptions>({}, 'handOff', trapped);
    expect(thrownNow(() => channel<number>(0, handOff.options))).toBe(trapped);
    expect(handOff.reads()).toBe(1);

    const held = channel<number>(1);
    const sendTrap = failingField<SendOptions>({}, 'signal', trapped);
    await expect(held.send(8, sendTrap.options)).rejects.toBe(trapped);
    expect(sendTrap.reads()).toBe(1);
    expect(held.size).toBe(0);
    expect(held.trySend(7)).toBe(true);
    const receiveTrap = failingField<ReceiveOptions>({}, 'signal', trapped);
    await expect(held.receive(receiveTrap.options)).rejects.toBe(trapped);
    expect(receiveTrap.reads()).toBe(1);
    expect(held.size).toBe(1);

    const max = failingField<TryReceiveAllOptions>({}, 'max', trapped);
    expect(thrownNow(() => held.tryReceiveAll(max.options))).toBe(trapped);
    expect(max.reads()).toBe(1);
    expect(held.tryReceive()).toBe(7);

    for (const field of ['reason', 'discard'] as const) {
      const closeTrap = failingField<CloseOptions>({}, field, trapped);
      expect(thrownNow(() => held.close(closeTrap.options))).toBe(trapped);
      expect(closeTrap.reads()).toBe(1);
      expect([held.closed, held.closeReason]).toStrictEqual([false, undefined]);
    }
  });
});
