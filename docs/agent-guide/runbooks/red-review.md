# Runbook: RED review

RED review decides whether the failing tests are the right tests, and freezes them. The reviewer's vendor differs from the RED author's (`model=` in `RED READY`).

**Writing** ([owner decision DL-323](https://github.com/better-effect/effect/issues/2083)): Before you write any prose (issue, PR body, verdict, comment, doc page, commit message), read and apply `.claude/skills/ste80-humanizer/SKILL.md` in the default mode. Runbooks and safety text use strict mode. Prose in the artifact that breaks the skill is a non-critical finding (DL-213).

## Trigger

A pickable `stage:red-review` issue (every `Depends on` issue closed).

## Pick and claim

Pick as in the runbooks README (DL-254 order: `priority:hotfix` first, then open PRs, then `priority:P0` → `P3`, then `Depends on`, then age). Claim `claim/red-review-<n>`. Round: runbooks README.

## Steps

1. Check out `issue-<n>` in a worktree. Review the commit named in `RED READY`.
2. **Coverage.** Each acceptance criterion has at least one case. Valid, invalid and exceptional paths are present. Nothing is tested that the issue does not ask for.
3. **Honest failure.** Run the spec. Each new case fails because the stub throws, not through a typo, a wrong import or an assertion that can never pass. A case that passes already is a finding unless it has `[regression]` in its name, guards behaviour the change could break, and each new behaviour still has a failing case (Q86). Test repair (Q75): commit 1's new case fails for the right reason, every case passes at the last commit, and the fix is the planned one. Or there is one commit with the evidence the plan names. Cleanup repair (DL-330): the one commit passes. The PR body shows what it removes, and the same spec names and passing count before and after.
4. **Form** (DL-216). A pure test move (DL-228): case ids and titles match before and after, and bodies are unchanged apart from indentation. One `[B-id]` case per behaviour with a plain-words title. No header comment and no feature file. Other comments only as `AGENTS.md` section 2 allows (in a spec: a `// workaround: <link>`, or a tool directive with a reason). A RED stub export may carry the one `/** */` block of DL-217. Until the lint rule lands, a new header comment, feature file or other comment that section 2 does not allow is a critical finding (`docs/process.md`, "Reviews and verdicts"). Stubs carry the planned signatures and no logic. Only files from the plan's RED list changed. Run `node --conditions=@better-effect/source tools/scripts/check-red-scope.ts <RED commit>` and confirm it lists no files; a one-line addition it passes still needs its convention named in the handoff (DL-288). A declaration or stub in a RED-listed `src` or `tools/scripts/*.ts` file is not a finding (Q42, Q43). Real logic is a finding.
5. **Rules.** Clean room (`node tools/scripts/clean-room-check.ts`), G8 rows of the issue for test code, whole files, not only the diff. A touched test file the plan marks for conversion is converted whole (`docs/process.md`, "Code migration rules", DL-194).
   - **Carried RED** (`RED CARRIED`, DL-283): check that the frozen paths equal the RED commits it names. Then use rows I14 and P02.
   - **One-line additions** (DL-288): check each line the handoff names against its convention.
   - For a rename repair (DL-359), check the proof in the PR body: the same spec titles, the same passing count, a diff of the listed names, the API reports and the changeset only, and one `Rename-only` trailer per name. Any other change is a critical finding.
   - When RED changed a public declaration, the API report in the commit equals a fresh `api-report-write` run, and a changeset exists (DL-367). A hand edit in the report is a critical finding.
6. Write findings with `path:line`, the criterion or row, and a 5W1H fix.

## Done

One verdict comment on the PR with `stage=red-review` and `sha=<RED commit>`. Never a formal GitHub review (DL-400).

## Handoff

`APPROVED`: rows I14 and P02 (also for a test repair or a pure test move, where GREEN changes no file and only runs the gates). `CHANGES_REQUESTED`: rows I10, I11, I12. Critical or not: `docs/process.md`, "Reviews and verdicts" (DL-213). An acceptance-criterion rewording all three roles agree on is a `fix`, recorded as `AC REWORD` (DL-227). Otherwise it is a `decision`. Non-critical findings go to one follow-up issue and do not block `APPROVED`. Only this activity writes `RED-SHA`. Release the claim.
