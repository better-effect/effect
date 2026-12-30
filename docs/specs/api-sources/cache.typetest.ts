// Type-level fixtures for @better-effect/cache (API spec, phase 2 step 2).
// Checked with: tsc --noEmit --strict --erasableSyntaxOnly --target es2024 --lib es2024,esnext.disposable,dom
// Every `@ts-expect-error` is a compile-time guarantee: if the line stops being an error, tsc fails.
// Erasable syntax only (C-09). Nothing here runs.

import { NamedError, op, ok, err, run } from "./core.js";
import type { Op, Result } from "./core.js";
import { memo, batch } from "./cache.js";
import type { KeyValueStore, StoredEntry, Memoised } from "./cache.js";
import { z } from 'zod/mini';

type Equal<X, Y> = (<T>() => T extends X ? 1 : 2) extends <T>() => T extends Y ? 1 : 2 ? true : false;
declare function expectType<Expected>(): <Actual>(value: Actual & (Equal<Actual, Expected> extends true ? unknown : never)) => void;

class NotFound extends NamedError("NotFound")<{ id: string }> {}
class DbError extends NamedError("DbError")<{ cause: unknown }> {}
type User = { id: string; name: string };
type Db = { users(ids: readonly string[], o: { signal: AbortSignal }): Promise<User[]> };

declare const loadUser: (id: string) => Op<User, NotFound | DbError, { db: Db }>;
declare const exchange: Op<{ token: string; expiresIn: number }, DbError, {}>;

// ── memo: default key is the first argument ─────────────────────────────────
const getUser = memo(loadUser, { ttl: (r) => (r.kind === "ok" ? 3_600_000 : 5_000), capacity: 1_000 });
expectType<Memoised<[id: string], User, NotFound | DbError, { db: Db }, string>>()(getUser);
expectType<Op<User, NotFound | DbError, { db: Db }>>()(getUser("u1"));
getUser.invalidate("u1");
expectType<Result<User, NotFound | DbError> | undefined>()(getUser.peek("u1"));
getUser.set("u1", { id: "u1", name: "Ada" });
// @ts-expect-error set stores a value of type A
getUser.set("u1", { id: "u1" });
// @ts-expect-error the key is a string here
getUser.invalidate(1);
const n: number = getUser.size;
const h: boolean = getUser.has("u1");
void n; void h;

// ── memo: single op, zero-argument factory, key undefined ────────────────────
const token = memo(() => exchange, { ttl: (r) => (r.kind === "ok" ? r.value.expiresIn - 60_000 : 0) });
expectType<Op<{ token: string; expiresIn: number }, DbError, {}>>()(token());
token.invalidate(); // key argument optional when the key is undefined
token.peek();

// ── memo: explicit key for several or non-primitive arguments ───────────────
declare const search: (q: { text: string; page: number }) => Op<string[], DbError, {}>;
const cachedSearch = memo(search, { key: (q) => `${q.page}:${q.text}` });
cachedSearch.invalidate("1:ada");
// @ts-expect-error an object argument needs a `key` option (keys are primitives)
memo(search);
// @ts-expect-error a key must be a primitive
memo(search, { key: (q) => q });

// ── ttl sees the Result and the key ─────────────────────────────────────────
memo(loadUser, { ttl: (r, key) => (key.startsWith("tmp") ? 0 : r.kind === "ok" ? Infinity : 1_000) });

// ── KeyValueStore port: a Map and a Keyv-shaped object both fit ────────────────────────
const asMap: KeyValueStore<StoredEntry> = new Map<string, StoredEntry>();
declare const keyvLike: { get(k: string): Promise<any>; set(k: string, v: any, ttl?: number): Promise<boolean>; delete(k: string): Promise<boolean> };
const asKeyv: KeyValueStore<StoredEntry> = keyvLike;
const UserSchema = z.object({ id: z.string(), name: z.string() });
memo(loadUser, { persist: { store: asMap, namespace: "users", value: UserSchema } });
memo(loadUser, { persist: { store: asKeyv, namespace: "users", value: UserSchema } });
// @ts-expect-error the store's value schema must produce A
memo(loadUser, { persist: { store: asMap, namespace: "users", value: z.object({ id: z.string() }) } });

// ── batch: per-key Results, inferred V and E ────────────────────────────────
declare const db: Db;
const getUserB = batch(async (ids: readonly string[], { signal }) => {
  const rows = await db.users(ids, { signal });
  const byId = new Map(rows.map((r) => [r.id, r]));
  return ids.map((id) => (byId.has(id) ? ok(byId.get(id)!) : err(new NotFound({ id }))));
}, { maxBatch: 100, window: 5 });
expectType<Op<User, NotFound, {}>>()(getUserB("u1"));

// op-shaped loader: run(...) output is a loader result as it stands
declare const loadMany: (ids: readonly string[]) => Op<Result<User, NotFound>[], DbError, { db: Db }>;
const getUserC = batch<string, User, NotFound | DbError>((ids, context) => run(loadMany(ids), { db }, context));
expectType<Op<User, NotFound | DbError, {}>>()(getUserC("u1"));

// @ts-expect-error a loader returns Results, not bare values
batch(async (ids: readonly string[]) => ids.map((id) => ({ id, name: id })));

// memo over batch: the DataLoader pairing
const getUserD = memo(getUserB, { ttl: () => 60_000, capacity: 1_000 });
expectType<Op<User, NotFound, {}>>()(getUserD("u1"));

// memoised ops are ops: they compose in bodies
export const page = op<{ errors: NotFound | DbError; deps: { db: Db } }>("page")(async ({ use }) => {
  const u = await use(getUser("u1"));
  const t = await use(token());
  return `${u.name}:${t.token}`;
});
