# Reading the state

- The state of the team is in the tracker. Nothing else holds it.
- Open PRs, with draft, conflict and check state: `tracker.list-open-prs`.
- The merge queue: `tracker.list-merge-queue`.
- The issues of one state: `tracker.list-issues-in-state`. The states are plan, plan-review, red, red-review, green, code-review and merge.
- The issues that wait on a person: `tracker.list-waiting-on-a-person`.
- The claims: `tracker.list-claims`.
- One issue with its markers: `tracker.read-issue`. One PR with its checks: `tracker.read-pr`.
- How far a branch is behind the main branch: `tracker.compare-with-main`.
- Read the state at the start of a pass. Read one item again just before you act on it, because another agent can change it.

<setup>

- `ai-sdlc/setup/tracker.md`

</setup>
