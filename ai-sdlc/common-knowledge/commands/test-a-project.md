# Test a project

- <action>build:test-project</action>.
- To run only the changed spec files, for a RED proof or a red review: <action>build:test-one-file</action>, or <action>build:test-files-with-node</action> for a fast rerun.
- The other targets: `typecheck`, `lint`, `format-check`.
- Commands go through the build tool: <action>build:run-target</action>. Never `npx`.
- The branch holds GREEN commits of an earlier round: no stub throws at its head, so a run there proves no failure. The earlier RED READY is the newest <fact>tracker.markers:tests-ready</fact> marker posted before the first <fact>tracker.markers:implementation-ready</fact> marker of the item: its sha holds no GREEN commit. A newer RED READY round sits on top of GREEN commits and does not count. Make a detached scratch worktree on the tests commit of the earlier RED READY (<action>vcs:add-worktree-at-commit</action>). Copy the spec files of the branch head into it (<action>vcs:take-files-from</action>). Run the changed specs there: each new or changed case must fail because of a stub. Do not push from the scratch worktree; remove it after the run. Do not check out the tests commit in your own worktree and reset it back after the run: the reset is a forbidden action (`ai-sdlc/common-knowledge/commands/forbidden-vcs-actions.md`). The install of the scratch worktree is the cost of the proof.

<setup>

- `ai-sdlc/setup/build.md`
- `ai-sdlc/setup/vcs.md`

</setup>
