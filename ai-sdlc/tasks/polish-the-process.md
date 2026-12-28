# Task: polish the process

<steps>

1. When your prompt names no job order, or the team state file of the order is missing, this pass has no lease: tell the person to start the runner with its flag `--jobs polish`: the runner then runs the polish slot beside its worker slots and gives it a job order. Then stop. A job order proves that the runner holds the lease of this pass. Do not check the lease lines of the team state file: a failed read of the tracker can leave them out.
2. `ai-sdlc/responsibilities/polish/fix-what-the-traces-show.md`

</steps>
