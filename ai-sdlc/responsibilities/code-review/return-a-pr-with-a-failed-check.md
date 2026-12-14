# Return a PR with a failed check

<when>

- A check on the PR failed. The PR has no conflict.

</when>

<do>

- Post the <fact>tracker.markers:failed-check</fact> marker with the name of the check, as <action>tracker:list-pr-checks</action> prints it. Under it, put one line each: the link of the failed run, the head commit of the PR, and the failing file with its test case (for example `TPIN-01`) from <action>tracker:read-failed-log</action>.
- When the failing file is not in the PR, look for an open issue that tracks the failure with <action>tracker:search-open-issues</action>, with the test case or the file name as the words. When one is open, add the line `cause outside the PR: #<issue>`. GREEN then releases with the reason `blocked` and does not search again (`ai-sdlc/common-knowledge/gates/a-check-fails-only-in-ci.md`). Two runs on #833 and #839 had to guess the lines of the marker, and a GREEN run had to find the issue again (13 Dec).
- Move the issue back to green.
- Release the claim with the reason `handoff`: GREEN has the next step (#3120, 13 Dec).

</do>

<then>

- Next state: green.
- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/tracker/markers.md`
- `ai-sdlc/common-knowledge/review/merge-ready.md`
- `ai-sdlc/common-knowledge/tracker/labels.md`

</knowledge>
