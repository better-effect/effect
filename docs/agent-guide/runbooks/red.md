# Runbook: RED

RED writes the failing tests for one issue and nothing else. A RED worker never writes the implementation of an issue it wrote tests for.

## Trigger

An open issue labelled `stage:red`. This includes issues that came back from RED review and issues with an accepted `red-dispute`.

## Pick and claim

Each pass, in this order:

1. Issues you worked on before that are back in `stage:red` (a `CHANGES_REQUESTED` RED verdict, or `red-dispute`).
2. New issues, picked as in the runbooks README.

Claim: if the branch `issue-<n>` does not exist, create it through the claim command with `ref=refs/heads/issue-<n>`; that is the claim. If it exists, claim `claim/red-<n>`. Post the `CLAIM` comment either way.

## Steps

1. Worktree for `issue-<n>` and set-up as in `docs/process.md`, section "Worktree and pull request flow".
2. Read the plan. You may create and change only the RED files the plan lists. Under `src/` and in `tools/scripts/*.ts` that means type declarations and stub function bodies that throw `notImplemented()`, each file with its 5W1H line in the plan, and no real logic (owner decisions Q42 and Q43, 2 Dec 2026).
3. **BDD text.** Write `<module>.feature.md` in our own words from the acceptance criteria. Where the plan cites upstream behaviour, read the upstream tests for behaviour only (clean room: copy nothing). Tag every Scenario `@B-<id>`, `@upstream:<file>:<line>`, and `@D-xx` where a decision settles it. Cover valid, invalid and exceptional paths.
4. **Failing spec.** `packages/<pkg>/test/<module>.spec.ts`: the header comment is the feature text verbatim plus the line `Unit tests are generated from this BDD description.`; one `it('[B-id] …')` per Scenario. Add the planned type declarations and `src` or `tools/scripts/*.ts` stubs with the final signatures from the plan that throw `notImplemented()` (until #703 lands: `throw new Error('not implemented')`), only so the spec compiles.
5. Prove RED: `pnpm nx test <project>` fails, and it fails in your new cases because of the stubs, not because of a compile error or a broken import. `typecheck`, `lint` and `format-check` pass. A case that already passes is allowed only under [owner decision Q86, 2 Dec 2026](https://github.com/better-effect/effect/issues/476#issuecomment-7352936867): put `[regression]` in its test name, make sure it guards behaviour this change could break, and keep at least one failing case for each new behaviour.
6. Commit only the RED files: `test(<pkg>): <module> red`. One commit (a test repair has two, see step 8). On a later round add a new `test(...)` commit; never amend.
7. Push. First round: open the draft PR — title = issue title, body = `Closes #<n>`, the failing test names, the gate results.
8. **Test repair (owner decision Q75, 2 Dec 2026).** When the plan says "test repair (Q75)", the bug is inside a frozen path and you fix it alone. Commit 1 (`test(<pkg>): <what> red`) adds the failing case that shows the bug; prove it fails for the right reason as in step 5. Commit 2 (`test(<pkg>): <what>`) is the fix from the plan; every case passes. If the plan says the bug cannot be reproduced in a test, make one commit. In `RED READY`, `sha=` is the last commit; name commit 1 in the same comment.
9. For a `red-dispute`: read GREEN's 5W1H. If the test is wrong, fix it in a new RED commit and say so on the issue. If the test is right, answer with the acceptance criterion that requires it. Remove `red-dispute` in both cases.

## No work

Follow the worker loop in the runbooks README and `docs/process.md`, section "Worker loop and liveness" (Q47). Start every pass with `git fetch origin`. When nothing can be picked: hold no claim, `sleep 180`, fetch, pick again. After 30 minutes in a row with no work, end your turn with `IDLE red <worker id> since <UTC time>`.

## Done

The spec compiles and fails for the right reason, every acceptance criterion has a case, the commit holds test files, plus type declarations and stubs in plan-listed `src` or `tools/scripts/*.ts` files only, the draft PR is open.

## Handoff

Comment on the issue: `RED READY round=<r> worker=<worker id> model=<model id> sha=<RED commit>`. Move `stage:red` → `stage:red-review`. Release the claim (delete `claim/red-<n>` if you used it; keep `issue-<n>`).
