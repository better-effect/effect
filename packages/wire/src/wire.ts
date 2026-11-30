// wire: lazy composition root. Every factory is started at the first run of `deps`; a factory that reads a key
// that is not built yet is parked until that key is built and then restarted (documented limit: code before
// its first such read may run twice). Entries are adopted into a native AsyncDisposableStack in completion order.
/* eslint-disable @typescript-eslint/only-throw-error, @typescript-eslint/prefer-promise-reject-errors -- failures, defects and abort reasons are arbitrary values thrown as-is by design */
import { err, ok, unwrap } from '@better-effect/core';
import type {
  AnyOp,
  Deps,
  Op,
  Result,
  ReturnedError,
  ReturnedValue,
  RunContext,
} from '@better-effect/core';

/** Context handed to every factory: the build signal. */
export interface FactoryContext {
  readonly signal: AbortSignal;
}

/** What a factory may return: a value, a promise of it, or an op that yields it. */
export type FactoryResult<V, E> = V | PromiseLike<V> | Op<V, E, never>;

/** Explicit factory map for a known deps type: one factory per key. */
export type Factories<D> = {
  readonly [K in keyof D]: (deps: D, context: FactoryContext) => FactoryResult<D[K], unknown>;
};

/** Any factory a map may hold; its first parameter says which keys it reads. */
export type AnyFactory = (deps: never, context: FactoryContext) => unknown;

/** The plain deps object that a factory map builds. */
export type WiredDeps<F> = {
  readonly [K in keyof F]: F[K] extends (...args: never[]) => infer R ? ReturnedValue<R> : never;
};

/** The union of the typed failures of every factory in the map. */
export type WireErrors<F> = {
  [K in keyof F]: F[K] extends (...args: never[]) => infer R ? ReturnedError<R> : never;
}[keyof F];

/** Compile-time check: a factory op may only need keys that the map provides. */
export type CheckedFactories<F> = {
  readonly [K in keyof F]: F[K] extends (...args: never[]) => infer R
    ? [R] extends [AnyOp]
      ? [WiredDeps<F>] extends [Deps<R>]
        ? unknown
        : `wire: a factory op needs deps the map does not provide: ${K & string}`
      : unknown
    : unknown;
};

export interface WireOptions {
  readonly signal?: AbortSignal;
  /**
   * What happens after a failed build (typed failure or defect). `true` (default,
   * `WIRE_DEFAULTS.retryFailedBuild`): nothing is kept and the next run builds again. `false`: the failed
   * result is kept and every later run gets the same failure or defect, without running a factory, until
   * the wiring is disposed. A build that was abandoned (every caller left) is never kept.
   */
  readonly retryFailedBuild?: boolean;
}

/** Every default of this package, by name. */
export const WIRE_DEFAULTS = { retryFailedBuild: true } as const;

export interface Wired<D, E = never> extends AsyncDisposable {
  readonly deps: Op<D, E>;
}

/** Message of the abort ending that runs after disposal receive. */
export const DISPOSED_MESSAGE = 'wire: disposed';
/** Message of the TypeError for a map or a factory of the wrong shape. */
export const INVALID_INPUT_MESSAGE = 'wire: factories must be functions';

// Protocol of @better-effect/core: a run installs a sink under this symbol to learn endings a thrown value cannot carry.
const ENDING_SINK = Symbol.for('@better-effect/core/ending');
/** Declared parameter count that marks a returned function as an op `(deps, ctx)`. */
export const OP_ARITY = 2;

// Thrown by the deps proxy to stop a factory that read a key still being built.
const PARK = Symbol('park');
// Precedence like the core runner: a defect beats a failure, which beats an abort; the rest is kept as errors.
const ORDER = ['defect', 'failure', 'aborted'];

interface Ending {
  readonly kind: 'defect' | 'failure' | 'aborted';
  readonly value: unknown;
}
interface Final {
  readonly kind: 'ok' | Ending['kind'];
  readonly value: unknown;
  readonly errors: readonly unknown[];
  readonly stack?: AsyncDisposableStack;
}
interface Build {
  readonly result: Promise<Final>;
  readonly settled: Promise<void>;
  readonly abort: (reason: unknown) => void;
  waiters: number;
}
type Factory = (deps: object, context: FactoryContext) => unknown;

function startBuild(
  factories: Readonly<Record<string, Factory>>,
  outer: AbortSignal | undefined,
  starter: RunContext | undefined,
): Build {
  const controller = new AbortController();
  const { signal } = controller;
  const stack = new AsyncDisposableStack();
  const built = new Map<string, unknown>();
  const started = new Set<string>();
  const waits = new Map<string, string>();
  const endings: Ending[] = [];
  const state = { closed: false, sealed: false, finished: false };
  let shut = (): void => undefined;
  const shutSignal = new Promise<void>((resolve) => {
    shut = resolve;
  });
  const close = (ending: Ending): void => {
    endings.push(ending);
    if (!state.closed) {
      state.closed = true;
      controller.abort(ending.value);
      shut();
    }
  };
  const park = async (key: string, target: string): Promise<void> => {
    const path = [key];
    for (let at: string | undefined = target; at !== undefined; at = waits.get(at)) {
      path.push(at);
      if (at === key) throw new Error(`wire: cycle ${path.join(' -> ')}`);
    }
    waits.set(key, target);
    await Promise.race([running.get(target), shutSignal]);
    waits.delete(key);
  };
  const entry = async (key: string, factory: Factory): Promise<void> => {
    started.add(key);
    for (;;) {
      const touched: string[] = [];
      const deps = new Proxy(
        {},
        {
          get(_target, name) {
            if (typeof name !== 'string' || !Object.hasOwn(factories, name)) return undefined;
            if (built.has(name)) return built.get(name);
            touched.push(name);
            if (started.has(name)) throw PARK;
            return undefined;
          },
        },
      );
      let value: unknown;
      let thrown: unknown;
      let failed = false;
      try {
        value = await factory(deps, { signal });
        // A returned function with the declared shape of an op `(deps, ctx)` is run; its typed failure ends the build.
        if (typeof value === 'function' && value.length === OP_ARITY) {
          const result = await (value as Op<unknown, unknown, object>)(deps, {
            ...starter,
            signal,
          });
          if (result.kind === 'failure') {
            close({ kind: 'failure', value: result.error });
            throw signal.reason;
          }
          // A defect or an abort reported as data (a hand-written op) is thrown like a rejection.
          value = unwrap(result);
        }
      } catch (caught) {
        thrown = caught;
        failed = true;
      }
      if (touched.length > 0) {
        const target = touched.find((name) => !built.has(name));
        if (target !== undefined) await park(key, target);
        if (state.closed) throw signal.reason;
        continue;
      }
      if (failed) throw thrown;
      built.set(key, value);
      const held = Object(value) as object;
      if (Symbol.asyncDispose in held || Symbol.dispose in held) {
        // A value that arrives after the build ended is released on its own.
        const owner = state.sealed ? new AsyncDisposableStack() : stack;
        owner.use(held as Disposable);
        if (state.sealed) await owner.disposeAsync();
      }
      return;
    }
  };

  const running = new Map<string, Promise<void>>();
  for (const [key, factory] of Object.entries(factories)) {
    running.set(
      key,
      entry(key, factory).catch((thrown: unknown) => {
        if (!(state.closed && thrown === signal.reason)) close({ kind: 'defect', value: thrown });
      }),
    );
  }
  const settled = Promise.all(running.values()).then(() => undefined);
  const result = (async (): Promise<Final> => {
    await Promise.race([settled, shutSignal]);
    // After an abort nobody waits for stragglers; after a failure every sibling is waited for.
    if (state.closed && endings[0]?.kind !== 'aborted') await settled;
    state.finished = true;
    if (!state.closed) {
      const deps = Object.fromEntries(Object.keys(factories).map((k) => [k, built.get(k)]));
      return { kind: 'ok', value: deps, errors: [], stack };
    }
    state.sealed = true;
    let cleanup: unknown[] = [];
    await stack.disposeAsync().catch((thrown: unknown) => {
      cleanup = [thrown];
    });
    const [main, ...rest] = (endings as [Ending, ...Ending[]]).sort(
      (a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind),
    );
    const lost = rest.map((ending) => ending.value);
    if (cleanup.length === 0) return { ...main, errors: lost, stack };
    const defect = main.kind === 'defect';
    return {
      kind: 'defect',
      value: defect ? new SuppressedError(cleanup[0], main.value) : cleanup[0],
      errors: defect ? lost : [main.value, ...lost],
      stack,
    };
  })();

  const abort = (reason: unknown): void => {
    if (!state.finished) close({ kind: 'aborted', value: reason });
  };
  if (outer?.aborted === true) abort(outer.reason);
  else {
    outer?.addEventListener(
      'abort',
      () => {
        abort(outer.reason);
      },
      { once: true },
    );
  }
  return { result, settled, abort, waiters: 0 };
}

function conclude(ctx: RunContext | undefined, final: Final): Result<unknown, unknown> {
  if (final.kind === 'ok') return ok(final.value);
  const sink = (ctx as { readonly [ENDING_SINK]?: (record: unknown) => void } | undefined)?.[
    ENDING_SINK
  ];
  // The final ending already has the record's fields (kind, value, errors).
  sink?.(final);
  if (final.kind === 'failure') return err(final.value);
  throw final.value;
}

export function wire<F extends Record<string, AnyFactory>>(
  factories: F & CheckedFactories<F>,
  options?: WireOptions,
): Wired<WiredDeps<F>, WireErrors<F>> {
  for (const factory of Object.values(factories)) {
    if (typeof factory !== 'function') throw new TypeError(INVALID_INPUT_MESSAGE);
  }
  const map = factories as unknown as Readonly<Record<string, Factory>>;
  const retryFailedBuild = options?.retryFailedBuild ?? WIRE_DEFAULTS.retryFailedBuild;
  const lingering: Array<Promise<void>> = [];
  let current: Build | undefined;
  let disposed = false;
  let disposing: Promise<void> | undefined;

  const deps = async (_deps: object, ctx?: RunContext): Promise<Result<unknown, unknown>> => {
    const signal = ctx?.signal;
    if (signal?.aborted === true) throw signal.reason;
    if (disposed) {
      return conclude(ctx, { kind: 'aborted', value: new Error(DISPOSED_MESSAGE), errors: [] });
    }
    if (current === undefined) {
      const fresh = startBuild(map, options?.signal, ctx);
      current = fresh;
      lingering.push(fresh.settled);
      void fresh.result.then((final) => {
        const kept = !retryFailedBuild && final.kind !== 'aborted';
        if (final.kind !== 'ok' && !kept && current === fresh) current = undefined;
      });
    }
    const build = current;
    build.waiters += 1;
    let stopListening = (): void => undefined;
    const cancelled = new Promise<never>((_resolve, reject) => {
      const onAbort = (): void => {
        reject(signal?.reason);
      };
      signal?.addEventListener('abort', onAbort, { once: true });
      stopListening = () => {
        signal?.removeEventListener('abort', onAbort);
      };
    });
    cancelled.catch(() => undefined);
    let final: Final;
    try {
      final = await Promise.race([build.result, cancelled]);
    } catch (reason) {
      // The caller leaves; the build is cancelled only when nobody else waits for it.
      build.waiters -= 1;
      if (build.waiters === 0) {
        build.abort(reason);
        await build.result;
      }
      throw reason;
    } finally {
      stopListening();
    }
    build.waiters -= 1;
    return conclude(ctx, final);
  };

  return {
    deps: deps as unknown as Wired<WiredDeps<F>, WireErrors<F>>['deps'],
    [Symbol.asyncDispose]: () => {
      const build = current;
      if (build === undefined) return disposing ?? Promise.all(lingering).then(() => undefined);
      disposed = true;
      current = undefined;
      build.abort(new Error(DISPOSED_MESSAGE));
      disposing = (async (): Promise<void> => {
        const final = await build.result;
        await Promise.all(lingering);
        if (final.kind === 'ok') await final.stack?.disposeAsync();
      })();
      return disposing;
    },
  };
}
