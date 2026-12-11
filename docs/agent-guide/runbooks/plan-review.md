# Runbook: Plan review

Plan review decides whether a plan is good enough to write tests from. The reviewer's vendor differs from the planner's (`model=` in `PLAN READY`). If it does not, stop and tell the supervisor.

**Writing** ([owner decision DL-323](https://github.com/better-effect/effect/issues/2083)): Before you write any prose (issue, PR body, verdict, comment, doc page, commit message), read and apply `.claude/skills/ste80-humanizer/SKILL.md` in the default mode. Runbooks and safety text use strict mode. Prose in the artifact that breaks the skill is a non-critical finding (DL-213).

## Trigger

A pickable `stage:plan-review` issue (every `Depends on` issue closed).

## Pick and claim

Pick as in the runbooks README (DL-254 order: `priority:hotfix` first, then open PRs, then `priority:P0` → `P3`, then `Depends on`, then age). Claim `claim/plan-review-<n>`. Round: runbooks README.

## Steps

Check, in this order, and stop collecting after ten findings:

1. **Spec match.** Every statement in What, Why and the criteria agrees with the `docs/architecture` sections and `DL-<n>` rows it cites. Read them. Do not trust the citation.
2. **Criteria.** Given/When/Then, testable, cover valid, invalid and exceptional paths, include unchanged callers. A break of existing callers is never a finding (Q102). A compatibility overload, shim or alias added only to avoid one is a finding.
3. **File list.** Complete for the criteria. Every file has a full 5W1H block, including non-`src` files. RED and GREEN files are separate. Nothing is under `docs/architecture/**`. RED `src` or `tools/scripts/*.ts` entries hold only type declarations and `notImplemented()` stubs (Q42, Q43). Planned real logic there is a finding. A test repair (Q75) plans a failing commit 1 and a fixing commit 2, or names the evidence. A cleanup repair (DL-330) plans one commit and names its evidence. A plan with no RED files is right only when the change has no testable behaviour (row I09).
4. **Standards.** Open G8 and look for rows the plan missed for the surfaces it touches. A missed mandatory row is a finding. API, error and lint-message design pass the DL-235 AI-legibility test (names state the situation, distinct types the compiler forces handling of, one meaning per name, a doc page for what must be looked up). A failure is a `fix` finding with a 5W1H.
5. **Shape.** One concern, size as in row I07, dependencies named and not circular, any applicable owner-merge exception (`docs/process.md`, "Checks and merge-ready") named. The code migration rules of `docs/process.md` hold. **Phase (DL-224):** until #980 and #877 merge, the plan lists the unconverted files it touches, converts none and names no dogfood child for them. New files follow every rule. After they merge, all of these hold. Every unconverted file in the list is marked and converted in the plan, or its dogfood child is on the `Depends on` line. The size estimate counts the conversion. A touched unconverted test file is in the RED list (DL-194). `airlock(...)` and `unwrap(...)` stay inside `src/airlocks/**` or the kernel package.

- **Verify-only issue** (the newest author marker is `VERIFIED`): rerun the stated command at that sha and follow row I44. With `delivered-by=#<PR>`, also check each acceptance criterion on that sha.
- **"Not needed" plan** ([owner decision DL-468](https://github.com/better-effect/effect/issues/2906)): the plan concludes that the issue is not needed. Check that it states the reason and the decision it rests on. Read that decision. Do not trust the citation. Follow row I48.

Write each finding with the section of the issue, the row or doc it breaks, and a 5W1H fix.

## Done

One verdict comment in the format of `docs/process.md`, section "Reviews and verdicts", with `stage=plan-review`.

## Handoff

`APPROVED`: row I08, or I09 when the plan lists no RED files, or I48 for a "not needed" plan. `CHANGES_REQUESTED`: rows I10, I11, I12. Critical or not: `docs/process.md`, "Reviews and verdicts" (DL-213). An acceptance-criterion rewording all three roles agree on is a `fix`, recorded as `AC REWORD` (DL-227). Otherwise it is a `decision`. Non-critical findings go to one follow-up issue and do not block `APPROVED`. Release the claim.
