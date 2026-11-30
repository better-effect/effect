// Compile-time fixtures of the @better-effect/config API spec (config.md §3).
// Each `@ts-expect-error` must be needed; tsc fails if one is unused.
import { op } from "./core.js";
import type { Op } from "./core.js";
import { config, envSource, redacted, reveal, isRedacted, secret, ConfigError } from "./config.js";
import type { Redacted, SourceFunction } from "./config.js";
import * as v from "valibot";

type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
const assert = <T extends true>(_: T): void => {};

const Port = v.pipe(v.string(), v.transform(Number), v.integer(), v.minValue(1), v.maxValue(65_535));
const AppConfig = v.object({ PORT: Port, DATABASE_URL: v.pipe(v.string(), v.url(), v.transform((s) => redacted(s))) });

// 1. The op's value is the validator's output; the only failure is ConfigError; no deps.
const load = config(AppConfig, envSource({ PORT: "8080", DATABASE_URL: "postgres://x" }), { secrets: [["DATABASE_URL"]] });
assert<Equal<typeof load, Op<{ PORT: number; DATABASE_URL: Redacted<string> }, ConfigError, {}>>>(true);

// 2. A secret is not a string: it has to be revealed on purpose.
export const useIt = op<{ errors: ConfigError }>("useIt")(async ({ use }) => {
  const cfg = await use(load);
  // @ts-expect-error Redacted<string> is not a string
  const leaked: string = cfg.DATABASE_URL;
  const url: string = reveal(cfg.DATABASE_URL);
  return [leaked, url];
});

// 3. reveal keeps the wrapped type; wrappers of different types do not mix.
const n = redacted(42, { label: "pin" });
assert<Equal<ReturnType<typeof reveal<number>>, number>>(true);
// @ts-expect-error Redacted<number> is not Redacted<string>
const s: Redacted<string> = n;
void s;

// 4. isRedacted narrows unknown values.
declare const x: unknown;
if (isRedacted(x)) assert<Equal<typeof x, Redacted<unknown>>>(true);

// 5. A body that does not declare ConfigError cannot use a config op.
export const bad = op("bad")(async ({ use }) => {
  // @ts-expect-error ConfigError is not declared
  return use(load);
});

// 6. A hand-written source function (with the optional key hint) is a source.
const custom: SourceFunction = Object.assign(async (signal: AbortSignal) => ({ PORT: signal.aborted ? "1" : "2" }), {
  keyOf: (path: readonly PropertyKey[]) => path.join("."),
});
const fromCustom = config(v.object({ PORT: Port }), custom);
assert<Equal<typeof fromCustom, Op<{ PORT: number }, ConfigError, {}>>>(true);

// 7. secret(schema) is a Standard Schema whose output is Redacted (top level, or under validators that nest Standard Schemas).
const Token = secret(v.pipe(v.string(), v.minLength(20)), { label: "token" });
const loadToken = config(v.object({}), {}); void loadToken;
assert<Equal<NonNullable<(typeof Token)["~standard"]["types"]>["output"], Redacted<string>>>(true);

// 8. A record source must be an object, not a string.
// @ts-expect-error a string is not a config source
config(AppConfig, "PORT=1");
