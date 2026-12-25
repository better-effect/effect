# No limit on the work in progress

## The rule

- No count holds back work that can run. No stage has a limit. The repository has no limit of open PRs.
- The order of the pick list does what the limits did. It finishes the open PRs first.
- The limits of code quality stay, for example <fact>limits:pr-size</fact>. The times stay too. They are in the limits file.
- Only a person adds a limit, with a change to the limits file.

## Intake

- The sweep and the triage take issues into plan. No limit holds back an issue that is ready.
- Each holds its own lease, so one sweep and one triage run at a time.

## A loop ends when nothing changes

- No number ends a loop. A loop ends when two of its rounds are the same.
- A run ends as `failed` in each of these cases:
  - The same refusal of a gate or of the runner comes back, and the files of the worktree did not change.
  - Two rounds in a row ask only for inputs that the run has, and the inputs did not change.
  - A pause changed nothing since an earlier pause of the run.
- An item goes to a person when a run of it fails in one stage with the cause of an earlier failed run in that stage. A run that ended well between the two is progress, and the older causes no longer count.
- A slot rests when a cause of its failed runs comes back with no good run between. A job slot rests in the same way. The runner tries it again after a time.
- The runner of a machine holds its claims when one cause of the environment ends the runs of two items with no good run between.
- A cause of the runner, of its machine or of an outage never counts against an item.

## The limits of the runner

- The key `flow` of `ze-factory/config/ze-factory.json` can hold limits of the runner. Each is 0, and 0 is off. Only a person changes a value.

## A limit that a person adds again

- The runner still reads the lines `wip-plan` and `wip-code` of the limits file when a person adds them. The value is a whole number, 0 or more.
- A line with another value is invalid. Do not use it, and do not fall back on an older value. Treat each line that it guards as held. The runner names the line in the trace note of each run that meets it.

## Samples

- The repository has 72 open PRs, and 30 new plans are ready. A free slot takes the line with an open PR that is closest to done. A slot that may not take any of these lines takes a new plan. No slot waits.
- A gate fails with the same finding in two rounds of a run, and the second round changed no file. The run ends as `failed`. The next run of the item fails with the same cause. The item then goes to a person.
