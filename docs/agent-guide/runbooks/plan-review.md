# Runbook: Plan review

Plan review decides whether a plan is good enough to write tests from. The reviewer's vendor differs from the planner's (`model=` in the `PLAN READY` comment). If it does not, stop and tell the supervisor.

## Trigger

An open issue labelled `stage:plan-review`.

## Pick and claim

Pick as in the runbooks README. Claim `claim/plan-review-<n>`. The round is the number of earlier plan verdicts on the issue plus one.

## Steps

Check, in this order, and stop collecting after ten findings:

1. **Spec match.** Every statement in What, Why and the criteria agrees with the `docs/architecture` sections and `DL-<n>` rows it cites. Read them; do not trust the citation.
2. **Criteria.** Given/When/Then, testable, cover valid, invalid and exceptional paths, include unchanged callers. A plan may break existing callers while the packages are `alpha` ([owner decision Q102, 3 Dec 2026](https://github.com/better-effect/effect/issues/472#issuecomment-7362142060)): a break alone is never a finding or an owner question, and neither is a missing migration note. A compatibility overload, shim or alias added only to avoid a break is a finding.
3. **File list.** Complete for the criteria; the plan lists every file with a full 5W1H block, including non-`src` files (`tools/scripts/**`, root configs, `package.json`, `project.json`, `.github/**`, docs); RED files and GREEN files are separate; nothing under `docs/architecture/**`. RED may list `src` and `tools/scripts/*.ts` files for type declarations and `notImplemented()` stubs, each with a 5W1H line (owner decisions Q42 and Q43, 2 Dec 2026); that is not a stage-boundary finding. A RED `src` or `tools/scripts/*.ts` entry that plans real logic is. A plan whose bug is inside a frozen path may be a test repair with an empty GREEN list (owner decision Q75, 2 Dec 2026; `docs/process.md`, section "Pipeline per issue"); check that it plans a failing commit 1 and a fixing commit 2, or names the evidence when no test can reproduce the bug.
4. **Standards.** Open G8 and look for rows the plan missed for the surfaces it touches. A missed mandatory row is a finding.
5. **Shape.** One concern, aim for at most 1000 changed lines and never more than the hard limit of 2000 (generated code excluded; a split is needed only above 2000 or for a second concern), dependencies named and not circular, risk paths labelled `risk-path`.

Write each finding with the section of the issue, the row or doc it breaks, and a 5W1H fix.

## No work

Follow the worker loop in the runbooks README and `docs/process.md`, section "Worker loop and liveness" (Q47). Start every pass with `git fetch origin`. When nothing can be picked: hold no claim, `sleep 180`, fetch, pick again. After 30 minutes in a row with no work, end your turn with `IDLE plan-review <worker id> since <UTC time>`.

## Done

One verdict comment in the format of `docs/process.md`, section "Reviews and verdicts", with `stage=plan-review`.

## Handoff

- `APPROVED`: move `stage:plan-review` → `stage:red`.
- `CHANGES_REQUESTED`, rounds 1 to 4: move back to `stage:plan`.
- From round 3 ([owner decision Q106](https://github.com/better-effect/effect/issues/762), DL-184):
  - mark each finding `[fix]` or `[decision]`, using the list in `docs/process.md`, section "Reviews and verdicts";
  - for every `[decision]` finding, post a `QUESTION` in the owner template and add `blocked-by-decision`;
  - raise only earlier findings that are still unfixed, problems introduced by the latest change, and new correctness or security bugs. File anything else as a follow-up issue;
  - rule on any finding the author disputed.
- `CHANGES_REQUESTED`, round 5: add `needs-human`, leave the stage label, and post a summary: what keeps failing, the findings per round, and one recommended way out.

Release the claim.
