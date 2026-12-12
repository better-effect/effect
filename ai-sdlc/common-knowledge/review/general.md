# General

- Verdicts are comments only. No reviewer posts a formal GitHub "Approve" or "Request changes" review: one account cannot approve its own PR, and GitHub keeps a PR out of the merge queue while a "Request changes" review stands. The code reviewer sets a commit status on the PR head:

  ```sh
  gh api repos/better-effect/effect/statuses/<head sha> -f state=success -f context=review/verdict -f description="APPROVED round <r> by <model id>"
  ```

  `state=failure` for `CHANGES_REQUESTED`. A status belongs to one commit, so any new push needs a new review. Branch protection requires `review/verdict`. This is trust-based: any agent on the account could set it, and only the runbooks keep authors from doing so. GitHub Apps with separate author and reviewer identities are the later hardening.

- Rounds. These rules apply to plan review, RED review and code review alike.
  - **Rounds 1 and 2** work as before.
  - **From round 3:**
    - every round is a fresh reviewer session, from another vendor than the author (fallback: DL-459, above).
    - the verdict carries `ROUND: <n>`.
    - every critical finding is marked `[fix]` or `[decision]`. A non-critical one is marked `[follow-up #<n>]` (DL-213).
    - the reviewer raises only earlier findings that are still unfixed, problems introduced by the latest change, and new correctness or security bugs. Anything else becomes a follow-up issue (`ai-sdlc/common-knowledge/questions/follow-up-work.md`).
  - **A finding is a `decision` only when it needs one of these.** Everything else is a `fix`.
    1. Public API that no approved spec, DL row or naming-audit row covers, or a change to decided behaviour.
    2. A name that is not settled by the DL-157 order, the G4 Vocabulary or the names already decided.
    3. Scope: dropping or rewriting an acceptance criterion. Adding work is not a decision, and neither is moving work to a tech-debt follow-up issue. Rewording an acceptance criterion is **not** a decision when the planner, the reviewer and the criterion's author agree, and the rewording does not drop or weaken what the criterion protects. Record it in the issue as `AC REWORD: AC-n · old: … · new: … · agreed: planner <login>, reviewer <login>, author <login> · protects: unchanged`, and add one line to #731. Disagreement, or dropping work, stays an person decision.
    4. Adding or upgrading a dependency, or a licence outside DL-167.
    5. Philosophy: a G8 row, the clean room, or JS-first defaults (DL-66).
    6. Risk:
       - (a) weakening a gate, allow-list, budget, lint rule or test.
       - (b) changing what `AGENTS.md`, a gate script in `tools/scripts/` with its allow-list, or a CI workflow enforces or allows. Formatting, or wording with the same meaning, is not a risk, and neither is enforcing an existing person decision through a lint rule, CI check or process rule (DL-219).
       - (c) security: tokens, secrets, permissions, network, untrusted input, supply chain.
       - (d) irreversible actions: a release or publish, a history rewrite, deleting data, repository settings.
       - (e) reversing a DL, Q or S decision.
       - (f) a clean-room overlap that needs an allow entry.
  - **A `decision` finding:** `ai-sdlc/responsibilities/any-stage/file-a-decision-question.md`.
  - **A dispute:** when the author disputes a finding, the next fresh reviewer rules on it.
  - **Round 5 and later:** only non-critical findings left means `APPROVED` as above. A `[decision]` finding left is `ai-sdlc/responsibilities/any-stage/escalate-to-a-person.md` (`wait:owner`). Critical `[fix]` findings go back to the author (`ai-sdlc/responsibilities/any-stage/request-changes.md`).
- Authors handle findings before new work: fix, push, reply on each review thread with the commit sha and resolve it, set the stage label back to the review stage. An author who disagrees with a finding answers with a 5W1H counter-proposal once and leaves the thread open. The next fresh reviewer decides and resolves it.
- A reviewer's `APPROVED` is invalid while any review thread that reviewer's rounds raised is unresolved. The reviewer resolves a thread it reopened only when the fix is right.
- Every re-review is a fresh session that receives the PR link and the earlier findings.
