# Pick order

This is the one order of the pick list. Every other file that sorts candidates links here.

## Effective priority

- The effective priority of an issue is its priority label: <fact>tracker.labels:priority-hotfix</fact> → <fact>tracker.labels:priority-p0</fact> → <fact>tracker.labels:priority-p1</fact> → <fact>tracker.labels:priority-p2</fact> → <fact>tracker.labels:priority-p3</fact>. An issue with no priority label counts as P2. The meaning of each label: `ai-sdlc/common-knowledge/states/priority.md`.
- A PR has the effective priority of the issue that it closes.
- Nothing else changes the effective priority. Time does not raise it. A skip does not raise it. The priority of an issue that it blocks does not raise it: a P2 blocker of a P0 issue sorts as P2. To move it up, raise its label.

## Finish work on open PRs

- Continue the slot’s existing claim before taking new work.
- Among new claims, first take a non-draft PR with failed CI on its current head and an approval for that head or a merge-stage issue. Then take a non-draft PR with failed CI in code review. The review verdict itself does not count as a CI failure. Earlier stages and drafts receive no boost for failing checks.
- Within each of those groups and within the remaining work, a non-draft PR that conflicts with the main branch comes first. The keys below settle ties.
- The same eligibility checks still apply. In particular a code review or merge waits for running checks to finish. Use the issue’s current stage to route the work.

## The keys

Compare the other lines key by key, in this order. The first key in which they differ decides. The later keys do not count. This is the order of the pick list.

1. Open PR: a line whose issue has an open PR comes before a line without one.
2. Held: a line that is not held comes before a held line. A line is held when it is new work and the stages after it are full. New work is a plan or a RED with no open PR and an effective priority below P0. A new plan is held while plan review holds as many issues as <fact>limits:wip-plan</fact> or more. A new RED is held while the four code stages hold as many issues as <fact>limits:wip-code</fact> or more. The WIP limits file says how to count. A hotfix or a P0 line is never held. A held line is still listed when no other line is free.
3. Effective priority: the higher priority comes first.
4. Stage: the stage closest to done comes first. The order is decide, merge, code review, green, red review, red, plan review, plan.
5. Blocking: the issue that blocks more issues in the tracker comes first.
6. Age: the issue with the earlier creation time comes first.

## At the limit of open PRs

- When the repository holds its limit of open PRs, the runner sorts its lines by stage alone, the latest stage first. The claim of the slot itself stays first.
- The limit and the lines that it stops: `ai-sdlc/common-knowledge/claiming/wip-limits.md`.

## What follows from the keys

- An open PR comes before an issue without one, at any priority. An open PR of a P2 issue comes before a new P0 issue.
- Among the issues without an open PR, the higher effective priority comes first, unless the line is held.
- At equal effective priority, a review comes before a new plan, and a code review or a GREEN comes before a new RED.
- Work that is skipped again and again keeps its place. The order has no aging. A person raises its label when it must move.
- An emergency never stops a step in progress. It is the first line among the issues with no open PR at the next pick of a slot that holds no claim.

## Ties

- Each issue has one stage label, so it has one line in the list.
- Two lines that are equal in all six keys keep the order in which the tool read them. Such a tie is rare: it needs the same creation time to the second.
- The filters of one agent remove lines: its states, its vendor, its claims. They do not change the order of the lines that stay.

## Explain an order

- To explain why one line comes before another, name the first key in which they differ, with the value of each line. Example: `#<a> before #<b>: open PR before no open PR`. Do not name a later key.
