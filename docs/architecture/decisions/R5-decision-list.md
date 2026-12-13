> Synced from Google Drive (master) on 2026-12-12; do not edit here — edit on Drive.

# R5. Decision list: better-effect (reconciliation step R-C)

R5 Decision list, split into one Google Doc per decision so each fits the voice reader (DL-64). Nothing is decided except rows marked DECIDED.

| Measure | Count |
|---|---|
| Decisions | 64 (32 user-owned, 32 design) |
| Registry questions covered | 134 numbered + 66 un-numbered |
| Behaviour-spec questions covered (Q-B) | 235, from 24 finished batches of 24 |
| Open ledger rows assigned | 349 (323 API export rows, 8 page rows, 18 module-level rows) |
| Open behaviour statements assigned | 677 |
| API-spec questions covered (Q-API) | 194 (6 user-owned), from phase2/api/*.md |
| Design-doc fixes listed (section 4) | 48 |

Behaviour-spec status when this file was built: `DONE B-core-conc-01`, `DONE B-core-other-01`, `DONE B-schema-01`, `DONE B-core-conc-02`, `DONE B-core-other-02`, `DONE B-core-conc-03`, `DONE B-core-conc-04`, `DONE B-core-other-03`, `DONE B-core-conc-05`, `DONE B-schema-02`, `DONE B-schema-03`, `DONE B-core-other-04`, `DONE B-schema-04`, `DONE B-schema-05`, `DONE B-schema-06`, `DONE B-ai-01`, `DONE B-ai-02`, `DONE B-ai-03`, `DONE B-ai-04`, `DONE B-http-01`, `DONE B-http-02`, `DONE B-http-03`, `DONE B-misc-01`, `DONE B-misc-02`, `FINAL PASS DONE`, `PROPAGATION PASSES`, `KINDS B-core-conc-01`, `KINDS B-core-other-01`, `KINDS B-schema-01`, `KINDS B-core-conc-02`, `KINDS B-core-other-02`, `KINDS B-core-conc-03`, `KINDS B-core-conc-04`, `KINDS B-core-other-03`, `KINDS B-core-conc-05`, `KINDS B-schema-02`, `KINDS B-schema-03`, `KINDS B-core-other-04`, `KINDS B-schema-04`, `KINDS B-schema-05`, `KINDS B-schema-06`, `KINDS B-ai-01`, `KINDS B-ai-02`, `KINDS B-ai-03`, `KINDS B-ai-04`, `KINDS B-http-01`, `KINDS B-http-02`, `KINDS B-http-03`, `KINDS B-misc-01`, `KINDS B-misc-02`, `KINDS TOTAL`, `PROPAGATION PASS DONE`, `PASS 4 DONE`. More batches are still running; re-run the builder to pick up their questions (the 157 that arrived after the hand-written part are in D-64).

## How to use

Each decision has an ID (D-nn), options with consequences, and one recommended option with its reasoning. Say "confirm", pick another option, or change the wording; each answer is then written to D1 Decision log as a DL-xx row that cites the D-id and its Q-ids, and the flagged places in the API specs are updated. Section 3 gives the order that unblocks the most work first; section 4 lists the text changes the design docs need once the answers are in.

## Decisions

U = user-owned. Recommended options are not decided.

| ID | U | Title | Status | Recommended / decided | Drive id |
|---|---|---|---|---|---|
| D-01 | U | settle: call shape and outcome shape | DECIDED DL-113 | settle is a combinator (op in, op out): await use(settle(sub)); outcome { kind: ok / failure / defect / … | `1cMiy1WOFy2gKKB7T3YbRAtUgURQ0gccyDADF4lUz3ug` |
| D-02 | U | Observing a sub-op's typed failure without short-circuiting | DECIDED DL-91 | keep settle and the ok() / err() builders, drop asResult; one 4-kind result everywhere. | `1tIqy0xYEoozHwt9KSB4sPQ9mMPvAiqBSwOe2OUbpm0Q` |
| D-03 | U | What a bare timeout fails with, and when it returns | DECIDED DL-114 | a bare timeout(op, ms) adds a typed TimeoutError { ms } (name 'TimeoutError', as the platform's … | `1vYWbXuVONi4PqflrFTbeDmONRxb-p43iaGX6sJVfNd4` |
| D-04 | U | race, first success, and what all reports when several … | DECIDED DL-59, DL-46 | keep race (first to settle, like Promise.race) and add any (first success, like Promise.any); all is … | `1ioVGm3PNN8okbuRrRe9skyFBVX98RyviMRJ1g71PkII` |
| D-05 | U | Detached work that outlives its caller | DECIDED DL-102 | detached work via waitUntil(op) on the op context (op only; a promise is a compile error); owned by the … | `1beQL5KzFoqDePGV-nDtXFWIq6SdVLV8mbB4e8hafx60` |
| D-06 | U | Typed failures in streams and channels | DECIDED DL-103 | streams carry no typed error; the reading op declares the error and calls fail; producers send ok / err … | `1VYdRf-Rn9_r8dX02A2dnXzyS8yHY-IDigJYXlNkExjk` |
| D-07 | U | @better-effect/schema: is there an encode direction? | DECIDED DL-104 | yes, curried encode(schema)(value) next to decode; zod/mini is the default validator (full zod only … | `1kAy7WzcCZ7m6BMhHSnm6ii4isAk08QntLB6EzrkgbhU` |
| D-08 | U | Can a wire factory fail with typed errors? | DECIDED DL-32, DL-61 | wire factories fail with typed errors; lazy and keyed too; a failed lazy build is not cached … | `1CG8shRJyFYStCRuG5Gyz21qMZihd02foFS7jmP_J09k` |
| D-09 | U | Ambient random() on the op context | DECIDED DL-105 | ambient random() on the op context, overridable per run and seedable in @better-effect/test; jitter uses … | `1k4RWIUF-sEsekBgTpIuvoEAipgPjszxatFBF10eoVG4` |
| D-10 | U | decode call shape (applied in R-B, to confirm) | DECIDED DL-106 | curried decode(schema)(input), same shape as encode(schema)(value); matches Effect (migration is a … | `1brpXdjSv7FVylw3vDnI44MVZrcadxJPIsKEde_zI4ZQ` |
| D-11 | U | Time source: timeout under fakeClock, and a monotonic … | DECIDED DL-107 | timeout uses the op clock; real timers / native AbortSignal.timeout in production; follows fakeClock … | `1VQFqYwbo5wZuI9j_v3UO5YwRTquFd0NJFTkKwXe2IMQ` |
| D-12 | U | Retry attempt numbering, and whether the body can see the … | DECIDED DL-108 | times = extra tries; attempt counts from 1 and is visible on the op context and in spans. | `1msphlUcWBv_8CqIYcx4QFYvGy6_-XJCMGUk-pcf0JuI` |
| D-13 | U | Runtime floor (C-02) | DECIDED DL-36, DL-37 | Node >= 24 is the runtime floor (native using); the ES2022 build downlevels using for other targets (DL-37). | `1bJN3_KluvXX4vytduzt-ut6gZur4h6E36ZnwHgq48Ms` |
| D-14 | U | Packages vs recipes: one rule for every product area | DECIDED DL-05 | no packages that depend on a library; every area is a user-owned airlock recipe (outbound and inbound) in … | `1Q41GkBkFxb6omSDS9xJGqfnEUwC6W5Ana6_zLLm3Chk` |
| D-15 | U | PubSub: topic vs channel, replay, and unbounded buffers | DECIDED DL-109 | topic (broadcast, optional replay: n) and channel (work queue); always bounded with a named default … | `1aOoB7Q0H9cCtMhxBnW-JGitAZ9M2HPr4cjcaMLXrjY0` |
| D-16 | U | Lease field name | DECIDED DL-110 | no .value: a lease hands back the resource itself, DisposableStack.adopt-style … | `1NRGUBXo4g5buxsqBrtQGhuQarRckk6JA2pt8ZfWzsiU` |
| D-17 | U | Product name and npm scope | PARTLY DECIDED | the npm scope is @better-effect/* (option b, written everywhere). Still open: the product name (Q-P04-01). | `1oD-V8FxdVhBiLfnDNRIj135Ns4FReKrA6rt7-AAeHvs` |
| D-18 | U | Licence (C-08) | DECIDED DL-38 | MIT licence, recorded as an explicit exception to Zephyr ST-24. | `1vEu8nRj7DeCLcyMdPP9_kRW_6Tp9PZg-FurGq9V9Kjw` |
| D-19 | U | Site platform: generator, hosting, operator, docs versioning | open | a: Astro + Starlight, hosted on Zephyr Cloud, one "latest" docs set until 1.0 and then one per major; … | `1UfCtpD_2EVYL2Au5Y1Aw5i2TVwhex5Kl4FFsIII8sSc` |
| D-20 | U | Site channels: blog, changelog name, playground, podcast, … | open | a: Lean launch: no blog, no podcast; one generated page "Changelog" (alias "Releases and notes"); the … | `1HLPFuIPnghZLj2Eaxx89b6QEm5cQ5OalKHCNQ24IG3Q` |
| D-21 | U | Duration inputs: milliseconds only? | DECIDED DL-111 | durations are millisecond numbers only; lint flags suspiciously small literals; migration converts Effect … | `16904uzT6vM0ArbGchhtBBkaUtMjeSj3wz193QCnFT7s` |
| D-22 | U | Resilience scope of @better-effect/schedule: cron, circuit … | DECIDED DL-73, DL-81, DL-82, DL-86, DL-89, DL-101, DL-88 | circuit breaker = our own small clean-room breaker in @better-effect/schedule (closed / open / half-open, … | `1obfYdJ2Ln_rin8BBOu3mU8RJKSyzN23n1Oz-Y5SCtn0` |
| D-23 | U | memo: handle inspection, persistent store, and a key-value … | DECIDED DL-112 | memo handle = size, has, invalidate, invalidateIf(fn), invalidateAll; no key listing; one store … | `1KxZ8UZy1z294ITRTlOUtazWFrVEGObp6HWfRlq08l94` |
| D-24 | U | Failures that cross a process boundary (schema-backed … | DECIDED DL-115, DL-123 | errors serialize as { name, ...fields }; no stack (dev-only opt-in, never in production) and no cause over … | `1L73Plo2ZgXvMGXcM-VKIITto0ekUM3za_r97oODvlCs` |
| D-25 | U | runMain: one entry point, exit codes, and who flushes … | DECIDED DL-44, DL-55 | one process-main recipe for Node, Bun and Deno (no package); its shutdown callback is onShutdown; it uses … | `1hBVIDTP_qWGmlGKgppmLriSg-j318UXxHPnMqyfPSqY` |
| D-26 | U | Package export style and subpath naming | DECIDED DL-30 | separate @better-effect/* packages plus the umbrella @better-effect/kit with subpath exports, no barrel … | `1nUA0Lx9JzUsOqUmRZL-DJ6tzdAlK3UqnyZ_yDih100g` |
| D-27 | U | UI state: render-state type, invalidation hub, recommended … | DECIDED DL-116 | no UI state library; TanStack Query's result and invalidateQueries; fallback React hook and Angular … | `13XE36tjFhGz0NNwoxkUyu4zDJhLdcR5d1KgJqTjityw` |
| D-28 | U | AI extras: workload identity and decision-style APIs | DECIDED DL-117 | workloadToken(…) on lazy() in the matching AI recipe packages; decision-style calls behind an … | `10zBTJ7ms4LDYOGYmwAK4SoWZowig4pz0aspSwCIBc7c` |
| D-29 | U | Tagged for non-errors, and a matchTag helper | DECIDED DL-118 | errors use name, data unions use kind; plain switch + satisfies never, no matchTag; mixed … | `1RlWigM97SjYph3cfPMggpZnRiwIizi7cy5eXC7VBxaI` |
| D-30 | U | Errors: always declared, or inferred for leaf ops? | DECIDED DL-119 | op errors always declared in 1.0; a quick-fix adds missing ones; inference revisited after the first user … | `17Ia59OuChn0a2x_3JMtC3kJzcKdMxDDo7UYkUSglVas` |
| D-31 | U | Zephyr follow-ups: ST-46 pull request, CI check, pilot | open | a: Request changes on the pull request citing ST-46, add the ST-46 CI check, and make the router the … | `1PN8HTtAmHvm0Re6z3E4IDK3DUwb5fF8aClrF2GYdkvk` |
| D-32 |  | ParseError: name, fields and decode runtime behaviour | DECIDED DL-132 | ParseError (a NamedError) with { issues, message }, issues follow Standard Schema with the path … | `1QbBN3HGu-JCs1NvER71l8UuWXFJAwjbearhry3UCYv0` |
| D-33 |  | JSON Schema export from @better-effect/schema | DECIDED DL-133 | a thin jsonSchema(schema, { target }) over the Standard JSON Schema interface, no own converter; … | `1HEZUjhyfsHYUOB9EBKwh5nSmaLV6qJR7_021baSJUxM` |
| D-34 |  | Model variants (one entity, several shapes) | DECIDED DL-134 | no variant or repository helper in new code (table-first with the query builder's schema generator, … | `1ZEpvAxHfrzNQ8p3Ro6Y0fV9br6kKhhmhHjNhEmSV4AY` |
| D-35 |  | Metadata on Tagged errors (telemetry and exit codes) | DECIDED DL-135 | errors carry no reporting metadata; policy at the edge: an exitCode map in process-main and a traced … | `10L1gVAUk1UxeqSgbrfJTumY4pY29fGngqtO6_XUD-5Q` |
| D-36 |  | Core call shape and small guarantees | DECIDED DL-136 | one-object call shape op({ deps, signal, now, sleep, random }), every field optional; no runtime brand, … | `1GbwOyRJRckT3LVAW9GigX_AaGjPdWM_gSdayZQ_mqZc` |
| D-37 |  | @better-effect/lint rule set | DECIDED DL-137 | no-floating-op also flags use(sub) without await; new quick-fix generates a missing NamedError class … | `1kJL036b_sxAf6wIPBCDZd8r6tHxk2nU24Z4LDpmgCqg` |
| D-38 |  | scope and spawn: handles, per-child abort, context | DECIDED DL-139 | spawn returns { done, abort(reason?) }, the scope has abort(reason?), per-child signal, no onChild; … | `14jQaehkt-StCfhWefdaJqvj7YqauFfM3Kqci1PGH3CE` |
| D-39 |  | resource: shape, release arguments, release under abort | PARTLY DECIDED DL-140 | resource(open, close) gives back the value itself and is released when the calling op ends; leaks are … | `1NAYsqc1nBGK6o6HuEV9ukBT1c8GtzfjyeN5HwbKetBU` |
| D-40 |  | wire, lazy and keyed mechanics | open | a: Factories run eagerly in dependency order, discovered at run time by which keys each factory … | `1C6Kr2FVA7-RGFF4REKD2g4mcV6IBZVxf_yJs8Vi8Qhg` |
| D-41 |  | Logger: ambient or declared? | open | a: No ambient logger. A logger is a declared dep (deps.log) or OpenTelemetry Logs; examples use a … | `1jy9_RKSHf3oUbxa5iREiNcp_aljv3pcwr-sr2j8njXs` |
| D-42 |  | traced: options, active span, instrumentation scope, … | open | a: traced(name, op, options?) with { kind, attributes, links, root, parent, tracer, expected }. … | `1haXIuOLaiM8imRPJ0Ng8g1SN41-HXjH8JSdtIUXZvNE` |
| D-43 |  | Metrics for ops | open | a: Spans only in 1.0. Duration and failure metrics are derived from spans in the collector; timed … | `13k5vYCZZodEQyIfKGqUq9-t8Cr6v7FlvVO5BrHKkQvw` |
| D-44 |  | OpenTelemetry setup on fetch-only runtimes | open | a: Prefer the runtime's native tracing where it exists (for example Workers observability); otherwise … | `1ECPfPiVm3rycvVyyC_aAT405tGES-e-teAq7t0_J28o` |
| D-45 |  | @better-effect/stream operator set and naming | open | a: Freeze the accepted set for 1.0; rename the stream operator to chunk(src, { size, maxWait }); … | `1MiBtbKRzSt_vfY0GLP3iEe4H4muPo5qj1bmdb2H3XQk` |
| D-46 |  | Resource pool | open | a: No pool. Use the client's pool or a generic pool library and lift acquire with fromPromise; … | `14JHKilVXc26F8O695grOBIwWgd-F78WeKDANzzIVjmo` |
| D-47 |  | Observable value (current value plus change stream) | open | a: No primitive. Docs show the composition (topic with replay: 1 and a variable) and point UI … | `1wt88DukLpf3QM-uc7y48A_eL3wpxpI6TLyUNzbq_qcg` |
| D-48 |  | Semaphore and channel details | open | a: A permit is a synchronous Disposable: using p = await sem.acquire(). No resize, no peek, … | `11vzrXxLQvbFyD35mrOS2QGns9kWY1WtZY1JqGJgT0MQ` |
| D-49 |  | memo and batch runtime contract | open | a: The loader is created where its deps are known (inside a wire factory) and has the plain … | `199ISm7Ad-25fVCmb1zBdOIVoLQ1wdIaXXPGAw_F2xwU` |
| D-50 |  | Secrets: redacted, guard, and marking a config field secret | open | a: redacted(value), reveal(secret), isRedacted(x) and a schema wrapper secret(schema) whose … | `1vq7cwPVv3iu3bVVIDAcQCecTZZAK_eMbZQw7P9cFUsI` |
| D-51 |  | @better-effect/config sources: env shape, absence, … | open | a: Confirm the assumed set: envSource is flat by default with opt-in separator, prefix and … | `18lYDPxvUwWB7bjsIrf5DwQYNG58-rmXOOZo6XDilTqE` |
| D-52 |  | @better-effect/schedule details: policy typing, repeat, … | open | a: Policy<E, A> is generic and inferred from the op. times counts retries everywhere (times: 0 … | `1kLwTv42bxCvqpA_LV-XOU38uiOCPAfXBWIoZ5iTkeqQ` |
| D-53 |  | @better-effect/test: fakeClock surface, assertions, shared … | open | a: fakeClock({ now? }) starts at epoch 0, with advance(ms), set(date) and pending; no stall … | `1AVtJ-wVaKd7FWNQyuABesOo2qfpPYsZfjBZ9dSJfksQ` |
| D-54 |  | HTTP server integrations: surface and error rendering | open | a: Confirm that surface. failures must be exhaustive, including ParseError when input is decoded; … | `11nuoGUxLzdw3ABaWngQDDnpQm1-e_ZVfhNbtEsFPBdw` |
| D-55 |  | HTTP client: fetch lifter and generated clients | open | a: A tested recipe on "HTTP client: use fetch" for 1.0, with a stated promotion rule: if the pilot … | `16WIBHPl58cC5BglymKDmdDmVB-gZrA8B-l4GLiTzfZE` |
| D-56 |  | RPC integration: client lifting, streaming, JSON-RPC | open | a: clientOps(client) ships as beta in @better-effect/adapter-orpc. A streaming procedure is an op … | `1Mc3dnUgfahDxzFO2fR11FCBkspMkKYU2VzW2Qqc5P98` |
| D-57 |  | SQL integrations: helpers, error classifier, edge cases | open | a: Each SQL integration ships transaction, query and a small classifier toDbFailure(cause) … | `1C3W2ZW1Vzz-NFqfumdvKgzQ_-Qz4xIcu-wO47yQbq9U` |
| D-58 |  | @better-effect/adapter-ai surface details | open | a: Confirm the eight failure tags and a replaceable classifier; finish reasons stay values. In a … | `1ZSC8lH5lOW1D1DE4iWlvd7oQ8MAdo050fPjpTHqHQtg` |
| D-59 |  | Release engineering gates | open | a: API gate: a committed API report per package, failing CI when it changes without a changeset. Size … | `1xbOLo9Q2CGhXNXgniV4WtIsqO6pRmobenq23M3BoTNc` |
| D-60 |  | Docs pipeline: sources of truth and example testing | open | a: The ledger is the published source of the "Migration index" and of the codemod tables. The API … | `1CRXbUAXyXZ7XALlYLU0YlQNhmM_ysD7uL70azGtgRYY` |
| D-61 |  | Core runtime rules surfaced by the behaviour spec | DECIDED DL-66, DL-76 | closed as a whole; the seven sub-rules follow JavaScript: all takes any iterable; combinators check abort … | `1X-fBYy-u_YsGSls24_KM_eab-oPZS7KAKvrVmtOPhLY` |
| D-62 |  | Behaviour-spec questions that arrived after R5 was written … | open | b: Review each one against D-01 to D-61 before confirming | p1 `163rSmO8-RKJZ-TPqOiPRAbO0wSGd6okDnnjs_aard84`<br>p2 `1TakGWA3wyqkv8ZiXpSEGDJQi7WGrzobgdTuNOc68dvM`<br>p3 `1mgQs_L_nY4WWJWHR-VJC7fXOxCIgLqDq4HmqzvN8V-w` |
| D-63 | U | API-spec questions for the user (Q-API, user-owned) | DECIDED DL-129, DL-131, DL-28 | all six rows closed (no Hono, Fastify or oRPC packages; MCP recipe package; airlocks/react.ts; DL-28 … | `1CwAJ52HKIPBuaE3ve-PjJpXFK5YraZFO0y7zRCK-2qA` |
| D-64 |  | API-spec questions (Q-API): recommended answers from the … | open | b: Walk them with the related R5 decision (listed per row) and confirm or change each there | p1 `16bvoopwkJLFHZRtPpgldC4xQUrcpJC5uL-gvcsPoTlM`<br>p2 `10VPzKW0Atb2v6yO8F48a8LbNhUpw43MAmDNTZ9ipc5w`<br>p3 `1FrQzhHJSV9pdchO9Z8RkSm2tz-Gs3-6JeafPejTU3oQ`<br>p4 `1YxlrQ2unIxYUCPmBUx6jSAbE5ymfHDPdTyj4hVXmkx8` |

## Other R5 docs

| Doc | Drive id |
|---|---|
| R5 Also open (minor) | `1NV6IbBNQBpaTJD2qjRcv8bwpE_smw8tRR3SMNwq9fLQ` |
| R5 Order of discussion | `1d9EW1m9Y6GIgc_i0DwZjgDhsM3UYyfaYaq1UAoRPQ04` |
| R5 Design-doc fixes list | `1fQtcnM8gOXSeA8lrGGKfMd1kFFnf3KFR6wEpOI9FKt0` |
| R5 D-62 rows | `1aObfgdZuu1uSihD2me9wZYkUV64n_RwhGl8w56YLiec` |
| R5 D-64 rows | `18a9P8Fm40CQhE0ekOLEv6cve_sIFkdW_SoIqaDKkcX8` |

## Decisions D-01 to D-64

### D-01 settle: call shape and outcome shape

**Status:** DECIDED (DL-113): Decided by the user, 1 Dec 2026 (DL-113): `settle` is a combinator (op in, op out): `await use(settle(sub))`; outcome `{ kind: ok | failure | defect | aborted }`; matches Effect's exit shape (migration rename).

- **User-owned:** yes (H1 §6.6 core semantics (new in R-B); R4 §4 item 1)
- **Context:** G2 §5.1 lists `settle` and G4 defines it as "run an op and get ok, failure, defect or aborted" (B-04, PT-22 Saga with compensation), but no doc says how deps reach it. The corpus has four spellings: 137 `await settle(op)`, 7 `await use(settle(op))`, 4 `settle(op)(deps, ctx)` and 1 three-argument form; R3 writes `settle(use(…))`, which cannot type-check. This is the most used undecided shape in the conversion (149 source rows).
- **Covers:** Q-C08-12, Q-U-P02-03. Open ledger rows: 0. Open behaviour statements: 0. Source rows that mention these questions: 150.
- **Depends on:** nothing
- **Blocks:** `@better-effect/core` API spec §3 Signatures (`settle`, `Outcome`); every B-core-conc statement that asserts an outcome; `@better-effect/test` assertion helpers (D-53); R3 section 3 mapping table; R-A item 4 rewrite

| Option | What it is | Consequences (API, docs, risk) |
|---|---|---|
| a (recommended) | Combinator. `settle(op)` returns `Op<Outcome<A, E>, never, R>`; in a body `const out = await use(settle(sub))`, at the edge `await runOrThrow(settle(op), deps)` | API: no new context member; `settle` behaves like `recover`, `retry`, `timeout` and `traced` (op in, op out), so it composes with them. Docs: 137 snippets get a mechanical `use(…)` wrapper. Risk: `runOrThrow` on a never-failing op reads oddly at the edge; needs one sentence in "Running ops". |
| b | Context function. `settle` is destructured from the body context next to `use`: `const out = await settle(sub)`; a separate top-level form is needed outside a body | API: the context grows by one member and a second edge function is still required, so one name has two shapes (CC-08 Naming). Docs: the 137 snippets stay. Risk: every later "observe without short-circuit" need asks for another context member. |
| c | Both spellings supported | API: two ways for one concept, against DL-04. Docs: no edits. Risk: LLM accuracy drops when two shapes are valid (QG-07). |

**DECIDED (user):** Decided by the user, 1 Dec 2026 (DL-113): `settle` is a combinator (op in, op out): `await use(settle(sub))`; outcome `{ kind: ok | failure | defect | aborted }`; matches Effect's exit shape (migration rename).

**Recommended: option a** (recommended, not decided). One rule covers every combinator: it takes an op and returns an op, and `use` is the only way a body runs a sub-op. That keeps the context at `use`, `fail`, `deps`, `signal`, `now`, `sleep` (QG-01, DL-04) and makes `settle` composable with `traced` and `retry` without special cases. The outcome is a plain union discriminated by `kind` (CONVENTIONS: data unions use `kind`; `_tag` stays reserved for failures). The price is one mechanical pass over 137 snippets, which R-A already knows how to do.

| Question | Asked | Recommended answer (not decided unless marked DECIDED) |
|---|---|---|
| Q-C08-12 | How do deps reach `settle`? | Combinator form: `await use(settle(sub))` in a body, `await runOrThrow(settle(op), deps)` at the edge. |
| Q-U-P02-03 | Exact outcome shape? | `{ kind: 'ok', value } \| { kind: 'failure', error } \| { kind: 'defect', defect: unknown } \| { kind: 'aborted', reason: unknown }`, exported as `Outcome<A, E>`. |

### D-02 Observing a sub-op's typed failure without short-circuiting

**Status:** DECIDED (DL-91): Decided by the user, 1 Dec 2026 (DL-91, Q-P3-39): keep `settle` and the `ok()` / `err()` builders, drop `asResult`; one 4-kind result everywhere.

- **User-owned:** yes (H1 §6.6 (Q-C08-02))
- **Context:** `use` short-circuits on failure and `settle` returns four kinds, including defect and aborted. Many upstream helpers only need ok or failure, with defects and aborts still propagating. R-B already moved `validate` and `partition` to `allSettled`; the remaining gap is the single sub-op case and a dedicated error tap (R4 §4 item 13). The candidate name `attempt` collides with the policy field `info.attempt` (G4 rule: one word is never both a noun and a verb).
- **Covers:** Q-C08-02, Q-U-P02-05. Open ledger rows: 2 (C08 ×1, C22 ×1). Open behaviour statements: 0. Source rows that mention these questions: 11.
- **Depends on:** D-01
- **Blocks:** `@better-effect/core` API spec §2 Public surface and §3; "Errors" docs page section "Seeing every outcome"; B-core-conc statements on error observation

| Option | What it is | Consequences (API, docs, risk) |
|---|---|---|
| a (recommended) | Combinator `asResult(op)` returning `Op<Result<A, E>, never, R>`; body: `const r = await use(asResult(sub))` | API: one core export, same pattern as D-01. Docs: the 2 open rows (10 source rows) become `core`. Risk: one more export against the 60 budget (QG-01). |
| b | Context function `attempt(sub)` returning `Promise<Result<A, E>>` | API: context grows; name clashes with `info.attempt` (D-12). Docs: shortest call site. Risk: inconsistent with D-01 option a. |
| c | Nothing new: use `settle` and rethrow defect and abort by hand | API: zero. Docs: every such row shows a four-line pattern. Risk: people forget to rethrow the defect branch, which hides bugs (DL-07). |

**DECIDED (user):** Decided by the user, 1 Dec 2026 (DL-91, Q-P3-39): keep `settle` and the `ok()` / `err()` builders, drop `asResult`; one 4-kind result everywhere.

**Recommended: option a** (recommended, not decided). The need is real (10 source rows plus every "collect errors" recipe) and option c makes the unsafe path the short one. A combinator keeps D-01's rule, and the name `asResult` avoids the noun/verb clash with `info.attempt`. `use` keeps one signature: it does not accept a bare `Result`, because the extra overload costs type depth (CC-09 Type design) and `if (!r.ok) return fail(r.error)` is one line. A dedicated error tap stays `mapError` with a side effect, as R-B aligned it.

| Question | Asked | Recommended answer (not decided unless marked DECIDED) |
|---|---|---|
| Q-C08-02 | How does a body see a sub-op's failure without short-circuit? | `await use(asResult(sub))` returns `Result<A, E>`; defects and aborts still propagate. |
| Q-U-P02-05 | Should `use` also accept a plain `Result`? | No. One signature for `use`; write `if (!r.ok) return fail(r.error)`. |

<details><summary>Ledger rows (2)</summary>

`C08:1112` effect/Effect#result; `C22:159` effect/http/HttpClient#tapError

</details>

### D-03 What a bare timeout fails with, and when it returns

**Status:** DECIDED (DL-114): Decided by the user, 1 Dec 2026 (DL-114): a bare `timeout(op, ms)` adds a typed `TimeoutError { ms }` (name 'TimeoutError', as the platform's `AbortSignal.timeout`); returns at the deadline after aborting the signal; migration maps Effect's `TimeoutError`.

- **User-owned:** yes (H1 §6.6 (Q-C08-01))
- **Context:** G1 shows only `timeout(op, ms, { orElse })`. Without `orElse` the result is undefined in G2. CC-06 Retries forbids retrying a timed-out non-idempotent call, which only works if a timeout is visible to `retry`. R1 RISK-02 already says `timeout` resolves even if the work continues.
- **Covers:** Q-C08-01, Q-U-P02-01, Q-U-P02-02. Open ledger rows: 4 (C08 ×4). Open behaviour statements: 3. Source rows that mention these questions: 13.
- **Depends on:** nothing
- **Blocks:** `@better-effect/core` API spec §3 (`timeout`, `Timeout`) and §5 Errors; `@better-effect/schedule` `retryOnError` examples; B-core-conc timeout statements; D-11

| Option | What it is | Consequences (API, docs, risk) |
|---|---|---|
| a (recommended) | Typed failure. `timeout(op, ms)` adds `Timeout` (a `Tagged('Timeout')<{ ms: number }>` exported from `@better-effect/core`) to `E` | API: one export; visible in signatures, `recover`-able, usable in `retryOnError`. Docs: 4 open rows become `core`. Risk: widens `E` of every op that uses a timeout (RISK-01). |
| b | Aborted outcome with the platform `TimeoutError` as reason | API: no export. Docs: timeouts are invisible in `E`; handling needs `settle`. Risk: CC-06 cannot be enforced by types; a timeout looks like a caller abort. |
| c | `orElse` mandatory | API: no bare form. Docs: every call site states its fallback. Risk: verbose; people write `orElse: () => { throw … }`, turning timeouts into defects. |

**DECIDED (user):** Decided by the user, 1 Dec 2026 (DL-114): a bare `timeout(op, ms)` adds a typed `TimeoutError { ms }` (name 'TimeoutError', as the platform's `AbortSignal.timeout`); returns at the deadline after aborting the signal; migration maps Effect's `TimeoutError`.

**Recommended: option a** (recommended, not decided). A timeout is an expected failure, so by CC-01 Errors it belongs in `E`. It lets `retry` and `recover` treat it by tag and lets BP-02 in G3 (idempotency marking) be checked by types later. On the deadline, `timeout` aborts the op's signal and returns at once with `Timeout`; it does not wait for a body that ignores the signal, because waiting would turn a deadline into a hope (RISK-02, G2 BP-02).

| Question | Asked | Recommended answer (not decided unless marked DECIDED) |
|---|---|---|
| Q-C08-01 | What does `timeout(op, ms)` produce without `orElse`? | A typed `Timeout { ms }` failure in `E`. |
| Q-U-P02-01 | Same question from the timing-out page. | Same answer: core `Timeout` tagged error. |
| Q-U-P02-02 | Return at the deadline or wait for the body to settle? | DECIDED. Re-decided by the user, 30 Nov 2026 (DL-76): return at the deadline after aborting the signal; a late result is discarded; a late rejection is swallowed; a late error that is not the abort becomes a span event plus a development-mode warning, never an unhandled rejection. (Was recommended: Return at the deadline after aborting the signal; a late result is discarded; a late rejection is swallowed by default (like `Promise.race`), and a late error that is not the abort itself is recorded as an event on the op's span plus a development-mode warning (DL-76; was: reported through the unhandled-rejection path).) |

<details><summary>Ledger rows (4)</summary>

`C08:419` effect/Cause#TimeoutErrorTypeId; `C08:420` effect/Cause#isTimeoutError; `C08:421` effect/Cause#TimeoutError; `C08:422` effect/Cause#TimeoutError

</details>

### D-04 race, first success, and what all reports when several children end …

**Status:** DECIDED (DL-59, DL-46): Decided by the user, 30 Nov 2026 (DL-59, DL-46): keep `race` (first to settle, like Promise.race) and add `any` (first success, like Promise.any); `all` is parallel by default; when several children end badly, one main outcome is chosen by precedence (defect > failure > abort) and the rest are kept in the `errors` list. Migration maps Effect race → any and writes `concurrency: 1`.

- **User-owned:** yes (H1 §6.6 (Q-C08-03); CONVENTIONS marks Q-P01-06 user-owned)
- **Context:** G1 lists one `race`. Upstream has two families: first success wins, or first to settle wins. CC-01 Errors says concurrent failures surface as `AggregateError` but does not say which wins when a typed failure and a defect happen together. DL-04 asks for TS vocabulary, and `Promise` already names all four shapes.
- **Covers:** Q-C08-03, Q-P01-06. Open ledger rows: 0. Open behaviour statements: 5. Source rows that mention these questions: 9.
- **Depends on:** nothing
- **Blocks:** `@better-effect/core` API spec §3 and §4 Semantics (`race`, `any`, `all`); B-core-conc race and parallel-error statements; "Concurrency and cancellation" page

| Option | What it is | Consequences (API, docs, risk) |
|---|---|---|
| a (recommended) | Mirror `Promise`: `race` = first to settle (success or failure); `any` = first success, failing only when all failed; losers are aborted in both | API: one extra core export (`any`); names are guessable (QG-07). Docs: 2 open rows close. Risk: `any` is a very short name to grep. |
| b | One function with a mode: `race(ops, { until: 'settled' \| 'success' })` | API: no new export. Docs: a mode flag to explain. Risk: return type depends on an option value (CC-09). |
| c | Only first-to-settle; first-success is a recipe over `allSettled` | API: smallest. Docs: recipe needed for hedged requests. Risk: the recipe cannot abort losers early without re-implementing `race`. |

**DECIDED (user):** Decided by the user, 30 Nov 2026 (DL-59, DL-46): keep `race` (first to settle, like Promise.race) and add `any` (first success, like Promise.any); `all` is parallel by default; when several children end badly, one main outcome is chosen by precedence (defect > failure > abort) and the rest are kept in the `errors` list. Migration maps Effect race → any and writes `concurrency: 1`.

**Recommended: option a** (recommended, not decided). `all`, `allSettled`, `race` and `any` then match `Promise.all`, `Promise.allSettled`, `Promise.race` and `Promise.any` one to one, which is the cheapest thing to learn (QG-01) and the hardest to hallucinate (QG-07). For `all`: a defect always wins over a typed failure because defects must never be hidden (DL-07); if two or more children throw, `all` rejects with an `AggregateError` of the defects; a typed failure that lost to a defect is recorded on the span, not attached to the error.

| Question | Asked | Recommended answer (not decided unless marked DECIDED) |
|---|---|---|
| Q-C08-03 | Which semantics does `race` have? | First to settle wins, losers aborted; first-success is a separate `any`. |
| Q-P01-06 | Typed failure and defect at the same time inside `all`: which wins? | The defect (thrown; several defects become one `AggregateError`). With no defect, the first typed failure is returned and the rest are dropped after abort. |

### D-05 Detached work that outlives its caller

**Status:** DECIDED (DL-102): Decided by the user, 1 Dec 2026 (DL-102): detached work via `waitUntil(op)` on the op context (op only; a promise is a compile error); owned by the app's long-lived scope from `wire`; errors in spans; shutdown deadline; Workers / Lambda recipes hand it to the platform `waitUntil`; migration `forkDetach` → `waitUntil`; replaces `deps.background.spawn`.

- **User-owned:** yes (H1 §6.6 (Q-C08-04))
- **Context:** Structured concurrency (G2 RT-02, CC-02 Cancellation) has no place for work that outlives the scope, yet serverless handlers need "respond now, finish later" (`waitUntil` on Workers, extensions on Lambda). Upstream offers detached forks; the conversion has 11 source rows against this question.
- **Covers:** Q-C08-04. Open ledger rows: 1 (C08 ×1). Open behaviour statements: 2. Source rows that mention these questions: 11.
- **Depends on:** D-08
- **Blocks:** `@better-effect/wire` API spec (background scope); `@better-effect/adapter-workers` and `@better-effect/adapter-lambda` (`waitUntil`); D-25 flush at exit; D-38

| Option | What it is | Consequences (API, docs, risk) |
|---|---|---|
| a | Banned: no detached form; `no-floating-op` lint flags it | API: none. Docs: say "await it or queue it". Risk: people fall back to un-awaited promises, which is worse than a sanctioned form. |
| b (recommended) | Application-lifetime scope owned by the composition root: `wire` exposes `background` with `spawn(op)`; disposal joins it with a deadline; integrations pass it to the host's `waitUntil` | API: one `@better-effect/wire` member plus integration glue. Docs: one section in "Concurrency and cancellation". Risk: unbounded background queue unless capacity is a named default (CC-15 Defaults). |
| c | `spawnDetached(op)` in core | API: one core export. Docs: simple. Risk: unowned work, no place to observe failures; contradicts RT-02. |

**DECIDED (user):** Decided by the user, 1 Dec 2026 (DL-102): detached work via `waitUntil(op)` on the op context (op only; a promise is a compile error); owned by the app's long-lived scope from `wire`; errors in spans; shutdown deadline; Workers / Lambda recipes hand it to the platform `waitUntil`; migration `forkDetach` → `waitUntil`; replaces `deps.background.spawn`.

**Recommended: option b** (recommended, not decided). The work stays structured: it has an owner (the composition root), a lifetime (the warm container, B-05) and a place where failures are seen (the background scope's handler and spans). It fits Lambda and Workers through the integrations without adding a core export, and it keeps `scope` honest. The capacity and the shutdown deadline are named defaults.

| Question | Asked | Recommended answer (not decided unless marked DECIDED) |
|---|---|---|
| Q-C08-04 | Is there a sanctioned form of detached work? | DECIDED. Decided by the user, 1 Dec 2026 (DL-102): yes, one form: `waitUntil(op)` on the op context (replaces `deps.background.spawn`). (Was recommended: Yes, one: `deps.background.spawn(op)` on a scope owned by `wire`, joined at disposal with a deadline and handed to `waitUntil` by integrations.) |

<details><summary>Ledger rows (1)</summary>

`C08:1250` effect/Effect#forkDetach

</details>

### D-06 Typed failures in streams and channels

**Status:** DECIDED (DL-103): Decided by the user, 1 Dec 2026 (DL-103): streams carry no typed error; the reading op declares the error and calls `fail`; producers send ok / err result elements when needed; channels only close.

- **User-owned:** yes (H1 §6.6 (Q-C08-10); Q-C10-03 is coupled to it by its own text)
- **Context:** Async iterables and Web Streams can only throw, and a throw is a defect (CC-01 Errors). `@better-effect/stream` is defined as operators over those platform types (DL-03, G2 §5.1), and R1 RISK-04 accepts a smaller stream surface. 28 open rows wait on this, and the channel question (10 source rows) follows the same answer.
- **Covers:** Q-C08-10, Q-C10-03. Open ledger rows: 33 (C01 ×1, C08 ×10, C10 ×3, C12 ×19). Open behaviour statements: 16. Source rows that mention these questions: 69.
- **Depends on:** nothing
- **Blocks:** `@better-effect/stream` API spec (all operator signatures); `@better-effect/sync` `channel` signature; D-45; D-56 streaming procedures; B-core-conc stream and queue statements

| Option | What it is | Consequences (API, docs, risk) |
|---|---|---|
| a | Elements are `Result<T, E>` by type: every operator understands failure elements | API: all operators get a second type parameter. Docs: heavy. Risk: every consumer must unwrap; interop with plain iterables weakens (QG-03). |
| b | A thin `Stream<T, E>` wrapper whose terminal operations return `Op<…, E>` | API: a second stream type next to the platform's. Docs: a new concept to teach. Risk: this is the "own Stream" DL-03 rejected; wrapper/unwrap at every library boundary. |
| c (recommended) | Streams carry no `E`. The op that consumes a stream declares the failure and calls `fail`; a producer that must report an expected failure mid-stream sends a `Result` element by convention | API: none. Docs: the 28 "today" snippets become the answer. Risk: a mid-stream expected failure is a convention, not a type guarantee. |

**DECIDED (user):** Decided by the user, 1 Dec 2026 (DL-103): streams carry no typed error; the reading op declares the error and calls `fail`; producers send ok / err result elements when needed; channels only close.

**Recommended: option c** (recommended, not decided). It keeps streams as plain `AsyncIterable` and `ReadableStream` (DL-03, QG-03, QG-04), so nothing needs converting at library boundaries, and typed errors stay where the type system already checks them: on ops. Channels follow: `channel<T>` only closes (`close(reason?)`); a producer that hits an expected failure sends a domain message or a `Result` element. If the Stripe router pilot or the first worker shows the convention is not enough, option a can be added later as an operator family without breaking option c.

| Question | Asked | Recommended answer (not decided unless marked DECIDED) |
|---|---|---|
| Q-C08-10 | How are expected failures typed in `@better-effect/stream`? | They are not: streams carry no `E`; the consuming op declares and raises the failure; `Result` elements are the documented convention for mid-stream failures. |
| Q-C10-03 | Can a channel be failed with a typed error? | No. `channel<T>` closes, optionally with a reason; producers send a `Result` element or a domain message. |

<details><summary>Ledger rows (33)</summary>

`C01:102` ai-docs/03_stream/30_encoding#handleDecodeErrors; `C08:476` effect/Channel#fail; `C08:477` effect/Channel#failSync; `C08:535` effect/Channel#catch; `C08:536` effect/Channel#tapError; `C08:537` effect/Channel#catchIf; `C08:538` effect/Channel#catchFilter; `C08:539` effect/Channel#catchTag; `C08:543` effect/Channel#mapError; `C08:544` effect/Channel#orDie; `C08:545` effect/Channel#ignore; `C10:559` effect/Queue#fail; `C10:560` effect/Queue#failCause; `C10:561` effect/Queue#failCauseUnsafe; `C12:308` effect/TxQueue#fail; `C12:309` effect/TxQueue#failCause; `C12:374` effect/Stream#Error; `C12:397` effect/Stream#fail; `C12:398` effect/Stream#failSync; `C12:427` effect/Stream#mapBoth; `C12:432` effect/Stream#result; `C12:434` effect/Stream#tapBoth; `C12:489` effect/Stream#catch; `C12:490` effect/Stream#tapError; `C12:491` effect/Stream#tapErrorTag; `C12:493` effect/Stream#catchIf; `C12:494` effect/Stream#catchFilter; `C12:495` effect/Stream#catchTag; `C12:496` effect/Stream#catchTags; `C12:500` effect/Stream#mapError; `C12:504` effect/Stream#orElseSucceed; `C12:505` effect/Stream#orDie; `C12:506` effect/Stream#ignore

</details>

### D-07 @better-effect/schema: is there an encode direction?

**Status:** DECIDED (DL-104): Decided by the user, 1 Dec 2026 (DL-104): yes, curried `encode(schema)(value)` next to `decode`; `zod/mini` is the default validator (full `zod` only if already used, Valibot only if installed, via `codec(schema, encodeFn)`); migration maps Effect transforms to `z.codec` or a stub + report entry; lint `no-zod-classic-in-mini`.

- **User-owned:** yes (H1 §6.6 (Q-C08-11, 43+ rows at the time, 87 source rows now))
- **Context:** Standard Schema validates in one direction and cannot be introspected (C18 convention). Valibot has no encode side; Zod 4 has codecs. R-B introduced an interim pair `{ schema, encode }`, used as `decode(Codec.schema)(input)` and `Codec.encode(value)`, across 59 rows. 52 open ledger rows wait on this question, the largest group.
- **Covers:** Q-C08-11, Q-U-ROW-05, Q-U-ROW-06. Open ledger rows: 52 (C01 ×2, C08 ×2, C11 ×44, C22 ×3, C30 ×1). Open behaviour statements: 10. Source rows that mention these questions: 89.
- **Depends on:** D-10
- **Blocks:** `@better-effect/schema` API spec §1 scope and §7 migration map (52 rows); B-schema batches (encode-side statements become `toWire` tests); D-24; "Validation with Standard Schema" page

| Option | What it is | Consequences (API, docs, risk) |
|---|---|---|
| a (recommended) | No encode API. Encoding is a plain function the app writes and tests (`toWire(user)`); the pair `{ schema, encode }` is a documented pattern, a plain object with no library type | API: nothing in `@better-effect/schema`. Docs: one section "Encoding (upstream `encode*`, `flip`)" with the pair pattern and a round-trip test recipe. Risk: no derived inverse; a transform and its inverse can drift, caught only by the round-trip test. |
| b | `codec(schema, encode)` helper and a `Codec<In, Out>` type in `@better-effect/schema`, plus `roundTrip` law helper in `@better-effect/test` | API: two exports and one test helper. Docs: integrations can accept a `Codec`. Risk: looks like a bidirectional schema but still hand-written; invites requests for derived encoders. |
| c | Encode through validators that support it (Zod 4 codecs), exposed as `encode(schema)(value)` | API: one export that works only for some validators. Docs: a support matrix. Risk: breaks "any Standard Schema validator" (DL-03); lock-in to one validator. |

**DECIDED (user):** Decided by the user, 1 Dec 2026 (DL-104): yes, curried `encode(schema)(value)` next to `decode`; `zod/mini` is the default validator (full `zod` only if already used, Valibot only if installed, via `codec(schema, encodeFn)`); migration maps Effect transforms to `z.codec` or a stub + report entry; lint `no-zod-classic-in-mini`.

**Recommended: option a** (recommended, not decided). `@better-effect/schema` exists to adapt a standard, not to add a second direction the standard does not have (DL-03, QG-04). The pair pattern is already consistent across the corpus, costs zero bytes, and keeps the reverse mapping an ordinary function with its own typed failure when it can fail. HTTP and RPC integrations do not need it: oRPC and the frameworks serialise outputs themselves. Option b can be added later without breaking option a.

| Question | Asked | Recommended answer (not decided unless marked DECIDED) |
|---|---|---|
| Q-C08-11 | Does `@better-effect/schema` ship an encode direction? | No. Document the `{ schema, encode }` pair as a pattern; encoding is an app function with a round-trip test. |
| Q-U-ROW-05 | `Schema#flip` row (follows the constructor row). | `platform`: swap the two functions of your pair by hand; nothing to export. |
| Q-U-ROW-06 | `Schema#middlewareEncoding` row. | `platform`: wrap your `encode` function like any other function. |

<details><summary>Ledger rows (52)</summary>

`C01:19` ai-docs/01_effect/02_schema/10_schema-basics#encodeUser; `C01:98` ai-docs/03_stream/30_encoding#encodeTyped; `C08:609` effect/ChannelSchema#encode; `C08:610` effect/ChannelSchema#encodeUnknown; `C11:511` effect/Schema#ConstraintEncoder; `C11:518` effect/Schema#Encoder; `C11:539` effect/Schema#encodeUnknownEffect; `C11:540` effect/Schema#encodeEffect; `C11:541` effect/Schema#encodeUnknownExit; `C11:542` effect/Schema#encodeExit; `C11:543` effect/Schema#encodeUnknownOption; `C11:544` effect/Schema#encodeOption; `C11:545` effect/Schema#encodeUnknownResult; `C11:546` effect/Schema#encodeResult; `C11:547` effect/Schema#encodeUnknownPromise; `C11:548` effect/Schema#encodePromise; `C11:549` effect/Schema#encodeUnknownSync; `C11:550` effect/Schema#encodeSync; `C11:566` effect/Schema#flip; `C11:567` effect/Schema#flip; `C11:656` effect/Schema#middlewareEncoding; `C11:657` effect/Schema#middlewareEncoding; `C11:660` effect/Schema#catchEncoding; `C11:661` effect/Schema#catchEncodingWithContext; `C11:670` effect/Schema#encodeTo; `C11:671` effect/Schema#encode; `C11:1335` effect/SchemaAST#middlewareEncoding; `C11:1348` effect/SchemaAST#flip; `C11:1386` effect/SchemaGetter#forbiddenEncoding; `C11:1441` effect/SchemaIssue#Encoding; `C11:1442` effect/SchemaIssue#Encoding; `C11:1492` effect/SchemaParser#encodeUnknownEffect; `C11:1493` effect/SchemaParser#encodeEffect; `C11:1494` effect/SchemaParser#encodeUnknownPromise; `C11:1495` effect/SchemaParser#encodePromise; `C11:1496` effect/SchemaParser#encodeUnknownExit; `C11:1497` effect/SchemaParser#encodeExit; `C11:1498` effect/SchemaParser#encodeUnknownOption; `C11:1499` effect/SchemaParser#encodeOption; `C11:1500` effect/SchemaParser#encodeUnknownResult; `C11:1501` effect/SchemaParser#encodeResult; `C11:1502` effect/SchemaParser#encodeUnknownSync; `C11:1503` effect/SchemaParser#encodeSync; `C11:1660` effect/SchemaTransformation#Transformation; `C11:1661` effect/SchemaTransformation#Transformation; `C11:1662` effect/SchemaTransformation#composeTransformation; `C11:1663` effect/SchemaTransformation#isTransformation; `C11:1664` effect/SchemaTransformation#makeTransformation; `C22:109` effect/http/HttpBody#jsonSchema; `C22:233` effect/http/HttpClientRequest#schemaBodyJson; `C22:417` effect/http/HttpServerResponse#schemaJson; `C30:327` effect/testing/TestSchema#Encoding

</details>

### D-08 Can a wire factory fail with typed errors?

**Status:** DECIDED (DL-32, DL-61): Decided by the user, 29–30 Nov 2026 (DL-32, DL-61): wire factories fail with typed errors; lazy and keyed too; a failed lazy build is not cached (`retryFailedBuild`, default true; migration writes false).

- **User-owned:** yes (H1 §6.6 (Q-C09-04))
- **Context:** Upstream layers carry an error type. G2 §5.1 says only that `lazy()` retries if building failed (B-05), and G1 promises "no layer algebra". The question is whether a failed build is a defect of the composition root or a typed failure a handler can `recover` from.
- **Covers:** Q-C09-04, Q-U-P02-33. Open ledger rows: 3 (C09 ×3). Open behaviour statements: 1. Source rows that mention these questions: 9.
- **Depends on:** nothing
- **Blocks:** `@better-effect/wire` API spec §3 (`wire`, `lazy`) and §5 Errors; D-05; D-40; B-core-conc Layer statements

| Option | What it is | Consequences (API, docs, risk) |
|---|---|---|
| a (recommended) | Factories throw. `wire(…)` returns a promise of deps and rejects; a failed build is a startup defect; `lazy()` does not cache the failure | API: nothing to add. Docs: 3 open rows become `try`/`catch` inside the factory. Risk: a handler that wants "503 while the secret store is down" catches around `getDeps()` by hand. |
| b | A factory may be an op, and `wire` returns `Op<Deps, E>` whose `E` is the union of factory failures | API: `wire` types grow a union over all factories. Docs: handlers can `recover`. Risk: this is layer algebra by another name; type cost on every composition root (QG-05). |
| c | Option a plus a typed wrapper at the edge: `lazy(build, { onFailure: (cause) => Tagged })` so `getDeps` is an op with one declared failure | API: one option on `lazy`. Docs: one extra paragraph. Risk: small; the failure type is a single tag, not a union. |

**DECIDED (user):** Decided by the user, 29–30 Nov 2026 (DL-32, DL-61): wire factories fail with typed errors; lazy and keyed too; a failed lazy build is not cached (`retryFailedBuild`, default true; migration writes false).

**Recommended: option a** (recommended, not decided). Startup failure is almost always "cannot run at all", which is what a defect means (DL-07), and B-05 already makes the next invocation retry. Option b pays a permanent type and learning cost for a rare case. Option c is a compatible later addition if the first Zephyr worker needs a typed 503; record it as the upgrade path, not as part of 1.0.

| Question | Asked | Recommended answer (not decided unless marked DECIDED) |
|---|---|---|
| Q-C09-04 | Typed failures from `wire` factories? | DECIDED. Decided by the user, 29 Nov 2026 evening (DL-32): wire build failures are typed, like Effect Layer errors; wire is lazy by default. (Was recommended: No. A factory throws; a failed build is a defect and is not cached.) |
| Q-U-P02-33 | Does `wire` return `Promise<Deps>` or `Op<Deps, E>`? | `Promise<Deps & AsyncDisposable>`; it rejects on a failed factory. |

<details><summary>Ledger rows (3)</summary>

`C09:417` effect/Layer#Error; `C09:450` effect/Layer#catch; `C09:451` effect/Layer#catchTag

</details>

### D-09 Ambient random() on the op context

**Status:** DECIDED (DL-105): Decided by the user, 1 Dec 2026 (DL-105): ambient `random()` on the op context, overridable per run and seedable in `@better-effect/test`; jitter uses it; matches Effect's Random service.

- **User-owned:** yes (H1 §6.6 (Q-C10-05))
- **Context:** The default retry policy is PT-20 Exponential backoff with jitter (CC-06 Retries), so retry timing is nondeterministic in tests unless the random source can be pinned. The clock got ambient treatment for the same reason (DL-08, B-03, CC-04 Time). Against it: one more ambient value in a core capped at 60 exports (QG-01).
- **Covers:** Q-C10-05, Q-U-P02-28, Q-U-P03-02. Open ledger rows: 3 (C10 ×3). Open behaviour statements: 2. Source rows that mention these questions: 14.
- **Depends on:** nothing
- **Blocks:** `@better-effect/core` API spec (context, `run` options); `@better-effect/schedule` policies; `@better-effect/test` (`fakeRandom` or a seed option); B-core-conc Schedule and Random statements

| Option | What it is | Consequences (API, docs, risk) |
|---|---|---|
| a (recommended) | Ambient `random()` next to `now()` and `sleep()`, overridable per `run` and seeded by `@better-effect/test` | API: one context member, one `run` option, one `@better-effect/test` helper. Docs: 3 open rows close; jitter is deterministic in tests. Risk: people use it for security-sensitive values; docs must say "not for secrets, use `crypto`". |
| b | No ambient random; `@better-effect/schedule` policies take a `random` option; tests pass `jitter: false` | API: an option on each jittered policy. Docs: tests must remember to turn jitter off. Risk: forgotten in one place means a flaky test. |
| c | Random as a declared dep | API: none in core. Docs: dep noise on every op that retries. Risk: the noise DL-08 rejected for the clock. |

**DECIDED (user):** Decided by the user, 1 Dec 2026 (DL-105): ambient `random()` on the op context, overridable per run and seedable in `@better-effect/test`; jitter uses it; matches Effect's Random service.

**Recommended: option a** (recommended, not decided). It is the same argument that DL-08 already accepted for time: a value every retrying op needs, that tests must control, and that should not appear in every deps type. One override point makes all jitter deterministic at once. A custom policy function computes its own delay and so bypasses default jitter; built-in policies use the ambient source.

| Question | Asked | Recommended answer (not decided unless marked DECIDED) |
|---|---|---|
| Q-C10-05 | Ambient `random()` on the context? | Yes: `random()` returns a number in [0, 1), overridable per `run`, seeded in `@better-effect/test`. |
| Q-U-P02-28 | Same question from the P02 page (seeded randomness without touching `R`). | Same answer. |
| Q-U-P03-02 | Does a custom `policy` bypass default jitter, or do tests pass `jitter: false`? | A custom policy bypasses it. Built-in policies read the ambient `random()`, so a seeded test is exact without `jitter: false`. |

<details><summary>Ledger rows (3)</summary>

`C10:585` effect/Random#Random; `C10:586` effect/Random#Random; `C10:594` effect/Random#withSeed

</details>

### D-10 decode call shape (applied in R-B, to confirm)

**Status:** DECIDED (DL-106): Decided by the user, 1 Dec 2026 (DL-106): curried `decode(schema)(input)`, same shape as `encode(schema)(value)`; matches Effect (migration is a rename).

- **User-owned:** yes (H1 §6.6 (Q-P03-03); R4 §3 "applied, user to confirm")
- **Context:** G1 says "`decode(schema)` returns `Op<A, ParseError>`", which cannot be right as written because the input is missing. C11 used the curried `decode(schema)(input)`, P03 and C14 used `decode(schema, input)`; R-A normalised everything to the curried form (66 reference edits in R-B). The `ParseError` half moved to D-32.
- **Covers:** Q-P03-03. Open ledger rows: 0. Open behaviour statements: 6. Source rows that mention these questions: 9.
- **Depends on:** nothing
- **Blocks:** `@better-effect/schema` API spec §3; G1 parity row wording; D-32; D-07

| Option | What it is | Consequences (API, docs, risk) |
|---|---|---|
| a (recommended) | Curried: `decode(schema)` returns `(input: unknown) => Op<Out, ParseError, {}>` | API: as applied. Docs: no further edits. Risk: two call parentheses surprise newcomers once. |
| b | Two arguments: `decode(schema, input)` returns the op | API: flat call. Docs: a second corpus-wide rewrite. Risk: cannot be passed as a stage (`mapOp(decode(User))`) without a lambda. |
| c | Both overloads | API: two ways (DL-04). Docs: none. Risk: QG-07. |

**DECIDED (user):** Decided by the user, 1 Dec 2026 (DL-106): curried `decode(schema)(input)`, same shape as `encode(schema)(value)`; matches Effect (migration is a rename).

**Recommended: option a** (recommended, not decided). `decode(User)` is a reusable function from input to op, which is how it is used in stream stages, route handlers and config. It is the reading closest to the G1 sentence, and it is already applied everywhere, so confirming costs nothing.

| Question | Asked | Recommended answer (not decided unless marked DECIDED) |
|---|---|---|
| Q-P03-03 | `decode` call shape? | Confirm the curried form `decode(schema)(input)` returning `Op<Out, ParseError, {}>`. |

### D-11 Time source: timeout under fakeClock, and a monotonic reading

**Status:** DECIDED (DL-107): Decided by the user, 1 Dec 2026 (DL-107): `timeout` uses the op clock; real timers / native `AbortSignal.timeout` in production; follows `fakeClock` only when a test passes it to `run`; the clock exposes `monotonic()`.

- **User-owned:** yes (H1 §6.6 (Q-P03-04); Q-C08-05 marked user-owned in the registry)
- **Context:** CC-02 Cancellation builds timeouts on `AbortSignal.timeout`, which runs on real time and ignores the context clock, so a timeout cannot be tested under `fakeClock` (found in P03). CC-04 Time gives the context wall-clock `now()` and `sleep()` only; durations measured with wall time break under clock adjustment.
- **Covers:** Q-P03-04, Q-C08-05. Open ledger rows: 1 (C08 ×1). Open behaviour statements: 6. Source rows that mention these questions: 7.
- **Depends on:** D-03
- **Blocks:** `@better-effect/core` API spec §4 Semantics (time); G3 CC-02 and CC-04 text; `@better-effect/test` `fakeClock`; `@better-effect/schedule` max-elapsed; B-core-conc TestClock statements

| Option | What it is | Consequences (API, docs, risk) |
|---|---|---|
| a (recommended) | Timeouts wait on the context clock (`sleep` plus an `AbortController`); `AbortSignal.timeout` is only an implementation detail when no clock override is present. The clock override object also supplies a monotonic reading that the library uses for durations; no new context member | API: the `clock` option of `run` becomes `{ now, sleep, monotonic }`. Docs: CC-02 wording changes. Risk: slightly more code in core (QG-08). |
| b | Keep `AbortSignal.timeout`; tests of timeouts use real time | API: none. Docs: a caveat. Risk: slow or flaky tests; contradicts DL-08's promise of deterministic tests. |
| c | Option a plus a public `elapsed()` on the context | API: one more ambient member. Docs: a second time concept for users. Risk: export budget (QG-01) for a need only measured code has. |

**DECIDED (user):** Decided by the user, 1 Dec 2026 (DL-107): `timeout` uses the op clock; real timers / native `AbortSignal.timeout` in production; follows `fakeClock` only when a test passes it to `run`; the clock exposes `monotonic()`.

**Recommended: option a** (recommended, not decided). DL-08 promises deterministic tests through the ambient clock, and a timeout that ignores that clock breaks the promise at its most common use. Routing the library's own duration maths (max-elapsed policies, span timing) through a monotonic reading on the same override fixes clock-adjustment bugs without teaching users a second time API. A public `elapsed()` can be added later if measured code asks for it.

| Question | Asked | Recommended answer (not decided unless marked DECIDED) |
|---|---|---|
| Q-P03-04 | Should `timeout` use the context clock? | Yes. Change CC-02 to "timeouts use the context clock". |
| Q-C08-05 | Monotonic reading on the context? | The clock override carries `monotonic()` for library-internal durations; no public `elapsed()` in 1.0. |

<details><summary>Ledger rows (1)</summary>

`C08:703` effect/Clock#monotonicTimeNanos

</details>

### D-12 Retry attempt numbering, and whether the body can see the attempt

**Status:** DECIDED (DL-108): Decided by the user, 1 Dec 2026 (DL-108): `times` = extra tries; `attempt` counts from 1 and is visible on the op context and in spans.

- **User-owned:** yes (H1 §6.6 (new in R-B, Q-C08-13); Q-C31-02 marked user-owned)
- **Context:** The policy function receives `info.attempt`, and G2 RT-03 records the attempt number as a span attribute, but no doc says whether counting starts at 0 or 1. R-B made all formulas consistent with "from 1" (`2 ** (attempt - 1)`), touching 9 places; 79 source rows depend on it. Third-party counters differ (some start at 0).
- **Covers:** Q-C08-13, Q-C31-02. Open ledger rows: 1 (C31 ×1). Open behaviour statements: 1. Source rows that mention these questions: 80.
- **Depends on:** nothing
- **Blocks:** `@better-effect/schedule` API spec §3 (`PolicyInfo`) and §4; G2 RT-03 wording; `@better-effect/otel` attribute name; B-core-conc Schedule statements

| Option | What it is | Consequences (API, docs, risk) |
|---|---|---|
| a (recommended) | 1-based: `info.attempt` is the number of attempts made so far, so it is 1 at the first retry decision; the span attribute uses the same number | API: as the corpus is now. Docs: none. Risk: off-by-one when porting a 0-based formula. |
| b | 0-based retry index | API: formulas read `2 ** attempt`. Docs: revert 9 formulas and re-check 79 rows. Risk: "attempt 0" on a span confuses operators. |
| c | Two fields: `attempt` (1-based) and `retryIndex` (0-based) | API: two names for one fact (DL-04). Docs: more to explain. Risk: QG-07. |

**DECIDED (user):** Decided by the user, 1 Dec 2026 (DL-108): `times` = extra tries; `attempt` counts from 1 and is visible on the op context and in spans.

**Recommended: option a** (recommended, not decided). "Attempt 1 failed, deciding whether to make attempt 2" is how people speak and how Temporal counts (some job queues count from 0), and the corpus already says it everywhere. One number on the policy and on the span keeps dashboards and code aligned. The body of an op does not learn its attempt from the library: an op that needs it takes it as an argument from a closure, and durable engines supply their own counter.

| Question | Asked | Recommended answer (not decided unless marked DECIDED) |
|---|---|---|
| Q-C08-13 | Is `info.attempt` 1 or 0 at the first retry decision? | 1 (attempts made so far). Same number on the span. |
| Q-C31-02 | Can an op body under `retry` learn its attempt? | Not from the context. Pass it in through a closure; durable engines expose their own. |

<details><summary>Ledger rows (1)</summary>

`C31:7` effect/workflow/Activity#CurrentAttempt

</details>

### D-13 Runtime floor (C-02)

**Status:** DECIDED (DL-36, DL-37): Decided by the user, 29 Nov 2026 evening (DL-36): Node >= 24 is the runtime floor (native using); the ES2022 build downlevels using for other targets (DL-37).

- **User-owned:** yes (H1 §6.5; registry group "runtime floor")
- **Context:** C-02 says Node ≥ 22, but CC-05 Resources says "`await using` everywhere" and C-09 says sources run under Node type stripping with no build. Checked in this session on Node 22.23.5: `using` is a syntax error, `AsyncDisposableStack`, `Temporal` and `Uint8Array.fromBase64` are undefined; `Symbol.asyncDispose` and `AbortSignal.any` exist. Type stripping cannot down-level `using`, so on Node 22 the library's own sources and every documented example fail to parse. G2 §7 and G6 QS-09 already name Lambda `nodejs24.x` and "Node 24 type stripping".
- **Covers:** Q-C08-07, Q-U-P02-39, Q-U-P05-05, Q-C37-02. Open ledger rows: 1 (C37 ×1). Open behaviour statements: 0. Source rows that mention these questions: 5.
- **Depends on:** nothing
- **Blocks:** G1 C-02 and C-03 wording; G2 §7; every `@better-effect/*` API spec §1 (supported runtimes); CI matrix; D-25; D-39; D-21

| Option | What it is | Consequences (API, docs, risk) |
|---|---|---|
| a (recommended) | Raise the floor to Node ≥ 24 (and the matching Bun, Deno and Workers versions that parse `using`). Temporal and ES2026 `Uint8Array` base64/hex stay optional: never a runtime dependency (C-03), docs show the portable spelling beside them | API: none. Docs: C-02, G2 §7 and "Installation and imports" agree; Node 22 notes disappear from snippets. Risk: teams on Node 22 wait until they upgrade (Node 22 support is expected to end in 2027; date not re-verified here). |
| b | Keep Node 22: write the library without `using` (try/finally and an internal disposal stack), document `tsc` down-levelling for users, keep a "no build" claim only for Node 24 | API: none. Docs: two spellings of every resource example. Risk: C-09 and QG-08 become conditional; more core code; a second code path to test. |
| c | Split: `@better-effect/core` on Node 22 without `using`, every other package on Node 24 | API: none. Docs: a per-package support table. Risk: confusing matrix; the first thing users do (resources) differs by package. |

**DECIDED (user):** Decided by the user, 29 Nov 2026 evening (DL-36): Node >= 24 is the runtime floor (native using); the ES2022 build downlevels using for other targets (DL-37).

**Recommended: option a** (recommended, not decided). The no-build promise (C-09, QG-08, B-06) and native `using` (CC-05, DL-03) are central to the design, and both need a runtime that parses `using`; that was verified here, not assumed. G2 and G6 already assume Node 24. Temporal stays out of the floor: durations are milliseconds (D-21), dates are `Date`, and Temporal appears in docs only as an optional spelling. React Native is not a supported runtime; docs say "works where the platform features exist" without a promise.

| Question | Asked | Recommended answer (not decided unless marked DECIDED) |
|---|---|---|
| Q-C08-07 | Do docs use `Temporal` unconditionally? | No. Epoch milliseconds and `Intl` are the default; Temporal is shown as an optional spelling and is never a runtime dependency of a `@better-effect/*` package. |
| Q-U-P02-39 | Ship an internal disposal stack for Node 22, or raise the floor? | Raise the floor to Node ≥ 24. |
| Q-U-P05-05 | C-02 vs native `using` on Node 22 (reused). | Same: Node ≥ 24. |
| Q-C37-02 | Is React Native (Hermes) a supported runtime? | No. Not in C-02; documented as unsupported, may work where the platform features exist. |

<details><summary>Ledger rows (1)</summary>

`C37:46` sql/sqlite-react-native/SqliteClient#make

</details>

### D-14 Packages vs recipes: one rule for every product area

**Status:** DECIDED (DL-05): Decided by the user, 29 Nov 2026 (DL-05): no packages that depend on a library; every area is a user-owned airlock recipe (outbound and inbound) in the docs and agent guide.

- **User-owned:** yes (H1 §6.3 and §6.4; registry group "packages vs recipes")
- **Context:** D1 DL-05 says HTTP, SQL, RPC, cluster, workflow and AI are integrations; G1's parity row adds CLI; G2 §5.1 lists eight integrations (Hono, Fastify, AWS Lambda, Cloudflare Workers, Drizzle, Kysely, oRPC, React) and no AI, CLI, cluster or workflow integration. The conversion took "recipe only" for every area missing from G2 and asked the same question fifteen times. R1 RISK-05 caps the core team at six integrations, and CC-16 Integration conformance requires a contract suite per integration kind. Q-C02-01, Q-C06-01, Q-C07-01 and Q-C26-01 are the same question (sameAs group).
- **Covers:** Q-C02-01, Q-C06-01, Q-C07-01, Q-C26-01, Q-C07-02, Q-C07-07, Q-C25-02, Q-C14-01, Q-C20-01, Q-C15-01, Q-C17-01, Q-C09-03, Q-C30-01, Q-C31-01, Q-C29-01, Q-C06-02, Q-C37-01, Q-U-P02-25. Same question, counted once: Q-C02-01 = Q-C06-01 = Q-C07-01 = Q-C26-01. Open ledger rows: 24 (C02 ×2, C06 ×1, C07 ×3, C09 ×1, C10 ×2, C14 ×1, C15 ×1, C17 ×1, C20 ×1, C25 ×1, C26 ×2, C30 ×1, C31 ×1, C32 ×2, C34 ×3, C37 ×1). Open behaviour statements: 47. Source rows that mention these questions: 193.
- **Depends on:** nothing
- **Blocks:** G2 §5.1 package list; D1 DL-05 wording; API specs `adapter-ai`, `adapter-node`, `adapter-workers`; D-25; D-27; D-28; D-55; D-57; D-58; every "bring a library" docs page

| Option | What it is | Consequences (API, docs, risk) |
|---|---|---|
| a | Recipe only for everything not in G2 §5.1 (current working choice) | API: no new packages. Docs: one "bring a library" page per area with picks. Risk: AI, named in DL-05 and G1, has no home; the same sixty lines get copied into every app. |
| b (recommended) | A written admission rule. An integration ships only if (1) the area is named in DL-05, (2) the glue is more than a few dozen lines or needs a conformance suite to be trusted (CC-16), and (3) Zephyr uses it in the pilot or the first worker. Everything else is a recipe page with verified picks. Applied now: add `@better-effect/adapter-ai` and `@better-effect/adapter-node`; all other listed areas stay recipes | API: two packages added to G2 §5.1. Docs: per-area table below becomes part of G2. Risk: ten integrations against RISK-05's cap of six; needs an owner per integration or a `labs` tier. |
| c | Integrations for every area upstream covers | API: fifteen or more packages. Docs: large. Risk: this is the "standard library for everything" root cause (R2 RC-3, F-03, F-13). |

**DECIDED (user):** Decided by the user, 29 Nov 2026 (DL-05): no packages that depend on a library; every area is a user-owned airlock recipe (outbound and inbound) in the docs and agent guide.

**Recommended: option b** (recommended, not decided). A rule ends the repeated question and gives future requests a test. AI passes it: DL-05 and G1 name it, the glue (typed failures, signal, retries moved to `@better-effect/schedule`, tool failures) is easy to get wrong, and G2 simply forgot it. `runMain` passes it as the one thing the runtime packages still need. Chat, CLI, GraphQL, Redis, AG-UI, crypto errors, file-system errors and process helpers fail test 2 (each is 5 to 40 obvious lines) and stay recipes. Durable-execution and Durable Object helpers fail test 3 today and are recorded as candidates for when a Zephyr worker needs them. Because the list then exceeds RISK-05's cap, G2 should mark which integrations the core team owns and which are `labs` (DL-06).

| Question | Asked | Recommended answer (not decided unless marked DECIDED) |
|---|---|---|
| Q-C02-01 | AI: `@better-effect/adapter-ai` or recipe? (same as Q-C06-01, Q-C07-01, Q-C26-01 as a policy question) | Integration: `@better-effect/adapter-ai` over the `ai` package (N-C07-01..05). The 21 provider-SDK "today" rows stay as the side-by-side spelling. |
| Q-C07-01 | AI: package or recipe pages? | Same as Q-C02-01: integration. |
| Q-C06-01 | Chat bots (and H1 §6.4 effect/chat): integrations or app-owned `ChatPort` recipes? | Recipe. Out of scope with picks; no chat integration. |
| Q-C26-01 | UI state: `@better-effect/adapter-tanstack-query` or the one-line bridge? | Recipe: the one-line `queryFn` bridge. G2's `@better-effect/adapter-react` (`useOp`) stays the only UI integration; see D-27. |
| Q-C07-02 | MCP: `@better-effect/adapter-mcp` or recipe, and which SDK line? | Recipe first, on the split v2 server and client packages; promote to `@better-effect/labs-mcp` if the pilot needs `mcpTool` (DL-06). |
| Q-C07-07 | AG-UI: integration or recipe? | Recipe (the forty-line mapper on the page "Agent UIs: bring a protocol package"). |
| Q-C25-02 | Redis: `@better-effect/adapter-redis` or recipe? | Recipe page "Queues and Redis: bring a client library". |
| Q-C14-01 | CLI: `@better-effect/adapter-cli` or recipe? | Recipe (about five lines over a CLI library). |
| Q-C20-01 | GraphQL: `@better-effect/adapter-graphql` or recipe? | Recipe. |
| Q-C15-01 | Durable Object helper in `@better-effect/adapter-workers`? | Not in 1.0. Recipe now; first candidate to add when a Zephyr worker uses Durable Objects (admission test 3). |
| Q-C06-02 | Helper for a host that sleeps and wakes (Durable Object holding a gateway session)? | Follows Q-C15-01: recipe now. |
| Q-C37-01 | Kysely on Durable Object SQLite: Drizzle only, a dialect recipe, or a shipped dialect? | Document Drizzle as the builder path on Durable Objects plus raw `sql.exec`; no shipped dialect. |
| Q-C17-01 | Crypto error classes and a `DOMException` mapper: package or recipe? | Recipe on "Cryptography: use the platform". |
| Q-C09-03 | `FsError` and pre-lifted file-system ops in `@better-effect/adapter-node`? | Recipe (`fromPromise` plus an app-owned `FsError`); `@better-effect/adapter-node` ships `runMain` only. |
| Q-U-P02-25 | Ready `FsError` plus `fsOp(fn)` lifter in `@better-effect/adapter-node`? | Same as Q-C09-03: recipe. |
| Q-C30-01 | Process helper `exec` in `@better-effect/adapter-node`? | Recipe (`execFile` with the op's signal and an app-owned `CommandFailed`). |
| Q-C31-01 | `@better-effect/adapter-temporal` or an activity-wrapper recipe? | Recipe on "Durable workflows: bring a durable-execution platform"; candidate under admission test 3. |
| Q-C29-01 | SQL `transaction(body)` and `query(run)`: integration helpers or recipe? | DECIDED. Closed by DL-05 (29 Nov 2026): SQL helpers such as transaction(body) live in the SQL recipe, not a package. (Was recommended: Integration helpers: the SQL integrations are already in G2, so the helpers ship there. Their exact behaviour is D-57.) |

<details><summary>Ledger rows (24)</summary>

`C02:66` ai-docs/71_ai/10_language-model#AiWriter; `C02:68` ai-docs/71_ai/10_language-model; `C06:10` chat/discord/DiscordChat#layerDispatchHook; `C07:922` effect/ai/index#AgUiServer; `C07:930` effect/ai/index#LanguageModel; `C07:935` effect/ai/index#McpServer; `C09:134` effect/FileSystem#FileSystem; `C10:406` effect/PlatformError#SystemError; `C10:409` effect/PlatformError#systemError; `C14:188` effect/cli/index#Command; `C15:48` effect/cluster/Entity#make; `C17:12` effect/crypto/CryptoError#CryptoError; `C20:86` effect/graphql/index#GraphQLClient; `C25:143` effect/persistence/Redis#Redis; `C26:67` effect/reactivity/Atom#AtomRuntime; `C26:72` effect/reactivity/Atom#runtime; `C30:38` effect/process/ChildProcessSpawner#ChildProcessSpawner; `C31:5` effect/workflow/Activity#make; `C32:165` platform/bun/BunFileSystem; `C32:166` platform/bun/BunFileSystem#layer; `C34:113` platform/node-shared/NodeChildProcessSpawner#layer; `C34:115` platform/node-shared/NodeChildProcessSpawner#layerProxyProcess; `C34:156` platform/node-shared/NodeFileSystem#layer; `C37:9` sql/sqlite-do/SqliteClient#make

</details>

### D-15 PubSub: topic vs channel, replay, and unbounded buffers

**Status:** DECIDED (DL-109): Decided by the user, 1 Dec 2026 (DL-109): `topic` (broadcast, optional `replay: n`) and `channel` (work queue); always bounded with a named default size; migration writes a large capacity where Effect used unbounded (DV-44).

- **User-owned:** yes (H1 §6.1; Q-C01-02 and Q-P01-04 marked user-owned (registry, R4 §4 item 9))
- **Context:** G1's parity row maps Queue and PubSub both to `channel`. C10 proposed a separate `topic` (N-C10-02) and every later batch used it as `topic<T>({ capacity, overflow, replay })`. R-B moved four `unbounded` rows back to open because they had answered Q-P01-04 with `capacity: Infinity` on their own.
- **Covers:** Q-U-ROW-01, Q-C01-02, Q-P01-04. Open ledger rows: 6 (C01 ×2, C10 ×2, C12 ×2). Open behaviour statements: 9. Source rows that mention these questions: 4.
- **Depends on:** nothing
- **Blocks:** `@better-effect/sync` API spec (`topic`, `channel` constructors); G1 parity row; G4 glossary; D-47; D-48; B-core-conc PubSub and Queue statements

| Option | What it is | Consequences (API, docs, risk) |
|---|---|---|
| a (recommended) | Separate `topic` for broadcast (every subscriber sees every message from its own cursor), `channel` for a work queue (each message goes to one receiver); bounded `replay` on `topic`; unbounded only by writing `capacity: Infinity` explicitly | API: one more `@better-effect/sync` export. Docs: G1 parity row and G4 change. Risk: two primitives to learn. |
| b | Stretch `channel` with a `mode: 'queue' \| 'broadcast'` option (G1 as written) | API: no new export; one type with two behaviours. Docs: corpus rewrite of every `topic` use. Risk: one name, two meanings, against G4's one-meaning rule. |
| c | Option a, but unbounded buffers refused (capacity must be finite) | API: same as a. Docs: 4 rows say "choose a capacity". Risk: no escape hatch for trusted in-process fan-out; people pass `Number.MAX_SAFE_INTEGER`. |

**DECIDED (user):** Decided by the user, 1 Dec 2026 (DL-109): `topic` (broadcast, optional `replay: n`) and `channel` (work queue); always bounded with a named default size; migration writes a large capacity where Effect used unbounded (DV-44).

**Recommended: option a** (recommended, not decided). Queue and broadcast differ in who receives a message, which is exactly the kind of difference that deserves two names (CC-08 Naming, G4). `replay: n` is bounded and already in the assumed shape. Capacity has no silent default of "infinite": it is required or a named default (CC-15 Defaults), and `Infinity` must be typed by hand, which makes it visible in review and easy to lint.

| Question | Asked | Recommended answer (not decided unless marked DECIDED) |
|---|---|---|
| Q-U-ROW-01 | `topic` or stretched `channel`? | Separate `topic` (N-C10-02). |
| Q-C01-02 | Replay buffer for late subscribers? | Yes: `replay: n`, bounded, default 0. |
| Q-P01-04 | Unbounded channels and topics: offered or refused? | Offered only as an explicit `capacity: Infinity`; never a default. |

<details><summary>Ledger rows (6)</summary>

`C01:65` ai-docs/01_effect/07_pubsub/10_pubsub; `C01:67` ai-docs/01_effect/07_pubsub/10_pubsub#OrderEvents; `C10:495` effect/PubSub#unbounded; `C10:554` effect/Queue#unbounded; `C12:264` effect/TxPubSub#unbounded; `C12:292` effect/TxQueue#unbounded

</details>

### D-16 Lease field name

**Status:** DECIDED (DL-110): Decided by the user, 1 Dec 2026, revised (DL-110): no `.value`: a lease hands back the resource itself, `DisposableStack.adopt`-style (`lease.adopt(pool.acquire())`); guard-only leases have no value. Supersedes `lease.value`.

- **User-owned:** yes (H1 §6.2)
- **Context:** Leases from `keyed` (N-C09-04) and the `lazy()` handle (N-C09-05) expose their payload as `lease.value` in 23 places and `lease.deps` in 15. CONVENTIONS says `lease.value`. R-B left the text untouched until this is decided.
- **Covers:** Q-U-RB-01. Open ledger rows: 0. Open behaviour statements: 0. Source rows that mention these questions: 15.
- **Depends on:** nothing
- **Blocks:** `@better-effect/wire` API spec (`keyed`, `lazy` lease); D-39; D-40; 15 snippet edits

| Option | What it is | Consequences (API, docs, risk) |
|---|---|---|
| a (recommended) | `lease.value` | API: generic; the same field name can serve `resource` (D-39). Docs: 15 edits. Risk: none. |
| b | `lease.deps` | API: reads well when the lease holds a deps object. Docs: 23 edits. Risk: wrong name when the lease holds a connection, a client or a token. |

**DECIDED (user):** Decided by the user, 1 Dec 2026, revised (DL-110): no `.value`: a lease hands back the resource itself, `DisposableStack.adopt`-style (`lease.adopt(pool.acquire())`); guard-only leases have no value. Supersedes `lease.value`.

**Recommended: option a** (recommended, not decided). A lease can hold anything, and `value` is the word `Result` already uses for a payload. It also lets `resource` use the same field (D-39), so there is one way to reach what a disposable wrapper holds.

| Question | Asked | Recommended answer (not decided unless marked DECIDED) |
|---|---|---|
| Q-U-RB-01 | `lease.value` or `lease.deps`? | `lease.value`. |

### D-17 Product name and npm scope

**Status:** PARTLY DECIDED: Partly decided by the user, 29 Nov 2026 (10:21): the npm scope is `@better-effect/*` (option b, written everywhere). Still open: the product name (Q-P04-01).

- **User-owned:** yes (H1 §6.7; G0 agenda item 2; R1 RISK-06)
- **Context:** "better-effect" is a working name; R1 RISK-06 says it invites trademark questions and reads as built on Effect, which ST-46 bans. The whole conversion writes `@better-effect/*`; the Drive copies of G1, G2, G0 and D1 write `@better-effect/*`. The codemod and the docs must emit one scope.
- **Covers:** Q-P04-01, Q-RB-04, Q-U-ROW-09. Open ledger rows: 1 (P04 ×1). Open behaviour statements: 0. Source rows that mention these questions: 5.
- **Depends on:** nothing
- **Blocks:** First publish to npm and JSR; `@better-effect/codemod` output; site wordmark and "Brand" page; D-19; D-20; D-26

| Option | What it is | Consequences (API, docs, risk) |
|---|---|---|
| a | Choose the neutral name now; scope becomes `@<name>/*`; one rename pass over docs and corpus | API: package names final early. Docs: one global replace. Risk: none technical; needs the name. |
| b (recommended) | Keep `@better-effect/*` as the single written placeholder in every doc until the name is chosen, and choose the name before the first npm or JSR publish; the site ships a text wordmark, no logo | API: placeholder scope, one later rename. Docs: G0, G1, G2 and D1 switch to `@better-effect/*` now. Risk: `@better-effect` may not be obtainable as a real scope (not verified), so it must be treated as a placeholder only. |
| c | Publish as "better-effect" | API: `@better-effect/*`. Docs: corpus rewrite to the long scope. Risk: RISK-06 stays open; the name contradicts ST-46 for Zephyr readers. |

**DECIDED (user):** Partly decided by the user, 29 Nov 2026 (10:21): the npm scope is `@better-effect/*` (option b, written everywhere). Still open: the product name (Q-P04-01).

**Recommended: option b** (recommended, not decided). The name is yours to choose and nothing technical waits on it except publishing. One placeholder across all documents removes today's two-scope inconsistency at the lowest cost (four design docs change; 383 conversion files do not). The "Brand" page stays unwritten until the name exists.

| Question | Asked | Recommended answer (not decided unless marked DECIDED) |
|---|---|---|
| Q-P04-01 | Which neutral name, and does the site ship with a text wordmark meanwhile? | Name: yours to choose (no recommendation). Meanwhile: text wordmark, no logo. |
| Q-RB-04 | `@better-effect/*` or `@better-effect/*` in docs and codemod? | DECIDED. Decided by the user, 29 Nov 2026: `@better-effect/*` is the one written scope in every document, the codemod output and the lint rule prefix. (Was recommended: `@better-effect/*` as the single placeholder everywhere until the name is chosen.) |
| Q-U-ROW-09 | Site page "Brand". | Keep open; write it only after the name is chosen. |

<details><summary>Ledger rows (1)</summary>

`P04:11` web:pages/brand-assets.astro

</details>

### D-18 Licence (C-08)

**Status:** DECIDED (DL-38): Decided by the user, 29 Nov 2026 evening (DL-38): MIT licence, recorded as an explicit exception to Zephyr ST-24.

- **User-owned:** yes (H1 §6.7; G0 agenda item 1; G1 C-08)
- **Context:** G1 C-08 is open: MIT for adoption reach, or ST-24 Package licence (PolyForm Noncommercial plus commercial). The two empty GitHub repositories already carry an MIT LICENSE file. The project's own rule for third-party picks allows only permissive licences. No Q-id was assigned; this comes from G0 and H1.
- **Covers:** no Q-id (carried from G0 and H1). Open ledger rows: 0. Open behaviour statements: 0. Source rows that mention these questions: 0.
- **Depends on:** nothing
- **Blocks:** First publish; repository LICENSE and package.json `license` fields; G1 C-08; site footer and Privacy page operator line (D-19)

| Option | What it is | Consequences (API, docs, risk) |
|---|---|---|
| a (recommended) | MIT | API: none. Docs: C-08 closed; "Use these instead" lists and our own licence follow the same rule. Risk: no licence lever for monetisation; none for adoption. |
| b | Apache-2.0 | API: none. Docs: NOTICE file. Risk: slightly more ceremony; adds an explicit patent grant. |
| c | ST-24 (PolyForm Noncommercial plus a commercial licence) | API: none. Docs: a licensing page and a sales path. Risk: most companies cannot adopt a noncommercial library; contradicts QG-03 Interoperability and incremental adoption and QG-04 Ejectable, and makes better-effect fail the licence test it applies to its own dependencies. |

**DECIDED (user):** Decided by the user, 29 Nov 2026 evening (DL-38): MIT licence, recorded as an explicit exception to Zephyr ST-24.

**Recommended: option a** (recommended, not decided). The library's whole case is "adopt one function, leave any time" (QG-03, QG-04). A noncommercial licence stops that at the first legal review, and it would be odd to require permissive licences from every dependency while not offering one. MIT matches the ecosystem it sits in and the LICENSE files already in the repositories. This is a recommendation on fit with the stated goals, not legal advice; Apache-2.0 is the alternative if a patent grant matters.

### D-19 Site platform: generator, hosting, operator, docs versioning

**Status:** open (recommended option below, not decided)

- **User-owned:** yes (registry group "site" (user-owned in text))
- **Context:** P04 converted the 53 site-shell pages and assumed Astro with Starlight, a static host and no request-time routes. G2 §7 publishes `api-manifest.json` and `llms.txt` per minor version (CC-12 AI readiness). The privacy and conduct pages need a named operator and contact.
- **Covers:** Q-P04-02, Q-P04-03, Q-P04-07, Q-P04-08. Open ledger rows: 0. Open behaviour statements: 0. Source rows that mention these questions: 7.
- **Depends on:** D-17, D-18
- **Blocks:** `better-effect/website` repository bootstrap; Privacy and "Community and support" pages; D-60

| Option | What it is | Consequences (API, docs, risk) |
|---|---|---|
| a (recommended) | Astro + Starlight, hosted on Zephyr Cloud, one "latest" docs set until 1.0 and then one per major; operator = the entity that owns the npm scope | API: none. Docs: P04 assumptions stand. Risk: Starlight plugin churn; none structural. |
| b | Same generator, hosted on GitHub Pages or Cloudflare Pages | API: none. Docs: same. Risk: misses the chance to run the company's own deploy product on a public site. |
| c | VitePress or another generator | API: none. Docs: P04 page templates need re-mapping. Risk: rework for no stated gain. |

**Recommended: option a** (recommended, not decided). The P04 conversion already fits Starlight (sidebar, search, TypeDoc and llms.txt plugins), and the site is fully static, so the host is a free choice; using Zephyr Cloud makes the docs site a public example of the product. Per-major docs sets match "core frozen at 1.0" (CC-11 Stability and versioning), while the manifest and `llms.txt` stay per minor as files. The operator and contact address depend on which legal entity publishes, which only you can name.

| Question | Asked | Recommended answer (not decided unless marked DECIDED) |
|---|---|---|
| Q-P04-02 | Site generator? | Astro + Starlight (as assumed in P04). |
| Q-P04-03 | Hosting? | Zephyr Cloud; any static host works. |
| Q-P04-07 | Which entity and address handle conduct and privacy reports? | The entity that owns the npm scope and repositories; the name and address are yours to supply. |
| Q-P04-08 | Docs versioning? | One "latest" set until 1.0, then one per major; `api-manifest.json` and `llms.txt` per minor. |

### D-20 Site channels: blog, changelog name, playground, podcast, feed

**Status:** open (recommended option below, not decided)

- **User-owned:** yes (registry group "site"; sameAs group "playground")
- **Context:** P06 mapped 241 of 256 blog posts to release notes generated by changesets under the page name "Changelog"; P04 named the same thing "Releases and notes". Six of the eight open page rows depend on whether a blog, a playground and a podcast exist. Q-P04-05 and Q-P06-02 are the same question (sameAs group).
- **Covers:** Q-P04-04, Q-P04-05, Q-P06-02, Q-P04-06, Q-RB-03, Q-U-P02-23, Q-U-ROW-07, Q-U-ROW-08, Q-U-ROW-10, Q-U-ROW-11, Q-U-ROW-12. Same question, counted once: Q-P04-05 = Q-P06-02. Open ledger rows: 6 (P04 ×5, P06 ×1). Open behaviour statements: 0. Source rows that mention these questions: 64.
- **Depends on:** D-17, D-19
- **Blocks:** Site sidebar and page list (`reconcile/pages.json` canonical names); 6 open page rows; D-59 release flow

| Option | What it is | Consequences (API, docs, risk) |
|---|---|---|
| a (recommended) | Lean launch: no blog, no podcast; one generated page "Changelog" (alias "Releases and notes"); the GitHub releases Atom feed instead of our own RSS; playground = a link to an online TypeScript sandbox template plus an `examples/` folder | API: none. Docs: the 6 open page rows of this decision resolve to platform-note or keep. Risk: no channel for design notes until a blog exists. |
| b | Blog from day one (release notes plus design notes), own RSS, hosted playground | API: none. Docs: three more page templates and a content cadence to keep. Risk: an empty blog reads worse than none; a hosted playground is a product to maintain. |
| c | Option a now, with a "Design notes" docs section fed from D1 Decision log entries | API: none. Docs: one generated section. Risk: small. |

**Recommended: option a** (recommended, not decided). Everything users need at launch is generated: the changelog from changesets and the feed from GitHub releases. Sources run with no build and no dependencies, so a sandbox link is a complete playground. A blog and a podcast are commitments, not pages; they can be added when there is something to say (R2 F-09 is about support channels, which "Community and support" covers). Option c is a cheap later step.

| Question | Asked | Recommended answer (not decided unless marked DECIDED) |
|---|---|---|
| Q-P04-04 | Run a blog? | No blog at launch; "Changelog" generated from changesets. |
| Q-RB-03 | Page name "Changelog" or "Releases and notes"? | "Changelog", with "Releases and notes" as an alias. |
| Q-P04-05 | Host a playground or link out? (same as Q-P06-02) | Link out to a sandbox template and keep an `examples/` folder. |
| Q-P06-02 | Playground page for blog posts that had one. | Same as Q-P04-05. |
| Q-U-P02-23 | Browser playground for the docs? | Same as Q-P04-05. |
| Q-P04-06 | Podcast or video series? | No. |
| Q-U-ROW-07 | Blog post template page. | platform-note pointing to "Changelog"; no post template. |
| Q-U-ROW-08 | Blog index page. | platform-note pointing to "Changelog" and GitHub Releases. |
| Q-U-ROW-10 | Page "Playground and examples". | keep, as a links page (sandbox template, `examples/`). |
| Q-U-ROW-11 | Podcast section in "Community and support". | platform-note: no podcast. |
| Q-U-ROW-12 | Site feed. | platform-note: the GitHub releases Atom feed. |

<details><summary>Ledger rows (6)</summary>

`P04:9` web:pages/blog/[...slug].astro; `P04:10` web:pages/blog/index.astro; `P04:32` web:pages/play.astro; `P04:34` web:pages/podcast/index.astro; `P04:37` web:pages/rss.xml.ts; `P06:101` web:content/blog/releases/playground.mdx

</details>

### D-21 Duration inputs: milliseconds only?

**Status:** DECIDED (DL-111): Decided by the user, 1 Dec 2026 (DL-111): durations are millisecond numbers only; lint flags suspiciously small literals; migration converts Effect durations to numbers.

- **User-owned:** yes (Q-C08-06 marked user-owned; CONVENTIONS marks Q-P01-05 user-owned)
- **Context:** CONVENTIONS already says "durations ms". Numbers keep types shallow and the core tiny (QG-05, QG-08) but invite unit mistakes such as `timeout(op, 30)`. `Temporal.Duration` reads better but is not available on every target (D-13) and is not in C-03's primitive list.
- **Covers:** Q-C08-06, Q-P01-05. Open ledger rows: 1 (C08 ×1). Open behaviour statements: 0. Source rows that mention these questions: 4.
- **Depends on:** D-13
- **Blocks:** Every `@better-effect/*` API spec §3 time options; `@better-effect/lint` rule list (D-37); `@better-effect/config` duration recipe (D-51)

| Option | What it is | Consequences (API, docs, risk) |
|---|---|---|
| a (recommended) | Millisecond numbers only; a lint rule flags suspiciously small literals; docs show `5 * 60_000` and, as an optional spelling, `Temporal.Duration.from(…).total('milliseconds')` | API: nothing. Docs: one rule. Risk: unit mistakes remain possible. |
| b | Also accept `Temporal.Duration` and ISO strings | API: every time option becomes a union. Docs: nicer examples. Risk: type and byte cost in core; ties signatures to a global that targets may lack. |
| c | Numbers only, plus tiny helpers `seconds(n)` and `minutes(n)` | API: two or more exports. Docs: readable. Risk: helpers for multiplication count against QG-01. |

**DECIDED (user):** Decided by the user, 1 Dec 2026 (DL-111): durations are millisecond numbers only; lint flags suspiciously small literals; migration converts Effect durations to numbers.

**Recommended: option a** (recommended, not decided). One unit, one type, no parsing in the core (QG-08, C-03). The unit mistake is real but cheap to catch with a lint rule and option names that carry the unit where it is ambiguous (`windowMs`, `idleTtl` documented as ms). Strings like "5 seconds" are not accepted anywhere.

| Question | Asked | Recommended answer (not decided unless marked DECIDED) |
|---|---|---|
| Q-C08-06 | Milliseconds only, or also `Temporal.Duration` and ISO strings? | Milliseconds only. |
| Q-P01-05 | Same question from the duration page. | Same: numbers only; strings are not accepted. |

<details><summary>Ledger rows (1)</summary>

`C08:998` effect/Duration#Input

</details>

### D-22 Resilience scope of @better-effect/schedule: cron, circuit breaker, …

**Status:** DECIDED (DL-73, DL-81, DL-82, DL-86, DL-89, DL-101, DL-88): Decided by the user, 30 Nov 2026 (DL-73 breaker and cron; DL-81 rate limiter and DL-82 library picks, late afternoon; details 1 Dec: DL-86, DL-89, DL-101): circuit breaker = our own small clean-room breaker in `@better-effect/schedule` (closed / open / half-open, one trial call, pluggable store with memory default, typed rejection, named default constants); library recipes under "Use these instead" (which libraries: none for now, DL-82: recipe packages cover only what Effect provides, so no `cockatiel` or `opossum` recipe; shared state comes from the Redis store recipe). Effect does ship a keyed `CircuitBreaker` (experimental, since 4.0.7) and `HttpClient.withCircuitBreaker`. Cron: platform scheduler plus a cron library (as recommended). Rate limiter: decided 30 Nov late afternoon (DL-81): same pattern as the breaker; our own limiter in `@better-effect/schedule` with an in-memory store by default, token bucket by default, fails at once with a typed error when a key is over its limit (error shape decided 1 Dec: flat `RateLimitExceeded`, DL-86), waiting opt-in and stopped by the `AbortSignal`; Redis recipe package for limits shared across processes; lint: `no-mixed-rate-limiters` (DL-88); migration writes `algorithm: "fixed-window"`, Effect's default (DV-40).

- **User-owned:** yes (Q-C08-08 marked user-owned; G0 agenda item 6 (circuit breaker) is a voice question)
- **Context:** G2 §5.1 gives `@better-effect/schedule` `retry`, `repeat` and policies. Upstream also ships cron schedules, a circuit breaker and a rate limiter (the last two with shared stores); 45 open rows hang on these three questions. CC-02 cites PT-23 Timeouts and circuit breakers, and G0 notes that Zephyr R6 made the circuit breaker a guideline, not a rule. C25 recorded sub-questions (keys, shared store, trip rules, wait vs fail) that only matter if we ship one.
- **Covers:** Q-C08-08, Q-C22-02, Q-C22-03, Q-B-coreother02-03. Open ledger rows: 45 (C08 ×1, C11 ×1, C22 ×5, C25 ×38). Open behaviour statements: 32. Source rows that mention these questions: 49.
- **Depends on:** nothing
- **Blocks:** `@better-effect/schedule` API spec §1 scope; 45 open rows (CircuitBreaker, RateLimiter, Cron modules); "Retry and repeat" page; G0 agenda item 6

| Option | What it is | Consequences (API, docs, risk) |
|---|---|---|
| a (recommended) | Ship none of the three. Cron comes from the platform scheduler plus a cron library; breaker and rate limiter are recipes over the picked libraries, with the failure tags `CircuitOpen` and `RateLimitExceeded { key, retryAfterMs }` defined on the docs page | API: nothing. Docs: three recipe sections on "Retry and repeat". Risk: no typed breaker out of the box; each app copies about twenty lines. |
| b | Ship an in-process `breaker(op, …)` and `rateLimit(op, …)` in `@better-effect/schedule`; cron stays out | API: two exports plus their option types and failure classes; the C25 sub-questions must be answered. Docs: full pages. Risk: shared-state variants (several processes, one circuit) are where the real demand is and where the complexity lives. |
| c | Ship only a cron-driven `repeat` policy that takes a "next occurrence" function | API: one policy. Docs: small. Risk: Lambda and Workers already get cron from the platform, so the main targets do not need it. |

**DECIDED (user):** Decided by the user, 30 Nov 2026 (DL-73 breaker and cron; DL-81 rate limiter and DL-82 library picks, late afternoon; details 1 Dec: DL-86, DL-89, DL-101): circuit breaker = our own small clean-room breaker in `@better-effect/schedule` (closed / open / half-open, one trial call, pluggable store with memory default, typed rejection, named default constants); library recipes under "Use these instead" (which libraries: none for now, DL-82: recipe packages cover only what Effect provides, so no `cockatiel` or `opossum` recipe; shared state comes from the Redis store recipe). Effect does ship a keyed `CircuitBreaker` (experimental, since 4.0.7) and `HttpClient.withCircuitBreaker`. Cron: platform scheduler plus a cron library (as recommended). Rate limiter: decided 30 Nov late afternoon (DL-81): same pattern as the breaker; our own limiter in `@better-effect/schedule` with an in-memory store by default, token bucket by default, fails at once with a typed error when a key is over its limit (error shape decided 1 Dec: flat `RateLimitExceeded`, DL-86), waiting opt-in and stopped by the `AbortSignal`; Redis recipe package for limits shared across processes; lint: `no-mixed-rate-limiters` (DL-88); migration writes `algorithm: "fixed-window"`, Effect's default (DV-40).

**Recommended: option a** (recommended, not decided). None of the three is needed by the pilot (R3) or by the first worker, the main targets schedule with the platform, and R6 downgraded the breaker to a guideline. A good breaker or limiter is mostly its shared store, which is library territory (PT-31 Native first, DL-05). Defining the two failure tags in the docs keeps apps consistent without owning the machinery. Revisit option b when a Zephyr service needs an in-process breaker.

| Question | Asked | Recommended answer (not decided unless marked DECIDED) |
|---|---|---|
| Q-C08-08 | Cron policy in `@better-effect/schedule`? | No. Platform scheduler plus a cron library. |
| Q-C22-02 | Circuit breaker for ops: ship or recipe? | DECIDED. Decided by the user, 30 Nov 2026 (DL-73): ship our own breaker in `@better-effect/schedule`; library breakers are recipes for shared stores and dashboards; lint `no-mixed-breakers` flags a project that uses both. (Was recommended: Recipe over the picked breaker library; `CircuitOpen` tag defined in docs. The C25 sub-questions do not arise.) |
| Q-C22-03 | Rate limiter for ops: ship or recipe? | DECIDED. Decided by the user, 30 Nov 2026 (DL-81): ship our own limiter in `@better-effect/schedule` (token bucket, memory store, fails at once by default, waiting opt-in); Redis recipe package for shared limits; one limiter library per project (lint). (Was recommended: Recipe (in-process throttle or a shared limiter library); `RateLimitExceeded` tag defined in docs.) |
| Q-B-coreother02-03 | A cron expression that can never match: `undefined`, typed failure or throw? | Whatever the chosen cron library does; the docs recipe returns `undefined` and stops the repeat. |

<details><summary>Ledger rows (45)</summary>

`C08:848` effect/Cron#Cron; `C11:240` effect/Schedule#cron; `C22:153` effect/http/HttpClient#WithRateLimiter; `C22:154` effect/http/HttpClient#withRateLimiter; `C22:155` effect/http/HttpClient#WithCircuitBreaker; `C22:156` effect/http/HttpClient#withCircuitBreaker; `C22:157` effect/http/HttpClient#circuitBreakerClassifier; `C25:1` effect/persistence/CircuitBreaker; `C25:4` effect/persistence/CircuitBreaker#CircuitBreaker; `C25:6` effect/persistence/CircuitBreaker#make; `C25:8` effect/persistence/CircuitBreaker#TripPolicy; `C25:9` effect/persistence/CircuitBreaker#consecutive; `C25:10` effect/persistence/CircuitBreaker#rate; `C25:11` effect/persistence/CircuitBreaker#Classifier; `C25:12` effect/persistence/CircuitBreaker#Outcome; `C25:14` effect/persistence/CircuitBreaker#success; `C25:15` effect/persistence/CircuitBreaker#ignored; `C25:16` effect/persistence/CircuitBreaker#failure; `C25:17` effect/persistence/CircuitBreaker#State; `C25:18` effect/persistence/CircuitBreaker#Transition; `C25:19` effect/persistence/CircuitBreaker#CircuitOpen; `C25:20` effect/persistence/CircuitBreaker#CircuitHalfOpen; `C25:21` effect/persistence/CircuitBreaker#CircuitBreakerStoreError; `C25:27` effect/persistence/CircuitBreaker#CircuitBreakerStore; `C25:28` effect/persistence/CircuitBreaker#Admission; `C25:29` effect/persistence/CircuitBreaker#layerStoreMemory; `C25:30` effect/persistence/CircuitBreaker#layerStoreRedis; `C25:31` effect/persistence/CircuitBreaker#layerStoreRedisConfig; `C25:33` effect/persistence/index#CircuitBreaker; `C25:39` effect/persistence/index#RateLimiter; `C25:114` effect/persistence/RateLimiter; `C25:117` effect/persistence/RateLimiter#RateLimiter; `C25:119` effect/persistence/RateLimiter#make; `C25:121` effect/persistence/RateLimiter#makeWithRateLimiter; `C25:122` effect/persistence/RateLimiter#sleep; `C25:125` effect/persistence/RateLimiter#RateLimitExceeded; `C25:126` effect/persistence/RateLimiter#RateLimitStoreError; `C25:130` effect/persistence/RateLimiter#ConsumeResult; `C25:131` effect/persistence/RateLimiter#AdaptivePhase; `C25:132` effect/persistence/RateLimiter#AdaptiveConsumeOptions; `C25:133` effect/persistence/RateLimiter#AdaptiveConsumeResult; `C25:134` effect/persistence/RateLimiter#AdaptiveFeedbackOptions; `C25:135` effect/persistence/RateLimiter#RateLimiterStore; `C25:136` effect/persistence/RateLimiter#makeMemoryStore; `C25:138` effect/persistence/RateLimiter#makeStoreRedis

</details>

### D-23 memo: handle inspection, persistent store, and a key-value port type

**Status:** DECIDED (DL-112): Decided by the user, 1 Dec 2026 (DL-112): memo handle = `size`, `has`, `invalidate`, `invalidateIf(fn)`, `invalidateAll`; no key listing; one store interface `get` / `set` / `delete` shared with breaker and limiter.

- **User-owned:** yes (Q-C08-09, Q-C11-03 and Q-C25-01 marked user-owned)
- **Context:** `memo(op, { key, ttl(result), shareInFlight, capacity })` is in G2 (B-02); the handle `invalidate`/`clear`/`refresh`/`peek`/`set` is accepted as N-C08-01 but not in G2. Upstream also offers cache inspection and a persisted cache over a key-value store; 20 open rows depend on these. C25 assumed an app-owned `Kv { get, set(key, value, ttlMs?), delete }` port.
- **Covers:** Q-C08-09, Q-P01-03, Q-C11-03, Q-C25-01. Open ledger rows: 20 (C08 ×5, C11 ×8, C25 ×7). Open behaviour statements: 5. Source rows that mention these questions: 39.
- **Depends on:** D-24
- **Blocks:** `@better-effect/cache` API spec (`MemoHandle`, `Kv`, `store`); 20 open rows (Cache, PersistedCache, KeyValueStore); D-49

| Option | What it is | Consequences (API, docs, risk) |
|---|---|---|
| a (recommended) | Handle gains `size` and `has(key)` only; no key iteration. `@better-effect/cache` exports one type-only `Kv` port (structurally compatible with common key-value clients); `memo` accepts `store: Kv` as a beta option after D-24 defines how values and failures serialise | API: two handle members, one type, one beta option. Docs: PersistedCache rows point to `store`. Risk: serialisation rules must exist before `store` is stable. |
| b | Handle stays at N-C08-01; no store, no port: persistence is written in the loader by hand | API: nothing. Docs: 20 rows show the hand-written pattern. Risk: every app re-invents a two-tier cache; no shared port type across packages. |
| c | Full inspection (`keys()`, `entries()`) and a stable `store` in 1.0 | API: larger handle. Docs: more. Risk: iteration leaks keys and pins memory; the store contract is frozen before D-24 is settled. |

**DECIDED (user):** Decided by the user, 1 Dec 2026 (DL-112): memo handle = `size`, `has`, `invalidate`, `invalidateIf(fn)`, `invalidateAll`; no key listing; one store interface `get` / `set` / `delete` shared with breaker and limiter.

**Recommended: option a** (recommended, not decided). `size` and `has` are what metrics and tests ask for and cost nothing; iterating keys is how caches leak. A single exported port type costs zero bytes and stops three packages from each inventing their own key-value shape. The `store` option is worth having (a warm container plus a shared tier is a common need) but it should not be stable until D-24 says how a failure crosses a process boundary.

| Question | Asked | Recommended answer (not decided unless marked DECIDED) |
|---|---|---|
| Q-C08-09 | Expose `size` (and inspection) on the memo handle? | `size` and `has(key)`; no iteration. |
| Q-P01-03 | Should the handle offer `has`, `size`, `keys()`? | `has` and `size` yes, `keys()` no. |
| Q-C11-03 | Persistent backing store for `memo`? | Yes as a beta option `store: Kv`; stable after D-24. |
| Q-C25-01 | Export a general key-value port type? | Yes: one type-only `Kv` in `@better-effect/cache`, the same type `memo` accepts. |

<details><summary>Ledger rows (20)</summary>

`C08:359` effect/Cache#has; `C08:364` effect/Cache#size; `C08:365` effect/Cache#keys; `C08:366` effect/Cache#values; `C08:367` effect/Cache#entries; `C11:152` effect/RequestResolver#persisted; `C11:291` effect/ScopedCache#getOption; `C11:292` effect/ScopedCache#getSuccess; `C11:294` effect/ScopedCache#has; `C11:299` effect/ScopedCache#size; `C11:300` effect/ScopedCache#keys; `C11:301` effect/ScopedCache#values; `C11:302` effect/ScopedCache#entries; `C25:36` effect/persistence/index#PersistedCache; `C25:43` effect/persistence/KeyValueStore#KeyValueStore; `C25:74` effect/persistence/PersistedCache; `C25:75` effect/persistence/PersistedCache#PersistedCache; `C25:76` effect/persistence/PersistedCache#make; `C25:98` effect/persistence/Persistence#Persistence; `C25:101` effect/persistence/Persistence#BackingPersistenceStore

</details>

### D-24 Failures that cross a process boundary (schema-backed Tagged)

**Status:** DECIDED (DL-115, DL-123): Decided by the user, 1 Dec 2026 (DL-115): errors serialize as `{ name, ...fields }`; no stack (dev-only opt-in, never in production) and no cause over the wire; the trace id travels instead; the receiving side decodes with a Zod schema per error class; migrated apps keep `_tag` (`@deprecated` mapping). `Tagged` is renamed `NamedError` (DL-123).

- **User-owned:** yes (Q-C11-09 marked user-owned)
- **Context:** Upstream has an error class that validates its fields and serialises through a schema. `Tagged` in core does neither. Failures cross a boundary in RPC responses, persisted caches, streamed UI responses, MCP tool results and worker messages; 13 open rows and 27 source rows wait on this. Standard Schema cannot be introspected, so a validator-neutral derived class is not possible (C18 convention).
- **Covers:** Q-C11-09, Q-U-P03-05. Open ledger rows: 13 (C07 ×3, C11 ×2, C22 ×1, C25 ×3, C29 ×1, C30 ×3). Open behaviour statements: 7. Source rows that mention these questions: 28.
- **Depends on:** D-07
- **Blocks:** `@better-effect/core` API spec (`Tagged` serialisation rule); `@better-effect/adapter-orpc` error mapping; `memo` `store` (D-23); `@better-effect/adapter-ai` and MCP tool results (D-58); 13 open rows

| Option | What it is | Consequences (API, docs, risk) |
|---|---|---|
| a (recommended) | Fixed wire shape, hand-written schema. Every `Tagged` instance serialises as plain `{ _tag, ...fields }` (no `cause`, no stack) through a `toJSON` defined in core; the receiving side validates with a hand-written variant schema and rebuilds the class with a documented three-line pattern | API: one behaviour on `Tagged`; no new export. Docs: one section "Failures on the wire" in "Errors". Risk: class and wire schema are written twice and can drift. |
| b | A helper in `@better-effect/schema`: `taggedSchema('NotFound', fieldsSchema)` returns a class that validates on construction plus its wire schema | API: one export; `Tagged` gains a schema-backed twin. Docs: two ways to declare an error. Risk: two error bases (DL-04); construction can now fail. |
| c | Nothing defined; each integration decides its own wire form | API: none. Docs: per integration. Risk: five incompatible encodings of the same failure. |

**DECIDED (user):** Decided by the user, 1 Dec 2026 (DL-115): errors serialize as `{ name, ...fields }`; no stack (dev-only opt-in, never in production) and no cause over the wire; the trace id travels instead; the receiving side decodes with a Zod schema per error class; migrated apps keep `_tag` (`@deprecated` mapping). `Tagged` is renamed `NamedError` (DL-123).

**Recommended: option a** (recommended, not decided). The important thing is that one wire shape exists and never leaks `cause` or stacks; that is a property of `Tagged`, not a new API. Writing the variant schema by hand is a few lines per boundary and keeps one way to declare an error (DL-04, CC-01 Errors). Option b can be revisited when validators expose enough structure to derive it safely.

| Question | Asked | Recommended answer (not decided unless marked DECIDED) |
|---|---|---|
| Q-C11-09 | Schema-backed `Tagged` for cross-process errors? | No second base class. `Tagged` serialises as `{ _tag, ...fields }` without `cause`; the receiver validates with a hand-written variant schema. |
| Q-U-P03-05 | Is a schema-described error needed? | Same answer: a fixed wire shape and a documented rebuild pattern, no helper in 1.0. |

<details><summary>Ledger rows (13)</summary>

`C07:65` effect/ai/AiError#AiErrorReason; `C07:67` effect/ai/AiError#AiErrorEncoded; `C07:776` effect/ai/McpClientError#McpClientErrorReason; `C11:1159` effect/Schema#Error; `C11:1160` effect/Schema#TaggedError; `C22:185` effect/http/HttpClientError#HttpClientErrorSchema; `C25:23` effect/persistence/CircuitBreaker#CircuitBreakerErrorReason; `C25:71` effect/persistence/Persistable#exitSchema; `C25:128` effect/persistence/RateLimiter#RateLimiterErrorReason; `C29:56` effect/sql/SqlError#SqlErrorReason; `C30:239` effect/socket/DatagramSocket#DatagramSocketErrorReason; `C30:270` effect/socket/Socket#SocketErrorReason; `C30:373` effect/workers/WorkerError#WorkerErrorReason

</details>

### D-25 runMain: one entry point, exit codes, and who flushes telemetry

**Status:** DECIDED (DL-44, DL-55): Decided by the user, 29 Nov 2026 (DL-44, DL-55): one process-main recipe for Node, Bun and Deno (no package); its shutdown callback is `onShutdown`; it uses `wire(map, { eager: true })` and an `abandonAfter` bound at shutdown.

- **User-owned:** yes (Q-C33-01 and Q-C24-01 marked user-owned)
- **Context:** `runMain` is accepted from the pages as the only thing left of the runtime packages, in a proposed `@better-effect/adapter-node` that G2 does not list. Bun and Deno expose the same process signals. Buffered telemetry is lost if the process ends before a flush, and serverless runtimes need a flush per invocation (C24).
- **Covers:** Q-C33-01, Q-C24-01, Q-U-P02-26, Q-U-P02-27, Q-B-coreconc02-09. Open ledger rows: 1 (C24 ×1). Open behaviour statements: 3. Source rows that mention these questions: 43.
- **Depends on:** D-13, D-14
- **Blocks:** `@better-effect/adapter-node` API spec; G2 §5.1 and §7; 23 source rows on runtime `runMain`; D-44; D-05

| Option | What it is | Consequences (API, docs, risk) |
|---|---|---|
| a (recommended) | One `runMain` in `@better-effect/adapter-node`, tested in CI on Node, Bun and Deno. Options: `{ exitCode?: (outcome) => number, onExit?: () => Promise<void> }`. Defaults: 0 for ok, 1 for failure or defect, 128 + signal number when aborted by a signal. Telemetry flush is the app's `onExit: () => sdk.shutdown()`; the Lambda and Workers integrations flush per invocation through the host's `waitUntil` | API: one function, two options, in one package. Docs: one page "Running ops". Risk: the package name says "node" while serving three runtimes. |
| b | Same function in a runtime-neutral package (`@better-effect/main`) | API: a new package name. Docs: same. Risk: one more package for one function. |
| c | Node only; Bun and Deno users copy six lines | API: smallest. Docs: two recipes. Risk: three slightly different shutdown behaviours in the wild. |

**DECIDED (user):** Decided by the user, 29 Nov 2026 (DL-44, DL-55): one process-main recipe for Node, Bun and Deno (no package); its shutdown callback is `onShutdown`; it uses `wire(map, { eager: true })` and an `abandonAfter` bound at shutdown.

**Recommended: option a** (recommended, not decided). The three runtimes share the `process` signal surface, so one tested function is cheaper than three recipes (CC-16 Integration conformance gives it a suite). `@better-effect/otel` exports no flush helper: the OpenTelemetry SDK already has `shutdown()` and `forceFlush()`, and `onExit` is where the app calls them (DL-03). Exit codes are mapped at the edge by a function, not carried on errors (D-35).

| Question | Asked | Recommended answer (not decided unless marked DECIDED) |
|---|---|---|
| Q-C33-01 | Is `runMain` the single entry point for Node, Bun and Deno, and does the package keep its name? | Yes and yes: `@better-effect/adapter-node`, CI on all three. |
| Q-C24-01 | Who flushes telemetry at exit and per invocation? | The app, through `runMain`'s `onExit`; Lambda and Workers integrations flush per invocation. |
| Q-U-P02-26 | `runMain` option names and exit codes? | `{ exitCode?, onExit? }`; 0 ok, 1 failure or defect, 128 + signal on abort. |
| Q-U-P02-27 | Node-only or runtime-neutral? | One function for Node, Bun and Deno, in `@better-effect/adapter-node`. |
| Q-B-coreconc02-09 | On shutdown, who aborts in-flight runs, and does handle disposal wait for leases? | `runMain` aborts the root signal, awaits the runs, then disposes deps; handle disposal waits for outstanding leases up to a named deadline. |

<details><summary>Ledger rows (1)</summary>

`C24:17` effect/observability/OtlpExporter#Flusher

</details>

### D-26 Package export style and subpath naming

**Status:** DECIDED (DL-30): Decided by the user, 29 Nov 2026 (DL-30): separate `@better-effect/*` packages plus the umbrella `@better-effect/kit` with subpath exports, no barrel file.

- **User-owned:** yes (Q-C40-04 marked user-owned)
- **Context:** C-06 requires ESM only, `sideEffects: false` and per-function entry points. Upstream uses generated namespace barrels (`Effect.map`, `Array.map`). CC-08 Naming bans data-first/data-last pairs and Scala vocabulary; QG-07 wants guessable imports. 38 source rows touch this.
- **Covers:** Q-C40-04, Q-U-P02-10. Open ledger rows: 1 (C40 ×1). Open behaviour statements: 0. Source rows that mention these questions: 39.
- **Depends on:** D-17
- **Blocks:** Every `@better-effect/*` package.json `exports` map; "Installation and imports" page; API manifest shape (D-60); `@better-effect/codemod` import rewriting

| Option | What it is | Consequences (API, docs, risk) |
|---|---|---|
| a (recommended) | Flat named exports from each package root plus one subpath per function (`@better-effect/core/recover`); no namespace objects | API: `import { recover } from '@better-effect/core'`. Docs: one import style. Risk: name collisions across packages must be avoided by design (see D-45 on `batch`). |
| b | Namespace barrels (`import { Op } from '@better-effect/core'; Op.recover(…)`) generated by a repo script | API: namespaced calls. Docs: familiar to upstream users. Risk: weaker tree-shaking in some bundlers; a generator to maintain; the look DL-04 moved away from. |
| c | Subpaths only, no root export | API: `import { recover } from '@better-effect/core/recover'`. Docs: long import lists. Risk: poor ergonomics and editor auto-import noise. |

**DECIDED (user):** Decided by the user, 29 Nov 2026 (DL-30): separate `@better-effect/*` packages plus the umbrella `@better-effect/kit` with subpath exports, no barrel file.

**Recommended: option a** (recommended, not decided). Flat named exports are what TypeScript developers and code models guess first (QG-01, QG-07), tree-shake everywhere, and need no generator. Subpaths exist for the byte-counting cases C-06 cares about. The subpath is the export name with no extra folder: `@better-effect/core/<export>`.

| Question | Asked | Recommended answer (not decided unless marked DECIDED) |
|---|---|---|
| Q-C40-04 | Namespace barrels, subpath exports or flat exports? | Flat named exports from the root plus per-function subpaths; no barrels, no generator. |
| Q-U-P02-10 | Exact subpath naming? | `@better-effect/<package>/<export>` (for example `@better-effect/core/recover`). |

<details><summary>Ledger rows (1)</summary>

`C40:69` tools/utils/Codegen#BarrelGenerator

</details>

### D-27 UI state: render-state type, invalidation hub, recommended libraries

**Status:** DECIDED (DL-116): Decided by the user, 1 Dec 2026 (DL-116): no UI state library; TanStack Query's result and `invalidateQueries`; fallback React hook and Angular `resource()` recipes; migration Atom → TanStack Query.

- **User-owned:** yes (Q-C26-02 and Q-C26-03 marked user-owned; C05 follows C26)
- **Context:** Reactivity and the atom bindings are out of scope with a one-line bridge to a query library (D-14). Upstream also has a render-state union and keyed invalidation; 5 open rows depend on them. G2 lists `@better-effect/adapter-react` with `useOp(op, deps)`.
- **Covers:** Q-C26-02, Q-C26-03, Q-C05-01, Q-C05-02. Open ledger rows: 5 (C26 ×5). Open behaviour statements: 1. Source rows that mention these questions: 15.
- **Depends on:** D-14
- **Blocks:** "UI state: bring a state library" page; `@better-effect/adapter-react` scope; 5 open rows (reactivity)

| Option | What it is | Consequences (API, docs, risk) |
|---|---|---|
| a (recommended) | Ship neither. The state library's own result object is the render state; invalidation is the query library's own; docs recommend one pair (a query library for server state, a small store for client state) and show narrowing by `_tag` at the error boundary | API: nothing. Docs: page "UI state: bring a state library". Risk: no shared render-state shape across hand-written stores. |
| b | Type-only `AsyncState<A, E>` in `@better-effect/core` with one constructor over a `settle` outcome | API: one type, one function in core. Docs: integrations share a shape. Risk: export budget (QG-01) for a UI concern in the core. |
| c | An `invalidation()` hub in `@better-effect/cache` wired to `memo` handles through tags | API: three or more exports. Docs: a new caching concept. Risk: re-implements what query libraries do well (RC-3). |

**DECIDED (user):** Decided by the user, 1 Dec 2026 (DL-116): no UI state library; TanStack Query's result and `invalidateQueries`; fallback React hook and Angular `resource()` recipes; migration Atom → TanStack Query.

**Recommended: option a** (recommended, not decided). UI state is the clearest "bring a library" area: the query libraries already own render state, deduplication and invalidation, and they accept a promise-returning function, which every op is (QG-03). The recommended pair is TanStack Query for server state and nanostores for client state because both work across React, Solid and Vue. For typed errors, narrowing by `_tag` at the boundary is the default; the app-wide `Register` declaration is shown as an option.

| Question | Asked | Recommended answer (not decided unless marked DECIDED) |
|---|---|---|
| Q-C26-02 | Export a framework-neutral `AsyncState<A, E>`? | No. A docs recipe; the state library's result object is the render state. |
| Q-C26-03 | Keyed invalidation hub in `@better-effect/cache`? | No. Use the query library's invalidation; server-side, compose `topic` with a re-run loop. |
| Q-C05-01 | One recommended library pair for the docs page? | TanStack Query plus nanostores; jotai listed as the React-only alternative. |
| Q-C05-02 | Typed errors in suspense and error boundaries? | Narrow by `_tag` at the boundary by default; show the app-wide `Register` declaration as an option. |

<details><summary>Ledger rows (5)</summary>

`C26:4` effect/reactivity/AsyncResult#AsyncResult; `C26:175` effect/reactivity/index#Reactivity; `C26:176` effect/reactivity/Reactivity; `C26:181` effect/reactivity/Reactivity#Reactivity; `C26:183` effect/reactivity/Reactivity#make

</details>

### D-28 AI extras: workload identity and decision-style APIs

**Status:** DECIDED (DL-117): Decided by the user, 1 Dec 2026 (DL-117): `workloadToken(…)` on `lazy()` in the matching AI recipe packages; decision-style calls behind an `experimental` subpath with a stability tag.

- **User-owned:** yes (Q-C03-01, Q-C04-03 and Q-C04-01 marked user-owned; sameAs group "workload identity")
- **Context:** Two provider packages upstream exchange a workload identity token for an API token; a third area offers "decide, classify, rate" calls that the underlying SDK marks experimental. QG-06 API stability is at risk if an integration wraps experimental calls. Q-C03-01 and Q-C04-03 are the same question (sameAs group, plus the C07 WorkloadIdentity row).
- **Covers:** Q-C03-01, Q-C04-03, Q-C04-01, Q-C07-08. Same question, counted once: Q-C03-01 = Q-C04-03. Open ledger rows: 4 (C03 ×1, C04 ×2, C07 ×1). Open behaviour statements: 1. Source rows that mention these questions: 27.
- **Depends on:** D-14
- **Blocks:** `@better-effect/adapter-ai` API spec §1 scope; 3 open rows (workload identity) and the Decision rows; AI docs page

| Option | What it is | Consequences (API, docs, risk) |
|---|---|---|
| a (recommended) | Recipes only. Token exchange is `lazy()` (N-C09-05) around a `fetch` POST, or the provider SDK's native credentials where they exist; decision-style calls are shown through `fromPromise` with `toAiFailure`; no `Decider` port | API: nothing. Docs: two recipe sections on the AI page. Risk: fifteen copied lines per app. |
| b | A shared `exchangeToken` helper and a `Decider` port type in `@better-effect/adapter-ai` | API: two exports. Docs: fuller. Risk: wraps unstable upstream surfaces; identity providers differ in details. |
| c | Wrap the experimental calls under `@better-effect/labs-ai` (DL-06) | API: a labs package. Docs: marked experimental. Risk: maintenance for APIs that may be renamed in a minor release. |

**DECIDED (user):** Decided by the user, 1 Dec 2026 (DL-117): `workloadToken(…)` on `lazy()` in the matching AI recipe packages; decision-style calls behind an `experimental` subpath with a stability tag.

**Recommended: option a** (recommended, not decided). Both needs are small and sit on moving ground. `lazy()` already provides the single shared exchange with refresh, so the recipe is short and correct. Keeping the integration's stable surface at six exports protects QG-06; a labs package can follow if the upstream APIs settle.

| Question | Asked | Recommended answer (not decided unless marked DECIDED) |
|---|---|---|
| Q-C03-01 | Anthropic workload identity: fetch + memo recipe or the SDK's native credentials? (same as Q-C04-03) | Use the SDK's native credentials where they exist; otherwise the `lazy()` + `fetch` recipe. No shared helper. |
| Q-C04-03 | OpenRouter workload identity and a shared `exchangeToken`? | Same as Q-C03-01: recipe, no shared helper. |
| Q-C04-01 | A better-effect `Decider` port? | No. An app-owned function per provider; out of scope with a recipe. |
| Q-C07-08 | Wrap experimental decision, extraction and approval APIs? | No wrapper; show `fromPromise(…, toAiFailure)`. |

<details><summary>Ledger rows (4)</summary>

`C03:162` ai/anthropic/AnthropicWorkloadIdentity#make; `C04:141` ai/openrouter/OpenRouterWorkloadIdentity#make; `C04:143` ai/openrouter/OpenRouterWorkloadIdentity; `C07:927` effect/ai/index#DecisionModel

</details>

### D-29 Tagged for non-errors, and a matchTag helper

**Status:** DECIDED (DL-118): Decided by the user, 1 Dec 2026 (DL-118): errors use `name`, data unions use `kind`; plain `switch` + `satisfies never`, no `matchTag`; mixed migrations map `_tag` ↔ `kind` with a `@deprecated` `z.codec` at the edge.

- **User-owned:** yes (CONVENTIONS (P01 re-check) marks Q-P01-01 and Q-P01-02 user-owned; the registry flag says not user-owned)
- **Context:** The conversion's convention is that data unions use a `kind` discriminant and `_tag` is reserved for `Tagged` failures. Upstream uses one tagged base for errors, events and commands, and ships a tag matcher.
- **Covers:** Q-P01-01, Q-P01-02. Open ledger rows: 0. Open behaviour statements: 0. Source rows that mention these questions: 2.
- **Depends on:** nothing
- **Blocks:** `@better-effect/core` API spec (`Tagged` contract); "Errors" page; `@better-effect/lint` `unique-tag` scope (D-37)

| Option | What it is | Consequences (API, docs, risk) |
|---|---|---|
| a (recommended) | `_tag` and `Tagged` are for failures only; data unions use `kind`; matching is `switch` with `satisfies never` | API: nothing. Docs: one rule in "Errors" and "Plain data: use the platform". Risk: none. |
| b | `Tagged` is the recommended base for any tagged value, and core exports `matchTag(value, { Tag: fn })` | API: one export; `Tagged` no longer means "failure". Docs: broader. Risk: `recover` and data matching blur; export budget (QG-01). |

**DECIDED (user):** Decided by the user, 1 Dec 2026 (DL-118): errors use `name`, data unions use `kind`; plain `switch` + `satisfies never`, no `matchTag`; mixed migrations map `_tag` ↔ `kind` with a `@deprecated` `z.codec` at the edge.

**Recommended: option a** (recommended, not decided). When `_tag` always means "a declared failure", `recover`, spans and lint rules can rely on it, and readers can tell a failure from data at a glance (CC-01 Errors, CC-08 Naming). `switch` with an exhaustiveness check is the platform's matcher and needs no export.

| Question | Asked | Recommended answer (not decided unless marked DECIDED) |
|---|---|---|
| Q-P01-01 | Is `Tagged` only for failures? | Yes. Data unions use `kind`. |
| Q-P01-02 | A core `matchTag` for non-error unions? | No. `switch` plus `satisfies never`. |

### D-30 Errors: always declared, or inferred for leaf ops?

**Status:** DECIDED (DL-119): Decided by the user, 1 Dec 2026 (DL-119): op errors always declared in 1.0; a quick-fix adds missing ones; inference revisited after the first user study.

- **User-owned:** yes (G0 agenda item 3; R1 RISK-01; D1 DL-02 option)
- **Context:** DL-02 declares error and dep sets and checks them at `use`. R1 RISK-01 warns that specs can feel like checked-exception boilerplate (R2 F-16) and names "optional inferred errors for leaf ops" as a mitigation. G2 BP-01 asks whether the "declare missing error or dep" quick-fix should be an S1 deliverable. No Q-id was assigned; the conversion did not need the answer.
- **Covers:** no Q-id (carried from G0 and H1). Open ledger rows: 0. Open behaviour statements: 0. Source rows that mention these questions: 0.
- **Depends on:** nothing
- **Blocks:** `@better-effect/core` API spec §3 (`op` typing); `@better-effect/lint` quick-fix scope; G0 agenda item 3

| Option | What it is | Consequences (API, docs, risk) |
|---|---|---|
| a (recommended) | Always declared in 1.0; ship the quick-fix early; run the S1 user study before reconsidering | API: as prototyped. Docs: one way. Risk: boilerplate complaints (RISK-01). |
| b | Leaf ops (no `use`) may omit `errors`; the error set is inferred from `fail` calls | API: a second typing path in `op`. Docs: two ways. Risk: inference depth (QG-05, CC-09) and the generator-inference problem returning by the back door (RC-2). |

**DECIDED (user):** Decided by the user, 1 Dec 2026 (DL-119): op errors always declared in 1.0; a quick-fix adds missing ones; inference revisited after the first user study.

**Recommended: option a** (recommended, not decided). Declared sets are the design's main bet (DL-02) and the prototype proves it type-checks shallowly. Adding inference before measuring the pain would trade a known property (QG-05) for a guessed one. The quick-fix and the user study in S1 give evidence either way.

### D-31 Zephyr follow-ups: ST-46 pull request, CI check, pilot

**Status:** open (recommended option below, not decided)

- **User-owned:** yes (H1 §6.8; G0 agenda items 4 and 5; R1 RISK-09)
- **Context:** R3 found an open pull request in zephyr-iac-ephemeral that implements the Stripe webhook router on Effect, which ST-46 bans, and no CI check that would have caught it. G0 proposes the same router as the S2 pilot (QS-03). No Q-id; carried from H1 and G0 so that nothing is lost.
- **Covers:** no Q-id (carried from G0 and H1). Open ledger rows: 0. Open behaviour statements: 0. Source rows that mention these questions: 0.
- **Depends on:** nothing
- **Blocks:** S2 exit criterion (G2 §4.1); R3 section 5; R1 RISK-09

| Option | What it is | Consequences (API, docs, risk) |
|---|---|---|
| a (recommended) | Request changes on the pull request citing ST-46, add the ST-46 CI check, and make the router the S2 pilot | API: none. Docs: R3 section 5 closed. Risk: the router waits for S1 and S2. |
| b | Let the pull request merge as a temporary exception and migrate later | API: none. Docs: an exception to record. Risk: sets a precedent against ST-46 (RISK-09, rated high for Zephyr). |

**Recommended: option a** (recommended, not decided). The router is the best available proof for QG-03 and QS-03, and a merged exception makes the standard optional. The CI check is small and removes the need to notice by review.

### D-32 ParseError: name, fields and decode runtime behaviour

**Status:** DECIDED (DL-132): Decided by the user, 1 Dec 2026, late session (DL-132): `ParseError` (a `NamedError`) with `{ issues, message }`, issues follow Standard Schema with the path flattened; rejected input is never in issues or messages by default, opt-in `formatIssues(issues, { includeInput: true })` (the migration writes it, with a comment and a report entry, not `@deprecated`); a validator that throws is a defect (accepted migration difference, DV-47); `decode` races the op's signal; abort-early is set in the schema only.

- **User-owned:** no (R4 §4 item 3)
- **Context:** G1 and G2 name the decode failure `ParseError` (360 corpus lines use it), but four other names appear (`BadInput`, `SchemaError`, `ValidationError`, `DecodeError`) and no doc defines its fields. The behaviour spec added runtime questions: thrown validators, abort while an async validator runs, abort-early, whether issues carry the rejected input, and whether decoding works where code generation is forbidden (edge runtimes, C-02).
- **Covers:** Q-RB-01, Q-U-P03-04, Q-U-P05-06, Q-B-schema01-01, Q-B-schema01-03, Q-B-schema01-04, Q-B-coreother01-13, Q-B-coreother02-13. Open ledger rows: 0. Open behaviour statements: 13. Source rows that mention these questions: 362.
- **Depends on:** D-10
- **Blocks:** `@better-effect/schema` API spec §3 and §5; `@better-effect/config` `ConfigError` issue shape (D-51); HTTP integration default for invalid input (D-54); B-schema statements on issues and paths

| Option | What it is | Consequences (API, docs, risk) |
|---|---|---|
| a (recommended) | Keep `ParseError` as `Tagged('ParseError')<{ issues: readonly Issue[]; message: string }>`, where `Issue` is the Standard Schema issue with its path flattened to plain keys. Issues and messages never include the rejected input by default; `formatIssues(issues, { includeInput: true })` is the opt-in. A validator that throws is a defect. `decode` races the op's signal. Abort-early is chosen in the schema, not in `decode`. The conformance suite runs with code generation disabled | API: one failure class, one formatter. Docs: one definition on "Validation with Standard Schema". Risk: messages are less helpful by default; the opt-in fixes that where safe. |
| b | Rename to `ValidationError` and keep the validator's own messages (which may embed the input) | API: rename across 360 lines and G1/G2. Docs: nicer messages. Risk: secrets in logs; a rename for taste. |
| c | `decode` catches a throwing validator and reports it as a path-less issue (upstream behaviour) | API: same class. Docs: one less defect path. Risk: hides validator bugs as bad input, against DL-07. |

**DECIDED (user):** Decided by the user, 1 Dec 2026, late session (DL-132): `ParseError` (a `NamedError`) with `{ issues, message }`, issues follow Standard Schema with the path flattened; rejected input is never in issues or messages by default, opt-in `formatIssues(issues, { includeInput: true })` (the migration writes it, with a comment and a report entry, not `@deprecated`); a validator that throws is a defect (accepted migration difference, DV-47); `decode` races the op's signal; abort-early is set in the schema only.

**Recommended: option a** (recommended, not decided). The name is already in G1, G2 and the corpus; what was missing is the definition. Leaving rejected input out by default follows the same reasoning as `redacted` (D-50): a config or request value must not reach logs through an error message. A throwing validator is a bug in the schema, so it is a defect (DL-07). Racing the signal keeps CC-02 Cancellation true for async validators, and running the suite without code generation proves the edge targets of C-02.

| Question | Asked | Recommended answer (not decided unless marked DECIDED) |
|---|---|---|
| Q-RB-01 | Name and shape of the decode failure? | `ParseError` with `{ issues, message }`; app-defined parse failures take domain names; third-party types with the same name are imported under an alias. |
| Q-U-P03-04 | Should `decode` catch a throwing validator? | No. It propagates as a defect (DL-07). |
| Q-U-P05-06 | Same question, reused from the v4 notes. | Same: defect. |
| Q-B-schema01-01 | Run the conformance suite with dynamic code generation disabled? | Yes; each recommended validator documents its non-generating mode. |
| Q-B-schema01-03 | Do issues carry the offending input value? | Never by default; opt-in through `formatIssues(…, { includeInput: true })`. |
| Q-B-schema01-04 | Does `decode` race the signal while an async validator is pending? | Yes; it settles `aborted` promptly and ignores the late result. |
| Q-B-coreother01-13 | Where is abort-early chosen? | In the schema only (validator-specific); `decode` has no such option. |
| Q-B-coreother02-13 | Should messages exclude the input by default, with an opt-in formatter? | Yes: `formatIssues(issues, { includeInput })`, built from path and expectation, not the raw validator message. |

### D-33 JSON Schema export from @better-effect/schema

**Status:** DECIDED (DL-133): Decided by the user, 1 Dec 2026, late session (DL-133): a thin `jsonSchema(schema, { target })` over the Standard JSON Schema interface, no own converter; unexpressible checks are left out by default, `strict: true` throws; dialects 2020-12 and draft-07; code-point vs UTF-16 string length is a documented caveat pinned by a conformance test.

- **User-owned:** no (Q-C11-08)
- **Context:** OpenAPI output, AI tool definitions and MCP tools all need JSON Schema. The Standard Schema family now includes a JSON Schema interface, but not every validator implements it natively (verified in C07: a bare valibot schema needs its converter package). JSON Schema counts string length in code points, while common validators count UTF-16 units.
- **Covers:** Q-C11-08, Q-B-schema01-02, Q-B-schema01-05, Q-B-coreother03-03, Q-B-coreother03-04. Open ledger rows: 3 (C07 ×2, C11 ×1). Open behaviour statements: 35. Source rows that mention these questions: 13.
- **Depends on:** nothing
- **Blocks:** `@better-effect/schema` API spec (`jsonSchema`); `@better-effect/adapter-orpc` OpenAPI generation; `@better-effect/adapter-ai` tool inputs; 3 open rows; B-schema JSON Schema statements

| Option | What it is | Consequences (API, docs, risk) |
|---|---|---|
| a (recommended) | A thin `jsonSchema(schema, { target })` in `@better-effect/schema` that reads the Standard JSON Schema interface and fails clearly when the schema does not provide one; no converter of our own | API: one export. Docs: one table "how to make your validator provide JSON Schema". Risk: depends on validator support. |
| b | Nothing: users call their validator's converter directly | API: none. Docs: three spellings per validator. Risk: integrations each pick a different converter. |
| c | Own converter per validator | API: large. Docs: large. Risk: rebuilds what DL-03 said not to build. |

**DECIDED (user):** Decided by the user, 1 Dec 2026, late session (DL-133): a thin `jsonSchema(schema, { target })` over the Standard JSON Schema interface, no own converter; unexpressible checks are left out by default, `strict: true` throws; dialects 2020-12 and draft-07; code-point vs UTF-16 string length is a documented caveat pinned by a conformance test.

**Recommended: option a** (recommended, not decided). Integrations need one call that works for any compliant schema (oRPC, AI tools, MCP), and a reader over the standard interface is a few lines with no validator knowledge (DL-03). The code-point difference is documented as a caveat and pinned by a conformance test rather than hidden. The emitted schema is permissive by default (it never rejects a value the validator accepts); `strict: true` asks for closed objects.

| Question | Asked | Recommended answer (not decided unless marked DECIDED) |
|---|---|---|
| Q-C11-08 | Export `jsonSchema(schema, { target })`? | Yes, as a thin reader over the Standard JSON Schema interface. |
| Q-B-schema01-02 | String length counted in code points vs UTF-16 units: caveat or faithful output? | Documented caveat, pinned by a conformance test. |
| Q-B-schema01-05 | Name and default of the strict option? | `strict: boolean`, default `false` (permissive). |
| Q-B-coreother03-03 | Which JSON Schema dialects are promised? | 2020-12 and draft-07; anything else is a converter-library recipe. |
| Q-B-coreother03-04 | A constraint the dialect cannot express: throw or degrade? | One rule: degrade to a permissive schema by default, throw when `strict: true`. |

<details><summary>Ledger rows (3)</summary>

`C07:184` effect/ai/Tool#getJsonSchema; `C07:185` effect/ai/Tool#getJsonSchemaFromSchema; `C11:524` effect/Schema#toStandardJSONSchemaV1

</details>

### D-34 Model variants (one entity, several shapes)

**Status:** DECIDED (DL-134): Decided by the user, 1 Dec 2026, late session (DL-134): no variant or repository helper in new code (table-first with the query builder's schema generator, otherwise zod `pick` / `omit` / `partial`; one "Model variants" docs section); the codemod rewrites each Effect `Model.Class` file in place into `zod/mini` sibling schemas and each `makeRepository` into a generated user-owned repository ops file with tests.

- **User-owned:** no (Q-C28-01)
- **Context:** Upstream derives select, insert, update and JSON body shapes from one model class. Standard Schema cannot enumerate keys, so a validator-neutral variant helper cannot exist (C18, C28). The docs and the SQL integrations must commit to a route.
- **Covers:** Q-C28-01. Open ledger rows: 6 (C01 ×1, C28 ×2, C29 ×3). Open behaviour statements: 1. Source rows that mention these questions: 13.
- **Depends on:** D-57
- **Blocks:** `@better-effect/adapter-drizzle` and `@better-effect/adapter-kysely` docs; 6 open rows (Model, SqlModel); "Validation with Standard Schema" section

| Option | What it is | Consequences (API, docs, risk) |
|---|---|---|
| a (recommended) | Document both routes, recommend table-first for SQL code: derive schemas from the table with the query builder's own schema generator; schema-first (`pick`, `omit`, `partial` on one validator schema) for non-SQL data. No helper | API: nothing. Docs: one section "Model variants". Risk: two routes to explain. |
| b | Schema-first only | API: nothing. Docs: simpler. Risk: table and schema drift in SQL code. |
| c | A `repository(table)` helper in the SQL integrations | API: one helper per integration. Docs: CRUD in one call. Risk: an ORM layer by another name (RC-3). |

**DECIDED (user):** Decided by the user, 1 Dec 2026, late session (DL-134): no variant or repository helper in new code (table-first with the query builder's schema generator, otherwise zod `pick` / `omit` / `partial`; one "Model variants" docs section); the codemod rewrites each Effect `Model.Class` file in place into `zod/mini` sibling schemas and each `makeRepository` into a generated user-owned repository ops file with tests.

**Recommended: option a** (recommended, not decided). The table is the source of truth where there is one, and the query builders already generate validator schemas from it. Elsewhere, a few sibling schemas are clearer than a variant machine. Defaults such as timestamps and ids are a line in the op or a column default.

| Question | Asked | Recommended answer (not decided unless marked DECIDED) |
|---|---|---|
| Q-C28-01 | Which model-variant route do docs and SQL integrations commit to? | Both documented; table-first recommended for SQL; no helper and no `repository(table)`. |

<details><summary>Ledger rows (6)</summary>

`C01:146` ai-docs/40_sql/10_basics#Group; `C28:11` effect/schema/Model#Class; `C28:103` effect/schema/VariantSchema#make; `C29:6` effect/sql/index#SqlModel; `C29:62` effect/sql/SqlModel; `C29:63` effect/sql/SqlModel#makeRepository

</details>

### D-35 Metadata on Tagged errors (telemetry and exit codes)

**Status:** DECIDED (DL-135): Decided by the user, 1 Dec 2026, late session (DL-135): errors carry no reporting metadata; policy at the edge: an `exitCode` map in process-main and a `traced` expected-errors option, both exhaustive with `satisfies`; the migration generates the edge map from Effect's metadata.

- **User-owned:** no (Q-C09-02 and Q-C11-04 ask to be decided together)
- **Context:** Upstream lets an error declare how it is reported (severity, "do not record") and which exit code it maps to. CC-07 Observability only says the error tag is recorded. CONVENTIONS already holds that failures are flat and that retryability lives in retry options, not on the error. 19 open rows depend on this.
- **Covers:** Q-C09-02, Q-C11-04. Open ledger rows: 19 (C09 ×10, C11 ×6, C14 ×3). Open behaviour statements: 0. Source rows that mention these questions: 19.
- **Depends on:** nothing
- **Blocks:** `@better-effect/core` `Tagged` contract; `@better-effect/adapter-node` `runMain` options (D-25); `@better-effect/otel` failure recording (D-42); 19 open rows (ErrorReporter, Runtime)

| Option | What it is | Consequences (API, docs, risk) |
|---|---|---|
| a (recommended) | No metadata on errors. Policy lives at the edge: `runMain({ exitCode: (outcome) => … })` and a `traced` option that says which tags are expected (D-42) | API: nothing on `Tagged`. Docs: two mapping examples. Risk: mapping tables can fall out of date; `satisfies` on a tag record keeps them exhaustive. |
| b | Optional well-known fields on the class, read by `@better-effect/otel` and `runMain` | API: a soft protocol on every error. Docs: per-field rules. Risk: errors start to know about transports; two packages read hidden fields. |

**DECIDED (user):** Decided by the user, 1 Dec 2026, late session (DL-135): errors carry no reporting metadata; policy at the edge: an `exitCode` map in process-main and a `traced` expected-errors option, both exhaustive with `satisfies`; the migration generates the edge map from Effect's metadata.

**Recommended: option a** (recommended, not decided). An error is data about what went wrong; how to report it depends on where it surfaces, which the edge knows and the error does not. This matches the existing rule for retries and keeps `Tagged` a plain class (CC-01 Errors, CC-03 Dependencies style: explicit over ambient).

| Question | Asked | Recommended answer (not decided unless marked DECIDED) |
|---|---|---|
| Q-C09-02 | May a `Tagged` error declare telemetry metadata? | No. `traced` takes the policy (D-42). |
| Q-C11-04 | May a `Tagged` error carry an exit code or "already printed" flag? | No. `runMain`'s `exitCode` callback maps outcomes to codes. |

<details><summary>Ledger rows (19)</summary>

`C09:9` effect/ErrorReporter#Reportable; `C09:10` effect/ErrorReporter#ignore; `C09:11` effect/ErrorReporter#ignore; `C09:12` effect/ErrorReporter#isIgnored; `C09:13` effect/ErrorReporter#severity; `C09:14` effect/ErrorReporter#severity; `C09:15` effect/ErrorReporter#getSeverity; `C09:16` effect/ErrorReporter#attributes; `C09:17` effect/ErrorReporter#attributes; `C09:18` effect/ErrorReporter#getAttributes; `C11:214` effect/Runtime#errorExitCode; `C11:215` effect/Runtime#errorExitCode; `C11:216` effect/Runtime#getErrorExitCode; `C11:217` effect/Runtime#errorReported; `C11:218` effect/Runtime#errorReported; `C11:219` effect/Runtime#getErrorReported; `C14:44` effect/cli/CliError#userMessage; `C14:45` effect/cli/CliError#userMessage; `C14:46` effect/cli/CliError#getUserMessage

</details>

### D-36 Core call shape and small guarantees

**Status:** DECIDED (DL-136): Decided by the user, 1 Dec 2026, late session (DL-136): one-object call shape `op({ deps, signal, now, sleep, random })`, every field optional; no runtime brand, two copies of core interoperate; `ValueOf` / `ErrorOf` / `Deps` in `core/types`; deps rules (plain async methods with a signal, extra keys, nearest provider wins, `undefined` counts as absent).

- **User-owned:** no (P02 notes without Q-ids; behaviour spec B-core-other-02)
- **Context:** The prototype calls an op as `(deps, signal)`; G2 and G4 say `(deps, ctx)` with `signal`, `now` and `sleep` on the context; G3 CC-13 Ejectability writes `(deps, signal)`. Several small questions about what an op is at run time were raised on the P02 pages and never numbered.
- **Covers:** Q-U-P02-06, Q-U-P02-07, Q-U-P02-08, Q-U-P02-11, Q-U-P02-12, Q-U-P02-13, Q-U-P02-31, Q-U-P02-32, Q-B-coreother02-01, Q-B-coreother02-02. Open ledger rows: 0. Open behaviour statements: 1. Source rows that mention these questions: 8.
- **Depends on:** D-09, D-11
- **Blocks:** `@better-effect/core` API spec §3 (`Op`, `Ctx`, `run`, `provide`); prototype update; G2 §3.2, G3 CC-13 and G4 wording; QG-01 measure wording

| Option | What it is | Consequences (API, docs, risk) |
|---|---|---|
| a (recommended) | Public call shape `op(deps, ctx?)` where `ctx` is `{ signal?, now?, sleep?, random? }` and every field has a default; `run` is the documented way and adds nothing an op call cannot do. Small guarantees stated in the spec: an op is a plain function with no brand; two copies of `@better-effect/core` interoperate; `op()` works with no type argument; `run` may omit deps when none are required; type helpers do not count toward the 60-export budget | API: prototype changes its second parameter. Docs: one "What an op is" section. Risk: none found. |
| b | Keep `(deps, signal)` as in the prototype; clock and random travel another way | API: no place for `now`, `sleep`, `random` overrides except module state. Docs: G2 and G4 change. Risk: breaks DL-08's per-run override. |

**DECIDED (user):** Decided by the user, 1 Dec 2026, late session (DL-136): one-object call shape `op({ deps, signal, now, sleep, random })`, every field optional; no runtime brand, two copies of core interoperate; `ValueOf` / `ErrorOf` / `Deps` in `core/types`; deps rules (plain async methods with a signal, extra keys, nearest provider wins, `undefined` counts as absent).

**Recommended: option a** (recommended, not decided). The context is where DL-08 puts the clock and where D-09 puts `random`, so the second parameter has to be an object. Making it optional keeps QG-03's promise that an op is just a function you can call. The interoperability guarantee holds by construction (the short-circuit sentinel never crosses an op boundary and `Result` is a plain object), so it should be written down and tested.

| Question | Asked | Recommended answer (not decided unless marked DECIDED) |
|---|---|---|
| Q-U-P02-12 | Public call shape: `(deps, signal)` or `(deps, ctx)`? | `(deps, ctx?)` with optional `{ signal, now, sleep, random }`. |
| Q-U-P02-11 | Does `op()` work with no type argument, and may `run` omit deps when `R` is `{}`? | Yes to both. |
| Q-U-P02-13 | Add `Success<O>` and `Failure<O>` type helpers? | Use the accepted names `ValueOf<O>` and `ErrorOf<O>` (N-C08-03) plus `Deps<O>`; type-only exports do not count toward the 60 budget. |
| Q-U-P02-06 | A runtime way to tell an op from another function? | No brand. Integrations accept ops by type; lint relies on types. |
| Q-U-P02-07 | Deep recursion through `await use`. | Document as a caveat (stack-safe, one promise per level); nothing to ship. |
| Q-U-P02-08 | Do two copies of `@better-effect/core` interoperate? | Yes, stated as a guarantee and covered by a conformance test. |
| Q-U-P02-31 | Port methods: plain async functions or ops? | Plain async functions that take a signal are the default (ports stay library-free, QG-03); ops are allowed. |
| Q-U-P02-32 | Do `provide` and `run` accept extra keys? | Yes (structural typing); documented, with a note on excess-property checks for object literals. |
| Q-B-coreother02-01 | Nested `provide` with the same key: who wins? | The provider nearest to the op, like spread order. |
| Q-B-coreother02-02 | Optional dep explicitly `undefined`: provided or absent? | Absent; `deps.x ?? fallback` applies. |

### D-37 @better-effect/lint rule set

**Status:** DECIDED (DL-137): Decided by the user, 1 Dec 2026, late session (DL-137): `no-floating-op` also flags `use(sub)` without `await`; new quick-fix generates a missing `NamedError` class into `errors.ts`; doc comments are required for our public API (build fails) and not in any user preset (docs mention `eslint-plugin-jsdoc`); the migration keeps existing comments.

- **User-owned:** no (P02 and P05 notes; Q-C38-04)
- **Context:** G2 §5.1 lists three optional rules (`no-floating-op`, `forward-signal`, `exhaustive-recover`). CC-10 Tooling says lint rules are conveniences, never requirements. The pages proposed a `unique-tag` rule, a "generate Tagged error" quick-fix and a shared doc-comment preset (N-C38-01).
- **Covers:** Q-U-P02-04, Q-U-P02-09, Q-U-P02-42, Q-U-P05-02, Q-C38-04. Open ledger rows: 0. Open behaviour statements: 0. Source rows that mention these questions: 5.
- **Depends on:** D-21
- **Blocks:** `@better-effect/lint` API spec; "Tooling" page

| Option | What it is | Consequences (API, docs, risk) |
|---|---|---|
| a (recommended) | Four rules: the three in G2 plus `unique-tag`; `no-floating-op` also flags `use(sub)` without `await`; a rule for suspiciously small duration literals follows D-21. No quick-fix generator; the doc-comment preset stays repo-internal until S4 | API: one more rule. Docs: rule list in "Tooling". Risk: none. |
| b | Keep exactly three rules | API: none. Docs: none. Risk: duplicate tag strings stay undetectable. |

**DECIDED (user):** Decided by the user, 1 Dec 2026, late session (DL-137): `no-floating-op` also flags `use(sub)` without `await`; new quick-fix generates a missing `NamedError` class into `errors.ts`; doc comments are required for our public API (build fails) and not in any user preset (docs mention `eslint-plugin-jsdoc`); the migration keeps existing comments.

**Recommended: option a** (recommended, not decided). Duplicate `_tag` strings silently merge two failures in `recover`, and a project-wide rule is the only cheap way to see them. An un-awaited `use` loses a failure, which is the exact bug `no-floating-op` exists for. Generators and presets are convenience that can wait.

| Question | Asked | Recommended answer (not decided unless marked DECIDED) |
|---|---|---|
| Q-U-P02-04 | `unique-tag` rule or a naming convention? | Add the rule. |
| Q-U-P02-09 | Accept `unique-tag` and a "generate Tagged error" quick-fix? | Rule yes; quick-fix no (an editor snippet is enough). |
| Q-U-P05-02 | `unique-tag` (reused). | Same: add the rule. |
| Q-U-P02-42 | Should `no-floating-op` flag `use(sub)` without `await`? | Yes. |
| Q-C38-04 | Shared `docComments` preset in `@better-effect/lint` (N-C38-01)? | Repo-internal for now; export in S4 if other repositories ask. |

### D-38 scope and spawn: handles, per-child abort, context

**Status:** DECIDED (DL-139): Decided by the user, 1 Dec 2026, late session (DL-139): `spawn` returns `{ done, abort(reason?) }`, the scope has `abort(reason?)`, per-child signal, no `onChild`; a child aborted on its own does not fail the scope, a typed failure or defect does and aborts siblings; no `propagateAbort` in 1.0; `shield(op)` waits, then settles `aborted` (a defect wins, a typed failure is dropped); synchronous start up to the first `await`; `taskMap` / `taskSlot` failures fail the owning scope.

- **User-owned:** no (Q-C09-01 and related)
- **Context:** G2 RT-02 says a scope joins or aborts all children; CONVENTIONS adds `s.spawn(op, { key? })` and `s.size`. No doc says what `spawn` returns, how one child is aborted, or what `shield` (N-C08-02) does on abort. P06 asks whether ops are promised to run in the caller's async context, since there is no scheduler to lose it (R2 F-15).
- **Covers:** Q-C09-01, Q-U-P02-22, Q-P05-02, Q-P06-01, Q-B-coreconc01-06, Q-B-coreconc02-01, Q-B-coreconc02-04, Q-B-coreconc02-05, Q-B-coreconc03-10. Open ledger rows: 4 (C09 ×3, P06 ×1). Open behaviour statements: 13. Source rows that mention these questions: 6.
- **Depends on:** D-01
- **Blocks:** `@better-effect/core` API spec §3 and §4 (`scope`, `spawn`, `shield`); `@better-effect/sync` `taskMap`/`taskSlot`; B-core-conc Fiber and Scope statements; D-42 context propagation

| Option | What it is | Consequences (API, docs, risk) |
|---|---|---|
| a (recommended) | `s.spawn(op, { key?, signal? })` returns a task handle `{ done: Promise<Outcome<A, E>>, abort(reason?) }`; the scope has `s.abort(reason?)`. A child aborted through its own handle or signal does not fail the scope; a child's typed failure or defect does (RT-02). The child body starts synchronously. `shield(op)` makes the caller wait, then settle `aborted`. Ops run in the caller's async context, with a conformance test | API: one handle type, one scope method. Docs: 4 open rows close. Risk: handle misuse (awaiting `done` and also letting the scope join) needs one paragraph. |
| b | `spawn` returns nothing; per-child abort is a caller-owned `AbortController` passed as `signal` | API: smallest. Docs: a pattern, not an API. Risk: no way to read one child's outcome without a `deferred`. |
| c | Add a per-child hook `scope(fn, { onChild })` | API: one option. Docs: observability through callbacks. Risk: duplicates spans and `s.size`. |

**DECIDED (user):** Decided by the user, 1 Dec 2026, late session (DL-139): `spawn` returns `{ done, abort(reason?) }`, the scope has `abort(reason?)`, per-child signal, no `onChild`; a child aborted on its own does not fail the scope, a typed failure or defect does and aborts siblings; no `propagateAbort` in 1.0; `shield(op)` waits, then settles `aborted` (a defect wins, a typed failure is dropped); synchronous start up to the first `await`; `taskMap` / `taskSlot` failures fail the owning scope.

**Recommended: option a** (recommended, not decided). Reading one child's outcome and aborting one child are the two things upstream handles are used for, and a small handle covers both without changing who owns the child (the scope still joins it). Using `Outcome` ties it to D-01. The async-context promise is free given DL-01 and is worth a test: the upstream advisory behind Q-P06-01 was about request context leaking when a scheduler resumed work under the wrong async-local context.

| Question | Asked | Recommended answer (not decided unless marked DECIDED) |
|---|---|---|
| Q-C09-01 | What does `s.spawn(op)` return, and does the scope expose `abort`? | A task handle `{ done, abort }`; yes, `s.abort(reason?)`. |
| Q-U-P02-22 | Does `s.spawn` accept a per-child `signal`? | Yes. |
| Q-P05-02 | Per-child hook `onChild`? | No; use spans and `s.size`. |
| Q-P06-01 | Promise that ops run in the caller's async context, with a conformance test? | Yes to both; `traced` also carries its span on the op context (D-42). |
| Q-B-coreconc01-06 | `shield(op)` on abort: wait, and what result? | The caller waits; then settles `aborted`; a defect inside the shield wins over the abort; a typed failure is dropped. |
| Q-B-coreconc02-01 | A child aborted from outside: does the scope ignore it? | Yes by default; no `propagateAbort` option in 1.0. |
| Q-B-coreconc02-04 | Does `spawn` start the child synchronously? | Yes, up to its first `await`; no deferred-start option. |
| Q-B-coreconc02-05 | Does a typed failure of a `taskSlot`/`taskMap` child fail the owning scope? | Yes (consistent with RT-02); a child that may fail is wrapped with `asResult` or `settle`. |
| Q-B-coreconc03-10 | Which abort reason do children see when the scope body fails? | The parent's failure or thrown value as `signal.reason`. |

<details><summary>Ledger rows (4)</summary>

`C09:73` effect/Fiber#interrupt; `C09:75` effect/Fiber#interruptAll; `C09:124` effect/FiberSet#clear; `P06:6` web:content/blog/effect-3-20-security-update.mdx

</details>

### D-39 resource: shape, release arguments, release under abort

**Status:** PARTLY DECIDED (DL-140): Partly decided by the user, 1 Dec 2026, late session (DL-140): `resource(open, close)` gives back the value itself and is released when the calling op ends; leaks are errors (`no-floating-op`, the `AbandonedWork` defect, a release that throws or hangs is a defect with a named deadline). Still open: `pool.acquire()` without a lease (Q-P3-51), `semaphore(n)(op)` as an op wrapper (Q-P3-52), the amendment to Q-P3-29 (Q-P3-53).

- **User-owned:** no (P02 notes; R4 §3 ("`resource` shape stays Q-U-P02-37"))
- **Context:** G1 writes `resource(acquire, release)` and CC-05 Resources promises last-in first-out disposal on success, failure and abort. The result type, how the value is reached, whether release sees the outcome, and whether acquire and release can be cut short by an abort are not specified. 98 corpus snippets use `resource(`.
- **Covers:** Q-U-P02-36, Q-U-P02-37, Q-U-P02-38, Q-B-coreconc01-05. Open ledger rows: 0. Open behaviour statements: 2. Source rows that mention these questions: 3.
- **Depends on:** D-13, D-16
- **Blocks:** `@better-effect/core` API spec §3 and §4 (`resource`); `@better-effect/wire` factory cleanup (D-40); B-core-conc Scope and acquire/release statements

| Option | What it is | Consequences (API, docs, risk) |
|---|---|---|
| a (recommended) | `resource(acquire, release)` returns an op that yields an `AsyncDisposable` with `.value` (same field as leases, D-16): `await using db = await use(resource(open, close)); db.value.query(…)`. Acquire and release are shielded from the caller's abort; release has a named default deadline (CC-15 Defaults). `release` receives only the value | API: one shape shared with leases. Docs: one page "Resources and cleanup". Risk: `.value` is one more hop than a bare value. |
| b | The op yields the value itself, made disposable by attaching `Symbol.asyncDispose` | API: no wrapper. Docs: shorter call sites. Risk: mutates or proxies user objects; fails for primitives and frozen objects. |
| c | Option a, and `release(value, outcome)` receives the outcome | API: richer release. Docs: rollback-on-failure in one place. Risk: couples cleanup to control flow; the stack `move()` pattern already covers it. |

**DECIDED (user):** Partly decided by the user, 1 Dec 2026, late session (DL-140): `resource(open, close)` gives back the value itself and is released when the calling op ends; leaks are errors (`no-floating-op`, the `AbandonedWork` defect, a release that throws or hangs is a defect with a named deadline). Still open: `pool.acquire()` without a lease (Q-P3-51), `semaphore(n)(op)` as an op wrapper (Q-P3-52), the amendment to Q-P3-29 (Q-P3-53).

**Recommended: option a** (recommended, not decided). A wrapper with `.value` works for every kind of value and reads the same as a lease, so there is one way to hold a disposable thing. Shielding acquire and release is what makes CC-05 true under abort; the deadline keeps a stuck release from hanging shutdown. Commit-or-rollback is written with `DisposableStack` and `move()`, the platform's own pattern (DL-03).

| Question | Asked | Recommended answer (not decided unless marked DECIDED) |
|---|---|---|
| Q-U-P02-37 | Exact shape of `resource`? | An op yielding `AsyncDisposable & { value }`. |
| Q-U-P02-36 | Can release be cut short by an abort? | No: release is shielded, with a named default deadline. |
| Q-U-P02-38 | Should `release` receive the outcome? | No; use `DisposableStack` and `move()` for commit-or-rollback. |
| Q-B-coreconc01-05 | Is acquire shielded from the caller's abort? | Yes: acquisition finishes, release runs, the body does not, outcome `aborted`. |

### D-40 wire, lazy and keyed mechanics

**Status:** open (recommended option below, not decided)

- **User-owned:** no (P02 notes; Q-C09-05; Q-C11-05; behaviour spec B-core-conc-02)
- **Context:** NOTE (1 Dec): option a below recommends eager construction, but DL-32 and DL-61 already decided that `wire` is lazy by default (eager is opt-in, `wire(map, { eager: true })`, DL-55); read option a against that; this item stays open. G2 §5.1 defines `wire({ db: () => …, repo: ({ db }) => … })` and `lazy()` (B-05); `keyed` (N-C09-04) and the lazy handle (N-C09-05) are accepted proposals. How factories are ordered, when they run, how cleanup is registered and how builds behave under abort are open.
- **Covers:** Q-U-P02-29, Q-U-P02-30, Q-U-P02-34, Q-U-P02-35, Q-C09-05, Q-C11-05, Q-B-coreconc02-06, Q-B-coreconc02-07, Q-B-coreconc02-08, Q-B-coreconc03-05, Q-B-coreconc03-06, Q-B-coreconc03-07, Q-B-coreconc03-08, Q-B-coreconc03-12, Q-B-coreconc03-13, Q-B-coreconc04-01. Open ledger rows: 3 (C09 ×2, C11 ×1). Open behaviour statements: 32. Source rows that mention these questions: 8.
- **Depends on:** D-08, D-16
- **Blocks:** `@better-effect/wire` API spec §3 and §4; B-core-conc Layer, LayerMap and ScopedCache statements; 3 open rows

| Option | What it is | Consequences (API, docs, risk) |
|---|---|---|
| a (recommended) | Factories run eagerly in dependency order, discovered at run time by which keys each factory reads; the type checks that every input exists in the combined map; cleanup is whatever disposable the factory returns (`resource` or an `AsyncDisposable`), released in reverse order. `wire` takes a signal and passes one to each factory. A caller's abort cancels only its own wait for a shared build. No `preload` option. `keyed` gains `ttl: (value) => ms`. Build spans are opt-in | API: two options (`signal`, `trace`), one `keyed` option. Docs: one page "Dependencies and wiring". Risk: run-time discovery needs a clear error for cycles. |
| b | Lazy factories: each runs on first read | API: same surface. Docs: startup errors appear late. Risk: first request pays for and discovers every failure; disposal order depends on traffic. |
| c | Declaration order only, no discovery | API: simplest runtime. Docs: "order your map". Risk: a mis-ordered map fails at run time with an undefined dep. |

**Recommended: option a** (recommended, not decided). Eager, ordered construction fails at startup where D-08 says a failed build belongs, and gives a deterministic reverse disposal order (CC-05 Resources). Result-based `ttl` on `keyed` mirrors `memo`'s `ttl(result)` (B-02) for credentials that expire. Spans per factory answer the cold-start question but should not be on by default (QG-09).

| Question | Asked | Recommended answer (not decided unless marked DECIDED) |
|---|---|---|
| Q-U-P02-29 | Lazy or eager factories? | Eager, in dependency order. |
| Q-U-P02-30 | How does `wire` learn what a factory needs? | From the keys it reads at run time; types check that inputs exist. |
| Q-U-P02-34 | How does a factory register cleanup? | By returning a disposable value (`resource` or `AsyncDisposable`); no `defer` callback. |
| Q-U-P02-35 | Composing wiring across modules? | Spread factory maps; `wire` type-checks the combined map. |
| Q-C09-05 | Span per factory build? | Opt-in: `wire(factories, { trace: true })`. |
| Q-C11-05 | Result-dependent TTL for `keyed`? | Yes: `ttl: (value) => ms`, next to `idleTtl` and `capacity`. |
| Q-B-coreconc02-06 | Does `wire` take a signal and stop waiting on abort or failure? | Yes to all three parts. |
| Q-B-coreconc02-07 | Does a caller's abort cancel a shared `lazy`/`keyed` build? | No; only its own wait. |
| Q-B-coreconc02-08 | A `preload` option on `lazy` and `keyed`? | No; preload is the caller's `await h()` at startup. |
| Q-B-coreconc03-05 | Default `idleTtl` of `keyed`? | 0 for `keyed` (dispose when the last lease ends); `lazy` keeps for the container's life (RT-04). |
| Q-B-coreconc03-06 | Where do errors from background disposal go? | An `onError` option; default is the platform's `reportError` where present, else `console.error`. Never thrown into an unrelated caller. No logger port (D-41). |
| Q-B-coreconc03-07 | `get` or `lease()` on a disposed handle? | Settles `aborted`; `peek` returns `undefined`. |
| Q-B-coreconc03-08 | `keyed` at capacity: evict or fail? | Evict the least recently used idle entry; fail with `KeyedAtCapacity` only when every entry is leased. |
| Q-B-coreconc03-12 | May a `keyed` factory receive per-call deps? | No: the factory closes over construction-time values (it lives in the composition root, like the `batch` loader in D-49); a call passes only key and signal. This changes the batch's assumption. |
| Q-B-coreconc03-13 | A dedicated `keyed.refresh(key, signal)`? | Yes, same behaviour as `lazy().refresh` (N-C09-05). |
| Q-B-coreconc04-01 | `lazy().refresh()` built a replacement and disposing the old value throws: what does the handle hold? | The replacement stays current; `refresh` settles `defect` with the disposer's error, as assumed. |

<details><summary>Ledger rows (3)</summary>

`C09:462` effect/Layer#span; `C09:464` effect/Layer#withSpan; `C11:288` effect/ScopedCache#makeWith

</details>

### D-41 Logger: ambient or declared?

**Status:** open (recommended option below, not decided)

- **User-owned:** no (Q-C09-06)
- **Context:** CC-07 Observability says "no bespoke logger: the application's logger or OpenTelemetry Logs". CC-04 Time lists only `now` and `sleep` as ambient. R3 B-03 mentions an "ambient clock (and logger)", which no other doc supports. 16 source rows ask whether a logger rides on the context.
- **Covers:** Q-C09-06, Q-U-P02-14, Q-U-P02-15, Q-U-P02-16. Open ledger rows: 2 (C09 ×1, C30 ×1). Open behaviour statements: 2. Source rows that mention these questions: 19.
- **Depends on:** nothing
- **Blocks:** `@better-effect/core` context definition; `@better-effect/test` scope; R3 B-03 text; 2 open rows (TestConsole)

| Option | What it is | Consequences (API, docs, risk) |
|---|---|---|
| a (recommended) | No ambient logger. A logger is a declared dep (`deps.log`) or OpenTelemetry Logs; examples use a console-compatible type written in the example; `@better-effect/otel` exports no log interface; `@better-effect/test` needs no `fakeLogger` | API: nothing. Docs: R3 B-03 wording fixed. Risk: `provide(op, { log: child })` at boundaries for scoped attributes. |
| b | Ambient `log` on the context, overridable per `run` | API: one context member and a logger interface in core. Docs: convenient. Risk: the core gains a logging contract (QG-01, QG-08); a bespoke logger after all. |
| c | Option a plus a tiny exported `Log` type and `otelLog()` in `@better-effect/otel` | API: two exports. Docs: integrations share a shape. Risk: small; still a logging contract to keep stable. |

**Recommended: option a** (recommended, not decided). CC-07 already decided there is no logger of our own, and a declared dep is the honest form: tests pass an array-backed fake, production passes the app's logger. Request-scoped attributes belong on spans and baggage (ST-35 Baggage), which already follow nested ops.

| Question | Asked | Recommended answer (not decided unless marked DECIDED) |
|---|---|---|
| Q-C09-06 | Ambient logger on the op context? | No. Declared dep or OpenTelemetry Logs. |
| Q-U-P02-14 | Is `ctx.log` ambient? | No. |
| Q-U-P02-15 | Export a `Log` interface and `otelLog()` from `@better-effect/otel`? | No; examples define a console-compatible type inline. |
| Q-U-P02-16 | Log attributes that follow nested ops? | Use span attributes and baggage; `provide(op, { log: child })` where a child logger is wanted. |

<details><summary>Ledger rows (2)</summary>

`C09:482` effect/Logger#CurrentLoggers; `C30:313` effect/testing/TestConsole#TestConsole

</details>

### D-42 traced: options, active span, instrumentation scope, failure status

**Status:** open (recommended option below, not decided)

- **User-owned:** no (Q-C12-02 and related)
- **Context:** The convention is `traced('name', op)` (195 uses); 6 snippets pass a third options argument. G2 §5.1 and CC-07 also say "named ops get spans automatically", which the conversion never used. Without `AsyncLocalStorage` (browsers, some edge runtimes) an active-context approach loses the parent after the first `await`.
- **Covers:** Q-C12-02, Q-C24-03, Q-C40-01, Q-C40-02, Q-U-P02-19, Q-U-P02-20, Q-U-P02-21. Open ledger rows: 3 (C12 ×1, C24 ×1, C40 ×1). Open behaviour statements: 13. Source rows that mention these questions: 36.
- **Depends on:** D-35, D-38
- **Blocks:** `@better-effect/otel` API spec; G2 §5.1 and CC-07 wording on automatic spans; B-misc otel statements; D-43; D-44

| Option | What it is | Consequences (API, docs, risk) |
|---|---|---|
| a (recommended) | `traced(name, op, options?)` with `{ kind, attributes, links, root, parent, tracer, expected }`. The span travels on the op context so nesting works with no context manager, and `traced` also enters the OpenTelemetry context so other instrumentation sees it where a manager exists. Default scope is `@better-effect/otel` with the library version (ST-42 Version attribute); `tracer` overrides it. Abort leaves status unset with an attribute; a typed failure sets error status and `error.type` to the tag unless the tag is listed in `expected` | API: one options type. Docs: 3 open rows and 36 source rows close. Risk: two propagation paths must agree; covered by a conformance test. |
| b | Name only; anything else through the OpenTelemetry API by hand | API: smallest. Docs: outgoing calls and links need the long form. Risk: common cases (client spans) become verbose. |
| c | Options, but propagation only through the OpenTelemetry context manager | API: same options. Docs: "install a context manager". Risk: broken nesting in browsers and on runtimes without async context. |

**Recommended: option a** (recommended, not decided). Client spans, links and remote parents are everyday needs, so name-only pushes most real code to the long form. Carrying the span on the op context is the explicit path the design prefers (DL-01, CC-03) and makes nesting correct everywhere C-02 lists; entering the OpenTelemetry context as well keeps third-party instrumentation working. `expected` puts the "is this failure noise?" policy at the edge (D-35).

| Question | Asked | Recommended answer (not decided unless marked DECIDED) |
|---|---|---|
| Q-C12-02 | Span options as a third argument? | Yes: `traced(name, op, { kind, attributes, links, root, parent, tracer, expected })`. |
| Q-C24-03 | Which instrumentation scope do `traced` spans report? | `@better-effect/otel` with the library version by default; a caller-supplied `tracer` overrides. |
| Q-C40-01 | Explicit remote parent? | Yes: the `parent` option. |
| Q-C40-02 | Nesting without `AsyncLocalStorage`? | The span travels on the op context; the OpenTelemetry context is entered as well where a manager exists. |
| Q-U-P02-19 | How does `traced` make its span active for nested ops? | Same as Q-C40-02: both paths. |
| Q-U-P02-20 | Span status on abort? | Unset, with an attribute marking the abort. |
| Q-U-P02-21 | Is every typed failure an error status? | Yes by default, with `error.type` set to the tag; tags listed in `expected` leave the status unset. |

<details><summary>Ledger rows (3)</summary>

`C12:88` effect/Tracer#SpanOptions; `C24:59` effect/observability/OtlpTracer#ScopeSpan; `C40:36` opentelemetry/OtelTracer#withSpanContext

</details>

### D-43 Metrics for ops

**Status:** open (recommended option below, not decided)

- **User-owned:** no (Q-C10-01)
- **Context:** CC-07 Observability is OpenTelemetry only. Upstream has runtime metrics and metric wrappers; the pages asked for `timed` and `counted` helpers and for in-process metric reads.
- **Covers:** Q-C10-01, Q-U-P02-17, Q-U-P02-18, Q-U-P05-04, Q-B-coreother03-02. Open ledger rows: 2 (C10 ×2). Open behaviour statements: 1. Source rows that mention these questions: 5.
- **Depends on:** D-42
- **Blocks:** `@better-effect/otel` API spec §1 scope; 2 open rows (Metric)

| Option | What it is | Consequences (API, docs, risk) |
|---|---|---|
| a (recommended) | Spans only in 1.0. Duration and failure metrics are derived from spans in the collector; `timed` and `counted` are ten-line recipes; in-process reads use an OpenTelemetry metric reader | API: nothing. Docs: one recipe section. Risk: teams without a collector write the recipe. |
| b | Opt-in `traced(name, op, { metrics: true })` | API: one option. Docs: small. Risk: a meter dependency and naming conventions to keep stable. |
| c | Automatic metrics whenever a meter provider is registered | API: none visible. Docs: "it just works". Risk: cardinality by op name and tag; hidden cost (QG-09). |

**Recommended: option a** (recommended, not decided). Span-derived metrics are the standard collector feature for exactly this, and they keep `@better-effect/otel` to one concept. Option b is compatible later if the first worker shows the collector route is not enough.

| Question | Asked | Recommended answer (not decided unless marked DECIDED) |
|---|---|---|
| Q-C10-01 | Automatic metrics for named ops? | No; derive from spans. |
| Q-U-P02-17 | `timed` and `counted` wrappers in `@better-effect/otel`? | No; documented recipes. |
| Q-U-P05-04 | Same question, reused. | Same: recipes. |
| Q-U-P02-18 | In-process metric reads (for a health endpoint)? | Documented: use an OpenTelemetry metric reader. |
| Q-B-coreother03-02 | A `measured(instrument, op)` helper, and how is an aborted op counted? | Recipe only; the recipe counts `outcome = aborted` and records its duration. |

<details><summary>Ledger rows (2)</summary>

`C10:114` effect/Metric#enableRuntimeMetricsLayer; `C10:116` effect/Metric#enableRuntimeMetrics

</details>

### D-44 OpenTelemetry setup on fetch-only runtimes

**Status:** open (recommended option below, not decided)

- **User-owned:** no (Q-C24-02; R4 §4 item 16)
- **Context:** Browsers and edge workers have no Node SDK. R-B moved picks to the unified trace SDK package after the older web and base packages were deprecated, and left the context-manager choice open. 4 open rows and 16 source rows depend on the recommended setup.
- **Covers:** Q-C24-02. Open ledger rows: 4 (C24 ×1, C33 ×3). Open behaviour statements: 0. Source rows that mention these questions: 16.
- **Depends on:** D-25, D-42
- **Blocks:** "Observability with OpenTelemetry" page; `@better-effect/adapter-workers` and `@better-effect/adapter-lambda` conformance suites (CC-16); 4 open rows

| Option | What it is | Consequences (API, docs, risk) |
|---|---|---|
| a (recommended) | Prefer the runtime's native tracing where it exists (for example Workers observability); otherwise the unified trace SDK with an OTLP HTTP exporter, flushed per invocation through `waitUntil`; one tested recipe per runtime in the integration conformance suite | API: none. Docs: one section per runtime on "Observability with OpenTelemetry". Risk: native tracing differs per vendor. |
| b | Always the SDK plus exporter | API: none. Docs: uniform. Risk: duplicate spans where the runtime already traces. |
| c | A runtime-specific third-party SDK | API: none. Docs: one more dependency to vet. Risk: vendor lock-in for telemetry setup. |

**Recommended: option a** (recommended, not decided). It follows PT-31 Native first and keeps better-effect out of exporter business (C24: no export package of our own). Because D-42 carries the span on the op context, nesting does not depend on which setup is chosen. The per-invocation flush is the integration's job (D-25).

| Question | Asked | Recommended answer (not decided unless marked DECIDED) |
|---|---|---|
| Q-C24-02 | Recommended and tested setup on fetch-only runtimes? | Native runtime tracing where present; otherwise the unified trace SDK with an OTLP HTTP exporter flushed per invocation. |

<details><summary>Ledger rows (4)</summary>

`C24:14` effect/observability/Otlp#layerJson; `C33:104` platform/cloudflare/CloudflareTracer; `C33:105` platform/cloudflare/CloudflareTracer#make; `C33:116` platform/cloudflare/index#CloudflareTracer

</details>

### D-45 @better-effect/stream operator set and naming

**Status:** open (recommended option below, not decided)

- **User-owned:** no (Q-P03-01; R4 §4 items 4 and 10)
- **Context:** The accepted operator set is N-C08-05 plus N-C12-01 and N-C18-01. `batch` now names two different things: the `@better-effect/cache` loader (G1, G2) and a stream grouping operator. R-B found that upstream's stream timeout is an idle limit, not an overall deadline, and moved two rows to open. R1 RISK-04 accepts a smaller operator set, added to on demonstrated demand.
- **Covers:** Q-P03-01, Q-P03-02, Q-RB-02, Q-C30-02, Q-B-coreconc01-04, Q-B-coreconc04-03, Q-B-coreconc04-04, Q-B-coreconc04-05, Q-B-coreconc04-06, Q-B-coreconc04-07, Q-B-coreconc04-08, Q-B-coreconc04-09. Open ledger rows: 3 (C12 ×2, C30 ×1). Open behaviour statements: 11. Source rows that mention these questions: 59.
- **Depends on:** D-06, D-26
- **Blocks:** `@better-effect/stream` API spec; 40 snippet edits; "Streams" page; B-core-conc Stream statements

| Option | What it is | Consequences (API, docs, risk) |
|---|---|---|
| a (recommended) | Freeze the accepted set for 1.0; rename the stream operator to `chunk(src, { size, maxWait })`; add `idleTimeout(src, ms)`; `takeUntil(src, signal)` ends the stream cleanly; no `zip`, `zipLatest` or `changes` (docs show a generator each); WebSocket bridging is a recipe | API: one rename, one new operator. Docs: 40 `batch` rows re-spelled; 2 idle rows close. Risk: requests for more operators (RISK-04). |
| b | Keep both `batch` names, told apart by package | API: none. Docs: none. Risk: flat exports (D-26) make the clash visible in one file; hurts QG-07. |
| c | Ship the wider set from the upstream pages | API: a dozen more operators. Docs: bigger. Risk: RC-3; maintenance before demand. |

**Recommended: option a** (recommended, not decided). With flat exports, one name must mean one thing (CC-08 Naming), and `chunk` says what the stream operator does. An idle limit cannot be built from `takeUntil`, so it earns an operator. Everything else waits for demand, as RISK-04 says, and for the platform's async iterator helpers.

| Question | Asked | Recommended answer (not decided unless marked DECIDED) |
|---|---|---|
| Q-P03-01 | Operator scope of `@better-effect/stream`? | The accepted set (N-C08-05, N-C12-01, N-C18-01) plus `idleTimeout`; nothing else in 1.0. |
| Q-P03-02 | Idle-timeout operator? | Yes: `idleTimeout(src, ms)`. |
| Q-RB-02 | Two APIs named `batch`. | Rename the stream operator to `chunk`. |
| Q-C30-02 | A WebSocket bridge in `@better-effect/stream`? | Recipe on "Sockets: use the runtime"; no export. |
| Q-B-coreconc01-04 | `takeUntil(stream, signal)` on abort: clean end or `aborted`? | Clean end; the consumer settles `ok`. |
| Q-B-coreconc04-03 | Must operator iterators cancel an in-flight pull on `return()` or `throw()`? | Yes, for every operator that holds per-item work. |
| Q-B-coreconc04-04 | Do per-element callbacks receive a 0-based index? | Yes. |
| Q-B-coreconc04-05 | Does `mapOp` emit in source order, with an unordered option? | Ordered by default; `unordered: true` for completion order. |
| Q-B-coreconc04-06 | `switchMap`: is a replaced inner stream always closed, and is a throwing cleanup reported? | Closed, and reported as a defect (D-04 rule: defects are never hidden). |
| Q-B-coreconc04-07 | Sharing one source among consumers: eager `topic` recipe or a reference-counted share? | Eager `topic` recipe; no reference-counted operator in 1.0. |
| Q-B-coreconc04-08 | `throttle`: add a drop mode and a burst allowance? | Add the drop mode only (`onExcess: 'drop'`); no `burst` in 1.0. This narrows the batch's assumption. |
| Q-B-coreconc04-09 | A stream-level retry operator? | Recipe only. |

<details><summary>Ledger rows (3)</summary>

`C12:444` effect/Stream#timeout; `C12:445` effect/Stream#timeoutOrElse; `C30:273` effect/socket/Socket#toChannel

</details>

### D-46 Resource pool

**Status:** open (recommended option below, not decided)

- **User-owned:** no (Q-C10-02 (37 source rows; 24 behaviour statements))
- **Context:** Upstream ships a generic pool. G1's parity table has no pool row (H1 note). Database and HTTP clients bring their own pools, and DL-05 with PT-31 Native first argue for using them. 15 open ledger rows and the pool behaviour statements of B-core-conc-02 wait on this.
- **Covers:** Q-C10-02, Q-U-ROW-02. Open ledger rows: 15 (C09 ×1, C10 ×12, C27 ×1, C30 ×1). Open behaviour statements: 26. Source rows that mention these questions: 38.
- **Depends on:** nothing
- **Blocks:** `@better-effect/sync` API spec §1 scope; G1 parity row; 15 open rows; the pool behaviour statements in B-core-conc-02

| Option | What it is | Consequences (API, docs, risk) |
|---|---|---|
| a (recommended) | No pool. Use the client's pool or a generic pool library and lift `acquire` with `fromPromise`; the behaviour statements become the checklist for choosing a library | API: nothing. Docs: one section on "Coordination primitives". Risk: no typed acquire failure or signal-aware waiting unless the chosen library has them. |
| b | `pool({ acquire, min, max, idleTtl, validate })` in `@better-effect/sync`, with leases that fit scopes and signals | API: one sizeable primitive. Docs: a full page. Risk: pools are subtle (health checks, sizing, fairness); real maintenance for a need most users meet through their driver. |

**Recommended: option a** (recommended, not decided). Nothing in the pilot or the first worker needs a generic pool, and the clients that need pooling already have it. A pool is one of the costlier primitives to get right, which is the profile DL-05 says to leave to libraries. G1 gets an explicit parity row saying so.

| Question | Asked | Recommended answer (not decided unless marked DECIDED) |
|---|---|---|
| Q-C10-02 | Does better-effect ship a resource pool? | No. Client pools or a generic pool library, lifted with `fromPromise`. |
| Q-U-ROW-02 | `index#Pool` provisional row. | Same: no pool. |

<details><summary>Ledger rows (15)</summary>

`C09:737` effect/index#Pool; `C10:411` effect/Pool; `C10:412` effect/Pool#Pool; `C10:413` effect/Pool#Config; `C10:414` effect/Pool#Stats; `C10:419` effect/Pool#make; `C10:420` effect/Pool#makeWithTTL; `C10:421` effect/Pool#makeWithStrategy; `C10:422` effect/Pool#get; `C10:423` effect/Pool#use; `C10:424` effect/Pool#invalidate; `C10:425` effect/Pool#reserve; `C10:426` effect/Pool#stats; `C27:192` effect/rpc/RpcClient#makeProtocolWorker; `C30:355` effect/workers/Worker#WorkerPlatform

</details>

### D-47 Observable value (current value plus change stream)

**Status:** open (recommended option below, not decided)

- **User-owned:** no (Q-C12-01; R4 §4 item 12)
- **Context:** Upstream has a reference whose changes can be subscribed to. G1 says "no `Ref` (plain variables)" and has no row for the observable form (H1 note). The conversion built it ad hoc from `topic` plus a variable; 10 open rows.
- **Covers:** Q-C12-01, Q-U-ROW-04, Q-U-P03-03. Open ledger rows: 10 (C09 ×1, C12 ×9). Open behaviour statements: 6. Source rows that mention these questions: 16.
- **Depends on:** D-15
- **Blocks:** `@better-effect/sync` API spec §1 scope; G1 parity row; 10 open rows

| Option | What it is | Consequences (API, docs, risk) |
|---|---|---|
| a (recommended) | No primitive. Docs show the composition (`topic` with `replay: 1` and a variable) and point UI code to framework signals | API: nothing. Docs: one recipe on "Coordination primitives". Risk: the recipe is repeated where it is needed. |
| b | `observable<T>(initial)` in `@better-effect/sync` with `get`, `set`, `update`, `changes()` delivering the latest value | API: one primitive. Docs: one section. Risk: overlaps with UI state libraries (D-27) and with `topic`. |

**Recommended: option a** (recommended, not decided). On the server the need is rare and four lines long; in the UI the framework's own signals are the right tool (D-27). With `replay: 1` from D-15 the recipe starts with the current value, which was the missing piece.

| Question | Asked | Recommended answer (not decided unless marked DECIDED) |
|---|---|---|
| Q-C12-01 | Does `@better-effect/sync` get an observable value? | No; documented composition over `topic` with `replay: 1`. |
| Q-U-ROW-04 | `index#SubscriptionRef` provisional row. | Same. |
| Q-U-P03-03 | Same question from the P03 page. | Same. |

<details><summary>Ledger rows (10)</summary>

`C09:780` effect/index#SubscriptionRef; `C12:1` effect/SubscriptionRef; `C12:2` effect/SubscriptionRef#SubscriptionRef; `C12:5` effect/SubscriptionRef#make; `C12:6` effect/SubscriptionRef#changes; `C12:351` effect/TxSubscriptionRef; `C12:352` effect/TxSubscriptionRef#TxSubscriptionRef; `C12:353` effect/TxSubscriptionRef#make; `C12:361` effect/TxSubscriptionRef#changes; `C12:362` effect/TxSubscriptionRef#changesStream

</details>

### D-48 Semaphore and channel details

**Status:** open (recommended option below, not decided)

- **User-owned:** no (R4 §4 item 7 and §5)
- **Context:** The assumed shapes are `semaphore(n)` with `acquire({ permits?, signal?, partition? })` returning a disposable permit, and `channel` with `send`, `receive` and friends. The corpus is split about 30 to 30 between `using` and `await using` for permits. Upstream also has resize, peek and priority queues.
- **Covers:** Q-RB-05, Q-C11-06, Q-C10-04, Q-C12-03, Q-B-coreconc03-01, Q-B-coreconc03-02, Q-B-coreconc03-03, Q-B-coreconc03-04, Q-B-coreconc04-02. Open ledger rows: 5 (C10 ×1, C11 ×1, C12 ×3). Open behaviour statements: 18. Source rows that mention these questions: 65.
- **Depends on:** D-15
- **Blocks:** `@better-effect/sync` API spec (`semaphore`, `channel`); about 30 snippet edits; 5 open rows

| Option | What it is | Consequences (API, docs, risk) |
|---|---|---|
| a (recommended) | A permit is a synchronous `Disposable`: `using p = await sem.acquire()`. No `resize`, no `peek`, no priority option | API: as assumed, one disposal form. Docs: about 30 snippet edits. Risk: none; release is synchronous. |
| b | A permit is `AsyncDisposable` | API: `await using`. Docs: about 30 edits the other way. Risk: an await where nothing is awaited. |
| c | Option a plus `resize`, `peek` and a priority comparator | API: three additions. Docs: more. Risk: QG-01 surface for rare needs; priority scheduling is job-queue territory. |

**Recommended: option a** (recommended, not decided). Releasing a permit does no I/O, so the synchronous form is the truthful one. Adaptive limits, peeking and priority ordering each have a short recipe or a library that does it properly; none appears in the pilot.

| Question | Asked | Recommended answer (not decided unless marked DECIDED) |
|---|---|---|
| Q-RB-05 | Is a permit `Disposable` or `AsyncDisposable`? | Synchronous `Disposable`: `using p = await sem.acquire()`. |
| Q-C11-06 | `sem.resize(n)`? | No. |
| Q-C10-04 | `channel.peek()`? | No. |
| Q-C12-03 | Priority comparator on `channel`? | No; use a job-queue library or the heap-plus-`gate` recipe. |
| Q-B-coreconc03-01 | Invalid size and count arguments: `RangeError` or normalised? | Throw `RangeError` (misuse is a defect, DL-07). |
| Q-B-coreconc03-02 | May a channel or topic carry `undefined`? | No; the element type excludes `undefined`. |
| Q-B-coreconc03-03 | `capacity: 0` (rendezvous) on `channel`? | Yes, as assumed. |
| Q-B-coreconc03-04 | Graceful close while senders wait: one rule for `channel` and `topic`? | One rule for both: items already handed to a waiting send are delivered; sends started after close resolve `false`. This changes the batch's split assumption for `topic`. |
| Q-B-coreconc04-02 | `acquire({ permits: k })` with `k` above capacity: reject or wait forever? | Reject with `RangeError` (capacity is fixed, see Q-C11-06). |

<details><summary>Ledger rows (5)</summary>

`C10:574` effect/Queue#peek; `C11:315` effect/Semaphore#resize; `C12:247` effect/TxPriorityQueue#peek; `C12:251` effect/TxPriorityQueue#take; `C12:302` effect/TxQueue#peek

</details>

### D-49 memo and batch runtime contract

**Status:** open (recommended option below, not decided)

- **User-owned:** no (Q-C11-02; behaviour spec B-core-conc-01)
- **Context:** G2 §5.1 lists `batch(loader)` with DataLoader semantics; R-B aligned its options to `{ maxBatch, windowMs }` (still assumed). A batched or shared call serves several callers, each with its own deps and signal, so "whose deps, whose signal" must be defined. The same question arises for `memo` with `shareInFlight`.
- **Covers:** Q-C11-02, Q-C20-02, Q-B-coreconc01-01, Q-B-coreconc01-02, Q-B-coreconc01-03. Open ledger rows: 1 (C11 ×1). Open behaviour statements: 12. Source rows that mention these questions: 17.
- **Depends on:** D-23
- **Blocks:** `@better-effect/cache` API spec §3 and §4 (`batch`, `memo`); 1 open row plus 14 source rows; B-core-conc Cache and Request statements

| Option | What it is | Consequences (API, docs, risk) |
|---|---|---|
| a (recommended) | The loader is created where its deps are known (inside a `wire` factory) and has the plain signature `(keys, signal) => Promise<values>`; the shared call runs under its own signal that aborts only when every waiting caller has aborted. `memo` with `shareInFlight` follows the same rule and drops the pending entry at that moment. `peek` is synchronous. Defects are never cached | API: no `groupBy` option. Docs: one rule for both functions. Risk: a loader cannot vary by per-caller deps; it is built per deps set instead. |
| b | The batched function is an op run with the first caller's deps and signal | API: none. Docs: a caveat. Risk: one caller's abort or deps silently affect the others. |
| c | `batch(loader, { groupBy: (deps) => key })` splits batches by deps | API: one option. Docs: more to explain. Risk: complexity for a case that building the loader in `wire` already solves. |

**Recommended: option a** (recommended, not decided). Reference-counted abort is the only rule under which no caller can cancel or starve another, and putting the loader in the composition root removes the "whose deps" question instead of answering it with an option (CC-03 Dependencies). Not caching defects follows DL-07: a bug should surface on every call until fixed.

| Question | Asked | Recommended answer (not decided unless marked DECIDED) |
|---|---|---|
| Q-C11-02 | `batch` options and loader contract? | `batch(loader, { maxBatch, windowMs })`; loader is `(keys, signal) => Promise<values>` returning values in key order. |
| Q-C20-02 | Whose deps and signal does a shared loader call use? | The loader closes over its deps at construction; the call's signal aborts only when all waiters have aborted. No `groupBy`. |
| Q-B-coreconc01-01 | `memo` with `shareInFlight`: reference-counted abort and entry dropped? | Yes, as assumed. |
| Q-B-coreconc01-02 | Is `peek(key)` synchronous and `undefined` while loading? | Yes. |
| Q-B-coreconc01-03 | Does `memo` cache defects, and may a store persist them? | No to both. |

<details><summary>Ledger rows (1)</summary>

`C11:142` effect/RequestResolver#setDelayEffect

</details>

### D-50 Secrets: redacted, guard, and marking a config field secret

**Status:** open (recommended option below, not decided)

- **User-owned:** no (Q-C11-01; accepted page proposal `redacted`/`reveal`)
- **Context:** `redacted`/`reveal` in `@better-effect/config` is accepted from the pages but is in neither G1 nor G2 (H1 note). R-B aligned which rows define it and which use it. Still open: a guard, a wipe, and how a field is marked secret when the schema is an arbitrary Standard Schema validator that cannot be introspected.
- **Covers:** Q-C11-01, Q-U-ROW-03, Q-U-P05-03, Q-B-coreother01-03. Open ledger rows: 3 (C09 ×1, C11 ×2). Open behaviour statements: 4. Source rows that mention these questions: 6.
- **Depends on:** D-32
- **Blocks:** `@better-effect/config` API spec; G1 parity table and G2 §5.1 `@better-effect/config` row; 3 open rows (Redacted); B-Config secret statements

| Option | What it is | Consequences (API, docs, risk) |
|---|---|---|
| a (recommended) | `redacted(value)`, `reveal(secret)`, `isRedacted(x)` and a schema wrapper `secret(schema)` whose output is `Redacted<Out>` and whose issues never contain the value. No wipe or dispose | API: four exports in `@better-effect/config`. Docs: G1 parity row added. Risk: `secret(schema)` must scrub messages from any validator. |
| b | Option a without `secret(schema)`: wrap after decoding (`redacted(cfg.token)`) | API: three exports. Docs: one more manual step. Risk: an invalid secret can leak through the validator's own message before it is wrapped. |
| c | Option a plus `Symbol.dispose` on `Redacted` to "wipe" | API: one more behaviour. Docs: a caveat that strings cannot be zeroed. Risk: false sense of security. |

**Recommended: option a** (recommended, not decided). A wrapper schema is implementable against the Standard Schema interface alone (it delegates validation and wraps the output), so it is validator-neutral, and it closes the one real leak: the error message for an invalid secret. A guard is needed by logger integrations. A wipe cannot be honest for strings, so it is left out.

| Question | Asked | Recommended answer (not decided unless marked DECIDED) |
|---|---|---|
| Q-C11-01 | Guard and wipe for `Redacted`? | Guard yes (`isRedacted`); wipe no. |
| Q-U-ROW-03 | `index#Redacted`: a tiny secret wrapper in `@better-effect/config`? | Yes: `redacted`/`reveal`, as accepted. |
| Q-U-P05-03 | How is a field marked secret with an arbitrary validator? | `secret(schema)` wrapper. |
| Q-B-coreother01-03 | Same, plus defaults and leaks. | `secret(schema)`; a default comes back wrapped; an invalid secret never appears in the `ConfigError`. |

<details><summary>Ledger rows (3)</summary>

`C09:749` effect/index#Redacted; `C11:57` effect/Redacted#isRedacted; `C11:60` effect/Redacted#wipeUnsafe

</details>

### D-51 @better-effect/config sources: env shape, absence, layering, expansion

**Status:** open (recommended option below, not decided)

- **User-owned:** no (behaviour spec B-core-other-01 (all assumed answers))
- **Context:** `config(schema, source)` with `envSource`, `dirSource` and `jsonSource` is the API (G1, CONVENTIONS; N-C08-04). Upstream decides whether an environment variable is a leaf, an object or a list by walking the schema, which Standard Schema does not allow. The behaviour spec therefore recorded every env-shape rule as an assumption. Prototype pollution through keys such as `__proto__` is a known vulnerability class.
- **Covers:** Q-B-coreother01-01, Q-B-coreother01-02, Q-B-coreother01-04, Q-B-coreother01-05, Q-B-coreother01-06, Q-B-coreother01-07, Q-B-coreother01-08, Q-B-coreother01-09, Q-B-coreother01-10, Q-B-coreother01-11, Q-B-coreother01-12. Open ledger rows: 0. Open behaviour statements: 19. Source rows that mention these questions: 0.
- **Depends on:** D-32, D-50
- **Blocks:** `@better-effect/config` API spec §3 and §4; 19 behaviour statements in B-core-other-01; "Configuration" page

| Option | What it is | Consequences (API, docs, risk) |
|---|---|---|
| a (recommended) | Confirm the assumed set: `envSource` is flat by default with opt-in `separator`, `prefix` and `constantCase`; conflicts and index gaps are typed `ConfigError`s; empty strings are absent in env-like sources (`keepEmpty` to keep them); `config` validates a null-prototype copy; a throwing source is a `ConfigError` with `cause`; the env record is read once per run; layering is a plain spread; coercions and `.env` expansion are tested docs recipes; `dirSource` reads everything unless `include` is given | API: four `envSource` options, one `dirSource` option. Docs: one page "Configuration". Risk: differs from upstream where upstream used schema knowledge. |
| b | Always-nested env source with a fixed separator | API: fewer options. Docs: simpler. Risk: surprises with names that contain the separator (`NODE_ENV`). |
| c | Ship coercion helpers and an expansion function as exports | API: five or more exports. Docs: fuller. Risk: `@better-effect/config` grows parsing rules of its own (DL-03). |

**Recommended: option a** (recommended, not decided). Flat by default is the only shape that needs no schema knowledge and never guesses; nesting is then a visible choice, and conflicts fail loudly instead of picking a winner. The null-prototype copy should be decided before the first release and pinned by a conformance test. Coercions stay recipes because validators already transform values. No expansion library is recommended yet: the registry lookup recorded in the behaviour spec returned an implausible version and must be re-verified first.

| Question | Asked | Recommended answer (not decided unless marked DECIDED) |
|---|---|---|
| Q-B-coreother01-01 | Is an empty string absent by default in env-like sources? | Yes, with `keepEmpty: true` to keep it; object sources treat only `undefined` as absent. |
| Q-B-coreother01-02 | A throwing source: typed `ConfigError` or defect? | Typed `ConfigError` with `cause`; a missing file is absence. |
| Q-B-coreother01-04 | Coercion helpers as exports or recipes? | Recipes, each with a snippet test owned by the docs pipeline (D-60). |
| Q-B-coreother01-05 | Validate a null-prototype copy with own keys only? | Yes; pinned by a pollution test. |
| Q-B-coreother01-06 | Flat or nested env source; conflicts? | Flat by default, opt-in `separator`; conflicts and empty segments are typed errors. |
| Q-B-coreother01-07 | Indexed lists in env variables? | Supported in separator mode; gaps fail; non-canonical indices are object keys. |
| Q-B-coreother01-08 | Env naming options and a variable-name hint? | `prefix`, `separator`, `constantCase`; issues carry the logical path plus the looked-up variable name as `key`. |
| Q-B-coreother01-09 | When is the env record read? | Once at the start of each `config` run. |
| Q-B-coreother01-10 | A layering helper? | No; shallow spread of loaded objects. |
| Q-B-coreother01-11 | `.env` variable expansion? | A tested docs recipe; no library pick until one is re-verified. |
| Q-B-coreother01-12 | Does `dirSource` read every file? | Yes, unless `include` lists the entries. |

### D-52 @better-effect/schedule details: policy typing, repeat, fallback, …

**Status:** open (recommended option below, not decided)

- **User-owned:** no (Q-P03-06, Q-P03-07 and related; behaviour spec)
- **Context:** The policy is a plain function of `info` (accepted from the pages); `fallback` is N-C09-01. CC-06 Retries says every retry is bounded. Two behaviour batches assumed different meanings for `times`: one reads `times: n` as n retries (n + 1 runs), the other as n runs in total. R-B moved `Schedule#setInputType` to open because its answer presumed generic policies.
- **Covers:** Q-P03-06, Q-P03-07, Q-C01-03, Q-U-P02-40, Q-U-P02-41, Q-U-P03-01, Q-B-coreconc01-08, Q-B-coreother02-06, Q-B-coreother02-07, Q-B-coreother02-08, Q-B-coreother02-09, Q-B-coreother02-10, Q-B-coreconc03-11. Open ledger rows: 2 (C01 ×1, C11 ×1). Open behaviour statements: 6. Source rows that mention these questions: 12.
- **Depends on:** D-12
- **Blocks:** `@better-effect/schedule` API spec §3 and §4; G3 CC-06 wording; B-core-conc and B-core-other schedule statements (two batches disagree today); 2 open rows

| Option | What it is | Consequences (API, docs, risk) |
|---|---|---|
| a (recommended) | `Policy<E, A>` is generic and inferred from the op. `times` counts retries everywhere (`times: 0` means one run). `repeat(op, { until })` exists for polling a successful value; `retryIf` stays for values that are failures in disguise (B-01). `repeat` may be unbounded when a signal ends it; `retry` is always bounded. `onAttempt` info carries `{ attempt, step, stepAttempt, delay }` and reports an abort as its own event. In `fallback`, a non-retryable error is final | API: one generic, one `repeat` option, two info fields. Docs: CC-06 wording gains the `repeat` exemption. Risk: `until` and `retryIf` overlap and need one clear paragraph. |
| b | Same, but `times` counts total runs | API: same. Docs: "three tries" reads naturally. Risk: `retry(op, { times: 1 })` would mean "never retry", which is surprising. |
| c | Untyped `info.error` and `info.value`; no `until` | API: smallest. Docs: casts in recipes; polling written as `retryIf`. Risk: unsafe casts in the most copied recipes. |

**Recommended: option a** (recommended, not decided). The function is called `retry`, so `times` should count retries; that also matches D-12's numbering (attempt 1 is followed by retry 1). Generic policies remove casts from the Retry-After and polling recipes at no run-time cost. `repeat` with `until` gives polling the name people search for without removing value-based retry, which R3 B-01 requires. The two behaviour batches must be aligned to this answer.

| Question | Asked | Recommended answer (not decided unless marked DECIDED) |
|---|---|---|
| Q-P03-06 | Generic `Policy<E, A>`? | Yes, inferred from the op. |
| Q-P03-07 | `repeat(op, { until })`? | Yes; `retryIf` stays for B-01. |
| Q-C01-03 | Does `onAttempt` info carry the upcoming delay? | Yes: `delay` in ms, `undefined` when no retry follows. |
| Q-U-P02-40 | Aligned cadence `every: ms`? | No option; a custom policy reads `info.startedAt`. |
| Q-U-P02-41 | Is an unbounded `repeat` allowed? | Yes when a signal ends it; `retry` stays bounded. |
| Q-U-P03-01 | Same question, reused. | Same. |
| Q-B-coreconc01-08 | Is `times: n` the number of retries? | Yes: n retries, n + 1 runs; policy `attempt` is 1 at the first retry decision. |
| Q-B-coreother02-06 | `times` in a `fallback` step: total tries or retries? | Retries, the same meaning as in `retry`; this differs from that batch's assumption and its statements need re-basing. |
| Q-B-coreother02-07 | `onAttempt` fields `attempt`, `step`, `stepAttempt`? | Yes, all three, same numbering base. |
| Q-B-coreother02-08 | May a `fallback` step build its deps lazily, and what if that fails? | Yes; a failed factory counts as a failed attempt of that step. |
| Q-B-coreother02-09 | What does `onAttempt` report on abort? | A distinct `aborted` event; exactly one end event per started attempt. |
| Q-B-coreother02-10 | `retryIf` returns false inside `fallback`: fail or next step? | Fail immediately; failover follows exhaustion only. |
| Q-B-coreconc03-11 | Which jitter does the default policy apply, and is its random source injectable? | Whatever PT-20 specifies (not readable from `ref/`; to check in Zephyr G8); where PT-20 is silent, full jitter. The source is the ambient `random()` (D-09). |

<details><summary>Ledger rows (2)</summary>

`C01:126` ai-docs/06_schedule/10_schedules#instrumentedRetrySchedule; `C11:260` effect/Schedule#setInputType

</details>

### D-53 @better-effect/test: fakeClock surface, assertions, shared deps

**Status:** open (recommended option below, not decided)

- **User-owned:** no (Q-P03-05 and related)
- **Context:** G2 §5.1 gives `@better-effect/test` `fakeClock`, a deterministic scheduler, `fakeDeps` and `expectFailure(tag)`. The corpus uses only `clock.advance` and `clock.set`. CONVENTIONS adds that `fakeDeps` throws on an unscripted member.
- **Covers:** Q-P03-05, Q-C40-03, Q-C40-05, Q-B-coreother02-05. Open ledger rows: 1 (C30 ×1). Open behaviour statements: 13. Source rows that mention these questions: 14.
- **Depends on:** D-01, D-09, D-11
- **Blocks:** `@better-effect/test` API spec; G2 §5.1 `@better-effect/test` row; 1 open row (TestClock); behaviour conformance harness

| Option | What it is | Consequences (API, docs, risk) |
|---|---|---|
| a (recommended) | `fakeClock({ now? })` starts at epoch 0, with `advance(ms)`, `set(date)` and `pending`; no stall warning (the test runner's timeout catches a stuck test). Two narrowing assertions that work in any runner: `expectOk(result)` returns the value and `expectFailure(result, tag)` returns the error. Suite-shared deps are written by hand; `@better-effect/test` stays runner-neutral | API: one more assertion than G2. Docs: one page "Testing". Risk: none. |
| b | Add `runAll`, a stall warning and Vitest-aware suite helpers | API: several helpers tied to one runner. Docs: richer. Risk: runner coupling. |
| c | No assertion helpers at all | API: smallest. Docs: `toMatchObject` everywhere. Risk: tests lose type narrowing and get verbose. |

**Recommended: option a** (recommended, not decided). Tests need exactly three clock controls, and a fixed start makes snapshots stable. Narrowing assertions pay for themselves in every test and can throw plain errors, so they need no runner. Anything runner-specific belongs in the runner.

| Question | Asked | Recommended answer (not decided unless marked DECIDED) |
|---|---|---|
| Q-P03-05 | `fakeClock` control surface? | `fakeClock({ now? })`, `advance`, `set`, `pending`; no stall warning. |
| Q-C40-03 | Narrowing assertion helpers? | `expectOk` and `expectFailure(result, tag)`; outcomes are checked on `settle` results with ordinary `expect`. |
| Q-C40-05 | Suite-shared deps helper; runner-neutral or Vitest-aware? | No helper; runner-neutral. |
| Q-B-coreother02-05 | Where does `fakeClock()` start? | Epoch 0. |

<details><summary>Ledger rows (1)</summary>

`C30:305` effect/testing/TestClock#TestClock

</details>

### D-54 HTTP server integrations: surface and error rendering

**Status:** open (recommended option below, not decided)

- **User-owned:** no (Q-C21-01; Q-C22-04)
- **Context:** G2 §5.1 lists Hono, Fastify and oRPC integrations but not what they export. The conversion assumed `opRoute(make, { deps, failures })` for Hono and Fastify and `opHandler(make, { deps, failures })` for oRPC: the integration runs the op with the request's signal, maps each declared failure through an exhaustive record keyed by tag, and lets defects reach the framework's error handler (DL-07). CC-16 Integration conformance needs a contract to test.
- **Covers:** Q-C21-01, Q-C22-04, Q-C21-03. Open ledger rows: 6 (C21 ×5, C22 ×1). Open behaviour statements: 9. Source rows that mention these questions: 41.
- **Depends on:** D-32
- **Blocks:** API specs `adapter-hono`, `adapter-fastify`, `adapter-orpc`; HTTP conformance suite (CC-16); 6 open rows; B-http statements

| Option | What it is | Consequences (API, docs, risk) |
|---|---|---|
| a (recommended) | Confirm that surface. `failures` must be exhaustive, including `ParseError` when input is decoded; no default problem responder; RFC 9457 output is a five-line recipe | API: one function per integration. Docs: one page "HTTP APIs: bring a router". Risk: every route states its failure mapping. |
| b | Same surface plus a default renderer (`ParseError` to 400, others to 500) and a `problem()` helper | API: two more exports per integration. Docs: shorter routes. Risk: silent defaults for failures the author forgot (against "declared, then checked"). |
| c | No route helper; hand-written `run` plus `toResponse` in each handler | API: none. Docs: six lines per route. Risk: the signal or a failure branch is forgotten. |

**Recommended: option a** (recommended, not decided). The exhaustive `failures` record is the HTTP equivalent of `recover`: the compiler lists what you forgot (QG-10). A default renderer would hide exactly that. The helper also guarantees the request signal is forwarded (CC-02), which is the most commonly missed line.

| Question | Asked | Recommended answer (not decided unless marked DECIDED) |
|---|---|---|
| Q-C21-01 | Integration surface? | `opRoute(make, { deps, failures })` (Hono, Fastify) and `opHandler(make, { deps, failures })` (oRPC), with exhaustive `failures`. |
| Q-C22-04 | What do the Hono and Fastify integrations export? | `opRoute` only. |
| Q-C21-03 | A `problem()` responder and default rendering? | No; an app-owned recipe for RFC 9457. |

<details><summary>Ledger rows (6)</summary>

`C21:73` effect/http-api/HttpApiSchema#asProblem; `C21:186` effect/http-api/index#HttpApiBuilder; `C21:292` effect/http-api/HttpApiError#Problem; `C21:344` effect/http-api/HttpApiMiddleware#ProblemDetails; `C21:345` effect/http-api/HttpApiMiddleware#layerProblemDetails; `C22:471` effect/http/index#HttpEffect

</details>

### D-55 HTTP client: fetch lifter and generated clients

**Status:** open (recommended option below, not decided)

- **User-owned:** no (Q-C22-01)
- **Context:** There is no `@better-effect/http`: the client is `fetch` (C22). Every project still writes the same lifter: a `send` op, `NetworkError`, `HttpStatusError` and a policy that honours `Retry-After`. The behaviour spec asked who cancels a response body nobody reads.
- **Covers:** Q-C22-01, Q-C39-05, Q-B-coreother02-14. Open ledger rows: 2 (C22 ×1, C39 ×1). Open behaviour statements: 2. Source rows that mention these questions: 11.
- **Depends on:** D-14
- **Blocks:** "HTTP client: use fetch" page; 2 open rows; possible `adapter-fetch` spec later

| Option | What it is | Consequences (API, docs, risk) |
|---|---|---|
| a (recommended) | A tested recipe on "HTTP client: use fetch" for 1.0, with a stated promotion rule: if the pilot and the first worker both copy it, it becomes a small package. The recipe cancels an unread body when the op finishes unless the op returns the stream. Generated SDK clients are lifted with one generic `fromPromise` wrapper shown in docs | API: nothing yet. Docs: one page with a snippet test. Risk: copies drift until promotion. |
| b | Ship `@better-effect/adapter-fetch` now | API: one package (`send`, two failure classes, one policy). Docs: shorter. Risk: an eleventh integration against RISK-05 before any demand is measured. |
| c | Put the lifter in `@better-effect/core` | API: core grows. Docs: shortest. Risk: QG-08 budget and C-03 scope. |

**Recommended: option a** (recommended, not decided). The lifter is small but not trivial, so it deserves a tested recipe; whether it deserves a package is an empirical question the pilot will answer within S2 (D-14's admission test 3). Keeping it out of core protects the 3 kB budget.

| Question | Asked | Recommended answer (not decided unless marked DECIDED) |
|---|---|---|
| Q-C22-01 | Ship a `fetch` lifter, and where? | A tested recipe now; promote to a package if the pilot and first worker both copy it. |
| Q-C39-05 | Lift generated clients to `Result`? | One generic `fromPromise` wrapper in docs; no codegen plugin. |
| Q-B-coreother02-14 | Who cancels an unread response body? | The recipe: a child controller aborted when the op finishes, unless the op returns the stream. |

<details><summary>Ledger rows (2)</summary>

`C22:467` effect/http/index#HttpClient; `C39:179` tools/openapi-generator/OpenApiGenerator#OpenApiGenerator

</details>

### D-56 RPC integration: client lifting, streaming, JSON-RPC

**Status:** open (recommended option below, not decided)

- **User-owned:** no (Q-C21-02; Q-C27-01; Q-C27-02)
- **Context:** RPC maps to `@better-effect/adapter-orpc` (C27). Three things are open: lifting a contract client into ops with failures derived from the contract's error map, how a streaming procedure fits when an op returns one result, and JSON-RPC 2.0 interop.
- **Covers:** Q-C21-02, Q-C27-01, Q-C27-02. Open ledger rows: 6 (C01 ×1, C21 ×1, C27 ×4). Open behaviour statements: 6. Source rows that mention these questions: 32.
- **Depends on:** D-06, D-24
- **Blocks:** `@better-effect/adapter-orpc` API spec; 6 open rows; RPC conformance suite (CC-16)

| Option | What it is | Consequences (API, docs, risk) |
|---|---|---|
| a (recommended) | `clientOps(client)` ships as beta in `@better-effect/adapter-orpc`. A streaming procedure is an op that returns an async iterable: failures before the first item are typed, items after that follow D-06 (plain items; a `Result` item for an expected mid-stream failure). JSON-RPC is a recipe page | API: one beta export. Docs: one page "RPC: bring oRPC". Risk: `clientOps` depends on the contract library's error-map types staying stable. |
| b | No `clientOps`; `fromPromise` per call with an app-owned mapper | API: none. Docs: one wrapper per procedure. Risk: typed failures are lost at the first network boundary. |
| c | A JSON-RPC integration as well | API: one more package. Docs: more. Risk: fails D-14's admission rule. |

**Recommended: option a** (recommended, not decided). The client side is where typed failures are easiest to lose, and the contract already lists them, so deriving ops from it is real value for little code. Streaming follows D-06 so that streams mean the same thing in-process and across the wire.

| Question | Asked | Recommended answer (not decided unless marked DECIDED) |
|---|---|---|
| Q-C21-02 | Ship `clientOps(client)`? | Yes, as beta. |
| Q-C27-01 | How does a streaming procedure meet the integration? | An op returning an async iterable; setup failures typed, mid-stream per D-06. |
| Q-C27-02 | JSON-RPC 2.0 interop? | Recipe page "JSON-RPC: bring a library"; no integration, no OpenRPC generator. |

<details><summary>Ledger rows (6)</summary>

`C01:156` ai-docs/51_http-server/10_basics#ApiClient; `C21:45` effect/http-api/HttpApiClient#make; `C27:68` effect/rpc/RpcSchema#Stream; `C27:94` effect/rpc/RpcSerialization#jsonRpc; `C27:157` effect/rpc/OpenRpc#fromRpcGroup; `C27:184` effect/rpc/RpcClient#make

</details>

### D-57 SQL integrations: helpers, error classifier, edge cases

**Status:** open (recommended option below, not decided)

- **User-owned:** no (Q-C29-02; Q-C36-01..03 (helper existence is D-14, Q-C29-01))
- **Context:** There is no `@better-effect/sql`: `deps: { db }` holds a Kysely or Drizzle instance and a transaction is passed as the `db` dep (C29). The assumed helpers are `transaction(body)` and `query(run)`. Drivers surface raw errors; upstream sorts them into eleven reasons. Some databases have no interactive transactions, and some drivers only synchronous ones.
- **Covers:** Q-C29-02, Q-C36-01, Q-C36-02, Q-C36-03, Q-B-coreother03-01. Open ledger rows: 2 (C29 ×2). Open behaviour statements: 7. Source rows that mention these questions: 21.
- **Depends on:** D-14
- **Blocks:** API specs `adapter-drizzle`, `adapter-kysely`; SQL conformance suite; 2 open rows plus 36 source rows on the helpers; D-34

| Option | What it is | Consequences (API, docs, risk) |
|---|---|---|
| a (recommended) | Each SQL integration ships `transaction`, `query` and a small classifier `toDbFailure(cause)` returning a flat union (`UniqueViolation`, `ConstraintViolation`, `Deadlock`, `SerializationFailure`, `DbTimeout`, `ConnectionFailed`, catch-all `DbError`). `transaction` is not exported for drivers without interactive transactions, so misuse is a compile error. Docs name first-party dialects only. Embedded databases get a documented exception: migrate in the `wire` factory | API: three functions and seven classes per integration. Docs: one page "SQL: bring a query builder". Risk: per-driver code tables to maintain (RISK-05), contained by the conformance suite (CC-16). |
| b | Helpers without a classifier; apps map driver errors | API: smaller. Docs: a mapping recipe per driver. Risk: retry decisions (deadlock, serialisation) are re-derived in every app. |
| c | The full eleven-reason classifier with retryable flags | API: larger union. Docs: complete. Risk: flags on errors contradict the rule that retryability lives in retry options. |

**Recommended: option a** (recommended, not decided). Retrying a deadlock and not retrying a unique violation is the main reason to classify at all (CC-06 Retries), and seven tags cover it. Leaving `transaction` out where the database cannot do it turns a run-time surprise into a type error (QG-10).

| Question | Asked | Recommended answer (not decided unless marked DECIDED) |
|---|---|---|
| Q-C29-02 | Ship a driver-error classifier? | Yes: `toDbFailure(cause)` with seven flat tags, no retryable flag. |
| Q-C36-01 | Name community dialects in docs? | No; first-party routes only. |
| Q-C36-02 | `transaction(body)` on databases without interactive transactions? | Not exported for those drivers; docs show the atomic batch form. Same for synchronous-only drivers. |
| Q-C36-03 | Migrations for embedded databases? | A documented exception: run the builder's migrate step in the `wire` factory. |
| Q-B-coreother03-01 | Missing or unloadable migration files in the `migrate()` recipe: typed failure or defect? | Typed `MigrationFailed`, as assumed. |

<details><summary>Ledger rows (2)</summary>

`C29:55` effect/sql/SqlError#SqlErrorReason; `C29:60` effect/sql/SqlError#classifySqliteError

</details>

### D-58 @better-effect/adapter-ai surface details

**Status:** open (recommended option below, not decided)

- **User-owned:** no (C07 proposals N-C07-01..06 (package existence is D-14))
- **Context:** C07 proposed `generate`, `stream`, `embed`, `opTool`, `toAiFailure` and the `AiFailure` classes over the `ai` package, with `maxRetries: 0` so that retries live only in `@better-effect/schedule` (CC-06). The underlying SDKs swallow throws inside tools, which conflicts with DL-07.
- **Covers:** Q-C07-03, Q-C07-04, Q-C07-05, Q-C07-06, Q-C04-02. Open ledger rows: 4 (C07 ×4). Open behaviour statements: 11. Source rows that mention these questions: 31.
- **Depends on:** D-14, D-24, D-42
- **Blocks:** `@better-effect/adapter-ai` API spec; 4 open rows; B-ai batches; MCP recipe wording

| Option | What it is | Consequences (API, docs, risk) |
|---|---|---|
| a (recommended) | Confirm the eight failure tags and a replaceable classifier; finish reasons stay values. In a tool, declared typed failures are rendered for the model through an exhaustive `failures` map and defects abort the whole call. The app registers GenAI telemetry at the composition root. No conversation helper: history is an array the caller owns. Provider-defined tools pass through unchanged | API: six exports as proposed. Docs: one page "AI: models, tools and structured output". Risk: aborting on a tool defect is stricter than the SDK default. |
| b | Follow the SDK default: a throw inside a tool becomes a tool-error part and the model continues | API: same. Docs: simpler. Risk: bugs are fed to the model as text and hidden from error tracking. |
| c | Add a `conversation(store, id)` helper and adapter-registered telemetry | API: more exports. Docs: batteries included. Risk: state and setup the app should own. |

**Recommended: option a** (recommended, not decided). The distinction between a failure the model can act on and a bug nobody planned for is the core idea of the library (CC-01, DL-07), and it matters more when the consumer is a model. The same rule applies to MCP tool results, where leaking an internal message to a client is a security concern. Everything else stays with the SDK or the app (DL-03).

| Question | Asked | Recommended answer (not decided unless marked DECIDED) |
|---|---|---|
| Q-C07-03 | `AiFailure` tag set and classifier? | The eight tags; finish reasons stay values; `maxRetries: 0`; classifier replaceable per call. |
| Q-C07-04 | Failures and defects inside a tool? | Declared failures are rendered through `failures`; defects abort the call. For MCP, a defect becomes a generic error text. |
| Q-C07-05 | Who emits GenAI telemetry? | The app registers the SDK's integration; `traced` supplies the parent. |
| Q-C07-06 | Conversation state? | Nothing ships; an array plus the app's key-value port. |
| Q-C04-02 | Provider-defined tools: opaque or hidden? | Passed through unchanged. |

<details><summary>Ledger rows (4)</summary>

`C07:129` effect/ai/Telemetry#CurrentSpanTransformer; `C07:137` effect/ai/Tool#FailureMode; `C07:230` effect/ai/Chat#Persistence; `C07:923` effect/ai/index#AiError

</details>

### D-59 Release engineering gates

**Status:** open (recommended option below, not decided)

- **User-owned:** no (Q-C38-01, Q-C38-03, Q-C39-02, Q-C39-04)
- **Context:** QG-06 promises an API surface diff gate, QG-08 a footprint budget, CC-11 Stability and versioning stability tags enforced by CI. G2 names no tools. The upstream tools packages were converted to tooling recipes (C38, C39).
- **Covers:** Q-C38-01, Q-C38-03, Q-C39-02, Q-C39-04. Open ledger rows: 8 (C38 ×5, C39 ×3). Open behaviour statements: 0. Source rows that mention these questions: 39.
- **Depends on:** D-17
- **Blocks:** Repository bootstrap (G0 "Repository and delivery"); CI preflight; 8 open rows; D-60

| Option | What it is | Consequences (API, docs, risk) |
|---|---|---|
| a (recommended) | API gate: a committed API report per package, failing CI when it changes without a changeset. Size gate: a size-budget tool run per entry point. Stability vocabulary: the TSDoc standard tags (`@public`, `@beta`, `@alpha`, `@deprecated`). Releases: changesets with provenance publishing straight to `latest`, all packages versioned together; no promotion step | API: none. Docs: "Tooling" page and G2 §7. Risk: fixed versioning bumps untouched packages. |
| b | Custom diff and promotion scripts like upstream | API: none. Docs: more to maintain. Risk: owning tools that exist off the shelf. |
| c | Custom `@stability` tag and `@since` kept as required | API: none. Docs: own vocabulary. Risk: tools do not understand it. |

**Recommended: option a** (recommended, not decided). Each gate maps to an existing tool that already understands the standard tags, so the gates exist on day one instead of after a tooling project (PT-31 Native first). Fixed versioning makes "which versions work together" a non-question for users (QG-06).

| Question | Asked | Recommended answer (not decided unless marked DECIDED) |
|---|---|---|
| Q-C38-01 | Which tool is the API surface gate? | A committed API report per package, checked in CI. |
| Q-C38-03 | Which tool measures the footprint budget? | A size-budget tool with one entry per subpath. |
| Q-C39-02 | Stability tag vocabulary; is `@since` required? | TSDoc standard tags; `@since` optional, generated from the changelog where wanted. |
| Q-C39-04 | Release flow? | Changesets with provenance, fixed versioning, publish to `latest`; no promotion script. |

<details><summary>Ledger rows (8)</summary>

`C38:53` tools/api-diff/Diff; `C38:54` tools/api-diff/Diff#diffSnapshots; `C38:89` tools/api-diff/Model#ChangeClassification; `C38:104` tools/bundle/Cli; `C38:105` tools/bundle/Cli#cli; `C39:87` tools/jsdocs/Jsdocs#JSDocStability; `C39:129` tools/npm-promote/NpmPromote; `C39:139` tools/npm-promote/NpmPromote#promote

</details>

### D-60 Docs pipeline: sources of truth and example testing

**Status:** open (recommended option below, not decided)

- **User-owned:** no (Q-C38-02, Q-C39-01, Q-C39-03, Q-C01-01 and related)
- **Context:** The conversion ledger already has one row per upstream export with disposition, target and reason, which is the shape upstream keeps by hand for its migration guide. CC-12 AI readiness needs an API manifest per version; CC-14 Proofs forbids unproven numbers. R4 BP-02 asks for snippets to be type-checked.
- **Covers:** Q-C01-01, Q-C38-02, Q-C39-01, Q-C39-03, Q-P05-01, Q-U-P05-01, Q-U-P02-24, Q-B-coreother02-11. Open ledger rows: 7 (C38 ×2, C39 ×5). Open behaviour statements: 1. Source rows that mention these questions: 54.
- **Depends on:** D-19, D-26, D-59
- **Blocks:** Website build; `@better-effect/codemod` tables; `api-manifest.json` shape; 7 open rows; D-51 recipe tests

| Option | What it is | Consequences (API, docs, risk) |
|---|---|---|
| a (recommended) | The ledger is the published source of the "Migration index" and of the codemod tables. The API manifest is generated from TypeDoc output and carries signature text and a link to the migration row. Doc examples use plain `expect` and are type-checked and run in CI. The cookbook is grouped by better-effect page, with a table back to upstream modules. The FAQ publishes no benchmark number until the G6 harness produces it | API: none. Docs: three generators. Risk: the ledger must be kept in sync with the code after 1.0. |
| b | Hand-written migration guide and manifest | API: none. Docs: slower. Risk: drift; no "missing row" check. |
| c | Output-comment assertions (`// => 3`) with a home-made transform | API: none. Docs: shorter examples. Risk: a 150-line transform to own. |

**Recommended: option a** (recommended, not decided). The ledger is complete (18,367 ids, 0 missing) and machine-checked, which no hand-written guide will be; publishing it makes the migration claim verifiable (QG-07, CC-14). Plain `expect` works with off-the-shelf tooling today.

| Question | Asked | Recommended answer (not decided unless marked DECIDED) |
|---|---|---|
| Q-C01-01 | Cookbook: mirror upstream page for page, or regroup? | Regroup by better-effect page; keep a mapping table to the upstream modules. |
| Q-C38-02 | Source of truth for the migration reference? | The conversion ledger, published as "Migration index". |
| Q-C39-01 | Persisted extraction model or straight from TypeDoc? | Generate the manifest from TypeDoc output; record = id, kind, summary, tags, signature text, migration link. |
| Q-C39-03 | Assertion style in doc examples? | Plain `expect`. |
| Q-P05-01 | Which benchmark numbers and hardware does the FAQ publish? | None until the G6 harness (QS-04, QS-10) produces them with a stated hardware profile. |
| Q-U-P05-01 | Same question, un-numbered. | Same. |
| Q-U-P02-24 | Browser and edge story for files? | One short note (origin-private file system, object storage SDKs) on "Files, paths and terminals: use the runtime". |
| Q-B-coreother02-11 | Rules promised by a "list files by pattern" recipe? | The three assumed rules, as a tested recipe using an app-owned `FsError` (D-14). |

<details><summary>Ledger rows (7)</summary>

`C38:45` tools/api-diff/Annotations; `C38:46` tools/api-diff/Annotations#MigrationAnnotation; `C39:35` tools/doctest/index#Transform; `C39:59` tools/doctest/Transform; `C39:60` tools/doctest/Transform#transform; `C39:104` tools/jsdocs/Jsdocs#JSDocApi; `C39:114` tools/jsdocs/Jsdocs#JSDocModel

</details>

### D-61 Core runtime rules surfaced by the behaviour spec

**Status:** DECIDED (DL-66, DL-76): Decided by the user, 30 Nov 2026 (DL-66, DL-76): closed as a whole; the seven sub-rules follow JavaScript: `all` takes any iterable; combinators check abort before the next step; a body that finishes normally after abort ends `ok`; cleanup that throws during abort is a defect with the abort reason as `cause`; typed errors capture a stack; the never-throwing value-to-text helper stays internal; library loops yield with `scheduler.yield()`. Late rejection from an abandoned promise is swallowed by default; a late error that is not the abort becomes a span event plus a development-mode warning. Effect also ignores the late settlement (checked in the private source reference). The migration keeps Effect's behaviour (DL-66).

- **User-owned:** no (behaviour spec B-core-conc-01, B-core-conc-02, B-core-other-02)
- **Context:** Writing conformance statements exposed rules that G2 never needed to state: default concurrency of `all`, when abort is observed, what an abandoned promise does, and whether a failure captures a stack. Each has an assumed answer in the behaviour spec. They are small one by one, but together they define how the core feels, so they are listed as one decision.
- **Covers:** Q-B-coreconc01-07, Q-B-coreconc01-09, Q-B-coreconc01-10, Q-B-coreconc01-11, Q-B-coreconc02-02, Q-B-coreconc02-03, Q-B-coreother02-04, Q-B-coreother02-12, Q-B-coreconc03-09. Open ledger rows: 0. Open behaviour statements: 11. Source rows that mention these questions: 0.
- **Depends on:** D-01, D-04
- **Blocks:** `@better-effect/core` API spec §4 Semantics; B-core-conc statements (one default changes); G6 benchmark list

| Option | What it is | Consequences (API, docs, risk) |
|---|---|---|
| a (recommended) | Confirm the assumed answers, with one change: `all` runs its ops concurrently by default, like `Promise.all`, and `concurrency: n` bounds it | API: none beyond what is listed. Docs: one "Rules of the core" section. Risk: the behaviour batch assumed sequential by default; its statements need re-basing. |
| b | Confirm all assumed answers, including sequential `all` by default (as upstream) | API: none. Docs: none. Risk: `all` named after `Promise.all` but behaving differently is a trap for the exact audience of QG-01. |
| c | Leave them to the implementation | API: none. Docs: none. Risk: behaviour decided by accident; conformance tests have nothing to assert. |

**DECIDED (user):** Decided by the user, 30 Nov 2026 (DL-66, DL-76): closed as a whole; the seven sub-rules follow JavaScript: `all` takes any iterable; combinators check abort before the next step; a body that finishes normally after abort ends `ok`; cleanup that throws during abort is a defect with the abort reason as `cause`; typed errors capture a stack; the never-throwing value-to-text helper stays internal; library loops yield with `scheduler.yield()`. Late rejection from an abandoned promise is swallowed by default; a late error that is not the abort becomes a span event plus a development-mode warning. Effect also ignores the late settlement (checked in the private source reference). The migration keeps Effect's behaviour (DL-66).

**Recommended: option a** (recommended, not decided). D-04 mirrors the `Promise` combinators by name, so the default must match too: a developer who reads `all([a, b, c])` expects concurrency. The remaining assumptions are consistent with cooperative cancellation (DL-01, CC-02) and with defects never being hidden (DL-07), so they are confirmed. Stack capture on `Tagged` is confirmed but must be measured in the G6 harness before 1.0 (CC-14 Proofs).

| Question | Asked | Recommended answer (not decided unless marked DECIDED) |
|---|---|---|
| Q-B-coreconc01-11 | Default concurrency of `all`? | Concurrent (unbounded), like `Promise.all`; `concurrency: n` bounds it. This changes the batch's assumption. |
| Q-B-coreconc01-07 | Does `all` accept any iterable and pull lazily under bounded concurrency? | Yes; a throwing producer aborts running children and the result is a defect. |
| Q-B-coreconc01-09 | Do combinators check for abort before calling the next callback? | Yes. |
| Q-B-coreconc01-10 | An airlock call on abort (the promise-lifting helper `fromPromise` was removed by DL-29): settle at once or wait? | Settle `aborted` at once; the abandoned promise's rejection is swallowed (like `Promise.race`); a late error that is not the abort itself becomes an event on the op's span, plus a warning in development mode only (DL-76). |
| Q-B-coreconc02-02 | Abort cleanup throws: `defect` or `aborted`? | `defect`, with the abort reason attached as `cause`. |
| Q-B-coreconc02-03 | Signal aborts but the body returns normally: `ok` or `aborted`? | `ok` (cooperative cancellation). |
| Q-B-coreother02-04 | Does a `Tagged` failure always capture a stack? | Yes by default (it extends `Error`); measure the cost in G6 and add an opt-out only if the numbers ask for it. |
| Q-B-coreother02-12 | A never-throwing `formatUnknown` helper in core? | Yes, internal first (used by `runMain`, spans and `ParseError.message`); export only if recipes need it (DL-76: it stays internal). |
| Q-B-coreconc03-09 | Does the library yield to the macrotask queue inside its own loops? | Yes: `scheduler.yield()` where present, with the assumed fallbacks (R1 RISK-03). |

### D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 1 of 3 (ai … coreother)

**Status:** open (recommended option below, not decided)

- **User-owned:** no (generated by build-r5.mjs from phase2/spec/*.md)
- **Context:** The behaviour-spec batches were still running when R5 was written. Each question below carries an assumed answer in its spec file and its statements are marked open. They are collected here so that none is lost; at the discussion each one moves to the decision it belongs to.
- **Covers:** 157 questions; each is a row of the question table below (full id list in the appendix).
- **Depends on:** nothing
- **Blocks:** The behaviour statements listed under this decision; API spec §4 Semantics of the packages they target

| Option | What it is | Consequences (API, docs, risk) |
|---|---|---|
| a | Confirm each assumed answer as recorded in the behaviour spec, then file it under the matching decision | API: none beyond the spec. Docs: none. Risk: an assumption that conflicts with a decision above goes unnoticed until the API spec is written. |
| b (recommended) | Review each one against D-01 to D-61 before confirming | API: none. Docs: none. Risk: costs discussion time; catches conflicts such as the two meanings of `times` (D-52). |

**Recommended: option b** (recommended, not decided). Two finished batches already disagreed on one assumption (D-52) and one assumption contradicts a recommended naming rule (D-61), so late questions should be read against the decisions above, not confirmed in bulk.

Areas in this part: ai, coreconc, coreother (61 questions).

| Question | Asked | Recommended answer (not decided unless marked DECIDED) |
|---|---|---|
| Q-B-ai01-01 | Does the `stream` op settle `failure` (typed `AiFailure`) when the failure happens before the first part (for example HTTP 401), while a failure after the first part stays an in-band `error` part? Assumed: yes (D-06 option c plus a first-part rule). | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-ai01-02 | When the caller aborts, or the SDK stream fails or ends early, must in-flight `opTool` ops see their `ctx.signal` aborted and run cleanups exactly once, or is that left to what the SDK does? Assumed: abort by the caller always propagates; SDK-initiated aborts are pinned by conformance only. | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-ai01-03 | Does `embed([])` short-circuit in the integration (`ok`, empty list, `usage.tokens` undefined, model not called)? Assumed: yes. | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-ai01-04 | Does `embed` check that the model returned one vector per input and fail with `AiInvalidOutput` otherwise? Assumed: yes. | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-ai01-05 | Which content must an `AiFailure.message` guarantee (status, provider text, retry delay, cause message) and is there a module/method prefix? Assumed: fields listed in B-AiError-ai01-06, no prefix. | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-ai01-06 | Is `cause` (and any request data inside it) excluded from `JSON.stringify`, `String` and `util.inspect` of a failure by default, to keep headers, URL secrets and prompts out of logs? Assumed: yes. | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-ai01-07 | Does `toAiFailure` rethrow non-SDK errors (`TypeError`, `RangeError`) as defects, or map everything unrecognised to `AiError` as the N-C07-03 table says? Assumed: SDK errors and non-Error throws map to `AiError`; other `Error` subclasses are rethrown. | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-ai01-08 | Does an `opTool` op get the SDK tool-call id (assumed `ctx.toolCallId`)? Assumed: yes. | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-ai01-09 | Does the pinned `ai` version have a tool-call concurrency option (`toolCallConcurrency`), or must `opTool` bound concurrency with its own semaphore? Assumed: SDK option passed through, else semaphore fallback. | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-ai01-10 | For invalid tool input from the model, is the SDK default (report a tool-error to the model, continue) kept, with no per-tool "fail the call" switch? Assumed: yes. | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-ai01-11 | Should `generate`/`opTool` refuse to run tools when the reply finished with `length`, `content-filter` or `error`, or leave it to the SDK? Assumed: leave it to the SDK, document the caveat. | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-ai01-12 | A tool op returns a value JSON cannot represent (bigint, cycle) or violates `outputSchema`: defect, or encoded by the integration? Assumed: defect (no encode direction, D-07). | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-ai01-13 | Does the MCP lifter return an `isError` result as a value and raise `McpToolError` only through an explicit helper (assumed name `expectOk`), or raise by default? Assumed: value by default. | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-ai02-01 | Does `mcpTool` pass the SDK `ServerContext` to the op factory as a second argument (`makeOp(input, ctx)`), so ops can read request `_meta` and log level and send progress or log notifications? Assumed yes; the ledger sketch passes the input only. Used by B-McpServer-ai02-13 and -14. | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-ai02-02 | Does an `elicit(ctx, { message, schema })` helper ship (decode accepted content with `decode(schema)`, decline becomes a typed `ElicitationDeclined`, cancel becomes `aborted`, bad content or a non-flat schema is a defect, the call signal cancels the pending request), or is it a docs recipe over `ctx.mcpReq.elicitInput`? Assumed: helper in the same package as `mcpTool`. Used by B-McpServer-ai02-15 to -20. | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-ai02-03 | The 2026-07-28 revision replaces in-call elicitation with retry-with-input (input-required results carrying keyed requests and opaque state). Does the `elicit` helper hide this behind the SDK (assumed), or must ops handle rounds and state themselves? Raw callbacks for the retry shape are assumed outside `mcpTool`. Used by B-McpServer-ai02-22. | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-ai02-04 | Does `McpProtocolError` carry the JSON-RPC `data` field and the failed `method` besides `{ code, message }`? Assumed yes (`data?: unknown`, `method?: string`); needed for version mismatch (`supported`/`requested`) and missing-capability (`requiredCapabilities`) handling. Used by B-McpClientError-ai02-02. | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-ai02-05 | Can an op return non-text tool content (image, audio, embedded resource, resource link, several items)? Assumed: optional `render` option on `mcpTool`; default is one text item. Used by B-McpServer-ai02-10. | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-ai02-06 | Which JSON Schema dialect does `toStandardJsonSchema(v.object(...))` declare for MCP tools (the 2026 revision expects 2020-12; valibot's converter defaults to an older draft), and is the target settable per tool? Used by B-McpServer-ai02-12. | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-ai02-07 | Output schema and structured content: does `mcpTool` validate the returned value against the declared output schema and treat a mismatch as a defect (assumed), and is the structured form plain `JSON.parse(JSON.stringify(value))`? Primitive output schemas (2026) assumed supported. Used by B-McpServer-ai02-11. | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-ai02-08 | Text rendering of a string result: raw string (assumed) or JSON-quoted (the ledger sketch)? Used by B-McpServer-ai02-02. | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-ai02-09 | Resource and prompt handlers: no helper (assumed), with typed `NotFound` or failed template-variable decode mapped to the SDK invalid-params error by hand, or a sibling `mcpResource`/`mcpPrompt` that does the mapping? Used by B-McpServer-ai02-21. | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-ai02-10 | Shutdown: when stdin closes or the server resource scope ends, are in-flight `mcpTool` ops drained for a grace period and then aborted (assumed), or aborted at once? What is the default grace? Used by B-McpServer-ai02-23. | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-ai02-11 | Origin validation on a mounted MCP endpoint: is it an SDK handler option (`allowedOrigins`) or app middleware (Hono), and is deny-cross-origin the default? The SDK default was not checked in this pass. Used by B-McpServer-ai02-24. | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-ai03-01 | Does `mcpTool` open the call span itself (assumed option `name`; span `tools/call <name>` with `mcp.method.name`, `gen_ai.operation.name` = execute_tool, `gen_ai.tool.name`, `jsonrpc.request.id`, `mcp.session.id`), keep arguments off by default (assumed option `recordArguments`), continue a client trace from `_meta.traceparent`, set `error.type` (tool_error for a declared failure, the error class name for a defect),  | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-ai03-02 | Registration context vs invocation context: when a tool registers other tools, resources or prompts while serving a call, must every later callback read the caller of the later call from its `ctx` argument and only application `deps` from registration time? Assumed: yes, no ambient request state. | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-ai03-03 | Does `mcpTool` ever turn an op outcome into a JSON-RPC protocol error (for example a declared invalid-input failure)? Assumed: no, every typed failure is an `isError` result on every revision; protocol errors come only from the SDK or from a wrapper that throws the SDK protocol error before `mcpTool`. | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-ai03-04 | Tool registry semantics: a second `registerTool` with an existing name throws (SDK default) instead of replacing, replacement goes through the registration handle, and a registration that throws (non-object input schema, unconvertible construct) leaves earlier tools untouched. Assumed: yes; message names the tool. Is the pinned SDK behaviour exactly that? | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-ai03-05 | JSON-safety of a success value: does `mcpTool` reject (as a defect) bigint, symbol, function, cycles, Map/Set and non-finite numbers, or leave it to `JSON.stringify` (silent null)? Assumed: reject. | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-ai04-01 | Does the SDK hand the tool op the validator output (after a `v.transform`) or the raw JSON from the model? Assumed: validator output; pinned by conformance at the pinned `ai` version. | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-ai04-02 | An op returns `undefined`: does the model get JSON `null` (assumed) or does the call fail? Plain `JSON.stringify` semantics otherwise. | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-ai04-03 | Can an op override the model-facing content from its body (a `ctx.modelOutput(...)`)? Assumed: no, only the config function `toModelOutput`. | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-ai04-04 | Does `opTool` support preliminary (progress) tool results (assumed name `ctx.preliminary(value)`)? Assumed: not in v1; the SDK generator form is used directly. The rules for the "yes" answer are in B-Tool-ai04-10. | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-ai04-05 | Does the integration give a handler helper (assumed name `opExecute`) for provider-defined tools that need a local handler (shell, editor, computer)? Assumed: yes. | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-ai04-06 | Is `inputSchema` optional and defaulting to an empty object schema? Assumed: yes. | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-ai04-07 | With a raw `jsonSchema(...)` input, is the op input typed `unknown` and decoded by the op (assumed)? | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-ai04-08 | Does the tool JSON Schema come from the input side of the Standard JSON Schema (assumed), and what happens to a valibot transform that the converter cannot express (describe the input, or throw at call time)? | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-ai04-09 | Does `stream` expose the SDK's `response.messages` promise next to the part stream (assumed), so callers can append history after a streamed tool round? | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-ai04-10 | Does the `authFetch` recipe drop the cached token on 401 only when it is still the rejected one (needs `peek()` plus `invalidate()` on the memo handle), without replaying the request? Assumed: yes. | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-ai04-11 | Auth in front of the MCP handler (HTTP 401) versus a custom JSON-RPC error code (for example -32001) raised from the per-request factory: do we support both (assumed)? | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-ai04-12 | When a hidden static resource address also matches a visible template, is the answer "not found" (assumed)? The SDK's matching order is library-owned; do we pin it with a conformance case? | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-coreconc05-01 | Can cleanup code (`finally`, an async disposer) that runs after the run's signal aborted still wait on the run's clock? Upstream test: a cleanup sleeps 1 s on the test clock after interruption and finishes when the clock advances. `ctx.sleep(ms)` is tied to the run's signal, so after an abort it would reject at once. Options: (a) cleanup uses `sleep(ms, { signal: undefined })` (assumed spelling) or a clock method wit | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-coreconc05-02 | What does the boolean from `topic.publish` / `tryPublish` mean when there are no live subscriptions: `true` ("accepted, the topic is open"; upstream) or `false` ("delivered to nobody")? The ledger calls the variable `delivered`. Assumed for now: `true`; `false` only means closed, or dropped under `overflow: 'drop'`. Should a separate count (e.g. `t.subscribers`) be the way to learn reach? Used by: B-TxPubSub-coreconc | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-coreconc05-03 | If channels can be failed (Q-C10-03), the two upstream modules that map to `channel` disagree. Queue delivers buffered items before the failure and its completion wait fails. TxQueue drops buffered items (reads fail at once, poll returns nothing) and its completion wait succeeds. Which rule does `channel` follow? Assumed for now: Queue's rule (deliver buffered items first, then fail; `ch.done` settles with the failur | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-coreconc05-04 | Is a reentrant read/write lock needed? Async JS has no fiber identity, so reentrancy would need explicit ownership, for example a `permit.upgrade()`/`permit.share()` on a held permit, or a lock bound to an `AsyncLocalStorage` owner. Assumed for now: no reentrancy. The ledger's `semaphore(READERS)` recipe stands; a holder passes its permit down instead of acquiring again, and a nested acquire waits until aborted. Docs | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-coreconc05-05 | Should a multi-permit permit support partial release, e.g. `permit.release(2)` on a 3-permit hold (upstream `releaseN`)? Assumed for now: no; a permit is released as a whole, and code that needs stepwise release acquires several smaller permits. Used by: B-TxSemaphore-coreconc05-04. | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-coreother04-01 | Semaphore argument rules: does `acquire({ permits: 0 })` resolve at once, does `permits` above `capacity` throw `RangeError` (defect) rather than wait forever, and is `semaphore(Infinity)` allowed? Assumed: yes, yes, yes. Used by: B-PartitionedSemaphore-coreother04-04, -09, -10 | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-coreother04-02 | Does `batch` de-duplicate equal keys within one window (the loader sees a key once, all equal-key callers share the result), with equality from the `key` option (default: the key for strings/numbers)? Assumed: yes (DataLoader style). Used by: B-Request-coreother04-02 | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-coreother04-03 | When a batch loader itself ends `aborted`, or returns an array whose length differs from the key list, what do the waiters of that batch get? Assumed: loader aborted gives every waiter `aborted` with the loader's reason and nothing is cached; length mismatch gives every waiter a `defect`. Used by: B-Request-coreother04-04 | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-coreother04-04 | When the last caller of a pending key aborts and its abort listener immediately calls the batched function for the same key, must the new call get a fresh pending entry (not the dying one) and must the cancelled caller's completion never fire? Assumed: yes. Used by: B-Request-coreother04-14 | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-coreother04-05 | Does a store-backed `memo` (Q-C11-03) support stale-while-revalidate (`staleWhileRevalidate` option, assumed name) with refreshed results written with a fresh expiry, and may it ever store a defect? Assumed: SWR yes; defects never stored. Used by: B-Request-coreother04-16, -17, -18 | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-coreother04-06 | A batch loader runs with the deps of the first caller of its batch (Q-B-coreconc03-12). Is that enough, or does `batch` need per-key deps (a loader that receives each key's own caller deps)? Assumed: first caller's deps only; per-caller differences go into the key. Used by: B-Request-coreother04-21 | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-coreother04-07 | Does `lazy(...).refresh()` reject with the factory's failure while keeping the last good value, and does the docs recipe for background refresh wrap it so that `repeat` does not stop at the first failed refresh? Assumed: yes to both. Used by: B-Resource-coreother04-06 | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-coreother04-08 | Is a seeded generator shipped (`seeded(seed)` in `@better-effect/test`) or only documented with `pure-rand`? Whichever it is, must every character of a string seed (trailing partial group, astral characters) affect the sequence? Assumed: shipped in `@better-effect/test`, every character counts. Used by: B-Random-coreother04-02 | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-coreother04-09 | Moot since DL-27 (`runOrThrow` is removed and nothing is thrown; see Q-P3-31). The question was whether `OpFailure<E>` is the wrapper thrown for a typed failure, with `.error` the same object and `.cause`? Assumed: yes (G2 says it throws `OpFailure<E>`; the `.error`/`.cause` fields are assumed). Used by: B-Result-coreother04-04 | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-coreother04-10 | Does `traced` take span start and end time from the run's `now()` so `fakeClock` makes span durations exact in tests? Assumed: yes. Used by: B-Tracer-coreother04-03 | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-coreother04-11 | Do `deps.log` records inside `traced` become span events, or only carry trace and span ids? Assumed: only ids (OTel Logs correlation); no events. Used by: B-Tracer-coreother04-04 | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-coreother04-12 | How does `traced` mark an abort: status UNSET plus attribute `better_effect.aborted = true` (assumed name), versus ERROR? Assumed: UNSET plus attribute; typed failure is ERROR with the `_tag` attribute. Used by: B-Tracer-coreother04-07 | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-coreother04-13 | Is it a promise that building, calling, wrapping (`traced`) and running an op to `ok` never allocates an `Error` (no creation-site capture)? Assumed: yes; stacks only for failures. Used by: B-StackCapture-coreother04-01 | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-coreother04-14 | Does the docs set ship a `resolveWithin(root, relative)` recipe (lexical containment check returning `undefined` on escape) on the files/plain-data page? Assumed: yes, as a recipe not an export. Used by: B-Path-coreother04-01 | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-coreother04-15 | Do all `@better-effect/*` helpers that build objects from outside keys guarantee that `__proto__` is an ordinary own key (never changes the prototype)? Assumed: yes, tested once as a conformance case for each such helper. Used by: B-Record-coreother04-01 | Not triaged yet: use the assumed answer in the spec until reviewed. |

### D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 2 of 3 (http … misc)

**Status:** open. Continuation of the question table of D-62 (part 2 of 3); the context, options and recommendation are in part 1 (`163rSmO8-RKJZ-TPqOiPRAbO0wSGd6okDnnjs_aard84`). Index: "R5 Index" (Drive id in G0 Index).

Areas in this part: http, misc (65 questions).

| Question | Asked | Recommended answer (not decided unless marked DECIDED) |
|---|---|---|
| Q-B-http01-01 | Do client and server spans, logs and failures redact secrets inside a URL string (user-info, query values), and by which default list of parameter names plus an app option `redactQuery`? Assumed: yes, by name; `redacted()` does not reach into URLs. | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-http01-02 | Does an `opRoute` op return a `Response` (no implicit JSON rendering of a plain value)? Assumed: yes; the integration passes the `Response` through untouched. | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-http01-03 | When the client aborts, does the integration answer with an empty 499 (nginx convention) and skip the framework error handler? Assumed: yes. | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-http01-04 | Who owns the resources of a streamed response body, and does the integration cancel an unread stream for HEAD and body-less statuses? Assumed: the stream owns them; the integration cancels it so cleanup runs exactly once. | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-http01-05 | How is Retry-After parsed (whole seconds, HTTP date three forms as UTC, negative/fractional ignored) and what is the clock source for a date? Assumed: seconds*1000, date minus `fakeClock` now clamped at 0. | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-http01-06 | Which server-middleware behaviours (compression negotiation and skip rules, request decompression with inflated-size limit, CORS Vary rules, forwarded-header trust, maxParamLength misses) do we pin in an integration conformance suite, given hono/compress, @fastify/compress, hono/cors and trustProxy differ from the upstream rules? Assumed: pin them as documented conformance tests; where a framework fails, document the | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-http01-07 | How is a Retry-After seconds value beyond the safe integer range handled? Assumed: capped at the recipe option `maxDelayMs`. | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-http01-08 | How does the fetch recipe send a stream request body on runtimes without streaming uploads? Assumed: typed failure `RequestBodyUnsupported` unless the caller opts into buffering. | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-http01-09 | Do cookie helpers validate untrusted names, domains and paths and fail with `InvalidCookie { field }`? Assumed: yes, in the app helper around `stringifySetCookie`. | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-http01-10 | Do we show a `tough-cookie` jar wrapper for fetch in the recipe, or leave cookies fully to the app? Assumed: show a short wrapper. | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-http01-11 | When a retry policy has its own delay and the server sends Retry-After, which wait applies? Assumed: the larger of the two. | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-http01-12 | Do we run a runtime conformance test (Node, Bun, Deno, local two-origin server) for redirect behaviour of `fetch` (credential stripping, 303/301/302 method change, relative Location, invalid Location rejecting instead of returning the 3xx)? Assumed: yes; the recipe does not implement redirects itself. | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-http01-13 | Should the fetch recipe tie each request signal to the enclosing `scope` so an unread body is released when the scope ends (no GC finalisers)? Assumed: yes. | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-http01-14 | What is the default circuit key (origin) and the outcome classification table (5xx, network, timeout = failure; 4xx = success; 429, encode errors, defects, unknown failures = ignored; largest Retry-After wins) for the circuit-breaker recipe? Assumed: as stated. | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-http01-15 | Does the rate-limit recipe read response headers (`x-ratelimit-*`, `ratelimit-*`, Retry-After) to adapt limits, with per-field custom header names and opt-outs, and does it share learned cooldowns across clients with the same key? Assumed: header feedback yes (opt-out flag), cross-client learning only with a shared store. | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-http01-16 | Do integration spans and logs use the route template (`http.route`) instead of the concrete path so no per-route redaction list is needed? Assumed: yes. | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-http02-01 | Do we publish a `listenUrl(info)` recipe (formats a listener's address as a URL: port 80 dropped, IPv6 bracketed, zero scope id dropped, `unix://` for a socket path, refusal for a non-zero scope id when used by a client) on the testing page, or leave it to the runtime and `app.request()` / `app.inject()`? Assumed: recipe, with preferred tests needing no socket. | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-http02-02 | Is the OpenAPI document route (lazy, built once on the first request even under 20 concurrent first requests, defect not cached) shipped in `adapter-orpc` or only a recipe line over `memo`? Assumed: recipe over `memo` with `shareInFlight`. | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-http02-03 | Which redaction defaults and which span shape do integrations and the `fetch` recipe guarantee: route template instead of raw path, sensitive query names (`sig`, the three `X-Amz-*` names, user info always), header allow-list, `redacted(...)` fields without listing, fail closed on uncertain segments, redacted `<METHOD> <path>` in failure messages? Assumed: yes to all, implemented by a `redactUrl(url, names?)` recipe  | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-http02-04 | Does the integration (and `clientOps`) check op results and responses against the contract's output schema at runtime, and is a mismatch a defect (500 on the server, `defect` on the client) rather than a typed failure? Assumed: yes, defect, validator issues in the log only. | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-http02-05 | Streaming responses: SSE through oRPC's event iterator with keep-alive comments at a configured interval, NDJSON through a page recipe, bytes as a platform `ReadableStream`. Does the integration ship any streaming helper beyond that? Assumed: no. | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-http02-06 | Wire form of a failure after a stream's head was sent: one terminal `error` event with public fields only, never the serialised cause (consistent with D-06 and Q-C11-09); the client iterator throws and the lifted op reports a defect. Assumed: yes. | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-http02-07 | Is there any route-, group- or API-level option for validation strictness or issue collection? Assumed: no; `ParseError.issues` carries every issue the validator returned and strictness belongs to the schema (`v.strictObject`, `abortEarly`). | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-http02-08 | May a route mapping (success or `failures` entry) name `{ status, headers, body }` (oRPC detailed output structure), with string header values, declared headers written after body headers, `undefined` omitted? Assumed: yes. | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-http02-09 | Does `clientOps` validate input before sending? Assumed: no; the server is the single validator and the typed input prevents most cases. | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-http02-10 | Does the oRPC integration (or the router build) refuse two procedures with the same method and path at startup with a descriptive error? Assumed: yes, as a conformance requirement; oRPC may already do it. | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-http02-11 | Which acceptance rules does the 'Uploads: bring a parser' recipe state: limit failures as `UploadRejected { reason }`, distinct safe temp file names (`.`, `..`, over 128 UTF-8 bytes), directory removed when the request scope ends, a body-stream error surfacing as the same error value? Assumed: all of them. | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-http02-12 | Does the success mapper normalise responses with a no-body status (204, 205, 304 and HEAD): no body, `content-length` dropped for 204 and 205, representation headers kept for HEAD and 304, unread body streams cancelled once? Assumed: yes, because `new Response(body, { status: 204 })` throws. | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-http02-13 | Request-body limits: do we ship `ndjsonLines(body, { maxLineBytes })` and `limitBytes(body, { maxBytes })` recipes failing with `BadLine` and `PayloadTooLarge`, with the declared-length check left to `hono/body-limit` and Fastify `bodyLimit`? Assumed: yes. | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-http02-14 | Who answers 415 for an unexpected request content type: the framework's validator (assumed) or a recipe `requireContentType(types)` that lowercases and strips parameters before an exact match? | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-http02-15 | Does `clientOps` refuse path parameter values `.` and `..` (also percent-encoded) with a defect before sending? Assumed: yes (path traversal), as a conformance test because oRPC's link does not. | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-http02-16 | A response that matches no declared failure (undeclared status, unsupported content type, undeclared empty body): defect in `clientOps`, typed `HttpStatusError` in the `fetch` recipe? Assumed: yes to both. | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-http03-01 | For a numeric `failures` entry (for example `{ UserNotFound: 404 }`) what is the JSON body shape: `{ _tag, ...fields }` as written in B-opRoute-http03-01, or only the failure fields? Recommended: `_tag` plus fields, so a client can discriminate. | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-http03-02 | When a handler's result fails the route or procedure output validator, is that a defect (500, hook called once) with no typed failure? Recommended: yes, DL-07; applies to `opRoute` without a contract and to `opHandler`. | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-http03-03 | Does `opRoute` own the rule that a resource acquired by the op lives until a streamed response ends (and a broken request body is a defect)? Recommended: yes, documented rule plus test, per D-55. | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-http03-04 | Is the wire (input) side of a validator the only side documented in a generated OpenAPI document, with a loud failure when the validator has no JSON Schema? Recommended: yes (D-33 option a). | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-http03-05 | Is the duplicate method/path and duplicate operation id check an app-owned test over the generated document (not an integration feature)? Recommended: yes, documented as a test recipe. | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-http03-06 | Does the oRPC recipes R-06/R-14 (`airlocks/orpc-client.ts`, `airlocks/orpc-server.ts`) ship the transport failure tag `RpcUnavailable` (flat, `{ cause }`) for `clientOps`, or is it always app-declared through `toApiFailure`? Recommended: `clientOps` takes a `toFailure` option and ships `RpcUnavailable` as the default; also confirm that a `Date` in a typed failure survives the wire (oRPC serializer) so B-opHandler-htt | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-http03-07 | Does closing a WebSocket abort the `AbortSignal` of every in-flight call of that connection independently? Recommended: yes (oRPC peer behaviour), verified by a conformance test with a fake socket. | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-http03-08 | Does `opHandler` / streaming expose a lookahead (buffer size) option, or is it the platform default with a documented small bound? Recommended: no option; document the bound and test "far fewer than all items". | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-http03-09 | When a stream item fails the client-side output validator, is the outcome a defect (assumed) and, if the caller aborted first, does `aborted` win? Recommended: defect; abort-first gives `aborted`, which is an exception to the usual precedence and needs confirming against Q-P01-06. | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-http03-10 | Is a JSON-RPC 2.0 recipe page going to carry its own conformance tests (id handling, batch shape, notification without reply, own-property reads)? Recommended: yes, owned by the docs pipeline (D-60); nothing in the package. | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-misc01-01 | Do invalid arguments to file APIs (negative or non-integer size, negative position, seek before offset 0, NaN chunk size) settle as `defect` (assumed: misuse, Node RangeError) or as a typed `BadArgument` failure? Used by: B-FileSystem-misc01-03 | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-misc01-02 | Does `runMain` bound the wait for `onExit` (and so for an in-flight telemetry export) with its own deadline (assumed option `exitTimeoutMs`, default 5000 ms), or does it rely only on the exporter timeout of the OpenTelemetry SDK? Used by: B-OtlpExporter-misc01-03 | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-misc01-03 | How does an app get one `flush()` for traces, logs and metrics on fetch-only runtimes and Lambda, given that `NodeSDK` exposes only `shutdown()`: a documented recipe listing the three providers (assumed), or a small exported `flushAll(providers)` in `@better-effect/otel`? Used by: B-OtlpExporter-misc01-02 | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-misc01-04 | `Kv` has no key listing (D-23): how does a store-backed `memo` namespace its keys without ambiguity (assumed: option `namespace`, key = JSON array `[namespace, key]`) and how does `memoised.clear()` find its own entries (assumed: the memo keeps an index of keys it wrote, documented as per-process, or `clear()` is unsupported with a store)? Used by: B-Persistence-misc01-01 | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-misc01-05 | Is the `Kv` value type `unknown` (the store decides: Keyv-style structured values), `string`, or `string \| Uint8Array`? Assumed: the type is generic over the stored value and `memo` stores JSON-compatible values only. Used by: B-KeyValueStore-misc01-02 | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-misc01-06 | How does a store-backed `memo` validate what it reads back (assumed options `store: { kv, valueSchema, failureSchema }`, Standard Schema validators), and is a mismatch always a miss that overwrites the entry (assumed yes), or can the app choose to fail? Used by: B-PersistedCache-misc01-02 | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-misc01-07 | Does the docs `CircuitOpen` tag carry a `state: 'open' \| 'half-open'` field and a `retryAfterMs`, or are there two tags (`CircuitOpen`, `CircuitHalfOpen`)? Assumed: one tag with fields, because D-22 names only `CircuitOpen`. Used by: B-CircuitBreaker-misc01-03 | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-misc01-08 | The breaker recipe uses cockatiel (`ConsecutiveBreaker`, `SamplingBreaker`, `ExponentialBackoff`). Which of the upstream rules do we promise in the docs: count-window ratio trip, back-off reset only after a closed period as long as the last opening, retry-after hints with a cap (assumed: none; cockatiel's own rules and no hint), or do we write our own small breaker? Used by: B-CircuitBreaker-misc01-02, -04 | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-misc01-09 | Which per-call knobs does the breaker recipe show: a `classify(outcome, { probe })` function (failure, success, ignored), `aborted` recorded as ignored with the probe slot freed, a `whenOpen: 'run'` bypass, and an event/iterable of state changes that ends on dispose (all assumed yes)? Used by: B-CircuitBreaker-misc01-05, -06, -07, -08 | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-misc01-10 | Does the rate-limiter recipe offer wait mode (sleep until a reserved slot, via `ctx.sleep`) besides fail mode, a per-call `cost`, and a defined result for cost above the limit and for limit 0 (assumed: fail mode rejects without charging, wait mode queues, limit 0 never admits)? Used by: B-RateLimiter-misc01-02, -04 | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-misc02-01 | When `run(traced("child", op), deps)` is called from plain JavaScript inside the body of `traced("outer", …)`, is the child a child of "outer" (async-local OTel context, assumed) or a new root (upstream)? Recommended: inherit, with a conformance test on Node (ALS) and a documented limit on runtimes without async context (Q-C40-02). Used by: B-traced-misc02-05. | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-misc02-02 | Does `traced` record one `exception` event per error of an op that settles `defect` with `suppressed` typed failures (primary first), with the status message from the primary error? Recommended: yes. Used by: B-traced-misc02-12. | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-misc02-03 | How are `traced` attribute values coerced: homogeneous primitive arrays stay arrays and mixed arrays, objects, bigint and Date become strings (assumed), or are they handed to the SDK, which drops invalid ones with a diagnostic? Recommended: coerce, never drop. Used by: B-traced-misc02-15. | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-misc02-04 | Does `@better-effect/test` ship a helper that ties a vitest test timeout (`ctx.signal`) to the op, waits for its cleanup and for hook-built deps to dispose before the next test starts, or is it a documented pattern (`run(op, deps, { signal: ctx.signal })` plus `afterEach` that awaits pending runs; assumed)? Vitest itself does not wait for a timed-out test body. Used by: B-runInTest-misc02-01..02, B-wire-misc02-03. | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-misc02-05 | When the validator is asynchronous and the run signal aborts while it is pending, does `decode(schema)(input)` settle `aborted` at once and drop the validator result (assumed), or wait for it? Used by: B-decode-misc02-08. | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-misc02-06 | Kysely has no signal for waiting on the pool: does `transaction(body, { signal })` race the wait against the signal and release a late-arriving connection without running the body (assumed), or is aborting while queued unsupported? Used by: B-transaction-misc02-06. | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-misc02-07 | Does `transaction` guard the transaction handle so that use after the transaction ended is a defect with a clear message (assumed, implemented with a thin proxy per integration), or only documented ("do not let `db` leave the body") and left to the driver (which may run it on a connection another caller now holds)? Used by: B-transaction-misc02-12. | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-misc02-08 | Are isolation level and read-only options accepted on the outermost `transaction` only, with a nested call that passes options being a defect (assumed), or ignored like upstream? Used by: B-transaction-misc02-08. | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-misc02-09 | Are concurrent nested `transaction` calls inside one parent run one at a time on the shared connection (FIFO, abort-while-queued honoured; assumed), or is concurrency inside one transaction a misuse (defect)? Used by: B-transaction-misc02-07. | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-misc02-10 | For a unique violation whose constraint name cannot be found, is `constraint` left `undefined` (assumed) or a fixed text such as "unknown"? Used by: B-toDbFailure-misc02-06. | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-misc02-11 | Do the SQL integrations export a predicate `isTransient(failure)` (true for `ConnectionFailed`, `Deadlock`, `SerializationFailure`, `DbTimeout`; assumed) for use as `retryIf`, instead of a retryable flag on each error? Used by: B-toDbFailure-misc02-01, B-transaction-misc02-09. | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-misc02-12 | If a rate limiter ships or is recipe-built (Q-C22-03): refill in whole tokens at fixed intervals with fractional balances kept (assumed, as in the cases read), or continuous refill; and are balances integer milli-tokens (to avoid floating-point noise) or floats? Used by: B-rateLimit-misc02-09..11. | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-misc02-13 | Besides `expectOk` and `expectFailure` (D-53), does `@better-effect/test` add `expectDefect(outcome)` and `expectAborted(outcome)` for `settle` outcomes (assumed no: `toMatchObject`)? Used by: B-expectOk-misc02-01. | Not triaged yet: use the assumed answer in the spec until reviewed. |

### D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 3 of 3 (schema)

**Status:** open. Continuation of the question table of D-62 (part 3 of 3); the context, options and recommendation are in part 1 (`1e4MAXnVXsOrs-mHIxz9oL7uA60lVYytjWANcVzqePvc`). Index: "R5 Index" (Drive id in G0 Index).

Areas in this part: schema (31 questions).

| Question | Asked | Recommended answer (not decided unless marked DECIDED) |
|---|---|---|
| Q-B-schema02-01 | Does `toJsonSchema` emit custom metadata keys (for example `x-` extension keys set through `v.metadata`)? Assumed: standard annotations (title, description, examples, default) always, custom keys only when the caller passes a key selector (assumed name `includeKey`) that never sees reserved keywords; a value that is not JSON-safe drops that one annotation silently. Is the selector wanted, and is silent dropping right | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-schema02-02 | Which side of a transforming schema does `toJsonSchema` describe? Assumed: the input (wire) side by default, with an option to ask for the output side. valibot's converter takes the input side by default; confirm, and decide whether the output option is exposed. | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-schema02-03 | How are shared sub-schemas named in `toJsonSchema` output? Assumed: only schemas passed in an explicit `definitions` map (valibot `toJsonSchemaDefs` style) become `$defs` entries with `$ref`; everything else is inlined. Alternative: a name taken from metadata (`v.metadata({ id })`) plus a policy callback. Which one is documented? | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-schema02-04 | Should the emitted JSON Schema for a number mention NaN and the infinities? Assumed: no (JSON cannot carry them; `JSON.stringify` writes null). Related: does `decode` accept NaN or Infinity for `v.number()`? valibot rejects NaN and accepts Infinity; do we require a finite check on every wire number? | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-schema02-05 | What does `toJsonSchema` do for a custom check or custom type it cannot express? Assumed: throw a defect by default (valibot behaviour) and drop the check under an explicit ignore mode, giving a permissive schema. Alternative: always permissive and silent. Which default? | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-schema02-06 | Does `toJsonSchema` describe JSON-in-a-string (a string parsed to an object by the validator) with `contentMediaType: 'application/json'` and a `contentSchema`? Assumed: yes where the validator marks the parse step; otherwise a plain string schema. Is this worth a conformance test, given the validator's converter may not support it? | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-schema02-07 | Unknown keys on object input: assumed per-schema choice at definition time (`v.object` strips and never mutates the input, `v.strictObject` fails with the key in the issue path), no per-call parse option. Should the conformance suite require this behaviour of every recommended validator, and should the docs say which one is the default for `decode`? | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-schema03-01 | Is the layout of `ParseError.message` a stable contract (assumed: one line per issue, `path: message`, path segments joined with dots, no prefix when the path is empty, lines joined with a newline), and does `JSON.stringify(parseError)` carry `issues` next to `_tag` and `message` (assumed yes, same rule as every tagged failure)? | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-schema03-02 | Does `ParseError` capture a stack trace? Assumed: it is an `Error` with `name === "ParseError"` and `String(e) === "ParseError: " + e.message`, but it skips stack capture (validation failures are routine and can be numerous) and never touches the global `Error.stackTraceLimit`. Keep that, or capture stacks like other tagged failures? | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-schema03-03 | What does `decode(x)` do when `x` is not a Standard Schema validator (no `~standard.validate` function)? Assumed: it throws a `TypeError` synchronously when `decode` is called, at the call site, not later inside the op. Alternatives: a defect when the op runs, or compile-time only. | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-schema03-04 | JSON text inside a string field: do we ship a small helper (for example `jsonString(schema)`), or only a docs recipe over the validator's own JSON-parsing action? Assumed: docs recipe, and malformed text must come out as a `ParseError` issue at the field path, not as a defect, so a bare `JSON.parse` inside a transform is documented as wrong (D-32: a throw is a defect). | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-schema03-05 | Who owns the multi-schema form `toJsonSchemaDefs({ A, B })` (our wrapper or the validator's JSON Schema package), what does it return (assumed: one `$defs` object holding every registered name, plus a reference per root), and are name clashes between different schemas resolved by numeric suffixes in first-use order (assumed: `Name`, `Name_1`, `Name_2`)? | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-schema04-01 | Should the @better-effect/schema conformance suite pin union dispatch laws (matching tag picks its member, unknown or missing tag is a ParseError, a member whose tag matches but whose body is bad reports that member's issues, overlapping members resolve in member order, unique symbols match by identity) against the recommended validator (valibot-style `v.variant` / `v.union`), or leave union dispatch entirely to the  | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-schema04-02 | Which keys does a record schema look at, and what happens to keys that do not satisfy the key schema? Upstream looks only at own enumerable keys, ignores symbol keys for a string key schema, never reads non-enumerable properties, and silently leaves non-matching keys alone. Valibot 1.5.0 (checked in a sandbox) rejects a non-matching string key with an issue and drops symbol keys from the output. Assumed: validator-ow | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-schema04-03 | Must `decode` (with the recommended validator) read each input property at most once and run each transform exactly once per element, in index order, even when an element transform is asynchronous? Assumed: yes for transforms (exactly once, in order, awaited); for property reads the suite only requires 'no more than once per validation pass' so accessor-backed inputs are safe. | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-schema04-04 | Is a required key satisfied by an inherited property (the prototype chain), or only by an own property? Upstream's generated code insists on an own property for names that exist on every object (`constructor`, `__proto__`) and `in` for the rest. Valibot 1.5.0 reads through the prototype (an inherited `x` was accepted; a required `constructor` string key saw the inherited function). Assumed: for untrusted input the do | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-schema04-05 | Is the validator's `validate` looked up when the op runs (assumed) or captured when `decode(schema)` is called? The difference only shows if someone mutates a schema object after building the op. Assumed: looked up at run time; mutating a schema's `~standard` after use is unsupported and documented as such (schemas are immutable values, there is no registry to replace entries in). | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-schema04-06 | When a recursive schema meets input nested far deeper than the stack allows (upstream tests 5000 and 25000 levels), `v.lazy` recursion in valibot 1.5.0 throws a synchronous RangeError. Assumed: `decode` catches anything thrown or rejected by `validate` and settles `{ kind: 'defect' }` (never `failure`, never an exception escaping `settle`), and the docs advise a depth cap for untrusted trees. Is a defect the right cl | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-schema04-07 | Does better-effect export a stack-safe, cycle-safe JSON-value guard (assumed name `isJsonValue(x)`) next to `decode`, or only document a recipe? The ledger maps upstream's guard to a `parseJson` pipe, which does not fit (that takes text, not a value). Assumed: no export; docs show an iterative recipe, and the rules below become the recipe's own test. | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-schema04-08 | How does `decode` treat holes in a sparse array input (`new Array(2)`) and what do the 'stop at first issue' and 'collect all issues' modes report for them? Assumed: a hole is read as `undefined`, so a typed element schema reports an issue at each hole index; collect-all (the default) lists every bad index in order, and the stop-at-first form is the validator's own option (`abortEarly`), not a `decode` option. | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-schema05-01 | Does `decode` check the children of an object, tuple, array or record one after another in declaration order (assumed, with issues in that order and union members tried one at a time), and is there deliberately no `concurrency` option on `decode`? Upstream lets callers bound or lift concurrency for async children; async validators are rare in valibot-style schemas. If a recommended validator runs async children in pa | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-schema05-02 | D-32 says `formatIssues(issues, { includeInput: true })` is the opt-in to show rejected input, but `ParseError.issues` never carry the input, so the formatter has nothing to print. Assumed: the opt-in takes the input explicitly (`formatIssues(issues, { includeInput: true, input })`, assumed shape) and walks the issue paths into it, printing a value only for leaf issues and never for keys listed in a redaction hook. I | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-schema05-03 | Do the docs ship a tested recipe (a snippet, not an export) that turns bracket and dot notation form or query keys into a nested value before `decode` (`user[name]`, `items[0]`, `tags[]`, repeated keys become arrays, own-property writes only so `__proto__` cannot pollute, sparse-index cap, no regex blow-up on long unmatched brackets), plus the single-value-to-array and null-to-empty-collection transforms? Assumed: ye | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-schema05-04 | Which robustness samples does the @better-effect/schema conformance suite require of every recommended validator: an object with 4096 optional keys, a 5000-deep invalid root, a 16-level shared-subgraph schema, and which of valibot, Zod 4 and ArkType are expected to pass? Assumed: all three samples are in the suite as informational (a validator that overflows the stack is listed with a caveat, not removed). | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-schema05-05 | Defaults for a missing key: valibot's `v.optional(schema, default)` applies the default both when the key is absent and when it is present with `undefined`, while upstream distinguishes the two (explicit `undefined` is rejected). Assumed: document the valibot behaviour, require that a default thunk runs exactly once per `decode` of a missing value (also when another field then fails), and keep `undefined` out of the  | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-schema05-06 | Should the conformance suite require that declared keys are read as own properties only (so an inherited `toString` or an inherited key from `Object.create(proto)` is reported missing, and `__proto__` only counts when own, as produced by `JSON.parse`), or only document how each recommended validator behaves? Assumed: pin own-property-only for declared object keys and for records, because decoded wire input is always  | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-schema06-01 | The ledger recipe for time-ordered ids is `uuidv7({ msecs: now() })` (the `uuid` package). Checked in a sandbox (uuid 14.0.3): with a fixed `msecs` (exactly what a `fakeClock` gives) 2000 calls give 2000 distinct ids that are NOT in increasing order, while `v7()` with no options and the `uuidv7` package (1.2.1, Apache-2.0) are strictly increasing within one millisecond. Which spelling do the docs recommend, and does  | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-schema06-02 | What does `util.isDeepStrictEqual` say about two `redacted` wrappers holding different secrets? That depends on how the wrapper keeps its value (a closure or WeakMap leaves no own enumerable state, so every wrapper equals every other; a visible field would make it compare the secret). Assumed: wrappers carry no own enumerable state, so deep-equal is not a way to compare secrets, and the docs say to use `crypto.timing | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-schema06-03 | The conformance suite compares the emitted JSON Schema with the validator through an independent validator (ajv). Checked against valibot 1.5.0 and @valibot/to-json-schema 1.8.0, five emissions break the 'never rejects what the validator accepts' rule of D-33 or are invalid JSON Schema: (a) in ignore mode a pattern with the `i` flag is written without the flag (stricter than the validator; default mode throws); (b) ` | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-schema06-04 | How does `toJsonSchema` treat a value that may be `undefined`? Upstream writes undefined, void and optional values as a `null` alternative. Valibot's converter drops optional keys from `required` without adding `null`, throws on `v.undefined()` in default mode and writes `{}` for that member in ignore mode. Assumed (D-33, degrade by default): optional means 'key may be absent' (not in `required`, no `null`); a requir | Not triaged yet: use the assumed answer in the spec until reviewed. |
| Q-B-schema06-05 | Do the docs publish a recipe table for the four old optional-key shapes (default, exact key, nullable→absent, nullable with default) with doc-snippet tests? Checked on valibot 1.5.0: `v.optional(schema, default)` feeds the default through the whole pipe as INPUT (a number default after a text→number step fails; the default must be the text form); `v.nullable` then `v.transform` to `undefined` leaves the key present w | Not triaged yet: use the assumed answer in the spec until reviewed. |

### D-62 rows

Appendix of "R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage)" (its Drive id is in R5 Index): the long lists that would push the decision doc past the size rule (DL-64). Nothing here is needed to make the decision.

**Covers (full list):** Q-B-ai01-01, Q-B-ai01-02, Q-B-ai01-03, Q-B-ai01-04, Q-B-ai01-05, Q-B-ai01-06, Q-B-ai01-07, Q-B-ai01-08, Q-B-ai01-09, Q-B-ai01-10, Q-B-ai01-11, Q-B-ai01-12, Q-B-ai01-13, Q-B-ai02-01, Q-B-ai02-02, Q-B-ai02-03, Q-B-ai02-04, Q-B-ai02-05, Q-B-ai02-06, Q-B-ai02-07, Q-B-ai02-08, Q-B-ai02-09, Q-B-ai02-10, Q-B-ai02-11, Q-B-ai03-01, Q-B-ai03-02, Q-B-ai03-03, Q-B-ai03-04, Q-B-ai03-05, Q-B-ai04-01, Q-B-ai04-02, Q-B-ai04-03, Q-B-ai04-04, Q-B-ai04-05, Q-B-ai04-06, Q-B-ai04-07, Q-B-ai04-08, Q-B-ai04-09, Q-B-ai04-10, Q-B-ai04-11, Q-B-ai04-12, Q-B-coreconc05-01, Q-B-coreconc05-02, Q-B-coreconc05-03, Q-B-coreconc05-04, Q-B-coreconc05-05, Q-B-coreother04-01, Q-B-coreother04-02, Q-B-coreother04-03, Q-B-coreother04-04, Q-B-coreother04-05, Q-B-coreother04-06, Q-B-coreother04-07, Q-B-coreother04-08, Q-B-coreother04-09, Q-B-coreother04-10, Q-B-coreother04-11, Q-B-coreother04-12, Q-B-coreother04-13, Q-B-coreother04-14, Q-B-coreother04-15, Q-B-http01-01, Q-B-http01-02, Q-B-http01-03, Q-B-http01-04, Q-B-http01-05, Q-B-http01-06, Q-B-http01-07, Q-B-http01-08, Q-B-http01-09, Q-B-http01-10, Q-B-http01-11, Q-B-http01-12, Q-B-http01-13, Q-B-http01-14, Q-B-http01-15, Q-B-http01-16, Q-B-http02-01, Q-B-http02-02, Q-B-http02-03, Q-B-http02-04, Q-B-http02-05, Q-B-http02-06, Q-B-http02-07, Q-B-http02-08, Q-B-http02-09, Q-B-http02-10, Q-B-http02-11, Q-B-http02-12, Q-B-http02-13, Q-B-http02-14, Q-B-http02-15, Q-B-http02-16, Q-B-http03-01, Q-B-http03-02, Q-B-http03-03, Q-B-http03-04, Q-B-http03-05, Q-B-http03-06, Q-B-http03-07, Q-B-http03-08, Q-B-http03-09, Q-B-http03-10, Q-B-misc01-01, Q-B-misc01-02, Q-B-misc01-03, Q-B-misc01-04, Q-B-misc01-05, Q-B-misc01-06, Q-B-misc01-07, Q-B-misc01-08, Q-B-misc01-09, Q-B-misc01-10, Q-B-misc02-01, Q-B-misc02-02, Q-B-misc02-03, Q-B-misc02-04, Q-B-misc02-05, Q-B-misc02-06, Q-B-misc02-07, Q-B-misc02-08, Q-B-misc02-09, Q-B-misc02-10, Q-B-misc02-11, Q-B-misc02-12, Q-B-misc02-13, Q-B-schema02-01, Q-B-schema02-02, Q-B-schema02-03, Q-B-schema02-04, Q-B-schema02-05, Q-B-schema02-06, Q-B-schema02-07, Q-B-schema03-01, Q-B-schema03-02, Q-B-schema03-03, Q-B-schema03-04, Q-B-schema03-05, Q-B-schema04-01, Q-B-schema04-02, Q-B-schema04-03, Q-B-schema04-04, Q-B-schema04-05, Q-B-schema04-06, Q-B-schema04-07, Q-B-schema04-08, Q-B-schema05-01, Q-B-schema05-02, Q-B-schema05-03, Q-B-schema05-04, Q-B-schema05-05, Q-B-schema05-06, Q-B-schema06-01, Q-B-schema06-02, Q-B-schema06-03, Q-B-schema06-04, Q-B-schema06-05. Open ledger rows: 0. Open behaviour statements: 245. Source rows that mention these questions: 0.

### D-63 API-spec questions for the user (Q-API, user-owned)

**Status:** DECIDED (DL-129, DL-131, DL-28): Decided by the user, 1 Dec 2026, late session (DL-129, DL-131): all six rows closed (no Hono, Fastify or oRPC packages; MCP recipe package; `airlocks/react.ts`; DL-28 unchanged; streams).

- **User-owned:** yes (generated by build-r5.mjs from phase2/api/*.md; user-owned per data/96-qapi-user.txt or the spec row)
- **Context:** Questions raised while writing the API specs (phase2/api/*.md) that the user decided, kept open on purpose, or that the spec marks as user-owned. Each row gives the spec's recommended answer; a decided row says so.
- **Covers:** Q-API-adapter-http-08, Q-API-ai-10, Q-API-codemod-14, Q-API-core-04, Q-API-stream-01, Q-API-stream-05. Open ledger rows: 0. Open behaviour statements: 0. Source rows that mention these questions: 0.
- **Depends on:** nothing
- **Blocks:** Final text of the API spec named in each row; DL rows in D1

| Option | What it is | Consequences (API, docs, risk) |
|---|---|---|
| a | Confirm each recommended answer as written in its API spec | API: the specs stand as written; the ⚑ marks become DL rows. Docs: none. Risk: a question that really belongs to an R5 decision is confirmed without that decision's context. |
| b (recommended) | Walk them with the related R5 decision (listed per row) and confirm or change each there | API: the spec of each changed answer is regenerated. Docs: none. Risk: more discussion time. |

**DECIDED (user):** Decided by the user, 1 Dec 2026, late session (DL-129, DL-131): all six rows closed (no Hono, Fastify or oRPC packages; MCP recipe package; `airlocks/react.ts`; DL-28 unchanged; streams).

**Recommended: option b** (recommended, not decided). Most Q-API questions refine an R5 decision (the row names it); answering them together with that decision keeps one record per topic in D1.

| Question | Asked | Recommended answer (not decided unless marked DECIDED) | User-owned |
|---|---|---|---|
| Q-API-adapter-http-08 | [adapter-http.md; related D-14; user-owned: the spec row says user-owned] RISK-05: which of Hono, Fastify, oRPC integrations are core-owned and which `labs`? (D-14, user-owned) | DECIDED. Decided by the user, 1 Dec 2026, late session (DL-129): no packages of ours for Hono, Fastify or oRPC (DL-82); the docs show the glue (`run` + `toResponse`) and list them under "Use these instead"; every recipe, including docs glue snippets, has tests on CI. | yes |
| Q-API-ai-10 | [adapter-ai.md; related D-14; user-owned: the spec row says user-owned] If MCP is promoted, name of the labs package (10 exports: 3 functions, 7 classes): `@better-effect/labs-mcp` (R5) or `@better-effect/adapter-mcp` (C07)? (user-owned: rides on ⚑ D-14 / Q-C07-02) | DECIDED. Decided by the user, 1 Dec 2026, late session (DL-129): MCP gets a thin inbound airlock recipe package over the official `@modelcontextprotocol/sdk` (name = Effect's name with our scope, to verify); tool handlers are named ops; client cancel becomes the op signal; typed failures become MCP error results; `zod/mini` input schemas; tested on CI; our docs MCP server is the first app on it. | yes |
| Q-API-codemod-14 | [codemod.md; user-owned: the spec row says user-owned] The React hook recipe (DL-45): is it generated into the project by `init`, or only shown in the agent guide? | DECIDED. Decided by the user, 1 Dec 2026, late session (DL-129): `init` generates the React hook as a user-owned file `airlocks/react.ts` when TanStack Query is not installed (general rule DL-130). | yes |
| Q-API-core-04 | [sync.md; user-owned: asked by the API spec, decided by the user (29 Nov)] **Q-API-core-04 re-decided 29 Nov evening: abort (DL-28)** | DECIDED. Re-decided by the user, 29 Nov 2026 evening (DL-28, supersedes the morning decision "join"): scope exit default = abort, like Effect: children still running when the body returns are aborted, then awaited; `onExit: 'join'` is opt-in; lint explicit-scope-exit requires every scope to state onExit. The 14 behaviour statements re-based to join go back to abort in the propagation pass. | yes |
| Q-API-stream-01 | [stream.md; related D-06; user-owned: decided by the user (1 Dec, late session, DL-131)] How does an operator run one op per element with a per-element signal and still type-check its failures and deps against the consuming op, when streams carry no `E` (D-06) and core's `use(sub)` has no signal argument? | DECIDED. Decided by the user, 1 Dec 2026, late session (DL-131): follows TC39 async-iterator-helpers plus the concurrency proposal; curried `map(fn, { concurrency })`, default concurrency 1 (named constant); the codemod copies an explicit Effect concurrency. | yes |
| Q-API-stream-05 | [stream.md; user-owned: decided by the user (1 Dec, late session, DL-131)] Core dependency: a short-circuit raised by the body's `use`/`fail` inside an operator crosses a nested op (`await use(collect(…))`). Core does not state the rule | DECIDED. Decided by the user, 1 Dec 2026, late session (DL-131): a typed failure inside `map` or a nested op passes straight through and ends the enclosing op with the same typed failure. | yes |

### D-64 API-spec questions (Q-API): recommended answers from the API specs part 1 of 4 (adapter-fastify … cache)

**Status:** open (recommended option below, not decided)

- **User-owned:** no (generated by build-r5.mjs from phase2/api/*.md)
- **Context:** Questions raised while writing the API specs (phase2/api/*.md). Each spec uses the recommended answer shown here and flags the places with ⚑; the related R5 decision is listed where the spec names one. Generated by build-r5.mjs.
- **Covers:** 188 questions; each is a row of the question table below (full id list in the appendix).
- **Depends on:** nothing
- **Blocks:** Final text of the API spec named in each row; DL rows in D1

| Option | What it is | Consequences (API, docs, risk) |
|---|---|---|
| a | Confirm each recommended answer as written in its API spec | API: the specs stand as written; the ⚑ marks become DL rows. Docs: none. Risk: a question that really belongs to an R5 decision is confirmed without that decision's context. |
| b (recommended) | Walk them with the related R5 decision (listed per row) and confirm or change each there | API: the spec of each changed answer is regenerated. Docs: none. Risk: more discussion time. |

**Recommended: option b** (recommended, not decided). Most Q-API questions refine an R5 decision (the row names it); answering them together with that decision keeps one record per topic in D1.

Areas in this part: adapter-fastify, adapter-http, adapter-lambda, adapter-node, adapter-orpc, adapter-workers, ai, cache (61 questions).

| Question | Asked | Recommended answer (not decided unless marked DECIDED) | User-owned |
|---|---|---|---|
| Q-API-adapter-fastify-01 | [adapter-fastify.md] `make(request, reply, input)` order (reply before input, so the common no-input case stays `(req) =>`) | `make(request, reply, input)` order (reply before input, so the common no-input case stays `(req) =>`) (Otherwise: `(request, input, reply)` if the user prefers symmetry with Hono's `(c, input)`.) | no |
| Q-API-adapter-http-01 | [adapter-http.md; related D-55] Stream resource lifetime: Q-B-http01-04 (stream owns, op disposers first) and Q-B-http03-03 / D-55 (resource lives until the stream ends) were assumed separately. | Both, via moving an `AsyncDisposableStack` into the stream; no request scope in the integration; documented recipe plus test. Consistent with Q-API-core-04 re-decided 29 Nov evening: abort (DL-28) (no scope outlives the op in either exit mode); applied the same way in adapter-hono, adapter-fastify, adapter-orpc and stream (consistency pass). (Otherwise: If the integration must keep the op's disposers open until the stream ends, `opRoute` needs a scope that outlives the op, which core does not provide in either exit mode (a new core rule).) | no |
| Q-API-adapter-http-02 | [adapter-http.md; related D-54] CC-15 asks every default to be a named, exported constant. The 499 abort status is one. | Documented constant in the API manifest, not exported (keeps D-54's one-export budget). (Otherwise: Export `ABORTED_STATUS` from each HTTP integration (+1 runtime export each).) | no |
| Q-API-adapter-http-03 | [adapter-http.md] Which body formats can `input.body` decode? | JSON only; forms and multipart are read by the op (`request.formData()`, recipe "Uploads: bring a parser"). (Otherwise: Add `input.form` (Hono `parseBody`, Fastify `@fastify/formbody`).) | no |
| Q-API-adapter-http-04 | [adapter-http.md; related D-54] Who answers an unexpected request content type for a body slot? | `ParseError` at `['body']`, mapped by the route; a framework validator may answer 415 earlier (Q-B-http02-14). (Otherwise: A built-in 415 would be the default renderer D-54 option a rejects.) | no |
| Q-API-adapter-http-05 | [adapter-http.md] Is the per-request deps function given the framework context as well as the signal? | `(signal, context)` for all three integrations (changed in the consistency pass, 29 Nov: oRPC already had it, and adapter-workers needs it so that a route reads the per-invocation deps view, Q-API-adapter-workers-07). Fixtures in `adapter-http.typetest.ts`. (Otherwise: Signal only for HTTP: Workers routes need module-scope deps and lose `waitUntil` tracking (adapter-workers §6.1).) | no |
| Q-API-adapter-http-06 | [adapter-http.md] Hono's path-parameter types do not flow through a generic `opRoute` (verified with hono 4.13.23: `c.req.param('id')` is `string \\| undefined`). | Accept; document `input.params` (typed by the validator) or `c.req.param('id')!`. (Otherwise: Ship a path-typed overload `opRoute<'/users/:id'>(…)`, or recommend `sValidator` + `c.req.valid`.) | no |
| Q-API-adapter-lambda-01 | [adapter-lambda.md] Name and shape of the surface (G2 names none) | `lambdaHandler({ deps, handle, onFailure?, flush?, deadlineMarginMs?, onError? })` (Otherwise: A higher-order `withDeps(deps)(handle)`; or per-event-source helpers (`sqsHandler`, …)) | no |
| Q-API-adapter-lambda-02 | [adapter-lambda.md] Deadline signal and margin | Abort at remaining time − `deadlineMarginMs`, default 1 000 ms (proposed) (Otherwise: No signal (the op runs until Lambda kills it); a ratio instead of a margin) | no |
| Q-API-adapter-lambda-03 | [adapter-lambda.md] Typed failure without `onFailure` | Reject with the failure object itself, through `unwrap`: its `name` is the failure name, so the logs show it as the error type (Otherwise: — (the wrapper class the earlier draft built is removed from core)) | no |
| Q-API-adapter-lambda-04 | [adapter-lambda.md] Background work on Lambda | Awaited before returning, aborted at the deadline (Otherwise: Leave it running (lost or resumed at a later invocation; unsafe on `nodejs24.x`)) | no |
| Q-API-adapter-lambda-05 | [adapter-lambda.md] Response streaming handlers | Not in 1.0 (Otherwise: A `lambdaStreamHandler` over `awslambda.streamifyResponse` (+1 export, separate suite)) | no |
| Q-API-adapter-node-01 | [adapter-node.md; related D-25] P03's unnumbered item: names of the `runMain` options. P01/C11: `{ exitCode? }`; P02/P03 page: `{ report?, onExit?: (outcome) => number }`; R5 D-25: `{ exitCode?: (outcome) => number, onExit?: () => Promise<void> }`; B-misc-01: `exitTimeoutMs` | `{ exitCode?, report?, onExit?, exitTimeoutMs?, signals? }`: `exitCode` maps to a code (R5), `onExit` is the last cleanup step (R5), `report` controls printing (P03, C11:217/218), `exitTimeoutMs` bounds `onExit` (Q-B-misc01-02) (Otherwise: Drop `report` and print nothing by default (apps print in `exitCode`), or fold it into `onExit`) | no |
| Q-API-adapter-node-02 | [adapter-node.md] Export budget of a runtime integration | 1 entry function + 1 named-defaults constant (CC-15) = 2, for all three runtime integrations (Otherwise: Defaults documented only, not exported (contradicts CC-15)) | no |
| Q-API-adapter-node-03 | [adapter-node.md] Configurable signal list? | Yes, `signals` (default SIGINT, SIGTERM); SIGHUP, SIGQUIT, SIGBREAK allowed (Otherwise: Fixed list) | no |
| Q-API-adapter-node-04 | [adapter-node.md] What does a second signal do? | Ends the process at once with 128 + n; a first signal during teardown is absorbed (Otherwise: Ignore further signals; or force after a deadline only) | no |
| Q-API-adapter-node-05 | [adapter-node.md] Does `runMain` dispose the deps, and does a disposal error change the code? | Yes (abort → await → dispose, R5 Q-B-coreconc02-09); a disposal error turns 0 into 1 (Otherwise: Leave disposal to the app's `await using`; code from the op only) | no |
| Q-API-adapter-node-06 | [adapter-node.md] Call `process.exit` after teardown? | No: set `process.exitCode`, let the loop drain; the second signal is the escape (Otherwise: Always `process.exit(code)` (drops buffered output on pipes)) | no |
| Q-API-adapter-node-07 | [adapter-node.md] Q-C30-01 sub-question: a helper process for spawning (upstream proxy process) | No; plain `spawn`/`execFile`; `fork` a helper only after a measured stall (C34:115) (Otherwise: Ship a helper in a `labs` package) | no |
| Q-API-adapter-node-08 | [adapter-node.md] Abort reason after a signal | `DOMException` `AbortError` with the signal in the message; the signal itself is in `ExitInfo.signal` (Otherwise: A `NamedError` `ShutdownRequested { signal }` export (+1 runtime export)) | no |
| Q-API-adapter-orpc-01 | [adapter-orpc.md] contract input validation stays oRPC's `BAD_REQUEST`; not mapped as `ParseError` | contract input validation stays oRPC's `BAD_REQUEST`; not mapped as `ParseError` (Otherwise: `opHandler` could translate oRPC `ValidationError` into `ParseError` with paths prefixed `['input', …]`, adding it to `failures`.) | no |
| Q-API-adapter-orpc-02 | [adapter-orpc.md] a streaming generator ends with an expected failure by returning `err(f)` | a streaming generator ends with an expected failure by returning `err(f)` (Otherwise: Alternative: items typed `T \\| Err<F>` detected at run time (ambiguous for item types with an `ok` field).) | no |
| Q-API-adapter-orpc-03 | [adapter-orpc.md] client stream items are `Result<T, F \\| U>` | client stream items are `Result<T, F \\| U>` (Otherwise: Plain `T` items with a terminal throw (a defect), losing the typed end.) | no |
| Q-API-adapter-orpc-04 | [adapter-orpc.md] path-traversal guard (`.`, `..`) as a link interceptor recipe, not in `clientOps` | path-traversal guard (`.`, `..`) as a link interceptor recipe, not in `clientOps` (Otherwise: Put it in `clientOps` (needs the route template from the contract).) | no |
| Q-API-adapter-orpc-05 | [adapter-orpc.md] duplicate method/path is an app test (Q-B-http03-05), not a startup check (Q-B-http02-10) | duplicate method/path is an app test (Q-B-http03-05), not a startup check (Q-B-http02-10) (Otherwise: A router-level check would need a new export over `os.router`.) | no |
| Q-API-adapter-orpc-06 | [adapter-orpc.md] `RpcUnavailable.message` names the procedure, not method and URL (the link knows them) | `RpcUnavailable.message` names the procedure, not method and URL (the link knows them) (Otherwise: Add `url` (redacted) when the link exposes it.) | no |
| Q-API-adapter-workers-01 | [adapter-workers.md] Name and shape of the integration's surface (G2 names none) | `workerHandler({ deps, fetch?, scheduled?, queue?, flush?, onError? })` returning the module handler (Otherwise: Separate `onFetch` / `onScheduled` / `onQueue` wrappers (3 exports); or a `WorkerEntrypoint` base class) | no |
| Q-API-adapter-workers-02 | [adapter-workers.md] Queue outcome policy | Per message: `ok` → ack; failure → retry (delay from the failure); defect → retry + `onError`; handler resolves (Otherwise: Defect rejects the handler (whole batch redelivered); or a whole-batch op form) | no |
| Q-API-adapter-workers-03 | [adapter-workers.md] Signal for `scheduled` / `queue` | A signal that never aborts (the platform has none) (Otherwise: An optional per-handler timeout option (`AbortSignal.timeout`)) | no |
| Q-API-adapter-workers-04 | [adapter-workers.md; related D-61] Default queue concurrency | `'unbounded'`, as `all` (D-61) (Otherwise: `1` (batch order kept)) | no |
| Q-API-adapter-workers-05 | [adapter-workers.md] Q-C24-02 candidate (d): a small OpenTelemetry `TracerProvider` in this package that forwards spans to the Workers custom-span API | Not in 1.0. Verified 29 Nov in `@cloudflare/workers-types` 5.20261129.1 and Cloudflare docs: `tracing` (import from `cloudflare:workers`, or `ctx.tracing`) has `enterSpan`, `startActiveSpan`, `startSpan`, `getActiveSpan`, and in the types also `withActiveSpan`; spans have `setAttribute(s)`, `setStatus`, `recordException`, `updateName`, `spanContext`, `end`. The docs mark it beta, say the parent always comes from the async context ("no manual parent-child wiring"), and offer no general span events. `traced` passes an explicit parent (otel S-otel-04, `RunContext.otelContext`), which the runtime  (Otherwise: Ship it as `labs` (DL-06) with the limits as caveats) | no |
| Q-API-adapter-workers-06 | [adapter-workers.md] Should deps be keyed by `env` identity (several envs per isolate, for example in tests)? | No: one deps value per handler, from the first `env` (Otherwise: Rebuild when `env` changes (a `WeakMap` by `env`)) | no |
| Q-API-adapter-workers-07 | [adapter-workers.md] How do `opRoute` routes receive the per-isolate, per-invocation deps view on Workers? `adapter-hono`'s `DepsSource<R>` is `R \\| ((signal) => R \\| PromiseLike<R>)`, without the Hono context | Adopted in the consistency pass (29 Nov, recommended, not decided): `DepsSource<R, C>` of adapter-hono and adapter-fastify is `R \\| ((signal, context) => R \\| PromiseLike<R>)`, the shape adapter-orpc already had; on Workers `deps: (_signal, c) => c.env.deps` (example 6.1b, fixture in `adapter-http.typetest.ts`) (Otherwise: `workerHandler` exposes a `depsFor(ctx)` getter for routers; or module-scope deps via `cloudflare:workers` `env` (loses S-workers-04 `waitUntil` tracking for routes)) | no |
| Q-API-ai-01 | [adapter-ai.md; related D-14, D-26] Export budget: how is R5's "six exports" counted when `AiFailure` is a family of eight classes? | 5 functions + 1 failure family (13 runtime names, §2.3) (Otherwise: Count classes (13 > 6): raise the budget or fold the classes into one `AiFailure` factory, which loses `instanceof`; or count functions only (5) \| no (related ⚑ D-14, D-26)) | no |
| Q-API-ai-02 | [adapter-ai.md] Should `toAiFailure` classify errors of a provider's own SDK that carry a numeric `status` (`Anthropic.APIError`, `OpenAI.APIError`) by the same table? | Yes (C03:76, C03:263 already assume it) (Otherwise: Such errors are rethrown as defects and apps write a mapper (C03:77) \| no) | no |
| Q-API-ai-03 | [adapter-ai.md] `AiContentFiltered` is never produced from an HTTP status alone (providers report refusals inconsistently): accept, or map a known provider error code here? | Accept: only provider-aware classifiers and app lifters build it (Otherwise: A provider-specific code table inside the integration \| no) | no |
| Q-API-ai-04 | [adapter-ai.md] What is the "first part" of Q-B-ai01-01 (a stream fails typed before it)? | The first part other than `start` / `start-step` (the SDK emits those before any provider byte) (Otherwise: Any part: the typed-failure window shrinks to nothing \| no) | no |
| Q-API-ai-05 | [adapter-ai.md] Does the SDK's `timeout` option (total, step, chunk, tool) stay in the options? | Removed: deadlines are core `timeout` and stream `idleTimeout` (Otherwise: Pass it through and classify its timeout rejection as `AiUnavailable` \| no) | no |
| Q-API-ai-06 | [adapter-ai.md] `ai` 7 deprecates `needsApproval` (and `title`) on tools in favour of the call-level `toolApproval`: drop it from `OpToolConfig`? | Docs use `toolApproval`; `opTool` passes `needsApproval` through while the SDK accepts it; drop it at the next SDK major (Otherwise: Drop now (breaks SDK 7 users of the field) or keep indefinitely \| no) | no |
| Q-API-ai-07 | [adapter-ai.md] Shape of a rendered tool failure in `toolResults[i].output`? | `{ kind: 'failure', tag, text }`; the model sees `text` as `error-text` (Otherwise: Brand it (a marker field) so that a success value of the same shape is not read as a failure \| no) | no |
| Q-API-ai-08 | [adapter-ai.md] `opTool` used with the SDK directly (not through `generate` / `stream`) cannot abort the call: what does it throw on a defect? | `Error('Internal error', { cause })`, so the model never sees the defect text (Otherwise: Rethrow the original value (the SDK then sends its message to the model, verified) \| no) | no |
| Q-API-ai-09 | [adapter-ai.md] Provider tools with a local handler: an `opExecute` helper or the spread form of S-ai-18? | Spread form, no `opExecute` (Otherwise: +1 export `opExecute` \| no) | no |
| Q-API-ai-11 | [adapter-ai.md] `toMcpFailure` maps every unrecognised value to `McpError`, while `toAiFailure` rethrows unrecognised `Error`s: accept the asymmetry? | Accept: MCP transports reject with plain `Error`s, so a catch-all tag is the useful default there (Otherwise: `toMcpFailure` rethrows unknown errors as defects, like `toAiFailure` \| no) | no |
| Q-API-ai-12 | [adapter-ai.md] `retry(genericFactory(…), { retryOnError: 'X' })` (here `retry(generate(…), …)`) failed inference on TS 5.9 and 7.0 with any inline generic op factory | Resolved in the consistency pass (29 Nov): `retry`, `repeat`, `fallback` (schedule) and `traced` (otel) take the op itself as type parameter (`<O extends AnyOp>`), so the inline form infers; fixture T4 is now inline. Close (Otherwise: — (if the signature reverted, ops would again be bound to a `const` first) \| no) | no |
| Q-API-ai-13 | [adapter-ai.md] How does tool-call information reach the tool op? | As the factory's second argument, `op: (input, call) => …` (`call.toolCallId`) (Otherwise: A `ctx.toolCallId` on the op context (a core change; core is closed) \| no) | no |
| Q-API-ai-14 | [adapter-ai.md] What does `stream` return? | The part stream with a `responseMessages` promise attached (Otherwise: A `{ parts, result }` pair \| no) | no |
| Q-API-ai-15 | [adapter-ai.md] What does `embed` return? | `{ embeddings, usage }` (B-ai-01); re-spell C07:82/83/928 (Otherwise: `number[][]` (C07:83); usage is dropped \| no) | no |
| Q-API-ai-16 | [adapter-ai.md] The MCP SDK 2.4.0 accepts a non-object input schema at registration and breaks `tools/list` later: what does the recipe do? | The recipe checks at registration (S-mcp-13); report it upstream to the SDK as well (Otherwise: Rely on the SDK and document the failure mode \| no) | no |
| Q-API-ai-17 | [adapter-ai.md] `elicit` works on the legacy request path only (the SDK throws for 2026-07-28 requests): keep it? | Keep it in the recipe for the legacy path; document `inputRequired` for 2026-07-28 requests (Otherwise: Document only `inputRequired` \| no) | no |
| Q-API-ai-18 | [adapter-ai.md] After a client cancel, `mcpTool` rejects with the abort reason so the SDK writes nothing: pin that? | Yes: a conformance test pins that the SDK writes no error frame for a cancelled request (Otherwise: Send an explicit cancelled error from the recipe \| no) | no |
| Q-API-ai-19 | [adapter-ai.md] Shutdown grace for in-flight MCP calls (Q-B-ai02-10 asked for a default)? | 10 000 ms, a named default (Otherwise: Another value, or no grace (abort at once) \| no) | no |
| Q-API-cache-01 | [cache.md] May a batch loader return the wrapped form `Result<Result<V, E>[], E>` as well as a plain array? | Yes: `run(loadOp(keys), deps, { signal })` then works as a loader without glue (since DL-27 `run` resolves to a `Result`, which `BatchResult` accepts as a third form: `failure` is the whole-batch failure, `defect` ends every waiting call with that defect), and a whole-batch typed failure has a spelling (Otherwise: Array only: op loaders need a three-line wrapper; whole-batch failure is `keys.map(() => err(e))`) | no |
| Q-API-cache-02 | [cache.md] Single-op spelling: `memo(() => op)` (one call shape) or an overload `memo(op, options)`? | `memo(() => op)`: an op and a factory are both functions and cannot be told apart at run time (Otherwise: An overload needs a marker option; 6 ledger rows and 2 behaviour statements keep their spelling) | no |
| Q-API-cache-03 | [cache.md] Defaults: `shareInFlight: true`, `capacity: 1_000` | Yes (Otherwise: `shareInFlight: false` makes stampedes the default; unbounded capacity makes leaks the default) | no |
| Q-API-cache-04 | [cache.md; related D-23] D-23 says `store: Kv`; the behaviour batch needs a namespace and validators. Object form `store: { kv, namespace, value, failure? }`? | Yes (beta) (Otherwise: `store: kv` plus separate `namespace` / `schema` options) | no |
| Q-API-cache-05 | [cache.md; related D-49] D-49 says shared loaders close over their deps. Should `memo` also drop `R` (memoised ops take no deps)? | No: `memo` wraps ops and keeps `R`; the load uses the starting caller's deps; built inside `wire` it has `R = {}` anyway (Otherwise: Yes: `memo` requires `Op<A, E, {}>`; B-Cache-coreconc01-23 re-bases) | no |
| Q-API-cache-06 | [cache.md] Which clock dates entries: the memo's own `clock` option, or the clock of the run that stored the entry? | The memo's option: entries outlive runs, and `set` has no run (Otherwise: The storing run's clock; `set` and `peek` would need a context) | no |
| Q-API-cache-07 | [cache.md; related D-05] Stale-while-revalidate with the store (Q-B-coreother04-05)? | Not in 1.0: the background refresh is detached work (⚑ D-05) and needs an owner (Otherwise: Add `staleWhileRevalidate` with the refresh spawned on `deps.background`) | no |
| Q-API-cache-08 | [cache.md] A plain loader that rejects because of its own internal abort (for example `AbortSignal.timeout` inside): defect or `aborted`? | Defect, unless the shared signal aborted: only the library's own signal means "cancelled" (Otherwise: Classify `AbortError` / `TimeoutError` rejections as aborted) | no |
| Q-API-cache-09 | [cache.md] Store failures (`kv.get` / `kv.set` throw): miss and ignore, or a typed failure? | Miss on read, ignored on write; the in-memory tier keeps working (Otherwise: A `StoreFailed` tag added to every memo with a store) | no |
| Q-API-cache-10 | [cache.md] How does a batch loader reach the caller's span (and clock, random source)? It receives only keys and a shared signal, so `run(traced(…), deps, { signal })` inside it starts a fresh context and its span is parented only through `context.active()` (none on runtimes without a context manager). | A third loader argument `ctx: LoaderContext` = the `RunContext` of the call that opened the window, minus `signal` (`otelContext` included when `@better-effect/opentelemetry` is present); loaders written with two parameters still fit. (Otherwise: No context: loader spans are roots or follow the ambient context only (S-otel-11 caveat); or the context of the last caller (non-deterministic parent)) | no |

### D-64 API-spec questions (Q-API): recommended answers from the API specs part 2 of 4 (codemod … otel)

**Status:** open. Continuation of the question table of D-64 (part 2 of 4); the context, options and recommendation are in part 1 (`16bvoopwkJLFHZRtPpgldC4xQUrcpJC5uL-gvcsPoTlM`). Index: "R5 Index" (Drive id in G0 Index).

Areas in this part: codemod, config, core, drizzle, kysely, lint, otel (58 questions).

| Question | Asked | Recommended answer (not decided unless marked DECIDED) | User-owned |
|---|---|---|---|
| Q-API-codemod-01 | [codemod.md] Tool host: `ts-morph`, `jscodeshift` or `@ast-grep`? And what compiler does `ts-morph` bundle compared with TypeScript 7? | `ts-morph` 28 primary (type checker needed for patterns 1 and 6); `@ast-grep/napi` optional later (Otherwise: `jscodeshift` drops type-based inference: pattern 1 and 6 lose their typed defaults) | no |
| Q-API-codemod-02 | [codemod.md] When yield types do not resolve, what does the engine write? | The widest union it can prove, narrowed by the type-check and repair step; the site is reported (S-codemod-05). The earlier answer "`errors: never` plus a TODO" needed a person and is dropped (Otherwise: Leave the function untouched and report it (then the run cannot end clean)) | no |
| Q-API-codemod-03 | [codemod.md] How are the §5 classes validated? | A pilot on the Stripe router case study (04) and one real project; replace the heuristic counts by measured counts; QS-08 (G2) is the acceptance gate (Otherwise: Keep the heuristic and publish it as an estimate) | no |
| Q-API-codemod-04 | [codemod.md] Import-level rows (`not-needed`, `platform`, `standard`: 7 753 rows): in the same table, or a smaller alias list? | Same table, generated; the CLI hides them unless `--verbose` (Otherwise: Hand-pick the top 200) | no |
| Q-API-codemod-05 | [codemod.md; related D-07] Schema vocabulary: how much of the old schema library is rewritten to valibot automatically? | The common vocabulary (§4 pattern 7); transformations, brands and classes guided; encode manual (D-07, open) (Otherwise: Rewrite nothing; leave schemas for the user and rewrite only the call sites) | no |
| Q-API-codemod-06 | [codemod.md] Do "better-effect N → N+1" and `eject` belong to this package? | Decided: both are in `@better-effect/cli` (`upgrade` with a better-effect version; `eject`). Still open: their transforms, specified later in S4 (Otherwise: —) | no |
| Q-API-codemod-07 | [codemod.md] Old major 3: the ledgers are written for the current major (the v3 docs rows live in P05, not in conv-C). Where does the v3 alias table come from? | `--from effect@3` uses an alias table generated from the P05 ledger (v3 names → v4 names → this table); not part of this spec's counts (Otherwise: Support only the current major) | no |
| Q-API-codemod-08 | [codemod.md] The programmatic surface of the CLI: are `init`, `upgrade`, `eject` and `migrate` exported functions, or is the bin the only interface? | Exported (§2.1), so CI scripts and the agent guide can call the engine without spawning a process; the bin is a thin wrapper (Otherwise: Bin only: `codemod.d.ts` shrinks to the report types) | no |
| Q-API-codemod-09 | [codemod.md] Which import specifier does the engine write: the separate packages (`@better-effect/core`) or the umbrella's subpaths (`@better-effect/kit/core`, DL-30)? | The separate package names, as in every API spec; `init` installs `@better-effect/kit`, whose subpaths re-export them, and a config key switches the engine to kit subpaths (Otherwise: Kit subpaths by default: one dependency line in `package.json`, and every example in the specs changes its imports) | no |
| Q-API-codemod-10 | [codemod.md] The §5 counts predate DL-05 and DL-24. Re-run now, or after the ledger's disposition word for recipes is settled (Q-P3-18)? | After Q-P3-18: `classify.mjs` keys on the disposition, and a re-run today would drop the 797 recipe rows from the table. The automation claim is recounted in `phase3/migration-automatic.md` meanwhile (Otherwise: Re-run now with a recipe detector in `classify.mjs`) | no |
| Q-API-codemod-11 | [codemod.md] The bin name. DL-49 spells the pre-flight command `better-effect check`; this spec and the lint plan write `be init`, `be upgrade` (working name, Q-LT-07) | The bin is `better-effect`, with `be` as a short alias; examples keep `be` for `init` / `upgrade` / `eject` until Q-LT-07 is answered (Otherwise: One name only: either rename every `be …` example, or accept `be check`) | no |
| Q-API-codemod-12 | [codemod.md] The name the engine gives an op (DL-50) when the old code has none: an inline effect inside a pipeline, a callback | The enclosing function's name plus a counter (`loadUser2`), listed in the report for a person or the polish loop to rename (Otherwise: Refuse to finish until every op has a hand-written name (against DL-24: never asks)) | no |
| Q-API-codemod-13 | [codemod.md] Where exactly does the workspace library of airlocks go in a monorepo (DL-43), and what is it called? | Folder: where the workspace keeps libraries (`libs/` for Nx, the first non-app pattern of the workspace file otherwise); package name `airlocks` under the workspace's own scope; both printed and stored in the CLI config (Otherwise: Always ask for the name (against DL-24), or always `packages/airlocks`) | no |
| Q-API-config-01 | [config.md] `constantCase`: the behaviour spec maps schema keys to variable names, which needs the schema's keys; Standard Schema cannot list them | Map names to camelCase keys (`DATABASE_HOST` → `databaseHost`); keys with dots, dashes or spaces are not reachable that way (write those names verbatim) (Otherwise: A `keys` option listing the schema's keys by hand; or a validator-specific helper (out of scope, DL-03). Re-bases B-ConfigProvider-coreother01-10) | no |
| Q-API-config-02 | [config.md; related D-50] `secret(schema)` returns a plain Standard Schema, and valibot / Zod object schemas accept only their own schema kinds as fields (found by `tsc` against valibot 1.5.0), so D-50's field wrapper cannot be nested there | Keep `secret` for top-level and Standard-Schema-nesting validators; add `config(…, { secrets: paths })`, which scrubs issue messages at those paths; the value is wrapped by the validator's own transform (Otherwise: D-50 option b (no `secret`, wrap after decoding) plus the `secrets` option; or per-validator helper packages (one for valibot, one for each other validator), against DL-03) | no |
| Q-API-config-03 | [config.md; related D-51] `jsonSource`: D-51 names it, no conversion row uses it | Export it from `@better-effect/config/fs` (Otherwise: A recipe: `async (signal) => JSON.parse(await readFile(path, { encoding: 'utf8', signal }))` plus the missing-file rule) | no |
| Q-API-config-04 | [config.md] Prefix in flat mode: which joiner follows the prefix? | `_` (`APP` matches `APP_PORT`); in separator mode the separator (Otherwise: The prefix is matched literally (`prefix: 'APP_'`)) | no |
| Q-API-config-05 | [config.md] `ConfigError.issues[].message` is the validator's text, which for some validators echoes the input (schema.md BP-02); `message` is safe, the issues and the wire form are not | Accept for non-secret fields; secret fields are scrubbed (Q-API-config-02) (Otherwise: Scrub every issue message to an expectation-only text (needs validator-specific knowledge), or drop `issues` from the wire form) | no |
| Q-API-core-01 | [core.md] What may a recovery callback (`orElse` handler, `recover` handler, `timeout` `orElse`) return? The corpus uses three shapes: a plain value (`() => undefined`), an op (`() => fallbackOp`), and in two behaviour statements a `Result` (`ok(…)`). | A plain value (or a promise of one, which is awaited), or an op to run next. A returned function is treated as an op. To end in a new typed failure, return an op that fails. (Otherwise: (b) Value or `Result`: needs a way to tell a `Result` from a value that looks like one. (c) Value only: fallbacks to another op move into bodies with `settle`. Changes `ReturnedValue` / `ReturnedError` / `ReturnedDeps` and S-core-25, S-core-26, S-core-45) | no |
| Q-API-core-02 | [core.md; related D-36, D-11] Context spelling: D-36 lists `{ signal, now, sleep, random }`; D-11, G2 §3.2 and 13 corpus snippets use a `clock` object (`run(op, deps, { clock })`). | `RunContext = { signal?, clock?, random? }` with `Clock = { now, sleep, monotonic? }`; the body context stays flat (`now()`, `sleep()`, `random()`). (Otherwise: Flat fields in `RunContext`: `fakeClock()` must be spread (`{ ...clock }`), and 13 snippets change) | no |
| Q-API-core-03 | [core.md] What does `any` fail with when every op fails with a typed failure? | The failure that arrived last; the others in `errors` (Otherwise: A new `NamedError` `AllFailed { errors }` (+1 export, exact types), or `AggregateError` as a defect (mirrors `Promise.any`, loses typing)) | no |
| Q-API-core-05 | [core.md; related D-04, D-61] Where do the endings that lost go? The behaviour batches assume `errors` on the outcome; D-04's reasoning says a lost typed failure is "recorded on the span, not attached to the error"; D-61 attaches an abort reason as `cause`. | `errors` on `Result` (seen through `settle` and `task.done`); the thrown defect object is not modified, except `cause` in the one case of S-core-14; `run` resolves to the winning outcome with the same `errors` list (DL-27). Core keeps a defect's list beside the thrown object (weak map), so a wrapper that rethrows the very same value (`traced`, S-otel-02) keeps it for an outer `settle` (S-core-13; otel states the same rule; conformance case in both suites) (Otherwise: No `errors` list at all (spans only): `Result` loses the field and nine statements lose an assertion) | no |
| Q-API-core-06 | [core.md; related D-03] Should `timeout` wait for the aborted op's cleanup before it ends? D-03 says no; `all`, `race` and `scope` do wait for their children; three behaviour statements assume `timeout` waits too. | Follow D-03 (no wait): a deadline must hold even for a body that ignores its signal (R1 RISK-02) (Otherwise: Wait for cleanup, bounded by a named default: consistent with structured concurrency; S-core-44 changes; one more default constant) | no |
| Q-API-core-07 | [core.md] Signature of `use`. The prototype uses `use<A, E2 extends E, R2>(op: Op<A, E2, R2>, ...missing)`. | `use<A>(sub: Op<A, E, R>)`: the same checks by assignability. It lets `scope(body)` infer `E` and `R` from the enclosing `use`, and removes one conditional type per call (QG-05, CC-09) (Otherwise: Prototype form: the error for a missing dep names the key in an argument label, but `scope` then needs explicit type arguments everywhere) | no |
| Q-API-core-08 | [core.md] Should a task handle offer an abortable wait? `task.done` is a plain promise. | No new member in 1.0; `await task.done` inside the scope is enough because the scope's own abort ends the child (Otherwise: `task.join` as an op (`await use(task.join)`): abort-aware and re-raises the child's failure; +1 member) | no |
| Q-API-core-09 | [core.md] Value of `DEFAULT_RELEASE_DEADLINE_MS`, and can it be overridden per run (CC-15 says per call and per run)? | 30 000 ms; per call through `releaseDeadline`; no per-run override in 1.0 (Otherwise: A per-run override needs a `RunContext` field for defaults) | no |
| Q-API-core-10 | [core.md] Empty input of `race` and `any` | A defect (`RangeError`): it is misuse (DL-27) (Otherwise: Never settles, like `Promise.race([])`; or `any([])` fails like `Promise.any([])`) | no |
| Q-API-core-11 | [core.md; related D-61] Does `use` ever yield to the macrotask queue on its own? B-Effect-coreconc01-72 stops an endless `use` recursion with `timeout`, which needs a timer to fire. D-61 / Q-B-coreconc03-09 says the library yields "inside its own loops". | No. `await use(sub)` costs what `await sub(deps, ctx)` costs (DL-01, QG-09); a loop written by the application that never waits starves timers as any `async` loop does, and the docs say so. The yield of D-61 applies to `repeat` and stream loops (Otherwise: A counter in `use` that calls `scheduler.yield()` every N completions that did not wait: the statement holds as written, at a cost on every `use` and with a hidden reordering point) | no |
| Q-API-core-12 | [core.md] `OpFailure` was what the removed throwing runner threw. Does it stay a core export? | **No: removed.** An edge that has to throw uses `unwrap`, which throws the typed failure itself (Otherwise: —) | no |
| Q-API-core-13 | [core.md] DL-16 removes `transient` classes from the op's failure type. How does the op end when the transient tries are used up? | A defect carrying the last classified transient error (the type has no room for it) (Otherwise: A typed `TransientExhausted { last, attempts }` failure added to the airlock's union (+1 export, visible to `recover`); or the transient classes stay in the union and only the retry is automatic. DV-14 and Q-P3-08 are decided (DL-54: retry on by default, `retry: false` keeps the classes in the union) | no |
| Q-API-core-14 | [core.md] DL-62 gives one result type with four kinds. An op called directly, `settle` and `allSettled` can only produce `ok` and `failure` (a defect or an abort rejects there). Should their types say so? | No: they are typed `Result<A, E>` like everything else (one type to learn); code branches with `r.kind === 'failure'` (Otherwise: Type them `Ok<A> \\| Err<E>`: `if (r.kind !== 'ok') r.error` then compiles without a second check, at the price of a second spelling in hovers) | no |
| Q-API-core-15 | [core.md] DL-46: for a logger the `errors` list becomes a native `AggregateError` (siblings) or `SuppressedError` (cleanup). Which function does the conversion, and does `unwrap` throw that native error when the result carries `errors`? | No new export yet. `unwrap` throws the primary ending unchanged and attaches nothing; the conversion is written out in the logging recipe (`@better-effect/opentelemetry` records one event per entry, S-otel-13) (Otherwise: A core `toError(result)` (+1 export) that `unwrap` also uses: the thrown value then differs from the original defect object when `errors` is present) | no |
| Q-API-core-16 | [core.md] `idempotent(op)` marks one op; `timeout` keeps the marker. Should `map`, `tap`, `provide`, `shield`, `traced` and the other pass-through combinators keep it too? | No: only `timeout` keeps it; the op that is retried is marked (`retry(idempotent(…))`). An unmarked op is refused, never silently accepted (Otherwise: Keep it through every combinator that does not add a call: fewer re-marks, 10 more overloads, slower hovers (QG-05)) | no |
| Q-API-core-17 | [core.md; related D-35] How does a failure class carry the `transient` flag (DL-54)? | An instance field: `class ConnectionLost extends NamedError('ConnectionLost') { readonly transient = true as const }`; the airlock's `transient` list accepts only such classes (Otherwise: A second argument, `NamedError('ConnectionLost', { transient: true })`: shorter, but `NamedError` gains an options bag (D-35 said no metadata on the class)) | no |
| Q-API-core-18 | [core.md] Ops are named at definition (DL-50), but an airlock call (`pg((signal) => …)`) builds an op without `op('name')`. Does it take a name? | No: G3 CC-17 shows the call without one. Its spans and stack frames show the enclosing op; `name-your-ops` does not apply to airlock calls (Otherwise: `pg('listUsers', (signal) => …)`: every outside call is named in traces; every airlock snippet of the conversion changes) | no |
| Q-API-core-19 | [core.md] The shim entry covers `AbortController` / `AbortSignal`. Fastly also lacks an async-iterable `ReadableStream` (matrix gap G-13), which `@better-effect/stream` needs | Not in the core shim: core does not need it. A `@better-effect/stream/shim` entry is the candidate (Otherwise: One shim entry for every package: simpler to explain, larger for users of core alone) | no |
| Q-API-core-20 | [core.md] With `name` as the discriminant (DL-58), a plain `Error` in an op's `E` has `name: string`, which widens the set of failure names to `string`: `recover` then accepts any key for that op. A stricter `TagOf` (dropping non-literal names) broke inference for ops built inline by a generic factory on tsc 5.9.3 and 7.0.2 | Keep the one-conditional `TagOf`; lint `no-underscore-tag` and the docs say "failure unions hold `NamedError` classes only" (Otherwise: Find a stricter form that keeps inference; or reject a non-literal `name` in `op<Spec>` (`SpecErrors`)) | no |
| Q-API-drizzle-01 | [adapter-drizzle.md] Minimum drizzle-orm version | 0.44 (`DrizzleQueryError` wrapper with `cause`, which S-sql-19 unwraps); verified on 0.45.4 (Otherwise: Older versions throw driver errors directly; unwrapping is then a no-op, nothing else changes) | no |
| Q-API-drizzle-02 | [adapter-drizzle.md] MySQL `readOnly` without `isolation`: Drizzle's MySQL config type requires a level | Send `'repeatable read'` (MySQL's default) explicitly (Otherwise: Make `readOnly` require `isolation` on MySQL (a defect otherwise)) | no |
| Q-API-drizzle-03 | [adapter-drizzle.md] Drizzle 1.0 (beta) moves validators into `drizzle-orm/valibot` and changes relational queries | Spec stays on 0.45 types; re-verify `PgDatabase` / `PgTransaction` names at 1.0 (Otherwise: —) | no |
| Q-API-kysely-01 | [adapter-kysely.md] Minimum Kysely version | 0.29 (signal on queries and on `connection().execute`, `AsyncDisposable` instance) (Otherwise: 0.27/0.28: no signal on acquisition (S-kysely-02 becomes the Drizzle race), no `{ signal }` on `execute` (S-kysely-04 degrades to "stop waiting")) | no |
| Q-API-kysely-02 | [adapter-kysely.md] Expose the guarded handle's controlled-transaction methods (`commit`, `rollback`) for advanced use? | No (S-kysely-01): the body ends with its return or `fail` (Otherwise: Expose them; S-sql-01's "COMMIT exactly once" then needs a state check per call) | no |
| Q-API-lint-01 | [lint.md] What did G2's `exhaustive-recover` mean? | A hand-written `switch` over `name` or `kind` needs a `satisfies never` default: rule `no-nonexhaustive-switch` (Otherwise: Rename or replace the rule; `recover` is partial by design (S-core-26)) | no |
| Q-API-lint-02 | [lint.md; related D-37] Ship the 27 tier 2 rules in 1.0 (26 before the propagation pass, plus `no-instant-network-retry`), or only the tier 1 rules? (Changed by DL-12: lint is enforcement, the five-rule default no longer holds; see Q-API-lint-08) | Ship tier 2 behind `configs.all`; the default preset is tier 1 (the five D-37 rules plus `explicit-scope-exit`) (Otherwise: Only five rules: drop tier 2 from 1.0 and keep the table as a backlog) | no |
| Q-API-lint-03 | [lint.md] Official support for oxlint and Biome? | ESLint only for 1.0; keep rules host-neutral so oxlint JS plugins can load the `syntax` ones; Biome only after its JS plugin API leaves Developer Preview (Otherwise: Add an oxlint preset (syntax rules, no types) or Biome GritQL ports of the five tier 1 rules) | no |
| Q-API-lint-04 | [lint.md] `typescript-eslint` does not accept TypeScript 7 (peer `<6.1.0`). Wait, or document a side-by-side install? | Document a side-by-side TS 5.9/6.0 for linting; re-check each release (Otherwise: Make `types` rules optional, ship only `syntax` ones) | no |
| Q-API-lint-05 | [lint.md] Cross-file `no-duplicate-error-name` in a cached, parallel ESLint run? | Per-run map plus a `be-lint-tags` CLI (Otherwise: Drop `no-duplicate-error-name` from the plugin and keep only the CLI) | no |
| Q-API-lint-06 | [lint.md] Is the table of disposable factories (`resource`, `lease`, `acquire`, `subscribe`) maintained by hand or generated from the `.d.ts` files? | By hand in the rule, `handles` option for extras; a type-based version after S4 (Otherwise: Generate from a `Disposable` brand in the packages' types) | no |
| Q-API-lint-07 | [lint.md; related D-37] A quick-fix generator for new `NamedError` classes (D-37 says no) | No generator; leave to snippets (Otherwise: Add `be-lint --new-tag`) | no |
| Q-API-lint-08 | [lint.md] This spec predates DL-12 (lint is enforcement) and carries 33 rules in two tiers; `phase3/lint-and-tooling-plan.md` carries the full plan with other numbers and presets. Which is the source for the 1.0 rule list, and in which preset do the two new rules sit? | The lint plan is the source and this spec is regenerated from it when the plan is confirmed. Until then: `explicit-scope-exit` is tier 1 here (error, decided by DL-28); `no-instant-network-retry` is tier 2 (warning, DL-33) (Otherwise: Keep this spec as the source: fold the plan's rules in here and renumber the plan) | no |
| Q-API-lint-09 | [lint.md] This spec now has 40 of the lint plan's 60 rules. The 20 it lacks (for example `bound-hard-deadlines`, `check-signal-in-loops`, `no-raw-throwing-call`, the repository-only rules) are cited by other specs by name | Left to the regeneration from the plan (Q-API-lint-08); the pass-4 list given to this area named seven rules (Otherwise: Add the 20 rows now, by hand, and keep two lists in step) | no |
| Q-API-lint-10 | [lint.md] Where does `CHECK_DEFAULTS` live: in `@better-effect/lint` (here) or in `@better-effect/cli`, which owns the `check` command? | Here, next to the catalogue and the sort order; the CLI imports it (Otherwise: In the CLI: lint stays free of anything about the command) | no |
| Q-API-otel-01 | [otel.md; related D-36] How does a body reach its span on runtimes without a context manager (browsers)? The op body context has no `RunContext` fields. | Nothing in 1.0: `trace.getActiveSpan()` where a manager exists; attributes known up front go in `options.attributes` (Otherwise: (a) `onEnd(span, outcome)` option: result-dependent attributes everywhere, +1 option. (b) A factory form `traced(name, (span) => op)`: cannot be told apart from an op at run time (ops are plain functions, D-36), so it needs its own export) | no |
| Q-API-otel-02 | [otel.md] Field name on `RunContext`, and which parent wins when the carried span and `context.active()` differ (a body that starts a foreign active span and then calls `use(traced(…))`). | `otelContext`; the carried span wins (deterministic on every runtime) (Otherwise: `context.active()` wins when a manager is registered: foreign spans started inside a body become parents, but behaviour then differs by runtime) | no |
| Q-API-otel-03 | [otel.md; related D-12] G2 RT-03 says a traced `retry` records the attempt number on each attempt span; the attempt is not visible to the op body (⚑ D-12 / Q-C31-02). Who writes it? | A recipe: `onAttempt` of `@better-effect/schedule` adds an event `better_effect.attempt` with the attempt number and the failure tag on the active (outer) span; `traced('x.attempt', …)` inside `retry` still gives one span per attempt (Otherwise: `retry` passes the attempt in a reserved `RunContext` field that the next `traced` copies to `better_effect.attempt`: exact RT-03, but schedule and otel share a private field. Either way G2 RT-03 wording needs a fix) | no |
| Q-API-otel-04 | [otel.md; related D-43] `better_effect.failure` plus `better_effect.aborted` (as the statements assume), or one `better_effect.outcome` attribute (`ok`, `failure`, `defect`, `aborted`) that span-derived metrics (D-43) can group by? | Keep the two statement names; add nothing else (Otherwise: One `better_effect.outcome` key (plus the tag in `error.type` / `better_effect.failure`): B-Tracer-coreother04-07 and B-traced-misc02-14 change their attribute name) | no |
| Q-API-otel-05 | [otel.md] Does a run whose signal is already aborted on entry get a span? | Yes: every run gives exactly one span (S-otel-01), ended at once as aborted (Otherwise: No span: cheaper, but aborted requests become invisible) | no |
| Q-API-otel-06 | [otel.md] `error.type` for a typed failure without `name`, and for a non-`Error` defect | `"_OTHER"` (the semantic-conventions fallback) (Otherwise: `typeof value`; or omit the attribute) | no |

### D-64 API-spec questions (Q-API): recommended answers from the API specs part 3 of 4 (schedule … test)

**Status:** open. Continuation of the question table of D-64 (part 3 of 4); the context, options and recommendation are in part 1 (`16bvoopwkJLFHZRtPpgldC4xQUrcpJC5uL-gvcsPoTlM`). Index: "R5 Index" (Drive id in G0 Index).

Areas in this part: schedule, schema, sql, stream, sync, test (56 questions).

| Question | Asked | Recommended answer (not decided unless marked DECIDED) | User-owned |
|---|---|---|---|
| Q-API-schedule-01 | [schedule.md] Defaults of `retry`. Decided: no spacing unless `delay` or `policy` is given; `times` = extra tries. Still open: the default number of extra tries when `times` is left out | 3 (CC-06 says every retry is bounded) (Otherwise: Another number changes only S-schedule-01 text; an unbounded default would contradict CC-06) | no |
| Q-API-schedule-02 | [schedule.md] `exponential({ base, factor, max })` in older snippets: is `max` a count or a delay cap? | Drop `max`; the cap is `maxDelay`, the count is `times` (Otherwise: Keeping `max` as a count duplicates `times` (DL-04)) | no |
| Q-API-schedule-03 | [schedule.md; related D-42] G2 RT-03 says `traced('charge', retry(…))` yields one span per attempt. Should `retry` create spans (an optional dependency on `@opentelemetry/api`), or is the spelling `retry(traced('charge.attempt', op))` with the parent span outside? | The latter: zero dependencies; the attempt number reaches the span through `onAttempt` if wanted; RT-03 wording to fix (Otherwise: `retry` gains an optional peer and reads the active span from the context (⚑ D-42)) | no |
| Q-API-schedule-04 | [schedule.md; related D-36] QG-01 sets a 60-export budget for core only. What is the budget for S2 packages? | 12 runtime exports per package; type-only exports do not count (as ⚑ D-36 for core) (Otherwise: —) | no |
| Q-API-schedule-05 | [schedule.md] Where does an exception thrown by `onAttempt` go? | Dropped; the outcome is unchanged (B-ExecutionPlan-coreother02-05) (Otherwise: Reported through `globalThis.reportError` where it exists) | no |
| Q-API-schedule-06 | [schedule.md] Tag of a failed step deps factory | `StepUnavailable { step, cause }`, added to `E` only when a factory is used (Otherwise: The rejection becomes a defect (no tag, simpler types)) | no |
| Q-API-schedule-07 | [schedule.md; related D-01] Is a defect reported to `onAttempt` as `failure` or as its own `defect` event? | `defect`, so dashboards do not mix bugs with provider failures (mirrors D-01 outcome kinds) (Otherwise: One `failure` kind with an unknown error) | no |
| Q-API-schedule-08 | [schedule.md] How `retry` finds the `Retry-After` hint that DL-33 says it honours | The option `retryAfter?: false \\| ((error) => number \\| undefined)`; default: the failure's own `retryAfterMs` field (the name the HTTP client recipe and the AI recipe already use); the wait is the larger of hint and spacing; no cap (Otherwise: A cap (`maxRetryAfter`, named default) so a hostile or broken server cannot park a caller for an hour; or no default reader (the hint is honoured only when `retryAfter` is given)) | no |
| Q-API-schedule-09 | [schedule.md] How does the DL-48 guard report a missing `idempotent` marker? An intersection on the op parameter (`O & Idempotent`) broke inference for ops built inline by a generic factory (tsc 5.9.3 and 7.0.2) | A rest argument that no value can fill, named `markTheOpIdempotent` (the pattern core's `recover` uses for unknown keys); message "Expected 3 arguments" (Otherwise: A branded error type on the options argument; or lint only (weaker than DL-48)) | no |
| Q-API-schedule-10 | [schedule.md] The guard keys on core's `TimeoutError` being in the op's failures. `mapError` can rename a `TimeoutError` and so hide it; a `timeout(…, { orElse })` has no `TimeoutError` at all | Accepted: lint `no-instant-network-retry` and the docs cover the renamed case; with `orElse` nothing timed out is retried as a failure (Otherwise: Track "was timed out" as a second marker type that only `idempotent` clears) | no |
| Q-API-schedule-11 | [schedule.md] DL-73 ships a circuit breaker in this package. Its API is not written: the factory name (a noun per C1), the options (trip rule, open duration as a number or policy function, rejection mode), the store interface, the typed rejection error's name and fields, and the named default constants. Which shape, and do our defaults copy Effect's (Q-CB-02)? | DECIDED. Decided by the user, 1 Dec 2026 (DL-101): `breaker({ failureThreshold, openMs, halfOpenTrials, key, store })(op)`; flat `CircuitOpen { key, retryAfterMs }`; store `get` / `set` shared with `limiter({ limit, windowMs })(op)`; defaults 5 / 30 000 ms / 1 (DL-89). | no |
| Q-API-schema-01 | [schema.md; related D-33] Name of the JSON Schema reader: `toJsonSchema` (behaviour spec, handoff) or `jsonSchema` (R5 D-33 wording)? | `toJsonSchema`, as the behaviour batches and the handoff spell it. Cost: `@valibot/to-json-schema` exports a function with the same name, so a file that uses both imports one under an alias (Otherwise: `jsonSchema`: no clash with the valibot converter's name; B-OpenApi-http03-{01–03} fit as written and the B-schema rows that say `toJsonSchema` are re-spelled) | no |
| Q-API-schema-02 | [schema.md; related D-32] D-32 says messages never contain the rejected input, but `issue.message` is validator text (valibot's default: "Invalid type: Expected string but received 1", measured here). Enforce how? | `decode` adds no input and copies no input fields (S-schema-07); validator text passes through; docs recommend a message setup without input (valibot ``v.setGlobalMessage((issue) => `Expected ${issue.expected}`)``, measured here) and `secret(schema)` for secrets (Otherwise: (b) `ParseError.message` lists paths only, no validator text: B-Brand-coreother01-02, B-SchemaParser-schema03-08 and -06-03 are re-based. (c) Vendor-specific scrubbing: rejected, breaks DL-03) | no |
| Q-API-schema-03 | [schema.md; related D-61] Does `ParseError` capture a stack (core `NamedError` rule) or skip it for cheap creation (batch assumption Q-B-schema03-02)? | Capture, like every `NamedError` (one rule, D-61) (Otherwise: Core's `NamedError` needs an opt-out (`NamedError('ParseError', { stack: false })`), a core change; B-SchemaParser-schema03-03 then holds as written) | no |
| Q-API-schema-04 | [schema.md] Own structural Standard Schema types or a types-only dependency on `@standard-schema/spec` (1.1.0, MIT)? | Own declarations (zero dependencies, C-04); a conformance fixture asserts assignability both ways against the published types (Otherwise: One `peerDependency` (types only); the exported names become the published ones) | no |
| Q-API-schema-05 | [schema.md; related D-07] Export budget of this package (G1/G2 set none)? | ≤ 5 runtime exports, ≤ 1 kB min+gz for `decode` + `ParseError` (Otherwise: Without a budget, D-07 option b and similar additions have no limit to argue against) | no |
| Q-API-schema-06 | [schema.md] `Issue.path` always present (`[]` = root) and the `formatIssues` layout (`a.b.0: message`) as stable contracts? | Yes to both (Q-B-schema03-01 assumption) (Otherwise: Optional path: consumers handle `undefined` and `[]`; a layout change is a breaking change of `ParseError.message`) | no |
| Q-API-schema-07 | [schema.md] Name and default of the side option of `toJsonSchema`? | `io: 'input' \\| 'output'`, default `'input'` (wire side), as the standard's method names (Otherwise: `side` / `mode` spelling; B-Schema-schema06-02 re-based instead of B-Schema-schema02-03) | no |
| Q-API-schema-08 | [schema.md] HTTP route recipes assume `ParseError.slot` (`'params' \\| 'query' \\| 'headers' \\| 'body'`). Add it? | No field; the recipe puts the slot first in each issue path (`['body', 'firstName']`) (Otherwise: A `slot?` field on `ParseError` used only by recipes; or a recipe-owned `RequestParseError`) | no |
| Q-API-schema-09 | [schema.md; related D-33] A thin reader cannot loosen one part of a document. When the converter throws, the whole document degrades to `{ $schema }`. Acceptable? | Yes, with `onDegrade` and a docs table of each converter's per-part permissive option (valibot `errorMode: 'ignore'`) (Otherwise: (b) Default to throwing (contradicts D-33's recommendation); (c) set vendor options by `vendor` name (adds validator knowledge, against D-33 option a)) | no |
| Q-API-schema-10 | [schema.md] Filter custom `x-` annotations through a caller key selector (Q-B-schema02-01 assumed `includeKey`)? | No: the output is what the converter writes; JSON safety is the copy rule (Otherwise: One more option and a walker over every node) | no |
| Q-API-schema-11 | [schema.md] `onDegrade` callback (not in R5)? | Yes: without it a degraded document is silent, which B-OpenApi-http03-01 warns against (Otherwise: Silent degrade, or degrade reported only by comparing with `{ $schema }`) | no |
| Q-API-sql-01 | [adapter-sql-common.md] Where do the seven failure classes live? | In a shared source module bundled into each integration; each integration exports its own copy. Match by `name` across integrations (as `ParseError`) (Otherwise: A tiny `@better-effect/sql-failures` package gives one class identity (`instanceof` across integrations) but contradicts "no `@better-effect/sql`" (C29)) | no |
| Q-API-sql-02 | [adapter-sql-common.md] Drizzle wraps driver errors in `DrizzleQueryError` (query text and parameters in the message): unwrap? | Yes, once: `cause` is the driver error; nothing of the wrapper is copied (no parameters in logs) (Otherwise: Keep the wrapper as `cause`; B-toDbFailure-misc02-02 then holds only for Kysely) | no |
| Q-API-sql-03 | [adapter-sql-common.md] SQLite primary-key violations (1555): `UniqueViolation` or `ConstraintViolation`? | `UniqueViolation`, same tag as Postgres, MySQL and SQL Server for a duplicate key (Otherwise: `ConstraintViolation` as the batch assumed; apps tested on SQLite and run on Postgres see different tags) | no |
| Q-API-sql-04 | [adapter-sql-common.md] Which driver families does the classifier know, and may it read messages? | Postgres, MySQL, SQLite (incl. node:sqlite, libSQL, D1), SQL Server; message patterns only for SQLite's constraint and lock messages and pg-pool's connection messages (Otherwise: Fewer families (SQL Server to `DbError`); or no message patterns (D1 and Durable Object SQLite then classify everything as `DbError`)) | no |
| Q-API-sql-05 | [adapter-sql-common.md] A `code` field on every failure, and a wire form without `cause`? | Yes to both: the deciding code as text helps logs and branching (`recover({ DbError })` plus `code`); `cause` (driver error with `detail`, parameters) never leaves the process (Otherwise: No `code` (branching needs `cause` casts); or `cause` serialised (leaks row values)) | no |
| Q-API-sql-06 | [adapter-sql-common.md] Abort around COMMIT: commit a body that returned after the caller aborted? Report a COMMIT that finished after the abort? | Check the signal before COMMIT (aborted → ROLLBACK, `aborted`); once COMMIT is sent, report its own result even if the caller aborted (Otherwise: Shield COMMIT like `shield` and report `aborted` afterwards (the caller cannot tell that the commit happened)) | no |
| Q-API-sql-07 | [adapter-sql-common.md] Fixed dep key `db`, or a `key` option for a second database? | Fixed `db` in 1.0 (Otherwise: `transaction(body, { key: 'analytics' })`, typed by key; one more option and a heavier signature) | no |
| Q-API-sql-08 | [adapter-sql-common.md] Drizzle: reject at compile time a `db` type that a transaction object does not satisfy (`$client`, `batch`) and synchronous drivers? | Yes (`TransactionAdmission`) (Otherwise: Accept any Drizzle type; the body's `deps.db` then lies about `$client` and `batch`, and synchronous drivers fail at run time) | no |
| Q-API-sql-09 | [adapter-sql-common.md] Kysely: a `Transaction` created outside the integration (`db.transaction().execute(trx => run(op, { db: trx }))`) and a nested `transaction` in it? | Defect with a message naming the integration (Kysely's plain `Transaction` has no savepoint API) (Otherwise: Run the nested body without a savepoint (no partial rollback, silently)) | no |
| Q-API-sql-10 | [adapter-sql-common.md; related D-57] Does `query` classify every rejection (also a `TypeError` thrown by a bug in `run`)? | Yes, like `airlock({ classify: toDbFailure })(f)`: every rejection is a typed `DbFailure` (`DbError` for non-driver errors), matching D-57's catch-all (Otherwise: Only driver-shaped errors are classified; others are rethrown as defects (closer to DL-27 and to the C29 `SqlSyntaxError` row)) | no |
| Q-API-sql-11 | [adapter-sql-common.md] Parameter type of `isTransient`: `unknown`, or a weak `{ name?: unknown }` that makes `retryIf: isTransient` a compile error? | The weak type (`MaybeTagged`); a caught `unknown` is classified first: `isTransient(toDbFailure(e))` (Otherwise: `unknown`: any value accepted; the `retryIf` mistake compiles) | no |
| Q-API-sql-12 | [adapter-sql-common.md] `query`'s builder type when there is no contextual type | Inferred from the enclosing `use` (verified, tsc 5.9.3 and 7.0.2); standalone calls annotate `db` (Otherwise: A curried `query<DB>()(run)` form; one more call shape) | no |
| Q-API-sql-13 | [adapter-sql-common.md] Transaction body as an op only, or also a plain async function `(db, signal) => …`? | Op only: the body declares its failures and deps like any op (Otherwise: Overload for async functions; failures of the function are then all classified) | no |
| Q-API-sql-14 | [adapter-sql-common.md] `retry(transaction(body), { retryOnError })` written inline did not infer (tsc 5.9.3 and 7.0.2; the same happened with core `shield`, so it was `retry`'s signature) | Resolved in the consistency pass (29 Nov): schedule's `retry` / `repeat` / `fallback` and otel's `traced` take the op itself as type parameter (`<O extends AnyOp>`), so the inline form infers; example K2 is written inline again. Close (Otherwise: — (if reverted: bind the transaction to a `const` first)) | no |
| Q-API-sql-15 | [adapter-sql-common.md; related D-57] `ConnectionFailed` at COMMIT has an unknown outcome: separate tag or field? | No: seven tags as D-57; documented (S-sql-05, BP-05) (Otherwise: A `phase: 'commit'` field or a `CommitUnknown` tag; `isTransient` false for it) | no |
| Q-API-sql-16 | [adapter-sql-common.md; related D-57] Export budget for the integrations | 10 runtime exports each since 1 Dec (budget 12, Q-API-schedule-04; D-57's "three functions and seven classes"; `isTransient` dropped, DL-92) (Otherwise: —) | no |
| Q-API-stream-02 | [stream.md] Timed operators are not ops: how do they reach the run's clock (fakeClock) and a monotonic reading? | A `time: { now, sleep }` option taking the body's own functions; default platform clock. Monotonic pacing only when the time source has `monotonic` (the body context has none) (Otherwise: Core puts `clock` (or `monotonic`) on the body context (core change); or timed operators become ops (breaks the plain-iterable rule)) | no |
| Q-API-stream-03 | [stream.md; related D-61] Default `concurrency` of `mapOp`: 1 (sequential) or unbounded like `all` (D-61)? | 1, named `DEFAULT_MAP_CONCURRENCY`: an unbounded default over an infinite source reads without limit (Otherwise: Unbounded: matches `all`; the constant becomes `'unbounded'` and every example needs a bound) | no |
| Q-API-stream-04 | [stream.md] `splitLines`: default limit and what happens over it without `fail` | 1 MiB of text; without `fail` the `LineTooLong` instance is thrown (defect) (Otherwise: `Infinity` default (no limit unless asked; memory risk on untrusted input); or `fail` required whenever a limit applies) | no |
| Q-API-stream-06 | [stream.md; related D-04] Carrier for "cleanup error after another ending" inside a pipeline | The platform's `SuppressedError(cleanup, earlier)`; core's `settle` reports it as a defect (Otherwise: `AggregateError`; or keep the first value and drop the cleanup error (against D-04)) | no |
| Q-API-stream-07 | [stream.md] Recipes that spawn a background pump (`drainFork`, `mergeLeft`, `toQueue`) under scope exit. Q-API-core-04 re-decided 29 Nov evening: abort (DL-28) | Close this question: it follows from the decision. Every recipe states `onExit`: `'join'` when the body returns while the pump must finish (group-by, ex5), `'abort'` when the pump must stop with the body (a pump that never ends needs no `await s.abort()` any more); operators never rely on a silent default (lint `explicit-scope-exit`) (Otherwise: — (decided)) | no |
| Q-API-sync-01 | [sync.md] `acquire({ permits: 0 })` resolves at once with an empty permit (B-PartitionedSemaphore-coreother04-04, -coreconc04-06) although B-TxSemaphore-coreconc05-03 assumed `RangeError`. Two batches disagree; the newer assumption is used | `acquire({ permits: 0 })` resolves at once with an empty permit (B-PartitionedSemaphore-coreother04-04, -coreconc04-06) although B-TxSemaphore-coreconc05-03 assumed `RangeError`. Two batches disagree; the newer assumption is used (Otherwise: `RangeError`: S-sync-21 flips, 2 statements re-base instead of 1) | no |
| Q-API-sync-02 | [sync.md; related D-06] D-06's text writes `close(reason?)`; this spec has `close({ discard? })` and no reason, because readers only ever see `undefined` and a reason would have nowhere to go | D-06's text writes `close(reason?)`; this spec has `close({ discard? })` and no reason, because readers only ever see `undefined` and a reason would have nowhere to go (Otherwise: Add `reason` to `CloseOptions` and a `closeReason` getter; no rule changes) | no |
| Q-API-sync-03 | [sync.md] `taskSlot` / `taskMap` are `Disposable`: `using` aborts their children at block exit (the scope then awaits them). Under `onExit: 'join'` this is the one-line way to stop never-ending children; under the default `'abort'` the scope stops them anyway when its body returns | `taskSlot` / `taskMap` are `Disposable`: `using` aborts their children at block exit (the scope then awaits them). Under `onExit: 'join'` this is the one-line way to stop never-ending children; under the default `'abort'` the scope stops them anyway when its body returns (Otherwise: Not disposable: bodies call `await slot.abort()` before returning; 4 re-base statements are written that way instead) | no |
| Q-API-sync-04 | [sync.md] `for await` over a channel or a subscription takes no signal (it ends at close); abortable consumption is a `receive(signal)` loop | `for await` over a channel or a subscription takes no signal (it ends at close); abortable consumption is a `receive(signal)` loop (Otherwise: An `iterate(signal)` member on `Receiver` and `Subscription` (+2 members)) | no |
| Q-API-test-01 | [test.md; related D-53] G2 §5.1 lists a "deterministic scheduler". Is anything needed beyond `fakeClock.advance`? | No: every wait of a run goes through the run's clock, and `advance` orders wake-ups deterministically (S-test-03, S-test-09). R5 fix 31 already rewrites the G2 row (Otherwise: A `runAll()` that drains every pending sleeper (D-53 option b): +1 member) | no |
| Q-API-test-02 | [test.md] What exactly does a move wait for between steps? | Microtasks drained plus one host macrotask turn per step, on a timer captured at module load (Otherwise: Microtasks only: faster, but woken code that crosses one I/O callback is not finished. Or a configurable `drain` hook) | no |
| Q-API-test-03 | [test.md] Is the `seeded` sequence a public contract? | Yes, fixed within a major version (snapshots stay stable); number seeds read through `String` (Otherwise: Free to change in minors: tests may only compare runs with each other, never with literals) | no |
| Q-API-test-04 | [test.md] Name and shape of the defect of an unscripted member, and which values `fakeDeps` wraps | `Unimplemented` class (runtime export) with `path`; plain-object ports wrapped, deeper stand-ins, `then` and symbols read `undefined` (Otherwise: Type-only name check (−1 export); or throw on read instead of on call (simpler, but breaks `expect` printing and `await`)) | no |
| Q-API-test-05 | [test.md] Unit of `pending` | `monotonic()` readings (offsets from creation) (Otherwise: Wall-clock deadlines (`now()` scale): change after a backward `set`) | no |
| Q-API-test-06 | [test.md] `sleep(0)` on the fake | Resolves without a move (Otherwise: Needs `advance(0)`: zero-delay retries would hang tests) | no |
| Q-API-test-07 | [test.md] Export the assertion error class? | No; `name === 'AssertionError'` (runner-neutral) (Otherwise: Export a class (+1); or use `node:assert`'s (not in browsers)) | no |
| Q-API-test-08 | [test.md] New, propagation pass: since DL-27 `run` reports four kinds. Are `expectDefect` and `expectAborted` wanted next to `expectOk` and `expectFailure`? | No (as Q-B-misc02-13 assumed): `expect(await run(x)).toMatchObject({ kind: 'defect' })` is one line, and `expectOk` already shows a defect with its original stack as `cause` (Otherwise: +2 exports; S-test-17 changes) | no |
| Q-API-test-09 | [test.md] New, pass 4: `unwrap` exists in core (DL-62). Is `expectOk` still needed beside it? | Yes: `expectOk` throws a `TestAssertionError` that names the failure and keeps the argument as `actual`; `unwrap` throws the failure itself. Tests use `expectOk`, edges use `unwrap` (Otherwise: Drop `expectOk` and let tests call `unwrap` (one export less, poorer messages)) | no |

### D-64 API-spec questions (Q-API): recommended answers from the API specs part 4 of 4 (wire)

**Status:** open. Continuation of the question table of D-64 (part 4 of 4); the context, options and recommendation are in part 1 (`1U1KseYsse0UhuE7V-txkCDNgGTimXWUi3Pl-XPYODfg`). Index: "R5 Index" (Drive id in G0 Index).

Areas in this part: wire (13 questions).

| Question | Asked | Recommended answer (not decided unless marked DECIDED) | User-owned |
|---|---|---|---|
| Q-API-wire-01 | [wire.md] Factory inputs are declared (annotation, typed function, or `satisfies Factories<AppDeps>`); the check is in the return type | Factory inputs are declared (annotation, typed function, or `satisfies Factories<AppDeps>`); the check is in the return type (Otherwise: A curried `wire<AppDeps>()(factories)` (one more call shape, full contextual typing); or `any` inputs (no check, rejected)) | no |
| Q-API-wire-02 | [wire.md] `keyed.get(key)` is an op (typed `KeyedAtCapacity`, signal from the run) | `keyed.get(key)` is an op (typed `KeyedAtCapacity`, signal from the run) (Otherwise: A promise `get(key, signal)` that rejects with the failure (a defect, not typed); 2 ledger snippets keep their spelling) | no |
| Q-API-wire-03 | [wire.md] No helper for values without `Symbol.asyncDispose`; recipe `Object.assign(value, { [Symbol.asyncDispose]: … })` or a factory returning a wrapper | No helper for values without `Symbol.asyncDispose`; recipe `Object.assign(value, { [Symbol.asyncDispose]: … })` or a factory returning a wrapper (Otherwise: A `withCleanup(value, dispose)` export (+1 runtime export)) | no |
| Q-API-wire-04 | [wire.md; related D-15] `keyed` capacity default is a named finite value (1 000 proposed), in the spirit of D-15 (no silent unbounded default) | `keyed` capacity default is a named finite value (1 000 proposed), in the spirit of D-15 (no silent unbounded default) (Otherwise: Default `Infinity`: `KeyedAtCapacity` only when asked for) | no |
| Q-API-wire-05 | [wire.md] Background at capacity: `spawn` starts nothing, `done` resolves `aborted` (`QuotaExceededError`), `onError` notified | Background at capacity: `spawn` starts nothing, `done` resolves `aborted` (`QuotaExceededError`), `onError` notified (Otherwise: `spawn` waits for room (needs a signal), or throws `RangeError` (a defect in the handler)) | no |
| Q-API-wire-06 | [wire.md] Calls on a disposed handle reject with an `AbortError` `DOMException`; R5 (Q-B-coreconc03-07) says they "settle aborted". Recommended (consistency pass, 29 Nov, not decided): keep the `AbortError` and read R5's wording as "rejects with `AbortError`; `aborted` during shutdown". Core S-core-12 now states the rule both specs use: `settle` reports `aborted` only when the run's own signal is aborted (shutdown aborts the root signal first, so calls then settle `aborted`); a call on a disposed handle from a run that is not aborted is a `defect` (a use-after-dispose bug, DL-27) | Calls on a disposed handle reject with an `AbortError` `DOMException`; R5 (Q-B-coreconc03-07) says they "settle aborted". Recommended (consistency pass, 29 Nov, not decided): keep the `AbortError` and read R5's wording as "rejects with `AbortError`; `aborted` during shutdown". Core S-core-12 now states the rule both specs use: `settle` reports `aborted` only when the run's own signal is aborted (shutdown aborts the root signal first, so calls then settle `aborted`); a call on a disposed handle from a run that is not aborted is a `defect` (a use-after-dispose bug, DL-27) (Otherwise: A named thrown error (`HandleDisposed`, still a defect) for clearer reports; or core classifies every `AbortError` as `aborted` (hides use-after-dispose bugs and breaks S-core-12)) | no |
| Q-API-wire-07 | [wire.md] `keyed.clear()` kept (beta): B-ScopedCache statements assume it and disposing the handle is terminal | `keyed.clear()` kept (beta): B-ScopedCache statements assume it and disposing the handle is terminal (Otherwise: Drop it: `for (const k of h.keys()) h.invalidate(k)`) | no |
| Q-API-wire-08 | [wire.md] No per-key `idleTtl` function | No per-key `idleTtl` function (Otherwise: Allow `idleTtl: number \\| ((key) => number)`; 2 statements become tests) | no |
| Q-API-wire-09 | [wire.md] `clock` option on `lazy`/`keyed` so that `fakeClock` drives idle and TTL timers (B-RcMap-coreconc03-15). R5 Q-P03-05 settles the `fakeClock` surface, not this option | `clock` option on `lazy`/`keyed` so that `fakeClock` drives idle and TTL timers (B-RcMap-coreconc03-15). R5 Q-P03-05 settles the `fakeClock` surface, not this option (Otherwise: Timers follow the ambient clock of the run that created the handle) | no |
| Q-API-wire-10 | [wire.md] The call form of the wiring. DL-32 and DL-61 fix the behaviour, not the shape | `wire(map)` returns a `Wiring`: an op (`run(app)` / `use(app)`, `E` = union of declared build failures) that is also `AsyncDisposable`, plus `isBuilt`. No second runner, no new verb; a factory declares failures with `FactoryContext<E>` and raises them with `fail` / `use`, like an op body (Otherwise: (b) A handle with `app.run(op, { signal })`: one call per request, but a second runner beside `run` (against DL-27 "one runner"). (c) `await wire(map)` stays a promise of proxied deps built per key on first property read: keeps old call sites, needs a Proxy and makes every dep access async or throwi) | no |
| Q-API-wire-11 | [wire.md] Do `lazy` and `keyed` factories get typed failures too? | **Yes.** `keyed<K, V, E>` with `get(key): Op<Lease<V>, KeyedAtCapacity \\| E, {}>`; `lazy<T, E>` returns a handle that is an op (Otherwise: —) | no |
| Q-API-wire-12 | [wire.md] The shape of a `lazy` handle now that its build can end in a typed failure. A typed failure travels in a `Result`, never as a rejection (DL-27), so the earlier promise-returning getter (`await handle(signal)`) cannot carry it | The handle is an op, like a wiring: `await use(handle)` in an op, `unwrap(await run(handle, {}, { signal }))` at an edge; `lease` and `refresh` are ops too; the build function takes `FactoryContext<E>` instead of a bare signal (Otherwise: (b) Keep the promise getter for builds that declare no failure and add op members for the typed case: two ways for one task. (c) Keep the getter and reject with the typed failure: breaks "typed failures never reject") | no |
| Q-API-wire-13 | [wire.md] `retryFailedBuild` is an option of `wire` (DL-61). `lazy` and `keyed` never keep a failed build (S-wire-10, S-wire-19). Do they get the option too, for code migrated from the upstream cached-failure types? | DECIDED. Decided by the user, 1 Dec 2026 (DL-93, Q-P3-43): yes, `retryFailedBuild` on `wire`, `lazy` and `keyed` (default true; migration writes false, `@deprecated`). | no |

### D-64 rows

Appendix of "R5 D-64 API-spec questions (Q-API): recommended answers from the API specs" (its Drive id is in R5 Index): the long lists that would push the decision doc past the size rule (DL-64). Nothing here is needed to make the decision.

**Covers (full list):** Q-API-adapter-fastify-01, Q-API-adapter-http-01, Q-API-adapter-http-02, Q-API-adapter-http-03, Q-API-adapter-http-04, Q-API-adapter-http-05, Q-API-adapter-http-06, Q-API-adapter-lambda-01, Q-API-adapter-lambda-02, Q-API-adapter-lambda-03, Q-API-adapter-lambda-04, Q-API-adapter-lambda-05, Q-API-adapter-node-01, Q-API-adapter-node-02, Q-API-adapter-node-03, Q-API-adapter-node-04, Q-API-adapter-node-05, Q-API-adapter-node-06, Q-API-adapter-node-07, Q-API-adapter-node-08, Q-API-adapter-orpc-01, Q-API-adapter-orpc-02, Q-API-adapter-orpc-03, Q-API-adapter-orpc-04, Q-API-adapter-orpc-05, Q-API-adapter-orpc-06, Q-API-adapter-workers-01, Q-API-adapter-workers-02, Q-API-adapter-workers-03, Q-API-adapter-workers-04, Q-API-adapter-workers-05, Q-API-adapter-workers-06, Q-API-adapter-workers-07, Q-API-ai-01, Q-API-ai-02, Q-API-ai-03, Q-API-ai-04, Q-API-ai-05, Q-API-ai-06, Q-API-ai-07, Q-API-ai-08, Q-API-ai-09, Q-API-ai-11, Q-API-ai-12, Q-API-ai-13, Q-API-ai-14, Q-API-ai-15, Q-API-ai-16, Q-API-ai-17, Q-API-ai-18, Q-API-ai-19, Q-API-cache-01, Q-API-cache-02, Q-API-cache-03, Q-API-cache-04, Q-API-cache-05, Q-API-cache-06, Q-API-cache-07, Q-API-cache-08, Q-API-cache-09, Q-API-cache-10, Q-API-codemod-01, Q-API-codemod-02, Q-API-codemod-03, Q-API-codemod-04, Q-API-codemod-05, Q-API-codemod-06, Q-API-codemod-07, Q-API-codemod-08, Q-API-codemod-09, Q-API-codemod-10, Q-API-codemod-11, Q-API-codemod-12, Q-API-codemod-13, Q-API-config-01, Q-API-config-02, Q-API-config-03, Q-API-config-04, Q-API-config-05, Q-API-core-01, Q-API-core-02, Q-API-core-03, Q-API-core-05, Q-API-core-06, Q-API-core-07, Q-API-core-08, Q-API-core-09, Q-API-core-10, Q-API-core-11, Q-API-core-12, Q-API-core-13, Q-API-core-14, Q-API-core-15, Q-API-core-16, Q-API-core-17, Q-API-core-18, Q-API-core-19, Q-API-core-20, Q-API-drizzle-01, Q-API-drizzle-02, Q-API-drizzle-03, Q-API-kysely-01, Q-API-kysely-02, Q-API-lint-01, Q-API-lint-02, Q-API-lint-03, Q-API-lint-04, Q-API-lint-05, Q-API-lint-06, Q-API-lint-07, Q-API-lint-08, Q-API-lint-09, Q-API-lint-10, Q-API-otel-01, Q-API-otel-02, Q-API-otel-03, Q-API-otel-04, Q-API-otel-05, Q-API-otel-06, Q-API-schedule-01, Q-API-schedule-02, Q-API-schedule-03, Q-API-schedule-04, Q-API-schedule-05, Q-API-schedule-06, Q-API-schedule-07, Q-API-schedule-08, Q-API-schedule-09, Q-API-schedule-10, Q-API-schedule-11, Q-API-schema-01, Q-API-schema-02, Q-API-schema-03, Q-API-schema-04, Q-API-schema-05, Q-API-schema-06, Q-API-schema-07, Q-API-schema-08, Q-API-schema-09, Q-API-schema-10, Q-API-schema-11, Q-API-sql-01, Q-API-sql-02, Q-API-sql-03, Q-API-sql-04, Q-API-sql-05, Q-API-sql-06, Q-API-sql-07, Q-API-sql-08, Q-API-sql-09, Q-API-sql-10, Q-API-sql-11, Q-API-sql-12, Q-API-sql-13, Q-API-sql-14, Q-API-sql-15, Q-API-sql-16, Q-API-stream-02, Q-API-stream-03, Q-API-stream-04, Q-API-stream-06, Q-API-stream-07, Q-API-sync-01, Q-API-sync-02, Q-API-sync-03, Q-API-sync-04, Q-API-test-01, Q-API-test-02, Q-API-test-03, Q-API-test-04, Q-API-test-05, Q-API-test-06, Q-API-test-07, Q-API-test-08, Q-API-test-09, Q-API-wire-01, Q-API-wire-02, Q-API-wire-03, Q-API-wire-04, Q-API-wire-05, Q-API-wire-06, Q-API-wire-07, Q-API-wire-08, Q-API-wire-09, Q-API-wire-10, Q-API-wire-11, Q-API-wire-12, Q-API-wire-13. Open ledger rows: 0. Open behaviour statements: 0. Source rows that mention these questions: 0.

## Also open (minor)

**Status:** open (minor items, not decided)

No question was left outside a decision, so this table is empty by design. Minor questions sit in the "Question" table of the decision they belong to, each with its own recommended answer.

## Order of discussion

Index: "R5 Index" (Drive id in G0 Index).

Ranked by unblocking value: how many open rows, behaviour statements and other decisions wait on the answer.

| # | Decision | Why first | Recommended (not decided) |
|---|---|---|---|
| 1 | D-01 `settle`: call shape and outcome shape | 149 source rows use `settle`; every outcome assertion in the behaviour spec and D-02, D-38, D-53, D-61 follow its shape | a: Combinator. `settle(op)` returns `Op<Outcome<A, E>, never, R>`; in a body `const out = await use(settle(sub))`, at the edge … |
| 2 | D-02 Observing a sub-op's typed failure without short-circuiting | Completes the "observe without short-circuit" pair with D-01; closes the Effect module's open rows | a: Combinator `asResult(op)` returning `Op<Result<A, E>, never, R>`; body: `const r = await use(asResult(sub))` |
| 3 | D-13 Runtime floor (C-02) | A verified contradiction between C-02 and C-09/CC-05; fixes snippets, CI matrix and D-21, D-25, D-39 | a: Raise the floor to Node ≥ 24 (and the matching Bun, Deno and Workers versions that parse `using`). Temporal and ES2026 `Uint8Array` … |
| 4 | D-14 Packages vs recipes: one rule for every product area | One answer closes 18 questions and names the package list for the API specs (AI, node, SQL helpers) | b: A written admission rule. An integration ships only if (1) the area is named in DL-05, (2) the glue is more than a few dozen lines or … |
| 5 | D-07 `@better-effect/schema`: is there an encode direction? | Largest open group: 52 ledger rows and the whole encode side of the schema behaviour batches | a: No encode API. Encoding is a plain function the app writes and tests (`toWire(user)`); the pair `{ schema, encode }` is a documented … |
| 6 | D-06 Typed failures in streams and channels | 33 open rows across streams and channels; decides every `@better-effect/stream` signature and D-45, D-56 | c: Streams carry no `E`. The op that consumes a stream declares the failure and calls `fail`; a producer that must report an expected … |
| 7 | D-12 Retry attempt numbering, and whether the body can see the attempt | 79 source rows of retry formulas and the span attribute; D-52 depends on it | a: 1-based: `info.attempt` is the number of attempts made so far, so it is 1 at the first retry decision; the span attribute uses the same … |
| 8 | D-03 What a bare `timeout` fails with, and when it returns | Defines the core `Timeout` failure that retries and CC-06 rely on | a: Typed failure. `timeout(op, ms)` adds `Timeout` (a `Tagged('Timeout')<{ ms: number }>` exported from `@better-effect/core`) to `E` |
| 9 | D-04 `race`, first success, and what `all` reports when several children end badly | Fixes the names and outcome rules of the concurrency combinators; read together with D-61 (default concurrency of `all`) | a: Mirror `Promise`: `race` = first to settle (success or failure); `any` = first success, failing only when all failed; losers are … |
| 10 | D-10 `decode` call shape (applied in R-B, to confirm) | A one-word confirmation that unlocks D-32 (`ParseError`, 360 corpus lines) and D-07 | a: Curried: `decode(schema)` returns `(input: unknown) => Op<Out, ParseError, {}>` |
| 11 | D-17 Product name and npm scope | Removes the two-scope inconsistency between the design docs and the corpus | b: Keep `@better-effect/*` as the single written placeholder in every doc until the name is chosen, and choose the name before the first … |
| 12 | D-18 Licence (C-08) | Needed before any publish; short | a: MIT |
| 13 | D-15 PubSub: `topic` vs `channel`, replay, and unbounded buffers | Settles `@better-effect/sync` constructors and 4 rows reopened by R-B | a: Separate `topic` for broadcast (every subscriber sees every message from its own cursor), `channel` for a work queue (each message goes … |
| 14 | D-16 Lease field name | One word; 15 snippet edits; D-39 and D-40 reuse the field | a: `lease.value` |
| 15 | D-22 Resilience scope of `@better-effect/schedule`: cron, circuit breaker, rate limiter | 45 open rows (circuit breaker, rate limiter, cron) close with one scope call | a: Ship none of the three. Cron comes from the platform scheduler plus a cron library; breaker and rate limiter are recipes over the … |

Then, in this order (by rows and statements waiting): D-62, D-32, D-46, D-33, D-40, D-48, D-23, D-24, D-35, D-45, D-42, D-54, D-51, D-58, D-38, D-47, D-53, D-56, D-49, D-60, D-20, D-59, D-57, D-61, D-52, D-25, D-34, D-11, D-28, D-50, D-27, D-09, D-41, D-44, D-55, D-08, D-26, D-05, D-43, D-39, D-36, D-21, D-19, D-37, D-29, D-30, D-31, D-63, D-64.

Dependency diagram (an arrow means "decide the first before the second"; user-owned decisions are the rounded nodes):

```mermaid
flowchart LR
  D01(["D-01 settle shape"])
  D02(["D-02 asResult"])
  D03(["D-03 bare timeout"])
  D04(["D-04 race, any, all"])
  D05(["D-05 detached work"])
  D06(["D-06 stream failures"])
  D07(["D-07 encode direction"])
  D08(["D-08 typed wire failures"])
  D09(["D-09 ambient random"])
  D10(["D-10 decode shape"])
  D11(["D-11 time source"])
  D12(["D-12 attempt numbering"])
  D13(["D-13 runtime floor"])
  D14(["D-14 packages vs recipes"])
  D15(["D-15 topic vs channel"])
  D16(["D-16 lease.value"])
  D17(["D-17 name and scope"])
  D18(["D-18 licence"])
  D19(["D-19 site platform"])
  D20(["D-20 site channels"])
  D21(["D-21 duration inputs"])
  D23(["D-23 memo handle and store"])
  D24(["D-24 failures on the wire"])
  D25(["D-25 runMain and flush"])
  D26(["D-26 export style"])
  D27(["D-27 UI state"])
  D28(["D-28 AI extras"])
  D32["D-32 ParseError"]
  D34["D-34 model variants"]
  D35["D-35 error metadata"]
  D36["D-36 core call shape"]
  D37["D-37 lint rules"]
  D38["D-38 scope and spawn"]
  D39["D-39 resource shape"]
  D40["D-40 wire mechanics"]
  D42["D-42 traced"]
  D43["D-43 metrics"]
  D44["D-44 OTel on edge"]
  D45["D-45 stream operators"]
  D47["D-47 observable value"]
  D48["D-48 semaphore, channel"]
  D49["D-49 memo, batch contract"]
  D50["D-50 secrets"]
  D51["D-51 config sources"]
  D52["D-52 schedule details"]
  D53["D-53 test helpers"]
  D54["D-54 HTTP integrations"]
  D55["D-55 HTTP client"]
  D56["D-56 RPC integration"]
  D57["D-57 SQL integrations"]
  D58["D-58 AI integration surface"]
  D59["D-59 release gates"]
  D60["D-60 docs pipeline"]
  D61["D-61 core runtime rules"]
  D01 --> D02
  D08 --> D05
  D10 --> D07
  D03 --> D11
  D17 --> D19
  D18 --> D19
  D17 --> D20
  D19 --> D20
  D13 --> D21
  D24 --> D23
  D07 --> D24
  D13 --> D25
  D14 --> D25
  D17 --> D26
  D14 --> D27
  D14 --> D28
  D10 --> D32
  D57 --> D34
  D09 --> D36
  D11 --> D36
  D21 --> D37
  D01 --> D38
  D13 --> D39
  D16 --> D39
  D08 --> D40
  D16 --> D40
  D35 --> D42
  D38 --> D42
  D42 --> D43
  D25 --> D44
  D42 --> D44
  D06 --> D45
  D26 --> D45
  D15 --> D47
  D15 --> D48
  D23 --> D49
  D32 --> D50
  D32 --> D51
  D50 --> D51
  D12 --> D52
  D01 --> D53
  D09 --> D53
  D11 --> D53
  D32 --> D54
  D14 --> D55
  D06 --> D56
  D24 --> D56
  D14 --> D57
  D14 --> D58
  D24 --> D58
  D42 --> D58
  D17 --> D59
  D19 --> D60
  D26 --> D60
  D59 --> D60
  D01 --> D61
  D04 --> D61
```

Decisions with no dependency in either direction: D-22, D-29, D-30, D-31, D-33, D-41, D-46, D-62, D-63, D-64.

## Design-doc fixes list

Section: G1/G2/G3/D1/R3 fixes list. Index: "R5 Index" (Drive id in G0 Index).

Text changes the design docs need, found by the conversion and the reconciliation. None has been applied. Where a fix depends on a decision, the proposed text assumes the recommended option and changes with it. R3 is not in `ref/`; its entries come from H1 §5 and R4.

| # | Doc | Section | Current text (paraphrase) | Proposed change | Source |
|---|---|---|---|---|---|
| 1 | R3 | §3 mapping table and examples | Writes `settle(use(…))`, which wraps the result of `use` and cannot type-check | Write `await use(settle(op))` in bodies and `await runOrThrow(settle(op), deps)` at the edge (if D-01 option a is confirmed) | H1 §5; R4 §4 item 1; Q-C08-12; D-01 |
| 2 | R3 | B-03 | Says "ambient clock (and logger)" | Remove "(and logger)": the logger is a declared dep or OpenTelemetry Logs | QUEUE design-doc fixes; Q-C09-06; D-41 |
| 3 | G0 | "What better-effect is", stages table, "From documents to code" | Package names written `@better-effect/*` | Use the placeholder scope `@better-effect/*` everywhere and state that it is a placeholder until the name is chosen | R4 §4 item 6; Q-RB-04; D-17 |
| 4 | G0 | Open questions for voice | Six agenda items; none mention the conversion's user-owned questions | Replace the list with a pointer to R5 section 1 (D-01 to D-31) and keep items 1 to 6 mapped to D-18, D-17, D-30, D-31, D-31, D-22 | R5 |
| 5 | G0 | Feature stages, S1 row | Lists Op, op, use, fail, Tagged, run, fromPromise, recover, all, timeout, scope, settle | Align with G2 §5.1 after the fixes below (adds `race`, `any`, `allSettled`, `asResult`, `shield`, `resource`, `provide`, `Timeout`) | D-01 to D-04; N-C08-02 |
| 6 | G1 | 1.1 parity, row "Queue, PubSub, Deferred, Semaphore, Ref" | PubSub maps to `channel`; no `gate`, no `topic` | Split the row: Queue → `channel`; PubSub → `topic` (N-C10-02); Latch → `gate` (N-C09-03); add `taskMap`/`taskSlot` (N-C09-02) and the partitioned semaphore (N-C10-01) | H1 §4, §6.1; Q-U-ROW-01; D-15 |
| 7 | G1 | 1.1 parity, missing rows | No rows for Redacted, SubscriptionRef, Pool | Add: Redacted → `redacted`/`reveal`/`secret(schema)` in `@better-effect/config` (D-50); SubscriptionRef → no primitive, documented composition (D-47); Pool → no pool, client pools (D-46) | H1 §5; R4 §9; Q-C10-02; Q-C12-01; Q-C11-01 |
| 8 | G1 | 1.1 parity, row "Schema" | "`decode(schema)` returns `Op<A, ParseError>`" | "`decode(schema)(input)` returns `Op<Out, ParseError, {}>`"; add that there is no encode direction (D-07) and define `ParseError` fields (D-32) | Q-P03-03; Q-RB-01; Q-C08-11 |
| 9 | G1 | 1.1 parity, row "Cache" and "Request batching" | `memo(op, { key, ttl(result), shareInFlight, capacity })`; `batch(loader)` | Add the memo handle (N-C08-01: `invalidate`, `clear`, `refresh`, `peek`, `set`), ScopedCache → `keyed` (N-C09-04), and `batch(loader, { maxBatch, windowMs })` | CONVENTIONS; R4 §3; D-23; D-49 |
| 10 | G1 | 1.1 parity, row "Context, Layer, provide, ManagedRuntime" | `wire`, `lazy()` only | Add `keyed` (N-C09-04, N-C10-03) and the `lazy()` handle with refresh, invalidate and lease (N-C09-05, N-C10-04); state `lease.value` | H1 §7; Q-U-RB-01; D-16 |
| 11 | G1 | 1.1 parity, row "`all`, `race`, `timeout(OrElse)`" | One `race`; `timeout` only with `orElse` | Add `allSettled` (accepted from pages), `any`, the bare `timeout` failing with `Timeout`, and `shield` (N-C08-02) | Q-C08-01; Q-C08-03; D-03; D-04 |
| 12 | G1 | 1.1 parity, row "`Cause`" | `settle(op)` returns ok, failure, defect or aborted | Add the call shape and the `Outcome` union; add `asResult` for ok-or-failure | Q-C08-12; Q-C08-02; D-01; D-02 |
| 13 | G1 | 1.1 parity, row "Schedule, retry, repeat" | `retry(op, { times, delay or policy, retryIf(value), retryOnError(tag) })` | Add: policy is a plain function of `info`; `info.attempt` counts from 1; `times` counts retries; `fallback` (N-C09-01); `repeat(op, { until })` | Q-C08-13; Q-P03-07; D-12; D-52 |
| 14 | G1 | 1.1 parity, row "Stream, Sink" | "a small operator set" | Name the set (N-C08-05, N-C12-01, N-C18-01, `chunk`, `idleTimeout`) and state that streams carry no `E` | Q-C08-10; Q-RB-02; D-06; D-45 |
| 15 | G1 | 1.1 parity, row "HTTP, RPC, SQL, CLI, Cluster, Workflow, AI" | All seven are "thin integrations" | Split: HTTP, RPC, SQL, AI → integrations; CLI, cluster, workflow (and chat, eventlog, GraphQL) → out of scope with a recipe page and picks | H1 §4; Q-C14-01; Q-C31-01; D-14 |
| 16 | G1 | 1.1 parity, row "Clock" | Ambient `now()` / `sleep()` | Add ambient `random()` (D-09) and that timeouts use the context clock (D-11) | Q-C10-05; Q-P03-04 |
| 17 | G1 | 1.1 parity, row "Testing" | `fakeClock`, deterministic scheduler | Add `fakeClock` controls (`advance`, `set`, `pending`), seeded random, `expectOk`/`expectFailure` | Q-P03-05; D-53 |
| 18 | G1 | 1.2 QG-01 measure | "Core public API ≤ 60 exports" | State that type-only exports do not count, and list the current count after the additions above | Q-U-P02-13; D-36 |
| 19 | G1 | 2 Constraints, C-02 | "Runs unchanged on Node ≥ 22, Bun, Deno, browsers and edge runtimes" | "Node ≥ 24 (native `using`), and Bun, Deno, browsers and edge runtimes that parse `using`"; add "React Native is not a supported runtime" | H1 §6.5; Q-U-P02-39; Q-C37-02; D-13 (verified on Node 22.23.5: `using` is a syntax error) |
| 20 | G1 | 2 Constraints, C-03 | Primitive list: Promise, AbortSignal, `Symbol.asyncDispose`, async iterables, Web Streams | Add a sentence: "Temporal and ES2026 `Uint8Array` base64/hex are never a runtime dependency; docs show the portable spelling beside them" | H1 §5; Q-C08-07; CONVENTIONS |
| 21 | G1 | 2 Constraints, C-08 | Licence OPEN | Record the decision from D-18 | H1 §6.7 |
| 22 | G2 | §3.2 Technical context, "Op → Promise" | `run(op, deps, { signal, clock })` | Add the `random` override; state the direct call shape `op(deps, ctx?)`; state that `run` may omit deps when none are required | Q-U-P02-11; Q-U-P02-12; D-36; D-09 |
| 23 | G2 | §5.1 `@better-effect/core` row | Lists `scope`, `spawn` as two exports; no `allSettled`, `any`, `asResult`, `shield`, `Timeout`, `ValueOf`/`ErrorOf`; §5.2 names `map`, `tap`, `orElse` that §5.1 omits | One list in both places: add the missing names; `spawn` is a method of the scope handle (`s.spawn(op, { key?, signal? })`), not a separate export | CONVENTIONS; N-C08-02; N-C08-03; D-38 |
| 24 | G2 | §5.1 `@better-effect/wire` row | `wire`, `lazy()` | Add `keyed` and the lazy handle; add the `background` scope if D-05 is confirmed | N-C09-04; N-C09-05; D-05; D-40 |
| 25 | G2 | §5.1 `@better-effect/schedule` row; RT-03 | `exponential({ base: 100, max: 5 })`; "attempt number … recorded" | Use the corpus spelling `exponential({ base, factor, max })`; say the attempt attribute counts from 1; add `fallback` | R4 §3; Q-C08-13; N-C09-01; D-12 |
| 26 | G2 | §5.1 `@better-effect/cache` row | `memo(…)`; `batch(loader)` | Add the memo handle N-C08-01 (plus `size`, `has` if D-23), the `Kv` port type, and `batch` options | N-C08-01; Q-C11-02; D-23; D-49 |
| 27 | G2 | §5.1 `@better-effect/sync` row | `semaphore`, `channel`, `deferred` | Add `gate` (N-C09-03), `topic` (N-C10-02), `taskMap`/`taskSlot` (N-C09-02), partitioned semaphore (N-C10-01); state permit disposal form | H1 §4; Q-RB-05; D-15; D-48 |
| 28 | G2 | §5.1 `@better-effect/stream` row | "Operators over AsyncIterable / ReadableStream" | List the operator set and the `chunk` rename | N-C08-05; N-C12-01; N-C18-01; Q-RB-02; D-45 |
| 29 | G2 | §5.1 `@better-effect/config` row | "Typed config from env or files" | Name `config(schema, source)`, `envSource`, `dirSource` (N-C08-04), `jsonSource`, `redacted`/`reveal` | CONVENTIONS; D-50; D-51 |
| 30 | G2 | §5.1 `@better-effect/otel` row; G3 CC-07 | "automatic span names for named ops"; "Named ops get spans automatically" | Replace with "spans via `traced('name', op, options?)`"; the conversion never used automatic spans | H1 §5; QUEUE design-doc fixes; Q-C12-02; D-42 |
| 31 | G2 | §5.1 `@better-effect/test` row | `fakeClock`, deterministic scheduler, `fakeDeps`, `expectFailure(tag)` | Add: `fakeDeps` throws on an unscripted member; `expectOk`; seeded random | CONVENTIONS; D-53 |
| 32 | G2 | §5.1 `@better-effect/adapter-*` row | Hono, Fastify, AWS Lambda, Cloudflare Workers, Drizzle, Kysely, oRPC, React | Add `@better-effect/adapter-ai` (named in D1 DL-05 and G1 but missing here) and `@better-effect/adapter-node` (`runMain`); name each integration's main export (`opRoute`, `opHandler`, `transaction`, `useOp`, `runMain`) | Q-C07-01; Q-C21-01; Q-C33-01; D-14; D-25; D-54 |
| 33 | G2 | §5.1 `@better-effect/lint` row | Three rules | Add `unique-tag`; note `no-floating-op` covers an un-awaited `use` | Q-U-P02-04; D-37 |
| 34 | G2 | §7 Deployment; G6 QS-09 | "Lambda (`nodejs24.x`)", "Node 24 type stripping" while C-02 says Node ≥ 22 | Make the three places agree on the floor from D-13 | D-13 |
| 35 | G2 | §7 Deployment, "Browser / React" | `@better-effect/adapter-react`: `useOp(op, deps)` | Add that query libraries are bridged with one line and need no integration | Q-C26-01; D-27 |
| 36 | G3 | CC-01 Errors | Concurrent failures surface as `AggregateError`; nothing on precedence; nothing on data unions | Add: a defect wins over a typed failure in `all`; data unions use `kind`, `_tag` is reserved for failures; `Tagged` serialises as `{ _tag, ...fields }` | Q-P01-06; Q-P01-01; Q-C11-09; D-04; D-24; D-29 |
| 37 | G3 | CC-02 Cancellation | "timeouts use `AbortSignal.timeout`" | "timeouts use the context clock; `AbortSignal.timeout` only when no clock override is present" | Q-P03-04; D-11 |
| 38 | G3 | CC-04 Time | Ambient `now()` and `sleep()` | Add ambient `random()` and the monotonic reading on the clock override; say explicitly that there is no ambient logger | Q-C10-05; Q-C08-05; Q-C09-06; D-09; D-11; D-41 |
| 39 | G3 | CC-06 Retries | "every retry is bounded" | Add: `repeat` may be unbounded when a signal ends it | Q-U-P02-41; D-52 |
| 40 | G3 | CC-08 Naming | Banned list | Add the rule "one exported name means one thing across all `@better-effect/*` packages" (the `batch` clash) | Q-RB-02; D-45 |
| 41 | G3 | CC-13 Ejectability | `async (deps, signal): Promise<Result<A, E>>` | Align with the call shape from D-36 | Q-U-P02-12 |
| 42 | G4 | Glossary | No entries for topic, gate, lease, keyed, shield, Outcome, Timeout, policy function, redacted | Add them; fix "Op" to the call shape from D-36; add "Cluster" and "Workflow" as out of scope in the "Effect equivalent" notes | H1 §7; CONVENTIONS |
| 43 | D1 | DL-05 | "HTTP, SQL, RPC, cluster, workflow, AI are integrations" | "HTTP, SQL, RPC and AI are integrations; cluster and workflow are out of scope with recipes", plus the admission rule from D-14 | H1 §4; C15; C31; D-14 |
| 44 | D1 | DL-06 | Labs packages named `@better-effect/labs-*` | `@better-effect/labs-*` (placeholder scope) | Q-RB-04; D-17 |
| 45 | D1 | New rows | Stops at DL-09 | Add one DL row per confirmed decision of R5 (DL-10 onward), citing the D-id and Q-ids, and one row that records the accepted proposals N-C08-01 to N-C12-01 and N-C18-01 as decided | G0 rule "decisions go to D1" |
| 46 | R1 | RISK-05 | "core team owns ≤ 6 integrations" | G2 already lists eight and D-14 adds two: raise the cap or mark which integrations are `labs` | D-14 |
| 47 | R1 | TD-02 | "Parity table not yet checked against the full API manifest" | Close: the conversion covered 18,367 export ids with 0 missing (R4 §1); replace with "parity rows to add" from this list | R4 §1 |
| 48 | R1 | New risks | — | Add: Standard Schema has no encode direction and no introspection (affects D-07, D-34, D-51); the two-`batch` name clash class of problem under flat exports | Q-C08-11; C18 convention |

## R5 Index 2 (D-65..D-161): decisions from the issue plan, 2026-12-02

These are the 97 open decisions found when every statement of the Drive docs was checked against the code and the issue plan (task T-1600). Each decision is its own doc: question, options, recommended answer, safe default, what it blocks, an empty "Your answer" section, and the Drive sources with offsets. If you do not answer, the safe default gets built.

How to answer: open the doc, say or type the answer under "Your answer". The answer becomes the next DL row in the D1 Decision log, and the blocked issues are updated. Some decisions restate an existing R5 question (the source ids say which): answer either one, both get updated.

Start with the decisions that block the most work: the Blocks section of each doc lists the issues waiting on it. The wire eager or lazy question is already decided as lazy (DL-32, DL-61); only confirm it.

### Core and packages (core, schedule, cache, wire, test, schema, new packages) (42)

- D-65 streams carry no error type, failures are Result elements (D-06). Recommended: a (streams carry no E). https://docs.google.com/document/d/1JKf-lmCBNynMte3B2KvMLwdQwyuocGbouaUdWGX-Exg/edit
- D-66 how cleanup is registered, op LIFO list vs await using vs factory disposable (Q-P3-29, D-40). Recommended: a. https://docs.google.com/document/d/1E_TQAS0HlbVZh_JHRqU_zaMbe5BeyP1nTTahiOQcI08/edit
- D-67 keep lease.adopt or drop leases and lift pools via resource (Q-08, Q-10, DL-110). Recommended: a (scope single shape already in scope.ts:202). https://docs.google.com/document/d/1E73Zgxx9SXEwqNkszZ_TNby9aXRkDcJ3N3-fFZCjyc4/edit
- D-68 no resource pool shipped, pool.acquire without lease (D-46, Q-P3-51..53). Recommended: a. https://docs.google.com/document/d/1_RplCviHlGZCSHZ6VfzzSuIElu1wFHwo6lCJLxB1KhI/edit
- D-69 keep Err and err names for the failure constructor (Q-23, DL-91). Recommended: a keep. https://docs.google.com/document/d/1dBpvTMPqxl4-SqNT4nNrmktJl4-qGm-MT-O9IbMu3QE/edit
- D-70 duration conventions, numbers only and Ms suffix (D-21, V-26, Q-23). Recommended: numbers only (D-21); Ms suffix per V-26/DL-111. https://docs.google.com/document/d/1Crrry0BhdiMf96hf0AajC8jljFWWGVTWbIFT9eG-vvw/edit
- D-71 role names for the f parameter, transform and observe (Q-23). Recommended: a, applied via the C2 parameter-name check. https://docs.google.com/document/d/1RLoHl4wZksO_orUnV6eQ8dGTLHNfCaRIcnDtT3DUEMw/edit
- D-72 no inbound airlock form in core, type-only failure-map helper (Q-P3-14, Q-P3-15). Recommended: a. https://docs.google.com/document/d/13R5c9IJBkOSoycxN90SAt98kAh1OgewqqdZdzUchAuk/edit
- D-73 reentrant read/write lock (Q-B-coreconc05-04, D-62). Recommended: a. https://docs.google.com/document/d/1G-BEBXczftE1NaHBtjsF-nrkozLVL2rRdeSIxXjuFgM/edit
- D-74 core API answers Q-API-core-13/15/17/18 and Q-B-coreother04-07 (D-64). Recommended: a. https://docs.google.com/document/d/1qp4GwCCF_Ie5rlKCQRQAGxQE3MBP1eBVFXgk6quZd6k/edit
- D-75 AbortController/AbortSignal shim lives in core/shim or stream/shim (Q-API-core-19, T-1235). Recommended: a (DL-62 is the later decided answer; stream does not exist yet). https://docs.google.com/document/d/1GydLeTNE19gN-zEF0VDfCX0KAp0v9EGca0r3bJEqoXs/edit
- D-76 all() rejects with AggregateError of defects, typed loser on the span (D-04, Q-P01-06). Recommended: a. https://docs.google.com/document/d/1o29Rh4Ieg2hIlNfJORnauueVPA4K4peWR67hBu0FImU/edit
- D-77 type-check budget gate multiple and fixture size (Q-P3-13). Recommended: a. https://docs.google.com/document/d/1SLn8BsIgVFkkz0vWxAYMeks_s-0J5Zr4vesLOhxiWVU/edit
- D-78 test package extras expectDefect, expectAborted, vitest timeout helper, post-abort cleanup (Q-B-misc02. Recommended: a (spec assumption stands). https://docs.google.com/document/d/15JY9Myw3XDQnpiJkTTpKn91b5XDIaSBKR7Rn3VMPJ58/edit
- D-79 fakeClock semantics, settle step, pending unit, sleep(0) (Q-API-test-02, Q-API-test-05). Recommended: a, document. https://docs.google.com/document/d/1qto-DHqQITuwu3r_QFtqSlM0dhbe9zhHHl6kT-IG0Nw/edit
- D-80 jsonSchema converter behaviour, io side, nesting and standard types (Q-API-schema-04/07, Q-B-schema02-. Recommended: a. https://docs.google.com/document/d/1ECQ7hdP_NWg5jTwO2BM0nBu9wpnp8e21sh0xlc1wU9A/edit
- D-81 jsonSchema onDegrade callback and per-converter permissive options table (Q-API-schema-09/11). Recommended: a. https://docs.google.com/document/d/160NU0ppxGfjAJqivQH0w_AP1Ech5rDweFVsIuBxzs_U/edit
- D-82 keep the experimental subpath name, fix Effect-unstable wording (Q-15, DL-117). Recommended: a. https://docs.google.com/document/d/13vva7iltUMz6wkhuDKM-AlLGwNd5o7IgFhasILu_0JE/edit
- D-83 ai and schema behaviour-spec questions (Q-B-ai01-*, Q-B-schema04-08, D-62). Recommended: a. https://docs.google.com/document/d/1i6zrg7oWIWQgiuY67-JtKPMWbb5-TU0DpN_tBgETakA/edit
- D-84 every own export carries a justification and API review fails otherwise (PT-31, DL-34). Recommended: a. https://docs.google.com/document/d/19OcIOgdwoUGwwSVQlc8rmXj3lrcFcU4nLAB2IxEayJE/edit
- D-85 runtime floor Node >= 24, React Native (Hermes) unsupported (D-13). Recommended: a. https://docs.google.com/document/d/107PSIg39geTY-EkYxwdRkCPe9Dtp-vLwcD7rjze0igw/edit
- D-86 retry default bounded times 3 when none given (Q-API-schedule-01, CC-06). Recommended: a. https://docs.google.com/document/d/1DvWzbt0IB67BEFQ-02_RwJsiDCwyfsGaOen9RBa79ps/edit
- D-87 schedule policy rules, onAttempt aborted event and numbering, fallback lazy deps (D-52). Recommended: a. https://docs.google.com/document/d/1xYVTaDzXT_wNtlwEY5FUg1H65nqdrsyvmtqSFOx7Log/edit
- D-88 markTheOpIdempotent unfillable rest argument (Q-API-schedule-09). Recommended: a. https://docs.google.com/document/d/1lgKCHMp2OXg3OMrM2DunwzCv7cGeQm9-UTYMsS6fKqI/edit
- D-89 wire two-parameter factory guess and no-two-arg-dep-value (Q-22, D-36, D-40). Recommended: a. https://docs.google.com/document/d/1GiC2Gp-tPvVI8KrYClVB9tNxvfoyTrT1uDndTsS3zX0/edit
- D-90 no stale-while-revalidate for store-backed memo in 1.0 (Q-API-cache-07, D-64). Recommended: a. https://docs.google.com/document/d/1RQYsjzS0asXe__p6eg7NQ7M8DdqZ2oGR2aG_jDImRz0/edit
- D-91 adapter-node options and signal list (Q-API-adapter-node-01..03, D-64). Recommended: a. https://docs.google.com/document/d/19Gj5iIICjKK_MUYcGG9jS829RFtIoP39f2i0Uc5Sal0/edit
- D-92 ai package API answers and failure tags (D-58, Q-API-ai-01..16). Recommended: a. https://docs.google.com/document/d/1fh98m5uvJWLmO0smGkZSwGMuHqU_8Oxl4_lIqDhq-2I/edit
- D-93 sql answers, COMMIT abort, CommitOutcomeUnknown, failure classes (D-57, Q-API-sql-*, Q-12). Recommended: a. https://docs.google.com/document/d/1QQ1wfTCLxYDXg-UAqpm925sBRhTa2uUWmNgWYWg2wZE/edit
- D-94 sync permit rules, RangeError above capacity, disposal, semaphore wrapper (D-48). Recommended: a. https://docs.google.com/document/d/1kc8BHz7U0AnFcNRI-YdDK1K1UJNYW4xCUKsvEDS1Id0/edit
- D-95 sync channel, topic and pubsub scope and details (Q-09, D-15, D-48). Recommended: a. https://docs.google.com/document/d/14xbGn8l4qzKZMf-gU7r5Mvq9EYMJOCqpZgMrmZeZLto/edit
- D-96 observable value is a topic with replay 1, documented as a recipe (D-47, Q-C12-01). Recommended: a. https://docs.google.com/document/d/1OceF4g2X9zHcEjP_uuNtSUquR8_BL4QPccXg7c4OB1o/edit
- D-97 stream operator set frozen, chunk rename, idleTimeout, takeUntil, pushSource (D-45, Q-RB-02). Recommended: a. https://docs.google.com/document/d/1pGIj3IDoL9XvgJ7fVWpjn6vB3sczki0HQNZtZl0UKog/edit
- D-98 config secrets, Redacted, reveal, isRedacted, secret(schema) (D-50). Recommended: a. https://docs.google.com/document/d/1Y78wPj1UGcNamxt1HpvYdhtLEP6ENTQB24WfAI1ciRQ/edit
- D-99 config sources and key rules (D-51, Q-API-config-*). Recommended: a. https://docs.google.com/document/d/14qkJ-SnrKWPfKp5Wi9F_Q-D5NDH3pDeyY8nFJrvGPfs/edit
- D-100 traced and OpenTelemetry API (D-41, D-42, DL-87, Q-API-otel-01..06). Recommended: a. https://docs.google.com/document/d/11wms1L5o5hnmPca4jcs5c-Kcn0FtscVzAMMgHt_QXGI/edit
- D-101 no ambient logger, spans only with no automatic metrics (D-41, D-43). Recommended: a. https://docs.google.com/document/d/1-N3_h5RmX6gEAXZLcmvK0tyUxpjwWwH5nszgdgmlPTI/edit
- D-102 runMain shutdown order, no flush helper (D-25). Recommended: a. https://docs.google.com/document/d/1FugAG09rUv1gfIjml-Vic-71Rw0zHSNv6vRJ9g14rYw/edit
- D-103 RPC streaming procedure is an op returning an async iterable (D-56, Q-C27-01). Recommended: a. https://docs.google.com/document/d/1HWVByduleEy1nuUBqFTSsKY2pE6Eye5xihcGy6i2IuA/edit
- D-104 http URL redaction and default circuit key classification (Q-B-http01-01, Q-B-http01-14). Recommended: a. https://docs.google.com/document/d/1q6FxN1gogx1gyJ0Q_dpOupwzZ-EDEJi4ov_-0r2ehgQ/edit
- D-105 http streamed body ownership and streaming validation (Q-B-http01-04, Q-B-http03-*). Recommended: a. https://docs.google.com/document/d/1yKAvKOYiCJMyczEPoE8u9HZb4wD8-wDHoA1VvLKe1XQ/edit
- D-106 http validation strictness, result checks, runtime conformance, path params (Q-B-http02-04/07, D-54). Recommended: a. https://docs.google.com/document/d/1mX8ixLT4KXcVxoFBb0xMfaiNXh3rRP5doUJQiiGPNfM/edit

### Lint rules and CLI commands (19)

- D-107 core limit thresholds and hygiene rule set in user presets (Q-LT-08). Recommended: a, then re-measure once pilots exist. https://docs.google.com/document/d/1BE_0bFlprvirKgmgjGMRB0JyxrMlYeKAmQKOB2YDbOs/edit
- D-108 home of the repo pre-flight check and its flags (Q-LT-07). Recommended: a (repo-only script) until a user need appears. https://docs.google.com/document/d/1Djh7Cu36uArrRdLj1j6-y6FbJOncu10-jGul5lORlSY/edit
- D-109 TypeScript target set by init and the agent guide. Recommended: a (warn only). https://docs.google.com/document/d/1iGSVGHUlg51LUog8qa34iXzkUDdONgglhHV4TTghHdg/edit
- D-110 codemod design questions Q-API-codemod-01,04,05,07,09,12. Recommended: a. https://docs.google.com/document/d/155EAlDHXA84gWHoSmrCgpXaqy5J4m4J7aXoqnUf-ATw/edit
- D-111 no-retry-if, no-result-in-factory text, no-op-in-public-signature (Q-LT-14..17). Recommended: a for retryIf text and factory text; no-op-in-public-signature as warn with package opt-in. https://docs.google.com/document/d/1YAU3iC6qmYA5Lz7x6HVFEQn4PKmNyIS0Lib1siMwf2w/edit
- D-112 one no-effect-legacy rule or one rule per compat piece (Q-LT-34, DL-121). Recommended: b (one rule keyed on the @deprecated text), with no-legacy-wire-tag as the first table entry. https://docs.google.com/document/d/1ugrBD9OMXz_HAMIwY4cUX2zmdFGVG293-gYAm7Z2wGc/edit
- D-113 own cognitive-complexity rule in the comparison pack (S4-04, Q-LT-20). Recommended: a for now. https://docs.google.com/document/d/1qKcL7TjHVxQ_iTlQ1gPjtV-u8-D0xCzbmchLc0Pm-18/edit
- D-114 how recipe rules recognise failure maps in user-owned code (Q-P3-15, Q-P3-17). Recommended: a. https://docs.google.com/document/d/19HSzHjla93EL2iHESV-mvElgfaut5JPte1YGdd6c86g/edit
- D-115 no-zod-classic-in-mini severity (Q-LT-35, Q-21). Recommended: a (DL-104 is later and QG-11 says error). https://docs.google.com/document/d/10JTdrc0YPTyC3ArV7hY9k1jTuriqHXgA4TMBUa6sLBI/edit
- D-116 forward-signal exemptions (Q-04, DL-124). Recommended: a. https://docs.google.com/document/d/1S7jznNEIqTqKW9XnQX_0P34s-cauzWDwD4xCqXtQn80/edit
- D-117 no-ignored-outcome severity for run results (Q-27, Q-LT-13). Recommended: a. https://docs.google.com/document/d/1NjKwMvZQ6qdCV7YvIGzk81hrj9iZ6OnkYZXtpm312pU/edit
- D-118 whole-program lint rules need an L3 run (S-lint-05, Q-API-lint-05). Recommended: a. https://docs.google.com/document/d/19YZ4TDXzaOjx-jaBabdEmeVPtN6_MSp_aZPZtLwr8Co/edit
- D-119 reason required on eslint-disable comments and disable count (QG-00). Recommended: a. https://docs.google.com/document/d/1Wv_P0mbYW24Js8SeiX88GXuZtSzmTuady4f7KaaTssI/edit
- D-120 no-handle-in-op-body and no-shared-op-state exemptions (Q-26). Recommended: a. https://docs.google.com/document/d/1Ar06RLQ9hf1i6EGgXOjSghrFjDWn602wwrsXy_5M1DA/edit
- D-121 rename no-escaping-lease-value to no-escaping-resource (Q-19, D-39). Recommended: a. https://docs.google.com/document/d/1Ir2GubofmhRFAFRWP-6Ybi9hIqgqDflPRV8pXpvORMg/edit
- D-122 unicorn custom-error-definition and prefer-error-is-error (Q-LT-16). Recommended: a. https://docs.google.com/document/d/1-3boV8Nz8D0A2JCMyKwkc11hJ1jFDSbFAFxySEp4Rw0/edit
- D-123 open Q-PC-01..04 (mapOp contract, config exception, MCWA scope, QG-14). Recommended: a. https://docs.google.com/document/d/1kOc54E37HOWOsOUFhbzuP_f0GcAxGKuOM5q3vCp80c4/edit
- D-124 report: direction of generated codec and airlock kind (Q-MIG-17). Recommended: a. https://docs.google.com/document/d/1Fc6Szw6Iy8Jh5V7-nfV-qG0pnISPhBm-9dJ-wMYNumQ/edit
- D-125 polish loop rewrite scope on rerun and adopt path (Q-MIG-27, Q-P3-49). Recommended: a. https://docs.google.com/document/d/1c_ll2Zqu2BfPtx1PsubKB6g2pL87t0yD8fgI8H7T0U8/edit

### Migration rules (5)

- D-126 migration output for retries without bound (Q-MIG-19). Recommended: a. https://docs.google.com/document/d/12IMpH_3GK-sdB3Z9DsN1GSpCHqe0Fl9QorS4fKHGpnY/edit
- D-127 upgrade --modernize stage (Q-MIG-09). Recommended: a. https://docs.google.com/document/d/1HdZUpA1PKvWX8OnVNn9GT0piPDKOyTSMChR2GDqCmvI/edit
- D-128 migrate-schema writes strict: true on jsonSchema? (Q-MIG-28). Recommended: a. https://docs.google.com/document/d/1U5uKY2XgbaUyboOXVAELvCxb-V2IngplwFXO3W4zm8g/edit
- D-129 includeCause compat and process/console placement (Q-14 and Q-04). Recommended: a (Q-04 move recommended in docs). https://docs.google.com/document/d/1o-J98vEIIGojxqSAlPfOnN27Gryk2Hx9yI9v9Q4O-xA/edit
- D-130 confirm synthetic mapping rows Imports.add/remove, Run.provide (Q-26 / T-1300). Recommended: a. https://docs.google.com/document/d/1qc1zkNIQcz0xuxCsYPN9gi0mTev_1L5fhyBUeHRP9UY/edit

### Recipes, CI, release and docs (31)

- D-131 API report, changesets and provenance publishing (D-59, Q-C39-04). Recommended: a, first publish only on the user's word (versions stay 0.1.0 until then). https://docs.google.com/document/d/1R524rfV0WG9XFgmlbJRJtXGmzbC8VEvNbvEyeWYEPwU/edit
- D-132 ST-46 dependency deny-list as a reusable CI step (ST-46, D-31). Recommended: a. https://docs.google.com/document/d/17eL4d98nsbp3-NF36LVNO-ebLfvzIxP63GmHdJoN4Ng/edit
- D-133 pre-1.0 tool pins and type-aware rule hosting (Q-LT-02..16, Q-API-lint-04). Recommended: a. https://docs.google.com/document/d/1GjiIzfChY5n1xyXLWNexTkYp9Ah8L62FNtqaErYhHMU/edit
- D-134 docs site stack and launch channels (Q-28, D-17, D-19, D-20, Q-P04-04, Q-RB-03). Recommended: a. https://docs.google.com/document/d/1TCkIjZapsU6TO_pIsv9-5mlzgN5OeTu2Hf1JRlJL6jo/edit
- D-135 product name (D-17, Q-P04-01). Recommended: a. https://docs.google.com/document/d/1U9Prsaz214j_F5xulJJQIX1s01QjDkPOZlGM8BhXZF0/edit
- D-136 imprint operator name and address (Q-P04-07, D-19). Recommended: a. https://docs.google.com/document/d/1Q8ev-Fkia55GVs1xNDa9bLUwidKlkTep_-rP99ukYeA/edit
- D-137 UI state and query libraries page (D-27, Q-P3-16, Q-C05-01, Q-C05-02). Recommended: a. https://docs.google.com/document/d/1yr4gxZqxFOqP7ut0b1XYG5Uor4vWjk7jQ0kTkIyPe28/edit
- D-138 time and random guidance (D-09, D-11, D-21, Q-C08-07, Q-P03-04). Recommended: a. https://docs.google.com/document/d/18_3ybd3DzGQZCyrwyQw5BT__uzonK5Cb7sgOej0pFg8/edit
- D-139 validators page, JSON Schema table and wire error shape (D-32, D-33). Recommended: a. https://docs.google.com/document/d/1J2TBoWr_OdD19eHys3xb-gRMN7s6Jqlv6A_fXwEJKHA/edit
- D-140 Drizzle on Durable Objects, embedded DB migrations (D-57). Recommended: a. https://docs.google.com/document/d/15ncKghl-tIVOR-2pND9cHKFanh_LioH24_Xj6-gZu2M/edit
- D-141 OpenTelemetry docs and setup per runtime and who flushes (D-44, D-25). Recommended: a. https://docs.google.com/document/d/1inx4IaEBZyQKKOtzfschvCCkIyVA20ZhbwwE-oav3jE/edit
- D-142 telemetry helpers are documented recipes, not exports (D-41, D-43). Recommended: a. https://docs.google.com/document/d/1tWRCG8R9PQ9b7xuloXLq1NSaCQiAoa4fMvu0-vdMgDs/edit
- D-143 docs pipeline sources of truth and tested examples (D-60). Recommended: a. https://docs.google.com/document/d/1xvuCGMkEx87xnRp4oIBER5eN_eT4QrCWQhdpjvGZEA8/edit
- D-144 stream recipes instead of operators (D-45, Q-API-stream-07). Recommended: a. https://docs.google.com/document/d/1Ldc__9qOm0w341qioKROL1G7QovDSOsev6lyo7D3gRk/edit
- D-145 config coercions and .env recipes (D-51, Q-API-config-03). Recommended: a. https://docs.google.com/document/d/1OUajGPXmhY6_OhwL8ghRUO1MqEHAuAxj8ZMsNTZ5HkY/edit
- D-146 which recipe pages ship in 1.0 (D-14, DL-05). Recommended: a. https://docs.google.com/document/d/1DZaZXgGjL8wyrLEtHjpoWIN-NHM7M_b0SPfoPZ09FoA/edit
- D-147 fs recipes list-by-pattern, FsError, resolveWithin (D-60). Recommended: a. https://docs.google.com/document/d/1qtVnezzwaJmp2z7-M7XNMJ34u_uCcBQM4nCo1civrsM/edit
- D-148 breaker and rate-limiter recipes in 1.0 (D-22). Recommended: a. https://docs.google.com/document/d/10Ymk7hsEWZypmrggY2X1XKPjMLDB6_WLIb9uvY5T0tg/edit
- D-149 HTTP server recipe surface and body formats (D-54, Q-API-adapter-http). Recommended: a. https://docs.google.com/document/d/1AkPsag00tRihQkTMv_WxM_KRg8843UiVMoz7Gk_z7jE/edit
- D-150 Hono runtime quirks: recipe or compatibility matrix (Q-P3-28). Recommended: a. https://docs.google.com/document/d/1v7SN7WNNU98Qpa7ckg_iBfAK-3Axjgav850pFG9B8Ts/edit
- D-151 oRPC and RPC recipe behaviour, wire form, clientOps (D-24, D-56). Recommended: a. https://docs.google.com/document/d/1hR3oB4eZo_Djh7mYLPfQTQtEVPQ1p-qxDgRhZ0fGoXQ/edit
- D-152 HTTP client recipe: fetch lifter, Retry-After, body cancel (D-55). Recommended: a. https://docs.google.com/document/d/1Gl6YyxvS9zwNW_hULVEb3zhvzoqzv5N5pKbZq3YLCKo/edit
- D-153 HTTP transient status set and retryTransient mapping (RP-03, DL-92, H11). Recommended: a. https://docs.google.com/document/d/17r0wyWc6kk72oS2iCqRBa7R6C0MOy_fFr3q-MOx07Jg/edit
- D-154 MCP recipe behaviour, shutdown, cancel, errors (D-58, Q-API-ai-11..19). Recommended: a. https://docs.google.com/document/d/12zpDNeJY55agWN-_cijQwVE_ZBXuwal6O6sJ5PeGRh8/edit
- D-155 Workers recipe surface and behaviour (D-64 Q-API-adapter-workers-01..07). Recommended: a (later row). https://docs.google.com/document/d/1Ce8vg7ZB2uwchxFx0TYPfiKU3JBeTjV_QA2sEXIzx0o/edit
- D-156 Lambda recipe margin, failure, streaming (Q-API-adapter-lambda-01..05). Recommended: a. https://docs.google.com/document/d/12WQOlNJB9AOIN96Rc2kyLDWy7QosKLJbUrDqn3FspZ4/edit
- D-157 recipe function names and initialism casing (V-24, V-25, QG-14, QG-12). Recommended: a. https://docs.google.com/document/d/1RDWj45PU-Q___cqaJmrKgO0fkOCkdSWGzSJ1UKxEZyQ/edit
- D-158 error name on the wire vs migration encoder _tag (Q-MIG-21, D-24). Recommended: a. https://docs.google.com/document/d/1Wz_h4ZqZ6qYWn4ztqaagiNeYa7Lg3hjntvtRQbyGxuQ/edit
- D-159 recipe package naming, scope swap, otel merge (DL-83, DL-87, Q-RP-03). Recommended: a. https://docs.google.com/document/d/19fvH4NaVKK7NkgynpWi54eF5-1U_xik_EKwOSZCXPsw/edit
- D-160 close the open Q-B, Q-API and Q-P3 question lists (D-62, D-64). Recommended: a. https://docs.google.com/document/d/18OmGo8UVxmiQ72hRgVtZ31bllwLU6mFImcPVOjP4C0E/edit
- D-161 dev-mode MCP for live ops vs docs MCP (Q-P3-55). Recommended: a. https://docs.google.com/document/d/1-ve1T_uam8_9fWvhpYrFKzT-P9idL-nvqaJdO592C1Q/edit

### D-65 streams carry no error type, failures are Result elements (D-06)

Status: open, asked 2026-12-02 (from the issue plan, T-1600). Source ids: D-06.

#### Question

Do streams carry an E type, or does the consuming op declare the failure and mid-stream failures travel as Result elements?

#### Options

- a streams carry no E; consuming op declares failure (Results as elements)
- b streams carry a typed E channel
- c typed E only for sources, not operators

#### Recommended

a (streams carry no E)

#### Safe default

If nobody answers, we build this: a: no E on streams, channel only closes

#### Blocks

- feat(sync): channel() bounded work queue with close(reason?)
- feat(stream): create @better-effect/stream over AsyncIterable and ReadableStream
- feat(stream): typed failure in map or a nested op ends the enclosing op unchanged

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (2 statements)

Offsets count characters in the text export of the Drive doc.

- R5 Order of discussion (https://docs.google.com/document/d/1d9EW1m9Y6GIgc_i0DwZjgDhsM3UYyfaYaq1UAoRPQ04/edit), section "Order table", offset 1739, line 17: "| 6 | D-06 Typed failures in streams and channels | 33 open rows across streams and channels; decides every `@"
- Migration from Effect - fully automatic part 3 of 8 (2.1 Guided and manual groups of the mapped rows … 2.2 Open rows) (https://docs.google.com/document/d/1QTky9w95zmrUoNvHRsrmUXLq5yHpneQubiOgnbk41zY/edit), section "2.2 Open rows", offset 19227, line 66: "| D-06 | Typed failures in streams and channels | 33 | c: Streams carry no `E`; the consuming op declares the "

### D-66 how cleanup is registered, op LIFO list vs await using vs factory disposable (Q-P3-29, D-40)

Status: open, asked 2026-12-02 (from the issue plan, T-1600). Source ids: Q-10; Q-P3-29; CC-05; D-39, Q-P3-53,Q-P3-29, Q-U-P02-34.

#### Question

Do ops own an internal LIFO cleanup list that resource adds to, or do scopes register no cleanup and await using stays; and does a wire factory register cleanup by returning an AsyncDisposable instead of a defer callback?

#### Options

- a await using stays, no cleanup list; factories return a disposable
- b op-owned LIFO cleanup list that resource adds to
- c factories get a defer callback

#### Recommended

a

#### Safe default

If nobody answers, we build this: a: await using stays, factories return a resource or AsyncDisposable

#### Blocks

- nothing yet

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (5 statements)

Offsets count characters in the text export of the Drive doc.

- Voice agenda 2026-12-02 (https://docs.google.com/document/d/1QY9-keFYeFYDeHajUEAeKyn0VfJaj-9wIuI11o_366M/edit), section "Q-10 ops cleanup list", offset 9486, line 197: "**Question.** Confirm: every op run keeps an internal last-in-first-out cleanup list that `resource` adds to; "
- G3 Crosscutting concepts part 2 of 2 (CC-17..20) (https://docs.google.com/document/d/156jPfsz_45Ua_qPISI3RSLcRNnmurGRHzX_sic5qbi8/edit), section "Open questions raised by this version", offset 22223, line 263: "| Q-P3-53 | New 1 Dec, late (D-39 open part): amendment to Q-P3-29: ops get a cleanup list, scopes still do no"
- D1 Decision log part 3 of 3 (DL-81..125) (https://docs.google.com/document/d/1XbgBukg8eA8EFLukyQCVyZ_zrjdOEuRoCNuGCmBv0kM/edit), section "3. Not decided (stay open)", offset 15366, line 77: "**Q-P3-53** amendment to Q-P3-29: ops get a cleanup list, scopes still do not; `await using` (CC-05) stays for"
- R5 D-39 resource: shape, release arguments, release under abort (https://docs.google.com/document/d/1NAYsqc1nBGK6o6HuEV9ukBT1c8GtzfjyeN5HwbKetBU/edit), section "Status", offset 497, line 4: "the amendment to Q-P3-29 (Q-P3-53).   Part of R5 Decision list. Index: "R5 Index" (Drive id in G0 Index). Buil"
- R5 D-40 wire, lazy and keyed mechanics (https://docs.google.com/document/d/1C6Kr2FVA7-RGFF4REKD2g4mcV6IBZVxf_yJs8Vi8Qhg/edit), section "Questions table", offset 3158, line 31: "| Q-U-P02-34 | How does a factory register cleanup? | By returning a disposable value (`resource` or `AsyncDis"

### D-67 keep lease.adopt or drop leases and lift pools via resource (Q-08, Q-10, DL-110)

Status: open, asked 2026-12-02 (from the issue plan, T-1600). Source ids: Q-08; D-39; D-16; D-46; DL-110, Q-18; Q-P3-50; Q-08; Q-10; QG-11.

#### Question

Keep leases (lease.adopt, DL-110 decided) or drop them and lift pools via resource; scope keeps its single shape scope(async group => ..., { onExit, abandonAfter }).

#### Options

- a keep lease.adopt, scope single shape
- b drop leases, lift pools via resource

#### Recommended

a (scope single shape already in scope.ts:202)

#### Safe default

If nobody answers, we build this: a: build lease per DL-110

#### Blocks

- feat(core): lease holder with adopt returning the resource itself

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (2 statements)

Offsets count characters in the text export of the Drive doc.

- Voice agenda 2026-12-02 (https://docs.google.com/document/d/1QY9-keFYeFYDeHajUEAeKyn0VfJaj-9wIuI11o_366M/edit), section "Q-08 pool.acquire without lease", offset 7698, line 151: "**Question.** Now that `resource(open, close)` hands back the value and releases at the end of the op, do we d"
- Voice agenda 2026-12-02 (https://docs.google.com/document/d/1QY9-keFYeFYDeHajUEAeKyn0VfJaj-9wIuI11o_366M/edit), section "Q-18 Q-P3-50 scope shape", offset 14457, line 340: "**Question.** `scope()` as a lease holder and `scope(body, options)`: one name with two overloads, or two name"

### D-68 no resource pool shipped, pool.acquire without lease (D-46, Q-P3-51..53)

Status: open, asked 2026-12-02 (from the issue plan, T-1600). Source ids: D-39,Q-P3-51,Q-P3-52,Q-P3-53,Q-P3-29,CC-05, D-39; D-16; Q-P3-29; CC-05, D-46, DL-140, Q-30; D-46; Q-08, Q-C10-02, Q-P3-51, Q-P3-51,D-16, Q-P3-51,Q-P3-52,Q-P3-53, Q-P3-52.

#### Question

Does the library ship a pool at all, and if so does pool.acquire() work without a lease? Also leaks as errors (DL-140) and the semaphore(n)(op) wrapper question.

#### Options

- a no pool; lift client pools via fromPromise and resource (D-46)
- b pool with using-based acquire, no lease
- c pool with lease

#### Recommended

a

#### Safe default

If nobody answers, we build this: a: no pool

#### Blocks

- nothing yet

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (11 statements)

Offsets count characters in the text export of the Drive doc.

- G3 Crosscutting concepts part 2 of 2 (CC-17..20) (https://docs.google.com/document/d/156jPfsz_45Ua_qPISI3RSLcRNnmurGRHzX_sic5qbi8/edit), section "Open questions raised by this version", offset 21978, line 261: "| Q-P3-51 | New 1 Dec, late (D-39 open part): does `pool.acquire()` work without a lease, replacing D-16's `le"
- G3 Crosscutting concepts part 1 of 2 (CC-01..16) (https://docs.google.com/document/d/1jKGLtf2m-LUElwAy-mlzUCMxQ79EuC_tucCaFDIzXDM/edit), section "CC-05 Resources", offset 11204, line 88: "Open: `pool.acquire()` without a lease (Q-P3-51), `semaphore(n)(op)` (Q-P3-52)."
- VOICE-DECISIONS-2026-11-29 part 3 of 3 (https://docs.google.com/document/d/1Yt4kmqSdQTZny9jxSljXtAkAztEuF2IZaHwl3ZQbVA8/edit), section "12.8", offset 26870, line 185: "- D-39 open part: `pool.acquire()` without a lease (replacing D-16's `lease.adopt`) is Q-P3-51; the semaphore "
- Memory part 4 (better-effect project): voice decisions of 1 Dec 2026, late session (https://docs.google.com/document/d/1Fp-nzWUgAlncAauPhuI5NpNY42sIog4OR7DAYgWNc1U/edit), section "D-39 (partly decided)", offset 8097, line 73: "OPEN for the next voice session: `pool.acquire()` without a lease (replacing D-16's `lease.adopt`); semaphore "
- R5 D-39 resource: shape, release arguments, release under abort (https://docs.google.com/document/d/1NAYsqc1nBGK6o6HuEV9ukBT1c8GtzfjyeN5HwbKetBU/edit), section "Status", offset 406, line 4: "`pool.acquire()` without a lease (Q-P3-51), `semaphore(n)(op)` as an op wrapper (Q-P3-52), the amendment to Q-"
- D1 Decision log part 3 of 3 (DL-81..125) (https://docs.google.com/document/d/1XbgBukg8eA8EFLukyQCVyZ_zrjdOEuRoCNuGCmBv0kM/edit), section "4. R5 items affected (summary)", offset 23100, line 129: "**partly decided:** the value itself, leaks are errors (DL-140); `pool.acquire()`, `semaphore(n)(op)`, Q-P3-29"
- D1 Decision log part 3 of 3 (DL-81..125) (https://docs.google.com/document/d/1XbgBukg8eA8EFLukyQCVyZ_zrjdOEuRoCNuGCmBv0kM/edit), section "3. Not decided (stay open)", offset 15218, line 77: "**Q-P3-51** does `pool.acquire()` work without a lease (replacing D-16's `lease.adopt`)? **Q-P3-52** semaphore"
- D1 Decision log part 3 of 3 (DL-81..125) (https://docs.google.com/document/d/1XbgBukg8eA8EFLukyQCVyZ_zrjdOEuRoCNuGCmBv0kM/edit), section "3. Not decided (stay open)", offset 15307, line 77: "**Q-P3-52** semaphore as an op wrapper `semaphore(n)(op)`? **Q-P3-53** amendment to Q-P3-29: ops get a cleanup"
- R5 D-46 Resource pool (https://docs.google.com/document/d/14JHKilVXc26F8O695grOBIwWgd-F78WeKDANzzIVjmo/edit), section "Questions table", offset 2038, line 28: "| Q-C10-02 | Does better-effect ship a resource pool? | No. Client pools or a generic pool library, lifted wit"
- R5 Index (https://docs.google.com/document/d/10gXGVoTNIFsBSybjWbqoKZeu1d_cUYmziC1cwm1Wx5g/edit), section "Decisions table", offset 13002, line 80: "| D-46 |  | Resource pool | open | a: No pool. Use the client's pool or a generic pool library and lift acquir"
- Voice agenda 2026-12-02 (https://docs.google.com/document/d/1QY9-keFYeFYDeHajUEAeKyn0VfJaj-9wIuI11o_366M/edit), section "Q-30 D-40..D-50", offset 23103, line 543: "- D-46 pool: none of our own (see Q-08)."

### D-69 keep Err and err names for the failure constructor (Q-23, DL-91)

Status: open, asked 2026-12-02 (from the issue plan, T-1600). Source ids: Q-23; DL-91.

#### Question

Keep err/Err (packages/core/src/result.ts:11,24) or rename?

#### Options

- a keep
- b rename to fail/failure

#### Recommended

a keep

#### Safe default

If nobody answers, we build this: a keep

#### Blocks

- nothing yet

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (1 statements)

Offsets count characters in the text export of the Drive doc.

- Voice agenda 2026-12-02 (https://docs.google.com/document/d/1QY9-keFYeFYDeHajUEAeKyn0VfJaj-9wIuI11o_366M/edit), section "Q-23 naming leftovers", offset 18179, line 431: "- `Err`/`err`: keep (mirrors `ok`; DL-91 decided the builders)."

### D-70 duration conventions, numbers only and Ms suffix (D-21, V-26, Q-23)

Status: open, asked 2026-12-02 (from the issue plan, T-1600). Source ids: Q-23; V-26; DL-111, Q-P01-05,D-21.

#### Question

Are duration strings like "5 seconds" rejected everywhere (numbers in ms only), and do duration number options take an Ms suffix (releaseDeadline to releaseDeadlineMs, maxAge to maxAgeMs; DEFAULT_RELEASE_DEADLINE_MS stays)?

#### Options

- a numbers only, Ms suffix on all duration numbers
- b numbers only, bare names (maxAge, releaseDeadline)
- c accept strings

#### Recommended

numbers only (D-21); Ms suffix per V-26/DL-111

#### Safe default

If nobody answers, we build this: strings rejected, names stay as in code (no rename sweep)

#### Blocks

- feat(cache): memo option ttl renamed maxAge; migrate-cache emits maxAge

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (2 statements)

Offsets count characters in the text export of the Drive doc.

- R5 D-21 Duration inputs: milliseconds only? (https://docs.google.com/document/d/16904uzT6vM0ArbGchhtBBkaUtMjeSj3wz193QCnFT7s/edit), section "Recommended answers", offset 2259, line 27: "Strings like "5 seconds" are not accepted anywhere."
- Voice agenda 2026-12-02 (https://docs.google.com/document/d/1QY9-keFYeFYDeHajUEAeKyn0VfJaj-9wIuI11o_366M/edit), section "Q-23 naming leftovers", offset 18405, line 434: "- `…Ms` suffix everywhere a number is a duration (V-26): yes, `DEFAULT_RELEASE_DEADLINE_MS` stays."

### D-71 role names for the f parameter, transform and observe (Q-23)

Status: open, asked 2026-12-02 (from the issue plan, T-1600). Source ids: Q-23, QS-34.

#### Question

Name the f parameter of map/mapError/tap by role?

#### Options

- a transform for map/mapError, observe for tap
- b keep f

#### Recommended

a, applied via the C2 parameter-name check

#### Safe default

If nobody answers, we build this: b keep f

#### Blocks

- chore(tools): api-naming check (C2 abbreviations and US spelling in public identifiers)

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (2 statements)

Offsets count characters in the text export of the Drive doc.

- Voice agenda 2026-12-02 (https://docs.google.com/document/d/1QY9-keFYeFYDeHajUEAeKyn0VfJaj-9wIuI11o_366M/edit), section "Q-23 naming leftovers", offset 18635, line 437: "- Parameter `f`: role names (`transform` for `map`/`mapError`, `observe` for `tap`), per the G8 naming rule."
- G8 Platform conventions (QG-14) (https://docs.google.com/document/d/1JaVxc0dxXfINFhnYS5tM9sqgzNq1sjjL34t9sv4DiTE/edit), section "6. Best practices", offset 5260, line 41: "10. **Parameter names count** (QS-34). Renaming `src`, `f` and `ctx` does not break callers, but it changes ev"

### D-72 no inbound airlock form in core, type-only failure-map helper (Q-P3-14, Q-P3-15)

Status: open, asked 2026-12-02 (from the issue plan, T-1600). Source ids: Q-P3-14, Q-P3-14,Q-P3-15, Q-P3-14,Q-P3-15,Q-P3-16,Q-P3-17,Q-P3-18,Q-P3-19,Q-P3-20,Q-P3-21, Q-P3-15, Q-P3-15,CC-?.

#### Question

Does core get an inbound airlock form (event to op to response), and a type-only helper for exhaustive failure maps?

#### Options

- a no inbound form (DL-05, recipes); keep no-unmapped-failure lint only
- b inbound form in core
- c no inbound form but export a type-only failure-map helper

#### Recommended

a

#### Safe default

If nobody answers, we build this: a

#### Blocks

- nothing yet

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (7 statements)

Offsets count characters in the text export of the Drive doc.

- G2 Context, strategy, building blocks, runtime, deployment part 3 of 3 (7. Deployment view … New open questions raised here) (https://docs.google.com/document/d/12ftgHu5MY5lFplo1ZOTPSA4rFSx7Fto4CasD-SgWMTI/edit), section "Open items in this document", offset 6694, line 72: "| Q-P3-15 | The HTTP, oRPC, AI-tool and MCP-tool recipes all map typed failures through an exhaustive `failure"
- Recipes plan (DL-05, airlocks) part 1 of 3 (https://docs.google.com/document/d/1bhRgxG9Q9hJOAHLKmQTOCG2aR0TZ4jJ17VrmVyxQQ3Q/edit), section "1. What moves to core", offset 4015, line 38: "| A type-only helper for an exhaustive failure map (`FailureEntry`, `Failures`, `Reply` in the HTTP specs; `Fa"
- G2 Context, strategy, building blocks, runtime, deployment part 3 of 3 (7. Deployment view … New open questions raised here) (https://docs.google.com/document/d/12ftgHu5MY5lFplo1ZOTPSA4rFSx7Fto4CasD-SgWMTI/edit), section "Open items in this document", offset 6454, line 71: "| Q-P3-14 | Inbound airlocks are built from `run`, `settle` and `scope` today. Does `airlock()` also get an in"
- G2 Context, strategy, building blocks, runtime, deployment part 1 of 3 (3. System scope and context … 4.2 Core code shape) (https://docs.google.com/document/d/1IpJnbsFfztMO9UFT48dVT5LiBCBbkix9XFXOzYLKdN8/edit), section "3.2 Technical context", offset 4375, line 58: "whether `airlock()` also gets an inbound form is open (Q-P3-14) |"
- G3 Crosscutting concepts part 2 of 2 (CC-17..20) (https://docs.google.com/document/d/156jPfsz_45Ua_qPISI3RSLcRNnmurGRHzX_sic5qbi8/edit), section "CC-17 Airlocks", offset 7991, line 117: "3. Built from existing core exports (`run`, `settle`, `scope`); whether `airlock()` also gets an inbound form "
- Recipes plan (DL-05, airlocks) part 1 of 3 (https://docs.google.com/document/d/1bhRgxG9Q9hJOAHLKmQTOCG2aR0TZ4jJ17VrmVyxQQ3Q/edit), section "1. What moves to core", offset 3701, line 37: "| An inbound form of `airlock` (event → op → response with signal and deps) | the glue that `opRoute`, `opHand"
- Recipes plan (DL-05, airlocks) part 3 of 3 (https://docs.google.com/document/d/1XR4NlbbGl3TVaxR89AD1nWO7ArKDlUkFTVgaRyw0FDE/edit), section "6.4", offset 16083, line 121: "| Q-P3-14 to Q-P3-21 | New (G2, G3, R1, this plan): inbound `airlock` form; type helper for failure maps; Reac"

### D-73 reentrant read/write lock (Q-B-coreconc05-04, D-62)

Status: open, asked 2026-12-02 (from the issue plan, T-1600). Source ids: Q-B-coreconc05-04, D-62.

#### Question

Does better-effect need a reentrant RW lock?

#### Options

- a no, document a pattern
- b ship one in sync

#### Recommended

a

#### Safe default

If nobody answers, we build this: a

#### Blocks

- nothing yet

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (1 statements)

Offsets count characters in the text export of the Drive doc.

- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 1 of 3 (ai … coreother) (https://docs.google.com/document/d/163rSmO8-RKJZ-TPqOiPRAbO0wSGd6okDnnjs_aard84/edit), section "Question table", offset 15912, line 75: "| Q-B-coreconc05-04 | Is a reentrant read/write lock needed? Async JS has no fiber identity, so reentrancy wou"

### D-74 core API answers Q-API-core-13/15/17/18 and Q-B-coreother04-07 (D-64)

Status: open, asked 2026-12-02 (from the issue plan, T-1600). Source ids: Q-API-core-13, D-64, Q-API-core-15, D-64, Q-API-core-17, D-64, Q-API-core-18, D-64, Q-B-coreother04-07, D-62.

#### Question

Take the recommended answers: transient-class defect carries the last class, no new unwrap-logger export, failure class field as instance field, op naming, lazy refresh.

#### Options

- a take all recommended answers
- b answer individually

#### Recommended

a

#### Safe default

If nobody answers, we build this: a recommended answers

#### Blocks

- nothing yet

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (5 statements)

Offsets count characters in the text export of the Drive doc.

- R5 D-64 API-spec questions (Q-API): recommended answers from the API specs part 2 of 4 (codemod … otel) (https://docs.google.com/document/d/10VPzKW0Atb2v6yO8F48a8LbNhUpw43MAmDNTZ9ipc5w/edit), section "Question table", offset 12539, line 41: "| Q-API-core-13 | [core.md] DL-16 removes `transient` classes from the op's failure type. How does the op end "
- R5 D-64 API-spec questions (Q-API): recommended answers from the API specs part 2 of 4 (codemod … otel) (https://docs.google.com/document/d/10VPzKW0Atb2v6yO8F48a8LbNhUpw43MAmDNTZ9ipc5w/edit), section "Question table", offset 13600, line 43: "| Q-API-core-15 | [core.md] DL-46: for a logger the `errors` list becomes a native `AggregateError` (siblings)"
- R5 D-64 API-spec questions (Q-API): recommended answers from the API specs part 2 of 4 (codemod … otel) (https://docs.google.com/document/d/10VPzKW0Atb2v6yO8F48a8LbNhUpw43MAmDNTZ9ipc5w/edit), section "Question table", offset 14703, line 45: "| Q-API-core-17 | [core.md; related D-35] How does a failure class carry the `transient` flag (DL-54)? | An in"
- R5 D-64 API-spec questions (Q-API): recommended answers from the API specs part 2 of 4 (codemod … otel) (https://docs.google.com/document/d/10VPzKW0Atb2v6yO8F48a8LbNhUpw43MAmDNTZ9ipc5w/edit), section "Question table", offset 15160, line 46: "| Q-API-core-18 | [core.md] Ops are named at definition (DL-50), but an airlock call (`pg((signal) => …)`) bui"
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 1 of 3 (ai … coreother) (https://docs.google.com/document/d/163rSmO8-RKJZ-TPqOiPRAbO0wSGd6okDnnjs_aard84/edit), section "Question table", offset 19121, line 83: "| Q-B-coreother04-07 | Does `lazy(...).refresh()` reject with the factory's failure while keeping the last goo"

### D-75 AbortController/AbortSignal shim lives in core/shim or stream/shim (Q-API-core-19, T-1235)

Status: open, asked 2026-12-02 (from the issue plan, T-1600). Source ids: Q-API-core-19, D-64.

#### Question

Q-API-core-19 recommends removing the shim from core (stream/shim candidate); DL-62 and planned T-1235 put it in core/shim.

#### Options

- a keep core/shim (DL-62, planned)
- b move to @better-effect/stream/shim

#### Recommended

a (DL-62 is the later decided answer; stream does not exist yet)

#### Safe default

If nobody answers, we build this: a

#### Blocks

- feat(core): @better-effect/core/shim installs AbortController/AbortSignal when missing
- feat(core): Symbol.dispose and Symbol.asyncDispose fallback at the core entry

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (1 statements)

Offsets count characters in the text export of the Drive doc.

- R5 D-64 API-spec questions (Q-API): recommended answers from the API specs part 2 of 4 (codemod … otel) (https://docs.google.com/document/d/10VPzKW0Atb2v6yO8F48a8LbNhUpw43MAmDNTZ9ipc5w/edit), section "Question table", offset 15605, line 47: "| Q-API-core-19 | [core.md] The shim entry covers `AbortController` / `AbortSignal`. Fastly also lacks an asyn"

### D-76 all() rejects with AggregateError of defects, typed loser on the span (D-04, Q-P01-06)

Status: open, asked 2026-12-02 (from the issue plan, T-1600). Source ids: Q-P01-06.

#### Question

When all() sees several defects does it reject with AggregateError, and is a lost typed failure only recorded on the span?

#### Options

- a defect wins, several defects form AggregateError, lost typed failure on span
- b first failure wins

#### Recommended

a

#### Safe default

If nobody answers, we build this: a

#### Blocks

- nothing yet

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (1 statements)

Offsets count characters in the text export of the Drive doc.

- R5 D-04 race, first success, and what all reports when several children end … (https://docs.google.com/document/d/1ioVGm3PNN8okbuRrRe9skyFBVX98RyviMRJ1g71PkII/edit), section "R5 D-04 race, first success, and what all reports when sever", offset 3407, line 33: "The defect (thrown; several defects become one `AggregateError`). With no defect, the first typed failure is r"

### D-77 type-check budget gate multiple and fixture size (Q-P3-13)

Status: open, asked 2026-12-02 (from the issue plan, T-1600). Source ids: Q-P3-13,QG-05,QS-04.

#### Question

Gate at 2x (QS-04, QG-05) or 1.3x, fixture of 500 or 1000 ops?

#### Options

- a 2x gate, 1.3x reported target, 500 ops
- b 1.3x gate
- c 1000 ops

#### Recommended

a

#### Safe default

If nobody answers, we build this: a

#### Blocks

- test: hover and error-message snapshots plus typeperf budget (tsc <= 2x)

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (1 statements)

Offsets count characters in the text export of the Drive doc.

- G6 Quality requirements (phase3) (https://docs.google.com/document/d/1k97-JdxjW7LSQ1Cfnou0bhPs1SPatZPcVZaNvRXCHaQ/edit), section "Open questions", offset 23452, line 232: "| Q-P3-13 | **Partly answered 29 Nov evening:** QG-05 agreed type-checking ≤ 2× plain async. Still open: does "

### D-78 test package extras expectDefect, expectAborted, vitest timeout helper, post-abort cleanup (Q-B-misc02

Status: open, asked 2026-12-02 (from the issue plan, T-1600). Source ids: Q-B-coreconc05-01, D-62, Q-B-coreother04-10, D-62, Q-B-misc02-04, D-62, Q-B-misc02-13, D-62.

#### Question

Does @better-effect/test ship expectDefect/expectAborted or a vitest timeout helper, what is the contract of cleanup after abort, and which clock does traced timing read?

#### Options

- a no extras (use toMatchObject); traced reads op now()
- b ship expectDefect/expectAborted
- c ship a timeout helper

#### Recommended

a (spec assumption stands)

#### Safe default

If nobody answers, we build this: a

#### Blocks

- feat(test): expectOk and expectFailure throw TestAssertionError rendered as a diff

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (4 statements)

Offsets count characters in the text export of the Drive doc.

- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 2 of 3 (http … misc) (https://docs.google.com/document/d/1TakGWA3wyqkv8ZiXpSEGDJQi7WGrzobgdTuNOc68dvM/edit), section "Question table", offset 22388, line 76: "| Q-B-misc02-13 | Besides `expectOk` and `expectFailure` (D-53), does `@better-effect/test` add `expectDefect("
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 1 of 3 (ai … coreother) (https://docs.google.com/document/d/163rSmO8-RKJZ-TPqOiPRAbO0wSGd6okDnnjs_aard84/edit), section "Question table", offset 14367, line 72: "| Q-B-coreconc05-01 | Can cleanup code (`finally`, an async disposer) that runs after the run's signal aborted"
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 1 of 3 (ai … coreother) (https://docs.google.com/document/d/163rSmO8-RKJZ-TPqOiPRAbO0wSGd6okDnnjs_aard84/edit), section "Question table", offset 20334, line 86: "| Q-B-coreother04-10 | Does `traced` take span start and end time from the run's `now()` so `fakeClock` makes "
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 2 of 3 (http … misc) (https://docs.google.com/document/d/1TakGWA3wyqkv8ZiXpSEGDJQi7WGrzobgdTuNOc68dvM/edit), section "Question table", offset 19114, line 67: "| Q-B-misc02-04 | Does `@better-effect/test` ship a helper that ties a vitest test timeout (`ctx.signal`) to t"

### D-79 fakeClock semantics, settle step, pending unit, sleep(0) (Q-API-test-02, Q-API-test-05)

Status: open, asked 2026-12-02 (from the issue plan, T-1600). Source ids: Q-API-test-02, D-64, Q-API-test-05, D-64, Q-API-test-06, D-64.

#### Question

Which settle step (setImmediate today), which unit for pending timers (now() scale today), and does virtual sleep(0) wait for advance?

#### Options

- a keep current behaviour (setImmediate settle, now() scale, sleep(0) waits for advance)
- b settle via microtask turns
- c sleep(0) resolves at once

#### Recommended

a, document

#### Safe default

If nobody answers, we build this: a

#### Blocks

- feat(test): FakeClock.pending becomes a method returning a snapshot

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (3 statements)

Offsets count characters in the text export of the Drive doc.

- R5 D-64 API-spec questions (Q-API): recommended answers from the API specs part 3 of 4 (schedule … test) (https://docs.google.com/document/d/1FrQzhHJSV9pdchO9Z8RkSm2tz-Gs3-6JeafPejTU3oQ/edit), section "Question table", offset 19207, line 60: "| Q-API-test-02 | [test.md] What exactly does a move wait for between steps? | Microtasks drained plus one hos"
- R5 D-64 API-spec questions (Q-API): recommended answers from the API specs part 3 of 4 (schedule … test) (https://docs.google.com/document/d/1FrQzhHJSV9pdchO9Z8RkSm2tz-Gs3-6JeafPejTU3oQ/edit), section "Question table", offset 20190, line 63: "| Q-API-test-05 | [test.md] Unit of `pending` | `monotonic()` readings (offsets from creation) (Otherwise: Wal"
- R5 D-64 API-spec questions (Q-API): recommended answers from the API specs part 3 of 4 (schedule … test) (https://docs.google.com/document/d/1FrQzhHJSV9pdchO9Z8RkSm2tz-Gs3-6JeafPejTU3oQ/edit), section "Question table", offset 20373, line 64: "| Q-API-test-06 | [test.md] `sleep(0)` on the fake | Resolves without a move (Otherwise: Needs `advance(0)`: z"

### D-80 jsonSchema converter behaviour, io side, nesting and standard types (Q-API-schema-04/07, Q-B-schema02-

Status: open, asked 2026-12-02 (from the issue plan, T-1600). Source ids: Q-API-schema-04, D-64, Q-API-schema-07, D-64, Q-B-schema02-01, D-62, Q-B-schema02-02, D-62, Q-B-schema02-03, D-62, Q-B-schema02-04, D-62, Q-B-schema02-05, D-62, Q-B-schema02-06, D-62, Q-B-schema02-07, D-62, Q-B-schema03-05, D-62.

#### Question

jsonSchema pass-through: metadata keys, shared $defs naming, NaN, custom checks, io option default (input), recursion limits, own Standard Schema types, toJsonSchema vs jsonSchema name.

#### Options

- a take recommended: io input default, own Standard Schema types, pass-through
- b emit full converter with naming

#### Recommended

a

#### Safe default

If nobody answers, we build this: a

#### Blocks

- schema encode(schema) on a non-zod validator without codec

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (12 statements)

Offsets count characters in the text export of the Drive doc.

- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 3 of 3 (schema) (https://docs.google.com/document/d/1mgQs_L_nY4WWJWHR-VJC7fXOxCIgLqDq4HmqzvN8V-w/edit), section "Question table", offset 463, line 12: "| Q-B-schema02-01 | Does `toJsonSchema` emit custom metadata keys (for example `x-` extension keys set through"
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 3 of 3 (schema) (https://docs.google.com/document/d/1mgQs_L_nY4WWJWHR-VJC7fXOxCIgLqDq4HmqzvN8V-w/edit), section "Question table", offset 1331, line 14: "| Q-B-schema02-03 | How are shared sub-schemas named in `toJsonSchema` output? Assumed: only schemas passed in"
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 3 of 3 (schema) (https://docs.google.com/document/d/1mgQs_L_nY4WWJWHR-VJC7fXOxCIgLqDq4HmqzvN8V-w/edit), section "Question table", offset 1755, line 15: "| Q-B-schema02-04 | Should the emitted JSON Schema for a number mention NaN and the infinities? Assumed: no (J"
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 3 of 3 (schema) (https://docs.google.com/document/d/1mgQs_L_nY4WWJWHR-VJC7fXOxCIgLqDq4HmqzvN8V-w/edit), section "Question table", offset 2148, line 16: "| Q-B-schema02-05 | What does `toJsonSchema` do for a custom check or custom type it cannot express? Assumed: "
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 3 of 3 (schema) (https://docs.google.com/document/d/1mgQs_L_nY4WWJWHR-VJC7fXOxCIgLqDq4HmqzvN8V-w/edit), section "Question table", offset 2512, line 17: "| Q-B-schema02-06 | Does `toJsonSchema` describe JSON-in-a-string (a string parsed to an object by the validat"
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 3 of 3 (schema) (https://docs.google.com/document/d/1mgQs_L_nY4WWJWHR-VJC7fXOxCIgLqDq4HmqzvN8V-w/edit), section "Question table", offset 2939, line 18: "| Q-B-schema02-07 | Unknown keys on object input: assumed per-schema choice at definition time (`v.object` str"
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 3 of 3 (schema) (https://docs.google.com/document/d/1mgQs_L_nY4WWJWHR-VJC7fXOxCIgLqDq4HmqzvN8V-w/edit), section "Question table", offset 5073, line 23: "| Q-B-schema03-05 | Who owns the multi-schema form `toJsonSchemaDefs({ A, B })` (our wrapper or the validator'"
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 3 of 3 (schema) (https://docs.google.com/document/d/1mgQs_L_nY4WWJWHR-VJC7fXOxCIgLqDq4HmqzvN8V-w/edit), section "Question table", offset 14078, line 41: "| Q-B-schema06-04 | How does `toJsonSchema` treat a value that may be `undefined`? Upstream writes undefined, "
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 3 of 3 (schema) (https://docs.google.com/document/d/1mgQs_L_nY4WWJWHR-VJC7fXOxCIgLqDq4HmqzvN8V-w/edit), section "Question table", offset 976, line 13: "| Q-B-schema02-02 | Which side of a transforming schema does `toJsonSchema` describe? Assumed: the input (wire"
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 3 of 3 (schema) (https://docs.google.com/document/d/1mgQs_L_nY4WWJWHR-VJC7fXOxCIgLqDq4HmqzvN8V-w/edit), section "Question table", offset 8008, line 29: "| Q-B-schema04-06 | When a recursive schema meets input nested far deeper than the stack allows (upstream test"
- R5 D-64 API-spec questions (Q-API): recommended answers from the API specs part 3 of 4 (schedule … test) (https://docs.google.com/document/d/1FrQzhHJSV9pdchO9Z8RkSm2tz-Gs3-6JeafPejTU3oQ/edit), section "Question table", offset 6396, line 26: "| Q-API-schema-04 | [schema.md] Own structural Standard Schema types or a types-only dependency on `@standard-"
- R5 D-64 API-spec questions (Q-API): recommended answers from the API specs part 3 of 4 (schedule … test) (https://docs.google.com/document/d/1FrQzhHJSV9pdchO9Z8RkSm2tz-Gs3-6JeafPejTU3oQ/edit), section "Question table", offset 7347, line 29: "| Q-API-schema-07 | [schema.md] Name and default of the side option of `toJsonSchema`? | `io: 'input' \\| 'out"

### D-81 jsonSchema onDegrade callback and per-converter permissive options table (Q-API-schema-09/11)

Status: open, asked 2026-12-02 (from the issue plan, T-1600). Source ids: Q-API-schema-09, D-64, Q-API-schema-11, D-64.

#### Question

Add an onDegrade callback (today degradation is silent, json-schema.ts:72) and a docs table of per-converter permissive options?

#### Options

- a add onDegrade and docs table
- b keep silent

#### Recommended

a

#### Safe default

If nobody answers, we build this: b keep silent until asked

#### Blocks

- nothing yet

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (2 statements)

Offsets count characters in the text export of the Drive doc.

- R5 D-64 API-spec questions (Q-API): recommended answers from the API specs part 3 of 4 (schedule … test) (https://docs.google.com/document/d/1FrQzhHJSV9pdchO9Z8RkSm2tz-Gs3-6JeafPejTU3oQ/edit), section "Question table", offset 7969, line 31: "| Q-API-schema-09 | [schema.md; related D-33] A thin reader cannot loosen one part of a document. When the con"
- R5 D-64 API-spec questions (Q-API): recommended answers from the API specs part 3 of 4 (schedule … test) (https://docs.google.com/document/d/1FrQzhHJSV9pdchO9Z8RkSm2tz-Gs3-6JeafPejTU3oQ/edit), section "Question table", offset 8717, line 33: "| Q-API-schema-11 | [schema.md] `onDegrade` callback (not in R5)? | Yes: without it a degraded document is sil"

### D-82 keep the experimental subpath name, fix Effect-unstable wording (Q-15, DL-117)

Status: open, asked 2026-12-02 (from the issue plan, T-1600). Source ids: Q-15; DL-117.

#### Question

Keep "experimental" as the subpath name and correct the memory wording about Effect being unstable?

#### Options

- a keep experimental
- b rename

#### Recommended

a

#### Safe default

If nobody answers, we build this: a

#### Blocks

- feat(ai): decision-style AI calls behind an experimental subpath

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (1 statements)

Offsets count characters in the text export of the Drive doc.

- Voice agenda 2026-12-02 (https://docs.google.com/document/d/1QY9-keFYeFYDeHajUEAeKyn0VfJaj-9wIuI11o_366M/edit), section "Q-15 experimental vs unstable", offset 13035, line 295: "**Recommendation.** Keep `experimental` (our own word, the npm habit) and fix the memory line to say "Effect: "

### D-83 ai and schema behaviour-spec questions (Q-B-ai01-*, Q-B-schema04-08, D-62)

Status: open, asked 2026-12-02 (from the issue plan, T-1600). Source ids: Q-B-ai01-02, D-62, Q-B-ai01-03, D-62, Q-B-ai01-04, D-62, Q-B-ai01-06, D-62, Q-B-ai01-09, D-62, Q-B-ai01-10, D-62, Q-B-ai01-12, D-62, Q-B-ai02-02, D-62, Q-B-ai04-01, D-62, Q-B-ai04-02, D-62.

#### Question

Confirm the assumed behaviours of the open behaviour-spec questions for adapter-ai (Q-B-ai01-02..10) and schema (Q-B-schema04-08).

#### Options

- a confirm spec assumptions
- b answer individually

#### Recommended

a

#### Safe default

If nobody answers, we build this: a spec assumptions stand

#### Blocks

- nothing yet

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (17 statements)

Offsets count characters in the text export of the Drive doc.

- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 1 of 3 (ai … coreother) (https://docs.google.com/document/d/163rSmO8-RKJZ-TPqOiPRAbO0wSGd6okDnnjs_aard84/edit), section "Question table", offset 4392, line 40: "| Q-B-ai01-10 | For invalid tool input from the model, is the SDK default (report a tool-error to the model, c"
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 3 of 3 (schema) (https://docs.google.com/document/d/1mgQs_L_nY4WWJWHR-VJC7fXOxCIgLqDq4HmqzvN8V-w/edit), section "Question table", offset 8966, line 31: "| Q-B-schema04-08 | How does `decode` treat holes in a sparse array input (`new Array(2)`) and what do the 'st"
- R5 D-58 @better-effect/adapter-ai surface details (https://docs.google.com/document/d/1ZSC8lH5lOW1D1DE4iWlvd7oQ8MAdo050fPjpTHqHQtg/edit), section "Recommended answers", offset 2767, line 31: "| Q-C07-05 | Who emits GenAI telemetry? | The app registers the SDK's integration; `traced` supplies the paren"
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 1 of 3 (ai … coreother) (https://docs.google.com/document/d/163rSmO8-RKJZ-TPqOiPRAbO0wSGd6okDnnjs_aard84/edit), section "Question table", offset 2204, line 32: "| Q-B-ai01-02 | When the caller aborts, or the SDK stream fails or ends early, must in-flight `opTool` ops see"
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 1 of 3 (ai … coreother) (https://docs.google.com/document/d/163rSmO8-RKJZ-TPqOiPRAbO0wSGd6okDnnjs_aard84/edit), section "Question table", offset 2584, line 33: "| Q-B-ai01-03 | Does `embed([])` short-circuit in the integration (`ok`, empty list, `usage.tokens` undefined,"
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 1 of 3 (ai … coreother) (https://docs.google.com/document/d/163rSmO8-RKJZ-TPqOiPRAbO0wSGd6okDnnjs_aard84/edit), section "Question table", offset 2800, line 34: "| Q-B-ai01-04 | Does `embed` check that the model returned one vector per input and fail with `AiInvalidOutput"
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 1 of 3 (ai … coreother) (https://docs.google.com/document/d/163rSmO8-RKJZ-TPqOiPRAbO0wSGd6okDnnjs_aard84/edit), section "Question table", offset 3294, line 36: "| Q-B-ai01-06 | Is `cause` (and any request data inside it) excluded from `JSON.stringify`, `String` and `util"
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 1 of 3 (ai … coreother) (https://docs.google.com/document/d/163rSmO8-RKJZ-TPqOiPRAbO0wSGd6okDnnjs_aard84/edit), section "Question table", offset 4094, line 39: "| Q-B-ai01-09 | Does the pinned `ai` version have a tool-call concurrency option (`toolCallConcurrency`), or m"
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 1 of 3 (ai … coreother) (https://docs.google.com/document/d/163rSmO8-RKJZ-TPqOiPRAbO0wSGd6okDnnjs_aard84/edit), section "Question table", offset 4922, line 42: "| Q-B-ai01-12 | A tool op returns a value JSON cannot represent (bigint, cycle) or violates `outputSchema`: de"
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 1 of 3 (ai … coreother) (https://docs.google.com/document/d/163rSmO8-RKJZ-TPqOiPRAbO0wSGd6okDnnjs_aard84/edit), section "Question table", offset 5836, line 45: "| Q-B-ai02-02 | Does an `elicit(ctx, { message, schema })` helper ship (decode accepted content with `decode(s"
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 1 of 3 (ai … coreother) (https://docs.google.com/document/d/163rSmO8-RKJZ-TPqOiPRAbO0wSGd6okDnnjs_aard84/edit), section "Question table", offset 11373, line 60: "| Q-B-ai04-01 | Does the SDK hand the tool op the validator output (after a `v.transform`) or the raw JSON fro"
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 1 of 3 (ai … coreother) (https://docs.google.com/document/d/163rSmO8-RKJZ-TPqOiPRAbO0wSGd6okDnnjs_aard84/edit), section "Question table", offset 11645, line 61: "| Q-B-ai04-02 | An op returns `undefined`: does the model get JSON `null` (assumed) or does the call fail? Pla"
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 1 of 3 (ai … coreother) (https://docs.google.com/document/d/163rSmO8-RKJZ-TPqOiPRAbO0wSGd6okDnnjs_aard84/edit), section "Question table", offset 11868, line 62: "| Q-B-ai04-03 | Can an op override the model-facing content from its body (a `ctx.modelOutput(...)`)? Assumed:"
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 1 of 3 (ai … coreother) (https://docs.google.com/document/d/163rSmO8-RKJZ-TPqOiPRAbO0wSGd6okDnnjs_aard84/edit), section "Question table", offset 12651, line 65: "| Q-B-ai04-06 | Is `inputSchema` optional and defaulting to an empty object schema? Assumed: yes. | Not triage"
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 1 of 3 (ai … coreother) (https://docs.google.com/document/d/163rSmO8-RKJZ-TPqOiPRAbO0wSGd6okDnnjs_aard84/edit), section "Question table", offset 12821, line 66: "| Q-B-ai04-07 | With a raw `jsonSchema(...)` input, is the op input typed `unknown` and decoded by the op (ass"
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 1 of 3 (ai … coreother) (https://docs.google.com/document/d/163rSmO8-RKJZ-TPqOiPRAbO0wSGd6okDnnjs_aard84/edit), section "Question table", offset 13010, line 67: "| Q-B-ai04-08 | Does the tool JSON Schema come from the input side of the Standard JSON Schema (assumed), and "
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 1 of 3 (ai … coreother) (https://docs.google.com/document/d/163rSmO8-RKJZ-TPqOiPRAbO0wSGd6okDnnjs_aard84/edit), section "Question table", offset 13307, line 68: "| Q-B-ai04-09 | Does `stream` expose the SDK's `response.messages` promise next to the part stream (assumed), "

### D-84 every own export carries a justification and API review fails otherwise (PT-31, DL-34)

Status: open, asked 2026-12-02 (from the issue plan, T-1600). Source ids: PT-31,DL-34.

#### Question

Enforce native-first by failing API review for an own export without a written justification reason?

#### Options

- a enforce via a tools check
- b guideline only

#### Recommended

a

#### Safe default

If nobody answers, we build this: b guideline only

#### Blocks

- nothing yet

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (1 statements)

Offsets count characters in the text export of the Drive doc.

- G8 Platform conventions (QG-14) (https://docs.google.com/document/d/1JaVxc0dxXfINFhnYS5tM9sqgzNq1sjjL34t9sv4DiTE/edit), section "6. Best practices", offset 6407, line 47: "14. **"Native first" needs a written reason per export, or it decays.** Each of our own exports should carry t"

### D-85 runtime floor Node >= 24, React Native (Hermes) unsupported (D-13)

Status: open, asked 2026-12-02 (from the issue plan, T-1600). Source ids: D-13, Q-C37-02.

#### Question

Declare Node >= 24 as the floor and React Native/Hermes unsupported?

#### Options

- a yes, state it in docs and engines
- b lower floor
- c support Hermes

#### Recommended

a

#### Safe default

If nobody answers, we build this: a

#### Blocks

- nothing yet

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (2 statements)

Offsets count characters in the text export of the Drive doc.

- R5 D-13 Runtime floor (C-02) (https://docs.google.com/document/d/1bJN3_KluvXX4vytduzt-ut6gZur4h6E36ZnwHgq48Ms/edit), section "R5 D-13 Runtime floor (C-02)", offset 3710, line 35: "No. Not in C-02; documented as unsupported, may work where the platform features exist."
- R5 Order of discussion (https://docs.google.com/document/d/1d9EW1m9Y6GIgc_i0DwZjgDhsM3UYyfaYaq1UAoRPQ04/edit), section "Order table", offset 851, line 14: "| 3 | D-13 Runtime floor (C-02) | A verified contradiction between C-02 and C-09/CC-05; fixes snippets, CI mat"

### D-86 retry default bounded times 3 when none given (Q-API-schedule-01, CC-06)

Status: open, asked 2026-12-02 (from the issue plan, T-1600). Source ids: Q-API-schedule-01, D-64.

#### Question

retry without times/policy is unbounded today (retry.ts); default to times 3?

#### Options

- a default times 3
- b require explicit times
- c keep unbounded

#### Recommended

a

#### Safe default

If nobody answers, we build this: a

#### Blocks

- nothing yet

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (1 statements)

Offsets count characters in the text export of the Drive doc.

- R5 D-64 API-spec questions (Q-API): recommended answers from the API specs part 3 of 4 (schedule … test) (https://docs.google.com/document/d/1FrQzhHJSV9pdchO9Z8RkSm2tz-Gs3-6JeafPejTU3oQ/edit), section "Question table", offset 523, line 12: "| Q-API-schedule-01 | [schedule.md] Defaults of `retry`. Decided: no spacing unless `delay` or `policy` is giv"

### D-87 schedule policy rules, onAttempt aborted event and numbering, fallback lazy deps (D-52)

Status: open, asked 2026-12-02 (from the issue plan, T-1600). Source ids: Q-B-coreother02-07, Q-B-coreother02-08, Q-B-coreother02-09, Q-P03-06, Q-U-P02-40.

#### Question

Does onAttempt report a distinct aborted event with one end event per attempt, is Policy generic with no every, how are attempts numbered, and does fallback resolve deps lazily?

#### Options

- a distinct aborted event, one end event per attempt, 1-based numbering, lazy fallback deps
- b no aborted event

#### Recommended

a

#### Safe default

If nobody answers, we build this: a

#### Blocks

- feat(schedule): Policy reads one PolicyInfo; onAttempt gets AttemptEvent
- feat(schedule): fallback(op, steps, options) tries ordered alternatives

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (5 statements)

Offsets count characters in the text export of the Drive doc.

- R5 D-52 @better-effect/schedule details: policy typing, repeat, fallback, … (https://docs.google.com/document/d/1kLwTv42bxCvqpA_LV-XOU38uiOCPAfXBWIoZ5iTkeqQ/edit), section "Questions table", offset 4026, line 39: "| Q-B-coreother02-09 | What does `onAttempt` report on abort? | A distinct `aborted` event; exactly one end ev"
- R5 D-52 @better-effect/schedule details: policy typing, repeat, fallback, … (https://docs.google.com/document/d/1kLwTv42bxCvqpA_LV-XOU38uiOCPAfXBWIoZ5iTkeqQ/edit), section "Questions table", offset 2898, line 29: "| Q-P03-06 | Generic `Policy<E, A>`? | Yes, inferred from the op. |"
- R5 D-52 @better-effect/schedule details: policy typing, repeat, fallback, … (https://docs.google.com/document/d/1kLwTv42bxCvqpA_LV-XOU38uiOCPAfXBWIoZ5iTkeqQ/edit), section "Questions table", offset 3159, line 32: "| Q-U-P02-40 | Aligned cadence `every: ms`? | No option; a custom policy reads `info.startedAt`. |"
- R5 D-52 @better-effect/schedule details: policy typing, repeat, fallback, … (https://docs.google.com/document/d/1kLwTv42bxCvqpA_LV-XOU38uiOCPAfXBWIoZ5iTkeqQ/edit), section "Questions table", offset 3750, line 37: "| Q-B-coreother02-07 | `onAttempt` fields `attempt`, `step`, `stepAttempt`? | Yes, all three, same numbering b"
- R5 D-52 @better-effect/schedule details: policy typing, repeat, fallback, … (https://docs.google.com/document/d/1kLwTv42bxCvqpA_LV-XOU38uiOCPAfXBWIoZ5iTkeqQ/edit), section "Questions table", offset 3867, line 38: "| Q-B-coreother02-08 | May a `fallback` step build its deps lazily, and what if that fails? | Yes; a failed fa"

### D-88 markTheOpIdempotent unfillable rest argument (Q-API-schedule-09)

Status: open, asked 2026-12-02 (from the issue plan, T-1600). Source ids: Q-API-schedule-09, D-64.

#### Question

How is the unfillable rest argument of markTheOpIdempotent handled?

#### Options

- a take recommended answer in D-64
- b drop the rest argument

#### Recommended

a

#### Safe default

If nobody answers, we build this: a

#### Blocks

- nothing yet

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (1 statements)

Offsets count characters in the text export of the Drive doc.

- R5 D-64 API-spec questions (Q-API): recommended answers from the API specs part 3 of 4 (schedule … test) (https://docs.google.com/document/d/1FrQzhHJSV9pdchO9Z8RkSm2tz-Gs3-6JeafPejTU3oQ/edit), section "Question table", offset 3168, line 20: "| Q-API-schedule-09 | [schedule.md] How does the DL-48 guard report a missing `idempotent` marker? An intersec"

### D-89 wire two-parameter factory guess and no-two-arg-dep-value (Q-22, D-36, D-40)

Status: open, asked 2026-12-02 (from the issue plan, T-1600). Source ids: Q-22; D-40; D-36.

#### Question

Does wire guess a two-parameter factory is an op, given D-36 (no brand), and does lint get no-two-arg-dep-value?

#### Options

- a no guess, explicit one-object shape; lint rule
- b keep the guess

#### Recommended

a

#### Safe default

If nobody answers, we build this: a

#### Blocks

- S4-06 D-36 one-object call shape op({deps,signal,now,sleep,random})

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (1 statements)

Offsets count characters in the text export of the Drive doc.

- Voice agenda 2026-12-02 (https://docs.google.com/document/d/1QY9-keFYeFYDeHajUEAeKyn0VfJaj-9wIuI11o_366M/edit), section "Q-22 wire op detection", offset 17316, line 409: "**Question.** `wire` treats a factory result as an op when it is a function with two declared parameters. D-36"

### D-90 no stale-while-revalidate for store-backed memo in 1.0 (Q-API-cache-07, D-64)

Status: open, asked 2026-12-02 (from the issue plan, T-1600). Source ids: Q-API-cache-07, D-64, Q-B-coreother04-05, D-62.

#### Question

Ship staleWhileRevalidate in 1.0? Detached refresh needs an owner (D-05).

#### Options

- a not in 1.0
- b ship with detached refresh owner

#### Recommended

a

#### Safe default

If nobody answers, we build this: a

#### Blocks

- nothing yet

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (2 statements)

Offsets count characters in the text export of the Drive doc.

- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 1 of 3 (ai … coreother) (https://docs.google.com/document/d/163rSmO8-RKJZ-TPqOiPRAbO0wSGd6okDnnjs_aard84/edit), section "Question table", offset 18348, line 81: "| Q-B-coreother04-05 | Does a store-backed `memo` (Q-C11-03) support stale-while-revalidate (`staleWhileRevali"
- R5 D-64 API-spec questions (Q-API): recommended answers from the API specs part 1 of 4 (adapter-fastify … cache) (https://docs.google.com/document/d/16bvoopwkJLFHZRtPpgldC4xQUrcpJC5uL-gvcsPoTlM/edit), section "Question table", offset 20499, line 88: "| Q-API-cache-07 | [cache.md; related D-05] Stale-while-revalidate with the store (Q-B-coreother04-05)? | Not "

### D-91 adapter-node options and signal list (Q-API-adapter-node-01..03, D-64)

Status: open, asked 2026-12-02 (from the issue plan, T-1600). Source ids: Q-API-adapter-node-01, D-64, Q-API-adapter-node-01,DL-55,Q-P3-11, Q-API-adapter-node-02, D-64, Q-API-adapter-node-03, D-64, Q-API-adapter-node-03..06,08, Q-API-adapter-node-04, D-64, Q-API-adapter-node-05, D-64, Q-API-adapter-node-06, D-64, Q-API-adapter-node-07, D-64, Q-API-adapter-node-08, D-64.

#### Question

Option shape { exitCode, report, onExit, exitTimeoutMs, signals }, signals default SIGINT/SIGTERM with SIGHUP/SIGQUIT/SIGBREAK allowed, and plain spawn/execFile instead of a helper.

#### Options

- a take recommended
- b answer individually

#### Recommended

a

#### Safe default

If nobody answers, we build this: a

#### Blocks

- feat(adapter-node): runMain maps exit codes through an edge exitCode callback

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (10 statements)

Offsets count characters in the text export of the Drive doc.

- R5 D-64 API-spec questions (Q-API): recommended answers from the API specs part 1 of 4 (adapter-fastify … cache) (https://docs.google.com/document/d/16bvoopwkJLFHZRtPpgldC4xQUrcpJC5uL-gvcsPoTlM/edit), section "Question table", offset 6045, line 43: "| Q-API-adapter-node-01 | [adapter-node.md; related D-25] P03's unnumbered item: names of the `runMain` option"
- R5 D-64 API-spec questions (Q-API): recommended answers from the API specs part 1 of 4 (adapter-fastify … cache) (https://docs.google.com/document/d/16bvoopwkJLFHZRtPpgldC4xQUrcpJC5uL-gvcsPoTlM/edit), section "Question table", offset 6693, line 44: "| Q-API-adapter-node-02 | [adapter-node.md] Export budget of a runtime integration | 1 entry function + 1 name"
- R5 D-64 API-spec questions (Q-API): recommended answers from the API specs part 1 of 4 (adapter-fastify … cache) (https://docs.google.com/document/d/16bvoopwkJLFHZRtPpgldC4xQUrcpJC5uL-gvcsPoTlM/edit), section "Question table", offset 7129, line 46: "| Q-API-adapter-node-04 | [adapter-node.md] What does a second signal do? | Ends the process at once with 128 "
- R5 D-64 API-spec questions (Q-API): recommended answers from the API specs part 1 of 4 (adapter-fastify … cache) (https://docs.google.com/document/d/16bvoopwkJLFHZRtPpgldC4xQUrcpJC5uL-gvcsPoTlM/edit), section "Question table", offset 7362, line 47: "| Q-API-adapter-node-05 | [adapter-node.md] Does `runMain` dispose the deps, and does a disposal error change "
- R5 D-64 API-spec questions (Q-API): recommended answers from the API specs part 1 of 4 (adapter-fastify … cache) (https://docs.google.com/document/d/16bvoopwkJLFHZRtPpgldC4xQUrcpJC5uL-gvcsPoTlM/edit), section "Question table", offset 7654, line 48: "| Q-API-adapter-node-06 | [adapter-node.md] Call `process.exit` after teardown? | No: set `process.exitCode`, "
- R5 D-64 API-spec questions (Q-API): recommended answers from the API specs part 1 of 4 (adapter-fastify … cache) (https://docs.google.com/document/d/16bvoopwkJLFHZRtPpgldC4xQUrcpJC5uL-gvcsPoTlM/edit), section "Question table", offset 8159, line 50: "| Q-API-adapter-node-08 | [adapter-node.md] Abort reason after a signal | `DOMException` `AbortError` with the"
- Recipes plan (DL-05, airlocks) part 3 of 3 (https://docs.google.com/document/d/1XR4NlbbGl3TVaxR89AD1nWO7ArKDlUkFTVgaRyw0FDE/edit), section "6.3", offset 12396, line 88: "| adapter-node-01 | recipe | Option names of the process-main recipe (`exitCode`, `report`, `onShutdown`, `exi"
- Recipes plan (DL-05, airlocks) part 3 of 3 (https://docs.google.com/document/d/1XR4NlbbGl3TVaxR89AD1nWO7ArKDlUkFTVgaRyw0FDE/edit), section "6.3", offset 12708, line 90: "| adapter-node-03 to -06, -08 | recipe | Configurable signals; second signal; dispose deps and code on disposa"
- R5 D-64 API-spec questions (Q-API): recommended answers from the API specs part 1 of 4 (adapter-fastify … cache) (https://docs.google.com/document/d/16bvoopwkJLFHZRtPpgldC4xQUrcpJC5uL-gvcsPoTlM/edit), section "Question table", offset 6950, line 45: "| Q-API-adapter-node-03 | [adapter-node.md] Configurable signal list? | Yes, `signals` (default SIGINT, SIGTER"
- R5 D-64 API-spec questions (Q-API): recommended answers from the API specs part 1 of 4 (adapter-fastify … cache) (https://docs.google.com/document/d/16bvoopwkJLFHZRtPpgldC4xQUrcpJC5uL-gvcsPoTlM/edit), section "Question table", offset 7897, line 49: "| Q-API-adapter-node-07 | [adapter-node.md] Q-C30-01 sub-question: a helper process for spawning (upstream pro"

### D-92 ai package API answers and failure tags (D-58, Q-API-ai-01..16)

Status: open, asked 2026-12-02 (from the issue plan, T-1600). Source ids: D-58, D-58,Q-C07-03,Q-C07-04,Q-C07-05,Q-C07-06,Q-C04-02, Q-31; D-58, Q-API-ai-01, D-64, Q-API-ai-02, D-64, Q-API-ai-02..08,13..15, Q-API-ai-03, D-64, Q-API-ai-04, D-64, Q-API-ai-05, D-64, Q-API-ai-06, D-64.

#### Question

Eight adapter-ai failure tags, AiContentFilter construction, SDK timeout option, needsApproval, rendered tool failure, opTool and MCP registration check.

#### Options

- a take recommended answers (D-64)
- b answer individually

#### Recommended

a

#### Safe default

If nobody answers, we build this: a

#### Blocks

- feat(ai): decision-style AI calls behind an experimental subpath

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (21 statements)

Offsets count characters in the text export of the Drive doc.

- R5 D-64 API-spec questions (Q-API): recommended answers from the API specs part 1 of 4 (adapter-fastify … cache) (https://docs.google.com/document/d/16bvoopwkJLFHZRtPpgldC4xQUrcpJC5uL-gvcsPoTlM/edit), section "Question table", offset 13821, line 66: "| Q-API-ai-03 | [adapter-ai.md] `AiContentFiltered` is never produced from an HTTP status alone (providers rep"
- R5 D-64 API-spec questions (Q-API): recommended answers from the API specs part 1 of 4 (adapter-fastify … cache) (https://docs.google.com/document/d/16bvoopwkJLFHZRtPpgldC4xQUrcpJC5uL-gvcsPoTlM/edit), section "Question table", offset 17409, line 78: "| Q-API-ai-16 | [adapter-ai.md] The MCP SDK 2.4.0 accepts a non-object input schema at registration and breaks"
- R5 D-58 @better-effect/adapter-ai surface details (https://docs.google.com/document/d/1ZSC8lH5lOW1D1DE4iWlvd7oQ8MAdo050fPjpTHqHQtg/edit), section "Recommended answers", offset 2444, line 29: "| Q-C07-03 | `AiFailure` tag set and classifier? | The eight tags; finish reasons stay values; `maxRetries: 0`"
- R5 D-58 @better-effect/adapter-ai surface details (https://docs.google.com/document/d/1ZSC8lH5lOW1D1DE4iWlvd7oQ8MAdo050fPjpTHqHQtg/edit), section "Recommended answers", offset 2882, line 32: "| Q-C07-06 | Conversation state? | Nothing ships; an array plus the app's key-value port. |"
- R5 D-58 @better-effect/adapter-ai surface details (https://docs.google.com/document/d/1ZSC8lH5lOW1D1DE4iWlvd7oQ8MAdo050fPjpTHqHQtg/edit), section "Recommended answers", offset 2974, line 33: "| Q-C04-02 | Provider-defined tools: opaque or hidden? | Passed through unchanged. |"
- R5 Index (https://docs.google.com/document/d/10gXGVoTNIFsBSybjWbqoKZeu1d_cUYmziC1cwm1Wx5g/edit), section "Decisions table", offset 15590, line 92: "| D-58 |  | @better-effect/adapter-ai surface details | open | a: Confirm the eight failure tags and a replace"
- R5 D-64 API-spec questions (Q-API): recommended answers from the API specs part 1 of 4 (adapter-fastify … cache) (https://docs.google.com/document/d/16bvoopwkJLFHZRtPpgldC4xQUrcpJC5uL-gvcsPoTlM/edit), section "Question table", offset 13100, line 64: "| Q-API-ai-01 | [adapter-ai.md; related D-14, D-26] Export budget: how is R5's "six exports" counted when `AiF"
- R5 D-64 API-spec questions (Q-API): recommended answers from the API specs part 1 of 4 (adapter-fastify … cache) (https://docs.google.com/document/d/16bvoopwkJLFHZRtPpgldC4xQUrcpJC5uL-gvcsPoTlM/edit), section "Question table", offset 13500, line 65: "| Q-API-ai-02 | [adapter-ai.md] Should `toAiFailure` classify errors of a provider's own SDK that carry a nume"
- R5 D-64 API-spec questions (Q-API): recommended answers from the API specs part 1 of 4 (adapter-fastify … cache) (https://docs.google.com/document/d/16bvoopwkJLFHZRtPpgldC4xQUrcpJC5uL-gvcsPoTlM/edit), section "Question table", offset 15723, line 72: "| Q-API-ai-09 | [adapter-ai.md] Provider tools with a local handler: an `opExecute` helper or the spread form "
- R5 D-64 API-spec questions (Q-API): recommended answers from the API specs part 1 of 4 (adapter-fastify … cache) (https://docs.google.com/document/d/16bvoopwkJLFHZRtPpgldC4xQUrcpJC5uL-gvcsPoTlM/edit), section "Question table", offset 16794, line 75: "| Q-API-ai-13 | [adapter-ai.md] How does tool-call information reach the tool op? | As the factory's second ar"
- R5 D-64 API-spec questions (Q-API): recommended answers from the API specs part 1 of 4 (adapter-fastify … cache) (https://docs.google.com/document/d/16bvoopwkJLFHZRtPpgldC4xQUrcpJC5uL-gvcsPoTlM/edit), section "Question table", offset 17225, line 77: "| Q-API-ai-15 | [adapter-ai.md] What does `embed` return? | `{ embeddings, usage }` (B-ai-01); re-spell C07:82"
- Recipes plan (DL-05, airlocks) part 3 of 3 (https://docs.google.com/document/d/1XR4NlbbGl3TVaxR89AD1nWO7ArKDlUkFTVgaRyw0FDE/edit), section "6.3", offset 13646, line 96: "| ai-02 to -08, -13 to -15 | recipe | Provider SDK errors by status; `AiContentFiltered` source; "first part" "
- Recipes plan (DL-05, airlocks) part 3 of 3 (https://docs.google.com/document/d/1XR4NlbbGl3TVaxR89AD1nWO7ArKDlUkFTVgaRyw0FDE/edit), section "6.3", offset 13955, line 97: "| ai-09 | recipe (export part moot) | Provider tools with a local handler: spread form (an `opExecute` helper "
- Recipes plan (DL-05, airlocks) part 3 of 3 (https://docs.google.com/document/d/1XR4NlbbGl3TVaxR89AD1nWO7ArKDlUkFTVgaRyw0FDE/edit), section "6.2", offset 10103, line 63: "| D-58 AI surface | **Changed:** no package; Q-API-ai-01 closed. Still open as recipe content: eight tags and "
- Voice agenda 2026-12-02 (https://docs.google.com/document/d/1QY9-keFYeFYDeHajUEAeKyn0VfJaj-9wIuI11o_366M/edit), section "Q-31 D-51..D-64", offset 24107, line 566: "- D-58 AI recipe: eight failure names, replaceable classifier."
- R5 D-64 API-spec questions (Q-API): recommended answers from the API specs part 1 of 4 (adapter-fastify … cache) (https://docs.google.com/document/d/16bvoopwkJLFHZRtPpgldC4xQUrcpJC5uL-gvcsPoTlM/edit), section "Question table", offset 14157, line 67: "| Q-API-ai-04 | [adapter-ai.md] What is the "first part" of Q-B-ai01-01 (a stream fails typed before it)? | Th"
- R5 D-64 API-spec questions (Q-API): recommended answers from the API specs part 1 of 4 (adapter-fastify … cache) (https://docs.google.com/document/d/16bvoopwkJLFHZRtPpgldC4xQUrcpJC5uL-gvcsPoTlM/edit), section "Question table", offset 14441, line 68: "| Q-API-ai-05 | [adapter-ai.md] Does the SDK's `timeout` option (total, step, chunk, tool) stay in the options"
- R5 D-64 API-spec questions (Q-API): recommended answers from the API specs part 1 of 4 (adapter-fastify … cache) (https://docs.google.com/document/d/16bvoopwkJLFHZRtPpgldC4xQUrcpJC5uL-gvcsPoTlM/edit), section "Question table", offset 14714, line 69: "| Q-API-ai-06 | [adapter-ai.md] `ai` 7 deprecates `needsApproval` (and `title`) on tools in favour of the call"
- R5 D-64 API-spec questions (Q-API): recommended answers from the API specs part 1 of 4 (adapter-fastify … cache) (https://docs.google.com/document/d/16bvoopwkJLFHZRtPpgldC4xQUrcpJC5uL-gvcsPoTlM/edit), section "Question table", offset 15089, line 70: "| Q-API-ai-07 | [adapter-ai.md] Shape of a rendered tool failure in `toolResults[i].output`? | `{ kind: 'failu"
- R5 D-64 API-spec questions (Q-API): recommended answers from the API specs part 1 of 4 (adapter-fastify … cache) (https://docs.google.com/document/d/16bvoopwkJLFHZRtPpgldC4xQUrcpJC5uL-gvcsPoTlM/edit), section "Question table", offset 15375, line 71: "| Q-API-ai-08 | [adapter-ai.md] `opTool` used with the SDK directly (not through `generate` / `stream`) cannot"
- R5 D-64 API-spec questions (Q-API): recommended answers from the API specs part 1 of 4 (adapter-fastify … cache) (https://docs.google.com/document/d/16bvoopwkJLFHZRtPpgldC4xQUrcpJC5uL-gvcsPoTlM/edit), section "Question table", offset 17052, line 76: "| Q-API-ai-14 | [adapter-ai.md] What does `stream` return? | The part stream with a `responseMessages` promise"

### D-93 sql answers, COMMIT abort, CommitOutcomeUnknown, failure classes (D-57, Q-API-sql-*, Q-12)

Status: open, asked 2026-12-02 (from the issue plan, T-1600). Source ids: D-14, D-57, D-57, D-57,Q-C29-01,Q-C29-02,Q-C36-01,Q-C36-02,Q-C36-03,Q-B-coreother03-01,Q-P3-19, Q-12; DL-92; D-57, Q-API-drizzle-01, D-64, Q-API-drizzle-02, D-64, Q-API-drizzle-03, D-64, Q-API-kysely-01, D-64, Q-API-kysely-01,02,Q-API-drizzle-01..03, Q-API-kysely-02, D-64.

#### Question

Check signal before COMMIT (aborted gives ROLLBACK); typed CommitOutcomeUnknown never retried; failure classes in a shared source module; transaction body is an op only; failure code/cause fields; time option for timed stream operators (Q-API-stream-02).

#### Options

- a take recommended answers
- b answer individually

#### Recommended

a

#### Safe default

If nobody answers, we build this: a

#### Blocks

- feat(sql): toDbFailure(cause) with seven flat tags, no transaction for sync-only drivers

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (29 statements)

Offsets count characters in the text export of the Drive doc.

- R5 D-64 API-spec questions (Q-API): recommended answers from the API specs part 3 of 4 (schedule … test) (https://docs.google.com/document/d/1FrQzhHJSV9pdchO9Z8RkSm2tz-Gs3-6JeafPejTU3oQ/edit), section "Question table", offset 10874, line 39: "| Q-API-sql-06 | [adapter-sql-common.md] Abort around COMMIT: commit a body that returned after the caller abo"
- R5 D-57 SQL integrations: helpers, error classifier, edge cases (https://docs.google.com/document/d/1C3W2ZW1Vzz-NFqfumdvKgzQ_-Qz4xIcu-wO47yQbq9U/edit), section "Recommended answers", offset 1135, line 19: "| a (recommended) | Each SQL integration ships `transaction`, `query` and a small classifier"
- R5 Index (https://docs.google.com/document/d/10gXGVoTNIFsBSybjWbqoKZeu1d_cUYmziC1cwm1Wx5g/edit), section "Decisions table", offset 15369, line 91: "| D-57 |  | SQL integrations: helpers, error classifier, edge cases | open | a: Each SQL integration ships tra"
- R5 D-64 API-spec questions (Q-API): recommended answers from the API specs part 3 of 4 (schedule … test) (https://docs.google.com/document/d/1FrQzhHJSV9pdchO9Z8RkSm2tz-Gs3-6JeafPejTU3oQ/edit), section "Question table", offset 11303, line 40: "| Q-API-sql-07 | [adapter-sql-common.md] Fixed dep key `db`, or a `key` option for a second database? | Fixed "
- R5 D-64 API-spec questions (Q-API): recommended answers from the API specs part 3 of 4 (schedule … test) (https://docs.google.com/document/d/1FrQzhHJSV9pdchO9Z8RkSm2tz-Gs3-6JeafPejTU3oQ/edit), section "Question table", offset 13065, line 45: "| Q-API-sql-12 | [adapter-sql-common.md] `query`'s builder type when there is no contextual type | Inferred fr"
- R5 D-64 API-spec questions (Q-API): recommended answers from the API specs part 3 of 4 (schedule … test) (https://docs.google.com/document/d/1FrQzhHJSV9pdchO9Z8RkSm2tz-Gs3-6JeafPejTU3oQ/edit), section "Question table", offset 14144, line 48: "| Q-API-sql-15 | [adapter-sql-common.md; related D-57] `ConnectionFailed` at COMMIT has an unknown outcome: se"
- Voice agenda 2026-12-02 (https://docs.google.com/document/d/1QY9-keFYeFYDeHajUEAeKyn0VfJaj-9wIuI11o_366M/edit), section "Q-12 connection error during COMMIT", offset 10926, line 236: "**Question.** Effect marks connection errors retryable but warns against retrying them around COMMIT. What doe"
- R5 D-64 API-spec questions (Q-API): recommended answers from the API specs part 2 of 4 (codemod … otel) (https://docs.google.com/document/d/10VPzKW0Atb2v6yO8F48a8LbNhUpw43MAmDNTZ9ipc5w/edit), section "Question table", offset 16597, line 49: "| Q-API-drizzle-01 | [adapter-drizzle.md] Minimum drizzle-orm version | 0.44 (`DrizzleQueryError` wrapper with"
- R5 D-64 API-spec questions (Q-API): recommended answers from the API specs part 2 of 4 (codemod … otel) (https://docs.google.com/document/d/10VPzKW0Atb2v6yO8F48a8LbNhUpw43MAmDNTZ9ipc5w/edit), section "Question table", offset 16875, line 50: "| Q-API-drizzle-02 | [adapter-drizzle.md] MySQL `readOnly` without `isolation`: Drizzle's MySQL config type re"
- R5 D-64 API-spec questions (Q-API): recommended answers from the API specs part 2 of 4 (codemod … otel) (https://docs.google.com/document/d/10VPzKW0Atb2v6yO8F48a8LbNhUpw43MAmDNTZ9ipc5w/edit), section "Question table", offset 17142, line 51: "| Q-API-drizzle-03 | [adapter-drizzle.md] Drizzle 1.0 (beta) moves validators into `drizzle-orm/valibot` and c"
- R5 D-64 API-spec questions (Q-API): recommended answers from the API specs part 2 of 4 (codemod … otel) (https://docs.google.com/document/d/10VPzKW0Atb2v6yO8F48a8LbNhUpw43MAmDNTZ9ipc5w/edit), section "Question table", offset 17382, line 52: "| Q-API-kysely-01 | [adapter-kysely.md] Minimum Kysely version | 0.29 (signal on queries and on `connection()."
- R5 D-64 API-spec questions (Q-API): recommended answers from the API specs part 2 of 4 (codemod … otel) (https://docs.google.com/document/d/10VPzKW0Atb2v6yO8F48a8LbNhUpw43MAmDNTZ9ipc5w/edit), section "Question table", offset 17696, line 53: "| Q-API-kysely-02 | [adapter-kysely.md] Expose the guarded handle's controlled-transaction methods (`commit`, "
- R5 D-64 API-spec questions (Q-API): recommended answers from the API specs part 3 of 4 (schedule … test) (https://docs.google.com/document/d/1FrQzhHJSV9pdchO9Z8RkSm2tz-Gs3-6JeafPejTU3oQ/edit), section "Question table", offset 9372, line 35: "| Q-API-sql-02 | [adapter-sql-common.md] Drizzle wraps driver errors in `DrizzleQueryError` (query text and pa"
- R5 D-64 API-spec questions (Q-API): recommended answers from the API specs part 3 of 4 (schedule … test) (https://docs.google.com/document/d/1FrQzhHJSV9pdchO9Z8RkSm2tz-Gs3-6JeafPejTU3oQ/edit), section "Question table", offset 9715, line 36: "| Q-API-sql-03 | [adapter-sql-common.md] SQLite primary-key violations (1555): `UniqueViolation` or `Constrain"
- R5 D-64 API-spec questions (Q-API): recommended answers from the API specs part 3 of 4 (schedule … test) (https://docs.google.com/document/d/1FrQzhHJSV9pdchO9Z8RkSm2tz-Gs3-6JeafPejTU3oQ/edit), section "Question table", offset 10047, line 37: "| Q-API-sql-04 | [adapter-sql-common.md] Which driver families does the classifier know, and may it read messa"
- R5 D-64 API-spec questions (Q-API): recommended answers from the API specs part 3 of 4 (schedule … test) (https://docs.google.com/document/d/1FrQzhHJSV9pdchO9Z8RkSm2tz-Gs3-6JeafPejTU3oQ/edit), section "Question table", offset 11542, line 41: "| Q-API-sql-08 | [adapter-sql-common.md] Drizzle: reject at compile time a `db` type that a transaction object"
- R5 D-64 API-spec questions (Q-API): recommended answers from the API specs part 3 of 4 (schedule … test) (https://docs.google.com/document/d/1FrQzhHJSV9pdchO9Z8RkSm2tz-Gs3-6JeafPejTU3oQ/edit), section "Question table", offset 11893, line 42: "| Q-API-sql-09 | [adapter-sql-common.md] Kysely: a `Transaction` created outside the integration (`db.transact"
- R5 D-64 API-spec questions (Q-API): recommended answers from the API specs part 3 of 4 (schedule … test) (https://docs.google.com/document/d/1FrQzhHJSV9pdchO9Z8RkSm2tz-Gs3-6JeafPejTU3oQ/edit), section "Question table", offset 12273, line 43: "| Q-API-sql-10 | [adapter-sql-common.md; related D-57] Does `query` classify every rejection (also a `TypeErro"
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 2 of 3 (http … misc) (https://docs.google.com/document/d/1TakGWA3wyqkv8ZiXpSEGDJQi7WGrzobgdTuNOc68dvM/edit), section "Question table", offset 19934, line 69: "| Q-B-misc02-06 | Kysely has no signal for waiting on the pool: does `transaction(body, { signal })` race the "
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 2 of 3 (http … misc) (https://docs.google.com/document/d/1TakGWA3wyqkv8ZiXpSEGDJQi7WGrzobgdTuNOc68dvM/edit), section "Question table", offset 21034, line 72: "| Q-B-misc02-09 | Are concurrent nested `transaction` calls inside one parent run one at a time on the shared "
- Recipes plan (DL-05, airlocks) part 3 of 3 (https://docs.google.com/document/d/1XR4NlbbGl3TVaxR89AD1nWO7ArKDlUkFTVgaRyw0FDE/edit), section "6.3", offset 14495, line 102: "| sql-02 to -13, -15 | recipe | Unwrap `DrizzleQueryError`; SQLite 1555 → `UniqueViolation`; known driver fami"
- G1 Requirements, quality goals and constraints part 1 of 3 (1.1 Requirements overview … Capability parity) (https://docs.google.com/document/d/1C4OShELecFq-4UBkZ5dkgTrrDEP9nbvspn-KLQ07n08/edit), section "Capability parity (Effect v4 → better-effect)", offset 10313, line 45: "Open as recipe content: the tag set and edge cases (Q-C29-02, Q-C36-01..03, D-57), statement- vs transaction-l"
- VOICE-DECISIONS-2026-11-29 part 3 of 3 (https://docs.google.com/document/d/1Yt4kmqSdQTZny9jxSljXtAkAztEuF2IZaHwl3ZQbVA8/edit), section "11.5", offset 18094, line 80: "(5) Effect's SQL `ConnectionError` is marked retryable, yet Effect's own guidance warns against retrying it ar"
- Recipes plan (DL-05, airlocks) part 3 of 3 (https://docs.google.com/document/d/1XR4NlbbGl3TVaxR89AD1nWO7ArKDlUkFTVgaRyw0FDE/edit), section "6.3", offset 15089, line 105: "| kysely-01, -02; drizzle-01 to -03 | recipe | Minimum versions (now: the pinned versions of the recipe tests)"
- Recipes plan (DL-05, airlocks) part 3 of 3 (https://docs.google.com/document/d/1XR4NlbbGl3TVaxR89AD1nWO7ArKDlUkFTVgaRyw0FDE/edit), section "6.2", offset 9746, line 62: "| D-57 SQL | **Changed (DL-16, DL-05):** package surface gone; Q-C29-01 closed (recipe). Still open as recipe "
- R5 D-64 API-spec questions (Q-API): recommended answers from the API specs part 3 of 4 (schedule … test) (https://docs.google.com/document/d/1FrQzhHJSV9pdchO9Z8RkSm2tz-Gs3-6JeafPejTU3oQ/edit), section "Question table", offset 8965, line 34: "| Q-API-sql-01 | [adapter-sql-common.md] Where do the seven failure classes live? | In a shared source module "
- R5 D-64 API-spec questions (Q-API): recommended answers from the API specs part 3 of 4 (schedule … test) (https://docs.google.com/document/d/1FrQzhHJSV9pdchO9Z8RkSm2tz-Gs3-6JeafPejTU3oQ/edit), section "Question table", offset 13337, line 46: "| Q-API-sql-13 | [adapter-sql-common.md] Transaction body as an op only, or also a plain async function `(db, "
- R5 D-64 API-spec questions (Q-API): recommended answers from the API specs part 3 of 4 (schedule … test) (https://docs.google.com/document/d/1FrQzhHJSV9pdchO9Z8RkSm2tz-Gs3-6JeafPejTU3oQ/edit), section "Question table", offset 10485, line 38: "| Q-API-sql-05 | [adapter-sql-common.md] A `code` field on every failure, and a wire form without `cause`? | Y"
- R5 D-64 API-spec questions (Q-API): recommended answers from the API specs part 3 of 4 (schedule … test) (https://docs.google.com/document/d/1FrQzhHJSV9pdchO9Z8RkSm2tz-Gs3-6JeafPejTU3oQ/edit), section "Question table", offset 14684, line 50: "| Q-API-stream-02 | [stream.md] Timed operators are not ops: how do they reach the run's clock (fakeClock) and"

### D-94 sync permit rules, RangeError above capacity, disposal, semaphore wrapper (D-48)

Status: open, asked 2026-12-02 (from the issue plan, T-1600). Source ids: D-48, Q-09; D-39; D-48, Q-B-coreconc04-02, Q-B-coreconc05-05, D-62, Q-B-coreother04-01, D-62, Q-C11-06, Q-P3-52, Q-RB-05.

#### Question

Acquire above capacity rejects with RangeError; permit synchronous Disposable; semaphore(n)(op) wrapper created once; no resize/peek/priority.

#### Options

- a take recommended
- b answer individually

#### Recommended

a

#### Safe default

If nobody answers, we build this: a

#### Blocks

- feat(sync): semaphore(options)(op) wrapper with Disposable permit

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (11 statements)

Offsets count characters in the text export of the Drive doc.

- G2 Context, strategy, building blocks, runtime, deployment part 2 of 3 (5. Building block view … RT-06 Hard-deadline edge) (https://docs.google.com/document/d/1hW6JRm1pfBlgUmvEfmGC5xs4lnM1FF1QCR-StjelDjg/edit), section "5.1 Packages", offset 9114, line 27: "Waiting on R5: permit disposal form and details (D-48) | S4 |"
- R5 D-48 Semaphore and channel details (https://docs.google.com/document/d/11vzrXxLQvbFyD35mrOS2QGns9kWY1WtZY1JqGJgT0MQ/edit), section "Questions table", offset 2909, line 37: "| Q-B-coreconc04-02 | `acquire({ permits: k })` with `k` above capacity: reject or wait forever? | Reject with"
- G3 Crosscutting concepts part 2 of 2 (CC-17..20) (https://docs.google.com/document/d/156jPfsz_45Ua_qPISI3RSLcRNnmurGRHzX_sic5qbi8/edit), section "Open questions raised by this version", offset 22110, line 262: "| Q-P3-52 | New 1 Dec, late (D-39 open part): a semaphore as an op wrapper, `semaphore(n)(op)`? | CC-05, CC-19"
- Voice agenda 2026-12-02 (https://docs.google.com/document/d/1QY9-keFYeFYDeHajUEAeKyn0VfJaj-9wIuI11o_366M/edit), section "Q-09 semaphore wrapper", offset 8627, line 176: "**Question.** Is a semaphore a wrapper around an op, instead of `using permit = await sem.acquire()`?"
- R5 D-39 resource: shape, release arguments, release under abort (https://docs.google.com/document/d/1NAYsqc1nBGK6o6HuEV9ukBT1c8GtzfjyeN5HwbKetBU/edit), section "Status", offset 450, line 4: "`semaphore(n)(op)` as an op wrapper (Q-P3-52), the amendment to Q-P3-29 (Q-P3-53)."
- R5 D-48 Semaphore and channel details (https://docs.google.com/document/d/11vzrXxLQvbFyD35mrOS2QGns9kWY1WtZY1JqGJgT0MQ/edit), section "Decision options", offset 1171, line 19: "No `resize`, no `peek`, no priority option | API: as assumed, one disposal form. Docs: about 30 snippet edits."
- R5 D-48 Semaphore and channel details (https://docs.google.com/document/d/11vzrXxLQvbFyD35mrOS2QGns9kWY1WtZY1JqGJgT0MQ/edit), section "Questions table", offset 2122, line 30: "| Q-C11-06 | `sem.resize(n)`? | No. | | Q-C10-04 | `channel.peek()`? | No. | | Q-C12-03 | Priority comparator "
- R5 D-48 Semaphore and channel details (https://docs.google.com/document/d/11vzrXxLQvbFyD35mrOS2QGns9kWY1WtZY1JqGJgT0MQ/edit), section "Questions table", offset 2000, line 29: "| Q-RB-05 | Is a permit `Disposable` or `AsyncDisposable`? | Synchronous `Disposable`: `using p = await sem.ac"
- R5 Index (https://docs.google.com/document/d/10gXGVoTNIFsBSybjWbqoKZeu1d_cUYmziC1cwm1Wx5g/edit), section "Decisions table", offset 13405, line 82: "| D-48 |  | Semaphore and channel details | open | a: A permit is a synchronous Disposable: using p = await se"
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 1 of 3 (ai … coreother) (https://docs.google.com/document/d/163rSmO8-RKJZ-TPqOiPRAbO0wSGd6okDnnjs_aard84/edit), section "Question table", offset 16427, line 76: "| Q-B-coreconc05-05 | Should a multi-permit permit support partial release, e.g. `permit.release(2)` on a 3-pe"
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 1 of 3 (ai … coreother) (https://docs.google.com/document/d/163rSmO8-RKJZ-TPqOiPRAbO0wSGd6okDnnjs_aard84/edit), section "Question table", offset 16805, line 77: "| Q-B-coreother04-01 | Semaphore argument rules: does `acquire({ permits: 0 })` resolve at once, does `permits"

### D-95 sync channel, topic and pubsub scope and details (Q-09, D-15, D-48)

Status: open, asked 2026-12-02 (from the issue plan, T-1600). Source ids: D-15, Q-30; D-48; Q-09, Q-API-sync-01, D-64, Q-API-sync-02, D-64, Q-API-sync-03, D-64, Q-API-sync-04, D-64, Q-B-coreconc03-02, Q-B-coreconc03-03, Q-B-coreconc03-04, Q-B-coreconc05-02, D-62.

#### Question

Scope of semaphore/channel/pubsub, element type excludes undefined, capacity 0 rendezvous, sends after close resolve false, no peek, publish boolean, close({discard}) vs close(reason), taskSlot/taskMap disposal.

#### Options

- a take recommended
- b answer individually

#### Recommended

a

#### Safe default

If nobody answers, we build this: a

#### Blocks

- feat(sync): channel() bounded work queue with close(reason?)
- feat(sync): topic() broadcast with replay, always bounded
- feat(sync): taskSlot and taskMap fail the owning scope on a typed child failure

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (12 statements)

Offsets count characters in the text export of the Drive doc.

- Voice agenda 2026-12-02 (https://docs.google.com/document/d/1QY9-keFYeFYDeHajUEAeKyn0VfJaj-9wIuI11o_366M/edit), section "Q-30 D-40..D-50", offset 23214, line 545: "- D-48 semaphore/channel: see Q-09. - D-49 memo and batch: the loader is built where its deps are known. - D-5"
- R5 Order of discussion (https://docs.google.com/document/d/1d9EW1m9Y6GIgc_i0DwZjgDhsM3UYyfaYaq1UAoRPQ04/edit), section "Order table", offset 3523, line 24: "| 13 | D-15 PubSub: `topic` vs `channel`, replay, and unbounded buffers | Settles `@better-effect/sync` constr"
- R5 D-64 API-spec questions (Q-API): recommended answers from the API specs part 3 of 4 (schedule … test) (https://docs.google.com/document/d/1FrQzhHJSV9pdchO9Z8RkSm2tz-Gs3-6JeafPejTU3oQ/edit), section "Question table", offset 16668, line 55: "| Q-API-sync-01 | [sync.md] `acquire({ permits: 0 })` resolves at once with an empty permit (B-PartitionedSema"
- R5 D-48 Semaphore and channel details (https://docs.google.com/document/d/11vzrXxLQvbFyD35mrOS2QGns9kWY1WtZY1JqGJgT0MQ/edit), section "Questions table", offset 2446, line 34: "| Q-B-coreconc03-02 | May a channel or topic carry `undefined`? | No; the element type excludes `undefined`. |"
- R5 D-48 Semaphore and channel details (https://docs.google.com/document/d/11vzrXxLQvbFyD35mrOS2QGns9kWY1WtZY1JqGJgT0MQ/edit), section "Questions table", offset 2557, line 35: "| Q-B-coreconc03-03 | `capacity: 0` (rendezvous) on `channel`? | Yes, as assumed. |"
- R5 D-48 Semaphore and channel details (https://docs.google.com/document/d/11vzrXxLQvbFyD35mrOS2QGns9kWY1WtZY1JqGJgT0MQ/edit), section "Questions table", offset 2641, line 36: "| Q-B-coreconc03-04 | Graceful close while senders wait: one rule for `channel` and `topic`? | One rule for bo"
- R5 D-48 Semaphore and channel details (https://docs.google.com/document/d/11vzrXxLQvbFyD35mrOS2QGns9kWY1WtZY1JqGJgT0MQ/edit), section "Questions table", offset 2160, line 31: "| Q-C10-04 | `channel.peek()`? | No. | | Q-C12-03 | Priority comparator on `channel`? | No; use a job-queue li"
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 1 of 3 (ai … coreother) (https://docs.google.com/document/d/163rSmO8-RKJZ-TPqOiPRAbO0wSGd6okDnnjs_aard84/edit), section "Question table", offset 14882, line 73: "| Q-B-coreconc05-02 | What does the boolean from `topic.publish` / `tryPublish` mean when there are no live su"
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 1 of 3 (ai … coreother) (https://docs.google.com/document/d/163rSmO8-RKJZ-TPqOiPRAbO0wSGd6okDnnjs_aard84/edit), section "Question table", offset 15397, line 74: "| Q-B-coreconc05-03 | If channels can be failed (Q-C10-03), the two upstream modules that map to `channel` dis"
- R5 D-64 API-spec questions (Q-API): recommended answers from the API specs part 3 of 4 (schedule … test) (https://docs.google.com/document/d/1FrQzhHJSV9pdchO9Z8RkSm2tz-Gs3-6JeafPejTU3oQ/edit), section "Question table", offset 17243, line 56: "| Q-API-sync-02 | [sync.md; related D-06] D-06's text writes `close(reason?)`; this spec has `close({ discard?"
- R5 D-64 API-spec questions (Q-API): recommended answers from the API specs part 3 of 4 (schedule … test) (https://docs.google.com/document/d/1FrQzhHJSV9pdchO9Z8RkSm2tz-Gs3-6JeafPejTU3oQ/edit), section "Question table", offset 17718, line 57: "| Q-API-sync-03 | [sync.md] `taskSlot` / `taskMap` are `Disposable`: `using` aborts their children at block ex"
- R5 D-64 API-spec questions (Q-API): recommended answers from the API specs part 3 of 4 (schedule … test) (https://docs.google.com/document/d/1FrQzhHJSV9pdchO9Z8RkSm2tz-Gs3-6JeafPejTU3oQ/edit), section "Question table", offset 18429, line 58: "| Q-API-sync-04 | [sync.md] `for await` over a channel or a subscription takes no signal (it ends at close); a"

### D-96 observable value is a topic with replay 1, documented as a recipe (D-47, Q-C12-01)

Status: open, asked 2026-12-02 (from the issue plan, T-1600). Source ids: D-47, D-47,D-27, Q-30; D-47, Q-C12-01, Q-C12-03.

#### Question

Ship no observable value primitive and document topic replay: 1 as the composition?

#### Options

- a recipe only
- b ship primitive

#### Recommended

a

#### Safe default

If nobody answers, we build this: a

#### Blocks

- nothing yet

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (5 statements)

Offsets count characters in the text export of the Drive doc.

- Voice agenda 2026-12-02 (https://docs.google.com/document/d/1QY9-keFYeFYDeHajUEAeKyn0VfJaj-9wIuI11o_366M/edit), section "Q-30 D-40..D-50", offset 23144, line 544: "- D-47 observable value: no primitive; docs show topic with replay 1."
- R5 D-47 Observable value (current value plus change stream) (https://docs.google.com/document/d/1wt88DukLpf3QM-uc7y48A_eL3wpxpI6TLyUNzbq_qcg/edit), section "Decision options", offset 892, line 19: "| a (recommended) | No primitive. Docs show the composition (`topic` with `replay: 1` and a variable) and poin"
- R5 D-48 Semaphore and channel details (https://docs.google.com/document/d/11vzrXxLQvbFyD35mrOS2QGns9kWY1WtZY1JqGJgT0MQ/edit), section "Questions table", offset 2199, line 32: "| Q-C12-03 | Priority comparator on `channel`? | No; use a job-queue library or the heap-plus-`gate` recipe. |"
- R5 D-47 Observable value (current value plus change stream) (https://docs.google.com/document/d/1wt88DukLpf3QM-uc7y48A_eL3wpxpI6TLyUNzbq_qcg/edit), section "Questions table", offset 1744, line 28: "| Q-C12-01 | Does `@better-effect/sync` get an observable value? | No; documented composition over `topic` wit"
- R5 Index (https://docs.google.com/document/d/10gXGVoTNIFsBSybjWbqoKZeu1d_cUYmziC1cwm1Wx5g/edit), section "Decisions table", offset 13185, line 81: "| D-47 |  | Observable value (current value plus change stream) | open | a: No primitive. Docs show the compos"

### D-97 stream operator set frozen, chunk rename, idleTimeout, takeUntil, pushSource (D-45, Q-RB-02)

Status: open, asked 2026-12-02 (from the issue plan, T-1600). Source ids: D-45, D-45,Q-RB-02, P-04,Q-MIG-04,D-06,D-45,Q-C30-02, Q-30; D-45, Q-B-coreconc04-03, Q-B-coreconc04-04, Q-B-coreconc04-05, Q-B-coreconc04-06, Q-P03-01, Q-P03-02.

#### Question

Freeze the 1.0 operator set; rename batch operator to chunk with size/maxWait; idleTimeout; mapOp order; cancel in-flight pull; 0-based index; pushSource; collect.

#### Options

- a take recommended
- b answer individually

#### Recommended

a

#### Safe default

If nobody answers, we build this: a

#### Blocks

- feat(stream): create @better-effect/stream over AsyncIterable and ReadableStream
- feat(stream): operator set with splitLines limits, takeUntil, throttle drop

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (14 statements)

Offsets count characters in the text export of the Drive doc.

- R5 D-45 @better-effect/stream operator set and naming (https://docs.google.com/document/d/1MiBtbKRzSt_vfY0GLP3iEe4H4muPo5qj1bmdb2H3XQk/edit), section "Questions table", offset 2530, line 30: "| Q-P03-02 | Idle-timeout operator? | Yes: `idleTimeout(src, ms)`. |"
- R5 D-45 @better-effect/stream operator set and naming (https://docs.google.com/document/d/1MiBtbKRzSt_vfY0GLP3iEe4H4muPo5qj1bmdb2H3XQk/edit), section "Questions table", offset 3151, line 36: "| Q-B-coreconc04-05 | Does `mapOp` emit in source order, with an unordered option? | Ordered by default; `unor"
- R5 D-45 @better-effect/stream operator set and naming (https://docs.google.com/document/d/1MiBtbKRzSt_vfY0GLP3iEe4H4muPo5qj1bmdb2H3XQk/edit), section "Questions table", offset 2917, line 34: "| Q-B-coreconc04-03 | Must operator iterators cancel an in-flight pull on `return()` or `throw()`? | Yes, for "
- R5 D-45 @better-effect/stream operator set and naming (https://docs.google.com/document/d/1MiBtbKRzSt_vfY0GLP3iEe4H4muPo5qj1bmdb2H3XQk/edit), section "Questions table", offset 3070, line 35: "| Q-B-coreconc04-04 | Do per-element callbacks receive a 0-based index? | Yes. |"
- R5 Index (https://docs.google.com/document/d/10gXGVoTNIFsBSybjWbqoKZeu1d_cUYmziC1cwm1Wx5g/edit), section "Decisions table", offset 12785, line 79: "| D-45 |  | @better-effect/stream operator set and naming | open | a: Freeze the accepted set for 1.0; rename "
- R5 D-45 @better-effect/stream operator set and naming (https://docs.google.com/document/d/1MiBtbKRzSt_vfY0GLP3iEe4H4muPo5qj1bmdb2H3XQk/edit), section "Questions table", offset 2381, line 29: "| Q-P03-01 | Operator scope of `@better-effect/stream`? | The accepted set (N-C08-05, N-C12-01, N-C18-01) plus"
- R5 D-45 @better-effect/stream operator set and naming (https://docs.google.com/document/d/1MiBtbKRzSt_vfY0GLP3iEe4H4muPo5qj1bmdb2H3XQk/edit), section "Questions table", offset 3298, line 37: "| Q-B-coreconc04-06 | `switchMap`: is a replaced inner stream always closed, and is a throwing cleanup reporte"
- Voice agenda 2026-12-02 (https://docs.google.com/document/d/1QY9-keFYeFYDeHajUEAeKyn0VfJaj-9wIuI11o_366M/edit), section "Q-30 D-40..D-50", offset 23029, line 542: "- D-45 stream operators: freeze the set; `chunk(src, { size, maxWait })`."
- Migration from Effect - fully automatic part 3 of 8 (2.1 Guided and manual groups of the mapped rows … 2.2 Open rows) (https://docs.google.com/document/d/1QTky9w95zmrUoNvHRsrmUXLq5yHpneQubiOgnbk41zY/edit), section "2.2 Open rows", offset 24232, line 92: "| D-45 | Stream operator set | 3 | a: Frozen set; `chunk`, `idleTimeout`, `takeUntil` |"
- G2 Context, strategy, building blocks, runtime, deployment part 2 of 3 (5. Building block view … RT-06 Hard-deadline edge) (https://docs.google.com/document/d/1hW6JRm1pfBlgUmvEfmGC5xs4lnM1FF1QCR-StjelDjg/edit), section "5.1 Packages", offset 8231, line 26: "Waiting on R5: the frozen set and the `chunk` rename (D-45, Q-RB-02). **Decided 1 Dec, late (DL-131):** `map(f"
- Migration from Effect - fully automatic part 7 of 8 (8. Pipeline and CLI … 9. New primitives and defaults the API specs need) (https://docs.google.com/document/d/1AgMROV9dbhlkYfX3_AWwhDudPPkvvdx1v4Z9GpjM0rI/edit), section "9", offset 20688, line 236: "| P-04 | `pushSource(setup, { capacity, overflow })`: a push-based source (emitter or callback) as an async it"
- G8 Platform conventions (QG-14) part 3 of 3 (https://docs.google.com/document/d/18AI3jFOiRCBth8kDODkOqeqYk87o1RgTYmLLAiveVmc/edit), section "4.7 One meaning", offset 12198, line 99: "| V-34 | `collect` (stream.d.ts) | overlaps `Array.fromAsync` | add an exception-list reason (returns an op: a"
- R4 Reconciliation part 1 of 2 (https://docs.google.com/document/d/17f-ihabosHzlMROcjd4o6VoM6dNuR5J3HdnMj40e7lE/edit), section "4. Design disagreements", offset 11491, line 124: "| 4 | `batch` names both the DataLoader-style `@better-effect/cache` loader and the `@better-effect/stream` gr"
- R5 D-45 @better-effect/stream operator set and naming (https://docs.google.com/document/d/1MiBtbKRzSt_vfY0GLP3iEe4H4muPo5qj1bmdb2H3XQk/edit), section "Questions table", offset 2599, line 31: "| Q-RB-02 | Two APIs named `batch`. | Rename the stream operator to `chunk`. |"

### D-98 config secrets, Redacted, reveal, isRedacted, secret(schema) (D-50)

Status: open, asked 2026-12-02 (from the issue plan, T-1600). Source ids: D-50, Q-30; D-50, Q-B-coreother01-03, Q-C11-01, Q-U-P05-03, Q-U-ROW-03.

#### Question

Ship redacted/reveal/isRedacted/secret(schema) in @better-effect/config, no wipe, invalid secret never in ConfigError.

#### Options

- a take recommended
- b answer individually

#### Recommended

a

#### Safe default

If nobody answers, we build this: a

#### Blocks

- feat(config): config(schema, source) with envSource and dirSource

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (7 statements)

Offsets count characters in the text export of the Drive doc.

- R5 D-50 Secrets: redacted, guard, and marking a config field secret (https://docs.google.com/document/d/1vq7cwPVv3iu3bVVIDAcQCecTZZAK_eMbZQw7P9cFUsI/edit), section "Questions table", offset 2325, line 29: "| Q-C11-01 | Guard and wipe for `Redacted`? | Guard yes (`isRedacted`); wipe no. |"
- Migration from Effect - fully automatic part 3 of 8 (2.1 Guided and manual groups of the mapped rows … 2.2 Open rows) (https://docs.google.com/document/d/1QTky9w95zmrUoNvHRsrmUXLq5yHpneQubiOgnbk41zY/edit), section "2.2 Open rows", offset 24807, line 97: "| D-50 | Secrets | 3 | a: `redacted`, `reveal`, `isRedacted`, `secret(schema)` |"
- Voice agenda 2026-12-02 (https://docs.google.com/document/d/1QY9-keFYeFYDeHajUEAeKyn0VfJaj-9wIuI11o_366M/edit), section "Q-30 D-40..D-50", offset 23319, line 547: "- D-50 secrets: `redacted`, `reveal`, `isRedacted`, schema `secret()`."
- R5 D-50 Secrets: redacted, guard, and marking a config field secret (https://docs.google.com/document/d/1vq7cwPVv3iu3bVVIDAcQCecTZZAK_eMbZQw7P9cFUsI/edit), section "Questions table", offset 2408, line 30: "| Q-U-ROW-03 | `index#Redacted`: a tiny secret wrapper in `@better-effect/config`? | Yes: `redacted`/`reveal`,"
- R5 D-50 Secrets: redacted, guard, and marking a config field secret (https://docs.google.com/document/d/1vq7cwPVv3iu3bVVIDAcQCecTZZAK_eMbZQw7P9cFUsI/edit), section "Questions table", offset 2534, line 31: "| Q-U-P05-03 | How is a field marked secret with an arbitrary validator? | `secret(schema)` wrapper. |"
- R5 D-50 Secrets: redacted, guard, and marking a config field secret (https://docs.google.com/document/d/1vq7cwPVv3iu3bVVIDAcQCecTZZAK_eMbZQw7P9cFUsI/edit), section "Questions table", offset 2637, line 32: "| Q-B-coreother01-03 | Same, plus defaults and leaks. | `secret(schema)`; a default comes back wrapped; an inv"
- R5 Index (https://docs.google.com/document/d/10gXGVoTNIFsBSybjWbqoKZeu1d_cUYmziC1cwm1Wx5g/edit), section "Decisions table", offset 13799, line 84: "| D-50 |  | Secrets: redacted, guard, and marking a config field secret | open | a: redacted(value), reveal(se"

### D-99 config sources and key rules (D-51, Q-API-config-*)

Status: open, asked 2026-12-02 (from the issue plan, T-1600). Source ids: D-51, D-51,D-50, Q-31; D-51, Q-API-config-01, D-64, Q-API-config-02, D-64, Q-API-config-04, D-64, Q-API-config-05, D-64, Q-B-coreother01-01, Q-B-coreother01-02, Q-B-coreother01-05.

#### Question

envSource/dirSource/jsonSource, flat env with opt-in separator and prefix, empty strings, indexed lists, camelCase keys, read once, throwing source typed ConfigError with cause, null-prototype validation.

#### Options

- a take recommended
- b answer individually

#### Recommended

a

#### Safe default

If nobody answers, we build this: a

#### Blocks

- feat(config): config(schema, source) with envSource and dirSource

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (16 statements)

Offsets count characters in the text export of the Drive doc.

- R5 D-51 @better-effect/config sources: env shape, absence, layering, expansion (https://docs.google.com/document/d/18lYDPxvUwWB7bjsIrf5DwQYNG58-rmXOOZo6XDilTqE/edit), section "Questions table", offset 4342, line 39: "| Q-B-coreother01-12 | Does `dirSource` read every file? | Yes, unless `include` lists the entries. |"
- R5 D-51 @better-effect/config sources: env shape, absence, layering, expansion (https://docs.google.com/document/d/18lYDPxvUwWB7bjsIrf5DwQYNG58-rmXOOZo6XDilTqE/edit), section "Questions table", offset 3014, line 29: "| Q-B-coreother01-01 | Is an empty string absent by default in env-like sources? | Yes, with `keepEmpty: true`"
- R5 D-51 @better-effect/config sources: env shape, absence, layering, expansion (https://docs.google.com/document/d/18lYDPxvUwWB7bjsIrf5DwQYNG58-rmXOOZo6XDilTqE/edit), section "Questions table", offset 3573, line 33: "| Q-B-coreother01-06 | Flat or nested env source; conflicts? | Flat by default, opt-in `separator`; conflicts "
- R5 D-51 @better-effect/config sources: env shape, absence, layering, expansion (https://docs.google.com/document/d/18lYDPxvUwWB7bjsIrf5DwQYNG58-rmXOOZo6XDilTqE/edit), section "Questions table", offset 3860, line 35: "| Q-B-coreother01-08 | Env naming options and a variable-name hint? | `prefix`, `separator`, `constantCase`; i"
- R5 D-51 @better-effect/config sources: env shape, absence, layering, expansion (https://docs.google.com/document/d/18lYDPxvUwWB7bjsIrf5DwQYNG58-rmXOOZo6XDilTqE/edit), section "Questions table", offset 3722, line 34: "| Q-B-coreother01-07 | Indexed lists in env variables? | Supported in separator mode; gaps fail; non-canonical"
- R5 D-51 @better-effect/config sources: env shape, absence, layering, expansion (https://docs.google.com/document/d/18lYDPxvUwWB7bjsIrf5DwQYNG58-rmXOOZo6XDilTqE/edit), section "Questions table", offset 4140, line 37: "| Q-B-coreother01-10 | A layering helper? | No; shallow spread of loaded objects. |"
- Voice agenda 2026-12-02 (https://docs.google.com/document/d/1QY9-keFYeFYDeHajUEAeKyn0VfJaj-9wIuI11o_366M/edit), section "Q-31 D-51..D-64", offset 23541, line 559: "- D-51 config sources: flat env with opt-in separator and prefix."
- G2 Context, strategy, building blocks, runtime, deployment part 2 of 3 (5. Building block view … RT-06 Hard-deadline edge) (https://docs.google.com/document/d/1hW6JRm1pfBlgUmvEfmGC5xs4lnM1FF1QCR-StjelDjg/edit), section "5.1 Packages", offset 7770, line 25: "Waiting on R5: `jsonSource` and env layering (D-51), `redacted`/`reveal`/`secret(schema)` (D-50) | S3 |"
- R5 Index (https://docs.google.com/document/d/10gXGVoTNIFsBSybjWbqoKZeu1d_cUYmziC1cwm1Wx5g/edit), section "Decisions table", offset 14025, line 85: "| D-51 |  | @better-effect/config sources: env shape, absence, … | open | a: Confirm the assumed set: envSourc"
- R5 D-51 @better-effect/config sources: env shape, absence, layering, expansion (https://docs.google.com/document/d/18lYDPxvUwWB7bjsIrf5DwQYNG58-rmXOOZo6XDilTqE/edit), section "Questions table", offset 4044, line 36: "| Q-B-coreother01-09 | When is the env record read? | Once at the start of each `config` run. |"
- R5 D-51 @better-effect/config sources: env shape, absence, layering, expansion (https://docs.google.com/document/d/18lYDPxvUwWB7bjsIrf5DwQYNG58-rmXOOZo6XDilTqE/edit), section "Questions table", offset 3188, line 30: "| Q-B-coreother01-02 | A throwing source: typed `ConfigError` or defect? | Typed `ConfigError` with `cause`; a"
- R5 D-64 API-spec questions (Q-API): recommended answers from the API specs part 2 of 4 (codemod … otel) (https://docs.google.com/document/d/10VPzKW0Atb2v6yO8F48a8LbNhUpw43MAmDNTZ9ipc5w/edit), section "Question table", offset 5344, line 25: "| Q-API-config-01 | [config.md] `constantCase`: the behaviour spec maps schema keys to variable names, which n"
- R5 D-64 API-spec questions (Q-API): recommended answers from the API specs part 2 of 4 (codemod … otel) (https://docs.google.com/document/d/10VPzKW0Atb2v6yO8F48a8LbNhUpw43MAmDNTZ9ipc5w/edit), section "Question table", offset 5832, line 26: "| Q-API-config-02 | [config.md; related D-50] `secret(schema)` returns a plain Standard Schema, and valibot / "
- R5 D-64 API-spec questions (Q-API): recommended answers from the API specs part 2 of 4 (codemod … otel) (https://docs.google.com/document/d/10VPzKW0Atb2v6yO8F48a8LbNhUpw43MAmDNTZ9ipc5w/edit), section "Question table", offset 6775, line 28: "| Q-API-config-04 | [config.md] Prefix in flat mode: which joiner follows the prefix? | `_` (`APP` matches `AP"
- R5 D-64 API-spec questions (Q-API): recommended answers from the API specs part 2 of 4 (codemod … otel) (https://docs.google.com/document/d/10VPzKW0Atb2v6yO8F48a8LbNhUpw43MAmDNTZ9ipc5w/edit), section "Question table", offset 6998, line 29: "| Q-API-config-05 | [config.md] `ConfigError.issues[].message` is the validator's text, which for some validat"
- R5 D-51 @better-effect/config sources: env shape, absence, layering, expansion (https://docs.google.com/document/d/18lYDPxvUwWB7bjsIrf5DwQYNG58-rmXOOZo6XDilTqE/edit), section "Questions table", offset 3462, line 32: "| Q-B-coreother01-05 | Validate a null-prototype copy with own keys only? | Yes; pinned by a pollution test. |"

### D-100 traced and OpenTelemetry API (D-41, D-42, DL-87, Q-API-otel-01..06)

Status: open, asked 2026-12-02 (from the issue plan, T-1600). Source ids: D-42, DL-87, Q-17; Q-P3-49; DL-87, Q-API-otel-01, D-64, Q-API-otel-02, D-64, Q-API-otel-04, D-64, Q-API-otel-05, D-64, Q-API-otel-06, D-64, Q-B-coreother04-11, D-62, Q-B-misc02-01, D-62.

#### Question

Package name opentelemetry with no otel alias; ctx.log not ambient; remote parent option; error status unless expected; otelContext field and parent precedence; failure/aborted attributes; whether OTel context is in scope for the op-context conformance test.

#### Options

- a take recommended
- b answer individually

#### Recommended

a

#### Safe default

If nobody answers, we build this: a

#### Blocks

- feat(opentelemetry): package with spans from named ops over optional peer
- feat(opentelemetry): traced(name, op, options) span helper over @opentelemetry/api

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (14 statements)

Offsets count characters in the text export of the Drive doc.

- R5 D-41 Logger: ambient or declared? (https://docs.google.com/document/d/1jy9_RKSHf3oUbxa5iREiNcp_aljv3pcwr-sr2j8njXs/edit), section "Questions table", offset 2271, line 30: "| Q-U-P02-14 | Is `ctx.log` ambient? | No. |"
- R5 D-42 traced: options, active span, instrumentation scope, failure status (https://docs.google.com/document/d/1haXIuOLaiM8imRPJ0Ng8g1SN41-HXjH8JSdtIUXZvNE/edit), section "Questions table", offset 3066, line 31: "| Q-C40-01 | Explicit remote parent? | Yes: the `parent` option. |"
- R5 D-42 traced: options, active span, instrumentation scope, failure status (https://docs.google.com/document/d/1haXIuOLaiM8imRPJ0Ng8g1SN41-HXjH8JSdtIUXZvNE/edit), section "Questions table", offset 3481, line 35: "| Q-U-P02-21 | Is every typed failure an error status? | Yes by default, with `error.type` set to the tag; tag"
- Voice agenda 2026-12-02 (https://docs.google.com/document/d/1QY9-keFYeFYDeHajUEAeKyn0VfJaj-9wIuI11o_366M/edit), section "Q-17 Q-P3-49 opentelemetry package", offset 13866, line 322: "**Question.** DL-87 merges `@better-effect/otel` into `@better-effect/opentelemetry`. Which exports move, and "
- VOICE-DECISIONS-2026-11-29 part 3 of 3 (https://docs.google.com/document/d/1Yt4kmqSdQTZny9jxSljXtAkAztEuF2IZaHwl3ZQbVA8/edit), section "11.4", offset 17043, line 74: "- Q-P3-49: `@better-effect/otel` becomes `@better-effect/opentelemetry` (DL-87): which of our own exports move"
- D1 Decision log part 3 of 3 (DL-81..125) (https://docs.google.com/document/d/1XbgBukg8eA8EFLukyQCVyZ_zrjdOEuRoCNuGCmBv0kM/edit), section "2e. Voice decisions 1 Dec (DL-84 to DL-125)", offset 4588, line 31: "**Scope-swap name clash:** merge where contents overlap under Effect's name (`@better-effect/otel` → `@better-"
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 1 of 3 (ai … coreother) (https://docs.google.com/document/d/163rSmO8-RKJZ-TPqOiPRAbO0wSGd6okDnnjs_aard84/edit), section "Question table", offset 20594, line 87: "| Q-B-coreother04-11 | Do `deps.log` records inside `traced` become span events, or only carry trace and span "
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 2 of 3 (http … misc) (https://docs.google.com/document/d/1TakGWA3wyqkv8ZiXpSEGDJQi7WGrzobgdTuNOc68dvM/edit), section "Question table", offset 17962, line 64: "| Q-B-misc02-01 | When `run(traced("child", op), deps)` is called from plain JavaScript inside the body of `tr"
- R5 D-64 API-spec questions (Q-API): recommended answers from the API specs part 2 of 4 (codemod … otel) (https://docs.google.com/document/d/10VPzKW0Atb2v6yO8F48a8LbNhUpw43MAmDNTZ9ipc5w/edit), section "Question table", offset 21440, line 64: "| Q-API-otel-01 | [otel.md; related D-36] How does a body reach its span on runtimes without a context manager"
- R5 D-64 API-spec questions (Q-API): recommended answers from the API specs part 2 of 4 (codemod … otel) (https://docs.google.com/document/d/10VPzKW0Atb2v6yO8F48a8LbNhUpw43MAmDNTZ9ipc5w/edit), section "Question table", offset 21989, line 65: "| Q-API-otel-02 | [otel.md] Field name on `RunContext`, and which parent wins when the carried span and `conte"
- R5 D-64 API-spec questions (Q-API): recommended answers from the API specs part 2 of 4 (codemod … otel) (https://docs.google.com/document/d/10VPzKW0Atb2v6yO8F48a8LbNhUpw43MAmDNTZ9ipc5w/edit), section "Question table", offset 23103, line 67: "| Q-API-otel-04 | [otel.md; related D-43] `better_effect.failure` plus `better_effect.aborted` (as the stateme"
- R5 D-64 API-spec questions (Q-API): recommended answers from the API specs part 2 of 4 (codemod … otel) (https://docs.google.com/document/d/10VPzKW0Atb2v6yO8F48a8LbNhUpw43MAmDNTZ9ipc5w/edit), section "Question table", offset 23587, line 68: "| Q-API-otel-05 | [otel.md] Does a run whose signal is already aborted on entry get a span? | Yes: every run g"
- R5 D-64 API-spec questions (Q-API): recommended answers from the API specs part 2 of 4 (codemod … otel) (https://docs.google.com/document/d/10VPzKW0Atb2v6yO8F48a8LbNhUpw43MAmDNTZ9ipc5w/edit), section "Question table", offset 23833, line 69: "| Q-API-otel-06 | [otel.md] `error.type` for a typed failure without `name`, and for a non-`Error` defect | `""
- R5 D-42 traced: options, active span, instrumentation scope, failure status (https://docs.google.com/document/d/1haXIuOLaiM8imRPJ0Ng8g1SN41-HXjH8JSdtIUXZvNE/edit), section "Decision options", offset 1731, line 19: "Risk: two propagation paths must agree; covered by a conformance test. |"

### D-101 no ambient logger, spans only with no automatic metrics (D-41, D-43)

Status: open, asked 2026-12-02 (from the issue plan, T-1600). Source ids: D-41, D-43, Q-30; D-41, Q-C09-06, Q-C10-01, Q-U-P02-15.

#### Question

No Log interface on the op context (logger is a declared dep or OTel Logs) and duration/failure metrics derive from spans in the collector.

#### Options

- a no ambient logger, spans only
- b add ctx.log/metrics

#### Recommended

a

#### Safe default

If nobody answers, we build this: a

#### Blocks

- nothing yet

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (6 statements)

Offsets count characters in the text export of the Drive doc.

- R5 Index (https://docs.google.com/document/d/10gXGVoTNIFsBSybjWbqoKZeu1d_cUYmziC1cwm1Wx5g/edit), section "Decisions table", offset 11952, line 75: "| D-41 |  | Logger: ambient or declared? | open | a: No ambient logger. A logger is a declared dep (deps.log) "
- R5 D-41 Logger: ambient or declared? (https://docs.google.com/document/d/1jy9_RKSHf3oUbxa5iREiNcp_aljv3pcwr-sr2j8njXs/edit), section "Questions table", offset 2180, line 29: "| Q-C09-06 | Ambient logger on the op context? | No. Declared dep or OpenTelemetry Logs. |"
- R5 D-41 Logger: ambient or declared? (https://docs.google.com/document/d/1jy9_RKSHf3oUbxa5iREiNcp_aljv3pcwr-sr2j8njXs/edit), section "Questions table", offset 2316, line 31: "| Q-U-P02-15 | Export a `Log` interface and `otelLog()` from `@better-effect/otel`? | No; examples define a co"
- Voice agenda 2026-12-02 (https://docs.google.com/document/d/1QY9-keFYeFYDeHajUEAeKyn0VfJaj-9wIuI11o_366M/edit), section "Q-30 D-40..D-50", offset 22724, line 538: "- D-41 logger: no ambient logger; a declared dep or OpenTelemetry Logs."
- R5 Index (https://docs.google.com/document/d/10gXGVoTNIFsBSybjWbqoKZeu1d_cUYmziC1cwm1Wx5g/edit), section "Decisions table", offset 12378, line 77: "| D-43 |  | Metrics for ops | open | a: Spans only in 1.0. Duration and failure metrics are derived from spans"
- R5 D-43 Metrics for ops (https://docs.google.com/document/d/13k5vYCZZodEQyIfKGqUq9-t8Cr6v7FlvVO5BrHKkQvw/edit), section "Questions table", offset 1792, line 29: "| Q-C10-01 | Automatic metrics for named ops? | No; derive from spans. |"

### D-102 runMain shutdown order, no flush helper (D-25)

Status: open, asked 2026-12-02 (from the issue plan, T-1600). Source ids: D-25, Q-B-coreconc02-09,D-25.

#### Question

Ship a flush helper and runMain? Recommended: no flush helper; runMain aborts the root signal, awaits runs, disposes deps.

#### Options

- a runMain with ordered shutdown, no flush helper
- b add flush helper

#### Recommended

a

#### Safe default

If nobody answers, we build this: a

#### Blocks

- feat(adapter-node): runMain maps exit codes through an edge exitCode callback

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (2 statements)

Offsets count characters in the text export of the Drive doc.

- R5 D-25 runMain: one entry point, exit codes, and who flushes telemetry (https://docs.google.com/document/d/1hBVIDTP_qWGmlGKgppmLriSg-j318UXxHPnMqyfPSqY/edit), section "Recommended answers", offset 2624, line 27: "`@better-effect/otel` exports no flush helper: the OpenTelemetry SDK already has `shutdown()` and `forceFlush("
- R5 D-25 runMain: one entry point, exit codes, and who flushes telemetry (https://docs.google.com/document/d/1hBVIDTP_qWGmlGKgppmLriSg-j318UXxHPnMqyfPSqY/edit), section "Recommended answers", offset 3551, line 36: "Q-B-coreconc02-09 | On shutdown, who aborts in-flight runs, and does handle disposal wait for leases? | `runMa"

### D-103 RPC streaming procedure is an op returning an async iterable (D-56, Q-C27-01)

Status: open, asked 2026-12-02 (from the issue plan, T-1600). Source ids: Q-C27-01, D-06, D-56.

#### Question

Is a streaming RPC procedure an op returning an async iterable, with failures before the first item typed and mid-stream per D-06?

#### Options

- a yes
- b separate stream procedure type

#### Recommended

a

#### Safe default

If nobody answers, we build this: a

#### Blocks

- nothing yet

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (1 statements)

Offsets count characters in the text export of the Drive doc.

- R5 D-56 RPC integration: client lifting, streaming, JSON-RPC (https://docs.google.com/document/d/1Mc3dnUgfahDxzFO2fR11FCBkspMkKYU2VzW2Qqc5P98/edit), section "Recommended answers", offset 2146, line 30: "| Q-C27-01 | How does a streaming procedure meet the integration? | An op returning an async iterable; setup f"

### D-104 http URL redaction and default circuit key classification (Q-B-http01-01, Q-B-http01-14)

Status: open, asked 2026-12-02 (from the issue plan, T-1600). Source ids: Q-B-http01-01, D-62, Q-B-http01-14, D-62.

#### Question

Default URL secret redaction and default circuit key/outcome classification for the http package.

#### Options

- a spec assumptions stand
- b answer individually

#### Recommended

a

#### Safe default

If nobody answers, we build this: a

#### Blocks

- nothing yet

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (2 statements)

Offsets count characters in the text export of the Drive doc.

- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 2 of 3 (http … misc) (https://docs.google.com/document/d/1TakGWA3wyqkv8ZiXpSEGDJQi7WGrzobgdTuNOc68dvM/edit), section "Question table", offset 472, line 12: "| Q-B-http01-01 | Do client and server spans, logs and failures redact secrets inside a URL string (user-info,"
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 2 of 3 (http … misc) (https://docs.google.com/document/d/1TakGWA3wyqkv8ZiXpSEGDJQi7WGrzobgdTuNOc68dvM/edit), section "Question table", offset 4223, line 25: "| Q-B-http01-14 | What is the default circuit key (origin) and the outcome classification table (5xx, network,"

### D-105 http streamed body ownership and streaming validation (Q-B-http01-04, Q-B-http03-*)

Status: open, asked 2026-12-02 (from the issue plan, T-1600). Source ids: Q-B-http01-04, D-62, Q-B-http03-03, D-62, Q-B-http03-08, D-62, Q-B-http03-09, D-62.

#### Question

Who owns a streamed response body, opRoute resource lifetime, streaming lookahead, client validation of streams.

#### Options

- a spec assumptions stand
- b answer individually

#### Recommended

a

#### Safe default

If nobody answers, we build this: a

#### Blocks

- nothing yet

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (4 statements)

Offsets count characters in the text export of the Drive doc.

- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 2 of 3 (http … misc) (https://docs.google.com/document/d/1TakGWA3wyqkv8ZiXpSEGDJQi7WGrzobgdTuNOc68dvM/edit), section "Question table", offset 1291, line 15: "| Q-B-http01-04 | Who owns the resources of a streamed response body, and does the integration cancel an unrea"
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 2 of 3 (http … misc) (https://docs.google.com/document/d/1TakGWA3wyqkv8ZiXpSEGDJQi7WGrzobgdTuNOc68dvM/edit), section "Question table", offset 11373, line 46: "| Q-B-http03-03 | Does `opRoute` own the rule that a resource acquired by the op lives until a streamed respon"
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 2 of 3 (http … misc) (https://docs.google.com/document/d/1TakGWA3wyqkv8ZiXpSEGDJQi7WGrzobgdTuNOc68dvM/edit), section "Question table", offset 13014, line 51: "| Q-B-http03-08 | Does `opHandler` / streaming expose a lookahead (buffer size) option, or is it the platform "
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 2 of 3 (http … misc) (https://docs.google.com/document/d/1TakGWA3wyqkv8ZiXpSEGDJQi7WGrzobgdTuNOc68dvM/edit), section "Question table", offset 13315, line 52: "| Q-B-http03-09 | When a stream item fails the client-side output validator, is the outcome a defect (assumed)"

### D-106 http validation strictness, result checks, runtime conformance, path params (Q-B-http02-04/07, D-54)

Status: open, asked 2026-12-02 (from the issue plan, T-1600). Source ids: D-54,CC-02,DL-07, Q-B-http01-12, D-62, Q-B-http02-04, D-62, Q-B-http02-06, D-62, Q-B-http02-07, D-62, Q-B-http02-15, D-62, Q-B-http03-04, D-62, Q-B-http03-05, D-62.

#### Question

Op result/response checking and validation strictness options, runtime conformance, stream error form, path-param rules, duplicates.

#### Options

- a spec assumptions stand
- b answer individually

#### Recommended

a

#### Safe default

If nobody answers, we build this: a

#### Blocks

- nothing yet

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (8 statements)

Offsets count characters in the text export of the Drive doc.

- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 2 of 3 (http … misc) (https://docs.google.com/document/d/1TakGWA3wyqkv8ZiXpSEGDJQi7WGrzobgdTuNOc68dvM/edit), section "Question table", offset 6527, line 31: "| Q-B-http02-04 | Does the integration (and `clientOps`) check op results and responses against the contract's"
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 2 of 3 (http … misc) (https://docs.google.com/document/d/1TakGWA3wyqkv8ZiXpSEGDJQi7WGrzobgdTuNOc68dvM/edit), section "Question table", offset 7567, line 34: "| Q-B-http02-07 | Is there any route-, group- or API-level option for validation strictness or issue collectio"
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 2 of 3 (http … misc) (https://docs.google.com/document/d/1TakGWA3wyqkv8ZiXpSEGDJQi7WGrzobgdTuNOc68dvM/edit), section "Question table", offset 3583, line 23: "| Q-B-http01-12 | Do we run a runtime conformance test (Node, Bun, Deno, local two-origin server) for redirect"
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 2 of 3 (http … misc) (https://docs.google.com/document/d/1TakGWA3wyqkv8ZiXpSEGDJQi7WGrzobgdTuNOc68dvM/edit), section "Question table", offset 7229, line 33: "| Q-B-http02-06 | Wire form of a failure after a stream's head was sent: one terminal `error` event with publi"
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 2 of 3 (http … misc) (https://docs.google.com/document/d/1TakGWA3wyqkv8ZiXpSEGDJQi7WGrzobgdTuNOc68dvM/edit), section "Question table", offset 10146, line 42: "| Q-B-http02-15 | Does `clientOps` refuse path parameter values `.` and `..` (also percent-encoded) with a def"
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 2 of 3 (http … misc) (https://docs.google.com/document/d/1TakGWA3wyqkv8ZiXpSEGDJQi7WGrzobgdTuNOc68dvM/edit), section "Question table", offset 11659, line 47: "| Q-B-http03-04 | Is the wire (input) side of a validator the only side documented in a generated OpenAPI docu"
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 2 of 3 (http … misc) (https://docs.google.com/document/d/1TakGWA3wyqkv8ZiXpSEGDJQi7WGrzobgdTuNOc68dvM/edit), section "Question table", offset 11940, line 48: "| Q-B-http03-05 | Is the duplicate method/path and duplicate operation id check an app-owned test over the gen"
- R5 D-54 HTTP server integrations: surface and error rendering (https://docs.google.com/document/d/11nuoGUxLzdw3ABaWngQDDnpQm1-e_ZVfhNbtEsFPBdw/edit), section "Decision options", offset 532, line 11: "the integration runs the op with the request's signal, maps each declared failure through an exhaustive record"

### D-107 core limit thresholds and hygiene rule set in user presets (Q-LT-08)

Status: open, asked 2026-12-02 (from the issue plan, T-1600). Source ids: Q-LT-08.

#### Question

Which values for complexity, max-depth, max-lines and which core hygiene rules (eqeqeq, no-await-in-loop, no-console, no-eval, no-return-assign, restricted-imports) go in recommended/strict user presets, and are they derived from the P95 of real code?

#### Options

- a recommended values from the lint plan (complexity 10/8, max-depth 3, max-lines 400)
- b measure P95 on real code first, then set

#### Recommended

a, then re-measure once pilots exist

#### Safe default

If nobody answers, we build this: build with the lint-plan Q-LT-08 recommended values and hygiene rules at recommended severities

#### Blocks

- feat(lint): user presets carry the core limits (complexity, max-depth, max-lines)

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (10 statements)

Offsets count characters in the text export of the Drive doc.

- Lint and tooling plan part 4 of 5 (4. Borrowed rules … 4.3 unicorn subset) (https://docs.google.com/document/d/1mZe2OzLpSMkaBn5sEU1U71JtG1gy7bRYXrzpwfUoa-M/edit), section "4.2 ESLint core limits", offset 14115, line 122: "Thresholds are proposals to be tuned against the first real code (Q-LT-08): measure the P95 of the existing pr"
- Lint and tooling plan (https://docs.google.com/document/d/11nLiLCn44GYdu6CLNsST6dBVpWDwxS5K21vXS7rmYYI/edit), section "8. Best practices (index doc)", offset 8619, line 61: "8. **Borrowed thresholds are guesses until measured.** Start from the P95 of real code, never from defaults. S"
- Lint and tooling plan part 5 of 5 (5. Presets … 7.2 Spikes) (https://docs.google.com/document/d/1ZDbZVeSqwn1-APy2UceUxbm6bbqEK82Qlt919XHkO3Q/edit), section "6. Roll-out order", offset 5851, line 41: "5. Wire the borrowed lists, measure real code, tune thresholds (Q-LT-08)."
- Lint and tooling plan part 4 of 5 (4. Borrowed rules … 4.3 unicorn subset) (https://docs.google.com/document/d/1mZe2OzLpSMkaBn5sEU1U71JtG1gy7bRYXrzpwfUoa-M/edit), section "4.2 ESLint core limits: proposed thresholds", offset 15796, line 134: "| `no-restricted-imports` | `effect`, `@effect/*` (patterns) | same | off | Effect must never be imported here"
- Lint and tooling plan part 4 of 5 (4. Borrowed rules … 4.3 unicorn subset) (https://docs.google.com/document/d/1mZe2OzLpSMkaBn5sEU1U71JtG1gy7bRYXrzpwfUoa-M/edit), section "4.2 ESLint core limits: proposed thresholds", offset 15992, line 135: "| `no-restricted-syntax` | `TSEnumDeclaration`, `TSModuleDeclaration` (non-ambient), `TSParameterProperty` | s"
- Lint and tooling plan part 4 of 5 (4. Borrowed rules … 4.3 unicorn subset) (https://docs.google.com/document/d/1mZe2OzLpSMkaBn5sEU1U71JtG1gy7bRYXrzpwfUoa-M/edit), section "4.2 ESLint core limits: proposed thresholds", offset 16302, line 136: "| `no-eval`, `no-new-func` | error | error | off | String evaluation is banned in our source (QG-02: debuggabl"
- Lint and tooling plan part 4 of 5 (4. Borrowed rules … 4.3 unicorn subset) (https://docs.google.com/document/d/1mZe2OzLpSMkaBn5sEU1U71JtG1gy7bRYXrzpwfUoa-M/edit), section "4.2 ESLint core limits: proposed thresholds", offset 16455, line 137: "| `no-await-in-loop` | warn | error | off | `await` in a loop runs steps one after another. Fix: if they are i"
- Lint and tooling plan part 4 of 5 (4. Borrowed rules … 4.3 unicorn subset) (https://docs.google.com/document/d/1mZe2OzLpSMkaBn5sEU1U71JtG1gy7bRYXrzpwfUoa-M/edit), section "4.2 ESLint core limits: proposed thresholds", offset 16657, line 138: "| `eqeqeq` | error (`always`) | error | off | `==` coerces types. Fix: use `===`. |"
- Lint and tooling plan part 4 of 5 (4. Borrowed rules … 4.3 unicorn subset) (https://docs.google.com/document/d/1mZe2OzLpSMkaBn5sEU1U71JtG1gy7bRYXrzpwfUoa-M/edit), section "4.2 ESLint core limits: proposed thresholds", offset 16741, line 139: "| `no-console` | error in `packages/*/src`, off elsewhere | same | off | Libraries must not print. Fix: use th"
- Lint and tooling plan part 4 of 5 (4. Borrowed rules … 4.3 unicorn subset) (https://docs.google.com/document/d/1mZe2OzLpSMkaBn5sEU1U71JtG1gy7bRYXrzpwfUoa-M/edit), section "4.2 ESLint core limits: proposed thresholds", offset 16879, line 140: "| `no-return-assign` | error | error | off | An assignment is returned from a function. Fix: assign on its own"

### D-108 home of the repo pre-flight check and its flags (Q-LT-07)

Status: open, asked 2026-12-02 (from the issue plan, T-1600). Source ids: DL-49,DL-31,Q-LT-07, DL-64,PC-120.

#### Question

Where does the pre-flight command (tsc, rslint, eslint, knip, build; --fast, --fix, --docs) live: lint bin, scripts/check.ts or a better-effect cli command, given better-effect check already means migration verification?

#### Options

- a scripts/check.ts in this repo only
- b new cli command with another name (e.g. verify)
- c reuse better-effect check with a mode flag

#### Recommended

a (repo-only script) until a user need appears

#### Safe default

If nobody answers, we build this: keep scripts/check.ts for the repo and leave the cli check as migration verification only

#### Blocks

- nothing yet

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (5 statements)

Offsets count characters in the text export of the Drive doc.

- Lint and tooling plan part 1 of 5 (0. Verdict in six lines … 2.4 Rule tests and the audit trail) (https://docs.google.com/document/d/1ii-HK4Fa7t4qB_cNCugSyjDR0i6lUYqItoc7f5bKBbI/edit), section "2.2 The pre-flight command", offset 17858, line 154: "better-effect check            # all steps, includes build and artifact checks"
- Lint and tooling plan part 1 of 5 (0. Verdict in six lines … 2.4 Rule tests and the audit trail) (https://docs.google.com/document/d/1ii-HK4Fa7t4qB_cNCugSyjDR0i6lUYqItoc7f5bKBbI/edit), section "2.2 The pre-flight command", offset 17937, line 155: "better-effect check --fast     # steps 1-5 only (no build): for the edit loop"
- Lint and tooling plan part 1 of 5 (0. Verdict in six lines … 2.4 Rule tests and the audit trail) (https://docs.google.com/document/d/1ii-HK4Fa7t4qB_cNCugSyjDR0i6lUYqItoc7f5bKBbI/edit), section "2.2 The pre-flight command", offset 18015, line 156: "better-effect check --fix      # apply autofixes from Rslint and ESLint first, then check"
- Lint and tooling plan part 1 of 5 (0. Verdict in six lines … 2.4 Rule tests and the audit trail) (https://docs.google.com/document/d/1ii-HK4Fa7t4qB_cNCugSyjDR0i6lUYqItoc7f5bKBbI/edit), section "2.2 The pre-flight command", offset 18197, line 158: "better-effect check --docs     # docs mode (DL-64, PC-120): size of every Markdown doc that is published as a "
- Lint and tooling plan part 1 of 5 (0. Verdict in six lines … 2.4 Rule tests and the audit trail) (https://docs.google.com/document/d/1ii-HK4Fa7t4qB_cNCugSyjDR0i6lUYqItoc7f5bKBbI/edit), section "2.2 The pre-flight command", offset 17123, line 150: "The command is spelled `better-effect check` (decided, DL-49; before pass 4 this document used the working nam"

### D-109 TypeScript target set by init and the agent guide

Status: open, asked 2026-12-02 (from the issue plan, T-1600). Source ids: Q-P3-27.

#### Question

Should better-effect init (and the agent guide) set or change the user tsconfig target from the chosen runtimes?

#### Options

- a never touch tsconfig; only warn
- b set target when below the runtime minimum
- c always set

#### Recommended

a (warn only)

#### Safe default

If nobody answers, we build this: init prints a warning and does not edit tsconfig

#### Blocks

- nothing yet

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (1 statements)

Offsets count characters in the text export of the Drive doc.

- Runtime compatibility matrix (https://docs.google.com/document/d/1i2UVS5ioiIDMGPbacT1iJmGv-WXTch7KWUhKqo2j_Ss/edit), section "5", offset 21461, line 216: "| Q-P3-27 | Safari stable and `using`: our build downlevels it, but a user's own code that writes `using` need"

### D-110 codemod design questions Q-API-codemod-01,04,05,07,09,12

Status: open, asked 2026-12-02 (from the issue plan, T-1600). Source ids: Q-API-codemod-01, D-64, Q-API-codemod-04, D-64, Q-API-codemod-05, D-64, Q-API-codemod-07, D-64, Q-API-codemod-09, D-64, Q-API-codemod-12, D-64.

#### Question

Engine (typescript-eslint program vs ts-morph), hint format, schema handling, naming and --from/--import-style flags: confirm the recommended answers.

#### Options

- a confirm all recommended answers in R5/D-64
- b answer one by one

#### Recommended

a

#### Safe default

If nobody answers, we build this: keep the current implementation (typescript-eslint parser plus TS program, --import-style flag)

#### Blocks

- nothing yet

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (6 statements)

Offsets count characters in the text export of the Drive doc.

- R5 D-64 API-spec questions (Q-API): recommended answers from the API specs part 2 of 4 (codemod … otel) (https://docs.google.com/document/d/10VPzKW0Atb2v6yO8F48a8LbNhUpw43MAmDNTZ9ipc5w/edit), section "Question table", offset 531, line 12: "| Q-API-codemod-01 | [codemod.md] Tool host: `ts-morph`, `jscodeshift` or `@ast-grep`? And what compiler does "
- R5 D-64 API-spec questions (Q-API): recommended answers from the API specs part 2 of 4 (codemod … otel) (https://docs.google.com/document/d/10VPzKW0Atb2v6yO8F48a8LbNhUpw43MAmDNTZ9ipc5w/edit), section "Question table", offset 1564, line 15: "| Q-API-codemod-04 | [codemod.md] Import-level rows (`not-needed`, `platform`, `standard`: 7 753 rows): in the"
- R5 D-64 API-spec questions (Q-API): recommended answers from the API specs part 2 of 4 (codemod … otel) (https://docs.google.com/document/d/10VPzKW0Atb2v6yO8F48a8LbNhUpw43MAmDNTZ9ipc5w/edit), section "Question table", offset 1817, line 16: "| Q-API-codemod-05 | [codemod.md; related D-07] Schema vocabulary: how much of the old schema library is rewri"
- R5 D-64 API-spec questions (Q-API): recommended answers from the API specs part 2 of 4 (codemod … otel) (https://docs.google.com/document/d/10VPzKW0Atb2v6yO8F48a8LbNhUpw43MAmDNTZ9ipc5w/edit), section "Question table", offset 2431, line 18: "| Q-API-codemod-07 | [codemod.md] Old major 3: the ledgers are written for the current major (the v3 docs rows"
- R5 D-64 API-spec questions (Q-API): recommended answers from the API specs part 2 of 4 (codemod … otel) (https://docs.google.com/document/d/10VPzKW0Atb2v6yO8F48a8LbNhUpw43MAmDNTZ9ipc5w/edit), section "Question table", offset 3170, line 20: "| Q-API-codemod-09 | [codemod.md] Which import specifier does the engine write: the separate packages (`@bette"
- R5 D-64 API-spec questions (Q-API): recommended answers from the API specs part 2 of 4 (codemod … otel) (https://docs.google.com/document/d/10VPzKW0Atb2v6yO8F48a8LbNhUpw43MAmDNTZ9ipc5w/edit), section "Question table", offset 4517, line 23: "| Q-API-codemod-12 | [codemod.md] The name the engine gives an op (DL-50) when the old code has none: an inlin"

### D-111 no-retry-if, no-result-in-factory text, no-op-in-public-signature (Q-LT-14..17)

Status: open, asked 2026-12-02 (from the issue plan, T-1600). Source ids: DL-61,Q-LT-14, Q-LT-14,DL-32, Q-LT-15,, Q-LT-17,, QG-04,Q-LT-17, QG-04.3.

#### Question

Rename the option check to retryOnError, how must no-result-in-factory text follow the wire spec for typed lazy/keyed build failures (DL-61), and does no-op-in-public-signature exist as a warning opt-out per package?

#### Options

- a build all three as recommended
- b drop no-op-in-public-signature
- c postpone until wire lazy/keyed exist

#### Recommended

a for retryIf text and factory text; no-op-in-public-signature as warn with package opt-in

#### Safe default

If nobody answers, we build this: update no-result-in-factory text after wire lazy/keyed land; skip no-op-in-public-signature

#### Blocks

- feat(lint): no-retry-if flags the retryIf option name

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (7 statements)

Offsets count characters in the text export of the Drive doc.

- Lint and tooling plan part 5 of 5 (5. Presets … 7.2 Spikes) (https://docs.google.com/document/d/1ZDbZVeSqwn1-APy2UceUxbm6bbqEK82Qlt919XHkO3Q/edit), section "7.1 Open questions (not decided here)", offset 10448, line 65: "| Q-LT-14 | New 29 Nov evening. `no-result-in-factory` (row 19) told authors to throw for a failed build. Sinc"
- Lint and tooling plan part 5 of 5 (5. Presets … 7.2 Spikes) (https://docs.google.com/document/d/1ZDbZVeSqwn1-APy2UceUxbm6bbqEK82Qlt919XHkO3Q/edit), section "7.1 Open questions (not decided here)", offset 10946, line 66: "| Q-LT-15 | Found in this pass, older than it, not changed. Row 21 `no-retry-if` bans the option name `retryIf"
- Lint and tooling plan part 5 of 5 (5. Presets … 7.2 Spikes) (https://docs.google.com/document/d/1ZDbZVeSqwn1-APy2UceUxbm6bbqEK82Qlt919XHkO3Q/edit), section "7.1 Open questions (not decided here)", offset 11683, line 68: "| Q-LT-17 | New 29 Nov evening. G1 QG-04 names a new lint warning `no-op-in-public-signature`. It is not in th"
- Lint and tooling plan part 3 of 5 (3.2c New in pass 4 … 3.6 Propagation record) (https://docs.google.com/document/d/1PjGRV0A4xglS4gCdk2JnuYVegXoiGUy-lelNBaNPfvM/edit), section "3.5/3.6 Propagation records", offset 23946, line 169: "Named elsewhere, not catalogued here: G1 QG-04 names a new warning `no-op-in-public-signature` (an exported fu"
- G1 Requirements, quality goals and constraints part 2 of 3 (1.2 Quality goals … 2. Constraints) (https://docs.google.com/document/d/1xNIcrg-ZlsdYizGMVaF89TIHx8aK_KyaPg0S2wTmt2M/edit), section "1.2.3 Goals agreed in the evening review", offset 11800, line 55: "Lint: `no-op-in-public-signature` (warning, NEW, user code: an exported function of a library package returns "
- Lint and tooling plan part 2 of 5 (3. Full rule catalogue … 3.2b Parity re-check rules) (https://docs.google.com/document/d/1RFMK5WlXjJKmTtj5hUP39rvPIVKteSm4e2v0ukF7Sks/edit), section "3.1 Carried", offset 7224, line 39: "(Re-point pending: the old fix text "throw for a failed build, a startup defect" no longer holds, because buil"
- Lint and tooling plan part 3 of 5 (3.2c New in pass 4 … 3.6 Propagation record) (https://docs.google.com/document/d/1PjGRV0A4xglS4gCdk2JnuYVegXoiGUy-lelNBaNPfvM/edit), section "3.5/3.6 Propagation records", offset 26505, line 194: "| DL-62 shim, DL-52 0.x, DL-53 Renovate, DL-60 MoSCoW, DL-61 `wire` details | §3.4 (shim row); row 19 note (Q-"

### D-112 one no-effect-legacy rule or one rule per compat piece (Q-LT-34, DL-121)

Status: open, asked 2026-12-02 (from the issue plan, T-1600). Source ids: DL-121,Q-LT-34, Q-20; Q-LT-34; DL-121, Q-LT-34,DL-121.

#### Question

One lint rule per @deprecated compat piece (no-legacy-wire-tag, ...) or one no-effect-legacy rule driven by the generated table and the @deprecated text?

#### Options

- a one rule per piece
- b one no-effect-legacy rule, warn in recommended, listed in the migration report

#### Recommended

b (one rule keyed on the @deprecated text), with no-legacy-wire-tag as the first table entry

#### Safe default

If nobody answers, we build this: b

#### Blocks

- feat(lint): no-legacy-wire-tag warns on a @deprecated _tag wire mapping

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (3 statements)

Offsets count characters in the text export of the Drive doc.

- Lint and tooling plan part 5 of 5 (5. Presets … 7.2 Spikes) (https://docs.google.com/document/d/1ZDbZVeSqwn1-APy2UceUxbm6bbqEK82Qlt919XHkO3Q/edit), section "7.1 Open questions (not decided here)", offset 15286, line 86: "| Q-LT-34 | New 1 Dec (raised by the text pass). DL-121 names `no-legacy-wire-tag` as an example of the migrat"
- Lint and tooling plan part 3 of 5 (3.2c New in pass 4 … 3.6 Propagation record) (https://docs.google.com/document/d/1PjGRV0A4xglS4gCdk2JnuYVegXoiGUy-lelNBaNPfvM/edit), section "3.2e New from voice decisions of 1 Dec", offset 8889, line 68: "- Row 67 is the example the decision names (DL-121). The other compat pieces the migration writes (`concurrenc"
- Voice agenda 2026-12-02 (https://docs.google.com/document/d/1QY9-keFYeFYDeHajUEAeKyn0VfJaj-9wIuI11o_366M/edit), section "Q-20 Q-LT-34 no-effect-legacy", offset 15984, line 376: "**Question.** One migrate-preset rule per compat piece, or one `no-effect-legacy` rule keyed on the `@deprecat"

### D-113 own cognitive-complexity rule in the comparison pack (S4-04, Q-LT-20)

Status: open, asked 2026-12-02 (from the issue plan, T-1600). Source ids: Q-LT-20,DL-70.

#### Question

DL-70 closed sonarjs out; build an own cognitive-complexity rule later (LB-01) or only keep ESLint complexity and max-depth?

#### Options

- a keep core complexity and max-depth only
- b build own cognitive-complexity rule

#### Recommended

a for now

#### Safe default

If nobody answers, we build this: a

#### Blocks

- nothing yet

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (1 statements)

Offsets count characters in the text export of the Drive doc.

- Lint and tooling plan part 5 of 5 (5. Presets … 7.2 Spikes) (https://docs.google.com/document/d/1ZDbZVeSqwn1-APy2UceUxbm6bbqEK82Qlt919XHkO3Q/edit), section "7.1 Open questions (not decided here)", offset 12616, line 71: "| ~~Q-LT-20~~ | **Closed 30 Nov (DL-70).** No sonarjs (SONAR Source-Available License); ESLint core `complexit"

### D-114 how recipe rules recognise failure maps in user-owned code (Q-P3-15, Q-P3-17)

Status: open, asked 2026-12-02 (from the issue plan, T-1600). Source ids: DL-05,Q-P3-15,Q-P3-17, Q-P3-15, Q-P3-15,DL-05, Q-P3-15,R-12,R-13.

#### Question

How do no-leaky-failure-body and no-unmapped-failure recognise a failure map in user-owned recipe code (HTTP route recipes R-12, R-13)?

#### Options

- a recognisable exported type (FailureMap) from core
- b naming convention
- c JSDoc tag

#### Recommended

a

#### Safe default

If nobody answers, we build this: a: rules recognise the failure-map type from core, severity stays error

#### Blocks

- nothing yet

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (6 statements)

Offsets count characters in the text export of the Drive doc.

- Lint and tooling plan part 2 of 5 (3. Full rule catalogue … 3.2b Parity re-check rules) (https://docs.google.com/document/d/1RFMK5WlXjJKmTtj5hUP39rvPIVKteSm4e2v0ukF7Sks/edit), section "3.1 Carried", offset 10246, line 51: "(Applies to the HTTP route recipes R-12 and R-13 since DL-05; same recognition question, Q-P3-15.) | L2 | S |"
- Lint and tooling plan part 2 of 5 (3. Full rule catalogue … 3.2b Parity re-check rules) (https://docs.google.com/document/d/1RFMK5WlXjJKmTtj5hUP39rvPIVKteSm4e2v0ukF7Sks/edit), section "3.1 Carried", offset 9854, line 50: "(Since DL-05 the map lives in user-owned recipe code, the HTTP and RPC route recipes; how the rule recognises "
- Recipes plan (DL-05, airlocks) part 3 of 3 (https://docs.google.com/document/d/1XR4NlbbGl3TVaxR89AD1nWO7ArKDlUkFTVgaRyw0FDE/edit), section "5. Lint", offset 1238, line 16: "| 31 `no-leaky-failure-body` | numeric status shorthand of the HTTP integrations | applies to the HTTP route r"
- Recipes plan (DL-05, airlocks) part 3 of 3 (https://docs.google.com/document/d/1XR4NlbbGl3TVaxR89AD1nWO7ArKDlUkFTVgaRyw0FDE/edit), section "5. Lint", offset 912, line 15: "| 30 `no-unmapped-failure` | flags a widened `failures` given to `opRoute`/`opHandler` (package imports make t"
- Recipes plan (DL-05, airlocks) part 3 of 3 (https://docs.google.com/document/d/1XR4NlbbGl3TVaxR89AD1nWO7ArKDlUkFTVgaRyw0FDE/edit), section "5. Lint", offset 2428, line 20: "| Pass 4, new rows of the lint plan that recipes must pass | — | 42 `name-your-ops` (error), 57 `unwrap-at-edg"
- Lint and tooling plan part 3 of 5 (3.2c New in pass 4 … 3.6 Propagation record) (https://docs.google.com/document/d/1PjGRV0A4xglS4gCdk2JnuYVegXoiGUy-lelNBaNPfvM/edit), section "3.5 Propagation record", offset 21929, line 157: "| DL-05: no packages that depend on a library | 30, 31, 34, 46, 48, 49, the agent note of 7; unicorn `no-proce"

### D-115 no-zod-classic-in-mini severity (Q-LT-35, Q-21)

Status: open, asked 2026-12-02 (from the issue plan, T-1600). Source ids: Q-21; Q-LT-35, QG-11 (DL-104).

#### Question

Severity of no-zod-classic-in-mini: error in recommended (DL-104/QG-11) or warn in recommended and error in strict and migrate-from-effect?

#### Options

- a error everywhere
- b warn recommended, error in strict and migrate-from-effect

#### Recommended

a (DL-104 is later and QG-11 says error)

#### Safe default

If nobody answers, we build this: a: error in recommended

#### Blocks

- feat(lint): no-zod-classic-in-mini rule

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (2 statements)

Offsets count characters in the text export of the Drive doc.

- Lint and tooling plan part 3 of 5 (3.2c New in pass 4 … 3.6 Propagation record) (https://docs.google.com/document/d/1PjGRV0A4xglS4gCdk2JnuYVegXoiGUy-lelNBaNPfvM/edit), section "3.2e New from the voice decisions of 1 Dec (4): DL-104, DL-1", offset 7791, line 59: "| 66 | `no-zod-classic-in-mini` | QG-11 (DL-104) | error (proposed; Q-LT-35) | syntax | fix | A `zod/mini` pro"
- Voice agenda 2026-12-02 (https://docs.google.com/document/d/1QY9-keFYeFYDeHajUEAeKyn0VfJaj-9wIuI11o_366M/edit), section "Q-21 Q-LT-35 no-zod-classic-in-mini", offset 16774, line 394: "**Question.** How strict is the rule that flags the full zod API in code that uses `zod/mini`?"

### D-116 forward-signal exemptions (Q-04, DL-124)

Status: open, asked 2026-12-02 (from the issue plan, T-1600). Source ids: Q-04, Q-04; DL-124.

#### Question

Should forward-signal ignore wire(...).deps access, exempt port ops (signal passed) and test fixtures?

#### Options

- a yes to all three
- b only wire(...).deps

#### Recommended

a

#### Safe default

If nobody answers, we build this: a

#### Blocks

- nothing yet

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (2 statements)

Offsets count characters in the text export of the Drive doc.

- Voice agenda 2026-12-02 (https://docs.google.com/document/d/1QY9-keFYeFYDeHajUEAeKyn0VfJaj-9wIuI11o_366M/edit), section "Q-04 router judgement", offset 4392, line 82: "1. `wire(...)` built per run inside the provide wrapper (`src/cli/ensure-endpoint.ts:157`, two tests). Recomme"
- Voice agenda 2026-12-02 (https://docs.google.com/document/d/1QY9-keFYeFYDeHajUEAeKyn0VfJaj-9wIuI11o_366M/edit), section "Q-04 router judgement", offset 4950, line 85: "4. `forward-signal` on port ops (`delivery.ts:151`, `test/fixtures.ts:119`). Recommend: pass the signal; fixtu"

### D-117 no-ignored-outcome severity for run results (Q-27, Q-LT-13)

Status: open, asked 2026-12-02 (from the issue plan, T-1600). Source ids: DL-27, DL-27,Q-LT-13, Q-27; LB-18.

#### Question

Raise no-ignored-outcome to error for run results, keeping no-floating-op at error, with edge-shape fixtures (handlers, scripts, tests)?

#### Options

- a error for run results, warn elsewhere
- b error everywhere
- c keep warn

#### Recommended

a

#### Safe default

If nobody answers, we build this: a, with fixtures for handler and script edges

#### Blocks

- nothing yet

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (3 statements)

Offsets count characters in the text export of the Drive doc.

- Migration from Effect - fully automatic (https://docs.google.com/document/d/1jdVz1RuPuIAjdpWFtHYnn6hulQ7BnYg2a68y-ZvIbYg/edit), section "12. Best practices", offset 12313, line 94: "16. "Never throws" changes what an unhandled error looks like at an edge: nothing rejects, so a forgotten kind"
- Lint and tooling plan (https://docs.google.com/document/d/11nLiLCn44GYdu6CLNsST6dBVpWDwxS5K21vXS7rmYYI/edit), section "8. Best practices (index doc)", offset 10789, line 69: "16. **Never throwing moves the risk to unchecked results.** With one runner that always resolves (DL-27), noth"
- Voice agenda 2026-12-02 (https://docs.google.com/document/d/1QY9-keFYeFYDeHajUEAeKyn0VfJaj-9wIuI11o_366M/edit), section "Q-27 lint backlog", offset 20919, line 497: "- LB-18 `no-ignored-outcome` for `run` results: error (an ignored result hides a failure)."

### D-118 whole-program lint rules need an L3 run (S-lint-05, Q-API-lint-05)

Status: open, asked 2026-12-02 (from the issue plan, T-1600). Source ids: S-lint-05,Q-API-lint-05.

#### Question

Are no-duplicate-error-name and suggest-extract authoritative only in the whole-program L3 pass, with the editor rule as feedback only?

#### Options

- a L3 authoritative
- b per-file authoritative

#### Recommended

a

#### Safe default

If nobody answers, we build this: a

#### Blocks

- nothing yet

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (1 statements)

Offsets count characters in the text export of the Drive doc.

- Lint and tooling plan (https://docs.google.com/document/d/11nLiLCn44GYdu6CLNsST6dBVpWDwxS5K21vXS7rmYYI/edit), section "8. Best practices (index doc)", offset 8053, line 59: "6. **Whole-program rules need a whole-program run.** `no-duplicate-error-name` and `suggest-extract` are unrel"

### D-119 reason required on eslint-disable comments and disable count (QG-00)

Status: open, asked 2026-12-02 (from the issue plan, T-1600). Source ids: QG-00.

#### Question

Require -- reason on every inline disable and print the disable count in the check summary; severity?

#### Options

- a error in repo, warn in user presets
- b error everywhere

#### Recommended

a

#### Safe default

If nobody answers, we build this: a

#### Blocks

- feat(lint): inline lint disable comments must name the rule and carry -- reason

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (1 statements)

Offsets count characters in the text export of the Drive doc.

- Lint and tooling plan (https://docs.google.com/document/d/11nLiLCn44GYdu6CLNsST6dBVpWDwxS5K21vXS7rmYYI/edit), section "8. Best practices (index doc)", offset 8322, line 60: "7. **Agents silence lint.** Without a reason requirement on disable comments and a count of disables, a rule i"

### D-120 no-handle-in-op-body and no-shared-op-state exemptions (Q-26)

Status: open, asked 2026-12-02 (from the issue plan, T-1600). Source ids: Q-26; T-1318, Q-26; T-1334.

#### Question

Confirm: a handle from a factory map is exempt in no-handle-in-op-body, and no-shared-op-state skips test files.

#### Options

- a confirm both
- b only the test skip

#### Recommended

a

#### Safe default

If nobody answers, we build this: a

#### Blocks

- nothing yet

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (2 statements)

Offsets count characters in the text export of the Drive doc.

- Voice agenda 2026-12-02 (https://docs.google.com/document/d/1QY9-keFYeFYDeHajUEAeKyn0VfJaj-9wIuI11o_366M/edit), section "Q-26 team rulings", offset 20154, line 480: "3. `no-handle-in-op-body` accepts a handle made in a factory-map op (T-1334)."
- Voice agenda 2026-12-02 (https://docs.google.com/document/d/1QY9-keFYeFYDeHajUEAeKyn0VfJaj-9wIuI11o_366M/edit), section "Q-26 team rulings", offset 20103, line 479: "2. `no-shared-op-state` skips test files (T-1318)."

### D-121 rename no-escaping-lease-value to no-escaping-resource (Q-19, D-39)

Status: open, asked 2026-12-02 (from the issue plan, T-1600). Source ids: Q-19; Q-LT-33; D-39.

#### Question

Rename now, and what does the rule flag without .value: resource returned, stored in outer scope, captured by waitUntil?

#### Options

- a rename; flag return, outer store and waitUntil capture, error recommended
- b keep name

#### Recommended

a

#### Safe default

If nobody answers, we build this: a

#### Blocks

- nothing yet

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (1 statements)

Offsets count characters in the text export of the Drive doc.

- Voice agenda 2026-12-02 (https://docs.google.com/document/d/1QY9-keFYeFYDeHajUEAeKyn0VfJaj-9wIuI11o_366M/edit), section "Q-19 Q-LT-33 row 17", offset 15309, line 358: "**Question.** With no `.value`, what does the rule check?"

### D-122 unicorn custom-error-definition and prefer-error-is-error (Q-LT-16)

Status: open, asked 2026-12-02 (from the issue plan, T-1600). Source ids: Q-LT-16,DL-36.

#### Question

custom-error-definition may conflict with NamedError; prefer-error-is-error needs Error.isError on every runtime target: enable either?

#### Options

- a reject both for now
- b enable custom-error-definition after a NamedError test
- c enable both

#### Recommended

a

#### Safe default

If nobody answers, we build this: a

#### Blocks

- nothing yet

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (2 statements)

Offsets count characters in the text export of the Drive doc.

- Lint and tooling plan part 4 of 5 (4. Borrowed rules … 4.3 unicorn subset) (https://docs.google.com/document/d/1mZe2OzLpSMkaBn5sEU1U71JtG1gy7bRYXrzpwfUoa-M/edit), section "4.3 unicorn subset", offset 24855, line 196: "`custom-error-definition` (may conflict with the `NamedError` shape: test first), `prefer-error-is-error` (nee"
- Lint and tooling plan part 4 of 5 (4. Borrowed rules … 4.3 unicorn subset) (https://docs.google.com/document/d/1mZe2OzLpSMkaBn5sEU1U71JtG1gy7bRYXrzpwfUoa-M/edit), section "4.3 unicorn subset", offset 24937, line 196: "`prefer-error-is-error` (needs an `Error.isError` runtime; the Node floor is 24 since DL-36, but every other t"

### D-123 open Q-PC-01..04 (mapOp contract, config exception, MCWA scope, QG-14)

Status: open, asked 2026-12-02 (from the issue plan, T-1600). Source ids: D-01,D-07,Q-MIG-18,DL-49, Q-API-codemod-11, D-64, Q-PC-01,Q-PC-02,Q-PC-03,Q-PC-04, Q-PC-04,PC-023,PC-104.

#### Question

Resolve the four open package-conventions questions (04 overlaps the bin-name decision).

#### Options

- a confirm recommended answers
- b answer one by one

#### Recommended

a

#### Safe default

If nobody answers, we build this: current behaviour stays

#### Blocks

- nothing yet

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (4 statements)

Offsets count characters in the text export of the Drive doc.

- Migration from Effect - fully automatic (https://docs.google.com/document/d/1jdVz1RuPuIAjdpWFtHYnn6hulQ7BnYg2a68y-ZvIbYg/edit), section "Pass 4, 30 Nov 2026", offset 2607, line 20: "- Still not decided here: D-01, D-07, the Q-MIG series (Q-MIG-18 is closed by DL-62), the bin name (`be upgrad"
- R5 D-64 API-spec questions (Q-API): recommended answers from the API specs part 2 of 4 (codemod … otel) (https://docs.google.com/document/d/10VPzKW0Atb2v6yO8F48a8LbNhUpw43MAmDNTZ9ipc5w/edit), section "Question table", offset 4100, line 22: "| Q-API-codemod-11 | [codemod.md] The bin name. DL-49 spells the pre-flight command `better-effect check`; thi"
- G8 Platform conventions (QG-14) (https://docs.google.com/document/d/1JaVxc0dxXfINFhnYS5tM9sqgzNq1sjjL34t9sv4DiTE/edit), section "6. Best practices", offset 7191, line 49: "16. **A CLI is an API with different habits.** Flag names follow the command-line tradition (`--no-…`, short b"
- G8 Platform conventions (QG-14) (https://docs.google.com/document/d/1JaVxc0dxXfINFhnYS5tM9sqgzNq1sjjL34t9sv4DiTE/edit), section "6. Best practices", offset 7630, line 51: "18. **Open questions of this document:** Q-PC-01 (item 11). Q-PC-02, new: PC-048 says we add no config file of"

### D-124 report: direction of generated codec and airlock kind (Q-MIG-17)

Status: open, asked 2026-12-02 (from the issue plan, T-1600). Source ids: Q-MIG-17.

#### Question

Split report site types into decode and encode direction and TargetKind into airlock-outbound and airlock-inbound?

#### Options

- a split both (recommended)
- b keep one value

#### Recommended

a

#### Safe default

If nobody answers, we build this: a: split both

#### Blocks

- nothing yet

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (2 statements)

Offsets count characters in the text export of the Drive doc.

- Migration from Effect - fully automatic part 8 of 8 (10. Residual risks and open questions … Self-check) (https://docs.google.com/document/d/1TvySri1SGpZaP6L2gpBhGimTYYKEyLxnOlhwSvjLgCo/edit), section "10.2 Open questions", offset 8976, line 54: "| Q-MIG-17 | From `phase3/recipes-plan.md` §4 (proposal there, no id). Split the report target kind `"airlock""
- Recipes plan (DL-05, airlocks) part 2 of 3 (https://docs.google.com/document/d/1XY01IzdYIOEDMTBGS4a2h8op8gv-S36_kYwI8_MrwZ8/edit), section "4. Migration", offset 24846, line 158: "| §5 report `kind: "airlock"` | one kind | proposal: `"airlock-outbound"` / `"airlock-inbound"`, so the report"

### D-125 polish loop rewrite scope on rerun and adopt path (Q-MIG-27, Q-P3-49)

Status: open, asked 2026-12-02 (from the issue plan, T-1600). Source ids: Q-MIG-27,Q-MIG-24, Q-MIG-27,Q-P3-49.

#### Question

Which tests may the polish loop rewrite on later runs and on the adopt path; what does the opentelemetry package contain?

#### Options

- a only files the loop created
- b any test
- c none on reruns

#### Recommended

a

#### Safe default

If nobody answers, we build this: a

#### Blocks

- nothing yet

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (2 statements)

Offsets count characters in the text export of the Drive doc.

- VOICE-DECISIONS-2026-11-29 part 3 of 3 (https://docs.google.com/document/d/1Yt4kmqSdQTZny9jxSljXtAkAztEuF2IZaHwl3ZQbVA8/edit), section "11.4", offset 16896, line 73: "- Q-MIG-27: which tests may the polish loop rewrite on later runs, and on the adopt path? (Q-MIG-24 covers onl"
- D1 Decision log part 3 of 3 (DL-81..125) (https://docs.google.com/document/d/1XbgBukg8eA8EFLukyQCVyZ_zrjdOEuRoCNuGCmBv0kM/edit), section "3. Not decided (stay open)", offset 16298, line 78: "New open: Q-MIG-27 (test rewrites on later runs and on the adopt path), Q-P3-49 (what moves into `@better-effe"

### D-126 migration output for retries without bound (Q-MIG-19)

Status: open, asked 2026-12-02 (from the issue plan, T-1600). Source ids: Q-MIG-19.

#### Question

Our retry requires a finite bound. What does the migration write for an old unbounded retry: generated src/policies.ts loop policy, a large finite times, or a report-only note?

#### Options

- a generated src/policies.ts policy with the old behaviour plus a report note
- b large finite times with @deprecated
- c leave site and report

#### Recommended

a

#### Safe default

If nobody answers, we build this: a, together with the report note

#### Blocks

- feat(lint): migrate compiles Schedule compositions into src/policies.ts

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (1 statements)

Offsets count characters in the text export of the Drive doc.

- Migration from Effect - fully automatic part 8 of 8 (10. Residual risks and open questions … Self-check) (https://docs.google.com/document/d/1TvySri1SGpZaP6L2gpBhGimTYYKEyLxnOlhwSvjLgCo/edit), section "10.2 Open questions", offset 13292, line 64: "| Q-MIG-19 | New 29 Nov evening. Our `retry` requires a bound (`times` is a finite number, CC-06). What does t"

### D-127 upgrade --modernize stage (Q-MIG-09)

Status: open, asked 2026-12-02 (from the issue plan, T-1600). Source ids: Q-MIG-09.

#### Question

Add a later upgrade --modernize stage that drops preserved defaults (concurrency: 1, race to any, retry: false) airlock by airlock after the pilot?

#### Options

- a yes, as a separate later stage
- b no, users edit by hand

#### Recommended

a

#### Safe default

If nobody answers, we build this: no stage is built; preserved defaults stay and are listed in the report

#### Blocks

- nothing yet

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (1 statements)

Offsets count characters in the text export of the Drive doc.

- Migration from Effect - fully automatic part 8 of 8 (10. Residual risks and open questions … Self-check) (https://docs.google.com/document/d/1TvySri1SGpZaP6L2gpBhGimTYYKEyLxnOlhwSvjLgCo/edit), section "10.2 Open questions", offset 6540, line 46: "| Q-MIG-09 | A later `be upgrade --modernize` stage that turns preserved defaults into idiomatic ones (drop `c"

### D-128 migrate-schema writes strict: true on jsonSchema? (Q-MIG-28)

Status: open, asked 2026-12-02 (from the issue plan, T-1600). Source ids: Q-MIG-28,SP-36.

#### Question

Should migration write strict: true on jsonSchema to keep Effect JSON Schema export behaviour for inexpressible checks?

#### Options

- a no, report instead
- b yes, always write strict: true

#### Recommended

a

#### Safe default

If nobody answers, we build this: a: do not write it, report instead

#### Blocks

- feat(lint): migrate-schema writes z.codec and jsonSchema with explicit target

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (1 statements)

Offsets count characters in the text export of the Drive doc.

- Migration from Effect - fully automatic, supplement (1 Dec late: SP-34 to SP-41) (https://docs.google.com/document/d/1nPI902f2enVsxVFaWgssn44L4mNtes4U7pMAEP2lVyo/edit), section "2.2b", offset 3400, line 25: "- **Q-MIG-28 (raised by the text pass H12, not by the user):** does the migration write `strict: true` on `jso"

### D-129 includeCause compat and process/console placement (Q-14 and Q-04)

Status: open, asked 2026-12-02 (from the issue plan, T-1600). Source ids: Q-04; DL-124, Q-14; D-24; DL-115; DL-66.

#### Question

Two questions in one record. Q-14: Effect RPC defect encoding includes the cause by default, D-24 sends none; migrate with includeCause: true compat? Q-04: move process and console reads flagged by no-ambient-deps into deps.ts/config.ts?

#### Options

- a Q-14 no cause by default, Q-04 move
- b Q-14 includeCause: true as @deprecated compat, Q-04 move
- c leave both and report

#### Recommended

a (Q-04 move recommended in docs)

#### Safe default

If nobody answers, we build this: report both, no automatic change

#### Blocks

- nothing yet

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (2 statements)

Offsets count characters in the text export of the Drive doc.

- Voice agenda 2026-12-02 (https://docs.google.com/document/d/1QY9-keFYeFYDeHajUEAeKyn0VfJaj-9wIuI11o_366M/edit), section "Q-14 RPC defect cause", offset 12347, line 274: "**Question.** Effect's RPC defect encoding leaves out the stack but includes the cause by default. D-24 sends "
- Voice agenda 2026-12-02 (https://docs.google.com/document/d/1QY9-keFYeFYDeHajUEAeKyn0VfJaj-9wIuI11o_366M/edit), section "Q-04 router judgement", offset 4635, line 83: "2. `no-ambient-deps` on `process` (`ensure-endpoint.ts:135`) and `console` (`src/metrics.ts:16`). Recommend: m"

### D-130 confirm synthetic mapping rows Imports.add/remove, Run.provide (Q-26 / T-1300)

Status: open, asked 2026-12-02 (from the issue plan, T-1600). Source ids: Q-26; T-1300; T-1415.

#### Question

Confirm the synthetic mapping rows Imports.add, Imports.remove and Run.provide used by migrate rules?

#### Options

- a confirm
- b replace with direct rewrite helpers

#### Recommended

a

#### Safe default

If nobody answers, we build this: a: keep the rows

#### Blocks

- nothing yet

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (1 statements)

Offsets count characters in the text export of the Drive doc.

- Voice agenda 2026-12-02 (https://docs.google.com/document/d/1QY9-keFYeFYDeHajUEAeKyn0VfJaj-9wIuI11o_366M/edit), section "Q-26 team rulings", offset 20012, line 478: "1. Synthetic mapping rows `Imports.add`, `Imports.remove`, `Run.provide` (T-1300, T-1415)."

### D-131 API report, changesets and provenance publishing (D-59, Q-C39-04)

Status: open, asked 2026-12-02 (from the issue plan, T-1600). Source ids: D-59, Q-31; D-59, Q-C38-01, QG-06, D-59, Q-C39-04, D-59.

#### Question

Adopt a committed api-extractor report per package with a changeset gate, and publish via changesets with npm provenance, one version for all packages, no promotion step?

#### Options

- a api-extractor report + changesets + provenance, one version, publish to latest (R5 D-59)
- b hand-written API snapshot and manual release notes
- c defer until after the first release

#### Recommended

a, first publish only on the user's word (versions stay 0.1.0 until then)

#### Safe default

If nobody answers, we build this: a report and gate built, no publish step until the user says so

#### Blocks

- chore(tools): committed API report per package and diff gate in CI
- chore(repo): changesets for versioning and a generated changelog
- ci(release): publish workflow to npm and JSR with provenance and a CycloneDX SBOM

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (5 statements)

Offsets count characters in the text export of the Drive doc.

- R5 D-59 Release engineering gates (https://docs.google.com/document/d/1xbOLo9Q2CGhXNXgniV4WtIsqO6pRmobenq23M3BoTNc/edit), section "Recommended answers", offset 2049, line 29: "| Q-C38-01 | Which tool is the API surface gate? | A committed API report per package, checked in CI. |"
- Migration from Effect - fully automatic part 3 of 8 (2.1 Guided and manual groups of the mapped rows … 2.2 Open rows) (https://docs.google.com/document/d/1QTky9w95zmrUoNvHRsrmUXLq5yHpneQubiOgnbk41zY/edit), section "2.2 Open rows", offset 26221, line 105: "| D-59 | Release gates | 8 | a: API report and size gates (our repo; user code: import deletion) |"
- Voice agenda 2026-12-02 (https://docs.google.com/document/d/1QY9-keFYeFYDeHajUEAeKyn0VfJaj-9wIuI11o_366M/edit), section "Q-31 D-51..D-64", offset 24170, line 567: "- D-59 release gates: API report per package, size gate."
- R5 D-59 Release engineering gates (https://docs.google.com/document/d/1xbOLo9Q2CGhXNXgniV4WtIsqO6pRmobenq23M3BoTNc/edit), section "Recommended answers", offset 2407, line 32: "| Q-C39-04 | Release flow? | Changesets with provenance, fixed versioning, publish to `latest`; no promotion s"
- R5 Index (https://docs.google.com/document/d/10gXGVoTNIFsBSybjWbqoKZeu1d_cUYmziC1cwm1Wx5g/edit), section "Decisions table", offset 15803, line 93: "| D-59 |  | Release engineering gates | open | a: API gate: a committed API report per package, failing CI whe"

### D-132 ST-46 dependency deny-list as a reusable CI step (ST-46, D-31)

Status: open, asked 2026-12-02 (from the issue plan, T-1600). Source ids: BP-01,ST-46, D-31, Q-29; D-31; ST-46, ST-46, ST-46,D-31.

#### Question

Add the ST-46 check (deny effect and @effect/*) to the Zephyr org CI as a reusable step with an expiring allow-list, keeping the router rewrite as pilot 1 (DL-128)?

#### Options

- a yes, reusable step with dated shrinking allow-list
- b only in this repo
- c no org-wide check

#### Recommended

a

#### Safe default

If nobody answers, we build this: b: the check lives only in this repo (see licence and dependency check issue)

#### Blocks

- chore(tools): licence allow-list and no-Effect dependency check over the lockfile

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (7 statements)

Offsets count characters in the text export of the Drive doc.

- R3 Case study: Stripe webhook router on Effect (https://docs.google.com/document/d/1phhtjY3bkSd9XcWjkdc41wqxhTBmWrivPlBJYw7dsp8/edit), section "5. Recommendation for the pull request", offset 12421, line 148: "2. Add the ST-46 CI check that G8 promises ("CI checks dependencies and file types against this rule"). It is "
- R5 D-31 Zephyr follow-ups: ST-46 pull request, CI check, pilot (https://docs.google.com/document/d/1PN8HTtAmHvm0Re6z3E4IDK3DUwb5fF8aClrF2GYdkvk/edit), section "Status / open question", offset 70, line 4: "Status:** open (recommended option below, not decided)"
- R5 D-31 Zephyr follow-ups: ST-46 pull request, CI check, pilot (https://docs.google.com/document/d/1PN8HTtAmHvm0Re6z3E4IDK3DUwb5fF8aClrF2GYdkvk/edit), section "Recommended answers", offset 961, line 19: "Request changes on the pull request citing ST-46, add the ST-46 CI check, and make the router the S2 pilot | A"
- R5 Index (https://docs.google.com/document/d/10gXGVoTNIFsBSybjWbqoKZeu1d_cUYmziC1cwm1Wx5g/edit), section "Decisions table", offset 9670, line 65: "| D-31 | U | Zephyr follow-ups: ST-46 pull request, CI check, pilot | open | a: Request changes on the pull re"
- Voice agenda 2026-12-02 (https://docs.google.com/document/d/1QY9-keFYeFYDeHajUEAeKyn0VfJaj-9wIuI11o_366M/edit), section "Q-29 ST-46 CI check", offset 22016, line 525: "**Question.** The pilot part of D-31 is answered. Add a CI check that fails on `effect` / `@effect/*` imports "
- R3 Case study: Stripe webhook router on Effect (https://docs.google.com/document/d/1phhtjY3bkSd9XcWjkdc41wqxhTBmWrivPlBJYw7dsp8/edit), section "5. Recommendation for the pull request", offset 13130, line 156: "- BP-02 A guardrail without a check is advisory. Source type: industry recommendation (policy as code). Questi"
- G8 Standards, patterns and schemas (inherited) (https://docs.google.com/document/d/1luZWqyCjxkx2pqVl9OEHmtcAjXPulYZ8MYSzRS7nULc/edit), section "Best practices", offset 5958, line 185: "- BP-01 ST-46 needs a check. Source type: own design rule (G8 promises a CI check). Finding (R3): zephyr-iac-e"

### D-133 pre-1.0 tool pins and type-aware rule hosting (Q-LT-02..16, Q-API-lint-04)

Status: open, asked 2026-12-02 (from the issue plan, T-1600). Source ids: Q-API-lint-04, D-64, Q-LT-02,, Q-LT-09,, Q-LT-10,, Q-LT-11,, Q-LT-12,, Q-LT-16,DL-36.

#### Question

Which exact versions are pinned for Rslint, oxlint, TypeScript 7 and typescript-eslint, who hosts type-aware rules, and do we document TS 5.9/6.0 side by side while typescript-eslint rejects TS 7?

#### Options

- a pin exact versions, ESLint typed preset for type-aware rules, document side-by-side TS
- b wait for rslint type-aware support
- c TS 5.9 only until typescript-eslint supports 7

#### Recommended

a

#### Safe default

If nobody answers, we build this: a: exact pins from the current lockfile, typed preset as is, a docs note

#### Blocks

- chore(tools): TypeScript 7 as the compiler of record, 5.9 kept for typescript-eslint

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (7 statements)

Offsets count characters in the text export of the Drive doc.

- Lint and tooling plan part 5 of 5 (5. Presets … 7.2 Spikes) (https://docs.google.com/document/d/1ZDbZVeSqwn1-APy2UceUxbm6bbqEK82Qlt919XHkO3Q/edit), section "7.1 Open questions (not decided here)", offset 6272, line 53: "| Q-LT-02 | The 4 type-aware rules (`no-orphan-promise`, `no-tag-on-data`, `no-unmapped-failure`, `no-leaky-fa"
- Lint and tooling plan part 5 of 5 (5. Presets … 7.2 Spikes) (https://docs.google.com/document/d/1ZDbZVeSqwn1-APy2UceUxbm6bbqEK82Qlt919XHkO3Q/edit), section "7.1 Open questions (not decided here)", offset 9046, line 60: "| Q-LT-09 | Pin policy for pre-1.0 tools (Rslint 0.10.1, Rstest 0.12.6, Rstest 1.0.0-beta.1 on `beta`). | Exac"
- Lint and tooling plan part 5 of 5 (5. Presets … 7.2 Spikes) (https://docs.google.com/document/d/1ZDbZVeSqwn1-APy2UceUxbm6bbqEK82Qlt919XHkO3Q/edit), section "7.1 Open questions (not decided here)", offset 9276, line 61: "| Q-LT-10 | Bun and Deno: does "Rstest first" need Rstest itself to run there? | No: test the built `dist` und"
- Lint and tooling plan part 5 of 5 (5. Presets … 7.2 Spikes) (https://docs.google.com/document/d/1ZDbZVeSqwn1-APy2UceUxbm6bbqEK82Qlt919XHkO3Q/edit), section "7.1 Open questions (not decided here)", offset 9547, line 62: "| Q-LT-11 | `api-extractor` 7.60.2 pins TypeScript 6.0.3 and `attw` core pins 5.6.1-rc. Do they read d.ts buil"
- Lint and tooling plan part 5 of 5 (5. Presets … 7.2 Spikes) (https://docs.google.com/document/d/1ZDbZVeSqwn1-APy2UceUxbm6bbqEK82Qlt919XHkO3Q/edit), section "7.1 Open questions (not decided here)", offset 9802, line 63: "| Q-LT-12 | Residual verification: 3 typescript-eslint strict rules not native in Rslint; the unicorn transiti"
- Lint and tooling plan part 5 of 5 (5. Presets … 7.2 Spikes) (https://docs.google.com/document/d/1ZDbZVeSqwn1-APy2UceUxbm6bbqEK82Qlt919XHkO3Q/edit), section "7.1 Open questions (not decided here)", offset 11390, line 67: "| Q-LT-16 | New 29 Nov evening. unicorn `prefer-error-is-error` needs `Error.isError`. Node ≥ 24 has it (DL-36"
- R5 D-64 API-spec questions (Q-API): recommended answers from the API specs part 2 of 4 (codemod … otel) (https://docs.google.com/document/d/10VPzKW0Atb2v6yO8F48a8LbNhUpw43MAmDNTZ9ipc5w/edit), section "Question table", offset 19075, line 57: "| Q-API-lint-04 | [lint.md] `typescript-eslint` does not accept TypeScript 7 (peer `<6.1.0`). Wait, or documen"

### D-134 docs site stack and launch channels (Q-28, D-17, D-19, D-20, Q-P04-04, Q-RB-03)

Status: open, asked 2026-12-02 (from the issue plan, T-1600). Source ids: D-20, Q-28; D-17; D-19; D-20; RISK-06, Q-P04-04,D-20, Q-P04-05,Q-P06-02,Q-U-P02-23,D-20, Q-RB-03,D-20, Q-RB-03,Q-P04-04, Q-U-ROW-07,D-20, Q-U-ROW-08,D-20, Q-U-ROW-10,D-20, Q-U-ROW-11,D-20.

#### Question

Confirm Astro + Starlight, one generated Changelog page, no blog or podcast, GitHub Atom feed, playground only after 0.1 (links-only)?

#### Options

- a Astro Starlight, one Changelog page from changesets, no blog or podcast, links-only playground
- b add a blog
- c other generator

#### Recommended

a

#### Safe default

If nobody answers, we build this: a

#### Blocks

- feat(docs): site skeleton for better-effect.website (static, Astro + Starlight assumed)
- feat(docs): bootstrap the better-effect/website repo and deploy to better-effect.website

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (13 statements)

Offsets count characters in the text export of the Drive doc.

- Voice agenda 2026-12-02 (https://docs.google.com/document/d/1QY9-keFYeFYDeHajUEAeKyn0VfJaj-9wIuI11o_366M/edit), section "Q-28 product name and site", offset 21300, line 510: "**Question.** Is the product name "better-effect" now (site and npm org say so)? And the site stack?"
- R4 Reconciliation part 1 of 2 (https://docs.google.com/document/d/17f-ihabosHzlMROcjd4o6VoM6dNuR5J3HdnMj40e7lE/edit), section "4. Design disagreements", offset 11691, line 125: "| 5 | "Releases and notes" (P04) vs "Changelog" (P06) | pages registry | **Q-RB-03** (proposal: "Changelog", t"
- R5 D-20 Site channels: blog, changelog name, playground, podcast, feed (https://docs.google.com/document/d/1HLPFuIPnghZLj2Eaxx89b6QEm5cQ5OalKHCNQ24IG3Q/edit), section "Recommended answers", offset 1210, line 19: "Lean launch: no blog, no podcast; one generated page "Changelog" (alias "Releases and notes"); the GitHub rele"
- R5 D-20 Site channels: blog, changelog name, playground, podcast, feed (https://docs.google.com/document/d/1HLPFuIPnghZLj2Eaxx89b6QEm5cQ5OalKHCNQ24IG3Q/edit), section "Recommended answers", offset 2552, line 29: "Q-P04-04 | Run a blog? | No blog at launch; "Changelog" generated from changesets. |"
- R5 D-20 Site channels: blog, changelog name, playground, podcast, feed (https://docs.google.com/document/d/1HLPFuIPnghZLj2Eaxx89b6QEm5cQ5OalKHCNQ24IG3Q/edit), section "Recommended answers", offset 2639, line 30: "Q-RB-03 | Page name "Changelog" or "Releases and notes"? | "Changelog", with "Releases and notes" as an alias."
- R5 D-20 Site channels: blog, changelog name, playground, podcast, feed (https://docs.google.com/document/d/1HLPFuIPnghZLj2Eaxx89b6QEm5cQ5OalKHCNQ24IG3Q/edit), section "Recommended answers", offset 2754, line 31: "Q-P04-05 | Host a playground or link out? (same as Q-P06-02) | Link out to a sandbox template and keep an `exa"
- R5 D-20 Site channels: blog, changelog name, playground, podcast, feed (https://docs.google.com/document/d/1HLPFuIPnghZLj2Eaxx89b6QEm5cQ5OalKHCNQ24IG3Q/edit), section "Recommended answers", offset 3080, line 35: "Q-U-ROW-07 | Blog post template page. | platform-note pointing to "Changelog"; no post template. |"
- R5 D-20 Site channels: blog, changelog name, playground, podcast, feed (https://docs.google.com/document/d/1HLPFuIPnghZLj2Eaxx89b6QEm5cQ5OalKHCNQ24IG3Q/edit), section "Recommended answers", offset 3181, line 36: "Q-U-ROW-08 | Blog index page. | platform-note pointing to "Changelog" and GitHub Releases. |"
- R5 D-20 Site channels: blog, changelog name, playground, podcast, feed (https://docs.google.com/document/d/1HLPFuIPnghZLj2Eaxx89b6QEm5cQ5OalKHCNQ24IG3Q/edit), section "Recommended answers", offset 3276, line 37: "Q-U-ROW-10 | Page "Playground and examples". | keep, as a links page (sandbox template, `examples/`). |"
- R5 D-20 Site channels: blog, changelog name, playground, podcast, feed (https://docs.google.com/document/d/1HLPFuIPnghZLj2Eaxx89b6QEm5cQ5OalKHCNQ24IG3Q/edit), section "Recommended answers", offset 3382, line 38: "Q-U-ROW-11 | Podcast section in "Community and support". | platform-note: no podcast. |"
- R5 D-20 Site channels: blog, changelog name, playground, podcast, feed (https://docs.google.com/document/d/1HLPFuIPnghZLj2Eaxx89b6QEm5cQ5OalKHCNQ24IG3Q/edit), section "Recommended answers", offset 3472, line 39: "Q-U-ROW-12 | Site feed. | platform-note: the GitHub releases Atom feed. |"
- R5 D-20 Site channels: blog, changelog name, playground, podcast, feed (https://docs.google.com/document/d/1HLPFuIPnghZLj2Eaxx89b6QEm5cQ5OalKHCNQ24IG3Q/edit), section "Status / open question", offset 2424, line 24: "Option c is a cheap later step.   | Question | Asked | Recommended answer (not decided unless marked"
- R5 Index (https://docs.google.com/document/d/10gXGVoTNIFsBSybjWbqoKZeu1d_cUYmziC1cwm1Wx5g/edit), section "Decisions table", offset 6993, line 54: "| D-20 | U | Site channels: blog, changelog name, playground, podcast, … | open | a: Lean launch: no blog, no "

### D-135 product name (D-17, Q-P04-01)

Status: open, asked 2026-12-02 (from the issue plan, T-1600). Source ids: D-17, Q-23; Q-28; T-1151, RISK-06; Q-RP-02.

#### Question

Keep @better-effect/ as the single placeholder or choose the final product name?

#### Options

- a keep better-effect (R5: close D-17 with better-effect)
- b choose another name before 0.2

#### Recommended

a

#### Safe default

If nobody answers, we build this: a: placeholder stays

#### Blocks

- nothing yet

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (3 statements)

Offsets count characters in the text export of the Drive doc.

- R5 Order of discussion (https://docs.google.com/document/d/1d9EW1m9Y6GIgc_i0DwZjgDhsM3UYyfaYaq1UAoRPQ04/edit), section "Order table", offset 3191, line 22: "| 11 | D-17 Product name and npm scope | Removes the two-scope inconsistency between the design docs and the c"
- Voice agenda 2026-12-02 (https://docs.google.com/document/d/1QY9-keFYeFYDeHajUEAeKyn0VfJaj-9wIuI11o_366M/edit), section "Q-23 naming leftovers", offset 18744, line 438: "- Leftover `be` names (`be-migration/` folder, plugin namespace `be`, `*.be-probe.ts`, `new-in-be`): keep unti"
- G0 Index (https://docs.google.com/document/d/1potqmB_egmw5I0GSb2ziFsalNhMd3xvDx06O4tcQZ84/edit), section "Open questions", offset 15995, line 164: "Still open: the product name (R1 RISK-06), the Stripe pilot order, the ST-46 change request on the zephyr-iac-"

### D-136 imprint operator name and address (Q-P04-07, D-19)

Status: open, asked 2026-12-02 (from the issue plan, T-1600). Source ids: Q-P04-07,D-19.

#### Question

What are the legal entity name and address for the imprint of the docs site (the entity owning the npm scope)?

#### Options

- a user supplies name and address
- b use a placeholder and block the public launch

#### Recommended

a

#### Safe default

If nobody answers, we build this: b: imprint page with a marked placeholder, no public launch

#### Blocks

- feat(docs): site skeleton for better-effect.website (static, Astro + Starlight assumed)

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (1 statements)

Offsets count characters in the text export of the Drive doc.

- R5 D-19 Site platform: generator, hosting, operator, docs versioning (https://docs.google.com/document/d/1UfCtpD_2EVYL2Au5Y1Aw5i2TVwhex5Kl4FFsIII8sSc/edit), section "Status / open question", offset 2291, line 31: "Q-P04-07 | Which entity and address handle conduct and privacy reports? | The entity that owns the npm scope a"

### D-137 UI state and query libraries page (D-27, Q-P3-16, Q-C05-01, Q-C05-02)

Status: open, asked 2026-12-02 (from the issue plan, T-1600). Source ids: D-27, D-27,Q-P3-16,Q-B-coreother05-02, Q-C05-01,D-27, Q-C05-02,D-27.

#### Question

Docs recommend TanStack Query plus nanostores, jotai as the React-only alternative, with the Register declaration shown?

#### Options

- a TanStack Query + nanostores, jotai React-only alternative (R5)
- b only TanStack Query
- c no recommendation

#### Recommended

a

#### Safe default

If nobody answers, we build this: a

#### Blocks

- nothing yet

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (4 statements)

Offsets count characters in the text export of the Drive doc.

- R5 D-27 UI state: render-state type, invalidation hub, recommended libraries (https://docs.google.com/document/d/13XE36tjFhGz0NNwoxkUyu4zDJhLdcR5d1KgJqTjityw/edit), section "Recommended answers", offset 3163, line 34: "Q-C05-01 | One recommended library pair for the docs page? | TanStack Query plus nanostores; jotai listed as t"
- R5 D-27 UI state: render-state type, invalidation hub, recommended libraries (https://docs.google.com/document/d/13XE36tjFhGz0NNwoxkUyu4zDJhLdcR5d1KgJqTjityw/edit), section "Recommended answers", offset 3304, line 35: "Q-C05-02 | Typed errors in suspense and error boundaries? | Narrow by `_tag` at the boundary by default; show "
- R5 D-27 UI state: render-state type, invalidation hub, recommended libraries (https://docs.google.com/document/d/13XE36tjFhGz0NNwoxkUyu4zDJhLdcR5d1KgJqTjityw/edit), section "Recommended answers", offset 1312, line 19: "docs recommend one pair (a query library for server state, a small store for client state) and show narrowing "
- VOICE-DECISIONS-2026-11-29 part 1 of 3 (https://docs.google.com/document/d/1nkW-8x5X0db7_GX9IaOoWVHTWC6KOmYSX7DZSURGi4g/edit), section "4. UI", offset 12926, line 92: "- Effect's UI layer (Effect Atom: `effect/unstable/reactivity`, `@effect/atom-react` / solid / vue, AsyncResul"

### D-138 time and random guidance (D-09, D-11, D-21, Q-C08-07, Q-P03-04)

Status: open, asked 2026-12-02 (from the issue plan, T-1600). Source ids: D-09, D-21, Q-C08-07, Q-P03-04 CC-02.

#### Question

Docs guide epoch ms and Duration, Temporal optional, and state that random is not for secrets?

#### Options

- a as recommended
- b add a Temporal page

#### Recommended

a

#### Safe default

If nobody answers, we build this: a

#### Blocks

- nothing yet

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (4 statements)

Offsets count characters in the text export of the Drive doc.

- R5 D-09 Ambient random() on the op context (https://docs.google.com/document/d/1k4RWIUF-sEsekBgTpIuvoEAipgPjszxatFBF10eoVG4/edit), section "R5 D-09 Ambient random() on the op context", offset 1564, line 19: "docs must say "not for secrets, use `crypto`"."
- R5 D-13 Runtime floor (C-02) (https://docs.google.com/document/d/1bJN3_KluvXX4vytduzt-ut6gZur4h6E36ZnwHgq48Ms/edit), section "R5 D-13 Runtime floor (C-02)", offset 3293, line 32: "No. Epoch milliseconds and `Intl` are the default; Temporal is shown as an optional spelling and is never a ru"
- R5 D-11 Time source: timeout under fakeClock, and a monotonic reading (https://docs.google.com/document/d/1VQFqYwbo5wZuI9j_v3UO5YwRTquFd0NJFTkKwXe2IMQ/edit), section "R5 D-11 Time source: timeout under fakeClock, and a monotoni", offset 2983, line 32: "Yes. Change CC-02 to "timeouts use the context clock"."
- R5 D-21 Duration inputs: milliseconds only? (https://docs.google.com/document/d/16904uzT6vM0ArbGchhtBBkaUtMjeSj3wz193QCnFT7s/edit), section "Recommended answers", offset 1244, line 19: "docs show `5 * 60_000` and, as an optional spelling, `Temporal.Duration.from(…).total('milliseconds')` | API: "

### D-139 validators page, JSON Schema table and wire error shape (D-32, D-33)

Status: open, asked 2026-12-02 (from the issue plan, T-1600). Source ids: D-33, DL-134,Q-C28-01, Q-B-schema01-01,D-32, Q-B-schema03-04, D-62, Q-B-schema04-07, D-62, Q-B-schema05-03, D-62, Q-B-schema06-01, D-62, Q-B-schema06-05, D-62, Q-RB-01,D-32, Q-U-P03-05,D-24.

#### Question

Confirm the validators page content: JSON Schema table, fixed wire error shape, model variants as table-first for SQL and zod pick/omit/partial otherwise (DL-134), and answers for the open schema and id recipe questions?

#### Options

- a accept R5 recommendations; DL-134 is already decided
- b answer per question

#### Recommended

a

#### Safe default

If nobody answers, we build this: a for decided rows, spec assumption for the open Q-B-schema rows

#### Blocks

- nothing yet

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (10 statements)

Offsets count characters in the text export of the Drive doc.

- R5 D-24 Failures that cross a process boundary (schema-backed Tagged) (https://docs.google.com/document/d/1L73Plo2ZgXvMGXcM-VKIITto0ekUM3za_r97oODvlCs/edit), section "Recommended answers", offset 3570, line 33: "Q-U-P03-05 | Is a schema-described error needed? | Same answer: a fixed wire shape and a documented rebuild pa"
- R5 D-32 ParseError: name, fields and decode runtime behaviour (https://docs.google.com/document/d/1QbBN3HGu-JCs1NvER71l8UuWXFJAwjbearhry3UCYv0/edit), section "Recommended answers", offset 4398, line 35: "Q-B-schema01-01 | Run the conformance suite with dynamic code generation disabled? | Yes; each recommended val"
- R5 D-32 ParseError: name, fields and decode runtime behaviour (https://docs.google.com/document/d/1QbBN3HGu-JCs1NvER71l8UuWXFJAwjbearhry3UCYv0/edit), section "Recommended answers", offset 4106, line 32: "app-defined parse failures take domain names; third-party types with the same name are imported under an alias"
- R5 D-33 JSON Schema export from @better-effect/schema (https://docs.google.com/document/d/1HEZUjhyfsHYUOB9EBKwh5nSmaLV6qJR7_021baSJUxM/edit), section "Recommended answers", offset 1718, line 19: "one table "how to make your validator provide JSON Schema". Risk: depends on validator support. |"
- R5 D-34 Model variants (one entity, several shapes) (https://docs.google.com/document/d/1ZEpvAxHfrzNQ8p3Ro6Y0fV9br6kKhhmhHjNhEmSV4AY/edit), section "DECIDED (user)", offset 143, line 4: "no variant or repository helper in new code (table-first with the query builder's schema generator, otherwise "
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 3 of 3 (schema) (https://docs.google.com/document/d/1mgQs_L_nY4WWJWHR-VJC7fXOxCIgLqDq4HmqzvN8V-w/edit), section "Question table", offset 4609, line 22: "| Q-B-schema03-04 | JSON text inside a string field: do we ship a small helper (for example `jsonString(schema"
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 3 of 3 (schema) (https://docs.google.com/document/d/1mgQs_L_nY4WWJWHR-VJC7fXOxCIgLqDq4HmqzvN8V-w/edit), section "Question table", offset 8521, line 30: "| Q-B-schema04-07 | Does better-effect export a stack-safe, cycle-safe JSON-value guard (assumed name `isJsonV"
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 3 of 3 (schema) (https://docs.google.com/document/d/1mgQs_L_nY4WWJWHR-VJC7fXOxCIgLqDq4HmqzvN8V-w/edit), section "Question table", offset 10498, line 34: "| Q-B-schema05-03 | Do the docs ship a tested recipe (a snippet, not an export) that turns bracket and dot not"
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 3 of 3 (schema) (https://docs.google.com/document/d/1mgQs_L_nY4WWJWHR-VJC7fXOxCIgLqDq4HmqzvN8V-w/edit), section "Question table", offset 12539, line 38: "| Q-B-schema06-01 | The ledger recipe for time-ordered ids is `uuidv7({ msecs: now() })` (the `uuid` package)."
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 3 of 3 (schema) (https://docs.google.com/document/d/1mgQs_L_nY4WWJWHR-VJC7fXOxCIgLqDq4HmqzvN8V-w/edit), section "Question table", offset 14591, line 42: "| Q-B-schema06-05 | Do the docs publish a recipe table for the four old optional-key shapes (default, exact ke"

### D-140 Drizzle on Durable Objects, embedded DB migrations (D-57)

Status: open, asked 2026-12-02 (from the issue plan, T-1600). Source ids: Q-B-coreother03-01, D-57, Q-C36-01, D-57, Q-C36-03, D-57, Q-C37-01.

#### Question

Docs show Drizzle plus raw sql.exec on Durable Objects (no community dialects named); embedded DB migrations run in the wire factory; a migrate() recipe reports missing files as a typed MigrationFailed?

#### Options

- a yes to all three (R5)
- b migrations outside the wire factory
- c untyped error for missing files

#### Recommended

a

#### Safe default

If nobody answers, we build this: a

#### Blocks

- nothing yet

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (4 statements)

Offsets count characters in the text export of the Drive doc.

- R5 D-14 Packages vs recipes: one rule for every product area (https://docs.google.com/document/d/1Q41GkBkFxb6omSDS9xJGqfnEUwC6W5Ana6_zLLm3Chk/edit), section "R5 D-14 Packages vs recipes: one rule for every product area", offset 5769, line 43: "Document Drizzle as the builder path on Durable Objects plus raw `sql.exec`; no shipped dialect."
- R5 D-57 SQL integrations: helpers, error classifier, edge cases (https://docs.google.com/document/d/1C3W2ZW1Vzz-NFqfumdvKgzQ_-Qz4xIcu-wO47yQbq9U/edit), section "Recommended answers", offset 2713, line 30: "| Q-C36-01 | Name community dialects in docs? | No; first-party routes only. |"
- R5 D-57 SQL integrations: helpers, error classifier, edge cases (https://docs.google.com/document/d/1C3W2ZW1Vzz-NFqfumdvKgzQ_-Qz4xIcu-wO47yQbq9U/edit), section "Recommended answers", offset 2976, line 32: "| Q-C36-03 | Migrations for embedded databases? | A documented exception: run the builder's migrate step in th"
- R5 D-57 SQL integrations: helpers, error classifier, edge cases (https://docs.google.com/document/d/1C3W2ZW1Vzz-NFqfumdvKgzQ_-Qz4xIcu-wO47yQbq9U/edit), section "Recommended answers", offset 3106, line 33: "| Q-B-coreother03-01 | Missing or unloadable migration files in the `migrate()` recipe: typed failure or defec"

### D-141 OpenTelemetry docs and setup per runtime and who flushes (D-44, D-25)

Status: open, asked 2026-12-02 (from the issue plan, T-1600). Source ids: D-01, D-44, Q-B-misc01-03, D-62, Q-C24-01,D-25, Q-C24-02, Q-U-P02-07,D-36, Q-U-P02-24, D-60.

#### Question

Docs: native runtime tracing first, else unified trace SDK with an OTLP HTTP exporter flushed via waitUntil; the app flushes in onShutdown, serverless per invocation; one page with a section per runtime?

#### Options

- a as recommended
- b only Node documented in 1.0

#### Recommended

a

#### Safe default

If nobody answers, we build this: a

#### Blocks

- nothing yet

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (8 statements)

Offsets count characters in the text export of the Drive doc.

- R5 D-44 OpenTelemetry setup on fetch-only runtimes (https://docs.google.com/document/d/1ECPfPiVm3rycvVyyC_aAT405tGES-e-teAq7t0_J28o/edit), section "Decision options", offset 1269, line 19: "Docs: one section per runtime on "Observability with OpenTelemetry". Risk: native tracing differs per vendor. "
- R5 D-36 Core call shape and small guarantees (https://docs.google.com/document/d/1GbwOyRJRckT3LVAW9GigX_AaGjPdWM_gSdayZQ_mqZc/edit), section "Recommended answers", offset 3748, line 35: "Q-U-P02-07 | Deep recursion through `await use`. | Document as a caveat (stack-safe, one promise per level); n"
- R5 D-60 Docs pipeline: sources of truth and example testing (https://docs.google.com/document/d/1CRXbUAXyXZ7XALlYLU0YlQNhmM_ysD7uL70azGtgRYY/edit), section "Recommended answers", offset 3015, line 35: "| Q-U-P02-24 | Browser and edge story for files? | One short note (origin-private file system, object storage "
- R5 D-01 settle: call shape and outcome shape (https://docs.google.com/document/d/1cMiy1WOFy2gKKB7T3YbRAtUgURQ0gccyDADF4lUz3ug/edit), section "R5 D-01 settle: call shape and outcome shape", offset 3170, line 27: "The price is one mechanical pass over 137 snippets, which R-A already knows how to do."
- R5 D-44 OpenTelemetry setup on fetch-only runtimes (https://docs.google.com/document/d/1ECPfPiVm3rycvVyyC_aAT405tGES-e-teAq7t0_J28o/edit), section "Questions table", offset 2057, line 29: "| Q-C24-02 | Recommended and tested setup on fetch-only runtimes? | Native runtime tracing where present; othe"
- R5 Index (https://docs.google.com/document/d/10gXGVoTNIFsBSybjWbqoKZeu1d_cUYmziC1cwm1Wx5g/edit), section "Decisions table", offset 12566, line 78: "| D-44 |  | OpenTelemetry setup on fetch-only runtimes | open | a: Prefer the runtime's native tracing where i"
- R5 D-25 runMain: one entry point, exit codes, and who flushes telemetry (https://docs.google.com/document/d/1hBVIDTP_qWGmlGKgppmLriSg-j318UXxHPnMqyfPSqY/edit), section "Recommended answers", offset 1557, line 19: "Telemetry flush is the app's `onExit: () => sdk.shutdown()`; the Lambda and Workers integrations flush per inv"
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 2 of 3 (http … misc) (https://docs.google.com/document/d/1TakGWA3wyqkv8ZiXpSEGDJQi7WGrzobgdTuNOc68dvM/edit), section "Question table", offset 14690, line 56: "| Q-B-misc01-03 | How does an app get one `flush()` for traces, logs and metrics on fetch-only runtimes and La"

### D-142 telemetry helpers are documented recipes, not exports (D-41, D-43)

Status: open, asked 2026-12-02 (from the issue plan, T-1600). Source ids: Q-API-otel-03, D-64, Q-B-coreother03-02, Q-U-P02-16, Q-U-P02-17, Q-U-P02-18, Q-U-P05-04.

#### Question

timed/counted/measured and in-process metric reads and retry-traced-via-onAttempt are tested docs recipes, not package exports?

#### Options

- a recipes only
- b export helpers from the opentelemetry package

#### Recommended

a

#### Safe default

If nobody answers, we build this: a

#### Blocks

- nothing yet

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (6 statements)

Offsets count characters in the text export of the Drive doc.

- R5 D-41 Logger: ambient or declared? (https://docs.google.com/document/d/1jy9_RKSHf3oUbxa5iREiNcp_aljv3pcwr-sr2j8njXs/edit), section "Questions table", offset 2458, line 32: "| Q-U-P02-16 | Log attributes that follow nested ops? | Use span attributes and baggage; `provide(op, { log: c"
- R5 D-43 Metrics for ops (https://docs.google.com/document/d/13k5vYCZZodEQyIfKGqUq9-t8Cr6v7FlvVO5BrHKkQvw/edit), section "Questions table", offset 2022, line 32: "| Q-U-P02-18 | In-process metric reads (for a health endpoint)? | Documented: use an OpenTelemetry metric read"
- R5 D-43 Metrics for ops (https://docs.google.com/document/d/13k5vYCZZodEQyIfKGqUq9-t8Cr6v7FlvVO5BrHKkQvw/edit), section "Questions table", offset 2138, line 33: "| Q-B-coreother03-02 | A `measured(instrument, op)` helper, and how is an aborted op counted? | Recipe only; t"
- R5 D-43 Metrics for ops (https://docs.google.com/document/d/13k5vYCZZodEQyIfKGqUq9-t8Cr6v7FlvVO5BrHKkQvw/edit), section "Questions table", offset 1865, line 30: "| Q-U-P02-17 | `timed` and `counted` wrappers in `@better-effect/otel`? | No; documented recipes. |"
- R5 D-43 Metrics for ops (https://docs.google.com/document/d/13k5vYCZZodEQyIfKGqUq9-t8Cr6v7FlvVO5BrHKkQvw/edit), section "Questions table", offset 1965, line 31: "| Q-U-P05-04 | Same question, reused. | Same: recipes. |"
- R5 D-64 API-spec questions (Q-API): recommended answers from the API specs part 2 of 4 (codemod … otel) (https://docs.google.com/document/d/10VPzKW0Atb2v6yO8F48a8LbNhUpw43MAmDNTZ9ipc5w/edit), section "Question table", offset 22431, line 66: "| Q-API-otel-03 | [otel.md; related D-12] G2 RT-03 says a traced `retry` records the attempt number on each at"

### D-143 docs pipeline sources of truth and tested examples (D-60)

Status: open, asked 2026-12-02 (from the issue plan, T-1600). Source ids: D-60, Q-C01-01, D-60, Q-C38-02, D-60.

#### Question

Is the conversion and API ledger the published source of truth with tested examples, so the migration index, codemod tables and page tables are generated from it?

#### Options

- a ledger is the source, pages generated, examples tested
- b hand-written pages

#### Recommended

a

#### Safe default

If nobody answers, we build this: a

#### Blocks

- nothing yet

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (4 statements)

Offsets count characters in the text export of the Drive doc.

- R5 D-60 Docs pipeline: sources of truth and example testing (https://docs.google.com/document/d/1CRXbUAXyXZ7XALlYLU0YlQNhmM_ysD7uL70azGtgRYY/edit), section "Recommended answers", offset 2437, line 30: "| Q-C38-02 | Source of truth for the migration reference? | The conversion ledger, published as "Migration ind"
- R5 D-60 Docs pipeline: sources of truth and example testing (https://docs.google.com/document/d/1CRXbUAXyXZ7XALlYLU0YlQNhmM_ysD7uL70azGtgRYY/edit), section "Recommended answers", offset 2290, line 29: "| Q-C01-01 | Cookbook: mirror upstream page for page, or regroup? | Regroup by better-effect page; keep a mapp"
- R4 Reconciliation (https://docs.google.com/document/d/1Utbloq87Xcyt_99llKyZerUa2HvMJK8hdLHVgS7i7a4/edit), section "Best practices", offset 1831, line 37: "- BP-01 Treat the API ledger as the per-export authority, and make page tables follow it. Source type: own pro"
- R5 Index (https://docs.google.com/document/d/10gXGVoTNIFsBSybjWbqoKZeu1d_cUYmziC1cwm1Wx5g/edit), section "Decisions table", offset 16005, line 94: "| D-60 |  | Docs pipeline: sources of truth and example testing | open | a: The ledger is the published source"

### D-144 stream recipes instead of operators (D-45, Q-API-stream-07)

Status: open, asked 2026-12-02 (from the issue plan, T-1600). Source ids: D-45, Q-API-stream-07, D-64, Q-API-wire-03, D-64, Q-B-coreconc04-07, Q-B-coreconc04-09, Q-B-http03-07, D-62, Q-C30-02.

#### Question

WebSocket bridge, zip/zipLatest/changes, shared topic and stream retry are docs recipes instead of stream operators?

#### Options

- a recipes only
- b ship operators in the stream package

#### Recommended

a

#### Safe default

If nobody answers, we build this: a

#### Blocks

- nothing yet

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (7 statements)

Offsets count characters in the text export of the Drive doc.

- R5 D-45 @better-effect/stream operator set and naming (https://docs.google.com/document/d/1MiBtbKRzSt_vfY0GLP3iEe4H4muPo5qj1bmdb2H3XQk/edit), section "Questions table", offset 2678, line 32: "| Q-C30-02 | A WebSocket bridge in `@better-effect/stream`? | Recipe on "Sockets: use the runtime"; no export."
- R5 D-45 @better-effect/stream operator set and naming (https://docs.google.com/document/d/1MiBtbKRzSt_vfY0GLP3iEe4H4muPo5qj1bmdb2H3XQk/edit), section "Decision options", offset 1425, line 19: "no `zip`, `zipLatest` or `changes` (docs show a generator each); WebSocket bridging is a recipe | API: one ren"
- R5 D-45 @better-effect/stream operator set and naming (https://docs.google.com/document/d/1MiBtbKRzSt_vfY0GLP3iEe4H4muPo5qj1bmdb2H3XQk/edit), section "Questions table", offset 3487, line 38: "| Q-B-coreconc04-07 | Sharing one source among consumers: eager `topic` recipe or a reference-counted share? |"
- R5 D-45 @better-effect/stream operator set and naming (https://docs.google.com/document/d/1MiBtbKRzSt_vfY0GLP3iEe4H4muPo5qj1bmdb2H3XQk/edit), section "Questions table", offset 3838, line 40: "| Q-B-coreconc04-09 | A stream-level retry operator? | Recipe only. |"
- R5 D-64 API-spec questions (Q-API): recommended answers from the API specs part 3 of 4 (schedule … test) (https://docs.google.com/document/d/1FrQzhHJSV9pdchO9Z8RkSm2tz-Gs3-6JeafPejTU3oQ/edit), section "Question table", offset 16118, line 54: "| Q-API-stream-07 | [stream.md] Recipes that spawn a background pump (`drainFork`, `mergeLeft`, `toQueue`) und"
- R5 D-64 API-spec questions (Q-API): recommended answers from the API specs part 4 of 4 (wire) (https://docs.google.com/document/d/1YxlrQ2unIxYUCPmBUx6jSAbE5ymfHDPdTyj4hVXmkx8/edit), section "Question table", offset 1214, line 14: "| Q-API-wire-03 | [wire.md] No helper for values without `Symbol.asyncDispose`; recipe `Object.assign(value, {"
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 2 of 3 (http … misc) (https://docs.google.com/document/d/1TakGWA3wyqkv8ZiXpSEGDJQi7WGrzobgdTuNOc68dvM/edit), section "Question table", offset 12726, line 50: "| Q-B-http03-07 | Does closing a WebSocket abort the `AbortSignal` of every in-flight call of that connection "

### D-145 config coercions and .env recipes (D-51, Q-API-config-03)

Status: open, asked 2026-12-02 (from the issue plan, T-1600). Source ids: Q-API-config-03, D-64, Q-B-coreother01-04, Q-B-coreother01-11.

#### Question

Are .env expansion, coercions and the jsonSource export tested docs recipes rather than package API?

#### Options

- a recipes with snippet tests
- b built into config()

#### Recommended

a

#### Safe default

If nobody answers, we build this: a

#### Blocks

- feat(config): config(schema) with ConfigError listing all problems and redacted secrets

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (3 statements)

Offsets count characters in the text export of the Drive doc.

- R5 D-51 @better-effect/config sources: env shape, absence, layering, expansion (https://docs.google.com/document/d/18lYDPxvUwWB7bjsIrf5DwQYNG58-rmXOOZo6XDilTqE/edit), section "Questions table", offset 4224, line 38: "| Q-B-coreother01-11 | `.env` variable expansion? | A tested docs recipe; no library pick until one is re-veri"
- R5 D-51 @better-effect/config sources: env shape, absence, layering, expansion (https://docs.google.com/document/d/18lYDPxvUwWB7bjsIrf5DwQYNG58-rmXOOZo6XDilTqE/edit), section "Questions table", offset 3326, line 31: "| Q-B-coreother01-04 | Coercion helpers as exports or recipes? | Recipes, each with a snippet test owned by th"
- R5 D-64 API-spec questions (Q-API): recommended answers from the API specs part 2 of 4 (codemod … otel) (https://docs.google.com/document/d/10VPzKW0Atb2v6yO8F48a8LbNhUpw43MAmDNTZ9ipc5w/edit), section "Question table", offset 6490, line 27: "| Q-API-config-03 | [config.md; related D-51] `jsonSource`: D-51 names it, no conversion row uses it | Export "

### D-146 which recipe pages ship in 1.0 (D-14, DL-05)

Status: open, asked 2026-12-02 (from the issue plan, T-1600). Source ids: Q-C06-01, Q-C07-07, Q-C14-01, Q-C15-01 Q-C06-02, Q-C17-01, Q-C20-01, Q-C25-02, Q-C26-01, Q-C30-01, Q-C31-01.

#### Question

Which docs-only recipe pages ship in 1.0: AG-UI, chat bots, CLI, crypto errors, Durable Object, GraphQL, Redis, Temporal, exec, tanstack-query bridge?

#### Options

- a all listed as tested docs recipes, none as a package; Durable Object helper not in 1.0
- b subset

#### Recommended

a

#### Safe default

If nobody answers, we build this: a

#### Blocks

- docs(recipes): short recipes with verified npm picks for areas outside scope

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (10 statements)

Offsets count characters in the text export of the Drive doc.

- R5 D-14 Packages vs recipes: one rule for every product area (https://docs.google.com/document/d/1Q41GkBkFxb6omSDS9xJGqfnEUwC6W5Ana6_zLLm3Chk/edit), section "R5 D-14 Packages vs recipes: one rule for every product area", offset 4959, line 37: "Recipe (the forty-line mapper on the page "Agent UIs: bring a protocol package")."
- R5 D-14 Packages vs recipes: one rule for every product area (https://docs.google.com/document/d/1Q41GkBkFxb6omSDS9xJGqfnEUwC6W5Ana6_zLLm3Chk/edit), section "R5 D-14 Packages vs recipes: one rule for every product area", offset 4426, line 34: "Recipe. Out of scope with picks; no chat integration."
- R5 D-14 Packages vs recipes: one rule for every product area (https://docs.google.com/document/d/1Q41GkBkFxb6omSDS9xJGqfnEUwC6W5Ana6_zLLm3Chk/edit), section "R5 D-14 Packages vs recipes: one rule for every product area", offset 5225, line 39: "Recipe (about five lines over a CLI library)."
- R5 D-14 Packages vs recipes: one rule for every product area (https://docs.google.com/document/d/1Q41GkBkFxb6omSDS9xJGqfnEUwC6W5Ana6_zLLm3Chk/edit), section "R5 D-14 Packages vs recipes: one rule for every product area", offset 5952, line 44: "Recipe on "Cryptography: use the platform"."
- R5 D-14 Packages vs recipes: one rule for every product area (https://docs.google.com/document/d/1Q41GkBkFxb6omSDS9xJGqfnEUwC6W5Ana6_zLLm3Chk/edit), section "R5 D-14 Packages vs recipes: one rule for every product area", offset 5425, line 41: "Not in 1.0. Recipe now; first candidate to add when a Zephyr worker uses Durable Objects (admission test 3)."
- R5 D-14 Packages vs recipes: one rule for every product area (https://docs.google.com/document/d/1Q41GkBkFxb6omSDS9xJGqfnEUwC6W5Ana6_zLLm3Chk/edit), section "R5 D-14 Packages vs recipes: one rule for every product area", offset 5275, line 40: "Q-C20-01 | GraphQL: `@better-effect/adapter-graphql` or recipe? | Recipe."
- R5 D-14 Packages vs recipes: one rule for every product area (https://docs.google.com/document/d/1Q41GkBkFxb6omSDS9xJGqfnEUwC6W5Ana6_zLLm3Chk/edit), section "R5 D-14 Packages vs recipes: one rule for every product area", offset 5107, line 38: "Recipe page "Queues and Redis: bring a client library"."
- R5 D-14 Packages vs recipes: one rule for every product area (https://docs.google.com/document/d/1Q41GkBkFxb6omSDS9xJGqfnEUwC6W5Ana6_zLLm3Chk/edit), section "R5 D-14 Packages vs recipes: one rule for every product area", offset 6383, line 47: "Recipe (`execFile` with the op's signal and an app-owned `CommandFailed`)."
- R5 D-14 Packages vs recipes: one rule for every product area (https://docs.google.com/document/d/1Q41GkBkFxb6omSDS9xJGqfnEUwC6W5Ana6_zLLm3Chk/edit), section "R5 D-14 Packages vs recipes: one rule for every product area", offset 6540, line 48: "Recipe on "Durable workflows: bring a durable-execution platform"; candidate under admission test 3."
- R5 D-14 Packages vs recipes: one rule for every product area (https://docs.google.com/document/d/1Q41GkBkFxb6omSDS9xJGqfnEUwC6W5Ana6_zLLm3Chk/edit), section "R5 D-14 Packages vs recipes: one rule for every product area", offset 4571, line 35: "Recipe: the one-line `queryFn` bridge. G2's `@better-effect/adapter-react` (`useOp`) stays the only UI integra"

### D-147 fs recipes list-by-pattern, FsError, resolveWithin (D-60)

Status: open, asked 2026-12-02 (from the issue plan, T-1600). Source ids: Q-B-coreother02-11, D-14, D-60, Q-B-coreother04-14, D-62, Q-C09-03 Q-U-P02-25.

#### Question

Tested recipe for list-by-pattern with app-owned FsError and resolveWithin(root, path) as a docs recipe?

#### Options

- a yes
- b export resolveWithin from a package

#### Recommended

a

#### Safe default

If nobody answers, we build this: a

#### Blocks

- feat(cli): outbound recipes fs.ts (FsError), process.ts (CommandFailed), socket.ts

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (3 statements)

Offsets count characters in the text export of the Drive doc.

- R5 D-14 Packages vs recipes: one rule for every product area (https://docs.google.com/document/d/1Q41GkBkFxb6omSDS9xJGqfnEUwC6W5Ana6_zLLm3Chk/edit), section "R5 D-14 Packages vs recipes: one rule for every product area", offset 6088, line 45: "Recipe (`fromPromise` plus an app-owned `FsError`); `@better-effect/adapter-node` ships `runMain` only."
- R5 D-60 Docs pipeline: sources of truth and example testing (https://docs.google.com/document/d/1CRXbUAXyXZ7XALlYLU0YlQNhmM_ysD7uL70azGtgRYY/edit), section "Recommended answers", offset 3183, line 36: "| Q-B-coreother02-11 | Rules promised by a "list files by pattern" recipe? | The three assumed rules, as a tes"
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 1 of 3 (ai … coreother) (https://docs.google.com/document/d/163rSmO8-RKJZ-TPqOiPRAbO0wSGd6okDnnjs_aard84/edit), section "Question table", offset 21514, line 90: "| Q-B-coreother04-14 | Does the docs set ship a `resolveWithin(root, relative)` recipe (lexical containment ch"

### D-148 breaker and rate-limiter recipes in 1.0 (D-22)

Status: open, asked 2026-12-02 (from the issue plan, T-1600). Source ids: DL-82,D-22, Q-B-misc01-08, D-62, Q-B-misc01-09, D-62, Q-B-misc01-10, D-62, Q-B-misc02-12, D-62.

#### Question

Ship any breaker or limiter recipe in 1.0? r5-2:28 says no cockatiel/opossum recipe; r5-4:148 assumes a cockatiel breaker recipe.

#### Options

- a none, Redis store recipe only (D-22 a)
- b cockatiel breaker recipe

#### Recommended

a

#### Safe default

If nobody answers, we build this: a

#### Blocks

- docs(recipes): Redis store recipe for shared breaker and limiter state (node-redis)

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (5 statements)

Offsets count characters in the text export of the Drive doc.

- R5 D-22 Resilience scope of @better-effect/schedule: cron, circuit breaker, … (https://docs.google.com/document/d/1obfYdJ2Ln_rin8BBOu3mU8RJKSyzN23n1Oz-Y5SCtn0/edit), section "DECIDED (user)", offset 515, line 4: "library recipes under "Use these instead" (which libraries: none for now, DL-82: recipe packages cover only wh"
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 2 of 3 (http … misc) (https://docs.google.com/document/d/1TakGWA3wyqkv8ZiXpSEGDJQi7WGrzobgdTuNOc68dvM/edit), section "Question table", offset 16628, line 61: "| Q-B-misc01-08 | The breaker recipe uses cockatiel (`ConsecutiveBreaker`, `SamplingBreaker`, `ExponentialBack"
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 2 of 3 (http … misc) (https://docs.google.com/document/d/1TakGWA3wyqkv8ZiXpSEGDJQi7WGrzobgdTuNOc68dvM/edit), section "Question table", offset 17128, line 62: "| Q-B-misc01-09 | Which per-call knobs does the breaker recipe show: a `classify(outcome, { probe })` function"
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 2 of 3 (http … misc) (https://docs.google.com/document/d/1TakGWA3wyqkv8ZiXpSEGDJQi7WGrzobgdTuNOc68dvM/edit), section "Question table", offset 17555, line 63: "| Q-B-misc01-10 | Does the rate-limiter recipe offer wait mode (sleep until a reserved slot, via `ctx.sleep`) "
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 2 of 3 (http … misc) (https://docs.google.com/document/d/1TakGWA3wyqkv8ZiXpSEGDJQi7WGrzobgdTuNOc68dvM/edit), section "Question table", offset 21999, line 75: "| Q-B-misc02-12 | If a rate limiter ships or is recipe-built (Q-C22-03): refill in whole tokens at fixed inter"

### D-149 HTTP server recipe surface and body formats (D-54, Q-API-adapter-http)

Status: open, asked 2026-12-02 (from the issue plan, T-1600). Source ids: D-54, D-54,Q-C21-01,Q-C22-04,Q-C21-03, Q-31; D-54, Q-API-adapter-fastify-01, Q-API-adapter-fastify-01, D-64, Q-API-adapter-http-01, Q-API-adapter-http-01, D-64, Q-API-adapter-http-02, D-64, Q-API-adapter-http-03, Q-API-adapter-http-03, D-64.

#### Question

Answer the open HTTP route questions: exhaustive failure map form, JSON body only vs more formats, ParseError path, deps arg order, Hono path params, Fastify make(request, reply, input) order, stream disposal, 415 and upload limits.

#### Options

- a (D-54 a) exhaustive failure map, JSON body only, context-then-signal order per G8 V-10
- b accept R5 per row
- c walk with the user

#### Recommended

a

#### Safe default

If nobody answers, we build this: a

#### Blocks

- feat(cli): HTTP route airlocks hono.ts and fastify.ts with a shared S-http contract

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (31 statements)

Offsets count characters in the text export of the Drive doc.

- R5 D-64 API-spec questions (Q-API): recommended answers from the API specs part 1 of 4 (adapter-fastify … cache) (https://docs.google.com/document/d/16bvoopwkJLFHZRtPpgldC4xQUrcpJC5uL-gvcsPoTlM/edit), section "Question table", offset 2163, line 32: "| Q-API-adapter-http-01 | [adapter-http.md; related D-55] Stream resource lifetime: Q-B-http01-04 (stream owns"
- R5 D-64 API-spec questions (Q-API): recommended answers from the API specs part 1 of 4 (adapter-fastify … cache) (https://docs.google.com/document/d/16bvoopwkJLFHZRtPpgldC4xQUrcpJC5uL-gvcsPoTlM/edit), section "Question table", offset 2939, line 33: "| Q-API-adapter-http-02 | [adapter-http.md; related D-54] CC-15 asks every default to be a named, exported con"
- R5 D-64 API-spec questions (Q-API): recommended answers from the API specs part 1 of 4 (adapter-fastify … cache) (https://docs.google.com/document/d/16bvoopwkJLFHZRtPpgldC4xQUrcpJC5uL-gvcsPoTlM/edit), section "Question table", offset 3272, line 34: "| Q-API-adapter-http-03 | [adapter-http.md] Which body formats can `input.body` decode? | JSON only; forms and"
- R5 D-64 API-spec questions (Q-API): recommended answers from the API specs part 1 of 4 (adapter-fastify … cache) (https://docs.google.com/document/d/16bvoopwkJLFHZRtPpgldC4xQUrcpJC5uL-gvcsPoTlM/edit), section "Question table", offset 3556, line 35: "| Q-API-adapter-http-04 | [adapter-http.md; related D-54] Who answers an unexpected request content type for a"
- R5 D-64 API-spec questions (Q-API): recommended answers from the API specs part 1 of 4 (adapter-fastify … cache) (https://docs.google.com/document/d/16bvoopwkJLFHZRtPpgldC4xQUrcpJC5uL-gvcsPoTlM/edit), section "Question table", offset 3879, line 36: "| Q-API-adapter-http-05 | [adapter-http.md] Is the per-request deps function given the framework context as we"
- R5 D-64 API-spec questions (Q-API): recommended answers from the API specs part 1 of 4 (adapter-fastify … cache) (https://docs.google.com/document/d/16bvoopwkJLFHZRtPpgldC4xQUrcpJC5uL-gvcsPoTlM/edit), section "Question table", offset 4401, line 37: "| Q-API-adapter-http-06 | [adapter-http.md] Hono's path-parameter types do not flow through a generic `opRoute"
- R5 D-64 API-spec questions (Q-API): recommended answers from the API specs part 3 of 4 (schedule … test) (https://docs.google.com/document/d/1FrQzhHJSV9pdchO9Z8RkSm2tz-Gs3-6JeafPejTU3oQ/edit), section "Question table", offset 7634, line 30: "| Q-API-schema-08 | [schema.md] HTTP route recipes assume `ParseError.slot` (`'params' \\| 'query' \\| 'header"
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 2 of 3 (http … misc) (https://docs.google.com/document/d/1TakGWA3wyqkv8ZiXpSEGDJQi7WGrzobgdTuNOc68dvM/edit), section "Question table", offset 5232, line 28: "| Q-B-http02-01 | Do we publish a `listenUrl(info)` recipe (formats a listener's address as a URL: port 80 dro"
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 2 of 3 (http … misc) (https://docs.google.com/document/d/1TakGWA3wyqkv8ZiXpSEGDJQi7WGrzobgdTuNOc68dvM/edit), section "Question table", offset 5686, line 29: "| Q-B-http02-02 | Is the OpenAPI document route (lazy, built once on the first request even under 20 concurren"
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 2 of 3 (http … misc) (https://docs.google.com/document/d/1TakGWA3wyqkv8ZiXpSEGDJQi7WGrzobgdTuNOc68dvM/edit), section "Question table", offset 6016, line 30: "| Q-B-http02-03 | Which redaction defaults and which span shape do integrations and the `fetch` recipe guarant"
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 2 of 3 (http … misc) (https://docs.google.com/document/d/1TakGWA3wyqkv8ZiXpSEGDJQi7WGrzobgdTuNOc68dvM/edit), section "Question table", offset 6892, line 32: "| Q-B-http02-05 | Streaming responses: SSE through oRPC's event iterator with keep-alive comments at a configu"
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 2 of 3 (http … misc) (https://docs.google.com/document/d/1TakGWA3wyqkv8ZiXpSEGDJQi7WGrzobgdTuNOc68dvM/edit), section "Question table", offset 7899, line 35: "| Q-B-http02-08 | May a route mapping (success or `failures` entry) name `{ status, headers, body }` (oRPC det"
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 2 of 3 (http … misc) (https://docs.google.com/document/d/1TakGWA3wyqkv8ZiXpSEGDJQi7WGrzobgdTuNOc68dvM/edit), section "Question table", offset 8440, line 37: "| Q-B-http02-10 | Does the oRPC integration (or the router build) refuse two procedures with the same method a"
- R5 D-54 HTTP server integrations: surface and error rendering (https://docs.google.com/document/d/11nuoGUxLzdw3ABaWngQDDnpQm1-e_ZVfhNbtEsFPBdw/edit), section "Questions table", offset 2327, line 29: "| Q-C21-01 | Integration surface? | `opRoute(make, { deps, failures })` (Hono, Fastify) and `opHandler(make, {"
- R5 D-54 HTTP server integrations: surface and error rendering (https://docs.google.com/document/d/11nuoGUxLzdw3ABaWngQDDnpQm1-e_ZVfhNbtEsFPBdw/edit), section "Questions table", offset 2495, line 30: "| Q-C22-04 | What do the Hono and Fastify integrations export? | `opRoute` only. |"
- R5 D-54 HTTP server integrations: surface and error rendering (https://docs.google.com/document/d/11nuoGUxLzdw3ABaWngQDDnpQm1-e_ZVfhNbtEsFPBdw/edit), section "Questions table", offset 2578, line 31: "| Q-C21-03 | A `problem()` responder and default rendering? | No; an app-owned recipe for RFC 9457. |"
- R5 D-54 HTTP server integrations: surface and error rendering (https://docs.google.com/document/d/11nuoGUxLzdw3ABaWngQDDnpQm1-e_ZVfhNbtEsFPBdw/edit), section "Decision options", offset 1209, line 19: "`failures` must be exhaustive, including `ParseError` when input is decoded; no default problem responder; RFC"
- R5 Index (https://docs.google.com/document/d/10gXGVoTNIFsBSybjWbqoKZeu1d_cUYmziC1cwm1Wx5g/edit), section "Decisions table", offset 14697, line 88: "| D-54 |  | HTTP server integrations: surface and error rendering | open | a: Confirm that surface. failures m"
- Recipes plan (DL-05, airlocks) part 3 of 3 (https://docs.google.com/document/d/1XR4NlbbGl3TVaxR89AD1nWO7ArKDlUkFTVgaRyw0FDE/edit), section "6.3", offset 11363, line 79: "| adapter-http-01 | recipe | Stream resource lifetime in the HTTP route recipes: move an `AsyncDisposableStack"
- Recipes plan (DL-05, airlocks) part 3 of 3 (https://docs.google.com/document/d/1XR4NlbbGl3TVaxR89AD1nWO7ArKDlUkFTVgaRyw0FDE/edit), section "6.3", offset 11626, line 81: "| adapter-http-03 | recipe | Which body formats does the route recipe decode (JSON only)? |"
- Recipes plan (DL-05, airlocks) part 3 of 3 (https://docs.google.com/document/d/1XR4NlbbGl3TVaxR89AD1nWO7ArKDlUkFTVgaRyw0FDE/edit), section "6.3", offset 11718, line 82: "| adapter-http-04 | recipe | Unexpected content type: `ParseError` at `['body']`? |"
- Recipes plan (DL-05, airlocks) part 3 of 3 (https://docs.google.com/document/d/1XR4NlbbGl3TVaxR89AD1nWO7ArKDlUkFTVgaRyw0FDE/edit), section "6.3", offset 11802, line 83: "| adapter-http-05 | recipe | Per-request deps function gets `(signal, context)` (G8 V-10 proposes `(context, s"
- Recipes plan (DL-05, airlocks) part 3 of 3 (https://docs.google.com/document/d/1XR4NlbbGl3TVaxR89AD1nWO7ArKDlUkFTVgaRyw0FDE/edit), section "6.3", offset 11924, line 84: "| adapter-http-06 | recipe | Hono path-parameter typing: accept and document? |"
- Recipes plan (DL-05, airlocks) part 3 of 3 (https://docs.google.com/document/d/1XR4NlbbGl3TVaxR89AD1nWO7ArKDlUkFTVgaRyw0FDE/edit), section "6.3", offset 12089, line 86: "| adapter-fastify-01 | recipe | `make(request, reply, input)` order? |"
- Recipes plan (DL-05, airlocks) part 3 of 3 (https://docs.google.com/document/d/1XR4NlbbGl3TVaxR89AD1nWO7ArKDlUkFTVgaRyw0FDE/edit), section "6.2", offset 8697, line 59: "| D-54 HTTP server | **Changed:** no package surface. Still open: "does the HTTP route recipe use an exhaustiv"
- Voice agenda 2026-12-02 (https://docs.google.com/document/d/1QY9-keFYeFYDeHajUEAeKyn0VfJaj-9wIuI11o_366M/edit), section "Q-31 D-51..D-64", offset 23783, line 562: "- D-54 HTTP server glue: exhaustive failures including `ParseError`."
- G2 Context, strategy, building blocks, runtime, deployment part 2 of 3 (5. Building block view … RT-06 Hard-deadline edge) (https://docs.google.com/document/d/1hW6JRm1pfBlgUmvEfmGC5xs4lnM1FF1QCR-StjelDjg/edit), section "5.3 Airlock recipes (docs and agent guide, not packages)", offset 17024, line 96: "Behaviour that the phase 2 specs pinned for packages (exit codes, the 499 status on abort, tool-failure render"
- R5 D-64 API-spec questions (Q-API): recommended answers from the API specs part 1 of 4 (adapter-fastify … cache) (https://docs.google.com/document/d/16bvoopwkJLFHZRtPpgldC4xQUrcpJC5uL-gvcsPoTlM/edit), section "Question table", offset 1804, line 31: "| Q-API-adapter-fastify-01 | [adapter-fastify.md] `make(request, reply, input)` order (reply before input, so "
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 2 of 3 (http … misc) (https://docs.google.com/document/d/1TakGWA3wyqkv8ZiXpSEGDJQi7WGrzobgdTuNOc68dvM/edit), section "Question table", offset 8735, line 38: "| Q-B-http02-11 | Which acceptance rules does the 'Uploads: bring a parser' recipe state: limit failures as `U"
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 2 of 3 (http … misc) (https://docs.google.com/document/d/1TakGWA3wyqkv8ZiXpSEGDJQi7WGrzobgdTuNOc68dvM/edit), section "Question table", offset 9516, line 40: "| Q-B-http02-13 | Request-body limits: do we ship `ndjsonLines(body, { maxLineBytes })` and `limitBytes(body, "
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 2 of 3 (http … misc) (https://docs.google.com/document/d/1TakGWA3wyqkv8ZiXpSEGDJQi7WGrzobgdTuNOc68dvM/edit), section "Question table", offset 9863, line 41: "| Q-B-http02-14 | Who answers 415 for an unexpected request content type: the framework's validator (assumed) "

### D-150 Hono runtime quirks: recipe or compatibility matrix (Q-P3-28)

Status: open, asked 2026-12-02 (from the issue plan, T-1600). Source ids: Q-P3-28.

#### Question

Where do runtime quirks (Workers waitUntil, Lambda streaming, Fastly backends) live?

#### Options

- a recipe-specific in the recipe, runtime-wide in runtime-compat-matrix.md
- b all in the matrix

#### Recommended

a

#### Safe default

If nobody answers, we build this: a

#### Blocks

- nothing yet

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (1 statements)

Offsets count characters in the text export of the Drive doc.

- Runtime compatibility matrix (https://docs.google.com/document/d/1i2UVS5ioiIDMGPbacT1iJmGv-WXTch7KWUhKqo2j_Ss/edit), section "5", offset 21743, line 217: "| Q-P3-28 | Hono's per-runtime notes: the user named them as a reference. Which quirks (Workers `waitUntil`, L"

### D-151 oRPC and RPC recipe behaviour, wire form, clientOps (D-24, D-56)

Status: open, asked 2026-12-02 (from the issue plan, T-1600). Source ids: D-24, D-56, D-56,Q-C27-02,Q-C21-02,Q-C27-01,D-06, Q-31; D-56; DL-82, Q-API-adapter-orpc-01, D-64, Q-API-adapter-orpc-01..06, Q-API-adapter-orpc-02, D-64, Q-API-adapter-orpc-03, D-64, Q-API-adapter-orpc-04, D-64, Q-API-adapter-orpc-05, D-64.

#### Question

Answer BAD_REQUEST, streaming end, client stream items, path-traversal guard, RpcUnavailable, duplicates, wire form per recipe, clientOps as beta in a recipe and JSON-RPC as docs page only.

#### Options

- a each recipe decides its wire form, failures from the contract error map, clientOps beta recipe, JSON-RPC docs only
- b walk with the user

#### Recommended

a

#### Safe default

If nobody answers, we build this: a

#### Blocks

- feat(cli): oRPC airlocks orpc-server.ts and orpc-client.ts (R-14, R-06)

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (15 statements)

Offsets count characters in the text export of the Drive doc.

- R5 D-64 API-spec questions (Q-API): recommended answers from the API specs part 1 of 4 (adapter-fastify … cache) (https://docs.google.com/document/d/16bvoopwkJLFHZRtPpgldC4xQUrcpJC5uL-gvcsPoTlM/edit), section "Question table", offset 8428, line 51: "| Q-API-adapter-orpc-01 | [adapter-orpc.md] contract input validation stays oRPC's `BAD_REQUEST`; not mapped a"
- R5 D-64 API-spec questions (Q-API): recommended answers from the API specs part 1 of 4 (adapter-fastify … cache) (https://docs.google.com/document/d/16bvoopwkJLFHZRtPpgldC4xQUrcpJC5uL-gvcsPoTlM/edit), section "Question table", offset 8786, line 52: "| Q-API-adapter-orpc-02 | [adapter-orpc.md] a streaming generator ends with an expected failure by returning `"
- R5 D-64 API-spec questions (Q-API): recommended answers from the API specs part 1 of 4 (adapter-fastify … cache) (https://docs.google.com/document/d/16bvoopwkJLFHZRtPpgldC4xQUrcpJC5uL-gvcsPoTlM/edit), section "Question table", offset 9108, line 53: "| Q-API-adapter-orpc-03 | [adapter-orpc.md] client stream items are `Result<T, F \\| U>` | client stream items"
- R5 D-64 API-spec questions (Q-API): recommended answers from the API specs part 1 of 4 (adapter-fastify … cache) (https://docs.google.com/document/d/16bvoopwkJLFHZRtPpgldC4xQUrcpJC5uL-gvcsPoTlM/edit), section "Question table", offset 9336, line 54: "| Q-API-adapter-orpc-04 | [adapter-orpc.md] path-traversal guard (`.`, `..`) as a link interceptor recipe, not"
- R5 D-64 API-spec questions (Q-API): recommended answers from the API specs part 1 of 4 (adapter-fastify … cache) (https://docs.google.com/document/d/16bvoopwkJLFHZRtPpgldC4xQUrcpJC5uL-gvcsPoTlM/edit), section "Question table", offset 9634, line 55: "| Q-API-adapter-orpc-05 | [adapter-orpc.md] duplicate method/path is an app test (Q-B-http03-05), not a startu"
- R5 D-64 API-spec questions (Q-API): recommended answers from the API specs part 1 of 4 (adapter-fastify … cache) (https://docs.google.com/document/d/16bvoopwkJLFHZRtPpgldC4xQUrcpJC5uL-gvcsPoTlM/edit), section "Question table", offset 9943, line 56: "| Q-API-adapter-orpc-06 | [adapter-orpc.md] `RpcUnavailable.message` names the procedure, not method and URL ("
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 2 of 3 (http … misc) (https://docs.google.com/document/d/1TakGWA3wyqkv8ZiXpSEGDJQi7WGrzobgdTuNOc68dvM/edit), section "Question table", offset 12215, line 49: "| Q-B-http03-06 | Does the oRPC recipes R-06/R-14 (`airlocks/orpc-client.ts`, `airlocks/orpc-server.ts`) ship "
- Recipes plan (DL-05, airlocks) part 3 of 3 (https://docs.google.com/document/d/1XR4NlbbGl3TVaxR89AD1nWO7ArKDlUkFTVgaRyw0FDE/edit), section "6.3", offset 12160, line 87: "| adapter-orpc-01 to -06 | recipe | Contract validation stays `BAD_REQUEST`; streaming end by `err(f)`; client"
- Recipes plan (DL-05, airlocks) part 3 of 3 (https://docs.google.com/document/d/1XR4NlbbGl3TVaxR89AD1nWO7ArKDlUkFTVgaRyw0FDE/edit), section "6.2", offset 9326, line 61: "| D-56 RPC | **Changed:** option c (JSON-RPC package) excluded; Q-C27-02 JSON-RPC → recipe page (decided by DL"
- Recipes plan (DL-05, airlocks) part 3 of 3 (https://docs.google.com/document/d/1XR4NlbbGl3TVaxR89AD1nWO7ArKDlUkFTVgaRyw0FDE/edit), section "6.1", offset 6982, line 44: "| D-24 failures across a process boundary | **Changed premise:** the consumers are the oRPC, AI and MCP recipe"
- Voice agenda 2026-12-02 (https://docs.google.com/document/d/1QY9-keFYeFYDeHajUEAeKyn0VfJaj-9wIuI11o_366M/edit), section "Q-31 D-51..D-64", offset 23933, line 564: "- D-56 RPC: re-check against DL-82 (Effect has RPC, so a scope-swapped recipe package)."
- R5 D-56 RPC integration: client lifting, streaming, JSON-RPC (https://docs.google.com/document/d/1Mc3dnUgfahDxzFO2fR11FCBkspMkKYU2VzW2Qqc5P98/edit), section "Recommended answers", offset 2089, line 29: "| Q-C21-02 | Ship `clientOps(client)`? | Yes, as beta. |"
- R5 D-56 RPC integration: client lifting, streaming, JSON-RPC (https://docs.google.com/document/d/1Mc3dnUgfahDxzFO2fR11FCBkspMkKYU2VzW2Qqc5P98/edit), section "Recommended answers", offset 2294, line 31: "| Q-C27-02 | JSON-RPC 2.0 interop? | Recipe page "JSON-RPC: bring a library"; no integration, no OpenRPC gener"
- R5 Index (https://docs.google.com/document/d/10gXGVoTNIFsBSybjWbqoKZeu1d_cUYmziC1cwm1Wx5g/edit), section "Decisions table", offset 15144, line 90: "| D-56 |  | RPC integration: client lifting, streaming, JSON-RPC | open | a: clientOps(client) ships as beta i"
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 2 of 3 (http … misc) (https://docs.google.com/document/d/1TakGWA3wyqkv8ZiXpSEGDJQi7WGrzobgdTuNOc68dvM/edit), section "Question table", offset 13687, line 53: "| Q-B-http03-10 | Is a JSON-RPC 2.0 recipe page going to carry its own conformance tests (id handling, batch s"

### D-152 HTTP client recipe: fetch lifter, Retry-After, body cancel (D-55)

Status: open, asked 2026-12-02 (from the issue plan, T-1600). Source ids: D-55, Q-API-schedule-08, D-64, Q-B-coreother02-14, Q-B-http01-05, D-62, Q-B-http01-07, D-62, Q-B-http01-08, D-62, Q-B-http01-10, D-62, Q-B-http01-13, D-62, Q-B-http01-15, D-62, Q-B-http01-16, D-62.

#### Question

Ship a tested fetch lifter recipe now and promote it to a package only if pilots copy it?

#### Options

- a recipe now, promote on pilot need (R5)
- b package now

#### Recommended

a

#### Safe default

If nobody answers, we build this: a

#### Blocks

- feat(cli): HTTP client airlock airlocks/http.ts over fetch (R-05)

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (12 statements)

Offsets count characters in the text export of the Drive doc.

- R5 D-55 HTTP client: fetch lifter and generated clients (https://docs.google.com/document/d/16WIBHPl58cC5BglymKDmdDmVB-gZrA8B-l4GLiTzfZE/edit), section "Questions table", offset 2216, line 30: "| Q-C39-05 | Lift generated clients to `Result`? | One generic `fromPromise` wrapper in docs; no codegen plugi"
- R5 D-55 HTTP client: fetch lifter and generated clients (https://docs.google.com/document/d/16WIBHPl58cC5BglymKDmdDmVB-gZrA8B-l4GLiTzfZE/edit), section "Questions table", offset 2331, line 31: "| Q-B-coreother02-14 | Who cancels an unread response body? | The recipe: a child controller aborted when the "
- R5 D-55 HTTP client: fetch lifter and generated clients (https://docs.google.com/document/d/16WIBHPl58cC5BglymKDmdDmVB-gZrA8B-l4GLiTzfZE/edit), section "Questions table", offset 2079, line 29: "| Q-C22-01 | Ship a `fetch` lifter, and where? | A tested recipe now; promote to a package if the pilot and fi"
- R5 Index (https://docs.google.com/document/d/10gXGVoTNIFsBSybjWbqoKZeu1d_cUYmziC1cwm1Wx5g/edit), section "Decisions table", offset 14923, line 89: "| D-55 |  | HTTP client: fetch lifter and generated clients | open | a: A tested recipe on "HTTP client: use f"
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 2 of 3 (http … misc) (https://docs.google.com/document/d/1TakGWA3wyqkv8ZiXpSEGDJQi7WGrzobgdTuNOc68dvM/edit), section "Question table", offset 1603, line 16: "| Q-B-http01-05 | How is Retry-After parsed (whole seconds, HTTP date three forms as UTC, negative/fractional "
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 2 of 3 (http … misc) (https://docs.google.com/document/d/1TakGWA3wyqkv8ZiXpSEGDJQi7WGrzobgdTuNOc68dvM/edit), section "Question table", offset 2410, line 18: "| Q-B-http01-07 | How is a Retry-After seconds value beyond the safe integer range handled? Assumed: capped at"
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 2 of 3 (http … misc) (https://docs.google.com/document/d/1TakGWA3wyqkv8ZiXpSEGDJQi7WGrzobgdTuNOc68dvM/edit), section "Question table", offset 2625, line 19: "| Q-B-http01-08 | How does the fetch recipe send a stream request body on runtimes without streaming uploads? "
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 2 of 3 (http … misc) (https://docs.google.com/document/d/1TakGWA3wyqkv8ZiXpSEGDJQi7WGrzobgdTuNOc68dvM/edit), section "Question table", offset 3148, line 21: "| Q-B-http01-10 | Do we show a `tough-cookie` jar wrapper for fetch in the recipe, or leave cookies fully to t"
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 2 of 3 (http … misc) (https://docs.google.com/document/d/1TakGWA3wyqkv8ZiXpSEGDJQi7WGrzobgdTuNOc68dvM/edit), section "Question table", offset 3976, line 24: "| Q-B-http01-13 | Should the fetch recipe tie each request signal to the enclosing `scope` so an unread body i"
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 2 of 3 (http … misc) (https://docs.google.com/document/d/1TakGWA3wyqkv8ZiXpSEGDJQi7WGrzobgdTuNOc68dvM/edit), section "Question table", offset 4575, line 26: "| Q-B-http01-15 | Does the rate-limit recipe read response headers (`x-ratelimit-*`, `ratelimit-*`, Retry-Afte"
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 2 of 3 (http … misc) (https://docs.google.com/document/d/1TakGWA3wyqkv8ZiXpSEGDJQi7WGrzobgdTuNOc68dvM/edit), section "Question table", offset 4989, line 27: "| Q-B-http01-16 | Do integration spans and logs use the route template (`http.route`) instead of the concrete "
- R5 D-64 API-spec questions (Q-API): recommended answers from the API specs part 3 of 4 (schedule … test) (https://docs.google.com/document/d/1FrQzhHJSV9pdchO9Z8RkSm2tz-Gs3-6JeafPejTU3oQ/edit), section "Question table", offset 2628, line 19: "| Q-API-schedule-08 | [schedule.md] How `retry` finds the `Retry-After` hint that DL-33 says it honours | The "

### D-153 HTTP transient status set and retryTransient mapping (RP-03, DL-92, H11)

Status: open, asked 2026-12-02 (from the issue plan, T-1600). Source ids: Q-11; RP-03; DL-92; DL-66, RP-03,DL-92,H11.

#### Question

Effect retries 408, 429, 500, 502, 503, 504, timeouts and transport errors; the recipe marks only network errors. Which statuses are transient classes in the HTTP recipe, and how does retryTransient migrate?

#### Options

- a Effect set becomes the default transient classes
- b network errors only, statuses opt in

#### Recommended

a

#### Safe default

If nobody answers, we build this: a

#### Blocks

- feat(cli): HTTP client airlock airlocks/http.ts over fetch (R-05)

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (3 statements)

Offsets count characters in the text export of the Drive doc.

- Voice agenda 2026-12-02 (https://docs.google.com/document/d/1QY9-keFYeFYDeHajUEAeKyn0VfJaj-9wIuI11o_366M/edit), section "Q-11 transient HTTP statuses", offset 10222, line 218: "**Question.** Effect's transient-retry helper retries 408, 429, 500, 502, 503, 504, timeouts and transport err"
- VOICE-DECISIONS-2026-11-29 part 3 of 3 (https://docs.google.com/document/d/1Yt4kmqSdQTZny9jxSljXtAkAztEuF2IZaHwl3ZQbVA8/edit), section "11.5", offset 17367, line 80: "See H11 §3 for the full list. Mismatches flagged, not decided: (1) Effect's `retryTransient` retries 408, 429,"
- Recipes plan (DL-05, airlocks) part 2 of 3 (https://docs.google.com/document/d/1XY01IzdYIOEDMTBGS4a2h8op8gv-S36_kYwI8_MrwZ8/edit), section "2c", offset 17051, line 98: "Mismatch flagged by the text pass (H11 §3, not decided): Effect's `retryTransient` retries HTTP 408, 429, 500,"

### D-154 MCP recipe behaviour, shutdown, cancel, errors (D-58, Q-API-ai-11..19)

Status: open, asked 2026-12-02 (from the issue plan, T-1600). Source ids: Q-API-ai-11, D-64, Q-API-ai-11,16..19, Q-API-ai-17, D-64, Q-API-ai-18, D-64, Q-API-ai-19, D-64, Q-B-ai01-01, D-62, Q-B-ai01-13, D-62, Q-B-ai02-01, D-62, Q-B-ai02-04, D-62, Q-B-ai02-05, D-62.

#### Question

Accept: toMcpFailure catch-all maps to internal error, shutdown grace 10000 ms, cancel writes no error frame, failures rendered via exhaustive map, defects abort?

#### Options

- a recommended answers
- b walk with the user

#### Recommended

a

#### Safe default

If nobody answers, we build this: a

#### Blocks

- feat(cli): MCP inbound airlock recipe over @modelcontextprotocol/sdk

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (22 statements)

Offsets count characters in the text export of the Drive doc.

- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 1 of 3 (ai … coreother) (https://docs.google.com/document/d/163rSmO8-RKJZ-TPqOiPRAbO0wSGd6okDnnjs_aard84/edit), section "Question table", offset 1866, line 31: "| Q-B-ai01-01 | Does the `stream` op settle `failure` (typed `AiFailure`) when the failure happens before the "
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 1 of 3 (ai … coreother) (https://docs.google.com/document/d/163rSmO8-RKJZ-TPqOiPRAbO0wSGd6okDnnjs_aard84/edit), section "Question table", offset 5186, line 43: "| Q-B-ai01-13 | Does the MCP lifter return an `isError` result as a value and raise `McpToolError` only throug"
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 1 of 3 (ai … coreother) (https://docs.google.com/document/d/163rSmO8-RKJZ-TPqOiPRAbO0wSGd6okDnnjs_aard84/edit), section "Question table", offset 5464, line 44: "| Q-B-ai02-01 | Does `mcpTool` pass the SDK `ServerContext` to the op factory as a second argument (`makeOp(in"
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 1 of 3 (ai … coreother) (https://docs.google.com/document/d/163rSmO8-RKJZ-TPqOiPRAbO0wSGd6okDnnjs_aard84/edit), section "Question table", offset 6765, line 47: "| Q-B-ai02-04 | Does `McpProtocolError` carry the JSON-RPC `data` field and the failed `method` besides `{ cod"
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 1 of 3 (ai … coreother) (https://docs.google.com/document/d/163rSmO8-RKJZ-TPqOiPRAbO0wSGd6okDnnjs_aard84/edit), section "Question table", offset 7159, line 48: "| Q-B-ai02-05 | Can an op return non-text tool content (image, audio, embedded resource, resource link, severa"
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 1 of 3 (ai … coreother) (https://docs.google.com/document/d/163rSmO8-RKJZ-TPqOiPRAbO0wSGd6okDnnjs_aard84/edit), section "Question table", offset 7454, line 49: "| Q-B-ai02-06 | Which JSON Schema dialect does `toStandardJsonSchema(v.object(...))` declare for MCP tools (th"
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 1 of 3 (ai … coreother) (https://docs.google.com/document/d/163rSmO8-RKJZ-TPqOiPRAbO0wSGd6okDnnjs_aard84/edit), section "Question table", offset 7784, line 50: "| Q-B-ai02-07 | Output schema and structured content: does `mcpTool` validate the returned value against the d"
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 1 of 3 (ai … coreother) (https://docs.google.com/document/d/163rSmO8-RKJZ-TPqOiPRAbO0wSGd6okDnnjs_aard84/edit), section "Question table", offset 8182, line 51: "| Q-B-ai02-08 | Text rendering of a string result: raw string (assumed) or JSON-quoted (the ledger sketch)? Us"
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 1 of 3 (ai … coreother) (https://docs.google.com/document/d/163rSmO8-RKJZ-TPqOiPRAbO0wSGd6okDnnjs_aard84/edit), section "Question table", offset 8391, line 52: "| Q-B-ai02-09 | Resource and prompt handlers: no helper (assumed), with typed `NotFound` or failed template-va"
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 1 of 3 (ai … coreother) (https://docs.google.com/document/d/163rSmO8-RKJZ-TPqOiPRAbO0wSGd6okDnnjs_aard84/edit), section "Question table", offset 8726, line 53: "| Q-B-ai02-10 | Shutdown: when stdin closes or the server resource scope ends, are in-flight `mcpTool` ops dra"
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 1 of 3 (ai … coreother) (https://docs.google.com/document/d/163rSmO8-RKJZ-TPqOiPRAbO0wSGd6okDnnjs_aard84/edit), section "Question table", offset 9036, line 54: "| Q-B-ai02-11 | Origin validation on a mounted MCP endpoint: is it an SDK handler option (`allowedOrigins`) or"
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 1 of 3 (ai … coreother) (https://docs.google.com/document/d/163rSmO8-RKJZ-TPqOiPRAbO0wSGd6okDnnjs_aard84/edit), section "Question table", offset 9355, line 55: "| Q-B-ai03-01 | Does `mcpTool` open the call span itself (assumed option `name`; span `tools/call <name>` with"
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 1 of 3 (ai … coreother) (https://docs.google.com/document/d/163rSmO8-RKJZ-TPqOiPRAbO0wSGd6okDnnjs_aard84/edit), section "Question table", offset 10250, line 57: "| Q-B-ai03-03 | Does `mcpTool` ever turn an op outcome into a JSON-RPC protocol error (for example a declared "
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 1 of 3 (ai … coreother) (https://docs.google.com/document/d/163rSmO8-RKJZ-TPqOiPRAbO0wSGd6okDnnjs_aard84/edit), section "Question table", offset 11087, line 59: "| Q-B-ai03-05 | JSON-safety of a success value: does `mcpTool` reject (as a defect) bigint, symbol, function, "
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 1 of 3 (ai … coreother) (https://docs.google.com/document/d/163rSmO8-RKJZ-TPqOiPRAbO0wSGd6okDnnjs_aard84/edit), section "Question table", offset 13548, line 69: "| Q-B-ai04-10 | Does the `authFetch` recipe drop the cached token on 401 only when it is still the rejected on"
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 1 of 3 (ai … coreother) (https://docs.google.com/document/d/163rSmO8-RKJZ-TPqOiPRAbO0wSGd6okDnnjs_aard84/edit), section "Question table", offset 13834, line 70: "| Q-B-ai04-11 | Auth in front of the MCP handler (HTTP 401) versus a custom JSON-RPC error code (for example -"
- R5 D-64 API-spec questions (Q-API): recommended answers from the API specs part 1 of 4 (adapter-fastify … cache) (https://docs.google.com/document/d/16bvoopwkJLFHZRtPpgldC4xQUrcpJC5uL-gvcsPoTlM/edit), section "Question table", offset 15923, line 73: "| Q-API-ai-11 | [adapter-ai.md] `toMcpFailure` maps every unrecognised value to `McpError`, while `toAiFailure"
- R5 D-64 API-spec questions (Q-API): recommended answers from the API specs part 1 of 4 (adapter-fastify … cache) (https://docs.google.com/document/d/16bvoopwkJLFHZRtPpgldC4xQUrcpJC5uL-gvcsPoTlM/edit), section "Question table", offset 17723, line 79: "| Q-API-ai-17 | [adapter-ai.md] `elicit` works on the legacy request path only (the SDK throws for 2026-07-28 "
- R5 D-64 API-spec questions (Q-API): recommended answers from the API specs part 1 of 4 (adapter-fastify … cache) (https://docs.google.com/document/d/16bvoopwkJLFHZRtPpgldC4xQUrcpJC5uL-gvcsPoTlM/edit), section "Question table", offset 18003, line 80: "| Q-API-ai-18 | [adapter-ai.md] After a client cancel, `mcpTool` rejects with the abort reason so the SDK writ"
- R5 D-64 API-spec questions (Q-API): recommended answers from the API specs part 1 of 4 (adapter-fastify … cache) (https://docs.google.com/document/d/16bvoopwkJLFHZRtPpgldC4xQUrcpJC5uL-gvcsPoTlM/edit), section "Question table", offset 18300, line 81: "| Q-API-ai-19 | [adapter-ai.md] Shutdown grace for in-flight MCP calls (Q-B-ai02-10 asked for a default)? | 10"
- R5 D-58 @better-effect/adapter-ai surface details (https://docs.google.com/document/d/1ZSC8lH5lOW1D1DE4iWlvd7oQ8MAdo050fPjpTHqHQtg/edit), section "Recommended answers", offset 2591, line 30: "| Q-C07-04 | Failures and defects inside a tool? | Declared failures are rendered through `failures`; defects "
- Recipes plan (DL-05, airlocks) part 3 of 3 (https://docs.google.com/document/d/1XR4NlbbGl3TVaxR89AD1nWO7ArKDlUkFTVgaRyw0FDE/edit), section "6.3", offset 14148, line 99: "| ai-11, ai-16 to -19 | recipe | `toMcpFailure` catch-all asymmetry; non-object input schema check; `elicit` o"

### D-155 Workers recipe surface and behaviour (D-64 Q-API-adapter-workers-01..07)

Status: open, asked 2026-12-02 (from the issue plan, T-1600). Source ids: Q-API-adapter-workers-01, D-64, Q-API-adapter-workers-01..04,06,07, Q-API-adapter-workers-02, D-64, Q-API-adapter-workers-03, D-64, Q-API-adapter-workers-04, D-64, Q-API-adapter-workers-05, D-64, Q-API-adapter-workers-06, D-64, Q-API-adapter-workers-07, D-64.

#### Question

Accept workerHandler({deps,...}), per-message queue ack/retry, signal for scheduled/queue, concurrency, per-isolate deps. Rows disagree: one recommends a never-aborting signal for scheduled/queue and unbounded concurrency, the other a signal from the platform deadline.

#### Options

- a signal from the platform deadline, ack on ok / retry on failure
- b never-aborting signal, unbounded concurrency

#### Recommended

a (later row)

#### Safe default

If nobody answers, we build this: a

#### Blocks

- feat(cli): Workers inbound recipe airlocks/workers.ts (run + toResponse)

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (8 statements)

Offsets count characters in the text export of the Drive doc.

- R5 D-64 API-spec questions (Q-API): recommended answers from the API specs part 1 of 4 (adapter-fastify … cache) (https://docs.google.com/document/d/16bvoopwkJLFHZRtPpgldC4xQUrcpJC5uL-gvcsPoTlM/edit), section "Question table", offset 10230, line 57: "| Q-API-adapter-workers-01 | [adapter-workers.md] Name and shape of the integration's surface (G2 names none) "
- R5 D-64 API-spec questions (Q-API): recommended answers from the API specs part 1 of 4 (adapter-fastify … cache) (https://docs.google.com/document/d/16bvoopwkJLFHZRtPpgldC4xQUrcpJC5uL-gvcsPoTlM/edit), section "Question table", offset 10567, line 58: "| Q-API-adapter-workers-02 | [adapter-workers.md] Queue outcome policy | Per message: `ok` → ack; failure → re"
- R5 D-64 API-spec questions (Q-API): recommended answers from the API specs part 1 of 4 (adapter-fastify … cache) (https://docs.google.com/document/d/16bvoopwkJLFHZRtPpgldC4xQUrcpJC5uL-gvcsPoTlM/edit), section "Question table", offset 10851, line 59: "| Q-API-adapter-workers-03 | [adapter-workers.md] Signal for `scheduled` / `queue` | A signal that never abort"
- R5 D-64 API-spec questions (Q-API): recommended answers from the API specs part 1 of 4 (adapter-fastify … cache) (https://docs.google.com/document/d/16bvoopwkJLFHZRtPpgldC4xQUrcpJC5uL-gvcsPoTlM/edit), section "Question table", offset 11070, line 60: "| Q-API-adapter-workers-04 | [adapter-workers.md; related D-61] Default queue concurrency | `'unbounded'`, as "
- R5 D-64 API-spec questions (Q-API): recommended answers from the API specs part 1 of 4 (adapter-fastify … cache) (https://docs.google.com/document/d/16bvoopwkJLFHZRtPpgldC4xQUrcpJC5uL-gvcsPoTlM/edit), section "Question table", offset 11236, line 61: "| Q-API-adapter-workers-05 | [adapter-workers.md] Q-C24-02 candidate (d): a small OpenTelemetry `TracerProvide"
- R5 D-64 API-spec questions (Q-API): recommended answers from the API specs part 1 of 4 (adapter-fastify … cache) (https://docs.google.com/document/d/16bvoopwkJLFHZRtPpgldC4xQUrcpJC5uL-gvcsPoTlM/edit), section "Question table", offset 12092, line 62: "| Q-API-adapter-workers-06 | [adapter-workers.md] Should deps be keyed by `env` identity (several envs per iso"
- R5 D-64 API-spec questions (Q-API): recommended answers from the API specs part 1 of 4 (adapter-fastify … cache) (https://docs.google.com/document/d/16bvoopwkJLFHZRtPpgldC4xQUrcpJC5uL-gvcsPoTlM/edit), section "Question table", offset 12356, line 63: "| Q-API-adapter-workers-07 | [adapter-workers.md] How do `opRoute` routes receive the per-isolate, per-invocat"
- Recipes plan (DL-05, airlocks) part 3 of 3 (https://docs.google.com/document/d/1XR4NlbbGl3TVaxR89AD1nWO7ArKDlUkFTVgaRyw0FDE/edit), section "6.3", offset 13063, line 92: "| adapter-workers-01 to -04, -06, -07 | recipe | Surface shape; queue outcome policy; signal for `scheduled`/`"

### D-156 Lambda recipe margin, failure, streaming (Q-API-adapter-lambda-01..05)

Status: open, asked 2026-12-02 (from the issue plan, T-1600). Source ids: Q-API-adapter-lambda-01, D-64, Q-API-adapter-lambda-01..05, Q-API-adapter-lambda-02, D-64, Q-API-adapter-lambda-03, D-64, Q-API-adapter-lambda-04, D-64, Q-API-adapter-lambda-05, D-64.

#### Question

Accept lambdaHandler({deps,...}), abort at remaining time minus margin (1000 ms default), reject on typed failure without onFailure, await background work, no streaming in 1.0?

#### Options

- a recommended
- b stream in 1.0

#### Recommended

a

#### Safe default

If nobody answers, we build this: a

#### Blocks

- feat(cli): Lambda recipe hands waitUntil work to the platform

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (6 statements)

Offsets count characters in the text export of the Drive doc.

- R5 D-64 API-spec questions (Q-API): recommended answers from the API specs part 1 of 4 (adapter-fastify … cache) (https://docs.google.com/document/d/16bvoopwkJLFHZRtPpgldC4xQUrcpJC5uL-gvcsPoTlM/edit), section "Question table", offset 4792, line 38: "| Q-API-adapter-lambda-01 | [adapter-lambda.md] Name and shape of the surface (G2 names none) | `lambdaHandler"
- R5 D-64 API-spec questions (Q-API): recommended answers from the API specs part 1 of 4 (adapter-fastify … cache) (https://docs.google.com/document/d/16bvoopwkJLFHZRtPpgldC4xQUrcpJC5uL-gvcsPoTlM/edit), section "Question table", offset 5078, line 39: "| Q-API-adapter-lambda-02 | [adapter-lambda.md] Deadline signal and margin | Abort at remaining time − `deadli"
- R5 D-64 API-spec questions (Q-API): recommended answers from the API specs part 1 of 4 (adapter-fastify … cache) (https://docs.google.com/document/d/16bvoopwkJLFHZRtPpgldC4xQUrcpJC5uL-gvcsPoTlM/edit), section "Question table", offset 5324, line 40: "| Q-API-adapter-lambda-03 | [adapter-lambda.md] Typed failure without `onFailure` | Reject with the failure ob"
- R5 D-64 API-spec questions (Q-API): recommended answers from the API specs part 1 of 4 (adapter-fastify … cache) (https://docs.google.com/document/d/16bvoopwkJLFHZRtPpgldC4xQUrcpJC5uL-gvcsPoTlM/edit), section "Question table", offset 5622, line 41: "| Q-API-adapter-lambda-04 | [adapter-lambda.md] Background work on Lambda | Awaited before returning, aborted "
- R5 D-64 API-spec questions (Q-API): recommended answers from the API specs part 1 of 4 (adapter-fastify … cache) (https://docs.google.com/document/d/16bvoopwkJLFHZRtPpgldC4xQUrcpJC5uL-gvcsPoTlM/edit), section "Question table", offset 5849, line 42: "| Q-API-adapter-lambda-05 | [adapter-lambda.md] Response streaming handlers | Not in 1.0 (Otherwise: A `lambda"
- Recipes plan (DL-05, airlocks) part 3 of 3 (https://docs.google.com/document/d/1XR4NlbbGl3TVaxR89AD1nWO7ArKDlUkFTVgaRyw0FDE/edit), section "6.3", offset 13380, line 94: "| adapter-lambda-01 to -05 | recipe | Surface shape; deadline margin (default 1 000 ms proposed); failure with"

### D-157 recipe function names and initialism casing (V-24, V-25, QG-14, QG-12)

Status: open, asked 2026-12-02 (from the issue plan, T-1600). Source ids: QG-14, V-24, V-25.

#### Question

Are opRoute, opHandler, clientOps, lambdaHandler, workerHandler, runMain and opTool acceptable abbreviations, and what is the initialism casing?

#### Options

- a keep names, V-25 abbreviations allowed for recipe names
- b rename to longer forms

#### Recommended

a

#### Safe default

If nobody answers, we build this: a: built names kept

#### Blocks

- nothing yet

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (3 statements)

Offsets count characters in the text export of the Drive doc.

- G8 Platform conventions (QG-14) part 3 of 3 (https://docs.google.com/document/d/18AI3jFOiRCBth8kDODkOqeqYk87o1RgTYmLLAiveVmc/edit), section "4.5 Spelling", offset 5714, line 75: "| V-24 | schema.d.ts: `StandardJsonSchema`, `StandardJsonSchemaOptions`, `JsonSchemaTarget`, `JsonSchemaDocume"
- G3 Crosscutting concepts part 1 of 2 (CC-01..16) (https://docs.google.com/document/d/1jKGLtf2m-LUElwAy-mlzUCMxQ79EuC_tucCaFDIzXDM/edit), section "CC-08 Naming", offset 16509, line 122: "7. Recipes we publish follow the same naming rules; the phase 2 working names of the recipe functions (`opRout"
- G2 Context, strategy, building blocks, runtime, deployment part 2 of 3 (5. Building block view … RT-06 Hard-deadline edge) (https://docs.google.com/document/d/1hW6JRm1pfBlgUmvEfmGC5xs4lnM1FF1QCR-StjelDjg/edit), section "5.3 Airlock recipes (docs and agent guide, not packages)", offset 16786, line 95: "Working names of the recipe functions (`opRoute`, `opHandler`, `clientOps`, `lambdaHandler`, `workerHandler`, "

### D-158 error name on the wire vs migration encoder _tag (Q-MIG-21, D-24)

Status: open, asked 2026-12-02 (from the issue plan, T-1600). Source ids: Q-MIG-21,DL-58,D-24.

#### Question

Do new recipes put name on the wire while migrated code keeps _tag for old clients?

#### Options

- a yes, generated encoder keeps _tag
- b name everywhere

#### Recommended

a

#### Safe default

If nobody answers, we build this: a

#### Blocks

- nothing yet

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (1 statements)

Offsets count characters in the text export of the Drive doc.

- Recipes plan (DL-05, airlocks) part 2 of 3 (https://docs.google.com/document/d/1XY01IzdYIOEDMTBGS4a2h8op8gv-S36_kYwI8_MrwZ8/edit), section "2a", offset 7395, line 50: "| Q-MIG-21 (defined in `phase3/migration-automatic.md` §10.2; listed here because recipes own the answer for n"

### D-159 recipe package naming, scope swap, otel merge (DL-83, DL-87, Q-RP-03)

Status: open, asked 2026-12-02 (from the issue plan, T-1600). Source ids: DL-83,Q-RP-03, DL-87,Q-P3-49, Q-P3-49,DL-87.

#### Question

Which exports move into opentelemetry and does the otel name survive; how are recipe packages with banned-word names (adapter) named; and are sql-pg style recipes published packages (DL-83/99) or generated user-owned airlocks (DL-05/DL-130)?

#### Options

- a scope swap only, clashes listed in the migration doc, sql-pg stays a package plus generated airlock copies
- b generated airlocks only, no recipe packages

#### Recommended

a

#### Safe default

If nobody answers, we build this: a

#### Blocks

- feat(sql-pg): first recipe package (code table, transient classes, airlock sample, guide)
- feat(lint): migrate maps @effect/<name> recipe-package imports to @better-effect/<name>

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (3 statements)

Offsets count characters in the text export of the Drive doc.

- G2 Context, strategy, building blocks, runtime, deployment part 2 of 3 (5. Building block view … RT-06 Hard-deadline edge) (https://docs.google.com/document/d/1hW6JRm1pfBlgUmvEfmGC5xs4lnM1FF1QCR-StjelDjg/edit), section "5.4 Recipe packages (decided 30 Nov, DL-74)", offset 18544, line 106: "Name clash (DL-87, 1 Dec): when a scope-swapped Effect name clashes with one of our packages, the two merge wh"
- G2 Context, strategy, building blocks, runtime, deployment part 3 of 3 (7. Deployment view … New open questions raised here) (https://docs.google.com/document/d/12ftgHu5MY5lFplo1ZOTPSA4rFSx7Fto4CasD-SgWMTI/edit), section "Open items in this document", offset 5842, line 69: "| Q-P3-49 | New 1 Dec (raised by the text pass). `@better-effect/otel` becomes `@better-effect/opentelemetry` "
- G2 Context, strategy, building blocks, runtime, deployment part 2 of 3 (5. Building block view … RT-06 Hard-deadline edge) (https://docs.google.com/document/d/1hW6JRm1pfBlgUmvEfmGC5xs4lnM1FF1QCR-StjelDjg/edit), section "5.4 Recipe packages (decided 30 Nov, DL-74)", offset 19404, line 106: "Package names (DL-83, 30 Nov): Effect's package name with only the scope changed (`@effect/sql-pg` → `@better-"

### D-160 close the open Q-B, Q-API and Q-P3 question lists (D-62, D-64)

Status: open, asked 2026-12-02 (from the issue plan, T-1600). Source ids: D-62, D-62, Q-B-*, D-64, Q-B-ai01-07, D-62, Q-B-ai01-08, D-62, Q-B-ai01-11, D-62, Q-B-ai03-02, D-62, Q-B-ai03-04, D-62, Q-B-ai04-04, D-62, Q-B-ai04-05, D-62.

#### Question

Walk the open behaviour-spec and API-spec questions against D-01..D-61 and close the rest.

#### Options

- a accept spec assumptions where D-01..D-61 decide it, ask the user for the remainder
- b answer one by one

#### Recommended

a

#### Safe default

If nobody answers, we build this: a: spec assumptions stand

#### Blocks

- nothing yet

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (29 statements)

Offsets count characters in the text export of the Drive doc.

- R5 D-62 rows (https://docs.google.com/document/d/1aObfgdZuu1uSihD2me9wZYkUV64n_RwhGl8w56YLiec/edit), section "Covers (full list)", offset 262, line 7: "**Covers (full list):** Q-B-ai01-01, Q-B-ai01-02,"
- R5 Index (https://docs.google.com/document/d/10gXGVoTNIFsBSybjWbqoKZeu1d_cUYmziC1cwm1Wx5g/edit), section "Decisions table", offset 16475, line 96: "| D-62 |  | Behaviour-spec questions that arrived after R5 was written … | open | b: Review each one against D"
- R5 Index (https://docs.google.com/document/d/10gXGVoTNIFsBSybjWbqoKZeu1d_cUYmziC1cwm1Wx5g/edit), section "Decisions table", offset 17028, line 98: "| D-64 |  | API-spec questions (Q-API): recommended answers from the … | open | b: Walk them with the related "
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 1 of 3 (ai … coreother) (https://docs.google.com/document/d/163rSmO8-RKJZ-TPqOiPRAbO0wSGd6okDnnjs_aard84/edit), section "Question table", offset 3579, line 37: "| Q-B-ai01-07 | Does `toAiFailure` rethrow non-SDK errors (`TypeError`, `RangeError`) as defects, or map every"
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 1 of 3 (ai … coreother) (https://docs.google.com/document/d/163rSmO8-RKJZ-TPqOiPRAbO0wSGd6okDnnjs_aard84/edit), section "Question table", offset 3919, line 38: "| Q-B-ai01-08 | Does an `opTool` op get the SDK tool-call id (assumed `ctx.toolCallId`)? Assumed: yes. | Not t"
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 1 of 3 (ai … coreother) (https://docs.google.com/document/d/163rSmO8-RKJZ-TPqOiPRAbO0wSGd6okDnnjs_aard84/edit), section "Question table", offset 4644, line 41: "| Q-B-ai01-11 | Should `generate`/`opTool` refuse to run tools when the reply finished with `length`, `content"
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 1 of 3 (ai … coreother) (https://docs.google.com/document/d/163rSmO8-RKJZ-TPqOiPRAbO0wSGd6okDnnjs_aard84/edit), section "Question table", offset 9864, line 56: "| Q-B-ai03-02 | Registration context vs invocation context: when a tool registers other tools, resources or pr"
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 1 of 3 (ai … coreother) (https://docs.google.com/document/d/163rSmO8-RKJZ-TPqOiPRAbO0wSGd6okDnnjs_aard84/edit), section "Question table", offset 10641, line 58: "| Q-B-ai03-04 | Tool registry semantics: a second `registerTool` with an existing name throws (SDK default) in"
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 1 of 3 (ai … coreother) (https://docs.google.com/document/d/163rSmO8-RKJZ-TPqOiPRAbO0wSGd6okDnnjs_aard84/edit), section "Question table", offset 12097, line 63: "| Q-B-ai04-04 | Does `opTool` support preliminary (progress) tool results (assumed name `ctx.preliminary(value"
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 1 of 3 (ai … coreother) (https://docs.google.com/document/d/163rSmO8-RKJZ-TPqOiPRAbO0wSGd6okDnnjs_aard84/edit), section "Question table", offset 12399, line 64: "| Q-B-ai04-05 | Does the integration give a handler helper (assumed name `opExecute`) for provider-defined too"
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 1 of 3 (ai … coreother) (https://docs.google.com/document/d/163rSmO8-RKJZ-TPqOiPRAbO0wSGd6okDnnjs_aard84/edit), section "Question table", offset 14090, line 71: "| Q-B-ai04-12 | When a hidden static resource address also matches a visible template, is the answer "not foun"
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 1 of 3 (ai … coreother) (https://docs.google.com/document/d/163rSmO8-RKJZ-TPqOiPRAbO0wSGd6okDnnjs_aard84/edit), section "Question table", offset 19909, line 85: "| Q-B-coreother04-09 | Moot since DL-27 (`runOrThrow` is removed and nothing is thrown; see Q-P3-31). The ques"
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 1 of 3 (ai … coreother) (https://docs.google.com/document/d/163rSmO8-RKJZ-TPqOiPRAbO0wSGd6okDnnjs_aard84/edit), section "Question table", offset 20868, line 88: "| Q-B-coreother04-12 | How does `traced` mark an abort: status UNSET plus attribute `better_effect.aborted = t"
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 1 of 3 (ai … coreother) (https://docs.google.com/document/d/163rSmO8-RKJZ-TPqOiPRAbO0wSGd6okDnnjs_aard84/edit), section "Question table", offset 21199, line 89: "| Q-B-coreother04-13 | Is it a promise that building, calling, wrapping (`traced`) and running an op to `ok` n"
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 1 of 3 (ai … coreother) (https://docs.google.com/document/d/163rSmO8-RKJZ-TPqOiPRAbO0wSGd6okDnnjs_aard84/edit), section "Question table", offset 21835, line 91: "| Q-B-coreother04-15 | Do all `@better-effect/*` helpers that build objects from outside keys guarantee that `"
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 2 of 3 (http … misc) (https://docs.google.com/document/d/1TakGWA3wyqkv8ZiXpSEGDJQi7WGrzobgdTuNOc68dvM/edit), section "Question table", offset 811, line 13: "| Q-B-http01-02 | Does an `opRoute` op return a `Response` (no implicit JSON rendering of a plain value)? Assu"
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 2 of 3 (http … misc) (https://docs.google.com/document/d/1TakGWA3wyqkv8ZiXpSEGDJQi7WGrzobgdTuNOc68dvM/edit), section "Question table", offset 1060, line 14: "| Q-B-http01-03 | When the client aborts, does the integration answer with an empty 499 (nginx convention) and"
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 2 of 3 (http … misc) (https://docs.google.com/document/d/1TakGWA3wyqkv8ZiXpSEGDJQi7WGrzobgdTuNOc68dvM/edit), section "Question table", offset 2894, line 20: "| Q-B-http01-09 | Do cookie helpers validate untrusted names, domains and paths and fail with `InvalidCookie {"
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 2 of 3 (http … misc) (https://docs.google.com/document/d/1TakGWA3wyqkv8ZiXpSEGDJQi7WGrzobgdTuNOc68dvM/edit), section "Question table", offset 8213, line 36: "| Q-B-http02-09 | Does `clientOps` validate input before sending? Assumed: no; the server is the single valida"
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 2 of 3 (http … misc) (https://docs.google.com/document/d/1TakGWA3wyqkv8ZiXpSEGDJQi7WGrzobgdTuNOc68dvM/edit), section "Question table", offset 10431, line 43: "| Q-B-http02-16 | A response that matches no declared failure (undeclared status, unsupported content type, un"
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 2 of 3 (http … misc) (https://docs.google.com/document/d/1TakGWA3wyqkv8ZiXpSEGDJQi7WGrzobgdTuNOc68dvM/edit), section "Question table", offset 10727, line 44: "| Q-B-http03-01 | For a numeric `failures` entry (for example `{ UserNotFound: 404 }`) what is the JSON body s"
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 2 of 3 (http … misc) (https://docs.google.com/document/d/1TakGWA3wyqkv8ZiXpSEGDJQi7WGrzobgdTuNOc68dvM/edit), section "Question table", offset 11063, line 45: "| Q-B-http03-02 | When a handler's result fails the route or procedure output validator, is that a defect (500"
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 2 of 3 (http … misc) (https://docs.google.com/document/d/1TakGWA3wyqkv8ZiXpSEGDJQi7WGrzobgdTuNOc68dvM/edit), section "Question table", offset 14336, line 55: "| Q-B-misc01-02 | Does `runMain` bound the wait for `onExit` (and so for an in-flight telemetry export) with i"
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 2 of 3 (http … misc) (https://docs.google.com/document/d/1TakGWA3wyqkv8ZiXpSEGDJQi7WGrzobgdTuNOc68dvM/edit), section "Question table", offset 15552, line 58: "| Q-B-misc01-05 | Is the `Kv` value type `unknown` (the store decides: Keyv-style structured values), `string`"
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 2 of 3 (http … misc) (https://docs.google.com/document/d/1TakGWA3wyqkv8ZiXpSEGDJQi7WGrzobgdTuNOc68dvM/edit), section "Question table", offset 18734, line 66: "| Q-B-misc02-03 | How are `traced` attribute values coerced: homogeneous primitive arrays stay arrays and mixe"
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 2 of 3 (http … misc) (https://docs.google.com/document/d/1TakGWA3wyqkv8ZiXpSEGDJQi7WGrzobgdTuNOc68dvM/edit), section "Question table", offset 20290, line 70: "| Q-B-misc02-07 | Does `transaction` guard the transaction handle so that use after the transaction ended is a"
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 2 of 3 (http … misc) (https://docs.google.com/document/d/1TakGWA3wyqkv8ZiXpSEGDJQi7WGrzobgdTuNOc68dvM/edit), section "Question table", offset 20731, line 71: "| Q-B-misc02-08 | Are isolation level and read-only options accepted on the outermost `transaction` only, with"
- R5 D-62 Behaviour-spec questions that arrived after R5 was written (triage) part 2 of 3 (http … misc) (https://docs.google.com/document/d/1TakGWA3wyqkv8ZiXpSEGDJQi7WGrzobgdTuNOc68dvM/edit), section "Question table", offset 21367, line 73: "| Q-B-misc02-10 | For a unique violation whose constraint name cannot be found, is `constraint` left `undefine"
- G0 Index (https://docs.google.com/document/d/1potqmB_egmw5I0GSb2ziFsalNhMd3xvDx06O4tcQZ84/edit), section "Open questions", offset 14878, line 161: "Still open: Q-P3-51 to Q-P3-55, Q-LT-36, Q-MIG-28 (H12 §3)."

### D-161 dev-mode MCP for live ops vs docs MCP (Q-P3-55)

Status: open, asked 2026-12-02 (from the issue plan, T-1600). Source ids: Q-P3-55, QG-00, QG-00,Q-P3-55.

#### Question

Is the dev MCP for live ops the docs MCP (Should) or a separate optional localhost tool?

#### Options

- a separate, optional, after the first release, built on liveOps()
- b the docs MCP

#### Recommended

a

#### Safe default

If nobody answers, we build this: a: not built before the first release

#### Blocks

- nothing yet

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (4 statements)

Offsets count characters in the text export of the Drive doc.

- D1 Decision log part 3 of 3 (DL-81..125) (https://docs.google.com/document/d/1XbgBukg8eA8EFLukyQCVyZ_zrjdOEuRoCNuGCmBv0kM/edit), section "3. Not decided (stay open)", offset 15692, line 77: "**Q-P3-55** is the "development MCP server for live ops" that G1 listed under Could the docs MCP server now in"
- G1 Requirements, quality goals and constraints part 2 of 3 (1.2 Quality goals … 2. Constraints) (https://docs.google.com/document/d/1xNIcrg-ZlsdYizGMVaF89TIHx8aK_KyaPg0S2wTmt2M/edit), section "1.2.1 Agreed goals", offset 1479, line 21: "Later item (not in the first release): an optional localhost-only dev MCP that exposes live ops to agents | CI"
- G3 Crosscutting concepts part 1 of 2 (CC-01..16) (https://docs.google.com/document/d/1jKGLtf2m-LUElwAy-mlzUCMxQ79EuC_tucCaFDIzXDM/edit), section "CC-12 AI readiness", offset 20301, line 160: "5. Later item: an optional localhost-only dev MCP that exposes `liveOps()` to agents."
- Memory: better-effect, part 1 of 3 (29 Nov decisions) (https://docs.google.com/document/d/1PgWGGSA6sTEzwIlWBBJlN55zTJXhAXUtS1_pNUPRUHY/edit), section "Memory part 1 (29 Nov)", offset 3576, line 24: "Idea: an MCP server connected to a running app in dev mode so AI agents can query live ops (what's still runni"

## R5 Index 3 (D-162..D-176): decisions carried over from the first issue plan, 2026-12-02

Voice-friendly list: say the number and your answer. Answers go to D1 as the next DL rows and the blocked issues are updated. Index of D-65..D-161: R5 Index 2.

Also on Drive: [R5 DL-146 draft](https://docs.google.com/document/d/1ZG0nJESez0zYytnEKe5mGF-fvubdgSHgNPOkIkX7MK0/edit) (hard caps removed; lists the edits to make in D1, G1, G6).

Note: D-172, D-173 and D-174 were already accepted on 2026-12-01 (S5-01 merged as #225; S5-02, S5-03 defaults accepted); they stay as records.

| Doc | Topic | Recommended |
|---|---|---|
| [D-162](https://docs.google.com/document/d/1MrJfxL4eIZJpU9me-5Z1j7965FQGBEmNOJZhFJc3lKY/edit) | decision: asResult drop: how Effect.either and Effect.result map to settle (S4-01, DL-91) | b (settle plus a full four-kind switch with `satisfies never`): with settle, defects and aborts arrive as values, so a two-branch check woul |
| [D-163](https://docs.google.com/document/d/1g74sjVKuhNk6zxsfSdVsj4j1cnqJzNE7j_e4Ee4ybNM/edit) | decision: no-raw-library-call: fold no-raw-throwing-call into it or keep both (S4-02, DL-122) | a (fold, renamedFrom): the two rules overlap, so a call would be reported twice, and the alias keeps existing configs working for one releas |
| [D-164](https://docs.google.com/document/d/1xP-d8hN0Pmu9_UByOqp4xgoRFOdH_2KtdUk51l9t0UQ/edit) | decision: when to build the one-object call shape op({deps, signal, now, sleep, random}) (S4-06, DL-136) | a (after both draft PRs): it touches core and every emitter, so doing it now would change the expected output of both open drafts |
| [D-165](https://docs.google.com/document/d/1QO-MbyA7Yi9tsfKguZ91p_gtdtfI3wM_0zXi4267XZQ/edit) | decision: zod/mini twin of annotateKey messageMissingKey (S4-09) | a (error callback on the field): same messages, one place, and it is already built in T-1505 |
| [D-166](https://docs.google.com/document/d/1R8yj2-B8ec2ia2KxUmSfuRVayPzBIjwiNr-21-wLMiE/edit) | decision: Cause.pretty(Cause.die(x)) of an unknown value: inline text or core describeDefect (S4-08) | a (inline): no new core export or bytes, and it is reversible because only expected outputs change; a bare Cause.die(x) outside Cause.pretty |
| [D-167](https://docs.google.com/document/d/1-X0y9NNmriCrqYeJaOpTiARYvK1qsI_cqY87o26_UxA/edit) | decision: real-validator conformance test for jsonSchema, since zod/mini lacks Standard JSON Schema (T-1501a) | b (classic zod in the test): packages/schema already has zod 4.6.7 as devDependency, so no new dependency and no runtime or size cost, and i |
| [D-168](https://docs.google.com/document/d/1MH5nKB2YmX9mfUVXqXDueHc1ItMV4VIGngM0F3bGwP4/edit) | decision: instanceof InternalServerError on error: unknown after migration (T-1596a) | a (keep as a finding): c loses narrowing so code that reads fields stops compiling, b adds a core export for one migration edge; revisit b i |
| [D-169](https://docs.google.com/document/d/1wRuwd12Ruvb2gavNHVYNRrtNt6HU4Tmt7Dj6Bo2cGKc/edit) | decision: second Effect.match edge site in one file: per site or shared helper (DL-97, T-1596a) | a (per site): it is reversible and matches the Opus reviewer of PR #222; note DL-97 wants one edge helper, so revisit once the Workers recip |
| [D-170](https://docs.google.com/document/d/12wJxkakqDys8BElwqutEHt8DeiwiKe5PQAznuK10004/edit) | decision: exhaustive default arm only when every union member has a case (R1, T-1598) | a (only when exhaustive): a migration must not break a project that compiled, and the finding still tells the user about the gap |
| [D-171](https://docs.google.com/document/d/1wOJ6AZdIanTKZQFnkHm5YL2gcrbmYe2SmdZ1qiZGNu4/edit) | decision: spans from core: errors in spans and attempt in spans (DL-102, DL-108, T-1515) | a (leave to otel/schedule/wire): core has no span mechanism, the work promise already carries the Result, and DL-68 gives named ops their sp |
| [D-172](https://docs.google.com/document/d/1hBGBRWkgsEuQ3j_PGJnmNkk2DPKiddDkflVY_mN2UN4/edit) | decision: 3 older frozen specs now expect the extra noteSignal report (S5-01, T-1598) | a (approve): it is the direct consequence of DL-141 (one noteSignal report per known call without a signal) |
| [D-173](https://docs.google.com/document/d/1RKxS3BMF_vkac2rq-gNRlyMCz450FT5YIdlLY76CdKE/edit) | decision: NamedError scenario in no-throw-in-op.spec: now or after the one-release window (S5-02, T-1525) | b (later): the rule still judges the old Tagged name for one release (DL-123), so the scenario can be written once Tagged leaves and no froz |
| [D-174](https://docs.google.com/document/d/12Fa8uYRYnPfFLzazOFCoBXSYosH2R5WeTRscThWN6w4/edit) | decision: migrate-schema behaviour changes with no @deprecated option (S5-03, DL-66) | b (report lines only): the user learns about each change at no cost in options, while compat options for first-error vs all-errors would nee |
| [D-175](https://docs.google.com/document/d/1sZ_d_GPvG_XgPag01oT0xpzE-y0ABFTKQvQkgExbMXQ/edit) | decision: build no-traced-single-op (warn) and no-mixed-breakers (error), or drop them (DL-95) | a (build): DL-68 and DL-88 already decided both rules (lint plan rows 61 and 62), so dropping would contradict decided rows; they are small  |
| [D-176](https://docs.google.com/document/d/1bVQhuXdnVfUtUrU0_-LbB19tXfDGmoJdamV0aGeF7V8/edit) | decision: transaction airlock recognised by import needs an sql recipe first (DL-84) | a (plan the recipe, keep call-name matching until it lands): DL-84 decided recognition by import, and the call-name check at no-unsafe-trans |

### D-162 asResult drop: how Effect.either and Effect.result map to settle (S4-01, DL-91)

Status: open, asked 2026-12-02 (from the first issue plan, T-1600). Source ids: S4-01, DL-91, DL-121, T-1543, T-1544.

#### Question

Once asResult is dropped, how do Effect.either and Effect.result map: settle with a re-raising guard, settle with a full four-kind switch, or a deprecated settleTyped?

#### Options

- a settle plus a guard that re-raises (a throw inside an op, which no-throw-in-op forbids)
- b settle plus a full four-kind switch ending in `satisfies never`
- c a @deprecated compat settleTyped (DL-121)

#### Recommended

b (settle plus a full four-kind switch with `satisfies never`): with settle, defects and aborts arrive as values, so a two-branch check would treat them as success; a throws inside an op, c keeps a second spelling alive

#### Safe default

If nobody answers, we build this: b: settle plus the full four-kind switch with `satisfies never`

#### Blocks

- refactor(core): drop asResult (DL-91)
- lint mapping of Effect.either/result to settle (T-1543/T-1544, no issue yet)

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (2 statements)

Task ids: T-1543, T-1544. Plan item P-D01 of the first issue plan (T-1600).

- Tasks T-1543, T-1544 (INDEX-session4-rows.md: blocked on S4-01)
- REPLAN-session4-2026-12-01.md section 6, S4-01 (options a, b, c; recommendation b)

### D-163 no-raw-library-call: fold no-raw-throwing-call into it or keep both (S4-02, DL-122)

Status: open, asked 2026-12-02 (from the first issue plan, T-1600). Source ids: S4-02, DL-122, T-1537, T-1538.

#### Question

Does the new no-raw-library-call rule absorb the existing no-raw-throwing-call, or do both rules stay?

#### Options

- a fold the old rule into the new one, old id kept as a deprecated alias (renamedFrom)
- b keep both rules

#### Recommended

a (fold, renamedFrom): the two rules overlap, so a call would be reported twice, and the alias keeps existing configs working for one release

#### Safe default

If nobody answers, we build this: a: fold with renamedFrom

#### Blocks

- feat(lint): no-raw-library-call
- feat(lint): fix text of no-raw-throwing-call and suggest-extract names the recipe

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (2 statements)

Task ids: T-1537, T-1538. Plan item P-D02 of the first issue plan (T-1600).

- Tasks T-1537, T-1538 (INDEX-session4-rows.md: blocked on S4-02)
- REPLAN-session4-2026-12-01.md section 6, S4-02 (recommendation: fold)

### D-164 when to build the one-object call shape op({deps, signal, now, sleep, random}) (S4-06, DL-136)

Status: open, asked 2026-12-02 (from the first issue plan, T-1600). Source ids: S4-06, DL-136, D-36.

#### Question

Do we schedule the DL-136 one-object call shape after both draft PRs, or now?

#### Options

- a after both draft PRs (router and feedback-worker)
- b now

#### Recommended

a (after both draft PRs): it touches core and every emitter, so doing it now would change the expected output of both open drafts

#### Safe default

If nobody answers, we build this: a: after both draft PRs

#### Blocks

- nothing yet (the DL-136 call-shape change has no issue in the plan until it is scheduled)

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (3 statements)

Task ids: none. Plan item P-D03 of the first issue plan (T-1600).

- REPLAN-session4-2026-12-01.md section 6, S4-06 (D-36 part 4, high risk)
- REPLAN-session4-2026-12-01.md, table of decided rows: D-36 core-wide plus every emitter
- Decision row DL-136 in docs/architecture/arc42/D1.md

### D-165 zod/mini twin of annotateKey messageMissingKey (S4-09)

Status: open, asked 2026-12-02 (from the first issue plan, T-1600). Source ids: S4-09, T-1505.

#### Question

Which zod/mini form replaces annotateKey({ messageMissingKey }): an error callback on the field schema, an object-level z.check, or a fallback with a report entry?

#### Options

- a an `error` callback on the field schema returning the missing-key message when `issue.input === undefined`, else the type message
- b an object-level `z.check` that reports missing keys
- c a fallback plus a report entry

#### Recommended

a (error callback on the field): same messages, one place, and it is already built in T-1505

#### Safe default

If nobody answers, we build this: a: error callback on the field schema (T-1505 built it)

#### Blocks

- nothing waits (T-1505 already emits a); a different answer changes only the expected outputs

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (2 statements)

Task ids: none. Plan item P-D04 of the first issue plan (T-1600).

- Task T-1505 (RED-BDD-SPEC lint migrate-schema, scenario 5, tag D-S4-09)
- REPLAN-session4-2026-12-01.md section 6, S4-09 (options a, b, c)

### D-166 Cause.pretty(Cause.die(x)) of an unknown value: inline text or core describeDefect (S4-08)

Status: open, asked 2026-12-02 (from the first issue plan, T-1600). Source ids: S4-08, T-1593, T-1594, T-1597a.

#### Question

Is the defect text for Cause.pretty(Cause.die(x)) written inline by the codemod, or do we add a core describeDefect helper?

#### Options

- a inline `x instanceof Error ? x.stack ?? x.message : String(x)`, no core change
- b a core helper describeDefect(x) (new export, extra bytes)
- c leave it a fallback with a report entry

#### Recommended

a (inline): no new core export or bytes, and it is reversible because only expected outputs change; a bare Cause.die(x) outside Cause.pretty stays reported

#### Safe default

If nobody answers, we build this: a: inline, no core helper; a bare Cause.die outside Cause.pretty is not covered

#### Blocks

- docs(migration): guide line on the Cause.die defect text
- G8 Cause.pretty/die mapping (T-1593/T-1594, no issue yet)

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (2 statements)

Task ids: none. Plan item P-D05 of the first issue plan (T-1600).

- Tasks T-1593, T-1594 (blocked on S4-08), T-1597a
- REPLAN-session4-2026-12-01.md section 6, S4-08; DECISIONS-PENDING.md, Session 4, T-1597a flag

### D-167 real-validator conformance test for jsonSchema, since zod/mini lacks Standard JSON Schema (T-1501a)

Status: open, asked 2026-12-02 (from the first issue plan, T-1600). Source ids: T-1501a, D-33.

#### Question

How does the jsonSchema conformance test run against a real validator, given that zod/mini has no Standard JSON Schema interface?

#### Options

- a hand-written fixtures only (no real validator)
- b import classic `zod` in the test (same zod devDependency, root entry instead of zod/mini)
- c a mini-side bridge that builds the Standard JSON Schema from zod/mini
- d skip the real-validator test

#### Recommended

b (classic zod in the test): packages/schema already has zod 4.6.7 as devDependency, so no new dependency and no runtime or size cost, and it is the only real validator exposing `~standard.jsonSchema`, so the code-point vs UTF-16 string length caveat of D-33 gets a real check

#### Safe default

If nobody answers, we build this: a: hand-written fixtures only

#### Blocks

- test(schema): conformance suite against real zod/mini and Valibot

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (2 statements)

Task ids: T-1501a. Plan item P-D06 of the first issue plan (T-1600).

- Task T-1501a (RED-BDD-SPEC schema package, findings: zod/mini exposes only validate/vendor/version under ~standard)
- DECISIONS-PENDING.md, Session 4, T-1501a flag (zod/mini lacks Standard JSON Schema)

### D-168 instanceof InternalServerError on error: unknown after migration (T-1596a)

Status: open, asked 2026-12-02 (from the first issue plan, T-1600). Source ids: T-1596a.

#### Question

How does a migrated `error instanceof InternalServerError` on an `unknown` value get fixed: left as a hand-fix finding, a core `is(Class)` guard, or an `instanceof Error && name ===` rewrite?

#### Options

- a keep it as an error-severity no-instanceof-failure finding for a hand fix
- b core ships an is(Class) guard (type predicate on name) and the rule rewrites to it
- c emit `error instanceof Error && error.name === 'X'` (no narrowing to the class)

#### Recommended

a (keep as a finding): c loses narrowing so code that reads fields stops compiling, b adds a core export for one migration edge; revisit b if run #4 shows more than one site

#### Safe default

If nobody answers, we build this: a: keep as an error-severity finding for hand fixing

#### Blocks

- feat(lint): rename _tag reads of inferred callback parameters (catchAll handler family) and instanceof-narrowed values

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (2 statements)

Task ids: T-1596a. Plan item P-D07 of the first issue plan (T-1600).

- Task T-1596a (GAP lint match and tag switch; feedback-worker errors.ts:45)
- DECISIONS-PENDING.md, Session 4, T-1596a flag (options a, b, c)

### D-169 second Effect.match edge site in one file: per site or shared helper (DL-97, T-1596a)

Status: open, asked 2026-12-02 (from the first issue plan, T-1600). Source ids: DL-97, T-1596a.

#### Question

When a file has a second Effect.match edge site, does the migration emit a switch per site or generate one shared helper?

#### Options

- a per site: the first site is rewritten, the second is reported without a fix
- b generate a shared edge helper and use it at every site

#### Recommended

a (per site): it is reversible and matches the Opus reviewer of PR #222; note DL-97 wants one edge helper, so revisit once the Workers recipe toResponse helper exists

#### Safe default

If nobody answers, we build this: a: per site, the second site reported without a fix

#### Blocks

- test(lint): match-edge and tag-switch review cases (~26) and default-chain with no-nonexhaustive-tag-switch

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (3 statements)

Task ids: T-1596a. Plan item P-D08 of the first issue plan (T-1600).

- Task T-1596a (GAP lint match and tag switch, PR #222)
- DECISIONS-PENDING.md, Session 4, T-1596a DL-97 flag; REPLAN row DL-97 (T-1582/T-1583)
- Decision row DL-97 in docs/architecture/arc42/D1.md

### D-170 exhaustive default arm only when every union member has a case (R1, T-1598)

Status: open, asked 2026-12-02 (from the first issue plan, T-1600). Source ids: R1, T-1598, DL-58.

#### Question

Does the migrated `switch (x.name)` always get `default: return x satisfies never;`, or only when every member of the union has a case?

#### Options

- a only when every member has a case (a missing member leaves a no-nonexhaustive-tag-switch finding)
- b always, even when it turns a non-exhaustive switch into a compile error

#### Recommended

a (only when exhaustive): a migration must not break a project that compiled, and the finding still tells the user about the gap

#### Safe default

If nobody answers, we build this: a: only when every member has a case

#### Blocks

- fix(lint): switch default and signal forwarding
- test(lint): switch default 13 missing cases and instanceof-guarded subject

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (2 statements)

Task ids: T-1598. Plan item P-D09 of the first issue plan (T-1600).

- Task T-1598 (GAP lint switch default and signal, decision 1)
- DECISIONS-PENDING.md, Session 4, T-1598 R1 flag

### D-171 spans from core: errors in spans and attempt in spans (DL-102, DL-108, T-1515)

Status: open, asked 2026-12-02 (from the first issue plan, T-1600). Source ids: DL-102, DL-108, T-1515, T-1516.

#### Question

Does core emit span attributes for errors and attempt numbers, or do schedule, otel and wire add them?

#### Options

- a no core scenario; schedule, otel and wire add the attributes
- b core emits them

#### Recommended

a (leave to otel/schedule/wire): core has no span mechanism, the work promise already carries the Result, and DL-68 gives named ops their span in the otel package

#### Safe default

If nobody answers, we build this: a: no core scenario; schedule/otel/wire add attributes

#### Blocks

- feat(opentelemetry): package with spans from named ops over optional peer
- feat(opentelemetry): traced(name, op, options) span helper over @opentelemetry/api

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (3 statements)

Task ids: T-1515. Plan item P-D10 of the first issue plan (T-1600).

- Task T-1515 (RED-BDD-SPEC core attempt and waitUntil)
- DECISIONS-PENDING.md, Session 4, S4-15-3 flag
- Decision rows DL-102, DL-108 in docs/architecture/arc42/D1.md

### D-172 3 older frozen specs now expect the extra noteSignal report (S5-01, T-1598)

Status: open, asked 2026-12-02 (from the first issue plan, T-1600). Source ids: S5-01, DL-141, T-1598.

#### Question

Do you approve changing three older frozen specs (migrate-promise-interop x2, migrate-emitted-name-aliases x1) to expect the extra noteSignal report?

#### Options

- a approve the spec fix-up
- b reject, so the rule must not add the report for these cases

#### Recommended

a (approve): it is the direct consequence of DL-141 (one noteSignal report per known call without a signal)

#### Safe default

If nobody answers, we build this: a: approve (already merged in #225, 3094589)

#### Blocks

- fix(lint): switch default and signal forwarding

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (3 statements)

Task ids: T-1598. Plan item P-D11 of the first issue plan (T-1600).

- Task T-1598 (GAP lint switch default and signal, R3)
- DECISIONS-PENDING.md, Session 4, S5-01 (approved 2026-12-01, merged #225)
- Decision row DL-141 in docs/architecture/arc42/D1.md

### D-173 NamedError scenario in no-throw-in-op.spec: now or after the one-release window (S5-02, T-1525)

Status: open, asked 2026-12-02 (from the first issue plan, T-1600). Source ids: S5-02, DL-123, T-1525.

#### Question

Do we add a NamedError scenario to the frozen no-throw-in-op.spec now, or after the one-release window?

#### Options

- a now (a frozen-spec change)
- b later, after the one-release window or when you approve it

#### Recommended

b (later): the rule still judges the old Tagged name for one release (DL-123), so the scenario can be written once Tagged leaves and no frozen spec is edited early

#### Safe default

If nobody answers, we build this: b: add after the window or when approved (default accepted 2026-12-01)

#### Blocks

- nothing waits (a test-only gap in packages/lint/test/rules/no-throw-in-op.spec.ts)

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (3 statements)

Task ids: T-1525. Plan item P-D12 of the first issue plan (T-1600).

- Task T-1525 (RED-BDD-SPEC lint no-throw-in-op)
- DECISIONS-PENDING.md, Session 4, S5-02 (#228)
- Decision row DL-123 in docs/architecture/arc42/D1.md

### D-174 migrate-schema behaviour changes with no @deprecated option (S5-03, DL-66)

Status: open, asked 2026-12-02 (from the first issue plan, T-1600). Source ids: S5-03, DL-66, DL-121, T-1505.

#### Question

First error vs all errors, annotateKey missing-vs-undefined and issue tree vs issues list change behaviour after migrate-schema: add @deprecated compat options, add report lines only, or accept?

#### Options

- a add @deprecated compat options for each change (DL-121)
- b report lines only, one note per changed behaviour
- c accept as is (the frozen BDD prescribes the current behaviour)

#### Recommended

b (report lines only): the user learns about each change at no cost in options, while compat options for first-error vs all-errors would need a second code path

#### Safe default

If nobody answers, we build this: c: accept as is, DL-66 gap stays a follow-up (default accepted 2026-12-01); regression cases need a spec fix-up approval

#### Blocks

- feat(lint): migrate-schema reports each check function that can throw
- feat(lint): emit @deprecated compat pieces, report section, preset warning (DL-121)

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (3 statements)

Task ids: T-1505. Plan item P-D13 of the first issue plan (T-1600).

- Task T-1505 (RED-BDD-SPEC lint migrate-schema)
- DECISIONS-PENDING.md, Session 4, S5-03 (#218 review follow-ups), item (d)
- Decision rows DL-66, DL-121 in docs/architecture/arc42/D1.md

### D-175 build no-traced-single-op (warn) and no-mixed-breakers (error), or drop them (DL-95)

Status: open, asked 2026-12-02 (from the first issue plan, T-1600). Source ids: DL-95, DL-68, DL-88.

#### Question

Do we build the lint rules no-traced-single-op (warn) and no-mixed-breakers (error) in the first lint wave, later, or drop them?

#### Options

- a build both in the first lint wave
- b build later, after the first release
- c drop them

#### Recommended

a (build): DL-68 and DL-88 already decided both rules (lint plan rows 61 and 62), so dropping would contradict decided rows; they are small single-pattern rules

#### Safe default

If nobody answers, we build this: b: not built before the first release (excluded today)

#### Blocks

- feat(lint): no-mixed-breakers and no-mixed-rate-limiters
- feat(lint): no-traced-single-op warns on traced around one named op

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (3 statements)

Task ids: none. Plan item P-D14 of the first issue plan (T-1600).

- REPLAN-session4-2026-12-01.md, table of decided rows: DL-95 no-traced-single-op, no-mixed-breakers (not built, excluded)
- Decision rows DL-68, DL-88 in docs/architecture/arc42/D1.md; lint plan rows 61 and 62 (CHANGES.md)
- No task file: neither rule is in packages/lint/src today

### D-176 transaction airlock recognised by import needs an sql recipe first (DL-84)

Status: open, asked 2026-12-02 (from the first issue plan, T-1600). Source ids: DL-84, Q-LT-24.

#### Question

Do we plan the sql recipe first so no-unsafe-transient can recognise a transaction airlock by import, or keep recognition by call name only?

#### Options

- a plan the sql recipe first, then recognise `transaction`/`withTransaction` imported from @better-effect/sql-*
- b drop the import check and keep recognition by call name only

#### Recommended

a (plan the recipe, keep call-name matching until it lands): DL-84 decided recognition by import, and the call-name check at no-unsafe-transient.ts:102-108 can stay as the interim

#### Safe default

If nobody answers, we build this: b: excluded, call-name recognition only

#### Blocks

- feat(lint): airlock rules recognise transaction and withTransaction by import
- feat(cli): transaction airlock airlocks/sql.ts for Kysely and Drizzle (R-04)

#### Your answer

(Say your answer by voice or type it here. The answer goes to the D1 Decision log as the next DL row, and the blocked issues are updated.)

#### Where this comes from (2 statements)

Task ids: none. Plan item P-D15 of the first issue plan (T-1600).

- REPLAN-session4-2026-12-01.md, table of decided rows: DL-84 (needs an sql recipe, later)
- Decision row DL-84 and Q-LT-24 in docs/architecture/arc42/VOICE-DECISIONS.md

### DL-146 draft (for D1 part 4, §2g) — hard caps removed

| DL | Status | Decision | Source | Affects |
|---|---|---|---|---|
| DL-146 | decided 1 Dec (user, text session: "remove hard caps on amount of exports and bundle size") | **No hard caps.** The core export-count cap (60) and every per-package bundle-size limit are removed as gates. The `size` target stays in `pnpm check` and only reports min+gz bytes per package; the export count is not checked. QG-01 (≤ 60 exports) and QG-08 (core ≤ 3 kB, `op`+`use` app ≤ 1 kB, per-export budgets) stay as initial targets that are reported and reviewed, they no longer fail a pull request. Supersedes DL-79 (cap 60) and DL-145 (core budget 10000 B soft cap). | PR #238 (T-1601), merged 2026-12-01 | G1 QG-01 (line 101), QG-08 (line 98), Q-P3-07, Q-P3-47; D1 DL-79 (line 150), DL-145 (line 242); G6 QS-36 (line 174); VOICE-DECISIONS lines 86, 89, 213 |

Edits to make on Drive (master), then re-sync `docs/architecture/`:

1. D1 part 4 §2g: add the DL-146 row above.
2. G1 QG-01 row: replace "≤ 60 core exports" with "export count is reported, not capped (DL-146)"; QG-08 row: "per-export size budget" → "per-package size is reported, not capped (DL-146)"; Q-P3-07 / Q-P3-47: mark closed by DL-146.
3. D1 DL-79: mark "superseded by DL-146"; DL-145: "superseded by DL-146".
4. G6 QS-36: "The size report shows the growth in the pull request; no gate fails (DL-146)".
5. G0 Index: DL range 01..146.

## R5 Index 4 (D-177..D-184): migration pages, API map, gaps and todos for the next call, 2026-12-01

Voice-friendly: say the number and your answer ("D-177 a"). Answers go to D1 as the next DL rows and the blocked issues are updated. Earlier lists: R5 Index 2 (D-65..D-161) and R5 Index 3 (D-162..D-176). Drive stays the master; docs/architecture and the generated pages follow it.

### What was built this round (for context)

- API map (PR #427, docs/api-map): one page per spec package, one table per export kind (functions, classes, constants, enums, namespaces, interfaces, types), each spec export tracked as built, missing or extra, with issues and Drive decisions. It also has a column "From Effect" and a section "Upgrade from Effect" per package, and a page upgrade.md with all 307 rows of the mapping table.
- Migration pages (PR #535, docs/migration/exports): one page per Effect module, 781 modules, 12,048 export rows in 9 packages. Built from the conversion bundles C01..C40 (now mirrored in docs/architecture/conversion). Every row says what the Effect export becomes, why, which decisions say so, and links the upgrade guide. A removed name such as Effect.runSync is under "Removed: nothing to write" with what to use instead.
- Process doc (PR #532, docs/process.md): tasks are issues, Drive is the master, ai-plans only keeps gate inputs.

### Decisions

#### D-177 Effect 3 coverage: build a full list of Effect 3 exports?

Why it matters: the conversion bundles describe the Effect 4 exports only. For Effect 3 we only have the 307 rows of the mapping table, so Effect 3 names without a mapping row (for example Effect.catchAll, Effect.either, Effect.fork, Context.Tag, Context.GenericTag, Schema.Type, TestClock, Fiber) have no per-name page. You said the whole point is a clear upgrade from Effect 3 and 4.

Options:

- a build an Effect 3 export manifest from the published effect 3.x types and run it through the same conversion, so every Effect 3 name gets a row
- b keep the mapping-table list and add rows when users hit a missing name
- c declare Effect 3 only partly supported

Recommended: a. It is what the goal needs, and the conversion method already exists.

Safe default if nobody answers: b.

Blocks: nothing built yet; an issue "feat(docs): Effect 3 export conversion" would be created after your answer.

#### D-178 Adopt path (plain JavaScript or TypeScript to better-effect): what comes first?

Why it matters: adopt has no guide, no per-export links, and its lint preset has 0 built rules today. The ledger column "plain-TS pattern this replaces" (DL-120) does not exist. Issues: 320 (adopt preset), 321 (guided batches), 369 (adopt command), 397 (release eval).

Options:

- a add the ledger column first, then generate the adopt tables per export and the preset from it (DL-120 as written)
- b write a short hand-made adopt guide now (docs/migration/plain-ts-to-better-effect.md) and add the column later
- c wait until issue 320 is built

Recommended: a, with b only if a new user needs a guide before the first release.

Safe default: c.

#### D-179 The word "adapter" in Drive-sourced text (61 places in the bundles)

Why it matters: the banned-words gate bans "adapter" in our docs, but the Drive bundles use it, partly for real Effect names (ChatAdapter). I made the gate skip docs/migration/exports, like docs/architecture.

Options:

- a keep the exemption; reword in Drive when the bundles are next regenerated
- b reword the 61 places in the Drive bundles now and remove the exemption
- c allow-list the 61 lines one by one

Recommended: a.

Safe default: a (already done).

#### D-180 A list of removed names, by name

Why it matters: the source has no deprecated flag; "removed" means disposition not-needed (2,717 rows). Today a removed name is found on its module page. You asked that a deprecated name like runSync has a reference to the doc and what to use instead.

Options:

- a keep module pages only (each has "Removed: nothing to write")
- b add one removed.md per package: every removed name, what to use instead, the decision, a link to its module page
- c b plus a short "what to use instead" label per removed row in the Drive bundles

Recommended: b.

Safe default: a.

#### D-181 Names the upgrade writes that no spec lists

Why it matters: the mapping table says the upgrade introduces these names but no spec or export list has them: MigratedLogger, UnknownFailure, consoleLogger, fail, flip, now, sleep, use (all core), wire and run (wire). Some are members of the op context, not imports. Either the spec or the mapping is behind.

Options:

- a decide per name: spec gets the name, or the mapping row is fixed (small PR)
- b ignore context members, fix only real imports
- c leave as listed in the API map README

Recommended: b.

Safe default: c.

#### D-182 Link from a better-effect export back to the Effect names it replaces

Why it matters: the column "From Effect" in the API map is built from the names the rewrite introduces. That is a rewrite relationship, not "replaces" in every case (for example op lists Effect.gen, Effect.fn, Effect.succeed and more). The migration pages say "Use instead" as free text, so a reverse link cannot be exact.

Options:

- a keep it as is, spot-check a few rows
- b add a structured column "better-effect export names" to the Drive bundles, then link exactly both ways
- c drop the column from the API map and keep only the section "Upgrade from Effect"

Recommended: a now, b when the bundles are next regenerated.

Safe default: a.

#### D-183 Keep the generated pages and the mirrored bundles in git?

Why it matters: PR #535 adds about 6 MB of mirrored bundles and 8 MB of generated pages. A test fails if the pages drift from the bundles.

Options:

- a commit both (reviewable, gated), revisit when the docs site generator lands
- b commit the bundles, generate the pages in the site build only
- c generate everything at build time

Recommended: a.

Safe default: a.

#### D-184 PR #427 size

Why it matters: the generator is about 800 lines, over the 400-line target; the rest is generated pages.

Options:

- a merge as is
- b split the generator from the generated pages

Recommended: a.

Safe default: a.

### Todos without a decision

1. Mapping rows for Effect.runSyncWith and Effect.runSyncExitWith point at the placeholder guide section "not-yet-covered" with low confidence. Point them at the section "running" like Effect.runSync (small change in packages/lint/src/mapping).
2. The mapping table does not tell Effect 3 from Effect 4. Add a field per row if D-177 is a.
3. 46 cookbook recipes (ai-docs, bundles C01 and C02) have no page. They feed the recipe pages of the docs site (epics E8 and E10).
4. 8 modules where the source collapses many exports into one row (4,882 generated OpenRouter schemas, 118 Kubernetes types, some Anthropic and Bedrock tables): decide per module whether a row per export is wanted. Default: no.
5. Issue bodies still say ai-plans-2026-12-01-handoff.tgz; the final archive is ai-plans-2026-12-01-final.tgz (both on Drive).
6. Follow-up issue (E7): move ai-plans bdd, .frozen, rows and upstream to tracked locations.
7. Create GitHub issues for the todos above after this call. Nothing was created for them yet.
8. Clean up worktrees after merges: effect-wt/T-1600-process-doc, effect-wt/export-migration, .claude/worktrees/agent-a986041c27e9ca15f. Delete effect-wt/_conversion-drive (downloaded bundles).

### Waiting for you (not decisions)

- Review and merge PR #427 (API map), PR #532 (process doc), PR #535 (migration pages). Nothing was merged.
- Apply the DL-146 edits in D1, G1 and G6 on Drive (hard caps on exports and bundle size removed; list in R5 DL-146 draft), then docs/architecture is re-synced. Stale cap statements: G1 lines 98, 101, 188, 195; D1 lines 150, 242; G6 line 174; VOICE-DECISIONS lines 86, 89, 213.
- Answer R5 Index 2 and Index 3. Open flags carried over: D-31 (size-limit budgets in pnpm check) conflicts with DL-146; PC-108 naming (windowMs, retryAfterMs); PC-115 versus the adopt command (issue 369); P-26 names a catalogue export that does not exist; P-64 needs an amendment to the frozen jscpd spec.
- Issues labelled needs-split (size L) must be split before work starts; most priorities are still "unknown".
- Not turned into issues yet: the behaviour ledger (2,152 rows), the site pages P01 to P06. The docs site generator and host are undecided. Adapter specs are DL-05 recipe drafts.

### Your answer

(Say your answer by voice or type it here, for example "D-177 a, D-178 a, D-180 b".)

## Best practices and caveats (to discuss)

- BP-01 Decide the shapes that touch the most snippets first (D-01, D-12, D-16, D-48), because each answer triggers one mechanical pass over the corpus. Source type: own process rule (R4 BP-07; dependency analysis in section 3). Each pass needs a re-run of `node reconcile.mjs` and the valibot name check. Question: batch all four answers into one pass?
- BP-02 Treat every recommendation here as provisional until it is a DL row in D1. Source type: project rule (G0: decisions go to D1; H1 §6: user-owned decisions are asked, not assumed). The API specs written tonight use these recommendations and flag each one; a different answer means editing the flagged places only.
- BP-03 Prefer "combinators return ops" over growing the context. Source type: own design rule proposed here (D-01, D-02), derived from DL-04 and QG-01. It makes call sites one `use(…)` longer. Question: is that acceptable for `settle` and `asResult`?
- BP-04 Mirror platform names only when the behaviour matches (`all`, `allSettled`, `race`, `any`). Source type: industry practice (principle of least astonishment); platform fact (`Promise` combinators). The behaviour spec assumed a sequential `all`; D-61 changes it. Question: confirm concurrency by default.
- BP-05 Admit an integration by rule, not by request. Source type: own design rule proposed here (D-14), derived from DL-05, CC-16 and R1 RISK-05. The rule's third test (used by Zephyr) makes the list Zephyr-shaped. Question: is that the intent for a public library?
- BP-06 Verify platform facts by running them. Source type: tool verification (this session: Node 22.23.5 rejects `using`; `AsyncDisposableStack`, `Temporal`, `Uint8Array.fromBase64` undefined). Bun, Deno and Workers versions were not checked here. Question: which minimum versions go into C-02 next to Node 24?
- BP-07 Keep the registry flag and the text in step. Source type: reconciliation finding (CONVENTIONS and R4 call Q-P01-01 to Q-P01-06 user-owned; `questions.json` flags them not user-owned). R5 treats Q-P01-01, -02, -04, -05 and -06 as user-owned and Q-P01-03 as part of D-23. Question: fix the flags in the registry?
- BP-08 Behaviour-spec questions keep arriving while batches run. Source type: process fact (only some of the 24 batches had finished when R5 was built, see the status line at the top; later ones are picked up by re-running the builder). Unmapped new Q-B ids land in a triage decision at the end of section 2, so the coverage check stays exact. Question: re-run and re-read that decision before the discussion?
- BP-09 Two behaviour batches assumed different meanings of `times`. Source type: reconciliation finding (Q-B-coreconc01-08 vs Q-B-coreother02-06). D-52 picks "retries"; the other batch's statements need re-basing. Question: add a shared assumptions file for the remaining batches?
- BP-10 Licence advice here is about fit with the quality goals, not law. Source type: own caveat. D-18 recommends MIT on QG-03 and QG-04 grounds. Question: does the company need counsel's view before C-08 closes?
- BP-11 Library names in recommendations come from the conversion's verified picks. Source type: registry verification by R-A and R-B (`reconcile/npm.json`). R5 itself ran no new `npm view` checks; one candidate (an env-expansion library) is deliberately not named because its registry answer looked wrong.
- BP-12 Open rows are counted from the ledgers, not from R4's summary. Source type: tool verification (`reconcile/scripts-rc/rows.mjs`). The ledgers hold 351 open rows: 325 API export rows, 8 page rows and 18 module-level rows; R4 §1 reports the first two only (333).
- Split rule. Source type: own design rule (DL-64). Each decision doc is at most 30 kB as exported text; ledger rows that do not fit go to "R5 D-nn rows" appendix docs. Drive ids change on re-upload, so this index and G0 are updated in the same pass.
