# Merge main into your branch

- <action>vcs:merge-main</action>.
- Never rebase. Never force push.
- A conflict in a fixture of counts or digests, such as `tools/scripts/test/fixtures/changed-lint-baseline.json`: take the side of main, finish the merge, then run the spec that reads the fixture. The failing spec prints the new values. Put them in the fixture and commit. Do not compute a digest by hand. Only RED changes a frozen fixture. GREEN disputes it: `ai-sdlc/responsibilities/green/dispute-a-frozen-test.md`.

<setup>

- `ai-sdlc/setup/vcs.md`

</setup>
