import { expectEqual } from '../../kernel/test/support/expect-type.ts';
import type { Subscription, Topic } from '../src/index.ts';
import { topic } from '../src/index.ts';

declare const made: Topic<number>;
declare const signal: AbortSignal;

export const nullable = (): Topic<string | null> =>
  topic<string | null>(1, { overflow: 'slide', replay: 1 });

export const accepted = (): void => {
  expectEqual<Awaited<ReturnType<Topic<number>['publish']>>, boolean>();
  expectEqual<ReturnType<Topic<number>['tryPublish']>, boolean>();
  expectEqual<Awaited<ReturnType<Subscription<number>['receive']>>, number | undefined>();
  expectEqual<ReturnType<Subscription<number>['tryReceiveAll']>, number[]>();
  expectEqual<Subscription<number>['closeReason'], unknown>();
};

export const missingCapacity = (): void => {
  // @ts-expect-error -- [topic:14] [regression] capacity is required
  void topic<number>({ replay: 2 });
};

export const undefinedItem = (): void => {
  // @ts-expect-error -- [topic:14] [regression] undefined is not an item
  void topic<string | undefined>(1);
};

export const unboundedMode = (): void => {
  // @ts-expect-error -- [topic:14] [regression] unbounded is not an overflow
  void topic<number>(1, { overflow: 'unbounded' });
};

export const unboundedCapacity = (): void => {
  // @ts-expect-error -- [topic:14] [regression] unbounded is not a capacity
  void topic<number>('unbounded');
};

export const bareSignal = async (): Promise<void> => {
  // @ts-expect-error -- [topic:14] [regression] publish takes options, not a bare signal
  await made.publish(1, signal);
};

export const bareReadSignal = async (): Promise<void> => {
  // @ts-expect-error -- [topic:14] [regression] receive takes options, not a bare signal
  await made.subscribe().receive(signal);
};

export const bareBatchSignal = (): void => {
  // @ts-expect-error -- [topic:14] [regression] tryReceiveAll takes options, not a bare signal
  made.subscribe().tryReceiveAll(signal);
};

// @ts-expect-error -- [topic:14] [regression] a topic has no peek
export const readPeek = (): unknown => made.peek;

// @ts-expect-error -- [topic:14] [regression] a subscription has no peek
export const readSubscriptionPeek = (): unknown => made.subscribe().peek;

// @ts-expect-error -- [topic:14] [regression] a subscription cannot publish
export const readPublish = (): unknown => made.subscribe().publish;
