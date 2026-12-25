import { isFunction, propertyOf } from '../guards.ts';
import { causeOf } from '../result.ts';
import type { Result } from '../result.ts';
import type { RunContext } from '../types.ts';

export const CLEANUPS: unique symbol = Symbol.for('@better-effect/core/cleanups');

export type CleanupEntry = () => Promise<Result<unknown, unknown>>;

export interface CleanupList {
  push: (entry: CleanupEntry) => boolean;
  isOpen: () => boolean;
  drain: () => Promise<readonly unknown[]> | undefined;
}

export interface TrackedList extends CleanupList {
  readonly accepted: () => boolean;
}

export type CleanupContext = RunContext & {
  readonly [CLEANUPS]?: CleanupList | undefined;
};

function isCleanupList(value: unknown): value is CleanupList {
  return (
    propertyOf(value, 'push', isFunction) !== undefined &&
    propertyOf(value, 'isOpen', isFunction) !== undefined &&
    propertyOf(value, 'drain', isFunction) !== undefined
  );
}

async function releaseAll(entries: readonly CleanupEntry[]): Promise<readonly unknown[]> {
  await Promise.resolve();
  const lost: unknown[] = [];
  for (const entry of [...entries].toReversed()) {
    const ended = await entry();
    if (ended.kind !== 'ok') {
      lost.push(causeOf(ended));
    }
  }
  return lost;
}

class CleanupLedger implements CleanupList {
  readonly #entries: CleanupEntry[] = [];
  #closed = false;
  #drained: Promise<readonly unknown[]> | undefined;

  push(entry: CleanupEntry): boolean {
    if (this.#closed) {
      return false;
    }
    this.#entries.push(entry);
    return true;
  }

  isOpen(): boolean {
    return !this.#closed;
  }

  drain(): Promise<readonly unknown[]> | undefined {
    this.#closed = true;
    if (this.#entries.length === 0) {
      return undefined;
    }
    this.#drained ??= releaseAll(this.#entries.splice(0));
    return this.#drained;
  }
}

export function openCleanups(): CleanupList {
  return new CleanupLedger();
}

export function tracked(list: CleanupList): TrackedList {
  const memory: { took: boolean } = { took: false };
  const view: TrackedList = {
    push: (entry) => {
      const open = list.push(entry);
      if (open) {
        memory.took = true;
      }
      return open;
    },
    isOpen: () => list.isOpen(),
    drain: (): Promise<readonly unknown[]> | undefined => list.drain(),
    accepted: () => memory.took,
  };
  return view;
}

export function cleanupsOf(ctx: RunContext | undefined): CleanupList | undefined {
  const held: unknown = ctx === undefined ? undefined : Reflect.get(ctx, CLEANUPS);
  return isCleanupList(held) ? held : undefined;
}

export function isOutlived(view: TrackedList): boolean {
  return view.accepted() && !view.isOpen();
}
