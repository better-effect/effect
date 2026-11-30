// Examples of the @better-effect/config API spec (config.md §6). Type-checked with the same tsc
// command as config.d.ts (scripts/api-streamconfig/tc/tsconfig.config.json; real valibot 1.5.0).
// In the spec the imports read "@better-effect/core", "@better-effect/config",
// "@better-effect/config/fs" and "valibot". Any Standard Schema validator works.

import { op, orElse, recover, run } from "./core.js";
import { config, envSource, dirSource, jsonSource, redacted, reveal, secret, ConfigError } from "./config.js";
import type { EnvRecord, Redacted, SourceFunction } from "./config.js";
import * as v from "valibot";

// #region ex1
// 1. Typed config from the environment, loaded once at the composition root.
const Port = v.pipe(v.string(), v.transform(Number), v.integer(), v.minValue(1), v.maxValue(65_535));
const AppConfig = v.object({
  port: v.optional(Port, "8080"),
  database: v.object({ url: v.pipe(v.string(), v.url(), v.transform((s) => redacted(s, { label: "database.url" }))), poolMax: v.optional(v.pipe(v.string(), v.transform(Number), v.integer()), "10") }),
  logLevel: v.optional(v.picklist(["debug", "info", "warn", "error"]), "info"),
});
export type AppConfig = v.InferOutput<typeof AppConfig>;

// APP__PORT, APP__DATABASE__URL, APP__DATABASE__POOL_MAX, APP__LOG_LEVEL
export const loadAppConfig = (env: EnvRecord) =>
  config(AppConfig, envSource(env, { prefix: "APP", separator: "__", constantCase: true }), { secrets: [["database", "url"]] });

export async function main(env: EnvRecord) {
  const loaded = await run(loadAppConfig(env)); // never rejects (DL-27)
  if (loaded.kind !== "ok") {
    // a ConfigError lists every problem; the process-main recipe prints it and sets the exit code
    console.error(loaded.kind === "failure" ? loaded.error.message : loaded);
    return undefined;
  }
  const cfg = loaded.value;
  return { port: cfg.port, connect: () => reveal(cfg.database.url) };
}
// #endregion ex1

// #region ex2
// 2. Layering is a spread of loaded records (the later layer wins per top-level key).
export const layered = (env: EnvRecord): SourceFunction => async (signal) => ({
  ...(await jsonSource("./config.json")(signal)),
  ...(await envSource(env, { separator: "__" })(signal)),
});
export const loadLayered = (env: EnvRecord) => config(AppConfig, layered(env));
// #endregion ex2

// #region ex3
// 3. Mounted secrets (one file per value) next to plain env values.
const Mounted = v.object({ apiKey: v.pipe(v.string(), v.minLength(20), v.transform((s) => redacted(s, { label: "apiKey" }))), region: v.string() });
export const loadMounted = (env: EnvRecord) =>
  config(Mounted, async (signal) => ({
    ...(await dirSource("/var/run/secrets/app", { include: ["apiKey"] })(signal)),
    region: env.REGION,
  }), { secrets: [["apiKey"]] });

// A standalone secret (top level): validate one token with any validator.
export const ApiToken = secret(v.pipe(v.string(), v.minLength(20)), { label: "api token" });
// #endregion ex3

// #region ex4
// 4. Recovering: fall back to defaults only when the whole source is unusable; report everything else.
const Flags = v.object({ beta: v.optional(v.picklist(["on", "off"]), "off") });
export const loadFlags = (flagsUrl: string) => {
  const remote: SourceFunction = async (signal) => (await fetch(flagsUrl, { signal })).json() as Promise<Record<string, unknown>>;
  return orElse(config(Flags, remote), (e) =>
    e.issues.length === 1 && e.cause !== undefined ? { beta: "off" as const } : op<{ errors: ConfigError }>("remote")(async ({ fail }) => fail(e)),
  );
};
// #endregion ex4

// #region ex5
// 5. Secrets outside config: wrap at the edge, reveal at the last moment.
const SENSITIVE = new Set(["authorization", "cookie", "set-cookie", "x-api-key"]);
export const loggableHeaders = (h: Headers): Record<string, string | Redacted> => {
  const out: Record<string, string | Redacted> = {};
  h.forEach((val, k) => { out[k] = SENSITIVE.has(k.toLowerCase()) ? redacted(val, { label: k }) : val; });
  return out;
};

export const callApi = (token: Redacted, url: string) =>
  op("callApi")(async ({ signal }) => (await fetch(url, { signal, headers: { authorization: `Bearer ${reveal(token)}` } })).status);
// #endregion ex5

// #region ex6
// 6. Coercion is the validator's job: a boolean-from-text recipe (docs recipe, not an export; ⚑ D-51).
const BoolText = v.pipe(
  v.string(),
  v.toLowerCase(),
  v.picklist(["true", "yes", "on", "1", "y", "false", "no", "off", "0", "n"], "expected one of true/yes/on/1/y or false/no/off/0/n"),
  v.transform((s) => ["true", "yes", "on", "1", "y"].includes(s)),
);
export const loadDebug = (env: EnvRecord) =>
  recover(config(v.object({ DEBUG: v.optional(BoolText, "false") }), envSource(env)), {
    ConfigError: (e) => {
      console.error(e.message); // path and expectation; never the rejected text (⚑ D-32)
      return { DEBUG: false };
    },
  });

export const check = (env: EnvRecord) => run(loadDebug(env));
// #endregion ex6
