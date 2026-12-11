# Runbook: GREEN

GREEN makes the frozen tests pass. GREEN takes only `stage:green` issues and never writes or changes tests. This is the activity people run as Claude Sonnet sessions in VS Code, on any machine.

**Writing** ([owner decision DL-323](https://github.com/better-effect/effect/issues/2083)): Before you write any prose (issue, PR body, verdict, comment, doc page, commit message), read and apply `.claude/skills/ste80-humanizer/SKILL.md` in the default mode. Runbooks and safety text use strict mode.

**Blocked** ([owner decisions DL-461](https://github.com/better-effect/effect/issues/2888), [DL-445](https://github.com/better-effect/effect/issues/2826)): Before row I03, do the self-settle check of `docs/process.md`, "Owner questions". A gate failure in files that match `origin/main` first gets the merge steps of `docs/process.md`, "Gates".

## Trigger

A pickable `stage:green` issue, or review findings on a PR you implemented.

## Pick and claim

Each pass, collect these candidates and take the first in the DL-254 order of the runbooks README (`priority:hotfix` first, then open PR, then `priority:P0` → `P3`, then `Depends on`, then age. Nothing else sorts):

1. **Your PRs with findings.** Issues back in `stage:green` whose PR has a `VERDICT: CHANGES_REQUESTED`, `CI RED`, `MERGE CONFLICT`, `MERGE CHECK FAILED` or `QUEUE EJECTED` newer than your last push, and whose last GREEN `CLAIM` names you.
2. **Any other open PR in `stage:green` that needs work** ([owner decision DL-272](https://github.com/better-effect/effect/issues/1566)): findings, red CI, a merge conflict or a queue ejection, with no live GREEN claim, when you did not write its RED.
3. **RED-approved PRs waiting for GREEN**: `stage:green` with an open PR and no live GREEN claim, when you did not write its RED.
4. **Your issues that are free again**: `wait:owner` gone, or a `DISPUTE REJECTED`.
5. **New issues** that are pickable (runbooks README), only when 1 to 4 are empty.

Claim `claim/green-<n>`. If the claim fails, take the next issue. Do not wait for it. A plan with no RED files (row I09): if there is no branch yet, create `issue-<n>` from `origin/main`. A retake reuses it. An adopted PR (I30) keeps its own branch ("Claiming").

A rename repair (DL-359) has no GREEN step. Do not claim it at GREEN.

## Steps

1. Create a worktree for `issue-<n>` and set it up as in `docs/process.md`. An adopted PR (I30) uses its own head branch. Read the plan, the `RED-SHA` line of the PR (no `RED-SHA`, row P10: the frozen base is `$(git merge-base origin/main HEAD)`), and the spec. After `MERGE CONFLICT`, run `git merge origin/main` into `issue-<n>` (never rebase, never force push). Resolve the conflict and touch no frozen path. Run the preflight. Push. Hand off again. A conflict inside a frozen path is row I15.
2. Implement in the files the approved plan lists, each per its 5W1H (`AGENTS.md` section 3, GREEN scope). Beyond the list, only these two mechanical changes ([owner decision DL-256](https://github.com/better-effect/effect/issues/1438)):
   - **EA-04 move-only split.** If a listed module would pass EA-04's 400 lines, move code into new sibling modules. Change no logic. Keep the module's public exports exactly the same. List each new file in the PR body as `EA-04 move-only (DL-256)`.
   - **Generator output.** If a planned change leaves the committed output of a repo generator stale (for example `pnpm nx run tools:api-map`), run the generator. Commit its output unchanged, in its own commit, with no hand edits. Name the generator command in the PR body. A new `linguist-generated` pattern in `.gitattributes` is not part of this: it needs a planned file entry, a generator that writes those files and a gate that keeps them fresh (DL-258).

   If the change needs another file that the plan does not list (for example one added on `main` after the plan), follow row I37. Never make a silent edit. Full-rule `changed-lint` findings in a touched file that the plan misses are row I41. A one-line addition under DL-288 is not a gap (`docs/process.md`, "One-line additions"). Any other doubt about scope: row I03 first. A plan with no GREEN files (test repair, Q75) means: change nothing, run the preflight, hand off. Apply the code migration rules of `docs/process.md`: until #980 and #877 merge (DL-224), convert no touched file the plan lists as unconverted. After that, convert each touched file that is not yet converted, whole, until the changed-files full lint passes. In a dogfood child (epic #855), run `better-effect check --fix`, then `--fix --agent=codex` (or `claude`), on its target files before any hand edit, one commit per step and the hand edits last. In that child, also file each tool gap, and put the `DOGFOOD:` line and the link to the first hand-edit commit in the PR body (DL-195). In a child that converts a source file, add its path to `tools/scripts/changed-lint-listed.json` and keep the list sorted. Then run `pnpm nx run tools:changed-lint`. It must print the line `changed-lint: listed <n> files, 0 findings`. In every PR, call `airlock(...)` and `unwrap(...)` only inside `src/airlocks/**` or the kernel package. A new public export gets its doc page with a runnable sample in the same PR, or a linked issue for it. Its `/** */` block follows `AGENTS.md` section 2 (DL-217).

3. **Frozen paths are read-only.** A test you believe is wrong: row I15. Never edit it.
4. Replace every `notImplemented()` stub RED left (Q42, Q43). `STUBS=error pnpm nx run tools:no-stubs` fails on any that remain (Q97).
5. No special-casing of test inputs, no reading test state from `src`, no weakening of a gate, budget or allow-list. Reviewers look for exactly these.
6. Boy scout rule: bring every file you touch up to G8. A bigger clean-up is a new issue.
7. For review findings: fix each one, reply on its thread with the commit sha and resolve the thread (owner, 3 Dec 2026 12:31). Or answer it once with a 5W1H counter-proposal and leave the thread open for the next reviewer.
8. Run the local preflight of `docs/process.md`, section "Gates". Include its `STUBS=error pnpm nx run tools:no-stubs` line (error mode, Q97) and `node --conditions=@better-effect/source tools/scripts/check-tests-frozen.ts <RED-SHA, or `$(git merge-base origin/main HEAD)` without one> --committed`. Fix until green. Re-run a flake listed in `docs/process.md` alone before you report it.
9. Commit with explicit paths (`feat(<pkg>): …`, `fix(...)`, or `docs(...)`/`chore(...)` for a plan with no RED files). Push. Then do row P03 (or P10 when there is no PR yet or the adopted PR has no `RED-SHA`). An adopted PR that already does what the plan says needs no new commit: run the preflight and go straight to P10 or P03.

## Done

All spec cases pass, no stub remains, the preflight is green, no frozen path differs from `RED-SHA`, the PR is within the size of row P09, every finding has an answer.

## Handoff

Row I18. Release the claim.
