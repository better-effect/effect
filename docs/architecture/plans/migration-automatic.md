> Synced from Google Drive (master) on 2026-12-16; do not edit here — edit on Drive.

# Migration from Effect, fully automatic by default (phase 3)

Status: draft for review, 29 Nov 2026. Scope `@better-effect/*`. This document changes nothing in `phase2/`; every change it needs in the phase 2 specs is listed in §9 ("for later propagation").

**Pass 4, 30 Nov 2026.** This version carries the decisions of D1 §2b (DL-41 to DL-62) and the deviations table (DV-10, DV-11, DV-14, DV-34 to DV-38):

- **General rule (DL-56): application behaviour never changes in a migration.** For every listed deviation the codemod writes Effect's behaviour out explicitly: `concurrency: 1` on `all` (DL-59), Effect's `race` → `any` (DL-59), `retry: false` on every generated airlock (DL-54), `retryFailedBuild: false` on every migrated `wire` (DL-61). Names, wording and extra options may change; what the program does may not. §1.4.
- **Test policy (DL-56):** a test that fails because behaviour really changed fails the migration; tests tied to Effect internals are rewritten by the polish loop and listed for review; a test is never weakened or deleted; a worse benchmark is a warning. §7.2.
- **Re-spellings on our side:** errors are told apart by `name`, not `_tag` (DL-58, SP-16); the list of secondary outcomes is `errors` (DL-46); there is one result type with four kinds, and the two-shape `Result` and `OpFailure` are gone (DL-62, SP-13); `unwrap(await run(…))` at edges that must reject (DL-62, SP-11); ops are named where they are defined (DL-50, SP-15); the process-main callback is `onShutdown` (DL-55).
- **Idempotency is a type (DL-48):** the codemod marks an op `idempotent` only where Effect code retried it and the op can time out, and lists every mark in the report (SP-17, Q-MIG-20).
- **`init` detects more (DL-43, DL-45, DL-62):** the repository layout (where airlocks and the `policies` module go), the platform (the shim import on Fastly and Akamai) and React with or without TanStack Query. §8.5.
- **The polish loop works in batches** of about 10 findings from `better-effect check` (DL-49). §8.5.
- **Recount (§0.2):** `phase3/scripts-pass4/a4/recount-migration.mjs` follows the new ledger labels. On the h6 ledger every one of the 13 139 code rows still has a default; the tiers are high 8 968, medium 3 118, low 1 053. These are counts of rows that have a written default in this design. They are not a measured success rate: no codemod has run on a real project yet.
- Still not decided here: D-01, D-07, the Q-MIG series (Q-MIG-18 is closed by DL-62), the bin name (`be upgrade` is a working name; only `better-effect check` is decided, DL-49).

**Propagation pass, 29 Nov 2026 (evening).** This version carries the evening decisions of D1:

- DL-05: no packages that depend on a library. Every default that imported a package that depends on a library now **generates the matching recipe into the user's `airlocks/` folder** (`phase3/recipes-plan.md` §4).
- DL-27: `run` is the only runner and never throws; `runOrThrow` is removed (SP-11).
- DL-28: scope exit default is abort, like Effect. Q-API-core-04 re-decided 29 Nov evening: abort (DL-28). The old FIX-MIG-03 semantics are obsolete, but `onExit` is still written out (SP-03).
- DL-29: `fromPromise` is removed; a promise-returning call comes in through an inline airlock (SP-12).
- DL-31: the tool is `@better-effect/cli` with the commands `init`, `upgrade` and `eject`. The separate package `@better-effect/codemod` and its bin `be-codemod` no longer exist. Below, "the codemod" means the deterministic engine inside `cli upgrade`.
- DL-32: `wire` is lazy, builds independent dependencies in parallel and has typed build failures (SP-14).
- DL-33: retry defaults match Effect (SP-05).
- DL-34: `deferred` is removed; `Promise.withResolvers()` is used (SP-13).
- DL-30: imports go to `@better-effect/kit/<name>` in default mode.
- DL-35 (QG-03.4) and DL-31: two new sections, §8.4 (the incremental bridge) and §8.5 (`cli upgrade` with the harness polish loop).

Not decided on 29 Nov, and not changed in that pass: the `all` default (DV-10, D-61), `race` and `any` (DV-11, D-04), the airlock transient retry default (DV-14, DL-16), all under Q-P3-23; D-01 and D-07. The migration writes the old behaviour out explicitly at every one of these places (SP-01, SP-02, SP-09), so migrated code does not depend on how they are decided. (30 Nov: the first three are decided by DL-59 and DL-54, see the pass 4 note above. D-01 and D-07 stay open.)

The counts were made again for this pass by `phase3/scripts-prop/lint-migration-g8/recount-migration.mjs` (§0.1).

Sources read for this document:

- `phase3/VOICE-DECISIONS-2026-11-29.md`: the meta-rule (§0), QG-03 part 3 ("migration is fully automatic by default, never stops to ask"), airlocks, QG-10 guarantees, Rstack tooling. These are user decisions.
- `phase2/api/codemod.md` and `codemod.d.ts` (the phase 2 tool: mechanical / guided / manual classes, TODO comments).
- `CONVENTIONS.md` (accepted proposals N-xx, open questions Q-xx).
- `ledger/conv-*.jsonl` (13 683 rows, read again today) through `phase2/scripts/api-codemod/load.mjs` and the classifier of `classify.mjs`, re-run unchanged by `phase3/scripts-mig/rows.mjs`, `groups.mjs`, `oos.mjs`.
- `reconcile/R5-decisions.json` and `R5-decision-list.md`. Every R5 answer used here is the **recommended** answer, not a decided one; each use is flagged with its D-id and Q-id. Already decided by the user: scope `@better-effect/*` (D-17 / Q-RB-04); scope exit: Q-API-core-04 re-decided 29 Nov evening: abort (DL-28); D-13 (Node ≥ 24, DL-36), D-14 (recipes, DL-05) and Q-C09-04 (typed `wire` build failures, DL-32) are closed.
- `phase3/arc42/D1.md` (DL-05, DL-26 to DL-40), `phase3/effect-deviations.md` (DV rows and their "Migration" column), `phase3/recipes-plan.md` §4 (the rows of this document that DL-05 changes), `phase3/PROPAGATION-BRIEF.md`.
- Upstream behaviour checked in the local reference clone (`upstream/effect-src` at `584c9e0`, read only, described in our words; nothing copied): default concurrency of `all`/`forEach`, the winner rule of `race`, child interruption of `forkChild`, the end of `timeout`.
- The R3 sample itself, which is in the workspace: `zephyr-iac-ephemeral/lambda/stripe-webhook-router` at `5e583e2` (27 Nov 2026). Project doc 04 (the R3 write-up) is not reachable from this session; facts about R3 below come from the code, G0, G6, R1 and D1.

Clean room (ST-46): upstream idioms are described, never quoted. Nothing here recommends Effect or a package built on it; every package below was checked for a dependency on `effect` or `@effect/*` (none has one).

## 0. Summary

| | Before (phase 2 tool) | After (this design, default mode) |
|---|---|---|
| Mapped rows (`core`, `package`, `adapter`, `new-in-be`; the ledger label `adapter` now means "generated recipe", DL-05, Q-P3-18) | 2 082 rows today (2 077 when phase 2 counted; R6 fixes since): 860 mechanical, 807 guided (TODO), 415 manual (TODO + picks) | 2 082 with a default: 1 161 high, 634 medium, 287 low confidence; 0 TODO |
| `open` rows (343, code exports) | not in the tool: the import stays, the run is not clean | 343 with a default: each follows the recommended R5 answer of its decision (45 decisions) |
| `out-of-scope` rows (2 637) | not in the tool | 2 637 with a default: native code, a default package, or a generated airlock (23 groups) |
| `tooling` rows (328) | not in the tool | 328 with a default (scripts and dev dependencies rewritten) |
| Import-level rows (`not-needed` 2 874, `platform` 3 381, `standard` 1 494) | automatic | automatic, plus three semantic refinements (§2.6) |
| Rows that need a human by default | 415 manual + 807 guided + 3 308 not handled = **4 530** | **0** |
| Rows automated by default | 8 609 of 13 139 code rows (65.5 %) | 13 139 of 13 139 (100 %): high 9 002, medium 3 092, low 1 045 |

Rows are what the tool knows how to rewrite. A **site** (one use in one file) can still end in a fallback (F1 to F3, §1.5) when the type checker cannot see through the user's own code; fallbacks are valid, compiled, TODO-free code plus a report entry. Docs-page rows (P01 to P06, `web:` ids) are not code and are not counted.

The migration never asks. It ends with an exit code (§8.3); a failing type check or a test that behaves differently is reported through the code and the harness, not through a question.

### 0.1 Recount after the evening decisions (29 Nov, propagation pass)

Script: `node phase3/scripts-prop/lint-migration-g8/recount-migration.mjs --check-doc`. It reads the conversion ledger as it was at the h5 handoff (13 683 lines, 13 139 code rows), applies the phase 2 classifier unchanged, and then the tier rules of this document. Its output is `recount-migration.json` in the same folder.

| Claim | Before this pass | After this pass | Why it moved |
|---|---|---|---|
| Phase 2 tool: automatic / guided / manual / not handled | 8 609 / 807 / 415 / 3 308 | the same (it describes the old tool) | — |
| This design: automatic / guided / manual | 13 139 / 0 / 0 | 13 139 / 0 / 0 | No row lost its default. Every removed export has a replacement rule (SP-11, SP-12, SP-13) |
| Confidence of all rows | high 9 035, medium 3 059, low 1 045 | high 9 035 → 9 002, medium 3 059 → 3 092, low 1 045 → 1 045 | 33 rows of the settle-once holder (`Deferred` and its transactional twin: 30 mapped, 3 import-level) move from high to medium: `Promise.withResolvers()` has an untyped rejection (DV-27), so each site gets a semantic note (SP-13) |
| Mapped rows whose default imports a `@better-effect/adapter-*` package | 613 (process main 27, HTTP 137, RPC 127, AI 322) | 613 → 0 | DL-05: the default is a recipe generated into `airlocks/` |
| Mapped rows whose default is a generated recipe in `airlocks/` | 186 (SQL 110, MCP 76) | 186 → 799 | the 613 rows above join them (598 rows of MG-20 to MG-31 plus 201 mechanical rows of the same families) |
| Rows whose target named `runOrThrow` | 126 (32 mapped: 9 mechanical, 19 guided, 4 manual; 94 others) | re-pointed to `run` + a kind check or `expectOk` (SP-11) | DL-27 |
| Rows whose target named `fromPromise` | 152 (42 mapped: 8 mechanical, 25 guided, 9 manual; 110 others) | re-pointed to an inline airlock (SP-12) | DL-29 |
| Rows whose target wrote `lazy(() => wire(…))` | 21 (8 mapped, 13 others) | `wire(…)` itself (SP-14) | DL-32 |
| Open rows (343, 45 decisions) | 343 follow a recommended answer | 25 rows follow a decision now closed by the user (D-13, D-14); 10 rows follow an answer re-based by a decision (D-08, D-12, D-26, D-40, D-52); 21 rows have their form decided and their behaviour still recommended (D-25, D-54 to D-58); 287 rows in 32 decisions still follow a recommendation only | DL-05, DL-30, DL-32, DL-33, DL-36 |

What the recount does not change: the confidence tiers are still per group, not per site (R-05). The ledger text itself is re-spelled by another area of this pass; the counts above are of the h5 ledger, and the script can be run again on the edited ledger with `--root /home/claude/be-job`. One caution for that run: the ledger area re-labels the disposition `adapter` (689 lines) as `out-of-scope` plus "recipe: <name>" (Q-P3-18), which moves those rows between the buckets of the first table without changing the total of 13 139; the groups MG-20 to MG-31 keep their rows and ids, and the script's group map has to follow the new label before its tier numbers for that ledger mean anything.

### 0.2 Recount on the h6 ledger with the new labels (pass 4, 30 Nov)

Script: `node phase3/scripts-pass4/a4/recount-migration.mjs --check-doc`. Pass 1 left this open: the ledger area had re-labelled the disposition `adapter` (689 lines) as `out-of-scope` with "recipe: airlocks/<file>.ts" in the reason (Q-P3-18), and the old script's group map did not follow. The new script takes exactly those 689 rows out of the out-of-scope bucket and counts them as mapped rows again, so MG-20 to MG-31 keep their rows. It reads a snapshot of the ledger taken at the start of pass 4 (the h6 ledger), because another area is re-spelling the ledger during this pass. The pass 1 script cannot run any more (its pristine copy and backup folder were not archived); its saved h5 result is the "h5" column below.

| Count | h5 ledger (pass 1, §0 and §0.1) | h6 ledger, new labels (pass 4) | Why it moved |
|---|---|---|---|
| Code rows | 13 139 | 13 139 | — |
| Rows with a default in this design | 13 139 (100 %) | 13 139 (100 %) | No row lost its default |
| Mapped rows (`core`, `package`, `new-in-be`, recipe rows) | 2 082 | 2 052 | The 30 settle-once rows are now `platform` rows (`Promise.withResolvers()`, DL-34) |
| Import-level rows (`not-needed`, `platform`, `standard`) | 7 749 | 7 779 | The same 30 rows arrive here |
| Out-of-scope rows | 2 637 | 2 637 (3 326 in the ledger, minus 689 recipe rows) | Label only |
| Open / tooling rows | 343 / 328 | 343 / 328 | — |
| Phase 2 classifier on the mapped rows: mechanical / guided / manual | 860 / 807 / 415 | 786 / 800 / 466 | 30 rows left the mapped set. 44 more rows that the classifier called mechanical are now called guided or manual, because it reads the target text (its length, the word "recipe", a question id) and the targets were re-spelled |
| Guided and manual rows in the 31 groups of §2.1 | 1 222 | 1 266 | The same 44 rows |
| Rows in the recipe families (MG-20 to MG-31 and their mechanical rows) | 799 = 598 + 201 | 799 = 637 + 162 | 39 mechanical rows of these families are now called guided or manual |
| Confidence, all rows | high 9 002, medium 3 092, low 1 045 | high 8 968, medium 3 118, low 1 053 | Of the 44 re-classified rows, 10 stay high (their group is high), 26 become medium and 8 become low. The 33 settle-once rows are medium under both labels |
| Confidence, mapped rows | H 1 161, M 634, L 287 | H 1 127, M 630, L 295 | As above; 30 medium rows left the mapped set |

Groups of §2.1 whose row count differs on the h6 ledger (all other groups are unchanged; the table of §2.1 still shows the h5 counts, because its blocker texts were written against those rows):

| Group | h5 | h6 | Group | h5 | h6 |
|---|---|---|---|---|---|
| MG-01 core · guided | 266 | 259 | MG-25 RPC · manual | 63 | 66 |
| MG-02 core · manual | 14 | 22 | MG-26 SQL · guided | 37 | 34 |
| MG-09 schema · guided | 56 | 60 | MG-27 SQL · manual | 41 | 60 |
| MG-21 process main · manual | 9 | 18 | MG-29 AI · manual | 184 | 189 |
| MG-23 HTTP route · manual | 30 | 37 | MG-30 MCP · guided | 21 | 20 |

How to read these numbers, stated plainly:

1. **"100 %" is a design claim, not a measurement.** It says every ledger row has one written default (§2). It does not say every use site in a real project will be rewritten correctly. No codemod exists yet, and no project has been migrated. The first measurement is the R3 pilot (§7.7, R-05).
2. **The tiers are per group and come from a text heuristic.** The 34 rows that left the high tier did so because the phase 2 classifier reads the wording of the target, and the wording changed. Nothing about those rows became harder. The same effect can move the numbers again when the ledger is re-spelled in pass 4 (`_tag` → `name`, `unwrap`, named ops). Treat a move of about 50 rows (0.4 % of 13 139) as noise of the method.
3. **What the numbers can carry:** the split between rows that need only an import change (7 779, 59.2 %), rows with a better-effect or recipe target (2 052, 15.6 %), and rows that get a third-party package, native code or an R5 recommendation (3 308, 25.2 %).
4. **What pass 4 adds to the work per site, not to the row counts:** DL-56 writes four explicit options (SP-01, SP-02, SP-09, SP-14), DL-50 a name per op (SP-15), DL-58 the `name` field (SP-16), DL-48 the `idempotent` marks (SP-17). On the h6 ledger these touch few rows (collections 7, race 4, retry 2, the layer and managed-runtime modules 59, tagged-error declarations and handlers 4, the traced-function helper 4, the rejecting runners 4), but those rows are among the most used exports, so they touch many sites. Site counts need a real project.
5. The live ledger is being re-spelled while this is written. `node phase3/scripts-pass4/a4/recount-migration.mjs --live` reads it as it is; its result at the end of this pass is in that folder's `report.md`.

## 1. Principles

### 1.1 Never stop to ask (QG-03 part 3)

Every row has exactly one default target, chosen in this order (the "default ladder"):

| Kind | Default | Example |
|---|---|---|
| (a) inference | The codemod reads what it needs from the type checker or the call graph | the failure union of an op is read off the old effect's own type |
| (b) better-effect primitive | A `@better-effect/*` export (marked NEW when it is not in `phase2/api`) | `settle`, `scope`, `memo`, `keyed` |
| (d) platform / native code | Plain TypeScript or a platform API, inline or in a generated helper in `src/migrated/` | `for … of` with `await`, `AbortSignal.any`, `structuredClone` |
| (e) default package | A third-party package added to `package.json`, verified today (§3) | `kysely`, `ai`, `hono` |
| (c) airlock recipe | A generated module in `airlocks/`, user-owned from then on (DL-05). **Outbound** (op → library): named NamedError errors, `classify`, `transient` and an explicit exported error union. **Inbound** (platform → op): runs the op with signal and deps and turns the result into the platform's response. A one-off promise call gets an **inline** airlock (DL-29) | `airlocks/pg.ts`, `airlocks/ai.ts` (outbound); `airlocks/hono.ts`, `airlocks/lambda.ts`, `airlocks/main.ts` (inbound) |

The order is preference, not a fallback chain: a group's default is the first kind that keeps behaviour.

### 1.2 Site outcome classes (replace mechanical / guided / manual for sites)

| Outcome | Meaning | TODO comment |
|---|---|---|
| `exact` | Local rewrite, no decision (was "mechanical") | none |
| `inferred` | A decision read from types or the call graph (most of the old "guided") | none |
| `defaulted` | A decision taken from this document's defaults or the BYO config (most of the old "manual") | none |
| `fallback` | §1.5: a valid, conservative rewrite; listed in the report | none |

The TODO comments of the phase 2 tool and its `guided: "todo" | "best-effort"` option go away (§9, P-01).

### 1.3 Confidence

- **High (H)**: same behaviour by construction; the compiler checks the result; a codemod fixture test pins the transform.
- **Medium (M)**: same behaviour for the covered usage; the report carries a semantic note; the project's tests confirm.
- **Low (L)**: the default target differs from the old one at the edges (shape of types, wire format, library behaviour); the harness (§7) decides.

### 1.4 Preserve behaviour first (semantic preservation rules)

**Effect-legacy marking (decided 1 Dec, DL-121).** Every compat piece this section writes (`concurrency: 1`, `retry: false`, `retryFailedBuild: false`, `algorithm: "fixed-window"`, the wire `_tag` mappings, the `_tag` ↔ `kind` codecs) carries the JSDoc `@deprecated kept for Effect behaviour; remove when no longer needed`, is listed in the migration report, and is flagged by a warning in the `migrate-from-effect` preset (for example `no-legacy-wire-tag`). Removing it is the team's choice.

The migration's contract is "the same program on a new library" (QS-03: behaviour unchanged, existing tests pass). Where a better-effect default differs from the old library's default, the codemod writes the old behaviour **explicitly** instead of silently adopting ours. Making the code idiomatic afterwards is a separate opt-in step (Q-MIG-09).

**General rule for every runtime default, decided 30 Nov (DL-56; restated for D-61 as DL-66):** new code follows JavaScript and platform behaviour; the migration writes options that keep Effect's behaviour. For every row of the deviations table (`phase3/effect-deviations.md`) whose kind is "behaviour", the codemod writes Effect's behaviour. Names, wording and extra options may change. Application behaviour never changes in a migration. The four places where our default for new code differs, and what the codemod writes there:

| Deviation | Our default for new code | What the codemod writes | Rule |
|---|---|---|---|
| DV-10 | `all` runs in parallel (DL-59) | `concurrency: 1` wherever the old call had no option | SP-01 |
| DV-11 | `race` is the first to settle; `any` is the first success (DL-59) | the old race → `any` | SP-02 |
| DV-14 | an airlock retries its `transient` errors: 3 extra tries, 100 ms base, ×2 with jitter, cap 2 s (DL-54) | `retry: false` on every generated airlock, inline or module | SP-09, SP-12 |
| DV-34 | a failed lazy `wire` build is not kept; the next first use builds again (DL-61) | `retryFailedBuild: false` on every migrated `wire` | SP-14 |
| DV-06, DV-07 | no automatic abort checks or yielding inside loops: JavaScript behaviour (DL-66, D-61 closed) | an explicit `signal.throwIfAborted()` (loops that await) or `await yieldNow()` (long CPU loops) where the old runtime yielded or checked for interruption on its own; each insertion is listed in the report | SP-18 |
| DV-39 | no synchronous runner (`runSync` is Won't, DL-77) | a plain function for a pure synchronous effect; an awaited `run` for anything else; the report lists those call sites | SP-19 |
| DV-40 | our rate limiter counts with a token bucket (DL-81) | `algorithm: "fixed-window"` wherever the old limiter call left the algorithm unset; every other old option copied | SP-21 |

A deviation of kind "syntax" changes spelling only, and the codemod does the re-spelling: `_tag` → `name` (DV-35, SP-16), the rejecting runner → `unwrap(await run(…))` at edges (DV-36, SP-11), names at definition (DV-37, SP-15). DV-38 (idempotency as a type) is a compile-time rule; SP-17 says how migrated code satisfies it without changing what runs.

| Id | Old behaviour (checked in the reference clone, our words) | Default rewrite | Check |
|---|---|---|---|
| SP-01 | Running a collection of effects, and mapping over a list with an effect, is **sequential** unless a concurrency option is given | `all(…, { concurrency: 1 })` or a `for … of` loop with `await use(…)`; an explicit old option is copied (`'unbounded'` stays `'unbounded'`). Our `all` is parallel by default, like `Promise.all` (decided 30 Nov, DL-59; D-61 closed for this point), so the option is what keeps the old order: the codemod always writes it (DL-56) | codemod fixture test |
| SP-02 | The two-way and n-way race returns the **first success**; it fails only when every contender failed; losers are interrupted and awaited | `any([...])` (decided 30 Nov, DL-59: `any` = first success, `race` = first to settle, both exported; D-04 closed for this point). The "first to settle" variant maps to `race`. The ledger maps the old race to `race`: FIX-MIG-01 | fixture test + lint `race-semantics` (warning, `migrate-from-effect` preset) |
| SP-03 | A child forked from a fiber is interrupted when the parent ends | `scope(fn, { onExit: 'abort' })` around the parent body; the scope still waits for the aborted children. Abort is our default too since DL-28 (Q-API-core-04 re-decided 29 Nov evening: abort), so there is nothing left to preserve and the old FIX-MIG-03 semantics are obsolete. The codemod still writes `onExit: 'abort'` out, because lint `explicit-scope-exit` (error) asks every `scope` call to state it (DV-05) | fixture test + lint `explicit-scope-exit` |
| SP-04 | A timeout interrupts the source and waits for its cleanup before failing or calling the fallback | Default `semantics.timeout: 'wait-for-cleanup'`: a generated helper `timeoutAfterCleanup(op, ms, { orElse? })` in `src/migrated/timeout.ts`, built only from `scope`, `group.spawn`, `sleep`, `task.abort()` and `await task.done`. Our `timeout` returns at the deadline (D-03 a, Q-API-core-06); `'deadline'` selects it | fixture test |
| SP-05 | Retry repeats on every typed failure; the count is the number of extra tries; there is no wait between tries unless a schedule gives one | `retry(op, { times, delay \| policy, retryOnError })`. Since DL-33 our defaults match: `times` counts extra tries and there is no wait unless a `delay` or `policy` is given. So the old spacing is copied when there was one, and **no delay is invented** when there was none. `times` is always written (our default of 3 is a proposal, Q-API-schedule-01; an old retry with no bound: Q-MIG-19). `retryOnError: () => true` is written when the old code had no filter, because lint `no-unfiltered-retry` asks for a stated filter. A migrated retry with no wait around a network call gets the lint warning `no-instant-network-retry` and a report note; the codemod does not add a delay (behaviour first). `Retry-After` is honoured where the failure carries it (DV-16: an improvement, reported) | fixture test |
| SP-06 | Durations are values with units | Milliseconds as numbers (D-21 a / Q-C08-06); the codemod folds constants (`5 seconds` → `5_000`) | compiler + lint `no-suspicious-duration` |
| SP-07 | An optional value can hold `undefined` as a present value | `T \| undefined` when the type checker proves `T` excludes `undefined`; otherwise a data union `{ kind: 'some'; value: T } \| { kind: 'none' }` (CONVENTIONS: data unions use `kind`) | compiler |
| SP-08 | A thrown value or an unexpected error is a defect, not a typed failure | `throw` stays a defect (S-core-05). Since DL-27 nothing rethrows it: `run` reports `{ kind: 'defect' }` with the original error object (DV-03). `instanceof` on a failure becomes a `name` check, `e.name === 'NotFound'` (DL-58; S-schema-16). The secondary outcomes of a run (a failed cleanup, the failures of siblings) are in `result.errors` (DL-46) | lint `no-instanceof-failure` |
| SP-09 | A library that wraps a database never retries a statement by itself | Migrated airlocks are generated with `retry: false` (`semantics.airlockTransient: 'preserve'`), because a retried statement can repeat a side effect (QG-10 §7) and the old code did not retry. Decided 30 Nov (DL-54, DV-14): transient retry is on for new code and the migration writes `retry: false`. The `transient` list itself is generated as the recipe has it (the ready classifiers mark their transient classes), so turning retries on later is one deleted line per airlock. `'enable'` leaves the line out for migrated code too; that changes behaviour and is listed in the report. Before pass 4 this row wrote `transient: []` | fixture test (every generated airlock contains `retry: false`) + lint `no-unsafe-transient` |
| SP-10 | Fibers inherit an interruption region; uninterruptible regions delay interruption | `shield(op)` (N-C08-02, D-38 a) for an uninterruptible region; `uninterruptible: true` on a fork becomes `shield` around the child | fixture test |
| SP-11 | There are several runners: one gives a promise that rejects when the effect fails, dies or is interrupted; one gives back an exit value; one runs synchronously | `run(op, deps, { signal })` is the only runner and never rejects (DL-27; `runOrThrow` is removed). In a test: `expectOk(await run(x, deps))`, from `@better-effect/test`. At an edge or in application code: `const r = await run(x, deps); if (r.kind !== 'ok') { … }`. Where the caller relied on the rejection (an enclosing `try`/`catch`, a `.catch(…)`, a framework that turns a rejection into an error response, a query library's fetch function), the codemod writes `unwrap(await run(x, deps, { signal }))` (DL-62, DV-36): `unwrap` returns the value or throws the failure as an error. It is written only at such edges, never inside an op (lint `unwrap-at-edges`). Before pass 4 the codemod wrote the throw out by hand inside the `if`; whether what `unwrap` throws for a defect and for an abort is the same object the old runner rejected with is Q-MIG-22. The exit-returning runner becomes `run` plus a `switch` on `kind` (DV-02). Synchronous runners: §2.6 | fixture test + lint `no-ignored-outcome`, `no-floating-op`, `unwrap-at-edges` |
| SP-12 | One helper brings a promise in with an error mapper per call and never retries; another treats a rejection as a defect | An **inline airlock** (DL-29; `fromPromise` is removed): `airlock({ classify: (cause) => new X({ cause }) })((signal) => call(signal))`, with no `transient` list and with `retry: false` written out (DL-54, DL-56), so nothing is retried, in the inline form and in a generated module alike. The old mapper becomes `classify`. No mapper on the "try" helper: `classify` returns `UnknownFailure` (F2). The "rejection is a defect" helper: an inline airlock whose `classify` rethrows, so the rejection stays a defect (the exact spelling is Q-MIG-12) | fixture test + lint `no-raw-throwing-call` |
| SP-13 | A settle-once holder can be completed with a value, failed with a typed error, or interrupted; waiting on it can be interrupted | `Promise.withResolvers()` (DL-34; our `deferred` is removed). With no error type: `Promise.withResolvers<A>()`. With a typed failure: `Promise.withResolvers<Result<A, E>>()`, where `Result` is the one result type of DL-62, told apart by `kind`. It is completed with `ok(a)` or `err(e)` and read with `const r = await d.promise; if (r.kind === 'failure') return fail(r.error)`, so the failure stays typed (a platform rejection is untyped, DV-27). Before pass 4 this row read the two-shape result with `!r.ok`; that shape and `OpFailure` are removed. A defect is `d.reject(error)`. "Is it done" becomes a local boolean set next to `resolve`. A wait that must stop on abort is raced with the run signal by a generated helper in `src/migrated/` (Q-MIG-13). Conf M | fixture test + lint `no-platform-duplicate` |
| SP-14 | Layers are built once and shared, independent ones in parallel, with typed build failures, released in reverse order, and built when the program first runs | `wire({ … })` behaves the same since DL-32 (lazy, parallel, typed build failures, reverse-order close: DV-18 matched), so nothing has to be preserved. `lazy(() => wire(…))` is no longer written for warm containers: the wired value itself is built on first use and kept. A layer whose build could fail with a typed error keeps that error type on its factory (also for `lazy` and `keyed` factories, DL-61). **One thing is preserved (DV-34, DL-61):** the old runtime kept a failed build, so later runs got the same build failure; ours builds again on the next first use. The codemod writes `wire(map, { retryFailedBuild: false })` (DL-56). Eager start is decided (DL-61): `wire(map, { eager: true })` exists for servers. The codemod does not write it, because the old code built on first run; the report lists each long-running entry where `eager: true` is the idiom to move to later (Q-MIG-09) | fixture test (wire spec behaviour statements; every migrated `wire` contains `retryFailedBuild: false`) |
| SP-15 | An effect has no name of its own; a traced-function helper gives one when it is used, and so does a span wrapper | Every op is named where it is defined: `op<Spec>('loadUser')(async ({ use, fail, deps, signal }) => …)` (DL-50, DV-37). The name comes, in this order, from the string given to the old traced-function helper, from the name of an old span wrapper placed directly on the whole body, from the variable, property or method the old effect was assigned to, and last from `<file>:<line>` (a fallback site, listed in the report). The old helper call itself disappears. `traced('name', x)` is written only where the old code opened an extra span inside a body. Behaviour note: an op that had no span before now has one; with tracing off that costs nothing (QG-02), with tracing on the trace has more spans. That is listed once in the report, not per site (Q-MIG-23) | fixture test + lint `name-your-ops` (error) |
| SP-16 | NamedError errors carry a `_tag` string; handlers pick errors by that string | Error classes become `class NotFound extends NamedError('NotFound')<{ id: string }> {}`, which sets `name: 'NotFound'` (DL-58, DV-35). Handlers by tag become `recover(op, { NotFound: … })`, keyed by `name`; `e._tag === 'X'` on an error becomes `e.name === 'X'`; a `switch (e._tag)` over errors becomes `switch (e.name)`. **What must not change:** bytes that leave the process. Where the old code serialised an error (a response body, a log line, an RPC error, a queue message), the old output had a `_tag` key. The generated encoder for failures that cross a process boundary keeps writing `_tag` on the wire and maps it to `name` on the way in (D-24). Every other place where a whole error object is serialised is listed in the report as a semantic note, and the harness tests decide (Q-MIG-21). `_tag` on plain data that is not an error is not touched by this rule (CK-05 handles the old option and either shapes) | fixture test + lint `no-underscore-tag`; harness |
| SP-17 | A retry or a timeout does not know whether its effect is safe to repeat | Our `retry` does not compile around an op that can fail with `TimeoutError` unless the op is marked `idempotent(op)` (DL-48, DV-38). To keep behaviour, the codemod adds the mark exactly where the old code retried an effect that could time out: `retry(idempotent(timeout(x, ms)), { … })`. It adds no mark anywhere else and removes no retry. The mark is a promise by the author that nobody made: the codemod only records that the old code already repeated the call. So every mark is listed in the report section "Marked idempotent, not proven" with file, line, op name and the old retry, for a person to confirm or to replace with a real idempotency key (Q-MIG-20). Conf M | fixture test + report schema test (every `idempotent(` the codemod wrote has a report entry) |
| SP-18 | The runtime checks for interruption between steps and yields on its own inside long loops (fiber yielding) | The codemod finds loops in migrated ops whose body has no `await` of a sub-op on every path, or that the old code ran as a tight effect loop, and inserts `signal.throwIfAborted()` at the top of the body (loops that already await) or `await yieldNow()` every iteration (CPU loops; a batched form when the loop is proven pure). Each insertion is a report entry `loopCheckInserted` with file and line (DL-66, DV-07) | fixture test + lint `check-signal-in-loops` (warning) finds none left in migrated files |
| SP-19 | One runner runs an effect synchronously and returns its value or throws | No synchronous runner exists (`runSync` is Won't, DL-77, DV-39). When T-01 proves the whole effect is synchronous and pure, the codemod emits a plain function and a plain call; otherwise the call site becomes `await run(…)` inside an `async` caller, the caller chain is made `async`, and the report lists each such call site (`syncRunnerMadeAsync`) | fixture test + report |
| SP-20 | A keyed circuit breaker (experimental since 4.0.7): a trip policy (consecutive failures, or a failure rate over a window), an open duration (fixed or from a schedule, the n-th opening using the n-th delay), half-open admits one probe and rejects the others, rejection by default fails with a typed open or half-open error (an "allow" mode runs the call unrecorded), any failure including a defect counts, interruption is ignored, store errors by default let the call run unrecorded | Our breaker in `@better-effect/schedule` (DL-73) with every option written out from the old call: trip policy, open duration (schedule → plain policy function, T-06), rejection mode, store-error mode, what counts as a failure; one breaker per old key (a `keyed` handle of breakers when the old code used many keys). The report lists each breaker. Where an old option has no counterpart yet, the site is a fallback F-class entry until Q-CB-02 settles our defaults | fixture test |
| SP-21 | A keyed rate limiter (unstable since 4.0.0): counts in a fixed window by default; when over the limit it fails at once by default with a wrapper error whose reason holds the key, the retry-after duration, the limit and the remaining count; a "delay" mode returns the wait instead, and the sleep helper and the limiter wrapper wait; a store (memory or Redis) is required and a store error fails the call; an adaptive mode learns limits from HTTP 429 replies (checked 30 Nov in `RateLimiter.ts`, our words) | Our limiter in `@better-effect/schedule` (DL-81) with every option written out: `algorithm: "fixed-window"` when the old call left it unset (DV-40); the old limit, window, key and token count; fail or wait mode as before (wait sites keep waiting and stop on the run signal). Memory store → our default store; Redis store → the Redis recipe package, node-redis on Node (DL-82, DL-86). Reads of the old error's reason are rewritten to the flat `RateLimitExceeded { key, retryAfterMs, limit, remaining }` (DL-86, DV-41). Adaptive-mode sites map to the adaptive-limit recipe with the same behaviour (DL-86). The report lists each limiter (T-23) | fixture test |
| SP-22 | Integration packages are imported from the `@effect/` scope | Recipe packages carry the Effect package's name with only the scope changed (DL-83): `@effect/<x>` → `@better-effect/<x>`, so the import rewrite is a scope swap (T-24). Exceptions (a name with a banned word, DL-51 and DL-72, or a clash with one of our own concept packages, Q-RP-03) are listed in §2.8 | fixture test (import map) |
| SP-23 | Work forked to run detached from its parent (`forkDetach`) | `waitUntil(op)` on the op context (DL-102); the wiring's long-lived scope owns it, with a shutdown deadline | fixture test |
| SP-24 | Streams carry a typed error; the first failure ends the stream (checked 30 Nov, Effect 4.1.7) | The consuming op declares the error and calls `fail` / `recover`; a stream that ended with a value-level outcome becomes result elements (D-06, DL-103) | fixture test |
| SP-25 | Schema transforms decode and encode in one schema | `z.codec(…)` in `zod/mini` with the same decode and encode functions; where the codemod cannot translate a transform it writes a stub that fails and a report entry (D-07, DL-104) | fixture test |
| SP-26 | The Random service (seedable) | `random()` on the op context; seeds move to `@better-effect/test` (D-09, DL-105; no deviation). Fact (H11 §3): Effect's Random also offers integers, ranges, shuffle and choice; those sites get a one-line helper over `random()` | fixture test |
| SP-27 | Unbounded publish/subscribe hubs and queues | `topic` / `channel` with an explicit large capacity, marked `@deprecated` (D-15, DL-109, DV-44, DL-121) | fixture test |
| SP-28 | Durations as strings or a Duration type (`"5 seconds"`) | Millisecond numbers (`5_000`) (D-21, DL-111) | fixture test |
| SP-29 | Tagged error classes, tagged unions and tag matchers (`Match.tag`, `Match.tags`, `Match.tagsExhaustive`, `Match.exhaustive`, TaggedEnum `$match` / `$is`) | `NamedError` classes (DL-123); data unions with `kind`; `switch` + `satisfies never` (D-29, DL-118). Mixed migrations keep `_tag` on the wire through a `@deprecated` `z.codec` mapping `_tag` ↔ `kind` at the edge, listed in the report (DL-96, DL-121) | fixture test |
| SP-30 | UI state through the Atom modules | TanStack Query's result and `invalidateQueries` (D-27, DL-116); each Atom site is listed in the report | fixture test |
| SP-31 | Acquire/release hands back the value | `lease.adopt(resource(acquire, release))` returns the value itself; a straight swap (D-16, DL-110) | fixture test |
| SP-32 | Errors inferred from the code | Errors declared from what the old types inferred (D-30, DL-119) | type check |
| SP-33 | Cache key listing (`keys`, `values`, `entries`) and per-key predicate invalidation (`invalidateWhen(key, predicate)`) | ⚑ Mismatch flagged by the text pass (H11 §3): our memo has no key listing and `invalidateIf` runs over all entries (DL-112, DV-46). Sites are listed in the report as fallbacks until the user decides a mapping | report |

SP-34 to SP-41 (the late decisions of 1 Dec, DL-126 to DL-140) are in the supplement "Migration from Effect - fully automatic, supplement (1 Dec late)" (Drive id in G0 Index).

### 1.5 Fallbacks (what truly cannot be automated)

A fallback is used **per site**, only when inference fails at that site. Each is TODO-free, compiles, and gets a report entry with `outcome: "fallback"`.

- **F1, airlock around the original library.** Every upstream package that wraps a third-party library (SQL drivers, AI providers, MCP, Redis, React Native SQLite, browser IndexedDB, Durable Objects storage…) is migrated, when its own default cannot be applied, to a generated airlock around **the same underlying library the old package called** (already in the user's lockfile as the old package's peer or dependency). Original semantics are kept because the same library does the work; only the typed-error layer is regenerated.
- **F2, typed widening.** When a failure type is `any` or `unknown` (an untyped site, a value cast through `any`, a lifter without a mapper), the op declares `UnknownFailure` from the generated `airlocks/unknown.ts` (`class UnknownFailure extends NamedError('UnknownFailure')<{ cause: unknown }>`), with an explicit exported union. Option `semantics.untypedErrors: 'defect'` turns these into defects instead (Q-MIG-05).
- **F3, clean-room shim.** For an old primitive with no package and no better-effect counterpart (software transactional memory blocks that await, consistent-hash ring, event log, entity sharding on one node), the codemod writes a small helper in `src/migrated/` from our own shim catalogue (written by us from the behaviour spec, never from upstream code), with a fixture test per shim in the repository of `@better-effect/cli`.

After the rewrite, a **repair loop** (§8.1, T-13) type-checks the project and widens declared failures from the compiler's own diagnostics (the quickest way to fill `errors`, Q-API-codemod-02). What can still fail after that is a type error the loop cannot fix or a test that behaves differently: both end the run with an exit code (3 or 4) and a report; neither asks a question. This is stated as residual risk R-01 (§10).

## 2. Group catalogue

Columns: **Blocker today** is what stops phase 2 from finishing the row; **Default** is what removes it, with its kind (§1.1); **BYO** is the override point in `be-migrate.config.ts` (§4); **Conf** is §1.3. Row counts are today's ledger counts (`phase3/scripts-mig/rows2.json`). Transforms T-xx are listed in §2.7.

### 2.1 Guided and manual groups of the mapped rows (31 groups, 1 222 rows)

| Id | Group | Rows | Blocker today | Default that removes it | Kind | BYO | Conf | Residual risk |
|---|---|---|---|---|---|---|---|---|
| MG-01 | core · guided | 266 | `errors`/`deps` left as TODO when yielded types do not resolve (148 op bodies); handlers that themselves yield; 17 rows with alternative spellings; promise lifters need an error mapper (101 class and lifter rows) | T-01 reads the failure and requirement parameters off the old effect's own declared or inferred type (not off the yields); T-02 converts yielding handlers recursively; the alternative is chosen by input shape (list → list, record → record; clock reads → `now()`/`sleep()`); lifters become inline airlocks whose `classify` is the old mapper (SP-12, DL-29); no mapper → defect for the "promise" lifter, `UnknownFailure` (F2) for the "try" lifter; runners → `run` + a kind check or `expectOk` (SP-11, DL-27); SP-01, SP-02, SP-05 applied | a, b, c | `semantics.*` | H | Untyped sites widen to `UnknownFailure` |
| MG-02 | core · manual | 14 | 6 page-level recipe rows; 7 rows wait on Q-C08-02 (match family, failure probes); a hand-built filter result; platform file errors (Q-C09-03) | Page rows are covered by the transforms of the APIs they use; match family → `await use(settle(sub))` + `if`/`else` (**D-02 a**, Q-C08-02; `settle` exists in `core.d.ts`); filter result → `ok()`/`err()`; platform file errors → generated `airlocks/fs.ts` with `FsError` classified by `code` (DL-05, which decided D-14; Q-C09-03 recipe) | a, b, c | `areas.fs` | H | None known |
| MG-03 | sync · guided | 54 | Observable values (22 rows: plain and transactional) have no primitive; atomic effectful update (8); transactional queue, semaphore, lock (9); callback forms | Observable value → generated composition `topic({ replay: 1 })` + a variable (**D-47 a**, Q-C12-01; **D-15 a**); effectful atomic update → variable + `semaphore(1)` permit held with `using` (**D-48 a**); a transaction body with no `await` → plain synchronous code (one JS turn is atomic); with `await` → one `semaphore(1)` per touched structure (F3 shim when the lock is re-entered); partitioned semaphore → `semaphore({ partition })` (N-C10-01) | b, d | none | M | Re-entrant lock shim relies on call-graph knowledge of re-entry |
| MG-04 | sync · manual | 5 | Latch rows reference an open question | `gate` (N-C09-03) | b | none | H | None |
| MG-05 | stream · guided | 89 | Push-based constructors (emitters, callbacks); streams with a failure type; sinks with custom folds; encodings (NDJSON, CSV, SSE, binary) | Push sources → NEW `pushSource(setup, { capacity, overflow })` (§9 P-04; fallback composition: `channel` + `trySend`); a stream with failures → `AsyncIterable<Result<A, E>>` with consumers that stop at the first `err` and call `fail` (**D-06 c**, Q-C08-10); sinks → `collect`/`forEach`/`drain` or a `for await` fold; NDJSON → `splitLines` + `JSON.parse`; CSV → `csv-parse`/`csv-stringify`; SSE → generated formatter (d); binary schema → `@msgpack/msgpack` | b, d, e | `areas.csv`, `areas.msgpack` | M | A mid-stream failure is a convention, not a type guarantee (D-06) |
| MG-06 | stream · manual | 5 | Repeat-a-stream with a schedule (open); RPC serialization; recipe rows | Repeat → generated async generator calling the compiled policy (T-06); RPC serialization → oRPC's built-in serializer (**D-56 a**, Q-C27-01); recipe rows by their APIs | a, d, e | `areas.rpc` | M | Custom serializers need a matching oRPC `customJsonSerializers` entry (generated from the old class's encode/decode pair) |
| MG-07 | wire · guided | 40 | Layer graph shape, finalisers, memoisation, keyed resource maps, the managed runtime | T-03 builds the dependency graph per entry point from the layer types and emits `wire({ … })` in topological order with `satisfies Factories<Deps>` (Q-API-wire-01); finalisers → the factory returns an `AsyncDisposable` or uses `resource`; shared layers → built once per composition root (as before); "fresh" layers → a factory function; keyed maps → `keyed` (N-C09-04, N-C10-03/-04); refreshable references → `lazy()` handle (N-C09-05); managed runtime → `wire({ … })` itself, which is lazy, builds independent dependencies in parallel and has typed build failures since DL-32 (SP-14; D-40 and D-08 are re-based by DL-32, and the `lazy(() => wire(…))` wrapper is no longer written) | a, b | none | M | A program that provides two different graphs to the same op gets one `wire` per entry point (more code, same behaviour) |
| MG-08 | wire · manual | 4 | SQL layer composition (Q-C29-01), TCP socket layer | SQL → `deps.db` built in `wire` with the SQL default (MG-26); socket → `resource` around `node:net` connect in the op that uses it | a, d, e | `areas.sql` | M | — |
| MG-09 | schema · guided | 56 | CLI argument/flag/param schemas (27); transformations with an encode side; brands and filters; parser variants returning options or either values; HTTP API schema annotations; JWK | CLI → `citty` argument definitions + `decode` of the parsed record (Q-C14-01 recipe, DL-05); transformation → `v.pipe(v.X(), v.transform(decodeFn))` plus a sibling `encode` function moved from the old transform: the `{ schema, encode }` pair (**D-07 a**, Q-C08-11); brand → `.brand<'Name'>()`; filter → `z.refine(pred, message)`; parser variants → `run(decode(S)(x), {})` + `r.kind === 'ok'` (DL-27); class schemas → `z.object` + `z.output`, methods moved to a plain class built by `z.transform` (no parameter properties, erasable syntax) | a, d, e | `areas.cli`, `areas.validator` | M | An encode function and its schema can drift (round-trip test generated per pair) |
| MG-10 | schema · manual | 1 | HTTP API schema type with no counterpart | oRPC contract types (`@orpc/contract`) via T-08 | a, e | `areas.rpc` | M | — |
| MG-11 | cache · guided | 34 | Request resolvers (11), SQL resolvers (5), GraphQL resolvers, cache options, workload-identity option types | T-01 + a loader synthesised from the resolver body: results collected key-ordered, per-key failures as `Result` items, whole-batch failure typed (**Q-API-cache-01**, recommended; **D-49 a**); cache → `memo(op, { key, ttl, shareInFlight, capacity })` with capacity and TTL copied | a, b | none | M | Batch window timing differs (windowMs vs the old scheduler tick); reported |
| MG-12 | cache · manual | 7 | GraphQL batching recipes; workload identity (Q-C03-01) | GraphQL → `batch` + `@urql/core` loader (aliased document generated from the old resolver); workload identity → the provider SDK's native credentials where they exist, else a generated `lazy()` + `fetch` token exchange (**D-28 a**; its options b and c are excluded by DL-05; Q-C03-01, Q-C04-03) | a, d, e | `areas.graphql-client` | M | — |
| MG-13 | schedule · guided | 21 | Schedule compositions the table does not know; cron; execution plans; problem-details schema | T-06 compiles any composition of recurrence, spacing, exponential, fibonacci, union, intersection, sequencing, input and output predicates and jitter into one plain policy function in `src/policies.ts` (voice QG-11 `suggest-extract`); cron → `croner` (**D-22 a**, Q-C08-08); execution plan → `fallback` (N-C09-01); problem details → valibot schema | a, e | `areas.cron` | H | Jitter draws from `random()` (D-09 a) instead of the old random service: same distribution, different sequence |
| MG-14 | schedule · manual | 3 | Retry recipes; an app-owned GraphQL failure | By their APIs; the app-owned failure → generated `NamedError` class from the old error class's fields | a | none | H | — |
| MG-15 | config · guided | 6 | Custom config providers, nested layouts, secret alternatives | Provider → source function `(signal) => Promise<Record<string, unknown>>`; nested env → `envSource({ separator })` (**D-51 a**); secrets → `redacted`/`reveal`/`secret(schema)` (**D-50 a**) | b | `areas.config` | H | — |
| MG-16 | otel · guided | 2 | Logging and tracing examples with an ambient logger | Logger → declared dep `deps.log` (**D-41 a**, Q-C09-06), wired at the composition root to a generated console-compatible logger with `child(attributes)` in `src/migrated/log.ts`; spans → `traced` | a, b, d | `areas.logger` | M | Log line format changes (JSON lines instead of the old pretty format); reported |
| MG-17 | otel · manual | 2 | Error reporter; AI telemetry | Error reporter → `globalThis.reportError` where present, else the generated logger; AI telemetry → the `ai` SDK's own telemetry setting with `traced` as parent (**D-58 a**, Q-C07-05; since DL-05 this default lives in the generated AI recipe) | d, e | `areas.ai` | M | — |
| MG-18 | test · guided | 8 | Test helpers per area (MCP, chat, RPC, HTTP API), file system, test-runner integration | `fakeDeps` + in-memory clients: MCP in-memory transport of the SDK, oRPC server-side client, `app.request()` for HTTP; file system → a temp dir with `await using` | b, e | `areas.test-runner` | M | — |
| MG-19 | test · manual | 7 | Test clock surface (Q-P03-05), layer tests, cluster test runner | `fakeClock()` passed per run, `advance`/`set` (**D-53 a**); layer tests → `fakeDeps`; cluster → in-memory port (F3 shim) | b, d | `areas.test-runner` | M | — |
| MG-20 | recipe: process main (was adapter-node) · guided | 7 | Launch of a long-running layer; exit codes; DNS settings | Generated `airlocks/main.ts` from recipe R-15 (DL-05: an inbound airlock, no package). It exports `runMain(op, deps, { exitCode, onShutdown })` (the callback is `onShutdown` since DL-55; `onExit` means only the exit mode of `scope`) with the **D-25 a** behaviour defaults (one recipe for Node, Bun and Deno is decided, DL-44; the details are recipe content, Q-API-adapter-node-01), and the old exit code for interruption is copied (`130` when the old code set it); DNS → `node:dns` `Resolver` | c, d | none | H | — |
| MG-21 | recipe: process main (was adapter-node) · manual | 9 | Bun, Deno, Node entry points and HTTP servers | `runMain` from the generated `airlocks/main.ts` (R-15, DL-05) on all three runtimes (**D-25 a** behaviour; one recipe for the three runtimes, decided 30 Nov, DL-44); servers → Hono app + the runtime's own `serve` (`@hono/node-server` on Node) | c, e | `areas.http.server` | H | — |
| MG-22 | recipe: HTTP route (was adapter-http) · guided | 52 | Request accessors, server, middleware, test client, upgrades | Hono through `opRoute(make, { deps, failures })` from the generated `airlocks/hono.ts` (recipe R-12, DL-05; shape of **D-54 a**; the earlier ownership citation Q-API-adapter-http-08 is moot, because no package of ours owns Hono); CORS, compression, logging → `hono/*` middleware; upgrades → the runtime's WebSocket helper; test client → `app.request()` | c, e | `areas.http.server` | M | Header casing and default error bodies come from Hono |
| MG-23 | recipe: HTTP route (was adapter-http) · manual | 30 | Router types, error rendering (app-owned), find-my-way router, fixtures | T-09 synthesises `toResponse(failure)` as an exhaustive `switch (e.name)` from the failure union, with status codes read from the old status annotations, else 500; router → Hono routes; fixtures → T-08 contract | a, b, e | `areas.http.server` | M | A failure with no status annotation becomes 500 (reported per tag) |
| MG-24 | recipe: RPC (was adapter-orpc) · guided | 40 | RPC server and client, HTTP API builder, security, middleware, workflow proxy | Server → `implement(contract)` + `opHandler(make, { deps, failures })` from the generated `airlocks/orpc-server.ts` (recipe R-14, DL-05; **D-54 a**, **D-56 a**); client → `clientOps(createORPCClient(link))` from the generated `airlocks/orpc-client.ts` (recipe R-06; beta, **D-56 a**, Q-C21-02); security schemes → generated oRPC middleware reading the header; workflow proxy → OS-06 default | a, c, e | `areas.rpc` | M | — |
| MG-25 | recipe: RPC (was adapter-orpc) · manual | 63 | API, group, endpoint and procedure classes (53 type rows); open names (Q-C21-01) | T-08 synthesises an `@orpc/contract` router (`oc.route({ method, path }).input(…).output(…).errors(…)`) from the old API declarations, with schemas from T-11; names per **D-54 a** / Q-C21-01 | a, e | `areas.rpc` | L | Wire compatibility with existing clients: path templates, error body shape (failures serialise as `{ _tag, ...fields }`, **D-24 a**) and OpenAPI output differ; the harness runs the old client tests against the new server |
| MG-26 | recipe: SQL (was adapter-sql) · guided | 37 | Statement helpers, schema-bound queries, per-driver clients | Default **Kysely** (Q-MIG-03): the old tagged-template query → Kysely `sql` tag executed on `deps.db`; row decoding kept (`decode(z.array(Row))(rows)`); insert/update/in-list helpers → generated helpers over `sql.join`/`sql.ref`; driver → the matching Kysely dialect over the same driver package (OS-04 table); errors → generated `airlocks/<driver>.ts` with the ready classifier (voice: Postgres, MySQL, SQLite) | a, c, e | `areas.sql` | M | `type DB = {}` until the user generates table types; typed builder calls are not introduced |
| MG-27 | recipe: SQL (was adapter-sql) · manual | 41 | Client, statement and transaction types (36); packages or airlocks (Q-C29-01: closed by DL-05, recipe), model variants (Q-C28-01, open) | Types → Kysely types (`Kysely<DB>`, `Transaction<DB>`); transaction → generated `transaction(db, body, signal)` in `airlocks/sql.ts` that passes the transaction as the `db` dep (CONVENTIONS C29); DL-05 is the rule here (Q-MIG-02 closed: its recommended answer is now decided; transient handling inside `transaction` is open, Q-P3-19); variants → schema-first `z.pick`/`z.omit` (**D-34 a** routes both; table-first needs table types) | a, c, e | `areas.sql` | M | Migration table of the old migrator differs (TL-02) |
| MG-28 | recipe: AI (was adapter-ai) · guided | 74 | Prompt construction, AI errors, provider tools, model factories, chat history | `ai` SDK through the generated `airlocks/ai.ts` (recipe R-07) and `airlocks/ai-tools.ts` (recipe R-18) (DL-05; Q-MIG-06 closed: the recipe is the default): `deps: { model: LanguageModel }`, `generate`/`stream`/`embed` with `maxRetries: 0` and the op signal (N-C07-01..05); errors → `toAiFailure` (**D-58 a**, Q-C07-03); provider tools → the provider package's own tool factories; chat history → array + `Kv` (**D-58 a**, Q-C07-06; **D-23 a**) | c, e | `areas.ai` | M | Token usage and finish-reason field names change |
| MG-29 | recipe: AI (was adapter-ai) · manual | 184 | Response and prompt part types (82), decision-model APIs (28), tool and toolkit classes, provider error classes, open questions (Q-C04-01, Q-API-ai-02/-06) | Types → the SDK's message and part types (`ModelMessage`, stream parts) via a generated type map; decision APIs → an inline airlock per provider call, `airlock({ classify: toAiFailure })((signal) => call(signal))` (SP-12), no shared port (**D-28 a**, Q-C04-01, Q-C07-08), F1 airlock around the provider HTTP API when the SDK lacks the call; tools → `opTool(config, { deps, failures })` from `airlocks/ai-tools.ts`; provider errors → `toAiFailure` with the status table (**D-64 b**, Q-API-ai-02) | a, c, e | `areas.ai` | L | Part shapes differ; code that inspects raw parts gets a generated integration function per part kind |
| MG-30 | recipe: MCP (was adapter-mcp) · guided | 21 | Server and client wiring, client errors | `@modelcontextprotocol/server` / `client` 2.4.0, generated `airlocks/mcp-client.ts` (recipe R-08) and `airlocks/mcp-server.ts` (recipe R-19), with the `toMcpFailure` classifier (N-C07-06); DL-05: recipes, no package and no labs package (Q-C07-02, Q-API-ai-10) | c, e | `areas.mcp` | M | — |
| MG-31 | recipe: MCP (was adapter-mcp) · manual | 40 | Protocol schema types (24), server/client classes | SDK types; tool input schemas → valibot + `toStandardJsonSchema` (`@valibot/to-json-schema`) | a, e | `areas.mcp` | L | SDK v2 split packages are young; protocol-version handling differs (Q-API-ai-17) |

Confidence of these 1 222 rows: H 331 (MG-01, -02, -04, -13, -14, -15, -20, -21), M 604, L 287 (MG-25, -29, -31). The 860 mechanical rows have outcome `exact` and are H, except the 30 rows of the settle-once holder, which are M since DL-34 (SP-13). So the mapped rows are H 1 161, M 634, L 287 (before this pass: H 1 191, M 604, L 287).

Since DL-05 the groups MG-20 to MG-31 (598 rows) are named after their recipe. Their default is generated code in the user's `airlocks/` folder (kind c), not an import from a package of ours; the row counts and the confidence did not change. The group ids and the ledger attribution are the same as before, so `explain` and old reports still resolve.

### 2.2 Open rows (343 rows, 45 decisions): follow the recommended R5 answer

All 343 open export rows are attached to an R5 decision (`openRows.ledgerIds`, checked today: 343 of 343). The codemod applies the **recommended** option; when the user decides otherwise, the mapping table is regenerated from the ledger (D-60) and the codemod needs no release. Conf M for all 343 (a recommendation is not a decision). Rows tied to D-13, D-26, D-59 and D-60 concern our own packaging and release; in user code they are import deletions.

Changed by the evening review (recount in §0.1): D-13 and D-14 are closed by the user (25 rows); D-08, D-12, D-26, D-40 and D-52 are re-based by DL-30, DL-32 and DL-33 (10 rows); D-25 and D-54 to D-58 have their form decided by DL-05 (a recipe) while their behaviour is still the recommended option (21 rows). The other 287 rows still follow a recommendation only. The confidence stays M for all 343: the tier describes the rewrite, and no fixture exists yet. Titles in the table are the R5 titles; the word "adapter" in them is history (DL-05).

| Decision | Title | Open rows | Recommended option used as the default |
|---|---|---|---|
| D-02 | Observing a sub-op's typed failure without short-circuiting | 2 | a: Combinator `settle(op)` returning `Op<Result<A, E>, never, R>`; body: `const r = await use(settle(sub))` |
| D-03 | What a bare timeout fails with, and when it returns | 4 | a: Typed failure. `timeout(op, ms)` adds `TimeoutError` (a `NamedError('TimeoutError')<{ ms: number }>` exported from `@better-effect/core`) to `E` (migration: SP-04 wraps it) |
| D-04 | race, first success, and what all reports when several children end badly | 2 | a: Mirror `Promise`: `race` = first to settle; `any` = first success, failing only when all failed; losers are aborted in both (migration: SP-02). **Decided 30 Nov (DL-59):** both are kept with these meanings; what `all` reports is DL-15 |
| D-05 | Detached work that outlives its caller | 1 | b: Application-lifetime scope owned by the composition root: `wire` exposes `background` with `spawn(op)`; disposal joins it with a deadline; the Lambda and Workers recipes pass it to the host's `waitUntil` (DL-05) |
| D-06 | Typed failures in streams and channels | 33 | c: Streams carry no `E`; the consuming op declares the failure; mid-stream expected failures are `Result` elements |
| D-07 | `@better-effect/schema`: is there an encode direction? | 52 | a: No encode API; the `{ schema, encode }` pair is a pattern (migration: T-11 moves the old encode function into the pair) |
| D-08 | Can a wire factory fail with typed errors? | 3 | **Re-based by DL-32 (Q-C09-04 closed: yes).** A build failure is typed (SP-14). Option a ("factories throw; a failed build is a startup defect") is no longer the default. Still recommended only: `lazy()` does not cache the failure |
| D-09 | Ambient `random()` on the op context | 3 | a: Ambient `random()` next to `now()` and `sleep()`, overridable per `run` and seeded by `@better-effect/test` |
| D-11 | Time source: timeout under fakeClock, monotonic reading | 1 | a: Timeouts wait on the context clock |
| D-12 | Retry attempt numbering | 1 | a: 1-based; `info.attempt` is 1 at the first retry decision. **Re-based by DL-33:** `times` counts extra tries, like Effect; the numbering itself is still the recommended option |
| D-13 | Runtime floor (C-02) | 1 | **Decided (DL-36): Node ≥ 24.** The other runtimes are listed in `phase3/runtime-compat-matrix.md` |
| D-14 | Packages vs recipes | 24 | **Decided (DL-05): recipes for every area, no packages.** Option b (an admission rule with two packages kept) is excluded (migration: recipes are generated into `airlocks/`, §2.1 MG-20 to MG-31 and §2.3) |
| D-15 | PubSub: topic vs channel, replay, unbounded buffers | 6 | a: Separate `topic` with bounded `replay`; unbounded only as explicit `capacity: Infinity` (migration writes `Infinity` where the old queue was unbounded, so behaviour stays) |
| D-21 | Duration inputs | 1 | a: Milliseconds only |
| D-22 | Cron, circuit breaker, rate limiter | 45 | a: Ship none; cron library, breaker and limiter recipes (migration: `croner`, `cockatiel` 4.0.0 for a breaker when the old code built one, generated in-process limiter otherwise) |
| D-23 | memo inspection, persistent store, `Kv` port | 20 | a: `size` and `has(key)`; one type-only `Kv` in `@better-effect/cache`; `store: Kv` beta |
| D-24 | Failures across a process boundary | 13 | a: `{ _tag, ...fields }` wire shape; hand-written receiver schema (migration generates it from the old schema-backed error class). Pass 4 note: in memory the discriminant is `name` (DL-58). For a migrated application the wire keeps `_tag`, because old clients read it (SP-16, DL-56); what new code puts on the wire is Q-MIG-21 |
| D-25 | `runMain` | 1 | **Decided (DL-05, DL-44, DL-55):** the process-main inbound recipe, generated as `airlocks/main.ts` (R-15); one recipe for Node, Bun and Deno; its callback is `onShutdown`; it wires with `{ eager: true }` in new code (DL-61). Exit codes, telemetry flush and shutdown order are recipe content (option a is what the recipe does) |
| D-26 | Export style | 1 | **Changed by DL-30:** separate `@better-effect/*` packages plus the umbrella `@better-effect/kit` with subpath exports (migration: imports are written as `@better-effect/kit/<name>`, DV-31). One subpath per function is still the recommended part |
| D-27 | UI state | 5 | a: Ship neither; TanStack Query + nanostores (Q-C05-01). **Direction decided 30 Nov (DL-45):** with TanStack Query installed, `run` goes inside its fetch function with `unwrap` at that edge; without it, the hook recipe of about 15 lines (R-20) is generated; `init` detects which |
| D-28 | AI extras | 4 | a: Recipes only (its options b and c, which kept a package, are excluded by DL-05) |
| D-33 | JSON Schema export | 3 | **Decided 1 Dec, late (DL-133):** `jsonSchema(schema, { target })` (SP-36, supplement) |
| D-34 | Model variants | 6 | **Decided 1 Dec, late (DL-134):** `Model.Class` and `makeRepository` files are rewritten in place (SP-37, supplement) |
| D-35 | Metadata on NamedError errors | 19 | **Decided 1 Dec, late (DL-135):** the codemod generates the edge map (SP-38, supplement) |
| D-38 | `scope` and `spawn` | 3 | **Decided 1 Dec, late (DL-139):** `spawn` returns `{ done, abort(reason?) }`; `group.abort(reason?)` |
| D-40 | `wire`, `lazy`, `keyed` mechanics | 3 | **Re-based by DL-32:** `wire` is lazy (built on first use), independent dependencies are built in parallel, closed once in reverse order. Option a ("eager ordered factories") is no longer the default; an eager start is an option, `wire(map, { eager: true })` (decided 30 Nov, DL-61), and a failed lazy build is not kept (`retryFailedBuild`, SP-14) |
| D-41 | Logger | 2 | a: Declared dep |
| D-42 | `traced` | 3 | a: `traced(name, op, options?)`. Since DL-50 an op gets its name at definition and `traced` is only for extra spans (SP-15) |
| D-43 | Metrics | 2 | a: Spans only; `timed`/`counted` recipes (migration: old counters and histograms → `@opentelemetry/api` meters, generated) |
| D-44 | OTel on fetch-only runtimes | 4 | a: Native tracing where it exists |
| D-45 | Stream operator set | 3 | a: Frozen set; `chunk`, `idleTimeout`, `takeUntil` |
| D-46 | Resource pool | 15 | a: No pool; the client's pool or a generic pool library brought in through an airlock (migration: F3 shim `src/migrated/pool.ts` over `semaphore` when the old pool wrapped no client pool) |
| D-47 | Observable value | 10 | a: No primitive; `topic` with `replay: 1` |
| D-48 | Semaphore and channel details | 5 | a: Permit is a `Disposable` |
| D-49 | memo and batch runtime contract | 1 | a: Loader `(keys, signal) => Promise<values>` built inside `wire` |
| D-50 | Secrets | 3 | a: `redacted`, `reveal`, `isRedacted`, `secret(schema)` |
| D-52 | Schedule details | 2 | a: `times` counts retries (**decided by DL-33:** extra tries, no wait unless a delay or policy is given); `repeat(op, { until })` still recommended |
| D-53 | Test clock | 1 | a: `fakeClock({ now? })`, `advance`, `set`, `pending` |
| D-54 | HTTP server integrations | 6 | a: `opRoute` / `opHandler` with exhaustive `failures`. **Form decided (DL-05):** both live in the generated route recipes (R-12 to R-14), not in a package |
| D-55 | HTTP client | 2 | a: Tested `fetch` recipe (**form decided by DL-05:** a recipe; a package or a lifter in core is excluded) (migration: generated `src/migrated/http-client.ts` from the recipe, with the unread-body cancellation of Q-B-coreother02-14) |
| D-56 | RPC integration | 6 | a: `clientOps` beta; streaming procedures are ops returning async iterables. **Form decided (DL-05):** inside the generated oRPC recipes (R-06, R-14) |
| D-57 | SQL integrations | 2 | a: `transaction`, `query`, `toDbFailure`. **Form decided (DL-05):** generated in the SQL airlock (Q-MIG-02 closed); the classifier, tag set and edge cases stay open as recipe content |
| D-58 | `adapter-ai` details (now: AI recipe details) | 4 | a: Eight failure tags, replaceable classifier. **Form decided (DL-05):** inside the generated AI recipe; the package and its export budget are gone |
| D-59 | Release gates | 8 | a: API report and size gates (our repo; user code: import deletion) |
| D-60 | Docs pipeline | 7 | a: Ledger is the source of the codemod tables |

### 2.3 Out-of-scope rows (2 637 rows, 23 groups)

These upstream areas have no better-effect package. The default rewrites them to the default package of the area (verified in §3), with a generated airlock for thrown errors. Where nothing fits, F1 or F3 applies.

| Id | Area (rows by upstream module) | Rows | Blocker today | Default | Kind | BYO | Conf | Residual risk |
|---|---|---|---|---|---|---|---|---|
| OS-01 | AI providers (`ai`: openai 63, amazon-bedrock 48, openai-compat 41, anthropic 30, ai 26, cloudflare 18, openrouter 16, typesafe 2; 4 doc rows) | 248 | Not handled | Provider → `@ai-sdk/<provider>` (openai, anthropic, amazon-bedrock, google, openai-compatible) or `@openrouter/ai-sdk-provider`; Cloudflare Workers AI → `@ai-sdk/openai-compatible` against the Workers AI OpenAI-compatible endpoint (the dedicated provider package is deprecated); typesafe client → generated `fetch` client + valibot; errors → `toAiFailure` | b, e | `areas.ai` | M | Provider option names differ; Cloudflare-specific features beyond the compatible endpoint go through F1 |
| OS-02 | Schema extras (Schema 235, JsonSchema 15, representation 5, transformation 1) | 256 | Not handled | valibot equivalents; JSON Schema → `@valibot/to-json-schema` / `toJsonSchema` (**D-33 a**); anything without a valibot action → `z.custom` with the predicate the old schema used | a, e | `areas.validator` | M | Error message texts differ |
| OS-03 | Property testing (Arbitrary 31) | 31 | Not handled | `fast-check` generators derived from the migrated valibot schema by T-11 (string, number, object, array, union, literal, optional); other actions → `fc.anything().filter(is(schema))` | a, e | `areas.property-testing` | M | Filtered generators can be slow |
| OS-04 | SQL drivers (pg 156, mssql 15, sql 13, clickhouse 8, sqlite-wasm 6, sqlite-react-native 5, pglite 2, d1 1, mysql2 1, sqlite-do 1) | 208 | Not handled | pg → `pg` + Kysely `PostgresDialect`; mysql2 → `mysql2` + `MysqlDialect`; SQLite on Node → `better-sqlite3` + `SqliteDialect`; Bun SQLite → `bun:sqlite` + generated dialect shim; libSQL → `@libsql/client` via generated dialect shim; PGlite → `@electric-sql/pglite` + Kysely `PGliteDialect`; SQL Server → `tedious` + `tarn` + `MssqlDialect`; D1 and Durable Object SQLite → `drizzle-orm` drivers (C36 convention, Q-C37-01); SQLite WASM → `@sqlite.org/sqlite-wasm` + shim; ClickHouse → `@clickhouse/client` in `deps`; React Native SQLite → F1 airlock around the driver the old package used (outside the runtime floor, DL-36) | c, e | `areas.sql` | M | Listen/notify and pipelining of the old Postgres client are recorded gaps (C36); F1 for those calls |
| OS-05 | Protocol buffers (167) | 167 | Not handled | `@bufbuild/protobuf` 2.x (`create`, `toBinary`, `fromBinary`); message schemas are regenerated with the user's existing `.proto` files through the protoc plugin step in `package.json` scripts; decode failures → `BadMessage { cause }` | e, c | `areas.protobuf` | L | Needs `.proto` sources; when absent, F3 writes descriptors from the old schema declarations |
| OS-06 | Cluster, entities and workflows (cluster 163, workflow 53, 6 doc rows) | 222 | Not handled | Durable workflows and activities → `@dbos-inc/dbos-sdk` (Postgres-backed library, the old workflow engine also persisted to SQL); entity messaging on one node → F3 in-process entity registry over `taskMap` (N-C09-02) with the same mailbox order; sharding across nodes → F3 + report entry "single-node semantics" | e, d | `areas.workflow` | L | Multi-node sharding is not reproduced by default; durable state from the old engine is not migrated (fresh start) |
| OS-07 | CLI (157) | 157 | Not handled | `citty` commands generated from the old command tree; `runCli` alias of citty's `runMain` (CONVENTIONS C14); prompts → `@clack/prompts` only when used (not in §3: verify at first use) | e | `areas.cli` | M | Help-text layout differs |
| OS-08 | Chat bots (142) | 142 | Not handled | Per platform (CONVENTIONS C06): `@slack/bolt`, `discord.js`, `grammy`, `@microsoft/teams.apps`, WhatsApp Cloud API through `fetch`; an app-owned `ChatPort` generated from the old port's shape (DL-05, Q-C06-01: recipe) | c, e | `areas.chat` | L | Event payload shapes differ per SDK |
| OS-09 | Graphs (137) | 137 | Not handled | `graphology` (+ traversal written inline where the old API offered it) | e, d | `areas.graph` | M | `graphology` last published Jan 2025 (§3) |
| OS-10 | Platform and network (platform 127: cloudflare 43, browser 31, deno 17, bun 16, node 16, node-shared 4; net 80; file system 1) | 208 | Not handled | Native APIs (`fetch`, `WebSocket`, `node:net`, `node:fs/promises`, KV and Durable Object bindings), with the C30 socket failure tags and the `FsError` airlock; browser storage → native IndexedDB in an F1 airlock | d, c | `areas.fs` | M | — |
| OS-11 | Encodings (98) | 98 | Not handled | Native `TextEncoder`/`TextDecoder`, `Uint8Array` base64/hex with `Buffer` fallback (CONVENTIONS runtime floor), `csv-parse`/`csv-stringify`, `@msgpack/msgpack`, `splitLines` | d, e | `areas.csv`, `areas.msgpack` | M | — |
| OS-12 | Reactivity and atoms (reactivity 95, atom 49) | 144 | Not handled | `@tanstack/query-core` for server state, `nanostores` for client state (**D-27 a**, Q-C05-01); the op bridge is a generated query-function helper in `src/migrated/query.ts` that calls `run(op, deps, { signal })` and throws when the result is not `ok`, because the query library expects a rejection (SP-11) | e, d | `areas.ui.server-state`, `areas.ui.client-state` | L | Framework bindings (React, Solid, Vue) are the libraries' own; render-state shapes differ |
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
| TL-03 | Test integration (vitest 8, testing 4, cluster 4) | 16 | The user's runner stays (tests must pass the same); the old runner plugin → plain `it` + `expectOk(await run(op, deps, { clock }))` and `fakeDeps` (SP-11, DL-27); `vitest` stays when it was the runner | M |
| TL-04 | Schema tooling (schema 7, representation 2) | 9 | `@valibot/to-json-schema` | M |

### 2.5 Mechanical rows (860)

Unchanged from phase 2 (outcome `exact`), with SP-01 to SP-14 applied where a mechanical row hits one of them (for example `Effect#forEach` is mechanical text but sequential by default: SP-01). Conf H, except the 30 rows of the settle-once holder (M, SP-13).

Mechanical rows re-pointed by the evening decisions, still mechanical (recount, §0.1): 9 rows whose target named `runOrThrow` (SP-11), 8 rows that named `fromPromise` (SP-12), 30 rows of `Deferred` and its transactional twin (SP-13), 3 rows that wrote `lazy(() => wire(…))` (SP-14), and the 201 mechanical rows of the recipe families (MG-20 to MG-31), whose imports now point into `airlocks/` instead of a package that depends on a library.

### 2.6 Import-level rows (7 749)

Already automatic (delete the import, or a native or standard expression). Three refinements, all inference (a), conf H:

- `Option` → `T | undefined` only when `T` excludes `undefined` (SP-07).
- Duration values → folded millisecond numbers (SP-06).
- Synchronous runners (`runSync` style, 3 sites in R3): SP-19. When the whole effect is built from synchronous steps (T-01 proves it), the codemod emits a plain function and a plain call instead of `await run(…)`, so callers stay synchronous; anything else becomes an awaited `run` and the report lists the call site (DL-77, DV-39).

### 2.7 Transforms added or changed (T-xx)

| Id | Transform | Kind | Used by | Phase 2 name |
|---|---|---|---|---|
| T-01 | Read failure and requirement unions from the old effect's own type (declared, else inferred); fall back to F2 | a | MG-01, MG-11, all op bodies | `gen-to-op` (changed: no TODO) |
| T-02 | Convert callbacks that return effects into ops, recursively | a | MG-01, MG-22 | `catch-family` (changed) |
| T-03 | Dependency graph per entry point → `wire({ … })` (lazy and parallel since DL-32, so the emitted order is for reading only), typed build failures kept on the factories, disposal, freshness (SP-14) | a | MG-07, MG-08 | `layer-to-wire`, `service-to-deps` |
| T-04 | Scope placement: child forks → `scope(fn, { onExit: 'abort' })` on the parent body (the default since DL-28, written out for `explicit-scope-exit`; every `scope` the codemod emits states `onExit`); scoped forks → the enclosing resource scope; daemon forks → `waitUntil` (**D-05 b**); forks into a named scope → that scope's handle | a | MG-01 | `fork-to-scope` |
| T-05 | Resource lifetime: the block where the old program closed the scope becomes the `await using` block; a scope required at an entry point becomes the entry's body | a | MG-01, MG-07 | `resource-to-using` |
| T-06 | Schedule compiler → plain policy functions in `src/policies.ts` | a | MG-13, MG-06 | `schedule-to-policy` |
| T-07 | Stream failure encoding (`Result` items) and push sources | a, b | MG-05 | `stream-ops` |
| T-08 | Contract synthesis: old API/RPC declarations → `@orpc/contract` router | a | MG-23 to MG-25, OS-18 | new |
| T-09 | Failure-to-response map synthesis (exhaustive `switch`, status from annotations) | a | MG-23 | new |
| T-10 | Airlock generation from a template catalogue (§9 P-10): outbound and inbound recipes (DL-05), plus inline airlocks for one-off promise calls (SP-12, DL-29) | c | MG-01, MG-02, MG-20 to MG-31, OS groups | new |
| T-11 | Schema rewrite incl. transformation pairs, brands, filters, class schemas, generator derivation | a | MG-09, OS-02, OS-03 | `schema-to-valibot` (extended) |
| T-12 | Dependency manager: add default packages (only for areas with sites), remove `effect` and `@effect/*`, install with the project's package manager | e | all | new |
| T-13 | Repair loop: type-check, widen declared failures from compiler diagnostics, re-check (bounded: 5 rounds) | a | all | new |
| T-14 | Runner rewrite (SP-11): every runner call → `run`; a kind check, `unwrap` at an edge that must reject (DL-62; it was a written-out throw before pass 4), or `expectOk` in tests, chosen from how the call site uses the result | a | MG-01, TL-03, OS-12, every entry point | new (29 Nov evening, DL-27); changed 30 Nov (DL-62) |
| T-15 | Bridge generation and removal for incremental runs (§8.4, QG-03.4) | d | every boundary between migrated and remaining files | new (29 Nov evening, DL-35) |
| T-16 | Import target: `@better-effect/kit/<name>` in default mode, the separate packages in bring-your-own mode (DV-31) | b | all | new (29 Nov evening, DL-30) |
| T-17 | Explicit options of the general rule (DL-56): `concurrency: 1` (SP-01), old race → `any` (SP-02), `retry: false` on generated airlocks (SP-09, SP-12), `retryFailedBuild: false` on migrated `wire` (SP-14) | a | every site of those four rules | new (30 Nov, DL-56); SP-01 and SP-02 existed, the other two options are new |
| T-18 | Op naming (SP-15): the name is read from the old traced-function helper, a span wrapper on the whole body, or the binding; written as the first argument of `op<Spec>(…)` | a | every op definition (MG-01 first) | new (30 Nov, DL-50) |
| T-19 | Error discriminant (SP-16): tagged error classes → `NamedError('X')`; `_tag` reads on errors → `name`; handlers by tag → `recover` keyed by `name`; wire encoders keep `_tag` | a | every tagged error class and handler; D-24 rows | new (30 Nov, DL-58) |
| T-20 | Idempotency marks (SP-17): `idempotent(…)` around a retried op that can time out, plus the report entry | a | every migrated `retry` whose op has a timeout | new (30 Nov, DL-48) |
| T-21 | Loop-check insertion (SP-18): find loops in migrated ops that relied on fiber yielding; insert `signal.throwIfAborted()` or `await yieldNow()`; one report entry per insertion | a | migrated loops | new (30 Nov, DL-66) |
| T-22 | Breaker rewrite (SP-20): the old circuit breaker and the HTTP client's breaker wrapper → our breaker with the old options written out | a | migrated breaker sites | new (30 Nov, DL-73) |
| T-23 | Rate-limiter rewrite (SP-21): the old rate limiter and the HTTP client's limiter wrapper → our limiter with the old options written out, `algorithm: "fixed-window"` where it was unset | a | migrated limiter sites | new (30 Nov late afternoon, DL-81) |
| T-24 | Recipe package import rewrite (SP-22): `@effect/<x>` → `@better-effect/<x>`, except the names listed in §2.8 | b | every import of a dropped Effect integration package | new (30 Nov late afternoon, DL-83) |
| T-25 | Detached-work rewrite (SP-23): `forkDetach` → `waitUntil(op)` | a | migrated detached sites | new (1 Dec, DL-102) |
| T-26 | Schema rewrite (SP-25): schemas → `zod/mini`, transforms → `z.codec`, else a stub and a report entry | b | every schema | changed (1 Dec, DL-104; was `schema-to-valibot`, now `schema-to-zod`) |
| T-27 | Effect-legacy marking (DL-121): every compat option the codemod writes gets `@deprecated` "kept for Effect behaviour; remove when no longer needed" and a report entry | a | every compat option | new (1 Dec) |
| T-28 | Error rewrite (SP-29): tagged error classes → `NamedError`, tag matchers → `switch` + `satisfies never`, `_tag` ↔ `kind` codec at the edge for mixed migrations | a | every error class and matcher | changed (1 Dec, DL-118, DL-123) |

### 2.8 Recipe package naming exceptions (DL-83)

Rule: a recipe package is named like the Effect package it replaces, with only the scope changed. This table lists every package where that rule cannot apply, with the name used instead and why. Empty so far; a row is added when a recipe package is built (QG-16) and its Effect name uses a banned word (DL-51, DL-72) or clashes with one of our own concept packages (Q-RP-03, open; for example `@effect/opentelemetry` next to our `@better-effect/opentelemetry`).

| Effect package | Our name | Why |
|---|---|---|
| (none yet) | — | — |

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
| breaker | none (removed 30 Nov late afternoon, DL-82: breaker sites map to our breaker, SP-20 / T-22; no third-party breaker package is added) | — | — | — | D-22 rows |
| rate limiter | none (DL-81: limiter sites map to our limiter, SP-21 / T-23; Redis store sites use the Redis recipe package, DL-82) | — | — | — | D-22 rows |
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

Considered and not chosen (verified today): `workers-ai-provider` 4.0.1 (deprecated; the compatible endpoint is used), `chat` 4.45.0 (Vercel Chat SDK, MIT: peer dependencies on a beta `workflow` package and on `zod`; per-platform SDKs kept, as C06), `kysely-bun-sqlite` 0.4.0 (last published 2025-05; generated shim instead), `mitata` 1.0.34 (last published 2025-02; `tinybench` used in the harness), `@opentelemetry/sdk-trace-base` 2.12.0 (deprecated). Excluded by licence (CONVENTIONS): `postgres` (Unlicense), `lru-cache` (BlueOak-1.0.0 at version 11.5.4, checked again with `npm view` on 29 Nov evening). D1 DL-34 names `lru-cache` as a fine alternative to `memo` through an airlock; that sentence and this exclusion do not agree (Q-MIG-18). Decided 30 Nov (DL-62, Q-P3-37): the exclusion holds and DL-34's sentence is dropped; where a bounded in-memory cache from npm is wanted, the docs suggest `quick-lru` (8.0.0, MIT, Node ≥ 22, no dependencies, no `effect` in its tree; checked 30 Nov with `npm view`). The migration adds no cache package by default: `memo` and `keyed` are the targets.

Tools `@better-effect/cli` itself uses for `upgrade` (dev side, never added to the user's dependencies): `ts-morph` 28.0.0 MIT (Q-API-codemod-01), `@ast-grep/napi` 0.51.3 MIT, `@rslib/core` 1.1.0 MIT, `@rsbuild/core` 2.3.5 MIT, `@rstest/core` 0.12.6 MIT, `@rslint/core` 0.10.1 MIT, `tinybench` 6.2.5 MIT, `typescript` 7.0.2 Apache-2.0 (plus the project's own TypeScript).

## 4. Two modes and the configuration file

- **Default mode**: no configuration file needed. Every area uses §2 and §3.
- **BYO mode** ("bring your own"): the user maps an area to their package and, for areas with a contract, to a module in their project that implements it. Areas not listed fall back to the defaults unless `strictByo` is true (then a missing area is exit code 2). The codemod checks each BYO package with the registry: an Effect-based package is refused (exit 2); a non-permissive licence or a deprecated version is a warning in the report (the user's choice).

`be-migrate.config.ts` (erasable syntax only; runs under Node type stripping):

```ts reference
// Types shipped by @better-effect/cli for `upgrade` (DL-31; the phase 2 codemod spec becomes the engine spec, §9 P-01).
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
  /** SP-03. Default "abort" (also the library default since DL-28). The option is written out in both cases. */
  readonly forkExit?: "abort" | "join";
  /** SP-04. Default "wait-for-cleanup". */
  readonly timeout?: "wait-for-cleanup" | "deadline";
  /** F2. Default "unknown-failure". */
  readonly untypedErrors?: "unknown-failure" | "defect";
  /** SP-09. Default "preserve": every generated airlock gets `retry: false` (DL-54, DL-56). "enable" leaves the line out. */
  readonly airlockTransient?: "preserve" | "enable";
  /** SP-02. Default "preserve": the old race becomes `any` (first success). */
  readonly race?: "preserve" | "better-effect-default";
  /** SP-14. Default "preserve": every migrated `wire` gets `retryFailedBuild: false` (DL-61, DV-34). */
  readonly failedBuild?: "preserve" | "better-effect-default";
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
  /** §8.4. Incremental runs (`--only`). */
  readonly bridge?: BridgeOptions;
  /** §8.5. Harness polish loop. */
  readonly polish?: PolishOptions;
}
/** §8.4. The temporary bridge between migrated files and the files that still use the old library. */
export interface BridgeOptions {
  /** Generated bridge module, relative to the project root. Default "src/migrated/effect-bridge.ts". */
  readonly file?: string;
}
/** §8.5. AI harnesses the CLI can launch headless (DL-31). */
export type HarnessName = "claude-code" | "codex" | "cursor" | "gemini";
export interface PolishOptions {
  /** Default "off": the loop runs only when asked for. "auto" uses the detected harness. */
  readonly harness?: "off" | "auto" | HarnessName;
  /** Rounds of "harness edits, then lint and check". Default MIGRATION_DEFAULTS.polishMaxRounds (5). */
  readonly maxRounds?: number;
}
/** Identity function that gives the config its type. */
export declare function defineMigration(config: MigrationConfig): MigrationConfig;
```

Example (BYO for SQL only):

```ts reference
import { defineMigration } from "@better-effect/cli";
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

```ts reference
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
  /** Rows of `phase3/effect-deviations.md` this rewrite touches, e.g. "DV-05" (CC-20 rule 11). */
  readonly deviations: readonly string[];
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
  readonly tool: { readonly name: "@better-effect/cli"; readonly command: "upgrade"; readonly version: string; readonly mappingsHash: string };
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
    /** Sites per deviation row, e.g. { "DV-05": 4, "DV-27": 1 }. */
    readonly deviations: Readonly<Record<string, number>>;
    readonly repairRounds: number;
  };
  readonly dependencies: { readonly added: readonly DependencyChange[]; readonly removed: readonly { readonly name: string; readonly version: string }[] };
  readonly generated: { readonly airlocks: readonly string[]; readonly helpers: readonly string[]; readonly policies?: string };
  /** SP-17. Ops the codemod marked `idempotent` because the old code retried them. A person confirms each one. */
  readonly markedIdempotent: readonly { readonly file: string; readonly line: number; readonly op: string; readonly oldRetry: string }[];
  /** §7.2. Tests the polish loop rewrote because they were tied to the old library's internals. Listed for review. */
  readonly testsRewritten: readonly { readonly file: string; readonly testId: string; readonly reason: string }[];
  readonly files: readonly FileRecord[];
  readonly check: CheckResult;
  readonly harness?: HarnessResult;      // §7.6
  readonly progress?: ProgressRecord;    // §8.4, incremental runs
  readonly polish?: PolishResult;        // §8.5, when the polish loop ran
  readonly exitCode: number;
}
export interface CheckFinding {
  readonly rule: string;                 // e.g. "@better-effect/no-effect-import", "CK-02"
  readonly file: string;
  readonly line?: number;
  readonly message: string;              // what is wrong and how to fix it, for agents
}
export interface CheckResult { readonly findings: readonly CheckFinding[]; readonly warnings: readonly CheckFinding[]; readonly clean: boolean }
/** §8.4. State of one source file during an incremental migration. */
export type FileState = "effect" | "mixed" | "migrated";
export interface ProgressRecord {
  readonly files: readonly { readonly file: string; readonly state: FileState; readonly effectImports: number; readonly bridgeCalls: number }[];
  readonly bridge: { readonly file: string; readonly present: boolean; readonly callSites: number };
  /** True when no file is in state "effect" or "mixed" and the bridge is deleted. */
  readonly done: boolean;
}
/** §8.5. One round of the polish loop. */
export interface PolishRound { readonly round: number; readonly findingsBefore: number; readonly findingsAfter: number; readonly filesChanged: readonly string[] }
export interface PolishResult {
  readonly harness: HarnessName;
  readonly harnessVersion: string;
  /** The versioned prompt file given to the harness, and its hash. */
  readonly promptFile: string;
  readonly promptHash: string;
  /** Git ref of the deterministic result, taken before the first round, so the loop's diff can be read alone. */
  readonly gitBeforePolish: string;
  readonly rounds: readonly PolishRound[];
  readonly stoppedBecause: "zero-findings" | "max-rounds" | "no-progress" | "harness-failed" | "fence-violated";
  /** The test-assertion check of §7.2, run again after the loop. */
  readonly assertionsUnchanged: boolean;
}
```

### 5.2 Markdown (rendered)

```text
# better-effect upgrade report (be upgrade)
Mode default · tool 0.x · mappings 3f2a… · 2026-11-29T14:02Z · git 5e583e2 → (working tree)
## Summary
Files 23 (changed 17) · sites 182
Outcome   exact 125 · inferred 49 · defaulted 8 · fallback 0
Confidence high 151 · medium 31 · low 0
Target    native 61 · @better-effect 102 · added package 0 · airlock 3 · generated 2 · deleted 14
Semantic rules applied  SP-04 ×1, SP-05 ×1, SP-06 ×6
Deviation rows touched  DV-01 ×3, DV-05 ×2
Polish loop  not run
Check     clean (0 findings) · repair rounds 1
## Dependencies
Added: none
Removed: effect 4.1.4
Added: @better-effect/kit (subpaths used: core, wire, cache, schedule)
Generated: airlocks/lambda.ts (inbound recipe R-17)
## Files
### src/delivery.ts (14 sites)
| Line | From | To | Row | Outcome | Conf | Rules |
| 88 | Effect.timeoutOrElse | generated timeoutAfterCleanup (src/migrated/timeout.ts) | C08:1158 | defaulted | M | SP-04 |
| 156 | Effect.retry + Schedule.spaced | @better-effect/kit/schedule retry({ times: 1, delay, retryOnError }) | C08:1147 | inferred | H | SP-05 |
…
## Fallbacks
None.
## Marked idempotent, not proven (SP-17)
| File | Line | Op | Old retry | Confirm |
| src/delivery.ts | 156 | deliverWebhook | retry with a 1 s spacing around a 5 s timeout | add an idempotency key, or confirm the call is safe to repeat |
## Tests rewritten (tied to the old library's internals, §7.2)
None.
## Decisions used (recommended, not decided)
D-05 b, D-41 a (Q-C09-06), …
```

(The numbers in the example are illustrative of the format, not a prediction; the R3 inventory is in §7.7.)

## 6. Check command and the `migrate-from-effect` lint preset

### 6.1 What `be upgrade --check` checks

| Id | Check | Where | Severity | Kind of check (meta-rule) |
|---|---|---|---|---|
| CK-01 | No import, export-from, dynamic `import()`, `require()` or `import type` that resolves to `effect`, `effect/*` or `@effect/*` (including `npm:`/`jsr:` specifiers and `tsconfig` `paths` aliases) | source | error | lint `no-effect-import` (types: resolution) |
| CK-02 | No `effect` or `@effect/*` in `dependencies`, `devDependencies`, `peerDependencies`, `optionalDependencies`, `overrides`, `resolutions`, `pnpm.overrides` | `package.json` | error | check (JSON) |
| CK-03 | No Effect package in the lockfile's transitive tree | lockfile | warning; error with `--strict` | check (lockfile); the chain of parents is printed (Q-MIG-07) |
| CK-04 | No Effect reference in tool configs: bundler externals and aliases, `tsconfig` `paths` and `compilerOptions.plugins` (the old language service), test setup files, lint plugins | config files | error | check |
| CK-05 | No surviving old patterns once imports are gone: generator op bodies, pipe chains on op values, option/either/exit literal shapes (`_tag` of `Some`, `None`, `Left`, `Right`, `Success`, `Failure`) used as data, duration strings, the old runtime symbols | source | error | lint (`no-generator-ops`, `no-pipe-chains` from voice QG-11; NEW `no-effect-data-shape`, `no-duration-string`) |
| CK-06 | Every generated **outbound** airlock exports an explicit error union and `classify` returns it (inbound airlocks have no `classify`) | `airlocks/` | error | compiler (voice airlock rule) |
| CK-07 | Fallback sites listed | report | info | report only (not a finding) |
| CK-08 | Mentions in docs and READMEs | `*.md` | info | report only |
| CK-09 | Every generated hard-deadline inbound airlock (Lambda, Workers, process main) passes `abandonAfter` | `airlocks/` | error | lint `bound-hard-deadlines` (how the rule finds a recipe in user code: Q-P3-17) |
| CK-10 | The bridge is gone when the last file is migrated: no bridge file, no import of it (§8.4). On an incremental run this check reports progress instead of failing | source | error at the end; info with `--incremental` | check (file and import scan) |
| CK-11 | Every `scope` call in migrated files states `onExit` | source | error | lint `explicit-scope-exit` (DL-28) |
| CK-12 | No removed export is written: `runOrThrow`, `fromPromise`, `deferred` | source | error | compiler (the names do not exist) + fixture grep (MR-15) |
| CK-13 | Every op defined in a migrated file has a name (SP-15) | source | error | lint `name-your-ops` (DL-50) |
| CK-14 | No `_tag` on an error class and no `_tag` read from an error in migrated files (SP-16); the generated wire encoders are the one listed exception | source | error | lint `no-underscore-tag` (DL-58) |
| CK-15 | `unwrap` appears only at edges (SP-11) | source | error | lint `unwrap-at-edges` (DL-62) |
| CK-16 | The explicit options of DL-56 are present in what the codemod wrote: `retry: false` in every generated airlock, `retryFailedBuild: false` in every migrated `wire`, `concurrency` in every migrated `all` | generated and migrated files | error | check (scan of the sites the report lists under SP-01, SP-09, SP-12, SP-14) |
| CK-17 | A `race` call in a migrated file is meant as "first to settle" | source | warning (listed in the report, does not fail the run) | lint `race-semantics` (DL-59) |
| CK-18 | Every `idempotent(` the codemod wrote has an entry in the report (SP-17) | report | error | check (report against source) |

`check` passes (exit 0) when CK-01, CK-02, CK-04, CK-05, CK-06 and CK-09 to CK-12 have zero findings, and CK-03 too under `--strict`. With `--incremental` (§8.4) CK-01, CK-02, CK-05 and CK-10 apply to migrated files only.

### 6.2 Relation to the lint preset

`@better-effect/lint` gets a fourth preset, `configs["migrate-from-effect"]` (§9 P-08), next to `recommended`, `all` and `strict`. It contains the source rules of CK-01 and CK-05 at `error`, plus the QG-10 correctness rules that catch the usual migration slips at `error`: `no-floating-op`, `no-throw-in-op`, `no-fail-without-return`, `no-instanceof-failure`, `no-promise-all-of-ops`, `no-nested-run`, `no-raw-throwing-call` (voice), `forward-signal` (voice; the phase 2 rule is `forward-signal`). Added by the evening review: `explicit-scope-exit` (error, DL-28) and `no-ignored-outcome` for results of `run` (DL-27; its severity is Q-LT-13 of the lint plan), and as a warning that is listed in the report but does not fail the run, `no-instant-network-retry` (DL-33). Decided 30 Nov (DL-59): `race-semantics` is in the preset as a warning that is listed in the report; `explicit-concurrency` is dropped, because `all` is parallel by default and the codemod writes `concurrency: 1` itself. Through `recommended` the preset also has, since pass 4, `name-your-ops` (now an error, DL-50), `no-underscore-tag` (DL-58), `unwrap-at-edges` (DL-62), `no-unused-deps` and the whole-program `no-conflicting-dep-names` (DL-47). The catalogue and the counts are in `phase3/lint-and-tooling-plan.md` §3 and §5 (preset size 52; it was 47 before pass 4).

- **Done = zero findings of this preset.** The preset is the safety net in the editor and in CI; it does not read `package.json` or lockfiles, which is why `check` exists. `check` runs the preset (with types) and then CK-02, CK-03, CK-04, CK-06.
- Every message says what is wrong and how to fix it, in plain words, for agents (voice meta-rule), for example:
  - `no-effect-import`: "This file still imports 'effect/Schedule'. Run `be upgrade --only src/x.ts`, or replace `Schedule.spaced(250)` with `{ delay: 250 }` in the `retry` options (row C11:252)."
  - `no-effect-data-shape`: "This object uses `_tag: 'Some'` as data. better-effect uses `T | undefined`, or `{ kind: 'some', value }` when `undefined` is a valid value. Fix: rewrite the shape and its checks to one of the two. (Nothing in better-effect uses `_tag`; errors are told apart by `name`.)"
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

**Test policy, decided 30 Nov (DL-56, G3 CC-20; closes Q-P3-12).**

| Case | What happens | Where it shows |
|---|---|---|
| A test fails after the migration because the application behaves differently | The migration fails: exit code 4. The codemod or the polish loop has to restore the behaviour; the test is not touched | harness diff with the failing test ids |
| A test fails because it is tied to the old library's internals (it inspects fibers, layers, the old runtime, exit and cause shapes, the old test clock) | The deterministic pass rewrites what it has a rule for (TL-03). What is left is rewritten by the polish loop, so that the test checks the same application behaviour through the new API. Every such test is listed in the report (`testsRewritten`) for review | report section "Tests rewritten"; the loop's own diff (§8.5 rule 8) |
| Any test | Never weakened and never deleted to make the run pass: no removed assertion, no loosened matcher, no `skip`, no `todo`, no deleted file | fence of §8.5 rule 6; MR-10, MR-21 |
| A benchmark is worse after the migration | A warning in the report. It fails the run only when the user asked for gates (`--gate`, §7.5) | harness output |

How the two rules fit together. "Assertions unchanged" above is the rule for the deterministic pass and for every test that is not tied to internals. For a test that is, the polish loop may change the lines that call the old library, including an assertion on an old internal shape; it may not change what the test claims about the application. Who decides that a test is "tied to internals": the deterministic pass marks a test so when a rewritten sub-expression inside its assertions was an old-library API call. A test the loop wants to rewrite without that mark is a fence violation (Q-MIG-24).

### 7.3 Reproducibility

- Tool versions are pinned by the CLI's own lockfile and recorded: `@rslib/core` 1.1.0, `@rsbuild/core` 2.3.5, `@rstest/core` 0.12.6 (the harness's own tests), `tinybench` 6.2.5, `typescript` 7.0.2, `ts-morph` 28.0.0 (all verified today with `npm view`, all MIT or Apache-2.0).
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

Inventory (qualified uses of the old API, `grep` over `src/` and `test/`): 17 import lines, 182 uses of 56 distinct APIs. Against today's mapping table: 125 uses are mechanical or import-level (core mechanical 53, platform 49, not-needed 18, wire mechanical 5), 57 are guided (core 31, wire 20, cache 4, schedule 2), 0 manual. Under this design all 182 get a default: MG-01, MG-07, MG-11, MG-13 plus the import level; no out-of-scope area is used, so **no third-party package is added**; `effect` is removed, `@better-effect/kit` is added (subpaths `core`, `wire`, `cache`, `schedule`; DL-30), and `airlocks/lambda.ts` is generated from the inbound recipe R-17 (DL-05; before this pass the design added the package `adapter-lambda`).

Sites that exercise the new rules:

| Site | Old use (described) | Default | Rule |
|---|---|---|---|
| `src/handler.ts:67` | Map over targets with unbounded concurrency | `all(targets.map(…), { concurrency: 'unbounded' })` (option copied) | SP-01 |
| `src/delivery.ts:88` | Timeout with a fallback value | `timeoutAfterCleanup(sub, ms, { orElse })` (generated helper; `'deadline'` would give core `timeout`) | SP-04, D-03 a |
| `src/delivery.ts:156` | Retry once with a fixed spacing, then recover one tag | `recover(retry(sub, { times: 1, delay: RETRY_DELAY, retryOnError: () => true }), { RetryableOutcome: … })` (the old spacing is copied; nothing is added) | SP-05, DL-33 |
| `src/targets.ts:117`, `src/secrets.ts:25` | Caches with a TTL and a lookup function | `memo(op, { key, ttl, capacity })` (N-C08-01) | MG-11 |
| `src/handler.ts:160` | Managed runtime built from the merged layers | `wire({ … })` (lazy since DL-32: built on the first invocation and kept by the warm container, with no `lazy(() => …)` wrapper) and `lambdaHandler({ deps, handle })` from the generated `airlocks/lambda.ts` (recipe R-17); `src/index.ts` stays the only wiring file and keeps the `handler` export (QS-03) | MG-07, SP-14, DL-32, DL-05 |
| runner call sites in the entry and in the tests (not counted again in this pass: the R3 checkout is not in this workspace) | A promise-returning runner | entry: `run` + a kind check inside the Lambda recipe; tests: `expectOk(await run(…))` | SP-11, DL-27 |
| `src/metrics.ts` | A custom logger layer and six log calls | declared `deps.log` with the console logger the old code defined (its format is kept because the old code built it) | D-41 a |
| 3 synchronous runner sites | Synchronous evaluation of synchronous effects | plain functions (§2.6) | T-01 |

Indicative pre-baseline, measured today in this workspace (single run, **not** the harness, and on Node 22.23.5 although `engines` asks for 24, so not admissible as a result): `dist/lambda.mjs` (built 28 Nov) is 132 572 bytes minified (matches R3's 132.6 kB, R1 RISK-08) and 35 699 bytes with gzip level 9; Rstest: 6 test files, 30 tests, 30 passed; `tsc --noEmit --extendedDiagnostics` (5.9.3): Files 1 192, Types 17 011, Instantiations 28 812, Memory used 276 841 K, Check time 1.09 s, Total time 4.29 s. Machine: Linux 6.18 x64, 2 × Xeon at 2.10 GHz, 8 GiB.

Acceptance for the sample (QS-03 and G2 S2): `check` exit 0; same 30 test ids pass, assertions unchanged; Lambda wiring changed only in `src/index.ts` (plus the generated `airlocks/lambda.ts`); a second, half-migrated run (`--only src/delivery.ts`) passes the same tests through the bridge, and the bridge is gone after the full run (QG-03.4, §8.4); HM-02 to HM-07 recorded with Node 24 pinned; result published with the report. Q-API-codemod-03 (pilot replaces the heuristic counts by measured counts) is answered by this run.

## 8. Pipeline and CLI (`@better-effect/cli upgrade`)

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
  G --> H["generate airlocks/ (outbound and inbound), src/migrated/, src/policies.ts, deps wiring. On an incremental run also the bridge file, removed with the last file"]
  H --> I[package.json: add defaults or BYO packages, remove effect; install with the frozen lockfile updated]
  I --> J[type-check]
  J -->|errors| K[repair loop T-13: widen failures from diagnostics, max 5 rounds]
  K --> J
  J -->|still failing after 5| L[F2 at the failing sites, re-check]
  L -->|still failing, no polish or rounds used up| X3[report + exit 3]
  L -->|still failing, polish asked for| Q["harness polish loop (8.5): the user's AI harness fixes findings, bounded rounds"]
  Q --> J
  J -->|clean| M[check: lint preset migrate-from-effect + CK-02..CK-06]
  L -->|clean| M
  M -->|findings, no polish or rounds used up| X1[report + exit 1]
  M -->|findings, polish asked for| Q
  M --> N[after harness on the migrated worktree]
  N --> O[compare: tests equal, assertions unchanged, gates]
  O -->|tests differ| X4[report + exit 4]
  O -->|gate exceeded and --gate| X5[report + exit 5]
  O --> P[write report.md, report.json, harness.json] --> X0[exit 0]
```

### 8.2 CLI surface (`be upgrade`)

The tool is `@better-effect/cli` (DL-31). It has three commands: `init`, `upgrade`, `eject`. The migration is `upgrade`; the stages of §8.1 are flags of it. `be` is the working bin name (the product name is open; lint plan Q-LT-07). The three commands are decided; the stage flags below are this document's proposal (Q-MIG-14).

```text
be init                                              install @better-effect/kit, add the lint preset, write the agent files for the
                                                     detected or chosen AI harness, generate airlocks for detected libraries (§8.5);
                                                     detect the repository layout, the platform and React (§8.5, pass 4)
be upgrade  [--from effect@3|effect@4]               the whole pipeline (§8.1): bench before, migrate, check, optional polish, bench after
            [--config <file>] [--only <glob>] [--no-install] [--report-dir <dir>] [--semantics <key>=<value>]...
            [--before <ref>] [--after <ref>] [--gate] [--runs <n>] [--allow-node-mismatch]
            [--polish[=<harness>]] [--max-rounds <n>] harness polish loop after the deterministic pass (§8.5); off unless asked for
  one stage only:
            --write-config [--mode default|byo]      write be-migrate.config.ts (defaults spelled out)
            --plan [--json]                          dry run: sites, groups, outcomes, packages to add, files to generate
            --migrate                                rewrite in place, then type-check, repair and check (no harness)
            --check [--strict] [--incremental] [--json]   fail while any Effect import, dependency, config or pattern remains
            --bench                                  before/after harness only
            --explain <row-id | site-id | group-id>  print the default, its kind, decisions used, BYO key
            --report [--format md|json]              re-render the last report
be eject                                             better-effect back to plain async + Result (QG-04; not part of this document)
```

| Before this pass (`be-codemod`, package `@better-effect/codemod`) | Now (`@better-effect/cli`) |
|---|---|
| `init` | `be upgrade --write-config` (`be init` is the CLI's project set-up, a different thing) |
| `plan`, `migrate`, `check`, `bench`, `explain`, `report` | `be upgrade --plan`, `--migrate`, `--check`, `--bench`, `--explain`, `--report` |
| `verify` | `be upgrade` (the whole pipeline is the default) |

Phase 2 flags that change: `--guided todo|best-effort` and `--dry-run` are replaced by `--plan` (P-01). `--tsconfig` stays as an option of every stage (default `tsconfig.json`). `be upgrade` with a better-effect version instead of `effect@…` runs our own version codemods (QG-06); that use is outside this document.

### 8.3 Exit codes (all commands)

| Code | Meaning | Set by |
|---|---|---|
| 0 | Success: migrated, check clean, tests equal (and gates passed when `--gate`) | all |
| 1 | Check findings: Effect still present (after the polish loop, if one ran) | `--check`, `--migrate`, whole pipeline |
| 2 | Usage or configuration error (bad flag, invalid config, Effect-based BYO package, missing area under `strictByo`) | all |
| 3 | Type errors remain after the repair loop and F2 (and after the polish loop, if one ran) | `--migrate`, whole pipeline |
| 4 | Tests differ before/after, or an assertion changed (also when the polish loop changed one) | `--bench`, whole pipeline |
| 5 | A harness gate was exceeded (only with `--gate`) | `--bench`, whole pipeline |
| 6 | Not reproducible: dirty tree, no lockfile, Node does not satisfy `engines` | `--migrate`, `--bench`, whole pipeline |
| 7 | Internal error of the tool | all |

When several apply, the highest-priority code wins: 7, 2, 6, 3, 1, 4, 5, 0. Files are written atomically (S-codemod-02); on 3 the rewritten files stay in place so the compiler output can be read, and `git` restores them.

### 8.4 Incremental migration: the bridge (QG-03.4, DL-35, CC-20 rule 9)

A code base does not have to move in one step. `be upgrade --only <glob>` migrates one file or one folder, and the rest keeps running on the old library. Where a migrated file and a remaining file call each other, the run generates a **temporary bridge file in the user's repository**.

Rules (all from QG-03.4; the names are working names, Q-MIG-15):

1. **The bridge is user code.** It is generated at `src/migrated/effect-bridge.ts` (configurable, §4 `bridge.file`). It imports the project's own copy of the old library. No `@better-effect/*` package imports or depends on that library, now or during a migration (C-05); a test over every package manifest of ours checks it (MR-17).
2. **Two functions, one per direction.**
   | Working name | Direction | Used where | What crosses unchanged |
   |---|---|---|---|
   | `effectFromOp(op, deps)` | a migrated op, called from code that still uses the old library | a remaining file that yields or pipes the result | the value; a typed failure as the same error object; a defect as a defect with the original error; an interruption of the caller aborts the op's signal, and the caller waits for the op to finish |
   | `opFromEffect(effect, { errors })` | an effect of the old library, called from a migrated op with `await use(…)` | a migrated file | the value; a typed failure as the same error object, listed in the op's `errors`; a defect as a defect; an abort of the op's signal interrupts the effect, and the op waits until the interruption is complete |
   The second function is an inline airlock around "run this effect as a promise, with the signal passed through". It is the same pattern as SP-12, so the migrated side sees an ordinary op.
3. **Dependencies.** A migrated op gets its `deps` object from `wire`, built once. A remaining effect still gets its services from the project's existing layer set-up: the bridge takes the already-built runtime of the old library as an argument and builds nothing itself. During the transition a service can exist twice, once per world; the report lists every such service so the team can migrate providers before consumers.
4. **Order.** The plan (`--plan`) proposes leaf modules first: files that nothing un-migrated imports need no bridge call at all.
5. **Progress.** Every run writes `be-migration/progress.json` (`ProgressRecord`, §5.1): one state per file (`effect`, `mixed`, `migrated`), the bridge's call sites, and `done`. `be upgrade --check` prints it.
6. **Two gates.**
   - `be upgrade --check` stays strict: it fails (exit 1) while any import of the old library remains anywhere. This is the "done" gate of DL-24.
   - `be upgrade --check --incremental` is the gate for the commits in between. It passes when every file in state `migrated` is clean except for imports of the bridge, the project type-checks, and the bridge is the only module that imports both worlds. The lint preset `migrate-from-effect` is applied to migrated files only (the file list comes from `progress.json`).
7. **Tests and numbers.** The before/after harness (§7) runs on every incremental step with the same rule: the same tests pass, assertions unchanged (exit 4 otherwise). Size and cold-start gates are reported but do not fail an incremental step, because two libraries are loaded until the last step.
8. **Removal.** The run that migrates the last file rewrites the remaining bridge calls into direct `use(…)` calls, deletes the bridge file, removes the old library from `package.json`, and then the strict check applies (CK-10). Nobody has to remember to delete the bridge.

```mermaid
stateDiagram-v2
  [*] --> AllOld: project on the old library
  AllOld --> Mixed: incremental run on the first folder, bridge file generated
  Mixed --> Mixed: incremental run on the next folder, bridge and progress file updated
  Mixed --> Done: last file migrated, bridge calls rewritten, bridge file deleted, old dependency removed
  Done --> [*]: the strict check exits 0
  note right of Mixed
    gate is the incremental check
    tests pass through the bridge
  end note
```

Limits, stated so they are not found later:

- State that the old runtime keeps per fiber (context values set for one fiber, log annotations) does not cross the bridge. The codemod passes such values as explicit arguments where the type checker shows them, and lists the rest in the report.
- A resource opened on one side and closed on the other keeps its owner: the side that opened it closes it. The bridge never moves a finalizer across.
- Spans: the bridge passes the current span context through, so a trace stays one trace, provided both sides use the same OpenTelemetry set-up (DV-22).
- The bridge is generated per major version of the old library (3 or 4); its body is written by us against that library's public API, for the user's repository only. It is never published in a package of ours (clean room, ST-46).

### 8.5 `@better-effect/cli upgrade` and the harness polish loop (DL-31, CC-20 rule 10)

The codemod is no longer a package of its own. It is the engine of the `upgrade` command of `@better-effect/cli`, next to `init` and `eject`.

| Command | What it does for a migration |
|---|---|
| `be init` | Installs `@better-effect/kit`; adds the lint preset to the user's linter; detects or asks for the user's AI harness (Claude Code, Codex, Cursor, Gemini, …) and installs its agent files (AGENTS.md or CLAUDE.md, skills, an optional dev MCP config); generates airlocks for libraries it finds in `package.json` and checks that no airlock exists twice; detects the repository layout, the platform and React (table below). `upgrade` calls the same steps when they have not run |
| `be upgrade` | Order fixed by DL-31: (1) the **deterministic** engine, which is the pipeline of §8.1 up to the check; (2) **optionally** the harness polish loop; (3) the after-harness and the report |
| `be eject` | The way back to plain `async` functions and `Result` (QG-04). Not part of a migration |

**What `init` detects (pass 4; DL-42, DL-43, DL-45, DL-62).** It never asks. Each detection is printed with the evidence it used, and is written to the report, so a wrong guess is visible and can be overridden in the config.

| Detection | Evidence read | What `init` does | Decision |
|---|---|---|---|
| Repository layout: monorepo | `nx.json`; `pnpm-workspace.yaml`; `turbo.json`; a `workspaces` field in the root `package.json` | Puts airlocks and the `policies` module in **one user-owned workspace library** that the apps import (a proposed name is Q-MIG-25), and adds it to each app's dependencies | DL-43 |
| Repository layout: single app | none of the above | Puts airlocks in `airlocks/` and the policies in `src/policies.ts` | DL-43 |
| Policies module | whether one exists already at the location above | Generates it once: named retry policies (`network`, `database`) built on the named airlock constants; every generated airlock imports from it and none carries its own numbers. `better-effect check` runs jscpd to keep it that way | DL-42, lint plan Q-LT-19 |
| Platform without `AbortController` / `AbortSignal` (Fastly Compute, Akamai) | `fastly.toml` or `@fastly/js-compute` in `package.json`; an Akamai EdgeWorkers `bundle.json` | Adds `import '@better-effect/core/shim'` as the first import of the entry file. Core checks the platform features on first use and fails with a message that names the shim, so a missed detection is a clear error and not a silent gap | DL-62 |
| React with TanStack Query | `react` and `@tanstack/react-query` in `package.json` | Writes no hook. The agent guide and the migration use `run` inside the query's fetch function, with `unwrap` at that edge: `queryFn: async ({ signal }) => unwrap(await run(loadUser(id), deps, { signal }))` | DL-45 |
| React without TanStack Query | `react` only | Generates the hook recipe of about 15 lines (R-20): run on mount, abort on unmount, the four result kinds as state | DL-45 |
| Libraries with a ready recipe | `package.json` dependencies | Generates the matching airlocks (as before pass 4) | DL-05 |

For a migration, `upgrade` uses the same detections to place what it generates. Generated airlocks import their retry settings from the policies module and carry `retry: false` (SP-09), so the policy is there for the day the team turns retries on.

**What "automatic" means now.** Step 1 alone is the automatic migration of DL-24: it never asks, it involves no model, and the same input gives the same output. The polish loop does not change that claim and is not needed for it. It exists for what step 1 leaves behind: lint and check findings in the user's own code that no rule of ours can rewrite safely, and type errors the repair loop could not fix (the cases that used to end with exit 1 or 3 and a person).

**The loop.**

```mermaid
flowchart TD
  A["deterministic pass finished. Its result is committed or stashed as gitBeforePolish"] --> B{"findings or type errors left?"}
  B -->|no| Z["after-harness and report"]
  B -->|yes, polish not asked for| X["report and exit 1 or 3, as before"]
  B -->|yes, polish asked for| C{"harness found?"}
  C -->|no| X
  C -->|yes| D["write the prompt file: the next batch of about 10 findings as JSON lines, the number left, the fix text of each rule, the fences"]
  D --> E["launch the harness headless with the prompt file"]
  E --> F["run the type check, the lint preset migrate-from-effect and the check"]
  F --> G{"zero findings?"}
  G -->|yes| H["fence checks: assertions unchanged, no new disable comment without a reason, no Effect-based package"]
  G -->|no, rounds left and findings went down: commit the batch| D
  G -->|no, rounds used up or no progress| X
  H -->|pass| Z
  H -->|fail| Y["revert to gitBeforePolish, then report and exit 4 or 1"]
```

Rules of the loop:

1. **Opt-in.** It runs with `--polish` or `polish.harness` in the config. Without it, `upgrade` behaves exactly as §8.1 without node Q. Whether it should be on when a harness is detected is open (Q-MIG-16).
2. **The user's own harness.** The CLI detects it from the agent files and binaries present, or takes `--polish=<harness>`. It is launched headless with a prompt file (DL-31 gives the example of Claude Code's print mode with a prompt file). We ship no model and call no model API ourselves.
3. **Versioned prompt files.** One prompt template per harness, versioned with the agent guide (QG-00). The file the run wrote, and its hash, are in the report (`PolishResult`, §5.1).
4. **The loop condition is the check, not the model's word.** After every round the CLI itself runs the type check, the lint preset and `--check`. "Done" is zero findings, counted by us.
5. **Bounded.** At most `MIGRATION_DEFAULTS.polishMaxRounds` rounds (5, a named default, CC-15), and it stops early when a round does not lower the number of findings. With batches of 10 (rule 10), five rounds cover 50 findings; whether the bound should count batches, or grow with the number of findings, is Q-MIG-26.
6. **Fences**, each a check the CLI runs after the loop:
   - no test assertion changed (the check of §7.2, run again; a violation is exit 4);
   - no new lint disable comment without a reason, and no rule switched off in the lint config;
   - no package added that is Effect-based or fails the licence rule (CK-02, MR-08);
   - no edit under `be-migration/`;
   - every file the loop changed is listed per round in the report.
   When a fence fails, the working tree goes back to `gitBeforePolish` and the run ends with the exit code of the deterministic result (or 4 for a changed assertion).
7. **Never asks.** A missing harness, a harness that fails to start and a loop that runs out of rounds all end the same way as before DL-31: a report and an exit code.
8. **Two diffs.** The deterministic result is recorded before the first round, so a reviewer can read "what the codemod did" and "what the harness did" separately. Only the first is reproducible; the report says which harness and version produced the second.
9. **Scope of the loop.** It may edit only files with a finding or a type error, plus files those files import from the project. Whether it may also touch fallback sites and low-confidence sites that have no finding is open (Q-MIG-16); today it may not.
10. **Batches (decided 30 Nov, DL-49).** A round does not get every finding. The CLI runs `better-effect check --format=agent --preset migrate-from-effect`, which prints the first `CHECK_DEFAULTS.agentBatchSize` findings (10, a named default) in a stable order and the number left. The harness fixes that batch; the CLI checks, commits the batch as one commit, and takes the next. Each commit is small enough to review and to revert alone, and a fence failure throws away one batch, not the whole loop.
11. **Tests tied to the old library's internals (decided 30 Nov, DL-56).** The loop may rewrite them, under the test policy of §7.2, and each is listed in the report. It never weakens or deletes a test.

## 9. New primitives and defaults the API specs need (for later propagation)

| Id | Item | Package | New? | Touches |
|---|---|---|---|---|
| P-01 | The upgrade engine of `@better-effect/cli` (DL-31; was the separate package): `migrate()` options: `mode`, `config`, `semantics`, `bridge`, `polish`; stages `plan`, `check`, `bench`, `explain` and the whole pipeline as the default (§8.2); `SiteRecord`/`SiteOutcome` replace `TodoSite`/`Classification` for sites; no TODO comments; `defineMigration`, `MigrationConfig`, `AreaContracts`, `MigrationReport`, `HarnessResult`, `ProgressRecord`, `PolishResult` types; exit codes §8.3 | `@better-effect/cli` | NEW (changes `codemod.d.ts`, `codemod.md` §2, §4, S-codemod-05, S-codemod-07; the phase 2 codemod spec becomes the CLI's engine spec) | Q-API-codemod-02 (answer changes: no TODO, repair loop then F2), Q-API-codemod-03, Q-API-codemod-04, D-60 |
| P-02 | `airlock({ classify, transient })`, also in its inline form with a classifier only (DL-29), which replaces `fromPromise` | `@better-effect/core` | NEW in `phase2/api` (voice-decided name) | D-14, D-57, Q-C29-01, Q-C29-02, Q-MIG-02, Q-MIG-12 |
| P-03 | `scope(fn, { onExit: 'abort' \| 'join', abandonAfter })` and the defect `AbandonedWork` | `@better-effect/core` | NEW in `phase2/api` (voice-decided) | Q-API-core-04 re-decided 29 Nov evening: abort (DL-28); lint `explicit-scope-exit`; D-38, Q-C08-04 |
| P-04 | `pushSource(setup, { capacity, overflow })`: a push-based source (emitter or callback) as an async iterable, with the overflow rules of `buffer` | `@better-effect/stream` | NEW (name to confirm, Q-MIG-04) | D-06, D-45, Q-C30-02 |
| P-05 | `yieldNow()` (voice QG-10 §5), used by migrated tight loops that the old runtime yielded in | `@better-effect/core` | NEW in `phase2/api` (voice-decided) | D-61, Q-B-coreconc03-09, Q-API-core-11 |
| P-06 | `timeoutAfterCleanup` stays a generated helper, not an export (SP-04) | CLI template | default | D-03, Q-API-core-06, Q-MIG-01 |
| P-07 | `UnknownFailure` stays generated per project (`airlocks/unknown.ts`), not an export | CLI template | default | D-30, Q-API-codemod-02, Q-MIG-05 |
| P-08 | Preset `configs["migrate-from-effect"]` and rules `no-effect-import`, `no-effect-data-shape`, `no-duration-string` (plus voice rules `no-generator-ops`, `no-pipe-chains`, `no-raw-throwing-call`, `forward-signal`, `no-unsafe-transient`, and from the evening review `explicit-scope-exit`, `no-instant-network-retry`) | `@better-effect/lint` | NEW (changes `lint.d.ts` `RuleName`, `configs`) | D-37, Q-API-lint-02 |
| P-09 | Default `log` dep: generated console-compatible logger with `child` | CLI template | default | D-41, Q-C09-06, Q-MIG-08 |
| P-10 | Airlock template catalogue: Postgres, MySQL, SQLite (voice), SQL Server, libSQL, ClickHouse, `fetch` (`FetchFailed`), file system (`FsError`), process (`CommandFailed`), sockets (C30 tags), AI (`toAiFailure`), MCP (`toMcpFailure`), unknown (`UnknownFailure`). Added by DL-05, the inbound templates R-12 to R-19 of `phase3/recipes-plan.md` §2.11: HTTP route with Hono, HTTP route with Fastify, RPC procedure, process main, Workers handlers, Lambda handler, AI tools, MCP server | CLI templates + agent guide | NEW | D-57, D-58, Q-C09-03, Q-C30-01, Q-C29-02 |
| P-11 | F3 shim catalogue: re-entrant lock, consistent-hash ring, single-node entity registry, event log over SQL, pool over `semaphore`, SSE formatter, dialect shims for `bun:sqlite`, libSQL, SQLite WASM; added 29 Nov evening: the query-function helper of OS-12 and the abort-aware wait of SP-13 (Q-MIG-13) | CLI templates | NEW | D-46, D-47, Q-C10-02, Q-C36-01 |
| P-12 | `HARNESS_DEFAULTS` and `MIGRATION_DEFAULTS` named constants (CC-15), including `polishMaxRounds` | `@better-effect/cli` | NEW | Q-P05-01 (benchmark publication), QS-10 |
| P-13 | Ledger fixes: FIX-MIG-01 (`Effect#race` → `any`), FIX-MIG-02 (`Effect#forEach` and `Effect#all` default sequential: target must say `concurrency: 1` when no option is given), FIX-MIG-03 (`Effect#forkChild` → `onExit: 'abort'`, today "joined or aborted"): obsolete as a semantic fix since DL-28, because abort is the default; the ledger target still has to state `onExit: 'abort'` for `explicit-scope-exit`. Added 29 Nov evening, applied to the ledgers by the ledger area of this pass: FIX-MIG-04 (targets naming `runOrThrow` → `run` + `expectOk` or a kind check), FIX-MIG-05 (targets naming `fromPromise` → inline airlock without `transient`), FIX-MIG-06 (our `deferred` → `Promise.withResolvers()`), FIX-MIG-07 (`lazy(() => wire(…))` → `wire(…)`), FIX-MIG-08 (package that depends on a library imports → recipe names; ledger label: Q-P3-18) | ledger (C08 and others) | fix | D-04, D-61, Q-B-coreconc01-11, Q-API-core-04 (re-decided: abort), DL-27, DL-29, DL-32, DL-34, DL-05 |
| P-14 | `settle` (exists), `allSettled`, `shield`, `keyed`, `lazy`, `memo`, `batch`, `gate`, `topic`, `semaphore({ partition })`, `fallback`: used as defaults, no change | existing | — | D-02, D-38, D-40, D-49 |
| P-15 | `runMain`, `lambdaHandler`, `opRoute`, `opHandler`, `clientOps`, `opTool`, `toAiFailure`, `toMcpFailure`: **generated recipe functions** in the user's `airlocks/` folder (DL-05). No package exports them | CLI templates + agent guide | moved 29 Nov evening | D-25, D-54, D-56, D-58, `phase3/recipes-plan.md` §2 |
| P-16 | Bridge templates, one per major version of the old library, and `ProgressRecord` (§8.4) | CLI templates | NEW 29 Nov evening | QG-03.4, DL-35, Q-MIG-15 |
| P-17 | Polish prompt templates, one per harness, versioned with the agent guide; `PolishOptions`, `PolishResult` (§8.5) | `@better-effect/cli` + agent guide | NEW 29 Nov evening | DL-31, QG-00, Q-MIG-16 |
| P-18 | Removed and never written by the migration: `runOrThrow` (DL-27), `fromPromise` (DL-29), `deferred` (DL-34), the package `@better-effect/codemod` (DL-31), every `@better-effect/adapter-*` package (DL-05) | — | removed 29 Nov evening | MR-15 |
| P-19 | `unwrap(result)` (DL-62); `idempotent(op)` (DL-48); `any` next to `race` (DL-59); the airlock option `retry: false` and the named constants of its default (DL-54); the `wire` options `eager` and `retryFailedBuild` (DL-61); `NamedError` setting a literal `name` (DL-58); `op<Spec>('name')` (DL-50); the field `errors` on a result (DL-46) | `@better-effect/core`, `wire` | decided 30 Nov; written into `phase2/api` by the API area of pass 4 | SP-01, SP-02, SP-09, SP-11, SP-14 to SP-17 |
| P-20 | `init` detections and templates: workspace-library or folder placement, the `policies` module, the shim import, the React hook recipe (§8.5) | CLI templates + agent guide | NEW 30 Nov | DL-42, DL-43, DL-45, DL-62 |
| P-21 | Report fields `markedIdempotent` and `testsRewritten` (§5.1); `Semantics.race` and `Semantics.failedBuild` (§4) | `@better-effect/cli` | NEW 30 Nov | SP-17, §7.2, DL-56 |
| P-22 | Removed and never written by the migration since pass 4: `_tag` on our errors (DL-58), the two-shape result and `OpFailure` (DL-62), the field name `suppressed` (DL-46), `onExit` on the process-main recipe (DL-55), `transient: []` as the way to switch retries off (DL-54) | — | removed 30 Nov | MR-22 |

## 10. Residual risks and open questions

### 10.1 Residual risks

| Id | Risk | Mitigation |
|---|---|---|
| R-01 | A type error the repair loop cannot fix, or a test that behaves differently, still needs a person. The migration does not ask; it exits 3 or 4 with a report | Repair loop, F2, harness diff with the failing test ids; measured on R3 first |
| R-02 | Low-confidence groups (1 045 rows: RPC contracts, AI part types, MCP types, protobuf, workflows/cluster, chat, UI state, event log) change wire formats or library behaviour at the edges | Harness tests; contract tests of old clients against the new server (MG-25) |
| R-03 | Multi-node cluster sharding and remote event-log sync are not reproduced by default (F3 single node) | Report entry per site; BYO `areas.workflow` / `areas.event-log` |
| R-04 | Generated helpers (`src/migrated/`) are code the user now owns | One file per helper, fixture-tested in the CLI repository; lint `suggest-extract` treats them as named policies |
| R-05 | Phase 2 heuristics (classification) were not measured; the confidence tiers here are per group, not per site | R3 pilot, then one real project (Q-API-codemod-03) |
| R-06 | `ts-morph` 28 bundles its own compiler, not TypeScript 7 (Q-API-codemod-01) | Files it cannot parse are reported and left untouched (exit 3 if they import Effect) |
| R-07 | Recommended R5 answers may change | Tables regenerate from the ledger (D-60); the codemod needs no release |
| R-08 | Old durable state (workflow history, migration tables) is not converted beyond TL-02's adoption migration | Report entry; fresh-start note for workflows |
| R-09 | Two libraries run side by side while a migration is incremental: bundle size and cold start are worse until the last step, and a service can exist once per world (§8.4) | Leaf-first order from the plan; size and cold-start gates report only during incremental steps; the report lists doubled services |
| R-10 | The polish loop is not reproducible, and a harness can "fix" a finding by weakening code | Opt-in; fences checked by the CLI (§8.5 rule 6); the deterministic diff is kept apart; the report names harness, version and prompt hash |
| R-13 | New 30 Nov. Serialised errors change shape: the old objects had a `_tag` key, ours have `name` (SP-16). A log pipeline, an API client or a stored record that reads `_tag` would break silently | Generated wire encoders keep `_tag` (D-24); every other site that serialises a whole error is a semantic note in the report; the harness compares response bodies of the fixtures; Q-MIG-21 |
| R-14 | New 30 Nov. An `idempotent` mark written by the codemod claims something nobody checked (SP-17) | The mark is added only where the old code already retried; every mark is in the report; the agent guide tells the reviewer to confirm it or add an idempotency key; Q-MIG-20 |
| R-15 | New 30 Nov. "Tied to the old library's internals" is a judgement, and the polish loop could use it as a door to rewrite a test that found a real change | The deterministic pass sets the mark, not the loop (§7.2); a rewritten test is listed with its reason; the loop's diff is read apart; Q-MIG-24 |
| R-16 | New 30 Nov. `init` guesses the layout and the platform from files. A wrong guess puts airlocks in the wrong place or leaves the shim out | Evidence is printed and recorded; the config overrides it; a missing shim fails on first use with a message that names it (DL-62) |
| R-11 | **Closed 30 Nov (DL-54, DL-59): the three defaults are decided, and the migration writes Effect's behaviour at each (DL-56).** Was: Three defaults are being re-checked for Effect parity and may flip: the `all` default (DV-10), `race` (DV-11), airlock transient retry (DV-14) | The migration writes the old behaviour out at each of them (SP-01, SP-02, SP-09), so migrated code is the same under either outcome; only the mapping table and the `--modernize` step (Q-MIG-09) would change |
| R-12 | Generated recipes are user-owned copies and age with the library they wrap (driver error codes, handler signatures) | Each generated file carries the recipe id and the versions it was tested against (CC-16, Q-P3-21); `be init` reports an `airlocks/` file that differs from the current recipe |

### 10.2 New open questions (Q-MIG, all with a recommended answer used as the default)

| Id | Question | Recommended (used) | Otherwise |
|---|---|---|---|
| Q-MIG-01 | Preserve old defaults that differ from ours (sequential collections, race = first success, timeout waits for cleanup), or adopt better-effect defaults during migration? Fork abort on parent exit left this list on 29 Nov evening: it is our default too (DL-28). | Preserve (SP-01, SP-02, SP-04); idiomatic changes are a later opt-in step. Confirmed in principle by QG-15 and CC-20 rule 11 (the rewrite writes the Effect behaviour out explicitly) | Adopt ours and list every changed site as a semantic note |
| Q-MIG-02 | **Closed by DL-05 (29 Nov).** Where do `transaction` and the classifier live? | In the generated SQL airlock (`airlocks/sql.ts`); D-57's helper names reused. This is now the rule | (excluded by DL-05: importing them from packages of ours for Kysely and Drizzle) |
| Q-MIG-03 | Default SQL library: Kysely or Drizzle? | Kysely: the old tagged-template queries map 1:1 to its `sql` tag; Drizzle only for D1 and Durable Objects | Drizzle everywhere (table-first, D-34) |
| Q-MIG-04 | Name of the push-source helper | `pushSource` | `fromEmitter`, `fromCallback` |
| Q-MIG-05 | Untyped failures: `UnknownFailure` (typed) or defect? | `UnknownFailure` (nothing becomes a crash that was handled before) | Defect (smaller error unions) |
| Q-MIG-06 | **Closed by DL-05 (29 Nov).** Does the AI integration stay a package or become an airlock template? | Airlock template + recipe (`airlocks/ai.ts`, `airlocks/ai-tools.ts`); the earlier recommendation "stays a package" is void | (excluded by DL-05: a package) |
| Q-MIG-07 | Transitive Effect dependencies (a third-party package built on it): warning or error? | Warning; error with `--strict` | Always error |
| Q-MIG-08 | Logger default when the old code used the built-in logger | Generated console-compatible JSON logger in `deps.log` | OpenTelemetry Logs |
| Q-MIG-09 | A later `be upgrade --modernize` stage that turns preserved defaults into idiomatic ones (drop `concurrency: 1` where safe, replace `timeoutAfterCleanup`)? | Yes, after the pilot. DV-10, DV-11 and DV-14 are decided since 30 Nov (DL-54, DL-59), so the stage may offer them: drop `concurrency: 1` where order does not matter, remove `retry: false` airlock by airlock, remove `retryFailedBuild: false`, add `eager: true` to server entries. Each is a behaviour change the user asks for, never part of `upgrade` | No |
| Q-MIG-10 | Workflows and cluster default: DBOS, or a report-only fallback? | `@dbos-inc/dbos-sdk` 5.7.0 (MIT) | Report-only F3 |
| Q-MIG-11 | Harness gate thresholds (§7.5) | As listed (from G6) | Per project |
| Q-MIG-12 | New 29 Nov evening. The old "rejection is a defect" promise helper has no error mapper. How does an inline airlock say "a rejection here is a defect"? | `classify` rethrows what it was given (`classify: (error) => { throw error; }`), so the rejection stays a defect and lint `no-raw-throwing-call` is satisfied | A bare `await call(signal)` in the op body with a justified lint exception; or a named helper in core |
| Q-MIG-13 | New 29 Nov evening. `Promise.withResolvers()` has no abort-aware wait. Where does "wait for this promise, stop when the run is aborted" come from for migrated settle-once holders (SP-13)? | A generated platform-only helper in `src/migrated/` (kind d) | An export of core or `sync`, if the API review finds the need outside migration too |
| Q-MIG-14 | New 29 Nov evening. DL-31 decides three commands. Are the migration stages flags of `upgrade` (§8.2), and is the config writer `--write-config`? | Flags, as in §8.2; the bin name `be` is a working name | Sub-commands (`be upgrade plan`), or a fourth command `be check` shared with the lint plan (Q-LT-07) |
| Q-MIG-15 | New 29 Nov evening. Bridge details (§8.4): the names `effectFromOp` and `opFromEffect`, the file location, and the in-between gate `--check --incremental`. | As written in §8.4 | Other names; or no in-between gate (the strict check only, failing until the end) |
| Q-MIG-16 | New 29 Nov evening. Polish loop (§8.5): opt-in, or on whenever a harness is detected? Five rounds? May it touch fallback and low-confidence sites that have no finding? | Opt-in; 5 rounds; findings and type errors only | On by default outside CI; more rounds; a second "review low-confidence sites" mode |
| Q-MIG-17 | From `phase3/recipes-plan.md` §4 (proposal there, no id). Split the report target kind `"airlock"` into `"airlock-outbound"` and `"airlock-inbound"`? | Not split in this pass (the type in §5.1 is unchanged). Recommended: split, so the report says which direction was generated | Keep one kind |
| Q-MIG-18 | New 29 Nov evening. D1 DL-34 names `lru-cache` as a fine alternative through an airlock; `lru-cache` 11.5.4 is BlueOak-1.0.0, which the project's licence rule excludes (§3). Which holds? | **Closed 30 Nov (DL-62, Q-P3-37): the exclusion holds. `lru-cache` is dropped; the docs suggest `quick-lru`** (8.0.0, MIT, Node ≥ 22, no dependencies; checked again 30 Nov with `npm view`). Was: Keep the exclusion; name a permissive alternative in the docs after an `npm view` check | Allow BlueOak for packages we only mention and never add |
| ~~Q-MIG-20~~ | New in pass 4 (DV-38 says "Q-MIG open"). The codemod marks an op `idempotent` where the old code retried it (SP-17). Is that the rule? What exactly triggers a mark (the core spec draft says `retry` needs it when the op can fail with `TimeoutError`), where is the list shown, and does a mark the codemod wrote look different from one a person wrote? | **Closed 1 Dec (DL-96):** mark `idempotent` only where the compiler demands it and the old code retried; each mark gets a line comment and the report entry "marked idempotent, not proven" | — |
| ~~Q-MIG-21~~ | New in pass 4. Serialised errors (SP-16). Does an error made by `NamedError` put `name` into `JSON.stringify` output? For a migrated application, do the generated wire encoders keep the key `_tag` for old clients? What do new applications put on the wire (D-24 option a says `_tag`)? | **Closed 1 Dec (DL-96, DL-115):** migrated apps keep `_tag` on the wire (codemod mapping at the edge, `@deprecated`, `name` inside code); new apps use `name`; the `toJSON` shape is in the core spec | — |
| ~~Q-MIG-22~~ | New in pass 4. `unwrap` at an edge that relied on a rejection (SP-11): for a defect and for an abort, does `unwrap` throw the same object the old rejecting runner rejected with (the original error; the abort reason)? An enclosing `catch` that inspects the error depends on it. | **Closed 1 Dec (DL-96):** `unwrap` throws the original error object for failure and defect, and the signal's reason for abort (like a rejected `fetch`) | — |
| ~~Q-MIG-23~~ | New in pass 4. Naming at definition (SP-15) gives every migrated op a span, where the old code had spans only where it asked for them. With tracing on, the trace gets larger. Is that inside "behaviour never changes"? | **Closed 1 Dec (DL-96):** more spans after migration is an observability change, noted once in the report | — |
| ~~Q-MIG-24~~ | New in pass 4. Test policy (§7.2): who decides that a test is "tied to the old library's internals", and may the polish loop change an assertion in such a test? | **Closed 1 Dec (DL-96):** the polish loop rewrites only codemod-marked tests, listed in `testsRewritten`, for the initial migration off Effect only; later runs and the adopt path: Q-MIG-27 | — |
| ~~Q-MIG-25~~ | New in pass 4. Monorepo placement (DL-43): the name and path of the user-owned workspace library for airlocks and policies, and what `init` does when one app of the monorepo is on Fastly and another on Node (one shim import per entry?). Also met here and not ours to decide: `be eject` goes "back to plain async + Result" (QG-04), and the two-shape result is removed (DL-62), so the eject target type needs a new sentence in the eject spec. | **Closed 1 Dec (DL-96):** `libs/airlocks` or `packages/airlocks` as `@scope/airlocks` with the policies module; one shim import per entry file on Fastly / Akamai | — |
| ~~Q-MIG-26~~ | New in pass 4. The polish loop takes batches of 10 (DL-49) and has a bound of 5 rounds (Q-MIG-16). Is a round one batch? Then five rounds fix at most 50 findings. | **Closed 1 Dec (DL-96):** no batch cap; one commit per batch; stop after 3 batches without progress | — |
| Q-MIG-27 | New 1 Dec (DL-96 left it open). Which tests may the polish loop rewrite on later runs, and on the adopt path (plain TypeScript → better-effect)? | Only tests the user marks for rewrite; none by default on the adopt path | Same rule as the initial migration (codemod-marked tests only) |
| Q-MIG-19 | New 29 Nov evening. Our `retry` requires a bound (`times` is a finite number, CC-06). What does the migration write for an old retry that has no count and no schedule, if that retry keeps trying without limit? (To verify in the reference clone; `phase3/effect-deviations.md` DV-15 lists retry as matched and does not mention the bound.) | A generated loop policy in `src/policies.ts` that keeps the old behaviour, plus a report note and the lint warning | Write our default `times` and report a behaviour change; or record a deviation row |

## 11. Meta-rule: every migration rule has an ID and a named check

| Rule | Statement | Check |
|---|---|---|
| MR-01 | No Effect import remains | lint `no-effect-import` + `check` CK-01 |
| MR-02 | No Effect dependency remains | `check` CK-02, CK-03 (`--strict`) |
| MR-03 | No Effect reference in tool configs | `check` CK-04 |
| MR-04 | No old data shapes or duration strings | lint `no-effect-data-shape`, `no-duration-string` |
| MR-05 | Migration is idempotent | test (S-codemod-01 property test) |
| MR-06 | Per-file atomic writes | test (S-codemod-02) |
| MR-07 | SP-01 to SP-17 preserved | test (one fixture per rule) |
| MR-08 | Every added package is permissive, maintained, not Effect-based | test (registry check in CI of the CLI) + `check` report |
| MR-09 | Every airlock has an explicit error union matching `classify` | compiler (CK-06) |
| MR-10 | Tests pass the same and assertions are unchanged | harness HM-01, §7.2 |
| MR-11 | No TODO comments are written | test (grep over fixture output) |
| MR-12 | Every site is in the report with row id and confidence | test (report schema validation) |
| MR-13 | Harness output carries machine and tool versions | test (schema) |
| MR-14 | Agent guide has the migration section | manual review (docs checklist) |
| MR-15 | No removed export is written: `runOrThrow`, `fromPromise`, `deferred`; no import from `@better-effect/codemod` or `@better-effect/adapter-*` | compiler (the names do not exist) + test (grep over fixture output); `check` CK-12 |
| MR-16 | Every `scope` the migration emits states `onExit` | lint `explicit-scope-exit` on fixture output; `check` CK-11 |
| MR-17 | The bridge is user code: no `@better-effect/*` manifest lists the old library, and the bridge is gone at the end | test (manifest scan of our packages) + `check` CK-10 |
| MR-18 | The polish loop changes no assertion, adds no unreasoned disable, and lists every file it changed | test (fence fixtures) + harness §7.2 run after the loop |
| MR-19 | The report lists the deviation rows each site touched | test (report schema validation, `deviations` fields) |
| MR-20 | Generated inbound airlocks at hard-deadline edges pass `abandonAfter` | lint `bound-hard-deadlines` on fixture output; `check` CK-09 |
| MR-21 | The general rule (DL-56): for every deviation row of kind "behaviour", the migrated fixture behaves as the old one | test (one before/after fixture per deviation row: DV-10, DV-11, DV-14, DV-34) + `check` CK-16; the deviations table names the same fixtures |
| MR-22 | No retired spelling is written: `_tag` on our errors, `suppressed`, `OpFailure`, a two-shape result check, `onExit` on the process-main recipe, `transient: []` to switch retries off | test (grep over fixture output) + lint `no-underscore-tag`; `check` CK-14 |
| MR-23 | Every op the migration emits is named, and `unwrap` is emitted only at edges | lint `name-your-ops`, `unwrap-at-edges` on fixture output; `check` CK-13, CK-15 |
| MR-24 | Every `idempotent` mark and every rewritten test is in the report | test (report schema validation) + `check` CK-18 |
| MR-25 | No test is weakened or deleted; a worse benchmark is a warning | fence fixtures (§8.5 rule 6: removed assertion, loosened matcher, `skip`, deleted file); harness gate test |
| MR-26 | `init` detections are deterministic and recorded with their evidence | test (fixture repositories: Nx, pnpm workspaces, Turborepo, single app, Fastly, Akamai, React with and without TanStack Query) |

## Self-check

- Pass 4 (30 Nov): `node phase3/scripts-pass4/a4/run-all.mjs` rebuilds this document from the backup taken at the start of the pass, re-runs the recount of §0.2 with `--check-doc`, rebuilds and type-checks `phase3/scripts-mig/doc-types.ts`, and runs the checks. The three script lines below describe the h5 state; the pass 1 recount script itself can no longer run (its inputs were not archived) and its saved result is read instead.
- Counts reproduce with `node phase3/scripts-mig/rows.mjs && node phase3/scripts-mig/groups.mjs && node phase3/scripts-mig/oos.mjs` (ledger state of 29 Nov: mapped 2 082 = 860 + 807 + 415; open 343; out-of-scope 2 637; tooling 328; import-level 2 874 + 3 381 + 1 494).
- Recount of the propagation pass: `node phase3/scripts-prop/lint-migration-g8/recount-migration.mjs --check-doc` reads the h5 ledger from the pristine copy, so it does not move while the ledgers are being re-spelled, and fails when a number in this document differs from its count.
- Confidence totals after the pass: H 1 161 + 95 + 7 746 = 9 002; M 634 + 343 + 1 784 + 328 + 3 = 3 092; L 287 + 758 = 1 045; sum 13 139. Before the pass: H 1 191 + 95 + 7 749 = 9 035; M 604 + 343 + 1 784 + 328 = 3 059; L 1 045.
- Retired names: `runOrThrow`, `fromPromise`, `deferred`, `@better-effect/codemod`, `be-codemod` and `@better-effect/adapter-*` appear in this document only in sentences that say they were removed, renamed or replaced (checked by `phase3/scripts-prop/lint-migration-g8/check.mjs`).
- Every package in §3 was checked today with `npm view` (version, licence, version date, deprecation, no `effect`/`@effect/*` in dependencies or peers).
- The TypeScript blocks of §4, §5.1 and §7.6 type-check together with `tsc --strict --erasableSyntaxOnly` (`phase3/scripts-mig/doc-types.ts`, rebuilt from this document by `phase3/scripts-prop/lint-migration-g8/extract-doc-types.mjs`; compiler versions used in this pass are in that folder's `report.md`).
- No file under `phase2/` was edited. No upstream code or doc text is quoted. The bridge (§8.4) is described by its behaviour only; this document contains none of its body.

## 12. Best practices and caveats (to discuss)

1. Run `be upgrade` on a clean branch; read the report's "Fallbacks" and "low confidence" sections before merging. Source type: our analysis (§1.5, §1.3).
2. Keep the preserved defaults until the tests are green, then modernize in a separate change (Q-MIG-09). Source type: design rule (QS-03 behaviour unchanged; QG-10 correctness floor).
3. Treat the harness as part of the migration, not an extra: a migration without the before run cannot prove "tests pass the same". Source type: user decision (QG-03 part 3, voice 29 Nov).
4. Do not let an agent edit test assertions to make a migration pass; the harness checks it (MR-10). Source type: our analysis.
5. Leave migrated airlocks with `retry: false` until each call is known safe to repeat; then delete that line airlock by airlock, so the shared policy applies (lint `no-unsafe-transient` checks the `transient` list). Source type: user decision (DL-54, DL-56) + QG-10 §7.
6. Prefer BYO only for areas where the team already has a library; mixed stacks double the dependency surface. Source type: our analysis.
7. Pin Node to the `engines` range in CI before measuring; the indicative R3 numbers above were taken on Node 22 and are not admissible. Source type: measured in this workspace.
8. `graphology` (last published 2025-01), `big.js` (2025-04), `fraction.js` (2025-08) are stable but slow-moving; re-verify at each CLI release. Source type: `npm view`, 29 Nov 2026.
9. Low-confidence groups touch wire formats (RPC, AI parts, protobuf); run the old clients' contract tests against the migrated server. Source type: our analysis (MG-25, D-24).
10. The ledger's row for the old race maps to our `race`, which has different winner semantics; fix the ledger (FIX-MIG-01) before generating the table. Source type: upstream behaviour read in the reference clone, compared with D-04 a.
11. Confidence tiers are per group; the R3 pilot and one more project should replace them with per-site measurements (Q-API-codemod-03). Source type: R5 D-64 (recommended).
12. Keep the life of the bridge short: migrate leaf modules first, providers before consumers, and do not build new features on bridge calls. Source type: industry practice (strangler fig, parallel change; Zephyr PT-07) plus our analysis of §8.4.
13. Review the polish loop's diff apart from the codemod's diff, and treat it like a pull request from a colleague: the loop is bounded and fenced, but it is not reproducible. Source type: user decision (DL-31) plus our analysis.
14. The three re-checked defaults are decided (`all`, `race`, airlock transient retry: DL-54, DL-59). Modernizing them is now possible, but each removal of an explicit option is a behaviour change: do it one option at a time, with the tests green before and after. Source type: user decision (DL-56, DL-59) plus our analysis.
15. A generated recipe is the user's code from the first commit. Read `airlocks/main.ts` and the handler recipes once after the migration: exit codes, shutdown order and the defect report to the platform's error channel are behaviour the team now owns (D-25 is open). Source type: `phase3/recipes-plan.md` BP-05 (own analysis), DL-05.
16. "Never throws" changes what an unhandled error looks like at an edge: nothing rejects, so a forgotten kind check is silent. Keep `no-ignored-outcome` and `no-floating-op` at error during and after the migration. Source type: our analysis of DL-27; lint plan Q-LT-13.
17. "Automated 100 %" counts rows with a written default. Do not quote it as a success rate before the R3 pilot has run; quote the pilot's site outcomes instead. Source type: own analysis of the recount (§0.2); measured: nothing yet.
18. Read the "Marked idempotent, not proven" list before turning any retry policy on. The codemod only copied the old code's willingness to repeat a call. Source type: user decision (DL-48) plus our analysis of SP-17.
19. Search logs, dashboards and API clients for `_tag` before merging a migration. The codemod keeps `_tag` on generated wire encoders, but it cannot see a log query or a client in another repository. Source type: own analysis of DL-58 (SP-16, R-13).
20. Let the polish loop commit one batch at a time and review the commits in order. A batch of ten that went wrong is cheap to revert; one large diff is not. Source type: user decision (DL-49) plus industry practice (small reviewable changes).
21. A test rewritten by the polish loop needs the same review as production code: check that it still fails when the behaviour it guards is broken. Source type: user decision (DL-56) plus industry practice (mutation check of a changed test).
22. Check what `init` detected before the first commit. The evidence is printed; a monorepo with an unusual layout or an edge platform behind a custom build is where the guess fails. Source type: own analysis of DL-43 and DL-62.
23. Review the `loopCheckInserted` and `syncRunnerMadeAsync` report lists after a migration (SP-18, SP-19). Source type: own design rule (DL-66, DL-77). Caveat: an inserted `yieldNow()` in a hot loop costs time; the harness numbers (§7) show it, and the polish loop may batch it only where the loop is proven pure.
