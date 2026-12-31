import { panic } from '@better-effect/kernel';
import { isNonNegativeInteger } from '@better-effect/kernel/guards';
import { channel } from './channel.ts';
import type {
  Channel,
  CloseOptions,
  Item,
  Overflow,
  ReceiveOptions,
  Receiver,
  TryReceiveAllOptions,
} from './channel.ts';
import {
  checkCount,
  checkItem,
  checkOverflow,
  claim,
  claimAll,
  described,
  ending,
  sendInto,
  takeBatch,
} from './waiting.ts';
import type { WaitingSender } from './waiting.ts';

/**
 * How a full subscription treats the next message, and how many past messages a new one gets.
 *
 * @see https://better-effect.dev/api/sync/TopicOptions
 */
export interface TopicOptions {
  readonly overflow?: Overflow;
  readonly replay?: number;
}

/**
 * The abort signal of one publish.
 *
 * @see https://better-effect.dev/api/sync/PublishOptions
 */
export interface PublishOptions {
  readonly signal?: AbortSignal;
}

/**
 * Reads every message of a topic from its own position until it is disposed or the topic ends.
 *
 * @see https://better-effect.dev/api/sync/Subscription
 */
export interface Subscription<T extends Item>
  extends
    Pick<Receiver<T>, 'receive' | 'tryReceive' | 'tryReceiveAll'>,
    Disposable,
    AsyncIterable<T> {
  readonly size: number;
  readonly closeReason: unknown;
}

/**
 * Sends each message to all of its subscriptions.
 *
 * @see https://better-effect.dev/api/sync/Topic
 */
export interface Topic<T extends Item> {
  readonly publish: (value: T, options?: PublishOptions) => Promise<boolean>;
  readonly tryPublish: (value: T) => boolean;
  readonly subscribe: () => Subscription<T>;
  readonly subscribers: number;
  readonly capacity: number;
  readonly closed: boolean;
  readonly closeReason: unknown;
  readonly done: Promise<void>;
  readonly close: (options?: CloseOptions) => boolean;
}

/**
 * The settings of a `topic` or a `close` call that omits them.
 *
 * @see https://better-effect.dev/api/sync/TOPIC_DEFAULTS
 */
export const TOPIC_DEFAULTS: Readonly<
  Required<TopicOptions> & Required<Pick<CloseOptions, 'discard'>>
> = Object.freeze({ overflow: 'wait', replay: 0, discard: false });

interface Reader<T extends Item> {
  readonly replayed: T[];
  readonly live: Channel<T>;
}

function checkCapacity(value: unknown): void {
  if (isNonNegativeInteger(value) && value > 0) return;
  panic(
    new RangeError(`topic: capacity must be an integer of at least 1, got ${described(value)}`),
  );
}

/**
 * Makes a broadcast topic whose subscriptions each hold at most `capacity` live messages.
 *
 * @see https://better-effect.dev/api/sync/topic
 */
export function topic<T extends Item>(capacity: number, options?: TopicOptions): Topic<T> {
  const overflow = options?.overflow ?? TOPIC_DEFAULTS.overflow;
  const replay = options?.replay ?? TOPIC_DEFAULTS.replay;
  checkCapacity(capacity);
  checkOverflow('topic', overflow);
  checkCount('topic', replay, 'replay');

  const readers = new Set<Reader<T>>();
  const recent: T[] = [];
  const waiting: WaitingSender<T>[] = [];
  let closed = false;
  let closeReason: unknown;
  const { done, end } = ending();

  function fullReaders(): number {
    let full = 0;
    for (const { live } of readers) if (live.size >= capacity) full += 1;
    return full;
  }

  function deliver(value: T): void {
    for (const { live } of readers) live.trySend(value);
    if (closed || replay === 0) return;
    recent.push(value);
    if (recent.length > replay) recent.shift();
  }

  function place(value: T): boolean | undefined {
    if (closed) return false;
    const full = fullReaders();
    if (overflow === 'wait' && full > 0) return undefined;
    if (overflow === 'drop' && full > 0 && full === readers.size) return false;
    deliver(value);
    return true;
  }

  function admit(): void {
    while (waiting.length > 0 && fullReaders() === 0) {
      const sender = claim(waiting);
      if (sender === undefined) break;
      deliver(sender.value);
      sender.settle(true);
    }
    if (!closed || waiting.length > 0) return;
    for (const { live } of readers) live.close();
  }

  function discardAll(): void {
    for (const sender of claimAll(waiting)) sender.settle(false);
    for (const { replayed, live } of readers) {
      replayed.length = 0;
      live.close({ discard: true });
    }
  }

  function close(endOptions?: CloseOptions): boolean {
    const reason = endOptions?.reason;
    const discard: unknown = endOptions?.discard ?? TOPIC_DEFAULTS.discard;
    const first = !closed;
    if (first) {
      closed = true;
      closeReason = reason;
      recent.length = 0;
    }
    if (discard === true) discardAll();
    admit();
    end();
    return first;
  }

  function subscribe(): Subscription<T> {
    const live = channel<T>(capacity, { overflow });
    const replayed = [...recent];
    const reader: Reader<T> = { replayed, live };
    if (closed) live.close();
    else readers.add(reader);

    function take(): T | undefined {
      const old = replayed.shift();
      if (old !== undefined) return old;
      const item = live.tryReceive();
      admit();
      return item;
    }

    async function receive(readOptions?: ReceiveOptions): Promise<T | undefined> {
      const signal = readOptions?.signal;
      signal?.throwIfAborted();
      const ready = take();
      return ready === undefined ? live.receive(signal === undefined ? {} : { signal }) : ready;
    }

    function tryReceiveAll(batchOptions?: TryReceiveAllOptions): T[] {
      return takeBatch<T>({
        owner: 'topic',
        options: batchOptions,
        ready: () => replayed.length + live.size,
        take,
      });
    }

    function dispose(): void {
      if (!readers.delete(reader)) return;
      replayed.length = 0;
      live.close({ discard: true });
      admit();
    }

    async function next(): Promise<IteratorResult<T, undefined>> {
      const value = await receive();
      return value === undefined ? { done: true, value } : { done: false, value };
    }

    async function leave(): Promise<IteratorResult<T, undefined>> {
      dispose();
      return Promise.resolve({ done: true, value: undefined });
    }

    return Object.freeze({
      receive,
      tryReceive: take,
      tryReceiveAll,
      get size() {
        return replayed.length + live.size;
      },
      get closeReason() {
        return closeReason;
      },
      [Symbol.asyncIterator]: () => ({ next, return: leave }),
      [Symbol.dispose]: dispose,
    });
  }

  return Object.freeze({
    publish: sendInto<T>({ owner: 'topic', waiting, place, withdrawn: admit }),
    tryPublish: (value: T) => {
      checkItem('topic', value);
      return place(value) === true;
    },
    subscribe,
    get subscribers() {
      return readers.size;
    },
    capacity,
    get closed() {
      return closed;
    },
    get closeReason() {
      return closeReason;
    },
    done,
    close,
  });
}
