// Examples of the @better-effect/cache API spec (§6). Type-checked with the same tsc command as cache.d.ts.
// In the spec the imports read "@better-effect/core", "@better-effect/cache", "@better-effect/schema",
// "@better-effect/opentelemetry" and "valibot" (any Standard Schema validator works).
import { NamedError, op, ok, err, run, airlock } from "./core.js";
import type { Op, Result } from "./core.js";
import { memo, batch } from "./cache.js";
import type { KeyValueStore, StoredEntry } from "./cache.js";
import { decode } from "./schema.js";
import { withSpan } from "./otel.js";
import { z } from 'zod/mini';

const User = z.object({ id: z.string(), name: z.string() });
type User = z.output<typeof User>;
class NotFound extends NamedError("NotFound")<{ id: string }> {}
class DbError extends NamedError("DbError")<{ cause: unknown }> {}
type Db = { selectUsers(ids: readonly string[], o: { signal: AbortSignal }): Promise<unknown[]> };

// #region ex1
// 1. memo with a result-dependent TTL (R3 B-02): users for an hour, failures for five seconds
declare const loadUser: (id: string) => Op<User, NotFound | DbError, { db: Db }>;
export const getUser = memo(loadUser, {
  ttl: (r) => (r.kind === "ok" ? 3_600_000 : 5_000),
  capacity: 10_000,
});
// in a body: const user = await use(getUser(id)); after a write: getUser.invalidate(id)
// #endregion ex1

// #region ex2
// 2. A token cache that drops a rejected token only if it is still the cached one (Q-B-ai04-10)
class TokenExchangeFailed extends NamedError("TokenExchangeFailed")<{ status: number | undefined }> {}
type Token = { accessToken: string; expiresIn: number }; // expiresIn in ms
declare const exchange: Op<Token, TokenExchangeFailed, {}>;

export const accessToken = memo(() => exchange, {
  ttl: (r) => (r.kind === "ok" ? r.value.expiresIn - 60_000 : 0), // refresh one minute early; never keep a failure
});

export const authFetch = (fetchImpl: typeof fetch) =>
  async (url: string, init: RequestInit = {}): Promise<Response> => {
    const token = await run(accessToken(), {}, { signal: init.signal ?? undefined });
    if (token.kind !== "ok") throw new Error("token exchange did not succeed", { cause: token.kind === "failure" ? token.error : token.kind === "defect" ? token.defect : token.reason });
    const res = await fetchImpl(url, { ...init, headers: { ...init.headers, authorization: `Bearer ${token.value.accessToken}` } });
    if (res.status === 401) {
      const current = accessToken.peek();
      if (current?.kind === "ok" && current.value.accessToken === token.value.accessToken) accessToken.invalidate();
    }
    return res;
  };
// #endregion ex2

// #region ex3
// 3. DataLoader-style batching built where the deps are known (⚑ D-49), with memo on top
export const makeUserLoader = (db: Db) => {
  const load = batch(async (ids: readonly string[], signal) => {
    const rows = await db.selectUsers(ids, { signal });
    const byId = new Map<string, unknown>();
    for (const row of rows) byId.set((row as { id: string }).id, row);
    return Promise.all(ids.map(async (id): Promise<Result<User, NotFound>> => {
      if (!byId.has(id)) return err(new NotFound({ id }));
      const parsed = await run(decode(User)(byId.get(id)), {}); // curried decode(schema)(input)
      if (parsed.kind !== "ok") throw new Error(`users row ${id} has an unexpected shape`, { cause: parsed }); // a bug: defect
      return ok(parsed.value);
    }));
  }, { maxBatch: 100, window: 2 });
  return memo(load, { ttl: (r) => (r.kind === "ok" ? 60_000 : 0), capacity: 5_000 });
};
// const users = makeUserLoader(db); await use(all(ids.map(users))) → one query per window
// #endregion ex3

// #region ex4
// 4. An op-shaped loader with a span: run it inside the plain loader signature. `ctx` is the run context of
//    the call that opened the window (its otelContext, clock, random), so the span nests under that caller's span.
declare const loadManyOp: (ids: readonly string[]) => Op<Result<User, NotFound>[], DbError, { db: Db }>;
export const makeTracedLoader = (deps: { db: Db }) =>
  batch<string, User, NotFound | DbError>((ids, signal, ctx) => run(withSpan("users.batch", loadManyOp(ids)), deps, { ...ctx, signal }));
// #endregion ex4

// #region ex5
// 5. Beta: a shared second tier behind the in-process memo (⚑ D-23). Any KeyValueStore works: a Map in tests, Keyv in production.
export const makeProfileCache = (store: KeyValueStore<StoredEntry>) =>
  memo(loadUser, {
    ttl: (r) => (r.kind === "ok" ? 600_000 : 0),
    persist: { store, namespace: "profiles/v1", value: User },
  });
export const inTests = makeProfileCache(new Map<string, StoredEntry>());
// #endregion ex5

// #region ex6
// 6. A plain async lookup brought in through an inline airlock (no transient list: no retry) and cached once per process
type Flags = Record<string, boolean>;
declare const fetchFlags: (signal: AbortSignal) => Promise<Flags>;
class FlagsUnavailable extends NamedError("FlagsUnavailable")<{ cause: unknown }> {}
export const flags = memo(() => airlock({ classify: (cause) => new FlagsUnavailable({ cause }) })(fetchFlags), {
  ttl: (r) => (r.kind === "ok" ? 30_000 : 1_000),
});
export const isOn = (name: string) =>
  op<{ errors: FlagsUnavailable }>("isOn")(async ({ use }) => (await use(flags()))[name] === true);
// #endregion ex6
