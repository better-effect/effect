// @better-effect/adapter-node — examples and recipes (API spec, phase 2 step 2).
// Type-checked with @types/node 24.19.4 and @opentelemetry/sdk-node 0.301.2 (see adapter-node.md §3).
// Clean room (ST-46): written for better-effect. Recipes (§6.4–6.6) are docs, not exports (⚑ D-14).
import { createServer } from "node:http";
import { readFile, mkdir } from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { NodeSDK } from "@opentelemetry/sdk-node";
import { NamedError, airlock, op, run, type Op, type Result } from "./core.js";
import { wire } from "./wire.js";
import { runMain } from "./adapter-node.js";

declare function openDb(url: string): Promise<Db & AsyncDisposable>;
interface Db {
  query(sql: string, signal: AbortSignal): Promise<unknown[]>;
}

// ── 6.1 A batch job: wired deps, telemetry flushed at exit ────────────────────
class ConfigInvalid extends NamedError("ConfigInvalid")<{ key: string }> {}

const sdk = new NodeSDK({});
sdk.start();

const nightly = op<{ errors: ConfigInvalid; deps: { db: Db } }>("nightly")(async ({ deps, fail, signal }) => {
  const url = process.env.REPORT_URL;
  if (!url) return fail(new ConfigInvalid({ key: "REPORT_URL" }));
  const rows = await deps.db.query("select * from orders where day = current_date", signal);
  return rows.length;
});

export async function batchMain(): Promise<number> {
  const app = wire({ db: () => openDb(process.env.DB_URL ?? "") }); // lazy (DL-32): nothing built yet
  const built = await run(app); // a batch job needs its deps at once; `run` never rejects (DL-27)
  if (built.kind !== "ok") return 1;
  // SIGINT/SIGTERM abort the run; after the op has settled, onShutdown closes the wiring (reverse order) and the SDK.
  return runMain(nightly, built.value, { onShutdown: async () => { await app[Symbol.asyncDispose](); await sdk.shutdown(); } });
}

// ── 6.2 A server that runs until a signal ─────────────────────────────────────
const serveHttp = op("serveHttp")(async ({ signal }) => {
  const server = createServer((_req, res) => res.end("ok"));
  await new Promise<void>((resolve) => server.listen(8080, resolve));
  await new Promise<void>((resolve) => signal.addEventListener("abort", () => resolve(), { once: true }));
  // Graceful close: stop accepting, let open requests finish.
  await new Promise<void>((resolve, reject) => server.close((e) => (e ? reject(e) : resolve())));
  return "closed";
});

export const serverMain = (): Promise<number> => runMain(serveHttp);

// ── 6.3 Exit codes chosen at the edge (⚑ D-35 / Q-C11-04) ─────────────────────
class NotFound extends NamedError("NotFound")<{ id: string }> {}
type CliFailure = ConfigInvalid | NotFound;

const codes = { ConfigInvalid: 78, NotFound: 2 } as const satisfies Record<CliFailure["name"], number>;

declare const cli: Op<void, CliFailure, {}>;

export const cliMain = (): Promise<number> =>
  runMain(cli, {}, {
    exitCode: (o: Result<void, CliFailure>) => (o.kind === "failure" ? codes[o.error.name] : undefined),
    report: (o) => {
      if (o.kind === "failure") process.stderr.write(`${o.error.message}\n`);
      else if (o.kind === "defect") process.stderr.write("internal error\n");
    },
  });

// ── 6.4 Recipe: file-system errors as flat NamedError failures (⚑ D-14 / Q-C09-03) ──
type FsFields = { method: string; path: string; code: string; cause: unknown };
export class FsNotFound extends NamedError("FsNotFound")<FsFields> {}
export class FsAlreadyExists extends NamedError("FsAlreadyExists")<FsFields> {}
export class FsBadResource extends NamedError("FsBadResource")<FsFields> {}
export class FsPermissionDenied extends NamedError("FsPermissionDenied")<FsFields> {}
export class FsError extends NamedError("FsError")<FsFields> {}
export type FsFailure = FsNotFound | FsAlreadyExists | FsBadResource | FsPermissionDenied | FsError;

/** Node errors carry a string `code`; anything else is not a file-system failure, so it is rethrown (a defect). */
export const toFsFailure =
  (method: string, path: string) =>
  (cause: unknown): FsFailure => {
    const raw: unknown = cause instanceof Error ? (cause as Error & { code?: unknown }).code : undefined;
    if (typeof raw !== "string") throw cause;
    const code = raw;
    const f = { method, path, code, cause };
    switch (code) {
      case "ENOENT": return new FsNotFound(f);
      case "EEXIST": return new FsAlreadyExists(f);
      case "ENOTDIR": case "EISDIR": return new FsBadResource(f);
      case "EACCES": case "EPERM": return new FsPermissionDenied(f);
      default: return new FsError(f);
    }
  };

export const readText = (path: string): Op<string, FsFailure, {}> =>
  airlock({ classify: toFsFailure("readFile", path) })((signal) => readFile(path, { encoding: "utf8", signal }));

export const ensureDir = (path: string): Op<string | undefined, FsFailure, {}> =>
  airlock({ classify: toFsFailure("mkdir", path) })(() => mkdir(path, { recursive: true }));

// ── 6.5 Recipe: run a command (⚑ D-14 / Q-C30-01) ─────────────────────────────
export class CommandFailed extends NamedError("CommandFailed")<{ file: string; exitCode: number | null; stderr: string; cause: unknown }> {}

const execFileAsync = promisify(execFile);

export const exec = (file: string, args: readonly string[]): Op<{ stdout: string; stderr: string }, CommandFailed, {}> =>
  airlock({
    classify: (cause) => {
      // An abort never reaches this classifier: the airlock ends with signal.reason first (S-core-35).
      const e = cause as { code?: unknown; stderr?: unknown };
      return new CommandFailed({ file, exitCode: typeof e.code === "number" ? e.code : null, stderr: String(e.stderr ?? ""), cause });
    },
  })((signal) => execFileAsync(file, args, { signal, encoding: "utf8" }));

// ── 6.6 Recipe: a WebSocket as a pair of Web Streams (⚑ D-45 / Q-C30-02) ──────
export function socketStreams(ws: WebSocket, signal: AbortSignal): {
  readable: ReadableStream<string | ArrayBuffer>;
  writable: WritableStream<string | ArrayBuffer>;
} {
  const readable = new ReadableStream<string | ArrayBuffer>({
    start(controller) {
      ws.binaryType = "arraybuffer";
      ws.addEventListener("message", (e: MessageEvent) => controller.enqueue(e.data as string | ArrayBuffer));
      ws.addEventListener("close", () => controller.close(), { once: true });
      ws.addEventListener("error", () => controller.error(new Error("WebSocket error")), { once: true });
      signal.addEventListener("abort", () => ws.close(1000), { once: true });
    },
    cancel() {
      ws.close(1000);
    },
  });
  const writable = new WritableStream<string | ArrayBuffer>({
    write: (chunk) => ws.send(chunk),
    close: () => ws.close(1000),
  });
  return { readable, writable };
}
