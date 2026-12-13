# Files that a plan must list

- A change to a public export, or to the lint mapping or catalogue: the API map files.
- A change to a public export in `src`: the API report, a changeset, and the doc page with its runnable sample.
- A new tool package: the folder `packages/tools/<tool>` with `package.json`, `project.json`, `tsconfig.json` and `tsconfig.lib.json`; its reference in the root `tsconfig.json` and in `tools/tsconfig.lib.json`; the lockfile; the test-group entry in `tools/project.json`, and the corresponding test in `tools/scripts/test/tools-test-groups.spec.ts`. Sample: the commit of PR #3008 (`packages/tools/pick`). Put the package files, its compiler config files and the lockfile in the `red-files` block.
- A new repository gate: its target in `tools/project.json`, its step in `.github/workflows/ci.yml` and in `.github/workflows/merge-queue.yml`, and the specs under `tools/scripts/test/` that read those steps. Search the specs for the step name to find them. Sample: `check-red-scope-wiring.spec.ts`. Specs such as `generated-paths.spec.ts` and `pr-size-exceptions.spec.ts` read the step `Repository gates`: a gate added to that step changes them too.
- A CLI generator: its source, tests for generated recipe count and module id union, and any registration files the tests name.
- A naming decision: its row in `tools/scripts/vocabulary.json`, and the generated `docs/naming/vocabulary-table.md`. Regenerate it with <action>build:write-vocabulary-table</action>.
- A change to a doc page line: the doc comment in the source. The pages `packages/*/docs/*.md` are generated from doc comments (see `.gitattributes`, generator `nx:doc-pages`). Only the `## Examples` section of a page is written by hand.
- A change to the lint catalogue: the generated rules page.
- A new lint rule in a preset: the pinned preset sizes in `packages/lint/test/presets-members.spec.ts`, `presets-oxlint.spec.ts`, `borrowed-typescript-rules.spec.ts` and `eval-ban-presets.spec.ts`; the lists in `packages/lint/test/support/preset-members.ts`; the counts in `packages/cli/test/check-presets.spec.ts`; the generated oxlint presets and `.oxlintrc.json`; the migration guide and `docs/agent-guide/llms-migration.txt`; the hand-written `### rule-<id>` section of `docs/migration/effect-to-better-effect.md`; the cases in `tools/scripts/test/fixtures/changed-lint-baseline.json`; `packages/lint/test/support/catalogue-attributes.ts` and `catalogue-constants.ts`; the cli specs that pin the progress lines. To find more, add the row in a throwaway GREEN and run the lint and cli tests.
- A new migrate rule: its mapping rows and rule meta (`packages/lint/src/mapping/`), the site-key cases (`packages/lint/test/site-keys.spec.ts`), its entry in `TYPE_READERS` in `packages/lint/src/catalogue/rows/factory.ts`, the fixtures of `packages/lint/test/migrate-keeps-comments.spec.ts` and `migrate-named-output.spec.ts`, the heading in the migration guide, and the generated API map and rules page. To find more, add the rule in a throwaway GREEN and run the lint and cli tests.
- A change to the message of a lint rule: its row in `packages/lint/test/support/catalogue-message-contracts-a.ts` or `-b.ts`. The spec that reads these rows is `packages/lint/test/catalogue-contracts.spec.ts`, not `catalogue.spec.ts`.
- A change to a public declaration in the tests: the API report, a changeset, the doc pages of the package and the API map files. All four go in RED, because their gates (`doc-pages-current.spec`, `api-map-check.spec`) fail once `src` exports the new declaration. Regenerate them as `ai-sdlc/common-knowledge/commands/generators.md` says.
- A new or removed export of a package that `packages/kit` re-exports: the generated `packages/kit/src/<package>.ts`.
- A change to `tools/scripts/check-pr-frozen.ts` or to a file that it imports: the generated `tools/gates/check-pr-frozen.mjs`.
- A dogfood child that converts a source file: the changed-lint list, as an implementation file, with the path to add.
- A dogfood child that converts only test files: nothing more.

<setup>

- `ai-sdlc/setup/build.md`

</setup>
