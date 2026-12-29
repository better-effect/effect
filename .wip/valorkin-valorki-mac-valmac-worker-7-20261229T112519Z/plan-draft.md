Base: daafd8ffabe00d2c35e5a558bce86a20bbcb30ce

## 🎯 What

Rename the duration field on `BreakerOptions` and `BREAKER_DEFAULTS` from `open` to `cooldown` in `@better-effect/schedule`. Keep the duration in milliseconds and preserve the breaker’s behaviour.

## 🧠 Why

Planning #344 exposed a mismatch at `95e2e047c24477145418a504f0f647ecb9c889ce`. DL-566 says “The breaker option and BREAKER_DEFAULTS field that sets how long the breaker stays open before a half-open trial is named cooldown (was openMs).” The owner rejected `open` because it also names a state.

The implementation from #267 in `packages/schedule/src/breaker.ts` reads `open = BREAKER_DEFAULTS.open`. The public report in `packages/schedule/etc/schedule.api.md` declares `readonly open?: number` and `readonly open: 30000`. A generated call with `cooldown: 1200` fails the object literal type check. If passed through untyped code, the current breaker ignores that value and waits 30 seconds. #344 needs the decided option in a separately shipped schedule change.

The same mismatch remains at Base. The decision log in `docs/architecture/arc42/D1.md` gives the following constraints. No later row changes the duration decision.

- DL-566 also says “Default 30000 ms.” Use `cooldown` for the option and default, including the kit re-export. This replaces the duration spelling from DL-101 and leaves state names alone.
- DL-89 says “trip after **5** consecutive failures, open **30 000 ms**, **1** half-open trial”. Preserve the frozen defaults and verify BRK-26.
- DL-168 says “Unit-free duration names, values in milliseconds.” Pass the value through without scaling.
- DL-171 says “`retryAfter` is `0` while half-open with all trial slots taken; while open it is the time left, rounded up to whole ms.” Preserve the calculation and both gate paths. BRK-03, BRK-22 and BRK-29 cover this.
- DL-180 specifies “no compatibility overloads, shims or aliases”. Remove the old field outright, including on the default object.
- DL-359 says “A pure rename (a name changes, behaviour does not) is a rename repair: one commit by one worker, no RED/GREEN split.” The same row puts the regenerated API reports and the changeset in that commit. So the source, specs, docs, generated files and changeset of this rename are one commit. Keep the test titles and passing counts. DL-531 later says “Remove the frozen-tests check completely”. The reviewer still checks test strength.
- DL-173 says “CI fails when a report changes without a changeset.” Include a schedule changeset in this PR.
- DL-486 says “A plan that changes a public export in src lists the API report, a changeset, and the doc page with its runnable sample.” Refresh the report and the CircuitOpen example. DL-217 says “Public exports keep a short doc comment with a link; every code sample runs.” Keep the existing summaries and run the samples.
- DL-575 says “The migration writes imports from the kit by default (@better-effect/kit with one subpath for each package).” Prove both import paths here. #344 owns the rewrite.

## ✅ Acceptance criteria

1. **Given** a consumer of `@better-effect/schedule` or `@better-effect/kit/schedule`, **when** it compiles `breaker({ failureThreshold: 2, cooldown: 1200, halfOpenTrials: 1 })(op)`, **then** the call typechecks and `BREAKER_DEFAULTS.cooldown` has literal type and value `30000`.
2. **Given** an old caller, **when** it uses a fresh options literal with `open` or reads `BREAKER_DEFAULTS.open`, **then** type checking fails. Migrate the caller by changing that property to `cooldown` with the same numeric value. Ship no alias.
3. **Given** a tripped breaker with a 1200 ms cooldown, **when** the injected clock reaches 1199 ms and then 1200 ms after opening, **then** the first call fails with `CircuitOpen` and `retryAfter: 1` and the next admits a trial. Preserve zero, invalid-duration handling and the single read of the option.
4. **Given** callers that omit the option and existing store records, **when** the breaker runs, **then** the 30,000 ms default, failure counting, trial admission and stored state names stay unchanged.
5. **Given** the change, **when** `pnpm check` runs, **then** every gate passes.

## 📦 Public API & types

Breaking field rename. Keep the factory, exports, optionality, units and return types. The name `cooldown` identifies the interval before the next trial and distinguishes it from the `open` state (DL-566).

## ⚙️ Runtime & behaviour

Use the caller’s duration in both memory and store modes. Preserve `BreakerRecord.state` values, including `'open'`, and the wire representation of stored records.

## 📚 Docs & migration

Show the one-property migration in the changeset and update the schedule examples, API report and repository-owned declaration and type examples. Coordinate overlapping spec edits with #4415.

## 🚫 Out of scope

- The Effect rewrite and reporting in #344, vocabulary generator in #2025 and store contract work in #4415.
- New options, changes to failure classification, and edits to the architecture mirror.
- The invalid-duration message, which still says “open time”: #5525.

## Rename workflow

**Rename repair.** One worker owns the following list. An independent reviewer from another vendor checks the test evidence before code review. No RED or GREEN split.

RED files: none

GREEN files: none

The complete mapping is `BreakerOptions.open` → `BreakerOptions.cooldown`, `BREAKER_DEFAULTS.open` → `BREAKER_DEFAULTS.cooldown`, `Limits.open` → `Limits.cooldown` and the corresponding `open` → `cooldown` bindings in `breaker`, `limitsOf`, BRK-05 and BRK-40. The same mapping holds for the fixture keys, accessor, metadata, declaration copies and example. Never replace every occurrence of the word.

**Prerequisite for PR #5541.** Wait for {{issue:rollout}} before the restore. The director handling this branch must accept `change.trailers` and write those lines to the commit. #4131 shipped in #5515 at `bbfb54db23c71abb5ee6ddf2de6fa713900f8044`. At Base, `ze-factory/domain/work-order/src/result-schema.ts` defines the trailer array, `ze-factory/domain/work-order/src/result-change.ts` validates distinct names and `ze-factory/domain/director/src/proposal-common.ts` joins the subject, blank line and trailers for `commitStaged`. The planning order issued from `53c0a9a2cc` used a closed `change` schema with only `base`, `message`, `patch` and `remove`. Verify the deployed version and the fresh order’s schema before touching the branch. Leave the generated `result.schema.json` untouched. If support is missing or intake rejects the trailer, stop and report the blocker. Never drop the trailer, append it to the one-line subject or put it in another commit.

**The branch still needs the repair.** PR #5541 at `f929d62b5a768eba1b87afe8a5ed1c0ec826d72c` has the right 15 files together but lacks the DL-359 trailer. Keep this PR and all pushed history. No amend, reset, rebase or force push. After the prerequisite, one worker sends two successive `change` results, each alone with `needs-input`, empty effects and no requests. Use the head confirmed by the director for each `change.base`. Follow the order’s static checks before sending the first change. Inspect the actual commits before requesting a push. On resumption, check the last confirmed head and continue from the last verified step without duplicating a commit.

1. **Restore and measure.** Record the SHA of main incorporated by the director for this run. Restore the 14 existing files below from that revision and remove `.changeset/schedule-breaker-cooldown.md` with `change.remove`. Use `chore(schedule): restore the breaker files before the one rename commit` with no trailer. Check the restore tree equals that specific main tree. On this clean restore request the two baseline suites in step 5 before editing again.
2. **Rename and inspect.** Apply step 3 and the file blocks to the restore. Include all source, specs, helper, conformance row, spec copies, doc example and changeset in one change. The director includes the regenerated API report and doc pages in that commit. Use `refactor(schedule): rename the breaker duration from open to cooldown (DL-566)` as the subject and `["Rename-only: open -> cooldown"]` as `change.trailers`. Read the full message of the resulting commit with `git show -s --format=%B HEAD` on the confirmed head. Require that subject, a blank line and exactly one `Rename-only: open -> cooldown` trailer. Check its parent is the restore and its diff contains exactly the 15 files below. Do not hand off if any check fails.
3. **Identifiers.** Follow the TypeScript language-service rename with `providePrefixAndSuffixTextForRename: false`. Use the 15-file change from `76e90323d960e0f65e167225966f7e0a8f214e65` to `f929d62b5a768eba1b87afe8a5ed1c0ec826d72c` as the reference. For each file start from the main revision recorded in step 1 and apply only the mapped edits. Preserve all unrelated changes, including those after Base and the `sync` / `taskMap` row from #5504. Review the five lines of comments and strings separately because the language service skips them.
   - Check the two `breaker` comment lines in `docs/specs/api-sources/schedule.d.ts`.
   - Check the sorted `FIELDS` list and the read label `'cooldown'` in `packages/schedule/test/breaker-options.spec.ts`.
   - In `tools/scripts/test/conformance/options-read-once.spec.ts` change only the `field` string of the `schedule` / `breaker` row from `failureThreshold, open, halfOpenTrials, store, key` to `failureThreshold, cooldown, halfOpenTrials, store, key`.
4. **Scratch checks.** Send the consumer test, boundary spec and rename probe below as separate request patches. Keep all three out of the branch and the suite counts. Scratch requests see pushed commits. A result from the old PR head or a synthetic merge cannot establish evidence for the new commit.
5. **Proof in the PR body.** Compare `schedule:test` and `tools:test-quality-gates` on the clean restore and the clean rename commit. In the implementation order use `run-target` with no base or patch at each confirmed head, with identical configuration and filters. Repeat the static checks and `tools-repo-checks:test` on the final tree. Investigate any drift before handoff. Update PR #5541 with the main, restore and rename SHAs, full commit message, file comparison and passed, failed and skipped counts for both trees. Keep `Closes #5446`. Identify any checks awaiting the pushed head.
6. **Verify the pushed head.** Recheck the full message, parent and changed paths at the pushed SHA. Compare with the restore for the mapped changes and with `f929d62b5a` for changes inherited from main. The conformance diff must contain only the breaker field edit and the aggregate only the four schedule edits. Request all three scratch checks with `base` set to `issue-branch`. Confirm the probe’s merge base matches the recorded main revision and its tree equals the restore. Repeat the two suites, doc freshness and API copy checks on the pushed SHA. Record the title comparison, counts, public types and timing evidence against that SHA on PR #5541. A reviewer from another vendor independently checks the evidence before approval. Require fresh CI for AC5.

**The tool of the rename.** DL-359 asks for the language-service rename. A worker edits with file tools only, and the director has no request that writes a rename into the branch. Until #5502 adds one, the probe is the proof: it runs the real rename on the base and compares each identifier with the head. This deviation ends when #5502 merges. This deviation covers only the identifier edits. The commit trailer remains mandatory.

**Size gate.** `pr-size` on main refuses the rename credit of a commit that adds a file, and it refuses it here also for the sorted `FIELDS`. The refusal is a warning. The gate then counts the lines, which are far below its limit of 2000. #2848 repairs the gate so that a new changeset stays in the rename commit, as DL-359 decides. Do not split the commit to obtain the credit.

## Coverage by criterion

| AC | Evidence to preserve and repeat |
| --- | --- |
| 1 | In the temporary consumer type test below, typecheck both public imports and assign each default to a `30000` literal. BRK-26 in `packages/schedule/test/breaker.spec.ts` proves the runtime object. KR-07 in `tools/scripts/test/kit-reexports.spec.ts` checks the kit forwarding file. |
| 2 | For each import, check a fresh literal with the old field and a direct old default read separately with `@ts-expect-error`. An accepted alias makes a directive unused. BRK-26 also checks the exact default keys. Structural assignment through a variable with other valid fields need not trigger excess-property checks. |
| 3 | BCDP-01 and BCDP-02 below test the exact boundary. BRK-22/23/28 in `packages/schedule/test/breaker.spec.ts`, BRK-29 in `packages/schedule/test/breaker-store.spec.ts` and BRK-40/42/43 in `packages/schedule/test/breaker-options.spec.ts` check rounding, rejection, zero, validation and access. |
| 4 | BRK-01/03/05/17/18/19/20/21/26 in `packages/schedule/test/breaker.spec.ts` cover counting, omitted values and trials. BRK-13/29/30/46/47 in `packages/schedule/test/breaker-store.spec.ts` exercise existing records, JSON and sharing. `packages/schedule/test/typetest-breaker-options.ts` keeps omitted options, store/key pairing and inferred results compiling. |
| 5 | The CI jobs of the pushed head run the full check, including the schedule suite, `packages/tools/repo-checks/test/api-spec-copies.spec.ts` SPCO-05, `tools/scripts/test/doc-pages-current.spec.ts` DP-15 and the runnable samples. A worker cannot ask for `pnpm check`: no request kind runs it. So CI on the final head establishes AC5. The jobs `Verdict` and `CI` stay red until the review approves the head. A person or the director may add a local run. |

## Backbone

None. The optional readonly number and the frozen readonly literal move atomically. Both the old and final factory types are `breaker(options?: BreakerOptions): <O extends AnyOp>(target: O) => Op<ValueOf<O>, ErrorOf<O> | CircuitOpen, Deps<O>>`. No stub or two-shape intermediate API. The gate receives the same validated number and records contain no duration option.

## 🛠️ How (one PR closes this issue)

“The rename commit” is the commit of step 2 above. It holds all 15 files.

### packages/schedule/test/breaker-options.spec.ts

- Who: Rename worker and independent test reviewer.
- What: Update BRK-40, BRK-42, BRK-43 and their shared `FIELDS` list.
- Where: Schedule project (scope:lib, type:package). Keep the existing imports.
- When: In the rename commit with the new option and default.
- Why: AC3, DL-566, PC-019. `reads.toSorted()` compares every field including its multiplicity.
- How: 1. Use `cooldown` for the invalid inputs, getter, read label and values before and after mutation. 2. Expect `['cooldown', 'failureThreshold', 'halfOpenTrials', 'key', 'store']` in sorted order. 3. Preserve the validation message and getter exceptions. Run `schedule:test`.

### packages/schedule/test/breaker.spec.ts

- Who: Rename worker and independent test reviewer.
- What: Migrate BRK-05, BRK-11, BRK-22, BRK-23, BRK-26 and BRK-28.
- Where: Schedule project (scope:lib, type:package). Keep the existing imports.
- When: In the rename commit with the new option and default.
- Why: AC1–4, DL-89, DL-171 and DL-566. These cases distinguish a supplied duration from the default.
- How: 1. Rename the loop variable, shorthand and duration keys, including the exact frozen object expectation. 2. Keep every numeric value, title and assertion, including the 1000.5 ms rounding case and the 0 ms trial cap. Run `schedule:test`.

### packages/schedule/test/breaker-store.spec.ts

- Who: Rename worker and independent test reviewer.
- What: Use `cooldown: 1200` in the BRK-29 options shared with the store.
- Where: Schedule project (scope:lib, type:package). Keep the existing imports.
- When: In the rename commit with the new option and default.
- Why: AC3–4, DL-171. The key, `openedAt` and wire form belong to persisted state.
- How: 1. Rename only the duration property. 2. Keep the two failures, `state: 'open'`, JSON round trip and keyed 1200 ms rejection. Run `schedule:test`.

### packages/schedule/test/support/breaker.ts

- Who: Rename worker and independent test reviewer.
- What: Change `pastOpen` to advance by `options.cooldown ?? OPEN`.
- Where: Schedule project (scope:lib, type:package). Keep the existing imports.
- When: In the rename commit with the new option and default.
- Why: AC3–4, DL-89 and DL-566. Zero must survive the fallback.
- How: 1. Rename the property access. 2. Leave the independent 30,000 ms oracle `OPEN` and `shown` intact. Check BRK-05 and BRK-28 under `schedule:test`.

### tools/scripts/test/conformance/options-read-once.spec.ts

- Who: Rename worker and independent test reviewer.
- What: Update the `schedule` / `breaker` row of `OPTION_SITES`.
- Where: Tools project (scope:tooling), conformance tests. Keep existing imports.
- When: In the rename commit with the new option and default.
- Why: AC3, PC-019. The conformance inventory must identify the getter tested by BRK-42 and BRK-43.
- How: 1. Start from the main revision in step 1. In `OPTION_SITES`, replace `field: 'failureThreshold, open, halfOpenTrials, store, key'` with `field: 'failureThreshold, cooldown, halfOpenTrials, store, key'` on `schedule` / `breaker` only. Keep its `provedIn` and all titles. 2. Compare the whole file against that baseline. Keep #5504’s `sync` / `taskMap` row with `field: 'ifBusy, signal'` and `provedIn: 'packages/sync/test/task-map.spec.ts'`. 3. Run `tools:test-quality-gates`. PC-019:1 checks package coverage and the files referenced by retained rows. The `gate` and `channel` rows also cover `sync`, so the diff check is needed to detect a lost `taskMap` row. BRK-42 verifies actual reads.

### packages/schedule/src/breaker.ts

- Who: Rename worker and code reviewer.
- What: Change `readonly open?: number` to `readonly cooldown?: number` and the frozen `open: 30_000` to `cooldown: 30_000`. Propagate the binding through `breaker` and `limitsOf`.
- Where: Schedule project (scope:lib, type:package). Keep the existing imports.
- When: In the rename commit.
- Why: AC1–4, DL-566 and PC-108. `BreakerOptions.cooldown` reads as the wait before a trial. `BREAKER_DEFAULTS.cooldown` supplies the same interval on omission. DL-566 settles both names.
- How: 1. Destructure `cooldown = BREAKER_DEFAULTS.cooldown` once. 2. Apply the existing nonnegative finite check and unchanged RangeError text. 3. Compute `trialLimit = Math.max(cooldown, BREAKER_DEFAULTS.cooldown)` and return `cooldown` in `Limits`. Keep the rejection text and store/key union. Retain the summary and `@see` link for `BreakerOptions`, `BREAKER_DEFAULTS`, `CircuitOpen` and `breaker`. Run `schedule:typecheck`, `kit:typecheck` and `schedule:test`.

### packages/schedule/src/breaker-record.ts

- Who: Rename worker and code reviewer.
- What: Rename `Limits.open` and the `waitLeft` operand to `limits.cooldown`.
- Where: Schedule project (scope:lib, type:package). Keep the existing imports.
- When: In the rename commit with the new option and default.
- Why: AC3–4, DL-168 and DL-171. Both gates use this calculation and old records must remain readable.
- How: 1. Preserve `exact(limits.cooldown) + exact(record.openedAt) - exact(now)` and all rounding and clamping logic. 2. Leave `BreakerRecord`, `opened`, `isState`, admission and ending transitions intact. Keep the `BreakerRecord` summary and `@see` link. Run BRK-22, BRK-29 and both temporary boundary cases.

### packages/schedule/etc/schedule.api.md

- Who: Rename worker and code reviewer.
- What: Regenerate the two public member declarations for `BREAKER_DEFAULTS` and `BreakerOptions`.
- Where: Schedule project (scope:lib, type:package), generated API Extractor report. No imports added.
- When: After the source rename, in the same rename commit.
- Why: AC1–2 and AC4, DL-173, DL-359 and DL-486. Consumers see the literal, optionality and state union.
- How: 1. The director runs `pnpm nx run schedule:api-report-write`. No hand edits. 2. Check that the only changes are `readonly cooldown: 30000` and `readonly cooldown?: number`. The gate `api-report` checks freshness.

### packages/schedule/docs/breaker-options.md

- Who: Rename worker and code reviewer.
- What: Refresh the `BreakerOptions` declaration fence.
- Where: Schedule reference pages (scope:lib, type:package). Keep the current example imports.
- When: After the declaration change, in the rename commit.
- Why: AC1–2, DL-486. The page must show the optional name and retain the store union.
- How: 1. The director generates it with `pnpm nx run tools:doc-pages -- --package schedule` from the updated source. 2. Check only the optional duration changed and run DP-15.

### packages/schedule/docs/breaker-defaults.md

- Who: Rename worker and code reviewer.
- What: Refresh the `BREAKER_DEFAULTS` declaration fence.
- Where: Schedule reference pages (scope:lib, type:package). Keep the current example imports.
- When: After the default change, in the rename commit.
- Why: AC1 and AC4, DL-89 and DL-486. The published default is the literal 30000.
- How: 1. The director generates it via `tools:doc-pages` for schedule. 2. Verify `readonly cooldown: 30000`, the other defaults and DP-15.

### packages/schedule/docs/circuit-open.md

- Who: Rename worker and code reviewer.
- What: Migrate the runnable `search` example under `## Examples`.
- Where: Schedule reference pages (scope:lib, type:package). Keep the current example imports.
- When: In the rename commit with the new option and default.
- Why: AC1–3, DL-217. A real consumer exercises the renamed option.
- How: 1. Set `cooldown: 10_000` in place of `open: 10_000`. 2. Preserve the positive `retryAfter` bound of 10,000 ms and `CircuitOpen` name. `tools:doc-samples` runs the sample.

### docs/specs/api-sources/schedule.d.ts

- Who: Rename worker and code reviewer.
- What: Update the default, optional member, curried call and named period in the section on circuit breakers and rate limiters.
- Where: Repository API specifications for schedule. No new imports or runtime dependency.
- When: In the rename commit with the new option and default.
- Why: AC1–4, DL-566 and PC-108. Keep the source declaration consistent with the duration in the package.
- How: 1. Use `cooldown` at the four duration references. 2. Retain the wording that distinguishes the open state and the millisecond unit. Leave the store contract to #4415. Verify SPCO-05.

### docs/specs/api-sources/schedule.typetest.ts

- Who: Rename worker and code reviewer.
- What: Migrate the `guarded` call in H11, Breaker and limiter.
- Where: Repository API specifications for schedule. No new imports or runtime dependency.
- When: In the rename commit with the new option and default.
- Why: AC1–2, DL-566. This is the type example for the specification’s own declarations.
- How: 1. Change only `open: 30_000` to `cooldown: 30_000`. 2. Preserve the `charge` result expectation and the existing spec-only key example pending #4415. Use the actual public imports for the separate consumer test.

### docs/specs/api-spec-all.md

- Who: Rename worker and code reviewer.
- What: Mirror the duration references in the embedded `@better-effect/schedule` declaration.
- Where: Repository API specifications for schedule. No new imports or runtime dependency.
- When: With the declaration in the rename commit, preserving any already-landed #4415 work.
- Why: AC1–2 and AC5, DL-566. SPCO-05 compares the changed source with its copy.
- How: 1. Start from the main revision in step 1, preserving #5492 and #5544. 2. In the `@better-effect/schedule` section alone, mirror the two member edits and two `breaker` comment edits from `docs/specs/api-sources/schedule.d.ts`. Each target occurs once in that section at Base. 3. Leave the other sections intact, including `GateOptions` with `readonly open?: boolean` in `@better-effect/sync`. Run `tools-repo-checks:test` for SPCO-05.

### .changeset/schedule-breaker-cooldown.md (new)

- Who: Rename worker and code reviewer.
- What: Add a patch changeset for `@better-effect/schedule` describing the breaking migration on both import paths.
- Where: Root Changesets directory. Use the schedule alpha patch convention and no imports.
- When: In the rename commit, together with the source and the API report (DL-359). It has no commit of its own.
- Why: AC1–2 and AC4–5, DL-173, DL-180, DL-359 and DL-486. Untyped consumers need explicit guidance.
- How: 1. Show `breaker({ open: 1200 })` → `breaker({ cooldown: 1200 })` and `BREAKER_DEFAULTS.open` → `BREAKER_DEFAULTS.cooldown`. 2. State that milliseconds and stored `'open'` persist and an old JS key alone falls back to 30,000 ms. The text of the file at `f929d62b5a768eba1b87afe8a5ed1c0ec826d72c` already says this. Reuse it if main has no changes to this file. The changeset gate checks it in CI.

## Readers

- `packages/schedule/src/index.ts`, `packages/kit/src/schedule.ts` and `packages/kit/package.json` already forward the named exports and subpath. No new export, import or entry point. The generated kit inventory in `packages/tools/new-package/test/fixtures/rendered-packages.json` and the export lists in `packages/schedule/README.md` therefore stay current. `packages/lint/test/fixtures/typed/schedule-shim.d.ts` re-exports the same entry and needs no new line.
- `packages/schedule/src/breaker-gate.ts` passes `Limits` through to admission, completion and `waitLeft`. It only compares `'open'` as a state. `packages/schedule/test/retry-attempt.spec.ts` imports the unaffected `ignoresAbort` helper. `tools/scripts/test/conformance/counts.spec.ts` tracks failure and trial counts, which keep their names.
- `packages/schedule/docs/breaker.md` uses omitted options and a defaults spread. Its `'open'` assertion checks a stored record. `packages/schedule/docs/breaker-record.md` documents that unchanged record. `packages/schedule/test/package-docs.spec.ts` SPOL-19 checks packed paths. No page moves. `tools/scripts/doc-pages.ts` regenerates the declaration fences, and `tools/scripts/test/doc-pages-current.spec.ts` checks freshness.
- `tools/config/lint/public-entries.ts`, `.oxlintrc.json` and `packages/tools/repo-checks/test/lint-config/repo-scopes.spec.ts` RC-09 concern exported symbols. The two changed keys are members. `tools/scripts/test/changed-lint-public.spec.ts` uses the schedule barrel and retry file. `tools/project.json` already includes the conformance directory in `test-quality-gates`.
- `packages/tools/repo-checks/test/api-spec-copies.spec.ts` and `packages/tools/repo-checks/test/support/spec-copies.ts` require synchronized declarations. `packages/tools/repo-checks/test/api-source-exports.spec.ts` checks the schedule export count and retry declarations. Neither changes. `packages/tools/repo-checks/test/lint/api-source-presets-repo.spec.ts` and `packages/tools/repo-checks/test/lint/upgrade-names-repo.spec.ts` read other sections of the same aggregate.
- `tools/scripts/vocabulary-model.ts` scans the spec source folder. `tools/scripts/test/vocabulary-check.spec.ts` refers to the aggregate. `tools/scripts/vocabulary.json` has no breaker duration entry to rename. A blanket ban on `open` would catch valid states. Vocabulary generation stays with #2025.
- `packages/schedule/tsconfig.lib.json`, `packages/schedule/tsconfig.spec.json` and `tools/tsconfig.spec.json` select files by pattern. `packages/tools/repo-checks/test/repo-tool-targets.spec.ts`, `tools/scripts/test/entry-package.spec.ts` and `tools/scripts/test/package-check.spec.ts` name the folder `tools/scripts/test`. No file moves and no source file is new, so they stay as they are.
- `packages/lint/test/rules/no-mixed-breakers.spec.ts` pins the import name. `packages/lint/test/rules/no-magic-option-values.spec.ts` uses synthetic nested `policy.openMs` text. Neither is an old option caller. The earlier proposals in `docs/conversion/C25-effect-persistence-01.md` and `docs/migration/exports/effect/persistence/CircuitBreaker.md` use other APIs. `.changeset/schedule-breaker.md` only names the exports. Keep those texts unchanged.

## Hostile input

| Input | Existing behaviour to keep | Evidence |
| --- | --- | --- |
| Caller options, including proxies | Destructure `failureThreshold`, `cooldown`, `halfOpenTrials`, `store`, `key` in order, once each until a throw. No read of `open`. A throwing getter or trap propagates immediately. Later mutation cannot change the captured values. Omission or `undefined` gets defaults. A null bag fails destructuring. Null, nonnumeric, negative or nonfinite durations fail the same range check. Zero and finite fractions remain valid. | BRK-38–43, BRK-22, BRK-26 and BRK-28. No separate case for null or proxies because the destructuring and numeric guard are unchanged. |
| Stored state and supplied store | The store retains identity. Read the selected method per call. `recordOf` reads each field once from a record and copies trials. Missing or malformed values give fresh state. A throwing method, proxy trap or getter is an unanswered operation and invokes fallback. Preserve the last seen state. | BRK-08/16/34/44/54. |
| Target operation and context | No new reads. The existing gate uses the injected clock at admission and completion. Rejected calls skip the target. An unreadable result still counts as a failure. | BRK-01/22/49/50 and BCDP-01/02. |

Input forms: none. This change adds no parser or code reader.

Near misses: none. There is no new classifier. Existing state literals, `openedAt`, rejection messages, unrelated `open` bindings and test titles stay intact.

## Interruptions

No new wait or write. The renamed scalar is captured before admission and never serialized. Retain the following paths.

| Point | Result and coverage |
| --- | --- |
| Admission, clock and trial slots | Abort before entry skips the target. A cancelled trial releases its slot. A stopped holder expires by the same trial limit. Competing callers share the limit. BRK-03/04/05/07/12/13/28. |
| Store reads and reservation writes | Abort stops the wait. Timeouts and failures use memory. During an outage one caller probes recovery and the others proceed locally. Existing wire state loads unchanged. BRK-08/09/10/14/29/33/45/51. |
| Target completion and save | Preserve finalization, the period comparison after reload, stale-result handling and fallback on failed writes. Trial failure starts a new interval. BRK-06/19/35/36/44/48/53. The existing cross-server race without compare-and-set is outside the rename. |

## Measurements

At Base `daafd8ffabe00d2c35e5a558bce86a20bbcb30ce`, the director’s plan-base check exited 0. None of the 15 planned files changed since `42e4ad4840ed19109151feed18321edf66203728`. The two temporary consumer and boundary paths are intentionally absent. #5554 added three migration cases to a cited spec. To reproduce the measurements, apply the 15-file diff from `76e90323d960e0f65e167225966f7e0a8f214e65` to `f929d62b5a768eba1b87afe8a5ed1c0ec826d72c` to Base without any scratch tests.

- `pnpm nx run tools:changed-lint --output-style=static` exited 0 for both the director’s blank-line check and the proposed diff. Each checked 7 files and found 0 findings. Unconverted files: none.
- On the proposed diff, `run-tests` for `tools/scripts/test/render-export-migration.spec.ts` exited 0 with 24 passed, 0 failed and 0 skipped. The three additional cases cover Graph, BigDecimal and Rational.

The following earlier schedule, kit and migration results were measured at `727b3df8e0a05b9e0cfd7ba74355ebb96cdf24c8`. Each command exited 0.

| Command or run | Observed result |
| --- | --- |
| `pnpm nx run schedule:test`, before and after the rename | 173 passed in 20 files on each tree, 0 failed and 0 skipped. |
| `pnpm nx run schedule:typecheck` and `pnpm nx run kit:typecheck` | Both passed. The kit run included the temporary type test below. |
| Rstest on the scratch boundary test | Both cases passed. The helper returns a number only for a `CircuitOpen` failure. |
| Rstest by file on the proposed diff without either temporary test | `packages/schedule/test/breaker.spec.ts` 25, `packages/schedule/test/breaker-options.spec.ts` 6, `packages/schedule/test/breaker-store.spec.ts` 24, `tools/scripts/test/kit-reexports.spec.ts` 12, `tools/scripts/test/render-export-migration.spec.ts` 21. All passed. |

For the table below only, the measured revision was `42e4ad4840ed19109151feed18321edf66203728`. The director ran each check with exit code 0. The proposed patch used the hunks from `8fc94d74ca11c768c840f9feca1570c33bed9e74` to `643e2626248ac8dcb4ec47dccc571b1366479a0c`, preserving #5504 and #5544. Only the four schedule targets in the aggregate and the single breaker field in the conformance file change. Temporary tests are excluded from suite counts.

| Run | Observed result |
| --- | --- |
| `pnpm nx run tools:test-quality-gates` on `42e4ad48` and again with the patch | Both runs had 320 passed in 24 files, 0 failed and 0 skipped. |
| `pnpm nx run tools-repo-checks:test` on patched `42e4ad48` | 798 passed in 114 files, 0 failed and 0 skipped. |
| `pnpm nx run tools:changed-lint` on `42e4ad48` with the director’s blank-line check and again with the proposed patch | Both runs checked 7 files and found 0 findings. No unconverted code files. |
| `run-tests` on patched `42e4ad48` for `tools/scripts/test/conformance/options-read-once.spec.ts` and `packages/tools/repo-checks/test/api-spec-copies.spec.ts` | 6 and 7 passed respectively, 0 failed and 0 skipped in either file. |
| The stored rename probe on the director’s `issue-branch-merged-with-main` scratch commit `c319e6dfae126a65600aa5988545deebf459a63c` | 2 passed, 0 failed and 0 skipped. The language-service rename matched all changed identifiers with no outside file. `rstest list` matched the schedule and `tools/scripts/test/conformance/options-read-once.spec.ts` titles against the merge base. |

PR #5541 reports 173 schedule and 320 tools quality passes on both `4563fee4` and `f929d62b`, with no failures or skips. [Code review round 2](https://github.com/better-effect/effect/pull/5541#issuecomment-8183700774) confirmed those head counts, titles, public types and both boundary cases. Its independent baseline attempts failed to apply the reverse patch, so step 1 measures the clean restore directly. Only Verdict, review/verdict and the dependent CI status failed on `f929d62b`. Repeat the comparisons on the next head. No system gate changes.

**Size.** Keep all assertions even if the `pr-size` gate gives no rename credit.

## Reproducing the temporary checks

These are scratch-only tests. Keep them out of the branch and out of the before/after suite counts. Send each as the `patch` of a request.

<details>
<summary>Consumer check for both public entry points</summary>

For AC1–2 place this in `packages/kit/test/typetest-breaker-cooldown.ts` and run `pnpm nx run kit:typecheck`. The kit spec configuration includes `test/**/*.ts` and its package resolves both import paths.

```ts
import type { Op } from '@better-effect/core';
import * as schedule from '@better-effect/schedule';
import * as kit from '@better-effect/kit/schedule';

declare const work: Op<number, never, object>;
schedule.breaker({ failureThreshold: 2, cooldown: 1200, halfOpenTrials: 1 })(work);
kit.breaker({ failureThreshold: 2, cooldown: 1200, halfOpenTrials: 1 })(work);
export const directDefault: 30000 = schedule.BREAKER_DEFAULTS.cooldown;
export const kitDefault: 30000 = kit.BREAKER_DEFAULTS.cooldown;
// @ts-expect-error -- only the cooldown field sets the duration
schedule.breaker({ failureThreshold: 2, open: 1200, halfOpenTrials: 1 })(work);
// @ts-expect-error -- the kit has no old duration option
kit.breaker({ failureThreshold: 2, open: 1200, halfOpenTrials: 1 })(work);
// @ts-expect-error -- the old default key is gone
schedule.BREAKER_DEFAULTS.open;
// @ts-expect-error -- the kit has no old default key
kit.BREAKER_DEFAULTS.open;
```

</details>

<details>
<summary>Memory and store checks at 1199 and 1200 ms</summary>

For AC3 place this in `packages/schedule/test/breaker-cooldown.spec.ts` and run `node node_modules/@rstest/core/bin/rstest.js run --reporter=md --passWithNoTests=false test/breaker-cooldown.spec.ts` from `packages/schedule`.

```ts
import { fakeClock } from '@better-effect/test';
import { expect, it } from '@rstest/core';
import { breaker } from '../src/index.ts';
import type { BreakerOptions } from '../src/index.ts';
import { KEY, bad, call, good, switchable, trip } from './support/breaker.ts';

async function atBoundary(options: BreakerOptions): Promise<void> {
  const clock = fakeClock();
  const guard = breaker({ ...options, failureThreshold: 2, cooldown: 1200, halfOpenTrials: 1 });
  await trip(guard(bad().op), clock, 2);
  const trial = good();
  const target = guard(trial.op);
  await clock.advance(1199);
  expect(await call(target, clock)).toBe(1);
  expect(trial.runs()).toBe(0);
  await clock.advance(1);
  expect(await call(target, clock)).toBe('ok');
  expect(trial.runs()).toBe(1);
}

it('[BCDP-01] memory admits a trial exactly at the cooldown boundary @DL-566', async () => {
  await atBoundary({});
});

it('[BCDP-02] a store admits a trial exactly at the cooldown boundary @DL-566', async () => {
  await atBoundary({ store: switchable().store, key: KEY });
});
```

</details>

The rename probe compares the merge base of `origin/main` with the committed head. Ask for `run-tests` with the spec `packages/schedule/test/rename-probe.spec.ts`, the `base` `issue-branch`, and a `patch` that adds this file. It needs a pushed head that holds the rename.

<details>
<summary>packages/schedule/test/rename-probe.spec.ts (scratch only)</summary>

```ts
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { expect, it } from '@rstest/core';
import type TS from 'typescript';

const root = path.resolve(process.cwd(), '../..');
const ts: typeof TS = createRequire(path.join(root, 'package.json'))('typescript');
const git = (...args: string[]): string =>
  execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 1e8 });
const base = git('merge-base', 'origin/main', 'HEAD').trim();
const files = git('diff', '--name-only', base, 'HEAD')
  .split('\n')
  .filter((file) => file.endsWith('.ts') && !file.includes('rename-probe'));
const abs = (file: string): string => path.join(root, file);
const before = new Map(files.map((file) => [abs(file), git('show', `${base}:${file}`)]));
const after = new Map(files.map((file) => [abs(file), readFileSync(abs(file), 'utf8')]));

interface Id {
  text: string;
  start: number;
}

function idsOf(file: string, text: string): Id[] {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const ids: Id[] = [];
  const visit = (node: TS.Node): void => {
    if (ts.isIdentifier(node)) ids.push({ text: node.text, start: node.getStart(source) });
    ts.forEachChild(node, visit);
  };
  visit(source);
  return ids;
}

function serviceOver(texts: Map<string, string>, versions: Map<string, number>) {
  const inPackage = ts.sys.readDirectory(
    abs('packages/schedule'),
    ['.ts'],
    ['node_modules', 'dist', 'out-tsc'],
    ['src/**/*', 'test/**/*'],
  );
  const names = [...new Set([...inPackage, ...texts.keys()])];
  return ts.createLanguageService({
    getCompilationSettings: () => ({
      target: ts.ScriptTarget.ESNext,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      customConditions: ['@better-effect/source'],
      allowImportingTsExtensions: true,
      noEmit: true,
      strict: true,
      skipLibCheck: true,
    }),
    getScriptFileNames: () => names,
    getScriptVersion: (file) => String(versions.get(file) ?? 0),
    getScriptSnapshot: (file) => {
      const text = texts.get(file) ?? ts.sys.readFile(file);
      return text === undefined ? undefined : ts.ScriptSnapshot.fromString(text);
    },
    getCurrentDirectory: () => root,
    getDefaultLibFileName: (options) => ts.getDefaultLibFilePath(options),
    fileExists: ts.sys.fileExists,
    readFile: (file) => texts.get(file) ?? ts.sys.readFile(file),
    readDirectory: ts.sys.readDirectory,
    directoryExists: ts.sys.directoryExists,
    getDirectories: ts.sys.getDirectories,
    realpath: ts.sys.realpath,
  });
}

it('the language-service rename of the base gives every renamed identifier of the head', () => {
  const texts = new Map(before);
  const versions = new Map<string, number>();
  const service = serviceOver(texts, versions);
  const seeds: string[] = [];
  const outside: string[] = [];
  const nextSeed = (file: string): Id | undefined => {
    const now = idsOf(file, texts.get(file) ?? '');
    const want = idsOf(file, after.get(file) ?? '');
    expect(now.length).toBe(want.length);
    const at = now.findIndex((id, index) => id.text !== want[index]?.text);
    if (at === -1) return undefined;
    expect([file, now[at]?.text, want[at]?.text]).toStrictEqual([file, 'open', 'cooldown']);
    return now[at];
  };
  const renameAt = (file: string, seed: Id): void => {
    const found =
      service.findRenameLocations(file, seed.start, false, false, {
        providePrefixAndSuffixTextForRename: false,
      }) ?? [];
    const spans = new Map<string, Set<number>>();
    for (const { fileName, textSpan } of found) {
      if (!texts.has(fileName)) outside.push(path.relative(root, fileName));
      spans.set(fileName, (spans.get(fileName) ?? new Set<number>()).add(textSpan.start));
    }
    const line = (texts.get(file) ?? '').slice(0, seed.start).split('\n').length;
    const total = [...spans.values()].reduce((sum, starts) => sum + starts.size, 0);
    seeds.push(`${path.relative(root, file)}:${String(line)} ${String(total)} locations`);
    expect(total).toBeGreaterThan(0);
    for (const [name, starts] of spans) {
      let text = texts.get(name);
      if (text === undefined) continue;
      for (const start of [...starts].toSorted((left, right) => right - left)) {
        text = `${text.slice(0, start)}cooldown${text.slice(start + 'open'.length)}`;
      }
      texts.set(name, text);
      versions.set(name, (versions.get(name) ?? 0) + 1);
    }
  };
  for (const file of texts.keys()) {
    for (let seed = nextSeed(file); seed !== undefined; seed = nextSeed(file)) renameAt(file, seed);
  }
  for (const file of texts.keys()) expect(nextSeed(file)).toBeUndefined();
  const byText: string[] = [];
  for (const [file, text] of texts) {
    const want = (after.get(file) ?? '').split('\n');
    const now = text.split('\n');
    expect(now.length).toBe(want.length);
    now.forEach((line, index) => {
      if (line === want[index]) return;
      byText.push(`${path.relative(root, file)}\n  - ${line.trim()}\n  + ${(want[index] ?? '').trim()}`);
    });
  }
  console.log(`PROBE base ${base}`);
  for (const line of [...seeds, ...byText]) console.log(`PROBE ${line}`);
  expect(outside).toStrictEqual([]);
});

function titlesIn(folder: string, filters: string[]): string[] {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([key]) => !/^(?:RSTEST|NODE_OPTIONS)/u.test(key)),
  );
  const bin = abs('node_modules/@rstest/core/bin/rstest.js');
  return execFileSync(process.execPath, [bin, 'list', ...filters], {
    cwd: abs(folder),
    encoding: 'utf8',
    env,
    maxBuffer: 1e8,
  })
    .split('\n')
    .filter((line) => line.includes(' > ') && !line.includes('rename-probe'));
}

it('rstest list gives the same titles on the base and on the head', () => {
  const lists = (): string[][] => [
    titlesIn('packages/schedule', []),
    titlesIn('tools', ['scripts/test/conformance/options-read-once.spec.ts']),
  ];
  const onHead = lists();
  let onBase: string[][] = [];
  try {
    for (const [file, text] of before) writeFileSync(file, text);
    onBase = lists();
  } finally {
    for (const [file, text] of after) writeFileSync(file, text);
  }
  console.log(`PROBE titles base ${onBase.map((list) => list.length).join(' and ')}`);
  console.log(`PROBE titles head ${onHead.map((list) => list.length).join(' and ')}`);
  for (const list of onHead) expect(list.length).toBeGreaterThan(0);
  expect(onBase).toStrictEqual(onHead);
}, 300_000);
```

</details>

## 📐 Standards and patterns

ST-21 keeps one concern in one PR. ST-22 uses Conventional Commits. ST-46 keeps the implementation clean-room. EA-01 gives DL-359 precedence over the conflicting changeset instruction. Reuse the existing gates without extra options or exports. PC-019 preserves single reads. PC-053 covers edge cases above. PC-108 keeps plain milliseconds, PC-118 preserves the flat named failure and PC-121 distinguishes the wait from the state. The naming authority is DL-566.

## 🔍 Code review

Compare the public report and both entry points, the getter labels and sort order, the shared wait calculation, the independent default oracle, and the admission boundary. Confirm the diff contains only the mapped names, necessary ordering of the expected keys, matching generated output and release notes. Read the full message on the pushed rename commit itself and verify its parent, trailer and complete diff against the restore. An early gate snapshot or a trailer in the PR description cannot prove this. Verify the `sync` / `taskMap` row from #5504 and the unrelated aggregate changes from #5544 survived both commits. Check G8 for each touched file and require independent verification of unchanged test titles and counts.

## ⚠️ Caveats and rollback

- JavaScript callers keeping only the old field silently get 30 seconds. Migrate the property and retain its number.
- The declaration and aggregate overlap #4415. Retain that issue’s store/key, error and ledger work wherever present. Do not restore its older duration spelling.
- Restore `76e90323d960e0f65e167225966f7e0a8f214e65` matched main `4563fee4f9b5bb107175b5c0a9e7b4bed7c9ad32` exactly. Its child `f929d62b5a768eba1b87afe8a5ed1c0ec826d72c` already contains all 15 files, including the changeset. Its full message contains only the subject. DL-531 removed the frozen-tests check and left DL-359’s trailer requirement in force. Repeating the pair after rollout puts the trailer on the actual rename commit while preserving all pushed history.
- #267 is merged. #344 needs the renamed field. #2848, #4415, #5502 and #2025 can proceed independently.
- `ai-sdlc/common-knowledge/pipeline/rename-repair.md`, step 3, puts the changeset in a second commit because of the `pr-size` credit. DL-359 is the decision, so this plan follows it. #2848 repairs the gate. #5502 still says to keep the changeset separate: its planner must compare that with DL-359.
- Revert the rename, all caller and spec edits, generated pages, report and changeset together. There is no stored-data rollback.

## 🔗 Dependencies

Blocked by {{issue:rollout}} until the director handling the rename runs the trailer support shipped by #5515 for #4131. Verify the fresh order before the restore. No additional product file or logic change is needed.

## 📝 Links

Source #344 under epic #242. Related schedule epic #240, spec work #4415 and vocabulary work #2025. Decisions DL-89, DL-168, DL-171, DL-359 and DL-566 in `docs/architecture/arc42/D1.md`.
