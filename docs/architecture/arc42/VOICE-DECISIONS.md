\# Voice decisions, 29 Nov 2026 (user, quality-goal review) — source for phase 3

Source: voice session \+ Claude Doc "better-effect: text-chat to-do from voice (29 Nov 2026)". These are USER DECISIONS (not recommendations). Earlier user decisions still stand: scope \`@better-effect/\*\`; scope exit \= join (Q-API-core-04); Q-API-stream-01/-05 left open.

\#\# 0\. Meta-rule for every goal and decision  
Anything an AI agent can forget is enforced by the TypeScript compiler/type check or by lint, AND written in the agent guide (\`llms.txt\` / agent guide). Every rule taken from a standard gets its own ID and a named check (compiler \| lint rule \| test \| manual review), even obvious ones, so an audit walks the list row by row. Avoid boilerplate for users and agents (no-boilerplate is a goal, written with AI agents in mind). Lint messages state what is wrong and how to fix it, in plain words, for agents.

\#\# 1\. Quality goals, priority order (user confirmed)  
QG-00 AI-native (top) → QG-10 Correctness (floor, never traded; QG-00 decides between options but never justifies breaking QG-10) → QG-02 Debuggable → QG-11 Readable → QG-12 Familiar names → QG-03 Interop/adoption/migration → QG-04 No lock-in → QG-08 Footprint → QG-09 No perf hit → QG-05 Types → QG-01 Learnable → QG-06 Stable → QG-07 AI-friendly (now largely inside QG-00) → QG-13 Maintainable by us → QG-14 Platform conventions (new, mandatory).  
Still to be discussed in detail with the user (not yet reviewed): QG-04, QG-08, QG-09, QG-05, QG-01, QG-06, QG-07, QG-13 (draft text exists from the chat proposal; keep as draft, mark "to review").

\#\#\# QG-00 AI-native  
Agents write, debug and understand better-effect natively. Write: an agent with no special prompt writes correct code from \`llms.txt\` \+ agent guide; eval suite ≥ 95 % per release. Debug: every lint/type error states the fix; optional localhost dev MCP exposing live ops (later item). Understand: guessable names, errors/deps visible in types, one way per task.

\#\#\# QG-10 Correctness — 7 guarantees, each with compiler and lint enforcement  
1\. Typed errors checked. Lint (errors): \`no-throw-failure\`, \`no-fail-without-return\`, \`no-floating-op\`.  
2\. Typed deps checked. Lint: \`no-nested-run\` (error), \`no-unannotated-factory\` (error), \`no-ambient-deps\` (warning, NEW: reading a global/module singleton inside an op instead of deps).  
3\. Cancellation: the abort signal reaches every child immediately (within one event-loop turn) AND the scope returns only after children stopped (join). Lint: \`forward-signal\` (error), \`no-orphan-promise\` (error, NEW), \`no-signal-swallow\` (warning, NEW). Third-party code ignoring the signal: airlocks \+ lint \+ an EXPLICIT bounded wait \`scope(fn, { abandonAfter: ms })\` (default: wait forever) that reports a defect \`AbandonedWork\` naming the op. \`require-abandon-after\` lint at hard-deadline edges only (Lambda, Workers handlers, \`runMain\` shutdown).  
4\. Cleanup exactly once, LIFO, on ok/failure/defect/abort, cleanup errors kept like platform \`SuppressedError\`. Lint: \`require-using\` (error), \`no-manual-release\` (warning).  
5\. Structured concurrency: children auto-register on \`s.spawn\`; join default; opt-in \`scope(fn, { onExit: 'abort' })\` (options last) aborts still-running children when the body returns, then waits. Lint: \`no-floating-spawn\`, \`no-promise-all-in-op\`, \`no-detached-work\` (detach option stays open as Q-C08-04). Accepted trade-offs of having no fibers, each closed: \`loop-checks-signal\` lint, \`yieldNow()\` helper for CPU loops, dev-mode live-scope list (fiber-dump substitute). "If Effect has it, we can have it, implemented properly."  
6\. No lost outcomes: precedence defect \> typed failure \> abort; the rest attached as \`suppressed\`. Lint: \`no-empty-catch\` (error), \`no-catch-all-in-op\` (error: a bare catch turning every error incl. defects into a typed failure; use \`recover\` by tag).  
7\. Every op lazy and safe to re-run (retry/memo never reuse half-finished state). Lint: \`no-shared-op-state\`.

\#\#\# Airlocks (replaces per-library adapters; D-14 direction for libraries such as DBs)  
\- No Kysely/Drizzle/library adapters maintained by us. Instead the pattern "airlock": an optional \`airlocks/\` folder in the user's project, one module per external library (user/agent may choose to create it; not mandatory).  
\- An airlock module declares: named Tagged errors, a \`classify(thrown) → error\` function, a \`transient: \[...\]\` list; exports an EXPLICIT error union type (e.g. \`export type PgError \= UniqueViolation \| DbError\`) that the compiler checks against \`classify\` (cannot drift); hover shows real names. No hidden \`ErrorsOf\<\>\` alias as the primary way.  
\- \`airlock({ classify, transient })\` from \`@better-effect/core\` (name "airlock" chosen; \`gate\` is taken). User call site: \`await use(pg((signal) \=\> deps.db.insertInto('users').values(u).execute()))\` — one wrapper, no try/catch, signal passed through automatically.  
\- Transient retry ON by default for errors listed in \`transient\` (jittered backoff); transient errors are removed from the op's error type. Lint \`airlock-transient-safe\` errors when \`transient\` lists an error not known safe to repeat (fix: justify in a comment or remove). Lint \`no-raw-throwing-call\` flags a third-party call inside an op not going through an airlock (message: wrap in the library's airlock or create \`airlocks/\<lib\>.ts\`).  
\- Agent guide \+ \`llms.txt\`: step-by-step airlock recipe; ready classifiers for Postgres, MySQL, SQLite.  
\- Parity with Effect: tagged errors, signal into the call, classification (Effect repeats \`catch\` per call; its SQL packages collapse to one generic error), retry on transient (Effect writes \`while\` per call). Nothing lost.

\#\#\# QG-02 Debuggable  
\- Breakpoints hit at run time (an op is plain async). Enforcement: a unit test that the body runs only when the op is run, not when created (NO CI debugger test — user rejected).  
\- Source maps shipped, library not minified, \`publint\`-style check; our source bans \`eval\` / \`new Function\` / generated code.  
\- Stack traces: a crash 3 ops deep shows the 3 user functions, ≤ 2 library frames between; unit test; lint \`name-your-ops\` (warning on anonymous ops).  
\- Automatic OTel spans for named ops when tracing is on; retries as child spans with error tag; in-memory exporter test; zero cost when off (benchmark).  
\- Dev-only \`liveOps()\` listing live scopes/children with names and durations, via the \`development\` export condition, stripped from production (size check). Later item: optional localhost-only dev MCP exposing it to agents.

\#\#\# QG-11 Readable  
\- Op bodies are plain async/await, if, for. Lint errors: \`no-generator-ops\`, \`no-pipe-chains\`, \`max-wrapper-depth: 2\` (fix: name the inner step as a constant). Warning \`suggest-extract\`: repeated wrapper/policy combos → named policy in \`policies.ts\`; repeated raw library calls → create an airlock.  
\- One way per task: no aliases, no data-first/data-last pairs; CI API check fails on duplicates/aliases; agent guide "task → function" table; lint \`no-platform-duplicate\` (our helper used where the platform has it, e.g. \`structuredClone\`, \`AbortSignal.timeout\`).  
\- Do not reinvent general lint: borrow well-known rule sets (typescript-eslint strict, built-in complexity / max-depth / max-lines-per-function, unicorn — permissive licences only), write our own only for better-effect specifics; every borrowed rule gets an agent-facing "what's wrong / how to fix" note; ONE pre-flight command runs everything.

\#\#\# QG-12 Familiar names  
Public names are words a React/TS developer knows (\`use\`, \`signal\`, \`retry\`, \`timeout\`, \`all\`, \`race\`, …). Banned FP/Scala word list enforced by the CI API check, with a reviewed EXCEPTION list: a banned word is allowed if it means exactly what the platform means (e.g. \`flatMap\` like \`Array.prototype.flatMap\`), one-line reason each, additions need review; \`flatMap\` stays out of core for now. Naming table Effect → better-effect in the agent guide.

\#\#\# QG-03 Works with everything / adoption / migration  
1\. Ops are promises at the edge: \`run\` returns a plain Promise (type test); \`fromPromise\`/airlocks bring promises in; a mixed sample app (plain code \+ handlers \+ ops) passes untouched.  
2\. Easy to remove: eject codemod test (compiles, same tests pass, no \`@better-effect\` dependency).  
3\. Easy to come from Effect — MIGRATION IS FULLY AUTOMATIC BY DEFAULT, never stops to ask:  
   \- Default mode migrates every Effect use to our defaults: platform/native functionality, better-effect packages, or default third-party packages the migration adds automatically (real, maintained, permissive, verified with \`npm view\`, never Effect-based).  
   \- Optional second mode: user supplies their own replacement packages instead of defaults.  
   \- For every current guided/manual row group: state what blocks automation and pick the default that removes it (new primitive, inference, airlock recipe, or a default package).  
   \- Migration report: per file what was rewritten and into what (native/our package/added package).  
   \- Check command fails while any Effect import/pattern remains; lint preset \`migrate-from-effect\` as a safety net with exact agent fix instructions; done \= zero findings.  
   \- Tests and benchmarks run automatically before and after migration (bundle size min+gz per entry, I/O-bound and tight-loop perf, memory, type-check time, cold start) plus evaluation that the original tests still pass; reproducible, published with the report; first sample: Stripe webhook router (R3).

\#\#\# QG-14 Platform conventions (new, mandatory)  
W3C TAG Web Platform Design Principles plus our rules: options last (\`scope(fn, opts)\`, \`fetch(url, opts)\` style), \`signal\` in options, nouns for things / verbs for actions, no abbreviations (except \`ms\`). Every adopted TAG rule gets an ID and a check; only real choices go to the user. Enforced by lint \+ API-review checklist \+ agent guide.

\#\#\# Tooling  
Rstack first for our repo: Rstest (not Vitest), Rslib for builds, Rslint where it supports our rules (else typescript-eslint). \`@better-effect/test\` stays runner-neutral for users.

\#\# 2\. Open after voice (do not decide)  
Remaining QG detail review (QG-04, \-08, \-09, \-05, \-01, \-06, \-07, \-13); then R5 decisions starting D-01 (D-01 discussion so far: options b/d rejected for tree-shaking; recommendation a \`use(settle(x))\`, user not yet decided).

\#\# 3\. arc42 review, part 1 (voice, 29 Nov \~17:00–18:10) — D1 DL-01…DL-05 (USER DECISIONS)  
\- \*\*DL-01 confirmed:\*\* no fiber runtime; an op is a plain async function. Trade-offs accepted and closed by \`loop-checks-signal\`, \`yieldNow()\`, dev-mode live-ops list.  
\- \*\*DL-02 confirmed:\*\* declared, not inferred — every op states its errors and deps; the compiler checks every \`use\`. Cost (writing the spec) softened by airlock error unions, transient errors dropping out, editor quick fix \+ lint messages.  
\- \*\*DL-03 confirmed, no downside recorded:\*\* use platform standards and existing libraries (Standard Schema, AbortSignal, \`using\`, Web Streams, OpenTelemetry) instead of our own. Motivation (F-11): Effect re-implements mature libraries because its runtime cannot use them directly, locking users in. Encode/decode: Effect needs encode because it cannot use standard libraries; wire encoding comes from the user's validator (e.g. Zod 4 codecs) → D-07 leans to "no encode API from us" (D-07 itself still to be confirmed).  
\- \*\*DL-04 confirmed:\*\* TypeScript vocabulary, one way per concept (= QG-12 as agreed: familiar names, banned-word list with exception list, no duplicate APIs).  
\- \*\*DL-05 rewritten and confirmed:\*\* "We never rebuild existing libraries or platforms (HTTP servers, DB clients, RPC, cluster, AI…). Libraries are used directly. Everything outside meets better-effect through OPTIONAL airlocks, in both directions: outbound (calling a library that may throw: classify errors, pass the signal, transient retry) and inbound (a platform calling us: Lambda event, Worker request, Node startup → run the op with signal and deps, turn the result into a response). We ship NO adapter packages and no airlock packages: airlocks for libraries and platforms are RECIPES (copy-paste, user-owned) in the docs and the agent guide, so we maintain zero platform/library code." The word "adapter" is retired.  
  \- Consequences: all ten \`@better-effect/adapter-\*\` packages (hono, fastify, orpc, node, workers, lambda, kysely, drizzle, ai, \+ MCP surface) are dropped as packages; their content becomes recipes (outbound/inbound airlocks) in the agent guide; \`airlock()\` stays in core as the one primitive; R1 RISK-05 (adapter cap) becomes moot; D-14 is decided by this (recipes, no packages); D-57 / Q-C29-01 SQL helpers → recipes; adapter-ai (Q-API-ai-01, D-58) → recipe; runMain → inbound airlock recipe (D-25 details still open where they concern behaviour).  
\- \*\*Process:\*\* collect review changes and apply them together; next item in the review: DL-06.

\#\# 4\. Note (text chat, 29 Nov 18:59) — UI  
\- Effect's UI layer (Effect Atom: \`effect/unstable/reactivity\`, \`@effect/atom-react\` / solid / vue, AsyncResult, Suspense hooks, RPC/HttpApi atoms, hydration, registry, stream atoms) must be fully converted into better-effect "how-to" docs: every Atom/UI feature gets a how-to showing the better-effect way (recipe-based, per DL-05), not just "out of scope". Decision on the shape (D-27, Q-P3-16, Q-B-coreother05-02; recommendation so far: TanStack Query \+ op recipe, no package) is deferred to when the review reaches it.

\#\# 5\. arc42 review, part 2 (voice, 29 Nov \~19:15–20:20) — USER DECISIONS  
Order agreed: follow arc42 order (1 goals → 2 constraints → 3 context → 4 strategy → 5 building blocks → 6 runtime → 7 deployment → 8 crosscutting); DL rows are confirmed when their section comes up.

\#\#\# 5.1 Quality goals (all now agreed)  
\- \*\*QG-04 No lock-in\*\* agreed: eject codemod back to plain \`async\` \+ test that output compiles and passes; no hidden runtime/global; only standard types at the edges (Promise, AbortSignal, Standard Schema, OpenTelemetry).  
\- \*\*QG-08 Footprint\*\* agreed as initial targets: core ≤ 3 kB min+gz; \`op\`+\`use\` app ≤ 1 kB; per-export budgets; \`size-limit\` in CI \+ tree-shaking test.  
\- \*\*QG-09 No performance hit\*\* agreed, changed: ≤ 10 % vs hand-written async on I/O; ≤ 2× on 1M tiny ops; no extra allocations on ok path. "Faster than Effect on their benchmarks" replaced: Effect's own numbers are release-post claims, not independently reproduced. \*\*Our repo\*\* keeps regression benchmarks vs hand-written async only, \*\*never depends on Effect\*\*; a \*\*separate public benchmark repo\*\* runs Effect and better-effect side by side, pinned versions, one command.  
\- \*\*QG-05 Types\*\* agreed (readable hovers, one-line errors, \`tsc\` ≤ 2×, no deep conditional types; hover/error snapshot tests \+ typeperf bench).  
\- \*\*QG-01 Learnable\*\* agreed (≤ 60 core exports; first correct op ≤ 1 h; export-count check \+ recurring fresh-agent / occasional new-developer first-op test).  
\- \*\*QG-03 addition — incremental migration:\*\* codemod runs per file or folder; generates a temporary bridge file in the user's repo (Effect → op wrapper and op → Effect run-as-promise with signal); the bridge uses the user's own Effect, our packages never depend on Effect; check command tracks per-file progress and deletes the bridge after the last file.  
\- \*\*QG-06 Stable\*\* agreed (core frozen at 1.0, stability tag per export, codemod per break, API diff check).  
\- \*\*QG-07 merged into QG-00\*\* as its enforcement section (\`llms.txt\` \+ manifest per release, generated Effect→our naming table, eval suite release gate). QG-07 retired as a separate goal.  
\- \*\*QG-13 Maintainable\*\* agreed (small modules, no cycles, knip dead code, conformance coverage, single-source docs, same lint as users).

\#\#\# 5.2 Zephyr R6 "Engineering approaches"  
\- Principles (KISS, YAGNI, DRY, SOLID, GRASP, DDD…) live in Zephyr R6 (Drive doc 1V6ehEf0thQnZJ0\_oiZvjQMnr2b\_IqMbojR3nhiKGQBU), walk half done (decisions 1–11), not yet in Zephyr G3/G8. \*\*Must not be skipped:\*\* import R6 with its decisions into better-effect G8/G3 when the review reaches arc42 section 8, adapted for a library.

\#\#\# 5.3 Constraints (all confirmed)  
C-01 stock TS; C-02 runs everywhere, \*\*Node 24 floor (D-13 decided)\*\*; C-03 only built-in JS/web features in core; C-04 zero runtime deps; C-05 TS only, zero Effect code; C-06 ESM only, tree-shakeable; C-07 JSR fast types; \*\*C-08 MIT (explicit exception to Zephyr ST-24) \+ semver with API diff (D-18 decided)\*\*; C-09 erasable syntax, runs via Node type stripping; C-10 TS only, Rust where TS doesn't fit; C-11 Rstack tooling; C-12 platform conventions mandatory; C-13 recommended/added packages real, maintained, permissive, npm-verified, never Effect-based.

\#\#\# 5.4 NEW GOAL — Effect parity by default (reverses earlier decisions)  
\- \*\*Behaviour matches Effect's defaults wherever possible\*\*, so Effect users aren't surprised; implementation stays simple, no Scala vocabulary; \*\*every deliberate difference goes in an explicit deviations table\*\* with its reason and an \*\*"enforced by"\*\* column (type check, build, lint, runtime code). A row with no enforcement fails the audit.  
\- \*\*Never throws:\*\* \`run\` is the \*\*only\*\* runner and returns one result: ok \| failure \| defect \| aborted (bugs captured; original error object kept, real stack). \*\*\`runOrThrow\` dropped. DL-07 superseded.\*\*  
\- \*\*Scope exit default \= abort\*\* (like Effect: when the parent body finishes, still-running children are aborted, then awaited). \*\*Reverses DL-11 / Q-API-core-04 (join default).\*\* New lint rule: every scope states \`onExit: 'abort' \| 'join'\` explicitly.  
\- \*\*\`fromPromise\` dropped:\*\* \`airlock\` is the one way to bring a promise-returning call in; a one-off is an inline airlock with a classifier only.

\#\#\# 5.5 Section 3 context and 3.2 interfaces (confirmed)  
Border \= core only; libraries, validators, platforms, OpenTelemetry outside. Interfaces: (1) out: \`run(op, deps, { signal })\` → Promise of result; (2) in: airlock only; (3) validation: Standard Schema via \`decode(schema)(input)\` → value or typed \`ParseError\`; (4) telemetry: standard \`@opentelemetry/api\` only, optional — current span carried on the op context (works without AsyncLocalStorage, e.g. browsers); deviation "same result, no own tracer"; (5) resources: \`Symbol.dispose\`/\`asyncDispose\` \+ \`using\`, enforced by \`require-using\`, \`no-manual-release\`; (6) streams: async iterators / Web Streams.

\#\#\# 5.6 Section 4 strategy and D1 core rows  
Section 4 confirmed (adds parity principle). \*\*DL-06 confirmed\*\* (= QG-06). \*\*DL-07 superseded\*\* (never-throws). \*\*DL-08 confirmed\*\* (ambient clock \`now()\`/\`sleep()\`, fake clock per run; like Effect's default Clock). \*\*DL-09 confirmed\*\* (= C-09).

\#\#\# 5.7 Section 5 building blocks (confirmed)  
\- Separate \`@better-effect/\*\` packages \*\*plus umbrella \`@better-effect/kit\`\*\* with subpath exports (\`@better-effect/kit/schedule\`), working name, may change with the product name. Subpaths, not a giant barrel.  
\- \*\*Core:\*\* op/use/fail/recover, run, settle, scope/all/race/timeout, airlock, resource, clock, Tagged.  
\- \*\*CLI \`@better-effect/cli\`\*\* (key for adoption): \`init\` (installs kit, adds lint preset to the user's linter, drops agent guide, suggests/generates airlocks for detected libraries, checks for duplication); \`upgrade\` (Effect → better-effect automatic migration with report \+ benchmarks, or version codemods); \`eject\`. Detects/asks the user's AI harness (Claude Code, Codex, Cursor, Gemini…), installs harness-specific agent files (AGENTS.md / CLAUDE.md, skills, optional dev MCP config), runs the deterministic codemod first, then optionally launches the harness headless (e.g. \`claude \-p\` with a prompt file) to loop lint/check to zero findings and hand over the report. \*\*Codemod folded into the CLI.\*\*  
\- \*\*wire\*\* must match Effect Layer behaviour: built once and shared; independent deps built in parallel; \*\*typed build failures (Q-C09-04 → yes)\*\*; closed in reverse order; \*\*lazy by default\*\* (builds on first use, like ManagedRuntime) → no deviation.  
\- \*\*schedule/retry\*\* default matches Effect: \`times\` \= extra tries, \*\*no delay unless a policy is given\*\*. Improvements: honour Retry-After, correct types for \`times\` \+ \`while\`, integer-ms timing; lint warns on no-wait retry around network calls.  
\- \*\*cache:\*\* own small \`memo\` \+ \`batch\` in optional \`@better-effect/cache\` (Effect Cache/batching parity); docs say \`lru-cache\`/\`dataloader\` via airlock also fine.  
\- \*\*stream\*\* confirmed (helpers on async iterators/Web Streams; cancel stops source).  
\- \*\*Native first (Zephyr PT-31) adopted:\*\* platform built-in → proven library via airlock/recipe → own code only when it adds signal, \`using\`, typed errors or Effect parity. Enforced by \`no-platform-duplicate\` \+ API review. \*\*\`deferred\` dropped\*\* (\`Promise.withResolvers\`); \`channel\`, \`semaphore\` stay in sync.  
\- \*\*"Native" means every target:\*\* Node, Bun, Deno, browsers, Cloudflare Workers, Lambda/Lambda@Edge, Akamai EdgeWorkers, Fastly Compute → \*\*runtime compatibility matrix\*\* (to do). Core uses only the \*\*WinterTC Minimum Common Web API\*\* (G8 standard row, checked with its test suite); language features (\`using\`) via the matrix \+ shims; Hono's runtime notes as reference.  
\- \*\*Publishing:\*\* ESM only; one build targeting ES2022 (\`using\` downleveled, \`Symbol.asyncDispose\` shim); no top-level await (keeps \`require(esm)\` working on Node 22.12+); export conditions only where code differs (\`development\` for \`liveOps\`); per-platform builds only if the matrix forces it.  
\- \*\*config\*\* confirmed (schema-typed, \`ConfigError\` lists all problems, redacted secrets). \*\*test\*\* confirmed (fake clock, \`fakeDeps\`, \`expectOk\`/\`expectFailure\`, runner-neutral). \*\*lint\*\* stays \`@better-effect/lint\` (Rslint/ESLint presets).

\#\#\# 5.8 Section 6 runtime view — in progress  
RT-01 normal run presented (matches Effect's \`runPromiseExit\`: same four outcomes; deviations: one runner instead of three, flat result \+ \`suppressed\` instead of a Cause tree). \*\*Not yet confirmed by the user\*\* — resume voice here.

\#\# 6\. arc42 review part 3 (voice, 29 Nov late evening and 30 Nov morning) — USER DECISIONS  
Source also: memory file \`areas/better-effect.md\` (lines dated 29–30 Nov voice) and the voice brief of 30 Nov 12:10. Applied in chat 30 Nov (pass 4).

\#\#\# 6.1 G2 §6 runtime view (all confirmed)  
\- \*\*RT-01\*\* never-throwing \`run\`, one runner. The flat result is \*\*parity\*\*, not a deviation: Effect v4 flattened its Cause into a list (its v4 migration notes describe the Sequential/Parallel tree in the past tense).  
\- \*\*RT-02\*\* scope cancellation (linked child signals, abort on exit, LIFO cleanup).  
\- \*\*RT-03\*\* \`traced\` outside \`retry\`, one span per try. \*\*Split:\*\* the airlock declares \*which\* errors are transient; one shared \*\*policies module\*\* in the user's code says \*how\* to retry (tries, backoff, \`Retry-After\`), imported by every airlock. jscpd duplication check added to pre-flight (\*\*Q-LT-19\*\*, decided; the voice session said Q-LT-13, which H6 had already used).  
\- \*\*RT-04\*\* lazy \`wire\` per warm container; a failed build is retried on the next request.  
\- \*\*RT-05\*\* outbound airlock retry. \*\*Airlock placement by repo layout:\*\* monorepo (Nx, pnpm workspaces, Turborepo) → one user-owned workspace library shared by apps; single app → \`airlocks/\` folder; \`cli init\` detects and chooses.  
\- \*\*RT-06\*\* hard deadline: scope waits for real stop, \`abandonAfter\` bounds it, \`AbandonedWork\` names the stuck op. Deviation from Effect's silent abandon, welcomed ("deviations that make us better are fine when listed and enforced").

\#\#\# 6.2 G2 §7 deployment (all confirmed)  
\- Node/Bun/Deno: \*\*D-25 decided\*\*, one process-main recipe for all three.  
\- Lambda (nodejs24.x, no bundler, SDK from runtime, RT-04 \+ RT-06).  
\- Edge workers. \*\*Q-P3-26:\*\* Akamai \= "limited" tier for now (core runs, no timeouts); revisit with Akamai support (the user has access).  
\- \*\*Q-P3-16:\*\* React \= \`run\` inside the TanStack Query fetch function when installed; otherwise a \~15-line hook recipe (run on mount, abort on unmount, the 4 result kinds as state); \`cli init\` detects which.

\#\#\# 6.3 G3 crosscutting concepts CC-01..CC-20 (all confirmed) with these decisions  
\- \*\*CC-01:\*\* the secondary-outcomes list is named \*\*\`errors\`\*\* (not \`suppressed\`), like \`AggregateError\`; converted to the matching native error (\`AggregateError\` / \`SuppressedError\`) when handed to a logger. Replaces "suppressed" everywhere.  
\- \*\*CC-02\*\* cancellation (one signal, \`forward-signal\` \= error).  
\- \*\*CC-03\*\* deps: plain typed object; new whole-program lint \*\*\`consistent-dep-names\`\*\* (same dep name with different types across ops is flagged). Effect's service key is also only a string by convention.  
\- \*\*CC-04\*\* time; \*\*CC-05\*\* resources (\`errors\` list keeps cleanup failures).  
\- \*\*CC-06:\*\* idempotency becomes a \*\*type\*\*: an \`idempotent\` marker checked by \`retry\` and \`timeout\`; retrying a non-idempotent timed-out call is a compile error. \*\*Every lint message explains to the agent how to fix\*\* (CI fails a rule with no fix message).  
\- \*\*CC-07 / Q-P3-06:\*\* an op is \*\*named at definition\*\*, \`op\<Spec\>('loadUser')(…)\`; the name feeds span, stack frame and \`liveOps\`; lint requires it; \`traced\` stays for extra spans.  
\- \*\*CC-08 / Q-P3-20:\*\* "adapter" goes on the banned-word list for \*\*our\*\* API, docs and agent guide only; "ports and adapters" may be named when explaining airlocks.  
\- \*\*CC-09\*\* type design confirmed.  
\- \*\*CC-10:\*\* the pre-flight command is \*\*\`better-effect check\`\*\*. Agent mode prints \*\*about 10 findings per batch\*\* plus the total left (batch size is a named default); the polish loop fixes a batch, commits, takes the next.  
\- \*\*CC-11:\*\* we stay on \*\*0.x until the user declares readiness\*\*; 1.0 only on the user's call; the freeze and codemod-per-break rules start at 1.0; before that, minor versions may break.  
\- \*\*CC-12, CC-13, CC-14, CC-15\*\* confirmed (CC-15: no hidden magic numbers; every default is a named, exported constant shown in the API diff).  
\- \*\*CC-16 / Q-P3-21:\*\* Renovate opens weekly PRs bumping recipe pins; a recipe is published only while its tests pass.  
\- \*\*CC-17:\*\* \*\*Q-P3-08\*\* airlock transient retry default \= 3 extra tries, 100 ms base, ×2 with jitter, cap 2 s, named constants, opt-out \`retry: false\`. \*\*Q-P3-09\*\* "safe to repeat" \= a \`transient\` flag on the error class; ready classifiers pre-mark; \`airlock-transient-safe\` enforces. \*\*Q-P3-19\*\* SQL deadlock/serialization failures are transient only on the transaction-level airlock; lint rejects them at statement level.  
\- \*\*CC-18:\*\* the rules list gets a \*\*public website page\*\*, generated from the lint catalogue.  
\- \*\*CC-19 / Q-P3-11:\*\* the process-main callback is renamed \*\*\`onShutdown\`\*\* (one name, one meaning).  
\- \*\*CC-20 / Q-P3-12:\*\* after migration, a test failing because of a real behaviour change fails the migration; tests coupled to Effect internals are rewritten by the polish loop and listed for review; a test is never weakened or deleted to pass; a worse benchmark is a warning.

\#\#\# 6.4 Section 8 rest  
\- \*\*Q-P3-25:\*\* import R6's code-level principles (KISS, YAGNI, DRY, SOLID, GRASP), each with a check; sagas, CQRS and service-level rules are not applicable to a library.  
\- \*\*G8 naming:\*\* \*\*C1\*\* bare-noun factories (\`channel()\`); \*\*C2\*\* abbreviations: \`ms\`, \`op\`, \`deps\`, \`db\` (initialisms like URL/HTTP are not abbreviations); \*\*C3\*\* timestamps \= epoch-millisecond numbers; \*\*C4\*\* errors are told apart by the platform \*\*\`name\`\*\* field, not \`\_tag\` (script rewrite of the snippets; \`recover\` keys by name).

\#\#\# 6.5 Parity re-checks (Q-P3-23) and the general migration rule  
\- \*\*DV-10 \`all\`:\*\* default \*\*parallel\*\* (like \`Promise.all\`), \`concurrency\` optional; migration from Effect writes \`concurrency: 1\`.  
\- \*\*DV-11:\*\* keep \*\*\`race\`\*\* (first to finish, JavaScript meaning) \*\*and\*\* add \*\*\`any\`\*\* (first success); migration maps Effect \`race\` → \`any\`.  
\- \*\*DV-14:\*\* airlock retry on for new code; migration writes \`retry: false\`.  
\- \*\*General rule:\*\* for every deviation the codemod writes Effect's behaviour out explicitly. Names, wording and extra options may change; \*\*application behaviour never changes\*\* in migration.

\#\#\# 6.6 Other questions decided  
\- \*\*Q-P3-22:\*\* QG-15 ranks right after QG-10 (order: QG-00, QG-10, QG-15, …). Quality goals get \*\*MoSCoW tiers\*\* (Must / Should / Could / Won't; Won't \= explicit non-goals list, useful for agents). \*\*Q-P3-01\*\* closed: QG-14 conventions \= Must.  
\- \*\*MoSCoW\*\* becomes a standard in better-effect G8 and in Zephyr G8 (Zephyr \*\*ST-47\*\* already added from voice on 30 Nov).  
\- \*\*Q-P3-24:\*\* \`wire(map, { eager: true })\`; the process-main recipe uses it; Lambda stays lazy.  
\- \*\*Q-P3-29:\*\* core scopes still register no cleanup (resources use \`await using\`).  
\- \*\*Q-P3-30:\*\* a failed lazy build is \*\*not\*\* cached (Effect caches it; its docs say later runs return the same build failure). Option \`retryFailedBuild\` (default \`true\`); migration writes \`false\`. A deviation that makes us better.  
\- \*\*Q-P3-31:\*\* one result type with 4 kinds discriminated by \`kind\`; the old two-shape \`Result\` and \`OpFailure\` are dropped.  
\- \*\*Q-P3-32:\*\* a separate entry \*\*\`@better-effect/core/shim\`\*\* (own code, AbortController/AbortSignal); \`init\` adds the import on Fastly/Akamai; core checks required platform features on first use and fails with a fix message naming the shim.  
\- \*\*Q-P3-33:\*\* Deno \= best effort (in CI, not release-blocking).  
\- \*\*Q-P3-34:\*\* a Playwright probe on Chromium, Firefox and WebKit is required before any release.  
\- \*\*Q-P3-35:\*\* typed build failures for \`lazy\` and \`keyed\` too (one rule for the package).  
\- \*\*Q-P3-36:\*\* core helper \*\*\`unwrap(result)\`\*\* (value or throws the failure as an error); lint allows it only at edges, never inside an op.  
\- \*\*Q-P3-37:\*\* drop \`lru-cache\` (BlueOak); suggest \`quick-lru\` after an \`npm view\` licence check.  
\- \*\*Drive format (standing rule):\*\* project docs on Drive are \*\*native Google Docs with Markdown syntax as text\*\*, not \`.md\` files, so voice can read and edit them and they export to GitHub.

\#\#\# 6.7 Still open after this review  
\- \*\*Q-P3-04\*\* lint rule names (voice names vs \`no-…\` names): asked, not answered.  
\- Remaining Q-P3 (02, 05, 07, 13, 14, 15, 17, 18, 27, 28), Q-LT, Q-MIG, Q-PC, then R5 user-owned decisions.  
