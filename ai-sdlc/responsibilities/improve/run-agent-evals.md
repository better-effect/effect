# Run agent evals

<when>

- `AGENTS.md` or a file under `ai-sdlc/` changes.

</when>

<do>

- Run the task suite when a file under `ai-sdlc/` or `AGENTS.md` changes.
- Report the pass rate against the last run.
- Add a task for each incident that reached users.
- Before a change of the text of a rule, add the fixture of each incident that the change cites.
- Replay each fixture on the baseline and on the candidate. Keep only a fixture that fails on the baseline for its recorded reason and passes on the candidate as proof.
- State the success criteria before the first replay. Give the verdict: pass, fail or inconclusive.
- Put the evidence and the rollback result in the PR body.

</do>

<do-not>

- Do not write history into a process file.
- Do not put a workaround for a fault of a tool into a process file outside its adapter.

</do-not>

<then>

- Next state: the same.
- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/healing/rule-changes.md`

</knowledge>
