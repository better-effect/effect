# Self-settle first

Before a `QUESTION`, search the process files and the mirror of the decision log (`ai-sdlc/repository/knowledge/sources.md`) for a rule that decides the case. When a rule decides it, do these steps:

1. Post `SETTLED by <rule id>: <the step you take>` on the issue.
2. Apply the rule. For example, move the stage, add a dependency or file a hotfix issue.
3. Continue. Do not add <fact>tracker.labels:waiting-on-a-person</fact>.
