// Examples of the @better-effect/stream API spec (stream.md §6). Type-checked with the same tsc
// command as stream.d.ts (scripts/api-streamconfig/tc/tsconfig.stream.json; real valibot 1.5.0).
// In the spec the imports read "@better-effect/core", "@better-effect/stream", "@better-effect/schema",
// "@better-effect/sync", "@better-effect/opentelemetry" and "valibot". Any Standard Schema validator works.

import { NamedError, op, ok, err, scope, run } from "./core.js";
import type { Result } from "./core.js";
import { decode, ParseError } from "./schema.js";
import { channel } from "./sync.js";
import type { Channel } from "./sync.js";
import { withSpan } from "./otel.js";
import * as z from 'zod/mini';
import {
  map, filter, merge, take, takeUntil, chunk, debounce, splitLines, collect, forEach, drain, LineTooLong,
} from "./stream.js";

// #region ex1
// 1. NDJSON upload: bytes → lines → JSON → validated rows → inserted in chunks of 500.
//    Typed failures come from the body's own `fail` and `use`; the stream itself carries none (⚑ D-06).
const LogEntry = z.object({ level: z.enum(["info", "warn", "error"]), msg: z.string(), at: z.iso.datetime() });
type LogEntry = z.output<typeof LogEntry>;
class DbError extends NamedError("DbError")<{ cause: unknown }> {}
type Db = { insertLogs(rows: LogEntry[], o: { signal: AbortSignal }): Promise<void> };

const insertLogs = (rows: LogEntry[]) =>
  op<{ errors: DbError; deps: { db: Db } }>("insertLogs")(async ({ deps, signal, fail }) => {
    await deps.db.insertLogs(rows, { signal }).catch((cause) => fail(new DbError({ cause })));
  });

export const importLog = (body: ReadableStream<Uint8Array<ArrayBuffer>>) =>
  op<{ errors: ParseError | LineTooLong | DbError; deps: { db: Db } }>("importLog")(async ({ use, fail }) => {
    const lines = splitLines(body.pipeThrough(new TextDecoderStream()), { maxLength: 64_000, fail });
    const nonBlank = filter((l: string) => l.trim() !== "")(lines);
    const entries = map((l: string) => decode(LogEntry)(JSON.parse(l)), { use })(nonBlank);
    await use(forEach(chunk(entries, { size: 500 }), (rows) => insertLogs(rows)));
  });
// #endregion ex1

// #region ex2
// 2. Bounded concurrency with a span per element; a failure aborts the other in-flight elements.
class NotFound extends NamedError("NotFound")<{ id: string }> {}
type Order = { id: string; total: number };
type Orders = { get(id: string, o: { signal: AbortSignal }): Promise<Order | undefined> };

const loadOrder = (id: string) =>
  op<{ errors: NotFound; deps: { orders: Orders } }>("loadOrder")(async ({ deps, signal, fail }) => {
    const o = await deps.orders.get(id, { signal });
    return o ?? fail(new NotFound({ id }));
  });

export const totalOf = (ids: AsyncIterable<string>) =>
  op<{ errors: NotFound; deps: { orders: Orders } }>("totalOf")(async ({ use }) => {
    const orders = map((id: string) => withSpan("orders.load", loadOrder(id)), { concurrency: 8, use })(ids);
    let total = 0;
    for await (const o of orders) total += o.total;
    return total;
  });
// #endregion ex2

// #region ex3
// 3. Search box: merge two event sources, debounce on the run's clock, stop on shutdown.
type Query = { text: string };
export const searchLoop = (typed: AsyncIterable<Query>, pasted: AsyncIterable<Query>, shutdown: AbortSignal) =>
  op<{ deps: { search(q: string, o: { signal: AbortSignal }): Promise<string[]> } }>("searchLoop")(async ({ use, deps, now, sleep }) => {
    const queries = takeUntil(debounce(merge([typed, pasted]), 300, { time: { now, sleep } }), shutdown);
    await use(forEach(queries, async (q, _i, signal) => {
      const hits = await deps.search(q.text, { signal });
      console.log(q.text, hits.length);
    }));
  });
// #endregion ex3

// #region ex4
// 4. A producer that must report an expected failure mid-stream yields `Result` elements;
//    the consuming op declares the failure and calls `fail` (⚑ D-06 convention).
class FeedDown extends NamedError("FeedDown")<{ status: number }> {}
async function* prices(res: Response): AsyncIterable<Result<number, FeedDown>> {
  if (!res.ok || res.body === null) { yield err(new FeedDown({ status: res.status })); return; }
  for await (const line of splitLines(res.body.pipeThrough(new TextDecoderStream()))) yield ok(Number(line));
}

export const firstTen = (res: Response) =>
  op<{ errors: FeedDown }>("firstTen")(async ({ use, fail }) => {
    const out: number[] = [];
    for await (const r of take(prices(res), 10)) {
      if (r.kind === "failure") return fail(r.error);
      if (r.kind === "ok") out.push(r.value);
    }
    return use(collect(map((p: number) => Math.round(p * 100) / 100)(out)));
  });
// #endregion ex4

// #region ex5
// 5. Group-by recipe: one channel per key, all in one scope with onExit: 'join' (fail-fast, nobody hangs).
//    Early-stop rule: a group whose consumer stops closes its channel; later items for it are dropped.
type Ev = { user: string; n: number };
export const perUser = (events: AsyncIterable<Ev>, handle: (user: string, evs: AsyncIterable<Ev>) => Promise<void>) =>
  op("perUser")(async ({ use }) =>
    use(scope(async (group) => {
      const groups = new Map<string, Channel<Ev>>();
      group.spawn(op("groups")(async ({ use, signal }) => {
        try {
          await use(forEach(events, async (e) => {
            let ch = groups.get(e.user);
            if (ch === undefined) {
              const fresh = channel<Ev>({ capacity: 16 });
              groups.set(e.user, (ch = fresh));
              group.spawn(op("fresh")(async () => { try { await handle(e.user, fresh); } finally { fresh.close(); } }));
            }
            await ch.send(e, signal); // false once that group's consumer has stopped: the item is dropped
          }));
        } finally {
          for (const ch of groups.values()) ch.close();
        }
      }));
    }, { onExit: "join" })), // the body returns at once: 'join' waits for the pump and the consumers (default 'abort' would stop them, DL-28)
  );
// #endregion ex5

// #region ex6
// 6. At the edge: drain a pipeline and look at every way it can end.
const EXIT_CODES = { ok: 0, failure: 1, defect: 2, aborted: 130 } as const;
export const main = async (src: AsyncIterable<number>) => {
  const outcome = await run(drain(take(src, 1_000)));
  if (outcome.kind === "defect") console.error(outcome.defect);
  return EXIT_CODES[outcome.kind];
};
// #endregion ex6
