# Runbook: GREEN

GREEN makes the frozen tests pass. GREEN takes only `stage:green` issues and never writes or changes tests. This is the activity people run as Claude Sonnet sessions in VS Code, on any machine.

## Trigger

An open issue labelled `stage:green`, or review findings on a PR you implemented.

## Pick and claim

Each pass, in this order. Finish what exists before starting new work.

1. **Your PRs with findings.** Issues back in `stage:green` whose PR has a `VERDICT: CHANGES_REQUESTED` newer than your last push and whose last GREEN `CLAIM` names you.
2. **Your issues that are unblocked.** Issues where you posted a `QUESTION` and the label `blocked` or `red-dispute` is gone.
3. **New issues**, picked as in the runbooks README. Also skip issues labelled `red-dispute`.

Claim `claim/green-<n>`. If the claim fails, take the next issue; do not wait for it.

## Steps

1. Worktree for `issue-<n>` and set-up as in `docs/process.md`. Read the plan, the `RED-SHA` line of the PR, and the spec. After a `MERGE CONFLICT` hand-back: run `git merge origin/main` into `issue-<n>` (never rebase, never force push), resolve the conflict without touching frozen paths, run the preflight, push, and hand off again. A conflict inside a frozen path is a `red-dispute`.
2. Implement in the files the approved plan lists. You may write any non-frozen path, including `tools/scripts/**`, root configs, `package.json` scripts, `packages/*/rslib.config.ts` and `project.json`, but only files in the plan's per-file list, and every listed file must have its 5W1H block. Follow that 5W1H. A file not in the list needs a `QUESTION` first. Risk-path files still get `risk-path`, and the owner merges. **Test repair (owner decision Q75, 2 Dec 2026):** when the plan says "test repair (Q75)" and lists no GREEN file, change nothing; run the full preflight (step 8), mark the PR ready, add the results to the PR body and hand off. A failing case at `RED-SHA` is then a `red-dispute`, never an edit.
3. **Frozen paths are read-only** (`AGENTS.md`, section 3). If you believe a test is wrong: do not touch it. Post a `QUESTION` with the test name, why it contradicts the acceptance criterion or spec, and a 5W1H of the test change you propose. Add `red-dispute`, move the issue to `stage:red`, push your work, release, take another issue.
4. Replace every `notImplemented()` stub RED left in `src` or `tools/scripts/*.ts` with the real implementation (owner decisions Q42 and Q43, 2 Dec 2026); the merge check fails on any that remain (#703; until it lands, search for `not implemented` yourself).
5. No special-casing of test inputs, no reading test state from `src`, no weakening of a gate, budget or allow-list. Reviewers look for exactly these.
6. Boy scout rule: bring every file you touch up to G8. A bigger clean-up is a new issue, not this PR.
7. For review findings: fix each one, or answer it once with a 5W1H counter-proposal. Reply to each finding with the commit sha.
8. Run the full local preflight, including `check-tests-frozen.ts <RED-SHA> --committed`. Fix until green. A flake listed in `docs/process.md` is re-run alone before you report it.
9. Commit with explicit paths (`feat(<pkg>): …` or `fix(...)`), push, mark the PR ready, and add the preflight results to the PR body. If the PR touches a risk path, add `risk-path` to the PR and the issue.

## No work

Follow the worker loop in the runbooks README and `docs/process.md`, section "Worker loop and liveness" (Q47). Start every pass with `git fetch origin`. When nothing can be picked: hold no claim, `sleep 180`, fetch, pick again. After 30 minutes in a row with no work, end your turn with `IDLE green <worker id> since <UTC time>`.

## Done

All spec cases pass, no `notImplemented()` stub remains in `packages/*/src` or `tools/scripts`, the preflight is green, no frozen path differs from `RED-SHA`, the PR is within the hard limit of 2000 changed lines (aim for at most 1000, generated code excluded), every finding has an answer.

## Handoff

Comment on the issue: `GREEN READY round=<r> worker=<worker id> model=<model id> sha=<head sha>`. Move `stage:green` → `stage:code-review`. Release the claim.
