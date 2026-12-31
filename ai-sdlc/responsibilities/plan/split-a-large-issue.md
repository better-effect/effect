# Split a large issue

<when>

- The estimate is over <fact>limits:pr-size</fact>.
- Or the issue has more than one concern.

</when>

<do>

- Keep the first slice in this issue.
- File the rest as backlog issues with <action>tracker:file-issue</action>. Give each one the `scope:` labels of this issue and <fact>tracker.labels:priority-p2</fact>. Give it no stage label.
- Make each new issue depend on this issue with <action>tracker:add-dependency</action>.
- When this issue is a sub-issue of an epic, add each new issue to that epic with <action>tracker:add-sub-issue</action>. When the epic is full, add it as a sub-issue of this issue.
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
