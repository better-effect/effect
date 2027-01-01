import { panic } from '@better-effect/kernel';
import { onAborted } from '@better-effect/kernel/internal';
import {
  checkCount,
  checkItem,
  checkOverflow,
  claim,
  claimAll,
  described,
  ending,
  remove,
  sendInto,
  takeBatch,
  throwIfCancelled,
} from './waiting.ts';
import type { Waiter, WaitingSender } from './waiting.ts';

/**
 * A value a channel can carry: a primitive, an object or null, never undefined.
 *
 * @see https://better-effect.dev/api/sync/Item
 */
export type Item = string | number | boolean | bigint | symbol | object | null;

/**
 * How a full channel treats the next item: wait, drop or slide.
 *
 * @see https://better-effect.dev/api/sync/Overflow
 */
export type Overflow = 'wait' | 'drop' | 'slide';

/**
 * Which send a waiting receiver takes, with `newest` for migrated Effect code only.
 *
 * @see https://better-effect.dev/api/sync/HandOff
 */
export type HandOff = 'first' | 'newest';

/**
 * Optional overflow and hand-off settings, with `newest` for migrated Effect code only.
 *
 * @see https://better-effect.dev/api/sync/ChannelOptions
 */
export interface ChannelOptions {
  readonly overflow?: Overflow;
  readonly handOff?: HandOff;
}

/**
 * An optional close reason and the `discard` option (default: `false`) for dropping queued items.
 *
 * @see https://better-effect.dev/api/sync/CloseOptions
 */
export interface CloseOptions {
  readonly reason?: unknown;
  readonly discard?: boolean;
}

/**
 * The abort signal of one send.
 *
 * @see https://better-effect.dev/api/sync/SendOptions
 */
export interface SendOptions {
  readonly signal?: AbortSignal;
}

/**
 * The abort signal of one receive.
 *
 * @see https://better-effect.dev/api/sync/ReceiveOptions
 */
export interface ReceiveOptions {
  readonly signal?: AbortSignal;
}

/**
 * The upper bound on how many ready items one non-waiting read takes.
 *
 * @see https://better-effect.dev/api/sync/TryReceiveAllOptions
 */
export interface TryReceiveAllOptions {
  readonly max?: number;
}

/**
 * Writes items into a channel and closes it.
 *
 * @see https://better-effect.dev/api/sync/Sender
 */
export interface Sender<T extends Item> {
  readonly send: (value: T, options?: SendOptions) => Promise<boolean>;
  readonly trySend: (value: T) => boolean;
  readonly close: (options?: CloseOptions) => boolean;
  readonly closed: boolean;
  readonly closeReason: unknown;
}

/**
 * Reads items from a channel until the queue ends.
 *
 * @see https://better-effect.dev/api/sync/Receiver
 */
export interface Receiver<T extends Item> extends AsyncIterable<T> {
  readonly receive: (options?: ReceiveOptions) => Promise<T | undefined>;
  readonly tryReceive: () => T | undefined;
  readonly tryReceiveAll: (options?: TryReceiveAllOptions) => T[];
  readonly size: number;
  readonly done: Promise<void>;
  readonly closed: boolean;
  readonly closeReason: unknown;
}

/**
 * A bounded queue with a fixed capacity, a sender and a receiver.
 *
 * @see https://better-effect.dev/api/sync/Channel
 */
export interface Channel<T extends Item> extends Sender<T>, Receiver<T> {
  readonly capacity: number;
}

/**
 * The settings of a `channel` or a `close` call that omits them.
 *
 * @see https://better-effect.dev/api/sync/CHANNEL_DEFAULTS
 */
export const CHANNEL_DEFAULTS: Readonly<
  Required<ChannelOptions> & Required<Pick<CloseOptions, 'discard'>>
> = Object.freeze({ overflow: 'wait', discard: false, handOff: 'first' });

const HAND_OFFS: readonly string[] = Object.freeze(['first', 'newest']);

interface Slot<T> {
  value: T | undefined;
}

type Deliver<T> = (slot: Slot<T>) => void;

interface WaitingReceiver<T> extends Waiter {
  readonly deliver: Deliver<T>;
}

interface WaitingRead<T> {
  readonly promise: Promise<Slot<T> | undefined>;
  readonly stop: () => void;
}

function checkModes(capacity: number, overflow: string, handOff: string): void {
  checkOverflow('channel', overflow);
  if (!HAND_OFFS.includes(handOff)) {
    panic(new RangeError(`channel: handOff must be first or newest, got ${described(handOff)}`));
  }
  if (handOff === 'newest' && (capacity !== 0 || overflow !== 'slide')) {
    panic(new RangeError("channel: handOff 'newest' needs capacity 0 and overflow 'slide'"));
  }
}

/**
 * Makes a bounded queue that stores at most `capacity` items.
 *
 * @see https://better-effect.dev/api/sync/channel
 */
export function channel<T extends Item>(capacity: number, options?: ChannelOptions): Channel<T> {
  const overflow = options?.overflow ?? CHANNEL_DEFAULTS.overflow;
  const handOff = options?.handOff ?? CHANNEL_DEFAULTS.handOff;
  checkCount('channel', capacity, 'capacity');
  checkModes(capacity, overflow, handOff);

  const buffer: T[] = [];
  const waitingSenders: WaitingSender<T>[] = [];
  const waitingReceivers: WaitingReceiver<T>[] = [];
  const { done, end } = ending();
  let closed = false;
  let closeReason: unknown;
  let newestSlot: Slot<T> | undefined;

  function finishIfDrained(): void {
    if (!closed || buffer.length > 0 || waitingSenders.length > 0) return;
    for (const receiver of claimAll(waitingReceivers)) receiver.deliver({ value: undefined });
    end();
  }

  function place(value: T): boolean | undefined {
    if (closed) return false;
    if (newestSlot !== undefined) {
      newestSlot.value = value;
      return true;
    }
    const receiver = claim(waitingReceivers);
    if (receiver !== undefined) {
      const slot: Slot<T> = { value };
      if (handOff === 'newest') newestSlot = slot;
      receiver.deliver(slot);
      return true;
    }
    if (buffer.length < capacity) {
      buffer.push(value);
      return true;
    }
    if (overflow === 'drop') return false;
    if (overflow === 'wait') return undefined;
    if (capacity > 0) {
      buffer.shift();
      buffer.push(value);
    }
    return true;
  }

  function take(): T | undefined {
    const head = buffer.shift();
    const sender = claim(waitingSenders);
    if (sender !== undefined) {
      if (head !== undefined) buffer.push(sender.value);
      sender.settle(true);
    }
    finishIfDrained();
    return head === undefined ? sender?.value : head;
  }

  const send = sendInto<T>({
    owner: 'channel',
    waiting: waitingSenders,
    place,
    withdrawn: finishIfDrained,
  });

  function trySend(value: T): boolean {
    checkItem('channel', value);
    return place(value) === true;
  }

  function awaitItem(signal: AbortSignal | undefined): WaitingRead<T> {
    const { promise, resolve } = Promise.withResolvers<Slot<T> | undefined>();
    const receiver: WaitingReceiver<T> = {
      signal,
      deliver: resolve,
      cancel: () => {
        resolve(undefined);
      },
    };
    const stop = onAborted(signal, () => {
      if (remove(waitingReceivers, receiver)) receiver.cancel();
    });
    throwIfCancelled(signal, stop);
    const late = take();
    if (late !== undefined || closed) resolve({ value: late });
    else waitingReceivers.push(receiver);
    return { promise, stop };
  }

  async function receive(receiveOptions?: ReceiveOptions): Promise<T | undefined> {
    const signal = receiveOptions?.signal;
    signal?.throwIfAborted();
    const ready = take();
    if (ready !== undefined || closed) return ready;
    const { promise, stop } = awaitItem(signal);
    const slot = await promise;
    stop();
    if (slot === undefined) return panic(signal?.reason);
    if (newestSlot === slot) newestSlot = undefined;
    return slot.value;
  }

  function tryReceiveAll(batchOptions?: TryReceiveAllOptions): T[] {
    return takeBatch<T>({
      owner: 'channel',
      options: batchOptions,
      ready: () => (capacity === 0 ? waitingSenders.length : buffer.length),
      take,
    });
  }

  function close(closeOptions?: CloseOptions): boolean {
    const reason = closeOptions?.reason;
    const discard: unknown = closeOptions?.discard ?? CHANNEL_DEFAULTS.discard;
    const first = !closed;
    if (first) {
      closed = true;
      closeReason = reason;
    }
    if (discard === true) {
      buffer.length = 0;
      for (const sender of claimAll(waitingSenders)) sender.settle(false);
    }
    finishIfDrained();
    return first;
  }

  async function* iterate(): AsyncGenerator<T, void, undefined> {
    let next = await receive();
    while (next !== undefined) {
      yield next;
      next = await receive();
    }
  }

  return Object.freeze({
    capacity,
    send,
    trySend,
    close,
    receive,
    tryReceive: take,
    tryReceiveAll,
    done,
    get size() {
      return buffer.length;
    },
    get closed() {
      return closed;
    },
    get closeReason() {
      return closeReason;
    },
    [Symbol.asyncIterator]: iterate,
  });
}
