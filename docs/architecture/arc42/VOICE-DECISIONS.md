> Synced from Google Drive (master) on 2026-12-12; do not edit here — edit on Drive.

# Voice decisions, 29 Nov 2026 (user, quality-goal review) — source for phase 3

Source: voice session + Claude Doc "better-effect: text-chat to-do from voice (29 Nov 2026)". These are USER DECISIONS (not recommendations). Earlier user decisions still stand: scope `@better-effect/*`; scope exit = join (Q-API-core-04; abort since DL-28); Q-API-stream-01/-05 decided 1 Dec late (§12, DL-131).

## 0. Meta-rule for every goal and decision

Anything an AI agent can forget is enforced by the TypeScript compiler/type check or by lint, AND written in the agent guide (`llms.txt` / agent guide). Every rule taken from a standard gets its own ID and a named check (compiler | lint rule | test | manual review), even obvious ones, so an audit walks the list row by row. Avoid boilerplate for users and agents (no-boilerplate is a goal, written with AI agents in mind). Lint messages state what is wrong and how to fix it, in plain words, for agents.

## 1. Quality goals, priority order (user confirmed)

QG-00 AI-native (top) → QG-10 Correctness (floor, never traded; QG-00 decides between options but never justifies breaking QG-10) → QG-02 Debuggable → QG-11 Readable → QG-12 Familiar names → QG-03 Interop/adoption/migration → QG-04 No lock-in → QG-08 Footprint → QG-09 No perf hit → QG-05 Types → QG-01 Learnable → QG-06 Stable → QG-07 AI-friendly (now largely inside QG-00) → QG-13 Maintainable by us → QG-14 Platform conventions (new, mandatory).

Still to be discussed in detail with the user (not yet reviewed): QG-04, QG-08, QG-09, QG-05, QG-01, QG-06, QG-07, QG-13 (draft text exists from the chat proposal; keep as draft, mark "to review").

### QG-00 AI-native

Agents write, debug and understand better-effect natively. Write: an agent with no special prompt writes correct code from `llms.txt` + agent guide; eval suite ≥ 95 % per release. Debug: every lint/type error states the fix; optional localhost dev MCP exposing live ops (later item). Understand: guessable names, errors/deps visible in types, one way per task.

### QG-10 Correctness — 7 guarantees, each with compiler and lint enforcement

1. Typed errors checked. Lint (errors): `no-throw-failure`, `no-fail-without-return`, `no-floating-op`.
2. Typed deps checked. Lint: `no-nested-run` (error), `no-unannotated-factory` (error), `no-ambient-deps` (warning, NEW: reading a global/module singleton inside an op instead of deps).
3. Cancellation: the abort signal reaches every child immediately (within one event-loop turn) AND the scope returns only after children stopped (join). Lint: `forward-signal` (error), `no-orphan-promise` (error, NEW), `no-swallowed-abort` (warning, NEW). Third-party code ignoring the signal: airlocks + lint + an EXPLICIT bounded wait `scope(fn, { abandonAfter: ms })` (default: wait forever) that reports a defect `AbandonedWork` naming the op. `bound-hard-deadlines` lint at hard-deadline edges only (Lambda, Workers handlers, `runMain` shutdown).
4. Cleanup exactly once, LIFO, on ok/failure/defect/abort, cleanup errors kept like platform `SuppressedError`. Lint: `no-undisposed-handle` (error), `no-manual-release` (warning).
5. Structured concurrency: children auto-register on `s.spawn`; join default; opt-in `scope(fn, { onExit: 'abort' })` (options last) aborts still-running children when the body returns, then waits. Lint: `no-floating-spawn`, `no-promise-all-of-ops`, `no-detached-work` (detach option stays open as Q-C08-04). Accepted trade-offs of having no fibers, each closed: `check-signal-in-loops` lint, `yieldNow()` helper for CPU loops, dev-mode live-scope list (fiber-dump substitute). "If Effect has it, we can have it, implemented properly."
6. No lost outcomes: precedence defect > typed failure > abort; the rest attached as `suppressed`. Lint: `no-empty-catch` (error), `no-catch-all-in-op` (error: a bare catch turning every error incl. defects into a typed failure; use `recover` by tag).
7. Every op lazy and safe to re-run (retry/memo never reuse half-finished state). Lint: `no-shared-op-state`.

### Airlocks (replaces per-library integrations; D-14 direction for libraries such as DBs)

- No Kysely/Drizzle/library integrations maintained by us. Instead the pattern "airlock": an optional `airlocks/` folder in the user's project, one module per external library (user/agent may choose to create it; not mandatory).
- An airlock module declares: named Tagged errors, a `classify(thrown) → error` function, a `transient: [...]` list; exports an EXPLICIT error union type (e.g. `export type PgError = UniqueViolation | DbError`) that the compiler checks against `classify` (cannot drift); hover shows real names. No hidden `ErrorsOf<>` alias as the primary way.
- `airlock({ classify, transient })` from `@better-effect/core` (name "airlock" chosen; `gate` is taken). User call site: `await use(pg((signal) => deps.db.insertInto('users').values(u).execute()))` — one wrapper, no try/catch, signal passed through automatically.
- Transient retry ON by default for errors listed in `transient` (jittered backoff); transient errors are removed from the op's error type. Lint `airlock-transient-safe` errors when `transient` lists an error not known safe to repeat (fix: justify in a comment or remove). Lint `no-raw-throwing-call` flags a third-party call inside an op not going through an airlock (message: wrap in the library's airlock or create `airlocks/<lib>.ts`).
- Agent guide + `llms.txt`: step-by-step airlock recipe; ready classifiers for Postgres, MySQL, SQLite.
- Parity with Effect: tagged errors, signal into the call, classification (Effect repeats `catch` per call; its SQL packages collapse to one generic error), retry on transient (Effect writes `while` per call). Nothing lost.

### QG-02 Debuggable

- Breakpoints hit at run time (an op is plain async). Enforcement: a unit test that the body runs only when the op is run, not when created (NO CI debugger test — user rejected).
- Source maps shipped, library not minified, `publint`-style check; our source bans `eval` / `new Function` / generated code.
- Stack traces: a crash 3 ops deep shows the 3 user functions, ≤ 2 library frames between; unit test; lint `name-your-ops` (warning on anonymous ops).
- Automatic OTel spans for named ops when tracing is on; retries as child spans with error tag; in-memory exporter test; zero cost when off (benchmark).
- Dev-only `liveOps()` listing live scopes/children with names and durations, via the `development` export condition, stripped from production (size check). Later item: optional localhost-only dev MCP exposing it to agents.

### QG-11 Readable

- Op bodies are plain async/await, if, for. Lint errors: `no-generator-ops`, `no-pipe-chains`, `max-wrapper-depth: 2` (fix: name the inner step as a constant). Warning `suggest-extract`: repeated wrapper/policy combos → named policy in `policies.ts`; repeated raw library calls → create an airlock.
- One way per task: no aliases, no data-first/data-last pairs; CI API check fails on duplicates/aliases; agent guide "task → function" table; lint `no-platform-duplicate` (our helper used where the platform has it, e.g. `structuredClone`, `AbortSignal.timeout`).
- Do not reinvent general lint: borrow well-known rule sets (typescript-eslint strict, built-in complexity / max-depth / max-lines-per-function, unicorn — permissive licences only), write our own only for better-effect specifics; every borrowed rule gets an agent-facing "what's wrong / how to fix" note; ONE pre-flight command runs everything.

### QG-12 Familiar names

Public names are words a React/TS developer knows (`use`, `signal`, `retry`, `timeout`, `all`, `race`, …). Banned FP/Scala word list enforced by the CI API check, with a reviewed EXCEPTION list: a banned word is allowed if it means exactly what the platform means (e.g. `flatMap` like `Array.prototype.flatMap`), one-line reason each, additions need review; `flatMap` stays out of core for now. Naming table Effect → better-effect in the agent guide.

### QG-03 Works with everything / adoption / migration

1. Ops are promises at the edge: `run` returns a plain Promise (type test); `fromPromise`/airlocks bring promises in; a mixed sample app (plain code + handlers + ops) passes untouched.
2. Easy to remove: eject codemod test (compiles, same tests pass, no `@better-effect` dependency).
3. Easy to come from Effect — MIGRATION IS FULLY AUTOMATIC BY DEFAULT, never stops to ask:
   - Default mode migrates every Effect use to our defaults: platform/native functionality, better-effect packages, or default third-party packages the migration adds automatically (real, maintained, permissive, verified with `npm view`, never Effect-based).
   - Optional second mode: user supplies their own replacement packages instead of defaults.
   - For every current guided/manual row group: state what blocks automation and pick the default that removes it (new primitive, inference, airlock recipe, or a default package).
   - Migration report: per file what was rewritten and into what (native/our package/added package).
   - Check command fails while any Effect import/pattern remains; lint preset `migrate-from-effect` as a safety net with exact agent fix instructions; done = zero findings.
   - Tests and benchmarks run automatically before and after migration (bundle size min+gz per entry, I/O-bound and tight-loop perf, memory, type-check time, cold start) plus evaluation that the original tests still pass; reproducible, published with the report; first sample: Stripe webhook router (R3).

### QG-14 Platform conventions (new, mandatory)

W3C TAG Web Platform Design Principles plus our rules: options last (`scope(fn, opts)`, `fetch(url, opts)` style), `signal` in options, nouns for things / verbs for actions, no abbreviations (except `ms`). Every adopted TAG rule gets an ID and a check; only real choices go to the user. Enforced by lint + API-review checklist + agent guide.

### Tooling

Rstack first for our repo: Rstest (not Vitest), Rslib for builds, Rslint where it supports our rules (else typescript-eslint). `@better-effect/test` stays runner-neutral for users.

## 2. Open after voice (do not decide)

Remaining QG detail review (QG-04, -08, -09, -05, -01, -06, -07, -13); then R5 decisions starting D-01 (D-01 discussion so far: options b/d rejected for tree-shaking; recommendation a `use(settle(x))`, user not yet decided).

## 3. arc42 review, part 1 (voice, 29 Nov ~17:00–18:10) — D1 DL-01…DL-05 (USER DECISIONS)

- **DL-01 confirmed:** no fiber runtime; an op is a plain async function. Trade-offs accepted and closed by `check-signal-in-loops`, `yieldNow()`, dev-mode live-ops list.
- **DL-02 confirmed:** declared, not inferred — every op states its errors and deps; the compiler checks every `use`. Cost (writing the spec) softened by airlock error unions, transient errors dropping out, editor quick fix + lint messages.
- **DL-03 confirmed, no downside recorded:** use platform standards and existing libraries (Standard Schema, AbortSignal, `using`, Web Streams, OpenTelemetry) instead of our own. Motivation (F-11): Effect re-implements mature libraries because its runtime cannot use them directly, locking users in. Encode/decode: Effect needs encode because it cannot use standard libraries; wire encoding comes from the user's validator (e.g. Zod 4 codecs) → D-07 leans to "no encode API from us" (D-07 itself still to be confirmed).
- **DL-04 confirmed:** TypeScript vocabulary, one way per concept (= QG-12 as agreed: familiar names, banned-word list with exception list, no duplicate APIs).
- **DL-05 rewritten and confirmed:** "We never rebuild existing libraries or platforms (HTTP servers, DB clients, RPC, cluster, AI…). Libraries are used directly. Everything outside meets better-effect through OPTIONAL airlocks, in both directions: outbound (calling a library that may throw: classify errors, pass the signal, transient retry) and inbound (a platform calling us: Lambda event, Worker request, Node startup → run the op with signal and deps, turn the result into a response). We ship NO packages that depend on a library and no airlock packages: airlocks for libraries and platforms are RECIPES (copy-paste, user-owned) in the docs and the agent guide, so we maintain zero platform/library code." The word "adapter" is retired.
  - Consequences: all ten `@better-effect/adapter-*` packages (hono, fastify, orpc, node, workers, lambda, kysely, drizzle, ai, + MCP surface) are dropped as packages; their content becomes recipes (outbound/inbound airlocks) in the agent guide; `airlock()` stays in core as the one primitive; R1 RISK-05 (integration-package cap) becomes moot; D-14 is decided by this (recipes, no packages); D-57 / Q-C29-01 SQL helpers → recipes; adapter-ai (Q-API-ai-01, D-58) → recipe; runMain → inbound airlock recipe (D-25 details still open where they concern behaviour).
- **Process:** collect review changes and apply them together; next item in the review: DL-06.

## 4. Note (text chat, 29 Nov 18:59) — UI

- Effect's UI layer (Effect Atom: `effect/unstable/reactivity`, `@effect/atom-react` / solid / vue, AsyncResult, Suspense hooks, RPC/HttpApi atoms, hydration, registry, stream atoms) must be fully converted into better-effect "how-to" docs: every Atom/UI feature gets a how-to showing the better-effect way (recipe-based, per DL-05), not just "out of scope". Decision on the shape (D-27, Q-P3-16, Q-B-coreother05-02; recommendation so far: TanStack Query + op recipe, no package) is deferred to when the review reaches it.

## 5. arc42 review, part 2 (voice, 29 Nov ~19:15–20:20) — USER DECISIONS

Order agreed: follow arc42 order (1 goals → 2 constraints → 3 context → 4 strategy → 5 building blocks → 6 runtime → 7 deployment → 8 crosscutting); DL rows are confirmed when their section comes up.

### 5.1 Quality goals (all now agreed)

- **QG-04 No lock-in** agreed: eject codemod back to plain `async` + test that output compiles and passes; no hidden runtime/global; only standard types at the edges (Promise, AbortSignal, Standard Schema, OpenTelemetry).
- **QG-08 Footprint** agreed as initial targets: core ≤ 3 kB min+gz; `op`+`use` app ≤ 1 kB; per-export budgets; `size-limit` in CI + tree-shaking test.
- **QG-09 No performance hit** agreed, changed: ≤ 10 % vs hand-written async on I/O; ≤ 2× on 1M tiny ops; no extra allocations on ok path. "Faster than Effect on their benchmarks" replaced: Effect's own numbers are release-post claims, not independently reproduced. **Our repo** keeps regression benchmarks vs hand-written async only, **never depends on Effect**; a **separate public benchmark repo** runs Effect and better-effect side by side, pinned versions, one command.
- **QG-05 Types** agreed (readable hovers, one-line errors, `tsc` ≤ 2×, no deep conditional types; hover/error snapshot tests + typeperf bench).
- **QG-01 Learnable** agreed (≤ 60 core exports; first correct op ≤ 1 h; export-count check + recurring fresh-agent / occasional new-developer first-op test).
- **QG-03 addition — incremental migration:** codemod runs per file or folder; generates a temporary bridge file in the user's repo (Effect → op wrapper and op → Effect run-as-promise with signal); the bridge uses the user's own Effect, our packages never depend on Effect; check command tracks per-file progress and deletes the bridge after the last file.
- **QG-06 Stable** agreed (core frozen at 1.0, stability tag per export, codemod per break, API diff check).
- **QG-07 merged into QG-00** as its enforcement section (`llms.txt` + manifest per release, generated Effect→our naming table, eval suite release gate). QG-07 retired as a separate goal.
- **QG-13 Maintainable** agreed (small modules, no cycles, knip dead code, conformance coverage, single-source docs, same lint as users).

### 5.2 Zephyr R6 "Engineering approaches"

- Principles (KISS, YAGNI, DRY, SOLID, GRASP, DDD…) live in Zephyr R6 (Drive doc 1V6ehEf0thQnZJ0_oiZvjQMnr2b_IqMbojR3nhiKGQBU), walk half done (decisions 1–11), not yet in Zephyr G3/G8. **Must not be skipped:** import R6 with its decisions into better-effect G8/G3 when the review reaches arc42 section 8, adapted for a library.

### 5.3 Constraints (all confirmed)

C-01 stock TS; C-02 runs everywhere, **Node 24 floor (D-13 decided)**; C-03 only built-in JS/web features in core; C-04 zero runtime deps; C-05 TS only, zero Effect code; C-06 ESM only, tree-shakeable; C-07 JSR fast types; **C-08 MIT (explicit exception to Zephyr ST-24) + semver with API diff (D-18 decided)**; C-09 erasable syntax, runs via Node type stripping; C-10 TS only, Rust where TS doesn't fit; C-11 Rstack tooling; C-12 platform conventions mandatory; C-13 recommended/added packages real, maintained, permissive, npm-verified, never Effect-based.

### 5.4 NEW GOAL — Effect parity by default (reverses earlier decisions)

- **Behaviour matches Effect's defaults wherever possible**, so Effect users aren't surprised; implementation stays simple, no Scala vocabulary; **every deliberate difference goes in an explicit deviations table** with its reason and an **"enforced by"** column (type check, build, lint, runtime code). A row with no enforcement fails the audit.
- **Never throws:** `run` is the **only** runner and returns one result: ok | failure | defect | aborted (bugs captured; original error object kept, real stack). **`runOrThrow` dropped. DL-07 superseded.**
- **Scope exit default = abort** (like Effect: when the parent body finishes, still-running children are aborted, then awaited). **Reverses DL-11 / Q-API-core-04 (join default).** New lint rule: every scope states `onExit: 'abort' | 'join'` explicitly.
- **`fromPromise` dropped:** `airlock` is the one way to bring a promise-returning call in; a one-off is an inline airlock with a classifier only.

### 5.5 Section 3 context and 3.2 interfaces (confirmed)

Border = core only; libraries, validators, platforms, OpenTelemetry outside. Interfaces: (1) out: `run(op, deps, { signal })` → Promise of result; (2) in: airlock only; (3) validation: Standard Schema via `decode(schema)(input)` → value or typed `ParseError`; (4) telemetry: standard `@opentelemetry/api` only, optional — current span carried on the op context (works without AsyncLocalStorage, e.g. browsers); deviation "same result, no own tracer"; (5) resources: `Symbol.dispose`/`asyncDispose` + `using`, enforced by `no-undisposed-handle`, `no-manual-release`; (6) streams: async iterators / Web Streams.

### 5.6 Section 4 strategy and D1 core rows

Section 4 confirmed (adds parity principle). **DL-06 confirmed** (= QG-06). **DL-07 superseded** (never-throws). **DL-08 confirmed** (ambient clock `now()`/`sleep()`, fake clock per run; like Effect's default Clock). **DL-09 confirmed** (= C-09).

### 5.7 Section 5 building blocks (confirmed)

- Separate `@better-effect/*` packages **plus umbrella `@better-effect/kit`** with subpath exports (`@better-effect/kit/schedule`), working name, may change with the product name. Subpaths, not a giant barrel.
- **Core:** op/use/fail/recover, run, settle, scope/all/race/timeout, airlock, resource, clock, Tagged.
- **CLI `@better-effect/cli`** (key for adoption): `init` (installs kit, adds lint preset to the user's linter, drops agent guide, suggests/generates airlocks for detected libraries, checks for duplication); `upgrade` (Effect → better-effect automatic migration with report + benchmarks, or version codemods); `eject`. Detects/asks the user's AI harness (Claude Code, Codex, Cursor, Gemini…), installs harness-specific agent files (AGENTS.md / CLAUDE.md, skills, optional dev MCP config), runs the deterministic codemod first, then optionally launches the harness headless (e.g. `claude -p` with a prompt file) to loop lint/check to zero findings and hand over the report. **Codemod folded into the CLI.**
- **wire** must match Effect Layer behaviour: built once and shared; independent deps built in parallel; **typed build failures (Q-C09-04 → yes)**; closed in reverse order; **lazy by default** (builds on first use, like ManagedRuntime) → no deviation.
- **schedule/retry** default matches Effect: `times` = extra tries, **no delay unless a policy is given**. Improvements: honour Retry-After, correct types for `times` + `while`, integer-ms timing; lint warns on no-wait retry around network calls.
- **cache:** own small `memo` + `batch` in optional `@better-effect/cache` (Effect Cache/batching parity); docs say `lru-cache`/`dataloader` via airlock also fine.
- **stream** confirmed (helpers on async iterators/Web Streams; cancel stops source).
- **Native first (Zephyr PT-31) adopted:** platform built-in → proven library via airlock/recipe → own code only when it adds signal, `using`, typed errors or Effect parity. Enforced by `no-platform-duplicate` + API review. **`deferred` dropped** (`Promise.withResolvers`); `channel`, `semaphore` stay in sync.
- **"Native" means every target:** Node, Bun, Deno, browsers, Cloudflare Workers, Lambda/Lambda@Edge, Akamai EdgeWorkers, Fastly Compute → **runtime compatibility matrix** (to do). Core uses only the **WinterTC Minimum Common Web API** (G8 standard row, checked with its test suite); language features (`using`) via the matrix + shims; Hono's runtime notes as reference.
- **Publishing:** ESM only; one build targeting ES2022 (`using` downleveled, `Symbol.asyncDispose` shim); no top-level await (keeps `require(esm)` working on Node 22.12+); export conditions only where code differs (`development` for `liveOps`); per-platform builds only if the matrix forces it.
- **config** confirmed (schema-typed, `ConfigError` lists all problems, redacted secrets). **test** confirmed (fake clock, `fakeDeps`, `expectOk`/`expectFailure`, runner-neutral). **lint** stays `@better-effect/lint` (Rslint/ESLint presets).

### 5.8 Section 6 runtime view — in progress

RT-01 normal run presented (matches Effect's `runPromiseExit`: same four outcomes; deviations: one runner instead of three, flat result + `suppressed` instead of a Cause tree). **Not yet confirmed by the user** — resume voice here.

## 6. arc42 review part 3 (voice, 29 Nov late evening and 30 Nov morning) — USER DECISIONS

Source also: memory file `areas/better-effect.md` (lines dated 29–30 Nov voice) and the voice brief of 30 Nov 12:10. Applied in chat 30 Nov (pass 4).

### 6.1 G2 §6 runtime view (all confirmed)

- **RT-01** never-throwing `run`, one runner. The flat result is **parity**, not a deviation: Effect v4 flattened its Cause into a list (its v4 migration notes describe the Sequential/Parallel tree in the past tense).
- **RT-02** scope cancellation (linked child signals, abort on exit, LIFO cleanup).
- **RT-03** `traced` outside `retry`, one span per try. **Split:** the airlock declares *which* errors are transient; one shared **policies module** in the user's code says *how* to retry (tries, backoff, `Retry-After`), imported by every airlock. jscpd duplication check added to pre-flight (**Q-LT-19**, decided; the voice session said Q-LT-13, which H6 had already used).
- **RT-04** lazy `wire` per warm container; a failed build is retried on the next request.
- **RT-05** outbound airlock retry. **Airlock placement by repo layout:** monorepo (Nx, pnpm workspaces, Turborepo) → one user-owned workspace library shared by apps; single app → `airlocks/` folder; `cli init` detects and chooses.
- **RT-06** hard deadline: scope waits for real stop, `abandonAfter` bounds it, `AbandonedWork` names the stuck op. Deviation from Effect's silent abandon, welcomed ("deviations that make us better are fine when listed and enforced").

### 6.2 G2 §7 deployment (all confirmed)

- Node/Bun/Deno: **D-25 decided**, one process-main recipe for all three.
- Lambda (nodejs24.x, no bundler, SDK from runtime, RT-04 + RT-06).
- Edge workers. **Q-P3-26:** Akamai = "limited" tier for now (core runs, no timeouts); revisit with Akamai support (the user has access).
- **Q-P3-16:** React = `run` inside the TanStack Query fetch function when installed; otherwise a ~15-line hook recipe (run on mount, abort on unmount, the 4 result kinds as state); `cli init` detects which.

### 6.3 G3 crosscutting concepts CC-01..CC-20 (all confirmed) with these decisions

- **CC-01:** the secondary-outcomes list is named **`errors`** (not `suppressed`), like `AggregateError`; converted to the matching native error (`AggregateError` / `SuppressedError`) when handed to a logger. Replaces "suppressed" everywhere.
- **CC-02** cancellation (one signal, `forward-signal` = error).
- **CC-03** deps: plain typed object; new whole-program lint **`consistent-dep-names`** (same dep name with different types across ops is flagged). Effect's service key is also only a string by convention.
- **CC-04** time; **CC-05** resources (`errors` list keeps cleanup failures).
- **CC-06:** idempotency becomes a **type**: an `idempotent` marker checked by `retry` and `timeout`; retrying a non-idempotent timed-out call is a compile error. **Every lint message explains to the agent how to fix** (CI fails a rule with no fix message).
- **CC-07 / Q-P3-06:** an op is **named at definition**, `op<Spec>('loadUser')(…)`; the name feeds span, stack frame and `liveOps`; lint requires it; `traced` stays for extra spans.
- **CC-08 / Q-P3-20:** "adapter" goes on the banned-word list for **our** API, docs and agent guide only; "ports and adapters" may be named when explaining airlocks.
- **CC-09** type design confirmed.
- **CC-10:** the pre-flight command is **`better-effect check`**. Agent mode prints **about 10 findings per batch** plus the total left (batch size is a named default); the polish loop fixes a batch, commits, takes the next.
- **CC-11:** we stay on **0.x until the user declares readiness**; 1.0 only on the user's call; the freeze and codemod-per-break rules start at 1.0; before that, minor versions may break.
- **CC-12, CC-13, CC-14, CC-15** confirmed (CC-15: no hidden magic numbers; every default is a named, exported constant shown in the API diff).
- **CC-16 / Q-P3-21:** Renovate opens weekly PRs bumping recipe pins; a recipe is published only while its tests pass.
- **CC-17:** **Q-P3-08** airlock transient retry default = 3 extra tries, 100 ms base, ×2 with jitter, cap 2 s, named constants, opt-out `retry: false`. **Q-P3-09** "safe to repeat" = a `transient` flag on the error class; ready classifiers pre-mark; `airlock-transient-safe` enforces. **Q-P3-19** SQL deadlock/serialization failures are transient only on the transaction-level airlock; lint rejects them at statement level.
- **CC-18:** the rules list gets a **public website page**, generated from the lint catalogue.
- **CC-19 / Q-P3-11:** the process-main callback is renamed **`onShutdown`** (one name, one meaning).
- **CC-20 / Q-P3-12:** after migration, a test failing because of a real behaviour change fails the migration; tests coupled to Effect internals are rewritten by the polish loop and listed for review; a test is never weakened or deleted to pass; a worse benchmark is a warning.

### 6.4 Section 8 rest

- **Q-P3-25:** import R6's code-level principles (KISS, YAGNI, DRY, SOLID, GRASP), each with a check; sagas, CQRS and service-level rules are not applicable to a library.
- **G8 naming:** **C1** bare-noun factories (`channel()`); **C2** abbreviations: `ms`, `op`, `deps`, `db` (initialisms like URL/HTTP are not abbreviations); **C3** timestamps = epoch-millisecond numbers; **C4** errors are told apart by the platform **`name`** field, not `_tag` (script rewrite of the snippets; `recover` keys by name).

### 6.5 Parity re-checks (Q-P3-23) and the general migration rule

- **DV-10 `all`:** default **parallel** (like `Promise.all`), `concurrency` optional; migration from Effect writes `concurrency: 1`.
- **DV-11:** keep **`race`** (first to finish, JavaScript meaning) **and** add **`any`** (first success); migration maps Effect `race` → `any`.
- **DV-14:** airlock retry on for new code; migration writes `retry: false`.
- **General rule:** for every deviation the codemod writes Effect's behaviour out explicitly. Names, wording and extra options may change; **application behaviour never changes** in migration.

### 6.6 Other questions decided

- **Q-P3-22:** QG-15 ranks right after QG-10 (order: QG-00, QG-10, QG-15, …). Quality goals get **MoSCoW tiers** (Must / Should / Could / Won't; Won't = explicit non-goals list, useful for agents). **Q-P3-01** closed: QG-14 conventions = Must.
- **MoSCoW** becomes a standard in better-effect G8 and in Zephyr G8 (Zephyr **ST-47** already added from voice on 30 Nov).
- **Q-P3-24:** `wire(map, { eager: true })`; the process-main recipe uses it; Lambda stays lazy.
- **Q-P3-29:** core scopes still register no cleanup (resources use `await using`).
- **Q-P3-30:** a failed lazy build is **not** cached (Effect caches it; its docs say later runs return the same build failure). Option `retryFailedBuild` (default `true`); migration writes `false`. A deviation that makes us better.
- **Q-P3-31:** one result type with 4 kinds discriminated by `kind`; the old two-shape `Result` and `OpFailure` are dropped.
- **Q-P3-32:** a separate entry **`@better-effect/core/shim`** (own code, AbortController/AbortSignal); `init` adds the import on Fastly/Akamai; core checks required platform features on first use and fails with a fix message naming the shim.
- **Q-P3-33:** Deno = best effort (in CI, not release-blocking).
- **Q-P3-34:** a Playwright probe on Chromium, Firefox and WebKit is required before any release.
- **Q-P3-35:** typed build failures for `lazy` and `keyed` too (one rule for the package).
- **Q-P3-36:** core helper **`unwrap(result)`** (value or throws the failure as an error); lint allows it only at edges, never inside an op.
- **Q-P3-37:** drop `lru-cache` (BlueOak); suggest `quick-lru` after an `npm view` licence check.
- **Drive format (standing rule):** project docs on Drive are **native Google Docs with Markdown syntax as text**, not `.md` files, so voice can read and edit them and they export to GitHub.

### 6.7 Still open after this review

- ~~**Q-P3-04** lint rule names~~: decided in §7 (DL-65).
- Remaining Q-P3 (02, 05, 07, 13, 14, 15, 17, 18, 27, 28), Q-LT, Q-MIG, Q-PC, then R5 user-owned decisions.

## 7. Voice part 4, 30 Nov afternoon (brief part 1) — USER DECISIONS (D1 DL-65 to DL-72)

Numbering note: the brief asked for DL-64 onward; DL-64 was taken by the doc-size rule, so this part uses DL-65 to DL-72.

- **Q-P3-04 lint names (DL-65):** bans start with `no-` and name the bug; "do this" rules are plain verb phrases; no `require-` prefix. Picks: `forward-signal`, `no-promise-all-of-ops`, `no-undisposed-handle` (was `require-using`), `no-swallowed-abort` (applied to the abort-specific rule, which had been called `no-signal-swallow`; the generic `no-empty-catch` rule keeps its name, Q-P3-48). `require-abandon-after` gets a verb-phrase name (proposed in part 1, decided in part 3 as `bound-hard-deadlines`).
- **D-61 general rule (DL-66):** every runtime default follows JavaScript and platform behaviour in new code; the migration writes options that keep Effect's behaviour. `all` takes any iterable; a stack is captured where the failure is created; no automatic abort checks or yielding in user loops (use `yieldNow()` and the loop lint); the migration inserts explicit checks where Effect relied on fiber yielding and lists them. Checked against R5 D-61: no mismatch (R5 already recommended these answers).
- **Q-P3-40 (DL-67):** `keyed` uses `eager` too, a list of keys built at startup (`{ eager: ['eu', 'us'] }`); no `preload`.
- **Q-P3-42 (DL-68):** a named op already makes its span; `traced` only wraps groups of ops; new lint rule flags `traced` around one named op.
- **Q-P3-44 (DL-69):** no stored `testmap.json`; tests name the rule id they prove in the title; `better-effect check` builds the map each run.
- **Q-LT-20 (DL-70):** no eslint-plugin-sonarjs (source-available licence); ESLint core `complexity` + `max-depth` now; our own clean-room `cognitive-complexity` rule later.
- **Q-LT-21 (DL-71):** jscpd `minLines` 5, `minTokens` 50; no percentage gate; fail on any new clone in changed files against an ephemeral `origin/main` baseline.
- **Q-LT-27 (DL-72):** the "adapter" ban covers every current doc, history included; third-party product names are allow-listed in `check-xref`.

## 8. Voice part 5, 30 Nov afternoon (brief part 2) — USER DECISIONS (D1 DL-73 to DL-75)

- **Circuit breaker (DL-73, Q-C22-02, D-22 breaker part):** our own small clean-room breaker is the default, in `@better-effect/schedule`: closed, open, half-open; one trial call in half-open; pluggable store, memory by default; typed rejection error; named default constants. Library recipes listed under "Use these instead" for shared stores and dashboards (which libraries: open). Migration maps Effect's `CircuitBreaker` with Effect's behaviour written out. Lint flags a project that mixes ours with a library breaker. Research fact verified in voice: Effect ships a keyed `CircuitBreaker` (experimental, since 4.0.7) and `HttpClient.withCircuitBreaker`; the R5 claim "Effect has no breaker" was wrong. Rate limiter: open, next voice question (proposed: same pattern).
- **Recipe packages (DL-74):** everything except the binding to one library: error rules keyed on stable error codes (Postgres SQLSTATE `40001`, `40P01` transient only on transaction-level airlocks; `08xxx` connection lost), typed error classes with `transient` where safe, an airlock sample users copy, and the agent guide section. The binding is the one or two driver-specific lines that read the code. Package naming under `@better-effect/*`: open.
- **New quality goal (DL-75, QG-16, Must):** everything we ship for reuse is testable and tested on CI; untested items do not ship. Rules: unit tests against the error-code table. Binding: integration tests against each supported real library version. The weekly Renovate pin bumps run these tests. `better-effect check` and CI fail any recipe or package without tests.

## 9. Voice part 6, 30 Nov afternoon (brief part 3) — USER DECISIONS (D1 DL-76 to DL-80)

- **D-61 closed as a whole (DL-76).** Seven sub-rules follow JavaScript: `all` takes any iterable; combinators check abort before the next step; a body that finishes normally after abort ends `ok`; cleanup that throws during abort is a defect with the abort reason as `cause`; typed errors capture a stack; the never-throwing value-to-text helper stays internal; library loops yield with `scheduler.yield()`. Late rejection from an abandoned promise is swallowed by default (like `Promise.race`); any late error that is not the abort itself becomes an event on the op's span, plus a warning in development mode only. D-03's unhandled-rejection line fixed to match. Effect source reference checked 30 Nov: Effect also ignores the late settlement (match, no open item).
- **MoSCoW tiers (DL-77, Q-P3-38).** Must: QG-00, QG-10, QG-15, QG-14, QG-04, QG-06 (from 1.0), QG-16, and the public benchmark repo (before 1.0; Effect and better-effect side by side; one command; reruns on every release and on a schedule, not on every commit). Should: QG-02, 11, 12, 03, 08, 09, 05, 01, 13 (bending needs a written reason in D1). Could: development MCP server, benchmark extras. Won't: as drafted, the packages row reworded to "packages that depend on a library"; `runSync` stays Won't as a listed deviation (codemod turns pure synchronous effects into plain functions, anything else into an awaited `run`, and lists those call sites). Must = release gate, never traded; the agent guide lists the Must goals as hard rules.
- **Lint severities (DL-78, Q-P3-05, Q-P3-17).** Error: `no-floating-spawn`, `no-promise-all-of-ops`, `no-detached-work` (fix message points to `background.spawn`), `no-shared-op-state`, `bound-hard-deadlines` (renamed from `require-abandon-after`; checks only scopes under the handler marker set by the Lambda, Workers and process-main inbound airlocks). Warning: `check-signal-in-loops` (renamed from `loop-checks-signal`), fix message "if this loop can run long, add `signal.throwIfAborted()` or `await yieldNow()`".
- **Core export cap (DL-79, Q-P3-07).** Development-only exports do not count; the breaker lives in `schedule`. Count: 32 runtime exports. Whether type-only exports count: open (Q-P3-47).
- **Split now (DL-80, Q-P3-46):** CHANGES, VOICE-DECISIONS and R4 split at natural boundaries with index docs.

### 9.1 Still open after parts 1 to 3

Q-P3-47 type-only exports and the cap; Q-RP-01 recipe package names; Q-RP-02 binding per driver; Q-CB-01 breaker library picks; Q-CB-02 breaker defaults vs Effect; Q-RL-01 rate limiter; Q-LT-30 jscpd flag spelling; Q-LT-31 own `max-`/`prefer-` rule names; Q-P3-48 confirm which rule carries `no-swallowed-abort`. Questions in G1 §1.7 and the lint plan's question table.

## 10. Voice part 7, 30 Nov 16:00–17:11 — USER DECISIONS (D1 DL-81 to DL-83)

Edited in place on Drive from the voice session (H9 §9).

- **Rate limiter (DL-81, Q-RL-01):** same pattern as the breaker: our own default in `@better-effect/schedule` + recipe packages + one-limiter-library-per-project lint. Default: in-memory store, **token bucket**, **fails at once** when over the limit; waiting is opt-in and stops on the signal. Effect 4 defaults checked in `RateLimiter.ts`: fails at once (`onExceeded` "fail"), counts in a fixed window (`algorithm` "fixed-window"), `tokens` 1, store required. The user agreed: token bucket for new code; the migration writes `algorithm: "fixed-window"` explicitly (DV-40).
- **Recipe scope (DL-82):** for now, recipe packages cover only what Effect provides, for **all** recipe packages. So no `cockatiel` or `opossum` picks (Q-CB-01 closed); breaker and limiter stores: memory built in, one Redis recipe package for both.
- **Recipe package names (DL-83, Q-RP-01):** Effect's package names with only the scope changed (`@effect/sql-pg` → `@better-effect/sql-pg`), "so it's an easier job for the migrator". Exception: an Effect name with a banned word gets our own name, listed in the migration doc.

### 10.1 Proposed in part 7, not confirmed

- Q-RL-02: flat error `RateLimitExceeded { key, retryAfterMs, limit, remaining }` without Effect's outer `RateLimiterError`; the codemod rewrites reads of `.reason`.
- Q-RL-03: Effect's adaptive mode (learns limits from HTTP 429 + `Retry-After`) as a recipe, not in our default.
- Q-RL-04: which Redis client Effect's Redis store binds through (check before the Redis recipe binding is fixed).
- Q-RP-03: a scope-swapped name that clashes with one of our own concept packages (for example `@effect/opentelemetry` vs our `@better-effect/otel`).
- Q-LT-24 (b): recognise a transaction-level airlock by code shape (its callback calls `transaction(…)`), finding `transaction` by its import from `@better-effect/sql-*`; no API marker. Presented, no answer yet.
- Q-LT-32: name and row of the one-limiter-per-project rule (proposed `no-mixed-rate-limiters`, row 63, error).

## 11. Voice part 8, 1 Dec 2026 — USER DECISIONS (D1 DL-84 to DL-125)

Source: the 1 Dec lines of the project memory, copied to Drive in "Memory: better-effect part 3 of 3 (1 Dec voice decisions)" (folder "memory (better-effect project)", Drive id in G0 Index). Every line there is a user statement; where two lines conflict, the later one wins. Applied by the text pass of 1 Dec (H11). Facts that the decisions asked the text pass to verify are in §11.5; mismatches are flagged there, not decided.

### 11.1 Voice agenda items

- **Q-LT-24 (DL-84):** `no-unsafe-transient` (was `airlock-transient-safe`) recognises a transaction-level airlock by import: a call of `transaction` / `withTransaction` imported from `@better-effect/sql-*`. The user also raised that plain (non-Effect) code needs a migration path too (see §11.4, adopt path).
- **Q-P3-48 (DL-85):** drop our own `no-empty-catch`; borrow ESLint core `no-empty` (default options) with our agent fix note ("recover by name, or log and rethrow"); `no-swallowed-abort` stays ours.
- **Rate limiter (DL-86):** Q-RL-02 flat `RateLimitExceeded { key, retryAfterMs, limit, remaining }`, no outer `RateLimiterError`, the codemod rewrites reads of the inner fields; Q-RL-03 adaptive limiting (learn from HTTP 429 + `Retry-After`) is a recipe, and migration maps Effect's adaptive mode to it with the same behaviour; Q-RL-04 the Redis recipe package binds node-redis (`redis`) on Node, like Effect's NodeRedis, with ioredis listed as an alternative; the `NodeRedis` conversion page is fixed.
- **Q-RP-03 (DL-87):** when a scope-swapped Effect name clashes with one of our packages, merge where the contents overlap, under Effect's name (`@better-effect/otel` becomes `@better-effect/opentelemetry`); otherwise Effect's name wins; the scope-swap rule stays without exceptions.
- **Q-LT-32 (DL-88):** keep the separate rule `no-mixed-rate-limiters` (error, recommended) next to `no-mixed-breakers`; no merged rule.
- **Q-CB-02 (DL-89):** breaker named defaults: trip after 5 consecutive failures, open for 30 000 ms, 1 half-open trial; the rest matches Effect; deviation row "defaults added"; migration writes Effect's explicit values.
- **Q-P3-47 (DL-90):** the core cap counts runtime exports plus hand-written types (about 52, under 60); about 20 inferred helper types move to the `@better-effect/core/types` subpath.
- **Q-P3-39 (DL-91):** keep `settle` and the `ok()` / `err()` builders, drop `asResult`; one 4-kind result everywhere (`allSettled`, memo peek, batch). Also answers Q-A3-07 and D-02.
- **Q-P3-41 (DL-92):** retry safety comes from separate error classes (for example `HttpRetryableStatus` vs `HttpStatusError`; the recipe's code table picks the class); `isTransient` is dropped; a deviation in shape from Effect's runtime predicates (`retryTransient`, `while`); migration maps the predicates to classes with the same behaviour. Benefit stated: retry logic is defined once, not per call.
- **Q-P3-43 (DL-93):** `retryFailedBuild` on `wire`, `lazy` and `keyed` (default true; migration writes false); closes the duplicate Q-API-wire-13.
- **Q-P3-45 (DL-94):** the doc-size check stays internal (our repository only); a user-facing `--docs` mode is revisited after 1.0.
- **Lint (DL-95):** Q-LT-22 `better-effect check --agent` flag only (no harness detection), `CHECK_DEFAULTS.agentBatchSize = 10`, a batch is the first 10 findings in sort order; Q-LT-23 renames `unique-tag` → `no-duplicate-error-name`, `no-nonexhaustive-tag-switch` → `no-nonexhaustive-switch`, `no-tag-class-mismatch` → `no-name-class-mismatch`, `no-tag-on-data` stays, rows 10 and 58 both kept; Q-LT-25 `consistent-dep-names` → `no-conflicting-dep-names` (error), `no-underscore-tag` error, `no-unused-deps` warn (strict: error), `no-traced-single-op` warn, `no-mixed-breakers` error (naming follows what the rule does: a ban is `no-…`, a "do" rule is a verb; severity is separate); Q-LT-26 `no-conflicting-dep-names` works per package (package.json boundary); Q-LT-28 the SQL recipe requires transaction bodies to be marked `idempotent` (a deadlock retry reruns the whole body); Q-LT-29 the React hook recipe lives with the other inbound recipes in `airlocks/react.ts`; Q-LT-30 closed with `jscpd --min-lines 5 --min-tokens 50 --baseline-from-ref origin/main --fail-on-new-clones src`; Q-LT-31 keep `max-wrapper-depth` (ESLint `max-*` family), rename `airlock-transient-safe` → `no-unsafe-transient`.
- **Migration (DL-96):** Q-MIG-20 the codemod marks `idempotent` only where the compiler demands it and the old Effect code retried; each mark gets a line comment and a report entry "marked idempotent, not proven"; Q-MIG-21 migrated apps keep `_tag` in serialized errors on the wire (the codemod adds the mapping at the edge, `name` inside code), new apps use `name` on the wire, and the `toJSON` shape goes into the core spec; Q-MIG-22 `unwrap` throws the original error object for failure and defect, and the signal's reason for abort (like a rejected `fetch`); Q-MIG-23 more spans after migration is an observability change, noted once in the report; Q-MIG-24 the polish loop rewrites only codemod-marked tests, listed in `testsRewritten`, for the initial migration off Effect only (rules for later runs and for the adopt path: open, Q-MIG-27); Q-MIG-25 monorepo airlocks live in `libs/airlocks` or `packages/airlocks` as `@scope/airlocks` with the policies module, one shim import per entry file on Fastly / Akamai; Q-MIG-26 no batch cap, one commit per batch, stop after 3 batches without progress.
- **Conversion pages (DL-97):** Q-A3-08 no copied 4-branch switches: `use(…)` inside ops, `unwrap` in scripts and tests, one shared edge helper (for example `toResponse` in the HTTP airlock); the full switch only on the concept page. Q-A3-10 descriptive placeholder op names; a check fails on a literal `'name'`.
- **Late error after the span ended (DL-98, G3 BP-09):** end the span on time; record the late error on a short new span linked to the op span.
- **Q-RP-02 starting approach (DL-99):** a per-driver `codeOf(error)` binding (pg, postgres, mysql2, better-sqlite3, libsql, clickhouse: `error.code`; mssql: `error.number`; AI SDKs: `status`); D1 (the Cloudflare database) is "limited" (message match plus a recorded-error test).
- **Q-QS-01 (DL-100):** benchmarks run on a dedicated fixed machine (a GitHub larger runner first), on every release, weekly and on demand; report median and spread; a result counts only if the spread is under 5 %.
- **Q-API-schedule-11 (DL-101):** `breaker({ failureThreshold, openMs, halfOpenTrials, key, store })(op)`; flat `CircuitOpen { key, retryAfterMs }`; the store (`get` / `set`) is shared with the limiter; `limiter({ limit, windowMs })(op)`.

### 11.2 R5 decisions

- **D-05 (DL-102, also settles `background.spawn`):** detached work via `waitUntil(op)` on the op context (the platform word; op only, a promise is a compile error "wrap it in an op"); owned by the app's long-lived scope from `wire`; errors go to spans; shutdown gives it a deadline; the Workers / Lambda recipes hand it to the platform `waitUntil`; migration maps Effect `forkDetach` → `waitUntil`; capacity and shutdown deadline are named defaults; the `no-detached-work` fix message points to `waitUntil`.
- **D-06 (DL-103):** streams carry no typed error (plain `AsyncIterable` / `ReadableStream`); the reading op declares the error and calls `fail`; producers send ok / err result elements when needed; migration maps `Stream.fail` / `catchTag` to `fail` / `recover` in the consuming op and `Stream.result` to result elements; channels only close.
- **D-07 (DL-104):** Zod 4 is the default validator, specifically `zod/mini`; full `zod` only if the project already uses it; Valibot only if already installed (encode through a small `codec(schema, encodeFn)` pair); `@better-effect/schema` gets curried `encode(schema)(value)` next to `decode`; one schema in both directions via `z.codec`; migration maps Effect schema transforms to `z.codec` (stub plus report entry when it cannot); docs snippets switch from Valibot `v.` to `zod/mini`; lint `no-zod-classic-in-mini` plus an agent-guide cheat sheet. Supersedes the earlier lean "no encode API".
- **D-09 (DL-105):** ambient `random()` on the op context next to `now()` / `sleep()`, overridable per run and seedable in `@better-effect/test`; the built-in jitter uses it; matches Effect's Random service (migration maps `Random.next` → `random()`); docs: not for secrets, use `crypto`.
- **D-10 (DL-106):** curried `decode(schema)(input)` (matches Effect's curried decode; migration is a rename), same shape as `encode(schema)(value)`. The user asked that every question show how Effect and plain JavaScript / the platform do it, without being asked (§11.4, DL-125).
- **D-11 (DL-107):** `timeout` uses the op clock; in production the default clock is real timers / native `AbortSignal.timeout` (no wrapper cost); only when a test passes `fakeClock()` to `run` does `timeout` follow that clock (`fakeClock.advance`); the clock exposes `monotonic()` like `performance.now()`; matches Effect's TestClock (migration rename); runner fake timers are not relied on.
- **D-12 (DL-108):** retry `times` = extra tries; `attempt` counts from 1 (tries made so far, the same number in spans); the op sees `attempt` on its context (like p-retry's `attemptNumber`).
- **D-15 (DL-109):** separate `topic` (broadcast; every subscriber from its subscribe point; optional `replay: n`) and `channel` (work queue, one reader per message); buffers always bounded with a named default size (full → the sender waits, or opt-in drop); deviation from Effect's unbounded PubSub / Queue; migration writes an explicit large capacity where Effect used unbounded.
- **D-16 revised (DL-110):** no `.value` wrapper: a lease hands back the resource itself with release tied to the block, `DisposableStack.adopt`-style (`await using lease = scope(); const conn = await use(lease.adopt(pool.acquire()))`); a guard-only lease (semaphore permit) has no inner value; matches native JS, Effect `acquireRelease` and Rust guards; migration from `acquireRelease` is a straight swap. Supersedes the earlier `lease.value` convention.
- **D-21 (DL-111):** durations are millisecond numbers only (like `setTimeout` / `AbortSignal.timeout`); no duration strings and no Duration type; docs write `30_000` / `5 * 60_000`; lint flags suspiciously small ms literals; migration converts Effect `"5 seconds"` / `Duration.*` to numbers.
- **D-23 (DL-112):** memo cache handle = `size`, `has(key)`, `invalidate(key)`, `invalidateIf(predicate)` (like Rust moka's `invalidate_entries_if`), `invalidateAll()`; no general key listing; one store interface `get` / `set` / `delete` shared with breaker and limiter (Redis through the Redis recipe package, per-cache key prefix).
- **D-01 (DL-113):** `settle` is a combinator (op in, op out): `const out = await use(settle(sub))`, outcome `{ kind: ok | failure | defect | aborted }`; matches Effect's exit shape (migration rename); D-02 closed by Q-P3-39.
- **D-03 (DL-114):** a bare `timeout(op, ms)` adds a typed `TimeoutError { ms }` (name `'TimeoutError'`, the same name as the platform's `AbortSignal.timeout` DOMException) to the op's errors; it returns at the deadline after aborting the signal and does not wait for code that ignores the signal (like `tokio::time::timeout`); migration maps Effect's `TimeoutError`.
- **D-24 (DL-115):** errors serialize as plain JSON `{ name, ...fields }`; no stack and no cause over the wire in either direction (OWASP); the trace id travels instead (W3C `traceparent`; the error JSON carries `traceId`); a dev-mode opt-in may include the stack locally, never in production; the receiving side decodes with a Zod schema per error class; migrated apps keep `_tag` on the wire (`@deprecated` mapping).
- **D-27 (DL-116):** ship no UI state library; TanStack Query's result is the render state and its `invalidateQueries` does refreshing; our part is `run` + `unwrap` inside the query function, in any framework TanStack Query supports; fallback recipes: a React hook (about 15 lines) and an Angular signals `resource()` recipe; migration from Effect Atom → TanStack Query (listed in the report); Effect UI / Atom docs still to convert.
- **D-28 (DL-117):** workload identity token exchange goes into the matching recipe packages (for example `@better-effect/ai-anthropic`, `ai-openrouter`) as `workloadToken(…)` built on `lazy()` (shared, refreshed, retried), using the provider SDK's native credentials where it has them; decision-style calls (Effect DecisionModel) go behind an `experimental` subpath with a stability tag; all tested on CI.
- **D-29 (DL-118):** errors use `name`, data unions use `kind`; matching is a plain `switch` + `satisfies never` (no `matchTag` helper; replaces Effect `Match.tag` / `Match.exhaustive` and TaggedEnum `$match`). Mixed migration (UI migrated, backend still Effect): keep `_tag` on the wire through a codemod-generated `z.codec` at the edge mapping `_tag` ↔ `kind`, always `@deprecated` ("backend still sends `_tag`; remove when it sends `kind`"), listed in the report.
- **D-30 (DL-119):** op errors are always declared in 1.0 (like Rust signatures); a quick-fix adds missing ones; migration writes the declarations from what Effect inferred; inference is revisited after the first user study.

### 11.3 Other decisions

- **Adopt path (DL-120):** two migration paths: (1) off Effect (codemod), (2) plain TypeScript → better-effect, "super guided, almost mechanical", runnable by a smaller model (for example Sonnet). Path 2 = an `adopt` lint preset (warnings, opt-in): per API, a ledger column records why to use it and which plain-TS pattern it replaces; the rules and fix messages are generated from that column; the CLI polish loop works through findings in batches of 10. Release eval: the adopt loop run by a smaller model on sample apps must reach zero findings with tests passing, else the release fails.
- **Effect-legacy marking (DL-121):** every Effect-compat item the migration writes (for example the wire `_tag` mapping, the `_tag` ↔ `kind` codecs, `concurrency: 1`, `retry: false`, `retryFailedBuild: false`, `algorithm: "fixed-window"`) gets `@deprecated` JSDoc "kept for Effect behaviour; remove when you no longer need it", is listed in the migration report, and is flagged by warning-level rules in the migrate preset only (for example `no-legacy-wire-tag`); removing it is the team's choice. The user asked never to forget the `@deprecated` mark on Effect-legacy code.
- **New lint rules (DL-122):** `no-raw-library-call` (inside an op, awaiting a promise from an npm package directly, not through an airlock; fix "wrap in an airlock (`airlocks/<lib>.ts`) so errors are typed and the signal is passed; reuse an existing airlock"; skips sync helpers without I/O; warn in recommended and adopt, error in strict); `no-magic-option-values` (raw numbers in our option fields such as `timeoutMs`, `times`, `ttlMs`, `openMs`, `limit`; 0 and 1 allowed; warn in recommended and adopt); `no-generic-error` (bans bare `new Error(…)` in app code; platform `TypeError` / `AggregateError` allowed; tests exempt; error in recommended); `no-throw-in-op` (no `throw` inside op bodies, expected errors via `fail(new X())`; folds in `no-throw-failure`; an `unreachable()` helper for impossible branches, like Rust `panic!`; error in recommended).
- **Rename (DL-123):** the error base helper `Tagged` → `NamedError` (`class NotFound extends NamedError('NotFound')<{ id: string }> {}`); migration maps `Data.TaggedError` → `NamedError`.
- **App layout and magic numbers (DL-124):** shared setup in one `deps.ts` per app (`wire({…})`, eager for servers); Nx layout `apps/<app>/src/{main.ts, deps.ts, config.ts, ops/, routes/}`, `libs/airlocks` (`@scope/airlocks`: `policies.ts`, per-library airlocks and factories such as `makeDbPool`, `http.ts` with `toResponse`), `libs/domain` (shared ops, `errors.ts`), `better-effect.config.ts`; a single app flattens to `src/airlocks`, `src/deps.ts`, `src/config.ts`, `src/ops`; the `no-ambient-deps` fix message points to `deps.ts`; `init` generates it. Per-environment values go into the `config.ts` schema with defaults and env override; fixed design numbers are named constants next to their use (or `domain/constants.ts`); retry numbers live in `airlocks/policies.ts`.
- **Voice rule (DL-125):** for every design question show how Effect does it, how plain JavaScript does it, and how Rust does it (Rust is a modern inspiration; Scala is not).

### 11.4 New open questions from part 8

- Q-MIG-27: which tests may the polish loop rewrite on later runs, and on the adopt path? (Q-MIG-24 covers only the initial migration off Effect.)
- Q-P3-49: `@better-effect/otel` becomes `@better-effect/opentelemetry` (DL-87): which of our own exports move into it and which stay, and does the `otel` name survive anywhere (S3 stage table, CC-17)? Raised by this pass, not by the user.

### 11.5 Facts checked by the text pass (1 Dec; behaviour only, nothing copied)

See H11 §3 for the full list. Mismatches flagged, not decided: (1) Effect's `retryTransient` retries 408, 429, 500, 502, 503, 504, timeouts and transport errors, while our HTTP recipe marks network errors and 429/502/503/504 (RP-03); same-behaviour migration (DL-92) needs 408 and 500 too. (2) Effect's `Cache` has `keys`, `values` and `entries` (stable), and its predicate invalidation `invalidateWhen(key, predicate)` checks one key's value; D-23 has no key listing and `invalidateIf` runs over all entries. (3) Effect's RPC defect encoding omits the stack by default (matches D-24) but includes the `cause` by default (D-24 sends no cause). (4) Effect's DecisionModel is tagged `unstable` (since 4.0.0), not "experimental". (5) Effect's SQL `ConnectionError` is marked retryable, yet Effect's own guidance warns against retrying it around `COMMIT`.

## 12. Voice part 9, 1 Dec 2026 (late session) — USER DECISIONS (D1 DL-126 to DL-140)

Source: the user's exact lines in "Memory part 4 (better-effect project)" (folder "memory (better-effect project)", Drive id in G0 Index), voice session of 30 Nov late evening to 1 Dec 00:28 CET; later lines win. Applied by the text pass H12; this section records them and nothing else. The open items are in 12.8.

### 12.1 Project and channels (DL-126, DL-127, DL-128)

- The npm org `better-effect` exists; every package publishes under `@better-effect/*`. The main package is `@better-effect/core` (not `@better-effect/effect`).
- Docs site: better-effect.website, a deliberate jab at effect.website; the trademark risk (R1 RISK-06) is accepted.
- Channels are AI-first: `llms.txt` and the API manifest per version; our own docs MCP server (moves from Could to Should); the LLM eval as a release gate; GitHub Issues and Discussions for what AI can't answer; an X account for releases. No Discord, no Stack Overflow tag.
- Zephyr ST-46 change: better-effect is allowed in Zephyr from 0.1 to dogfood it; Effect stays banned. Zephyr moves from Effect to better-effect everywhere as soon as possible.
- Pilot: a NEW pull request rewriting the Stripe router on better-effect, side by side with PR 55 (the Effect version). Compare bundle size, amount of code, cognitive complexity per function, and a blind readability review by a few developers. Results feed the public benchmark repo.
- Second migration target: `ZephyrCloudIO/feedback-worker` (Cloudflare Worker, Effect 4 beta, mostly Schema), before/after bundle size; result as a draft pull request.

### 12.2 D-63 (closed) and the general recipe rule (DL-129, DL-130)

- Q-API-adapter-http-08: no packages of ours for Hono, Fastify or oRPC (DL-82). Docs show the glue (`run` + `toResponse`) and list them under "Use these instead". EVERY recipe, including docs glue snippets, has tests on CI.
- Q-API-ai-10: MCP gets a thin inbound airlock recipe package over the official `@modelcontextprotocol/sdk` (allowed by DL-82: Effect has an MCP server module; name = Effect's name with our scope, to verify). Tool handlers are named ops (spans); client cancel becomes the op signal; typed failures become MCP error results; `zod/mini` input schemas; tested on CI. Our docs MCP server is the first app built on it.
- Q-API-codemod-14: `init` generates the React hook as a user-owned file `airlocks/react.ts` when TanStack Query is not installed.
- General recipe rule (extends DL-05): when `init` detects a library we have a recipe for, it generates the recipe as a user-owned file in the airlocks folder; templates are tested on CI; `better-effect check` reports when a file differs from the latest template and never overwrites it.
- Q-API-core-04: already DL-28; no change.

### 12.3 Streams (DL-131)

- Q-API-stream-01: follows TC39 async-iterator-helpers plus the concurrency proposal. Curried, function first: `map(fn, { concurrency })` returns a stream transformer applied to a stream later. Default concurrency 1 (named constant), matching JavaScript/Node and Effect's `mapEffect`; the codemod copies an explicit Effect concurrency; replace with the standard when it lands.
- Q-API-stream-05: a typed failure inside `map` or a nested op passes straight through and ends the enclosing op with the same typed failure.

### 12.4 D-32 ParseError, D-33 JSON Schema, D-34 model variants (DL-132, DL-133, DL-134)

- D-32: `ParseError` (a `NamedError`) with `{ issues, message }`; issues follow Standard Schema, path flattened. Rejected input is never included in issues or messages by default; opt-in `formatIssues(issues, { includeInput: true })`. The migration writes `includeInput: true` to keep Effect behaviour, with a comment that it may expose secrets and a report entry; NOT `@deprecated` (a legitimate option). A validator that throws is a defect, not an issue: accepted migration difference (no compat option), deviation row + report entry. `decode` races the op's signal; abort-early is set in the schema only; the conformance suite runs with code generation disabled.
- D-33: thin `jsonSchema(schema, { target })` reading the Standard JSON Schema interface; no own converter. Unexpressible checks are left out by default (permissive); throw with `strict: true` (default false). Dialects 2020-12 and draft-07. String length code-point vs UTF-16 is a documented caveat pinned by a conformance test.
- D-34: new code has no variant or repository helper. With SQL: table-first using the query builder's schema generator (for example `drizzle-zod`); otherwise zod `pick` / `omit` / `partial`. Docs: one "Model variants" section. Migration: the codemod rewrites each Effect `Model.Class` file in place into plain `zod/mini` sibling schemas (`User`, `UserInsert`, `UserUpdate`, `UserJson`), same behaviour; each `makeRepository` becomes a generated, user-owned repository ops file beside it (`findById` / `insert` / `update` / `delete` through the SQL airlock, with tests). Existing imports keep working.

### 12.5 D-35 error reporting, D-36 call shape, D-37 lint (DL-135, DL-136, DL-137)

- D-35: errors carry no reporting metadata (no severity, ignore flag or exit code). Policy at the edge: an `exitCode` map in process-main and a `traced` expected-errors option, both kept exhaustive with `satisfies`. The migration generates the edge map from Effect's error-reporting and runtime metadata (same behaviour).
- D-36: call shape is ONE object, `op({ deps, signal, now, sleep, random })`, every field optional with a default, mirroring the body's context. An op without deps is `op()` or `op({ signal })`. Eject writes `({ deps, signal })`. An op is a plain function with no runtime brand; two copies of core interoperate (conformance test); `ValueOf` / `ErrorOf` / `Deps` live in `core/types`. Deps: interface methods default to plain async functions that take a signal (ops allowed); `provide` / `run` accept extra keys; in nested `provide` the provider nearest the op wins; a dep set to `undefined` counts as absent; deep recursion through `use` is a documented caveat.
- D-37: `no-floating-op` also flags `use(sub)` without `await` (error). New quick-fix: generates a missing `NamedError` class into `errors.ts`, fields inferred from the `fail(new X({...}))` call. Our repo: every public API we ship must have doc comments; a missing one fails the build. User code: no doc-comment rule in any preset (adopt included); docs mention `eslint-plugin-jsdoc`. The migration carries existing comments over unchanged.

### 12.6 G8 naming rule, D-38 scope and spawn, D-39 resource (DL-138, DL-139, DL-140)

- New G8 naming rule: all argument and parameter names are meaningful, no single letters (for example `scope(async (group) => …)`). Enforced by ESLint core `id-length` (min 2) plus the reviewed short-name list. Error in our repo; for users only in the polish loop and preset, never in `recommended`. Rewrite examples that use single letters (`s.spawn` and others).
- D-38: `spawn` returns `{ done: Promise<Outcome>, abort(reason?) }`; the scope has `abort(reason?)`; `spawn` accepts a per-child signal; no `onChild` hook. A child aborted through its own handle or signal does NOT fail the scope; a child's typed failure or defect fails the scope and aborts its siblings; no `propagateAbort` option in 1.0. `shield(op)`: on abort the caller waits for the shielded op, then settles `aborted`; a defect inside wins; a typed failure is dropped. A child starts synchronously up to its first `await`; ops run in the caller's async context (conformance test); children see the parent's failure as `signal.reason`; a typed failure in a `taskMap` / `taskSlot` child fails the owning scope (wrap in `settle`).
- D-39 (decided part): `resource(open, close)` gives back the value itself, no dots, released when the calling op ends (the op is the cleanup boundary). Leaks are errors: an acquire or `resource` not passed to `use` is a lint error (`no-floating-op`); a stuck op becomes the `AbandonedWork` defect; a release that throws or hangs becomes a defect with a named release deadline. The user dislikes any dotted call here.

### 12.7 Process (1 Dec 00:28)

- Google Drive is the MASTER of the documentation; GitHub follows Drive. Questions and decisions found in GitHub `ai-plans` are brought to Drive as a voice agenda.
- Agents run in the cloud if they cannot run on the Mac from chat; they work in parallel with any other session, using task statuses. Plan and review = Opus, everything else = Sonnet.

### 12.8 Open for the next voice session (not decided)

- D-39 open part: `pool.acquire()` without a lease (replacing D-16's `lease.adopt`) is Q-P3-51; the semaphore as an op wrapper `semaphore(n)(op)` is Q-P3-52; the amendment to Q-P3-29 (ops get a cleanup list, scopes still don't), with CC-05 `await using` staying for plain disposables, is Q-P3-53.
- Raised by the text pass H12, not by the user: Q-P3-54 (does `run(op, deps, ctx)` and the `clock` object follow the one-object call shape, or only the direct op call); Q-P3-55 (is the "development MCP server for live ops" that G1 listed under Could the docs MCP server now in Should, or a separate item).

## Best practices and caveats (to discuss)

- BP-01 Raw record, then D1. Source type: own design rule (G0: decisions go to D1). This document records what was said in voice, in order; D1 holds the numbered decision. When the two differ, D1 wins and this record gets a note.
- BP-02 A brief that names DL numbers can collide. Source type: own observation (30 Nov: part 1 asked for "DL-64 onward" after DL-64 was taken). Caveat: briefs should say "next free DL"; the session that applies them picks the number and records the mapping here.
- BP-03 Interpretations are marked open. Source type: own design rule (never silently decide). The `no-swallowed-abort` mapping (Q-P3-48) and the `background.spawn` fix message (it names D-05 option b, still open as Q-C08-04) are applied as read and listed for confirmation. Update 1 Dec: both were confirmed (Q-P3-48 by DL-85; Q-C08-04 by DL-102, the fix message now names `waitUntil`).
