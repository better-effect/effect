import { NamedError, err, op, panic } from '@better-effect/core';
import { isNonNegativeFinite, isPositiveSafeInteger } from '@better-effect/kernel/guards';
import type {
  AnyOp,
  Deps,
  ErrorOf,
  KeyValueStore,
  Op,
  Result,
  RunContext,
  ValueOf,
} from '@better-effect/core';
import { memoryGate, storeGate } from './breaker-gate.ts';
import type { Gate } from './breaker-gate.ts';
import type { BreakerRecord, Ending, Limits } from './breaker-record.ts';

const INVALID_THRESHOLD_MESSAGE =
  'breaker needs a failureThreshold of 1 or more, as a whole number';
const INVALID_TRIALS_MESSAGE = 'breaker needs halfOpenTrials of 1 or more, as a whole number';
const INVALID_OPEN_MESSAGE = 'breaker needs an open time of 0 or more milliseconds';
const INVALID_PAIR_MESSAGE = 'breaker needs a store and a key together, or neither';

/**
 * The options of `breaker`: when it opens, how long it stays open, how many trials close it and where its state lives.
 * @see https://better-effect.dev/api/schedule/BreakerOptions
 */
export type BreakerOptions = {
  readonly failureThreshold?: number;
  readonly open?: number;
  readonly halfOpenTrials?: number;
} & (
  | { readonly store?: undefined; readonly key?: undefined }
  | { readonly store: KeyValueStore<BreakerRecord>; readonly key: string }
);

/**
 * The options that `breaker` uses when you leave them out: 5 failures, 30 seconds open and 1 trial.
 * @see https://better-effect.dev/api/schedule/BREAKER_DEFAULTS
 */
export const BREAKER_DEFAULTS = Object.freeze({
  failureThreshold: 5,
  open: 30_000,
  halfOpenTrials: 1,
} as const);

/**
 * The failure of a call that an open `breaker` rejects: `retryAfter` is the time to wait in milliseconds.
 * @see https://better-effect.dev/api/schedule/CircuitOpen
 */
export class CircuitOpen extends NamedError('CircuitOpen')<{
  readonly retryAfter: number;
  readonly key?: string;
  readonly message?: string;
}> {}

const readEnvironment = Object.freeze(
  op('environment')(async function environment(c) {
    return await Promise.resolve(c);
  }),
);

function limitsOf(failureThreshold: number, open: number, halfOpenTrials: number): Limits {
  if (!isPositiveSafeInteger(failureThreshold)) {
    return panic(new RangeError(INVALID_THRESHOLD_MESSAGE));
  }
  if (!isPositiveSafeInteger(halfOpenTrials)) {
    return panic(new RangeError(INVALID_TRIALS_MESSAGE));
  }
  if (!isNonNegativeFinite(open)) return panic(new RangeError(INVALID_OPEN_MESSAGE));
  const trialLimit = Math.max(open, BREAKER_DEFAULTS.open);
  return { failureThreshold, open, halfOpenTrials, trialLimit };
}

function gateOf(
  store: KeyValueStore<BreakerRecord> | undefined,
  key: string | undefined,
  limits: Limits,
): Gate {
  if (store !== undefined && key !== undefined) return storeGate({ store, key }, limits);
  if (store !== undefined || key !== undefined) {
    return panic(new RangeError(INVALID_PAIR_MESSAGE));
  }
  return memoryGate(limits);
}

function rejection(retryAfter: number, key: string | undefined): CircuitOpen {
  const message = `circuit is open, retry in ${String(retryAfter)} ms`;
  return new CircuitOpen(
    key === undefined ? { retryAfter, message } : { retryAfter, key, message },
  );
}

function endingOf(kind: Result<unknown, unknown>['kind']): Ending {
  if (kind === 'ok') return 'success';
  return kind === 'aborted' ? 'abort' : 'failure';
}

/**
 * Stops calls to an op that keeps failing, and lets a trial call find out when it works again.
 * @see https://better-effect.dev/api/schedule/breaker
 */
export function breaker(
  options?: BreakerOptions,
): <O extends AnyOp>(target: O) => Op<ValueOf<O>, ErrorOf<O> | CircuitOpen, Deps<O>>;
export function breaker(
  options: BreakerOptions = {},
): <A, E, R>(target: Op<A, E, R>) => Op<A, E | CircuitOpen, R> {
  const {
    failureThreshold = BREAKER_DEFAULTS.failureThreshold,
    open = BREAKER_DEFAULTS.open,
    halfOpenTrials = BREAKER_DEFAULTS.halfOpenTrials,
    store,
    key,
  } = options;
  const gate = gateOf(store, key, limitsOf(failureThreshold, open, halfOpenTrials));
  return <A, E, R>(target: Op<A, E, R>): Op<A, E | CircuitOpen, R> =>
    async (deps: R, ctx?: RunContext) => {
      const seen = await readEnvironment({}, ctx);
      if (seen.kind !== 'ok') return seen;
      const rc = seen.value;
      rc.signal.throwIfAborted();
      const entry = await gate.admit({ ctx, now: () => rc.now() });
      if (rc.signal.aborted) await entry.record?.('abort');
      rc.signal.throwIfAborted();
      if (entry.record === undefined) return err(rejection(entry.retryAfter, key));
      let ending: Ending | undefined;
      try {
        const result = await target(deps, ctx);
        ending = endingOf(result.kind);
        return result;
      } finally {
        await entry.record(ending ?? (rc.signal.aborted ? 'abort' : 'failure'));
      }
    };
}
