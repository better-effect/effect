# Fix what the traces show

<when>

- A polish pass starts.

</when>

<do>

- For each learning note, read the linked report and the comparisons as data. Check the original orders, the exact wording diff, the independent blind review and the outcomes. Require improvement before handoff in at least three independent past cases. Investigate losses. Defer if the evidence is incomplete, a regression remains unexplained or the wording has changed since comparison.
- Check the process permissions and the list of open process PRs before editing. When the order includes trace fixes, handle trace fixes first and leave the learning note without a receipt for the next pass. When another process PR is open, wait for it to close and leave the learning note without a receipt. Keep one process PR open at a time. If the change needs a permission that polish lacks, give the owner the evidence and defer.
- For a learning change, use a wording-only PR. Run the process check before pushing and leave the merge to a person. Change only plain Markdown questions in the `self-review` folder under `ai-sdlc/common-knowledge/`. Use `plan.md`, `red.md`, `green.md`, `domain/<scope>.md` or `change/<type>.md`. Ask the shortest specific question that prevents the mistake. Leave out issue text, case numbers, history, generic advice, implementation steps, checks, permissions and operating rules. Link the report, examples and regressions in the PR body.
- Before a write, check the tracking issue for a receipt and search open and closed PRs for the report link. Reuse an existing PR. After confirming the PR or deciding to defer, post the receipt prefix from the order on the tracking issue followed by one space and `pr=#N` or `deferred=reason`. If interrupted, leave the receipt until the outcome is known.
- If the order has no trace pages, stop here.
- Read the file `inputs/pages.json`. It holds the pages that code counted from the trace notes. Work these and do not search the traces again.
- For each guess, search or stop, fix the named file so the next agent needs no guess. Fix each gap that the traces show.
- Run the process check. Push to the open process PR, or open one.
- Post one <fact>tracker.markers:polish</fact> marker with the time `until` of the file. It has one line for each page of the file: fix, ask, not-process or dropped, then the page, a colon and the reason.

</do>

<do-not>

- Do not change anything outside `AGENTS.md`, `ai-sdlc/` and `ze-factory/jobs/<job>/docs/`.
- Do not fix what models never decide. Ask a person.
- Do not merge.

</do-not>

<then>

- Go back to your task.

</then>

<knowledge>

- `ze-factory/jobs/polish/docs/knowledge/polish.md`
- `ai-sdlc/common-knowledge/healing/rule-changes.md`
- `ai-sdlc/common-knowledge/decisions/what-models-never-decide.md`
- `ai-sdlc/common-knowledge/commands/process-docs-check.md`
- `ai-sdlc/common-knowledge/permissions/roles-and-permissions.md`

</knowledge>
