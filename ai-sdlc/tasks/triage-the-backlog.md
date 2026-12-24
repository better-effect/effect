# Task: triage the backlog

<steps>

1. When your prompt names no job order, or the team state file of the order is missing, this pass has no lease: tell the person to start the runner with its flag `--jobs triage`: the runner then runs the triage slot beside its worker slots and gives it a job order. Then stop. A job order proves that the runner holds the lease of this pass. Do not check the lease lines of the team state file: a failed read of the tracker can leave them out.
2. `ai-sdlc/responsibilities/backlog/give-an-issue-a-priority.md`
3. `ai-sdlc/responsibilities/backlog/take-an-issue-into-planning.md`
4. In each file, do the work only when its "When" section is true. Otherwise go to the next file.

</steps>
