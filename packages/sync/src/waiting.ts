import { panic } from '@better-effect/kernel';
import { isNonNegativeInteger } from '@better-effect/kernel/guards';
import { onAborted } from '@better-effect/kernel/internal';

const OVERFLOWS: readonly unknown[] = Object.freeze(['wait', 'drop', 'slide']);

export interface Waiter {
  readonly signal: AbortSignal | undefined;
  readonly cancel: () => void;
}

export interface WaitingSender<T> extends Waiter {
  readonly value: T;
  readonly settle: (accepted: boolean) => void;
}

interface SendLine<T> {
  readonly owner: string;
  readonly waiting: WaitingSender<T>[];
  readonly place: (value: T) => boolean | undefined;
  readonly withdrawn: () => void;
}

interface Cancellable {
  readonly signal?: AbortSignal;
}

interface Batch<T> {
  readonly owner: string;
  readonly options: { readonly max?: number } | undefined;
  readonly ready: () => number;
  readonly take: () => T | undefined;
}

interface Ending {
  readonly done: Promise<void>;
  readonly end: () => void;
}

export function described(value: unknown): string {
  if (typeof value === 'function') return 'a function';
  if (typeof value === 'object' && value !== null) return 'an object';
  return String(value);
}

export function checkCount(owner: string, value: unknown, argument: string): void {
  if (isNonNegativeInteger(value)) return;
  panic(
    new RangeError(`${owner}: ${argument} must be a non-negative integer, got ${described(value)}`),
  );
}

export function checkOverflow(owner: string, overflow: unknown): void {
  if (OVERFLOWS.includes(overflow)) return;
  panic(
    new RangeError(`${owner}: overflow must be wait, drop or slide, got ${described(overflow)}`),
  );
}

export function checkItem(owner: string, value: unknown): void {
  if (value !== undefined) return;
  panic(new TypeError(`${owner}: undefined is not an item, send null instead`));
}

export function remove<W>(queue: W[], waiter: W): boolean {
  const at = queue.indexOf(waiter);
  if (at === -1) return false;
  queue.splice(at, 1);
  return true;
}

export function claim<W extends Waiter>(queue: W[]): W | undefined {
  let waiter = queue.shift();
  while (waiter?.signal?.aborted === true) {
    waiter.cancel();
    waiter = queue.shift();
  }
  return waiter;
}

export function claimAll<W extends Waiter>(queue: W[]): W[] {
  const claimed: W[] = [];
  let waiter = claim(queue);
  while (waiter !== undefined) {
    claimed.push(waiter);
    waiter = claim(queue);
  }
  return claimed;
}

export function throwIfCancelled(signal: AbortSignal | undefined, stop: () => void): void {
  if (signal?.aborted !== true) return;
  stop();
  signal.throwIfAborted();
}

export function ending(): Ending {
  const finished = Promise.withResolvers<undefined>();
  const done = (async (): Promise<void> => {
    await finished.promise;
  })();
  return {
    done,
    end: () => {
      finished.resolve(undefined);
    },
  };
}

export function takeBatch<T>(batch: Batch<T>): T[] {
  const max = batch.options?.max ?? undefined;
  if (max !== undefined) checkCount(batch.owner, max, 'max');
  const ready = batch.ready();
  const count = Math.min(max ?? ready, ready);
  const taken: T[] = [];
  while (taken.length < count) {
    const next = batch.take();
    if (next === undefined) break;
    taken.push(next);
  }
  return taken;
}

export function sendInto<T>(
  line: SendLine<T>,
): (value: T, options?: Cancellable) => Promise<boolean> {
  const { owner, waiting, place, withdrawn } = line;
  return async (value, options) => {
    checkItem(owner, value);
    const signal = options?.signal;
    signal?.throwIfAborted();
    const { promise, resolve } = Promise.withResolvers<boolean | undefined>();
    let stop = (): void => undefined;
    const placed = place(value);
    if (placed === undefined) {
      const sender: WaitingSender<T> = {
        value,
        signal,
        settle: resolve,
        cancel: () => {
          resolve(undefined);
        },
      };
      stop = onAborted(signal, () => {
        if (!remove(waiting, sender)) return;
        sender.cancel();
        withdrawn();
      });
      throwIfCancelled(signal, stop);
      const late = place(value);
      if (late === undefined) waiting.push(sender);
      else resolve(late);
    } else {
      resolve(placed);
    }
    const accepted = await promise;
    stop();
    if (accepted === undefined) return panic(signal?.reason);
    return accepted;
  };
}
