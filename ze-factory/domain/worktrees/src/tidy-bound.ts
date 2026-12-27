import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { messageOf } from '@better-effect/zf-model';
import { noteTidy } from './tidy-note.ts';
import type { TidyNoter } from './tidy-note.ts';

export interface TidyBound {
  readonly skips: (path: string) => boolean;
  readonly skipped: () => ReadonlySet<string>;
}

export function boundOf(endsAt: number, now: () => number): TidyBound {
  const skipped = new Set<string>();
  let looked = false;
  return {
    skips: (path) => {
      const isOver = looked && now() >= endsAt;
      looked = true;
      if (isOver) skipped.add(path);
      return isOver;
    },
    skipped: () => skipped,
  };
}

export function boundedTidy<A>(
  scope: { readonly note?: TidyNoter },
  path: string,
  bound: TidyBound | undefined,
  work: Op<A | undefined>,
): Op<A | undefined> {
  if (bound === undefined) return work;
  return op('tidy-bounded')(async (ctx) => {
    if (bound.skips(path)) return undefined;
    const done = await ctx.use(settle(work));
    if (done.kind === 'ok') return done.value;
    ctx.signal.throwIfAborted();
    noteTidy(scope, { path, outcome: 'kept-unread', why: messageOf(done) });
    return undefined;
  });
}
