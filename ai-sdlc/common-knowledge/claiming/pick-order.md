# Pick order

This is the one order of the pick list. Every other file that sorts candidates links here.

## Effective priority

- The effective priority of an issue is its priority label: <fact>tracker.labels:priority-hotfix</fact> → <fact>tracker.labels:priority-p0</fact> → <fact>tracker.labels:priority-p1</fact> → <fact>tracker.labels:priority-p2</fact> → <fact>tracker.labels:priority-p3</fact>. An issue with no priority label counts as P2. The meaning of each label: `ai-sdlc/common-knowledge/states/priority.md`.
- Before sorting, leave a P3 issue parked unless another open issue depends on it. Confirm the dependency again before the claim. A stale count, an open PR or a place on the list of first items cannot lift the park.
- A PR has the effective priority of the issue that it closes.
- Nothing else changes the effective priority. Time does not raise it. A skip does not raise it. The priority of an issue that it blocks does not raise it: a P2 blocker of a P0 issue sorts as P2. To move it up, raise its label. During a stall the runner moves the line of a root blocker up, and its priority stays the same.

## Finish work on open PRs

- Continue the slot’s existing claim before taking new work.
- Among new claims, first take a non-draft PR with failed CI on its current head and an approval for that head or a merge-stage issue. Then take a non-draft PR with failed CI in code review. The review verdict itself does not count as a CI failure. Earlier stages and drafts receive no boost for failing checks.
- Within each of those groups and within the remaining work, a non-draft PR that conflicts with the main branch comes first. The keys below settle ties.
- The same eligibility checks still apply. In particular a code review or merge waits for running checks to finish. Use the issue’s current stage to route the work.

## The keys

Compare the other lines key by key, in this order. The first key in which they differ decides. The later keys do not count. This is the order of the pick list.

1. Open PR: a line whose issue has an open PR comes before a line without one.
2. Effective priority: the higher priority comes first.
3. Stage: the stage closest to done comes first. The order is decide, merge, code review, green, red review, red, plan review, plan.
4. Blocking: the issue that blocks more issues in the tracker comes first.
5. Age: the issue with the earlier creation time comes first.

No count of the work in progress holds a line: `ai-sdlc/common-knowledge/claiming/wip-limits.md`.

## The runner finishes open work first

- The runner sorts the lines that have an open PR by stage alone: the stage closest to done comes first, at any priority. At the same stage, the keys above decide.
- The lines with no open PR come after them. Started work comes before new work there: the next section holds the order.
- A stall is a time in which almost no slot holds a run while PRs are open. The runner then finds the root blockers. A root blocker is the last open issue in a chain of blockers that starts at an issue with an open PR.
- During a stall, the line of a root blocker comes before every other line, also before a line with an open PR and at any priority. The root that holds back the most issues comes first.
- The claim of the slot itself, and the lines that a person puts first at the start of the runner, stay before these lines.
- The keys `flow.latestFirst`, `stall.rootsFirst` and `flow.startedFirst` of `ze-factory/config/ze-factory.json` turn the rules of this section and the next one on. While a key is false, its rule does not hold. While all are false, the five keys above decide alone. The pick tool uses the five keys only.

## The runner finishes started work before new work

- An item is returned when it is in plan, red or green and already handed off that stage once. The marker of the hand-off is <fact>tracker.markers:plan-ready</fact>, <fact>tracker.markers:tests-ready</fact> or <fact>tracker.markers:implementation-ready</fact>. For example, a review asked for changes.
- An item is started when it has an open PR, when it is in a stage after plan, or when it is in plan and has a claim or released marker.
- Every other item in plan is fresh. Nobody has touched it.
- Among the lines with an open PR, a returned item comes first.
- Among the lines with no open PR, a hotfix or a P0 comes first, also when it is fresh. A returned item is next, then a started item, then a fresh item. This order holds at any lower priority.
- Two returned items, or two started items, go by the stage closest to done. At the same stage, the keys above decide. Fresh items go by the keys above.
- A slot that can take no returned item and no started item takes a fresh one. The rule holds no line back, and no slot waits because of it.

## What follows from the keys

- An open PR comes before an issue without one, at any priority. An open PR of a P2 issue comes before a new P0 issue.
- Among the issues without an open PR, the higher effective priority comes first. In the runner, this holds among fresh items only, and for a hotfix and a P0.
- At equal effective priority, a review comes before a new plan, and a code review or a GREEN comes before a new RED.
- Work that is skipped again and again keeps its place. The order has no aging. A person raises its label when it must move.
- An emergency never stops a step in progress. It is the first line among the issues with no open PR at the next pick of a slot that holds no claim.

## Ties

- Each issue has one stage label, so it has one line in the list.
- Two lines that are equal in all five keys keep the order in which the tool read them. Such a tie is rare: it needs the same creation time to the second.
- The filters of one agent remove lines: its states, its vendor, its claims. They do not change the order of the lines that stay.

## Explain an order

- To explain why one line comes before another, name the first key in which they differ, with the value of each line. Example: `#<a> before #<b>: open PR before no open PR`. Do not name a later key.
