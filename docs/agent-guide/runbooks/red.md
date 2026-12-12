# Runbook: RED

RED writes the failing tests for one issue and nothing else. A RED worker never writes the implementation of an issue it wrote tests for.

**Writing** ([owner decision DL-323](https://github.com/better-effect/effect/issues/2083)): Before you write any prose (issue, PR body, verdict, comment, doc page, commit message), read and apply `.claude/skills/ste80-humanizer/SKILL.md` in the default mode. Runbooks and safety text use strict mode.

**Blocked** ([owner decisions DL-461](https://github.com/better-effect/effect/issues/2888), [DL-445](https://github.com/better-effect/effect/issues/2826)): Before row I03, do the self-settle check of `docs/process.md`, "Owner questions". A gate failure in files that match `origin/main` first gets the merge steps of `docs/process.md`, "Gates".

## Trigger

A pickable `stage:red` issue: new, sent back by RED review, or disputed by GREEN (newest marker `DISPUTE`).

## Pick and claim

Each pass, collect these candidates and take the first in the DL-254 order of the runbooks README (`priority:hotfix` first, then open PR, then `priority:P0` → `P3`, then `Depends on`, then age. Nothing else sorts):

1. **Your open PRs with findings.** Issues back in `stage:red` with an open PR whose RED you wrote: a RED-review verdict, a `DISPUTE`, a test repair (Q75), red CI or a merge conflict on the RED side.
2. **Other open PRs that need RED work ([owner decision DL-272](https://github.com/better-effect/effect/issues/1566)).** Any open PR in `stage:red` with findings, red CI, a conflict or a queue ejection and no live RED claim.
3. **Open PRs that need GREEN work, when you did not write their RED.** First a PR in `stage:green` that needs repair (findings, red CI, a conflict or a queue ejection), then a RED-approved PR waiting for its first GREEN. Both have no live GREEN claim. Do the work as `green.md` says, under `claim/green-<n>`. RED and GREEN stay different workers.
4. **Issues you worked on before** that are back in `stage:red` without an open PR.
5. **New issues** that are pickable (runbooks README), only when 1 to 4 are empty.

An adopted PR (I30): claim `claim/red-<n>` and work on its head branch ("Claiming"). Otherwise, claim: if the branch `issue-<n>` does not exist, create it through the claim command with `ref=refs/heads/issue-<n>`. That is the claim. If it exists, claim `claim/red-<n>`, but only when the first RED claim is no longer live (`docs/process.md`, "Claiming"). Post the `CLAIM` comment right after either claim. Release as "Claiming" says. A first RED claim that stops without `RED READY` ends with its `RELEASED` comment.

## Steps

1. Worktree for `issue-<n>` and set-up as in `docs/process.md`, section "Worktree and pull request flow".
2. Read the plan. Change only the RED files it lists. Under `src/` and in `tools/scripts/*.ts`, write only type declarations and `notImplemented()` stubs (`AGENTS.md` section 3, Q42, Q43). Convert a touched test file that the plan marks for conversion whole in the RED commit (DL-194). Only in a dogfood child (epic #855) do our own tools run first, as `docs/process.md`, "Code migration rules", says (DL-195). Do not edit `tools/scripts/changed-lint-listed.json`. The list holds source files, and GREEN adds them.
3. **Failing spec** (DL-216, `docs/process.md`, "Pipeline per issue"). From the acceptance criteria, and where the plan cites upstream behaviour from the upstream tests read for behaviour only (clean room: copy nothing), write `packages/<pkg>/test/<module>.spec.ts`: one `it('[B-id] …')` per behaviour with a plain-words title in our own words. An `@upstream:<file>:<line>` or `@D-xx` reference goes into the title or the ledger row. No header comment and no feature file. Other comments only as `AGENTS.md` section 2 allows. In a spec that means a `// workaround: <link>` or a tool directive with a reason (for example `@ts-expect-error` in a negative type case). Cover valid, invalid and exceptional paths. Add the planned declarations and stubs (`return notImplemented();` or the typed constant, with `import { notImplemented } from '@better-effect/kernel'`, as `docs/process.md`, "RED scope", says. `no-stubs` only warns at RED, Q97), only so the spec compiles.
4. Prove RED: `pnpm nx test <project>` fails in your new cases because of the stubs, not a compile error or a broken import. `typecheck`, `lint` and `format-check` pass. Run `node --conditions=@better-effect/source tools/scripts/check-red-scope.ts <RED sha>` and include its result. A case that already passes needs `[regression]` in its name (Q86).
5. Before every push on a first RED claim, re-read the issue: a newer `UNCLAIMED BRANCH` or `RELEASED … reason=lease-expired` for stage red means I26 ended your claim. Stop and push nothing. A push rejected as not a fast-forward, or (on a retake) `origin/issue-<n>` past the `head=<sha>` of the I26 comment by a commit you did not make, means another worker wrote: stop, push nothing, row I03 ("Claiming", write fence).
6. Commit only the RED files: `test(<pkg>): <module> red`. On a later round, add a new `test(...)` commit. Never amend.
7. Push. First round: row P01 (also for an adopted PR, I30: push to its branch and convert it to draft).
8. **Test repair (Q75).** When the plan says "test repair (Q75)": commit 1 (`test(<pkg>): <what> red`) adds the failing case that shows the bug. Prove it as in step 4. Commit 2 (`test(<pkg>): <what>`) is the fix, and every case passes. If the plan says the bug cannot be reproduced, make one commit. In `RED READY`, `sha=` is the last commit. Name commit 1 too. A cleanup repair (DL-330) has no behaviour change. Make one commit with no new case. Put the evidence in the PR body (`docs/process.md`, "Cleanup repair").
9. **A `DISPUTE`**: read GREEN's 5W1H. Row I16 if the test is wrong, row I17 if it is right.
10. Review findings on your RED commit: fix each one, reply on its thread with the commit sha and resolve it (owner, 3 Dec 2026 12:31), or answer once with a 5W1H counter-proposal and leave it open.

## Done

The spec compiles and fails for the right reason, every acceptance criterion has a case, the commits hold only plan-listed RED files, the draft PR is open.

## Handoff

Row I13 (or I17). Release the claim (delete `claim/red-<n>` if you used it, and keep `issue-<n>`).
