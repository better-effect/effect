# Split a large issue

<when>

- The estimate is over <fact>limits:pr-size</fact>.
- Or the issue has more than one concern.

</when>

<do>

- Keep the first slice in this issue.
- File the rest as backlog issues: add one effect `file-issue` for each, with an `id`, the title, the body file and the labels. Give each one the `scope:` labels of this issue and <fact>tracker.labels:priority-p2</fact>. Give it no stage label.
- Make each new issue depend on this issue: write the line `Depends on #<this issue>` in the body file of its `file-issue` effect. An effect `add-dependency` adds a blocker to the item of your order only.
- Give the `file-issue` effect of each new issue this issue as the `parent`. The result accepts no other parent. Name the epic of this issue in the body file, so the sweep can move the new issue under it.
- Name the new issues in the plan, one link per line.
- Plan this issue again.

</do>

<then>

- Next state: plan.
- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/limits.md`
- `ai-sdlc/common-knowledge/tracker/labels.md`

</knowledge>
