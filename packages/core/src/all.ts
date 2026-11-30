// all / allSettled: run several ops together, results in the input's shape and order.
import { combineEndings } from './internal/combine.ts';
import type { ObservedEnding } from './internal/combine.ts';
import { linkAbort } from './internal/context.ts';
import { reportEnding } from './internal/ending.ts';
import { invoke } from './internal/invoke.ts';
import { err, ok } from './result.ts';
import type { OpResult, Result } from './result.ts';
import type {
  AllOptions,
  DepsOfAll,
  ErrorOf,
  MemberOf,
  Op,
  OpCollection,
  ResultsOf,
  RunContext,
  ValuesOf,
} from './types.ts';

export const UNBOUNDED_CONCURRENCY = 'unbounded';
export const INVALID_CONCURRENCY_MESSAGE =
  "concurrency must be 'unbounded' or a positive safe integer";

// Read through a function so the state is re-read after the awaits (it may have changed meanwhile).
function isAborted(signal: AbortSignal | undefined): boolean {
  return signal?.aborted === true;
}

type AnyRun = Op<unknown, unknown, unknown>;

interface Entry {
  readonly index: number;
  readonly key: PropertyKey | undefined;
  readonly op: AnyRun;
}

interface Source {
  // Pulls the next entry, or undefined when the input is exhausted. A throwing producer throws here.
  next(): Entry | undefined;
  readonly keys: PropertyKey[] | undefined;
}

function limitOf(options: AllOptions | undefined): number {
  const wanted: unknown = options?.concurrency;
  if (wanted === undefined || wanted === UNBOUNDED_CONCURRENCY) {
    return Number.POSITIVE_INFINITY;
  }
  if (typeof wanted === 'number' && Number.isSafeInteger(wanted) && wanted > 0) {
    return wanted;
  }
  throw new RangeError(INVALID_CONCURRENCY_MESSAGE);
}

function listSource(ops: readonly AnyRun[], keys: PropertyKey[] | undefined): Source {
  let position = 0;
  return {
    keys,
    next() {
      const index = position;
      const op = ops[index];
      if (op === undefined) {
        return undefined;
      }
      position += 1;
      return { index, key: keys?.[index], op };
    },
  };
}

function sourceOf(input: unknown): Source {
  if (Array.isArray(input)) {
    return listSource(input as AnyRun[], undefined);
  }
  const iterable = input as { readonly [Symbol.iterator]?: () => Iterator<AnyRun> };
  if (typeof iterable[Symbol.iterator] === 'function') {
    const iterator = (input as Iterable<AnyRun>)[Symbol.iterator]();
    let index = 0;
    return {
      keys: undefined,
      next() {
        const step = iterator.next();
        if (step.done === true) {
          return undefined;
        }
        const entry: Entry = { index, key: undefined, op: step.value };
        index += 1;
        return entry;
      },
    };
  }
  const record = input as Record<PropertyKey, AnyRun>;
  const keys = Reflect.ownKeys(record).filter((key) =>
    Object.prototype.propertyIsEnumerable.call(record, key),
  );
  return listSource(
    keys.map((key) => record[key] as AnyRun),
    keys,
  );
}

function shapeOf(
  slots: readonly (OpResult<unknown, unknown> | undefined)[],
  keys: PropertyKey[] | undefined,
  settled: boolean,
): unknown {
  const values = slots.map((slot) => {
    if (settled) {
      return slot;
    }
    return slot !== undefined && slot.kind === 'ok' ? slot.value : undefined;
  });
  if (keys === undefined) {
    return values;
  }
  const shaped: Record<PropertyKey, unknown> = {};
  keys.forEach((key, i) => {
    shaped[key] = values[i];
  });
  return shaped;
}

async function runCollection(
  mode: 'all' | 'settled',
  input: unknown,
  options: AllOptions | undefined,
  deps: unknown,
  ctx: RunContext | undefined,
): Promise<OpResult<unknown, unknown>> {
  const limit = limitOf(options);
  const source = sourceOf(input);
  const settled = mode === 'settled';
  const caller = ctx?.signal;
  if (source.keys !== undefined && source.keys.length === 0) {
    return ok(shapeOf([], source.keys, settled));
  }
  if (caller?.aborted === true) {
    throw caller.reason;
  }
  const controller = new AbortController();
  const unlink = caller === undefined ? () => undefined : linkAbort(caller, controller);
  const childCtx: RunContext = { ...ctx, signal: controller.signal };

  const slots: (OpResult<unknown, unknown> | undefined)[] = [];
  const observed: ObservedEnding[] = [];
  const producerErrors: unknown[] = [];
  let running = 0;
  let started = 0;
  let finished = 0;
  let exhausted = false;
  let stopping = false;
  let ownReason: { readonly value: unknown } | undefined;
  let release: () => void = () => undefined;
  const done = new Promise<void>((resolve) => {
    release = resolve;
  });

  // Everything was pulled and finished without any ending (a function: the state changes in callbacks).
  const isComplete = (): boolean => exhausted && finished === started && observed.length === 0;
  const halted = (): boolean => stopping || controller.signal.aborted;
  const check = (): void => {
    if (running === 0 && (halted() || exhausted)) {
      release();
    }
  };
  // The run's own fail-fast: siblings see the triggering value as their abort reason.
  const stop = (value: unknown): void => {
    if (!stopping) {
      stopping = true;
      if (!controller.signal.aborted) {
        ownReason = { value };
        controller.abort(value);
      }
    }
  };
  const record = (kind: ObservedEnding['kind'], value: unknown): void => {
    observed.push({ kind, value });
  };

  const onValue = (entry: Entry, result: OpResult<unknown, unknown>): void => {
    slots[entry.index] = result;
    if (result.kind !== 'ok' && !settled) {
      record('failure', result.error);
      stop(result.error);
    }
  };
  const onThrown = (thrown: unknown): void => {
    if (ownReason !== undefined && Object.is(ownReason.value, thrown)) {
      return;
    }
    if (controller.signal.aborted && Object.is(controller.signal.reason, thrown)) {
      record('aborted', thrown);
      stop(thrown);
      return;
    }
    record('defect', thrown);
    stop(thrown);
  };

  const launch = (): void => {
    while (!halted() && running < limit) {
      let entry: Entry | undefined;
      try {
        entry = source.next();
      } catch (thrown) {
        producerErrors.push(thrown);
        stop(thrown);
        return;
      }
      if (entry === undefined) {
        exhausted = true;
        return;
      }
      const current = entry;
      running += 1;
      started += 1;
      void invoke(current.op, deps, childCtx).then(
        (result) => {
          running -= 1;
          finished += 1;
          onValue(current, result);
          launch();
          check();
        },
        (thrown: unknown) => {
          running -= 1;
          onThrown(thrown);
          launch();
          check();
        },
      );
    }
  };

  try {
    launch();
    check();
    await done;
  } finally {
    unlink();
  }

  const callerReason: unknown = caller?.reason;
  const callerAborted = isAborted(caller);
  const hasDefect = observed.some((ending) => ending.kind === 'defect');
  for (const producerError of producerErrors) {
    // A failing producer is the defect unless an aborted op's cleanup threw: then that defect wins.
    observed.push({ kind: hasDefect ? 'failure' : 'defect', value: producerError });
  }
  const complete = isComplete();
  const firstAborted = observed.find((ending) => ending.kind === 'aborted');
  const endings: ObservedEnding[] = observed.filter(
    (ending) => ending.kind !== 'aborted' || ending === firstAborted,
  );
  if (callerAborted && firstAborted === undefined && !complete) {
    endings.push({ kind: 'aborted', value: callerReason });
  }
  if (endings.length === 0) {
    return ok(shapeOf(slots, source.keys, settled));
  }
  const combined = combineEndings(endings);
  if (combined.errors.length > 0) {
    reportEnding(ctx, combined);
  }
  if (combined.kind === 'failure') {
    return err(combined.value);
  }
  throw combined.value;
}

export function all<const T extends OpCollection>(
  ops: T,
  options?: AllOptions,
): NoInfer<Op<ValuesOf<T>, ErrorOf<MemberOf<T>>, DepsOfAll<T>>>;
export function all<A, E, R>(
  ops: Iterable<Op<A, E, R>>,
  options?: AllOptions,
): NoInfer<Op<A[], E, R>>;
export function all(ops: unknown, options?: AllOptions): Op<unknown, unknown, never> {
  return (deps: unknown, ctx?: RunContext) => runCollection('all', ops, options, deps, ctx);
}

export function allSettled<const T extends OpCollection>(
  ops: T,
  options?: AllOptions,
): NoInfer<Op<ResultsOf<T>, never, DepsOfAll<T>>>;
export function allSettled<A, E, R>(
  ops: Iterable<Op<A, E, R>>,
  options?: AllOptions,
): NoInfer<Op<Result<A, E>[], never, R>>;
export function allSettled(ops: unknown, options?: AllOptions): Op<unknown, never, never> {
  return (deps: unknown, ctx?: RunContext) =>
    runCollection('settled', ops, options, deps, ctx) as Promise<OpResult<unknown, never>>;
}
