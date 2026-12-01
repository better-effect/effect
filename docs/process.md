# Process — how better-effect is built

Source of truth for _what_ to build: `docs/architecture/` (a mirror of the Google Drive documents; Drive is the master of decisions, edit there and re-sync) and the GitHub issues and epics of this repository (one issue = one concern = one pull request; epics group them, see the `epic:E1..E12` labels). Source of truth for _how_: this file. API tracking per package: `docs/api-map/`.

Decisions that need the owner are Drive documents named `R5 D-<n> ...`; their answers become D1 `DL-<n>` rows and unblock the issues that name them.

Local working folder `ai-plans/` is git-ignored and holds only what gates read: `ai-plans/bdd` and `ai-plans/.frozen` (frozen BDD text, `tools/scripts/check-tests-frozen.ts`), `ai-plans/rows` (behaviour ledger rows, `tools/scripts/behaviour-coverage.ts`), `ai-plans/upstream` (clean-room reference clone, `tools/scripts/clean-room-check.ts`). The old task files, plans and handoffs are archived on Drive (`ai-plans-2026-12-01-final.tgz`, job-state folder); each issue names the task ids it replaces.

## Goal

1. Nx + pnpm monorepo `@better-effect/{core,schedule,cache,wire,test}` — enough to replace every Effect use in zephyr-iac-ephemeral PR #55 (`lambda/stripe-webhook-router`).
2. `eslint-plugin-yagni-effect` — migration **lint + autofix** (Effect → better-effect) and an enforcer rule set; runs in ESLint 10, oxlint (jsPlugins) and rslint; `yagni-effect migrate` CLI runs the lint → fix → typecheck loop to a fixpoint.
3. `docs/migration/effect-to-better-effect.md` — covers only what the fixers can't, every rule message links into it.
4. Router migrated on branch `refactor/stripe-router-better-effect` (off PR #55 head `5e583e2`), better-effect from offline tarballs, rslib bundle kept.

## Pipeline per unit (TDD + BDD)

Each unit (a core module, a package export, a lint rule, a router file) is three tasks, each run by a **separate** agent:

| Stage      | Concern                                                            | Reads                                                                                                               | Writes                                                                                                                                                                                                                                                                                                                                                                                    | Must not touch                                                                                                             |
| ---------- | ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `RED-BDD`  | Effect spec → BDD text                                             | upstream Effect test(s) for the unit (behaviour only), its `rows/*.jsonl` rows, `core.d.ts` / `core.md`, R5 ⚑ notes | `bdd/<pkg>/<module>.feature.md` — Gherkin in our own words; every Scenario tagged `@B-<id>` (ledger id), `@upstream:<file>:<line>`, `@D-xx` when an R5 recommendation decides it; covers valid, invalid and exceptional paths                                                                                                                                                             | anything outside `ai-plans/bdd/`                                                                                           |
| `RED-SPEC` | BDD text (+ Effect spec as reference) → failing better-effect spec | the feature file, `core.d.ts`, upstream test for context                                                            | `packages/<pkg>/test/<module>.spec.ts`: header comment = the feature text verbatim + the line `Unit tests are generated from this BDD description.`; one `it('[B-id] …')` per Scenario; stub `src` exports with final signatures that `throw new Error('not implemented')`; spec must compile and **fail**. Ends with commit `test(<pkg>): <module> red` — record sha in the task + INDEX | implementation logic                                                                                                       |
| `GREEN`    | make the spec pass                                                 | spec + feature (read-only), task 5W1H                                                                               | `src/**` only. Ends with commit `feat(<pkg>): <module>`                                                                                                                                                                                                                                                                                                                                   | **any** `test/**`, `*.spec.ts`, `*.feature.md`, fixtures — `tools/scripts/check-tests-frozen.ts <red-sha>` rejects the run |

Scaffold and tooling tasks without upstream behaviour use the same RED-SPEC → GREEN split (BDD text written directly from the task's Why).

## 5W1H — mandatory per file in every task

```
### <path>
- Who:   implementing agent (Sonnet, <stage>); reviewer: orchestrator
- What:  exports / test cases this file contains (names + signatures)
- Where: package, Nx project + tags, allowed imports (relative `.ts` paths inside a package; `@better-effect/<pkg>` across packages)
- When:  depends on <task ids>; preconditions (e.g. red sha exists); order within the task
- Why:   trace — B-ids, D-ids (⚑), R3 B-xx, QS-xx, PR #55 file:line it replaces
- How:   numbered steps, edge cases, acceptance commands (e.g. `pnpm nx test core -- test/op.spec.ts`)
```

## Issue template

Issues use `.github/ISSUE_TEMPLATE/1-issue.md` (epics `2-epic.md`): What, Why, Acceptance (Given/When/Then), Surfaces, Out of scope, Plan review, How (RED then GREEN), Standards (G8 rows), Code review focus, Caveats and rollback, Dependencies, Drive sources (doc, heading, offset, line, quote). The 5W1H block above applies to every file the PR touches.

## Hard rules (every agent)

- **Clean room (ST-46, C-05):** never copy code, identifiers or comments from upstream; statements in our own words. `tools/scripts/clean-room-check.ts` fails on any normalised line ≥ 40 chars shared with upstream.
- TypeScript only, ESM, erasable syntax only (no enums, namespaces, parameter properties), zero runtime deps in libraries.
- Strict TS (all flags in `tsconfig.base.json`); **no `any`**, **no non-null `!`**, **`import type`** for type-only imports (top-level style), **no `import * as`**, **no `export *`** — named re-exports only.
- `AnyOp = Op<unknown, unknown, never>` (no `any` in the spec).
- Every default is a named exported constant (CC-15).
- ⚑ R5 items: implement the recommended answer, tag the scenario `@D-xx`, record it in the issue.
- Tests: rstest; header BDD; valid + invalid + exceptional scenarios.
- Commands go through Nx: `pnpm nx <target> <project>`; never `npx` (use `pnpm dlx` if needed).

## Toolchain (pinned)

pnpm 12.6.0 · Node ≥ 24 · TypeScript 5.9.3 · nx (latest 22.x) + @nx/js · @rslib/core 1.0.7 · @rstest/core 0.12.6 · oxlint ≥ 1.95 · oxfmt 0.77 · @rslint/core 0.10.x · eslint 10 · typescript-eslint 8.74 · @oxlint/plugins (eslintCompatPlugin).

- Never use `git stash`, `git reset` or `git checkout -- <path>` while other agents work in the repo; commit only your files with `git commit --only <paths>`.
- Never `git add -A`/`git add <dir>` (sweeps other agents files) and never `git commit --amend` (races with parallel commits); stage explicit file paths and use `git commit --only <paths>`; fix mistakes with a new commit.
- Branch: work happens on `main` (since 2026-11-30). Versions stay 0.1.0 until release; never bump (major only on explicit user decision).

## Worktree + PR flow (since 2026-11-30, user decision)

Every new task runs in its own git worktree and lands through a GitHub PR; **one lint rule (or one concern) = one PR**.

1. `git -C /Users/valorkin/work/better-effect/effect fetch origin && git -C /Users/valorkin/work/better-effect/effect worktree add /Users/valorkin/work/better-effect/effect-wt/<task-id>-<slug> -b <kind>/<task-id>-<slug> origin/main` (kind: `fix`, `feat`, `test`, `chore`).
2. In the worktree: `ln -s /Users/valorkin/work/better-effect/effect/ai-plans ai-plans` (git-ignored; without it clean-room silently skips and check-tests-frozen has no feature manifest), then `pnpm install --frozen-lockfile --prefer-offline`, then `pnpm nx run-many -t build -p lint` (lint hosts load the built plugin).
3. RED commit and GREEN commit on the branch (separate agents if both stages are open; a GREEN agent on a branch whose red is already on main only adds the green commit). Never edit frozen specs in GREEN.
4. Gate in the worktree (since 2026-11-30 session 2): `pnpm nx run-many -t build -p lint --skip-nx-cache`, then `pnpm nx run-many -t typecheck lint test format-check build size boundaries banned-words --skip-nx-cache` + `pnpm nx run tools:jscpd --skip-nx-cache` (T-1143 ceiling) + `node tools/scripts/clean-room-check.ts` (must print "0 shared lines"; the nx target hides it) + `node tools/scripts/render-migration-guide.ts --check` + `node tools/scripts/check-tests-frozen.ts <red-sha> --committed`. Uncached because Nx cache inputs had masked a red `tools:test` (T-1260). `banned-words` target added by T-1140 (PR #44).
5. `git push -u origin <branch>`; `gh pr create --base main --title "<conventional title>" --body "<task id, what/why, gate results>\n\n🤖 Generated with [Claude Code](https://claude.com/claude-code)"`. Agents never merge.
6. The orchestrator reviews the PR, re-runs the gate if main moved, and merges with a **merge commit** (`gh pr merge --merge --delete-branch`) so red→green commits stay visible; then removes the worktree (`git worktree remove`).
   Worktrees isolate agents, so the "never stash/reset/checkout" rule applies only to the shared main checkout.
