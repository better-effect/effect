/**
 * @better-effect/adapter-ai — public type surface (API spec, phase 2 step 2).
 *
 * Superseded by DL-05 → recipe (29 Nov 2026): no `@better-effect/adapter-*` package ships.
 * These declarations are the draft of a user-owned recipe: R-07 AI SDK calls, `airlocks/ai.ts`, and R-18 AI tool, `airlocks/ai-tools.ts`; the MCP part: R-08 MCP client calls, `airlocks/mcp-client.ts`, and R-19 MCP tool, `airlocks/mcp-server.ts`
 * (phase3/recipes-plan.md §2). They still type-check against core after the propagation pass
 * (DL-27, DL-28, DL-29, DL-32).
 *
 * Status: specification, not an implementation. Every place marked ⚑ uses a recommended answer
 * from R5 (reconcile/R5-decision-list.md) or a question added by this spec (Q-API-ai-nn,
 * adapter-ai.md §8). Nothing marked ⚑ is decided. The package itself exists only under
 * ⚑ D-14 / Q-C07-01 (integration admission rule, user-owned, recommended: ship it).
 * Clean room (ST-46): written from the better-effect design docs, the conversion ledgers (C01–C07)
 * and the behaviour spec (B-ai-01..04) only. Erasable syntax only (C-09): ambient declarations,
 * no enums, no namespaces, no parameter properties.
 *
 * Runtime exports: 13 = 5 functions (`generate`, `stream`, `embed`, `opTool`, `toAiFailure`) and the
 * 8 classes of the `AiFailure` family. R5 D-58 / D-28 speak of "six exports": this spec reads that as
 * five functions plus one failure family (⚑ Q-API-ai-01). Type-only exports do not count (⚑ D-36).
 *
 * Verified against the installed type declarations of `ai` 7.0.184 (Apache-2.0; with
 * `@ai-sdk/provider` 4.0.39 and `@ai-sdk/provider-utils` 5.0.85), `@valibot/to-json-schema` 1.8.0
 * and `valibot` 1.5.0 (MIT). Peer dependencies: `ai` ^7, `@better-effect/core`.
 *
 * In the spec the import below reads `from "@better-effect/core"`.
 */
import type {
  AsyncIterableStream,
  Embedding,
  EmbeddingModel,
  EmbeddingModelUsage,
  FlexibleSchema,
  GenerateTextResult,
  LanguageModel,
  ModelMessage,
  Output,
  StreamTextResult,
  TextStreamPart,
  Tool,
  ToolSet,
  embedMany,
  generateText,
  streamText,
} from "ai";
import type { Op, NameOf, NamedError } from "./core.js";

// ─────────────────────────────────────────────────────────────────────────────
// 0. Helpers (type-only)
// ─────────────────────────────────────────────────────────────────────────────

/** `Omit` that keeps the members of a union apart (the SDK's prompt options are a union). */
export type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

/** The SDK's runtime-context type, read from `generateText`'s own options (not exported by `ai`). */
export type AiRuntimeContext = NonNullable<Parameters<typeof generateText>[0]["runtimeContext"]>;

/** The SDK's output-mode type (`Output.text()`, `Output.object({ schema })`, …). */
export type AiOutput = Output.Output;

/** Default output mode of `generateText`: plain text. */
export type TextOutput = Output.Output<string, string>;

/**
 * Options the integration owns and therefore removes from the SDK's options:
 * - `model`: comes from `deps.model` (N-C07-02);
 * - `abortSignal`: always the op's signal (CC-02);
 * - `maxRetries`: always 0; retries live in `@better-effect/schedule` (CC-06, ⚑ D-58);
 * - `timeout`: deadlines are core `timeout(op, ms)` and stream `idleTimeout` (DL-04, ⚑ Q-API-ai-05).
 */
export type AdapterOwnedOption = "model" | "abortSignal" | "maxRetries" | "timeout";

// ─────────────────────────────────────────────────────────────────────────────
// 1. Failures (flat NamedError family, N-C07-03, ⚑ D-58 / Q-C07-03)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Common rules of the eight classes (⚑ D-24 / Q-C11-09, ⚑ Q-B-ai01-05, Q-B-ai01-06):
 * - An `Error` with a literal `name` (the one discriminant, DL-58); `stack` captured at construction.
 * - `cause` is the SDK error (or thrown value) the failure was built from, same reference. It is
 *   an own NON-enumerable property: never in `toJSON()`, never in `String(failure)`, never in
 *   `util.inspect(failure)` (custom inspect shows tag, message and the declared fields only).
 * - `toJSON()` returns `{ name, ...declared fields }`; `cause`, `stack` and request data never appear.
 * - `message` is built from the declared fields only (wording in adapter-ai.md §5), never from
 *   request headers, URL or body.
 */
export interface AiFailureBase<Tag extends string> extends NamedError<Tag> {
  readonly cause: unknown;
}

/** HTTP 429. `retryAfterMs` from `retry-after-ms` or `retry-after` (seconds or HTTP date, never negative). */
export declare class AiRateLimited extends Error implements AiFailureBase<"AiRateLimited"> {
  constructor(fields: { readonly retryAfterMs: number | undefined; readonly cause?: unknown });
  readonly name: "AiRateLimited";
  readonly retryAfterMs: number | undefined;
  readonly cause: unknown;
  toJSON(): { readonly name: "AiRateLimited"; readonly retryAfterMs?: number };
}

/** HTTP 402: the account is out of credit or over its plan. Not retryable advice. */
export declare class AiQuotaExceeded extends Error implements AiFailureBase<"AiQuotaExceeded"> {
  constructor(fields?: { readonly cause?: unknown });
  readonly name: "AiQuotaExceeded";
  readonly cause: unknown;
  toJSON(): { readonly name: "AiQuotaExceeded" };
}

/** HTTP 401 or 403. `status` keeps the two apart. */
export declare class AiAuthFailed extends Error implements AiFailureBase<"AiAuthFailed"> {
  constructor(fields: { readonly status: number; readonly providerMessage?: string; readonly cause?: unknown });
  readonly name: "AiAuthFailed";
  readonly status: number;
  readonly cause: unknown;
  toJSON(): { readonly name: "AiAuthFailed"; readonly status: number };
}

/**
 * The provider refused the content. `toAiFailure` never builds it from an HTTP status alone
 * (⚑ Q-API-ai-03); a provider-aware classifier or an app lifter does (for example a refusal error of
 * the SDK's decision API). A `content-filter` finish reason is a value, not this failure (⚑ D-58).
 */
export declare class AiContentFiltered extends Error implements AiFailureBase<"AiContentFiltered"> {
  constructor(fields?: { readonly cause?: unknown });
  readonly name: "AiContentFiltered";
  readonly cause: unknown;
  toJSON(): { readonly name: "AiContentFiltered" };
}

/** A 4xx other than 401, 402, 403 and 429, or a request the SDK refused before sending (status 400). */
export declare class AiInvalidRequest extends Error implements AiFailureBase<"AiInvalidRequest"> {
  constructor(fields: { readonly status: number; readonly message: string; readonly cause?: unknown });
  readonly name: "AiInvalidRequest";
  readonly status: number;
  readonly message: string;
  readonly cause: unknown;
  toJSON(): { readonly name: "AiInvalidRequest"; readonly status: number; readonly message: string };
}

/** A 5xx, or no response at all (`status: undefined`). */
export declare class AiUnavailable extends Error implements AiFailureBase<"AiUnavailable"> {
  constructor(fields: { readonly status: number | undefined; readonly cause?: unknown });
  readonly name: "AiUnavailable";
  readonly status: number | undefined;
  readonly cause: unknown;
  toJSON(): { readonly name: "AiUnavailable"; readonly status?: number };
}

/**
 * The model answered, but not with what was asked: unparsable or schema-violating structured output,
 * an unknown tool name, tool input the SDK could not repair, malformed response data, missing vectors.
 * `text` is the complete raw reply when the SDK reports one (never truncated), else `undefined`.
 */
export declare class AiInvalidOutput extends Error implements AiFailureBase<"AiInvalidOutput"> {
  constructor(fields: { readonly text: string | undefined; readonly cause?: unknown });
  readonly name: "AiInvalidOutput";
  readonly text: string | undefined;
  readonly cause: unknown;
  toJSON(): { readonly name: "AiInvalidOutput"; readonly text?: string };
}

/** Catch-all: any other SDK error, or a thrown value that is not an `Error`. */
export declare class AiError extends Error implements AiFailureBase<"AiError"> {
  constructor(fields: { readonly cause: unknown });
  readonly name: "AiError";
  readonly cause: unknown;
  toJSON(): { readonly name: "AiError" };
}

/** The typed failure union of every op of this package. `switch (e.name)` over it is exhaustive. */
export type AiFailure =
  | AiRateLimited
  | AiQuotaExceeded
  | AiAuthFailed
  | AiContentFiltered
  | AiInvalidRequest
  | AiUnavailable
  | AiInvalidOutput
  | AiError;

/** A classifier: SDK error in, `AiFailure` out; may throw to declare a defect. */
export type AiClassifier = (cause: unknown) => AiFailure;

/**
 * The default classifier (N-C07-03, ⚑ D-58 / Q-C07-03; table in adapter-ai.md S-ai-03).
 *
 * - A value that already is an `AiFailure` (by `name`, also across module copies) is returned unchanged.
 * - SDK errors are mapped by class and HTTP status; a retry wrapper error is classified by its last error.
 * - An `Error` from a provider's own SDK that carries a numeric `status` (and optionally `headers`) uses
 *   the same status table (⚑ Q-API-ai-02).
 * - Any other SDK error, and any thrown non-`Error` value, becomes `AiError { cause }`.
 * - Any other `Error` (a `TypeError` from app code, a bug) is rethrown unchanged: a defect (DL-27,
 *   ⚑ Q-B-ai01-07).
 * Usable as the `classify` of a core `airlock` for SDK calls this recipe does not wrap.
 */
export declare function toAiFailure(cause: unknown): AiFailure;

// ─────────────────────────────────────────────────────────────────────────────
// 2. Model deps (N-C07-02)
// ─────────────────────────────────────────────────────────────────────────────

/** Deps of `generate` and `stream`: the SDK's model object or a gateway id string. */
export type ModelDeps = { readonly model: LanguageModel };

/** Deps of `embed`. */
export type EmbedderDeps = { readonly embedder: EmbeddingModel };

/** Option every op of this package accepts: replace the classifier for this call (⚑ D-58 / Q-C07-03). */
export interface ClassifyOption {
  readonly classify?: AiClassifier;
}

// ─────────────────────────────────────────────────────────────────────────────
// 3. generate (N-C07-02, N-C07-05)
// ─────────────────────────────────────────────────────────────────────────────

/** The SDK options of `generateText` for the given tools and output mode. */
export type SdkGenerateOptions<TOOLS extends ToolSet, OUTPUT extends AiOutput> = Parameters<
  typeof generateText<TOOLS, AiRuntimeContext, OUTPUT>
>[0];

/**
 * Options of `generate`: the SDK's `generateText` options without the adapter-owned ones, plus
 * `classify`. Everything else (`prompt` / `messages`, `instructions`, `tools`, `toolChoice`,
 * `activeTools`, `toolCallConcurrency`, `stopWhen`, `output`, `toolApproval`, `providerOptions`,
 * `telemetry`, `prepareStep`, callbacks …) is passed to the SDK unchanged (⚑ Q-C07-04, B-LanguageModel-ai01-17).
 */
export type GenerateOptions<TOOLS extends ToolSet, OUTPUT extends AiOutput> = DistributiveOmit<
  SdkGenerateOptions<TOOLS, OUTPUT>,
  AdapterOwnedOption
> &
  ClassifyOption;

/** Value of `generate`: the SDK's own result object, unchanged. */
export type Generated<TOOLS extends ToolSet, OUTPUT extends AiOutput> = GenerateTextResult<TOOLS, AiRuntimeContext, OUTPUT>;

/**
 * One text (or structured-output) generation with its tool rounds, as an op over `generateText`.
 *
 * - Model: `deps.model`. Signal: the op's signal, through an internal controller linked to it.
 *   `maxRetries: 0`: one model request per step (retry with `@better-effect/schedule`).
 * - Value: the SDK result (`text`, `output`, `toolCalls`, `toolResults`, `finishReason`, `usage`,
 *   `responseMessages`, …). Finish reasons are values: `length`, `content-filter`, `error`, `other`
 *   settle `ok` (⚑ D-58).
 * - Typed failure: the SDK rejection, classified by `options.classify ?? toAiFailure`.
 * - Defect: a classifier throw; a defect raised inside a tool built with `opTool` (the whole call is
 *   aborted first, S-ai-14); the SDK's own programming errors (for example a non-object output schema).
 * - Cancellation: caller abort aborts the SDK call and every running `opTool` op; the op rejects with
 *   `signal.reason`; no `AiFailure` is produced for an abort.
 * - Cleanup: none of its own; the op ends after the SDK promise has settled.
 */
export declare function generate<TOOLS extends ToolSet = {}, OUTPUT extends AiOutput = TextOutput>(
  options: GenerateOptions<TOOLS, OUTPUT>,
): NoInfer<Op<Generated<TOOLS, OUTPUT>, AiFailure, ModelDeps>>;

// ─────────────────────────────────────────────────────────────────────────────
// 4. stream (N-C07-05; streams carry no E, ⚑ D-06)
// ─────────────────────────────────────────────────────────────────────────────

/** Options of `stream`: as `generate`, over `streamText`. */
export type StreamOptions<TOOLS extends ToolSet, OUTPUT extends AiOutput> = DistributiveOmit<
  Parameters<typeof streamText<TOOLS, AiRuntimeContext, OUTPUT>>[0],
  AdapterOwnedOption
> &
  ClassifyOption;

/**
 * Value of `stream`: the SDK's full part stream (a `ReadableStream` that is also async-iterable),
 * unchanged, plus the messages to append to the history once it has ended (⚑ Q-B-ai04-09).
 *
 * - Parts arrive in the SDK's order, none added, dropped or reordered (B-LanguageModel-ai01-06).
 * - A failure after the first content part is an in-band `{ type: 'error', error }` part, after which
 *   the stream ends; the consumer raises it with `fail(toAiFailure(part.error))` (⚑ D-06).
 * - `responseMessages` resolves when the stream has ended normally; it rejects with the stream's error
 *   or abort reason otherwise, and a handler is attached so an unread rejection is never reported
 *   as unhandled.
 * - Cancelling the stream (`break`, `return()`, `cancel()`) aborts the SDK call and every running
 *   `opTool` op with one reason.
 */
export type AiStream<TOOLS extends ToolSet, OUTPUT extends AiOutput = TextOutput> = AsyncIterableStream<
  TextStreamPart<TOOLS>
> & {
  readonly responseMessages: Promise<Awaited<StreamTextResult<TOOLS, AiRuntimeContext, OUTPUT>["responseMessages"]>>;
};

/**
 * A streamed generation as an op over `streamText`.
 *
 * - The op settles once the first content part (any part other than `start` / `start-step`) is
 *   available, or the stream has ended. If that part is an `error` part, the op settles `failure`
 *   with the classified error and the stream is cancelled; otherwise it settles `ok` with the stream,
 *   which replays the buffered lifecycle parts first (⚑ Q-B-ai01-01, ⚑ Q-API-ai-04).
 * - After the op has settled, the stream stays bound to the signal of the run that called it: when
 *   that signal aborts, the stream errors with `signal.reason` and the SDK call is aborted.
 * - Same model, retries, classifier and defect rules as `generate`.
 */
export declare function stream<TOOLS extends ToolSet = {}, OUTPUT extends AiOutput = TextOutput>(
  options: StreamOptions<TOOLS, OUTPUT>,
): Op<AiStream<TOOLS, OUTPUT>, AiFailure, ModelDeps>;

// ─────────────────────────────────────────────────────────────────────────────
// 5. embed (N-C07-02)
// ─────────────────────────────────────────────────────────────────────────────

/** Options of `embed`: the SDK's `embedMany` options without `values` and the adapter-owned ones. */
export type EmbedOptions = DistributiveOmit<Parameters<typeof embedMany>[0], AdapterOwnedOption | "values"> & ClassifyOption;

/** Value of `embed`: one vector per input value, in input order, and the token usage. */
export interface Embeddings {
  readonly embeddings: readonly Embedding[];
  readonly usage: EmbeddingModelUsage;
}

/**
 * Embeds an array of values in one model call (an array of one is the single case).
 *
 * - `embed([])` settles `ok` with no vectors and `usage.tokens` undefined, without calling the model
 *   (⚑ Q-B-ai01-03).
 * - Fewer or more vectors than values: typed failure `AiInvalidOutput { text: undefined }`; vectors are
 *   never padded or cut (⚑ Q-B-ai01-04).
 * - Model, signal, retries, classifier and abort rules as `generate`. The SDK may split a large input
 *   into several requests itself; that is library-owned.
 * - Coalescing single embeds across callers is `batch` from `@better-effect/cache` (⚑ Q-C11-02).
 */
export declare function embed(values: readonly string[], options?: EmbedOptions): Op<Embeddings, AiFailure, EmbedderDeps>;

// ─────────────────────────────────────────────────────────────────────────────
// 6. opTool (N-C07-04, ⚑ D-58 / Q-C07-04)
// ─────────────────────────────────────────────────────────────────────────────

/** What a tool op knows about the call it serves (⚑ Q-B-ai01-08, spelled as a factory argument). */
export interface ToolCall {
  /** The SDK's id of this tool call. Two concurrent calls of one tool get different ids. */
  readonly toolCallId: string;
  /** The messages sent to the model for the step that produced this call (no system prompt). */
  readonly messages: readonly ModelMessage[];
}

/** Model-facing content a `toModelOutput` returns (the SDK's tool-result output union). */
export type ToolModelOutput = Awaited<ReturnType<NonNullable<Tool<any, any>["toModelOutput"]>>>;

/**
 * Exhaustive renderers for the declared failures of a tool op: one function per `name` of `E`, each
 * returning the text the model sees. A missing tag and an unknown key are compile errors.
 */
export type FailureTexts<E> = { readonly [T in NameOf<E>]: (failure: Extract<E, { readonly name: T }>) => string };

/** Keys of `F` that are not tags of `E`, each mapped to `never` so that an extra key fails `tsc`. */
export type NoExtraTags<F, E> = { readonly [K in Exclude<keyof F, NameOf<E>>]: never };

/** `deps` is required exactly when the op needs some. */
export type DepsOption<R> = {} extends R ? { readonly deps?: R } : { readonly deps: R };

/** `failures` is required exactly when the op declares failures. */
export type FailuresOption<E, F> = [E] extends [never]
  ? { readonly failures?: { readonly [tag: string]: never } }
  : { readonly failures: F & NoExtraTags<F, E> };

/** Second argument of `opTool`. */
export type OpToolOptions<E, R, F> = DepsOption<R> & FailuresOption<E, F>;

/**
 * What a declared failure becomes in `toolResults[i].output` (a data union member, so `kind`, ⚑ D-29).
 * The model sees only `text`, as an `error-text` tool result.
 */
export interface ToolFailureOutput {
  readonly kind: "failure";
  readonly tag: string;
  readonly text: string;
}

/**
 * Configuration of `opTool`. Every field except `op` is the SDK tool field of the same name and is
 * passed through unchanged (identity-equal for functions, B-Tool-ai04-14, B-Tool-ai04-18); the config
 * object is never mutated.
 */
export interface OpToolConfig<I, O, E, R> {
  readonly description?: string;
  /** Deprecated by the SDK in favour of provider metadata; still passed through. */
  readonly title?: string;
  /**
   * Any schema the SDK accepts: a Standard Schema that also carries JSON Schema
   * (`toStandardJsonSchema(v.object({ … }))`), or the SDK's `jsonSchema({ … })` (input then typed by
   * that call, often `unknown`, ⚑ Q-B-ai04-07). Optional: default is an object schema with no
   * properties, and the op receives `{}` (⚑ Q-B-ai04-06). The op receives the validator's OUTPUT
   * (transforms applied; verified on `ai` 7.0.184, Q-B-ai04-01).
   */
  readonly inputSchema?: FlexibleSchema<I>;
  /** Checked by `opTool` against the success value before it is returned; a mismatch is a defect. */
  readonly outputSchema?: FlexibleSchema<O>;
  /** Builds the op for one call. Called once per tool call, never at build time. */
  readonly op: (input: I, call: ToolCall) => Op<O, E, R>;
  /** Model-facing content of a SUCCESS value; never called for a rendered failure (⚑ Q-B-ai04-03). */
  readonly toModelOutput?: (options: {
    readonly toolCallId: string;
    readonly input: I;
    readonly output: O;
  }) => ToolModelOutput | PromiseLike<ToolModelOutput>;
  readonly strict?: boolean;
  /**
   * Passed through. `ai` 7 marks this field deprecated in favour of the call-level `toolApproval`
   * option of `generate` / `stream`, which is the recommended spelling (⚑ Q-API-ai-06).
   */
  readonly needsApproval?: boolean | ((input: I, options: { readonly toolCallId: string; readonly messages: ModelMessage[] }) => boolean | PromiseLike<boolean>);
  readonly inputExamples?: ReadonlyArray<{ readonly input: I }>;
  readonly providerOptions?: Tool<any, any>["providerOptions"];
}

/**
 * Turns an op into an SDK tool (N-C07-04). The returned object is a plain SDK tool and can be used
 * with this package's `generate` / `stream` or with the SDK directly.
 *
 * Per tool call (rules S-ai-10..S-ai-16):
 * - The SDK validates the input first; invalid input never reaches the op (SDK default: a tool-error
 *   is reported to the model and the run continues, ⚑ Q-B-ai01-10).
 * - `config.op(input, call)` is run with `options.deps` and a signal that is the SDK's `abortSignal`
 *   (linked to the call's signal).
 * - `ok`: the value is checked against `outputSchema` (if any) and for JSON-safety; it becomes the
 *   tool output. A violation is a defect (⚑ Q-B-ai01-12). `undefined` reaches the model as JSON `null`.
 * - Declared failure: `failures[name](failure)` gives the text; the tool output is a `ToolFailureOutput`
 *   and the model sees that text; the run continues and never becomes an `AiFailure` (⚑ D-58 option a).
 *   A failure whose tag has no entry at runtime (or no `name`) is a defect.
 * - Defect (a throw, a renderer throw, an output check): inside this package's `generate` / `stream`
 *   the whole call is aborted and that op rejects with the original thrown value; the text never
 *   reaches the model (⚑ D-58 option a, S-ai-15). Used with the SDK directly, `execute` throws
 *   `new Error('Internal error', { cause: defect })`, so the SDK's tool-error part carries the original
 *   as `cause` and the model sees only "Internal error" (⚑ Q-API-ai-08).
 * - Abort: the op settles `aborted`; its cleanup runs once; nothing is sent for it.
 * Never mutates `config`; builds no state shared between calls.
 *
 * Two overloads: an op that declares no failures and needs no deps may omit the options (its tool
 * output is then exactly `O`); every other op passes `{ deps, failures }`.
 */
export declare function opTool<I, O>(config: OpToolConfig<I, O, never, {}>, options?: OpToolOptions<never, {}, {}>): Tool<I, O>;
export declare function opTool<I, O, E, R, F extends FailureTexts<E> = FailureTexts<E>>(
  config: OpToolConfig<I, O, E, R>,
  options: OpToolOptions<E, R, F>,
): Tool<I, O | ToolFailureOutput>;
