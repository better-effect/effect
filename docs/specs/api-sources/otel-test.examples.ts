// Examples of the @better-effect/opentelemetry and @better-effect/test API specs (§6 of otel.md and test.md).
// Type-checked with the same tsc command as otel.d.ts and test.d.ts.
// In the spec the imports read "@better-effect/core", "@better-effect/opentelemetry", "@better-effect/test",
// "@better-effect/schema" and "valibot". Erasable syntax only. Nothing here runs.
import { NamedError, op, run, settle, timeout } from "./core.js";
import type { Op, Result } from "./core.js";
import { withSpan } from "./otel.js";
import { runMain } from "./recipe-node.js";
import { fakeClock, seeded, fakeDeps, Unimplemented, assertOk, assertFailure } from "./test.js";
import { decode } from "./schema.js";
import * as z from 'zod/mini';
import { SpanKind, ROOT_CONTEXT, propagation, trace, metrics } from "@opentelemetry/api";
import type { Histogram } from "@opentelemetry/api";

// ── shared fixtures ─────────────────────────────────────────────────────────
type User = { id: string; email: string };
type Db = { findUser(id: string, signal: AbortSignal): Promise<User | undefined> };
type Mail = { send(to: string, body: string, signal: AbortSignal): Promise<void> };
class NotFound extends NamedError("NotFound")<{ id: string }> {}
class DbError extends NamedError("DbError")<{ cause: unknown }> {}
class MailError extends NamedError("MailError")<{ cause: unknown }> {}

const loadUser = (id: string) =>
  op<{ errors: NotFound | DbError; deps: { db: Db } }>("loadUser")(async ({ deps, signal, fail }) => {
    const user = await deps.db.findUser(id, signal).catch((cause) => fail(new DbError({ cause })));
    return user ?? fail(new NotFound({ id }));
  });

// #region otel1
// O1. One span per op; NotFound is an answer, not an error; a client span for the outgoing call.
const sendWelcome = (id: string) =>
  withSpan(
    "welcome.send",
    op<{ errors: NotFound | DbError | MailError; deps: { db: Db; mail: Mail } }>("sendWelcome")(async ({ use, deps, signal, fail }) => {
      const user = await use(withSpan("users.get", loadUser(id), { expected: ["NotFound"] }));
      trace.getActiveSpan()?.setAttribute("user.id", user.id); // the "welcome.send" span (context manager present)
      await use(
        withSpan(
          "mail.send",
          op<{ errors: MailError; deps: { mail: Mail } }>("user")(async () =>
            deps.mail.send(user.email, "hi", signal).catch((cause) => fail(new MailError({ cause })))),
          { kind: SpanKind.CLIENT, attributes: { "mail.recipients": 1 } },
        ),
      );
      return user.id;
    }),
  );
// #endregion otel1

// #region otel2
// O2. At the edge: continue the caller's trace; record the route template, never the raw path.
const Hook = z.object({ event: z.string() });
const handleHook = (body: unknown) =>
  op<{ errors: import("./schema.js").ParseError }>("handleHook")(async ({ use }) => {
    const hook = await use(decode(Hook)(body));
    return hook.event;
  });

export async function onRequest(req: Request): Promise<Response> {
  const carrier: Record<string, string> = {};
  req.headers.forEach((value, key) => { carrier[key] = value; });
  const outcome = await run(withSpan("POST /hooks/:id", handleHook(await req.json()), {
        kind: SpanKind.SERVER,
        parent: propagation.extract(ROOT_CONTEXT, carrier),
        attributes: { "http.route": "/hooks/:id", "http.request.method": "POST" },
        expected: ["ParseError"],
      }),
    {},
    { signal: req.signal },
  );
  return outcome.kind === "ok" ? Response.json({ ok: outcome.value }) : new Response(null, { status: 400 });
}
// #endregion otel2

// #region otel3
// O3. Composition root: the stock SDK, flushed by the app at exit (⚑ D-25). No helper from us.
declare const sdk: { start(): void; shutdown(): Promise<void> }; // new NodeSDK({ resource, spanProcessors, … })
declare const db: Db;
declare const mail: Mail;

sdk.start();
await runMain(sendWelcome("u1"), { db, mail }, { onShutdown: () => sdk.shutdown() }); // runMain: @better-effect/recipe-node (consistency pass: the real declaration, not a local stand-in)
// #endregion otel3

// #region otel4
// O4. Recipe, not an export (⚑ D-43): a duration histogram per op, on the run's clock, so fakeClock drives it.
const latency: Histogram = metrics.getMeter("billing").createHistogram("op.duration", { unit: "ms" });

const measured =
  <A, E, R>(name: string, inner: Op<A, E, R>): Op<A, E, R> =>
  (async (options?: { readonly clock?: { monotonic?: () => number } }) => {
    const read = options?.clock?.monotonic ?? (() => performance.now());
    const t0 = read();
    const r = await settle(inner)(options as never);
    const o = r.kind === "ok" ? r.value : undefined;
    if (o) latency.record(read() - t0, { op: name, outcome: o.kind });
    return replay(o!);
  }) as unknown as Op<A, E, R>;
// Re-raise the same ending (value, failure, defect or abort reason).
const replay = <A, E>(o: Result<A, E>) => {
  switch (o.kind) {
    case "ok": return { kind: "ok", value: o.value } as const;
    case "failure": return { kind: "failure", error: o.error } as const;
    case "defect": throw o.defect;
    case "aborted": throw o.reason;
  }
};
export const measuredLoad = measured("users.get", loadUser("u1"));
// #endregion otel4

// #region test1
// T1. fakeClock: a 30 s deadline, tested in no real time (⚑ D-53, D-11).
declare const slowDb: Db; // never answers
declare function test(name: string, body: (ctx: { signal: AbortSignal }) => Promise<void>): void; // vitest `it`/`test`
declare function expect(value: unknown): { toBe(x: unknown): void; toEqual(x: unknown): void; toMatchObject(x: unknown): void };

test("gives up after 30 s", async () => {
  const clock = fakeClock();
  const p = run(timeout(loadUser("u1"), 30_000), { db: slowDb }, { clock });
  await clock.advance(29_999);
  expect(clock.pending).toEqual([30_000]);
  await clock.advance(1);
  expect(assertFailure(await p, "TimeoutLimitError").ms).toBe(30_000);
});
// #endregion test1

// #region test2
// T2. fakeDeps: script only what the test needs; anything else is a loud defect.
test("unknown user", async () => {
  const deps = fakeDeps<{ db: Db; mail: Mail }>({ db: { findUser: async () => undefined } });
  const failure = assertFailure(await run(sendWelcome("u9"), deps), "NotFound");
  expect(failure.id).toBe("u9");
});

test("mail is not scripted", async () => {
  const deps = fakeDeps<{ db: Db; mail: Mail }>({ db: { findUser: async (id) => ({ id, email: "a@b.co" }) } });
  const out = assertOk(await run(settle(sendWelcome("u1")), deps));
  expect(out.kind === "defect" && out.defect instanceof Unimplemented && out.defect.path).toBe("mail.send");
});
// #endregion test2

// #region test3
// T3. Seeded randomness: same seed, same draws, in every run (⚑ D-09).
const pickTwo = (items: readonly string[]) =>
  op("pickTwo")(async ({ random }) => [0, 1].map(() => items[Math.floor(random() * items.length)]));

test("sampling is repeatable", async () => {
  const a = assertOk(await run(pickTwo(["a", "b", "c"]), {}, { random: seeded("sample") }));
  const b = assertOk(await run(pickTwo(["a", "b", "c"]), {}, { random: seeded("sample") }));
  expect(a).toEqual(b);
});
// #endregion test3

// #region test4
// T4. Pattern, not an export (⚑ Q-B-misc02-04): tie the run to the runner's test signal and await it,
// so cleanup has finished before the test (and the next one) ends.
test("sends within the test timeout", async ({ signal }) => {
  // If the runner times the test out, `signal` aborts the run; awaiting the run means its
  // cleanup (finally blocks, `await using`) has finished before this test promise settles.
  const id = assertOk(await run(sendWelcome("u1"), { db, mail }, { signal }));
  expect(id).toBe("u1");
});
// #endregion test4

// #region test5
// T5. Pattern, not an export (⚑ D-53 / Q-C40-05): suite-shared deps by hand, built once, disposed once.
type AppDeps = { db: Db; mail: Mail };
declare const app: Op<AppDeps, never, {}> & AsyncDisposable; // `wire({ … })` from @better-effect/wire: a lazy wiring (DL-32)
declare function describe(name: string, body: () => void): void;
declare function beforeAll(fn: () => Promise<void>): void;
declare function afterAll(fn: () => Promise<void>): void;

describe("welcome mail (integration)", () => {
  let deps: AppDeps;
  beforeAll(async () => { deps = assertOk(await run(app)); }); // the first run builds; a failed build fails the hook
  afterAll(async () => { await app[Symbol.asyncDispose](); });
  test("sends", async () => { assertOk(await run(sendWelcome("u1"), deps)); });
});
// #endregion test5
