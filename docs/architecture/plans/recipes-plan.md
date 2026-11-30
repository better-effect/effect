# Recipes plan: what becomes of the phase 2 adapter specs (29 Nov 2026)

Applies D1 DL-05 (rewritten and confirmed by the user, 29 Nov 2026, `phase3/VOICE-DECISIONS-2026-11-29.md` §3) to the phase 2 API specs `phase2/api/adapter-*.md`. Nothing here decides anything beyond DL-05 and the earlier user decisions; open behaviour stays open with its D/Q id and a concrete question.

DL-05 in one paragraph: we never rebuild existing libraries or platforms; libraries are used directly. Everything outside meets better-effect through optional **airlocks in both directions**: **outbound** (calling a library that may throw: classify errors, pass the signal, transient retry) and **inbound** (a platform calling us: run the op with signal and deps, turn the result into a response). We ship **no adapter packages and no airlock packages**: airlocks for libraries and platforms are **recipes** (copy-paste, user-owned) in the docs and the agent guide. `airlock()` stays in `@better-effect/core` as the one primitive. The word "adapter" is retired.

- Inputs: `phase2/api/adapter-{hono,fastify,http,orpc,node,workers,lambda,kysely,drizzle,sql-common,ai}.md` (+ `adapter-ai.mcp.d.ts`), the behaviour ledgers `phase2/ledger/*.jsonl` (2 152 statements), the conversion ledgers `ledger/conv-*.jsonl` (13 683 rows), `reconcile/R5-decision-list.md`, `phase3/lint-and-tooling-plan.md`, `phase3/migration-automatic.md`, `phase3/G8-platform-conventions.md`.
- Counting scripts (read-only, rerunnable): `phase3/scripts-recipes/families.mjs`, `count.mjs`, `disp.mjs`. Output: `phase3/scripts-recipes/families.json` (every affected B-id and conversion id per recipe family).
- The phase 2 specs are not edited (rule for this pass). They stay as the source text of the recipes; a recipe page cites the S-rule ids it implements.
- Recipe file names below (`airlocks/<name>.ts`) are proposals for the agent guide and the migration codemod; working function names (`opRoute`, `runMain`, …) are kept from phase 2 until G8 V-25 (abbreviations) is settled.

## 0. Summary counts

| What | Count | How counted |
|---|---|---|
| Phase 2 specs superseded as packages | 11 spec files for 10 packages + the MCP surface: hono, fastify, (http shared), orpc, node, workers, lambda, kysely, drizzle, (sql-common shared), ai + MCP | DL-05 consequence list |
| Recipes they become | 20 (9 inbound, 11 outbound), §2 | this plan |
| Exports that move to `@better-effect/core` | **1: `airlock`** (already decided, DL-16). Nothing else moves; two candidates are open (Q-P3-14, Q-P3-15) | §1 |
| Spec rules (S-ids) that become recipe test cases | **155** (S-http 11, S-hono 3, S-fastify 3, S-orpc 13, S-node 17, S-workers 15, S-lambda 9, S-sql 29, S-kysely 6, S-drizzle 7, S-ai 22, S-mcp 20) | distinct S-ids in the specs |
| Behaviour statements whose `beTarget` is in a removed package | **260** of 2 152 (HTTP 30, RPC 29, process main 6, Lambda 1, Workers 0, SQL 23, AI 69, MCP 102) | `beTarget` matches a package name or one of its exports; each id counted once (first family wins) |
| Behaviour statements cited by the specs | 362 distinct (includes core statements the specs lean on; those stay core tests) | B-ids named in the spec texts |
| Conversion rows whose target names a removed package or its exports | **216** distinct ids (219 ledger lines) | `target` / `packageFate` text match |
| Conversion rows with disposition `adapter` | **661** distinct ids (689 ledger lines): AI 284, HTTP 146, MCP 69, RPC 58, SQL 92, runtimes 27, workflow 8, other 5 | `disposition === 'adapter'` |
| Conversion rows to touch in total | **790** distinct ids (87 in both sets) | union |
| Q-API questions owned by the adapter specs | **74**: adapter-http 7 (01–06, 08), adapter-fastify 1, adapter-orpc 6, adapter-node 8, adapter-workers 7, adapter-lambda 5, sql 16, kysely 2, drizzle 3, ai 19 (13 AI, 6 MCP) | ids defined in the specs, as listed in R5 D-63/D-64 |
| Q-API closed by DL-05 (moot) | **9**: adapter-http-02, adapter-http-08, adapter-node-02, adapter-node-07, adapter-workers-05, ai-01, ai-10, sql-01, sql-16 (plus the export alternative of ai-09) | §6.3 |
| Q-API already resolved earlier, unaffected | 2: ai-12, sql-14 (consistency pass) | R5 D-64 |
| Q-API re-homed as recipe content, still open | **63** | §6.3 |
| Lint catalogue rows that change | 7 of 51 rules (rows 30, 31, 34, 46, 48, 49 and the agent note of row 7) + 2 borrowed-rule notes + 1 `lint.md` section title | §5 |
| Migration groups that change | 12 of 31 groups (MG-20 to MG-31, 598 rows) + 3 more with citation changes (MG-02, MG-12, MG-17) + 8 decision rows of §2.2 (48 open rows) + §7.7, §9 | §4 |
| R5 decisions closed | D-14 (and, as a consequence, D-28, D-55 as to package vs recipe); Q-P3-02, Q-P3-03, Q-P3-10 | §6 |
| R5 decisions changed (premise) | D-05, D-24, D-25, D-27, D-33, D-34, D-35, D-37, D-44, D-54, D-56, D-57, D-58, D-59, D-60, D-61, D-62, D-63, D-64 | §6 |

## 1. What moves to core

| Candidate | From | Decision state |
|---|---|---|
| `airlock({ classify, transient })` | voice decision (DL-16); replaces `toDbFailure`, `toAiFailure`, `toMcpFailure` as the place where a classifier is plugged in | **in core, decided** (DL-16, DL-05 "the one primitive") |
| An inbound form of `airlock` (event → op → response with signal and deps) | the glue that `opRoute`, `opHandler`, `lambdaHandler`, `workerHandler`, `runMain`, `opTool`, `mcpTool` repeat | **open, Q-P3-14.** Inbound recipes are written with existing core exports (`run`, `settle`, `scope`) until it is answered |
| A type-only helper for an exhaustive failure map (`FailureEntry`, `Failures`, `Reply` in the HTTP specs; `FailuresOption` in AI; MCP `failures`) | adapter-hono, -fastify, -orpc, -ai | **open, Q-P3-15.** Needed by the compiler check and by lint `no-unmapped-failure` to recognise the map in user code |
| `formatUnknown` (never-throwing text of an unknown value) | D-61 Q-B-coreother02-12: "export only if adapters need it" | **open (premise changed):** recipes cannot import core internals; does the process-main recipe need it exported? |
| `isTransient`, `toDbFailure`, `DbFailure` family | adapter-sql-common | **not moved.** The airlock's `transient` list replaces `isTransient`; `classify` in the SQL recipe replaces `toDbFailure`; the tags are recipe classes (DL-16) |
| `AiFailure` family, `toAiFailure`, `McpFailure` family, `toMcpFailure`, `RpcUnavailable`, `ElicitationDeclined` | adapter-ai, adapter-orpc | **not moved:** recipe classes (DL-05) |
| `LAMBDA_DEFAULTS`, `WORKER_DEFAULTS`, `RUN_MAIN_DEFAULTS` | runtime specs | **not moved:** named constants inside the recipes (CC-15 Defaults applies to recipe code) |
| `OpFailure` | core already | unchanged |

## 2. Spec → recipes

Each row: the recipe it becomes, direction, what happens to every runtime export, and the counts that move. "Recipe test" means a test in docs CI against pinned versions (G3 CC-16 Recipe conformance, proposed mitigation of R1 RISK-10).

### 2.1 `adapter-hono`, `adapter-fastify` (+ shared `adapter-http`)

| Item | Plan |
|---|---|
| Recipes | **Inbound:** "HTTP route with Hono" → `airlocks/hono.ts`; "HTTP route with Fastify" → `airlocks/fastify.ts`. Both implement the shared contract S-http-01 to S-http-11 (construction and call count, request signal, success passthrough, typed failure through an exhaustive map, defect to the framework's error handler, abort status, no-body rule, stream ownership). **Outbound:** none (the HTTP client is the separate `fetch` recipe, §2.10) |
| Runtime exports | `opRoute` → recipe function (name open, G8 V-25). Types `Reply`, `FailureEntry`, `Failures`, `DepsSource`, `InputSchemas`, `DecodedInput`, `WithInputFailure`, `RouteOptions`, `OpRouteHandler` → recipe types, or a core type helper if Q-P3-15 says so |
| Spec rules → recipe tests | 17 (S-http 11, S-hono 3, S-fastify 3) |
| Behaviour statements → recipe tests | 30 (`beTarget` names `opRoute`, adapter-hono or adapter-fastify; 7 of them are shared with oRPC's `opHandler`) |
| Q-API | 8: adapter-http-01 to -06 and -08, adapter-fastify-01 (§6.3) |
| Conversion rows | 32 ids name these packages or `opRoute`; 146 HTTP rows carry disposition `adapter` |
| Packages the user adds | `hono` (and `@hono/node-server` on Node) or `fastify`, as today; no `@better-effect/*` package |

### 2.2 `adapter-orpc`

| Item | Plan |
|---|---|
| Recipes | **Inbound:** "oRPC procedure" → `airlocks/orpc-server.ts` (was `opHandler`; S-http-01, -02, -04, -05, -06, -10, -11 with oRPC names, S-orpc-01 to -13). **Outbound:** "oRPC client" → `airlocks/orpc-client.ts` (was `clientOps`, beta): contract client calls as ops with failures from the contract's error map; `RpcUnavailable` is the recipe's transport error. Whether this recipe uses `airlock` or a per-call `fromPromise` is D-56 (open; note of the propagation pass, 29 Nov: `fromPromise` is removed by DL-29, so the second option now reads "an inline airlock per call") |
| Runtime exports | `opHandler`, `clientOps` → recipe functions; `RpcUnavailable` → recipe class; type helpers (`ProcedureFailures`, `ClientOps`, `MappedFailure`, …) → recipe types or Q-P3-15 |
| Spec rules → recipe tests | 13 S-orpc (+ the shared S-http rules above) |
| Behaviour statements → recipe tests | 29 |
| Q-API | 6: adapter-orpc-01 to -06 |
| Conversion rows | 23 ids name the package or its exports; 58 RPC rows carry disposition `adapter` |

### 2.3 `adapter-node`

| Item | Plan |
|---|---|
| Recipes | **Inbound:** "Process main for Node, Bun and Deno" → `airlocks/main.ts` (was `runMain`): starts the root op with a signal aborted by SIGINT/SIGTERM, awaits it, disposes deps, sets the exit code, calls the app's flush; shutdown is a hard-deadline edge (`require-abandon-after`, DL-17). One recipe for three runtimes or one each: D-25 (open). **Outbound** (already recipe sections of the spec, §6.4 to §6.6): "File-system errors" → `airlocks/fs.ts` (`FsError`, Q-C09-03); "Running a command" → `airlocks/process.ts` (`CommandFailed`, Q-C30-01); "Sockets as Web Streams" (D-45, Q-C30-02) |
| Runtime exports | `runMain` → recipe function; `RUN_MAIN_DEFAULTS` → recipe constant; types `ShutdownSignal`, `ExitInfo`, `ExitContext`, `RunMainOptions`, `RunMainArgs` → recipe types. The option named `onExit` clashes with `scope`'s `onExit` (Q-P3-11, open) |
| Spec rules → recipe tests | 17 S-node |
| Behaviour statements → recipe tests | 6 (the spec cites 11, the rest are core shutdown statements that stay core tests) |
| Q-API | 8: adapter-node-01 to -08 |
| Conversion rows | 49 ids name `runMain` or the package; runtimes carry 27 `adapter` rows (shared with Workers and Lambda) |

### 2.4 `adapter-workers`

| Item | Plan |
|---|---|
| Recipes | **Inbound:** "Cloudflare Workers handler" → `airlocks/workers.ts` (was `workerHandler`): per-isolate deps, `fetch` through the HTTP route recipe, `scheduled` and `queue` handlers as ops, per-message queue outcome, `waitUntil` for background work and flush; a hard-deadline edge (DL-17) |
| Runtime exports | `workerHandler` → recipe function; `WORKER_DEFAULTS` → recipe constant; the nine types (`WorkerOptions`, `WorkerHandler`, `WorkerInvocation`, `QueueHandlerOptions`, `Workers*`) → recipe types (the `Workers*` host mirrors may come from `@cloudflare/workers-types` instead) |
| Spec rules → recipe tests | 15 S-workers |
| Behaviour statements → recipe tests | 0 by `beTarget` (the spec cites 3 core/otel statements, which stay where they are) |
| Q-API | 7: adapter-workers-01 to -07 |
| Conversion rows | 9 ids |

### 2.5 `adapter-lambda`

| Item | Plan |
|---|---|
| Recipes | **Inbound:** "AWS Lambda handler" → `airlocks/lambda.ts` (was `lambdaHandler`): warm-container deps through `lazy(() => wire(…))` (G2 RT-04), a signal derived from the remaining time minus a margin, typed failure handling, per-invocation flush, background work awaited before return; a hard-deadline edge (DL-17, G2 RT-06). Needed by the first migration sample (R3 router, DL-24) |
| Runtime exports | `lambdaHandler` → recipe function; `LAMBDA_DEFAULTS` → recipe constant; types `LambdaContext`, `LambdaInvocation`, `LambdaOptions`, `LambdaHandler` → recipe types |
| Spec rules → recipe tests | 9 S-lambda |
| Behaviour statements → recipe tests | 1 (`beTarget`); the spec cites 3 |
| Q-API | 5: adapter-lambda-01 to -05 |
| Conversion rows | counted with the runtimes (27 `adapter` rows) |

### 2.6 `adapter-kysely`, `adapter-drizzle` (+ shared `adapter-sql-common`)

| Item | Plan |
|---|---|
| Recipes | **Outbound:** "Postgres / MySQL / SQLite classifier" → `airlocks/pg.ts`, `airlocks/mysql.ts`, `airlocks/sqlite.ts` (the ready classifiers of DL-16; `classify` replaces `toDbFailure`; the seven tags `UniqueViolation`, `ConstraintViolation`, `Deadlock`, `SerializationFailure`, `DbTimeout`, `ConnectionFailed`, `DbError` are the phase 2 proposal, D-57 open); "SQL transaction with Kysely" and "SQL transaction with Drizzle" → `airlocks/sql.ts` (`transaction(body)` passes the transaction as the `db` dep; Q-C29-01 closed: helpers → recipe). `query(run)` becomes the plain airlock call `await use(pg((signal) => …))`. SQL Server, libSQL and D1 classifiers: whether they are ready recipes is Q-API-sql-04 (open; the voice decision names Postgres, MySQL, SQLite) |
| Runtime exports | `transaction`, `query` → recipe functions (`query` dissolves into the airlock call); `toDbFailure` → the recipe's `classify`; `isTransient` → the airlock's `transient` list; seven failure classes → recipe classes; `DbFailure`, `TransientDbFailure` types → the recipe's explicit exported union (DL-16); `TransactionAdmission` → recipe type (Q-API-sql-08) |
| Spec rules → recipe tests | 42 (S-sql 29, S-kysely 6, S-drizzle 7) |
| Behaviour statements → recipe tests | 23 (15 name `transaction(body, options?)`, 8 name `toDbFailure` / `DbFailure`) |
| Q-API | 21: sql-01 to -16, kysely-01, -02, drizzle-01 to -03 |
| Conversion rows | 43 ids name these packages or exports; 92 SQL rows carry disposition `adapter` |
| New question | Q-P3-19: deadlock and serialisation failures may be retried only for the whole transaction; transient only on a transaction-level airlock? |

### 2.7 `adapter-ai` (AI part)

| Item | Plan |
|---|---|
| Recipes | **Outbound:** "AI SDK calls" → `airlocks/ai.ts`: `generate`, `stream`, `embed` as ops over the `ai` SDK with the op's signal and the SDK's own retries off (retries live in `retry` or the airlock's transient list); `classify` replaces `toAiFailure`; the eight `Ai*` failure classes are recipe classes. **Inbound:** "AI tool (the model calls an op)" → `airlocks/ai-tools.ts`: `opTool` runs the op with the call's signal, renders declared failures for the model, and lets a defect abort the call (D-58 option a, open) |
| Runtime exports | `generate`, `stream`, `embed`, `opTool` → recipe functions; `toAiFailure` → the recipe's `classify`; `AiRateLimited`, `AiQuotaExceeded`, `AiAuthFailed`, `AiContentFiltered`, `AiInvalidRequest`, `AiUnavailable`, `AiInvalidOutput`, `AiError` → recipe classes; types → recipe types or Q-P3-15. Q-API-ai-01 (export budget) is moot |
| Spec rules → recipe tests | 22 S-ai |
| Behaviour statements → recipe tests | 69 |
| Q-API | 13 (ai-01 to -09, -12 to -15) |
| Conversion rows | 49 ids name the package or exports; 284 AI rows carry disposition `adapter` |

### 2.8 MCP surface of `adapter-ai` (`adapter-ai.mcp.d.ts`)

| Item | Plan |
|---|---|
| Recipes | **Inbound:** "MCP tool (an MCP client calls an op)" → `airlocks/mcp-server.ts` (was `mcpTool`, `elicit`, the per-request server factory). **Outbound:** "MCP client calls" → `airlocks/mcp-client.ts` (`classify` replaces `toMcpFailure`; `McpUnavailable`, `McpTimeout`, `McpUnauthorized`, `McpProtocolError`, `McpToolError`, `McpError` → recipe classes). The phase 2 spec already treated MCP as recipe code; DL-05 removes the "promote to `@better-effect/labs-mcp`" path (Q-API-ai-10 moot) |
| Spec rules → recipe tests | 20 S-mcp |
| Behaviour statements → recipe tests | 102 |
| Q-API | 6 (ai-10, -11, -16 to -19) |
| Conversion rows | 12 ids; 69 MCP rows carry disposition `adapter` |

### 2.9 `adapter-react` (G2 §5.1 only; no phase 2 spec)

Dropped as a package by DL-05 ("we ship no adapter packages"). What replaces `useOp(op, deps)` is open (Q-P3-16; D-27, Q-C26-01): a hook recipe, or `run` inside a query library's fetch function (R5 §4 item 35's one-line bridge). 2 conversion ids name it; 0 behaviour statements.

### 2.10 Recipes that were already recipes

Kept as recipes, now under the airlock name: "HTTP client over `fetch`" → `airlocks/http.ts` (D-55; `send`, `NetworkError`, `HttpStatusError`, a `Retry-After`-aware policy; the unread-body rule Q-B-coreother02-14), "Workload identity token exchange" (D-28), RFC 9457 problem responses (Q-C21-03), JSON-RPC (Q-C27-02), chat, CLI, GraphQL, Redis, cluster, workflow, crypto errors (D-14 covered questions).

### 2.11 Recipe catalogue

| # | Recipe | Direction | File in the user's project | From |
|---|---|---|---|---|
| R-01 | Postgres classifier | outbound | `airlocks/pg.ts` | sql-common, DL-16 |
| R-02 | MySQL classifier | outbound | `airlocks/mysql.ts` | sql-common, DL-16 |
| R-03 | SQLite classifier | outbound | `airlocks/sqlite.ts` | sql-common, DL-16 |
| R-04 | SQL transaction (Kysely; Drizzle) | outbound | `airlocks/sql.ts` | kysely, drizzle |
| R-05 | HTTP client over `fetch` | outbound | `airlocks/http.ts` | D-55 recipe |
| R-06 | oRPC client | outbound | `airlocks/orpc-client.ts` | orpc |
| R-07 | AI SDK calls | outbound | `airlocks/ai.ts` | ai |
| R-08 | MCP client calls | outbound | `airlocks/mcp-client.ts` | ai (MCP) |
| R-09 | File-system errors | outbound | `airlocks/fs.ts` | node §6.4 |
| R-10 | Running a command | outbound | `airlocks/process.ts` | node §6.5 |
| R-11 | Sockets as Web Streams | outbound | `airlocks/socket.ts` | node §6.6 |
| R-12 | HTTP route (Hono) | inbound | `airlocks/hono.ts` | hono, http |
| R-13 | HTTP route (Fastify) | inbound | `airlocks/fastify.ts` | fastify, http |
| R-14 | oRPC procedure | inbound | `airlocks/orpc-server.ts` | orpc |
| R-15 | Process main (Node, Bun, Deno) | inbound | `airlocks/main.ts` | node |
| R-16 | Cloudflare Workers handler | inbound | `airlocks/workers.ts` | workers |
| R-17 | AWS Lambda handler | inbound | `airlocks/lambda.ts` | lambda |
| R-18 | AI tool | inbound | `airlocks/ai-tools.ts` | ai |
| R-19 | MCP tool | inbound | `airlocks/mcp-server.ts` | ai (MCP) |
| R-20 | React (replacement for `useOp`) | inbound | open (Q-P3-16) | G2 only |

## 3. Behaviour statements and spec rules → recipe tests

- Every S-rule of the eleven specs becomes at least one recipe test (155). Every behaviour statement whose `beTarget` is in a removed package becomes a recipe test case (260); its `beTarget` text is re-spelled to the recipe name in the ledger (a ledger fix, not done in this pass). Statements the specs only cite (102 more, core, wire, otel) stay core or package tests.
- Tests run in docs CI against pinned versions (proposed, CC-16; pins and stamps: Q-P3-21) on Rstest (DL-22).
- Statements whose expectation rests on an open R5 recommendation keep the ⚑ marker they had; the decision that changes them is listed in §6.
- Lists of B-ids per family: Appendix A.

| Family | Spec rules | Behaviour statements (`beTarget`) | Recipes |
|---|---|---|---|
| HTTP (hono, fastify, http) | 17 | 30 | R-12, R-13 |
| RPC (orpc) | 13 | 29 | R-06, R-14 |
| Process main (node) | 17 | 6 | R-09 to R-11, R-15 |
| Workers | 15 | 0 | R-16 |
| Lambda | 9 | 1 | R-17 |
| SQL (kysely, drizzle, sql-common) | 42 | 23 | R-01 to R-04 |
| AI | 22 | 69 | R-07, R-18 |
| MCP | 20 | 102 | R-08, R-19 |
| **Total** | **155** | **260** | 19 + R-20 open |

## 4. Migration codemod (`phase3/migration-automatic.md`) rows that change

**Status (propagation pass 29 Nov: lint/migration/G8 applied; API/behaviour/ledgers per A1–A3 reports).** The last column says, row by row, what area A4 of the pass wrote into `phase3/migration-automatic.md`. The package named in this heading is gone: the codemod is the engine of `upgrade` in `@better-effect/cli` (DL-31). Record: `phase3/scripts-prop/lint-migration-g8/report.md`.

Rule (DL-05 applied to DL-24): wherever the migration's default imported an adapter package, it now **generates the matching recipe into the user's `airlocks/` folder** and imports from there. The libraries it adds to `package.json` (§3 of that file: `hono`, `@hono/node-server`, `@orpc/*`, `kysely`, `ai`, `@ai-sdk/*`, `@modelcontextprotocol/*`) do not change; no `@better-effect/adapter-*` is added any more.

| Row | Today | Change | Propagation pass 29 Nov (A4) |
|---|---|---|---|
| MG-20 (7), MG-21 (9) adapter-node | `runMain` from `@better-effect/adapter-node` (D-25 a) | generated `airlocks/main.ts` from R-15; D-25 behaviour defaults still the recommended ones (open) | **applied** (`phase3/migration-automatic.md` §2.1 MG-20, MG-21) |
| MG-22 (52), MG-23 (30) adapter-http | Hono through `opRoute` (D-54 a; Q-API-adapter-http-08: Hono core-owned) | generated `airlocks/hono.ts` from R-12; T-09 `toResponse` synthesis unchanged; the ownership citation is void (Q-API-adapter-http-08 moot) | **applied** (`phase3/migration-automatic.md` §2.1 MG-22, MG-23) |
| MG-24 (40), MG-25 (63) adapter-orpc | `opHandler`, `clientOps` from the package | generated `airlocks/orpc-server.ts`, `airlocks/orpc-client.ts` from R-14, R-06 | **applied** (`phase3/migration-automatic.md` §2.1 MG-24, MG-25) |
| MG-26 (37), MG-27 (41) adapter-sql | generated `airlocks/<driver>.ts`, `airlocks/sql.ts` (already) | citations change: D-57 a / D-14 b → DL-05; **Q-MIG-02 closed by DL-05** (its recommended answer is now the rule); Q-P3-19 noted for transient handling inside `transaction` | **applied** (`phase3/migration-automatic.md` §2.1 MG-27, §2.2 D-57, §10.2 Q-MIG-02 closed; Q-P3-19 noted) |
| MG-28 (74), MG-29 (184) adapter-ai | `ai` SDK through `@better-effect/adapter-ai` (D-14 b) | generated `airlocks/ai.ts` (R-07) and `airlocks/ai-tools.ts` (R-18); **Q-MIG-06 closed by DL-05** (its "otherwise" column, airlock template + recipe, becomes the default) | **applied** (`phase3/migration-automatic.md` §2.1 MG-28, MG-29; §10.2 Q-MIG-06 closed) |
| MG-30 (21), MG-31 (40) adapter-mcp | generated `airlocks/mcp.ts` as a recipe (D-14 b / Q-API-ai-10) | split into `airlocks/mcp-client.ts` (R-08) and `airlocks/mcp-server.ts` (R-19); citation → DL-05; no labs package | **applied** (`phase3/migration-automatic.md` §2.1 MG-30: split into the client and server recipes) |
| MG-02 (14), MG-12 (7), MG-17 (2) | cite D-14 b, D-28 a, D-58 a | citations only: DL-05 (D-14 decided; D-28 options b and c excluded); defaults unchanged | **applied** (`phase3/migration-automatic.md` §2.1, citations only) |
| §2.2 rows D-05, D-14, D-25, D-28, D-54, D-56, D-57, D-58 (48 open rows) | "recommended option used as default" | D-14 row: decided (recipes). D-05: "adapters pass it to `waitUntil`" → "the Lambda and Workers recipes pass it". D-25, D-54, D-56, D-57, D-58: the default now lives inside the generated recipe; behaviour still the recommended option | **applied** (`phase3/migration-automatic.md` §2.2: D-05, D-14, D-25, D-28, D-54 to D-58) |
| §7.7 Stripe router sample | "Added `@better-effect/*`: core, wire, cache, schedule, adapter-lambda"; `lambdaHandler({ deps, handle })` | "core, wire, cache, schedule" + generated `airlocks/lambda.ts` (R-17); same `handler` export (QS-03) | **applied** (`phase3/migration-automatic.md` §7.7; `@better-effect/kit` named per DL-30) |
| §9 P-10 | airlock template catalogue (outbound) | add the inbound templates R-12 to R-19 | **applied** (`phase3/migration-automatic.md` §9 P-10) |
| §9 P-14 | `runMain`, `lambdaHandler`, `opRoute`, `opHandler`, `clientOps`, `opTool`, `toAiFailure`, `toMcpFailure` listed as existing exports | move to "generated recipe functions" (no package) | **applied** (`phase3/migration-automatic.md` §9: moved to the new row P-15 "generated recipe functions") |
| §6.1 CK-06 | every generated airlock exports an explicit error union | scope it to outbound airlocks; inbound airlocks have no `classify`. A check that generated hard-deadline inbound airlocks pass `abandonAfter` follows from `require-abandon-after` | **applied** (`phase3/migration-automatic.md` §6.1: CK-06 scoped to outbound; new CK-09 for `abandonAfter`) |
| §5 report `kind: "airlock"` | one kind | proposal: `"airlock-outbound"` / `"airlock-inbound"`, so the report says which direction was generated (open, small) | **not applied, still open:** recorded as Q-MIG-17 in `phase3/migration-automatic.md` §10.2; the report type is unchanged |

Rows affected: 598 mapped rows in MG-20 to MG-31, 23 in MG-02/-12/-17 (citations only), 48 open rows in §2.2.

## 5. Lint and tooling (`phase3/lint-and-tooling-plan.md`, `phase2/api/lint.md`) rows that change

**Status (propagation pass 29 Nov: lint/migration/G8 applied; API/behaviour/ledgers per A1–A3 reports).** The last column says, row by row, what area A4 of the pass wrote into `phase3/lint-and-tooling-plan.md`. That plan also gained four rules from the evening review (`explicit-scope-exit`, `no-instant-network-retry`, `core-mcwa-only`, `no-top-level-await`); they are not rows of this table because DL-05 did not cause them.

| Rule (catalogue row) | Today | Change | Propagation pass 29 Nov (A4) |
|---|---|---|---|
| 30 `no-unmapped-failure` | flags a widened `failures` given to `opRoute`/`opHandler` (package imports make the call recognisable) | the map now lives in user-owned recipe code; the rule needs a type it can recognise (Q-P3-15). Severity unchanged (error) | **applied** (`phase3/lint-and-tooling-plan.md` §3.1 row 30, §3.5) |
| 31 `no-leaky-failure-body` | numeric status shorthand of the HTTP adapters | applies to the HTTP route recipes R-12, R-13; same recognition question (Q-P3-15) | **applied** (`phase3/lint-and-tooling-plan.md` §3.1 row 31) |
| 34 `require-abandon-after` | hard-deadline edges: Lambda and Workers handlers, `runMain` shutdown | the edges are recipes R-15, R-16, R-17 in user code; detection mechanism open (Q-P3-17); the fix message points to the recipe | **applied** (`phase3/lint-and-tooling-plan.md` §3.2 row 34) |
| 46 `suggest-extract` | "create an airlock for the library" | message adds "copy the recipe for <library> from the agent guide into `airlocks/<library>.ts`" | **applied** (`phase3/lint-and-tooling-plan.md` §3.2 row 46) |
| 48 `airlock-transient-safe` | justify or remove a `transient` entry | ready classifier recipes carry their known-safe list (Q-P3-09); transaction-level vs statement-level (Q-P3-19) | **applied** (`phase3/lint-and-tooling-plan.md` §3.2 row 48) |
| 49 `no-raw-throwing-call` | "wrap in the library's airlock or create `airlocks/<lib>.ts`" | same, plus "copy the recipe from the agent guide when one exists" | **applied** (`phase3/lint-and-tooling-plan.md` §3.2 row 49; the inline airlock of DL-29 added to the fix text) |
| 7 `no-nested-run` (agent note) | `run` inside an op body | add to the agent note: inbound airlock modules call `run` legitimately (they are not op bodies); rule fixtures gain an inbound-recipe valid case | **applied** as a note in the message (`phase3/lint-and-tooling-plan.md` §3.1 row 7); the fixture case is written with the rule |
| unicorn `no-process-exit` (borrowed, note) | "`runMain` handles shutdown" | "the process-main recipe (`airlocks/main.ts`) handles shutdown" | **applied** (`phase3/lint-and-tooling-plan.md` §4.3 row 25) |
| unicorn `prefer-top-level-await` (rejected, reason) | "conflicts with `runMain`" | "conflicts with the process-main recipe" | **applied** (`phase3/lint-and-tooling-plan.md` §4.3; the reason now also cites the DL-37 ban) |
| `phase2/api/lint.md` section "HTTP and RPC adapters" | section title | "Inbound airlock recipes (HTTP, RPC)" when `lint.md` is next revised | **not applied here:** `phase2/` belongs to the API area of the pass; recorded in `phase3/lint-and-tooling-plan.md` §3.5 |

No rule is removed. The API check gains one candidate entry: the retired word "adapter" on the banned list (Q-P3-20, open). G8 platform-convention findings on adapter files (V-10, V-17, V-24, V-25, V-26, V-27, V-32, V-36) now apply to the recipe code we publish (D1 DL-25 note). **Applied 29 Nov (propagation pass):** `phase3/G8-platform-conventions.md` marks these eight rows in place and lists them in its §4.8; the new row PC-116 holds recipe code to the conventions. Q-P3-20 stays open.

## 6. R5 decisions closed or changed

### 6.1 User-owned decisions (D-01 to D-31, D-63)

| R5 item | New state |
|---|---|
| **D-14** Adapters vs recipes | **Decided by DL-05:** recipes for every area, no adapter and no airlock packages. Covered questions: Q-C02-01, Q-C07-01 (AI: recipe, not package), Q-C26-01 (UI: recipe; `adapter-react` dropped, replacement Q-P3-16), Q-C07-02 (MCP: recipe; no `labs-mcp`), Q-C06-01, Q-C07-07, Q-C25-02, Q-C14-01, Q-C20-01, Q-C15-01, Q-C06-02, Q-C17-01, Q-C09-03, Q-U-P02-25, Q-C30-01, Q-C31-01 (recipe, as recommended), **Q-C29-01 (SQL helpers → recipe)**. Still open as recipe content: Q-C37-01 "Kysely on Durable Object SQLite: document Drizzle only, or a dialect recipe?" |
| D-25 `runMain` | **Changed:** package part decided by DL-05 (inbound recipe R-15; Q-C33-01 "does the package keep its name" moot; Q-U-P02-27 package part moot). **Still open:** one recipe for Node, Bun, Deno or one each? Option names and exit codes (Q-U-P02-26)? Who flushes telemetry (Q-C24-01)? Shutdown order (Q-B-coreconc02-09)? Shutdown is a hard-deadline edge (DL-17) |
| D-27 UI state | **Changed:** `adapter-react` is gone (DL-05). Still open: what replaces `useOp` (Q-P3-16), render-state type and invalidation hub (option b would add a type to core) |
| D-28 AI extras | **Decided by DL-05 as to form:** options b (shared helper in `adapter-ai`) and c (`labs-ai` package) are packages over a library, which DL-05 excludes; option a (recipes only) remains. Still open as recipe content: Q-C03-01 / Q-C04-03 "SDK native credentials or the `lazy()` + `fetch` exchange?" |
| D-05 detached work | **Changed premise:** "adapters pass the background scope to `waitUntil`" → the Lambda and Workers recipes do. Still open: Q-C08-04 "a sanctioned form of detached work: `deps.background.spawn(op)` on a `wire`-owned scope?" |
| D-24 failures across a process boundary | **Changed premise:** the consumers are the oRPC, AI and MCP recipes, not packages; option c becomes "each recipe decides its own wire form". Still open: which option? |
| D-63 Q-API-adapter-http-08 | **Closed (moot):** no packages, so no core-owned vs labs split |
| D-63 Q-API-ai-10 | **Closed (moot):** no `labs-mcp` or `adapter-mcp` package |

### 6.2 Design decisions (D-32 to D-62, D-64)

| R5 item | New state |
|---|---|
| D-33 JSON Schema export | **Changed premise:** "adapters each pick a different converter" → recipes each pick one. Still open: `jsonSchema` in `@better-effect/schema` (a) or the validator's converter directly (b)? |
| D-34 model variants | **Changed:** option c (`repository(table)` helper in the SQL adapters) excluded by DL-05. Still open: options a/b, Q-C28-01 |
| D-35 metadata on `Tagged` | **Changed premise:** `runMain` options are recipe content. Still open |
| D-37 lint rule set | **Changed:** §5 rows (already changed by DL-12, DL-15, DL-21) |
| D-44 OTel on fetch-only runtimes | **Changed premise:** "adapter conformance suites" → recipe tests in docs CI (CC-16). Still open: native tracing first (a)? |
| D-54 HTTP server | **Changed:** no package surface. Still open: "does the HTTP route recipe use an exhaustive failure map (a), add a default renderer (b), or show hand-written `run` + `toResponse` per handler (c)?" (Q-C21-01, Q-C22-04, Q-C21-03) |
| D-55 HTTP client | **Decided by DL-05 as to form:** a recipe (option a); option b (`adapter-fetch` package) and option c (lifter in core) are excluded; the "promote to a package" rule of option a is void. Still open as recipe content: Q-B-coreother02-14 "abort an unread body when the op finishes unless the op returns the stream?"; Q-C39-05 generic generated-client wrapper |
| D-56 RPC | **Changed:** option c (JSON-RPC package) excluded; Q-C27-02 JSON-RPC → recipe page (decided by DL-05). Still open: "does the oRPC client recipe derive failures from the contract's error map (a) or use `fromPromise` per call (b)?" (Q-C21-02; note of the propagation pass, 29 Nov: `fromPromise` is removed by DL-29, so option b now reads "an inline airlock per call"); streaming procedures (Q-C27-01, D-06) |
| D-57 SQL | **Changed (DL-16, DL-05):** package surface gone; Q-C29-01 closed (recipe). Still open as recipe content: tag set (Q-C29-02), community dialects (Q-C36-01), databases without interactive transactions (Q-C36-02: "not exported" becomes "not in that recipe"), embedded migrations (Q-C36-03), `MigrationFailed` (Q-B-coreother03-01); plus Q-P3-19 |
| D-58 AI surface | **Changed:** no package; Q-API-ai-01 closed. Still open as recipe content: eight tags and classifier (Q-C07-03), failures and defects in tools (Q-C07-04), GenAI telemetry (Q-C07-05), conversation state (Q-C07-06), provider tools (Q-C04-02) |
| D-59 release gates | **Changed premise:** no package-level gates for adapters; a docs-CI recipe gate is proposed (CC-16). Still open |
| D-60 docs pipeline | **Changed premise:** example testing now includes recipe tests against pinned versions. Still open |
| D-61 core runtime rules | **Changed premise:** Q-B-coreother02-12 `formatUnknown` "export only if adapters need it" → "if recipes need it" (recipes cannot import internals). Still open |
| D-62 behaviour-spec triage | **Changed premise:** the Q-B questions assumed against adapter targets (17 mentions) are re-homed to the recipes; answers unchanged |
| D-64 Q-API answers | 74 adapter Q-API ids: §6.3 |

### 6.3 Q-API questions of the adapter specs (74)

State words: **moot** = closed by DL-05; **resolved** = already closed before DL-05; **recipe** = re-homed as recipe content, the question stands (recommended answer unchanged, not decided).

| Q-API | New state | Question as it stands now |
|---|---|---|
| adapter-http-01 | recipe | Stream resource lifetime in the HTTP route recipes: move an `AsyncDisposableStack` into the stream? |
| adapter-http-02 | **moot** (export part) | Was: export the 499 status constant. The value stays Q-B-http01-03 (recipe constant) |
| adapter-http-03 | recipe | Which body formats does the route recipe decode (JSON only)? |
| adapter-http-04 | recipe | Unexpected content type: `ParseError` at `['body']`? |
| adapter-http-05 | recipe | Per-request deps function gets `(signal, context)` (G8 V-10 proposes `(context, signal)`)? |
| adapter-http-06 | recipe | Hono path-parameter typing: accept and document? |
| adapter-http-08 | **moot** | Was: which HTTP adapters are core-owned vs labs |
| adapter-fastify-01 | recipe | `make(request, reply, input)` order? |
| adapter-orpc-01 to -06 | recipe | Contract validation stays `BAD_REQUEST`; streaming end by `err(f)`; client stream items `Result`; path-traversal guard as interceptor; duplicate routes as app test; `RpcUnavailable.message` content |
| adapter-node-01 | recipe | Option names of the process-main recipe (`exitCode`, `report`, `onExit`, `exitTimeoutMs`, `signals`)? (`onExit` clash: Q-P3-11) |
| adapter-node-02 | **moot** | Was: export budget of a runtime adapter |
| adapter-node-03 to -06, -08 | recipe | Configurable signals; second signal; dispose deps and code on disposal error; no `process.exit`; abort reason after a signal (the "+1 export" alternative of -08 becomes "a recipe class") |
| adapter-node-07 | **moot** | Was: helper process in a labs package (excluded); the recipe shows plain `spawn`/`execFile` |
| adapter-workers-01 to -04, -06, -07 | recipe | Surface shape; queue outcome policy; signal for `scheduled`/`queue`; default queue concurrency; deps per `env`; per-invocation deps view for routes |
| adapter-workers-05 | **moot** | Was: a `TracerProvider` in the package; we ship none (DL-05; D-44 recipe content) |
| adapter-lambda-01 to -05 | recipe | Surface shape; deadline margin (default 1 000 ms proposed); failure without `orElse`/`onFailure`; background work; response streaming (a separate recipe or not in 1.0) |
| ai-01 | **moot** | Was: export budget of `adapter-ai` |
| ai-02 to -08, -13 to -15 | recipe | Provider SDK errors by status; `AiContentFiltered` source; "first part" of a stream; SDK `timeout` option removed; `needsApproval`; rendered tool failure shape; `opTool` outside `generate`; tool-call info as second argument; `stream` return shape; `embed` return shape |
| ai-09 | recipe (export part moot) | Provider tools with a local handler: spread form (an `opExecute` helper would be recipe code too) |
| ai-10 | **moot** | Was: name of a labs MCP package |
| ai-11, ai-16 to -19 | recipe | `toMcpFailure` catch-all asymmetry; non-object input schema check; `elicit` on the legacy path; cancel writes no error frame; shutdown grace 10 000 ms |
| ai-12 | resolved | (consistency pass, 29 Nov) |
| sql-01 | **moot** | Was: where the seven classes live across two packages; now in the user's recipe module |
| sql-02 to -13, -15 | recipe | Unwrap `DrizzleQueryError`; SQLite 1555 → `UniqueViolation`; known driver families and message patterns; `code` field and wire form; abort around COMMIT; fixed `db` key; Drizzle admission type; nested transaction in a foreign Kysely transaction; `query` classifies every rejection (now: the airlock's `classify`); `isTransient` parameter type (now: the `transient` list); builder type inference; body as op only; `ConnectionFailed` at COMMIT |
| sql-14 | resolved | (consistency pass, 29 Nov) |
| sql-16 | **moot** | Was: export budget of the SQL adapters |
| kysely-01, -02; drizzle-01 to -03 | recipe | Minimum versions (now: the pinned versions of the recipe tests); controlled-transaction methods; MySQL `readOnly`; Drizzle 1.0 names |

Totals: moot 9 (adapter-http-02, adapter-http-08, adapter-node-02, adapter-node-07, adapter-workers-05, ai-01, ai-10, sql-01, sql-16); resolved 2 (ai-12, sql-14); recipe 63 (ai-09 counted here; only its export alternative is moot). The adapter-http ids are 01 to 06 and 08 (there is no 07).

### 6.4 Phase 3 questions

| ID | New state |
|---|---|
| Q-P3-02 | **Closed by DL-05:** no adapter package stays |
| Q-P3-03 | **Closed by DL-05:** `transaction(body)` lives in the SQL recipe |
| Q-P3-10 | **Closed by DL-05:** ready classifiers are recipes only |
| Q-P3-11 | Open, premise changed: the `onExit` callback belongs to the process-main recipe |
| Q-MIG-02, Q-MIG-06 | **Closed by DL-05** (§4) |
| Q-P3-14 to Q-P3-21 | New (G2, G3, R1, this plan): inbound `airlock` form; type helper for failure maps; React; `require-abandon-after` detection; ledger disposition `adapter`; SQL transient level; "adapter" on the banned list; recipe pins and stamps |

New question raised by this plan:

| ID | Question |
|---|---|
| Q-P3-18 | The conversion ledgers use the disposition `adapter` (661 ids, 689 lines), and the project's conversion rules list it as one of the ten dispositions. The word is retired (DL-05). Rename the disposition (for example to `recipe`, or split into `airlock-inbound` / `airlock-outbound`), and regenerate the bundles, or keep the ledger value as a historical label? |

## Appendix A. Behaviour statements per recipe family (`beTarget` in a removed package)

Source: `phase3/scripts-recipes/families.json` (field `B`). Each id is counted once, in the first matching family (HTTP before RPC, so the 7 statements shared by `opRoute` and `opHandler` are under HTTP).

<details><summary>HTTP: hono, fastify (30)</summary>

`B-HttpEffect-http01-01`, `B-HttpEffect-http01-02`, `B-HttpEffect-http01-03`, `B-HttpEffect-http01-04`, `B-HttpEffect-http01-05`, `B-HttpEffect-http01-06`, `B-HttpEffect-http01-07`, `B-HttpEffect-http01-08`, `B-FindMyWay-http01-01`, `B-HttpRouter-http01-02`, `B-HttpServerError-http02-01`, `B-HttpServerError-http02-02`, `B-HttpServerRespondable-http02-01`, `B-HttpServerResponse-http02-01`, `B-HttpTraceContext-http02-01`, `B-HttpApiBuilder-http02-01`, `B-HttpApiBuilder-http02-03`, `B-HttpApiBuilder-http02-04`, `B-HttpApiBuilder-http02-05`, `B-HttpApiBuilder-http02-12`, `B-HttpApiBuilder-http02-13`, `B-HttpApiBuilder-http02-17`, `B-HttpApiBuilder-http02-18`, `B-HttpApiBuilder-http02-20`, `B-HttpApiBuilder-http02-21`, `B-opRoute-http03-01`, `B-opRoute-http03-02`, `B-opRoute-http03-03`, `B-opRoute-http03-04`, `B-opRoute-http03-05`

</details>

<details><summary>RPC: orpc (29)</summary>

`B-HttpApiBuilder-http02-07`, `B-HttpApiBuilder-http02-08`, `B-HttpApiClient-http02-01`, `B-HttpApiClient-http02-02`, `B-HttpApiClient-http02-04`, `B-HttpApiClient-http02-05`, `B-HttpApiClient-http02-07`, `B-HttpApiClient-http02-09`, `B-HttpApiClient-http02-11`, `B-HttpApiClient-http02-12`, `B-clientOps-http03-01`, `B-problemRecipe-http03-06`, `B-opHandler-http03-01`, `B-opHandler-http03-02`, `B-opHandler-http03-03`, `B-opHandler-http03-04`, `B-opHandler-http03-05`, `B-opHandler-http03-06`, `B-opHandler-http03-07`, `B-opHandler-http03-08`, `B-opHandler-http03-09`, `B-opHandler-http03-10`, `B-clientOps-http03-02`, `B-clientOps-http03-03`, `B-clientOps-http03-04`, `B-clientOps-http03-05`, `B-clientOps-http03-06`, `B-clientOps-http03-07`, `B-clientOps-http03-08`

</details>

<details><summary>Process main (6)</summary>

`B-ManagedRuntime-coreconc02-03`, `B-FileSystem-coreother02-01`, `B-FileSystem-misc01-02`, `B-FileSystem-misc01-03`, `B-OtlpExporter-misc01-01`, `B-OtlpExporter-misc01-03`

</details>

<details><summary>Lambda (1)</summary>

`B-OtlpExporter-misc01-02`

</details>

<details><summary>SQL (23)</summary>

`B-transaction-misc02-01`, `B-transaction-misc02-02`, `B-transaction-misc02-03`, `B-transaction-misc02-04`, `B-transaction-misc02-05`, `B-transaction-misc02-06`, `B-transaction-misc02-07`, `B-transaction-misc02-08`, `B-transaction-misc02-09`, `B-transaction-misc02-10`, `B-transaction-misc02-11`, `B-transaction-misc02-12`, `B-transaction-misc02-13`, `B-transaction-misc02-14`, `B-invalidateAfterCommit-misc02-01`, `B-toDbFailure-misc02-01`, `B-toDbFailure-misc02-02`, `B-toDbFailure-misc02-03`, `B-toDbFailure-misc02-04`, `B-toDbFailure-misc02-05`, `B-toDbFailure-misc02-06`, `B-toDbFailure-misc02-07`, `B-toDbFailure-misc02-08`

</details>

<details><summary>AI (69)</summary>

`B-AiError-ai01-01`, `B-AiError-ai01-02`, `B-AiError-ai01-03`, `B-AiError-ai01-04`, `B-AiError-ai01-05`, `B-AiError-ai01-06`, `B-AiError-ai01-07`, `B-AiError-ai01-08`, `B-AiError-ai01-09`, `B-AiError-ai01-10`, `B-AiError-ai01-11`, `B-AiError-ai01-12`, `B-AiError-ai01-13`, `B-AiError-ai01-14`, `B-LanguageModel-ai01-01`, `B-LanguageModel-ai01-02`, `B-LanguageModel-ai01-03`, `B-LanguageModel-ai01-04`, `B-LanguageModel-ai01-05`, `B-LanguageModel-ai01-06`, `B-LanguageModel-ai01-07`, `B-LanguageModel-ai01-08`, `B-LanguageModel-ai01-09`, `B-LanguageModel-ai01-10`, `B-LanguageModel-ai01-11`, `B-LanguageModel-ai01-12`, `B-LanguageModel-ai01-13`, `B-LanguageModel-ai01-14`, `B-LanguageModel-ai01-15`, `B-LanguageModel-ai01-16`, `B-LanguageModel-ai01-17`, `B-LanguageModel-ai01-18`, `B-LanguageModel-ai01-19`, `B-LanguageModel-ai01-20`, `B-LanguageModel-ai01-21`, `B-LanguageModel-ai01-22`, `B-LanguageModel-ai01-23`, `B-Tool-ai01-01`, `B-Tool-ai01-02`, `B-Tool-ai01-03`, `B-Tool-ai01-04`, `B-Tool-ai01-05`, `B-Tool-ai01-06`, `B-EmbeddingModel-ai01-01`, `B-EmbeddingModel-ai01-02`, `B-EmbeddingModel-ai01-03`, `B-EmbeddingModel-ai01-04`, `B-EmbeddingModel-ai01-05`, `B-EmbeddingModel-ai01-06`, `B-Tool-ai04-01`, `B-Tool-ai04-02`, `B-Tool-ai04-03`, `B-Tool-ai04-04`, `B-Tool-ai04-05`, `B-Tool-ai04-06`, `B-Tool-ai04-07`, `B-Tool-ai04-08`, `B-Tool-ai04-09`, `B-Tool-ai04-10`, `B-Tool-ai04-11`, `B-Tool-ai04-12`, `B-Tool-ai04-13`, `B-Tool-ai04-14`, `B-Tool-ai04-15`, `B-Tool-ai04-16`, `B-Tool-ai04-17`, `B-Tool-ai04-18`, `B-Prompt-ai04-01`, `B-OpenAiStructuredOutput-ai04-01`

</details>

<details><summary>MCP (102)</summary>

`B-McpClientError-ai01-01`, `B-McpClientError-ai01-02`, `B-McpClientError-ai01-03`, `B-McpClientError-ai01-04`, `B-McpClientError-ai01-05`, `B-McpClientError-ai01-06`, `B-McpClientError-ai01-07`, `B-McpClientError-ai01-08`, `B-McpClientError-ai01-09`, `B-McpServer-ai01-01`, `B-McpClient-ai01-01`, `B-McpClient-ai01-02`, `B-McpClient-ai01-03`, `B-McpClient-ai01-04`, `B-McpClient-ai01-05`, `B-McpServer-ai02-01`, `B-McpServer-ai02-02`, `B-McpServer-ai02-03`, `B-McpServer-ai02-04`, `B-McpServer-ai02-05`, `B-McpServer-ai02-06`, `B-McpServer-ai02-07`, `B-McpServer-ai02-08`, `B-McpServer-ai02-09`, `B-McpServer-ai02-10`, `B-McpServer-ai02-11`, `B-McpServer-ai02-12`, `B-McpServer-ai02-13`, `B-McpServer-ai02-14`, `B-McpServer-ai02-15`, `B-McpServer-ai02-16`, `B-McpServer-ai02-17`, `B-McpServer-ai02-18`, `B-McpServer-ai02-19`, `B-McpServer-ai02-20`, `B-McpServer-ai02-21`, `B-McpServer-ai02-22`, `B-McpServer-ai02-23`, `B-McpServer-ai02-24`, `B-McpClientError-ai02-01`, `B-McpClientError-ai02-02`, `B-McpClientError-ai02-03`, `B-McpClientError-ai02-04`, `B-McpClientError-ai02-05`, `B-McpClientError-ai02-06`, `B-McpClientError-ai02-07`, `B-McpConformance-ai03-01`, `B-McpConformance-ai03-02`, `B-McpServer-ai03-01`, `B-McpServer-ai03-02`, `B-McpServer-ai03-03`, `B-McpServer-ai03-04`, `B-McpServer-ai03-05`, `B-McpServer-ai03-06`, `B-McpServer-ai03-07`, `B-McpServer-ai03-08`, `B-McpServer-ai03-09`, `B-McpServer-ai03-10`, `B-McpServer-ai03-11`, `B-McpServer-ai03-12`, `B-McpServer-ai03-13`, `B-McpServer-ai03-14`, `B-McpServer-ai03-15`, `B-McpServer-ai03-16`, `B-McpServer-ai03-17`, `B-McpServer-ai03-18`, `B-McpServer-ai03-19`, `B-McpServer-ai03-20`, `B-McpServer-ai03-21`, `B-McpServer-ai03-22`, `B-McpServer-ai03-23`, `B-McpServer-ai03-24`, `B-McpServer-ai03-25`, `B-McpServer-ai03-26`, `B-McpTest-ai03-01`, `B-McpTest-ai03-02`, `B-McpServer-ai03-27`, `B-McpProtocol-ai03-01`, `B-McpServer-ai03-28`, `B-McpServer-ai03-29`, `B-McpServer-ai03-30`, `B-McpServer-ai03-31`, `B-McpServer-ai03-32`, `B-McpConformance-ai03-03`, `B-McpConformance-ai03-04`, `B-McpServer-ai03-33`, `B-McpServer-ai03-34`, `B-McpServer-ai03-35`, `B-McpServer-ai03-36`, `B-McpServer-ai03-37`, `B-McpServer-ai03-38`, `B-McpServer-ai03-39`, `B-McpProtocol-ai03-02`, `B-McpProtocol-ai03-03`, `B-McpProtocol-ai03-04`, `B-McpTest-ai03-03`, `B-McpServer-ai04-01`, `B-McpServer-ai04-02`, `B-McpServer-ai04-03`, `B-McpServer-ai04-04`, `B-McpServer-ai04-05`, `B-McpServer-ai04-06`

</details>

## Best practices and caveats (to discuss)

- BP-01 Keep the behaviour, change the home. Source type: own design rule (DL-05 consequence: "their content becomes recipes"). Caveat: moving 155 rules and 260 statements from package specs to recipe tests is a re-labelling, not a re-design; the temptation is to drop rules because "it is only a recipe". QG-10 Correctness applies to the recipe code we publish as much as to core.
- BP-02 One recipe per task. Source type: own design rule (QG-11.2 one way per task, DL-21). Caveat: Kysely and Drizzle, Hono and Fastify each get their own recipe, but the agent guide must route "a Postgres call" to exactly one starting point, or agents will mix two.
- BP-03 Counts are text matches. Source type: tool verification (`phase3/scripts-recipes/*.mjs`). Caveat: a statement whose `beTarget` describes adapter behaviour without naming the package or an export is missed (Workers shows 0 for that reason; the spec cites 3 statements that are core). The per-spec citation count (362) is the upper bound.
- BP-04 Recipes in user code are harder to lint. Source type: own analysis (Q-P3-15, Q-P3-17). Caveat: package imports made `opRoute`, `lambdaHandler` and `runMain` easy to find; user-owned copies may be renamed. A small type helper or a marker is the usual answer; whichever is chosen must itself be in the agent guide (DL-12).
- BP-05 The ready classifiers are the most valuable recipes. Source type: own analysis (R3: the router's database errors; DL-16). Caveat: they also age fastest (driver codes change between majors, R1 RISK-10); they should be the first recipes to get pinned-version tests and a version stamp (Q-P3-21).
