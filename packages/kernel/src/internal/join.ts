import { isFunction, isNumber, propertyOf } from '../guards.ts';
import { panic } from '../panic.ts';
import type { RunContext, Work } from '../types.ts';
import { DEFAULT_CLOCK } from '../clock.ts';
import { DEFAULT_DETACH_GRACE, DEFAULT_SIGNAL } from '../defaults.ts';
import { requireFeature } from './platform.ts';

export const JOIN_LIST: unique symbol = Symbol.for('@better-effect/core/join');

interface Join {
  readonly work: Set<Work>;
  readonly signal: () => AbortSignal;
  readonly stop: () => void;
  users: number;
}

type JoinContext = RunContext & { readonly [JOIN_LIST]?: Join };

function isSet(candidate: unknown): candidate is ReadonlySet<unknown> {
  return candidate instanceof Set;
}

function isJoin(value: unknown): value is Join {
  return (
    propertyOf(value, 'work', isSet) !== undefined &&
    propertyOf(value, 'signal', isFunction) !== undefined &&
    propertyOf(value, 'stop', isFunction) !== undefined &&
    propertyOf(value, 'users', isNumber) !== undefined
  );
}

function joinOf(ctx: RunContext | undefined): Join | undefined {
  if (ctx === undefined) return undefined;
  const held: unknown = Reflect.get(ctx, JOIN_LIST);
  return isJoin(held) ? held : undefined;
}

export function sinkOf(ctx: RunContext): (work: Work) => void {
  const join = joinOf(ctx);
  return (
    ctx.waitUntil ??
    ((work) => {
      if (join === undefined) {
        return panic(new TypeError('waitUntil needs a host sink or a run()'));
      }
      join.work.add(work);
    })
  );
}

export function detachedSignalOf(ctx: RunContext): AbortSignal {
  if (ctx.waitUntil !== undefined) {
    return ctx.shutdown ?? DEFAULT_SIGNAL;
  }
  return joinOf(ctx)?.signal() ?? DEFAULT_SIGNAL;
}

function checkedGrace(ctx: RunContext | undefined): number {
  const grace = ctx?.detachGraceMs ?? DEFAULT_DETACH_GRACE;
  if (!(grace >= 0)) {
    return panic(new RangeError('detachGraceMs must be 0 or more (Infinity waits)'));
  }
  return grace;
}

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
  requireFeature('AbortSignal.any', 'waitUntil');
  const owner = AbortSignal.any(owners);
  const begin = (): void => {
    // eslint-disable-next-line promise/prefer-await-to-then -- the grace timer settles with no caller to await it
    (ctx?.clock ?? DEFAULT_CLOCK).sleep(grace, { signal: stop.signal }).then(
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

async function drainWork(work: Set<Work>, release: () => void): Promise<void> {
  try {
    while (work.size > 0) {
      const batch = [...work];
      await Promise.all(batch);
      for (const settled of batch) work.delete(settled);
    }
  } finally {
    release();
  }
}

export function joinable(ctx: RunContext | undefined): {
  readonly ctx: RunContext | undefined;
  readonly drain: () => Promise<void>;
} {
  if (ctx?.waitUntil !== undefined) {
    return { ctx, drain: async () => drainWork(new Set<Work>(), () => undefined) };
  }
  const existing = joinOf(ctx);
  let target = ctx;
  let join: Join;
  if (existing !== undefined) {
    join = existing;
    existing.users += 1;
  } else {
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
      const copy: JoinContext = { ...ctx, [JOIN_LIST]: join };
      target = copy;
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
    drain: async () => drainWork(work, release),
  };
}
