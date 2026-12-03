# Runbook: Code review

Code review is the last check before the merge queue. The reviewer's vendor differs from the GREEN author's (`model=` in `GREEN READY`). The reviewer never pushes to the branch.

## Trigger

An open issue labelled `stage:code-review` whose PR is ready and whose CI is green. A PR with red CI is not reviewed: move the issue back to `stage:green` with the comment `CI RED <job>`. A PR whose merge state is `DIRTY` (`gh pr view <pr> -R $R --json mergeStateStatus`) has a conflict with `main` and is not reviewed either: move the issue back to `stage:green` with the comment `MERGE CONFLICT`.

## Pick and claim

**First, every pass: stale `owner-merge` labels.** List the open PRs labelled `owner-merge` (`gh pr list -R $R --state open --label owner-merge --json number,headRefOid`). If a PR's head has no `review/verdict` success, because a new commit landed after the approval, remove the label (`gh pr edit <pr> -R $R --remove-label owner-merge`), comment `OWNER MERGE WITHDRAWN: new commit <sha> after approval`, and move the issue back to `stage:code-review`. The new head needs a fresh review.

**Merge only.** An issue in `stage:code-review` whose PR head already has `review/verdict` success, with no `risk-path` and with CI green (for example one the supervisor sent back from `owner-merge`), needs no new review. Claim it, then skip straight to the S-3 fallback in "Handoff".

Pick as in the runbooks README. Claim `claim/code-review-<n>`. The round is the number of earlier code verdicts on the PR plus one. Every re-review is a fresh session: read the earlier findings and the author's answers first. From round 3, the session is by another vendor than the author, and the rules in `docs/process.md`, section "Reviews and verdicts", apply ([Q106](https://github.com/better-effect/effect/issues/762), DL-184).

## Steps

1. Check out the PR head in a worktree. Note the head sha; the verdict is for that commit only.
2. **Mechanical checks first.** `Closes #<n>` and title match; at most 2000 changed lines (hard limit; aim for at most 1000; generated code excluded); one concern; `git diff <RED-SHA>..HEAD --name-only` shows no frozen path (`node tools/scripts/check-tests-frozen.ts <RED-SHA> --committed`); nothing under `docs/architecture/**`; risk paths carry `risk-path`; every changed file is in the plan's file list and has a 5W1H block; any other file is a finding. Until set-up item S-2 exists, also run the full preflight yourself.
3. **Test integrity.** Look for implementation that special-cases test inputs, detects the test runner, or records state for tests. Look for changed budgets, allow-lists and lint configuration.
4. **Standards.** Review every modified file as a whole against G8 and the rows in the issue, not only the changed lines. Check each acceptance criterion against the code, not against the PR description. While the packages are `alpha`, a break of existing callers is not a finding, but a compatibility overload, shim or alias added only to avoid one is ([owner decision Q102, 3 Dec 2026](https://github.com/better-effect/effect/issues/472#issuecomment-7362142060)). A changed API report without a changeset is a finding (DL-173).
5. **Clean room.** `node tools/scripts/clean-room-check.ts` prints "0 shared lines"; nothing reads like upstream.
6. Write each finding as a PR review comment on its line: the G8 row or criterion, and a 5W1H fix the author can apply without guessing. Submit the review as a comment review (not "approve"; one account cannot approve its own PR).
7. Post the verdict comment (`stage=code-review`, `sha=<head sha>`) and set the commit status `review/verdict` on the head sha: `success` for `APPROVED`, `failure` otherwise. Command in `docs/process.md`.

## No work

Follow the worker loop in the runbooks README and `docs/process.md`, section "Worker loop and liveness" (Q47). Start every pass with `git fetch origin`. When nothing can be picked: hold no claim, `sleep 180`, fetch, pick again. After 30 minutes in a row with no work, end your turn with `IDLE code-review <worker id> since <UTC time>`.

## Done

The verdict comment and the `review/verdict` status exist for the current head sha, and every finding has a 5W1H fix.

## Handoff

- `APPROVED`, no `risk-path`: `gh pr merge <pr> -R $R --squash --auto`, move `stage:code-review` → `stage:merge`. If the queue later ejects the PR, move the issue back to `stage:green` with the comment `QUEUE EJECTED <failing job>`.
  **Until the merge queue exists (S-3, #668)** `--auto` cannot work, because `main` has no queue. Use the S-3 fallback from `docs/agent-guide/prerequisites.md` instead, and never `owner-merge`:
  1. Check that the head sha has `review/verdict` success and green CI.
  2. Take the merge lock: create the ref `claim/merge-0` pointing at the PR head sha (`gh api repos/$R/git/refs -f ref=refs/heads/claim/merge-0 -f sha=<head sha>`), so the ref itself names the PR that holds it. A 422 means someone else is merging: release your claim and pick again later. Only one merge into `main` runs at a time, because `gh pr merge` has no guard on the base sha; this lock stands in for one. Keep your `CLAIM stage=code-review` comment on the issue current (lease at most 60 minutes, extended every 30) until step 7: that lease is the lock's lease, and the supervisor frees the lock when it expires (supervisor runbook, step 4).
  3. `git fetch origin` and note `<base sha>` = `origin/main`. In a fresh worktree on the PR head, merge `<base sha>` into it locally (do not push that merge), then run the full `pnpm check` uncached.
  4. `git fetch origin` again. If `origin/main` is no longer `<base sha>`, go back to step 3 with the new base: the check must cover the exact pair that lands.
  5. If the check passed on the current base: `gh pr merge <pr> -R $R --squash --match-head-commit <head sha>`, and comment `MERGED (S-3 fallback) sha=<head sha> base=<base sha>`.
     Then check the landed commit: its first parent must be `<base sha>`. If it is not (someone merged without the lock), comment `MERGE BASE MOVED`, run the full `pnpm check` uncached on the new `origin/main`, and if it fails open a P0 `fix(ci)` issue that names both PRs.
  6. If it fails, or `gh` reports a conflict: move the issue back to `stage:green` with the comment `MERGE CHECK FAILED <failing target>` or `MERGE CONFLICT`.
  7. Release `claim/merge-0` in every case, merged or not, then your code-review claim.
- `APPROVED`, but the AI team may not merge it on its own (a `risk-path` PR, or any PR the rules forbid agents to merge): do not enqueue. The owner merges it by hand. When it is ready to merge, add the label `owner-merge` (`gh pr edit <pr> -R $R --add-label owner-merge`), comment `READY FOR OWNER MERGE sha=<head sha>`, and move the issue to `stage:merge`. Ready means: approved at the current head, not a draft, and checks green, or failing only with known failures the owner accepted. The label shows the owner exactly which PRs wait for his manual merge. A PR that agents may merge themselves never gets it. The label is removed when a new commit lands (see "Pick and claim"). Until the merge queue exists, the comment also says `merge lock: claim/merge-0`: the owner takes the same lock (step 2 above) before merging by hand and deletes it afterwards, so an owner merge never lands between a reviewer's final fetch and its squash.
- `CHANGES_REQUESTED`, rounds 1 to 4: move back to `stage:green`.
- From round 3 ([owner decision Q106](https://github.com/better-effect/effect/issues/762), DL-184):
  - mark each finding `[fix]` or `[decision]`, using the list in `docs/process.md`, section "Reviews and verdicts";
  - for every `[decision]` finding, post a `QUESTION` in the owner template and add `blocked-by-decision`;
  - raise only earlier findings that are still unfixed, problems introduced by the latest change, and new correctness or security bugs. File anything else as a follow-up issue;
  - rule on any finding the author disputed.
- `CHANGES_REQUESTED`, round 5: add `needs-human`, leave the stage label, and post a summary: what keeps failing, the findings per round, and one recommended way out.

Release the claim.
