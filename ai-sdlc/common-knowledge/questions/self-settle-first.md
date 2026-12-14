# Self-settle first

. Before a `QUESTION`, search `AGENTS.md`, this document, your runbook and the D1 mirror in `docs/architecture/` for a rule that decides the case. When a rule decides it, do these steps:

1. Post `SETTLED by <rule id>: <the step you take>` on the issue.
2. Apply the rule. For example, move the stage, add a dependency or file a hotfix issue.
3. When the issue has <fact>tracker.labels:waiting-on-a-person</fact>, remove it with <action>tracker:remove-label</action>, and read the labels back with <action>tracker:read-issue</action>. Post nothing on the question queue: the sweep builds the queue again from the issues (#2235).
4. Continue. Do not add <fact>tracker.labels:waiting-on-a-person</fact>.

<setup>

- `ai-sdlc/setup/tracker.md`

</setup>
