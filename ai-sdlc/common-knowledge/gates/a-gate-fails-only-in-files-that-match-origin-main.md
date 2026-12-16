# A gate fails only in files that match origin/main

When a gate fails only in files that match `origin/main`, do these steps before "ask a question":

1. Run <action>vcs:fetch</action> and <action>vcs:merge-main</action>. Never rebase.
2. Run the full local preflight again.
3. If the failure is gone, continue. Ask no question.
4. If the failure stays, find the open <fact>tracker.labels:priority-hotfix</fact> issue for it. If there is none, file one. Add the hotfix issue as a dependency of your issue with <action>tracker:add-dependency</action>. Release the claim and take other work.

A `QUESTION` about a gate failure carries the line `merged origin/main <sha>, failure persists` (`ai-sdlc/common-knowledge/questions/`).

<setup>

- `ai-sdlc/setup/tracker.md`
- `ai-sdlc/setup/vcs.md`

</setup>
