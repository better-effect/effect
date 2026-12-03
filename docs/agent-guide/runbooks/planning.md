# Runbook: Planning

Planning turns an issue stub into a plan that RED and GREEN can follow without guessing. The plan lives in the issue body. Planning reads the Drive mirror and never edits it.

## Trigger

An open issue labelled `stage:plan`.

## Pick and claim

Pick as in the runbooks README. Issues sent back by Plan review (a `VERDICT: CHANGES_REQUESTED` comment newer than the plan) come first. Claim `claim/plan-<n>`.

## Steps

1. Read the issue, its epic, and every `docs/architecture` section it names. Read the code the change touches.
2. Fill every section of `.github/ISSUE_TEMPLATE/1-issue.md`. In particular:
   - **Acceptance criteria** as Given/When/Then, each one testable by a single spec case. Include the unchanged-callers criterion and the `pnpm check` criterion.
   - **How**: the complete list of files the PR will create or change, RED files first, each with a 5W1H block (`docs/process.md`, section "5W1H"). A file that is not listed may not be touched by RED or GREEN.
   - **Standards and patterns**: every G8 row that applies (PC-xx, EA-xx, ST-xx) and how. Always ST-21, ST-22, ST-46, EA-01, PC-121. A deviation is stated with its reason and end condition.
   - **Code review**: the riskiest part for this issue.
   - **Dependencies**: `Depends on` and `Blocks` with issue numbers; the spec and decision ids.
   - A change that adds, removes or renames a public export, moves it to another file, or edits the lint mapping or catalogue lists `docs/api-map/*.md` (regenerated with `pnpm nx run tools:api-map`) among its files.
3. Size check. Estimate the changed lines (generated code excluded). Aim for at most 1000; the hard limit is 2000. Only above 2000, or with more than one concern: split into several issues, link them, and plan each.
4. If a reviewer sent the plan back, answer each finding in a comment (done, or a 5W1H counter-proposal) and fix the body.
5. If the spec is unclear, contradicts itself, or a decision is missing: `QUESTION` + `blocked` (`AGENTS.md`, section 6). Do not invent the answer. A change that breaks existing callers is **not** a question ([owner decision Q102, 3 Dec 2026](https://github.com/better-effect/effect/issues/472#issuecomment-7362142060)): plan the break, add no compatibility overload, shim or alias, and list a changeset when an API report changes.

## No work

Follow the worker loop in the runbooks README and `docs/process.md`, section "Worker loop and liveness" (Q47). Start every pass with `git fetch origin`. When nothing can be picked: hold no claim, `sleep 180`, fetch, pick again. After 30 minutes in a row with no work, end your turn with `IDLE planning <worker id> since <UTC time>`.

## Done

No template placeholder (`…`, `<!-- -->` prompts, `PC-xx`) is left. Every acceptance criterion maps to at least one RED file. Every file has a 5W1H block.

## Handoff

Comment `PLAN READY round=<r> planner=<worker id> model=<model id>`. Move `stage:plan` → `stage:plan-review`. Release the claim.
