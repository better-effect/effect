> Synced from Google Drive (master) on 2026-12-12; do not edit here — edit on Drive.

# G4. Glossary (arc42 12)

Merged 30 Nov 2026 (evening): the base glossary of 28 Nov and every entry of "G4 Glossary additions" (29–30 Nov, including the late-afternoon DL-81 to DL-83 entries) in one alphabetical table; 1 Dec: ten entries added for the decisions DL-84 to DL-125 and the flagged `join`, `onExit`, `scope / spawn` and `settle` rows corrected (H10 §6). Where an addition changed a base entry, the entry says so. Rule (inherited from Zephyr G4): one meaning per term; nouns name things, verbs name actions; one word is never both.

| Term | Meaning | Effect equivalent | Source |
|---|---|---|---|
| `@better-effect/cli` | `init`, `upgrade`, `eject`; sets up the user's AI harness and runs migrations (DL-31) | — | review part 2 |
| `@better-effect/core/shim` | A separate entry that adds AbortController and AbortSignal on runtimes without them (Fastly, Akamai). Core checks platform features on first use (DL-62) | — | review part 3, pass 4 |
| `@better-effect/kit` | Umbrella package (working name): one install, subpath exports per package (DL-30) | — | review part 2 |
| abandonAfter | Option of `scope(fn, { abandonAfter: ms })`: the most a scope waits for children that ignore the abort signal. Default: wait forever. Required by lint (`bound-hard-deadlines`, error, under the handler marker, DL-78) only at hard-deadline edges | — | DL-17 |
| AbandonedWork | Noun. The defect a scope reports when `abandonAfter` has passed and a child still has not stopped; it names the op that did not stop. The abandoned call may still finish and have side effects (G3 BP-04) | — (a fiber runtime would interrupt) | DL-17 |
| "adapter" (retired word) | **Retired 29 Nov (DL-05).** Do not use for our pieces; say airlock (inbound or outbound) or recipe. Kept only to name the dropped `@better-effect/adapter-*` packages of phase 2 and the industry pattern name "ports and adapters". Whether the word joins the banned list of the API check is open (Q-P3-20) | — | DL-05 |
| adopt (preset) | The opt-in lint preset for plain TypeScript code that adopts better-effect (migration path 2): warnings only, rules generated from the ledger column "plain-TS pattern this replaces", worked through in batches of 10; a release eval checks it with a smaller model (QS-53) | — | DL-120 |
| airlock | Noun. The one place where something outside better-effect meets an op. Optional. Lives as a module in the user's own `airlocks/` folder, one per library or platform, copied from a recipe. Two directions: **outbound** and **inbound** (below). Also the name of the core function `airlock({ classify, transient })` that builds an outbound airlock | the try-a-promise wrappers with an error mapper per call; the platform runtime packages | DL-05, DL-16 |
| `better-effect check` | The pre-flight command. In agent mode it prints about 10 findings per batch (DL-49) | — | review part 3, pass 4 |
| binding | The only driver-specific part of a recipe: the one or two lines that read the error code from the library's error (for example `error.code`) (DL-74) | — | voice decisions DL-65 to DL-80 |
| Bridge (migration) | Temporary generated file in the user's repo that lets migrated ops and remaining Effect code call each other during an incremental migration (QG-03.4) | — | review part 2 |
| circuit breaker | A guard around calls to an unreliable dependency: **closed** (calls run and outcomes are counted), **open** (calls are rejected at once with a typed error), **half-open** (one trial call decides whether to close again). Ours lives in `@better-effect/schedule`, with a pluggable store (memory by default) and named default constants (DL-73). Effect's equivalent: `CircuitBreaker` (experimental) | — | voice decisions DL-65 to DL-80 |
| airlockSync | Function. The synchronous door: `airlockSync(fn, toFailure)` wraps one throwing synchronous call (JSON parse, config read, a lint hook's file read) and returns a result of kind `ok`, `failure` or `defect`, never `aborted`. Called only inside `airlocks/`, like `airlock`. There is no synchronous op and no `runSync` | `Effect.try` + `Effect.runSync` | DL-278 |
| classify | The function inside an outbound airlock, `classify(thrown) → error`, that maps whatever a library throws to one of the airlock's named errors. Verb-named because it is an action; it is a property of the airlock, not an export | a catch mapper written at each call | DL-16 |
| Defect | Unexpected thrown error with a native stack | `Die` | G4 28 Nov |
| deps | Plain object of required ports | `Context` / `R` | G4 28 Nov |
| `deps.ts` | The one file per app that holds the shared setup, `wire({…})`; `no-ambient-deps` points there | the app's main layer | DL-124 |
| Deviation row (DV-xx) | One difference from Effect's default behaviour: reason, kind (syntax, behaviour, scope, re-check), "enforced by", migration | — | review part 2 |
| docs MCP server | Our own MCP server that serves the docs to AI agents; part of the AI-first channels, tier Should (DL-126); the first app built on the MCP recipe package (DL-129) | — | DL-126, DL-129 |
| EA-xx | Engineering-approach rows imported from Zephyr R6 into G8 (DL-57) | — | review part 3, pass 4 |
| Effect legacy (marker) | A compat option the migration writes to keep Effect's behaviour (`concurrency: 1`, `retry: false`, `retryFailedBuild: false`, `algorithm: "fixed-window"`, wire `_tag` mappings, `_tag` ↔ `kind` codecs). Always `@deprecated` "kept for Effect behaviour; remove when no longer needed", listed in the report, flagged by a migrate-preset warning | — | DL-121 |
| Effect parity by default (QG-15) | better-effect behaves like Effect's defaults unless a row in `effect-deviations.md` says otherwise, with its reason and enforcement | — | review part 2 |
| eject | Codemod that removes better-effect from a module | — | G4 28 Nov |
| `exitCode` map | The edge policy of D-35: process-main maps typed failures to exit codes; errors carry no severity, ignore flag or exit code themselves; kept exhaustive with `satisfies` (DL-135) | error reporter and runtime metadata | DL-135 |
| `errors` (on a result) | The list of secondary outcomes kept next to the main one (DL-46). It was earlier called `suppressed`. It is converted to a native `AggregateError` or `SuppressedError` when handed to a logger | — | review part 3, pass 4 |
| fail | Short-circuit with an expected, typed error | `Effect.fail` | G4 28 Nov |
| Failure | Expected error, a value in `E` | `Fail` in `Cause` | G4 28 Nov |
| fixed window | A counting method for a rate limiter: a counter per key resets at the end of each window; up to twice the limit can pass around a window edge. Effect's default; the migration writes it out (SP-21) | — | voice decisions DL-81 to DL-83 |
| `formatIssues` | `formatIssues(issues, { includeInput })` formats `ParseError` issues; the rejected input is left out unless `includeInput: true`, which migration writes to keep Effect behaviour (comment and report entry; not `@deprecated`) (D-32, DL-132) | Effect's parse-error formatting, which includes the actual value | DL-132 |
| handler marker | The mark an inbound airlock for Lambda, Workers or process-main puts on its handler; `bound-hard-deadlines` checks only scopes under it (DL-78) | — | voice decisions DL-65 to DL-80 |
| `id-length` naming rule | ESLint core `id-length` (min 2) plus the reviewed short-name list: every argument and parameter has a meaningful name, for example `scope(async (group) => …)`. Error in our repository; for users only in the polish loop, never in `recommended` (G8 PC-121, DL-138) | — | DL-138 |
| `idempotent` marker | A type marker on an op that is safe to repeat. `retry` and `timeout` refuse to compile around a non-idempotent call (DL-48) | — | review part 3, pass 4 |
| inbound airlock | An airlock for a platform that calls us (a Lambda event, a Worker request, process start, an HTTP route, an RPC procedure, a tool call): gets a signal from the platform, gets deps, runs the op, turns its outcome into the platform's response. At hard-deadline edges it bounds the run with `abandonAfter`. Built from `run`, `settle`, `scope`; an inbound form of `airlock()` is open (Q-P3-14) | the platform runtime "run main" helpers and HTTP/RPC server builders | DL-05, DL-17 |
| join | Opt-in exit of a scope, `scope(fn, { onExit: 'join' })`: when the body returns, wait until every child has stopped. **The default exit is abort** (DL-28 superseded DL-11, 29 Nov evening): children still running when the body returns are aborted and awaited. Corrected 1 Dec (H10 §6) | waiting on fibers in a scope | DL-11, DL-28 |
| `jsonSchema` | `jsonSchema(schema, { target })` in `@better-effect/schema`: a thin read of the Standard JSON Schema interface, no own converter; unexpressible checks are left out unless `strict: true`; dialects 2020-12 and draft-07 (D-33, DL-133) | `JSONSchema` module | DL-133 |
| late rejection | A rejection from a promise abandoned at abort or at a deadline. Swallowed by default (like `Promise.race`); a late error that is not the abort becomes a span event and a development-mode warning (DL-76) | — | voice decisions DL-65 to DL-80 |
| lazy | Modifier, neither noun nor verb: `lazy(build)` returns a getter that builds once per warm container and retries if building failed | `ManagedRuntime` | G4 28 Nov |
| lease / `lease.adopt` (retired) | **Retired (DL-148, 2 Dec):** resources come back as the value itself, released when the op ends; shared keyed resources use `resourceMap` / `acquire(key)` (DL-241). Old meaning: a holder that ties releases to a block, `DisposableStack.adopt`-style: `await using lease = scope(); const conn = await use(lease.adopt(pool.acquire()))` returns the resource itself; no `.value`; a guard-only lease has no value | acquire/release (the value directly) | DL-110 |
| Limited tier | A runtime where core runs but some features do not, for example no timeouts on Akamai (DL-44) | — | review part 3, pass 4 |
| liveOps | `liveOps()`: development-only list of the live scopes and children with names and durations; exported through the `development` export condition and absent from production builds (size check). A localhost dev MCP that exposes it to agents is a later item | a fiber dump | DL-19, DL-20 |
| memo | Verb (memoize): `memo(op, …)` wraps an op so its results are cached, with a result-dependent TTL and shared in-flight calls; the thing it returns is a cached op | `Cache` | G4 28 Nov |
| MoSCoW | Must / Should / Could / Won't prioritisation. Won't = explicit non-goals (DL-60, PC-117) | — | review part 3, pass 4 |
| MCP recipe package | The thin inbound airlock recipe package over the official `@modelcontextprotocol/sdk`: named-op tool handlers, client cancel as the op signal, typed failures as MCP error results, `zod/mini` input schemas (DL-129; name = Effect's name with our scope, to verify) | the MCP server module of the AI package | DL-129 |
| NamedError | The base for typed failures (renamed from `Tagged` 1 Dec): `class NotFound extends NamedError('NotFound')<{ id: string }> {}`; sets a literal `name` (DL-58; was `_tag`); serialized as `{ name, ...fields }` | `Data.TaggedError` | G4 28 Nov; DL-58, DL-115, DL-123 |
| Native first | Platform built-in → proven library via airlock → our own code only when it adds signal, `using`, typed errors or parity (DL-34, Zephyr PT-31) | — | review part 2 |
| Never throws | `run` resolves to ok, failure, defect or aborted; it never rejects (DL-27) | — | review part 2 |
| now / sleep | Ambient time on the context, overridable | `Clock` | G4 28 Nov |
| onExit | Option of `scope(fn, { onExit })`: `'abort'` (the default since DL-28: abort the children still running, then wait for them) or `'join'` (wait for them to finish). The process-main recipe's callback is `onShutdown` (DL-55), so the name clash is gone. Corrected 1 Dec (H10 §6) | the abort-children-on-exit behaviour of forked fibers | DL-18, DL-28, DL-55 |
| `onShutdown` | The process-main recipe's shutdown callback (DL-55). `onExit` is used only for the scope exit mode | — | review part 3, pass 4 |
| Op | Lazy, typed async operation, called with one object, `op({ deps, signal, now, sleep, random })`, every field optional with a default (D-36, DL-136); it resolves to a `Result<A, E>` | `Effect<A, E, R>` | G4 28 Nov |
| outbound airlock | An airlock for calling a library that may throw: passes the op's signal into the call, turns a thrown value into a named `NamedError` error through `classify`, retries the errors listed in `transient` (on by default, jittered backoff) and removes them from the op's error type. Exports an explicit error union that the compiler checks against `classify`. Call site: `await use(pg((signal) => …))` | per-call promise wrapping with a catch mapper; the SQL client packages' generic error | DL-05, DL-16, CC-17 |
| ParseError | A `NamedError` with `{ issues, message }`: Standard Schema issues, path flattened; the rejected input is never included by default (D-32, DL-132). A validator that throws is a defect, not an issue | `ParseError` | DL-132 |
| Policies module | A user-owned module that defines how to retry (tries, backoff, `Retry-After`). Every airlock imports it (DL-42) | — | review part 3, pass 4 |
| policy | Retry or repeat schedule | `Schedule` | G4 28 Nov |
| Polish loop | After the deterministic codemod, the user's AI harness runs headless with a prompt file, looping lint and check to zero findings (DL-31) | — | review part 2 |
| public benchmark repo | A Must item (DL-77): a public repository running Effect and better-effect side by side, reproducible with one command, rerun on every release and on a schedule | — | voice decisions DL-65 to DL-80 |
| rate limiter | A guard that caps how often a key (a user, an API, a tenant) may run a call in a period. Ours lives in `@better-effect/schedule`: token bucket by default, in-memory store by default (Redis store through the Redis recipe package), fails at once with a typed error when the key is over its limit; waiting is opt-in (DL-81). Effect's equivalent: `RateLimiter` (unstable) | `RateLimiter` (unstable) | voice decisions DL-81 to DL-83 |
| recipe | Copy-paste, user-owned code in the docs, the agent guide and `llms.txt` that shows how to build one airlock (inbound or outbound) for one library or platform, tested in our docs CI against pinned versions. Once copied it belongs to the user's project. We ship recipes, never packages for libraries or platforms | — (Effect ships packages for these) | DL-05; CC-16 (test mechanism proposed) |
| recipe package | A package that holds everything for one library except the binding: error rules keyed on stable error codes (for example Postgres SQLSTATE), typed error classes with the `transient` flag where safe, an airlock sample to copy, and the agent guide section (DL-74). Not a runtime wrapper of the library. Named like the Effect package it replaces, with only the scope changed, for example `@better-effect/sql-pg` (DL-83); covers only what Effect provides (DL-82) | — | voice decisions DL-65 to DL-80; DL-82, DL-83 |
| recover | Handle some tags, removing them from `E` | `catchTag(s)` | G4 28 Nov |
| resource | `resource(open, close)` gives back the value itself, released when the calling op ends; an acquire or `resource` not passed to `use` is a lint error (D-39 part, DL-140) | `acquireRelease` | DL-140 |
| Runtime compatibility matrix | `runtime-compat-matrix.md`: each relied-on feature × each target, with fallbacks | — | review part 2 |
| scope / spawn | Structured-concurrency region and its children: `scope(fn, options?)`, options last; `spawn` is a method on the scope handle (`group.spawn`), not a separate export; `spawn` returns `{ done, abort(reason?) }` and the scope has `abort(reason?)` (D-38, DL-139); children register themselves; **default exit is abort** (DL-28), `onExit: 'join'` opts in to waiting; option `abandonAfter`. With no arguments, `scope()` returns a lease (DL-110; one name or two is Q-P3-50). Corrected 1 Dec (H10 §6) | `Scope` / `fork` | G4 28 Nov; DL-11, DL-17, DL-18, DL-25, DL-28 |
| scope swap | The naming rule for recipe packages: the Effect package's name with only the npm scope changed, `@effect/<x>` → `@better-effect/<x>`; exceptions are listed in the migration doc §2.8 (DL-83) | — | voice decisions DL-81 to DL-83 |
| settle | Verb and combinator. Turns an op into an op that resolves to its outcome as a value `{ kind }`: ok, failure, defect or aborted (for compensation, B-04): `const out = await use(settle(sub))` (D-01, DL-113). When several things go wrong the precedence is defect > typed failure > abort, the rest kept in the `errors` list (DL-46; earlier drafts said `suppressed`). `asResult` was dropped (DL-91). Corrected 1 Dec (H10 §6) | `Exit` + `Cause` inspection | G4 (28 Nov), DL-15, D-01 |
| shield | `shield(op)`: when the caller aborts, the caller waits for the shielded op, then settles `aborted`; a defect inside wins, a typed failure inside is dropped (D-38, DL-139) | `uninterruptible` | DL-139 |
| Spec | The declared `{ errors, deps }` of an Op | inferred `E`, `R` | G4 28 Nov |
| stand-in | Temporary solution for a piece that does not exist yet (inherited Zephyr term) | — | G4 28 Nov |
| Tagged | Old name of `NamedError` (renamed 1 Dec, DL-123); see NamedError | `Data.TaggedError` | G4 28 Nov; DL-58, DL-123 |
| test id | The rule id a test names in its title, for example `[B-core-conc-012]`; `better-effect check` builds the test map from these ids on every run (DL-69) | — | voice decisions DL-65 to DL-80 |
| tested reuse | QG-16 (Must): everything we ship for reuse is tested on CI; untested items do not ship (DL-75) | — | voice decisions DL-65 to DL-80 |
| `TimeoutError` | The typed failure a bare `timeout(op, ms)` adds, `{ ms }`; the same name as the platform's `AbortSignal.timeout` reason | the timeout failure | DL-114 |
| token bucket | A counting method for a rate limiter: a bucket of `limit` tokens refills steadily over the window; each call takes tokens; no burst bigger than the bucket gets through. Our default (DL-81, DV-40) | — | voice decisions DL-81 to DL-83 |
| topic / channel | `topic`: broadcast, every subscriber from its subscribe point, optional `replay: n`. `channel`: work queue, one reader per message. Both always bounded with a named default size | publish/subscribe hub, queue | DL-109 |
| transient | The list in an outbound airlock of the errors that are safe to repeat; listed errors are retried by default and do not appear in the op's error type. Guarded by `no-unsafe-transient` | a retry `while` condition written per call | DL-16 |
| `transient` flag | A flag on an error class that marks it safe to retry. Only flagged classes may be listed in an airlock's `transient` list (DL-54) | — | review part 3, pass 4 |
| `unreachable()` | Marks a branch that cannot happen; throws a defect (like Rust `panic!`). The one sanctioned `throw` in an op body | — | DL-122 |
| `unwrap(result)` | Returns the value, or throws the failure as an error. Allowed only at edges, such as a query library's fetch function (DL-62) | — | review part 3, pass 4 |
| use | Await a sub-op inside a body; its failures short-circuit | `yield*` | G4 28 Nov |
| waitUntil | `waitUntil(op)` on the op context: hands detached work to the app's long-lived scope; errors go to spans; shutdown gives it a deadline; Workers and Lambda recipes pass it to the platform's `waitUntil`. Replaces `background.spawn` | detached fork | DL-102 |
| WinterTC MCWA | Ecma TC55 Minimum Common Web API: the web APIs core may use (C-03, DL-36) | — | review part 2 |
| wire | Composition root that builds deps and their disposal **Changed:** Unchanged meaning; `wire(map)` returns the wiring as an op, built on first use and `AsyncDisposable`, with a boolean `built` property (never `isBuilt`, DL-307) (`await using app = wire(map); await run(app)`; DL-32, DL-221, DL-307); a module-level `wire(map)` is the warm-container idiom, no `lazy` around it | `Layer` | G4 28 Nov; DL-05 |
| yieldNow | Verb. `await yieldNow()` gives the event loop a turn inside a long CPU loop so an abort and other work can get through; the lint rule `check-signal-in-loops` points to it. Not preemption (G3 BP-08) | the runtime's automatic yielding | DL-19 |
| `zod/mini` | The default validator (Zod 4, mini form): functions instead of method chains (`z.string().check(z.minLength(1))`); full `zod` only if a project already uses it | the schema module | DL-104 |

## Vocabulary

Added 2 Dec 2026 on the owner's request, from owner decisions Q23, Q51–Q74 and the naming rule (PR #705). One meaning per word, as in the rule at the top of this file. Repo copy: PR #727.

### Error words (Q73a)

Each word keeps the meaning it has in the platform or in the language it comes from.

| Word | Meaning | Example | Never |
|---|---|---|---|
| `name` | Which error class it is (`Error.name`). Errors are told apart by `name`. | `'NotFound'`, `'DnsError'` | a category or a code |
| `code` | A raw identifier from an outside system, kept exactly as received. Optional: absent when the source gave none, never a placeholder like 'UNKNOWN' (Q79). Platform-specific (Node `err.code`, Deno's error name) and meant for logs; portable code branches on `kind` (Q80). | `'ENOENT'`, JSON-RPC `-32602`, an HTTP provider's code | a category we invent |
| `kind` | A portable category we define, and map raw codes into (like Rust `io::ErrorKind`). Also the tag of a data union. | `kind: IoErrorKind` | a raw value from outside |
| `reason` | Why something was aborted or rejected, as in `AbortSignal.reason`, a promise rejection reason, or a WebSocket close reason. | `controller.abort(reason)` | a category field |
| `cause` | The underlying error (`Error.cause`). | `new Error('read failed', { cause: err })` | a category or a message |
| failure, `XxxFailure` | An expected error, the one `fail()` returns. `XxxFailure` names a union of expected error classes, never a single class. | `type DatagramSocketFailure = DatagramSocketReadError \| DatagramSocketWriteError` | an unexpected error (that is a defect) |
| `toXxxFailure`, `toXxxError` | A classifier: turns a raw thrown value into our failure union or error class. | `toGeolocationFailure`, `toDnsError` | — |

Result words: an op run ends in one of four outcomes, `ok | failure | defect | aborted`. `ok` is success. `failure` is an expected error. `defect` is an unexpected thrown error. `aborted` means the signal stopped the run.

Examples:

- Q73b: a datagram socket read or write error carries `kind: IoErrorKind` (our category) and the raw errno as `code` (for example `'EHOSTUNREACH'`).
- Q73e: `DnsError` carries `kind: DnsErrorKind` (our category) and the resolver's raw `code`. Its classifier is `toDnsError`.

### Naming rule (PR #705)

Use the platform or JS name first. Else use Effect's name, if a JS developer reads it correctly and the meaning is the same. Else use Rust's name. A new name needs a written reason. Never shadow a platform global (`Storage`, `Algorithm`).

No aliases before v1 (Q23): a rename replaces the old name.

### Decided names from the naming audit

In progress: audit #674 is open; its README "Owner decisions" table is the source.

| Effect name | Ours | Decision |
|---|---|---|
| `XError` classes in recipes and integrations | keep `XError`; never reuse a platform name (`TimeoutError` → `TimeoutLimitError`, `MCPTimeoutError`) | Q51 |
| `Result.getOrThrow` | `unwrap` | Q52 |
| `withSpan` (`withSpanScoped`, `withLogSpan` merged in) | `withSpan` (was `traced`) | Q53 |
| `cached*`, keyed `Cache` | `memo` | Q54 |
| `PubSub` | `topic`, `Topic<T>` | Q55 |
| `Queue` | `channel`, `send`, `receive` | Q56 |
| `Latch` | `gate` | Q57 |
| result builders | `Ok`, `Err`, `ok()`, `err()`; outcome value `'failure'` | Q58 |
| `RunOptions` | `RunOptions` (was `RunContext`) | Q59 |
| stream mapping (audit name `mapOp`) | only `map(fn, { concurrency })` | Q60 |
| `Schedule.jittered` | `jitter` | Q62 |
| `RateLimiter` | `rateLimiter()`, `RateLimiter` (was `limiter`) | Q63 |
| test assertions | `assertOk`, `assertFailure` (was `expectOk`, `expectFailure`) | Q64 |
| `setTime` on the test clock | `clock.setTime` (was `clock.set`) | Q65 |
| `FiberMap.awaitEmpty` | `whenEmpty()` on `TaskMap` / `TaskSlot` | Q66 |
| `FiberMap.remove` | `TaskMap.delete(key, reason?)` | Q67 |
| `RcMap`, `ScopedCache`, `LayerMap` | `resourceMap(open, { idle })` with `acquire(key)`; banned: `keyed`, `leaseMap`, `lease(key)` | DL-241 (supersedes Q68 item 16) |
| `Layer` build state | `app.built` on the `wire()` handle; banned: `isBuilt` (PC-062) | DL-307 |
| `KeyValueStore` | `KeyValueStore` (was `Kv`) | Q69 |
| memo persistent store option | `persist: { store, namespace, value, failure? }`, type `MemoPersistOptions`, as Keyv names its backend `store`; banned: `kv` field, memo option `store`, `MemoStore` | DL-373 |
| `generateText`, `generateObject`, `streamText` | the same names | Q70 |
| MCP `UnsupportedError`, `LimitError`, `ValidationError` | `MCPUnsupportedError`, `MCPLimitError`, `MCPValidationError` (were `Mcp*`, DL-308) | Q71, DL-308 |
| op-to-tool converters | `toTool`, `toMCPTool` (were `opTool`, `mcpTool`, `toMcpTool`) | Q72, DL-308 |
| initialism casing | all caps after the first word, lowercase at the start: `AIRateLimitError`, `HTTPUnavailable`, `RPCUnavailable`, `toJSON`, `jsonSchema`; list: JSON, URL, HTTP, SQL, AI, MCP, RPC, SDK, ID; banned: `Ai*`, `Mcp*`, `Http*`, `Rpc*`, `Json*` word-style forms | DL-308 (PC-063) |
| `IoErrorKind` | `kind: IoErrorKind` plus the raw `code` (was `IoKind`) | Q73b |
| datagram socket error union | `DatagramSocketFailure` (was `UdpFailure`) | Q73c |
| geolocation errors | `GeolocationFailure`, `toGeolocationFailure` (were `GeoFailure`, `toGeoFailure`) | Q73d |
| DNS errors | `DnsError`, `toDnsError`, with `kind: DnsErrorKind` plus the raw `code` (were `DnsFailed`, `toDnsFailed`) | Q73e |
| `Jwk.AsymmetricAlgorithm`, `Jwk.Algorithm`, `Jwt.RegisteredClaims`, workload identity `Options` | `AsymmetricAlgorithm`, `JwsAlgorithm` (not `Algorithm`: DOM global), `RegisteredClaims`, `WorkloadIdentityOptions` (were `SigAlg`, `Alg`, `Registered`, `Wif`) | Q74 |

## Best practices and caveats (to discuss)

- BP-01 One word, one direction. Source type: own design rule (Zephyr G4 one meaning per term). Caveat: "airlock" names both directions and a core function. The qualifiers "inbound" and "outbound" carry the difference; the agent guide should never say "airlock" alone where the direction matters.
- BP-02 Retiring a word needs a check. Source type: own design rule (DL-12 meta-rule: what an agent can forget is enforced). Caveat: "adapter" is a common word in TypeScript docs; without a check (Q-P3-20) it will come back in docs and agent output.
- BP-03 `classify` and `transient` are not exports. Source type: own analysis. Caveat: they are option names of `airlock`, so the API check sees them only as option keys; the glossary is where their meaning is fixed.
- BP-04 Short terms for agents. Source type: own design rule (QG-00). Caveat: "binding" also means a JavaScript variable binding; in recipe docs it always appears as "the binding of a recipe package" on first use.
- BP-05 One glossary doc. Source type: own design rule (G4 merge, 30 Nov evening). The additions doc is now a stub pointing here; new terms go straight into this table.
