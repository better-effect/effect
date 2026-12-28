import { notImplemented } from '@better-effect/kernel';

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
 * Makes a bounded queue that stores at most `capacity` items.
 *
 * @see https://better-effect.dev/api/sync/channel
 */
export const channel: <T extends Item>(capacity: number, options?: ChannelOptions) => Channel<T> =
  notImplemented;
