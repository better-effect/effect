/**
 * @better-effect/opentelemetry — public type surface (API spec, phase 2 step 2).
 *
 * Status: specification, not an implementation. Every place marked ⚑ uses a recommended
 * answer from R5 (reconcile/R5-decision-list.md) or a behaviour-batch assumption that is
 * NOT decided. Clean room (ST-46): written from the better-effect design docs and the
 * behaviour spec only. Erasable syntax only (C-09): ambient declarations, no enums, no namespaces.
 *
 * Runtime exports: 1 (`withSpan`). Budget: G2 §5.1 names 1 (`withSpan`); the "automatic span names for
 * named ops" of G2 §5.1 is dropped (⚑ D-42, R5 fix 30). Type-only exports: 6 (do not count, ⚑ D-36).
 *
 * Not in this package (⚑ D-41, D-43, D-25): no logger, no metric helpers (`timed`, `counted`),
 * no flush helper, no exporter, no SDK setup. Those are the stock OpenTelemetry API and SDK.
 *
 * Peer dependency: `@opentelemetry/api` `>=1.9.0 <2` (ST-16). In the published package the
 * core import below reads `"@better-effect/core"`; here it is the sibling spec file.
 */
import type { Attributes, Context, Link, SpanContext, SpanKind, Tracer } from "@opentelemetry/api";
import type { AnyOp, Deps, ErrorOf, Op, NameOf, ValueOf } from "./core.js";

// ─────────────────────────────────────────────────────────────────────────────
// 1. The span on the op context (declaration merging into core's RunOptions)
// ─────────────────────────────────────────────────────────────────────────────

declare module "./core.js" {
  interface RunOptions {
    /**
     * OpenTelemetry context that holds the span of the nearest enclosing `withSpan`.
     *
     * Written only by `withSpan`; read only by `withSpan`. Core passes it down unchanged to every
     * sub-op (`use`), child (`group.spawn`) and member of `all` / `race` / `any`, so nested
     * `withSpan` calls find their parent on every runtime, with or without a context manager.
     * Application code does not set it; to choose a parent explicitly use the `parent` option.
     *
     * ⚑ D-42 / Q-C40-02 (span travels on the op context; recommended, not decided).
     * ⚑ Q-API-otel-02 (field name and precedence over the active OpenTelemetry context; new).
     */
    readonly otelContext?: Context;
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// 2. Options
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Attribute input of `withSpan`. Wider than OpenTelemetry's `Attributes` on purpose:
 * values are coerced, never dropped (⚑ Q-B-misc02-03, recommended here, not decided).
 *
 * - `string`, finite or non-finite `number`, `boolean`: recorded as given.
 * - Arrays whose non-null items are all strings, all numbers or all booleans: recorded as arrays.
 * - `bigint`: decimal string. `Date`: ISO string (`"Invalid Date"` when invalid).
 * - Any other array or object (a mixed array, a plain object, a `redacted(…)` wrapper from
 *   `@better-effect/config`): its `JSON.stringify` text, or `String(value)` when that throws
 *   or yields `undefined`. A `redacted` value therefore records its placeholder, never the secret.
 * - `undefined` and `null`: the key is skipped.
 */
export type TracedAttributes = { readonly [key: string]: unknown };

/** A link given to `withSpan`: an OpenTelemetry `Link`, or a bare `SpanContext` (a link with no attributes). */
export type TracedLink = Link | SpanContext;

/** Options shared by both parent modes. */
export interface TracedBaseOptions<E> {
  /** Span kind. Default `SpanKind.INTERNAL` (the OpenTelemetry default). */
  readonly kind?: SpanKind;
  /** Attributes set when the span starts (coerced, see `TracedAttributes`). */
  readonly attributes?: TracedAttributes;
  /** Links, added in the order given. */
  readonly links?: readonly TracedLink[];
  /**
   * Tracer to start the span with. Default: `trace.getTracer('@better-effect/opentelemetry', <package version>)`,
   * looked up at each run, so a provider registered after the op was built is used (ST-42).
   * ⚑ D-42 / Q-C24-03 (recommended, not decided).
   */
  readonly tracer?: Tracer;
  /**
   * Failure tags that are an expected answer, not an error (for example `NotFound`).
   * A typed failure with one of these tags leaves the span status untouched and sets no
   * `error.type`. Only tags of the op's own failure union are accepted (compile-time check).
   * ⚑ D-42 / Q-U-P02-21, D-35 (recommended, not decided).
   */
  readonly expected?: readonly (unknown extends E ? string : NameOf<E>)[];
}

/** New trace: the span has no parent even when one is active or carried on the op context. */
export interface TracedRootOptions<E> extends TracedBaseOptions<E> {
  readonly root: true;
  readonly parent?: undefined;
}

/**
 * Normal mode. `parent` picks the parent explicitly:
 * - a `SpanContext` (for example a remote one from `propagation.extract`, or built by hand with
 *   `isRemote: true`): placed into the context the sampler sees, so a parent-based sampler
 *   decides as for that parent (⚑ D-42 / Q-C40-01);
 * - an OpenTelemetry `Context`: used as is (its span is the parent; its baggage is kept).
 * Without `parent` the parent is the span carried on the op context, else the active
 * OpenTelemetry context (S-otel-04).
 */
export interface TracedChildOptions<E> extends TracedBaseOptions<E> {
  readonly root?: false;
  readonly parent?: SpanContext | Context;
}

/**
 * Third argument of `withSpan`. ⚑ D-42 / Q-C12-02 (`{ kind, attributes, links, root, parent, tracer, expected }`;
 * recommended, not decided). `root: true` together with `parent` is a type error.
 */
export type TracedOptions<E> = TracedRootOptions<E> | TracedChildOptions<E>;

// ─────────────────────────────────────────────────────────────────────────────
// 3. withSpan
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Wraps an op in an OpenTelemetry span. Returns an op of the same type: same value, same
 * typed failures, same deps. Building it starts nothing; every run of the returned op
 * starts exactly one span and ends it exactly once.
 *
 * Per run:
 * 1. Parent: none when `root: true`; else `options.parent`; else the span carried on the op
 *    context (`RunOptions.otelContext`, set by an enclosing `withSpan`); else the active
 *    OpenTelemetry context (S-otel-04).
 * 2. Start: tracer from `options.tracer` or the package's own (scope `@better-effect/opentelemetry`,
 *    package version). Start time from the run's clock when the run was given one
 *    (`run(op, deps, { clock })`), else the SDK's own time (⚑ Q-B-coreother04-10).
 * 3. Run: the op runs with `otelContext` set to a context that holds the new span, inside
 *    `context.with(thatContext, …)`, so `trace.getActiveSpan()` in the body, OpenTelemetry
 *    Logs records and third-party instrumentation see the span where a context manager exists.
 * 4. End, by outcome (⚑ D-42 / Q-U-P02-20, Q-U-P02-21; recommended, not decided):
 *    - `ok`: no status set by `withSpan` (a status the body set stays).
 *    - typed failure: attribute `better_effect.failure` = the `name` (or `"_OTHER"` without one);
 *      unless the tag is in `expected`, also status ERROR with the failure's `message` (the tag
 *      when empty) and attribute `error.type` = the tag.
 *    - defect: status ERROR with the defect's message, `error.type` = the defect's `name` (or
 *      `"_OTHER"`), one `exception` event for the defect and one for each ending in `errors`,
 *      primary first; `exception.stacktrace` includes the `cause` chain (⚑ Q-B-misc02-02).
 *    - aborted: no status set, no `exception` event, attribute `better_effect.aborted` = `true`.
 *    End time from the run's clock as in step 2. The span has ended before the returned op settles.
 * 5. Transparency: the returned op settles exactly as the wrapped op did: same value, same
 *    failure object, same thrown defect, same abort reason, same `errors` list as seen by
 *    an outer `settle`. A throw from the OpenTelemetry API or a tracer is caught and reported
 *    through `diag.error`; it never changes the op's outcome.
 *
 * Cancellation: `withSpan` adds no wait of its own; the op's signal is passed through unchanged.
 * Cleanup: the span is ended in every path, including an abort while the span is starting.
 * Timing: one span start and one span end per run; no timers.
 *
 * Typing: the type parameter is the op itself (`O`), so an op built inline by a generic factory
 * infers, `withSpan('accounts.transfer', transaction(body), { expected: ['UniqueViolation'] })`
 * (consistency pass, 29 Nov: the `<A, E, R>` form fixed them to `unknown` there, same cause as
 * schedule's `retry`).
 */
export declare function withSpan<O extends AnyOp>(name: string, op: O, options?: TracedOptions<ErrorOf<O>>): Op<ValueOf<O>, ErrorOf<O>, Deps<O>>;
