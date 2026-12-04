// scope: a region that owns concurrent children, ends them by one rule and reports one ending.
/* eslint-disable @typescript-eslint/no-empty-object-type -- {} is the empty deps default */
import { endWith } from './internal/combine.ts';
import type { ObservedEnding } from './internal/combine.ts';
import { isAborted, linkAbort, resolveContext } from './internal/context.ts';
import { settle } from './outcome.ts';
import { ok, unwrap } from './result.ts';
import type { OpResult, Result } from './result.ts';
import type { Op, RunContext, Scope, SpawnOptions, Task } from './types.ts';

/** What a scope does with its children when its body returns, and how long it waits for aborted ones. */
export interface ScopeOptions {
  readonly onExit?: 'abort' | 'join';
  readonly abandonAfter?: number;
}

/** The exit rule of a scope that is given no `onExit`. */
export const DEFAULT_ON_EXIT = 'abort';

/** The wait on aborted children, in milliseconds, of a scope that is given no `abandonAfter`: no limit. */
export const DEFAULT_ABANDON_AFTER: number = Infinity;

export const INVALID_ON_EXIT_MESSAGE = "onExit must be 'abort' or 'join'";
export const INVALID_ABANDON_AFTER_MESSAGE =
  'abandonAfter must be a positive number of milliseconds, or Infinity';

/** The defect of a scope that stopped waiting for aborted children; it is never one of an op's typed errors. */
// eslint-disable-next-line @better-effect/no-name-class-mismatch -- defect class by design
export class AbandonedWork extends Error {
  override readonly name = 'AbandonedWork' as const;
  readonly names: readonly string[];
  readonly ms: number;

  constructor(fields: { readonly names: readonly string[]; readonly ms: number }) {
    super(`abandoned after ${String(fields.ms)} ms: ${fields.names.join(', ')}`);
    this.names = fields.names;
    this.ms = fields.ms;
  }
}

type AnyRun = Op<unknown, unknown, unknown>;
type Body = (s: Scope<unknown, unknown>) => Promise<unknown>;

const NOTHING = (): void => undefined;

async function runScope(
  body: Body,
  join: boolean,
  abandonAfter: number,
  deps: unknown,
  ctx: RunContext | undefined,
): Promise<OpResult<unknown, unknown>> {
  const caller = ctx?.signal;
  caller?.throwIfAborted();
  const { clock } = resolveContext(ctx);
  const controller = new AbortController();
  const scopeSignal = controller.signal;
  const unlink = linkAbort(caller, controller);
  const running = new Map<number, string>();
  const pending = new Set<Promise<unknown>>();
  const keyed = new Map<PropertyKey, AbortController>();
  const observed: ObservedEnding[] = [];
  let spawned = 0;
  let closed = false;

  // The scope's own fail-fast and exit abort: children see the triggering value as their reason.
  const halt = (reason: unknown): void => {
    if (!scopeSignal.aborted) {
      controller.abort(reason);
    }
  };
  const drain = async (): Promise<void> => {
    while (pending.size > 0) {
      await Promise.all(pending);
    }
  };
  const endedTask = (reason: unknown, own: AbortController): Task<never, unknown> => ({
    done: Promise.resolve({ kind: 'aborted', reason }),
    abort: (why) => {
      own.abort(why);
    },
  });

  const handle: Scope<unknown, unknown> = {
    spawn<A>(op: Op<A, unknown, unknown>, options?: SpawnOptions): Task<A, unknown> {
      const target = op as AnyRun;
      const index = spawned;
      spawned += 1;
      const own = new AbortController();
      if (closed) {
        return endedTask(new DOMException('the scope has ended', 'AbortError'), own);
      }
      const { signal: extra, key } = options ?? {};
      const signal = AbortSignal.any(
        extra === undefined ? [scopeSignal, own.signal] : [scopeSignal, own.signal, extra],
      );
      if (signal.aborted) {
        return endedTask(signal.reason, own);
      }
      if (key !== undefined) {
        keyed.get(key)?.abort();
        keyed.set(key, own);
      }
      running.set(index, target.name === '' ? String(index) : target.name);
      const done: Promise<Result<unknown, unknown>> = settle(target)(deps, {
        ...ctx,
        signal,
      }).then((outcome) => {
        const result = unwrap(outcome);
        running.delete(index);
        pending.delete(done);
        if (key !== undefined && keyed.get(key) === own) {
          keyed.delete(key);
        }
        if (result.kind === 'failure') {
          observed.push({ kind: 'failure', value: result.error });
          halt(result.error);
        } else if (result.kind === 'defect') {
          observed.push({ kind: 'defect', value: result.defect });
          halt(result.defect);
        }
        return result;
      });
      pending.add(done);
      return {
        done: done as Promise<Result<A, unknown>>,
        abort: (reason) => {
          own.abort(reason);
        },
      };
    },
    async abort(reason) {
      halt(reason);
      await drain();
    },
    get size() {
      return running.size;
    },
    signal: scopeSignal,
  };

  // The wait on children that do not stop starts when the abort starts.
  const stop = new AbortController();
  const abandoned = new Promise<AbandonedWork | undefined>((resolve) => {
    if (abandonAfter === Infinity) {
      return;
    }
    scopeSignal.addEventListener(
      'abort',
      () => {
        clock.sleep(abandonAfter, { signal: stop.signal }).then(() => {
          if (running.size > 0) {
            resolve(new AbandonedWork({ names: [...running.values()], ms: abandonAfter }));
          }
        }, NOTHING);
      },
      { once: true },
    );
  });

  let value: unknown;
  const finished = (async (): Promise<undefined> => {
    try {
      value = await body(handle);
      if (!join) {
        halt(new DOMException('the scope body has returned', 'AbortError'));
      }
    } catch (thrown) {
      if (!scopeSignal.aborted || !Object.is(thrown, scopeSignal.reason)) {
        observed.push({ kind: 'defect', value: thrown });
      } else if (observed.length === 0 && !isAborted(caller)) {
        observed.push({ kind: 'aborted', value: thrown });
      }
      halt(thrown);
    }
    await drain();
    return undefined;
  })();

  let lost: AbandonedWork | undefined;
  try {
    lost = await Promise.race([finished, abandoned]);
  } finally {
    stop.abort();
    unlink();
    closed = true;
  }
  const endings = [...observed];
  if (lost !== undefined) {
    endings.push({ kind: 'defect', value: lost });
  }
  if (isAborted(caller)) {
    endings.push({ kind: 'aborted', value: caller?.reason });
  }
  if (endings.length === 0) {
    return ok(value);
  }
  return endWith(ctx, endings);
}

function isAbandonAfter(value: unknown): value is number {
  return typeof value === 'number' && value > 0;
}

/** Builds an op whose body owns the children it spawns: they all end before the op does, by one rule. */
export function scope<A, E = never, R = {}>(
  body: (s: Scope<E, R>) => Promise<A>,
  options?: ScopeOptions,
): Op<A, E, R> {
  const exit: unknown = options?.onExit ?? DEFAULT_ON_EXIT;
  const after: unknown = options?.abandonAfter ?? DEFAULT_ABANDON_AFTER;
  if (exit !== 'abort' && exit !== 'join') {
    throw new RangeError(INVALID_ON_EXIT_MESSAGE);
  }
  if (!isAbandonAfter(after)) {
    throw new RangeError(INVALID_ABANDON_AFTER_MESSAGE);
  }
  return ((deps: unknown, ctx?: RunContext) =>
    runScope(body as unknown as Body, exit === 'join', after, deps, ctx)) as unknown as Op<A, E, R>;
}
