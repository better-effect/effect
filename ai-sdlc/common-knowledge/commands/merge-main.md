# Merge main into your branch

- The director merges main into your branch. It does this before your run, and when the gate `main-merge` finds a conflict. You run no version control command: you do not merge, you do not commit and you do not abort.
- The director never rebases and never force pushes.
- A merge with conflicts stays in progress in your worktree. The order or the follow-up lists the conflicted files. Resolve each file with your file tools: edit it, and remove every marker line (`<<<<<<<`, `=======`, `>>>>>>>`). Then send `change`. The director checks that no marker line is left, stages the files and concludes the merge commit. That is how you finish the merge.
- "Take the side of main" means: in each conflict of the file, keep the part below `=======`, and delete the part above it and the three marker lines. In a merge of main into your branch, the side of main is "theirs", not "ours".
- A conflict in a fixture of counts or digests, such as `tools/scripts/test/fixtures/changed-lint-baseline.json`, in RED, or in a fixture that is not frozen: take the side of main, then ask the director to run the spec that reads the fixture (a `run-tests` request). Each failing case prints the received value in its diff in the report, the first difference of the case only. Put the received value of each failing case in the fixture, ask for the run again, and repeat until it passes. Then send `change`. When the spec passes at once with the side of main, the side of main is right: send it with no other change. Do not compute a digest by hand. Only RED changes a frozen fixture. In GREEN, a conflict in a frozen fixture is no merge to finish: leave the markers in the file, send no `change`, and dispute it (`ai-sdlc/responsibilities/green/dispute-a-frozen-test.md`). The two steps do not conflict: the first is for RED, the second for GREEN.
- A conflict in a generated file (a path with `linguist-generated=true` in `.gitattributes`, for example a doc page, an API report or a preset JSON): take the side of main, then ask the director to run the generator that its `generator=` attribute names (a `run-target` request). Do not edit the output by hand. In RED, the runner runs the red scope check at the push. When its follow-up lists a generated file, keep that file at the side of main: GREEN generates it again. A snapshot (`__snapshots__`) is a frozen path: the fixture rule above holds for it.
- A conflict in a list file that is not generated, for example a data list in JSON, where each side added or removed entries: start from the side of main. Then make again each change of the branch that main does not already hold: add each entry that the branch added, and remove each entry that the branch removed and that main still holds. Do not bring back an entry that main removed. Check that the file still parses, and ask the director to run the check that reads it.
- A file that one side deleted holds no marker. Keep the file, or name it in `remove` of `change`.

<setup>

- `ai-sdlc/repository/setup/build.md`
- `ai-sdlc/setup/vcs.md`

</setup>
