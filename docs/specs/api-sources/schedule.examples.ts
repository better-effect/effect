// Examples of the @better-effect/schedule API spec (§6). Type-checked with the same tsc command as schedule.d.ts.
// In the spec the imports read "@better-effect/core", "@better-effect/schedule", "@better-effect/opentelemetry".
import { NamedError, op, run, scope, settle, unwrap } from "./core.js";
import type { Op } from "./core.js";
import { retry, repeat, fallback, exponential, jitter, maxElapsed } from "./schedule.js";
import type { Policy } from "./schedule.js";
import { withSpan } from "./otel.js";

// #region ex1
// 1. Retry a transient failure; honour the server's hint; one span per attempt (G2 RT-03)
class HttpStatusError extends NamedError("HttpStatusError")<{ status: number; retryAfter: number | undefined }> {}
class NetworkError extends NamedError("NetworkError")<{ cause: unknown }> {}
type Charge = { id: string };

declare const charge: (amount: number) => Op<Charge, HttpStatusError | NetworkError, { fetch: typeof fetch }>;

// a policy is a plain function; info.error is typed by the op (⚑ D-52)
const backoff = jitter(exponential({ base: 200, maxDelay: 5_000 }));
const respectRetryAfter: Policy<HttpStatusError | NetworkError> = (info) => {
  const hint = info.error?.name === "HttpStatusError" ? info.error.retryAfter : undefined;
  const d = backoff(info);
  return d === undefined ? undefined : Math.max(d, hint ?? 0);
};

export const chargeWithRetry = (amount: number) =>
  withSpan("charge", retry(withSpan("charge.attempt", charge(amount)), {
    times: 4,
    policy: maxElapsed(respectRetryAfter, 30_000),
    retryOnError: (e) => e.name === "NetworkError" || e.status === 429 || e.status >= 500,
  }));
// #endregion ex1

// #region ex2
// 2. Retry on a value that is a failure in disguise (R3 B-01): a 503 that came back as a Response
declare const send: (url: string) => Op<Response, NetworkError, {}>;
export const health = retry(send("https://api.example.test/health"), {
  times: 2,
  delay: 500,
  retryIf: (res) => res.status >= 502, // after the last retry the 503 Response itself is returned as ok
});
// #endregion ex2

// #region ex3
// 3. Poll until done, bounded by the caller's deadline (repeat may be unbounded; the signal ends it)
type Job = { id: string; status: "queued" | "running" | "done" };
declare const getJob: (id: string) => Op<Job, NetworkError, {}>;
export const waitForJob = (id: string) =>
  repeat(getJob(id), { delay: 2_000, until: (job) => job.status === "done" });
// #endregion ex3

// #region ex4
// 4. Fail over between providers (N-C09-01); log every attempt through a declared logger (⚑ D-41)
class ModelDown extends NamedError("ModelDown")<{ status: number }> {}
type Model = { complete(prompt: string, o: { signal: AbortSignal }): Promise<string> };
type Log = { warn(message: string, data: object): void };
declare const primary: Model;
declare const backup: Model;

const ask = (prompt: string) =>
  op<{ errors: ModelDown; deps: { model: Model } }>("ask")(async ({ deps, signal, fail }) =>
    deps.model.complete(prompt, { signal }).catch((e: { status?: number }) => fail(new ModelDown({ status: e.status ?? 0 }))));

export const answer = (prompt: string, log: Log) =>
  fallback(ask(prompt), [
    { deps: { model: primary }, times: 2, policy: exponential({ base: 250 }) },
    { deps: { model: backup } },
  ], {
    onAttempt: (e) => { if (e.kind === "failure") log.warn("model attempt failed", { step: e.position.step, attempt: e.position.stepAttempt }); },
  });
// `answer(p, log)` needs no `model` dep: every step provides one
// #endregion ex4

// #region ex5
// 5. Background refresh of a lazy value (N-C09-05) inside a scope; a failed refresh must not stop the loop
// `flags` is a `lazy` handle of @better-effect/wire: an op, with the op `refresh` (DL-61)
declare class FlagsUnavailable extends Error { readonly name: "FlagsUnavailable"; }
declare const flags: Op<Record<string, boolean>, FlagsUnavailable, {}> & { readonly refresh: Op<void, FlagsUnavailable, {}> };
declare const serve: Op<void, never, {}>;
export const app = scope(async (group) => {
  // settle turns a failed refresh into a value, so one failure does not end the loop; the last good value stays
  const refresher = group.spawn(repeat(settle(flags.refresh), { delay: 60_000 })); // unbounded: its signal ends it
  const server = group.spawn(serve);
  await server.done;
  refresher.abort(); // a child aborted through its handle does not fail the scope
}, { onExit: "abort" }); // stated for lint explicit-scope-exit; 'abort' would also stop the refresher by itself (DL-28)
// #endregion ex5

// #region ex6
// 6. At the edge: `run` reports how a retried call ended; it never rejects (DL-27)
export async function main(deps: { fetch: typeof fetch }) {
  const outcome = await run(chargeWithRetry(1_000), deps);
  if (outcome.kind === "failure") return `failed: ${outcome.error.name}`;
  if (outcome.kind === "aborted") return "aborted";
  return unwrap(outcome).id; // a defect is thrown again, the same object
}
// #endregion ex6
