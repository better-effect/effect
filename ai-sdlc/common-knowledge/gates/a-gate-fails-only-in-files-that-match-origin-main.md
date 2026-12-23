# A gate fails only in files that match origin/main

When a gate fails only in files that match `origin/main`, do these steps before "ask a question":

1. Merge main: <action>vcs:fetch</action> and <action>vcs:merge-main</action>. Never rebase.
2. Commit the merge and add the effect `push` again. The runner runs the full preflight again.
3. If the failure is gone, continue. Ask no question.
4. If the failure stays, find the open <fact>tracker.labels:priority-hotfix</fact> issue for it. If there is none, add the effect `file-issue` for the failure with the label `priority:P1`. The runner refuses the hotfix label on a new issue: a person or the intake gives that priority. Say in the body that the failure is on `origin/main`. Add the effect `add-dependency` with that issue as the blocker (the number, or the `id` of the `file-issue` effect). Add no effect `push`. Commit the merge in the worktree. The outcome is `blocked` with the release reason `blocked`.

A `QUESTION` about a gate failure carries the line `merged origin/main <sha>, failure persists` (`ai-sdlc/common-knowledge/questions/`).

<setup>

- `ai-sdlc/setup/tracker.md`
- `ai-sdlc/setup/vcs.md`

</setup>
