# Checks and commands of this repository

## Spec files

- The path: `packages/<pkg>/test/<module>.spec.ts`.
- One case: `it('[B-id] …')`. The id is a row of `docs/specs/behaviour-ledger-all.jsonl`.
- A test id names one case. Two cases never have the same id, in one spec file or in two. Report a duplicate id in red review as a finding. When one ledger row needs several cases, the first case has the `[B-…]` id. Each other case has a prefix id and names the row in its title. A shared id that main already holds stays, and is no finding.
- A spec with no ledger rows (a tool, a gate, CI or docs): one short upper-case prefix for the spec and a number, `it('[CS-01] …')`. Search the spec files for `[<prefix>-` first. Take a prefix that no other spec uses. Search on `origin/main` again in each plan round: a spec that merged after the last round can take the prefix of the plan. Then take a new prefix that no spec uses, change it in the whole plan, and name the change in the answer comment. To add a case to a spec that has a prefix, put the issue number in the id: `[<prefix>-<issue>-<n>]`, for example `[CLP-976-1]`. Two branches that start from one main then never take the same id. This form is for a prefix id only, never for a `[B-…]` id. The gate `test-ids` runs `pnpm --silent test-ids` before each push of RED: it lists each id that the branch adds and another case already has.
- A case for a decision with no ledger row takes a prefix id, as the line above says, and names the decision in its title, for example `[KS-03] … @DL-<n>`. A decision id such as `[DL-<n>]` is no test id: each case of that decision would have the same id. A case that the item does not change keeps its name, also when its id is a decision id.
- A reference in the title or the ledger row: `@upstream:<file>:<line>` or `@D-xx`.
- A case that passes before the implementation has `[regression]` in its name. The tag is for a case that the item adds or changes. A case that the item does not change keeps its name, also in a spec file that RED edits, for example for an import only. The tag follows the result on the stub tree of the current round. A case with the tag that fails on the stub, for example one from an earlier RED round that calls stubbed code, is no regression case: RED removes the tag when it changes the case or proves the failure, and red review reports a tag that stays.

## Generators

- A worker runs no generator. The key `generators` of `ze-factory/config/ze-factory.json` lists the ones that the director runs. It runs an entry when a changed path matches `when`, and puts the output into the same commit as your `change`. So edit the source, send the `change`, and leave the output alone.
- For a generated file that no entry writes: ask for a `run-tests` request of the spec that compares the committed file with its generator, and copy the text that its report prints. When the report does not print the whole text, the `patch` of the request can hold a throwaway spec that prints it. Never compose the output by hand.
- A plan names each generated file that changes, and says for each one whether an entry of `generators` writes it.
- The rules page: <action>build:render-rules-page</action>. It writes `docs/rules/lint-rules.md`.
- The API report: <action>build:api-report-write</action>.
- The re-exports of the kit package: <action>build:kit-reexports</action>. It writes `packages/kit/src/*.ts`.
- The doc pages of a package: <action>build:doc-pages</action>. It writes `packages/<folder>/docs/*.md`. The value is the folder name (`cache`), not the path (`packages/cache`).
- The oxlint presets of the lint package: <action>build:lint-presets</action>.
- The repository lint config `.oxlintrc.json`: <action>build:lint-repo-config</action>.
- The lint catalogue: <action>build:lint-catalogue</action>.
- The migration guide and `docs/agent-guide/llms-migration.txt`: <action>build:migration-guide</action>.
- A generated path that this list does not name: read its generator with <action>vcs:read-generator-attribute</action>. The value has one of three forms. `nx:<target>` names a target of the build tool: <action>build:run-target</action>, in the project that holds the path, or in `tools` for a path outside `packages/`. `script:<path of the manifest>:<script>` names a script of a package manifest: <action>build:run-manifest-script</action>. `tool:<name>` names a tool that writes the file by itself, for example the lockfile or a snapshot: no generator runs for it.
- To check without writing: <action>build:doc-pages-check</action> and <action>build:render-rules-page-check</action>.

## The changed-lint check

- <action>build:changed-lint</action>.
- It prints one result line: `changed-lint: <n> files, <m> findings`, or `changed-lint: 0 files`. It must say 0 findings, and the exit code must be 0.
- A rule that the catalogue turns on with `CHANGED_ON` runs only in this check. A plain run of the lint tool, or of its API on the files, reports 0 findings for such a rule. `inputs/changed-lint.txt` holds the director's run of this check on the files of a plan, or says that it did not run. Then ask with a `run-target` request: the target `changed-lint`, the project `tools`, the base `origin/main`, and a `patch` that touches each listed file. The check reads changed files only, so without a patch it prints `changed-lint: 0 files` on main.

## The clean-room check

- <action>build:clean-room-check</action>. It must print "0 shared lines".
- The check needs the upstream copy. A worktree has no such copy, so the check skips and passes without a check.
- A skip is not a pass. The director runs the clean-room check of its gates with <action>build:clean-room-check-in-a-worktree</action>, with the upstream copy of the main clone. A worker model reads its log in `inputs/gate-logs/`.
- When the main clone has no upstream copy: fetch it with <action>upstream:fetch-clean-room-reference</action>.
- In the repository gates, clean-room must print "0 shared lines". In a worktree, the clean-room target finds no upstream copy: it prints `warning: upstream not found` and exits 0. That is no pass. The director runs <action>build:clean-room-check-in-a-worktree</action> with the upstream copy of the main clone (<action>vcs:main-clone-root</action> prints its root).
- `ai-plans/upstream/effect-src` (the clean-room reference, read by the clean-room tool) is upstream code and is never committed. Every machine and CI fetch it at the pinned commit: <action>upstream:fetch-clean-room-reference</action>. Do not fetch it in a worktree: the check reads the copy of the main clone. Fetch it there once when it is missing.

## The dogfood tool steps

- Step 1: `better-effect check --fix`.
- Step 2: `better-effect check --fix --agent=codex` or `--agent=claude`.
- Step 3: `changed-lint --sweep @better-effect/no-comments <file>...` on the target files (<action>build:changed-lint-sweep</action>). It deletes the banned comments and formats the files.
- Run the steps in this order, before any hand edit.
- One commit for each step. When the sweep rewrites 0 files, it has no commit.
- The sweep commit has the trailer `Mechanical-sweep: @better-effect/no-comments` when its author can write a commit body. The `message` of a `change` is one line and cannot hold the trailer. The changed-lint check then lints the files in full.
- In the `DOGFOOD:` line, the comments that the sweep deletes count as `fixed-by-tool`, and `findings` counts them too.

<setup>

- `ai-sdlc/repository/setup/build.md`
- `ai-sdlc/setup/vcs.md`
- `ai-sdlc/repository/setup/upstream.md`

</setup>
