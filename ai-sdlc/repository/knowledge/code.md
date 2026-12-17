# Code rules of this repository

## General

- TypeScript only, ESM, erasable syntax only (no enums, namespaces or parameter properties). Libraries have zero runtime dependencies. Never Python.
- Strict TypeScript (all flags in `tsconfig.base.json`): no `any`, no non-null `!`, `import type` for type-only imports.
- `AnyOp = Op<unknown, unknown, never>`.
- Every default is a named exported constant (CC-15).
- Never say "adapter" for our own things; say airlock, recipe or recipe package.
- Tests use rstest: one `it('[B-id] …')` per behaviour with a plain-words title, no BDD text. Cover valid, invalid and exceptional paths.
- Commands go through the build tool: <action>build:run-target</action>. Never `npx`; use <action>build:run-package-binary</action> when needed.
- No secrets in code, issues, comments or logs.

## Languages

- TypeScript only, in every example and recommendation.
- Rust only where TypeScript does not fit.
- Never Python, also not in vendored tools.
- Our code uses erasable syntax only: no enums, no namespaces, no parameter properties.

## Imports

- Inside a package: relative `.ts` paths.
- Across packages: `@better-effect/<pkg>`.

## Naming rule

Pick a public name in this order, and write the reason next to every rename (audit: `docs/naming-audit/`):

1. The platform or JS standard name, when the concept is the same.
2. Else Effect's name, when a JS developer without an FP background reads it correctly and the meaning is the same (it helps migration).
3. Else Rust's name, when it is clearer than both.
4. A new name only with a written reason: Scala/FP vocabulary (`flatMap`, `Layer`, `Fiber`…), different semantics, a shape change (a function became an option), or a clash with a platform name (`TimeoutLimitError`).

## The word "adapter"

- Never use the word "adapter" for our own things.
- Say airlock, recipe or recipe package.

## No as type assertions

No `as` type assertions in `packages/*/src`, `tools/scripts` or tests. Only `as const` and `satisfies` are allowed. Narrow an unknown value with a type guard that tests the shape. A type-test fixture states an expected type with `satisfies` or a typed helper.

## No wildcard module syntax anywhere

No wildcard module syntax anywhere: no `import * as`, `export * from`, `export type * from` or `export * as`, in `src`, tests, tools, docs, recipes and code samples (conversion pages show Effect's side as `import { Effect } from 'effect'`). Named imports and exports only. Validators: `import { z } from 'zod/mini'`. A lint rule and a docs check enforce it. Effect code held as test input strings is data. A string that a `migrate-*` rule reads as test input may contain `import * as`, and a reviewer does not flag it.

## No comments in code, tests or tools

No comments in code, tests or tools, except a `// workaround: <link>` to the issue or upstream bug, and tool directives (lint disables, `@ts-expect-error`) with a reason. A code exception to a lint rule is an inline disable at that place with a reason, never a config-level list of files. Public exports may carry one `/** */` block: a summary sentence, `@deprecated` / `@internal` tags, and `@see` linking the API's doc page; no `@example`. Examples live only in doc pages and recipes, and every code sample there is type-checked and executed in CI.

## No exception or debt lists

- The repository holds no exception list, debt list, allow list, expiry date or per-file allowance, in code, in config or in JSON. A rule or a check is on or off for the whole repository.
- No rule and no check is off. A rule that the repository does not yet pass is a warning for the whole repository and an error on every file that a change touches (`ROOT_WARN` and `CHANGED_ON` in `tools/config/lint/rule-settings.ts`). The vocabulary check, the `lint:api` rules, the docs sample check and the API doc gate work the same way: a finding is a warning, and it fails when its file is touched. The rules page `docs/rules/lint-rules.md` lists the rules that only warn at the root.
- A touched file passes every rule. Fix the findings in it in the same change.
- Do not add a list that spares some files, names or pull requests from a rule or a check. Fix the finding, or use an inline disable with a reason.

## No repository paths in packages

- No package under `packages/` holds a path of this repository or knowledge of its layout. This holds for a published package and for a private one, such as a tool package. The one exception is `packages/tools/repo-checks`.
- Layout knowledge is a folder name, a root file name such as `AGENTS.md` or `nx.json`, a fixture, a scope name, or the depth of a package below the root.
- A path of this repository is a string or template literal whose first segment is a top-level folder, such as `packages/kernel` or `tools/scripts`. In a regular expression, a top-level folder at the start of any path segment is a path too. A string with a backslash or a group counts as a regular expression.
- A package gets each location from its caller, as a command argument or an option. The repository config gives the value: the Nx target in the `project.json` of the package, or `tools/config/lint/` for a lint rule. A package holds no default location.
- A command in a doc that starts a tool with `node` passes the same arguments as its Nx target.
- The lint package holds rules, rule options, presets and generic config builders only. Where a rule runs in this repository, with which files and options, lives in `tools/config/lint/`: the scopes and their globs in `scopes.ts`, the settings of each catalogue rule in `rule-settings.ts`, and the borrowed rules in `borrowed.ts`. The logic that joins them is in `packages/tools/lint-config`.
- `tools/config/` holds the data of this repository only: paths, globs and JSON configs. It declares no function and holds no test.
- Code finds a better-effect package by its package name, for example the `name` in the nearest `package.json`, never by its folder.
- The lint rule `no-repo-paths` enforces this rule on the `src` of every workspace package under `packages/`, except `packages/tools/repo-checks`. The repository config computes that list from the workspace and gives the rule the top-level folders and the root files. The rule also reads every part of a template, built paths such as `path.join('packages', …)`, and GitHub file URLs of the form `https://github.com/<owner>/<repo>/blob/<branch>/<path>`.
- A public doc link points at the docs site. While the docs site does not publish a page, a link to the file on GitHub is allowed with an inline disable that gives this reason.
- A string that only looks like a path or a root file, such as the MCP method name `tools/call` or a marker file of a user project, gets an inline disable with the reason. Do not build the string in pieces to hide it from the rule.
- Tests under `packages/` may hold fixture paths and toolchain paths, such as the root `tsconfig.base.json` or `node_modules/.bin`. A new test that checks the layout or the config of this repository goes in `packages/tools/repo-checks/test/`. The tests of other packages that read the config or the docs of this repository moved there, and no new reader joins them. The helpers that both sides need stay in the test `support` folder of the package that owns them (`packages/lint/test/support/effective-rules.ts`, `mapping-fixtures.ts` and `catalogue-fix-format.ts`), and `repo-checks` imports them.

## Tests have no BDD text

- One behaviour has one `it('[B-id] …')` with a title in plain words.
- A test has no BDD text.

## Doc blocks and examples

- A public export is a name that an entry in `PUBLIC_ENTRIES` of `tools/scripts/changed-lint-public.ts` exports: today the kernel and schema entries. Read that list. Other packages have no public exports for this rule.
- A `/** */` block on any other name fails the lint rule `no-comments` with the message id `docNotPublic` (`packages/lint/src/rules/no-comments.ts`). Measure it with <action>build:changed-lint</action> on the file; do not plan a doc block there.
- A public export can have one `/** */` block.
- The block holds one summary sentence, the tags `@deprecated`, `@internal` or `@mirrors <target>`, and `@see` to its doc page. The link has the form `https://better-effect.dev/api/<package>/<name>`, with no query and no fragment. The lint rule `see-link-resolves` (`packages/lint/src/rules/see-link-resolves/judge.ts`) reports any other form as malformed, and a link to a page that its page list does not hold as dead. The repository config gives the rule no page list yet, so each `@see` link is dead today.
- The block has no `@example`.
- Examples live only in doc pages and recipes.
- CI type-checks and runs every code sample.

## Third-party packages

- Pick only real, maintained packages. Verify each one with <action>build:view-package</action>.
- A shipped dependency has one of these licences: MIT, ISC, Apache-2.0, BSD-2-Clause, BSD-3-Clause, 0BSD.
- A dev or toolchain dependency can also have Zlib, BlueOak-1.0.0, Python-2.0 or CC-BY-4.0.
- Never copyleft. Never source-available.
- A licence that the gate cannot read fails.

## Where code and prose live

- Code lives only in the repository.
- Drive holds prose: decisions, architecture, plans.
- Docs are Google Docs written in Markdown. Diagrams are Mermaid. English only.
- `docs/architecture/**` is synced from Drive. Edit on Drive first.
- `docs/specs/**` and `docs/conversion/**` have their master in the repository. A change to them is an ordinary PR.

## Clean room

Never copy code, comments or doc text from upstream Effect. Describe behaviour in our own words. Familiar public names for the same concept are fine. The clean-room check (<action>build:clean-room-check</action>) fails on any normalised line of 40 or more characters shared with upstream. Never rename an export or rewrite a line only to dodge that check. An overlap is a `QUESTION` (`ai-sdlc/common-knowledge/questions/`), and a person decides.

## AI first

- Judge every API, error name, lint message and option by one test first.
- The test: an agent reads only the types, the error name, the lint message and the doc page. It picks the right action.
- A lint finding names the fix and links the guide.

## Every decision is enforced

Every decision is enforced by a lint rule or CI check (an issue under the lint epic, `ai-sdlc/repository/knowledge/sources.md`) or by a process rule here; the sweep files those issues and updates process docs through the normal pipeline without person review.

<setup>

- `ai-sdlc/repository/setup/build.md`

</setup>
