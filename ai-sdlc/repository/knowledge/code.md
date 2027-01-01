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

Pick a public name in this order, and write the reason next to every rename:

1. The platform or JS standard name, when the concept is the same.
2. Else Effect's name, when a JS developer without an FP background reads it correctly and the meaning is the same (it helps migration).
3. Else Rust's name, when it is clearer than both.
4. A new name only with a written reason: Scala/FP vocabulary (`flatMap`, `Layer`, `Fiber`…), different semantics, a shape change (a function became an option), or a clash with a platform name (`TimeoutLimitError`).

## The form of a name

- An initialism is in capitals in every name, also in a private one: `toJSONSchema`, `referenceURLs`, `AIFailure`. At the start of a camelCase name it is in lower case: `jsonSource`, `urlPattern`. The initialisms are JSON, URL, HTTP, SQL, AI, MCP, RPC and SDK.
- `Id` is a word and no initialism: `traceId`, `RuleId`, `referenceIds`. Write no `ID`. The lint row `packages/lint/src/catalogue/rows/naming.ts` holds the list. When a page of `docs/architecture/` still lists `ID`, the lint row wins.
- `naming-convention` is an error on each touched file, also for an old name. When a plan touches a file with such a name, it lists the rename and each file that imports the name.
- The types and constants around an export have a fixed form: `<Function>Options` for its options, `<Function>Result` for what it returns, `<Owner>Context` for a context that its callback gets, and `DEFAULT_<OPTION>` for one default.
- A name that a host platform fixes, such as `getRemainingTimeInMillis`, stays inside the airlock or the recipe. The public API gives it our name: `remainingTime`.
- A public name is settled when `docs/specs/api-sources/` or an approved plan holds it. Keep it and ask no question. A review that sees such a name makes no decision finding.
- A new name in one of the forms above needs no question. Ask only when two platform names compete, or when the name breaks a row of `tools/scripts/vocabulary.json`. Ask in the plan stage, not in red review.

## The word "adapter"

- Never use the word "adapter" for our own things.
- Say airlock, recipe or recipe package.

## No as type assertions

No `as` type assertions in `packages/*/src`, `tools/scripts` or tests. Only `as const` and `satisfies` are allowed. Narrow an unknown value with a type guard that tests the shape. A type-test fixture states an expected type with `satisfies` or a typed helper.

## No wildcard module syntax anywhere

No wildcard module syntax anywhere: no `import * as`, `export * from`, `export type * from` or `export * as`, in `src`, tests, tools, docs, recipes and code samples (conversion pages show Effect's side as `import { Effect } from 'effect'`). Named imports and exports only. Validators: `import { z } from 'zod/mini'`. A lint rule and a docs check enforce it. Effect code held as test input strings is data. A string that a `migrate-*` rule reads as test input may contain `import * as`, and a reviewer does not flag it.

## No comments in code, tests or tools

No comments in code, tests or tools, except a `// workaround: <link>` to the issue or upstream bug `@ts-expect-error` with a reason, an inline disable that the next section allows, and the doc block of a public export (section "Doc blocks and examples").

## Inline disables

- Fix the finding. A disable is the last form. It is never a config entry that turns a rule off for some files, and never a disable for a whole file.
- Two cases need no question. A test that shows a banned pattern on purpose disables that one rule on that line. The two cases of the section "No repository paths in packages" disable `no-repo-paths` on that line.
- Add no other new disable. Fix the code. No person is asked for a disable. When the fix needs a file that the plan does not list, report a plan gap. When a frozen test needs the disable, GREEN disputes the test. When a rule itself is wrong, the plan names an issue for the rule as its blocker.
- The form: `// <tool>-disable-next-line <rule id> -- <reason>`. The tool is the one that runs the rule in this repository. One comment names one rule and covers one line.
- A disable that main already holds is no finding on a file that you touch, while its reason is still true.

## No exception or debt lists

- The repository holds no exception list, debt list, allow list, expiry date or per-file allowance, in code, in config or in JSON. A rule or a check is on or off for the whole repository.
- No rule and no check is off. A rule that the repository does not yet pass is a warning for the whole repository and an error on every file that a change touches (`ROOT_WARN` and `CHANGED_ON` in `tools/config/lint/rule-settings.ts`). The vocabulary check, the `lint:api` rules, the docs sample check and the API doc gate work the same way: a finding is a warning, and it fails when its file is touched. The rules page `docs/rules/lint-rules.md` lists the rules that only warn at the root.
- A touched file passes every rule. Fix the findings in it in the same change.
- Do not add a list that spares some files, names or pull requests from a rule or a check. Fix the finding. A disable comment is no way around it: the section "Inline disables" gives the only cases.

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

## Names in lint rules

- In `packages/lint/src`, the scope of the host says what an identifier refers to. Use `bindingOf` (`packages/lint/src/kit/local-binding.ts`), or `scopeOf` (`packages/lint/src/kit/imports.ts`) with `visibleVariable` (`packages/lint/src/kit/node-guards.ts`).
- For an Effect import use `resolveEffectMember`. For a core import use `coreExportOf` or `importedCoreMemberOf`. For any other name of the module use `isHiddenInModule`. All are in `packages/lint/src/kit/`.
- Never compare spellings, never search the source text for a name, never keep one entry per name for a whole file, and never walk the parents to collect declarations.
- A fix that writes a name takes a free one from `emittedName` (`packages/lint/src/kit/emitted-names.ts`). `writesShadowedName` (`packages/lint/src/kit/shadowed-names.ts`) says when the name is hidden at that place.
- To read through parentheses and type wrappers, use `ERASED_WRAPPERS` of `packages/lint/src/kit/platform-globals.ts`. Write no new set of wrapper types.

## Module state and size of a function

- In `packages/*/src` and in the source of a tool package, a module-level object, array or regular expression goes in `Object.freeze`, each nested literal too. A `Map` or a `Set` at module level has the type `ReadonlyMap` or `ReadonlySet`. Module-level `let` is refused.
- A module-level regular expression has no `g` and no `y` flag. Make such a one inside the function that uses it: `new RegExp(PATTERN, 'gu')`.
- The limits of `tools/config/lint/borrowed.ts` hold for each function: the complexity (`COMPLEXITY_LIMIT`, and the lower `LIBRARY_COMPLEXITY_LIMIT` in library code) and the depth (`DEPTH_LIMIT`). Split a function before you send the change.

## Tests have no BDD text

- One behaviour has one `it('[B-id] …')` with a title in plain words.
- A test has no BDD text.

## Doc blocks and examples

- `publicExportsOf(root)` in `tools/scripts/changed-lint-public.ts` builds the public list from the `exports` maps in `packages/*/package.json`. It considers every package. No package is excluded by name. Packages with a `bin` field contribute no public declarations, even through a re-export. A name is public for this rule when the result lists it under the source file that declares it.
- A `/** */` block on any other name fails the lint rule `no-comments` with the message id `docNotPublic` (`packages/lint/src/rules/no-comments.ts`). Read `inputs/changed-lint.txt` for it; do not plan a doc block there.
- A public export has one `/** */` block. The API doc gate fails on each public export with no block in a source file that the change touches, also on an export that the change leaves as it is (`tools/scripts/api-report-docs.ts`). In a file that the change does not touch, it is a warning.
- The block holds one summary sentence, the tags `@deprecated`, `@internal` or `@mirrors <target>`, and `@see` to its doc page. The link has the form `https://better-effect.dev/api/<package>/<name>`, with no query and no fragment. `<name>` is the export name with its capitals (`/api/core/mapError`), not the file name of the page (`map-error.md`). The lint rule `see-link-resolves` (`packages/lint/src/rules/see-link-resolves/judge.ts`) reports any other form as malformed, and a link to a page that its page list does not hold as dead. `changed-lint` gives the rule the pages that `packages/*/docs/*.md` hold.
- The block has no `@example`.
- Examples live only in doc pages and recipes.
- CI type-checks and runs every code sample.

## Third-party packages

- Pick only real, maintained packages. Verify each one with <action>build:view-package</action>.
- A shipped dependency has one of these licences: MIT, ISC, Apache-2.0, BSD-2-Clause, BSD-3-Clause, 0BSD.
- A dev or toolchain dependency can also have Zlib, BlueOak-1.0.0, Python-2.0 or CC-BY-4.0.
- Never copyleft. Never source-available.
- A package that needs a newer Node API raises its own `engines.node`. It adds no ignore entry.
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

Every decision is enforced by a lint rule or CI check (an issue under the lint epic, `ai-sdlc/repository/knowledge/sources.md`) or by a process rule here. The sweep files those issues. A change of a process rule is a process change, and a person merges it (`ai-sdlc/common-knowledge/permissions/roles-and-permissions.md`).

<setup>

- `ai-sdlc/repository/setup/build.md`

</setup>
