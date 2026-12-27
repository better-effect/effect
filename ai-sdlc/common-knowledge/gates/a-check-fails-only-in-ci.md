# A check fails only in CI

- This file covers a check that fails on the PR in CI while the gates of the runner pass on the same head.
- Read the failed checks in the input files of your work order.
- Rerun the failed jobs once: add the effect `rerun-failed-jobs` with the run. Do not rerun them a second time. When the same failure shows on a clean `origin/main` (ask the director for a run with a `run-tests` request and the `base` `origin/main`, or a `run-target` request, and read the report), skip the rerun: the cause is outside the PR.
- The rerun passes: the failure was a flake. Answer the failed-check marker: add the effect `comment` with no marker, and name the run in it. Continue the hand-off of your state. You need no new commit.
- The rerun fails, and the failing file is in the PR or in its plan: fix it like any other finding.
- The rerun fails, and the failing file is not in the PR (for example a generated file that only a fresh CI checkout lacks): the cause is outside the PR. Find the open issue that tracks it, at any priority, with the request `search` (the outcome `needs-input`): use the failing test case (for example `TPIN-01`) or the failing file name as the words. When there is none, add the effect `file-issue` with an `id`, the title, the body file and the labels: the label `priority:P1`. The runner refuses the hotfix label on a new issue: a person or the intake gives that priority. The issue has no stage label (<fact>tracker.labels:backlog</fact>): the sweep takes it into plan (`ai-sdlc/responsibilities/backlog/take-an-issue-into-planning.md`). Add the effect `add-dependency` with the blocker `id` of the `file-issue` effect, or the number of the open issue. Add the effect `comment` with the marker <fact>tracker.markers:failed-check</fact> and the line `cause outside the PR: #<issue>`. Keep the stage. The outcome is `blocked` with the release reason `blocked`.
- Add no effect with a ready marker while a required check is red. At RED the test checks are red on purpose: a check that fails only with the failing cases of the plan holds back no RED READY.
- When the newest failed-check marker already names the issue of a cause outside the PR, and that issue is still open: the outcome is `blocked` with the release reason `blocked`. Add the effect `add-dependency` with that issue as the blocker: the runner finds a dependency that is there already done, and writes nothing.
- When the newest failed-check marker names the check but has no `cause outside the PR` line, and you found the open issue: add the effect `add-dependency`, and the effect `comment` with the marker <fact>tracker.markers:failed-check</fact> again with that line. The next run then needs no search.

<setup>

- `ai-sdlc/setup/tracker.md`

</setup>
