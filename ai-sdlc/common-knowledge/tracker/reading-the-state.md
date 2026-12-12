# Reading the state

- The state of the team is in the tracker. Nothing else holds it.
- Open PRs, with draft, conflict and check state: `tracker.list-open-prs`.
- The merge queue: `tracker.list-merge-queue`.
- The issues of one state: `tracker.list-issues-in-state`. The states are plan, plan-review, red, red-review, green, code-review and merge.
- The issues that wait on a person: `tracker.list-waiting-on-a-person`.
- The claims: `tracker.list-claims`.
- One issue with its markers: `tracker.read-issue`. One PR with its checks: `tracker.read-pr`.
- How far a branch is behind the main branch: `tracker.compare-with-main`.
- Write each list into its own file in a scratch folder outside the repository. Do not print a whole list. A long output is cut, and a cut list is not the state.
- Print only counts, and the items that the current step acts on. Filter the files with `tracker.filter-file`.
- When an output is cut anyway, read the same file again in smaller parts. Do not stop the pass for it.
- Read the state at the start of a pass. Read one item again just before you act on it, because another agent can change it.

<setup>

- `ai-sdlc/setup/tracker.md`

</setup>
