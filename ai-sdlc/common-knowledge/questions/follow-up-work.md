# Follow-up work

Every deferred, follow-up or tech-debt piece of work is filed as its own issue. That includes work promised in an `ANSWER`, a plan, a review or a PR. A note in a comment is not enough.

- Write the new issue from `.github/ISSUE_TEMPLATE/1-issue.md`, with a scope label, as a sub-issue of its epic, and with a link back to its source.
- Fill each section of the template. Delete a surface section that the work does not change, as the comment at the top of the template says. Name the source issue and the marker that promised the work in `🧠 Why`. Write the body to a file, then file it with <action>tracker:file-issue</action>. Link it with <action>tracker:add-sub-issue</action>, then with <action>tracker:add-dependency</action> when it waits on an open issue. Add no dependency on a closed issue. A run on #300 had to guess these steps (15 Dec).
- An epic takes at most 100 sub-issues. When the epic is full, make the new issue a sub-issue of its source issue, and name the epic in its body.
- When the source issue has no epic, make the new issue a sub-issue of its source issue.
- Give it the <fact>tracker.labels:priority-p2</fact> label and no stage label (<fact>tracker.labels:backlog</fact>). The sweep takes it in.
- When it cannot start before another issue merges, link it with <action>tracker:add-dependency</action>. The pick tool reads that link.
- Comment `Follow-up filed: #<n>` on the source issue.
- Moving work into such an issue is never an person decision.

<setup>

- `ai-sdlc/setup/tracker.md`

</setup>
