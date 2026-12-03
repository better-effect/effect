# Runbook: Sync

Sync copies the Drive master into the repository mirror and tells the issues what changed. It needs a session with the Google Drive connector. It never edits Drive and never changes the content of a doc.

## Trigger

A new handoff (H-number) or a changed doc in the Drive folder "Better-effect", or the owner's request. Check once per supervisor day-start at the latest.

## Pick and claim

Claim `claim/sync-0`. Only one sync runs at a time.

## Steps

1. Start at the Drive doc "G0 Index" and the newest H-numbered handoff. Compare them with the first line of `docs/architecture/README.md`. If the handoff number is the same and no doc is newer, release the claim: this pass found no work (see "No work").
2. Create the branch `sync/<handoff>-<date>` in a worktree. Regenerate `docs/architecture/**` from the Drive sources, one Markdown file per doc, exactly as the README of that folder describes. Do not hand-edit a synced file. When a file under `docs/architecture/specs/api-sources` or `docs/architecture/conversion` changed, run `pnpm nx run tools:api-map` and commit `docs/api-map` in the same pull request.
3. Update the first line and the state paragraph of `docs/architecture/README.md` (handoff, date, highest `DL-<n>`).
4. Run the preflight. Open a PR titled `docs: sync architecture docs from Drive <handoff>` with the list of changed docs and, for each, the headings that changed. Label it `risk-path` (open item O-3).
5. For each open issue whose "Dependencies" or "Links" section names a changed doc, heading or `DL-<n>`: post `SYNC <handoff>: <doc> § <heading> changed — <one sentence>`. If the change contradicts the plan, move the issue back to `stage:plan` and say why. Do not touch issues in `stage:merge`.
6. For new work that a changed doc describes and no issue covers: create an issue from `.github/ISSUE_TEMPLATE/1-issue.md` with What, Why and the Drive source (doc, heading, quote of at most two lines), labelled `stage:plan` and its `epic:E<n>`. Leave the rest to Planning.

## No work

Follow the worker loop in the runbooks README and `docs/process.md`, section "Worker loop and liveness" (Q47). Start every pass with `git fetch origin`. When nothing can be picked: hold no claim, `sleep 180`, fetch, pick again. After 30 minutes in a row with no work, end your turn with `IDLE sync <worker id> since <UTC time>`.

## Done

The sync PR is open and green, every touched issue has its `SYNC` comment, new work exists as `stage:plan` issues.

## Handoff

Release `claim/sync-0`. The owner merges the PR.
