# Self-settle first

. Before a `QUESTION`, search `AGENTS.md`, this document, your runbook and the D1 mirror in `docs/architecture/` for a rule that decides the case. When a rule decides it, do these steps:

1. Post `SETTLED by <rule id>: <the step you take>` on the issue.
2. Apply the rule. For example, move the stage, add `Depends on` or file a hotfix issue.
3. Continue. Do not add `wait:owner` (<fact>tracker.labels:waiting-on-a-person</fact>).
