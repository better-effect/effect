import { ok, settle } from '@better-effect/core';
import { waitOrAbort } from '@better-effect/kernel/internal';
import type { MemoKey } from './memo.ts';

export interface Turn {
  readonly before: Promise<void>;
  readonly end: () => void;
}

export async function deliverInTurn<T>(
  turn: Turn,
  ending: Promise<T>,
  signal: AbortSignal | undefined,
): Promise<T> {
  try {
    await settle(async () => ok(await ending))({});
    await waitOrAbort(turn.before, signal);
    return await ending;
  } finally {
    turn.end();
  }
}

export function turnTable(): (key: MemoKey) => Turn {
  const last = new Map<MemoKey, { readonly own: Promise<void>; readonly done: Promise<void> }>();
  return (key) => {
    const before = last.get(key)?.done ?? Promise.resolve();
    const ended = Promise.withResolvers<undefined>();
    const own = ended.promise;
    const end = (): void => {
      ended.resolve(undefined);
    };
    const done = (async (): Promise<void> => {
      await own;
      await before;
      if (last.get(key)?.own === own) last.delete(key);
    })();
    last.set(key, { own, done });
    return { before, end };
  };
}
