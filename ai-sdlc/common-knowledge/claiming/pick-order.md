# Pick order

This is the one order of the pick list. Every other file that sorts candidates links here.

## Effective priority

- The effective priority of an issue is its priority label: <fact>tracker.labels:priority-hotfix</fact> → <fact>tracker.labels:priority-p0</fact> → <fact>tracker.labels:priority-p1</fact> → <fact>tracker.labels:priority-p2</fact> → <fact>tracker.labels:priority-p3</fact>. An issue with no priority label counts as P2. The meaning of each label: `ai-sdlc/common-knowledge/states/priority.md`.
- A PR has the effective priority of the issue that it closes.
- Nothing else changes the effective priority. Time does not raise it. A skip does not raise it. The priority of an issue that it blocks does not raise it: a P2 blocker of a P0 issue sorts as P2. To move it up, raise its label.

## A conflict first

- A ready PR (not a draft) that conflicts with the main branch comes before every other line. It blocks its own merge and often the merges after it. Among such lines, the keys below decide. A line of a claim of your own slot still comes first ("Use the list").

## The keys

Compare the other lines key by key, in this order. The first key in which they differ decides. The later keys do not count. This is the order of <action>pick:next</action>.

1. Open PR: a line whose issue has an open PR comes before a line without one.
2. Held: a line that is not held comes before a held line. A line is held when it is new work and the stages after it are full. New work is a plan or a RED with no open PR and an effective priority below P0. A new plan is held while plan review holds as many issues as <fact>limits:wip-plan</fact> or more. A new RED is held while the four code stages hold as many issues as <fact>limits:wip-code</fact> or more. The WIP limits file says how to count. A hotfix or a P0 line is never held. A held line is still listed when no other line is free.
3. Effective priority: the higher priority comes first.
4. Stage: the stage closest to done comes first. The order is decide, merge, code review, green, red review, red, plan review, plan.
5. Blocking: the issue that blocks more issues in the tracker comes first.
6. Age: the issue with the earlier creation time comes first.

## What follows from the keys

- An open PR comes before an issue without one, at any priority. An open PR of a P2 issue comes before a new P0 issue. Finish before start: `ai-sdlc/common-knowledge/claiming/finish-before-start.md`.
- Among the issues without an open PR, the higher effective priority comes first, unless the line is held.
- At equal effective priority, a review comes before a new plan, and a code review or a GREEN comes before a new RED.
- Work that is skipped again and again keeps its place. The order has no aging. A person raises its label when it must move.
- An emergency waits for the step in progress: `ai-sdlc/common-knowledge/claiming/hotfix-preemption.md`.

## Ties

- Each issue has one stage label, so it has one line in the list.
- Two lines that are equal in all six keys keep the order in which the tool read them. Such a tie is rare: it needs the same creation time to the second.
- The filters of one agent remove lines: its states, its vendor, its claims. They do not change the order of the lines that stay.

## Explain an order

- To explain why one line comes before another, name the first key in which they differ, with the value of each line. Example: `#<a> before #<b>: open PR before no open PR`. Do not name a later key.

## Use the list

- A line of a claim of your own slot is not ranked: your slot continues it first.
- Take the lines in the order that <action>pick:next</action> prints them. Do not sort them again by hand.

<setup>

- `ai-sdlc/repository/setup/pick.md`

</setup>
