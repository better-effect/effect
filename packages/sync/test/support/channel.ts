import { promiseHooks } from 'node:v8';
import { expect } from '@rstest/core';
import { settledProbe } from '../../../kernel/test/support/unhandled.ts';
import type { Channel, ReceiveOptions } from '../../src/index.ts';

export function put(queue: Channel<number>, values: readonly number[]): void {
  for (const value of values) expect(queue.trySend(value)).toBe(true);
}

export function expectRangeError(thunk: () => unknown, argument: string): void {
  expect(thunk).toThrow(RangeError);
  expect(thunk).toThrow(argument);
}

export interface OpenWait<T> {
  readonly pending: Promise<T>;
  readonly isDone: () => boolean;
}

export function duringReceive(
  queue: Channel<number>,
  action: () => void,
  options?: ReceiveOptions,
): OpenWait<number | undefined> {
  let made = 0;
  const stop = promiseHooks.onInit(() => {
    made += 1;
    if (made === 2) action();
  });
  const pending = queue.receive(options);
  Reflect.apply(stop, undefined, []);
  const probe = settledProbe(pending);
  return { pending, isDone: () => probe.isDone() };
}
