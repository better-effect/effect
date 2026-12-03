# Runbook: RED review

RED review decides whether the failing tests are the right tests, and freezes them. The reviewer's vendor differs from the RED author's (`model=` in `RED READY`).

## Trigger

An open issue labelled `stage:red-review`.

## Pick and claim

Pick as in the runbooks README. Claim `claim/red-review-<n>`. The round is the number of earlier RED verdicts for the current plan plus one.

## Steps

1. Check out `issue-<n>` in a worktree. Review the commit named in `RED READY`.
2. **Coverage.** Each acceptance criterion has at least one case; valid, invalid and exceptional paths are present; nothing is tested that the issue does not ask for.
3. **Honest failure.** Run the spec. Each new case fails because the stub throws, not through a typo, a wrong import or an assertion that can never pass. No case passes already, except a case with `[regression]` in its test name that guards behaviour the change could break, while each new behaviour still has at least one failing case ([owner decision Q86, 2 Dec 2026](https://github.com/better-effect/effect/issues/476#issuecomment-7352936867)). An unlabelled case that passes at RED is a finding. For a test repair (owner decision Q75, 2 Dec 2026): check out commit 1 and confirm its new case fails for the right reason, then confirm every case passes at the last commit and the fix is the one the plan describes; a test repair that the plan says cannot be reproduced has one commit and the evidence the plan names.
4. **Form.** Header equals the feature text; `[B-id]` tags match the Scenarios; stubs carry the planned signatures and no logic (a body only throws `notImplemented()`); type declarations under `src/` or in `tools/scripts/*.ts` match the plan; only files from the plan's RED list changed. A `src` or `tools/scripts/*.ts` change in a RED-listed file is allowed by Q42 and Q43 and is not a finding by itself; real logic in RED is.
5. **Rules.** Clean room (run `node tools/scripts/clean-room-check.ts`), G8 rows of the issue for test code, whole files, not only the diff.
6. Write findings with `path:line`, the criterion or row, and a 5W1H fix.

## No work

Follow the worker loop in the runbooks README and `docs/process.md`, section "Worker loop and liveness" (Q47). Start every pass with `git fetch origin`. When nothing can be picked: hold no claim, `sleep 180`, fetch, pick again. After 30 minutes in a row with no work, end your turn with `IDLE red-review <worker id> since <UTC time>`.

## Done

One verdict comment on the PR with `stage=red-review` and `sha=<RED commit>`.

## Handoff

- `APPROVED`: add the line `RED-SHA: <sha>` to the PR body (replace an older one). From now on the frozen paths are locked to that commit. Move `stage:red-review` → `stage:green` (also for a test repair, where GREEN only runs the gates).
- `CHANGES_REQUESTED`, rounds 1 to 4: move back to `stage:red`.
- From round 3 ([owner decision Q106](https://github.com/better-effect/effect/issues/762), DL-184):
  - mark each finding `[fix]` or `[decision]`, using the list in `docs/process.md`, section "Reviews and verdicts";
  - for every `[decision]` finding, post a `QUESTION` in the owner template and add `blocked-by-decision`;
  - raise only earlier findings that are still unfixed, problems introduced by the latest change, and new correctness or security bugs. File anything else as a follow-up issue;
  - rule on any finding the author disputed.
- `CHANGES_REQUESTED`, round 5: add `needs-human`, leave the stage label, and post a summary: what keeps failing, the findings per round, and one recommended way out.

Only this activity writes `RED-SHA`. Release the claim.
