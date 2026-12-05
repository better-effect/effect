// Internal join list: a run with no host sink collects detached work here and waits for it before it resolves.
import type { Result } from '../result.ts';
import type { RunContext } from '../types.ts';
import { NEVER_ABORTED_SIGNAL, REAL_CLOCK } from './context.ts';

export type Work = Promise<Result<unknown, unknown>>;

/** How long detached work of a cancelled run may keep going when the run owns it (user decision S4-15, DL-142). */
export const DEFAULT_DETACH_GRACE_MS = 30_000;

export const JOIN_LIST: unique symbol = Symbol.for('@better-effect/core/join');

interface Join {
  readonly work: Set<Work>;
  /** The signal detached work runs on; it aborts when the grace period after a cancellation has passed. Built on first use. */
  readonly signal: () => AbortSignal;
  /** Stops the grace timer, when one was started. */
  readonly stop: () => void;
  /** How many runs use this join; the last one to finish stops the timer and removes it. */
  users: number;
}

type JoinContext = RunContext & { readonly [JOIN_LIST]?: Join };

// The host's sink, else the join list of the enclosing run; a direct call with neither is a programming error.
export function sinkOf(ctx: RunContext): (work: Work) => void {
  const join = (ctx as JoinContext)[JOIN_LIST];
  return (
    ctx.waitUntil ??
    ((work) => {
      if (join === undefined) {
        throw new TypeError('waitUntil needs a host sink or a run()');
      }
      join.work.add(work);
    })
  );
}

// The signal detached work gets: the owner's shutdown signal under a host sink, else the run's grace signal.
export function detachedSignalOf(ctx: RunContext): AbortSignal {
  if (ctx.waitUntil !== undefined) {
    return ctx.shutdown ?? NEVER_ABORTED_SIGNAL;
  }
  return (ctx as JoinContext)[JOIN_LIST]?.signal() ?? NEVER_ABORTED_SIGNAL;
}

function checkedGrace(ctx: RunContext | undefined): number {
  const grace = ctx?.detachGraceMs ?? DEFAULT_DETACH_GRACE_MS;
  if (!(grace >= 0)) {
    throw new RangeError('detachGraceMs must be 0 or more (Infinity waits)');
  }
  return grace;
}

// Aborts `controller` once the run's owners have been cancelled for the grace period; the result stops the timer.
function startGrace(ctx: RunContext | undefined, controller: AbortController): () => void {
  const grace = checkedGrace(ctx);
  const owners = [ctx?.signal, ctx?.shutdown].filter(
    (signal): signal is AbortSignal => signal !== undefined,
  );
  const stop = new AbortController();
  if (grace === Infinity || owners.length === 0)
    return () => {
      stop.abort();
    };
  const owner = AbortSignal.any(owners);
  const begin = (): void => {
    (ctx?.clock ?? REAL_CLOCK).sleep(grace, { signal: stop.signal }).then(
      () => {
        controller.abort(owner.reason);
      },
      () => undefined,
    );
  };
  if (owner.aborted) begin();
  else owner.addEventListener('abort', begin, { once: true, signal: stop.signal });
  return () => {
    stop.abort();
  };
}

// Installs the join on the caller's own context object so the op sees that very object; a frozen object gets a copy.
export function joinable(ctx: RunContext | undefined): {
  readonly ctx: RunContext | undefined;
  readonly drain: () => Promise<void>;
} {
  if (ctx?.waitUntil !== undefined) {
    return { ctx, drain: () => Promise.resolve() };
  }
  const existing = (ctx as JoinContext | undefined)?.[JOIN_LIST];
  let target = ctx;
  let join: Join;
  if (existing !== undefined) {
    join = existing;
    existing.users += 1;
  } else {
    // The abort controller and the grace timer are only built when detached work asks for its signal.
    let controller: AbortController | undefined;
    let stopGrace = (): void => undefined;
    join = {
      work: new Set<Work>(),
      signal: () => {
        if (controller === undefined) {
          const fresh = new AbortController();
          stopGrace = startGrace(ctx, fresh);
          controller = fresh;
        }
        return controller.signal;
      },
      stop: () => {
        stopGrace();
      },
      users: 1,
    };
    if (ctx !== undefined && Object.isExtensible(ctx)) {
      Object.defineProperty(ctx, JOIN_LIST, { value: join, configurable: true, enumerable: true });
    } else {
      target = { ...ctx, [JOIN_LIST]: join } as JoinContext;
    }
  }
  const mine = join;
  const release = (): void => {
    mine.users -= 1;
    if (mine.users === 0) {
      mine.stop();
      if (ctx !== undefined) Reflect.deleteProperty(ctx, JOIN_LIST);
    }
  };
  const { work } = join;
  return {
    ctx: target,
    drain: async () => {
      try {
        while (work.size > 0) {
          const batch = [...work];
          await Promise.all(batch);
          for (const settled of batch) work.delete(settled);
        }
      } finally {
        release();
      }
    },
  };
}
