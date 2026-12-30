# Task: watch the team

<steps>

1. When your prompt names no job order, or the team state file of the order is missing, this pass has no lease: tell the person to start the runner with its flag `--jobs watch`: the runner then runs the watch slot beside its worker slots and gives it a job order. Then stop. A job order proves that the runner holds the lease of this pass. Do not check the lease lines of the team state file: a failed read of the tracker can leave them out.
2. `ai-sdlc/responsibilities/sessions/collect-the-state.md`
3. `ai-sdlc/responsibilities/sessions/check-that-the-sweep-runs.md`
4. `ai-sdlc/responsibilities/sessions/name-a-stuck-run.md`
5. `ai-sdlc/responsibilities/sessions/save-the-work-of-a-stopped-worker.md`
6. `ai-sdlc/responsibilities/sessions/keep-the-flow.md`
7. `ai-sdlc/responsibilities/backlog/give-an-issue-a-priority.md`
8. `ai-sdlc/responsibilities/open-pr/list-a-stale-pr.md`
9. `ai-sdlc/responsibilities/waiting-on-a-person/write-the-morning-report.md`
10. `ai-sdlc/responsibilities/sessions/write-the-watch-note.md`
11. In each file, do the work only when its "When" section is true. Otherwise go to the next file.

</steps>
