# The changed-lint check

- The list of converted source files: `tools/scripts/changed-lint-listed.json`. Keep it sorted.
- <action>build:changed-lint</action>.
- It prints two result lines. The first is the pass over the changed files: `changed-lint: <n> files, <m> findings`, or `changed-lint: 0 files`. The second is the pass over the listed files: `changed-lint: listed <n> files, <m> findings`. Both must say 0 findings, and the exit code must be 0.
- A rule that the catalogue turns on with `CHANGED_ON` runs only in this check. A plain run of the lint tool, or of its API on the files, reports 0 findings for such a rule. To probe a file for it, for example to measure a finding of a plan, change the file in a scratch tree and run <action>build:changed-lint</action> there. Then discard the change.

<setup>

- `ai-sdlc/setup/build.md`

</setup>
