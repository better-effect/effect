// Type-level fixtures for @better-effect/opentelemetry and @better-effect/test (API spec, phase 2 step 2).
// Checked with: tsc --noEmit --strict --erasableSyntaxOnly --target es2024 --lib es2024,esnext.disposable,dom
// Every `@ts-expect-error` is a compile-time guarantee: if the line stops being an error, tsc fails.
// Erasable syntax only (C-09). Nothing here runs.

import { NamedError, op, run, settle, all, scope } from "./core.js";
import type { Op, Result, Clock, RunOptions } from "./core.js";
import { withSpan } from "./otel.js";
import type { TracedOptions } from "./otel.js";
import { fakeClock, seeded, fakeDeps, Unimplemented, assertOk, assertFailure } from "./test.js";
import type { FakeClock } from "./test.js";
import { SpanKind, context, trace, propagation, ROOT_CONTEXT, TraceFlags } from "@opentelemetry/api";
import type { SpanContext, Context } from "@opentelemetry/api";

// ── helpers ──────────────────────────────────────────────────────────────────
type Equal<X, Y> = (<T>() => T extends X ? 1 : 2) extends <T>() => T extends Y ? 1 : 2 ? true : false;
declare function expectType<Expected>(): <Actual>(value: Actual & (Equal<Actual, Expected> extends true ? unknown : never)) => void;

// ── fixtures ─────────────────────────────────────────────────────────────────
type User = { id: string };
type Db = { query(sql: string, args: unknown[], o: { signal: AbortSignal }): Promise<User[]> };
type Log = { info(message: string, ...rest: unknown[]): void; warn(message: string, ...rest: unknown[]): void };

class NotFound extends NamedError("NotFound")<{ id: string }> {}
class DbError extends NamedError("DbError")<{ cause: unknown }> {}

declare const loadUser: (id: string) => Op<User, NotFound | DbError, { db: Db }>;
declare const remote: SpanContext;

// ═════════════════════════════════════════════════════════════════════════════
// @better-effect/opentelemetry
// ═════════════════════════════════════════════════════════════════════════════

// 1. withSpan keeps the op type exactly (value, failures, deps).
expectType<Op<User, NotFound | DbError, { db: Db }>>()(withSpan("users.get", loadUser("1")));

// 2. Options: kind, attributes (coerced: bigint, Date, objects allowed), links (Link or bare SpanContext).
withSpan("users.get", loadUser("1"), {
  kind: SpanKind.CLIENT,
  attributes: { "user.id": "1", "batch.size": 3, big: 10n, at: new Date(0), tags: ["a", "b"], meta: { x: 1 } },
  links: [remote, { context: remote, attributes: { reason: "fan-in" } }],
  tracer: trace.getTracer("billing", "1.4.0"),
});

// 3. `expected` takes only tags of the op's own failure union.
withSpan("users.get", loadUser("1"), { expected: ["NotFound"] });
// @ts-expect-error: "TimeoutLimitError" is not a failure of this op
withSpan("users.get", loadUser("1"), { expected: ["TimeoutLimitError"] });
const noFailures = op("noFailures")(async () => 1);
// @ts-expect-error: an op without failures has no tag to expect
withSpan("n", noFailures, { expected: ["NotFound"] });

// 4. Parent: a SpanContext or an OpenTelemetry Context; `root: true` excludes `parent`.
withSpan("webhook", loadUser("1"), { parent: remote, kind: SpanKind.SERVER });
withSpan("webhook", loadUser("1"), { parent: propagation.extract(ROOT_CONTEXT, { traceparent: "00-…" }) });
withSpan("batch", loadUser("1"), { root: true });
// @ts-expect-error: a root span cannot have a parent
withSpan("batch", loadUser("1"), { root: true, parent: remote });
// @ts-expect-error: parent must be a SpanContext or a Context
withSpan("batch", loadUser("1"), { parent: "00-abc" });

// 5. Nesting in a body: `use(withSpan(…))` keeps the E and R subset checks.
const page = (id: string) =>
  withSpan(
    "page",
    op<{ errors: NotFound | DbError; deps: { db: Db } }>("page")(async ({ use }) => {
      trace.getActiveSpan()?.setAttribute("page.id", id);
      return use(withSpan("load", loadUser(id), { expected: ["NotFound"] }));
    }),
  );
expectType<Op<User, NotFound | DbError, { db: Db }>>()(page("1"));
op<{ errors: NotFound; deps: { db: Db } }>("page")(async ({ use }) => {
  // @ts-expect-error: DbError is not declared by this body
  return use(withSpan("load", loadUser("1")));
});

// 6. The span field merged into core's RunOptions is optional and typed as an OpenTelemetry Context.
const rc: RunOptions = { otelContext: context.active() };
expectType<Context | undefined>()(rc.otelContext);
// @ts-expect-error: not a Context
const badRc: RunOptions = { otelContext: "span" };

// 7. withSpan composes with core combinators without changing their types.
expectType<Op<[User, User], NotFound | DbError, { db: Db }>>()(
  all([withSpan("a", loadUser("a")), withSpan("b", loadUser("b"))]),
);
expectType<Op<number, never, {}>>()(withSpan("s", scope(async () => 1, { onExit: "abort" })));

// 8. TracedOptions is generic in the failure union.
const opts: TracedOptions<NotFound | DbError> = { expected: ["DbError", "NotFound"] };
void opts;
void TraceFlags;

// ═════════════════════════════════════════════════════════════════════════════
// @better-effect/test
// ═════════════════════════════════════════════════════════════════════════════

// 9. fakeClock is a core Clock and goes in the `clock` run option.
const clock = fakeClock();
const asClock: Clock = clock;
void asClock;
fakeClock({ now: new Date("2026-01-01T00:00:00Z") });
fakeClock({ now: 1_700_000_000_000 });
expectType<Promise<void>>()(clock.advance(1000));
expectType<Promise<void>>()(clock.setTime(new Date(0)));
expectType<number[]>()(clock.pending());
// @ts-expect-error: pending is a function; call it
clock.pending.map(String);
// @ts-expect-error: pending is read-only
clock.pending = () => [];
// @ts-expect-error: durations are milliseconds (⚑ D-21), not strings
clock.advance("1 second");
const { advance } = clock; // members do not use `this`
void advance;
const fc: FakeClock = { ...clock };
void fc;
run(loadUser("1"), { db: {} as Db }, { clock });

// 10. seeded fits the `random` run option.
expectType<() => number>()(seeded("checkout"));
run(loadUser("1"), { db: {} as Db }, { clock, random: seeded(42) });
// @ts-expect-error: a seed is a string or a number
seeded({ seed: 1 });

// 11. fakeDeps: partial ports, typed members, unknown keys rejected.
type Deps = { db: Db; log: Log; now: () => number; region: string };
const deps = fakeDeps<Deps>({ db: { query: async () => [] } });
expectType<Deps>()(deps);
fakeDeps<Deps>({ log: { warn: () => {} }, region: "eu" });
fakeDeps<Deps>({ now: () => 0 });
fakeDeps<Deps>();
// @ts-expect-error: member has the wrong type
fakeDeps<Deps>({ db: { query: async () => 1 } });
// @ts-expect-error: unknown dep key
fakeDeps<Deps>({ cache: {} });
// @ts-expect-error: a primitive dep is given whole, with its own type
fakeDeps<Deps>({ region: 1 });
// type from the call site
run(loadUser("1"), fakeDeps({ db: { query: async () => [] } }));
const u = new Unimplemented("svc.two");
expectType<string>()(u.path);
expectType<"Unimplemented">()(u.name);

// 12. assertOk / assertFailure narrow.
declare const r: Result<User, NotFound | DbError>;
expectType<User>()(assertOk(r));
expectType<NotFound | DbError>()(assertFailure(r));
expectType<NotFound>()(assertFailure(r, "NotFound"));
expectType<string>()(assertFailure(r, "NotFound").id);
// @ts-expect-error: "TimeoutLimitError" is not a failure tag of this result
assertFailure(r, "TimeoutLimitError");
declare const pending: Promise<Result<User, NotFound>>;
// @ts-expect-error: forgot `await`
assertOk(pending);

// 13. settle outcomes are checked with ordinary matching (no expectDefect / expectAborted, ⚑ Q-B-misc02-13).
async function outcomeCheck() {
  const out = assertOk(await run(settle(loadUser("1")), { db: {} as Db }, { clock }));
  if (out.kind === "defect") return out.defect;
  return undefined;
}
void outcomeCheck;

// ── inline generic op (consistency pass, 29 Nov) ─────────────────────────────
declare function lookupFor<T>(input: T): Op<T, NotFoundInline, { db: unknown }>;
class NotFoundInline extends NamedError("NotFoundInline") {}
const inlineTraced: Op<number, NotFoundInline, { db: unknown }> = withSpan("lookup", lookupFor(1), { expected: ["NotFoundInline"] });
void inlineTraced;
// @ts-expect-error an expected tag the op cannot produce
withSpan("lookup", lookupFor(1), { expected: ["Nope"] });
