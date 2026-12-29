import { notImplemented } from '@better-effect/kernel';
import type {
  CloseOptions,
  Item,
  Overflow,
  ReceiveOptions,
  TryReceiveAllOptions,
} from './channel.ts';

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
export interface Subscription<T extends Item> extends Disposable, AsyncIterable<T> {
  readonly receive: (options?: ReceiveOptions) => Promise<T | undefined>;
  readonly tryReceive: () => T | undefined;
  readonly tryReceiveAll: (options?: TryReceiveAllOptions) => T[];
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
 * Makes a broadcast topic whose subscriptions each hold at most `capacity` live messages.
 *
 * @see https://better-effect.dev/api/sync/topic
 */
export const topic: <T extends Item>(capacity: number, options?: TopicOptions) => Topic<T> =
  notImplemented;
