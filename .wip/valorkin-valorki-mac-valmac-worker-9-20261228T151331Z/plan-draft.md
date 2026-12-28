Base: 53c0a9a2ccad94916e4f14f0ec53d1692cfbc4fa

**Draft blocked on #4131 and the director’s commit boundary.** The measurements below are from this Base. The rename manifest is a candidate list. It cannot yet serve as an approved commit sequence. Keep the issue in planning until the director can execute and prove the agreed units of work.

## 🎯 What

Generate the repository’s ESLint `no-restricted-syntax` settings from `tools/scripts/vocabulary.json`, keep the vocabulary scanner for documentation and declarations, and fix all selector findings in one PR. Include the runner file-format migration as a distinct, tested change in the same PR. [Q507 A, DL-607](https://github.com/better-effect/effect/issues/2025#issuecomment-8135878193) keeps Days unchanged.

Folds #738
Folds #2026

## 🧠 Why

DL-306 requires a single list of decisions and bans. DL-346 puts enforcement at the root on every file. DL-366 assigns the selectors to ESLint. DL-556 rules out exception lists and requires touched files to pass their checks. DL-359 and [the size decision](https://github.com/better-effect/effect/issues/2426#issuecomment-7498154631) require proof before a pure rename earns size credit. No part of this draft authorizes a gate exception.

## Measurements

[Full probe, trial rows, patch, commands and changed-lint counts]({{url:0}}) · [Path and symbol inventory 1]({{url:1}}) · [Path and symbol inventory 2]({{url:2}})

The director’s final diagnostic pass parsed 5,617 tracked TypeScript files with 47 trial selectors. There were 7,680 reports on 795 spellings in 1,342 files, zero duplicate positions and zero parser failures. Of these, 7,478 reports were on ordinary .ts paths, 198 under docs and four in the supplementary extension scan. The existing `ts` scope in `tools/config/lint/scopes.ts` means `**/*.ts`. Do not infer that the normal lint target visits every file in the diagnostic scan. Keep the complete sweep as a separate acceptance check. The trial ran with directive processing disabled and counted only messages of the rule.

The language service found 9,118 candidate token positions in 1,491 files including member uses. This includes 926 runner files. Two tuple labels need separate treatment. The scanner with 88 trial rows found 127 matches in 14,216 occurrences before filtering. The unmodified CLI’s exit 0 with ten warnings does not prove a clean trial. Measure again after all edits. The trial table had 92 lines and the G4 section was absent. Retain the current pending G4 policy.

The non-spec location estimate is 3,472 lines, including 2,505 runner duration lines. Some locations are generated or foreign. Some runner lines also require value conversion. Only the gate can assign rename credit. Recompute the counted budget from an applied patch after the commit decision, including migrations, lint repairs, strings, docs and generators. Aim for 1,000 counted additions, hard limit 2,000. No final size, before/after title parity or green post-migration build is claimed here.

## ✅ Acceptance criteria

1. **Given** the decision ledger and the fixed row cases, **when** the parser loads the committed list, **then** all chosen names, scopes, banned forms and decision references match, including MCP casing. Missing, malformed and unknown decisions fail. Preserve established Q references. [V-04], [V-06], [VCR-01], [VCR-02].
2. **Given** the parsed list, **when** the generator runs, **then** one deterministic selector covers each eligible row and carries a one-line replacement and decision message. Exact identifiers and patterns combine without duplicate reports. [VSL-01], [VSL-02].
3. **Given** a restricted place, empty or literal/subpath-only scope or no identifier alternative, **when** generated, **then** the row stays with the scanner or review only. Mixed export/subpath patterns keep their identifier part. [VSL-03], [VSL-04].
4. **Given** slashes, dollar signs or unsupported lookarounds, **when** generating and parsing selectors, **then** slashes and exact names round-trip and lookarounds fail naming the row before writing. [VSL-05], [VSL-06].
5. **Given** either output missing or stale, **when** checking, **then** exit 1 identifies it and the write command. After a successful write, both bytes match on immediate repetition. Invalid input and I/O errors remain distinguishable. [V-2025-1] through [V-2025-4].
6. **Given** a witness for every banned identifier and pattern, **when** ESLint runs with the actual repository settings, **then** declarations, parameter and local uses, owned type members, computed names and shorthand values get the corresponding message once. Static member reads, fixed object keys, imported names with clean aliases, strings and comments do not. [VCR-03] through [VCR-08].
7. **Given** the repository config, **when** root and changed blocks are resolved, **then** the two existing restrictions remain and generated selectors occur at root error severity only. [VCR-09], [BR-1496-1].
8. **Given** the complete PR, **when** rerunning the selector census with the generated file, actual root lint and vocabulary CLI, **then** there are no selector hits or parse failures, no stale outputs and no touched vocabulary findings. Reconcile all raw scanner matches, including warnings on untouched upstream and mirrored documentation. [VCR-10], [V-2025-1], [V-08], [V-09].
9. **Given** the proven pure rename, **when** comparing specs before and after and running the size and frozen gates, **then** titles and passing counts agree, each changed token has a valid trailer, and the gate prints the actual credit. [PS-31] through [PS-35] and the touched suites in the inventory.
10. **Given** migrated callers, **when** their package and integration tests run, **then** the names preserve behaviour, timing, public error semantics and upstream calls. Run the inventoried specs and [VCR-08]. No public compatibility aliases.
11. **Given** the final PR, **when** the full `pnpm check` runs, **then** every gate passes, including doc samples, changed-lint, API reports, generated pages, changeset and size. Include [RC-09], [GP-14] and the full affected test sets.
12. **Given** unchanged callers, **when** comparing Base and head, **then** `packages/kernel/test/run-main-exit-codes.spec.ts`, `packages/core/test/resource-endings.spec.ts` and `tools/scripts/test/vocabulary-check-lazy.spec.ts` remain unchanged with the same titles and passing counts. Verify the paths against the final diff.
13. **Given** the generated-path declaration, **when** checking the repository and file attributes, **then** the module is marked, backed by the vocabulary target, tested and in formatter ignore order. [GP-14].
14. **Given** old or current runner config, **when** loading it, **then** each legacy duration key is rejected with the complete path and replacement. Values in the new config are milliseconds, including arrays. Keys ending in Days and unrelated numbers keep their meaning. [CKNK-2025-1] through [CKNK-2025-3].
15. **Given** supported old state or saved answers, **when** reading, persisting and restarting twice, **then** durations convert once, old state becomes v5, and failed reads, malformed data, incompatible versions or lock loss do not cause destructive defaults. [ADSV-2025-1], [ADSF-2025-1] through [ADSF-2025-4], [AD-SVJ-2025-1], [AD-SVJ-2025-2].

## 📦 Public API and backbone

Move `RunContext` to `RunOptions`, `detachGraceMs` to `detachGrace` and `DEFAULT_RELEASE_DEADLINE_MS` to `DEFAULT_RELEASE_DEADLINE`. Keep top-level exports and re-exports consistent. The test package already exports `assertOk` and `assertFailure`. The remaining `expectFailure` matches are test helpers. `minimum` already exists for no-suspicious-duration (DL-565). Keep `cooldown` (DL-566) and wrap public platform durations per DL-567. Breaking names need a changeset, generated API reports and runnable examples. No public overload is planned.

RED starts with the internal selector types, functions and barrel exports below. Stub new functions with the kernel’s `notImplemented` and keep existing loader and CLI signatures. Exercise new format behaviour through existing text readers and files so old and new object shapes need no public union. For caller migrations that cannot typecheck independently keep both sides of the symbol together in the proven rename. Before freezing, prove the backbone against all callers with affected typechecks and builds. Resolve the director’s ability to commit that sequence before presenting the final plan.

## Runtime and lint

Build each selector from parsed data in JSON order. Use the exact skip expression and eligibility tests from the linked final probe. A noncomputed member property, a static object key, the imported side of an import and local side of an export are skipped. The exported spelling still reports. These AST exclusions protect external contracts and avoid duplicate reports. Keep type properties in the duration check and test object-only config through the reader. Do not copy banned spellings into a second production list. Reject bypass lists and per-site disables. No automatic fixer is exposed.

Use a message such as “RunContext is a superseded name for run options (Q59). Use `RunOptions`.” For patterns show the replacement convention and an example. Keep the actual input row’s decision IDs. Use one-line, safely serialized data. The generator consumes the parser’s RegExp source, which already escapes slashes. Treat exact names including $ literally. Do not generate from an empty alternative.

## 🛠️ How

The following blocks and linked manifests are the current work breakdown. The owner decision determines the final commit grouping and which paths need a separate prerequisite. The reviewer for each RED block is test review and the reviewer for implementation is code review. Rerun the probe on the latest main before freezing the complete list. In particular #5259 can add new runner keys and callers.

### packages/tools/lint-config/test/vocabulary-selectors.spec.ts (new)

RED in tools-lint-config, before implementation, tests AC2–4 against the internal builder. [VSL-01] order and eligibility, [VSL-02] exact and regex union with a message, [VSL-03] owner/package restrictions, [VSL-04] empty and mixed scopes, [VSL-05] slash and dollar escaping, [VSL-06] all four lookarounds, [VSL-07] malformed input and a throwing getter. Run this spec in isolation and with the package tests.

### packages/tools/repo-checks/test/vocabulary-selectors.spec.ts (new)

RED in tools-repo-checks, after the backbone, uses an independent decision table and the effective ESLint settings. [VCR-01] compares committed decisions and contexts. [VCR-02] checks the DL-373 nested store, DL-326 command versus preset and the MCP table. [VCR-03] exercises each banned spelling or pattern witness and exact message, rejecting uncovered rows. [VCR-04] checks import and export roles. [VCR-05] checks shadowing and nesting. [VCR-06] checks types, keys and wrappers. [VCR-07] checks text, malformed snippets and second pass. [VCR-08] checks upstream aliases and user-owned homonyms. [VCR-09] resolves both gates. [VCR-10] compares committed output with parsed rows and runs clean examples. Keep the expensive full census as a director acceptance run.

### tools/scripts/test/vocabulary-check.spec.ts

RED updates SEED and its Q71/Q72 references, including `toMCPTool`. Add [V-2025-1] missing and stale module alongside the scanner and table, [V-2025-2] repeated writes and freshness, [V-2025-3] read and second-write failures followed by retry and [V-2025-4] invalid rows and rejected bypass fields. Run tools:test-vocabulary to guard AC1, 5 and 8.

### tools/scripts/test/vocabulary-check-names.spec.ts

RED replaces [V-11]’s legacy allowance assertion with checks on the actual duration matcher and near misses. Keep unrelated owner-scoped coverage. Run the vocabulary group with the updated fixture.

### tools/scripts/test/support/vocabulary-check.ts

RED aligns the DURATION and MCP_ERROR fixtures for current decisions and makes checkRoot seed or deliberately omit the generated file for each scenario. Retain the separate table, glossary and scan fixtures. Verify the lazy, edges, table and touched specs together before freeze.

### tools/scripts/test/generated-paths.spec.ts

RED adds the new module after the docs navigation glob to REAL_PATTERNS and after the navigation sample in SAMPLE_PATHS. Run [GP-14] with the two config files below. The director’s trial passed all 16 cases.

### ze-factory/apps/cli/test/config-known-keys.spec.ts

RED tests the committed file and every old path from the config table. [CKNK-2025-1] rejects old and mixed spellings and names the new key. [CKNK-2025-2] compares old and new elapsed times, including zero, arrays and Days. [CKNK-2025-3] covers unknown keys, missing values, invalid numbers and nested dynamic names. Verify with the CLI config suite for AC14.

### ze-factory/contracts/model/test/state-schema.spec.ts

RED adds [ADSV-2025-1] for the current writable shape, old fields, conflicting keys and invalid values. Validate state and answer independently before enabling the migration.

### ze-factory/adapters/host-node/test/state-file.spec.ts

RED adds [ADSF-2025-1] for each previously readable version and current reread, [ADSF-2025-2] for backup recovery versus refusal, [ADSF-2025-3] for interrupted or failed writes and [ADSF-2025-4] for lock contention and resumption. Verify both write paths including `ze-factory/adapters/host-node/test/state-file-off-loop.spec.ts`.

### ze-factory/apps/cli/test/saved-jobs.spec.ts

RED adds [AD-SVJ-2025-1] to restart from legacy and current answers without double conversion and [AD-SVJ-2025-2] for invalid, mixed, unreadable and interrupted answers. Verify saved job cadence and unchanged job selections.

### tools/scripts/test/vocabulary-check-table.spec.ts

RED extends [V-21] to compare both outputs after recovery. Keep [V-20]’s escaping and review-only checks. Verify that table failure and the module freshness diagnostic remain independent.

### packages/tools/lint-config/src/vocabulary-selectors.ts (new)

RED declares the internal readonly selector shape with string selector and message and a structural row view of name, meaning, banned, optional RegExp, where and decision. Declare `vocabularySelectors(entries)` returning a readonly selector array and `renderSelectors(selectors)` returning source text. GREEN implements the algorithm above for AC2–6. Import no tool script into the package. Render a frozen constant with deterministic ordering, JSON escaping and final LF. Run the builder tests and typecheck.

### packages/tools/lint-config/src/index.ts

RED re-exports the builder and types from the private tool’s entry so the existing command can import them through `@better-effect/tools-lint-config`. Check the package and tools build. No new dependency or public library export.

### tools/scripts/vocabulary.json

GREEN applies the [exact trial row definitions and scopes]({{url:0}}) after the RED seed tests. Supply distinct human meanings, contexts and one-line decision summaries in place of trial text. Cite the applicable decisions, preserving existing Q references. Include DL-241, 271, 306, 230, 307, 278, 331, 325, 308, 455, 373, 326, 327, 397, 429, 442, 449, 454, 463, 465, 466, 469/499, 168, 221, 565–567 and 607. Keep the existing Id family (DL-513). Widen the unit rule, narrow `^cached` to `^cached[A-Z]`, update MCP spellings in both rows and summaries, and keep scoped forms check-only. Verify [VCR-01] and [VCR-02] and the full scanner. Preserve real CLI command coverage with an explicit positive fixture using CLI provenance.

### tools/scripts/vocabulary-model.ts

GREEN removes the unused allowance field from VocabularyEntry. Keep the occurrence and decision contracts and add the generated output path beside TABLE_FILE for AC5. Check all existing consumers by typecheck.

### tools/scripts/vocabulary-parse.ts

GREEN rejects a supplied allowance field at parseEntry and drops optional allowance construction under DL-556. Keep parseDecision, checkDecisions, regex validation and reachability failures. Run invalid row cases including missing, unused and unknown IDs.

### tools/scripts/vocabulary-match.ts

GREEN removes the nameBanned allowance shortcut. Keep kind, owner and package checks, quoted literals, deduplication and exact positions. Verify the nested memo option and CLI witnesses against the real scanner.

### tools/scripts/vocabulary-check.ts

GREEN extends execute and the freshness checks for AC5. Parse and validate both outputs before writing. Write the table and module on `--write`, creating required parents. In check mode retain the scan, touched gate, G4 check and setup-error precedence. Report each missing or stale file and the exact recovery command `node tools/scripts/vocabulary-check.ts --write`. Treat failed reads as setup errors. Run twice then check, and run tools:test-vocabulary.

### tools/config/lint/vocabulary-selectors.generated.ts (new)

The vocabulary command writes VOCABULARY_SELECTORS from the rows before wiring. Compare bytes using [VCR-10]. No hand edits.

### tools/config/lint/borrowed.ts

GREEN imports the generated constant and spreads it after the two frozen entries in ESLINT_SELECTORS once the sweep is clean. Keep on(TS, ...) and the root ESLint host. Verify [BR-1496-1] and [VCR-09] through `packages/tools/repo-checks/test/lint-config/repo-borrowed-rows.spec.ts`. Root `eslint.config.ts` and `packages/lint/src/repo/repo-configs.ts` remain consumers.

### .gitattributes

GREEN adds the exact backed declaration in the measured patch after the navigation glob for DL-258. Use `generator=nx:vocabulary` and `gate=spec:tools/scripts/test/vocabulary-check.spec.ts`. Verify with [GP-14] and git attributes.

### .oxfmtrc.json

GREEN runs tools:generated-paths-write after the attributes change and verifies tools:generated-paths. The pattern follows navigation and precedes the hand-authored ignore entries. Leave `.jscpd.json` unchanged.

### docs/naming/vocabulary-table.md

GREEN regenerates the human table with the same command and rows as the module, then verifies scanner freshness. Do not edit the G4 mirror.

### ze-factory/apps/worker-report/test/director-rows.spec.ts

RED changes [WRD-12] for AC15. Check 2 through 5 as readable and 1 and 6 as unsupported. Keep [WRD-08] for invalid JSON. Run the report suite before and after the migration.

### ze-factory/config/ze-factory.json

GREEN in the distinct DL-607 migration applies the mapping below with a repeatable script through the director. Re-enumerate the latest config and schema, stop on a conflicting destination, and compare the resulting set to the table and type definitions before writing. Preserve comments in source, object structure, all unrelated values and the Days keys. A zero interval remains zero. For example `heavyQueue.slowWaitMinutes = 10` becomes `heavyQueue.slowWait = 600000`, and `faults.retryWaitsSeconds = [2,10,30]` becomes `faults.retryWaits = [2000,10000,30000]`. Remove compensating multiplications at consumers. Verify the same timer deadlines with [CKNK-2025-2].

### ze-factory/apps/cli/src/cli-config-known-table.ts

GREEN updates knownKeys and all nested and dynamic maps for AC14. Include optional keys absent from the sample config. Compare the table against the configuration types in the CLI tests. Reject two old names collapsing onto one new name in a section.

### ze-factory/apps/cli/src/cli-config-known-keys.ts

GREEN makes unknownIn distinguish a legacy unit key whose replacement exists at that exact scope. Return the complete old path and the new path with the required millisecond unit. Retain ordinary unknown-key behaviour, including dynamic entries. Do not silently drop either spelling if both occur.

### ze-factory/apps/cli/src/cli-config.ts

GREEN validates input before defaulting. Update heavyQueueOf and other readers, fallback constants and section parsers from the inventory. Preserve each prior range in elapsed time. Reject non-finite or unsafe conversions, negative delays and malformed arrays. Test default and explicit values in the CLI suite.

### ze-factory/contracts/model/src/director-config.ts

GREEN changes duration declarations and defaults in lockstep with the config readers and consumers. Preserve field optionality and zero behaviour. Use the same rule for `ze-factory/contracts/model/src/pr-lines-config.ts` at the cadence field. Typecheck all runner projects after conversion.

### ze-factory/contracts/model/src/pr-lines-config.ts

GREEN converts the interval and default of the PR lines job to milliseconds before downstream timers change. Verify with `ze-factory/apps/cli/test/config-pr-lines.spec.ts` and `ze-factory/domain/claims/test/pr-lines.spec.ts`. Preserve the same wall-clock cadence.

### ze-factory/contracts/model/src/constants.ts

GREEN advances STATE_VERSION from 4 to 5 in the migration. Keep the oldest readable version at 2. Verify new state from `ze-factory/domain/director/src/loop-start.ts` and recovery.

### ze-factory/contracts/model/src/model.ts

GREEN moves the nullable time limit and JobLine interval to unit-free fields with millisecond values. Preserve null and absence. Keep any external unit-bearing CLI flag syntax at the boundary, translating once. Verify plan creation, reload, summaries, restarts and the type consumers in the manifests.

### ze-factory/contracts/model/src/state-schema.ts

GREEN changes the run, limits and answer schema keys together. Keep strict validation of writable objects. Use an explicit supported legacy shape for conversion before this validation, without relaxing the current schema. [ADSV-2025-1] checks both sides.

### ze-factory/adapters/host-node/src/director-files.ts

GREEN replaces the current version-only spread in versionedOf with one version-aware conversion before decodeState validates the main file and backup. For v2–4 move `agentMs`, `gatesMs`, `heavyWaitMs` to `agent`, `gates`, `heavyWait` without scaling. Convert non-null `maxMinutes` to `max` times 60,000. Reject mixed conflicting keys, never rescale v5. Preserve refusal of unsupported versions, distinction between a read error and absence, and recovery of a corrupt main from a valid backup. Persist v5 under the existing lock using the synchronized write path, keeping a recoverable original. Test both normal and off-loop writers with [ADSF-2025-1] through [ADSF-2025-4].

### ze-factory/apps/cli/src/choose.ts

GREEN normalizes legacy jobs in decodeAnswer before isAnswer. Change `everyMinutes` to `every` and multiply by 60,000 exactly once. Reject mixed or invalid records. Preserve login, machine, selections, ownership and diagnostics. Verify [AD-SVJ-2025-1] and [AD-SVJ-2025-2].

### ze-factory/apps/cli/src/choose-jobs.ts

GREEN updates jobLineOf, mergeJobLines and restart handling so a restored choice uses the new value and the answer writer persists only the current shape. Update the selection interval inputs and their consumers together. Test that restoring an old choice cannot silently turn into setup or discard an unrelated job.

### ze-factory/apps/worker-report/src/director-rows.ts

GREEN adds 5 to STATE_VERSIONS. The read-only worker report must continue to recognize the existing versions without rewriting them. Run [WRD-12].

### ze-factory/contracts/model/src/op-times.ts

The rename worker updates the TimedSpan named tuple label `offsetMs` to `offset` alongside the ordinary timer symbols. The language service returned no locations for this label. Verify the tuple order, serialized array and caller types before counting any credit.

### ze-factory/contracts/ports/src/call-times.ts

Use the same explicit tuple-label check for CallTime. This file has a selector report and no language-service location. Preserve all tuple indices and values and verify through the port’s consumers.

### packages/core/src/resource.ts

The rename worker updates DEFAULT_RELEASE_DEADLINE_MS, the context type and duration validation references with all imports and re-exports. GREEN updates the documentation and runnable samples. Keep default release time and resource teardown unchanged. Run the core resource tests and the public API check.

### packages/kernel/src/types.ts

The rename worker moves the public context and grace field together with `packages/kernel/src/index.ts` and `packages/core/src/index.ts` re-exports and all callers in the manifests. GREEN separately updates the string union for `detachGrace`. Run the kernel and core suites including `packages/core/test/run-hook-edges.spec.ts`. Check the doc block and runnable example of each touched public declaration.

### packages/kernel/src/internal/run-hook.ts

GREEN updates the grace string used by the runtime hook at the same boundary as the type union. The token search cannot repair quoted keys. Exercise accepted and rejected hook options and check the negative type cases.

### packages/core/test/support/timeout-fixtures.ts

The rename worker resolves helper `timeoutMs` to `timeoutOf` together with its references, preserving the imported `timeout` function. Use one binding-aware mapping. Do not assume the size gate permits two destinations for the same spelling in one commit.

### packages/kernel/src/named-error.ts

GREEN reconciles the remaining TimeoutLimitError field match with #2110 and #2713 before touching this declaration. If still present and required by the touched set, migrate the field and all producers, consumers and docs together in the measured plan, including RED tests. The raw scanner also sees this field on untouched main. Do not mask it with an allowance or rename a private base by spelling alone.

### .changeset/vocabulary-names.md (new)

The worker changing public declarations records affected packages, breaking name pairs and the unchanged behaviour in a separate changeset, following DL-173 and the API report check. Keep it outside the proof of pure token substitutions.

## File inventory and ownership

Every record in [part 1]({{url:1}}) and [part 2]({{url:2}}) supplies a path and exact old spellings for the following per-file procedure. The two tuple exceptions are explicit above. These records are candidates identified by the language service. Attach the final paths and per-symbol destinations after resolving the commit constraint. A result in a foreign declaration or a string is never permission to replace it blindly.

* The same worker applies the TypeScript service rename to declaration groups with prefix and suffix text off. Attribute each reference by binding. Report any name collision, missed, excess or overlapping span. Plan frozen-path edits through RED, including fixture strings, expected messages, helpers and changed-lint repairs. Keep implementation behaviour in GREEN. Use the approved rename route for pure tokens. Test review verifies frozen paths. Code review verifies the complete diff.
* Strip the measured unit suffix from owned identifiers and constants. Keep unit-free numbers in milliseconds. Use `checkDuration` for the kernel validator, `DEFAULT_MINIMUM` for the lint default and `DEFAULT_SUGGESTION` for the deadline suggestion constant. Distinguish an interval from a timestamp and a time limit from a count. Keep unrelated CLI and external wire formats stable. Review timer arithmetic and display conversion separately from renames.
* Convert Pascal or non-leading Json to JSON, Ai to AI, Mcp to MCP and Rpc to RPC, retaining lowercase initial words. Keep plain parsing semantics distinct from schema decoding. Use explicit import aliases for the five upstream names in the probe. Resolve `Cache`, `StateStore`, `Queue`, `seeded`, `breaker`, `traced` and guard names by actual purpose, without accidentally substituting package functions for unrelated helpers. The paired lists and compiler checks must establish a single correct destination per committed old name.
* Move input and expected strings only where they describe our current API. Keep intentional invalid examples, source APIs in conversion pairs, legacy fixtures and fixed host fields. Run the probe’s strings mode for quoted keys, generated templates, literal examples and object-only occurrences. Reconcile the raw matches below, preserving upstream spellings. Regenerate the migration exports from their sources. Never hand-edit an architecture mirror. If another source owner must update a mirror, record the remaining untouched warning and the source path.
* Regenerate the kit barrel, API reports, public pages, rule docs, migration guide, docs navigation and lint config from the current sources. Compare actual file changes with the reader candidates below. In particular check `packages/kit/src/core.ts`, `packages/kernel/etc/kernel.api.md`, `packages/core/etc/core.api.md`, `packages/cli/etc/cli.api.md`, `packages/lint/etc/lint.api.md` and `.oxlintrc.json`. Check [RC-09] in `packages/tools/repo-checks/test/lint-config/repo-scopes.spec.ts` and run `tools/scripts/test/kit-reexports.spec.ts`, `tools/scripts/test/render-export-migration.spec.ts` and tools:test-docs. The reader report covers the pre-edit scan. Compare the bytes after generation.
* For every touched path with a positive changed-lint count in the linked survey, resolve the reported rules and rerun the gate. Use awaited async functions for raw promise chains, structured results for boolean outcomes, meaningful named constants, direct guarded member access, complete expected messages and focused helpers for oversized functions. Check existing passes stay clean. Include package doc-block gaps, API reports and examples in the actual patch. No conversions are waived.


<details>
<summary>Runner config inventory at Base — old paths, new leaf keys, scaling factors and old values</summary>

```text
readyBuffer.everySeconds -> every x 1000 15
readyBuffer.maxAgeMinutes -> maxAge x 60000 20
roomPool.everySeconds -> every x 1000 20
roomPool.maxAgeMinutes -> maxAge x 60000 1440
prepareAhead.everySeconds -> every x 1000 120
prepareAhead.maxAgeMinutes -> maxAge x 60000 180
otel.minSpanMs -> minSpan x 1 20
gauges.everySeconds -> every x 1000 15
changeFeed.everySeconds -> every x 1000 15
changeFeed.maxAgeSeconds -> maxAge x 1000 600
stall.afterMinutes -> after x 60000 10
prLines.everyMinutes -> every x 60000 15
heavyQueue.shortByCores.widthEverySeconds -> widthEvery x 1000 15
heavyQueue.slowWaitMinutes -> slowWait x 60000 10
heavyQueue.cpuTarget.everySeconds -> every x 1000 3
heavyQueue.cpuTarget.eventEverySeconds -> eventEvery x 1000 60
heavyQueue.backgroundAgeSeconds -> backgroundAge x 1000 600
heavyQueue.keepPlacesMinutes -> keepPlaces x 60000 30
heavyQueue.staggerSeconds -> stagger x 1000 15
heavyQueue.followWindowSeconds -> followWindow x 1000 0
gateExecutor.maxLocalWaitSeconds -> maxLocalWait x 1000 300
gateExecutor.startSeconds -> start x 1000 90
gateExecutor.limitMinutes -> limit x 60000 20
gateExecutor.pollSeconds -> poll x 1000 40
gateExecutor.backOffMinutes -> backOff x 60000 30
requestExecutor.startSeconds -> start x 1000 90
requestExecutor.limitMinutes -> limit x 60000 20
requestExecutor.pollSeconds -> poll x 1000 40
permissionPrompts.graceSeconds -> grace x 1000 0
orderSpeed.nextQuestionWaitMs -> nextQuestionWait x 1 3000
decide.unstaffedMinutes -> unstaffed x 60000 30
claimWalk.queueWaitMinutes -> queueWait x 60000 5
claimWalk.laneWaitSeconds -> laneWait x 1000 60
faults.retryWaitsSeconds -> retryWaits x 1000 [2,10,30]
faults.requeueSeconds -> requeue x 1000 60
cleanup.passSeconds -> pass x 1000 120
start.boardMaxAgeMinutes -> boardMaxAge x 60000 15
start.healthyMinutes -> healthy x 60000 10
startChecks.limitSeconds -> limit x 1000 60
startChecks.fetchSeconds -> fetch x 1000 180
startChecks.telemetrySeconds -> telemetry x 1000 90
startChecks.rateLimitMinutes -> rateLimit x 60000 1440
ghBudget.shareMs -> share x 1 15000
ghBudget.heldEveryMs -> heldEvery x 1 60000
ghBudget.writeGapMs -> writeGap x 1 1000
ghBudget.batchMs -> batch x 1 500
ghBudget.beatGridMs -> beatGrid x 1 30000
breakers.environmentFailures.windowMinutes -> window x 60000 30
breakers.coreDownSeconds -> coreDown x 1000 120
breakers.holdBaseSeconds -> holdBase x 1000 60
breakers.holdMaxMinutes -> holdMax x 60000 30
breakers.vendorBaseMinutes -> vendorBase x 60000 15
breakers.vendorMaxMinutes -> vendorMax x 60000 120
breakers.vendorAgentErrorWindowMinutes -> vendorAgentErrorWindow x 60000 10
breakers.slotParkBaseMinutes -> slotParkBase x 60000 15
breakers.slotParkMaxHours -> slotParkMax x 3600000 4
breakers.jobParkBaseMinutes -> jobParkBase x 60000 60
breakers.holdEscalateHours -> holdEscalate x 3600000 4
breakers.probeQuietMinutes -> probeQuiet x 60000 30
git.callSeconds -> call x 1000 60
git.fetchSeconds -> fetch x 1000 120
git.pushMinutes -> push x 60000 30
gates.preflight.limitMinutes -> limit x 60000 120
gates.preflight.hangMinutes -> hang x 60000 15
gates.lint-types.limitMinutes -> limit x 60000 10
gates.lint-types.hangMinutes -> hang x 60000 5
sessions.notReadySeconds -> notReady x 1000 300
sessions.startSeconds -> start x 1000 120
sessions.submitWaitSeconds -> submitWait x 1000 10
tracker.callSeconds -> call x 1000 60
measureMinutes -> measure x 60000 10
base.maxLagHours -> maxLag x 3600000 12
base.selfUpdateWaitMinutes -> selfUpdateWait x 60000 10
base.selfUpdateDrainMinutes -> selfUpdateDrain x 60000 30
base.selfUpdateQuietMinutes -> selfUpdateQuiet x 60000 10
base.selfUpdateMaxWaitMinutes -> selfUpdateMaxWait x 60000 30
cloneCare.everyHours -> every x 3600000 6
chatBridge.pollSeconds -> poll x 1000 3
chatBridge.failureBaseSeconds -> failureBase x 1000 3
chatBridge.failureMaxSeconds -> failureMax x 1000 60
chatBridge.statusSeconds -> status x 1000 30
chatBridge.runnersSeconds -> runners x 1000 10
chatBridge.deskCheckSeconds -> deskCheck x 1000 60
```
</details>

<details>
<summary>Scanner findings before changes, by file and decision</summary>

```text
docs/architecture/plans/migration-automatic.md:538: vocabulary ttlMs: use a unit-free name (timeout, detachGrace, retryAfter, idle) (DL-168, DL-607)
docs/architecture/plans/recipes-plan.md:205: vocabulary AIRLOCK_RETRY_BASE_MS: use a unit-free name (timeout, detachGrace, retryAfter, idle) (DL-168, DL-607)
docs/architecture/plans/recipes-plan.md:205: vocabulary AIRLOCK_RETRY_MAX_DELAY_MS: use a unit-free name (timeout, detachGrace, retryAfter, idle) (DL-168, DL-607)
docs/conversion/C01-ai-docs-01.md:560: vocabulary AiError: use AIFailure (DL-308)
docs/conversion/C01-ai-docs-01.md:1093: vocabulary windowMs: use a unit-free name (timeout, detachGrace, retryAfter, idle) (DL-168, DL-607)
docs/conversion/C02-ai-docs-02.md:125: vocabulary UserJson: use parseJSON, packageJSON (DL-308)
docs/conversion/C02-ai-docs-02.md:133: vocabulary toJson: use parseJSON, packageJSON (DL-308)
docs/conversion/C02-ai-docs-02.md:1273: vocabulary AiAssistantError: use AIFailure (DL-308)
docs/conversion/C07-effect-ai-01.md:1126: vocabulary AiRateLimited: use AIFailure (DL-308)
docs/conversion/C07-effect-ai-01.md:1127: vocabulary AiAuthFailed: use AIFailure (DL-308)
docs/conversion/C07-effect-ai-01.md:1128: vocabulary AiQuotaExceeded: use AIFailure (DL-308)
docs/conversion/C07-effect-ai-01.md:1129: vocabulary AiContentFiltered: use AIFailure (DL-308)
docs/conversion/C07-effect-ai-01.md:1130: vocabulary AiInvalidRequest: use AIFailure (DL-308)
docs/conversion/C07-effect-ai-01.md:1131: vocabulary AiUnavailable: use AIFailure (DL-308)
docs/conversion/C07-effect-ai-01.md:1132: vocabulary AiInvalidOutput: use AIFailure (DL-308)
docs/conversion/C07-effect-ai-01.md:1133: vocabulary AiError: use AIFailure (DL-308)
docs/conversion/C07-effect-ai-01.md:1134: vocabulary AiFailure: use AIFailure (DL-308)
docs/conversion/C07-effect-ai-01.md:1136: vocabulary toAiFailure: use AIFailure (DL-308)
docs/conversion/C07-effect-ai-01.md:1282: vocabulary McpUnavailable: use MCPFailure (DL-308)
docs/conversion/C07-effect-ai-01.md:1283: vocabulary McpTimeout: use MCPFailure (DL-308)
docs/conversion/C07-effect-ai-01.md:1284: vocabulary McpUnauthorized: use MCPFailure (DL-308)
docs/conversion/C07-effect-ai-01.md:1285: vocabulary McpProtocolError: use MCPFailure (DL-308)
docs/conversion/C07-effect-ai-01.md:1286: vocabulary McpToolError: use MCPFailure (DL-308)
docs/conversion/C07-effect-ai-01.md:1287: vocabulary McpError: use MCPFailure (DL-308)
docs/conversion/C07-effect-ai-01.md:1288: vocabulary McpFailure: use MCPFailure (DL-308)
docs/conversion/C07-effect-ai-01.md:1290: vocabulary toMcpFailure: use MCPFailure (DL-308)
docs/conversion/C25-effect-persistence-01.md:110: vocabulary breaker: use ctx.yield(), yieldNow({ signal }) (DL-429)
docs/conversion/C27-effect-rpc-01.md:337: vocabulary RpcUnavailable: use RPCUnavailable (DL-308)
docs/conversion/C28-effect-schema-01.md:178: vocabulary UserJson: use parseJSON, packageJSON (DL-308)
docs/conversion/C28-effect-schema-01.md:218: vocabulary UserJson: use parseJSON, packageJSON (DL-308)
docs/conversion/C29-effect-sql-01.md:430: vocabulary traced: use withSpan (Q53, Q99)
docs/conversion/P02-docs-v4.md:446: vocabulary BadJson: use parseJSON, packageJSON (DL-308)
docs/conversion/P02-docs-v4.md:1268: vocabulary traced: use withSpan (Q53, Q99)
docs/conversion/P03-docs-v4.md:35: vocabulary retryAfterMs: use a unit-free name (timeout, detachGrace, retryAfter, idle) (DL-168, DL-607)
docs/conversion/P03-docs-v4.md:56: vocabulary delayMs: use a unit-free name (timeout, detachGrace, retryAfter, idle) (DL-168, DL-607)
docs/conversion/P03-docs-v4.md:61: vocabulary delayMs: use a unit-free name (timeout, detachGrace, retryAfter, idle) (DL-168, DL-607)
docs/migration/exports/effect/ai/LanguageModel.md:113: vocabulary AiRateLimited: use AIFailure (DL-308)
docs/migration/exports/effect/ai/LanguageModel.md:114: vocabulary AiAuthFailed: use AIFailure (DL-308)
docs/migration/exports/effect/ai/LanguageModel.md:115: vocabulary AiQuotaExceeded: use AIFailure (DL-308)
docs/migration/exports/effect/ai/LanguageModel.md:116: vocabulary AiContentFiltered: use AIFailure (DL-308)
docs/migration/exports/effect/ai/LanguageModel.md:117: vocabulary AiInvalidRequest: use AIFailure (DL-308)
docs/migration/exports/effect/ai/LanguageModel.md:118: vocabulary AiUnavailable: use AIFailure (DL-308)
docs/migration/exports/effect/ai/LanguageModel.md:119: vocabulary AiInvalidOutput: use AIFailure (DL-308)
docs/migration/exports/effect/ai/LanguageModel.md:120: vocabulary AiError: use AIFailure (DL-308)
docs/migration/exports/effect/ai/LanguageModel.md:121: vocabulary AiFailure: use AIFailure (DL-308)
docs/migration/exports/effect/ai/LanguageModel.md:123: vocabulary toAiFailure: use AIFailure (DL-308)
docs/migration/exports/effect/ai/McpClient.md:93: vocabulary McpUnavailable: use MCPFailure (DL-308)
docs/migration/exports/effect/ai/McpClient.md:94: vocabulary McpTimeout: use MCPFailure (DL-308)
docs/migration/exports/effect/ai/McpClient.md:95: vocabulary McpUnauthorized: use MCPFailure (DL-308)
docs/migration/exports/effect/ai/McpClient.md:96: vocabulary McpProtocolError: use MCPFailure (DL-308)
docs/migration/exports/effect/ai/McpClient.md:97: vocabulary McpToolError: use MCPFailure (DL-308)
docs/migration/exports/effect/ai/McpClient.md:98: vocabulary McpError: use MCPFailure (DL-308)
docs/migration/exports/effect/ai/McpClient.md:99: vocabulary McpFailure: use MCPFailure (DL-308)
docs/migration/exports/effect/ai/McpClient.md:101: vocabulary toMcpFailure: use MCPFailure (DL-308)
docs/migration/exports/effect/persistence/CircuitBreaker.md:114: vocabulary breaker: use ctx.yield(), yieldNow({ signal }) (DL-429)
docs/migration/exports/effect/rpc/RpcClient.md:116: vocabulary RpcUnavailable: use RPCUnavailable (DL-308)
docs/migration/exports/effect/schema/Model.md:195: vocabulary UserJson: use parseJSON, packageJSON (DL-308)
docs/migration/exports/effect/schema/Model.md:235: vocabulary UserJson: use parseJSON, packageJSON (DL-308)
docs/migration/exports/effect/sql/SqlModel.md:43: vocabulary traced: use withSpan (Q53, Q99)
docs/specs/api-sources/cache.d.ts:123: vocabulary clear: use invalidateAll (DL-230)
docs/specs/api-sources/core.d.ts:360: vocabulary AIRLOCK_RETRY_BASE_MS: use a unit-free name (timeout, detachGrace, retryAfter, idle) (DL-168, DL-607)
docs/specs/api-sources/core.d.ts:364: vocabulary AIRLOCK_RETRY_MAX_DELAY_MS: use a unit-free name (timeout, detachGrace, retryAfter, idle) (DL-168, DL-607)
docs/specs/api-sources/core.d.ts:523: vocabulary ms: use timeout (DL-168)
docs/specs/api-sources/core.d.ts:525: vocabulary ms: use timeout (DL-168)
docs/specs/api-sources/core.d.ts:982: vocabulary DEFAULT_RELEASE_DEADLINE_MS: use a unit-free name (timeout, detachGrace, retryAfter, idle) (DL-168, DL-607)
docs/specs/api-sources/recipe-ai.d.ts:55: vocabulary AiRuntimeContext: use AIFailure (DL-308)
docs/specs/api-sources/recipe-ai.d.ts:58: vocabulary AiOutput: use AIFailure (DL-308)
docs/specs/api-sources/recipe-ai.d.ts:86: vocabulary AiFailureBase: use AIFailure (DL-308)
docs/specs/api-sources/recipe-ai.d.ts:91: vocabulary AiRateLimited: use AIFailure (DL-308)
docs/specs/api-sources/recipe-ai.d.ts:100: vocabulary AiQuotaExceeded: use AIFailure (DL-308)
docs/specs/api-sources/recipe-ai.d.ts:108: vocabulary AiAuthFailed: use AIFailure (DL-308)
docs/specs/api-sources/recipe-ai.d.ts:121: vocabulary AiContentFiltered: use AIFailure (DL-308)
docs/specs/api-sources/recipe-ai.d.ts:129: vocabulary AiInvalidRequest: use AIFailure (DL-308)
docs/specs/api-sources/recipe-ai.d.ts:139: vocabulary AiUnavailable: use AIFailure (DL-308)
docs/specs/api-sources/recipe-ai.d.ts:152: vocabulary AiInvalidOutput: use AIFailure (DL-308)
docs/specs/api-sources/recipe-ai.d.ts:161: vocabulary AiError: use AIFailure (DL-308)
docs/specs/api-sources/recipe-ai.d.ts:169: vocabulary AiFailure: use AIFailure (DL-308)
docs/specs/api-sources/recipe-ai.d.ts:180: vocabulary AiClassifier: use AIFailure (DL-308)
docs/specs/api-sources/recipe-ai.d.ts:194: vocabulary toAiFailure: use AIFailure (DL-308)
docs/specs/api-sources/recipe-ai.d.ts:278: vocabulary AiStream: use AIFailure (DL-308)
docs/specs/api-sources/recipe-ai.mcp.d.ts:33: vocabulary McpFailureBase: use MCPFailure (DL-308)
docs/specs/api-sources/recipe-ai.mcp.d.ts:43: vocabulary McpUnavailable: use MCPFailure (DL-308)
docs/specs/api-sources/recipe-ai.mcp.d.ts:52: vocabulary McpTimeout: use MCPFailure (DL-308)
docs/specs/api-sources/recipe-ai.mcp.d.ts:60: vocabulary McpUnauthorized: use MCPFailure (DL-308)
docs/specs/api-sources/recipe-ai.mcp.d.ts:68: vocabulary McpProtocolError: use MCPFailure (DL-308)
docs/specs/api-sources/recipe-ai.mcp.d.ts:83: vocabulary McpToolError: use MCPFailure (DL-308)
docs/specs/api-sources/recipe-ai.mcp.d.ts:92: vocabulary McpError: use MCPFailure (DL-308)
docs/specs/api-sources/recipe-ai.mcp.d.ts:100: vocabulary McpFailure: use MCPFailure (DL-308)
docs/specs/api-sources/recipe-ai.mcp.d.ts:114: vocabulary toMcpFailure: use MCPFailure (DL-308)
docs/specs/api-sources/recipe-ai.mcp.d.ts:121: vocabulary McpToolExtras: use MCPFailure (DL-308)
docs/specs/api-sources/recipe-ai.mcp.d.ts:142: vocabulary McpToolOptions: use MCPFailure (DL-308)
docs/specs/api-sources/recipe-orpc.d.ts:122: vocabulary RpcUnavailable: use RPCUnavailable (DL-308)
docs/specs/api-sources/recipe-sql-common.d.ts:62: vocabulary DbFailureJson: use parseJSON, packageJSON (DL-308)
docs/specs/api-sources/schedule.d.ts:382: vocabulary breaker: use ctx.yield(), yieldNow({ signal }) (DL-429)
docs/specs/api-sources/schema.d.ts:58: vocabulary StandardJsonSchemaOptions: use parseJSON, packageJSON (DL-308)
docs/specs/api-sources/schema.d.ts:68: vocabulary StandardJsonSchema: use parseJSON, packageJSON (DL-308)
docs/specs/api-sources/schema.d.ts:207: vocabulary JsonSchemaTarget: use parseJSON, packageJSON (DL-308)
docs/specs/api-sources/schema.d.ts:210: vocabulary JsonSchemaOptions: use parseJSON, packageJSON (DL-308)
docs/specs/api-sources/schema.d.ts:233: vocabulary JsonSchemaDocument: use parseJSON, packageJSON (DL-308)
docs/specs/api-sources/test.d.ts:119: vocabulary seeded: use fakeRandom({ seed }) (DL-466)
docs/specs/api-sources/wire.d.ts:357: vocabulary KeyedOptions: use resourceMap (DL-241)
docs/specs/api-sources/wire.d.ts:381: vocabulary Keyed: use resourceMap (DL-241)
docs/specs/api-spec-all.md:156: vocabulary toAiFailure: use AIFailure (DL-308)
docs/specs/api-spec-all.md:3433: vocabulary RpcUnavailable: use RPCUnavailable (DL-308)
docs/specs/api-spec-all.md:3878: vocabulary DbFailureJson: use parseJSON, packageJSON (DL-308)
docs/specs/api-spec-all.md:5109: vocabulary clear: use invalidateAll (DL-230)
docs/specs/api-spec-all.md:7167: vocabulary AIRLOCK_RETRY_BASE_MS: use a unit-free name (timeout, detachGrace, retryAfter, idle) (DL-168, DL-607)
docs/specs/api-spec-all.md:7171: vocabulary AIRLOCK_RETRY_MAX_DELAY_MS: use a unit-free name (timeout, detachGrace, retryAfter, idle) (DL-168, DL-607)
docs/specs/api-spec-all.md:7330: vocabulary ms: use timeout (DL-168)
docs/specs/api-spec-all.md:7332: vocabulary ms: use timeout (DL-168)
docs/specs/api-spec-all.md:7789: vocabulary DEFAULT_RELEASE_DEADLINE_MS: use a unit-free name (timeout, detachGrace, retryAfter, idle) (DL-168, DL-607)
docs/specs/api-spec-all.md:10079: vocabulary breaker: use ctx.yield(), yieldNow({ signal }) (DL-429)
docs/specs/api-spec-all.md:10722: vocabulary StandardJsonSchemaOptions: use parseJSON, packageJSON (DL-308)
docs/specs/api-spec-all.md:10732: vocabulary StandardJsonSchema: use parseJSON, packageJSON (DL-308)
docs/specs/api-spec-all.md:10871: vocabulary JsonSchemaTarget: use parseJSON, packageJSON (DL-308)
docs/specs/api-spec-all.md:10874: vocabulary JsonSchemaOptions: use parseJSON, packageJSON (DL-308)
docs/specs/api-spec-all.md:10897: vocabulary JsonSchemaDocument: use parseJSON, packageJSON (DL-308)
docs/specs/api-spec-all.md:11249: vocabulary UserJson: use parseJSON, packageJSON (DL-308)
docs/specs/api-spec-all.md:13672: vocabulary seeded: use fakeRandom({ seed }) (DL-466)
docs/specs/api-spec-all.md:14551: vocabulary KeyedOptions: use resourceMap (DL-241)
docs/specs/api-spec-all.md:14575: vocabulary Keyed: use resourceMap (DL-241)
packages/cli/src/deps-types.ts:24: vocabulary packageJsonPath: use parseJSON, packageJSON (DL-308)
packages/core/src/resource.ts:34: vocabulary DEFAULT_RELEASE_DEADLINE_MS: use a unit-free name (timeout, detachGrace, retryAfter, idle) (DL-168, DL-607)
packages/kernel/src/internal/context.ts:33: vocabulary checkMs: use a unit-free name (timeout, detachGrace, retryAfter, idle) (DL-168, DL-607)
packages/kernel/src/named-error.ts:83: vocabulary ms: use timeout (DL-168)
packages/kernel/src/types.ts:21: vocabulary RunContext: use RunOptions (Q59)
packages/kernel/src/types.ts:28: vocabulary detachGraceMs: use a unit-free name (timeout, detachGrace, retryAfter, idle) (DL-168, DL-607)
```
</details>

<details>
<summary>Additional documentation and generated reader candidates from the string probe, grouped by directory</summary>

```text
.changeset/
cli-event-log-template.md: packageJson
core-work-type.md, run-hook-types.md: RunContext
kernel-internal-entry.md: checkMs
run-main-context.md: detachGraceMs
docs/conversion/
C08-effect-core-01.md, C15-effect-cluster-01.md, P01-docs-v4.md, P03-docs-v4.md: toMillis
C11-effect-core-04.md: parseJson
C18-effect-encoding-01.md: parseConfigFileTextToJson
C39-tools-02.md: packageJson
P05-docs-v3.md: parseJson, toMillis
docs/migration/
effect-to-better-effect.md: toMillis
docs/migration/exports/effect/
Duration.md: toMillis
SchemaGetter.md: parseJson
docs/migration/exports/effect/cluster/
DeliverAt.md: toMillis
docs/migration/exports/effect/encoding/
Jsonc.md: parseConfigFileTextToJson
docs/migration/exports/tools/npm-promote/
Workspace.md: packageJson
docs/specs/
api-spec-all.md: DEFAULT_RELEASE_DEADLINE_MS, parseJson
behaviour-spec-all.md: parseJson
docs/specs/api-sources/
core.d.ts, core.typetest.ts: DEFAULT_RELEASE_DEADLINE_MS
packages/cli/etc/
cli.api.md: RunContext, packageJsonPath
packages/core/docs/
default-release-deadline-ms.md: DEFAULT_RELEASE_DEADLINE_MS
hook-fields.md, main-context.md, run-context.md: RunContext, detachGraceMs
op.md, run-args.md, run-hook.md, run.md, work.md: RunContext
packages/core/etc/
core.api.md: DEFAULT_RELEASE_DEADLINE_MS, RunContext
packages/kernel/
README.md: abortableWait
packages/kernel/etc/
kernel.api.md: RunContext, detachGraceMs
```
</details>

## Syntax shapes and near misses

| Form | Expected result and case |
| --- | --- |
| Named, alias, namespace, built-in, subpath, other module, nested and type-only imports and re-exports | Check local bindings and exported names once. Keep clean aliases, skip the imported side. Static namespace value reads skip the property. A qualified type name remains visible. [VCR-04], [VCR-08] |
| Parameter, const, nested var, enum or namespace shadowing | Each owned banned spelling reports, with no automatic rewrite. [VCR-05] |
| Repeated operands and nested calls | One report per identifier position regardless of depth. [VCR-05] |
| Type references, type queries, bases, implements, optional members, unions, intersections, generic arguments and index signatures | Visit identifier nodes even with unresolved types or any. Quoted type indexes have no identifier. [VCR-06] |
| Parentheses, assertions, non-null, satisfies, optional chaining | Wrappers preserve the result. Static property reads remain excluded. [VCR-06] |
| Value passing, new, assignment, typeof, void, computed or shorthand use | Report actual identifier values. Static external keys and quoted indexes stay untouched. [VCR-06] |
| Comments, escaped quotes, separators and string text | No syntax hit. The documentation scanner still checks declarations in supported fences. [VCR-07] |
| Second run, partially converted file | Identical output, remaining old uses still report. [VCR-07], [V-2025-2] |
| Empty, malformed, missing fields, CRLF and repeated flags | Empty code is clean, parser errors retain position. Empty list gives no selector. Bad rows fail with index. Retain CLI option validation and quoted project paths. [VSL-07], [V-2025-4], [VCR-07] |
| Type computation | The generated rule reads syntax only. The separate rename probe follows symbols and records unresolved cases. No lint autofix. [VCR-08] |

## Hostile input, interruptions and restarts

* For each parser input, command argument, exported builder row, place, pattern, settings object and nested list, read each field once into a local snapshot before use. Validate shape and entries, rejecting null, missing required fields, invalid types and unstable or throwing access before writing. A getter returning different values is observed only at first read. Do not use prototype keys for lookup. Exercise [VSL-07] and [V-2025-4]. Plain decoded JSON cannot contain a proxy, but injected values can.
* Read each config, state, backup and answer once per attempt. Reject unreadable or malformed inputs distinctly, allow null only where the schema permits it, validate numeric range and converted arrays, preserve unknown-key diagnostics. [CKNK-2025-1] through [CKNK-2025-3], [ADSF-2025-2], [AD-SVJ-2025-2].
* Generator writes are synchronous. If validation or the first write fails, do not attempt the second. An interrupted or second-write failure must leave check mode able to detect stale output. Repeat the command against the current source, rechecking it before replacement. Concurrent identical writes give the same bytes. Verify both after a conflicting change. [V-2025-2], [V-2025-3].
* For state and answer replacement, retain existing synchronized storage. After waits, recheck lock ownership and source revision before writing. On cancellation, write failure, drain or immediate stop, retain a readable old or new record. Recover using a valid backup under existing rules. A second owner must reread the current state and never repeat scaling. [ADSF-2025-2] through [ADSF-2025-4], [AD-SVJ-2025-2].

| End or restart | Required verification |
| --- | --- |
| Normal completion and `--once` | Persist the new schema, compare elapsed times and cadence. [ADSF-2025-1], [AD-SVJ-2025-1] |
| Retry after follow-up | Keep the original deadline, no second multiplication. [ADSF-2025-1] |
| Stop now and drain | Before and after each replacement, recover the last valid record. [ADSF-2025-3] |
| Resume an existing worktree | Reuse the run, slot and job identities, holding the lock, without resetting clocks. [ADSF-2025-4] |

## Standards and review

ST-21 keeps the naming change in one PR. ST-22 governs subjects and trailers. ST-46 requires independently written rows and fixtures. EA-01 and EA-04 keep the builder and migration focused. PC-121, PC-063 and PC-108 govern words, initialisms and units. PC-053 covers boundary errors and restarts. Review especially changes of milliseconds, mixed-version reads, foreign API aliases, duplicate export reporting and any line claimed for rename credit. No change to a gate budget is authorized.

## Caveats, rollout and rollback

Removed obsolete work after #3449, #3506, #3533, #3558, #3561, #3574, #4267, #4916 and #5055. The old borrowed file, pick and telemetry paths, preflight model, template, deleted fixtures and old test locations cannot be used. No API map target, allowance files, debt list, inline disable or new file under `tools/scripts/` (DL-580). The lint source is `tools/config/lint/borrowed.ts`. [Director measurements]({{url:0}}) records checks that have actually run.

The PR must tell each operator to drain the old runner, back up config, state and answers, update the config with the binary, then restart one owner and check the effective delays, job cadence and state version before resuming the fleet. Do not run a v4 writer against v5 data. Roll back by stopping the upgraded runner and restoring a consistent snapshot with its matching binary. Preserve later work for reconciliation before restoring.

## Dependencies

Depends on #4131

The director needs trailer support, a language-service rename request and spec parity evidence. A separate owner decision is needed for the 100-path boundary. Do not infer a size waiver from #2426. Before the next hand-off, repeat the measured script and obtain a clean plan-base check and applied-patch evidence for the final commit grouping. #5259 is concurrent work, not a dependency.

## Original issue text

Bring the vocabulary list up to date with every naming decision and generate lint config from it (DL-306). Done when a fixture with each banned name fails with that row's message, the check still covers docs samples, specs and `.d.ts`, and a row without a DL id fails the check.
