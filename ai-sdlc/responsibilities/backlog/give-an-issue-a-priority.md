# Give an issue a priority

<when>

- A sweep, a triage or the watch runs.
- An open issue has no priority.

</when>

<do>

- When the job order names the intake input (`inputs/intake.json`), work the issues of its `unprioritized` list. Read the labels of each issue again right before the write.
- For a deferred issue marked `classification`, preserve an existing priority. Use P3 for an agreed independent follow-up that fixes no defect. Otherwise use P2 unless the evidence calls for another priority.
- Give it the default priority, unless it fits a higher or a lower one.
- Give the hotfix priority only when a person asks, or when the issue breaks the main branch. Comment why.
- Check that P1 still covers the standing epics (`ai-sdlc/repository/knowledge/sources.md`) and all that they depend on.
- Do not give P0. A person names urgent work, or the issue breaks the main branch or CI.

</do>

<then>

- Next state: backlog.
- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/states/priority.md`
- `ai-sdlc/common-knowledge/tracker/labels.md`
- `ai-sdlc/common-knowledge/tracker/tracking-issues.md`

</knowledge>
