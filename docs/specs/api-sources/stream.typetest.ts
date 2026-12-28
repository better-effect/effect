// Compile-time fixtures of the @better-effect/stream API spec (stream.md §3).
// Each `@ts-expect-error` must be needed; tsc fails if one is unused.
import { NamedError, op } from "./core.js";
import type { Op } from "./core.js";
import {
  map, filter, takeWhile, merge, collect, forEach, drain, splitLines, idleTimeout, debounce, chunk, LineTooLong,
} from "./stream.js";

class NotFound extends NamedError("NotFound")<{ id: string }> {}
class DbError extends NamedError("DbError")<{ cause: unknown }> {}
class Idle extends NamedError("Idle")<{ ms: number }> {}
type Db = { get(id: string): Promise<string | undefined> };

declare const find: (id: string) => Op<string, NotFound, { db: Db }>;
declare const save: (row: string) => Op<void, DbError, { db: Db }>;
declare const ids: AsyncIterable<string>;

type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
const assert = <T extends true>(_: T): void => {};

// 1. Element types flow through the plain operators.
const lens = map((s: string) => s.length)(["a", "bb"]);
assert<Equal<typeof lens, AsyncIterable<number>>>(true);
const defined = filter((x: number | undefined): x is number => x !== undefined)([1, undefined, 2]);
assert<Equal<typeof defined, AsyncIterable<number>>>(true);
const small = takeWhile([1, 2, 3], (x): x is 1 | 2 => x < 3);
assert<Equal<typeof small, AsyncIterable<1 | 2>>>(true);

// 2. merge keeps the element types of a tuple.
const both = merge([map((n: number) => n)([1]), map((s: string) => s)(["x"])]);
assert<Equal<typeof both, AsyncIterable<number | string>>>(true);

// 3. collect is an op with no failures and no deps.
const all = collect(lens);
assert<Equal<typeof all, Op<number[], never, {}>>>(true);

// 4. map (op form) is checked through the body's `use`: declared failure and deps pass.
export const ok1 = op<{ errors: NotFound; deps: { db: Db } }>("ok1")(async ({ use }) => {
  return use(collect(map((id: string) => find(id), { concurrency: 4, use })(ids)));
});

// 5. map (op form): a failure the body does not declare is a type error.
export const bad1 = op<{ errors: DbError; deps: { db: Db } }>("bad1")(async ({ use }) => {
  // @ts-expect-error NotFound is not in the body's errors
  return use(collect(map((id: string) => find(id), { use })(ids)));
});

// 6. map (op form): a dep the body does not have is a type error.
export const bad2 = op<{ errors: NotFound }>("bad2")(async ({ use }) => {
  // @ts-expect-error the body has no `db`
  return use(collect(map((id: string) => find(id), { use })(ids)));
});

// 7. forEach (op form) carries the callback's failures and deps into its own op type.
const saving = forEach(ids, (row) => save(row));
assert<Equal<typeof saving, Op<void, DbError, { db: Db }>>>(true);
export const bad3 = op<{ errors: NotFound; deps: { db: Db } }>("bad3")(async ({ use }) => {
  // @ts-expect-error DbError is not in the body's errors
  await use(forEach(ids, (row) => save(row)));
});

// 8. forEach (plain form) has no failures.
const logging = forEach(ids, (row) => console.log(row));
assert<Equal<typeof logging, Op<void, never, {}>>>(true);

// 9. splitLines with the body's fail requires LineTooLong in the body's errors.
export const ok2 = op<{ errors: LineTooLong }>("ok2")(async ({ use, fail }) => use(collect(splitLines(["a\nb"], { maxLength: 10, fail }))));
export const bad4 = op<{ errors: NotFound }>("bad4")(async ({ use, fail }) => {
  // @ts-expect-error LineTooLong is not in the body's errors
  return use(collect(splitLines(["a\nb"], { maxLength: 10, fail })));
});

// 10. idleTimeout's orElse may end the body with a declared failure.
export const ok3 = op<{ errors: Idle }>('ok3')(async ({ use, fail, now, sleep }) =>
  use(collect(idleTimeout(ids, 5_000, { orElse: () => fail(new Idle({ ms: 5_000 })), time: { now, sleep } }))),
);

// 11. Timed operators accept the body's own now/sleep as the time source.
export const ok4 = op('ok4')(async ({ use, now, sleep }) => use(drain(chunk(debounce(ids, 300, { time: { now, sleep } }), { size: 10, maxWait: 1_000, time: { now, sleep } }))));

