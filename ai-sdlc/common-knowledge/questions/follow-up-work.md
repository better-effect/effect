# Follow-up work

Record review findings in the verdict. Apply the rules for critical and non-critical findings before filing. A finding or a suggestion alone creates no commitment. File only distinct independent review work agreed by author and reviewer. Keep explicit promises in an `ANSWER`, approved plan or PR traceable to an issue. Link existing coverage before creating a new issue.

- Write the new issue from `.github/ISSUE_TEMPLATE/1-issue.md`, with the scope label of its source issue, as a sub-issue of its source issue, and with a link back to its source.
- Fill each section of the template. Delete a surface section that the work does not change, as the comment at the top of the template says. Name the source issue and the marker that promised the work in `🧠 Why`. Write the body to a file of the run folder, then add the effect `file-issue` with an `id`, the title, the body file and the labels, and the `parent` for a sub-issue.
- Make the new issue a sub-issue of its source issue: the `parent` of a `file-issue` effect is the issue of the run, and the result accepts no other parent. When the source issue has an epic, name the epic in the body, so the sweep can move the new issue under it.
- Use <fact>tracker.labels:priority-p3</fact> for an agreed independent non-defect from review. Otherwise give it the <fact>tracker.labels:priority-p2</fact> label. Give either no stage label (<fact>tracker.labels:backlog</fact>). The sweep takes it in.
- When the new issue cannot start before another open issue closes: write the line `Depends on #<n>` in its body file. The runner reads that line before it claims the issue. The effect `add-dependency` adds a blocker to the issue of the run only: use it when the issue of the run waits for the new one. Add no dependency on a closed issue.
- Add the effect `comment` on the source issue after the effect `file-issue`. Its body file holds `Follow-up filed: {{issue:<id>}}`, with the `id` of that effect: the runner writes the number. To link a comment of the same result, write `{{url:<place>}}`: the place of its `comment` effect in the list, where the first effect has the place 0.
- Moving work into such an issue is never a decision of a person.

<setup>

- `ai-sdlc/setup/tracker.md`

</setup>
