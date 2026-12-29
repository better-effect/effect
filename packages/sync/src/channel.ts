import { panic } from '@better-effect/kernel';
import { isNonNegativeInteger } from '@better-effect/kernel/guards';
import { onAborted } from '@better-effect/kernel/internal';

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
 * An optional close reason and whether this close discards queued items.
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

const OVERFLOWS: readonly string[] = Object.freeze(['wait', 'drop', 'slide']);
const HAND_OFFS: readonly string[] = Object.freeze(['first', 'newest']);

interface Slot<T> {
  value: T | undefined;
}

type Deliver<T> = (slot: Slot<T>) => void;

interface WaitingSender<T> {
  readonly value: T;
  readonly settle: (accepted: boolean) => void;
}

interface WaitingRead<T> {
  readonly promise: Promise<Slot<T> | undefined>;
  readonly stop: () => void;
}

function checkCount(value: unknown, argument: string): void {
  if (isNonNegativeInteger(value)) return;
  panic(
    new RangeError(`channel: ${argument} must be a non-negative integer, got ${String(value)}`),
  );
}

function checkModes(capacity: number, overflow: string, handOff: string): void {
  if (!OVERFLOWS.includes(overflow)) {
    panic(new RangeError(`channel: overflow must be wait, drop or slide, got ${overflow}`));
  }
  if (!HAND_OFFS.includes(handOff)) {
    panic(new RangeError(`channel: handOff must be first or newest, got ${handOff}`));
  }
  if (handOff === 'newest' && (capacity !== 0 || overflow !== 'slide')) {
    panic(new RangeError("channel: handOff 'newest' needs capacity 0 and overflow 'slide'"));
  }
}

function checkItem(value: unknown): void {
  if (value !== undefined) return;
  panic(new TypeError('channel: undefined is not an item, send null instead'));
}

function remove<W>(queue: W[], waiter: W): boolean {
  const at = queue.indexOf(waiter);
  if (at === -1) return false;
  queue.splice(at, 1);
  return true;
}

function throwIfCancelled(signal: AbortSignal | undefined, stop: () => void): void {
  if (signal?.aborted !== true) return;
  stop();
  signal.throwIfAborted();
}

/**
 * Makes a bounded queue that stores at most `capacity` items.
 *
 * @see https://better-effect.dev/api/sync/channel
 */
export function channel<T extends Item>(capacity: number, options?: ChannelOptions): Channel<T> {
  const overflow = options?.overflow ?? CHANNEL_DEFAULTS.overflow;
  const handOff = options?.handOff ?? CHANNEL_DEFAULTS.handOff;
  checkCount(capacity, 'capacity');
  checkModes(capacity, overflow, handOff);

  const buffer: T[] = [];
  const waitingSenders: WaitingSender<T>[] = [];
  const waitingReceivers: Deliver<T>[] = [];
  const finished = Promise.withResolvers<undefined>();
  const done = (async (): Promise<void> => {
    await finished.promise;
  })();
  let closed = false;
  let closeReason: unknown;
  let newestSlot: Slot<T> | undefined;

  function finishIfDrained(): void {
    if (!closed || buffer.length > 0 || waitingSenders.length > 0) return;
    for (const deliver of waitingReceivers.splice(0)) deliver({ value: undefined });
    finished.resolve(undefined);
  }

  function place(value: T): boolean | undefined {
    if (closed) return false;
    if (newestSlot !== undefined) {
      newestSlot.value = value;
      return true;
    }
    const deliver = waitingReceivers.shift();
    if (deliver !== undefined) {
      const slot: Slot<T> = { value };
      if (handOff === 'newest') newestSlot = slot;
      deliver(slot);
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
    const sender = waitingSenders.shift();
    if (sender !== undefined) {
      if (head !== undefined) buffer.push(sender.value);
      sender.settle(true);
    }
    finishIfDrained();
    return head === undefined ? sender?.value : head;
  }

  async function send(value: T, sendOptions?: SendOptions): Promise<boolean> {
    checkItem(value);
    const signal = sendOptions?.signal;
    signal?.throwIfAborted();
    const { promise, resolve } = Promise.withResolvers<boolean | undefined>();
    let stop = (): void => undefined;
    const placed = place(value);
    if (placed === undefined) {
      const sender: WaitingSender<T> = { value, settle: resolve };
      stop = onAborted(signal, () => {
        if (!remove(waitingSenders, sender)) return;
        resolve(undefined);
        finishIfDrained();
      });
      throwIfCancelled(signal, stop);
      const late = place(value);
      if (late === undefined) waitingSenders.push(sender);
      else resolve(late);
    } else {
      resolve(placed);
    }
    const accepted = await promise;
    stop();
    if (accepted === undefined) return panic(signal?.reason);
    return accepted;
  }

  function trySend(value: T): boolean {
    checkItem(value);
    return place(value) === true;
  }

  function awaitItem(signal: AbortSignal | undefined): WaitingRead<T> {
    const { promise, resolve } = Promise.withResolvers<Slot<T> | undefined>();
    const deliver: Deliver<T> = resolve;
    const stop = onAborted(signal, () => {
      if (remove(waitingReceivers, deliver)) resolve(undefined);
    });
    throwIfCancelled(signal, stop);
    const late = take();
    if (late !== undefined || closed) resolve({ value: late });
    else waitingReceivers.push(deliver);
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
    const max = batchOptions?.max ?? undefined;
    if (max !== undefined) checkCount(max, 'max');
    const ready = capacity === 0 ? waitingSenders.length : buffer.length;
    const count = Math.min(max ?? ready, ready);
    const taken: T[] = [];
    while (taken.length < count) {
      const next = take();
      if (next === undefined) break;
      taken.push(next);
    }
    return taken;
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
      for (const sender of waitingSenders.splice(0)) sender.settle(false);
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
