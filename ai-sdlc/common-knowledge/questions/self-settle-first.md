# Self-settle first

Before a `QUESTION`, search the process files and the mirror of the decision log (`ai-sdlc/repository/knowledge/sources.md`) for a rule that decides the case. When a rule decides it, do these steps:

1. Add the effect `comment` with the marker <fact>tracker.markers:settled</fact>: `SETTLED by <rule id>: <the step you take>`.
2. Apply the rule. For example, add the effect `swap-state-label`, the effect `add-dependency` or the effect `file-issue` of a hotfix issue.
3. When the issue has <fact>tracker.labels:waiting-on-a-person</fact>, add the effect `remove-label` with that label, after the effect `comment` of step 1. The runner allows it only for that label and only after the settled comment. Add no comment on the question queue: the sweep builds the queue again from the issues.
4. Continue. Do not add <fact>tracker.labels:waiting-on-a-person</fact>.

<setup>

- `ai-sdlc/setup/tracker.md`

</setup>
