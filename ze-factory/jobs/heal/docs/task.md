# Task: heal the process

<steps>

1. When your prompt names no job order, or the team state file of the order is missing, this pass has no lease: tell the person to start the runner with its flag `--jobs heal`: the runner then runs the heal slot beside its worker slots and gives it a job order. Then stop. A job order proves that the runner holds the lease of this pass. Do not check the lease lines of the team state file: a failed read of the tracker can leave them out.
2. `ze-factory/jobs/heal/docs/detect-a-repeated-pattern.md`
3. `ze-factory/jobs/heal/docs/detect-a-deadlock.md`
4. `ze-factory/jobs/heal/docs/detect-an-item-in-an-unknown-state.md`
5. `ze-factory/jobs/heal/docs/collect-weekly-lessons.md`
6. `ze-factory/jobs/heal/docs/propose-a-process-change.md`
7. In files 2 to 5, do the work only when its "When" section is true. Otherwise go to the next file. The input file `inputs/hits.json` holds the signs that code found. Work these and do not search again.

</steps>
