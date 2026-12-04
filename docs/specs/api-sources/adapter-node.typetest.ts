// @better-effect/adapter-node — compile-time fixtures. Each `@ts-expect-error` pins a rejected use.
import { op, NamedError, type Op } from "./core.js";
import { runMain, RUN_MAIN_DEFAULTS, type ExitInfo } from "./adapter-node.js";

class Boom extends NamedError("Boom")<{ n: number }> {}
declare const noDeps: Op<number, Boom, {}>;
declare const needsDb: Op<string, never, { db: { url: string } }>;

// Deps may be omitted when none are required.
const p1: Promise<number> = runMain(noDeps);
void p1;
runMain(noDeps, {}, { exitTimeoutMs: 1000 });

// Deps are required when the op declares them.
// @ts-expect-error missing deps
runMain(needsDb);
// @ts-expect-error wrong deps type
runMain(needsDb, { db: { url: 1 } });
runMain(needsDb, { db: { url: "x" } });

// `exitCode` sees the op's outcome type; `undefined` keeps the default.
runMain(noDeps, {}, {
  exitCode: (o, info: ExitInfo) => (o.kind === "failure" ? 10 + o.error.n : o.kind === "ok" ? o.value * 0 : info.defaultCode),
});
// @ts-expect-error exitCode must return a number or undefined
runMain(noDeps, {}, { exitCode: () => "1" });
// @ts-expect-error the failure type is Boom, which has no `id`
runMain(noDeps, {}, { exitCode: (o) => (o.kind === "failure" ? o.error.id : 0) });

// `report` is a boolean or a printer; `onShutdown` may ignore its argument (the R5 D-25 shape; named `onShutdown` since DL-55).
runMain(noDeps, {}, { report: false, onShutdown: () => Promise.resolve() });
runMain(noDeps, {}, { onShutdown: ({ code, signal }) => void [code, signal.aborted] });
// @ts-expect-error report takes no string
runMain(noDeps, {}, { report: "quiet" });

// Signals are a closed list.
runMain(noDeps, {}, { signals: ["SIGTERM", "SIGHUP"] });
// @ts-expect-error SIGKILL cannot be listened for
runMain(noDeps, {}, { signals: ["SIGKILL"] });

// Named defaults are literal types.
const t: 5000 = RUN_MAIN_DEFAULTS.exitTimeoutMs;
void t;

// A plain op with no spec runs with no deps.
runMain(op("t")(async () => 1));
