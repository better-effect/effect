/**
 * @better-effect/recipe-lambda — public type surface (API spec, phase 2 step 2).
 *
 * Superseded by DL-05 → recipe (29 Nov 2026): no `@better-effect/recipe-*` package ships.
 * These declarations are the draft of a user-owned recipe: R-17 AWS Lambda handler, `airlocks/lambda.ts`
 * (phase3/recipes-plan.md §2). They still type-check against core after the propagation pass
 * (DL-27, DL-28, DL-29, DL-32).
 *
 * Status: specification, not an implementation. Every place marked ⚑ uses a recommended
 * answer from R5 (reconcile/R5-decision-list.md) or a question added by this spec that is
 * NOT decided. Clean room (ST-46): written from the better-effect design docs, the conversion
 * ledgers and the behaviour spec only. Erasable syntax only (C-09).
 *
 * The package is the handler composition root for AWS Lambda on the `nodejs24.x` runtime
 * (G2 §5.1, §7, RT-04, B-05; listed in G2 and kept by ⚑ D-14 option b): deps built once per
 * execution environment, an abort signal derived from the invocation's remaining time,
 * background tasks and the telemetry flush awaited before the handler returns (the runtime no
 * longer waits for unresolved promises after the handler returns: platform fact, nodejs24.x).
 *
 * Runtime exports: 2 (`lambdaHandler`, `LAMBDA_DEFAULTS`). Budget: 1 function + 1 named-defaults
 * constant (⚑ Q-API-recipe-node-02). Type-only exports: 5.
 *
 * Host types are written structurally (a subset of `@types/aws-lambda` 8.10.164 `Context`,
 * checked in recipe-lambda.typetest.ts). Peer dependencies: `@better-effect/core`,
 * `@better-effect/wire` (`lazy`). In the published package the core import reads
 * `"@better-effect/core"`; here it is the sibling spec file.
 */
import type { Op } from "./core.js";

export {};

// ─────────────────────────────────────────────────────────────────────────────
// 0. Named defaults (CC-15)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Every default of `lambdaHandler`, by name. Values marked "proposed" are not decided.
 * - `deadlineMargin`: the invocation's signal aborts this many ms before the function's
 *   timeout, leaving time to wind down, wait for background tasks and flush telemetry
 *   (⚑ Q-API-recipe-lambda-02; 1 000 proposed).
 */
export declare const LAMBDA_DEFAULTS: {
  readonly deadlineMargin: 1000;
};

// ─────────────────────────────────────────────────────────────────────────────
// 1. Host shapes (structural subset of @types/aws-lambda)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * The `context` argument that AWS passes to a Lambda handler: only what this package reads.
 * Internal to the recipe. It is not part of the public types: the recipe reads
 * `getRemainingTimeInMillis()` (AWS's own name, in milliseconds) and exposes it as
 * `remainingTime()` of `LambdaRequestContext`.
 */
interface LambdaContext extends Readonly<Record<'getRemainingTimeInMillis', () => number>> {
  readonly awsRequestId: string;
  readonly functionName: string;
}

/** The part of the AWS context that the `handle` callback sees. */
export interface LambdaRequestContext {
  readonly awsRequestId: string;
  readonly functionName: string;
  /** Milliseconds until the function's timeout (DL-567). */
  remainingTime(): number;
}

// ─────────────────────────────────────────────────────────────────────────────
// 2. Options
// ─────────────────────────────────────────────────────────────────────────────

/** What the `handle` callback receives besides the event. */
export interface LambdaInvocation {
  /** The host context of this invocation. */
  readonly context: LambdaRequestContext;
  /**
   * The signal the op runs with. Aborts `deadlineMargin` before the function's timeout, with a
   * `DOMException` named `TimeoutError` as reason. Lambda has no client-disconnect signal.
   */
  readonly signal: AbortSignal;
}

/** Options of `lambdaHandler`. */
export interface LambdaOptions<Event, Out, E, D> {
  /**
   * Builds the deps once per execution environment (RT-04, B-05): concurrent callers share one
   * build; a build that throws is not cached and the next invocation builds again (S-wire-09..11).
   * Typically `() => wire({ … })`.
   */
  readonly deps: (signal: AbortSignal) => D | PromiseLike<D>;
  /** The op for one invocation. Runs with the per-invocation deps view and `inv.signal`. */
  readonly handle: (event: Event, inv: LambdaInvocation) => Op<Out, E, NoInfer<D>>;
  /**
   * Turns a typed failure into a return value (for example an API Gateway 4xx response).
   * Without it the recipe rejects the handler with the typed failure itself, through `unwrap` (DL-62)
   * (the recipe's own throw at the platform edge; core's `run` never rejects, DL-27) (⚑ Q-API-recipe-lambda-03).
   * A throw inside it is a defect.
   */
  readonly onFailure?: (error: E, event: Event) => Out | PromiseLike<Out>;
  /**
   * Per-invocation telemetry flush, awaited after the op and its background tasks
   * (⚑ D-25 / Q-C24-01; one function for all signals: ⚑ Q-B-misc01-03),
   * for example `() => Promise.all([tracerProvider.forceFlush(), loggerProvider.forceFlush()]).then(() => {})`.
   */
  readonly flush?: () => PromiseLike<void>;
  /** Ms before the function's timeout at which `inv.signal` aborts. Default `LAMBDA_DEFAULTS.deadlineMargin`. */
  readonly deadlineMargin?: number;
  /** Where errors that have no caller go (a rejected `flush`). Default `console.error`. */
  readonly onError?: (error: unknown) => void;
}

/**
 * The exported handler: an async function of `(event, context)`, the only form `nodejs24.x` accepts.
 * AWS passes its own `Context` object, which the recipe reads internally; it is not part of these types.
 */
export type LambdaHandler<Event, Out> = (event: Event, context: object) => Promise<Out>;

// ─────────────────────────────────────────────────────────────────────────────
// 3. lambdaHandler
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Builds a Lambda handler (⚑ Q-API-recipe-lambda-01: name and shape are new here).
 *
 *     export const handler = lambdaHandler({
 *       deps: () => wire({ db: () => openDb(process.env.DB_URL) }),
 *       handle: (event: OrderEvent) => placeOrder(event.order),
 *       onFailure: (e) => ({ statusCode: 409, body: e.name }),
 *       flush: () => provider.forceFlush(),
 *     });
 *
 * Per invocation (S-lambda-01 … S-lambda-09):
 * 1. `inv.signal` is created from `remainingTime() - deadlineMargin`, where `remainingTime()` maps AWS's `context.getRemainingTimeInMillis()`.
 * 2. Deps: the environment's deps (built on first use), seen through a per-invocation view whose
 *    `waitUntil` records each task (⚑ D-05 / Q-C08-04).
 * 3. The op runs once: `handle(event, inv)(depsView, { signal: inv.signal })`.
 * 4. Background tasks recorded in step 2 are awaited; when `inv.signal` aborts, those still
 *    running are aborted and awaited (⚑ Q-API-recipe-lambda-04).
 * 5. `flush` is awaited; a rejection goes to `onError`.
 * 6. `ok` → resolves with the value. Typed failure → `onFailure` result, or rejects with
 *    failure itself (`unwrap`, DL-62). Defect → rejects with the thrown value. Abort → rejects with the reason.
 * Deps are never disposed: Lambda gives the function no shutdown hook without an extension.
 */
export declare function lambdaHandler<Event, Out, E, D>(options: LambdaOptions<Event, Out, E, D>): LambdaHandler<Event, Out>;
