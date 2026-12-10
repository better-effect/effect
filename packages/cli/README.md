# cli

better-effect: deterministic Effect to better-effect migration CLI.

Status: skeleton — no public API yet.

## Entry points

| Import path | Contents |
| ----------- | -------- |
| `cli`       | (empty)  |

## check --fix: mechanical fixes

Step 1 of `better-effect check --fix` also reads the test files of the project: files under a `test`, `tests` or `__tests__` folder, and files named `*.spec.*` or `*.test.*`. Other files are not scanned. A project with no test file starts no extra analysis. The `files` arguments limit the scan.

Each site gets one report line after the `fixed:` lines, in file and line order:

- `check --fix: <file>:<line> <rule>: mechanical (allow-list)` for a site the tool rewrote.
- `check --fix: <file>:<line> <rule>: left for the agent: <suggestion>` for a site the tool did not rewrite. With `--agent`, these sites reach the agent step as findings.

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
