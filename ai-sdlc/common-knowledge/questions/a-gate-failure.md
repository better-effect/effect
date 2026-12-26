# A gate failure

A question to a person or to the models has options that change the product or the process. These cases have none, so start no `QUESTION` for them. Take the step of the line:

- A conflict with main: clear it as `inputs/main-conflicts.md` says. The runner merges main.
- A conflict with main in a frozen test, in green: `ai-sdlc/responsibilities/green/dispute-a-frozen-test.md`.
- A gate or a finding that needs a file that the plan does not list: `ai-sdlc/responsibilities/any-stage/report-a-plan-gap.md`.
- A spec that timed out: ask for that spec alone with a `run-tests` request.
- A failed read of the tracker, a rate limit or a refused write: the recovery line of its class in `ai-sdlc/common-knowledge/failures/failure-classes.md`. Only a line there that names an owner question leads to one.
- A tool that cannot start, or a package that cannot be installed on this machine: the machine is the cause. End as your work order says for a `cause` that starts with `environment:`.

A gate failure in files that match `origin/main` first gets the merge steps of `ai-sdlc/common-knowledge/gates/gates.md`. Only a failure that stays after them can lead to a `QUESTION`.
