import { NamedError, err, op, panic, settle } from '@better-effect/core';
import {
  isNonNegativeFinite,
  isNonNegativeSafeInteger,
  isNumber,
  isPositiveSafeInteger,
  isString,
  propertyOf,
} from '@better-effect/kernel/guards';
import type {
  AnyOp,
  Deps,
  ErrorOf,
  KeyValueStore,
  Op,
  OpContext,
  RunContext,
  ValueOf,
} from '@better-effect/core';

/**
 * How `limiter` counts calls: a token bucket, or the fixed window that code migrated from Effect uses.
 * @see https://better-effect.dev/api/schedule/LimiterAlgorithm
 */
export type LimiterAlgorithm = 'token-bucket' | 'fixed-window';

/**
 * The `algorithm` of `limiter` when none is given: a bucket that refills all the time.
 * @see https://better-effect.dev/api/schedule/DEFAULT_LIMITER_ALGORITHM
 */
export const DEFAULT_LIMITER_ALGORITHM = 'token-bucket';

/**
 * The `wait` of `limiter` when none is given: a call over the limit fails at once.
 * @see https://better-effect.dev/api/schedule/DEFAULT_LIMITER_WAIT
 */
export const DEFAULT_LIMITER_WAIT = false;

interface LimiterBase {
  readonly limit: number;
  readonly window: number;
  readonly algorithm?: LimiterAlgorithm;
  readonly wait?: boolean;
}

/**
 * The options of `limiter`: how many calls run in a window of milliseconds, and the store and key of a shared budget.
 * @see https://better-effect.dev/api/schedule/LimiterOptions
 */
export type LimiterOptions = LimiterBase &
  (
    | { readonly store?: undefined; readonly key?: undefined }
    | { readonly store: KeyValueStore<string>; readonly key: string }
  );

/**
 * The failure of a call over the limit: `retryAfter` is the time in milliseconds until the next call can run.
 * @see https://better-effect.dev/api/schedule/RateLimitExceeded
 */
export class RateLimitExceeded extends NamedError('RateLimitExceeded')<{
  readonly key?: string;
  readonly retryAfter: number;
  readonly limit: number;
  readonly remaining: number;
}> {}

const INVALID_LIMIT_MESSAGE = 'limiter needs a limit of 1 or more, as a safe whole number';
const INVALID_WINDOW_MESSAGE = 'limiter needs a window of more than 0 finite milliseconds';
const INVALID_ALGORITHM_MESSAGE =
  "limiter needs an algorithm of 'token-bucket' or 'fixed-window', got ";
const UNREADABLE_STATE_MESSAGE = 'limiter cannot read the state of its store';

type Decision =
  | { readonly kind: 'admitted'; readonly state: object }
  | { readonly kind: 'rejected'; readonly retryAfter: number };

type Rule = (state: unknown, now: number) => Decision;
type Rc = OpContext<never, object>;
type Decide = (rc: Rc) => Decision | Promise<Decision>;

interface Bucket {
  readonly tokens: number;
  readonly credit: number;
  readonly at: number;
}

interface Period {
  readonly count: number;
  readonly start: number;
}

function isFiniteNumber(value: unknown): value is number {
  return isNumber(value) && Number.isFinite(value);
}

function isBucket(value: unknown): value is Bucket {
  return (
    propertyOf(value, 'tokens', isNonNegativeSafeInteger) !== undefined &&
    propertyOf(value, 'credit', isNonNegativeFinite) !== undefined &&
    propertyOf(value, 'at', isFiniteNumber) !== undefined
  );
}

function isPeriod(value: unknown): value is Period {
  return (
    propertyOf(value, 'count', isNonNegativeSafeInteger) !== undefined &&
    propertyOf(value, 'start', isFiniteNumber) !== undefined
  );
}

function stateOf<S>(state: unknown, is: (value: unknown) => value is S, fresh: S): S {
  if (state === undefined) return fresh;
  return is(state) ? state : panic(new TypeError(UNREADABLE_STATE_MESSAGE));
}

function rejectedFor(ms: number): Decision {
  return { kind: 'rejected', retryAfter: Math.max(1, Math.ceil(ms)) };
}

function bucketRule(limit: number, window: number): Rule {
  return (state, now) => {
    const { tokens, credit, at } = stateOf(state, isBucket, { tokens: limit, credit: 0, at: now });
    const gained = credit + Math.max(0, now - at) * limit;
    const left = gained % window;
    const whole = Math.min(limit, tokens + Math.round((gained - left) / window));
    if (whole < 1) return rejectedFor(Math.max(0, at - now) + (window - left) / limit);
    const next = { tokens: whole - 1, credit: whole === limit ? 0 : left, at: Math.max(at, now) };
    return { kind: 'admitted', state: next };
  };
}

function periodRule(limit: number, window: number): Rule {
  return (state, now) => {
    const seen = stateOf(state, isPeriod, { count: 0, start: now });
    const { count, start } = now - seen.start >= window ? { count: 0, start: now } : seen;
    if (count >= limit) return rejectedFor(start + window - now);
    return { kind: 'admitted', state: { count: count + 1, start } };
  };
}

function inMemory(rule: Rule): (rc: Rc) => Decision {
  let state: object | undefined;
  return (rc) => {
    const decision = rule(state, rc.now());
    if (decision.kind === 'admitted') state = decision.state;
    return decision;
  };
}

function parsed(text: unknown): unknown {
  if (text === undefined) return undefined;
  return isString(text) ? JSON.parse(text) : panic(new TypeError(UNREADABLE_STATE_MESSAGE));
}

interface Shared {
  readonly store: KeyValueStore<string>;
  readonly key: string;
  readonly ttl: number;
}

function inStore(rule: Rule, { store, key, ttl }: Shared): Decide {
  const local = inMemory(rule);
  let last: Promise<unknown> = Promise.resolve();
  const ask = (now: number): Op<Decision> =>
    op('limiterStore')(async (): Promise<Decision> => {
      const decision = rule(parsed(await store.get(key)), now);
      if (decision.kind === 'admitted') {
        await store.set(key, JSON.stringify(decision.state), ttl);
      }
      return decision;
    });
  return async (rc) => {
    const before = last;
    const { promise, resolve } = Promise.withResolvers<undefined>();
    last = promise;
    try {
      await before;
      if (rc.signal.aborted) return panic(rc.signal.reason);
      const asked = await settle(ask(rc.now()))({});
      const answer = asked.kind === 'ok' ? asked.value : asked;
      return answer.kind === 'ok' ? answer.value : local(rc);
    } finally {
      resolve(undefined);
    }
  };
}

function describeAlgorithm(value: unknown): string {
  if (isString(value)) return `'${value}'`;
  return isNumber(value) || value === null ? String(value) : typeof value;
}

function ruleFor(limit: number, window: number, algorithm: unknown): Rule {
  if (!isPositiveSafeInteger(limit)) return panic(new RangeError(INVALID_LIMIT_MESSAGE));
  if (!isNonNegativeFinite(window) || window === 0) {
    return panic(new RangeError(INVALID_WINDOW_MESSAGE));
  }
  if (algorithm === undefined || algorithm === DEFAULT_LIMITER_ALGORITHM) {
    return bucketRule(limit, window);
  }
  if (algorithm === 'fixed-window') return periodRule(limit, window);
  return panic(new TypeError(`${INVALID_ALGORITHM_MESSAGE}${describeAlgorithm(algorithm)}`));
}

const readEnvironment = Object.freeze(
  op('environment')(async function environment(c) {
    return await Promise.resolve(c);
  }),
);

/**
 * Limits how often an op runs: a call over the limit fails with `RateLimitExceeded`, or waits when `wait` is true.
 * @see https://better-effect.dev/api/schedule/limiter
 */
export function limiter(
  options: LimiterOptions,
): <O extends AnyOp>(target: O) => Op<ValueOf<O>, ErrorOf<O> | RateLimitExceeded, Deps<O>> {
  const { limit, window, algorithm, wait, store, key } = options;
  const rule = ruleFor(limit, window, algorithm);
  const waits = wait ?? DEFAULT_LIMITER_WAIT;
  const decide: Decide =
    store === undefined ? inMemory(rule) : inStore(rule, { store, key, ttl: Math.ceil(window) });

  function limited<O extends AnyOp>(
    target: O,
  ): Op<ValueOf<O>, ErrorOf<O> | RateLimitExceeded, Deps<O>>;
  function limited<A, E, R>(target: Op<A, E, R>): Op<A, E | RateLimitExceeded, R> {
    return async (deps: R, ctx?: RunContext) => {
      const seen = await readEnvironment({}, ctx);
      if (seen.kind !== 'ok') return seen;
      const rc = seen.value;
      for (;;) {
        const decision = await decide(rc);
        if (rc.signal.aborted) return panic(rc.signal.reason);
        if (decision.kind === 'admitted') return await target(deps, ctx);
        const { retryAfter } = decision;
        if (!waits) {
          const refused = { retryAfter, limit, remaining: 0 };
          return err(new RateLimitExceeded(key === undefined ? refused : { key, ...refused }));
        }
        await rc.sleep(retryAfter, { signal: rc.signal });
      }
    };
  }

  return limited;
}
