/**
 * @better-effect/recipe-workers — public type surface (API spec, phase 2 step 2).
 *
 * Superseded by DL-05 → recipe (29 Nov 2026): no `@better-effect/recipe-*` package ships.
 * These declarations are the draft of a user-owned recipe: R-16 Cloudflare Workers handler, `airlocks/workers.ts`
 * (phase3/recipes-plan.md §2). They still type-check against core after the propagation pass
 * (DL-27, DL-28, DL-29, DL-32).
 *
 * Status: specification, not an implementation. Every place marked ⚑ uses a recommended
 * answer from R5 (reconcile/R5-decision-list.md) or a question added by this spec that is
 * NOT decided. Clean room (ST-46): written from the better-effect design docs, the conversion
 * ledgers and the behaviour spec only. Erasable syntax only (C-09).
 *
 * The package is the handler composition root for Cloudflare Workers (G2 §5.1, RT-04, B-05):
 * deps built once per isolate from `env`, ops run from `fetch` / `scheduled` / `queue`,
 * background tasks and the telemetry flush handed to `ctx.waitUntil` (⚑ D-05, D-25).
 * Durable Object helpers, a Kysely dialect for Durable Object SQLite, a D1 `transaction`
 * and a tracer provider are NOT here (⚑ D-14 / Q-C15-01, Q-C37-01; ⚑ D-57 / Q-C36-02;
 * ⚑ D-44 / Q-C24-02): see recipe-workers.md §6 and §8.
 *
 * Runtime exports: 2 (`workerHandler`, `WORKER_DEFAULTS`). Budget: 1 function + 1 named-defaults
 * constant (⚑ Q-API-recipe-node-02, same rule for every runtime integration). Type-only: 9.
 *
 * Host types hold only the members this package uses. The retry options of a queue come from
 * `@cloudflare/workers-types` 5.20261129.1 as a type-only import, so the runtime gets no dependency
 * (checked in recipe-workers.typetest.ts). Peer dependencies: `@better-effect/core`, `@better-effect/wire`
 * (the per-isolate deps use `lazy`). In the published package the core import reads
 * `"@better-effect/core"`; here it is the sibling spec file.
 */
import type { Message, MessageBatch } from "@cloudflare/workers-types";
import type { Op } from "./core.js";

// ─────────────────────────────────────────────────────────────────────────────
// 0. Named defaults (CC-15)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Every default of `workerHandler`, by name.
 * - `queueConcurrency`: messages of one batch processed at once; `'unbounded'` as `all`
 *   (⚑ D-61 / Q-B-coreconc01-11 applied to queues: ⚑ Q-API-recipe-workers-04).
 */
export declare const WORKER_DEFAULTS: {
  readonly queueConcurrency: "unbounded";
};

// ─────────────────────────────────────────────────────────────────────────────
// 1. Host shapes (the used members of @cloudflare/workers-types)
// ─────────────────────────────────────────────────────────────────────────────

/** The `ctx` argument of a Workers handler: only what this package uses. */
export interface WorkersExecutionContext {
  waitUntil(promise: Promise<any>): void;
  passThroughOnException(): void;
  /** Props passed by a service binding or entrypoint; kept so the context fits fetch routers that declare it (Hono). */
  readonly props: unknown;
}

/** The `controller` argument of a `scheduled` handler (Cron Triggers). */
export interface WorkersScheduledController {
  readonly scheduledTime: number;
  readonly cron: string;
  noRetry(): void;
}

/**
 * One message of a Queues batch.
 * @mirrors @cloudflare/workers-types
 */
export interface WorkersQueueMessage<Body = unknown> {
  readonly id: string;
  readonly timestamp: Date;
  readonly body: Body;
  readonly attempts: number;
  retry(options?: Parameters<Message["retry"]>[0]): void;
  ack(): void;
}

/**
 * The `batch` argument of a `queue` handler.
 * @mirrors @cloudflare/workers-types
 */
export interface WorkersMessageBatch<Body = unknown> {
  readonly messages: readonly WorkersQueueMessage<Body>[];
  readonly queue: string;
  retryAll(options?: Parameters<MessageBatch["retryAll"]>[0]): void;
  ackAll(): void;
}

// ─────────────────────────────────────────────────────────────────────────────
// 2. Options
// ─────────────────────────────────────────────────────────────────────────────

/** What every handler callback receives besides its event. */
export interface WorkerInvocation<Env> {
  /** The `env` of this invocation (bindings, secrets, vars). */
  readonly env: Env;
  /** The host's execution context, for `waitUntil`, `passThroughOnException` and anything else it offers. */
  readonly ctx: WorkersExecutionContext;
  /**
   * The signal ops of this invocation run with. `fetch`: `request.signal`, which aborts when the
   * client disconnects only with the `enable_request_signal` compatibility flag (platform fact;
   * without it, it never aborts). `scheduled` and `queue`: a signal that never aborts
   * (the platform offers none) (⚑ Q-API-recipe-workers-03).
   */
  readonly signal: AbortSignal;
}

/** Per-message queue processing: one op per message; the outcome decides ack or retry. */
export interface QueueHandlerOptions<Env, Body, E, D> {
  /** The op for one message. Runs with this invocation's deps view and signal. */
  readonly message: (body: Body, message: WorkersQueueMessage<Body>, inv: WorkerInvocation<Env>) => Op<unknown, E, NoInfer<D>>;
  /**
   * Delay before redelivery of a message whose op ended in a typed failure, in ms; the recipe
   * rounds it up to whole seconds for the `delaySeconds` of the platform. `undefined`: the
   * queue's configured delay.
   */
  readonly retryDelay?: (error: E, message: WorkersQueueMessage<Body>) => number | undefined;
  /** Messages processed at once. Default `WORKER_DEFAULTS.queueConcurrency`. `1` keeps batch order. */
  readonly concurrency?: number | "unbounded";
}

/**
 * Options of `workerHandler`. Each handler given becomes the member of the same name on the
 * returned object; handlers not given are absent, so the platform does not route to them.
 */
export interface WorkerOptions<Env, D, Body, QE, SE> {
  /**
   * Builds the deps, once per isolate, from the first invocation's `env` (RT-04, B-05):
   * concurrent first invocations share one build; a build that throws is not cached and the
   * next invocation builds again (same rules as `lazy` in `@better-effect/wire`, S-wire-09..11).
   * The signal aborts when every invocation waiting for the build has left. Typically
   * `(env) => wire({ … })`.
   */
  readonly deps: (env: Env, signal: AbortSignal) => D | PromiseLike<D>;
  /**
   * HTTP entry. A plain function, so any fetch-style router fits (`app.fetch` of Hono,
   * with `@better-effect/recipe-hono` routes inside); typed-failure → `Response` mapping is the
   * router integration's job (⚑ D-54). Receives the per-invocation deps view (S-workers-04).
   */
  readonly fetch?: (request: Request, deps: NoInfer<D>, inv: WorkerInvocation<Env>) => Response | PromiseLike<Response>;
  /** Cron Trigger entry: an op run with the deps view. A typed failure or defect fails the invocation. */
  readonly scheduled?: (controller: WorkersScheduledController, inv: WorkerInvocation<Env>) => Op<unknown, SE, NoInfer<D>>;
  /** Queue consumer entry (per message). */
  readonly queue?: QueueHandlerOptions<Env, Body, QE, D>;
  /**
   * Per-invocation telemetry flush, handed to `ctx.waitUntil` after the invocation's work and its
   * background tasks have ended, for example
   * `() => provider.forceFlush()` (⚑ D-25 / Q-C24-01; ⚑ D-44 / Q-C24-02 option a; one function for
   * all signals: ⚑ Q-B-misc01-03). Omit it when the Workers runtime's own tracing is used.
   */
  readonly flush?: () => PromiseLike<void>;
  /**
   * Where errors that have no caller go: a rejected `flush`, a defect while processing a queue
   * message. Default `console.error`.
   */
  readonly onError?: (error: unknown) => void;
}

/** The object to `export default`. Structurally an `ExportedHandler<Env, Body>` of the Workers types. */
export interface WorkerHandler<Env, Body> {
  fetch?: (request: Request, env: Env, ctx: WorkersExecutionContext) => Promise<Response>;
  scheduled?: (controller: WorkersScheduledController, env: Env, ctx: WorkersExecutionContext) => Promise<void>;
  queue?: (batch: WorkersMessageBatch<Body>, env: Env, ctx: WorkersExecutionContext) => Promise<void>;
}

// ─────────────────────────────────────────────────────────────────────────────
// 3. workerHandler
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Builds a Workers module handler (⚑ Q-API-recipe-workers-01: name and shape are new here).
 *
 *     export default workerHandler({
 *       deps: (env: Env) => wire({ db: () => drizzle(env.DB) }),
 *       fetch: (request, deps, inv) => app.fetch(request, { deps }, inv.ctx),
 *       scheduled: () => purgeExpired,
 *       flush: () => provider.forceFlush(),
 *     });
 *
 * Per invocation (S-workers-01 … S-workers-11):
 * - Deps: the isolate's deps (built on first use), seen through a per-invocation view whose
 *   `waitUntil` hands every task's `done` to `ctx.waitUntil` (⚑ D-05 / Q-C08-04).
 * - `fetch`: the callback's response is returned as is; a throw rejects the handler (the
 *   platform answers with its error page unless `passThroughOnException` was called).
 * - `scheduled`: `ok` resolves; a typed failure rejects with the failure itself (thrown by the recipe through `unwrap`, DL-62; `run` never rejects, DL-27),
 *   a defect rejects with the thrown value, an abort with its reason.
 * - `queue`: each message's op runs; `ok` → `ack()`, typed failure → `retry({ delaySeconds })`,
 *   defect → `retry()` plus `onError`; the handler itself resolves, so one bad message does
 *   not redeliver the batch (⚑ Q-API-recipe-workers-02).
 * - `flush`: once per invocation, through `ctx.waitUntil`, after the response or the op and
 *   every background task of the invocation have ended.
 * - Deps are never disposed: an isolate has no shutdown hook (platform fact).
 */
export declare function workerHandler<Env, D, Body = unknown, QE = never, SE = never>(
  options: WorkerOptions<Env, D, Body, QE, SE>,
): WorkerHandler<Env, Body>;
