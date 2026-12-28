# Task: heal the process

<steps>

1. When your prompt names no job order, or the team state file of the order is missing, this pass has no lease: tell the person to start the runner with its flag `--jobs heal`: the runner then runs the heal slot beside its worker slots and gives it a job order. Then stop. A job order proves that the runner holds the lease of this pass. Do not check the lease lines of the team state file: a failed read of the tracker can leave them out.
2. `ai-sdlc/responsibilities/heal/detect-a-repeated-pattern.md`
3. `ai-sdlc/responsibilities/heal/detect-a-deadlock.md`
4. `ai-sdlc/responsibilities/heal/detect-an-item-in-an-unknown-state.md`
5. `ai-sdlc/responsibilities/heal/read-the-traces.md`
6. `ai-sdlc/responsibilities/improve/collect-weekly-lessons.md`
7. `ai-sdlc/responsibilities/heal/propose-a-process-change.md`
8. In files 2 to 6, do the work only when its "When" section is true. Otherwise go to the next file.

</steps>
