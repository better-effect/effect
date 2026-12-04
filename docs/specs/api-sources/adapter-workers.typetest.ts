// @better-effect/adapter-workers — compile-time fixtures, checked with @cloudflare/workers-types as the global environment.
import { NamedError, type Op } from "./core.js";
import { workerHandler, WORKER_DEFAULTS, type WorkerHandler } from "./adapter-workers.js";

interface Env {
  KV: KVNamespace;
}
type Deps = { kv: KVNamespace };
class Busy extends NamedError("Busy")<{ seconds: number }> {}
declare const job: Op<void, Busy, Deps>;
declare const narrowJob: Op<number, never, { kv: KVNamespace }>;
declare const needsOther: Op<void, never, { db: string }>;

// The result is a Workers module handler (structural match with the platform's own types).
const h = workerHandler({
  deps: (env: Env): Deps => ({ kv: env.KV }),
  fetch: async (_req, deps) => new Response(String(await deps.kv.get("k"))),
  scheduled: () => job,
  queue: { message: (_body: { id: string }) => job, retryDelaySeconds: (e) => e.seconds },
});
const asPlatform: ExportedHandler<Env, { id: string }> = h;
void asPlatform;
const own: WorkerHandler<Env, { id: string }> = h;
void own;

// Async deps factories are awaited (typically `wire`).
workerHandler({ deps: async (env: Env) => ({ kv: env.KV }), scheduled: () => narrowJob });

// The failure type reaches `retryDelaySeconds`.
workerHandler({
  deps: (env: Env): Deps => ({ kv: env.KV }),
  // @ts-expect-error Busy has no `retryAfter`
  queue: { message: () => job, retryDelaySeconds: (e) => e.retryAfter },
});

// Ops must be satisfiable by the built deps.
workerHandler({
  deps: (env: Env): Deps => ({ kv: env.KV }),
  // @ts-expect-error `db` is not a built dep
  scheduled: () => needsOther,
});

// fetch must return a Response.
workerHandler({
  deps: (env: Env): Deps => ({ kv: env.KV }),
  // @ts-expect-error a string is not a Response
  fetch: () => "ok",
});

const c: "unbounded" = WORKER_DEFAULTS.queueConcurrency;
void c;
