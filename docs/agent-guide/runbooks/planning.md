# Runbook: Planning

Planning turns an issue stub into a plan that RED and GREEN can follow without guessing. The plan lives in the issue body. Planning reads the Drive mirror and never edits it.

**Writing** ([owner decision DL-323](https://github.com/better-effect/effect/issues/2083)): Before you write any prose (issue, PR body, verdict, comment, doc page, commit message), read and apply `.claude/skills/ste80-humanizer/SKILL.md` in the default mode. Runbooks and safety text use strict mode.

**Blocked** ([owner decisions DL-461](https://github.com/better-effect/effect/issues/2888), [DL-445](https://github.com/better-effect/effect/issues/2826)): Before row I03, do the self-settle check of `docs/process.md`, "Owner questions". A gate failure in files that match `origin/main` first gets the merge steps of `docs/process.md`, "Gates".

## Trigger

A pickable `stage:plan` issue. A FLEX wake from the supervisor also sends RED and GREEN workers here until their own stage has pickable work.

## Pick and claim

Pick as in the runbooks README (DL-254 order: `priority:hotfix` first, then open PRs, then `priority:P0` → `P3`, then `Depends on`, then age). Issues sent back by plan review (a `VERDICT: CHANGES_REQUESTED` newer than the plan) are candidates like any other. They do not jump the order. Claim `claim/plan-<n>`.

## Steps

1. Read the issue, its epic, and every `docs/architecture` section it names. Read the code the change touches.
2. Fill every section of `.github/ISSUE_TEMPLATE/1-issue.md`. In particular:
   - **Acceptance criteria** as Given/When/Then, each one testable by a single spec case. Include the unchanged-callers criterion and the `pnpm check` criterion.
   - **How**: the complete list of files the PR will create or change, RED files first, each with a 5W1H block (`docs/process.md`, section "5W1H"). RED and GREEN must not touch a file that is not listed. A change with no testable behaviour (process or docs text) lists no RED files (row I09). A bug inside a frozen path is a test repair with no GREEN files (`docs/process.md`, "Test repair").
   - **Standards and patterns**: every G8 row that applies (PC-xx, EA-xx, ST-xx) and how. Always ST-21, ST-22, ST-46, EA-01, PC-121. State a deviation with its reason and end condition.
   - **Code review**: the riskiest part for this issue.
   - **Dependencies**: `Depends on` and `Blocks` with issue numbers, and the spec and decision ids.
   - A change that adds, removes or renames a public export, moves it to another file, or edits the lint mapping or catalogue lists `docs/api-map/*.md` (regenerated with `pnpm nx run tools:api-map`) among its files. A change that edits the lint catalogue also lists the generated rules page `docs/rules/lint-rules.md` (regenerated with `node tools/scripts/render-rules-page.ts --write`).
   - If the change is an owner-merge exception (`docs/process.md`, "Checks and merge-ready"), say so in the plan.
   - **Code migration rules** (`docs/process.md`, that section). **Phase (DL-224):** until #980 and #877 merge, list each touched file that is not yet converted, convert none and add no `Depends on` for them. New files follow every rule. After they merge: mark each listed file that is not yet converted and plan its whole conversion. Count it in the size estimate. If that goes over the limit, name the file's dogfood child issue (epic #855) on the `Depends on` line instead. Plan every `airlock(...)` or `unwrap(...)` call inside `src/airlocks/**` or the kernel package. Put a touched test file that is not yet converted in the RED file list (DL-194). In a dogfood child that converts a source file, list `tools/scripts/changed-lint-listed.json` as a GREEN file and name the path to add. A child that converts only test files lists nothing (`docs/process.md`, "Convert with our own tools"). Plan `tools/scripts` conversions last, in the order of epic #855, and a gate script only as its own conversion, one at a time. A dogfood child names `check --fix` step 1 (#698) and the agent step (#1143) on its `Depends on` line until they are merged (DL-195). Where a test runner forces raw code, raise a `QUESTION` (row I03). A change there that changes no behaviour is a cleanup repair (DL-330).
   - **Verify-only issue** (it only reruns a stated check): write no plan and open no PR. Rerun the check and follow row I43.
   - **Delivered issue** (a merged PR already meets every criterion): post `VERIFIED` with `delivered-by=#<PR>` and the evidence. Follow row I43 (DL-328).
   - **`PLAN GAP (DL-276)`**: add the files and follow row I42.
   - A change that only renames is planned as a rename repair (DL-359): list every old and new name, one file list, no RED/GREEN split.
3. Size check: row I07. Count added lines only. Deleted lines are free ([owner decision DL-218](https://github.com/better-effect/effect/issues/1128)). Lines of `.spec.ts` files are not counted ([owner decision DL-296](https://github.com/better-effect/effect/issues/1954)). Aim for at most 1000 added lines. Split only above 2000 or for a second concern. Count formatter-only re-indentation with `git diff -w` and plan it as its own commit with the trailer `Formatter-only: true` ([owner decision DL-223](https://github.com/better-effect/effect/issues/1309)).
4. If a reviewer sent the plan back, answer each finding in a comment (done, or a 5W1H counter-proposal) and fix the body.
5. Name, type and message choices pass the DL-235 test: an agent reading only the types, error name, lint message and doc page picks the right action. Say how in one line per new public name. A missing decision or an unclear spec: row I03. Breaking existing callers is not a question (`AGENTS.md` section 3, Q102): plan the break, add no shim, list a changeset when an API report changes.

## Done

No template placeholder (`…`, `<!-- -->` prompts, `PC-xx`) is left. Every acceptance criterion maps to at least one RED file, unless the plan lists none (row I09). Every file has a 5W1H block.

## Handoff

Row I06. Release the claim.
