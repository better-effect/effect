# Runbook: Code review

Code review is the last check before the merge queue. The reviewer's vendor differs from the GREEN author's (`model=` in `GREEN READY`). The reviewer never pushes to the branch.

## Trigger

An open issue labelled `stage:code-review` whose PR is ready and whose CI is green. A PR with red CI is not reviewed: move the issue back to `stage:green` with the comment `CI RED <job>`.

## Pick and claim

Pick as in the runbooks README. Claim `claim/code-review-<n>`. The round is the number of earlier code verdicts on the PR plus one. Round 2 is a fresh session: read the round-1 findings and the author's answers first.

## Steps

1. Check out the PR head in a worktree. Note the head sha; the verdict is for that commit only.
2. **Mechanical checks first.** `Closes #<n>` and title match; at most 2000 changed lines (hard limit; aim for at most 1000; generated code excluded); one concern; `git diff <RED-SHA>..HEAD --name-only` shows no frozen path (`node tools/scripts/check-tests-frozen.ts <RED-SHA> --committed`); nothing under `docs/architecture/**`; risk paths carry `risk-path`; every changed file is in the plan's file list and has a 5W1H block; any other file is a finding. Until set-up item S-2 exists, also run the full preflight yourself.
3. **Test integrity.** Look for implementation that special-cases test inputs, detects the test runner, or records state for tests. Look for changed budgets, allow-lists and lint configuration.
4. **Standards.** Review every modified file as a whole against G8 and the rows in the issue, not only the changed lines. Check each acceptance criterion against the code, not against the PR description.
5. **Clean room.** `node tools/scripts/clean-room-check.ts` prints "0 shared lines"; nothing reads like upstream.
6. Write each finding as a PR review comment on its line: the G8 row or criterion, and a 5W1H fix the author can apply without guessing. Submit the review as a comment review (not "approve"; one account cannot approve its own PR).
7. Post the verdict comment (`stage=code-review`, `sha=<head sha>`) and set the commit status `review/verdict` on the head sha: `success` for `APPROVED`, `failure` otherwise. Command in `docs/process.md`.

## No work

Follow the worker loop in the runbooks README and `docs/process.md`, section "Worker loop and liveness" (Q47). Start every pass with `git fetch origin`. When nothing can be picked: hold no claim, `sleep 180`, fetch, pick again. After 30 minutes in a row with no work, end your turn with `IDLE code-review <worker id> since <UTC time>`.

## Done

The verdict comment and the `review/verdict` status exist for the current head sha, and every finding has a 5W1H fix.

## Handoff

- `APPROVED`, no `risk-path`: `gh pr merge <pr> -R $R --squash --auto`, move `stage:code-review` → `stage:merge`. If the queue later ejects the PR, move the issue back to `stage:green` with the comment `QUEUE EJECTED <failing job>`.
- `APPROVED`, `risk-path`: move to `stage:merge` and comment `READY FOR OWNER MERGE`. Do not enqueue.
- `CHANGES_REQUESTED`, round 1: move back to `stage:green`.
- `CHANGES_REQUESTED`, round 2: add `needs-human`.

Release the claim.
