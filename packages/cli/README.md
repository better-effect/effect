# cli

Migrate Effect code, then verify the migrated tree.

## Usage

```text
Usage: better-effect <command> [options]

Commands:
  upgrade   migrate Effect code to better-effect
              [--only <glob>] [--no-bench] [--report-dir <dir>] [--plan [--json]]
  check     verify a migrated tree
              [--format=text|json|agent] [--batch-size <n>] [--fix [--yes]]

Options:
  --help    show this text
```

The upgrade command migrates Effect code and writes a migration report.

Ctrl+C (SIGINT) or SIGTERM stops a normal `upgrade` cleanly: it removes the temporary worktree and writes the abort record to `be-migration/upgrade.json`, or to `upgrade.json` in the folder of `--report-dir`. The process then exits with 130 for SIGINT and 143 for SIGTERM. A second SIGINT or SIGTERM ends the process at once, so the cleanup can stay incomplete. A `--plan` preview removes its temporary copy and writes nothing in the project.

The check command verifies a migrated tree.

## upgrade

Run it in the root folder of the project. It rewrites the Effect code, installs the packages, repairs type errors, checks the result and writes a report.

```sh
pnpm exec better-effect upgrade
```

It starts only with a clean git tree, a `package.json`, a lockfile and a Node version that `engines.node` allows. Otherwise it stops with exit code 6 and changes no file. The clean-tree check does not apply to `--plan`, which includes uncommitted and untracked files.

A project can bring its own package without a flag. When the migrated code imports `zod/mini` and the project already declares `zod`, for example at `^3.25.0`, `upgrade` keeps that range and adds no second copy. The report then has the mode `byo`, and its dependencies section has the line `Bring your own: validator zod ^3.25.0`.

### `--only <glob>`

The rewrite step changes only the files whose path matches the glob. The path starts at the project root, for example `src/orders/load.ts`. The other steps still work on the whole project: they can change an entry file or repair a type error outside the glob, and the check also reports Effect code there.

```sh
pnpm exec better-effect upgrade --only 'src/orders/**'
```

### `--no-bench`

Skips the benchmark. Without this flag, the run compares the tests, the bundle size, the type check time and the speed before and after the migration. A missed benchmark limit is in the report and does not change the exit code. When the test results differ, the exit code is 4, unless findings, type errors or an internal failure give their own code.

```sh
pnpm exec better-effect upgrade --no-bench
```

### Bundle size of a Worker

Cloudflare receives the bundle of wrangler, not the bundle of rslib. The bench of `upgrade` therefore measures both when a tree, before or after the migration, has a `wrangler.json`, `wrangler.jsonc` or `wrangler.toml` in its folder. In that tree it starts wrangler through `pnpm exec` and does these steps:

1. It asks the wrangler of your project for its version.
2. It runs the `deploy` command of wrangler as a dry run into a temporary folder.
3. It does the same dry run again with minified output.

Nothing is deployed, and the temporary folder is removed. The CLI does not depend on wrangler: the command is the wrangler of your project.

The `## Bundle size` section of `report.md` names the minified size and the gzip size of each rslib entry and each Workers entry, before and after. `harness.json` also holds the unminified sizes of the Worker. A Workers entry is a `.js` or `.mjs` file at the top of the output folder, named by its base name. When two such files share a base name, such as `chat.js` and `chat.mjs`, each entry has the whole file name. Folders, source maps, WebAssembly and other files are not counted.

When wrangler does not run, the dry run fails or it leaves no module, the report holds a note in place of the Workers numbers. For a project without wrangler the note says `pnpm add -D wrangler`. No limit applies to the Workers sizes, and they do not change the exit code.

### `--report-dir <dir>`

Writes the report to this folder of the project. The default is `be-migration`. The folder holds `report.md`, `report.json` and `upgrade.json`, and `harness.json` when the benchmark finished. The check command reads an earlier report only from `be-migration`.

```sh
pnpm exec better-effect upgrade --report-dir reports/migration
```

### `--plan`

Prints the files, sites, groups, packages, generated paths and notes of an upgrade, and leaves the project unchanged. The preview runs the same stages on a temporary copy. It skips install, the benchmark, repair, check, format, polish and harness. It does not start a formatter, and it does not import an rslib config. A dirty tree, including untracked files, is included. Reports written on the copy stay out of the preview. When the copy would change `.gitignore`, a note says that upgrade leaves that file unchanged if a pattern already ignores `be-check.jsonl`.

```sh
pnpm exec better-effect upgrade --plan
```

### `--json`

Prints that same preview as one JSON object. Use it only with `--plan`. The keys, in order, are `files`, `sites`, `groups`, `packages`, `generated` and `notes`.

```sh
pnpm exec better-effect upgrade --plan --json
```

## upgrade: the lines of the migration report

1. The line and the column of a site row refer to the file as it is when the report is written. This holds for each codemod pass and for sites that are left in place.
2. A rewritten site points at the text that replaced it.
3. When a later edit deleted the text of a site, the row points at the text that follows that place, or at the last line with text when nothing follows.
4. The id of a row is `<file>:<line>:<column>`. The second row at the same position ends with `#2`, the third with `#3`.

## check

Run it in the root folder of the project. It looks for Effect code that is left and for lint findings. The exit code is 0 with no finding and 1 with findings. It writes every finding to `be-check.jsonl`. The `upgrade` command adds this file to `.gitignore`.

```sh
pnpm exec better-effect check
```

### `--format=text|json|agent`

Sets the form of the output. `text` is the default and prints up to 200 findings with a summary. `json` prints one object for a program. `agent` prints a small batch of findings and the next command to run.

```sh
pnpm exec better-effect check --format=json
```

### `--batch-size <n>`

Sets how many findings `--format=agent` prints. The default is 10. The flag needs `--format=agent`.

```sh
pnpm exec better-effect check --format=agent --batch-size 5
```

### `--fix`

Applies the mechanical fixes, then checks the project. Add file names to limit the fixes to these files. In a terminal, it asks before it writes, and it can ask to hand the rest to an installed AI agent. It works with the `text` format only.

```sh
pnpm exec better-effect check --fix src/orders/load.ts
```

In a pnpm workspace, the agent cannot reliably run lint and tests in its isolated checkout. When the project folder or a folder above it, up to the root of the Git repository, has a `pnpm-workspace.yaml`, the command says so on stderr before it starts the agent, and the agent gets the same text with its findings. After the run, review the changes and run lint and tests for the changed files in your installed project.

When the command drops a batch because it changed a file outside the scope, the DOGFOOD line has a `dropped=` field before `presets=`. The value is a quoted text with the batch number, the reason and the path, such as `dropped="batch 1: outside the scope: tools/project.json"`. Each dropped batch adds one field.

### `--yes`

Applies the mechanical fixes without the question. The flag needs `--fix`.

```sh
pnpm exec better-effect check --fix --yes
```

## check: which presets run

`better-effect check` and `check --fix` choose the lint presets from the files in scope. If no file in scope imports `effect` or `@effect/*`, the run uses `strict`. If one file in scope imports it, the run uses `migrate-from-effect` and `strict` together. The step 1 fixes and the agent step use the same rule.

Scope is the whole project, or the `files` arguments of `check --fix`. A plain file in scope gets `strict` even when another file of the project imports Effect. The `upgrade` command runs its check stage with `migrate-from-effect` only. When the CLI runs the agent step, each check runs in a child process that has no file arguments. The CLI then keeps only the findings of the rules that the presets of the scope turn on.

The comment `// eslint-disable-next-line @better-effect/<rule> -- <reason>` silences a finding of that rule on the next line, and `check --fix` does not apply the fix of that rule there. A disable of a rule of another tool is ignored. `check --fix` never removes a disable comment, also when the comment silences nothing in the run.

The presets that ran are named in three places:

- the text report has one `presets: strict` or `presets: migrate-from-effect, strict` line before the progress line;
- `--format=json` prints one object, `{ "presets": [...], "findings": [...] }`, also when there are no findings;
- the DOGFOOD line of a `check --fix` run with the agent step ends with `presets=strict` or `presets=migrate-from-effect+strict`.

The `N of M files still use Effect` count is the number of files that import Effect, not the number of files that have a finding. `presets=` reports the final check that supplies `left=`; removing the last Effect import can leave `presets=strict`.

The detection reads the files that the lint run covers (`.ts`, `.tsx`, `.mts`, `.cts`, `.js`, `.jsx`, `.mjs`, `.cjs`, no `.d.ts`, no `node_modules`, `dist`, `build`, `out`, `coverage`, `be-migration`, `out-tsc` or `*.be-probe.ts`). It reads `from 'effect'`, `import('effect')`, `require('effect')` and the `effect/*` and `@effect/*` forms. Registry forms such as `npm:effect@4/Schedule` and `jsr:@effect/platform@^4/Http` are also recognized. Limits:

- An Effect import written as text inside a comment or a string literal does not count.
- A file in a skipped folder is not scanned, although the lint run may still read it.
- An import that the pattern cannot see, such as a computed `require`, does not count.

## check: which rules did not run

`check` runs the rules of its presets only. A clean summary does not say that the rules of your own lint configs pass. In the `text` format, `check` and `check --fix` name the rules that your configs turn on and that the presets do not hold:

```text
rules of eslint.config.mjs that check did not run (2): no-var, radix
```

The line names each config file, the count and the sorted rule ids. It is left out when no such rule remains. With the agent step, it stands right before the `DOGFOOD` line. These rules add nothing to the findings, are not fixed and do not change the exit code. The `json` and `agent` formats skip rule discovery and ESLint config execution. They omit this line. The CK-04 check still reads root config files as text in every format.

When the list can be incomplete, a warning comes first:

```text
warning: check does not expand extends or categories in .oxlintrc.json. The list of rules it did not run may be incomplete.
```

A config that cannot be read gives one warning with the cause, for example `warning: check could not read the ESLint config: config is broken`. The rules of the other config are still named.

Which rules are read:

- ESLint: for each file in scope, ESLint finds its config, also in a parent folder, and calculates the rules of the file. Loading a config runs its code, so run `check` in the `text` format only in a workspace that you trust.
- oxlint: only `.oxlintrc.json` in the root folder of the project, as strict JSON. A comment in the file gives a warning. The rules of the top level and of every override are counted together, so a listed rule can apply to other files than the ones in scope.
- `extends` is not expanded, and neither are categories, including the default categories. The warning is left out only when the config has no `extends`, sets `correctness` off and turns on no other category.
- A rule that only a separate check turns on, and that no config of the project declares, is not named.

## check: airlocks and their templates

The generator writes one version line at the top of each airlock that it creates. The line is a `//` comment with the words `better-effect` and `template`, then the id of the template, such as `airlocks/http.ts`, then the version of the CLI that wrote the file. It writes the same line on `src/http-response.ts`. A helper under `src/migrated/` has no such line.

`better-effect check` compares the code of each airlock that has this line with the latest template. A difference is one warning, `be/airlock-differs-from-template`. It names the file, the version it came from and the latest version. The warning does not change the exit code. The file is yours: check never overwrites it with the template.

- The compare ignores the version line, white space between tokens, semicolons (not those in the head of a `for`), commas between items, the kind of quote of a string, a leading `|` of a union, redundant parentheses, the import style and the import extension.
- The compare ignores comments too, also a directive such as `@ts-expect-error`. An edit of a comment alone is not reported.
- A file with no version line is not compared. Delete the line to stop the compare. This also allows `check --fix` to edit the file.
- `check --fix` applies no mechanical fix to an airlock that has the line. The agent step can edit the file.
- `--format=json` and `--format=agent` print no warnings. The file `be-check.jsonl` holds them for every format.

## check --fix: mechanical fixes

Step 1 of `better-effect check --fix` also runs fixes of its own. The await, airlock and `JSON.parse` fixes read only the test files of the project: files under a `test`, `tests` or `__tests__` folder, and files named `*.spec.*` or `*.test.*`. The two assertion fixes, for empty arrays and for returned values, read every TypeScript file in scope. The fix for returned values type-checks each file that holds the word `as`, also when the word stands only in an import alias. The `files` arguments limit the scan.

Each site gets one report line after the `fixed:` lines, in file and line order:

- `check --fix: <file>:<line> <rule>: mechanical (allow-list)` for a site the tool rewrote.
- `check --fix: <file>:<line> <rule>: left for the agent: <suggestion>` for a site the tool did not rewrite. With `--format=agent`, these sites reach the agent step as findings.

With file arguments, step 1 does not apply an edit for a file outside them. Each such file gets one line, in file order, after the `fixed:` lines and before the site lines:

- `check --fix: <file> (<producers>): not selected, so this edit was not applied. Add the file to the file arguments to apply it.`

Step 1 does not apply an edit to a generated airlock that has its version line, also when the file is a file argument. Each such file gets one line, after the "not selected" lines:

- `check --fix: <file> (<producers>): a generated airlock is your file, so this edit was not applied. Make the edit by hand, or delete its version line to allow fixes.`

### Await-free callbacks

The rule is `@typescript-eslint/require-await`. It runs on its own, and a lint header in the file does not hide a site. Only an `async` arrow function is rewritten, and only when it returns one value on the allow-list. The arrow keeps `async`, its parameters, its defaults and its return type, so a throwing default is still a rejection. The body becomes `Promise.resolve(<value>)`, or `Promise.resolve()` when nothing is returned. The promise settles two microtasks later than before.

| Returned value                                                                                 | Example                         |
| ---------------------------------------------------------------------------------------------- | ------------------------------- |
| A literal: number, string, boolean, `null`, `undefined`, bigint, a template with no `${}`      | `async () => 1`                 |
| A `const` of the same file, or a parameter                                                     | `async () => value`             |
| An array or object literal built only from these values (nested, shorthand properties allowed) | `async () => ({ a: 1, value })` |
| No value                                                                                       | `async () => { return; }`       |

Everything else is left for the agent: a call, an imported, `let` or global identifier, a member access, a spread, a computed key, a getter or method, a signed number, an operator, a template with `${}`, a body with more than one statement or a comment, and a function or method that is not an arrow.

### Airlock constructions in tests

The rule is `@better-effect/airlock-at-edges`. A call `airlock({ classify })` or `airlock({ classify: <function> })`, with `airlock` imported from `@better-effect/core`, `@better-effect/kernel` or the source of those packages, becomes `classifyingAirlock(<function>)`. The file gains an import of the `classifyingAirlock` test helper of the kernel package, and the `airlock` import is removed when nothing else uses it.

The helper must be reachable: the file is a test file of the kernel package, or of a package whose `tsconfig.spec.json` references `../kernel/tsconfig.spec.json`. A call with other options, an argument that is not an object literal with one `classify` property, or a file that cannot reach the helper is left for the agent.

### Empty array assertions

The rule is `@typescript-eslint/consistent-type-assertions` for empty array assertions. A variable initializer moves the asserted type to the variable, and a readonly object property uses a named constant before its statement.

Variable initializers accept `T[]`, `readonly T[]`, `Array<T>` and `ReadonlyArray<T>`; property hoists require a readonly array type.

Other empty array assertions are left for the agent, including mutable properties, values in other positions, assertions with a comment inside, unsafe hoists and non-array types. For this fix, non-empty arrays and other assertions are not sites.

### Type assertions that the return type does not need

The lines of this fix name the rule `@typescript-eslint/consistent-type-assertions`. A site is an `as` assertion, other than `as const`, that a function, method or arrow with a written return type returns. It may stand inside parentheses and inside the branches of a conditional expression. The declared type must accept the value without the assertion. An empty array belongs to the section above. An assertion on `JSON.parse` in a test file belongs to the section "Assertions on JSON.parse in tests".

For example, `Array.isArray(inputs) ? (inputs as readonly unknown[]) : undefined` becomes `Array.isArray(inputs) ? inputs : undefined`.

| Site, checked in this order                          | Report line ends with                                                                                                                                  |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| The value has the type `any`                         | left for the agent: the value is `any`, so the assertion is the only type it has: narrow it with a type guard, then remove the assertion               |
| The value is not a plain name or property read       | left for the agent: only a plain name or property read is rewritten: remove the assertion by hand, then run the type check                             |
| A comment sits inside the replaced text              | left for the agent: a comment sits inside the assertion: move the comment, then remove the assertion by hand                                           |
| The declared type is `any`, or there is a type error | left for the agent: the declared return type is `any`, or this file or a file that it imports has a type error: fix that first, then run the fix again |
| Each other site                                      | mechanical (allow-list)                                                                                                                                |

When the next line starts with `(`, `[` or a template literal, the edit ends with `;`, so that the two statements stay apart.

A type error in the file, or in a project file that it imports, stops the edit, also when the error has nothing to do with the site. Install the packages and generate the files before you run the fix.

### Assertions on JSON.parse in tests

The rule is `@typescript-eslint/consistent-type-assertions` for a type assertion directly on `JSON.parse(...)` in a test file. The tool never rewrites the site. It is left for the agent: declare the result as `unknown`, and check its shape with a type guard before use. A chain such as `as unknown as T` is one line, and a call on a local variable named `JSON` is not a site.

## upgrade: project benches

The benchmark step of `upgrade` also runs the project's own `*.bench.ts`, `*.bench.mts` and `*.bench.cts` files that use a tinybench `Bench`. It uses the tinybench of the project. This step runs your code, so a side effect of a bench happens in each round. `--no-bench` switches it off with the rest of the benchmark.

Each file runs 5 rounds on the tree before the migration and 5 rounds on the migrated tree, in turns, each round in a new process. When the variation of a task is above 5 %, the file runs again at most twice, so one file can run up to 30 times. A task that still varies is marked `noisy`.

The section `## Project benches` of `report.md` shows the median time, the variation and the ratio (after divided by before) of each task. `harness.json` holds the same data. The terminal prints one line with the counts. No gate and no exit code reads the result.

A file or a folder that is `not measured` is named with the side and the reason. This is the result for a file that fails, for example a Vitest `bench` file or a project without tinybench, for a file whose task names change between runs, and for a folder or a path that cannot be read.

Limits:

- Bench files in a folder with a dot in its name, or in `node_modules`, `dist`, `build`, `out`, `coverage` or `be-migration`, are left out with no message.
- `*.bench.tsx` and `*.bench.js` files are left out.
- A link that leads out of the tree, or into a folder that is left out, is left out with no message.
- A folder that a link leads to is searched once, and its files are named by the path of the folder, not of the link.
- Node runs each file with type stripping. A file with an import without an extension, or with syntax that needs a transform, is not measured.
- There is no timeout. A bench that never ends blocks the step.
