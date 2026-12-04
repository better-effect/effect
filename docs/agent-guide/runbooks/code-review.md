# Runbook: Code review

Code review is the last check before the merge, and the code reviewer is the one who merges. The reviewer's vendor differs from the GREEN author's (`model=` in `GREEN READY`). The reviewer never pushes to the branch.

## Trigger

- A pickable `stage:code-review` issue: the PR is ready and every check on its head except `review/verdict` has finished (`docs/process.md`, "Pickable", rule 5; pending checks: not yet pickable). Check in this order: a `DIRTY` merge state (`gh pr view <pr> -R $R --json mergeStateStatus`) is row I20; a failed check, required or not, is row I19 (`docs/process.md`, "Checks and merge-ready"); otherwise review. For a sync PR, every row that would move it to green (I10, I19, I20, I24, I35) posts its comment, then `SYNC RETURN <row>: …` on the tracking issue, and removes the stage label instead; the sync activity repairs it (`docs/process.md`, "Kind switch, sync PR").
- A pickable `stage:merge` issue (no `wait:owner`, not an owner-merge exception) whose PR is merge-ready: merge only (rows P05, P06), go straight to "Handoff".

## Pick and claim

Pick as in the runbooks README; `stage:merge` issues come first. Claim `claim/code-review-<n>`. Round: runbooks README. Every re-review is a fresh session: read the earlier findings and the author's answers first.

## Steps

1. Check out the PR head in a worktree. Note the head sha; the verdict is for that commit only.
2. **Mechanical checks first.** `Closes #<n>` and title match; size (row P09); one concern; `node tools/scripts/check-tests-frozen.ts <RED-SHA, or `$(git merge-base origin/main HEAD)` for a PR without one> --committed` shows no frozen path; for an ordinary PR, nothing under `docs/architecture/**` and every changed file in the plan's file list with a 5W1H block. A sync PR (title `docs: sync architecture docs from Drive <handoff>`, from `sync.md`) has no plan and changes only `docs/architecture/**` and `docs/api-map/**`; check instead that each changed doc matches its Drive export as the folder's README describes and that the PR lists the changed headings. Until set-up item S-2 exists, also run the full preflight yourself.
3. **Test integrity.** Look for implementation that special-cases test inputs, detects the test runner, or records state for tests. Look for changed budgets, allow-lists and lint configuration.
4. **Standards.** Review every modified file as a whole against G8 and the rows in the issue, not only the changed lines. Check each acceptance criterion against the code, not against the PR description. A break of existing callers is not a finding (Q102); a shim added only to avoid one is. A changed API report without a changeset is a finding (DL-173). The code migration rules of `docs/process.md` hold: the changed-files full lint passes, every touched unconverted file is converted whole or its dogfood child merged first, a dogfood child PR carries the `DOGFOOD:` line and every hand fix a tool should have made has its own gap issue linked from #855 (compare the hand-edit commits, from the one the PR body links, with `tool-gaps`, also when it says `none`; DL-195), and no `airlock(...)` or `unwrap(...)` call sits outside `src/airlocks/**` and the kernel package. A new public export without its doc page and runnable sample (in the PR or a linked issue), or a broken sample, is a critical finding (acceptance criterion, DL-217).
5. **Clean room.** `node tools/scripts/clean-room-check.ts` prints "0 shared lines"; nothing reads like upstream.
6. Write each finding as a PR review comment on its line: the G8 row or criterion, and a 5W1H fix the author can apply without guessing. Submit the review as a comment review (one account cannot approve its own PR).
7. Post the verdict comment (`stage=code-review`, `sha=<head sha>`) and row P04.

## Done

The verdict comment and the `review/verdict` status exist for the current head sha, and every finding has a 5W1H fix.

## Handoff

- `APPROVED` is valid only while no review thread your rounds raised is unresolved (owner, 3 Dec 2026 12:31). Resolve each earlier thread whose fix is right; reopen one whose fix is wrong.
- `APPROVED`: first evaluate merge-ready checks 4 and 5 (`docs/process.md`, "Checks and merge-ready": the paginated count of unresolved review threads, and unanswered PR comments), without reading `review/verdict`. Then row P04: `pending` if either fails (row I35, stop here), else `success`. With `success` written, check all five; then row I21, or I22 with the check results in the `READY FOR OWNER MERGE` comment. After I21, enqueue: row P05 in `better-effect/effect`; row P06, the S-3 fallback below, only in a target repository without a queue (website, benchmarks). After I22 the owner merges (row P07).
- `CHANGES_REQUESTED`: rows I10, I11, I12. Critical or not: `docs/process.md`, "Reviews and verdicts" (DL-213); non-critical findings go to one follow-up issue and do not block `APPROVED`.
- A merge check fails or the queue ejects the PR: row I24.

**Enqueue (row P05, `better-effect/effect`).** Only for an issue in `stage:merge` without `wait:owner` whose PR is not an owner-merge exception (`docs/process.md`, "Checks and merge-ready"). No lock, no local merge, no local full check:

1. Check that the PR is merge-ready on the approved head (`docs/process.md`, "Checks and merge-ready").
2. `gh pr merge <pr> -R $R --squash --auto --match-head-commit <approved head sha>`. A head pushed after approval is never queued. The PR now waits for the queue; the ruleset requires resolved review threads and no conflict, and has no up-to-date-with-main rule. It has no required status checks yet, so the queue does not wait for the group `CI` result until S-4.
3. Look at the queue result on a later pass (`gh pr view <pr> -R $R --json state,mergeStateStatus,autoMergeRequest`, and the `merge_group` run of `merge-queue.yml`). Merged: nothing to do. Ejected from the queue, or `gh` reports a conflict: row I24 (`QUEUE EJECTED <job>`, `MERGE CONFLICT`). A merged PR whose group `CI` failed is a P0 `fix(ci)` issue that names the PR.
4. Release your code-review claim.

**Merge fallback without a queue (row P06, the S-3 fallback; target repositories `repo:website` and `repo:benchmarks` only, `docs/process.md`, "Cross-repo work").** Never `--auto`; same eligibility as above, with that repository's gate in place of the full `pnpm check`, and `$R` is the target repository:

1. Check that the PR is merge-ready (`docs/process.md`, "Checks and merge-ready").
2. Take the merge lock: create the ref `claim/merge-0` pointing at the PR head sha (`gh api repos/$R/git/refs -f ref=refs/heads/claim/merge-0 -f sha=<head sha>`), so the ref names the PR that holds it. A 422 means someone else is merging: release your claim and pick again later. Keep your `CLAIM stage=code-review` lease current until step 7; it is the lock's lease.
3. `git fetch origin` and note `<base sha>` = `origin/main`. In a fresh worktree on the PR head, merge `<base sha>` locally (do not push it), then run the full `pnpm check` uncached.
4. `git fetch origin` again. If `origin/main` moved, go back to step 3 with the new base.
5. If the check passed: `gh pr merge <pr> -R $R --squash --match-head-commit <head sha>`, and comment `MERGED (S-3 fallback) sha=<head sha> base=<base sha>`. Then check that the landed commit's first parent is `<base sha>`. If not, comment `MERGE BASE MOVED`, run the full `pnpm check` uncached on the new `origin/main`, and if it fails open a P0 `fix(ci)` issue that names both PRs.
6. If it fails, or `gh` reports a conflict: row I24.
7. Release `claim/merge-0` in every case, then your code-review claim.

Release the claim.
