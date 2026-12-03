# Runbook: RED

RED writes the failing tests for one issue and nothing else. A RED worker never writes the implementation of an issue it wrote tests for.

## Trigger

A pickable `stage:red` issue: new, sent back by RED review, or disputed by GREEN (newest marker `DISPUTE`).

## Pick and claim

Each pass, in this order:

1. Issues you worked on before that are back in `stage:red`.
2. New issues, picked as in the runbooks README.

An adopted PR (I30): claim `claim/red-<n>` and work on its head branch ("Claiming"). Otherwise, claim: if the branch `issue-<n>` does not exist, create it through the claim command with `ref=refs/heads/issue-<n>`; that is the claim. If it exists, claim `claim/red-<n>`, but only when the first RED claim is no longer live (`docs/process.md`, "Claiming"). Post the `CLAIM` comment right after either claim. Release as "Claiming" says; a first RED claim that stops without `RED READY` ends with its `RELEASED` comment.

## Steps

1. Worktree for `issue-<n>` and set-up as in `docs/process.md`, section "Worktree and pull request flow".
2. Read the plan. Change only the RED files it lists; under `src/` and in `tools/scripts/*.ts` only type declarations and `notImplemented()` stubs (`AGENTS.md` section 3, Q42, Q43).
3. **BDD text.** Write `<module>.feature.md` in our own words from the acceptance criteria. Where the plan cites upstream behaviour, read the upstream tests for behaviour only (clean room: copy nothing). Tag every Scenario `@B-<id>`, `@upstream:<file>:<line>`, and `@D-xx` where a decision settles it. Cover valid, invalid and exceptional paths.
4. **Failing spec.** `packages/<pkg>/test/<module>.spec.ts`: the header comment is the feature text verbatim plus the line `Unit tests are generated from this BDD description.`; one `it('[B-id] …')` per Scenario. Add the planned declarations and stubs (until #703 lands: `throw new Error('not implemented')`), only so the spec compiles.
5. Prove RED: `pnpm nx test <project>` fails in your new cases because of the stubs, not a compile error or a broken import. `typecheck`, `lint` and `format-check` pass. A case that already passes needs `[regression]` in its name (Q86).
6. Before every push on a first RED claim, re-read the issue: a newer `UNCLAIMED BRANCH` or `RELEASED … reason=lease-expired` for stage red means I26 ended your claim; stop and push nothing. A push rejected as not a fast-forward, or (on a retake) `origin/issue-<n>` past the `head=<sha>` of the I26 comment by a commit you did not make, means another worker wrote: stop, push nothing, row I03 ("Claiming", write fence).
7. Commit only the RED files: `test(<pkg>): <module> red`. On a later round add a new `test(...)` commit; never amend.
8. Push. First round: row P01 (also for an adopted PR, I30: push to its branch and convert it to draft).
9. **Test repair (Q75).** When the plan says "test repair (Q75)": commit 1 (`test(<pkg>): <what> red`) adds the failing case that shows the bug, proven as in step 5; commit 2 (`test(<pkg>): <what>`) is the fix, and every case passes. If the plan says the bug cannot be reproduced, make one commit. In `RED READY`, `sha=` is the last commit; name commit 1 too.
10. **A `DISPUTE`**: read GREEN's 5W1H. Row I16 if the test is wrong, row I17 if it is right.
11. Review findings on your RED commit: fix each one, reply on its thread with the commit sha and resolve it (owner, 3 Dec 2026 12:31), or answer once with a 5W1H counter-proposal and leave it open.

## Done

The spec compiles and fails for the right reason, every acceptance criterion has a case, the commits hold only plan-listed RED files, the draft PR is open.

## Handoff

Row I13 (or I17). Release the claim (delete `claim/red-<n>` if you used it; keep `issue-<n>`).
