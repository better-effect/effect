/**
 * @better-effect/adapter-node — public type surface (API spec, phase 2 step 2).
 *
 * Superseded by DL-05 → recipe (29 Nov 2026): no `@better-effect/adapter-*` package ships.
 * These declarations are the draft of a user-owned recipe: R-15 Process main (Node, Bun, Deno), `airlocks/main.ts`; plus R-09 File-system errors, `airlocks/fs.ts`, R-10 Running a command, `airlocks/process.ts`, R-11 Sockets as Web Streams, `airlocks/socket.ts`
 * (phase3/recipes-plan.md §2). They still type-check against core after the propagation pass
 * (DL-27, DL-28, DL-29, DL-32).
 *
 * Status: specification, not an implementation. Every place marked ⚑ uses a recommended
 * answer from R5 (reconcile/R5-decision-list.md) or a behaviour-batch assumption that is
 * NOT decided. Clean room (ST-46): written from the better-effect design docs, the conversion
 * ledgers and the behaviour spec only. Erasable syntax only (C-09): ambient declarations,
 * no enums, no namespaces, no parameter properties.
 *
 * The package is the process entry point for Node, Bun and Deno (⚑ D-25 / Q-C33-01, Q-U-P02-27):
 * one function, `runMain`, plus its named defaults (CC-15). Nothing else ships here: file-system
 * errors, a process helper and a WebSocket bridge are recipes (⚑ D-14 / Q-C09-03, Q-C30-01;
 * ⚑ D-45 / Q-C30-02), see adapter-node.md §6.
 *
 * Runtime exports: 2 (`runMain`, `RUN_MAIN_DEFAULTS`). Budget: 1 function (⚑ D-14 / D-25
 * "runMain only") + 1 named-defaults constant (CC-15) = 2 (⚑ Q-API-adapter-node-02).
 * Type-only exports: 6 (do not count, ⚑ D-36).
 *
 * Runtime floor: Node ≥ 24 and the Bun and Deno versions that parse `using` (D-13 decided, DL-36).
 * Platform APIs used by an implementation: `node:process` (`on`, `off`, `exitCode`, `exit`,
 * `stderr`) and `node:os` (`constants.signals`), which Bun and Deno also provide.
 * In the published package the core import reads `"@better-effect/core"`; here it is the
 * sibling spec file.
 */
import type { Op, Result } from "./core.js";

// ─────────────────────────────────────────────────────────────────────────────
// 0. Named defaults (CC-15)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Every default of `runMain`, by name. Values marked "proposed" are not decided.
 *
 * - `signals`: the process signals that start a graceful shutdown (⚑ D-25: SIGINT and SIGTERM).
 * - `exitTimeoutMs`: upper bound for `onShutdown`, in ms (⚑ Q-B-misc01-02; 5 000 as assumed by
 *   B-OtlpExporter-misc01-03, not decided).
 * - `failureExitCode`: exit code for a typed failure, a defect, or an abort that no signal
 *   caused (⚑ D-25 / Q-U-P02-26: 1).
 * - `signalExitBase`: an abort caused by a signal exits with `signalExitBase` + the signal's
 *   number from `os.constants.signals` (⚑ D-25: 128, so SIGINT → 130, SIGTERM → 143).
 */
export declare const RUN_MAIN_DEFAULTS: {
  readonly signals: readonly ["SIGINT", "SIGTERM"];
  readonly exitTimeoutMs: 5000;
  readonly failureExitCode: 1;
  readonly signalExitBase: 128;
};

// ─────────────────────────────────────────────────────────────────────────────
// 1. Types
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Signals `runMain` can listen for. A string union rather than `NodeJS.Signals`, so the
 * declarations need no `@types/node` (Bun and Deno users included). SIGBREAK is the Windows
 * console break; SIGTERM is never delivered on Windows (platform fact, see adapter-node.md §9).
 */
export type ShutdownSignal = "SIGINT" | "SIGTERM" | "SIGHUP" | "SIGQUIT" | "SIGBREAK";

/** What `runMain` knows about the end of the run besides the outcome. */
export interface ExitInfo {
  /** The first listened-for signal received while the op ran, or `undefined`. */
  readonly signal: ShutdownSignal | undefined;
  /**
   * The exit code `runMain` would use without an `exitCode` option:
   * 0 for `ok`; `signalExitBase` + signal number for `aborted` after a signal;
   * `failureExitCode` otherwise.
   */
  readonly defaultCode: number;
}

/** Argument of `onShutdown` (the process-main callback; renamed from the earlier `onExit` by DL-55, so that `onExit` names only the scope option). */
export interface ExitContext<A, E> {
  /** How the op ended (same object that `exitCode` and `report` received). */
  readonly outcome: Result<A, E>;
  /** The exit code that will be set. */
  readonly code: number;
  /**
   * Aborts when `exitTimeoutMs` has passed (reason: a `DOMException` named `TimeoutError`).
   * Pass it to anything `onShutdown` waits on, such as an exporter's flush, so the wait can end.
   */
  readonly signal: AbortSignal;
}

/**
 * Options of `runMain` (⚑ D-25 / Q-U-P02-26 named `exitCode` and a cleanup callback, which is `onShutdown` since DL-55; `report` and
 * `exitTimeoutMs` are added here: ⚑ Q-API-adapter-node-01, Q-B-misc01-02; `signals` is
 * ⚑ Q-API-adapter-node-03). All optional.
 */
export interface RunMainOptions<A, E> {
  /**
   * Maps the end of the run to an exit code (⚑ D-25, D-35 / Q-C11-04: codes are chosen at the
   * edge, never carried on errors). Return `undefined` to keep `info.defaultCode`.
   * A throw, or a value that is not an integer from 0 to 255, is reported to stderr and the
   * default code is used.
   */
  readonly exitCode?: (outcome: Result<A, E>, info: ExitInfo) => number | undefined;
  /**
   * How the end of the run is printed. Default `true`: a typed failure or a defect (with its
   * `errors` list) is written once to stderr; `ok` and a signal-caused abort print nothing.
   * `false`: print nothing (the app reports elsewhere, C11:217/218). A function replaces the
   * default printer; a throw from it is written to stderr and changes nothing else.
   * ⚑ Q-API-adapter-node-01 (P03 page option name, not in R5).
   */
  readonly report?: boolean | ((outcome: Result<A, E>, info: ExitInfo) => void);
  /**
   * Last step before the exit code is set: flush telemetry, close a log file
   * (`onShutdown: () => sdk.shutdown()`). Runs once, after the op has settled and the deps have
   * been disposed, whatever the outcome (⚑ D-25 / Q-C24-01). Bounded by `exitTimeoutMs`.
   * A throw or rejection is written to stderr and turns an exit code of 0 into `failureExitCode`.
   */
  readonly onShutdown?: (exit: ExitContext<A, E>) => void | PromiseLike<void>;
  /**
   * Ms that `runMain` waits for `onShutdown`. Default `RUN_MAIN_DEFAULTS.exitTimeoutMs`.
   * After it, `ExitContext.signal` aborts and `runMain` goes on without waiting further.
   * ⚑ Q-B-misc01-02 (option name and default 5 000 assumed by the batch, not decided).
   */
  readonly exitTimeoutMs?: number;
  /** Signals that start a graceful shutdown. Default `RUN_MAIN_DEFAULTS.signals`. ⚑ Q-API-adapter-node-03. */
  readonly signals?: readonly ShutdownSignal[];
}

/** Arguments of `runMain` after the op: deps may be omitted when the op requires none. */
export type RunMainArgs<A, E, R> = {} extends R
  ? [deps?: R, options?: RunMainOptions<A, E>]
  : [deps: R, options?: RunMainOptions<A, E>];

// ─────────────────────────────────────────────────────────────────────────────
// 2. runMain
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Runs an op as the whole program: the one process entry point for Node, Bun and Deno
 * (⚑ D-25 / Q-C33-01, Q-U-P02-27).
 *
 *     await runMain(main, deps, { onShutdown: () => sdk.shutdown() });
 *
 * Order of events (S-node-01 … S-node-12):
 * 1. Listeners for `signals` are installed; a root `AbortController` is created.
 * 2. The op runs once: `op(deps, { signal: root.signal })`.
 * 3. The first listened-for signal aborts the root signal with a `DOMException` named
 *    `AbortError` whose message names the signal. The op winds down through its own cleanup
 *    while the deps are still alive (⚑ D-25 / Q-B-coreconc02-09). A second signal ends the
 *    process at once with that signal's code (⚑ Q-API-adapter-node-04).
 * 4. When the op has settled, its `Result` is reported (`report`).
 * 5. The deps are disposed if they are `AsyncDisposable` or `Disposable` (for example from
 *    `@better-effect/wire`). A disposal error is reported and turns exit code 0 into
 *    `failureExitCode` (⚑ Q-API-adapter-node-05).
 * 6. `onShutdown` runs, bounded by `exitTimeoutMs`.
 * 7. `process.exitCode` is set, the signal listeners are removed, and the returned promise
 *    resolves to the code. `runMain` never calls `process.exit` on this path, so buffered
 *    stdout and stderr are written out (⚑ Q-API-adapter-node-06).
 *
 * The returned promise never rejects. Exit codes (⚑ D-25 / Q-U-P02-26): 0 for `ok`;
 * 128 + signal number for `aborted` after a signal (130 for SIGINT, 143 for SIGTERM);
 * 1 for a typed failure, a defect, or an abort no signal caused. `exitCode` overrides them.
 *
 * Not handled here: uncaught exceptions and unhandled rejections outside the op (the runtime's
 * default stays: the process ends with its own code), browser page lifecycle (`run` with a
 * controller aborted on `pagehide`), serverless hosts (`@better-effect/adapter-lambda`,
 * `@better-effect/adapter-workers`).
 */
export declare function runMain<A, E, R>(op: Op<A, E, R>, ...args: RunMainArgs<A, E, R>): Promise<number>;
