# Runbook: Code review

Code review is the last check before the merge, and the code reviewer is the one who merges. The reviewer's vendor differs from the GREEN author's (`model=` in `GREEN READY`). The reviewer never pushes to the branch.

## Trigger

- A pickable `stage:code-review` issue: the PR is ready and every check on its head except `review/verdict` has finished (`docs/process.md`, "Pickable", rule 5; pending checks: not yet pickable). Check in this order: a `DIRTY` merge state (`gh pr view <pr> -R $R --json mergeStateStatus`) is row I20; a failed check, required or not, is row I19 (`docs/process.md`, "Checks and merge-ready"); otherwise review. For a sync PR, every row that would move it to green (I10, I19, I20, I24, I35) posts its comment, then `SYNC RETURN <row>: …` on the tracking issue, and removes the stage label instead; the sync activity repairs it (`docs/process.md`, "Kind switch, sync PR").
- A pickable `stage:merge` issue (no `wait:owner`, not an owner-merge exception) whose PR is merge-ready and awaiting enrollment (`docs/process.md`, "Checks and merge-ready", "Queue state"): queue it only (row P05), go straight to "Handoff". One the queue ejected (a removal after an enrollment that both follow the current approval, head unchanged): row P06, then I24.

## Pick and claim

Code review runs as six Codex sessions, `code-review-2` … `code-review-7` ([owner decision DL-255](https://github.com/better-effect/effect/issues/1432)); each has its own worker id (row W08). Pick as in the runbooks README, in the DL-254 order (every issue here has an open PR, so `priority:P0` → `P3`, then `Depends on`, then age); `stage:merge` and `stage:code-review` issues are sorted together, neither comes first. Never review a PR whose author is your vendor, and from round 3 only an issue you have not reviewed before. Claim `claim/code-review-<n>`. Round: runbooks README. Every re-review is a fresh session: read the earlier findings and the author's answers first.

## Steps

1. Check out the PR head in a worktree. Note the head sha; the verdict is for that commit only.
2. **Mechanical checks first.** `Closes #<n>` and title match; size (row P09); one concern; `node tools/scripts/check-tests-frozen.ts <RED-SHA, or `$(git merge-base origin/main HEAD)` for a PR without one> --committed` shows no frozen path; for an ordinary PR, nothing under `docs/architecture/**` and every changed file in the plan's file list with a 5W1H block. A sync PR (title `docs: sync architecture docs from Drive <handoff>`, from `sync.md`) has no plan and changes only `docs/architecture/**` and `docs/api-map/**`; check instead that each changed doc matches its Drive export as the folder's README describes and that the PR lists the changed headings. Until set-up item S-2 exists, also run the full preflight yourself.
3. **Test integrity.** Look for implementation that special-cases test inputs, detects the test runner, or records state for tests. Look for changed budgets, allow-lists and lint configuration.
4. **Standards.** Review every modified file as a whole against G8 and the rows in the issue, not only the changed lines. API, error and lint-message design pass the DL-235 AI-legibility test; a failure is a `fix` finding with a 5W1H. Check each acceptance criterion against the code, not against the PR description. A break of existing callers is not a finding (Q102); a shim added only to avoid one is. A changed API report without a changeset is a finding (DL-173). The code migration rules of `docs/process.md` hold. **Phase (DL-224):** until #980 and #877 merge, an unconverted touched file stays unconverted and is not a finding; new files pass every rule. After they merge: the changed-files full lint passes, every touched unconverted file is converted whole or its dogfood child merged first, a dogfood child PR carries the `DOGFOOD:` line and every hand fix a tool should have made has its own gap issue linked from #855 (compare the hand-edit commits, from the one the PR body links, with `tool-gaps`, also when it says `none`; DL-195), and no `airlock(...)` or `unwrap(...)` call sits outside `src/airlocks/**` and the kernel package. A new public export without its doc page and runnable sample (in the PR or a linked issue), or a broken sample, is a critical finding (acceptance criterion, DL-217).
5. **Clean room.** `node tools/scripts/clean-room-check.ts` prints "0 shared lines"; nothing reads like upstream. Check every new entry in `tools/scripts/clean-room-allow.json`: one exact line, a generic TypeScript-compiler-API or plain-JS idiom, with the reason `generic TS-API idiom; Q137 rule; #<issue>` (or `generic JS idiom; …`). A pattern, or an entry for anything that is not such an idiom, is a critical finding; the overlap goes to the owner as a `QUESTION` ([owner decision DL-220](https://github.com/better-effect/effect/issues/1144)).
6. Write each finding as a PR review comment on its line: the G8 row or criterion, and a 5W1H fix the author can apply without guessing. Submit the review as a comment review (one account cannot approve its own PR).
7. Post the verdict comment (`stage=code-review`, `sha=<head sha>`) and row P04.

## Done

The verdict comment and the `review/verdict` status exist for the current head sha, and every finding has a 5W1H fix.

## Handoff

- `APPROVED` is valid only while no review thread your rounds raised is unresolved (owner, 3 Dec 2026 12:31). Resolve each earlier thread whose fix is right; reopen one whose fix is wrong.
- `APPROVED`: first evaluate merge-ready checks 4 and 5 (`docs/process.md`, "Checks and merge-ready": the paginated count of unresolved review threads, and unanswered PR comments), without reading `review/verdict`. Then row P04: `pending` if either fails (row I35, stop here), else `success`. With `success` written, check all five; then row I21, or I22 with the check results in the `READY FOR OWNER MERGE` comment. After I21, add the PR to the merge queue (row P05): `gh pr merge <pr> -R $R --squash --auto --match-head-commit <head sha>`, comment `QUEUED sha=<head sha>`, release your claim. The queue runs the full `pnpm check` and merges or ejects; there is no merge lock (`claim/merge-0` is retired, DL-255). After I22 the owner queues it (row P07). A PR in another repository without a merge queue follows `docs/process.md`, "Cross-repo work".
- `CHANGES_REQUESTED`: rows I10, I11, I12. Critical or not: `docs/process.md`, "Reviews and verdicts" (DL-213). An acceptance-criterion rewording all three roles agree on is a `fix`, recorded as `AC REWORD` (DL-227); otherwise it is a `decision`; non-critical findings go to one follow-up issue and do not block `APPROVED`.
- A merge check fails or the queue ejects the PR: row I24.

Release the claim.
