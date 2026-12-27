# Check every responsibility

<when>

- You validate the process documents.

</when>

<do>

- Open each file in `ai-sdlc/responsibilities/`, apart from `README.md`.
- Check that it has the tag pairs "when", "do" and "then".
- Check that the tag pairs are in this order: when, contract, do, do-not, then, knowledge.
- Check each contract field against the schema: its name, the kinds of its items, and a retry field in a file with a change.
- Check that each file finds each of its inputs in an output of an earlier file on the flow of the item, as the schema says for a complete path. The event of a row of the transition table counts as an output.
- Check that each step that writes (a merge, a push, a post, a swap or an edit) has a matching kind in `changes`. Skip a file with no contract section.
- For each observer task (sweep, triage, watch, heal, naming pass, question desk), follow each step and each nested task. Report each responsibility whose steps name a launch action of `ai-sdlc/common-knowledge/staffing/observer-reports.md`, with its path.
- Check that it has no Markdown heading below the title.
- Check that "Do" has at least one step.

</do>

<do-not>

- Do not fix a file. Only report.

</do-not>

<then>

- Write each failure as one line: the file, then the rule that it breaks.
- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/schemas/responsibility.md`

</knowledge>
