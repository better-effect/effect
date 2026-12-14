# Merge main into your branch

- <action>vcs:merge-main</action>.
- Never rebase. Never force push.
- "Take the side of main" means <action>vcs:take-main-side</action> with the conflicted paths. In a merge of main into your branch, the side of main is "theirs", not "ours".
- A conflict in a fixture of counts or digests, such as `tools/scripts/test/fixtures/changed-lint-baseline.json`: take the side of main, finish the merge, then run the spec that reads the fixture. The failing spec prints the new values. Put them in the fixture and commit. Do not compute a digest by hand. Only RED changes a frozen fixture. GREEN disputes it: `ai-sdlc/responsibilities/green/dispute-a-frozen-test.md`.
- A conflict in a generated file (a path with `linguist-generated=true` in `.gitattributes`, for example a doc page, an API report or a preset JSON): take the side of main, finish the merge, then run the generator that its `generator=` attribute names. Do not edit the output by hand. In RED, keep the new output only when <action>build:red-scope-check-with-plan</action> passes with it. When the check lists a generated file, keep it at the side of main: GREEN generates it again. A snapshot (`__snapshots__`) is a frozen path: the fixture rule above holds for it. A RED run on #318 had to guess which rule wins for generated files (13 Dec).

<setup>

- `ai-sdlc/setup/build.md`
- `ai-sdlc/setup/vcs.md`

</setup>
