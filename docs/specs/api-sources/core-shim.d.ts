/**
 * @better-effect/core/shim — a separate entry of the core package (DL-62, Q-P3-32 closed).
 *
 * Status: specification, not an implementation. Clean room (ST-46). Erasable syntax only (C-09).
 *
 * A side-effect module: `import '@better-effect/core/shim'` as the first import of the entry file.
 * It installs our own implementations of the platform features core requires and the host
 * lacks, and leaves a feature the host already has untouched. Own code, no dependency.
 *
 * What it installs when missing:
 * - `AbortController` and `AbortSignal` (with `aborted`, `reason`, `throwIfAborted()`,
 *   `addEventListener('abort', …)`, and the statics `AbortSignal.abort()`, `AbortSignal.timeout()`,
 *   `AbortSignal.any()`).
 *
 * Where it is needed today (runtime matrix, measured 30 Nov): Fastly Compute (js-compute 4.4.1
 * has neither class). Akamai EdgeWorkers is desk research, limited tier (DL-44). `better-effect init`
 * adds the import on Fastly and Akamai targets. Node 24, Bun, Deno, workerd and the three
 * browser engines need no shim; importing it there does nothing.
 *
 * What the shim cannot do: a host call that takes no signal cannot be cancelled by it; the
 * shimmed signal only tells our own code and airlocks to stop.
 *
 * Runtime exports: 0. The one type below is for tests and diagnostics.
 * ⚑ Q-API-core-19 (new, open): does the shim also cover the async-iterable `ReadableStream`
 *   that `@better-effect/stream` needs on Fastly (matrix gap G-13), or is that a second entry?
 */

/** Names of the platform features this entry can install. */
export type ShimmedFeature = "AbortController" | "AbortSignal";

export {};
