# cli

Migrate Effect code, then verify the migrated tree.

## Usage

```text
Usage: better-effect <command> [options]

Commands:
  upgrade   migrate Effect code to better-effect
              [--only <glob>] [--no-bench] [--report-dir <dir>]
  check     verify a migrated tree
              [--format=text|json|agent] [--batch-size <n>] [--fix [--yes]]

Options:
  --help    show this text
```

The upgrade command migrates Effect code and writes a migration report.

The check command verifies a migrated tree.

## check: which presets run

`better-effect check` and `check --fix` choose the lint presets from the files in scope. If no file in scope imports `effect` or `@effect/*`, the run uses `strict`. If one file in scope imports it, the run uses `migrate-from-effect` and `strict` together. The step 1 fixes and the agent step use the same rule.

Scope is the whole project, or the `files` arguments of `check --fix`. A plain file in scope gets `strict` even when another file of the project imports Effect. The `upgrade` command runs its check stage with `migrate-from-effect` only. When the CLI runs the agent step, each check runs in a child process that has no file arguments. The CLI then keeps only the findings of the rules that the presets of the scope turn on, so the agent step and the final run use the same presets.

The comment `// eslint-disable-next-line @better-effect/<rule> -- <reason>` silences a finding of that rule on the next line, and `check --fix` does not apply the fix of that rule there. A disable of a rule of another tool is ignored. `check --fix` never removes a disable comment, also when the comment silences nothing in the run.

The presets that ran are named in three places:

- the text report has one `presets: strict` or `presets: migrate-from-effect, strict` line before the progress line;
- `--format=json` prints one object, `{ "presets": [...], "findings": [...] }`, also when there are no findings;
- the DOGFOOD line of `--fix --format=agent` ends with `presets=strict` or `presets=migrate-from-effect+strict`.

The `N of M files still use Effect` count is the number of files that import Effect, not the number of files that have a finding.

The detection reads the files that the lint run covers (`.ts`, `.tsx`, `.mts`, `.cts`, `.js`, `.jsx`, `.mjs`, `.cjs`, no `.d.ts`, no `node_modules`, `dist`, `build`, `out`, `coverage` or `be-migration`). It reads `from 'effect'`, `import('effect')`, `require('effect')` and the `effect/*` and `@effect/*` forms. Limits:

- A complete `import ... from 'effect'` inside a comment counts.
- A file in a skipped folder is not scanned, although the lint run may still read it.
- An import that the pattern cannot see, such as a computed `require`, does not count.

## check --fix: mechanical fixes

Step 1 of `better-effect check --fix` also reads the test files of the project: files under a `test`, `tests` or `__tests__` folder, and files named `*.spec.*` or `*.test.*`. Other files are not scanned. A project with no test file starts no extra analysis. The `files` arguments limit the scan.

Each site gets one report line after the `fixed:` lines, in file and line order:

- `check --fix: <file>:<line> <rule>: mechanical (allow-list)` for a site the tool rewrote.
- `check --fix: <file>:<line> <rule>: left for the agent: <suggestion>` for a site the tool did not rewrite. With `--format=agent`, these sites reach the agent step as findings.

With file arguments, step 1 does not apply an edit for a file outside them. Each such file gets one line, in file order, after the `fixed:` lines and before the site lines:

- `check --fix: <file> (<producers>): not selected, so this edit was not applied. Add the file to the file arguments to apply it.`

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

### Wrong arguments in tests

The rule is `@typescript-eslint/consistent-type-assertions`. In test files, a direct call or constructor argument asserted as `never` (`value as never` or `<never>value`) is a site. `[] as never` stays with **Empty array assertions**. The tool removes another cast only when a TypeScript check proves the argument is the sole source of the new error and the directive preserves the file's existing errors. It adds one `@ts-expect-error` above the argument. Casts it cannot prove safe are left for the agent with a reason.

### Repeated schema calls in tests

The rule is `@better-effect/suggest-extract`. From the third call onward, a repeated member chain imported from `zod`, `zod/mini`, `zod/v4`, `zod/v4-mini` or `valibot` can move into `test/airlocks/<file>-schemas.ts`. Only plain top-level `const` initializers move. The tool type-checks the test file and new module together; a value that depends on a file-local name, a target that exists or is outside the selected files, or a move that changes type errors is left for the agent with a reason.

Step 1 can create the new module's `airlocks/` folder when it does not exist.

### Empty array assertions

The rule is `@typescript-eslint/consistent-type-assertions` for empty array assertions. A variable initializer moves the asserted type to the variable, and a readonly object property uses a named constant before its statement.

Variable initializers accept `T[]`, `readonly T[]`, `Array<T>` and `ReadonlyArray<T>`; property hoists require a readonly array type.

Other empty array assertions are left for the agent, including mutable properties, values in other positions, assertions with a comment inside, unsafe hoists and non-array types. Non-empty arrays and other assertions are not sites.
