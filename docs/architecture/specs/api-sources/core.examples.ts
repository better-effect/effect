// Examples of the @better-effect/core API spec (§6). Type-checked with the same tsc command as core.d.ts.
// In the spec the imports read "@better-effect/core", "@better-effect/schema", "@better-effect/otel" and "valibot".
import {
  Tagged, Timeout, op, run, airlock, recover, orElse, map,
  settle, asResult, scope, all, timeout, resource,
} from "./core.js";
import type { Clock } from "./core.js";
import { decode } from "./schema.js";
import { traced } from "./otel.js";
import * as v from "valibot";

// #region ex1
// 1. Declared errors and deps, checked by the compiler (DL-02)
type Db = { query(sql: string, args: unknown[], o: { signal: AbortSignal }): Promise<unknown[]> };

class NotFound extends Tagged("NotFound")<{ id: string }> {}
class DbError extends Tagged("DbError")<{ cause: unknown }> {}
class Forbidden extends Tagged("Forbidden") {}

const User = v.object({ id: v.string(), admin: v.boolean() }); // valibot here; any Standard Schema validator works
type User = v.InferOutput<typeof User>;

const loadUser = (id: string) =>
  op<{ errors: NotFound | DbError; deps: { db: Db } }>("loadUser")(async ({ deps, signal, fail, use }) => {
    const rows = await deps.db
      .query("select * from users where id = $1", [id], { signal })
      .catch((cause) => fail(new DbError({ cause })));
    if (rows.length === 0) return fail(new NotFound({ id }));
    // decode(schema)(input) is an op; a row that does not parse is a bug here, so it becomes a defect
    return use(orElse(decode(User)(rows[0]), (e) => { throw new Error("users row has an unexpected shape", { cause: e }); }));
  });

const adminPage = (id: string) =>
  traced("adminPage", op<{ errors: NotFound | DbError | Forbidden; deps: { db: Db } }>("adminPage")(async ({ use, fail, now }) => {
    const user = await use(loadUser(id));
    if (!user.admin) return fail(new Forbidden());
    return { user, at: now() };
  }));

// recover removes the handled tag from E: Op<… | "/login", NotFound | DbError, { db: Db }>
const page = recover(adminPage("42"), { Forbidden: () => "/login" as const });
// #endregion ex1

// #region ex2
// 2. Running: `run` never rejects; it resolves to one of four kinds (DL-27)
export async function handler(db: Db, request: { signal: AbortSignal }) {
  const outcome = await run(page, { db }, { signal: request.signal });
  switch (outcome.kind) {
    case "ok": return { status: 200, body: outcome.value };
    case "failure": return { status: outcome.error.name === "NotFound" ? 404 : 503 };
    case "aborted": return { status: 499 };
    case "defect":
      reportError(outcome.defect); // the original thrown object, its own stack; the edge decides who hears about it
      return { status: 500 };
    default: return outcome satisfies never;
  }
}
// #endregion ex2

// #region ex3
// 3. Compensation: look at a sub-op's ending without ending the same way (⚑ D-01, D-02)
type Payments = { charge(orderId: string, o: { signal: AbortSignal }): Promise<string>; refund(chargeId: string): Promise<void> };
class ChargeFailed extends Tagged("ChargeFailed")<{ cause: unknown }> {}
class OutOfStock extends Tagged("OutOfStock")<{ sku: string }> {}
declare const reserve: (orderId: string) => ReturnType<ReturnType<typeof op<{ errors: OutOfStock; deps: { db: Db } }>>>;

const charge = (orderId: string) =>
  op<{ errors: ChargeFailed; deps: { pay: Payments } }>("charge")(async ({ deps, use }) =>
    // a one-off outside call: an inline airlock, classifier only, no transient list, so no retry (DL-29)
    use(airlock({ classify: (cause) => new ChargeFailed({ cause }) })((signal) => deps.pay.charge(orderId, { signal }))));

const placeOrder = (orderId: string) =>
  op<{ errors: ChargeFailed | OutOfStock; deps: { pay: Payments; db: Db } }>("placeOrder")(async ({ use, fail, deps }) => {
    const chargeId = await use(charge(orderId));
    const reserved = await use(settle(reserve(orderId)));
    if (reserved.kind !== "ok") await deps.pay.refund(chargeId); // undo on failure, defect and abort alike
    switch (reserved.kind) {
      case "ok": return { orderId, chargeId };
      case "failure": return fail(reserved.error);
      case "defect": throw reserved.defect;
      case "aborted": throw reserved.reason;
    }
  });

// asResult when only the typed failure matters
const tryCharge = (orderId: string) =>
  op<{ deps: { pay: Payments } }>("tryCharge")(async ({ use }) => {
    const r = await use(asResult(charge(orderId)));
    if (r.kind === "ok") return { paid: true as const, chargeId: r.value };
    return { paid: false as const, why: r.kind === "failure" ? r.error.name : r.kind };
  });
// #endregion ex3

// #region ex4
// 4. Concurrency: all (parallel by default, DL-59), a deadline (⚑ D-03), and a scope (RT-02)
const dashboard = (ids: readonly string[]) =>
  op<{ errors: NotFound | DbError; deps: { db: Db } }>("dashboard")(async ({ use }) => {
    // at most 4 at a time; the first failure aborts the rest
    const users = await use(all(ids.map(loadUser), { concurrency: 4 }));

    // Timeout is a typed failure: handle it by name, here with a fallback value
    const first = await use(recover(timeout(loadUser(ids[0] ?? ""), 2_000), { Timeout: () => undefined }));

    // onExit is always stated (lint explicit-scope-exit). 'join': the scope waits for the children
    // still running when the body returns; the default 'abort' would stop them (DL-28).
    // Either way a failing child aborts its siblings.
    const count = await use(scope(async (s) => {
      const warm = s.spawn(map(loadUser("warm-up"), () => undefined));
      for (const id of ids) s.spawn(loadUser(id), { key: id });
      const outcome = await warm.done; // Result: { kind: 'ok' | 'failure' | 'defect' | 'aborted' }
      return outcome.kind === "ok" ? s.size : 0;
    }, { onExit: "join" }));

    return { users, first, count };
  });
// #endregion ex4

// #region ex5
// 5. Resources: acquire and release as a pair; the value sits on `.value`, like a lease (⚑ D-39, D-16)
type Conn = { query(sql: string): Promise<unknown[]>; close(): Promise<void> };
class ConnectFailed extends Tagged("ConnectFailed")<{ cause: unknown }> {}
declare const dial: (url: string, o: { signal: AbortSignal }) => Promise<Conn>;

const connect = (url: string) =>
  resource(
    airlock({ classify: (cause) => new ConnectFailed({ cause }) })((signal) => dial(url, { signal })),
    (conn) => conn.close(), // runs once, on success, failure, defect and abort
  );

const countUsers = op<{ errors: ConnectFailed }>("countUsers")(async ({ use }) => {
  await using lease = await use(connect("db://primary"));
  const rows = await lease.value.query("select count(*) from users");
  return rows.length;
});
// #endregion ex5

// #region ex6
// 6. Time is ambient and overridable per run (DL-08; ⚑ D-11): no real waiting in tests
const poll = op("poll")(async ({ now, sleep }) => {
  const started = now();
  await sleep(5 * 60_000); // durations are milliseconds (⚑ D-21)
  return now() - started;
});

export async function testPoll() {
  let t = 0;
  const clock: Clock = { now: () => t, sleep: async (ms) => { t += ms; }, monotonic: () => t };
  const result = await run(poll, {}, { clock }); // `fakeClock()` and `expectOk(await run(…))` from @better-effect/test in real tests
  return result.kind === "ok" && result.value === 300_000;
}
// #endregion ex6

void placeOrder; void tryCharge; void dashboard; void countUsers; void Timeout;
