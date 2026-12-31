import { Adoption, ADOPT_RUN } from './internal/abandon.ts';
import { panic } from './panic.ts';
import { endWith } from './internal/combine.ts';
import type { ObservedEnding } from './internal/combine.ts';
import { isAborted, linkAbort, resolveContext } from './internal/context.ts';
import { isFailSignal } from './internal/fail-signal.ts';
import type { FailSignal } from './internal/fail-signal.ts';
import { settle } from './outcome.ts';
import { ok, unwrap } from './result.ts';
import type { Ok, OpResult, Result } from './result.ts';
import type { Op, RunContext, Scope, SpawnOptions, Task } from './types.ts';

/**
 * The options of `scope`: how its children end and how long it waits for them.
 *
 * @see https://better-effect.dev/api/core/ScopeOptions
 */
export interface ScopeOptions {
  readonly onExit?: 'abort' | 'join';
  readonly abandonAfter?: number;
}

/**
 * The `onExit` value that `scope` uses when the caller gives none.
 *
 * @see https://better-effect.dev/api/core/DEFAULT_ON_EXIT
 */
export const DEFAULT_ON_EXIT = 'abort';

/**
 * The `abandonAfter` value that `scope` uses when the caller gives none.
 *
 * @see https://better-effect.dev/api/core/DEFAULT_ABANDON_AFTER
 */
export const DEFAULT_ABANDON_AFTER = Infinity;

/**
 * The message of the defect for an `onExit` value that `scope` does not accept.
 *
 * @see https://better-effect.dev/api/core/scope
 */
export const INVALID_ON_EXIT_MESSAGE = "onExit must be 'abort' or 'join'";

/**
 * The message of the defect for an `abandonAfter` value that `scope` does not accept.
 *
 * @see https://better-effect.dev/api/core/scope
 */
export const INVALID_ABANDON_AFTER_MESSAGE =
  'abandonAfter must be a positive number of milliseconds, or Infinity';

/**
 * The defect of a scope whose children still run when `abandonAfter` has passed.
 *
 * @see https://better-effect.dev/api/core/AbandonedWork
 */
// oxlint-disable-next-line @better-effect/no-name-class-mismatch -- defect class by design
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

const NOTHING = (): void => undefined;

async function runScope<A, E, R>(
  body: (s: Scope<E, R>) => Promise<A>,
  join: boolean,
  abandonAfter: number,
  deps: R,
  ctx: RunContext | undefined,
): Promise<OpResult<A, E>> {
  const caller = ctx?.signal;
  caller?.throwIfAborted();
  const { clock } = resolveContext(ctx);
  const controller = new AbortController();
  const scopeSignal = controller.signal;
  const unlink = linkAbort(caller, controller);
  const running = new Map<number, string>();
  const pending = new Set<Promise<unknown>>();
  const keyed = new Map<PropertyKey, AbortController>();
  const observed: ObservedEnding<E>[] = [];
  let spawned = 0;
  let closed = false;
  const adoption = new Adoption((name, work) => {
    if (closed) {
      return;
    }
    const index = spawned;
    spawned += 1;
    running.set(index, name === '' ? String(index) : name);
    const holder: { promise: Promise<void> | undefined } = { promise: undefined };
    const watcher = (async (): Promise<void> => {
      await work;
      running.delete(index);
      if (holder.promise !== undefined) {
        pending.delete(holder.promise);
      }
    })();
    holder.promise = watcher;
    pending.add(watcher);
  });

  const halt = (reason: unknown): void => {
    if (!scopeSignal.aborted) {
      controller.abort(reason);
    }
  };
  let haltedBy: FailSignal | undefined;
  const haltThrown = (thrown: unknown): void => {
    if (!scopeSignal.aborted && isFailSignal(thrown)) {
      haltedBy = thrown;
      halt(thrown.error);
    } else {
      halt(thrown);
    }
  };
  const isRepeat = (thrown: unknown): boolean => isFailSignal(thrown) && thrown === haltedBy;
  const drain = async (): Promise<void> => {
    while (pending.size > 0) {
      await Promise.all(pending);
    }
  };
  const endedTask = (reason: unknown, own: AbortController): Task<never, never> => ({
    done: Promise.resolve({ kind: 'aborted', reason }),
    abort: (why) => {
      own.abort(why);
    },
  });

  const handle: Scope<E, R> = {
    spawn<B>(target: Op<B, E, R>, options?: SpawnOptions): Task<B, E> {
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
      type AdoptContext = RunContext & { readonly [ADOPT_RUN]: Adoption };
      const childContext: AdoptContext = {
        ...ctx,
        signal,
        [ADOPT_RUN]: adoption,
      };
      const done: Promise<Result<B, E>> = settle(target)(deps, {
        ...childContext,
        // eslint-disable-next-line promise/prefer-await-to-then -- the running set is updated when the child settles, with no awaiting caller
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
        } else if (result.kind === 'defect' && !isRepeat(result.defect)) {
          observed.push({ kind: 'defect', value: result.defect });
          haltThrown(result.defect);
        }
        return result;
      });
      pending.add(done);
      return {
        done,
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

  const stop = new AbortController();
  const abandoned = new Promise<AbandonedWork | undefined>((resolve) => {
    if (abandonAfter === Infinity) {
      return;
    }
    scopeSignal.addEventListener(
      'abort',
      () => {
        // eslint-disable-next-line promise/prefer-await-to-then -- the abandon timer fires with no awaiting caller
        clock.sleep(abandonAfter, { signal: stop.signal }).then(() => {
          if (running.size > 0) {
            resolve(new AbandonedWork({ names: [...running.values()], ms: abandonAfter }));
          }
        }, NOTHING);
      },
      { once: true },
    );
  });

  let produced: Ok<A> | undefined;
  const finished = (async (): Promise<undefined> => {
    try {
      produced = ok(await body(handle));
      if (!join) {
        halt(new DOMException('the scope body has returned', 'AbortError'));
      }
    } catch (error) {
      if (!isRepeat(error) && (!scopeSignal.aborted || !Object.is(error, scopeSignal.reason))) {
        observed.push({ kind: 'defect', value: error });
      } else if (observed.length === 0 && !isAborted(caller)) {
        observed.push({ kind: 'aborted', value: error });
      }
      haltThrown(error);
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
  if (endings.length === 0 && produced !== undefined) {
    return produced;
  }
  return endWith(ctx, endings);
}

function isAbandonAfter(value: unknown): value is number {
  return typeof value === 'number' && value > 0;
}

/**
 * Runs a body that can spawn children, and waits for them before it ends unless `abandonAfter` passes first.
 *
 * @see https://better-effect.dev/api/core/scope
 */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- `{}` is the empty deps default: the neutral element of an intersection, and `{} extends R` detects optional deps
export function scope<A, E = never, R = {}>(
  body: (s: Scope<E, R>) => Promise<A>,
  options?: ScopeOptions,
): Op<A, E, R> {
  const exit: unknown = options?.onExit ?? DEFAULT_ON_EXIT;
  const after: unknown = options?.abandonAfter ?? DEFAULT_ABANDON_AFTER;
  if (exit !== 'abort' && exit !== 'join') {
    return panic(new RangeError(INVALID_ON_EXIT_MESSAGE));
  }
  if (!isAbandonAfter(after)) {
    return panic(new RangeError(INVALID_ABANDON_AFTER_MESSAGE));
  }
  return async (deps: R, ctx?: RunContext) => runScope(body, exit === 'join', after, deps, ctx);
}
