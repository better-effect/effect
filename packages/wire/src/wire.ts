import { NamedError, err, ok, panic, unreachable } from '@better-effect/core';
import type { Op, Result, RunContext, Work } from '@better-effect/core';
import { linkAbort } from '@better-effect/kernel/internal';
import { backgroundScope, checkedDeadline } from './background.ts';
import type { BackgroundOptions } from './background.ts';
import { errorReporter } from './error-reporter.ts';
import type { ErrorReporter } from './error-reporter.ts';
import { CLOSED_WITHOUT_ENDING, startBuild } from './start-build.ts';
import type { DepsRecord, Factory, FactoryContext, Final, Started } from './start-build.ts';
import { holds } from './values.ts';

export type { FactoryContext };

/**
 * A record with one factory for each dependency of `D`, where each factory receives all of `D`.
 * @see https://better-effect.dev/api/wire/Factories
 */
export type Factories<D, E = never> = {
  readonly [K in keyof D]: (deps: D, context: FactoryContext<E>) => D[K] | PromiseLike<D[K]>;
};

/**
 * The widest type of the factories that `wire` accepts.
 * @see https://better-effect.dev/api/wire/FactoryRecord
 */
export type FactoryRecord = Readonly<
  Record<string, (deps: never, context: FactoryContext) => unknown>
>;

/**
 * The type of the dependencies that a factory reads.
 * @see https://better-effect.dev/api/wire/InputOf
 */
export type InputOf<Fn> = Fn extends (deps: infer In, ...rest: never[]) => unknown ? In : never;

/**
 * The dependencies that a record of factories builds, each with the awaited type of its factory.
 * @see https://better-effect.dev/api/wire/WiredDeps
 */
export type WiredDeps<F> = {
  readonly [K in keyof F]: F[K] extends (...args: never[]) => infer R ? Awaited<R> : never;
};

/**
 * The error type that a factory declares through its context.
 * @see https://better-effect.dev/api/wire/FactoryError
 */
export type FactoryError<Fn> = Fn extends (deps: never, context: infer C) => unknown
  ? unknown extends C
    ? never
    : C extends FactoryContext<infer E>
      ? E
      : never
  : never;

/**
 * The union of the error types that the factories of a record declare.
 * @see https://better-effect.dev/api/wire/WireErrors
 */
export type WireErrors<F> = F extends unknown
  ? { [K in keyof F]-?: FactoryError<F[K]> }[keyof F]
  : never;

type LiteralKey<K> = string extends K ? never : number extends K ? never : K;

type LiteralKeyMembers<F> = {
  [K in keyof F as LiteralKey<K>]: F[K];
};

type UnsatisfiedLiteralKeys<F> = {
  [K in keyof F as LiteralKey<K>]-?: WiredDeps<F> extends InputOf<F[K]> ? never : K;
};

/**
 * The keys of the factories whose input the built dependencies do not match.
 * @see https://better-effect.dev/api/wire/BadInputs
 */
export type BadInputs<F> =
  | { [K in keyof F]: WiredDeps<F> extends InputOf<F[K]> ? never : K }[keyof F]
  | UnsatisfiedLiteralKeys<F>[keyof UnsatisfiedLiteralKeys<F>];

type RejectsInput<D, Fn> = Fn extends (...args: never[]) => unknown
  ? [D] extends [InputOf<Fn>]
    ? never
    : true
  : never;

type RefusedKeys<M, D> = {
  [K in keyof M]: true extends RejectsInput<D, M[K]> ? K : never;
}[keyof M];

type MapProblems<F> =
  | RefusedKeys<F, WiredDeps<F>>
  | RefusedKeys<LiteralKeyMembers<F>, WiredDeps<F>>
  | Extract<keyof F, 'background'>;

type WireProblems<F> = F extends unknown
  ?
      | keyof { [K in keyof F as K extends MapProblems<F> ? K : never]: K }
      | (F extends { readonly background: unknown } ? 'background' : never)
  : never;

/**
 * The type that `wire` returns in place of a wiring when the factories `K` do not fit together.
 * @see https://better-effect.dev/api/wire/WireInputError
 */
export interface WireInputError<K> {
  readonly "wire: these factories read a missing dep, a dep of the wrong type, or the reserved key 'background'": K;
}

/**
 * The return type of `wire`: a `Wiring`, or a `WireInputError` that names the factories with a problem.
 * @see https://better-effect.dev/api/wire/WireResult
 */
export type WireResult<F> = [WireProblems<F>] extends [never]
  ? Wiring<F>
  : WireInputError<WireProblems<F>>;

/**
 * The options of `wire` control cancellation, failed builds, `eager` (default: `false`), unhandled errors and detached work.
 * @see https://better-effect.dev/api/wire/WireOptions
 */
export interface WireOptions {
  readonly signal?: AbortSignal;
  readonly onBuildFailure?: 'retry' | 'keep';
  readonly eager?: boolean;
  readonly onError?: ErrorReporter;
  readonly background?: BackgroundOptions;
}

/**
 * The values that `wire` uses for `eager`, `onBuildFailure` and the deadline of `background` when the options leave them out.
 * @see https://better-effect.dev/api/wire/WIRE_DEFAULTS
 */
export const WIRE_DEFAULTS: {
  readonly eager: false;
  readonly onBuildFailure: 'retry';
  readonly backgroundDeadline: 30_000;
} = Object.freeze({
  eager: false,
  onBuildFailure: 'retry',
  backgroundDeadline: 30_000,
});

/**
 * An op that returns the built dependencies, and a handle that takes detached work and disposes them.
 * @see https://better-effect.dev/api/wire/Wiring
 */
export interface Wiring<F> extends Op<WiredDeps<F>, WireErrors<F>>, AsyncDisposable {
  readonly built: boolean;
  readonly waitUntil: (work: Work) => void;
  readonly shutdown: AbortSignal;
}

export const DISPOSED_MESSAGE = 'wire: disposed';

export const INVALID_INPUT_MESSAGE = 'wire: factories must be functions';

export const INVALID_ON_BUILD_FAILURE_MESSAGE =
  "wire: onBuildFailure must be 'retry' or 'keep', got ";

const ENDING_SINK = Symbol.for('@better-effect/core/ending');

class WireDisposedError extends NamedError('WireDisposedError')<{ readonly message: string }> {}

interface CallerLeft {
  readonly kind: 'left';
  readonly reason: unknown;
}

interface Build extends Started {
  readonly eager: boolean;
  waiters: number;
  final?: Final;
  received: boolean;
  reported: boolean;
}

function isEndingSink(candidate: unknown): candidate is (record: unknown) => void {
  return typeof candidate === 'function';
}

function conclude(ctx: RunContext | undefined, final: Final): Result<DepsRecord, unknown> {
  if (final.kind === 'ok') return ok(final.value);
  const sink: unknown = ctx === undefined ? undefined : Reflect.get(ctx, ENDING_SINK);
  if (isEndingSink(sink)) sink(final);
  if (final.kind === 'failure') return err(final.value);
  return panic(final.value);
}

function abortedBy(reason: unknown): Final {
  return { kind: 'aborted', value: reason, errors: [], unreceived: [] };
}

function keepsFailedBuild(value: unknown): boolean {
  if (value === undefined || value === WIRE_DEFAULTS.onBuildFailure) return false;
  if (value === 'keep') return true;
  return panic(
    new TypeError(`${INVALID_ON_BUILD_FAILURE_MESSAGE}${describeOnBuildFailure(value)}`),
  );
}

function describeOnBuildFailure(value: unknown): string {
  if (typeof value === 'string') return `'${value}'`;
  if (typeof value === 'number') return String(value);
  if (value === null) return 'null';
  return typeof value;
}

/**
 * Builds a record of dependencies from factories that can read each other, and shares one build between callers.
 * @see https://better-effect.dev/api/wire/wire
 */
export function wire<const F extends FactoryRecord>(
  factories: F,
  options?: WireOptions,
): WireResult<F>;
export function wire(factories: Readonly<Record<string, Factory>>, options?: WireOptions): unknown {
  for (const factory of Object.values(factories)) {
    if (typeof factory !== 'function') panic(new TypeError(INVALID_INPUT_MESSAGE));
  }
  const keepFailedBuild = keepsFailedBuild(options?.onBuildFailure);
  const eager = options?.eager ?? WIRE_DEFAULTS.eager;
  const buildSignal = options?.signal;
  const report = errorReporter(options?.onError);
  const deadline = checkedDeadline(
    options?.background,
    WIRE_DEFAULTS.backgroundDeadline,
    describeOnBuildFailure,
  );
  const background = backgroundScope(deadline, report, describeOnBuildFailure);
  const callers = new Set<(left: CallerLeft) => void>();
  const lingering: Promise<void>[] = [];
  let current: Build | undefined;
  let disposed = false;
  let disposing: Promise<void> | undefined;
  let drained: Promise<void> | undefined;

  const reportUnreceived = (build: Build): void => {
    const { final } = build;
    if (final === undefined || build.received || build.reported) return;
    if (build.waiters > 0 || current === build) return;
    build.reported = true;
    for (const error of final.unreceived) {
      if (!holds(build.departed, error)) report(error);
    }
  };

  const forget = (build: Build): void => {
    if (current === build) current = undefined;
  };

  const leave = async (
    build: Build,
    ctx: RunContext | undefined,
    reason: unknown,
  ): Promise<Result<DepsRecord, unknown>> => {
    if (build.waiters === 0) {
      if (!build.eager && !build.received && !build.succeeded()) forget(build);
      build.abort(reason);
      if (drained === undefined) {
        await build.result;
        reportUnreceived(build);
      }
    }
    return conclude(ctx, abortedBy(reason));
  };

  const settle = (build: Build, final: Final): void => {
    build.final = final;
    if (build.eager) build.waiters -= 1;
    const discarded = final.kind !== 'ok' && !keepFailedBuild && !build.eager;
    if (discarded || final.kind === 'aborted') forget(build);
    reportUnreceived(build);
  };

  const receive = (build: Build, final: Final): void => {
    if (build.eager && !keepFailedBuild && final.kind !== 'ok') forget(build);
  };

  const begin = (starter: RunContext | undefined, held: boolean): Build => {
    let fresh: Build | undefined;
    startBuild(factories, buildSignal, starter, report, (started) => {
      const build: Build = {
        ...started,
        eager: held,
        waiters: held ? 1 : 0,
        received: false,
        reported: false,
      };
      fresh = build;
      current = build;
      lingering.push(
        build.settled,
        (async (): Promise<void> => {
          settle(build, await build.result);
        })(),
      );
    });
    if (fresh === undefined) return unreachable(CLOSED_WITHOUT_ENDING);
    return fresh;
  };

  const deps = async (_deps: object, ctx?: RunContext): Promise<Result<DepsRecord, unknown>> => {
    const signal = ctx?.signal;
    if (signal?.aborted === true) return conclude(ctx, abortedBy(signal.reason));
    if (disposed) {
      return conclude(ctx, abortedBy(new WireDisposedError({ message: DISPOSED_MESSAGE })));
    }
    const build = current ?? begin(ctx, false);
    const left = Promise.withResolvers<CallerLeft>();
    build.join(left, signal);
    const stopListening = linkAbort(signal, {
      abort: (reason) => {
        build.observe(left, reason);
        left.resolve({ kind: 'left', reason });
      },
    });
    build.waiters += 1;
    callers.add(left.resolve);
    const first = await Promise.race([build.result, left.promise]);
    stopListening();
    callers.delete(left.resolve);
    build.waiters -= 1;
    build.decide(left, first.kind === 'left', first.kind === 'left' ? first.reason : undefined);
    if (first.kind === 'left') return leave(build, ctx, first.reason);
    build.received = true;
    receive(build, first);
    return conclude(ctx, first);
  };

  const drain = async (): Promise<void> => {
    drained = background.drain(new WireDisposedError({ message: DISPOSED_MESSAGE }));
    if (drained !== undefined) await drained;
    await Promise.all(lingering);
  };

  const drainAfterCaller = async (): Promise<void> => {
    await drain();
  };

  const release = async (build: Build): Promise<void> => {
    const reason = new WireDisposedError({ message: DISPOSED_MESSAGE });
    const draining = Promise.withResolvers<undefined>();
    build.abort(reason, async (): Promise<void> => {
      await draining.promise;
      if (drained === undefined) return;
      for (const letGo of callers) letGo({ kind: 'left', reason });
      await drained;
    });
    drained = background.drain(reason);
    draining.resolve(undefined);
    if (drained !== undefined) await drained;
    const final = await build.result;
    await Promise.all(lingering);
    reportUnreceived(build);
    if (final.kind === 'ok') await final.stack?.disposeAsync();
  };

  const dispose = async (): Promise<void> => {
    if (disposing !== undefined) return disposing;
    const build = current;
    disposed = true;
    current = undefined;
    const published = Promise.withResolvers<{ readonly done: Promise<void> }>();
    disposing = (async (): Promise<void> => {
      const { done } = await published.promise;
      await done;
    })();
    published.resolve({ done: build === undefined ? drainAfterCaller() : release(build) });
    return disposing;
  };

  if (eager) begin(undefined, true);
  const wiring = Object.assign(deps, {
    [Symbol.asyncDispose]: dispose,
    waitUntil: background.waitUntil,
    shutdown: background.shutdown,
  });
  return Object.defineProperty(wiring, 'built', {
    get: () => !disposed && current?.final?.kind === 'ok',
    enumerable: false,
  });
}
