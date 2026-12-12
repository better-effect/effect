# Choose the findings to fix

<when>

- You collected the new places.

</when>

<do>

- Group the places by the file that they name and by what was missing. One group is one finding.
- Open the named file on the main branch. Mark a finding "dropped" when the main branch already fixed it.
- Mark a finding "fix" when it qualifies. Mark it "watch" when it does not qualify yet.
- Mark a finding "not process" when the cause is in the code or the tools. File an issue for it, when no open issue covers it.

</do>

<do-not>

- Do not fix a finding that is on the list of what models never decide. Mark it "ask" and file a question for a person.
- Do not mark a finding "fix" only because one agent was slow.

</do-not>

<then>

- No finding is marked "fix": `ai-sdlc/responsibilities/polish/record-the-polish-pass.md`.
- Otherwise: go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/tracing/polish.md`
- `ai-sdlc/common-knowledge/decisions/what-models-never-decide.md`
- `ai-sdlc/common-knowledge/questions/follow-up-work.md`

</knowledge>
