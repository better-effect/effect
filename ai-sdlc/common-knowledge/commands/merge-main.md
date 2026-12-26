# Merge main into your branch

- A red or green worker may not merge or commit. When its branch conflicts with main, its work order names the files, and `inputs/main-conflicts.md` says how it clears the conflict with file tools. The runner then makes the merge. The rules below say which text each file gets.
- <action>vcs:merge-main</action>.
- Never rebase. Never force push.
- Finish a merge with conflicts by <action>vcs:commit-merge</action> after you add the resolved files.
- "Take the side of main" means <action>vcs:take-main-side</action> with the conflicted paths. In a merge of main into your branch, the side of main is "theirs", not "ours".
- The baseline of the changed-lint check, which `ai-sdlc/repository/knowledge/checks.md` names, holds one line for each rule. Keep the changed lines of both sides, ask for its spec, and copy the lines that it prints.
- A conflict in a fixture of counts or digests, in RED, or in a fixture that is not frozen: take the side of main, finish the merge, then ask the director to run the spec that reads the fixture (a `run-tests` request). Each failing case prints the received value in its diff in the report, the first difference of the case only. Put the received value of each failing case in the fixture, ask for the run again, and repeat until it passes. Then commit. When the spec passes at once with the side of main, the side of main is right: commit it with no change. Do not compute a digest by hand. Only RED changes a frozen fixture. In GREEN, a conflict in a frozen fixture is no merge to finish: abort the merge and dispute it (`ai-sdlc/responsibilities/green/dispute-a-frozen-test.md`). The two steps do not conflict: the first is for RED, the second for GREEN.
- A conflict in a generated file (a path with `linguist-generated=true` in `.gitattributes`, for example a doc page, an API report or a preset JSON): take the side of main, finish the merge, then ask the director to run the generator that its `generator=` attribute names (a `run-target` request). Do not edit the output by hand. In RED, the runner runs the red scope check at the push. When its follow-up lists a generated file, keep that file at the side of main: GREEN generates it again. A snapshot (`__snapshots__`) is a frozen path: the fixture rule above holds for it.
- A conflict in a list file that is not generated, for example a data list in JSON, where each side added or removed entries: start from the side of main. Then make again each change of the branch that main does not already hold: add each entry that the branch added, and remove each entry that the branch removed and that main still holds. Do not bring back an entry that main removed. Check that the file still parses, and ask the director to run the check that reads it.
- After a generator changed a file during the merge, add the changed files to the index again before the merge commit: the first add of the resolved sides holds the old content. Check that the status of the worktree is empty after the commit and before the push.

<setup>

- `ai-sdlc/repository/setup/build.md`
- `ai-sdlc/setup/vcs.md`

</setup>
