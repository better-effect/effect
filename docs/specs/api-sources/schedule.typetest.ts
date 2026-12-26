// Type-level fixtures for @better-effect/schedule (API spec, phase 2 step 2).
// Checked with: tsc --noEmit --strict --erasableSyntaxOnly --target es2024 --lib es2024,esnext.disposable,dom
// Every `@ts-expect-error` is a compile-time guarantee: if the line stops being an error, tsc fails.
// Erasable syntax only (C-09). Nothing here runs.

import { NamedError, op, timeout, idempotent, recover } from "./core.js";
import type { Op, TimeoutLimitError } from "./core.js";
import { retry, repeat, fallback, exponential, jitter, maxElapsed, StepUnavailable, breaker, limiter, BREAKER_DEFAULTS, CircuitOpen, RateLimitExceeded } from "./schedule.js";
import type { Policy, AttemptEvent } from "./schedule.js";

type Equal<X, Y> = (<T>() => T extends X ? 1 : 2) extends <T>() => T extends Y ? 1 : 2 ? true : false;
declare function expectType<Expected>(): <Actual>(value: Actual & (Equal<Actual, Expected> extends true ? unknown : never)) => void;

class Transient extends NamedError("Transient")<{ retryAfter: number | undefined }> {}
class NotFound extends NamedError("NotFound")<{ id: string }> {}
class ModelDown extends NamedError("ModelDown") {}

type Model = { complete(prompt: string, o: { signal: AbortSignal }): Promise<string> };
type Log = { warn(x: unknown): void };

declare const charge: Op<{ id: string }, Transient | NotFound, { stripe: unknown }>;
declare const poll: Op<{ status: "pending" | "done" }, Transient, {}>;
declare const ask: Op<string, ModelDown, { model: Model; log: Log }>;
declare const primary: Model;
declare const backup: Model;

// ── retry keeps A, E, R ──────────────────────────────────────────────────────
expectType<Op<{ id: string }, Transient | NotFound, { stripe: unknown }>>()(retry(charge));
expectType<Op<{ id: string }, Transient | NotFound, { stripe: unknown }>>()(
  retry(charge, { times: 3, policy: jitter(exponential({ base: 100 })), retryOnError: "Transient" }),
);

// retryOnError: tags are checked against E
retry(charge, { retryOnError: ["Transient", "NotFound"] });
// @ts-expect-error "TimeoutLimitError" is not a tag of E
retry(charge, { retryOnError: "TimeoutLimitError" });
// predicate form receives E
retry(charge, { retryOnError: (e) => e.name === "Transient" });

// generic policy: info.error is E, info.value is A (⚑ D-52 / Q-P03-06)
retry(charge, {
  policy: ({ attempt, error }) => (error?.name === "Transient" ? (error.retryAfter ?? 100 * 2 ** (attempt - 1)) : undefined),
});
// @ts-expect-error E has no `status` member, so the generic policy catches the typo
retry(charge, { policy: ({ error }) => error?.status });

// delay and policy are exclusive
// @ts-expect-error both spacing options at once
retry(charge, { delay: 100, policy: () => 100 });

// retryIf sees the value (R3 B-01)
retry(poll, { retryIf: (v) => v.status === "pending" });

// onAttempt events are typed and discriminated by kind
retry(charge, {
  onAttempt: (e) => {
    if (e.kind === "failure") expectType<Transient | NotFound>()(e.error);
    if (e.kind === "ok") expectType<{ id: string }>()(e.value);
  },
});

// ── repeat ───────────────────────────────────────────────────────────────────
expectType<Op<{ status: "pending" | "done" }, Transient, {}>>()(
  repeat(poll, { delay: 1_000, until: (v) => v.status === "done" }),
);
// @ts-expect-error repeat policies never see a failure (E is never)
repeat(poll, { policy: ({ error }) => error!.name.length });

// ── policies are plain functions ─────────────────────────────────────────────
const custom: Policy<Transient> = ({ attempt, error }) => (attempt <= 5 ? (error?.retryAfter ?? attempt * 200) : undefined);
// @ts-expect-error a policy written for Transient only cannot judge NotFound (options do not widen E)
retry(charge, { policy: maxElapsed(custom, 30_000) });
const both: Policy<Transient | NotFound> = ({ error }) => (error?.name === "Transient" ? 500 : undefined);
retry(charge, { policy: maxElapsed(both, 30_000) });
const p: Policy = maxElapsed(jitter(exponential({ base: 250, maxDelay: 10_000 })), 60_000);
void p;

// ── fallback (N-C09-01) ──────────────────────────────────────────────────────
// every step provides `model`, so the result no longer requires it
expectType<Op<string, ModelDown, { log: Log }>>()(
  fallback(ask, [{ deps: { model: primary }, times: 2 }, { deps: { model: backup } }]),
);
// one step without deps: `model` stays required
expectType<Op<string, ModelDown, { log: Log; model: Model }>>()(
  fallback(ask, [{ deps: { model: primary } }, { times: 1 }]),
);
// a deps factory adds StepUnavailable to E
expectType<Op<string, ModelDown | StepUnavailable, { log: Log }>>()(
  fallback(ask, [{ deps: { model: primary } }, { deps: async () => ({ model: backup }) }]),
);
// @ts-expect-error a step's deps must be part of the op's deps
fallback(ask, [{ deps: { db: 1 } }]);
// @ts-expect-error at least one step
fallback(ask, []);

const events: AttemptEvent<string, ModelDown>[] = [];
fallback(ask, [{ deps: { model: primary } }], { onAttempt: (e) => void events.push(e as AttemptEvent<string, ModelDown>) });

// retry composes inside op bodies like any op
export const handler = op<{ errors: Transient | NotFound; deps: { stripe: unknown } }>("handler")(async ({ use }) => {
  const c = await use(retry(charge, { times: 2 }));
  return c.id;
});

// ── inline generic op (consistency pass, 29 Nov; was Q-API-sql-14 / Q-API-ai-12) ─
// The op parameter is the op itself (`O`), so an op built inline by a generic factory infers;
// the earlier `<A, E, R>` + `NoInfer` form fixed A, E, R to `unknown` here on tsc 5.9.3 and 7.0.2.
declare function chargeFor<T>(input: T): Op<T, Transient | NotFound, { stripe: unknown }>;
declare function inTransaction<A, E, R>(body: Op<A, E, R>): Op<A, E | Transient, R & { db: unknown }>;
const isTransient = (e: Transient | NotFound): boolean => e.name === "Transient";
expectType<Op<number, Transient | NotFound, { stripe: unknown }>>()(retry(chargeFor(1), { retryOnError: "Transient" }));
expectType<Op<number, Transient | NotFound, { stripe: unknown }>>()(retry(chargeFor(1), { times: 2, retryOnError: ["Transient"] }));
expectType<Op<{ id: string }, Transient | NotFound, { stripe: unknown } & { db: unknown }>>()(
  retry(inTransaction(charge), { times: 5, retryOnError: isTransient }),
);
retry(chargeFor("x"), { policy: ({ error }) => (error?.name === "Transient" ? error.retryAfter : undefined) });
// @ts-expect-error unknown failure name, still caught inline
retry(chargeFor(1), { retryOnError: "Nope" });

// ── idempotency is a type (DL-48; G6 QS-45) ──────────────────────────────────
// A timed-out call may still be running: retrying it compiles only for an op marked idempotent.
// @ts-expect-error charge is not marked idempotent and can fail with TimeoutLimitError
retry(timeout(charge, 2_000), { times: 2 });
// @ts-expect-error the same guard on fallback
fallback(timeout(charge, 2_000), [{ times: 1 }]);
// @ts-expect-error the guard holds with no options as well
retry(timeout(chargeFor(1), 2_000));
// marked: compiles, and the result types are unchanged
expectType<Op<{ id: string }, Transient | NotFound | TimeoutLimitError, { stripe: unknown }>>()(retry(timeout(idempotent(charge), 2_000), { times: 2 }));
retry(idempotent(timeout(charge, 2_000)), { times: 2, retryOnError: "TimeoutLimitError" });
fallback(timeout(idempotent(charge), 2_000), [{ times: 1 }]);
// TimeoutLimitError handled before the retry: nothing timed out can be repeated, so no marker is needed
retry(recover(timeout(charge, 2_000), { TimeoutLimitError: () => ({ id: "none" }) }), { times: 2 });
// the timeout outside the retry: each try is not a timed-out call
timeout(retry(charge, { times: 2 }), 5_000);
// an op without TimeoutLimitError in its failures needs no marker
retry(charge, { times: 2 });
// @ts-expect-error retryIf sees the inferred value type
retry(chargeFor(1), { retryIf: (v: string) => v === "" });
fallback(chargeFor(1), [{ times: 1, retryOnError: "Transient" }, { deps: { stripe: 2 } }]);
repeat(chargeFor(1), { until: (v) => v > 2, times: 3 });

// ── H11. Breaker and limiter (DL-101, DL-89, DL-86) ────────────────────────────
{
  const guarded = breaker({ failureThreshold: BREAKER_DEFAULTS.failureThreshold, open: 30_000, key: "stripe" })(charge);
  expectType<Op<{ id: string }, Transient | NotFound | CircuitOpen, { stripe: unknown }>>()(guarded);
  const limited = limiter({ limit: 10, window: 1_000 })(charge);
  expectType<Op<{ id: string }, Transient | NotFound | RateLimitExceeded, { stripe: unknown }>>()(limited);
  expectType<5>()(BREAKER_DEFAULTS.failureThreshold);
  // @ts-expect-error a limiter needs a limit and a window (DL-101)
  limiter({ limit: 10 });
  const store = new Map<string, string>();
  const shared = limiter({ limit: 10, window: 1_000, store, key: "stripe" })(charge);
  expectType<Op<{ id: string }, Transient | NotFound | RateLimitExceeded, { stripe: unknown }>>()(shared);
  // @ts-expect-error a store needs a key (DL-171)
  limiter({ limit: 10, window: 1_000, store });
  // @ts-expect-error a key needs a store (DL-171)
  limiter({ limit: 10, window: 1_000, key: "stripe" });
}
