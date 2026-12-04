# Runbook: GREEN

GREEN makes the frozen tests pass. GREEN takes only `stage:green` issues and never writes or changes tests. This is the activity people run as Claude Sonnet sessions in VS Code, on any machine.

## Trigger

A pickable `stage:green` issue, or review findings on a PR you implemented.

## Pick and claim

Each pass, collect these candidates and take the first in the DL-254 order of the runbooks README (open PR first, then priority, then `Depends on`, then age; nothing else sorts):

1. **Your PRs with findings.** Issues back in `stage:green` whose PR has a `VERDICT: CHANGES_REQUESTED`, `CI RED`, `MERGE CONFLICT`, `MERGE CHECK FAILED` or `QUEUE EJECTED` newer than your last push, and whose last GREEN `CLAIM` names you.
2. **Any other open PR in `stage:green` that needs work** ([owner decision DL-272](https://github.com/better-effect/effect/issues/1566)): findings, red CI, a merge conflict or a queue ejection, with no live GREEN claim, when you did not write its RED.
3. **RED-approved PRs waiting for GREEN**: `stage:green` with an open PR and no live GREEN claim, when you did not write its RED.
4. **Your issues that are free again**: `wait:owner` gone, or a `DISPUTE REJECTED`.
5. **New issues** that are pickable (runbooks README), only when 1 to 4 are empty.

Claim `claim/green-<n>`. If the claim fails, take the next issue; do not wait for it. A plan with no RED files (row I09): if there is no branch yet, create `issue-<n>` from `origin/main`; a retake reuses it. An adopted PR (I30) keeps its own branch ("Claiming").

## Steps

1. Worktree for `issue-<n>` and set-up as in `docs/process.md`. An adopted PR (I30) uses its own head branch. Read the plan, the `RED-SHA` line of the PR (no `RED-SHA`, row P10: the frozen base is `$(git merge-base origin/main HEAD)`), and the spec. After `MERGE CONFLICT`: `git merge origin/main` into `issue-<n>` (never rebase, never force push), resolve without touching frozen paths, preflight, push, hand off again. A conflict inside a frozen path is row I15.
2. Implement in the files the approved plan lists, each per its 5W1H (`AGENTS.md` section 3, GREEN scope). A file not in the list: row I03 first. A plan with no GREEN files (test repair, Q75) means: change nothing, run the preflight, hand off. Apply the code migration rules of `docs/process.md`: until #980 and #877 merge (DL-224), convert no touched file the plan lists as unconverted; after that, convert each touched file that is not yet converted, whole, until the changed-files full lint passes; in a dogfood child (epic #855), run `better-effect check --fix`, then `--fix --agent=codex` (or `claude`), on its target files before any hand edit, one commit per step and the hand edits last; file each tool gap, and put the `DOGFOOD:` line and the link to the first hand-edit commit in the PR body (DL-195); call `airlock(...)` and `unwrap(...)` only inside `src/airlocks/**` or the kernel package. A new public export gets its doc page with a runnable sample in the same PR, or a linked issue for it; its `/** */` block follows `AGENTS.md` section 2 (DL-217).
3. **Frozen paths are read-only.** A test you believe is wrong: row I15. Never edit it.
4. Replace every `notImplemented()` stub RED left (Q42, Q43; until #703 lands, search for `not implemented` yourself).
5. No special-casing of test inputs, no reading test state from `src`, no weakening of a gate, budget or allow-list. Reviewers look for exactly these.
6. Boy scout rule: bring every file you touch up to G8. A bigger clean-up is a new issue.
7. For review findings: fix each one, reply on its thread with the commit sha and resolve the thread (owner, 3 Dec 2026 12:31); or answer it once with a 5W1H counter-proposal and leave the thread open for the next reviewer.
8. Run the full local preflight, including `check-tests-frozen.ts <RED-SHA, or `$(git merge-base origin/main HEAD)` without one> --committed`. Fix until green. A flake listed in `docs/process.md` is re-run alone before you report it.
9. Commit with explicit paths (`feat(<pkg>): …`, `fix(...)`, or `docs(...)`/`chore(...)` for a plan with no RED files), push, row P03 (or P10 when there is no PR yet or the adopted PR has no `RED-SHA`). An adopted PR that already does what the plan says needs no new commit: run the preflight and go straight to P10 or P03.

## Done

All spec cases pass, no stub remains, the preflight is green, no frozen path differs from `RED-SHA`, the PR is within the size of row P09, every finding has an answer.

## Handoff

Row I18. Release the claim.
