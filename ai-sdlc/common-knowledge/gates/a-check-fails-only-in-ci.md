# A check fails only in CI

- This file covers a check that fails on the PR in CI while the local preflight passes on the same head.
- List the failed checks with <action>tracker:list-pr-checks</action>.
- Rerun the failed jobs once with <action>tracker:rerun-failed-jobs</action>. Do not rerun them a second time. When the same failure shows on a clean `origin/main` in your scratch worktree, skip the rerun: the cause is outside the PR (#372, 13 Dec).
- The rerun passes: the failure was a flake. Answer the failed-check marker with a comment that names the run. Continue the hand-off of your state. You need no new commit.
- The rerun fails, and the failing file is in the PR or in its plan: fix it like any other finding.
- The rerun fails, and the failing file is not in the PR (for example a generated file that only a fresh CI checkout lacks): the cause is outside the PR. Find the open issue that tracks it, at any priority, with <action>tracker:search-open-issues</action>: use the failing test case (for example `TPIN-01`) or the failing file name as the words. When there is none, file a <fact>tracker.labels:priority-hotfix</fact> issue with no stage label (<fact>tracker.labels:backlog</fact>): the sweep takes it into plan (`ai-sdlc/responsibilities/backlog/take-an-issue-into-planning.md`). Add the issue as a dependency with <action>tracker:add-dependency</action>. Post <fact>tracker.markers:failed-check</fact> with the line `cause outside the PR: #<issue>`. Keep the stage. Release the claim with the reason `blocked`, and take other work.
- Do not post a ready marker while a required check is red.
- When the newest failed-check marker already names the issue of a cause outside the PR, and that issue is still open: release the claim with the reason `blocked`. Post nothing new.
- When the newest failed-check marker names the check but has no `cause outside the PR` line, and you found the open issue: add the dependency, and post <fact>tracker.markers:failed-check</fact> again with that line. The next run then needs no search (#839, 13 Dec).

<setup>

- `ai-sdlc/setup/tracker.md`

</setup>
