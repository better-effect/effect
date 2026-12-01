// Internal join list: a run with no host sink collects detached work here and waits for it before it resolves.
import type { Result } from '../result.ts';
import type { RunContext } from '../types.ts';

export type Work = Promise<Result<unknown, unknown>>;

export const JOIN_LIST: unique symbol = Symbol.for('@better-effect/core/join');

type JoinContext = RunContext & { readonly [JOIN_LIST]?: Set<Work> };

// The host's sink, else the join list of the enclosing run; undefined for a direct call with neither.
export function sinkOf(ctx: RunContext): (work: Work) => void {
  const list = (ctx as JoinContext)[JOIN_LIST];
  return (
    ctx.waitUntil ??
    ((work) => {
      if (list === undefined) {
        throw new TypeError('waitUntil needs a host sink or a run()');
      }
      list.add(work);
    })
  );
}

// Installs the list on the caller's own context object so the op sees that very object; a frozen object gets a copy.
export function joinable(ctx: RunContext | undefined): {
  readonly ctx: RunContext | undefined;
  readonly drain: () => Promise<void>;
} {
  if (ctx?.waitUntil !== undefined) {
    return { ctx, drain: () => Promise.resolve() };
  }
  let list = (ctx as JoinContext | undefined)?.[JOIN_LIST];
  let target = ctx;
  if (list === undefined) {
    const fresh = new Set<Work>();
    list = fresh;
    if (ctx !== undefined && Object.isExtensible(ctx)) {
      Object.defineProperty(ctx, JOIN_LIST, { value: fresh, configurable: true, enumerable: true });
    } else {
      target = { ...ctx, [JOIN_LIST]: fresh } as JoinContext;
    }
  }
  const pending = list;
  return {
    ctx: target,
    drain: async () => {
      while (pending.size > 0) {
        const batch = [...pending];
        await Promise.all(batch);
        for (const work of batch) pending.delete(work);
      }
    },
  };
}
