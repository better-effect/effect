# Checks and commands of this repository

## Spec files

- The path: `packages/<pkg>/test/<module>.spec.ts`.
- One case: `it('[B-id] …')`. The id is a row of `docs/specs/behaviour-ledger-all.jsonl`.
- A test id names one case. Two cases never have the same id, in one spec file or in two. Report a duplicate id in red review as a finding.
- A spec with no ledger rows (a tool, a gate, CI or docs): one short upper-case prefix for the spec and a number, `it('[CS-01] …')`. Search the spec files for `[<prefix>-` first. Take a prefix that no other spec uses. Search on `origin/main` again in each plan round: a spec that merged after the last round can take the prefix of the plan. Then take a new prefix that no spec uses, change it in the whole plan, and name the change in the answer comment. To add a case to a spec that has a prefix, search all spec files for `[<prefix>-`, also when another spec uses the same prefix, and take the number after the highest.
- A case for a decision with no ledger row takes a prefix id, as the line above says, and names the decision in its title, for example `[KS-03] … @DL-<n>`. A decision id such as `[DL-<n>]` is no test id: each case of that decision would have the same id. A case that the item does not change keeps its name, also when its id is a decision id.
- A reference in the title or the ledger row: `@upstream:<file>:<line>` or `@D-xx`.
- A case that passes before the implementation has `[regression]` in its name. The tag is for a case that the item adds or changes. A case that the item does not change keeps its name, also in a spec file that RED edits, for example for an import only. The tag follows the result on the stub tree of the current round. A case with the tag that fails on the stub, for example one from an earlier RED round that calls stubbed code, is no regression case: RED removes the tag when it changes the case or proves the failure, and red review reports a tag that stays.

## Generators

- The API map: <action>build:api-map</action>. It writes `docs/api-map/*.md`.
- The rules page: <action>build:render-rules-page</action>. It writes `docs/rules/lint-rules.md`.
- The API report: <action>build:api-report-write</action>.
- The re-exports of the kit package: <action>build:kit-reexports</action>. It writes `packages/kit/src/*.ts`.
- The bundle of the frozen-tests gate: <action>build:gate-bundle</action>. It writes `tools/gates/check-pr-frozen.mjs`. Run it after a change to `tools/scripts/check-pr-frozen.ts` or to a file that it imports.
- The doc pages of a package: <action>build:doc-pages</action>. It writes `packages/<folder>/docs/*.md`. The value is the folder name (`cache`), not the path (`packages/cache`).
- The oxlint presets of the lint package: <action>build:lint-presets</action>.
- The repository lint config `.oxlintrc.json`: <action>build:lint-repo-config</action>.
- The lint catalogue: <action>build:lint-catalogue</action>.
- The migration guide and `docs/agent-guide/llms-migration.txt`: <action>build:migration-guide</action>.
- A generated path that this list does not name: read its generator with <action>vcs:read-generator-attribute</action>. The value has one of three forms. `nx:<target>` names a target of the build tool: run it with <action>build:run-target</action>, in the project that holds the path, or in `tools` for a path outside `packages/`. `script:<path of the manifest>:<script>` names a script of a package manifest: run it with <action>build:run-manifest-script</action>. `tool:<name>` names a tool that writes the file by itself, for example the lockfile or a snapshot: no generator runs for it.
- To check without writing: <action>build:api-map-check</action>, <action>build:doc-pages-check</action> and <action>build:render-rules-page-check</action>.

## The changed-lint check

- The list of converted source files: `tools/scripts/changed-lint-listed.json`. Keep it sorted.
- <action>build:changed-lint</action>.
- It prints two result lines. The first is the pass over the changed files: `changed-lint: <n> files, <m> findings`, or `changed-lint: 0 files`. The second is the pass over the listed files: `changed-lint: listed <n> files, <m> findings`. Both must say 0 findings, and the exit code must be 0.
- A rule that the catalogue turns on with `CHANGED_ON` runs only in this check. A plain run of the lint tool, or of its API on the files, reports 0 findings for such a rule. To probe a file for it, for example to measure a finding of a plan, change the file in a scratch tree and run <action>build:changed-lint</action> there. Then discard the change.

## The clean-room check

- <action>build:clean-room-check</action>. It must print "0 shared lines".
- The check needs the upstream copy. A worktree has no such copy, so the check skips and passes without a check.
- A skip is not a pass. In a worktree, run <action>build:clean-room-check-in-a-worktree</action>, with the upstream copy of the main clone.
- When the main clone has no upstream copy: fetch it with <action>upstream:fetch-clean-room-reference</action>.
- The allow list: `tools/scripts/clean-room-allow.json`.
- The reason of an allow entry: `generic TS-API idiom; #<issue>`, `generic JS idiom; #<issue>` or `generic TS idiom; #<issue>`.
- In the repository gates, clean-room must print "0 shared lines". In a worktree, the clean-room target finds no upstream copy: it prints `warning: upstream not found` and exits 0. That is no pass. Run <action>build:clean-room-check-in-a-worktree</action> with the upstream copy of the main clone (<action>vcs:main-clone-root</action> prints its root).
- `ai-plans/upstream/effect-src` (the clean-room reference, read by the clean-room tool) is upstream code and is never committed. Every machine and CI fetch it at the pinned commit: <action>upstream:fetch-clean-room-reference</action>. Do not fetch it in a worktree: the check reads the copy of the main clone. Fetch it there once when it is missing.

## The dogfood tool steps

- Step 1: `better-effect check --fix`.
- Step 2: `better-effect check --fix --agent=codex` or `--agent=claude`.
- One commit for each step.

<setup>

- `ai-sdlc/repository/setup/build.md`
- `ai-sdlc/setup/vcs.md`
- `ai-sdlc/repository/setup/upstream.md`

</setup>
