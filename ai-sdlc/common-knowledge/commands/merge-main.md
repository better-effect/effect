# Merge main into your branch

- <action>vcs:merge-main</action>.
- Never rebase. Never force push.
- Finish a merge with conflicts by <action>vcs:commit-merge</action> after you add the resolved files.
- "Take the side of main" means <action>vcs:take-main-side</action> with the conflicted paths. In a merge of main into your branch, the side of main is "theirs", not "ours".
- A conflict in a fixture of counts or digests, such as `tools/scripts/test/fixtures/changed-lint-baseline.json`, in RED, or in a fixture that is not frozen: take the side of main, finish the merge, then run the spec that reads the fixture. Each failing case prints the received value in its diff in the log, the first difference of the case only. Put the received value of each failing case in the fixture, run the spec again, and repeat until it passes. Then commit. When the spec passes at once with the side of main, the side of main is right: commit it with no change. A RED run on #358 found no rule for that case (14 Dec). A RED run on #337 looked for a full list of new values and found none (14 Dec). Do not compute a digest by hand. Only RED changes a frozen fixture. In GREEN, a conflict in a frozen fixture is no merge to finish: abort the merge and dispute it (`ai-sdlc/responsibilities/green/dispute-a-frozen-test.md`). The two steps do not conflict: the first is for RED, the second for GREEN (#678, 14 Dec).
- A conflict in a generated file (a path with `linguist-generated=true` in `.gitattributes`, for example a doc page, an API report or a preset JSON): take the side of main, finish the merge, then run the generator that its `generator=` attribute names. Do not edit the output by hand. In RED, keep the new output only when <action>build:red-scope-check-with-plan</action> passes with it. When the check lists a generated file, keep it at the side of main: GREEN generates it again. A snapshot (`__snapshots__`) is a frozen path: the fixture rule above holds for it. A RED run on #318 had to guess which rule wins for generated files (13 Dec).
- A conflict in a list file that is not generated, for example an allow list in JSON (`tools/scripts/lint-api-casing-allow.json`), where each side added or removed entries: start from the side of main. Then make again each change of the branch that main does not already hold: add each entry that the branch added, and remove each entry that the branch removed and that main still holds. Do not bring back an entry that main removed. Check that the file still parses, and run the check that reads it. A GREEN run on #1538 had to guess this (14 Dec).
- After a generator or a spec run changed a file during the merge, add the changed files to the index again before the merge commit: the first add of the resolved sides holds the old content. Check that the status of the worktree is empty after the commit and before the push. A RED run on #318 committed the merge without the new fixture values and needed a second commit (14 Dec).

<setup>

- `ai-sdlc/setup/build.md`
- `ai-sdlc/setup/vcs.md`

</setup>
