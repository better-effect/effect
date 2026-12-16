# Self-settle first

Before a `QUESTION`, search the process files and the mirror of the decision log (`ai-sdlc/repository/knowledge/sources.md`) for a rule that decides the case. When a rule decides it, do these steps:

1. Post `SETTLED by <rule id>: <the step you take>` on the issue.
2. Apply the rule. For example, move the stage, add a dependency or file a hotfix issue.
3. When the issue has <fact>tracker.labels:waiting-on-a-person</fact>, remove it with <action>tracker:remove-label</action>, and read the labels back with <action>tracker:read-issue</action>. Post nothing on the question queue: the sweep builds the queue again from the issues.
4. Continue. Do not add <fact>tracker.labels:waiting-on-a-person</fact>.

<setup>

- `ai-sdlc/setup/tracker.md`

</setup>
