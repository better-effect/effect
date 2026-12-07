# Runbook: Sync

Sync copies the Drive master into the repository mirror and tells the issues what changed. It needs a session with the Google Drive connector. It never edits Drive and never changes the content of a doc.

**Writing** ([owner decision DL-323](https://github.com/better-effect/effect/issues/2083)): Before you write any prose (issue, PR body, verdict, comment, doc page, commit message), read and apply `.claude/skills/ste80-humanizer/SKILL.md` in the default mode. Runbooks and safety text use strict mode.

## Trigger

A returned sync PR: a sync tracking issue (`kind:tracking`, title `docs: sync architecture docs from Drive …`) without a stage whose newest marker is `SYNC RETURN` (`docs/process.md`, "Kind switch, sync PR"). The marker names the row. For I10, it links the verdict on the PR. Or a new handoff (H-number), a changed doc in the Drive folder "Better-effect", or the owner's request.

## Pick and claim

Claim `claim/sync-0`. Only one sync runs at a time. A returned sync PR comes first. In its existing branch, run `git merge origin/main` (never rebase or force push). Regenerate the docs if Drive changed. Answer each review finding (fix it and reply with the commit sha, then resolve the thread) and each unanswered PR comment. Run the preflight. Push. Put `stage:code-review` back on the issue.

## Steps

1. Start at the Drive doc "G0 Index" and the newest H-numbered handoff. Compare them with the first line of `docs/architecture/README.md`. If the handoff number is the same and no doc is newer, release the claim: this pass found no work (row W02).
2. Create the branch `sync/<handoff>-<date>` in a worktree. Regenerate `docs/architecture/**` from the Drive sources, one Markdown file per doc, exactly as the README of that folder describes. Do not hand-edit a synced file. Code is not on Drive ([owner decisions DL-267 and DL-270](https://github.com/better-effect/effect/issues/1553)): the conversion bundles (`docs/conversion/`) and the specs (`docs/specs/`) have their master in the repository, and sync never writes them.
3. Update the first line and the state paragraph of `docs/architecture/README.md` (handoff, date, highest `DL-<n>`).
4. Run the preflight. Open a PR titled `docs: sync architecture docs from Drive <handoff>` with the list of changed docs and, for each, the headings that changed. First open a tracking issue with the same title and the labels `kind:tracking` and `stage:code-review` (`kind:tracking` keeps intake away from it). The PR body starts with `Closes #<that issue>`. Code review takes it as a sync PR (`code-review.md`, step 2) and merges it like any PR once it is merge-ready (DL-211, open item O-3).
5. For each open issue whose "Dependencies" or "Links" section names a changed doc, heading or `DL-<n>`: post `SYNC <handoff>: <doc> § <heading> changed — <one sentence>`. If the change contradicts the plan: row I28. Do not touch issues in `stage:merge`.
6. New work that a changed doc describes and no issue covers: row I29 (What, Why, the Drive source with a quote of at most two lines, added as a sub-issue of its epic. No stage: intake decides. Set `priority:P0` when it is dogfood #855 work or breaks `main` or CI, `priority:P1` when it is lint work under #872 or #1299, else leave the priority to intake, DL-254).

## Done

The sync PR is open and green, every touched issue has its `SYNC` comment, new work exists as backlog issues.

## Handoff

Release `claim/sync-0`.
