# Derived views

- A derived view is a copy of a fact: the stage label, the stage label of a PR, the assignee, the tests-frozen line of the PR body, the verdict status, a "Depends on" line. `ai-sdlc/common-knowledge/tracker/authorities.md` names the authority of each.
- Rebuild a derived view only from its authority. Never rebuild it from another copy.
- The stage label of a PR is the one view that you rebuild from another copy. Its authority is the stage label of its issue.
- The PR of an issue is an open PR of this repository whose body starts with the line `Closes #<n>`, and whose head branch is `issue-<n>` or whose author is trusted (`ai-sdlc/common-knowledge/tracker/markers.md`). When two PRs match, the PR of the branch `issue-<n>` wins, then the lowest number.
- The runner rebuilds the stage label of open PRs. It does this in a claim pass that reads the board.
- The rebuild repairs at most 5 PRs in one pass.
- The rebuild runs only in a pass that has a free slot, no hold and no new claim.
- The rebuild covers the PRs whose issue is open and on the board page.
- A PR that is the PR of its issue by that rule gets the label, and it loses its stage labels when the issue has none.
- The rebuild stops at its first failed write and after 30 seconds. A failed PR waits until it changes.
- A route never reads the stage label of a PR. It reads the issue.
- A rebuild has three steps:
  1. Read the authority, and compute the value that the view must hold.
  2. Compare that value with the view as it is now.
  3. The difference is the repair: add what is missing, and remove what the authority does not give.
- A rebuild touches only the views of the list. It never adds, removes or changes a label of another kind, such as a priority, `kind:` or `scope:` label, or a label that the list does not name.
- A rebuild is idempotent. A second rebuild after the repair finds no difference, and it changes nothing.
- When the authority gives no value, the rebuild proposes no repair for that view. Precedence rule 4 of `ai-sdlc/common-knowledge/tracker/precedence-on-conflict.md` holds.
- The stage label of a PR is the exception. When its issue holds no stage label, the rebuild removes each stage label from the PR and adds none. When its issue holds two stage labels, the rebuild changes nothing.

Sample:

- The newest stage marker of an issue is a test verdict that approves the commit of the newest <fact>tracker.markers:tests-ready</fact> marker. So the stage is green. Someone removes the green label and adds an unrelated label. The rebuild computes the stage labels `stage:green`, finds none on the issue, and proposes one repair: add `stage:green`. It does not remove the unrelated label. After the repair, a second rebuild finds no difference.
- Issue 42 holds `stage:green`. Its PR holds `stage:red` and `scope:tools`. The rebuild adds `stage:green` to the PR and removes `stage:red`. It keeps `scope:tools`. When issue 42 holds no stage label, the rebuild removes `stage:red` from the PR and keeps `scope:tools`.
