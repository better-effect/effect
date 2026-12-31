# Reading the state

- The state of the team is in the tracker. Nothing else holds it.
- Open PRs, with draft, conflict and check state: <action>tracker:list-open-prs</action>.
- The merge queue: <action>tracker:list-merge-queue</action>.
- The issues of one state: <action>tracker:list-issues-in-state</action>. The states are plan, plan-review, red, red-review, green, code-review and merge.
- The issues that wait on a person: <action>tracker:list-waiting-on-a-person</action>.
- The claims: <action>tracker:list-claims</action>.
- One issue with its markers: <action>tracker:read-issue</action>. One PR with its checks: <action>tracker:read-pr</action>.
- How far a branch is behind the main branch: <action>tracker:compare-with-main</action>.
- Write each list into its own file in a scratch folder outside the repository. Do not print a whole list. A long output is cut, and a cut list is not the state.
- Print only counts, and the items that the current step acts on. Filter the files with <action>tracker:filter-file</action>.
- When an output is cut anyway, read the same file again in smaller parts. Do not stop the pass for it.
- Read the state at the start of a pass. Read one item again just before you act on it, because another agent can change it.

<setup>

- `ai-sdlc/setup/tracker.md`

</setup>
