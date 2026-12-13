# Proof of no finding

. A dogfood child that converts a source file (`packages/*/src` or `tools/scripts`) adds the path of that file to `tools/scripts/changed-lint-listed.json` in the same PR. The list is a JSON array of repository-relative paths, sorted, with no path twice. The `changed-lint` gate lints every listed file on each run, changed or not. It uses the full rule set without the type-assertion ban and `promise-function-async`, until #2201 closes. A listed file with an inline disable directive is a finding. The child adds no `dogfood-*.spec.ts` case. A child that converts only test files lists nothing, because the gate lints a test file when a PR changes it. Before the handoff, <action>build:changed-lint</action> must print the line `changed-lint: listed <n> files, 0 findings`.

<setup>

- `ai-sdlc/setup/build.md`

</setup>
