# Convert on touch

. A PR that edits a file not yet converted converts the whole file in the same PR, so the file passes every rule (Q113, #856: the full rule set on changed files). The changed-files full lint is the gate. The conversion counts toward the PR size (its added lines). If it would take the PR over the size limit, the file's dogfood child issue (epic #855), or else a new conversion issue, is pulled forward and merged first, and the feature issue names it on its `Depends on` line. An open PR that touches an unconverted file its plan does not list converts it too. The planner adds the file without a new plan round ("report a lint plan gap", "add files for a plan gap", ). New files pass every rule from the start and never join `pending`. A spec change is still a RED commit.

To measure the conversion of a file, add an empty line at its end in a scratch worktree and run <action>build:changed-lint</action>. The check reads the uncommitted tree and lists the findings of each changed file. Compare the file count that it prints with your list: "0 files" reads like a pass. Then restore the file.

<setup>

- `ai-sdlc/setup/build.md`

</setup>
