import { NamedError, causeOf, panic, unreachable } from '@better-effect/core';
import type { Op, RunContext } from '@better-effect/core';
import { cancellation, linkAbort } from '@better-effect/kernel/internal';
import { CAPTURE_TURNS, captured, thrownOf, turns } from './captured.ts';
import type { Captured } from './captured.ts';
import type { ErrorReporter } from './error-reporter.ts';
import { holds } from './values.ts';

declare class Bivariant<E> {
  fail(error: E): never;
  use<A>(sub: Op<A, E>): Promise<A>;
}

/**
 * The second argument of a factory: the abort signal of the build, `fail` for a typed failure and `use` to run an op.
 * @see https://better-effect.dev/api/wire/FactoryContext
 */
export interface FactoryContext<E = never> {
  readonly signal: AbortSignal;
  readonly fail: Bivariant<E>['fail'];
  readonly use: Bivariant<E>['use'];
}

export const CLOSED_WITHOUT_ENDING = 'wire: a closed build has no ending';

const PARK = Symbol('park');
const ORDER: readonly string[] = Object.freeze(['defect', 'failure', 'aborted']);

class WireCycleError extends NamedError('WireCycleError')<{
  readonly message: string;
  readonly path: readonly string[];
}> {}

interface Ending {
  readonly kind: 'defect' | 'failure' | 'aborted';
  readonly value: unknown;
}
export type DepsRecord = Readonly<Record<string, unknown>>;
interface Settled {
  readonly errors: readonly unknown[];
  readonly unreceived: readonly unknown[];
  readonly stack?: AsyncDisposableStack;
}
export type Final = Settled & ({ readonly kind: 'ok'; readonly value: DepsRecord } | Ending);
interface WaitingCaller {
  readonly signal: AbortSignal;
  observed: boolean;
  reason?: unknown;
}
type Hold = () => Promise<void> | undefined;
export interface Started {
  readonly result: Promise<Final>;
  readonly settled: Promise<void>;
  readonly abort: (reason: unknown, hold?: Hold) => void;
  readonly succeeded: () => boolean;
  readonly departed: readonly unknown[];
  readonly join: (waiter: object, signal: AbortSignal | undefined) => void;
  readonly observe: (waiter: object, reason: unknown) => void;
  readonly decide: (waiter: object, left: boolean, reason?: unknown) => void;
}
export type Factory = (deps: object, context: FactoryContext<unknown>) => unknown;

function unreceivedOf(
  values: readonly unknown[],
  handled: readonly unknown[],
  endings: readonly Ending[],
): readonly unknown[] {
  const aborts = endings
    .filter((ending) => ending.kind === 'aborted')
    .map((ending) => ending.value);
  const skipped = [...handled, ...aborts];
  return values.filter(
    (value, at) =>
      !holds(skipped, value) && values.findIndex((other) => Object.is(other, value)) === at,
  );
}

function wrappersOf(root: unknown, failures: number): readonly unknown[] {
  const wrappers: unknown[] = [];
  let at = root;
  for (let link = 1; link < failures && at instanceof SuppressedError; link += 1) {
    wrappers.push(at);
    at = at.suppressed;
  }
  return wrappers;
}

export function startBuild(
  factories: Readonly<Record<string, Factory>>,
  outer: AbortSignal | undefined,
  starter: RunContext | undefined,
  report: ErrorReporter,
  register: (started: Started) => void,
): Started {
  const { signal, abort: cancel } = cancellation();
  const stack = new AsyncDisposableStack();
  const built = new Map<string, unknown>();
  const waits = new Map<string, string>();
  const endings: Ending[] = [];
  const state = { closed: false, finished: false, collected: false };
  const dropped = new Set<object>();
  const registeredDisposables = new Set<object>();
  const shut = Promise.withResolvers<undefined>();
  const late: unknown[] = [];
  const known: unknown[] = [];
  const echoes: unknown[] = [];
  const departed: unknown[] = [];
  const waiting = new Map<object, WaitingCaller>();
  const undecided: unknown[] = [];
  const cleanupErrors: unknown[] = [];
  const isReasonOfAbortedWaiter = (error: unknown): boolean =>
    [...waiting.values()].some((caller) =>
      caller.observed
        ? Object.is(caller.reason, error)
        : caller.signal.aborted && Object.is(caller.signal.reason, error),
    );
  const reportLate = (error: unknown): void => {
    if (!state.collected) {
      late.push(error);
      return;
    }
    if (holds(known, error) || holds(departed, error)) return;
    if (isReasonOfAbortedWaiter(error)) {
      undecided.push(error);
      return;
    }
    known.push(error);
    report(error);
  };
  const join = (waiter: object, caller: AbortSignal | undefined): void => {
    if (caller !== undefined) waiting.set(waiter, { signal: caller, observed: false });
  };
  const observe = (waiter: object, reason: unknown): void => {
    const caller = waiting.get(waiter);
    if (caller === undefined) return;
    caller.observed = true;
    caller.reason = reason;
  };
  const decide = (waiter: object, left: boolean, reason?: unknown): void => {
    const caller = waiting.get(waiter);
    if (caller === undefined) return;
    if (left) departed.push(reason);
    waiting.delete(waiter);
    for (const error of undecided.splice(0)) reportLate(error);
  };
  const collect = (carried: readonly unknown[]): void => {
    state.collected = true;
    known.push(...carried, ...echoes);
    for (const error of late) reportLate(error);
  };
  const close = (ending: Ending): void => {
    if (state.collected) {
      reportLate(ending.value);
      return;
    }
    endings.push(ending);
    if (!state.closed) {
      state.closed = true;
      cancel(ending.value);
      if (!Object.is(signal.reason, ending.value)) echoes.push(signal.reason);
      shut.resolve(undefined);
    }
  };
  const reportDefect = (thrown: unknown): void => {
    if (!(state.closed && Object.is(thrown, signal.reason))) {
      close({ kind: 'defect', value: thrown });
    }
  };
  const park = async (
    key: string,
    target: string | undefined,
  ): Promise<WireCycleError | undefined> => {
    if (target === undefined) return undefined;
    const path = [key];
    for (let at: string | undefined = target; at !== undefined; at = waits.get(at)) {
      path.push(at);
      if (at === key) {
        return new WireCycleError({ message: `wire: cycle ${path.join(' -> ')}`, path });
      }
    }
    waits.set(key, target);
    await Promise.race([running.get(target), shut.promise]);
    waits.delete(key);
    return undefined;
  };
  const contextFor = (touched: readonly string[]): FactoryContext<unknown> => {
    const fail = (error: unknown): never => {
      if (touched.length > 0) panic(PARK);
      close({ kind: 'failure', value: error });
      return panic(signal.reason);
    };
    const use = async <A>(sub: Op<A, unknown>): Promise<A> => {
      const result = await sub({}, { ...starter, signal });
      await turns(CAPTURE_TURNS);
      if (result.kind === 'failure') return fail(result.error);
      return result.kind === 'ok' ? result.value : panic(causeOf(result));
    };
    return { signal, fail, use };
  };
  const release = async (value: unknown, alone: boolean): Promise<void> => {
    const held: object = new Object(value);
    if (registeredDisposables.has(held) || !isDisposable(held)) return;
    const owner = new AsyncDisposableStack();
    owner.use(held);
    registeredDisposables.add(held);
    if (alone) {
      await owner.disposeAsync();
      return;
    }
    stack.defer(async () => {
      const [ended] = await captured(async () => owner.disposeAsync());
      if (ended.status === 'fulfilled') return;
      cleanupErrors.push(ended.reason);
      panic(ended.reason);
    });
  };
  const keepForLater = (value: unknown): void => {
    const held: object = new Object(value);
    if (!state.closed && isDisposable(held)) dropped.add(held);
  };
  const releaseDropped = async (): Promise<void> => {
    const values = [...dropped];
    dropped.clear();
    for (const value of values) {
      const [released] = await captured(async () => release(value, true));
      if (released.status !== 'rejected') continue;
      if (state.closed) reportLate(released.reason);
      else close({ kind: 'defect', value: released.reason });
    }
  };
  const abandon = async (attempt: Captured<unknown>): Promise<void> => {
    if (attempt.status !== 'fulfilled') return;
    const [released] = await captured(async () => release(attempt.value, true));
    if (released.status === 'rejected') reportLate(released.reason);
  };
  const endsAtCycle = (cycle: WireCycleError | undefined, arrivedClosed: boolean): boolean => {
    if (cycle === undefined) return false;
    reportDefect(cycle);
    return !arrivedClosed;
  };
  const entry = async (key: string, factory: Factory): Promise<void> => {
    for (;;) {
      const touched: string[] = [];
      const deps = new Proxy(
        {},
        {
          get(_target, name) {
            if (typeof name !== 'string' || !Object.hasOwn(factories, name)) return undefined;
            if (built.has(name)) return built.get(name);
            touched.push(name);
            return panic(PARK);
          },
        },
      );
      const [attempt] = await captured(() => factory(deps, contextFor(touched)));
      if (touched.length > 0) {
        const arrivedClosed = state.closed;
        if (attempt.status === 'fulfilled') keepForLater(attempt.value);
        const cycle = await park(
          key,
          touched.find((name) => !built.has(name)),
        );
        if (endsAtCycle(cycle, arrivedClosed)) return;
        if (state.closed) return abandon(attempt);
        continue;
      }
      if (attempt.status === 'rejected') {
        await Promise.resolve();
        reportDefect(attempt.reason);
        return;
      }
      if (state.closed) return abandon(attempt);
      built.set(key, attempt.value);
      const [released] = await captured(async () => release(attempt.value, false));
      if (released.status === 'rejected') reportDefect(released.reason);
      return;
    }
  };

  const running = new Map<string, Promise<void>>();
  const starting = Promise.withResolvers<undefined>();
  const settled = (async (): Promise<void> => {
    await starting.promise;
    await Promise.all(running.values());
    await releaseDropped();
  })();
  let held: Hold | undefined;
  const abort = (reason: unknown, hold?: Hold): void => {
    if (state.finished) return;
    if (!state.closed) held = hold;
    close({ kind: 'aborted', value: reason });
  };
  let unlink: () => void = () => {};
  const result = (async (): Promise<Final> => {
    await Promise.race([settled, shut.promise]);
    state.finished = true;
    unlink();
    if (!state.closed) {
      const deps = Object.fromEntries(Object.keys(factories).map((k) => [k, built.get(k)]));
      return { kind: 'ok', value: deps, errors: [], unreceived: [], stack };
    }
    const drained = held?.();
    if (drained !== undefined) await drained;
    const [cleaned] = await captured(async () => stack.disposeAsync());
    const cleanup: unknown[] = cleaned.status === 'fulfilled' ? [] : [thrownOf(cleaned)];
    const [main, ...rest] = endings.toSorted(
      (a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind),
    );
    if (main === undefined) return unreachable(CLOSED_WITHOUT_ENDING);
    const lost = rest.map((ending) => ending.value);
    const defect = main.kind === 'defect';
    const ended =
      cleanup.length === 0
        ? { ...main, errors: lost }
        : {
            kind: 'defect' as const,
            value: defect ? new SuppressedError(cleanup[0], main.value) : cleanup[0],
            errors: defect ? lost : [main.value, ...lost],
          };
    const inside = [
      ...wrappersOf(cleanup[0], cleanupErrors.length),
      ...cleanup,
      ...cleanupErrors,
      ...(defect ? [main.value] : []),
    ].filter((value) => !Object.is(value, ended.value));
    const carried = [ended.value, ...ended.errors];
    collect([...carried, ...inside]);
    return { ...ended, unreceived: unreceivedOf(carried, [...inside, ...echoes], endings), stack };
  })();

  const succeeded = (): boolean => state.finished && !state.closed;

  const started = { result, settled, abort, succeeded, departed, join, observe, decide };
  register(started);
  for (const [key, factory] of Object.entries(factories)) {
    running.set(key, entry(key, factory));
  }
  unlink = linkAbort(outer, { abort });
  starting.resolve(undefined);
  return started;
}

function isDisposable(candidate: object): candidate is Disposable | AsyncDisposable {
  return Symbol.asyncDispose in candidate || Symbol.dispose in candidate;
}
