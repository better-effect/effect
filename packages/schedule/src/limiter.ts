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

interface Admitted {
  readonly kind: 'admitted';
  readonly state: object;
  readonly windowStart?: number;
}

type Decision = Admitted | { readonly kind: 'rejected'; readonly retryAfter: number };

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

const LARGE_WINDOW = 2 ** 900;
const LARGE_WINDOW_SCALE = 2 ** -60;
const CLOCK_ERROR = 2 * Number.EPSILON;

function elapsedBetween(from: number, to: number): number {
  const elapsed = to - from;
  const whole = Math.round(elapsed);
  const error = CLOCK_ERROR * Math.max(Math.abs(from), Math.abs(to));
  return Math.abs(elapsed - whole) <= error ? whole : elapsed;
}

function rejectedFor(ms: number, now: number, admits: (then: number) => boolean): Decision {
  const wait = Math.min(Number.MAX_VALUE, Math.max(1, Math.ceil(ms)));
  const short = !admits(now + wait) && admits(now + wait + 1);
  return { kind: 'rejected', retryAfter: short ? wait + 1 : wait };
}

interface Refill {
  readonly whole: number;
  readonly left: number;
}

function bucketRule(limit: number, window: number): Rule {
  const scale = window > LARGE_WINDOW ? LARGE_WINDOW_SCALE : 1;
  const cost = window * scale;
  const refill = ({ tokens, credit, at }: Bucket, now: number): Refill => {
    const elapsed = Math.max(0, elapsedBetween(at, now));
    if (elapsed >= window) return { whole: limit, left: 0 };
    const gained = credit * scale + elapsed * scale * limit;
    const rest = gained % cost;
    const whole = Math.min(limit, tokens + Math.round((gained - rest) / cost));
    return { whole, left: whole === limit ? 0 : rest / scale };
  };
  return (state, now) => {
    const bucket = stateOf(state, isBucket, { tokens: limit, credit: 0, at: now });
    const { whole, left } = refill(bucket, now);
    if (whole < 1) {
      const behind = Math.max(0, elapsedBetween(now, bucket.at));
      const wait = behind + (window - left) / limit;
      return rejectedFor(wait, now, (then) => refill(bucket, then).whole >= 1);
    }
    const next = { tokens: whole - 1, credit: left, at: Math.max(bucket.at, now) };
    return { kind: 'admitted', state: next };
  };
}

function periodRule(limit: number, window: number): Rule {
  return (state, now) => {
    const seen = stateOf(state, isPeriod, { count: 0, start: now });
    const elapsed = elapsedBetween(seen.start, now);
    const { count, start } = elapsed >= window ? { count: 0, start: now } : seen;
    if (count >= limit) {
      return rejectedFor(window - elapsed, now, (then) => elapsedBetween(start, then) >= window);
    }
    return { kind: 'admitted', state: { count: count + 1, start }, windowStart: start };
  };
}

interface Overlap {
  readonly enter: () => void;
  readonly leave: () => void;
  readonly narrow: (own: Decision, now: number) => Decision;
  readonly charge: (own: Admitted, now: number) => void;
}

function overlapOf(rule: Rule, window: number): Overlap {
  let calls = 0;
  let spent: Admitted | undefined;
  const sharedAt = (own: Decision, now: number): Decision => {
    const start = own.kind === 'admitted' ? own.windowStart : undefined;
    const last = spent?.windowStart ?? Number.NEGATIVE_INFINITY;
    if (start !== undefined && elapsedBetween(last, start) >= window) return rule(undefined, start);
    return rule(spent?.state, now);
  };
  return {
    enter: () => {
      calls += 1;
    },
    leave: () => {
      calls -= 1;
      if (calls === 0) spent = undefined;
    },
    narrow: (own, now) => {
      const shared = sharedAt(own, now);
      if (shared.kind === 'admitted') return own;
      return own.kind === 'admitted' || own.retryAfter < shared.retryAfter ? shared : own;
    },
    charge: (own, now) => {
      const shared = sharedAt(own, now);
      if (shared.kind === 'admitted') spent = shared;
    },
  };
}

function inMemory(rule: Rule, overlap?: Overlap): (rc: Rc) => Decision {
  let state: object | undefined;
  return (rc) => {
    const now = rc.now();
    const own = rule(state, now);
    const decision = overlap?.narrow(own, now) ?? own;
    if (decision.kind === 'admitted') {
      state = decision.state;
      overlap?.charge(decision, now);
    }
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
  readonly window: number;
}

function stopWhenAborted({ signal }: Rc): void {
  if (signal.aborted) panic(signal.reason);
}

function inStore(rule: Rule, { store, key, window }: Shared): Decide {
  const overlap = overlapOf(rule, window);
  const local = inMemory(rule, overlap);
  const ttl = Math.ceil(window);
  let last: Promise<unknown> = Promise.resolve();
  const ask = (rc: Rc): Op<Decision> =>
    op('limiterStore')(async (): Promise<Decision> => {
      const state = parsed(await store.get(key));
      stopWhenAborted(rc);
      const now = rc.now();
      const decision = overlap.narrow(rule(state, now), now);
      if (decision.kind === 'admitted') {
        await store.set(key, JSON.stringify(decision.state), ttl);
        overlap.charge(decision, now);
      }
      return decision;
    });
  return async (rc) => {
    const before = last;
    const { promise, resolve } = Promise.withResolvers<undefined>();
    last = promise;
    overlap.enter();
    try {
      await before;
      stopWhenAborted(rc);
      const asked = await settle(ask(rc))({});
      stopWhenAborted(rc);
      const answer = asked.kind === 'ok' ? asked.value : asked;
      return answer.kind === 'ok' ? answer.value : local(rc);
    } finally {
      overlap.leave();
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
  op('environment')(async function environment(context) {
    return await Promise.resolve(context);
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
    store === undefined ? inMemory(rule) : inStore(rule, { store, key, window });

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
