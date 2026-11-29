# Migration from Effect, fully automatic by default (phase 3)

Status: draft for review, 29 Nov 2026. Scope `@better-effect/*`. This document changes nothing in `phase2/`; every change it needs in the phase 2 specs is listed in §9 ("for later propagation").

Sources read for this document:

- `phase3/VOICE-DECISIONS-2026-11-29.md`: the meta-rule (§0), QG-03 part 3 ("migration is fully automatic by default, never stops to ask"), airlocks, QG-10 guarantees, Rstack tooling. These are user decisions.
- `phase2/api/codemod.md` and `codemod.d.ts` (the phase 2 tool: mechanical / guided / manual classes, TODO comments).
- `CONVENTIONS.md` (accepted proposals N-xx, open questions Q-xx).
- `ledger/conv-*.jsonl` (13 683 rows, read again today) through `phase2/scripts/api-codemod/load.mjs` and the classifier of `classify.mjs`, re-run unchanged by `phase3/scripts-mig/rows.mjs`, `groups.mjs`, `oos.mjs`.
- `reconcile/R5-decisions.json` and `R5-decision-list.md`. Every R5 answer used here is the **recommended** answer, not a decided one; each use is flagged with its D-id and Q-id. Already decided by the user: scope `@better-effect/*` (D-17 / Q-RB-04), scope exit = join (Q-API-core-04).
- Upstream behaviour checked in the local reference clone (`upstream/effect-src` at `584c9e0`, read only, described in our words; nothing copied): default concurrency of `all`/`forEach`, the winner rule of `race`, child interruption of `forkChild`, the end of `timeout`.
- The R3 sample itself, which is in the workspace: `zephyr-iac-ephemeral/lambda/stripe-webhook-router` at `5e583e2` (27 Nov 2026). Project doc 04 (the R3 write-up) is not reachable from this session; facts about R3 below come from the code, G0, G6, R1 and D1.

Clean room (ST-46): upstream idioms are described, never quoted. Nothing here recommends Effect or a package built on it; every package below was checked for a dependency on `effect` or `@effect/*` (none has one).

## 0. Summary

| | Before (phase 2 codemod) | After (this design, default mode) |
|---|---|---|
| Mapped rows (`core`, `package`, `adapter`, `new-in-be`) | 2 082 rows today (2 077 when phase 2 counted; R6 fixes since): 860 mechanical, 807 guided (TODO), 415 manual (TODO + picks) | 2 082 with a default: 1 191 high, 604 medium, 287 low confidence; 0 TODO |
| `open` rows (343, code exports) | not in the tool: the import stays, the run is not clean | 343 with a default: each follows the recommended R5 answer of its decision (45 decisions) |
| `out-of-scope` rows (2 637) | not in the tool | 2 637 with a default: native code, a default package, or a generated airlock (23 groups) |
| `tooling` rows (328) | not in the tool | 328 with a default (scripts and dev dependencies rewritten) |
| Import-level rows (`not-needed` 2 874, `platform` 3 381, `standard` 1 494) | automatic | automatic, plus three semantic refinements (§2.6) |
| Rows that need a human by default | 415 manual + 807 guided + 3 308 not handled = **4 530** | **0** |
| Rows automated by default | 8 609 of 13 139 code rows (65.5 %) | 13 139 of 13 139 (100 %): high 9 035, medium 3 059, low 1 045 |

Rows are what the tool knows how to rewrite. A **site** (one use in one file) can still end in a fallback (F1 to F3, §1.5) when the type checker cannot see through the user's own code; fallbacks are valid, compiled, TODO-free code plus a report entry. Docs-page rows (P01 to P06, `web:` ids) are not code and are not counted.

The migration never asks. It ends with an exit code (§8.3); a failing type check or a test that behaves differently is reported through the code and the harness, not through a question.

## 1. Principles

### 1.1 Never stop to ask (QG-03 part 3)

Every row has exactly one default target, chosen in this order (the "default ladder"):

| Kind | Default | Example |
|---|---|---|
| (a) inference | The codemod reads what it needs from the type checker or the call graph | the failure union of an op is read off the old effect's own type |
| (b) better-effect primitive | A `@better-effect/*` export (marked NEW when it is not in `phase2/api`) | `asResult`, `scope`, `memo`, `keyed` |
| (d) platform / native code | Plain TypeScript or a platform API, inline or in a generated helper in `src/migrated/` | `for … of` with `await`, `AbortSignal.any`, `structuredClone` |
| (e) default package | A third-party package added to `package.json`, verified today (§3) | `kysely`, `ai`, `hono` |
| (c) airlock recipe | A generated module in `airlocks/<lib>.ts` with named Tagged errors, `classify`, `transient` and an explicit exported error union | `airlocks/pg.ts`, `airlocks/ai.ts` |

The order is preference, not a fallback chain: a group's default is the first kind that keeps behaviour.

### 1.2 Site outcome classes (replace mechanical / guided / manual for sites)

| Outcome | Meaning | TODO comment |
|---|---|---|
| `exact` | Local rewrite, no decision (was "mechanical") | none |
| `inferred` | A decision read from types or the call graph (most of the old "guided") | none |
| `defaulted` | A decision taken from this document's defaults or the BYO config (most of the old "manual") | none |
| `fallback` | §1.5: a valid, conservative rewrite; listed in the report | none |

The old `TODO(be-codemod:<id>)` comments and the `guided: "todo" | "best-effort"` option go away (§9, P-01).

### 1.3 Confidence

- **High (H)**: same behaviour by construction; the compiler checks the result; a codemod fixture test pins the transform.
- **Medium (M)**: same behaviour for the covered usage; the report carries a semantic note; the project's tests confirm.
- **Low (L)**: the default target differs from the old one at the edges (shape of types, wire format, library behaviour); the harness (§7) decides.

### 1.4 Preserve behaviour first (semantic preservation rules)

The migration's contract is "the same program on a new library" (QS-03: behaviour unchanged, existing tests pass). Where a better-effect default differs from the old library's default, the codemod writes the old behaviour **explicitly** instead of silently adopting ours. Making the code idiomatic afterwards is a separate opt-in step (Q-MIG-09).

| Id | Old behaviour (checked in the reference clone, our words) | Default rewrite | Check |
|---|---|---|---|
| SP-01 | Running a collection of effects, and mapping over a list with an effect, is **sequential** unless a concurrency option is given | `all(…, { concurrency: 1 })` or a `for … of` loop with `await use(…)`; an explicit old option is copied (`'unbounded'` stays `'unbounded'`). Our `all` is concurrent by default (D-61 / Q-B-coreconc01-11, recommended) | codemod fixture test |
| SP-02 | The two-way and n-way race returns the **first success**; it fails only when every contender failed; losers are interrupted and awaited | `any([...])` (D-04 a: `any` = first success). The "first to settle" variant maps to `race`. The ledger maps the old race to `race`: FIX-MIG-01 | fixture test |
| SP-03 | A child forked from a fiber is interrupted when the parent ends | `scope(fn, { onExit: 'abort' })` (voice QG-10 §5 option, NEW in phase 2 terms) around the parent body; the scope still waits for the aborted children | fixture test |
| SP-04 | A timeout interrupts the source and waits for its cleanup before failing or calling the fallback | Default `semantics.timeout: 'wait-for-cleanup'`: a generated helper `timeoutAfterCleanup(op, ms, { orElse? })` in `src/migrated/timeout.ts`, built only from `scope`, `s.spawn`, `sleep`, `task.abort()` and `await task.done`. Our `timeout` returns at the deadline (D-03 a, Q-API-core-06); `'deadline'` selects it | fixture test |
| SP-05 | Retry repeats on every typed failure; the count is the number of retries | `retry(op, { times, delay \| policy, retryOnError })` with `times` and `retryOnError` always written (`retryOnError: () => true` when the old code had no filter), because our `times` defaults to 3 and the spacing defaults to jittered exponential (Q-API-schedule-01). Counting: D-12 a / D-52 a (`times` = retries) | fixture test |
| SP-06 | Durations are values with units | Milliseconds as numbers (D-21 a / Q-C08-06); the codemod folds constants (`5 seconds` → `5_000`) | compiler + lint `no-suspicious-duration` |
| SP-07 | An optional value can hold `undefined` as a present value | `T \| undefined` when the type checker proves `T` excludes `undefined`; otherwise a data union `{ kind: 'some'; value: T } \| { kind: 'none' }` (CONVENTIONS: data unions use `kind`) | compiler |
| SP-08 | A thrown value or an unexpected error is a defect, not a typed failure | `throw` stays a defect (S-core-05); `instanceof` on a failure becomes a `_tag` check (S-schema-16) | lint `no-instanceof-failure` |
| SP-09 | A library that wraps a database never retries a statement by itself | Migrated airlocks are generated with `transient: []` (`semantics.airlockTransient: 'preserve'`); the voice default "transient retry on" (`'enable'`) is opt-in for migrated code, because a retried statement can repeat a side effect (QG-10 §7) | lint `airlock-transient-safe` |
| SP-10 | Fibers inherit an interruption region; uninterruptible regions delay interruption | `shield(op)` (N-C08-02, D-38 a) for an uninterruptible region; `uninterruptible: true` on a fork becomes `shield` around the child | fixture test |

### 1.5 Fallbacks (what truly cannot be automated)

A fallback is used **per site**, only when inference fails at that site. Each is TODO-free, compiles, and gets a report entry with `outcome: "fallback"`.

- **F1, airlock around the original library.** Every upstream package that wraps a third-party library (SQL drivers, AI providers, MCP, Redis, React Native SQLite, browser IndexedDB, Durable Objects storage…) is migrated, when its own default cannot be applied, to a generated airlock around **the same underlying library the old package called** (already in the user's lockfile as the old package's peer or dependency). Original semantics are kept because the same library does the work; only the typed-error layer is regenerated.
- **F2, typed widening.** When a failure type is `any` or `unknown` (an untyped site, a value cast through `any`, a lifter without a mapper), the op declares `UnknownFailure` from the generated `airlocks/unknown.ts` (`class UnknownFailure extends Tagged('UnknownFailure')<{ cause: unknown }>`), with an explicit exported union. Option `semantics.untypedErrors: 'defect'` turns these into defects instead (Q-MIG-05).
- **F3, clean-room shim.** For an old primitive with no package and no better-effect counterpart (software transactional memory blocks that await, consistent-hash ring, event log, entity sharding on one node), the codemod writes a small helper in `src/migrated/` from our own shim catalogue (written by us from the behaviour spec, never from upstream code), with a fixture test per shim in the codemod repository.

After the rewrite, a **repair loop** (§8.1, T-13) type-checks the project and widens declared failures from the compiler's own diagnostics (the quickest way to fill `errors`, Q-API-codemod-02). What can still fail after that is a type error the loop cannot fix or a test that behaves differently: both end the run with an exit code (3 or 4) and a report; neither asks a question. This is stated as residual risk R-01 (§10).

## 2. Group catalogue

Columns: **Blocker today** is what stops phase 2 from finishing the row; **Default** is what removes it, with its kind (§1.1); **BYO** is the override point in `be-migrate.config.ts` (§4); **Conf** is §1.3. Row counts are today's ledger counts (`phase3/scripts-mig/rows2.json`). Transforms T-xx are listed in §2.7.

### 2.1 Guided and manual groups of the mapped rows (31 groups, 1 222 rows)

| Id | Group | Rows | Blocker today | Default that removes it | Kind | BYO | Conf | Residual risk |
|---|---|---|---|---|---|---|---|---|
| MG-01 | core · guided | 266 | `errors`/`deps` left as TODO when yielded types do not resolve (148 op bodies); handlers that themselves yield; 17 rows with alternative spellings; promise lifters need an error mapper (101 class and lifter rows) | T-01 reads the failure and requirement parameters off the old effect's own declared or inferred type (not off the yields); T-02 converts yielding handlers recursively; the alternative is chosen by input shape (list → list, record → record; clock reads → `now()`/`sleep()`); lifters reuse the old mapper; no mapper → defect for the "promise" lifter, `UnknownFailure` (F2) for the "try" lifter; SP-01, SP-02, SP-05 applied | a, b | `semantics.*` | H | Untyped sites widen to `UnknownFailure` |
| MG-02 | core · manual | 14 | 6 page-level recipe rows; 7 rows wait on Q-C08-02 (match family, failure probes); a hand-built filter result; platform file errors (Q-C09-03) | Page rows are covered by the transforms of the APIs they use; match family → `await use(asResult(sub))` + `if`/`else` (**D-02 a**, Q-C08-02; `asResult` exists in `core.d.ts`); filter result → `ok()`/`err()`; platform file errors → generated `airlocks/fs.ts` with `FsError` classified by `code` (**D-14 b**, Q-C09-03 recipe) | a, b, c | `areas.fs` | H | None known |
| MG-03 | sync · guided | 54 | Observable values (22 rows: plain and transactional) have no primitive; atomic effectful update (8); transactional queue, semaphore, lock (9); callback forms | Observable value → generated composition `topic({ replay: 1 })` + a variable (**D-47 a**, Q-C12-01; **D-15 a**); effectful atomic update → variable + `semaphore(1)` permit held with `using` (**D-48 a**); a transaction body with no `await` → plain synchronous code (one JS turn is atomic); with `await` → one `semaphore(1)` per touched structure (F3 shim when the lock is re-entered); partitioned semaphore → `semaphore({ partition })` (N-C10-01) | b, d | none | M | Re-entrant lock shim relies on call-graph knowledge of re-entry |
| MG-04 | sync · manual | 5 | Latch rows reference an open question | `gate` (N-C09-03) | b | none | H | None |
| MG-05 | stream · guided | 89 | Push-based constructors (emitters, callbacks); streams with a failure type; sinks with custom folds; encodings (NDJSON, CSV, SSE, binary) | Push sources → NEW `pushSource(setup, { capacity, overflow })` (§9 P-04; fallback composition: `channel` + `trySend`); a stream with failures → `AsyncIterable<Result<A, E>>` with consumers that stop at the first `err` and call `fail` (**D-06 c**, Q-C08-10); sinks → `collect`/`forEach`/`drain` or a `for await` fold; NDJSON → `splitLines` + `JSON.parse`; CSV → `csv-parse`/`csv-stringify`; SSE → generated formatter (d); binary schema → `@msgpack/msgpack` | b, d, e | `areas.csv`, `areas.msgpack` | M | A mid-stream failure is a convention, not a type guarantee (D-06) |
| MG-06 | stream · manual | 5 | Repeat-a-stream with a schedule (open); RPC serialization; recipe rows | Repeat → generated async generator calling the compiled policy (T-06); RPC serialization → oRPC's built-in serializer (**D-56 a**, Q-C27-01); recipe rows by their APIs | a, d, e | `areas.rpc` | M | Custom serializers need a matching oRPC `customJsonSerializers` entry (generated from the old class's encode/decode pair) |
| MG-07 | wire · guided | 40 | Layer graph shape, finalisers, memoisation, keyed resource maps, the managed runtime | T-03 builds the dependency graph per entry point from the layer types and emits `wire({ … })` in topological order with `satisfies Factories<Deps>` (Q-API-wire-01); finalisers → the factory returns an `AsyncDisposable` or uses `resource`; shared layers → built once per composition root (as before); "fresh" layers → a factory function; keyed maps → `keyed` (N-C09-04, N-C10-03/-04); refreshable references → `lazy()` handle (N-C09-05); managed runtime → `lazy(() => wire(…))` (**D-40 a**, **D-08 a**) | a, b | none | M | A program that provides two different graphs to the same op gets one `wire` per entry point (more code, same behaviour) |
| MG-08 | wire · manual | 4 | SQL layer composition (Q-C29-01), TCP socket layer | SQL → `deps.db` built in `wire` with the SQL default (MG-26); socket → `resource` around `node:net` connect in the op that uses it | a, d, e | `areas.sql` | M | — |
| MG-09 | schema · guided | 56 | CLI argument/flag/param schemas (27); transformations with an encode side; brands and filters; parser variants returning options or either values; HTTP API schema annotations; JWK | CLI → `citty` argument definitions + `decode` of the parsed record (Q-C14-01 recipe, **D-14 b**); transformation → `v.pipe(v.X(), v.transform(decodeFn))` plus a sibling `encode` function moved from the old transform: the `{ schema, encode }` pair (**D-07 a**, Q-C08-11); brand → `v.brand('Name')`; filter → `v.check(pred, message)`; parser variants → `run(decode(S)(x), {})` + `r.ok`; class schemas → `v.object` + `v.InferOutput`, methods moved to a plain class built by `v.transform` (no parameter properties, erasable syntax) | a, d, e | `areas.cli`, `areas.validator` | M | An encode function and its schema can drift (round-trip test generated per pair) |
| MG-10 | schema · manual | 1 | HTTP API schema type with no counterpart | oRPC contract types (`@orpc/contract`) via T-08 | a, e | `areas.rpc` | M | — |
| MG-11 | cache · guided | 34 | Request resolvers (11), SQL resolvers (5), GraphQL resolvers, cache options, workload-identity option types | T-01 + a loader synthesised from the resolver body: results collected key-ordered, per-key failures as `Result` items, whole-batch failure typed (**Q-API-cache-01**, recommended; **D-49 a**); cache → `memo(op, { key, ttl, shareInFlight, capacity })` with capacity and TTL copied | a, b | none | M | Batch window timing differs (windowMs vs the old scheduler tick); reported |
| MG-12 | cache · manual | 7 | GraphQL batching recipes; workload identity (Q-C03-01) | GraphQL → `batch` + `@urql/core` loader (aliased document generated from the old resolver); workload identity → the provider SDK's native credentials where they exist, else a generated `lazy()` + `fetch` token exchange (**D-28 a**, Q-C03-01, Q-C04-03) | a, d, e | `areas.graphql-client` | M | — |
| MG-13 | schedule · guided | 21 | Schedule compositions the table does not know; cron; execution plans; problem-details schema | T-06 compiles any composition of recurrence, spacing, exponential, fibonacci, union, intersection, sequencing, input and output predicates and jitter into one plain policy function in `src/policies.ts` (voice QG-11 `suggest-extract`); cron → `croner` (**D-22 a**, Q-C08-08); execution plan → `fallback` (N-C09-01); problem details → valibot schema | a, e | `areas.cron` | H | Jitter draws from `random()` (D-09 a) instead of the old random service: same distribution, different sequence |
| MG-14 | schedule · manual | 3 | Retry recipes; an app-owned GraphQL failure | By their APIs; the app-owned failure → generated `Tagged` class from the old error class's fields | a | none | H | — |
| MG-15 | config · guided | 6 | Custom config providers, nested layouts, secret alternatives | Provider → source function `(signal) => Promise<Record<string, unknown>>`; nested env → `envSource({ separator })` (**D-51 a**); secrets → `redacted`/`reveal`/`secret(schema)` (**D-50 a**) | b | `areas.config` | H | — |
| MG-16 | otel · guided | 2 | Logging and tracing examples with an ambient logger | Logger → declared dep `deps.log` (**D-41 a**, Q-C09-06), wired at the composition root to a generated console-compatible logger with `child(attributes)` in `src/migrated/log.ts`; spans → `traced` | a, b, d | `areas.logger` | M | Log line format changes (JSON lines instead of the old pretty format); reported |
| MG-17 | otel · manual | 2 | Error reporter; AI telemetry | Error reporter → `globalThis.reportError` where present, else the generated logger; AI telemetry → the `ai` SDK's own telemetry setting with `traced` as parent (**D-58 a**, Q-C07-05) | d, e | `areas.ai` | M | — |
| MG-18 | test · guided | 8 | Test helpers per area (MCP, chat, RPC, HTTP API), file system, test-runner integration | `fakeDeps` + in-memory clients: MCP in-memory transport of the SDK, oRPC server-side client, `app.request()` for HTTP; file system → a temp dir with `await using` | b, e | `areas.test-runner` | M | — |
| MG-19 | test · manual | 7 | Test clock surface (Q-P03-05), layer tests, cluster test runner | `fakeClock()` passed per run, `advance`/`set` (**D-53 a**); layer tests → `fakeDeps`; cluster → in-memory port (F3 shim) | b, d | `areas.test-runner` | M | — |
| MG-20 | adapter-node · guided | 7 | Launch of a long-running layer; exit codes; DNS settings | `runMain(op, deps, { exitCode, onExit })` (**D-25 a**, Q-API-adapter-node-01) with the old exit code for interruption copied (`130` when the old code set it); DNS → `node:dns` `Resolver` | b, d | none | H | — |
| MG-21 | adapter-node · manual | 9 | Bun, Deno, Node entry points and HTTP servers | `runMain` from `@better-effect/adapter-node` on all three runtimes (**D-25 a**); servers → Hono app + the runtime's own `serve` (`@hono/node-server` on Node) | b, e | `areas.http.server` | H | — |
| MG-22 | adapter-http · guided | 52 | Request accessors, server, middleware, test client, upgrades | Hono (**D-63 b**, Q-API-adapter-http-08: Hono core-owned) through `opRoute(make, { deps, failures })` (**D-54 a**); CORS, compression, logging → `hono/*` middleware; upgrades → the runtime's WebSocket helper; test client → `app.request()` | b, e | `areas.http.server` | M | Header casing and default error bodies come from Hono |
| MG-23 | adapter-http · manual | 30 | Router types, error rendering (app-owned), find-my-way router, fixtures | T-09 synthesises `toResponse(failure)` as an exhaustive `switch (e._tag)` from the failure union, with status codes read from the old status annotations, else 500; router → Hono routes; fixtures → T-08 contract | a, b, e | `areas.http.server` | M | A failure with no status annotation becomes 500 (reported per tag) |
| MG-24 | adapter-orpc · guided | 40 | RPC server and client, HTTP API builder, security, middleware, workflow proxy | Server → `implement(contract)` + `opHandler(make, { deps, failures })` (**D-54 a**, **D-56 a**); client → `clientOps(createORPCClient(link))` (beta, **D-56 a**, Q-C21-02); security schemes → generated oRPC middleware reading the header; workflow proxy → OS-06 default | a, b, e | `areas.rpc` | M | — |
| MG-25 | adapter-orpc · manual | 63 | API, group, endpoint and procedure classes (53 type rows); open names (Q-C21-01) | T-08 synthesises an `@orpc/contract` router (`oc.route({ method, path }).input(…).output(…).errors(…)`) from the old API declarations, with schemas from T-11; names per **D-54 a** / Q-C21-01 | a, e | `areas.rpc` | L | Wire compatibility with existing clients: path templates, error body shape (failures serialise as `{ _tag, ...fields }`, **D-24 a**) and OpenAPI output differ; the harness runs the old client tests against the new server |
| MG-26 | adapter-sql · guided | 37 | Statement helpers, schema-bound queries, per-driver clients | Default **Kysely** (Q-MIG-03): the old tagged-template query → Kysely `sql` tag executed on `deps.db`; row decoding kept (`decode(v.array(Row))(rows)`); insert/update/in-list helpers → generated helpers over `sql.join`/`sql.ref`; driver → the matching Kysely dialect over the same driver package (OS-04 table); errors → generated `airlocks/<driver>.ts` with the ready classifier (voice: Postgres, MySQL, SQLite) | a, c, e | `areas.sql` | M | `type DB = {}` until the user generates table types; typed builder calls are not introduced |
| MG-27 | adapter-sql · manual | 41 | Client, statement and transaction types (36); open: adapters vs airlocks (Q-C29-01), model variants (Q-C28-01) | Types → Kysely types (`Kysely<DB>`, `Transaction<DB>`); transaction → generated `transaction(db, body, signal)` in `airlocks/sql.ts` that passes the transaction as the `db` dep (CONVENTIONS C29); the voice decision (airlocks, no library adapters) wins over **D-57 a** / **D-14 b** for SQL (Q-MIG-02); variants → schema-first `v.pick`/`v.omit` (**D-34 a** routes both; table-first needs table types) | a, c, e | `areas.sql` | M | Migration table of the old migrator differs (TL-02) |
| MG-28 | adapter-ai · guided | 74 | Prompt construction, AI errors, provider tools, model factories, chat history | `ai` SDK through `@better-effect/adapter-ai` (**D-14 b**, Q-C02-01: adapter): `deps: { model: LanguageModel }`, `generate`/`stream`/`embed` with `maxRetries: 0` and the op signal (N-C07-01..05); errors → `toAiFailure` (**D-58 a**, Q-C07-03); provider tools → the provider package's own tool factories; chat history → array + `Kv` (**D-58 a**, Q-C07-06; **D-23 a**) | b, e | `areas.ai` | M | Token usage and finish-reason field names change |
| MG-29 | adapter-ai · manual | 184 | Response and prompt part types (82), decision-model APIs (28), tool and toolkit classes, provider error classes, open questions (Q-C04-01, Q-API-ai-02/-06) | Types → the SDK's message and part types (`ModelMessage`, stream parts) via a generated type map; decision APIs → `fromPromise(call, toAiFailure)` per provider, no shared port (**D-28 a**, Q-C04-01, Q-C07-08), F1 airlock around the provider HTTP API when the SDK lacks the call; tools → `opTool(config, { deps, failures })`; provider errors → `toAiFailure` with the status table (**D-64 b**, Q-API-ai-02) | a, b, c, e | `areas.ai` | L | Part shapes differ; code that inspects raw parts gets a generated adapter function per part kind |
| MG-30 | adapter-mcp · guided | 21 | Server and client wiring, client errors | `@modelcontextprotocol/server` / `client` 2.4.0, generated `airlocks/mcp.ts` (`toMcpFailure` classifier, N-C07-06) as a recipe, no package (**D-14 b** / **D-63 b**, Q-C07-02, Q-API-ai-10: recipe until the pilot needs `mcpTool`) | c, e | `areas.mcp` | M | — |
| MG-31 | adapter-mcp · manual | 40 | Protocol schema types (24), server/client classes | SDK types; tool input schemas → valibot + `toStandardJsonSchema` (`@valibot/to-json-schema`) | a, e | `areas.mcp` | L | SDK v2 split packages are young; protocol-version handling differs (Q-API-ai-17) |

Confidence of these 1 222 rows: H 331 (MG-01, -02, -04, -13, -14, -15, -20, -21), M 604, L 287 (MG-25, -29, -31). With the 860 mechanical rows (all H, outcome `exact`), the mapped rows are H 1 191, M 604, L 287.

### 2.2 Open rows (343 rows, 45 decisions): follow the recommended R5 answer

All 343 open export rows are attached to an R5 decision (`openRows.ledgerIds`, checked today: 343 of 343). The codemod applies the **recommended** option; when the user decides otherwise, the mapping table is regenerated from the ledger (D-60) and the codemod needs no release. Conf M for all 343 (a recommendation is not a decision). Rows tied to D-13, D-26, D-59 and D-60 concern our own packaging and release; in user code they are import deletions.

| Decision | Title | Open rows | Recommended option used as the default |
|---|---|---|---|
| D-02 | Observing a sub-op's typed failure without short-circuiting | 2 | a: Combinator `asResult(op)` returning `Op<Result<A, E>, never, R>`; body: `const r = await use(asResult(sub))` |
| D-03 | What a bare timeout fails with, and when it returns | 4 | a: Typed failure. `timeout(op, ms)` adds `Timeout` (a `Tagged('Timeout')<{ ms: number }>` exported from `@better-effect/core`) to `E` (migration: SP-04 wraps it) |
| D-04 | race, first success, and what all reports when several children end badly | 2 | a: Mirror `Promise`: `race` = first to settle; `any` = first success, failing only when all failed; losers are aborted in both (migration: SP-02) |
| D-05 | Detached work that outlives its caller | 1 | b: Application-lifetime scope owned by the composition root: `wire` exposes `background` with `spawn(op)`; disposal joins it with a deadline; adapters pass it to the host's `waitUntil` |
| D-06 | Typed failures in streams and channels | 33 | c: Streams carry no `E`; the consuming op declares the failure; mid-stream expected failures are `Result` elements |
| D-07 | `@better-effect/schema`: is there an encode direction? | 52 | a: No encode API; the `{ schema, encode }` pair is a pattern (migration: T-11 moves the old encode function into the pair) |
| D-08 | Can a wire factory fail with typed errors? | 3 | a: Factories throw; a failed build is a startup defect; `lazy()` does not cache the failure |
| D-09 | Ambient `random()` on the op context | 3 | a: Ambient `random()` next to `now()` and `sleep()`, overridable per `run` and seeded by `@better-effect/test` |
| D-11 | Time source: timeout under fakeClock, monotonic reading | 1 | a: Timeouts wait on the context clock |
| D-12 | Retry attempt numbering | 1 | a: 1-based; `info.attempt` is 1 at the first retry decision |
| D-13 | Runtime floor (C-02) | 1 | a: Node ≥ 24 and matching Bun, Deno, Workers versions |
| D-14 | Adapters vs recipes | 24 | b: Written admission rule; `adapter-ai` and `adapter-node` added, other areas recipes (migration: recipes are generated, §2.3) |
| D-15 | PubSub: topic vs channel, replay, unbounded buffers | 6 | a: Separate `topic` with bounded `replay`; unbounded only as explicit `capacity: Infinity` (migration writes `Infinity` where the old queue was unbounded, so behaviour stays) |
| D-21 | Duration inputs | 1 | a: Milliseconds only |
| D-22 | Cron, circuit breaker, rate limiter | 45 | a: Ship none; cron library, breaker and limiter recipes (migration: `croner`, `cockatiel` 4.0.0 for a breaker when the old code built one, generated in-process limiter otherwise) |
| D-23 | memo inspection, persistent store, `Kv` port | 20 | a: `size` and `has(key)`; one type-only `Kv` in `@better-effect/cache`; `store: Kv` beta |
| D-24 | Failures across a process boundary | 13 | a: `{ _tag, ...fields }` wire shape; hand-written receiver schema (migration generates it from the old schema-backed error class) |
| D-25 | `runMain` | 1 | a: One `runMain` in `@better-effect/adapter-node` |
| D-26 | Export style | 1 | a: Flat named exports plus one subpath per function |
| D-27 | UI state | 5 | a: Ship neither; TanStack Query + nanostores (Q-C05-01) |
| D-28 | AI extras | 4 | a: Recipes only |
| D-33 | JSON Schema export | 3 | a: `jsonSchema(schema, { target })` in `@better-effect/schema` (spelling `toJsonSchema` per Q-API-schema-01, recommended) |
| D-34 | Model variants | 6 | a: Both routes documented; table-first recommended for SQL |
| D-35 | Metadata on Tagged errors | 19 | a: No metadata on errors; exit codes and expected tags at the edge |
| D-38 | `scope` and `spawn` | 3 | a: Task handle `{ done, abort }`, `s.abort()` |
| D-40 | `wire`, `lazy`, `keyed` mechanics | 3 | a: Eager ordered factories |
| D-41 | Logger | 2 | a: Declared dep |
| D-42 | `traced` | 3 | a: `traced(name, op, options?)` |
| D-43 | Metrics | 2 | a: Spans only; `timed`/`counted` recipes (migration: old counters and histograms → `@opentelemetry/api` meters, generated) |
| D-44 | OTel on fetch-only runtimes | 4 | a: Native tracing where it exists |
| D-45 | Stream operator set | 3 | a: Frozen set; `chunk`, `idleTimeout`, `takeUntil` |
| D-46 | Resource pool | 15 | a: No pool; the client's pool or a generic pool library lifted with `fromPromise` (migration: F3 shim `src/migrated/pool.ts` over `semaphore` when the old pool wrapped no client pool) |
| D-47 | Observable value | 10 | a: No primitive; `topic` with `replay: 1` |
| D-48 | Semaphore and channel details | 5 | a: Permit is a `Disposable` |
| D-49 | memo and batch runtime contract | 1 | a: Loader `(keys, signal) => Promise<values>` built inside `wire` |
| D-50 | Secrets | 3 | a: `redacted`, `reveal`, `isRedacted`, `secret(schema)` |
| D-52 | Schedule details | 2 | a: `times` counts retries; `repeat(op, { until })` |
| D-53 | Test clock | 1 | a: `fakeClock({ now? })`, `advance`, `set`, `pending` |
| D-54 | HTTP server adapters | 6 | a: `opRoute` / `opHandler` with exhaustive `failures` |
| D-55 | HTTP client | 2 | a: Tested `fetch` recipe (migration: generated `src/migrated/http-client.ts` from the recipe, with the unread-body cancellation of Q-B-coreother02-14) |
| D-56 | RPC adapter | 6 | a: `clientOps` beta; streaming procedures are ops returning async iterables |
| D-57 | SQL adapters | 2 | a: `transaction`, `query`, `toDbFailure` (migration: generated in the SQL airlock, Q-MIG-02) |
| D-58 | `adapter-ai` details | 4 | a: Eight failure tags, replaceable classifier |
| D-59 | Release gates | 8 | a: API report and size gates (our repo; user code: import deletion) |
| D-60 | Docs pipeline | 7 | a: Ledger is the source of the codemod tables |

### 2.3 Out-of-scope rows (2 637 rows, 23 groups)

These upstream areas have no better-effect package. The default rewrites them to the default package of the area (verified in §3), with a generated airlock for thrown errors. Where nothing fits, F1 or F3 applies.

| Id | Area (rows by upstream module) | Rows | Blocker today | Default | Kind | BYO | Conf | Residual risk |
|---|---|---|---|---|---|---|---|---|
| OS-01 | AI providers (`ai`: openai 63, amazon-bedrock 48, openai-compat 41, anthropic 30, ai 26, cloudflare 18, openrouter 16, typesafe 2; 4 doc rows) | 248 | Not handled | Provider → `@ai-sdk/<provider>` (openai, anthropic, amazon-bedrock, google, openai-compatible) or `@openrouter/ai-sdk-provider`; Cloudflare Workers AI → `@ai-sdk/openai-compatible` against the Workers AI OpenAI-compatible endpoint (the dedicated provider package is deprecated); typesafe client → generated `fetch` client + valibot; errors → `toAiFailure` | b, e | `areas.ai` | M | Provider option names differ; Cloudflare-specific features beyond the compatible endpoint go through F1 |
| OS-02 | Schema extras (Schema 235, JsonSchema 15, representation 5, transformation 1) | 256 | Not handled | valibot equivalents; JSON Schema → `@valibot/to-json-schema` / `toJsonSchema` (**D-33 a**); anything without a valibot action → `v.custom` with the predicate the old schema used | a, e | `areas.validator` | M | Error message texts differ |
| OS-03 | Property testing (Arbitrary 31) | 31 | Not handled | `fast-check` generators derived from the migrated valibot schema by T-11 (string, number, object, array, union, literal, optional); other actions → `fc.anything().filter(is(schema))` | a, e | `areas.property-testing` | M | Filtered generators can be slow |
| OS-04 | SQL drivers (pg 156, mssql 15, sql 13, clickhouse 8, sqlite-wasm 6, sqlite-react-native 5, pglite 2, d1 1, mysql2 1, sqlite-do 1) | 208 | Not handled | pg → `pg` + Kysely `PostgresDialect`; mysql2 → `mysql2` + `MysqlDialect`; SQLite on Node → `better-sqlite3` + `SqliteDialect`; Bun SQLite → `bun:sqlite` + generated dialect shim; libSQL → `@libsql/client` via generated dialect shim; PGlite → `@electric-sql/pglite` + Kysely `PGliteDialect`; SQL Server → `tedious` + `tarn` + `MssqlDialect`; D1 and Durable Object SQLite → `drizzle-orm` drivers (C36 convention, Q-C37-01); SQLite WASM → `@sqlite.org/sqlite-wasm` + shim; ClickHouse → `@clickhouse/client` in `deps`; React Native SQLite → F1 airlock around the driver the old package used (outside the runtime floor, **D-13 a**) | c, e | `areas.sql` | M | Listen/notify and pipelining of the old Postgres client are recorded gaps (C36); F1 for those calls |
| OS-05 | Protocol buffers (167) | 167 | Not handled | `@bufbuild/protobuf` 2.x (`create`, `toBinary`, `fromBinary`); message schemas are regenerated with the user's existing `.proto` files through the protoc plugin step in `package.json` scripts; decode failures → `BadMessage { cause }` | e, c | `areas.protobuf` | L | Needs `.proto` sources; when absent, F3 writes descriptors from the old schema declarations |
| OS-06 | Cluster, entities and workflows (cluster 163, workflow 53, 6 doc rows) | 222 | Not handled | Durable workflows and activities → `@dbos-inc/dbos-sdk` (Postgres-backed library, the old workflow engine also persisted to SQL); entity messaging on one node → F3 in-process entity registry over `taskMap` (N-C09-02) with the same mailbox order; sharding across nodes → F3 + report entry "single-node semantics" | e, d | `areas.workflow` | L | Multi-node sharding is not reproduced by default; durable state from the old engine is not migrated (fresh start) |
| OS-07 | CLI (157) | 157 | Not handled | `citty` commands generated from the old command tree; `runCli` alias of citty's `runMain` (CONVENTIONS C14); prompts → `@clack/prompts` only when used (not in §3: verify at first use) | e | `areas.cli` | M | Help-text layout differs |
| OS-08 | Chat bots (142) | 142 | Not handled | Per platform (CONVENTIONS C06): `@slack/bolt`, `discord.js`, `grammy`, `@microsoft/teams.apps`, WhatsApp Cloud API through `fetch`; an app-owned `ChatPort` generated from the old port's shape (**D-14 b**, Q-C06-01: recipe) | c, e | `areas.chat` | L | Event payload shapes differ per SDK |
| OS-09 | Graphs (137) | 137 | Not handled | `graphology` (+ traversal written inline where the old API offered it) | e, d | `areas.graph` | M | `graphology` last published Jan 2025 (§3) |
| OS-10 | Platform and network (platform 127: cloudflare 43, browser 31, deno 17, bun 16, node 16, node-shared 4; net 80; file system 1) | 208 | Not handled | Native APIs (`fetch`, `WebSocket`, `node:net`, `node:fs/promises`, KV and Durable Object bindings), with the C30 socket failure tags and the `FsError` airlock; browser storage → native IndexedDB in an F1 airlock | d, c | `areas.fs` | M | — |
| OS-11 | Encodings (98) | 98 | Not handled | Native `TextEncoder`/`TextDecoder`, `Uint8Array` base64/hex with `Buffer` fallback (CONVENTIONS runtime floor), `csv-parse`/`csv-stringify`, `@msgpack/msgpack`, `splitLines` | d, e | `areas.csv`, `areas.msgpack` | M | — |
| OS-12 | Reactivity and atoms (reactivity 95, atom 49) | 144 | Not handled | `@tanstack/query-core` for server state, `nanostores` for client state (**D-27 a**, Q-C05-01); op bridge `({ signal }) => runOrThrow(op, deps, { signal })` | e | `areas.ui.server-state`, `areas.ui.client-state` | L | Framework bindings (React, Solid, Vue) are the libraries' own; render-state shapes differ |
| OS-13 | Event log and sync (83) | 83 | Not handled | F3: generated append-only event log over the SQL default (one table, ordered by sequence) with the old journal's read/write surface; sync to a remote peer → report entry | d, c | `areas.event-log` | L | Remote synchronisation is not reproduced |
| OS-14 | JOSE and crypto (jose 65, crypto 11) | 76 | Not handled | `jose`; crypto → WebCrypto (`crypto.subtle`), C17 error mapping | e, d | `areas.jwt` | M | — |
| OS-15 | Numbers (BigDecimal 49, Rational 43, BigInt 6) | 98 | Not handled | `big.js` (with `Big.DP` and `Big.RM` set from the old scale and rounding), `fraction.js`, native `bigint` | e, d | `areas.decimal`, `areas.rational` | M | Division precision is bounded by `Big.DP` (generated constant, reported) |
| OS-16 | Semantic versions (SemVer 45, ranges 22) | 67 | Not handled | `semver` | e | `areas.semver` | H | — |
| OS-17 | Data structures (Trie 30, transactional priority queue 17, hash ring 10) | 57 | Not handled | Trie → `mnemonist` `Trie`; priority queue → `mnemonist` `Heap` + MG-03 transaction rule; hash ring → F3 generated consistent-hash ring | e, d | `areas.trie` | M | — |
| OS-18 | HTTP, HTTP API, RPC, GraphQL extras (http 27, graphql 24, http-api 10, rpc 6, 4 doc rows) | 71 | Not handled | Same defaults as MG-22 to MG-25; GraphQL client → `@urql/core` + `graphql` | e | `areas.http.server`, `areas.rpc`, `areas.graphql-client` | M | — |
| OS-19 | Persistence (26) | 26 | Not handled | Key-value → `Kv` port with `keyv` (**D-23 a**); persisted queue → `pg-boss` (C25 "Queues and Redis"); Redis → F1 airlock around the old Redis client | e, c | `areas.kv`, `areas.queue` | M | — |
| OS-20 | Paths, ignore files, text diff, cron (PathFilter 18, TextDiff 16, Cron 15, IgnoreFile 4) | 53 | Not handled | `picomatch`, `diff`, `croner`, `ignore` | e | `areas.glob`, `areas.text-diff`, `areas.cron` | M | — |
| OS-21 | Logger and observability extras (Logger 8, observability 5, 2 doc rows) | 15 | Not handled | Declared `deps.log` (**D-41 a**); OTel setup at the composition root with `@opentelemetry/api` | b, e | `areas.logger` | M | — |
| OS-22 | Upstream tool modules (tools 45) | 45 | Not handled | TL-01 | — | `areas.docs` | M | — |
| OS-23 | Native data helpers (index 12, String 7, Array 6, Chunk 2, 1 doc row) | 28 | Not handled | Array and string methods | d | none | H | — |

Confidence: H 95 (OS-16, OS-23), L 758 (OS-05, -06, -08, -12, -13), M 1 784.

### 2.4 Tooling rows (328)

| Id | Area | Rows | Default | Conf |
|---|---|---|---|---|
| TL-01 | Upstream repository tools (tools 196, devtools 16, Codegen 13, index 1) | 226 | `package.json` scripts and dev dependencies rewritten: doc generator → `typedoc` (only when the old doc tool was used); dev tools → OpenTelemetry + the dev-only `liveOps()` (voice QG-02); code generation entry points → removed (they generated upstream internals) | M |
| TL-02 | SQL migrations (77) | 77 | Kysely's built-in `Migrator` with `FileMigrationProvider` (no added package); each old migration file → `export async function up(db)` using the `sql` tag; a generated one-time adoption migration copies the names of already-applied migrations from the old migration table into Kysely's table so nothing re-runs | M |
| TL-03 | Test integration (vitest 8, testing 4, cluster 4) | 16 | The user's runner stays (tests must pass the same); the old runner plugin → plain `it` + `run(op, deps, { clock })` and `fakeDeps`; `vitest` stays when it was the runner | M |
| TL-04 | Schema tooling (schema 7, representation 2) | 9 | `@valibot/to-json-schema` | M |

### 2.5 Mechanical rows (860)

Unchanged from phase 2 (outcome `exact`, conf H), with SP-01 to SP-10 applied where a mechanical row hits one of them (for example `Effect#forEach` is mechanical text but sequential by default: SP-01).

### 2.6 Import-level rows (7 749)

Already automatic (delete the import, or a native or standard expression). Three refinements, all inference (a), conf H:

- `Option` → `T | undefined` only when `T` excludes `undefined` (SP-07).
- Duration values → folded millisecond numbers (SP-06).
- Synchronous runners (`runSync` style, 3 sites in R3): when the whole effect is built from synchronous steps (T-01 proves it), the codemod emits a plain function and a plain call instead of `await run(…)`, so callers stay synchronous.

### 2.7 Transforms added or changed (T-xx)

| Id | Transform | Kind | Used by | Phase 2 name |
|---|---|---|---|---|
| T-01 | Read failure and requirement unions from the old effect's own type (declared, else inferred); fall back to F2 | a | MG-01, MG-11, all op bodies | `gen-to-op` (changed: no TODO) |
| T-02 | Convert callbacks that return effects into ops, recursively | a | MG-01, MG-22 | `catch-family` (changed) |
| T-03 | Dependency graph per entry point → `wire` in topological order, disposal, freshness | a | MG-07, MG-08 | `layer-to-wire`, `service-to-deps` |
| T-04 | Scope placement: child forks → `scope(fn, { onExit: 'abort' })` on the parent body; scoped forks → the enclosing resource scope; daemon forks → `deps.background.spawn` (**D-05 b**); forks into a named scope → that scope's handle | a | MG-01 | `fork-to-scope` |
| T-05 | Resource lifetime: the block where the old program closed the scope becomes the `await using` block; a scope required at an entry point becomes the entry's body | a | MG-01, MG-07 | `resource-to-using` |
| T-06 | Schedule compiler → plain policy functions in `src/policies.ts` | a | MG-13, MG-06 | `schedule-to-policy` |
| T-07 | Stream failure encoding (`Result` items) and push sources | a, b | MG-05 | `stream-ops` |
| T-08 | Contract synthesis: old API/RPC declarations → `@orpc/contract` router | a | MG-23 to MG-25, OS-18 | new |
| T-09 | Failure-to-response map synthesis (exhaustive `switch`, status from annotations) | a | MG-23 | new |
| T-10 | Airlock generation from a template catalogue (§9 P-10) | c | MG-02, MG-26 to MG-31, OS groups | new |
| T-11 | Schema rewrite incl. transformation pairs, brands, filters, class schemas, generator derivation | a | MG-09, OS-02, OS-03 | `schema-to-valibot` (extended) |
| T-12 | Dependency manager: add default packages (only for areas with sites), remove `effect` and `@effect/*`, install with the project's package manager | e | all | new |
| T-13 | Repair loop: type-check, widen declared failures from compiler diagnostics, re-check (bounded: 5 rounds) | a | all | new |

## 3. Default packages added to `package.json`

Verified today with `npm view` (version, licence, publish date of that version, deprecation, and a check that neither `dependencies` nor `peerDependencies` contain `effect` or `@effect/*`). A package is added only when a site in the user's code needs its area; the report lists why (§5). Versions are written as exact pins; the harness records them.

| Area | Package | Version | Licence | Version published | Groups |
|---|---|---|---|---|---|
| validator | `valibot` | 1.5.0 | MIT | 2026-09-09 | MG-09, OS-02 |
| validator | `@valibot/to-json-schema` | 1.8.0 | MIT | 2026-09-11 | MG-31, OS-02, TL-04 |
| sql | `kysely` | 0.29.9 | MIT | 2026-11-12 | MG-26, MG-27, OS-04 |
| sql | `pg` | 8.23.1 | MIT | 2026-09-30 | OS-04 |
| sql | `mysql2` | 3.24.6 | MIT | 2026-10-13 | OS-04 |
| sql | `better-sqlite3` | 13.2.0 | MIT | 2026-11-14 | OS-04 |
| sql | `@libsql/client` | 0.18.0 | MIT | 2026-09-02 | OS-04 |
| sql | `@electric-sql/pglite` | 0.6.1 | Apache-2.0 | 2026-11-27 | OS-04 |
| sql | `tedious` | 20.4.3 | MIT | 2026-11-23 | OS-04 |
| sql | `tarn` | 3.1.2 | MIT | 2026-07-08 | OS-04 |
| sql | `drizzle-orm` | 0.45.4 | Apache-2.0 | 2026-10-08 | OS-04 (D1, Durable Objects only) |
| sql | `@sqlite.org/sqlite-wasm` | 3.54.1-build1 | Apache-2.0 | 2026-10-19 | OS-04 |
| sql | `@clickhouse/client` | 1.25.0 | Apache-2.0 | 2026-11-04 | OS-04 |
| http.server | `hono` | 4.13.23 | MIT | 2026-11-26 | MG-21 to MG-23 |
| http.server | `@hono/node-server` | 2.1.11 | MIT | 2026-11-20 | MG-21 (Node only) |
| rpc | `@orpc/contract`, `@orpc/server`, `@orpc/client`, `@orpc/openapi` | 1.16.7 | MIT | 2026-11-28 | MG-24, MG-25 |
| ai | `ai` | 7.0.184 | Apache-2.0 | 2026-11-27 | MG-28, MG-29 |
| ai | `@ai-sdk/openai` | 4.0.125 | Apache-2.0 | 2026-11-26 | OS-01 |
| ai | `@ai-sdk/anthropic` | 4.0.111 | Apache-2.0 | 2026-11-27 | OS-01 |
| ai | `@ai-sdk/amazon-bedrock` | 5.0.150 | Apache-2.0 | 2026-11-27 | OS-01 |
| ai | `@ai-sdk/google` | 4.0.128 | Apache-2.0 | 2026-11-26 | OS-01 |
| ai | `@ai-sdk/openai-compatible` | 3.0.96 | Apache-2.0 | 2026-11-26 | OS-01 (incl. Workers AI) |
| ai | `@openrouter/ai-sdk-provider` | 3.1.0 | Apache-2.0 | 2026-09-19 | OS-01 |
| mcp | `@modelcontextprotocol/server`, `@modelcontextprotocol/client` | 2.4.0 | Apache-2.0 | 2026-10-23 | MG-30, MG-31 |
| otel | `@opentelemetry/api` | 1.10.0 | Apache-2.0 | 2026-10-20 | MG-16, OS-21, D-43 rows |
| cron | `croner` | 11.0.1 | MIT | 2026-11-14 | MG-13, OS-20 |
| breaker | `cockatiel` | 4.0.0 | MIT | 2026-05-26 | D-22 rows (only when the old code built a breaker) |
| cli | `citty` | 0.2.2 | MIT | 2026-04-01 | MG-09, OS-07 |
| property-testing | `fast-check` | 4.11.0 | MIT | 2026-11-21 | OS-03 |
| protobuf | `@bufbuild/protobuf` | 2.17.0 | Apache-2.0 AND BSD-3-Clause | 2026-11-05 | OS-05 |
| jwt | `jose` | 6.2.18 | MIT | 2026-11-18 | OS-14 |
| csv | `csv-parse` / `csv-stringify` | 7.0.3 / 6.9.0 | MIT | 2026-09-25 | MG-05, OS-11 |
| msgpack | `@msgpack/msgpack` | 3.1.3 | ISC | 2025-12-26 | MG-05, OS-11 |
| decimal | `big.js` | 7.0.1 | MIT | 2025-04-21 | OS-15 |
| rational | `fraction.js` | 5.3.4 | MIT | 2025-08-22 | OS-15 |
| semver | `semver` | 7.8.6 | ISC | 2026-11-02 | OS-16 |
| graph | `graphology` | 0.26.0 | MIT | 2025-01-26 | OS-09 |
| text-diff | `diff` | 9.0.0 | BSD-3-Clause | 2026-04-13 | OS-20 |
| glob | `picomatch` | 4.0.7 | MIT | 2026-08-24 | OS-20 |
| ignore-file | `ignore` | 7.0.17 | MIT | 2026-11-25 | OS-20 |
| trie | `mnemonist` | 0.40.8 | MIT | 2026-11-08 | OS-17 |
| kv | `keyv` | 6.1.0 | MIT | 2026-10-06 | OS-19 |
| queue | `pg-boss` | 12.40.0 | MIT | 2026-11-25 | OS-19 |
| ui.server-state | `@tanstack/query-core` | 5.108.4 | MIT | 2026-11-23 | OS-12 |
| ui.client-state | `nanostores` | 1.5.5 | MIT | 2026-10-06 | OS-12 |
| workflow | `@dbos-inc/dbos-sdk` | 5.7.0 | MIT | 2026-11-24 | OS-06 |
| chat | `@slack/bolt` | 5.1.0 | MIT | 2026-09-02 | OS-08 |
| chat | `discord.js` | 14.28.1 | Apache-2.0 | 2026-11-03 | OS-08 |
| chat | `grammy` | 1.48.0 | MIT | 2026-11-22 | OS-08 |
| chat | `@microsoft/teams.apps` | 2.2.1 | MIT | 2026-11-10 | OS-08 |
| graphql-client | `@urql/core` + `graphql` | 6.0.3 + 17.1.0 | MIT | 2026-06-22 / 2026-11-04 | MG-12, OS-18 |
| test-runner | `vitest` (kept or added only if the old runner plugin implied it) | 5.1.2 | MIT | 2026-11-25 | TL-03 |
| docs | `typedoc` (only if the old doc tool was used) | 0.28.20 | Apache-2.0 | 2026-07-05 | TL-01 |

Considered and not chosen (verified today): `workers-ai-provider` 4.0.1 (deprecated; the compatible endpoint is used), `chat` 4.45.0 (Vercel Chat SDK, MIT: peer dependencies on a beta `workflow` package and on `zod`; per-platform SDKs kept, as C06), `kysely-bun-sqlite` 0.4.0 (last published 2025-05; generated shim instead), `mitata` 1.0.34 (last published 2025-02; `tinybench` used in the harness), `@opentelemetry/sdk-trace-base` 2.12.0 (deprecated). Excluded by licence (CONVENTIONS): `postgres` (Unlicense), `lru-cache` (BlueOak).

Tools the codemod itself uses (dev side, never added to the user's dependencies): `ts-morph` 28.0.0 MIT (Q-API-codemod-01), `@ast-grep/napi` 0.51.3 MIT, `@rslib/core` 1.1.0 MIT, `@rsbuild/core` 2.3.5 MIT, `@rstest/core` 0.12.6 MIT, `@rslint/core` 0.10.1 MIT, `tinybench` 6.2.5 MIT, `typescript` 7.0.2 Apache-2.0 (plus the project's own TypeScript).

## 4. Two modes and the configuration file

- **Default mode**: no configuration file needed. Every area uses §2 and §3.
- **BYO mode** ("bring your own"): the user maps an area to their package and, for areas with a contract, to a module in their project that implements it. Areas not listed fall back to the defaults unless `strictByo` is true (then a missing area is exit code 2). The codemod checks each BYO package with the registry: an Effect-based package is refused (exit 2); a non-permissive licence or a deprecated version is a warning in the report (the user's choice).

`be-migrate.config.ts` (erasable syntax only; runs under Node type stripping):

```ts
// Types shipped by @better-effect/codemod (to add to codemod.d.ts, §9 P-01).

/** Areas a user can override. One area = one kind of third-party capability. */
export type Area =
  | "sql" | "sql.migrations" | "http.server" | "http.client" | "rpc" | "graphql-client"
  | "ai" | "mcp" | "cli" | "chat" | "workflow" | "queue" | "kv" | "event-log"
  | "ui.server-state" | "ui.client-state" | "validator" | "property-testing" | "protobuf"
  | "jwt" | "csv" | "msgpack" | "decimal" | "rational" | "semver" | "graph" | "cron"
  | "glob" | "ignore-file" | "text-diff" | "trie" | "fs" | "logger" | "config"
  | "test-runner" | "docs";

export interface PackageChoice {
  /** npm name, e.g. "drizzle-orm". */
  readonly name: string;
  /** Exact version or range written to package.json. */
  readonly version: string;
  /** Add to devDependencies instead of dependencies. Default false. */
  readonly dev?: boolean;
}

export interface AreaOverride<C = unknown> {
  /** Packages to add for this area instead of the defaults. */
  readonly packages: readonly PackageChoice[];
  /**
   * Module (path relative to the config) implementing the area's contract `C`.
   * Migrated code imports the contract's names from it; the compiler checks the module
   * against `AreaContracts[area]` with `satisfies`.
   */
  readonly module?: string;
  /** The user's airlock for this package. Default: a generated `airlocks/<name>.ts`. */
  readonly airlock?: string;
}

/** Console-compatible logger placed in deps as `log` (D-41 a). */
export interface MigratedLogger {
  debug(message: string, fields?: object): void;
  info(message: string, fields?: object): void;
  warn(message: string, fields?: object): void;
  error(message: string, fields?: object): void;
  child(attributes: Readonly<Record<string, unknown>>): MigratedLogger;
}

/** Contracts that BYO modules implement (the defaults implement the same contracts). */
export interface AreaContracts {
  readonly sql: {
    /** Build the handle placed in deps as `db`. */
    readonly open: (env: Readonly<Record<string, string | undefined>>) => unknown;
    /** Run `body` with a transaction handle that replaces `db` in deps. */
    readonly transaction: <A>(db: unknown, body: (trx: unknown) => Promise<A>, signal: AbortSignal) => Promise<A>;
    /** Run a tagged-template query and return its rows. */
    readonly query: (db: unknown, strings: TemplateStringsArray, ...values: readonly unknown[]) => (signal: AbortSignal) => Promise<readonly unknown[]>;
  };
  readonly logger: {
    readonly make: (attributes?: Readonly<Record<string, unknown>>) => MigratedLogger;
  };
  readonly kv: {
    readonly get: (key: string, signal: AbortSignal) => Promise<unknown>;
    readonly set: (key: string, value: unknown, ttlMs: number | undefined, signal: AbortSignal) => Promise<void>;
    readonly delete: (key: string, signal: AbortSignal) => Promise<void>;
  };
  readonly queue: {
    readonly send: (queue: string, message: unknown, signal: AbortSignal) => Promise<void>;
    readonly work: (queue: string, handle: (message: unknown, signal: AbortSignal) => Promise<void>) => AsyncDisposable;
  };
  readonly "http.server": {
    /** Mount one route; the codemod emits one call per old endpoint. */
    readonly route: (method: string, path: string, handle: (request: Request, signal: AbortSignal) => Promise<Response>) => void;
  };
}

export interface Semantics {
  /** SP-01. Default "preserve": write `concurrency: 1` where the old code ran sequentially. */
  readonly collectionConcurrency?: "preserve" | "better-effect-default";
  /** SP-03. Default "abort". */
  readonly forkExit?: "abort" | "join";
  /** SP-04. Default "wait-for-cleanup". */
  readonly timeout?: "wait-for-cleanup" | "deadline";
  /** F2. Default "unknown-failure". */
  readonly untypedErrors?: "unknown-failure" | "defect";
  /** SP-09. Default "preserve" (no automatic retry in migrated airlocks). */
  readonly airlockTransient?: "preserve" | "enable";
}

export interface HarnessOptions {
  /** Git ref of the "before" tree. Default: HEAD at start. */
  readonly before?: string;
  /** Repetitions per measurement. Defaults: HARNESS_DEFAULTS (§7.5). */
  readonly runs?: { readonly typecheck?: number; readonly coldStart?: number; readonly bench?: number };
  /** Fail with exit code 5 when a gate is exceeded. Default false (report only). */
  readonly gate?: boolean;
  /** Extra bench files (tinybench) run before and after, migrated like the rest. */
  readonly benches?: readonly string[];
  /** Entry points to bundle; default: package.json exports/bin/main and bundler config entries. */
  readonly entries?: { readonly [name: string]: string };
}

export interface MigrationConfig {
  readonly mode: "default" | "byo";
  readonly areas?: { readonly [A in Area]?: AreaOverride<A extends keyof AreaContracts ? AreaContracts[A] : unknown> };
  /** BYO only: every area the project uses must be listed. Default false. */
  readonly strictByo?: boolean;
  readonly semantics?: Semantics;
  /** Old major version of the input. Default "4"; "3" uses the alias table (Q-API-codemod-07). */
  readonly from?: "3" | "4";
  readonly output?: {
    /** Default "airlocks". */
    readonly airlocksDir?: string;
    /** Default "src/migrated". */
    readonly generatedDir?: string;
    /** Default "be-migration". */
    readonly reportDir?: string;
  };
  readonly install?: { readonly packageManager?: "npm" | "pnpm" | "yarn" | "bun"; readonly run?: boolean };
  readonly harness?: HarnessOptions;
}

/** Identity function that gives the config its type. */
export declare function defineMigration(config: MigrationConfig): MigrationConfig;
```

Example (BYO for SQL only):

```ts
import { defineMigration } from "@better-effect/codemod";

export default defineMigration({
  mode: "byo",
  areas: {
    sql: {
      packages: [{ name: "drizzle-orm", version: "0.45.4" }, { name: "pg", version: "8.23.1" }],
      module: "./src/db/area.ts",
    },
  },
});
```

The `module` is how a user's package plugs in without the codemod knowing its API: migrated code calls `open`, `transaction` and `query` from that module, and the compiler checks the module with `satisfies AreaContracts["sql"]`.

## 5. Migration report

Written to `be-migration/report.md` and `be-migration/report.json` (and printed as a summary). The JSON is the source; the Markdown is rendered from it.

### 5.1 JSON (types)

```ts
export type SiteOutcome = "exact" | "inferred" | "defaulted" | "fallback";
export type Confidence = "high" | "medium" | "low";
export type TargetKind =
  | "native"          // platform or plain TypeScript
  | "better-effect"   // @better-effect/<pkg>
  | "added-package"   // a default package added by the migration
  | "byo-package"     // the user's package (BYO mode)
  | "airlock"         // generated airlocks/<lib>.ts
  | "generated"       // generated helper in src/migrated/
  | "deleted";        // import removed, nothing replaces it

export interface SiteRecord {
  /** Stable id: "<file>:<line>:<column>". */
  readonly id: string;
  readonly line: number;
  readonly column: number;
  readonly from: { readonly module: string; readonly name: string };
  readonly to: { readonly kind: TargetKind; readonly module?: string; readonly name?: string };
  /** Ledger row id and ref, e.g. "packages/effect/Effect#forEach", "C08:1074". */
  readonly row: { readonly id: string; readonly ref: string };
  /** Group of this document, e.g. "MG-01", "OS-04", "OQ:D-06". */
  readonly group: string;
  readonly outcome: SiteOutcome;
  readonly confidence: Confidence;
  /** SP-xx rules applied at this site. */
  readonly semantics: readonly string[];
  /** R5 decisions and questions whose recommended answer was used: "D-06", "Q-C08-10". */
  readonly decisions: readonly string[];
  readonly fallback?: { readonly kind: "F1" | "F2" | "F3"; readonly reason: string };
}

export interface FileRecord {
  readonly file: string;
  readonly changed: boolean;
  readonly sha256Before: string;
  readonly sha256After: string;
  readonly sites: readonly SiteRecord[];
}

export interface DependencyChange {
  readonly name: string;
  readonly version: string;
  readonly licence: string;
  readonly published: string;        // ISO date of that version
  readonly dev: boolean;
  readonly area: string;
  readonly sites: number;            // sites that needed it
  readonly verifiedAt: string;       // ISO time of the registry check
  readonly effectFree: true;         // no effect / @effect/* in dependencies or peers
}

export interface MigrationReport {
  readonly schemaVersion: 1;
  readonly tool: { readonly name: "@better-effect/codemod"; readonly version: string; readonly mappingsHash: string };
  readonly startedAt: string;
  readonly finishedAt: string;
  readonly mode: "default" | "byo";
  readonly configHash: string;
  readonly project: { readonly root: string; readonly tsconfig: string; readonly gitBefore: string; readonly gitAfter?: string };
  readonly summary: {
    readonly files: number;
    readonly filesChanged: number;
    readonly sites: number;
    readonly byOutcome: Readonly<Record<SiteOutcome, number>>;
    readonly byConfidence: Readonly<Record<Confidence, number>>;
    readonly byTarget: Readonly<Record<TargetKind, number>>;
    readonly byGroup: Readonly<Record<string, number>>;
    readonly semantics: Readonly<Record<string, number>>;
    readonly repairRounds: number;
  };
  readonly dependencies: { readonly added: readonly DependencyChange[]; readonly removed: readonly { readonly name: string; readonly version: string }[] };
  readonly generated: { readonly airlocks: readonly string[]; readonly helpers: readonly string[]; readonly policies?: string };
  readonly files: readonly FileRecord[];
  readonly check: CheckResult;
  readonly harness?: HarnessResult;      // §7.6
  readonly exitCode: number;
}

export interface CheckFinding {
  readonly rule: string;                 // e.g. "@better-effect/no-effect-import", "CK-02"
  readonly file: string;
  readonly line?: number;
  readonly message: string;              // what is wrong and how to fix it, for agents
}
export interface CheckResult { readonly findings: readonly CheckFinding[]; readonly warnings: readonly CheckFinding[]; readonly clean: boolean }
```

### 5.2 Markdown (rendered)

```text
# be-codemod migration report
Mode default · tool 0.x · mappings 3f2a… · 2026-11-29T14:02Z · git 5e583e2 → (working tree)

## Summary
Files 23 (changed 17) · sites 182
Outcome   exact 125 · inferred 49 · defaulted 8 · fallback 0
Confidence high 151 · medium 31 · low 0
Target    native 61 · @better-effect 102 · added package 0 · airlock 3 · generated 2 · deleted 14
Semantic rules applied  SP-04 ×1, SP-05 ×1, SP-06 ×6
Check     clean (0 findings) · repair rounds 1

## Dependencies
Added: none
Removed: effect 4.1.4
Added @better-effect/*: core, wire, cache, schedule, adapter-lambda

## Files
### src/delivery.ts (14 sites)
| Line | From | To | Row | Outcome | Conf | Rules |
| 88 | Effect.timeoutOrElse | generated timeoutAfterCleanup (src/migrated/timeout.ts) | C08:1158 | defaulted | M | SP-04 |
| 156 | Effect.retry + Schedule.spaced | @better-effect/schedule retry({ times: 1, delay, retryOnError }) | C08:1147 | inferred | H | SP-05 |
…
## Fallbacks
None.
## Decisions used (recommended, not decided)
D-05 b, D-41 a (Q-C09-06), …
```

(The numbers in the example are illustrative of the format, not a prediction; the R3 inventory is in §7.7.)

## 6. Check command and the `migrate-from-effect` lint preset

### 6.1 What `be-codemod check` checks

| Id | Check | Where | Severity | Kind of check (meta-rule) |
|---|---|---|---|---|
| CK-01 | No import, export-from, dynamic `import()`, `require()` or `import type` that resolves to `effect`, `effect/*` or `@effect/*` (including `npm:`/`jsr:` specifiers and `tsconfig` `paths` aliases) | source | error | lint `no-effect-import` (types: resolution) |
| CK-02 | No `effect` or `@effect/*` in `dependencies`, `devDependencies`, `peerDependencies`, `optionalDependencies`, `overrides`, `resolutions`, `pnpm.overrides` | `package.json` | error | check (JSON) |
| CK-03 | No Effect package in the lockfile's transitive tree | lockfile | warning; error with `--strict` | check (lockfile); the chain of parents is printed (Q-MIG-07) |
| CK-04 | No Effect reference in tool configs: bundler externals and aliases, `tsconfig` `paths` and `compilerOptions.plugins` (the old language service), test setup files, lint plugins | config files | error | check |
| CK-05 | No surviving old patterns once imports are gone: generator op bodies, pipe chains on op values, option/either/exit literal shapes (`_tag` of `Some`, `None`, `Left`, `Right`, `Success`, `Failure`) used as data, duration strings, the old runtime symbols | source | error | lint (`no-generator-ops`, `no-pipe-chains` from voice QG-11; NEW `no-effect-data-shape`, `no-duration-string`) |
| CK-06 | Every generated airlock exports an explicit error union and `classify` returns it | `airlocks/` | error | compiler (voice airlock rule) |
| CK-07 | Fallback sites listed | report | info | report only (not a finding) |
| CK-08 | Mentions in docs and READMEs | `*.md` | info | report only |

`check` passes (exit 0) when CK-01, CK-02, CK-04, CK-05 and CK-06 have zero findings, and CK-03 too under `--strict`.

### 6.2 Relation to the lint preset

`@better-effect/lint` gets a fourth preset, `configs["migrate-from-effect"]` (§9 P-08), next to `recommended`, `all` and `strict`. It contains the source rules of CK-01 and CK-05 at `error`, plus the QG-10 correctness rules that catch the usual migration slips at `error`: `no-floating-op`, `no-throw-failure`, `no-fail-without-return`, `no-instanceof-failure`, `no-promise-all-of-ops`, `no-nested-run`, `no-raw-throwing-call` (voice), `forward-signal` (voice; the phase 2 rule is `no-dropped-signal`).

- **Done = zero findings of this preset.** The preset is the safety net in the editor and in CI; it does not read `package.json` or lockfiles, which is why `check` exists. `check` runs the preset (with types) and then CK-02, CK-03, CK-04, CK-06.
- Every message says what is wrong and how to fix it, in plain words, for agents (voice meta-rule), for example:
  - `no-effect-import`: "This file still imports 'effect/Schedule'. Run `be-codemod migrate --only src/x.ts`, or replace `Schedule.spaced(250)` with `{ delay: 250 }` in the `retry` options (row C11:252)."
  - `no-effect-data-shape`: "This object uses `_tag: 'Some'` as data. better-effect uses `T | undefined`, or `{ kind: 'some', value }` when `undefined` is a valid value. `_tag` is reserved for Tagged failures."
  - `no-duration-string`: "Durations are milliseconds. Replace '5 seconds' with 5_000."
- The agent guide (`llms.txt`) gets a section "Migrating from Effect" with the commands, the exit codes and the rule list (meta-rule: everything an agent can forget is in a check and in the guide).

### 6.3 Exit codes of `check`

| Code | Meaning |
|---|---|
| 0 | Clean |
| 1 | Findings (Effect imports, dependencies, config references or patterns remain) |
| 2 | Usage or configuration error |
| 7 | Internal error |

## 7. Before/after harness

### 7.1 What it runs

| Id | Measurement | How | Repetitions (default) | Output |
|---|---|---|---|---|
| HM-01 | Tests | The project's own runner and script (`npm test` or the detected runner: Rstest, Vitest, Jest, `node --test`, Mocha), machine-readable reporter (JSON or JUnit) | 3 (flake detection) | per test id: status, duration |
| HM-02 | Bundle size per entry | Rslib (library and Node entries; bundle mode, ESM, target node or the project's target) or Rsbuild (web apps with an HTML entry), same config before and after; the project's own bundler config is used when it exists (R3 has `rslib.config.ts`) | 1 build | raw, minified, min + gzip level 9, min + brotli level 11 (gzip and brotli through `node:zlib`) |
| HM-03 | I/O-bound performance | Each entry is driven with fixtures found in its tests (Lambda events, HTTP requests) against local fake upstreams on `node:http` with a fixed 5 ms latency; concurrency 32; 1 000 invocations after 100 warm-up | 5 rounds | throughput, p50, p99 latency |
| HM-04 | Tight-loop performance | Same invocations, fakes answer at once, sequential, 10 000 iterations, `tinybench` | 5 rounds | ns per invocation, ops/s |
| HM-05 | Memory | HM-03 under `node --expose-gc`; samples of `process.memoryUsage()` every 100 ms; peak RSS from `process.resourceUsage().maxRSS` | with HM-03 | steady-state heap after GC, peak RSS |
| HM-06 | Type-check time | `tsc --noEmit --extendedDiagnostics -p <tsconfig>` with the project's TypeScript, and with TypeScript 7.0.2 (verified today that 7.0.2 prints the same fields) | 5 | Check time, Total time, Memory used, Types, Instantiations, Files |
| HM-07 | Cold start | Fresh process per run: time to `import()` the entry plus the first invocation with a fixture; Lambda entries are called with an event | 30 | median, p95 |
| HM-08 | Project benches | `*.bench.ts` files of the project (if any), migrated like the rest, run with `tinybench` | 5 | as defined by the bench |

When no fixture can be found for an entry, HM-03 to HM-05 fall back to the test suite as a workload (per-test durations over 5 runs), labelled "proxy" in the output.

### 7.2 "Must pass the same"

- The set of test ids and their statuses after migration must equal the set before (a test that failed before must still fail; a new or missing id is a difference). A test whose status changes between the 3 runs of one side is "flaky": excluded from equality and listed.
- The codemod never renames tests and never edits assertions. The harness verifies it: every `expect(…)`/`assert…(…)` call text in test files is unchanged except for sub-expressions that were Effect API calls (each such change is listed). This stops the migration from "passing" by weakening a test.
- A difference is exit code 4, always (not only with `--gate`).

### 7.3 Reproducibility

- Tool versions are pinned by the codemod's own lockfile and recorded: `@rslib/core` 1.1.0, `@rsbuild/core` 2.3.5, `@rstest/core` 0.12.6 (the harness's own tests), `tinybench` 6.2.5, `typescript` 7.0.2, `ts-morph` 28.0.0 (all verified today with `npm view`, all MIT or Apache-2.0).
- Before and after run in two `git worktree`s of the same repository; each is installed with the frozen lockfile; the Node version must satisfy `engines` (refusal is exit 6; `--allow-node-mismatch` records the mismatch instead).
- Recorded with every result: Node and V8 versions, OS type and kernel release, architecture, CPU model, count and speed, total memory, cgroup CPU quota (`/sys/fs/cgroup/cpu.max` on Linux) and the CPU frequency governor where readable, CI provider variables, git SHAs before and after, lockfile hashes, config hash, random seed (fixed, also given to `seeded()` fakes), full command line.
- Statistics: median, p95, median absolute deviation, coefficient of variation; a series with CV above 5 % is re-run up to twice and then marked "noisy"; ratios after/before come with a bootstrap 95 % interval (fixed seed).

### 7.4 Rstack first

The harness bundles with Rslib or Rsbuild, tests its own code with Rstest and lints its own code with Rslint where Rslint supports the rule (voice "Tooling"). The **project's** tests run with the project's runner, because QG-03 asks that the original tests pass, not tests ported to another runner.

### 7.5 Gates (named defaults, `HARNESS_DEFAULTS`)

Tests are always a gate (exit 4). The rest fail only with `--gate` (exit 5):

| Gate | Default | Source |
|---|---|---|
| Bundle min + gz per entry | after ≤ before | QG-08 |
| I/O throughput | after ≥ 0.90 × before | QS-10 (≤ 10 % overhead) |
| Tight loop ns per invocation | after ≤ 1.10 × before | QG-09 |
| Steady-state heap | after ≤ 1.10 × before | QG-09 |
| Type-check Check time | after ≤ 1.30 × before | QS-04 ratio |
| Cold start median | after ≤ 1.10 × before | QG-08, QG-09 |

### 7.6 Output

`be-migration/harness.json` (embedded in the report as `harness`) and `be-migration/harness.md`, published with the migration report:

```ts
export interface Series { readonly n: number; readonly median: number; readonly p95: number; readonly mad: number; readonly cv: number; readonly noisy: boolean; readonly unit: string }
export interface SideResult {
  readonly gitSha: string;
  readonly tests: { readonly total: number; readonly passed: number; readonly failed: number; readonly flaky: readonly string[] };
  readonly bundles: { readonly [entry: string]: { readonly raw: number; readonly min: number; readonly minGzip: number; readonly minBrotli: number } };
  readonly io: { readonly [entry: string]: { readonly throughput: Series; readonly p50: Series; readonly p99: Series; readonly proxy: boolean } };
  readonly loop: { readonly [entry: string]: Series };
  readonly memory: { readonly heapAfterGc: Series; readonly peakRss: number };
  readonly typecheck: { readonly [tsVersion: string]: { readonly checkTime: Series; readonly totalTime: Series; readonly memoryKb: number; readonly types: number; readonly instantiations: number; readonly files: number } };
  readonly coldStart: { readonly [entry: string]: Series };
  readonly benches: { readonly [name: string]: Series };
}
export interface HarnessResult {
  readonly machine: { readonly os: string; readonly kernel: string; readonly arch: string; readonly cpu: string; readonly cpus: number; readonly memoryBytes: number; readonly cpuQuota?: string; readonly governor?: string; readonly ci?: string };
  readonly runtime: { readonly node: string; readonly v8: string };
  readonly tools: { readonly [name: string]: string };
  readonly seed: number;
  readonly before: SideResult;
  readonly after: SideResult;
  readonly testsEqual: boolean;
  readonly assertionsUnchanged: boolean;
  readonly gates: readonly { readonly id: string; readonly limit: string; readonly ratio: number; readonly passed: boolean }[];
}
```

### 7.7 First sample: the Stripe webhook router (R3)

What it is (read from the code today): `zephyr-iac-ephemeral/lambda/stripe-webhook-router` at `5e583e2`, a Lambda (`nodejs24.x`, `engines: node >= 24`) on `effect` 4.1.4, 2 040 lines in 14 source files and 7 test files (6 suites plus fixtures). It already uses Rstack: Rslib 1.0.7 bundles `src/index.ts` into `dist/lambda.mjs` with Effect inlined and the AWS SDK external; Rstest 0.12.6 runs the tests; TypeScript 5.9.3.

Inventory (qualified uses of the old API, `grep` over `src/` and `test/`): 17 import lines, 182 uses of 56 distinct APIs. Against today's mapping table: 125 uses are mechanical or import-level (core mechanical 53, platform 49, not-needed 18, wire mechanical 5), 57 are guided (core 31, wire 20, cache 4, schedule 2), 0 manual. Under this design all 182 get a default: MG-01, MG-07, MG-11, MG-13 plus the import level; no out-of-scope area is used, so **no third-party package is added**; `effect` is removed and `@better-effect/core`, `wire`, `cache`, `schedule`, `adapter-lambda` are added.

Sites that exercise the new rules:

| Site | Old use (described) | Default | Rule |
|---|---|---|---|
| `src/handler.ts:67` | Map over targets with unbounded concurrency | `all(targets.map(…), { concurrency: 'unbounded' })` (option copied) | SP-01 |
| `src/delivery.ts:88` | Timeout with a fallback value | `timeoutAfterCleanup(sub, ms, { orElse })` (generated helper; `'deadline'` would give core `timeout`) | SP-04, D-03 a |
| `src/delivery.ts:156` | Retry once with a fixed spacing, then recover one tag | `recover(retry(sub, { times: 1, delay: RETRY_DELAY, retryOnError: () => true }), { RetryableOutcome: … })` | SP-05, D-12 a, D-52 a |
| `src/targets.ts:117`, `src/secrets.ts:25` | Caches with a TTL and a lookup function | `memo(op, { key, ttl, capacity })` (N-C08-01) | MG-11 |
| `src/handler.ts:160` | Managed runtime built from the merged layers | `lazy(() => wire({ … }))` and `lambdaHandler({ deps, handle })` (Q-API-adapter-lambda-01, recommended); `src/index.ts` stays the only wiring file and keeps the `handler` export (QS-03) | MG-07, D-40 a |
| `src/metrics.ts` | A custom logger layer and six log calls | declared `deps.log` with the console logger the old code defined (its format is kept because the old code built it) | D-41 a |
| 3 synchronous runner sites | Synchronous evaluation of synchronous effects | plain functions (§2.6) | T-01 |

Indicative pre-baseline, measured today in this workspace (single run, **not** the harness, and on Node 22.23.5 although `engines` asks for 24, so not admissible as a result): `dist/lambda.mjs` (built 28 Nov) is 132 572 bytes minified (matches R3's 132.6 kB, R1 RISK-08) and 35 699 bytes with gzip level 9; Rstest: 6 test files, 30 tests, 30 passed; `tsc --noEmit --extendedDiagnostics` (5.9.3): Files 1 192, Types 17 011, Instantiations 28 812, Memory used 276 841 K, Check time 1.09 s, Total time 4.29 s. Machine: Linux 6.18 x64, 2 × Xeon at 2.10 GHz, 8 GiB.

Acceptance for the sample (QS-03 and G2 S2): `check` exit 0; same 30 test ids pass, assertions unchanged; Lambda wiring changed only in `src/index.ts`; HM-02 to HM-07 recorded with Node 24 pinned; result published with the report. Q-API-codemod-03 (pilot replaces the heuristic counts by measured counts) is answered by this run.

## 8. Pipeline and CLI

### 8.1 Pipeline

```mermaid
flowchart TD
  A[preflight: clean git tree, lockfile, Node satisfies engines, tool versions] -->|fail| X6[exit 6]
  A --> B[load config: default or BYO; registry check of BYO packages]
  B -->|invalid| X2[exit 2]
  B --> C[baseline harness on the before worktree: tests x3, bundles, perf, memory, tsc, cold start]
  C --> D[load project with ts-morph; resolve every import of the effect packages]
  D --> E[index sites; match each to a ledger row and a group MG / OQ / OS / TL / IL]
  E --> F[plan: transform + default per site; semantic rules SP; packages to add; airlocks and helpers to generate]
  F --> G[apply transforms per file, atomic per file]
  G --> H[generate airlocks/, src/migrated/, src/policies.ts, deps wiring]
  H --> I[package.json: add defaults or BYO packages, remove effect; install with the frozen lockfile updated]
  I --> J[type-check]
  J -->|errors| K[repair loop T-13: widen failures from diagnostics, max 5 rounds]
  K --> J
  J -->|still failing after 5| L[F2 at the failing sites, re-check]
  L -->|still failing| X3[report + exit 3]
  J -->|clean| M[check: lint preset migrate-from-effect + CK-02..CK-06]
  L -->|clean| M
  M -->|findings| X1[report + exit 1]
  M --> N[after harness on the migrated worktree]
  N --> O[compare: tests equal, assertions unchanged, gates]
  O -->|tests differ| X4[report + exit 4]
  O -->|gate exceeded and --gate| X5[report + exit 5]
  O --> P[write report.md, report.json, harness.json] --> X0[exit 0]
```

### 8.2 CLI surface (`be-codemod`)

```text
be-codemod init     [--mode default|byo]             write be-migrate.config.ts (defaults spelled out)
be-codemod plan     [--json] [--only <glob>]          dry run: sites, groups, outcomes, packages to add, files to generate
be-codemod migrate  [--config <file>] [--only <glob>] [--from 3|4] [--no-install] [--report-dir <dir>]
                    [--semantics <key>=<value>]...     rewrite in place, then type-check, repair and check
be-codemod check    [--strict] [--json]              fail while any Effect import, dependency, config or pattern remains
be-codemod bench    [--before <ref>] [--after <ref>] [--gate] [--runs <n>] [--allow-node-mismatch]
                                                     before/after harness only
be-codemod verify   [all of the above flags]          the whole pipeline (§8.1): bench before, migrate, check, bench after
be-codemod explain  <row-id | site-id | group-id>    print the default, its kind, decisions used, BYO key
be-codemod report   [--format md|json]                re-render the last report
```

Phase 2 flags that change: `--guided todo|best-effort` and `--dry-run` are replaced by `plan` (P-01). `--tsconfig` stays as an option of every command (default `tsconfig.json`).

### 8.3 Exit codes (all commands)

| Code | Meaning | Set by |
|---|---|---|
| 0 | Success: migrated, check clean, tests equal (and gates passed when `--gate`) | all |
| 1 | Check findings: Effect still present | `check`, `migrate`, `verify` |
| 2 | Usage or configuration error (bad flag, invalid config, Effect-based BYO package, missing area under `strictByo`) | all |
| 3 | Type errors remain after the repair loop and F2 | `migrate`, `verify` |
| 4 | Tests differ before/after, or an assertion changed | `bench`, `verify` |
| 5 | A harness gate was exceeded (only with `--gate`) | `bench`, `verify` |
| 6 | Not reproducible: dirty tree, no lockfile, Node does not satisfy `engines` | `migrate`, `bench`, `verify` |
| 7 | Internal error of the tool | all |

When several apply, the highest-priority code wins: 7, 2, 6, 3, 1, 4, 5, 0. Files are written atomically (S-codemod-02); on 3 the rewritten files stay in place so the compiler output can be read, and `git` restores them.

## 9. New primitives and defaults the API specs need (for later propagation)

| Id | Item | Package | New? | Touches |
|---|---|---|---|---|
| P-01 | `migrate()` options: `mode`, `config`, `semantics`; commands `plan`, `check`, `bench`, `verify`, `explain`; `SiteRecord`/`SiteOutcome` replace `TodoSite`/`Classification` for sites; no TODO comments; `defineMigration`, `MigrationConfig`, `AreaContracts`, `MigrationReport`, `HarnessResult` types; exit codes §8.3 | `@better-effect/codemod` | NEW (changes `codemod.d.ts`, `codemod.md` §2, §4, S-codemod-05, S-codemod-07) | Q-API-codemod-02 (answer changes: no TODO, repair loop then F2), Q-API-codemod-03, Q-API-codemod-04, D-60 |
| P-02 | `airlock({ classify, transient })` | `@better-effect/core` | NEW in `phase2/api` (voice-decided name) | D-14, D-57, Q-C29-01, Q-C29-02, Q-MIG-02 |
| P-03 | `scope(fn, { onExit: 'abort' \| 'join', abandonAfter })` and the defect `AbandonedWork` | `@better-effect/core` | NEW in `phase2/api` (voice-decided) | Q-API-core-04 (decided: join default), D-38, Q-C08-04 |
| P-04 | `pushSource(setup, { capacity, overflow })`: a push-based source (emitter or callback) as an async iterable, with the overflow rules of `buffer` | `@better-effect/stream` | NEW (name to confirm, Q-MIG-04) | D-06, D-45, Q-C30-02 |
| P-05 | `yieldNow()` (voice QG-10 §5), used by migrated tight loops that the old runtime yielded in | `@better-effect/core` | NEW in `phase2/api` (voice-decided) | D-61, Q-B-coreconc03-09, Q-API-core-11 |
| P-06 | `timeoutAfterCleanup` stays a generated helper, not an export (SP-04) | codemod template | default | D-03, Q-API-core-06, Q-MIG-01 |
| P-07 | `UnknownFailure` stays generated per project (`airlocks/unknown.ts`), not an export | codemod template | default | D-30, Q-API-codemod-02, Q-MIG-05 |
| P-08 | Preset `configs["migrate-from-effect"]` and rules `no-effect-import`, `no-effect-data-shape`, `no-duration-string` (plus voice rules `no-generator-ops`, `no-pipe-chains`, `no-raw-throwing-call`, `forward-signal`, `airlock-transient-safe`) | `@better-effect/lint` | NEW (changes `lint.d.ts` `RuleName`, `configs`) | D-37, Q-API-lint-02 |
| P-09 | Default `log` dep: generated console-compatible logger with `child` | codemod template | default | D-41, Q-C09-06, Q-MIG-08 |
| P-10 | Airlock template catalogue: Postgres, MySQL, SQLite (voice), SQL Server, libSQL, ClickHouse, `fetch` (`FetchFailed`), file system (`FsError`), process (`CommandFailed`), sockets (C30 tags), AI (`toAiFailure`), MCP (`toMcpFailure`), unknown (`UnknownFailure`) | codemod templates + agent guide | NEW | D-57, D-58, Q-C09-03, Q-C30-01, Q-C29-02 |
| P-11 | F3 shim catalogue: re-entrant lock, consistent-hash ring, single-node entity registry, event log over SQL, pool over `semaphore`, SSE formatter, dialect shims for `bun:sqlite`, libSQL, SQLite WASM | codemod templates | NEW | D-46, D-47, Q-C10-02, Q-C36-01 |
| P-12 | `HARNESS_DEFAULTS` and `MIGRATION_DEFAULTS` named constants (CC-15) | `@better-effect/codemod` | NEW | Q-P05-01 (benchmark publication), QS-10 |
| P-13 | Ledger fixes: FIX-MIG-01 (`Effect#race` → `any`), FIX-MIG-02 (`Effect#forEach` and `Effect#all` default sequential: target must say `concurrency: 1` when no option is given), FIX-MIG-03 (`Effect#forkChild` → `onExit: 'abort'`, today "joined or aborted") | ledger (C08) | fix | D-04, D-61, Q-B-coreconc01-11, Q-API-core-04 |
| P-14 | `asResult` (exists), `allSettled`, `shield`, `keyed`, `lazy`, `memo`, `batch`, `gate`, `topic`, `semaphore({ partition })`, `fallback`, `runMain`, `lambdaHandler`, `opRoute`, `opHandler`, `clientOps`, `opTool`, `toAiFailure`, `toMcpFailure`: used as defaults, no change | existing | — | D-02, D-38, D-40, D-49, D-25, D-54, D-56, D-58 |

## 10. Residual risks and open questions

### 10.1 Residual risks

| Id | Risk | Mitigation |
|---|---|---|
| R-01 | A type error the repair loop cannot fix, or a test that behaves differently, still needs a person. The migration does not ask; it exits 3 or 4 with a report | Repair loop, F2, harness diff with the failing test ids; measured on R3 first |
| R-02 | Low-confidence groups (1 045 rows: RPC contracts, AI part types, MCP types, protobuf, workflows/cluster, chat, UI state, event log) change wire formats or library behaviour at the edges | Harness tests; contract tests of old clients against the new server (MG-25) |
| R-03 | Multi-node cluster sharding and remote event-log sync are not reproduced by default (F3 single node) | Report entry per site; BYO `areas.workflow` / `areas.event-log` |
| R-04 | Generated helpers (`src/migrated/`) are code the user now owns | One file per helper, fixture-tested in the codemod repo; lint `suggest-extract` treats them as named policies |
| R-05 | Phase 2 heuristics (classification) were not measured; the confidence tiers here are per group, not per site | R3 pilot, then one real project (Q-API-codemod-03) |
| R-06 | `ts-morph` 28 bundles its own compiler, not TypeScript 7 (Q-API-codemod-01) | Files it cannot parse are reported and left untouched (exit 3 if they import Effect) |
| R-07 | Recommended R5 answers may change | Tables regenerate from the ledger (D-60); the codemod needs no release |
| R-08 | Old durable state (workflow history, migration tables) is not converted beyond TL-02's adoption migration | Report entry; fresh-start note for workflows |

### 10.2 New open questions (Q-MIG, all with a recommended answer used as the default)

| Id | Question | Recommended (used) | Otherwise |
|---|---|---|---|
| Q-MIG-01 | Preserve old defaults that differ from ours (sequential collections, race = first success, fork abort on parent exit, timeout waits for cleanup), or adopt better-effect defaults during migration? | Preserve (SP-01 to SP-04); idiomatic changes are a later opt-in step | Adopt ours and list every changed site as a semantic note |
| Q-MIG-02 | Voice (airlocks, no library adapters) vs D-14 b / D-57 a (SQL adapter helpers in packages): where do `transaction` and the classifier live? | In the generated SQL airlock (`airlocks/sql.ts`); D-57's helper names reused | Keep `@better-effect/adapter-kysely` and `-drizzle` and import from there |
| Q-MIG-03 | Default SQL library: Kysely or Drizzle? | Kysely: the old tagged-template queries map 1:1 to its `sql` tag; Drizzle only for D1 and Durable Objects | Drizzle everywhere (table-first, D-34) |
| Q-MIG-04 | Name of the push-source helper | `pushSource` | `fromEmitter`, `fromCallback` |
| Q-MIG-05 | Untyped failures: `UnknownFailure` (typed) or defect? | `UnknownFailure` (nothing becomes a crash that was handled before) | Defect (smaller error unions) |
| Q-MIG-06 | Does `@better-effect/adapter-ai` stay a package (D-14 b) or become an airlock template (voice direction)? | Stays a package for the migration (largest group, 248 + 258 rows) | Airlock template + recipe |
| Q-MIG-07 | Transitive Effect dependencies (a third-party package built on it): warning or error? | Warning; error with `--strict` | Always error |
| Q-MIG-08 | Logger default when the old code used the built-in logger | Generated console-compatible JSON logger in `deps.log` | OpenTelemetry Logs |
| Q-MIG-09 | A later `be-codemod modernize` command that turns preserved defaults into idiomatic ones (drop `concurrency: 1` where safe, replace `timeoutAfterCleanup`)? | Yes, after the pilot | No |
| Q-MIG-10 | Workflows and cluster default: DBOS, or a report-only fallback? | `@dbos-inc/dbos-sdk` 5.7.0 (MIT) | Report-only F3 |
| Q-MIG-11 | Harness gate thresholds (§7.5) | As listed (from G6) | Per project |

## 11. Meta-rule: every migration rule has an ID and a named check

| Rule | Statement | Check |
|---|---|---|
| MR-01 | No Effect import remains | lint `no-effect-import` + `check` CK-01 |
| MR-02 | No Effect dependency remains | `check` CK-02, CK-03 (`--strict`) |
| MR-03 | No Effect reference in tool configs | `check` CK-04 |
| MR-04 | No old data shapes or duration strings | lint `no-effect-data-shape`, `no-duration-string` |
| MR-05 | Migration is idempotent | test (S-codemod-01 property test) |
| MR-06 | Per-file atomic writes | test (S-codemod-02) |
| MR-07 | SP-01 to SP-10 preserved | test (one fixture per rule) |
| MR-08 | Every added package is permissive, maintained, not Effect-based | test (registry check in CI of the codemod) + `check` report |
| MR-09 | Every airlock has an explicit error union matching `classify` | compiler (CK-06) |
| MR-10 | Tests pass the same and assertions are unchanged | harness HM-01, §7.2 |
| MR-11 | No TODO comments are written | test (grep over fixture output) |
| MR-12 | Every site is in the report with row id and confidence | test (report schema validation) |
| MR-13 | Harness output carries machine and tool versions | test (schema) |
| MR-14 | Agent guide has the migration section | manual review (docs checklist) |

## 12. Best practices and caveats (to discuss)

1. Run `be-codemod verify` on a clean branch; read the report's "Fallbacks" and "low confidence" sections before merging. Source type: our analysis (§1.5, §1.3).
2. Keep the preserved defaults until the tests are green, then modernize in a separate change (Q-MIG-09). Source type: design rule (QS-03 behaviour unchanged; QG-10 correctness floor).
3. Treat the harness as part of the migration, not an extra: a migration without the before run cannot prove "tests pass the same". Source type: user decision (QG-03 part 3, voice 29 Nov).
4. Do not let an agent edit test assertions to make a migration pass; the harness checks it (MR-10). Source type: our analysis.
5. Leave migrated airlocks with `transient: []` until each statement is known safe to repeat; then turn retries on with a justification comment (lint `airlock-transient-safe`). Source type: user decision (voice airlocks) + QG-10 §7.
6. Prefer BYO only for areas where the team already has a library; mixed stacks double the dependency surface. Source type: our analysis.
7. Pin Node to the `engines` range in CI before measuring; the indicative R3 numbers above were taken on Node 22 and are not admissible. Source type: measured in this workspace.
8. `graphology` (last published 2025-01), `big.js` (2025-04), `fraction.js` (2025-08) are stable but slow-moving; re-verify at each codemod release. Source type: `npm view`, 29 Nov 2026.
9. Low-confidence groups touch wire formats (RPC, AI parts, protobuf); run the old clients' contract tests against the migrated server. Source type: our analysis (MG-25, D-24).
10. The ledger's row for the old race maps to our `race`, which has different winner semantics; fix the ledger (FIX-MIG-01) before generating the table. Source type: upstream behaviour read in the reference clone, compared with D-04 a.
11. Confidence tiers are per group; the R3 pilot and one more project should replace them with per-site measurements (Q-API-codemod-03). Source type: R5 D-64 (recommended).

## Self-check

- Counts reproduce with `node phase3/scripts-mig/rows.mjs && node phase3/scripts-mig/groups.mjs && node phase3/scripts-mig/oos.mjs` (ledger state of 29 Nov: mapped 2 082 = 860 + 807 + 415; open 343; out-of-scope 2 637; tooling 328; import-level 2 874 + 3 381 + 1 494).
- Confidence totals: H 1 191 + 95 + 7 749 = 9 035; M 604 + 343 + 1 784 + 328 = 3 059; L 287 + 758 = 1 045; sum 13 139.
- Every package in §3 was checked today with `npm view` (version, licence, version date, deprecation, no `effect`/`@effect/*` in dependencies or peers).
- The TypeScript blocks of §4, §5.1 and §7.6 type-check together with `tsc --strict --erasableSyntaxOnly` on TypeScript 7.0.2 (`phase3/scripts-mig/doc-types.ts`).
- No file under `phase2/` was edited. No upstream code or doc text is quoted.
