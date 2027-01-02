import { ok, settle } from '@better-effect/core';
import { early } from './async.ts';
import type { Gate } from './async.ts';
import type { Res } from './resources.ts';

export const FLUSHES = 8;

export function label(prefix: string, index: number): string {
  return `${prefix} ${String(index)}`;
}

export async function marking<T>(log: string[], pending: Promise<T>): Promise<T> {
  const outcome = await early(pending);
  log.push('outcome');
  return outcome;
}

export function releasable(log: string[], name: string): Disposable {
  log.push(`acquire ${name}`);
  return {
    [Symbol.dispose]: () => {
      log.push(`release ${name}`);
    },
  };
}

export function gated(log: string[], name: string, wait: Gate): Res {
  log.push(`acquire ${name}`);
  const value: Res = {
    name,
    live: true,
    [Symbol.asyncDispose]: async () => {
      log.push(`release start ${name}`);
      await wait.promise;
      value.live = false;
      log.push(`release ${name}`);
    },
  };
  return value;
}

export async function tolerate(read: () => unknown): Promise<void> {
  const reading = settle(async () => {
    await Promise.resolve();
    return ok(await read());
  });
  await reading({});
}

export function count(log: readonly string[], entry: string): number {
  return log.filter((line) => line === entry).length;
}
