# Conversion bundle C14-effect-cli-01 (C14-effect-cli-01 (R6 ledger fixes 29 Nov))


---
<!-- file: api/packages/effect/cli/Argument.md -->

# packages/effect/cli/Argument → better-effect
Upstream purpose: Describes positional command-line arguments: typed constructors (string, number, date, path, file contents, choice), plus combinators for optionality, defaults, repetition, validation, fallbacks to config or prompts, and help metadata.
Module disposition: out-of-scope → positional entries in the CLI library's argument definition; conversion and validation through a Standard Schema validator with `decode(schema)(input)` from `@better-effect/schema`
Package fate: see package summary (cli/index)

## Exports (34)
| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Argument` | interface | `out-of-scope` | `{ type: "positional", description: "Input file", required: true }` (citty `PositionalArgDef`) | A plain object in `args`, not a parser value |
| `String` | const | `out-of-scope` | `args: { name: { type: "positional", required: true } }` → `args.name: string` | Plain strings are what a CLI library gives you: a positional entry |
| `Int` | const | `package` | `const n = await use(decode(z.pipe(z.pipe(z.pipe(z.unknown(), z.transform(Number)), z.number()), z.int()))(args.count))` | argv is strings; the schema does the conversion (`@better-effect/schema`) |
| `File` | const | `platform` | `const s = await stat(args.file); if (!s.isFile()) return fail(new NotAFile({ path }))` | `stat` from `node:fs/promises`; wrap in `airlock` to type ENOENT |
| `Directory` | const | `platform` | `const s = await stat(args.dir); if (!s.isDirectory()) return fail(new NotADirectory({ path }))` | Same check, other predicate |
| `Finite` | const | `package` | `const ratio = await use(decode(z.pipe(z.pipe(z.unknown(), z.transform(Number)), z.number()))(args.ratio))` | Same, without the integer check |
| `Date` | const | `package` | `const since = await use(decode(z.pipe(z.pipe(z.unknown(), z.transform((x) => new Date(x as string | number))), z.date()))(args.since))` | ISO string in, `Date` out; use `Temporal.Instant.from` in app code if you prefer (C-03) Node 24 (C-02; floor is Node ≥ 24, DL-36): no native `Temporal`; use ms numbers and `Date`, or opt in to `temporal-polyfill`. |
| `Literals` | const | `package` | `const env = await use(decode(z.enum(["dev", "prod"]))(args.env))` | citty's `enum` type is for flags; a positional choice goes through the schema |
| `Path` | const | `platform` | `const p = path.resolve(args.target)` (`node:path`); add `await access(p)` when it must exist | No path service (DL-03) |
| `Redacted` | const | `package` | `const token = redacted(args.token)` from `@better-effect/config` | Existing `redacted`/`reveal` proposal. A secret as a positional lands in shell history; prefer an env var |
| `FileText` | const | `platform` | `const text = await readFile(args.file, "utf8")` | `node:fs/promises`; `airlock` when the failure should be typed |
| `FileParse` | const | `platform` | `const data = JSON.parse(await readFile(args.file, "utf8"))` | For YAML or TOML call that format's parser on the same string |
| `FileSchema` | const | `package` | `const cfg = await use(decode(schema)(JSON.parse(await readFile(args.file, "utf8"))))` | Read, parse, then `decode(schema)(input)` from `@better-effect/schema` |
| `Never` | const | `not-needed` | Leave the entry out of `args` | An input that can never parse is an input you do not declare |
| `optional` | const | `out-of-scope` | `{ type: "positional", required: false }` → `string \| undefined` | `undefined` instead of `Option` (G1: no Option) |
| `withDescription` | const | `out-of-scope` | `{ type: "positional", description: "Port to listen on" }` | A field, not a combinator |
| `withDefault` | const | `out-of-scope` | `{ type: "positional", default: "." }` | Or `args.port ?? "3000"` at the use site |
| `withFallbackConfig` | const | `package` | `const region = args.region ?? (await use(loadConfig)).region` | `loadConfig = config(schema, source)` from `@better-effect/config`; or spread flags over the source: `config(schema, { ...process.env, ...flags })` |
| `withFallbackPrompt` | const | `out-of-scope` | `const name = args.name ?? await use(ask(() => text({ message: "Name?" })))` | `text` from `@clack/prompts`; `ask` is your `airlock` wrapper that maps cancel to a typed failure. Check `process.stdin.isTTY` first |
| `variadic` | const | `out-of-scope` | `args._` (all remaining positionals) in citty; `.argument("<files...>")` in commander | Library feature |
| `map` | const | `platform` | `const port = Number(args.port)` | A plain expression on the parsed value |
| `mapEffect` | const | `core` | `const user = await use(findUser(args.id))` | Effectful refinement is the first lines of the handler op |
| `mapTryCatch` | const | `core` | `try { url = new URL(args.url) } catch { return fail(new BadInput({ name: "url" })) }` | Native `try`/`catch`, typed failure via `fail` |
| `atLeast` | const | `package` | `const files = await use(decode(z.array(z.string()).check(z.minLength(1)))(args._))` | Repeat bounds are an array-length rule in the schema |
| `atMost` | const | `package` | `decode(z.array(z.string()).check(z.maxLength(3)))(args._)` | Same |
| `between` | const | `package` | `decode(z.array(z.string()).check(z.minLength(1), z.maxLength(3)))(args._)` | Same |
| `withSchema` | const | `package` | `const port = await use(decode(z.pipe(z.pipe(z.pipe(z.unknown(), z.transform(Number)), z.number()), z.int()).check(z.gte(1), z.lte(65535)))(args.port))` | `decode(schema)(input)` from `@better-effect/schema`; any Standard Schema validator (Q-RB-01 for the exact shape) |
| `ChoiceWithValue` | const | `platform` | `const level = { quiet: 0, loud: 2 }[await use(decode(z.enum(["quiet", "loud"]))(args.level))]` | A lookup in an object literal after the choice is parsed |
| `withMetavar` | const | `out-of-scope` | `{ type: "positional", valueHint: "PORT" }` | Shown in the usage line |
| `filter` | const | `core` | `if (port < 1024) return fail(new BadInput({ message: "port must be ≥ 1024" }))` | An `if` in the handler; or `z.refine()` in the schema |
| `filterMap` | const | `core` | `const n = parseLevel(args.level); if (n === undefined) return fail(new BadInput({ message: "unknown level" }))` | Return `undefined` for "no", check, continue |
| `orElse` | const | `platform` | `const source = args.file ?? args.url` | `??` between two optional inputs |
| `orElseResult` | const | `platform` | `const src = args.file ? { from: "file", value: args.file } as const : { from: "url", value: args.url } as const` | A small discriminated union says which one matched |
| `annotate` | const | `not-needed` | `const meta = { port: { group: "network" } }` next to the arg definitions | Arg definitions are plain objects; your own metadata is a plain record, no context keys |

## You already have this
A combinator algebra for "the third word on the command line".

**Built into the language or runtime (`platform`, 9)**

- `Argument.File` → `const s = await stat(args.file); if (!s.isFile()) return fail(new NotAFile({ path }))`
- `Argument.Directory` → `const s = await stat(args.dir); if (!s.isDirectory()) return fail(new NotADirectory({ path }))`
- `Argument.Path` → `const p = path.resolve(args.target)` (`node:path`); add `await access(p)` when it must exist
- `Argument.FileText` → `const text = await readFile(args.file, "utf8")`
- `Argument.FileParse` → `const data = JSON.parse(await readFile(args.file, "utf8"))`
- `Argument.map` → `const port = Number(args.port)`
- `Argument.ChoiceWithValue` → `const level = { quiet: 0, loud: 2 }[await use(decode(z.enum(["quiet", "loud"]))(args.level))]`
- `Argument.orElse` → `const source = args.file ?? args.url`
- `Argument.orElseResult` → `const src = args.file ? { from: "file", value: args.file } as const : { from: "url", value: args.url } as const`

**Provided by a `@better-effect/*` package (`package`, 11)**

- `Argument.Int` → `const n = await use(decode(z.pipe(z.pipe(z.pipe(z.unknown(), z.transform(Number)), z.number()), z.int()))(args.count))`
- `Argument.Finite` → `const ratio = await use(decode(z.pipe(z.pipe(z.unknown(), z.transform(Number)), z.number()))(args.ratio))`
- `Argument.Date` → `const since = await use(decode(z.pipe(z.pipe(z.unknown(), z.transform((x) => new Date(x as string | number))), z.date()))(args.since))`
- `Argument.Literals` → `const env = await use(decode(z.enum(["dev", "prod"]))(args.env))`
- `Argument.Redacted` → `const token = redacted(args.token)` from `@better-effect/config`
- `Argument.FileSchema` → `const cfg = await use(decode(schema)(JSON.parse(await readFile(args.file, "utf8"))))`
- `Argument.withFallbackConfig` → `const region = args.region ?? (await use(loadConfig)).region`
- `Argument.atLeast` → `const files = await use(decode(z.array(z.string()).check(z.minLength(1)))(args._))`
- `Argument.atMost` → `decode(z.array(z.string()).check(z.maxLength(3)))(args._)`
- `Argument.between` → `decode(z.array(z.string()).check(z.minLength(1), z.maxLength(3)))(args._)`
- `Argument.withSchema` → `const port = await use(decode(z.pipe(z.pipe(z.pipe(z.unknown(), z.transform(Number)), z.number()), z.int()).check(z.gte(1), z.lte(65535)))(args.port))`

**Provided by `@better-effect/core` (`core`, 4)**

- `Argument.mapEffect` → `const user = await use(findUser(args.id))`
- `Argument.mapTryCatch` → `try { url = new URL(args.url) } catch { return fail(new BadInput({ name: "url" })) }`
- `Argument.filter` → `if (port < 1024) return fail(new BadInput({ message: "port must be ≥ 1024" }))`
- `Argument.filterMap` → `const n = parseLevel(args.level); if (n === undefined) return fail(new BadInput({ message: "unknown level" }))`

**Not ours to ship; this is what you use (`out-of-scope`, 8)**

- `Argument.Argument` → `{ type: "positional", description: "Input file", required: true }` (citty `PositionalArgDef`)
- `Argument.String` → `args: { name: { type: "positional", required: true } }` → `args.name: string`
- `Argument.optional` → `{ type: "positional", required: false }` → `string | undefined`
- `Argument.withDescription` → `{ type: "positional", description: "Port to listen on" }`
- `Argument.withDefault` → `{ type: "positional", default: "." }`
- `Argument.withFallbackPrompt` → `const name = args.name ?? await use(ask(() => text({ message: "Name?" })))`
- `Argument.variadic` → `args._` (all remaining positionals) in citty; `.argument("<files...>")` in commander
- `Argument.withMetavar` → `{ type: "positional", valueHint: "PORT" }`

**The concept is gone; this is what you write instead (`not-needed`, 2)**

- `Argument.Never` → Leave the entry out of `args`
- `Argument.annotate` → `const meta = { port: { group: "network" } }` next to the arg definitions

## Use these instead
Pick one per job; none of them needs a runtime.

- Nothing to install for the basics: `parseArgs({ allowPositionals: true })` from `node:util` returns `positionals: string[]`.
- [`citty`](https://www.npmjs.com/package/citty): typed command trees, flags and positionals from plain objects. Fits because handlers are plain `async` functions, so a handler is one `runMain(op, deps)` call; no runtime of its own.
- [`commander`](https://www.npmjs.com/package/commander): the long-standing full-featured CLI parser (variadics, custom parsers, hooks, help). Fits because MIT, no dependencies, async actions; nothing about it knows or cares what runs inside.
- [`zod`](https://www.npmjs.com/package/zod): Standard Schema validator for turning argv strings into typed values. Fits because used through `decode(schema)(input)` from `@better-effect/schema`; any Standard Schema library works.

## Notes and gaps
- better-effect has no argument-parser type. The CLI library turns argv into strings; a schema turns strings into values; the handler op does anything effectful. Three small steps instead of one combinator chain.
- Snippets use `v` as a stand-in for the project's Standard Schema validator (valibot spelling), and citty's `args` object for declarations. commander equivalents are named where citty lacks the feature (variadic positionals with bounds, optional-value flags).
- File-reading constructors (`FileText`, `FileParse`, `FileSchema`) mix parsing with I/O. In better-effect the I/O happens in the handler op, where it can be cancelled through `signal` and typed with `airlock`.

---
<!-- file: api/packages/effect/cli/CliConfig.md -->

# packages/effect/cli/CliConfig → better-effect
Upstream purpose: A context reference holding settings shared by the CLI parser, help renderer and runner; at present the list of built-in global flags that are active.
Module disposition: out-of-scope → the options object you pass to the CLI library when you create the program; no ambient configuration
Package fate: see package summary (cli/index)

## Exports (5)
| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `CliConfig` | class | `not-needed` | `runCli(main, { rawArgs: process.argv.slice(2) })`: settings are call arguments | No context references (CC-03); `runCli` is citty's `runMain` under an alias |
| `CliConfig` | namespace | `not-needed` | `RunMainOptions` from citty | Type-level companion → the library's options type |
| `defaults` | const | `out-of-scope` | citty: `--help` and `--version` are on by default (`meta.version` enables the latter); commander: `.helpOption()` / `.version()` | Library defaults |
| `make` | const | `out-of-scope` | `new Command().helpOption("-h, --help").version("1.2.3")` in commander | Chosen at construction |
| `layer` | const | `not-needed` | Nothing to provide: pass the options where you start the CLI | No layers; wiring is `@better-effect/wire` and it has nothing to wire here |

## You already have this
Configuration for the thing that parses your configuration flags.

**Not ours to ship; this is what you use (`out-of-scope`, 2)**

- `CliConfig.defaults` → citty: `--help` and `--version` are on by default (`meta.version` enables the latter); commander: `.helpOption()` / `.version()`
- `CliConfig.make` → `new Command().helpOption("-h, --help").version("1.2.3")` in commander

**The concept is gone; this is what you write instead (`not-needed`, 3)**

- `CliConfig.CliConfig` → `runCli(main, { rawArgs: process.argv.slice(2) })`: settings are call arguments
- `CliConfig.CliConfig` → `RunMainOptions` from citty
- `CliConfig.layer` → Nothing to provide: pass the options where you start the CLI

## Use these instead
Pick one per job; none of them needs a runtime.

- Nothing to install for the basics: `parseArgs({ strict: true, allowNegative: true })` from `node:util` takes its settings as arguments.
- [`citty`](https://www.npmjs.com/package/citty): typed command trees, flags and positionals from plain objects. Fits because handlers are plain `async` functions, so a handler is one `runMain(op, deps)` call; no runtime of its own.
- [`commander`](https://www.npmjs.com/package/commander): the long-standing full-featured CLI parser (variadics, custom parsers, hooks, help). Fits because MIT, no dependencies, async actions; nothing about it knows or cares what runs inside.

## Notes and gaps
- Which built-in flags exist is a property of the CLI library call, visible at the entry point. Nothing ambient to override.

---
<!-- file: api/packages/effect/cli/CliError.md -->

# packages/effect/cli/CliError → better-effect
Upstream purpose: The error vocabulary of the CLI parser and runner: tagged errors for unknown or duplicate options, missing or unexpected inputs, invalid values, unknown subcommands, custom validation failures, a wrapper for handler failures, a request to show help, and an annotation that gives any error a user-facing message.
Module disposition: out-of-scope → the CLI library reports usage errors itself (message, usage, exit code); errors of your own rules are `NamedError` failures from `@better-effect/core`, mapped to an exit code by `runMain` from the process-main recipe (`airlocks/main.ts`)
Package fate: see package summary (cli/index)

## Exports (17)
| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `isCliError` | const | `out-of-scope` | `err instanceof CommanderError` (commander with `.exitOverride()`); `err.code?.startsWith("ERR_PARSE_ARGS_")` for `node:util` | Library error class |
| `userMessage` | type | `open` | Q-C11-04 (same question). Today: `class DeployFailed extends NamedError("DeployFailed")<{ message: string }> {}` | Should `runMain`'s reporter read a conventional user-facing message field from `NamedError` errors? |
| `userMessage` | const | `open` | Q-C11-04. Today: the `message` field of your `NamedError` error | Same question; no symbol or special key today |
| `getUserMessage` | const | `open` | Q-C11-04. Today: `outcome.kind === "failure" ? outcome.error.message : "internal error"` on the `settle` shape | Same question |
| `CliError` | type | `out-of-scope` | `CommanderError` (fields `code`, `exitCode`, `message`) | The library's single error class with a `code` string |
| `UnrecognizedOption` | class | `out-of-scope` | `err.code === "commander.unknownOption"`; `node:util`: `"ERR_PARSE_ARGS_UNKNOWN_OPTION"` | commander also prints a "did you mean" suggestion |
| `DuplicateOption` | class | `out-of-scope` | commander throws at definition time when two options conflict | A programming error, found when the program starts |
| `MissingOption` | class | `out-of-scope` | `err.code === "commander.missingMandatoryOptionValue"` for `.requiredOption(…)` |  |
| `MissingArgument` | class | `out-of-scope` | `err.code === "commander.missingArgument"` |  |
| `UnexpectedArgument` | class | `out-of-scope` | `err.code === "commander.excessArguments"` | `node:util`: `"ERR_PARSE_ARGS_UNEXPECTED_POSITIONAL"` |
| `InvalidValue` | class | `package` | `ParseError` from `@better-effect/schema` (carries the validator's issues); commander: `throw new InvalidArgumentError("not a number")` in a custom parser | Conversion failures come from the schema |
| `UnknownSubcommand` | class | `out-of-scope` | `err.code === "commander.unknownCommand"` | Suggestions included by the library |
| `ValidationError` | class | `core` | `class BadInput extends NamedError("BadInput")<{ message: string }> {}` then `return fail(new BadInput({ message: "--from must be before --to" }))` | Your rule, your tagged error (CC-01) |
| `UserError` | class | `not-needed` | Nothing to wrap: the handler op's declared `E` is the error set | Handler failures are not folded into the parser's error type |
| `NonShowHelpErrors` | const | `not-needed` | No schema of parser errors; if you serialise one: `{ code: err.code, message: err.message }` | Parser errors are printed, not transported |
| `NonShowHelpErrors` | type | `not-needed` | `CommanderError` | Type side of the same |
| `ShowHelp` | class | `out-of-scope` | `await showUsage(cmd)` (citty) or `program.help()` (commander) | Help is a function call, not an error value travelling up the error channel |

## You already have this
Ten ways to say "that's not how you call this program".

**Provided by a `@better-effect/*` package (`package`, 1)**

- `CliError.InvalidValue` → `ParseError` from `@better-effect/schema` (carries the validator's issues); commander: `throw new InvalidArgumentError("not a number")` in a custom parser

**Provided by `@better-effect/core` (`core`, 1)**

- `CliError.ValidationError` → `class BadInput extends NamedError("BadInput")<{ message: string }> {}` then `return fail(new BadInput({ message: "--from must be before --to" }))`

**Not ours to ship; this is what you use (`out-of-scope`, 9)**

- `CliError.isCliError` → `err instanceof CommanderError` (commander with `.exitOverride()`); `err.code?.startsWith("ERR_PARSE_ARGS_")` for `node:util`
- `CliError.CliError` → `CommanderError` (fields `code`, `exitCode`, `message`)
- `CliError.UnrecognizedOption` → `err.code === "commander.unknownOption"`; `node:util`: `"ERR_PARSE_ARGS_UNKNOWN_OPTION"`
- `CliError.DuplicateOption` → commander throws at definition time when two options conflict
- `CliError.MissingOption` → `err.code === "commander.missingMandatoryOptionValue"` for `.requiredOption(…)`
- `CliError.MissingArgument` → `err.code === "commander.missingArgument"`
- `CliError.UnexpectedArgument` → `err.code === "commander.excessArguments"`
- `CliError.UnknownSubcommand` → `err.code === "commander.unknownCommand"`
- `CliError.ShowHelp` → `await showUsage(cmd)` (citty) or `program.help()` (commander)

**The concept is gone; this is what you write instead (`not-needed`, 3)**

- `CliError.UserError` → Nothing to wrap: the handler op's declared `E` is the error set
- `CliError.NonShowHelpErrors` → No schema of parser errors; if you serialise one: `{ code: err.code, message: err.message }`
- `CliError.NonShowHelpErrors` → `CommanderError`

**Undecided; what you write today (`open`, 3)**

- `CliError.userMessage` → Q-C11-04 (same question). Today: `class DeployFailed extends NamedError("DeployFailed")<{ message: string }> {}`
- `CliError.userMessage` → Q-C11-04. Today: the `message` field of your `NamedError` error
- `CliError.getUserMessage` → Q-C11-04. Today: `outcome.kind === "failure" ? outcome.error.message : "internal error"` on the `settle` shape

## Use these instead
Pick one per job; none of them needs a runtime.

- Nothing to install for the basics: `parseArgs` from `node:util` throws `TypeError`s with `code` such as `"ERR_PARSE_ARGS_UNKNOWN_OPTION"`.
- [`commander`](https://www.npmjs.com/package/commander): the long-standing full-featured CLI parser (variadics, custom parsers, hooks, help). Fits because MIT, no dependencies, async actions; nothing about it knows or cares what runs inside.
- [`citty`](https://www.npmjs.com/package/citty): typed command trees, flags and positionals from plain objects. Fits because handlers are plain `async` functions, so a handler is one `runMain(op, deps)` call; no runtime of its own.
- [`fastest-levenshtein`](https://www.npmjs.com/package/fastest-levenshtein): edit distance for "did you mean …?" suggestions. Fits because one pure function; only needed if your CLI library has no suggestions.

## Notes and gaps
- Usage errors belong to the CLI library: it prints the message and usage and sets a non-zero exit code before any better-effect code runs. The handler only sees input that parsed.
- Failures inside the handler are the op's declared tagged errors. `runMain(op, deps, { exitCode })` maps the `settle` outcome to a process exit code (existing proposal, the process-main recipe (`airlocks/main.ts`)).
- The user-facing message annotation overlaps with the open question about what `runMain`'s default reporter prints (Q-C11-04); it is recorded there rather than as a new question.

---
<!-- file: api/packages/effect/cli/CliOutput.md -->

# packages/effect/cli/CliOutput → better-effect
Upstream purpose: Rendering of the CLI's own output: a formatter service that turns help documents, errors and version info into text (with optional colour), a presenter service that decides where that text goes, layers to replace either, and a helper measuring the terminal width of a string.
Module disposition: out-of-scope → the CLI library's help configuration and output hooks; `styleText` from `node:util` for colour; a string-width library for column maths
Package fate: see package summary (cli/index)

## Exports (10)
| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Formatter` | interface | `out-of-scope` | `program.configureHelp({ helpWidth: 100, sortSubcommands: true })` in commander; `renderUsage(cmd)` in citty returns the string | Library help renderer |
| `Presenter` | interface | `out-of-scope` | `program.configureOutput({ writeOut: (s) => io.out(s), writeErr: (s) => io.err(s) })` | Where output goes is two callbacks |
| `Presenter` | namespace | `not-needed` | The callback parameter types of `configureOutput` | Type-level companion (event types) |
| `Formatter` | const | `not-needed` | The help options object you pass to the library | No service keys (CC-03) |
| `defaultPresenter` | const | `out-of-scope` | The library default: usage to stdout, errors to stderr | Nothing to construct |
| `Presenter` | const | `not-needed` | The `configureOutput` callbacks; in tests pass ones that push into an array | No service keys |
| `layer` | const | `not-needed` | `program.configureHelp({ … })` at the entry point | No layers |
| `layerPresenter` | const | `not-needed` | `program.configureOutput({ … })` at the entry point | No layers |
| `defaultFormatter` | const | `out-of-scope` | `program.configureHelp({ styleTitle: (s) => styleText("bold", s) })`; colour off: `program.configureOutput({ getOutHasColors: () => false })` | `styleText` from `node:util` |
| `displayWidth` | const | `out-of-scope` | `stringWidth(s)` from `string-width` | Unicode width tables are a library's job; ASCII-only code can use `s.length` |

## You already have this
Two services and two layers standing between you and `console.log(usage)`.

**Not ours to ship; this is what you use (`out-of-scope`, 5)**

- `CliOutput.Formatter` → `program.configureHelp({ helpWidth: 100, sortSubcommands: true })` in commander; `renderUsage(cmd)` in citty returns the string
- `CliOutput.Presenter` → `program.configureOutput({ writeOut: (s) => io.out(s), writeErr: (s) => io.err(s) })`
- `CliOutput.defaultPresenter` → The library default: usage to stdout, errors to stderr
- `CliOutput.defaultFormatter` → `program.configureHelp({ styleTitle: (s) => styleText("bold", s) })`; colour off: `program.configureOutput({ getOutHasColors: () => false })`
- `CliOutput.displayWidth` → `stringWidth(s)` from `string-width`

**The concept is gone; this is what you write instead (`not-needed`, 5)**

- `CliOutput.Presenter` → The callback parameter types of `configureOutput`
- `CliOutput.Formatter` → The help options object you pass to the library
- `CliOutput.Presenter` → The `configureOutput` callbacks; in tests pass ones that push into an array
- `CliOutput.layer` → `program.configureHelp({ … })` at the entry point
- `CliOutput.layerPresenter` → `program.configureOutput({ … })` at the entry point

## Use these instead
Pick one per job; none of them needs a runtime.

- Nothing to install for the basics: `styleText("red", msg)` from `node:util` (honours `NO_COLOR`), `process.stdout.columns`.
- [`commander`](https://www.npmjs.com/package/commander): the long-standing full-featured CLI parser (variadics, custom parsers, hooks, help). Fits because MIT, no dependencies, async actions; nothing about it knows or cares what runs inside.
- [`string-width`](https://www.npmjs.com/package/string-width): number of terminal columns a string occupies (wide characters, emoji, ANSI codes). Fits because a pure function; nothing to wire.
- [`picocolors`](https://www.npmjs.com/package/picocolors): tiny ANSI colour helpers. Fits because optional: `styleText` from `node:util` already covers most uses.

## Notes and gaps
- Help rendering stays inside the CLI library. To capture output in tests, give the library output callbacks that write to an array, the same way a fake logger port works (CC-03).

---
<!-- file: api/packages/effect/cli/Command.md -->

# packages/effect/cli/Command → better-effect
Upstream purpose: The centre of the CLI package: a command value with a name, typed flags and arguments, a handler effect, subcommands, shared and global flags, descriptions, aliases, examples and annotations; ways to give the handler its services; an interactive wizard; and runners that parse argv, dispatch and render errors.
Module disposition: out-of-scope → a command definition in a CLI library whose handler calls `runMain(op, deps)` from the process-main recipe (`airlocks/main.ts`) (or `run(op, deps)` from `@better-effect/core`); deps are built with `@better-effect/wire` at the entry point
Package fate: see package summary (cli/index)

## Exports (28)
| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Command` | interface | `out-of-scope` | `defineCommand({ meta: { name: "deploy" }, args: { … }, run: ({ args }) => … })` (citty `CommandDef`) | A plain definition object |
| `Command` | namespace | `not-needed` | `CommandDef<typeof args>`, `ParsedArgs<typeof args>` from citty | Type-level helpers → library types |
| `Environment` | type | `not-needed` | Nothing to declare: the library reads `process.argv` and writes to `process.stdout` itself | No service environment for parsing |
| `Error` | type | `core` | `ErrorOf<typeof deployOp>` (N-C08-03) | The handler's error set is the op's declared `E` |
| `Services` | type | `core` | `Parameters<typeof deployOp>[0]`-style: the op's declared deps type, e.g. `type DeployDeps = { aws: Aws; log: Log }` | Deps are a named type you wrote (DL-02) |
| `CommandContext` | interface | `platform` | Pass parent values down as arguments: `run: ({ args }) => runMain(migrate({ ...globalOpts, ...args }), deps)`; commander: `cmd.optsWithGlobals()` | No per-command service; parent flags are ordinary data |
| `ParsedTokens` | interface | `out-of-scope` | `ctx.rawArgs` and `ctx.args` in citty; `{ values, positionals, tokens }` from `parseArgs({ tokens: true })` | `node:util` can return the token list |
| `isCommand` | const | `not-needed` | `typeof x === "object" && x !== null && "run" in x` | Rarely needed |
| `make` | const | `out-of-scope` | `const deploy = defineCommand({ meta: { name: "deploy" }, args: { env: { type: "enum", options: ["staging", "prod"], required: true } }, run: ({ args }) => runMain(deployOp(args), deps) })` | `runMain` from the process-main recipe (`airlocks/main.ts`) |
| `withHandler` | const | `out-of-scope` | The `run` field of the definition | A field, not a combinator |
| `validate` | const | `core` | `if (args.from > args.to) return fail(new BadInput({ message: "--from must be before --to" }))` at the top of the handler op | Cross-field rules are the first lines of the op, or a `.refine` on one object schema |
| `withSubcommands` | const | `out-of-scope` | `defineCommand({ meta, subCommands: { deploy, rollback, db: () => import("./db.ts").then((m) => m.default) } })` | Lazy subcommands by returning a promise |
| `withSharedFlags` | const | `platform` | `const shared = { verbose: { type: "boolean" } } as const` then `args: { ...shared, env: { … } }` in each subcommand | Object spread shares flag definitions |
| `withGlobalFlags` | const | `out-of-scope` | `program.option("--profile <name>")` on the root in commander, read with `cmd.optsWithGlobals()` | Or the same spread as shared flags |
| `withDescription` | const | `out-of-scope` | `meta: { name: "deploy", description: "Deploy the app" }` | A field |
| `withShortDescription` | const | `out-of-scope` | `.summary("Deploy")` next to `.description(…)` in commander | citty has one description field |
| `withAlias` | const | `out-of-scope` | `meta: { name: "deploy", alias: "d" }` | A field |
| `unlisted` | const | `out-of-scope` | `meta: { hidden: true }` | A field |
| `annotate` | const | `not-needed` | `const owners = new Map([[deploy, "platform-team"]])`, or an extra field on your own wrapper object | No context-keyed annotations; metadata is plain data |
| `annotateMerge` | const | `not-needed` | `Object.assign(meta, extra)` on your own metadata record | Same |
| `withExamples` | const | `out-of-scope` | `program.addHelpText("after", "\nExamples:\n  $ app deploy --env prod")` in commander | Text appended to help |
| `provide` | const | `package` | `const deps = await wire({ aws: () => makeAws(), log: () => makeLog() })` at the entry point, then `runMain(op, deps)` in the handler | `@better-effect/wire` builds deps once; no layer attached to a command |
| `provideSync` | const | `platform` | `runMain(op, { ...deps, clock: fixedClock })` | Object spread |
| `provideEffect` | const | `core` | `const db = await use(connect(args.url)); return use(migrate({ db }))`-style: acquire in the handler op, pass down | Args-dependent deps are created in the op body, released with `await using` (CC-05) |
| `provideEffectDiscard` | const | `core` | `await use(checkLogin); return use(deployOp(args))` | A step before the main step |
| `wizard` | const | `out-of-scope` | `const answers = await group({ env: () => select({ message: "Environment", options }), confirm: () => confirm({ message: "Deploy?" }) })` from `@clack/prompts` | An interactive mode is a few prompts you write; no library derives it from the command tree |
| `run` | const | `out-of-scope` | `await runCli(root)` where `runCli` is citty's `runMain`; commander: `await program.parseAsync()` | The library reads `process.argv`, prints usage errors and sets the exit code |
| `runWith` | const | `out-of-scope` | `await runCommand(root, { rawArgs: ["deploy", "--env", "prod"] })` (citty); commander: `program.parseAsync(argv, { from: "user" })` | This is also how you test the CLI |

## You already have this
A command framework whose handlers need a second framework to run.

**Built into the language or runtime (`platform`, 3)**

- `Command.CommandContext` → Pass parent values down as arguments: `run: ({ args }) => runMain(migrate({ ...globalOpts, ...args }), deps)`; commander: `cmd.optsWithGlobals()`
- `Command.withSharedFlags` → `const shared = { verbose: { type: "boolean" } } as const` then `args: { ...shared, env: { … } }` in each subcommand
- `Command.provideSync` → `runMain(op, { ...deps, clock: fixedClock })`

**Provided by a `@better-effect/*` package (`package`, 1)**

- `Command.provide` → `const deps = await wire({ aws: () => makeAws(), log: () => makeLog() })` at the entry point, then `runMain(op, deps)` in the handler

**Provided by `@better-effect/core` (`core`, 5)**

- `Command.Error` → `ErrorOf<typeof deployOp>` (N-C08-03)
- `Command.Services` → `Parameters<typeof deployOp>[0]`-style: the op's declared deps type, e.g. `type DeployDeps = { aws: Aws; log: Log }`
- `Command.validate` → `if (args.from > args.to) return fail(new BadInput({ message: "--from must be before --to" }))` at the top of the handler op
- `Command.provideEffect` → `const db = await use(connect(args.url)); return use(migrate({ db }))`-style: acquire in the handler op, pass down
- `Command.provideEffectDiscard` → `await use(checkLogin); return use(deployOp(args))`

**Not ours to ship; this is what you use (`out-of-scope`, 14)**

- `Command.Command` → `defineCommand({ meta: { name: "deploy" }, args: { … }, run: ({ args }) => … })` (citty `CommandDef`)
- `Command.ParsedTokens` → `ctx.rawArgs` and `ctx.args` in citty; `{ values, positionals, tokens }` from `parseArgs({ tokens: true })`
- `Command.make` → `const deploy = defineCommand({ meta: { name: "deploy" }, args: { env: { type: "enum", options: ["staging", "prod"], required: true } }, run: ({ args }) => runMain(deployOp(args), deps) })`
- `Command.withHandler` → The `run` field of the definition
- `Command.withSubcommands` → `defineCommand({ meta, subCommands: { deploy, rollback, db: () => import("./db.ts").then((m) => m.default) } })`
- `Command.withGlobalFlags` → `program.option("--profile <name>")` on the root in commander, read with `cmd.optsWithGlobals()`
- `Command.withDescription` → `meta: { name: "deploy", description: "Deploy the app" }`
- `Command.withShortDescription` → `.summary("Deploy")` next to `.description(…)` in commander
- `Command.withAlias` → `meta: { name: "deploy", alias: "d" }`
- `Command.unlisted` → `meta: { hidden: true }`
- `Command.withExamples` → `program.addHelpText("after", "\nExamples:\n  $ app deploy --env prod")` in commander
- `Command.wizard` → `const answers = await group({ env: () => select({ message: "Environment", options }), confirm: () => confirm({ message: "Deploy?" }) })` from `@clack/prompts`
- `Command.run` → `await runCli(root)` where `runCli` is citty's `runMain`; commander: `await program.parseAsync()`
- `Command.runWith` → `await runCommand(root, { rawArgs: ["deploy", "--env", "prod"] })` (citty); commander: `program.parseAsync(argv, { from: "user" })`

**The concept is gone; this is what you write instead (`not-needed`, 5)**

- `Command.Command` → `CommandDef<typeof args>`, `ParsedArgs<typeof args>` from citty
- `Command.Environment` → Nothing to declare: the library reads `process.argv` and writes to `process.stdout` itself
- `Command.isCommand` → `typeof x === "object" && x !== null && "run" in x`
- `Command.annotate` → `const owners = new Map([[deploy, "platform-team"]])`, or an extra field on your own wrapper object
- `Command.annotateMerge` → `Object.assign(meta, extra)` on your own metadata record

## Use these instead
Pick one per job; none of them needs a runtime.

- Nothing to install for the basics: `parseArgs` from `node:util` plus a `switch` on `positionals[0]` is a complete CLI for small tools.
- [`citty`](https://www.npmjs.com/package/citty): typed command trees, flags and positionals from plain objects. Fits because handlers are plain `async` functions, so a handler is one `runMain(op, deps)` call; no runtime of its own.
- [`commander`](https://www.npmjs.com/package/commander): the long-standing full-featured CLI parser (variadics, custom parsers, hooks, help). Fits because MIT, no dependencies, async actions; nothing about it knows or cares what runs inside.
- [`@stricli/core`](https://www.npmjs.com/package/@stricli/core): type-safe CLI framework with lazy-loaded commands and a typed context object. Fits because its `context` parameter is the same idea as better-effect's declared `deps`; Apache-2.0.

## Notes and gaps
- Shape of a better-effect CLI: the library owns argv, help and dispatch; each handler is one line that runs an op with deps. Sketch:

  ```ts reference
  import { defineCommand, runMain as runCli } from "citty";
  import { runMain } from "./airlocks/main.ts";

  const deploy = defineCommand({
    meta: { name: "deploy", description: "Deploy the app" },
    args: { env: { type: "enum", options: ["staging", "prod"], required: true }, dryRun: { type: "boolean" } },
    run: ({ args }) => runMain(deployOp({ env: args.env, dryRun: args.dryRun ?? false }), deps),
  });

  await runCli(defineCommand({ meta: { name: "app", version: "1.2.3" }, subCommands: { deploy } }));
  ```
- Name clash to document: citty and the process-main recipe (`airlocks/main.ts`) both export `runMain`. The docs alias citty's as `runCli`.
- Upstream attaches service provision to commands (`provide*`). In better-effect deps are built once with `@better-effect/wire` at the entry point; a dep that depends on parsed flags is acquired inside the handler op.
- `wizard` (derive an interactive flow from the command tree) has no off-the-shelf equivalent in the picked libraries. It is listed as hand-written prompts; if demand shows up it belongs in a CLI library, not in better-effect.
- Open question Q-C14-01 (recorded on `cli/index`): whether better-effect ships a thin a user-owned cli recipe (DL-05; not listed in recipes-plan.md, name open) (`airlocks/cli.ts`) or only documents this recipe.

---
<!-- file: api/packages/effect/cli/CommandSpec.md -->

# packages/effect/cli/CommandSpec → better-effect
Upstream purpose: A read-only projection of one command path: its flags (local, inherited, global), positional arguments, direct subcommands, fallbacks, repeat bounds and primitive types, as plain data for documentation generators and tooling.
Module disposition: out-of-scope → the CLI library's own command object, which is already inspectable data (`cmd.args`, `cmd.subCommands` in citty; `program.commands`, `cmd.options`, `cmd.registeredArguments` in commander)
Package fate: see package summary (cli/index)

## Exports (10)
| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Spec` | interface | `out-of-scope` | The `CommandDef` object (citty) or `Command` instance (commander): `cmd.name()`, `cmd.description()`, `cmd.options`, `cmd.commands` | Already plain, already inspectable |
| `Flag` | interface | `out-of-scope` | `Option` in commander: `opt.long`, `opt.short`, `opt.description`, `opt.mandatory`, `opt.defaultValue`, `opt.hidden`, `opt.variadic` |  |
| `Argument` | interface | `out-of-scope` | `Argument` in commander: `arg.name()`, `arg.required`, `arg.variadic`, `arg.description` |  |
| `Subcommand` | interface | `out-of-scope` | `program.commands.map((c) => ({ name: c.name(), alias: c.alias(), summary: c.summary() }))` |  |
| `Scope` | type | `platform` | `"local" \| "inherited" \| "global"` as your own union when generating docs; walk `cmd.parent` to tell them apart | Derived by walking the tree |
| `VariadicBounds` | interface | `platform` | `{ min?: number; max?: number }`; read from the schema you validate with (`z.array().check(z.minLength(1), z.maxLength(3))`) | Bounds live in the schema |
| `Fallback` | type | `not-needed` | No fallback descriptors: the `??` chain in the handler is the fallback; document it in the flag description | Nothing to describe without evaluating, because nothing is deferred |
| `Type` | type | `out-of-scope` | `ArgDef["type"]` in citty (`"string" \| "boolean" \| "enum" \| "positional"`) | Richer types are the schema's concern |
| `ResolveOptions` | interface | `not-needed` | `["db", "migrate"]`: a path of subcommand names | No options type |
| `resolve` | const | `platform` | `const cmd = ["db", "migrate"].reduce((c, name) => c.commands.find((s) => s.name() === name)!, program)` | A `reduce` over the command tree |

## You already have this
A data view of the command, needed because the command was not data.

**Built into the language or runtime (`platform`, 3)**

- `CommandSpec.Scope` → `"local" | "inherited" | "global"` as your own union when generating docs; walk `cmd.parent` to tell them apart
- `CommandSpec.VariadicBounds` → `{ min?: number; max?: number }`; read from the schema you validate with (`z.array().check(z.minLength(1), z.maxLength(3))`)
- `CommandSpec.resolve` → `const cmd = ["db", "migrate"].reduce((c, name) => c.commands.find((s) => s.name() === name)!, program)`

**Not ours to ship; this is what you use (`out-of-scope`, 5)**

- `CommandSpec.Spec` → The `CommandDef` object (citty) or `Command` instance (commander): `cmd.name()`, `cmd.description()`, `cmd.options`, `cmd.commands`
- `CommandSpec.Flag` → `Option` in commander: `opt.long`, `opt.short`, `opt.description`, `opt.mandatory`, `opt.defaultValue`, `opt.hidden`, `opt.variadic`
- `CommandSpec.Argument` → `Argument` in commander: `arg.name()`, `arg.required`, `arg.variadic`, `arg.description`
- `CommandSpec.Subcommand` → `program.commands.map((c) => ({ name: c.name(), alias: c.alias(), summary: c.summary() }))`
- `CommandSpec.Type` → `ArgDef["type"]` in citty (`"string" | "boolean" | "enum" | "positional"`)

**The concept is gone; this is what you write instead (`not-needed`, 2)**

- `CommandSpec.Fallback` → No fallback descriptors: the `??` chain in the handler is the fallback; document it in the flag description
- `CommandSpec.ResolveOptions` → `["db", "migrate"]`: a path of subcommand names

## Use these instead
Pick one per job; none of them needs a runtime.

- Nothing to install for the basics: The `options` object you pass to `parseArgs` in `node:util` is the spec.
- [`commander`](https://www.npmjs.com/package/commander): the long-standing full-featured CLI parser (variadics, custom parsers, hooks, help). Fits because MIT, no dependencies, async actions; nothing about it knows or cares what runs inside.
- [`citty`](https://www.npmjs.com/package/citty): typed command trees, flags and positionals from plain objects. Fits because handlers are plain `async` functions, so a handler is one `runMain(op, deps)` call; no runtime of its own.

## Notes and gaps
- Generating docs or a manifest from a CLI is reading the library's command objects. commander exposes the richest introspection; citty definitions are literally the object you wrote.

---
<!-- file: api/packages/effect/cli/Completions.md -->

# packages/effect/cli/Completions → better-effect
Upstream purpose: Shell completion support: a neutral descriptor of a command tree (commands, flags, arguments and their value shapes) and a generator that turns it into a completion script for bash, zsh, fish or PowerShell.
Module disposition: out-of-scope → a completion library with a recipe for your CLI library (it reads the command tree directly)
Package fate: see package summary (cli/index)

## Exports (8)
| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Shell` | type | `out-of-scope` | `"bash" \| "zsh" \| "fish" \| "powershell"`: the shell names the completion library accepts | String union |
| `CommandDescriptor` | interface | `out-of-scope` | `const main = defineCommand({ meta, args, subCommands })` (citty); the completion generator reads this object | No second description of the tree R-B: concrete replacement added (thin target). |
| `FlagDescriptor` | interface | `out-of-scope` | The flag entries of the same command object |  |
| `FlagType` | type | `out-of-scope` | `ArgDef["type"]`; choices come from `options` on an `enum` arg |  |
| `ArgumentDescriptor` | interface | `out-of-scope` | The positional entries of the same command object |  |
| `ArgumentType` | type | `out-of-scope` | Positional completions are registered as a handler: a function returning candidate strings | File and directory completion is the shell default |
| `fromCommand` | const | `out-of-scope` | `import tab from "@bomb.sh/tab/citty"; const completion = await tab(root)` | The recipe walks the citty command tree; recipes exist for cac and commander too |
| `generate` | const | `out-of-scope` | `my-cli complete zsh > ~/.zfunc/_my-cli`: the recipe registers a `complete` subcommand on the root that prints the script | bash, zsh, fish and PowerShell |

## You already have this
Four shell dialects, hand-rolled, inside an effect system.

**Not ours to ship; this is what you use (`out-of-scope`, 8)**

- `Completions.Shell` → `"bash" | "zsh" | "fish" | "powershell"`: the shell names the completion library accepts
- `Completions.CommandDescriptor` → `const main = defineCommand({ meta, args, subCommands })` (citty); the completion generator reads this object
- `Completions.FlagDescriptor` → The flag entries of the same command object
- `Completions.FlagType` → `ArgDef["type"]`; choices come from `options` on an `enum` arg
- `Completions.ArgumentDescriptor` → The positional entries of the same command object
- `Completions.ArgumentType` → Positional completions are registered as a handler: a function returning candidate strings
- `Completions.fromCommand` → `import tab from "@bomb.sh/tab/citty"; const completion = await tab(root)`
- `Completions.generate` → `my-cli complete zsh > ~/.zfunc/_my-cli`: the recipe registers a `complete` subcommand on the root that prints the script

## Use these instead
Pick one per job; none of them needs a runtime.

- [`@bomb.sh/tab`](https://www.npmjs.com/package/@bomb.sh/tab): shell completion scripts (bash, zsh, fish, PowerShell) with recipes for citty, cac and commander. Fits because reads the command tree you already defined; no second description of the CLI.
- [`commander`](https://www.npmjs.com/package/commander): the long-standing full-featured CLI parser (variadics, custom parsers, hooks, help). Fits because MIT, no dependencies, async actions; nothing about it knows or cares what runs inside.
- [`citty`](https://www.npmjs.com/package/citty): typed command trees, flags and positionals from plain objects. Fits because handlers are plain `async` functions, so a handler is one `runMain(op, deps)` call; no runtime of its own.

## Notes and gaps
- Completion scripts are shell code generated from the command tree. That is a CLI-library concern with maintained implementations; better-effect adds nothing to it.

---
<!-- file: api/packages/effect/cli/Flag.md -->

# packages/effect/cli/Flag → better-effect
Upstream purpose: Describes named command-line flags (`--name value`, `-n`, `--no-name`): typed constructors and the same combinator set as positional arguments, plus aliases, negation, optional values and hiding.
Module disposition: out-of-scope → flag entries in the CLI library's argument definition (or `parseArgs` options from `node:util`); conversion and validation through `decode(schema)(input)` from `@better-effect/schema`
Package fate: see package summary (cli/index)

## Exports (40)
| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Flag` | interface | `out-of-scope` | `{ type: "string", alias: "p", description: "Port", valueHint: "PORT" }` (citty `ArgDef`) | A plain object in `args` |
| `String` | const | `out-of-scope` | `args: { name: { type: "string" } }` → `args.name: string \| undefined` | Plain strings are what a CLI library gives you: a flag entry |
| `Boolean` | const | `out-of-scope` | `args: { verbose: { type: "boolean" } }` → `args.verbose`; `--no-verbose` comes for free | Library feature |
| `Int` | const | `package` | `const n = await use(decode(z.pipe(z.pipe(z.pipe(z.unknown(), z.transform(Number)), z.number()), z.int()))(args.retries))` | argv is strings; the schema does the conversion (`@better-effect/schema`) |
| `Finite` | const | `package` | `const ratio = await use(decode(z.pipe(z.pipe(z.unknown(), z.transform(Number)), z.number()))(args.ratio))` | Same, without the integer check |
| `Date` | const | `package` | `const since = await use(decode(z.pipe(z.pipe(z.unknown(), z.transform((x) => new Date(x as string | number))), z.date()))(args.since))` | ISO string in, `Date` out; use `Temporal.Instant.from` in app code if you prefer (C-03) Node 24 (C-02; floor is Node ≥ 24, DL-36): no native `Temporal`; use ms numbers and `Date`, or opt in to `temporal-polyfill`. |
| `ChoiceWithValue` | const | `platform` | `{ type: "enum", options: ["quiet", "loud"] }` then `const level = { quiet: 0, loud: 2 }[args.level]` | A lookup in an object literal after the choice is parsed |
| `Literals` | const | `out-of-scope` | `args: { env: { type: "enum", options: ["dev", "prod"] } }` → `args.env: "dev" \| "prod" \| undefined` | Library feature; the union type is inferred |
| `Path` | const | `platform` | `const p = path.resolve(args.out)` (`node:path`); add `await access(p)` when it must exist | No path service (DL-03) |
| `File` | const | `platform` | `const s = await stat(args.config); if (!s.isFile()) return fail(new NotAFile({ path }))` | `stat` from `node:fs/promises`; wrap in `airlock` to type ENOENT |
| `Directory` | const | `platform` | `const s = await stat(args.outDir); if (!s.isDirectory()) return fail(new NotADirectory({ path }))` | Same check, other predicate |
| `Redacted` | const | `package` | `const token = redacted(args.token)` from `@better-effect/config` | Existing `redacted`/`reveal` proposal. Prefer an env var or a prompt over a secret flag |
| `FileText` | const | `platform` | `const text = await readFile(args.input, "utf8")` | `node:fs/promises`; `airlock` when the failure should be typed |
| `FileParse` | const | `platform` | `const data = JSON.parse(await readFile(args.input, "utf8"))` | For YAML or TOML call that format's parser on the same string |
| `FileSchema` | const | `package` | `const cfg = await use(decode(schema)(JSON.parse(await readFile(args.input, "utf8"))))` | Read, parse, then `decode(schema)(input)` from `@better-effect/schema` |
| `KeyValuePair` | const | `platform` | `const env = Object.fromEntries([args.define].flat().map((kv) => kv.split("=", 2)))` | Repeatable `--define k=v`; in commander declare the option variadic |
| `Never` | const | `not-needed` | Leave the entry out of `args` | An input that can never parse is an input you do not declare |
| `withAlias` | const | `out-of-scope` | `{ type: "boolean", alias: "v" }` (or `alias: ["v", "verb"]`) | A field |
| `withDescription` | const | `out-of-scope` | `{ type: "string", description: "Port to listen on" }` | A field, not a combinator |
| `withOptionalValue` | const | `out-of-scope` | `.option("--color [when]", "colourise", "auto")` in commander: bare `--color` gives the preset | Optional-value flags are a commander feature; citty has none |
| `withNegation` | const | `out-of-scope` | `.option("--no-install")` in commander; in citty `negativeDescription` documents the `--no-…` form | Custom negative names: declare a second boolean flag |
| `withoutNegation` | const | `out-of-scope` | `{ type: "boolean" }` and treat `--no-x` as unknown, or use `parseArgs` with `allowNegative: false` (the default) | `node:util` `parseArgs` has no negation unless asked |
| `withMetavar` | const | `out-of-scope` | `{ type: "string", valueHint: "PORT" }` | Shown in the usage line |
| `withHidden` | const | `out-of-scope` | `new Option("--internal").hideHelp()` in commander | citty hides whole commands (`meta.hidden`), not single flags |
| `annotate` | const | `not-needed` | `const meta = { port: { group: "network" } }` next to the arg definitions | Arg definitions are plain objects; your own metadata is a plain record, no context keys |
| `optional` | const | `out-of-scope` | `{ type: "string" }` (flags are optional unless `required: true`) → `string \| undefined` | `undefined` instead of `Option` (G1: no Option) |
| `withDefault` | const | `out-of-scope` | `{ type: "string", default: "3000" }` | Or `args.port ?? "3000"` at the use site |
| `withFallbackConfig` | const | `package` | `const region = args.region ?? (await use(loadConfig)).region` | `loadConfig = config(schema, source)` from `@better-effect/config`; or spread flags over the source: `config(schema, { ...process.env, ...flags })` |
| `withFallbackPrompt` | const | `out-of-scope` | `const name = args.name ?? await use(ask(() => text({ message: "Name?" })))` | `text` from `@clack/prompts`; `ask` is your `airlock` wrapper that maps cancel to a typed failure. Check `process.stdin.isTTY` first |
| `map` | const | `platform` | `const port = Number(args.port)` | A plain expression on the parsed value |
| `mapEffect` | const | `core` | `const user = await use(findUser(args.id))` | Effectful refinement is the first lines of the handler op |
| `mapTryCatch` | const | `core` | `try { url = new URL(args.url) } catch { return fail(new BadInput({ name: "url" })) }` | Native `try`/`catch`, typed failure via `fail` |
| `atLeast` | const | `package` | `const tags = await use(decode(z.array(z.string()).check(z.minLength(1)))([args.tag ?? []].flat()))` | Repeat bounds are an array-length rule in the schema |
| `atMost` | const | `package` | `decode(z.array(z.string()).check(z.maxLength(3)))([args.tag ?? []].flat())` | Same |
| `between` | const | `package` | `decode(z.array(z.string()).check(z.minLength(1), z.maxLength(3)))([args.tag ?? []].flat())` | Same |
| `filterMap` | const | `core` | `const n = parseLevel(args.level); if (n === undefined) return fail(new BadInput({ message: "unknown level" }))` | Return `undefined` for "no", check, continue |
| `filter` | const | `core` | `if (port < 1024) return fail(new BadInput({ message: "port must be ≥ 1024" }))` | An `if` in the handler; or `z.refine()` in the schema |
| `orElse` | const | `platform` | `const source = args.file ?? args.url` | `??` between two optional inputs |
| `orElseResult` | const | `platform` | `const src = args.file ? { from: "file", value: args.file } as const : { from: "url", value: args.url } as const` | A small discriminated union says which one matched |
| `withSchema` | const | `package` | `const port = await use(decode(z.pipe(z.pipe(z.pipe(z.unknown(), z.transform(Number)), z.number()), z.int()).check(z.gte(1), z.lte(65535)))(args.port))` | `decode(schema)(input)` from `@better-effect/schema`; any Standard Schema validator (Q-RB-01 for the exact shape) |

## You already have this
Forty exports to say `--port 3000`.

**Built into the language or runtime (`platform`, 10)**

- `Flag.ChoiceWithValue` → `{ type: "enum", options: ["quiet", "loud"] }` then `const level = { quiet: 0, loud: 2 }[args.level]`
- `Flag.Path` → `const p = path.resolve(args.out)` (`node:path`); add `await access(p)` when it must exist
- `Flag.File` → `const s = await stat(args.config); if (!s.isFile()) return fail(new NotAFile({ path }))`
- `Flag.Directory` → `const s = await stat(args.outDir); if (!s.isDirectory()) return fail(new NotADirectory({ path }))`
- `Flag.FileText` → `const text = await readFile(args.input, "utf8")`
- `Flag.FileParse` → `const data = JSON.parse(await readFile(args.input, "utf8"))`
- `Flag.KeyValuePair` → `const env = Object.fromEntries([args.define].flat().map((kv) => kv.split("=", 2)))`
- `Flag.map` → `const port = Number(args.port)`
- `Flag.orElse` → `const source = args.file ?? args.url`
- `Flag.orElseResult` → `const src = args.file ? { from: "file", value: args.file } as const : { from: "url", value: args.url } as const`

**Provided by a `@better-effect/*` package (`package`, 10)**

- `Flag.Int` → `const n = await use(decode(z.pipe(z.pipe(z.pipe(z.unknown(), z.transform(Number)), z.number()), z.int()))(args.retries))`
- `Flag.Finite` → `const ratio = await use(decode(z.pipe(z.pipe(z.unknown(), z.transform(Number)), z.number()))(args.ratio))`
- `Flag.Date` → `const since = await use(decode(z.pipe(z.pipe(z.unknown(), z.transform((x) => new Date(x as string | number))), z.date()))(args.since))`
- `Flag.Redacted` → `const token = redacted(args.token)` from `@better-effect/config`
- `Flag.FileSchema` → `const cfg = await use(decode(schema)(JSON.parse(await readFile(args.input, "utf8"))))`
- `Flag.withFallbackConfig` → `const region = args.region ?? (await use(loadConfig)).region`
- `Flag.atLeast` → `const tags = await use(decode(z.array(z.string()).check(z.minLength(1)))([args.tag ?? []].flat()))`
- `Flag.atMost` → `decode(z.array(z.string()).check(z.maxLength(3)))([args.tag ?? []].flat())`
- `Flag.between` → `decode(z.array(z.string()).check(z.minLength(1), z.maxLength(3)))([args.tag ?? []].flat())`
- `Flag.withSchema` → `const port = await use(decode(z.pipe(z.pipe(z.pipe(z.unknown(), z.transform(Number)), z.number()), z.int()).check(z.gte(1), z.lte(65535)))(args.port))`

**Provided by `@better-effect/core` (`core`, 4)**

- `Flag.mapEffect` → `const user = await use(findUser(args.id))`
- `Flag.mapTryCatch` → `try { url = new URL(args.url) } catch { return fail(new BadInput({ name: "url" })) }`
- `Flag.filterMap` → `const n = parseLevel(args.level); if (n === undefined) return fail(new BadInput({ message: "unknown level" }))`
- `Flag.filter` → `if (port < 1024) return fail(new BadInput({ message: "port must be ≥ 1024" }))`

**Not ours to ship; this is what you use (`out-of-scope`, 14)**

- `Flag.Flag` → `{ type: "string", alias: "p", description: "Port", valueHint: "PORT" }` (citty `ArgDef`)
- `Flag.String` → `args: { name: { type: "string" } }` → `args.name: string | undefined`
- `Flag.Boolean` → `args: { verbose: { type: "boolean" } }` → `args.verbose`; `--no-verbose` comes for free
- `Flag.Literals` → `args: { env: { type: "enum", options: ["dev", "prod"] } }` → `args.env: "dev" | "prod" | undefined`
- `Flag.withAlias` → `{ type: "boolean", alias: "v" }` (or `alias: ["v", "verb"]`)
- `Flag.withDescription` → `{ type: "string", description: "Port to listen on" }`
- `Flag.withOptionalValue` → `.option("--color [when]", "colourise", "auto")` in commander: bare `--color` gives the preset
- `Flag.withNegation` → `.option("--no-install")` in commander; in citty `negativeDescription` documents the `--no-…` form
- `Flag.withoutNegation` → `{ type: "boolean" }` and treat `--no-x` as unknown, or use `parseArgs` with `allowNegative: false` (the default)
- `Flag.withMetavar` → `{ type: "string", valueHint: "PORT" }`
- `Flag.withHidden` → `new Option("--internal").hideHelp()` in commander
- `Flag.optional` → `{ type: "string" }` (flags are optional unless `required: true`) → `string | undefined`
- `Flag.withDefault` → `{ type: "string", default: "3000" }`
- `Flag.withFallbackPrompt` → `const name = args.name ?? await use(ask(() => text({ message: "Name?" })))`

**The concept is gone; this is what you write instead (`not-needed`, 2)**

- `Flag.Never` → Leave the entry out of `args`
- `Flag.annotate` → `const meta = { port: { group: "network" } }` next to the arg definitions

## Use these instead
Pick one per job; none of them needs a runtime.

- Nothing to install for the basics: `parseArgs({ options: { port: { type: "string", short: "p" }, verbose: { type: "boolean" } } })` from `node:util`.
- [`citty`](https://www.npmjs.com/package/citty): typed command trees, flags and positionals from plain objects. Fits because handlers are plain `async` functions, so a handler is one `runMain(op, deps)` call; no runtime of its own.
- [`commander`](https://www.npmjs.com/package/commander): the long-standing full-featured CLI parser (variadics, custom parsers, hooks, help). Fits because MIT, no dependencies, async actions; nothing about it knows or cares what runs inside.
- [`zod`](https://www.npmjs.com/package/zod): Standard Schema validator for turning argv strings into typed values. Fits because used through `decode(schema)(input)` from `@better-effect/schema`; any Standard Schema library works.

## Notes and gaps
- Flags are data in the CLI library's definition object. Everything that upstream expresses as a combinator on a flag value is either a field of that object (alias, description, default, hint) or a line in the handler (convert, validate, fall back).
- Config fallback composes naturally with `@better-effect/config`: build one source by spreading parsed flags over the environment, then validate once: `config(schema, { ...process.env, ...flagValues })`.
- Feature gaps between libraries are noted per row: citty has no optional-value flags, no per-flag hiding and no variadic flags; commander has all three.

---
<!-- file: api/packages/effect/cli/GlobalFlag.md -->

# packages/effect/cli/GlobalFlag → better-effect
Upstream purpose: Flags that apply to a whole command tree: action flags that do something and exit (`--help`, `--version`, `--completions`, `--wizard`) and setting flags that configure the handler's environment (`--log-level`), with the list of built-ins and constructors for custom ones.
Module disposition: out-of-scope → the CLI library's built-in `--help` / `--version`, root-level options for everything else; settings are read in the entry point and passed into `deps`
Package fate: see package summary (cli/index)

## Exports (14)
| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `HandlerContext` | interface | `out-of-scope` | citty `CommandContext`: `{ rawArgs, args, cmd, subCommand }`; commander passes `(options, command)` to actions and hooks | Library context object |
| `Action` | interface | `out-of-scope` | `program.option("--doctor").hook("preAction", (cmd) => { if (cmd.opts().doctor) { printDiagnostics(); process.exit(0) } })` | Type side: a flag plus a function |
| `Setting` | interface | `platform` | `type Settings = { logLevel: "debug" \| "info" \| "warn" \| "error"; profile?: string }`: a plain type in the op's deps | No service per setting (CC-03) |
| `Setting` | namespace | `not-needed` | `Settings["logLevel"]` | Type-level helpers → indexed access |
| `GlobalFlag` | type | `not-needed` | Nothing to model: an action is a root option with a hook, a setting is a root option you read | The union disappears with the two cases |
| `Action` | const | `out-of-scope` | Same as the `Action` type row: a root option checked in a `preAction` hook (commander) or in the root `setup` (citty) | Constructor side |
| `Setting` | const | `core` | `run: ({ args }) => runMain(op, { ...deps, settings: { logLevel: args.logLevel ?? "info" } })` | A setting flag becomes a field of deps |
| `Help` | const | `out-of-scope` | Built in: `--help` / `-h` in citty and commander | Nothing to declare |
| `Version` | const | `out-of-scope` | `meta: { version: "1.2.3" }` (citty) or `program.version("1.2.3")` (commander) enables `--version` |  |
| `Wizard` | const | `out-of-scope` | No library equivalent; offer `my-cli init` that asks with `@clack/prompts` `group({ … })` | See `Command.wizard` |
| `Completions` | const | `out-of-scope` | `my-cli complete <shell>` from `@bomb.sh/tab` (a subcommand rather than a flag) | See `cli/Completions` |
| `LogLevel` | const | `out-of-scope` | `logLevel: { type: "enum", options: ["debug", "info", "warn", "error"], default: "info" }` on the root, handed to your logger: `pino({ level: args.logLevel })` | better-effect ships no logger (CC-07; Q-C09-06 for an ambient logger) |
| `BuiltIns` | const | `out-of-scope` | `defineCommand({ meta: { name: 'app', version: '1.2.0' } })` gives `--help` and `--version` (citty) | Nothing to list R-B: concrete replacement added (thin target). |
| `BuiltIn` | type | `not-needed` | `"help" \| "version"` if you ever need the type | Type of the list above |

## You already have this
`--help`, promoted to a discriminated union.

**Built into the language or runtime (`platform`, 1)**

- `GlobalFlag.Setting` → `type Settings = { logLevel: "debug" | "info" | "warn" | "error"; profile?: string }`: a plain type in the op's deps

**Provided by `@better-effect/core` (`core`, 1)**

- `GlobalFlag.Setting` → `run: ({ args }) => runMain(op, { ...deps, settings: { logLevel: args.logLevel ?? "info" } })`

**Not ours to ship; this is what you use (`out-of-scope`, 9)**

- `GlobalFlag.HandlerContext` → citty `CommandContext`: `{ rawArgs, args, cmd, subCommand }`; commander passes `(options, command)` to actions and hooks
- `GlobalFlag.Action` → `program.option("--doctor").hook("preAction", (cmd) => { if (cmd.opts().doctor) { printDiagnostics(); process.exit(0) } })`
- `GlobalFlag.Action` → Same as the `Action` type row: a root option checked in a `preAction` hook (commander) or in the root `setup` (citty)
- `GlobalFlag.Help` → Built in: `--help` / `-h` in citty and commander
- `GlobalFlag.Version` → `meta: { version: "1.2.3" }` (citty) or `program.version("1.2.3")` (commander) enables `--version`
- `GlobalFlag.Wizard` → No library equivalent; offer `my-cli init` that asks with `@clack/prompts` `group({ … })`
- `GlobalFlag.Completions` → `my-cli complete <shell>` from `@bomb.sh/tab` (a subcommand rather than a flag)
- `GlobalFlag.LogLevel` → `logLevel: { type: "enum", options: ["debug", "info", "warn", "error"], default: "info" }` on the root, handed to your logger: `pino({ level: args.logLevel })`
- `GlobalFlag.BuiltIns` → `defineCommand({ meta: { name: 'app', version: '1.2.0' } })` gives `--help` and `--version` (citty)

**The concept is gone; this is what you write instead (`not-needed`, 3)**

- `GlobalFlag.Setting` → `Settings["logLevel"]`
- `GlobalFlag.GlobalFlag` → Nothing to model: an action is a root option with a hook, a setting is a root option you read
- `GlobalFlag.BuiltIn` → `"help" | "version"` if you ever need the type

## Use these instead
Pick one per job; none of them needs a runtime.

- Nothing to install for the basics: `parseArgs({ options: { help: { type: "boolean", short: "h" }, version: { type: "boolean" } } })` and two `if`s.
- [`citty`](https://www.npmjs.com/package/citty): typed command trees, flags and positionals from plain objects. Fits because handlers are plain `async` functions, so a handler is one `runMain(op, deps)` call; no runtime of its own.
- [`commander`](https://www.npmjs.com/package/commander): the long-standing full-featured CLI parser (variadics, custom parsers, hooks, help). Fits because MIT, no dependencies, async actions; nothing about it knows or cares what runs inside.
- [`@bomb.sh/tab`](https://www.npmjs.com/package/@bomb.sh/tab): shell completion scripts (bash, zsh, fish, PowerShell) with recipes for citty, cac and commander. Fits because reads the command tree you already defined; no second description of the CLI.

## Notes and gaps
- Setting flags are the interesting half: upstream turns each into a service the handler can read. In better-effect the entry point reads the parsed flag and puts the value into `deps`, which makes it visible in the op's declared deps and trivial to fake in tests.
- `pino` is named only as an example of "your logger"; logger picks belong to the Logger module's list.

---
<!-- file: api/packages/effect/cli/HelpDoc.md -->

# packages/effect/cli/HelpDoc → better-effect
Upstream purpose: The structured help document a command produces before formatting: description, usage line, flags, positional arguments, subcommands (optionally grouped) and examples.
Module disposition: out-of-scope → the CLI library's help renderer and its configuration hooks; the command objects themselves when you need the data
Package fate: see package summary (cli/index)

## Exports (6)
| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `HelpDoc` | interface | `out-of-scope` | `await renderUsage(cmd)` (citty) → string; `program.helpInformation()` (commander) → string | Libraries go straight to text; the structure is the command object |
| `ExampleDoc` | interface | `out-of-scope` | `program.addHelpText("after", "Examples:\n  $ app deploy --env prod")` | Free text appended to help |
| `FlagDoc` | interface | `out-of-scope` | `program.createHelp().visibleOptions(cmd)` → `Option[]` (`flags`, `description`, `defaultValue`) | commander's `Help` class exposes the pieces |
| `SubcommandDoc` | interface | `out-of-scope` | `program.createHelp().visibleCommands(cmd)` → `Command[]` |  |
| `SubcommandGroupDoc` | interface | `out-of-scope` | `program.commandsGroup("Database:")` before the commands it heads (commander help groups) |  |
| `ArgDoc` | interface | `out-of-scope` | `program.createHelp().visibleArguments(cmd)` → `Argument[]` |  |

## You already have this
An AST for the text that says `Usage:`.

**Not ours to ship; this is what you use (`out-of-scope`, 6)**

- `HelpDoc.HelpDoc` → `await renderUsage(cmd)` (citty) → string; `program.helpInformation()` (commander) → string
- `HelpDoc.ExampleDoc` → `program.addHelpText("after", "Examples:\n  $ app deploy --env prod")`
- `HelpDoc.FlagDoc` → `program.createHelp().visibleOptions(cmd)` → `Option[]` (`flags`, `description`, `defaultValue`)
- `HelpDoc.SubcommandDoc` → `program.createHelp().visibleCommands(cmd)` → `Command[]`
- `HelpDoc.SubcommandGroupDoc` → `program.commandsGroup("Database:")` before the commands it heads (commander help groups)
- `HelpDoc.ArgDoc` → `program.createHelp().visibleArguments(cmd)` → `Argument[]`

## Use these instead
Pick one per job; none of them needs a runtime.

- [`commander`](https://www.npmjs.com/package/commander): the long-standing full-featured CLI parser (variadics, custom parsers, hooks, help). Fits because MIT, no dependencies, async actions; nothing about it knows or cares what runs inside.
- [`citty`](https://www.npmjs.com/package/citty): typed command trees, flags and positionals from plain objects. Fits because handlers are plain `async` functions, so a handler is one `runMain(op, deps)` call; no runtime of its own.

## Notes and gaps
- A custom help layout is done by overriding methods of commander's `Help` (`configureHelp`) or by formatting `cmd.args` yourself in citty. No intermediate document type is needed for either.

---
<!-- file: api/packages/effect/cli/Param.md -->

# packages/effect/cli/Param → better-effect
Upstream purpose: The shared implementation behind `Argument` and `Flag`: one polymorphic parameter type with a kind discriminator, the node types of its parser tree (single, map, transform, optional, variadic), every constructor and combinator in kind-generic form, and helpers that walk the tree to collect metadata.
Module disposition: out-of-scope → nothing to import: flags and positionals are entries of one definition object in the CLI library; the parser tree and its traversal helpers have no counterpart
Package fate: see package summary (cli/index)

## Exports (67)
| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Param` | interface | `out-of-scope` | `{ type: "string" \| "boolean" \| "enum" \| "positional", … }` (citty `ArgDef`) | One object type covers both kinds |
| `ParamKind` | type | `not-needed` | `ArgDef["type"]`: `"positional"` or one of the flag types | The discriminator is the `type` field |
| `argumentKind` | const | `not-needed` | `"positional"` | A string literal |
| `flagKind` | const | `not-needed` | `"string"`, `"boolean"` or `"enum"` | A string literal |
| `Any` | type | `out-of-scope` | `ArgDef` from citty | Library type |
| `AnyArgument` | type | `out-of-scope` | `PositionalArgDef` from citty | Library type |
| `AnyFlag` | type | `out-of-scope` | `StringArgDef \| BooleanArgDef \| EnumArgDef` from citty | Library types |
| `Parse` | type | `not-needed` | `(argv: string[]) => ParsedArgs`: the library's `parseArgs(rawArgs, argsDef)` | Parser-tree plumbing shared by upstream `Argument` and `Flag`; a CLI library keeps its own |
| `Param` | namespace | `not-needed` | `ParsedArgs<typeof args>` from citty for the inferred value type | Type-level helpers; the library infers the parsed shape |
| `Flags` | type | `platform` | `Record<string, string \| boolean \| undefined>`: the `values` object returned by `parseArgs` in `node:util` | A plain record |
| `ParsedArgs` | interface | `out-of-scope` | `{ rawArgs, args }` in citty's handler context; `{ values, positionals }` from `node:util` `parseArgs` | Library result object |
| `FallbackPrompt` | type | `out-of-scope` | `() => text({ message: "Name?" })`: a function returning a promise | Lazy prompt = a thunk |
| `Single` | interface | `not-needed` | One entry in the `args` object | Parser-tree plumbing shared by upstream `Argument` and `Flag`; a CLI library keeps its own |
| `Map` | interface | `not-needed` | `const port = Number(args.port)` | No map node; an expression after parsing |
| `Transform` | interface | `not-needed` | The first lines of the handler op | Parser-tree plumbing shared by upstream `Argument` and `Flag`; a CLI library keeps its own |
| `Fallback` | type | `not-needed` | `args.region ?? (await use(loadConfig)).region ?? await ask(…)`: the fallback chain is visible code | No fallback description object to inspect |
| `Optional` | interface | `not-needed` | `required: false` → `string \| undefined` | No Option, no wrapper node |
| `Variadic` | interface | `not-needed` | `args._` or a `<files...>` declaration in commander | Parser-tree plumbing shared by upstream `Argument` and `Flag`; a CLI library keeps its own |
| `isParam` | const | `not-needed` | `typeof def === "object" && "type" in def` | Rarely needed: you wrote the definitions |
| `isSingle` | const | `not-needed` | Nothing to write: definitions are not nested | Parser-tree plumbing shared by upstream `Argument` and `Flag`; a CLI library keeps its own |
| `isFlagParam` | const | `not-needed` | `def.type !== "positional"` | A field comparison |
| `makeSingle` | const | `out-of-scope` | `{ type: "string", description: "…" }`: write the object literal | No constructor function needed |
| `String` | const | `out-of-scope` | `args: { name: { type: "string" } }` → `args.name: string \| undefined` | Plain strings are what a CLI library gives you: a flag or positional entry in the library's `args` object |
| `Boolean` | const | `out-of-scope` | `args: { verbose: { type: "boolean" } }` → `args.verbose`; `--no-verbose` comes for free | Library feature |
| `Int` | const | `package` | `const n = await use(decode(z.pipe(z.pipe(z.pipe(z.unknown(), z.transform(Number)), z.number()), z.int()))(args.retries))` | argv is strings; the schema does the conversion (`@better-effect/schema`) |
| `Finite` | const | `package` | `const ratio = await use(decode(z.pipe(z.pipe(z.unknown(), z.transform(Number)), z.number()))(args.ratio))` | Same, without the integer check |
| `Date` | const | `package` | `const since = await use(decode(z.pipe(z.pipe(z.unknown(), z.transform((x) => new Date(x as string | number))), z.date()))(args.since))` | ISO string in, `Date` out; use `Temporal.Instant.from` in app code if you prefer (C-03) Node 24 (C-02; floor is Node ≥ 24, DL-36): no native `Temporal`; use ms numbers and `Date`, or opt in to `temporal-polyfill`. |
| `ChoiceWithValue` | const | `platform` | `{ type: "enum", options: ["quiet", "loud"] }` then `const level = { quiet: 0, loud: 2 }[args.level]` | A lookup in an object literal after the choice is parsed |
| `Literals` | const | `out-of-scope` | `args: { env: { type: "enum", options: ["dev", "prod"] } }` → `args.env: "dev" \| "prod" \| undefined` | Library feature; the union type is inferred |
| `Path` | const | `platform` | `const p = path.resolve(args.out)` (`node:path`); add `await access(p)` when it must exist | No path service (DL-03) |
| `Directory` | const | `platform` | `const s = await stat(args.outDir); if (!s.isDirectory()) return fail(new NotADirectory({ path }))` | Same check, other predicate |
| `File` | const | `platform` | `const s = await stat(args.config); if (!s.isFile()) return fail(new NotAFile({ path }))` | `stat` from `node:fs/promises`; wrap in `airlock` to type ENOENT |
| `Redacted` | const | `package` | `const token = redacted(args.token)` from `@better-effect/config` | Existing `redacted`/`reveal` proposal. Prefer an env var or a prompt over a secret flag |
| `FileText` | const | `platform` | `const text = await readFile(args.input, "utf8")` | `node:fs/promises`; `airlock` when the failure should be typed |
| `FileParse` | const | `platform` | `const data = JSON.parse(await readFile(args.input, "utf8"))` | For YAML or TOML call that format's parser on the same string |
| `FileSchema` | const | `package` | `const cfg = await use(decode(schema)(JSON.parse(await readFile(args.input, "utf8"))))` | Read, parse, then `decode(schema)(input)` from `@better-effect/schema` |
| `KeyValuePair` | const | `platform` | `const env = Object.fromEntries([args.define].flat().map((kv) => kv.split("=", 2)))` | Repeatable `--define k=v`; in commander declare the option variadic |
| `Never` | const | `not-needed` | Leave the entry out of `args` | An input that can never parse is an input you do not declare |
| `withAlias` | const | `out-of-scope` | `{ type: "boolean", alias: "v" }` (or `alias: ["v", "verb"]`) | A field |
| `withDescription` | const | `out-of-scope` | `{ type: "string", description: "Port to listen on" }` | A field, not a combinator |
| `withHidden` | const | `out-of-scope` | `new Option("--internal").hideHelp()` in commander | citty hides whole commands (`meta.hidden`), not single flags |
| `annotate` | const | `not-needed` | `const meta = { port: { group: "network" } }` next to the arg definitions | Arg definitions are plain objects; your own metadata is a plain record, no context keys |
| `map` | const | `platform` | `const port = Number(args.port)` | A plain expression on the parsed value |
| `mapEffect` | const | `core` | `const user = await use(findUser(args.id))` | Effectful refinement is the first lines of the handler op |
| `mapTryCatch` | const | `core` | `try { url = new URL(args.url) } catch { return fail(new BadInput({ name: "url" })) }` | Native `try`/`catch`, typed failure via `fail` |
| `optional` | const | `out-of-scope` | `{ type: "string" }` (flags are optional unless `required: true`) → `string \| undefined` | `undefined` instead of `Option` (G1: no Option) |
| `withDefault` | const | `out-of-scope` | `{ type: "string", default: "3000" }` | Or `args.port ?? "3000"` at the use site |
| `withFallbackConfig` | const | `package` | `const region = args.region ?? (await use(loadConfig)).region` | `loadConfig = config(schema, source)` from `@better-effect/config`; or spread flags over the source: `config(schema, { ...process.env, ...flags })` |
| `withFallbackPrompt` | const | `out-of-scope` | `const name = args.name ?? await use(ask(() => text({ message: "Name?" })))` | `text` from `@clack/prompts`; `ask` is your `airlock` wrapper that maps cancel to a typed failure. Check `process.stdin.isTTY` first |
| `VariadicParamOptions` | type | `package` | `z.array(z.string()).check(z.minLength(1), z.maxLength(3))`: the bounds live in the schema | No options type |
| `variadic` | const | `out-of-scope` | `.option("-I, --include <dir...>")` in commander → `string[]` | Library feature |
| `between` | const | `package` | `decode(z.array(z.string()).check(z.minLength(1), z.maxLength(3)))([args.tag ?? []].flat())` | Same |
| `atMost` | const | `package` | `decode(z.array(z.string()).check(z.maxLength(3)))([args.tag ?? []].flat())` | Same |
| `atLeast` | const | `package` | `const tags = await use(decode(z.array(z.string()).check(z.minLength(1)))([args.tag ?? []].flat()))` | Repeat bounds are an array-length rule in the schema |
| `filterMap` | const | `core` | `const n = parseLevel(args.level); if (n === undefined) return fail(new BadInput({ message: "unknown level" }))` | Return `undefined` for "no", check, continue |
| `filter` | const | `core` | `if (port < 1024) return fail(new BadInput({ message: "port must be ≥ 1024" }))` | An `if` in the handler; or `z.refine()` in the schema |
| `withMetavar` | const | `out-of-scope` | `{ type: "string", valueHint: "PORT" }` | Shown in the usage line |
| `withOptionalValue` | const | `out-of-scope` | `.option("--color [when]", "colourise", "auto")` in commander: bare `--color` gives the preset | Optional-value flags are a commander feature; citty has none |
| `withNegation` | const | `out-of-scope` | `.option("--no-install")` in commander; in citty `negativeDescription` documents the `--no-…` form | Custom negative names: declare a second boolean flag |
| `withoutNegation` | const | `out-of-scope` | `{ type: "boolean" }` and treat `--no-x` as unknown, or use `parseArgs` with `allowNegative: false` (the default) | `node:util` `parseArgs` has no negation unless asked |
| `withSchema` | const | `package` | `const port = await use(decode(z.pipe(z.pipe(z.pipe(z.unknown(), z.transform(Number)), z.number()), z.int()).check(z.gte(1), z.lte(65535)))(args.port))` | `decode(schema)(input)` from `@better-effect/schema`; any Standard Schema validator (Q-RB-01 for the exact shape) |
| `orElse` | const | `platform` | `const source = args.file ?? args.url` | `??` between two optional inputs |
| `orElseResult` | const | `platform` | `const src = args.file ? { from: "file", value: args.file } as const : { from: "url", value: args.url } as const` | A small discriminated union says which one matched |
| `extractSingleParams` | const | `not-needed` | `Object.entries(cmd.args ?? {})` | The definition object is already flat |
| `getUnderlyingSingleOrThrow` | const | `not-needed` | `cmd.args.port` | Nothing is wrapped, so nothing to unwrap |
| `ParamMetadata` | interface | `not-needed` | The definition object itself: `{ type, required, default, alias }` | Metadata is not derived; it is what you wrote |
| `getParamMetadata` | const | `not-needed` | `cmd.args.port.required` | Read the field |

## You already have this
The module that exists so two other modules can share sixty-seven exports.

**Built into the language or runtime (`platform`, 11)**

- `Param.Flags` → `Record<string, string | boolean | undefined>`: the `values` object returned by `parseArgs` in `node:util`
- `Param.ChoiceWithValue` → `{ type: "enum", options: ["quiet", "loud"] }` then `const level = { quiet: 0, loud: 2 }[args.level]`
- `Param.Path` → `const p = path.resolve(args.out)` (`node:path`); add `await access(p)` when it must exist
- `Param.Directory` → `const s = await stat(args.outDir); if (!s.isDirectory()) return fail(new NotADirectory({ path }))`
- `Param.File` → `const s = await stat(args.config); if (!s.isFile()) return fail(new NotAFile({ path }))`
- `Param.FileText` → `const text = await readFile(args.input, "utf8")`
- `Param.FileParse` → `const data = JSON.parse(await readFile(args.input, "utf8"))`
- `Param.KeyValuePair` → `const env = Object.fromEntries([args.define].flat().map((kv) => kv.split("=", 2)))`
- `Param.map` → `const port = Number(args.port)`
- `Param.orElse` → `const source = args.file ?? args.url`
- `Param.orElseResult` → `const src = args.file ? { from: "file", value: args.file } as const : { from: "url", value: args.url } as const`

**Provided by a `@better-effect/*` package (`package`, 11)**

- `Param.Int` → `const n = await use(decode(z.pipe(z.pipe(z.pipe(z.unknown(), z.transform(Number)), z.number()), z.int()))(args.retries))`
- `Param.Finite` → `const ratio = await use(decode(z.pipe(z.pipe(z.unknown(), z.transform(Number)), z.number()))(args.ratio))`
- `Param.Date` → `const since = await use(decode(z.pipe(z.pipe(z.unknown(), z.transform((x) => new Date(x as string | number))), z.date()))(args.since))`
- `Param.Redacted` → `const token = redacted(args.token)` from `@better-effect/config`
- `Param.FileSchema` → `const cfg = await use(decode(schema)(JSON.parse(await readFile(args.input, "utf8"))))`
- `Param.withFallbackConfig` → `const region = args.region ?? (await use(loadConfig)).region`
- `Param.VariadicParamOptions` → `z.array(z.string()).check(z.minLength(1), z.maxLength(3))`: the bounds live in the schema
- `Param.between` → `decode(z.array(z.string()).check(z.minLength(1), z.maxLength(3)))([args.tag ?? []].flat())`
- `Param.atMost` → `decode(z.array(z.string()).check(z.maxLength(3)))([args.tag ?? []].flat())`
- `Param.atLeast` → `const tags = await use(decode(z.array(z.string()).check(z.minLength(1)))([args.tag ?? []].flat()))`
- `Param.withSchema` → `const port = await use(decode(z.pipe(z.pipe(z.pipe(z.unknown(), z.transform(Number)), z.number()), z.int()).check(z.gte(1), z.lte(65535)))(args.port))`

**Provided by `@better-effect/core` (`core`, 4)**

- `Param.mapEffect` → `const user = await use(findUser(args.id))`
- `Param.mapTryCatch` → `try { url = new URL(args.url) } catch { return fail(new BadInput({ name: "url" })) }`
- `Param.filterMap` → `const n = parseLevel(args.level); if (n === undefined) return fail(new BadInput({ message: "unknown level" }))`
- `Param.filter` → `if (port < 1024) return fail(new BadInput({ message: "port must be ≥ 1024" }))`

**Not ours to ship; this is what you use (`out-of-scope`, 21)**

- `Param.Param` → `{ type: "string" | "boolean" | "enum" | "positional", … }` (citty `ArgDef`)
- `Param.Any` → `ArgDef` from citty
- `Param.AnyArgument` → `PositionalArgDef` from citty
- `Param.AnyFlag` → `StringArgDef | BooleanArgDef | EnumArgDef` from citty
- `Param.ParsedArgs` → `{ rawArgs, args }` in citty's handler context; `{ values, positionals }` from `node:util` `parseArgs`
- `Param.FallbackPrompt` → `() => text({ message: "Name?" })`: a function returning a promise
- `Param.makeSingle` → `{ type: "string", description: "…" }`: write the object literal
- `Param.String` → `args: { name: { type: "string" } }` → `args.name: string | undefined`
- `Param.Boolean` → `args: { verbose: { type: "boolean" } }` → `args.verbose`; `--no-verbose` comes for free
- `Param.Literals` → `args: { env: { type: "enum", options: ["dev", "prod"] } }` → `args.env: "dev" | "prod" | undefined`
- `Param.withAlias` → `{ type: "boolean", alias: "v" }` (or `alias: ["v", "verb"]`)
- `Param.withDescription` → `{ type: "string", description: "Port to listen on" }`
- `Param.withHidden` → `new Option("--internal").hideHelp()` in commander
- `Param.optional` → `{ type: "string" }` (flags are optional unless `required: true`) → `string | undefined`
- `Param.withDefault` → `{ type: "string", default: "3000" }`
- `Param.withFallbackPrompt` → `const name = args.name ?? await use(ask(() => text({ message: "Name?" })))`
- `Param.variadic` → `.option("-I, --include <dir...>")` in commander → `string[]`
- `Param.withMetavar` → `{ type: "string", valueHint: "PORT" }`
- `Param.withOptionalValue` → `.option("--color [when]", "colourise", "auto")` in commander: bare `--color` gives the preset
- `Param.withNegation` → `.option("--no-install")` in commander; in citty `negativeDescription` documents the `--no-…` form
- `Param.withoutNegation` → `{ type: "boolean" }` and treat `--no-x` as unknown, or use `parseArgs` with `allowNegative: false` (the default)

**The concept is gone; this is what you write instead (`not-needed`, 20)**

- `Param.ParamKind` → `ArgDef["type"]`: `"positional"` or one of the flag types
- `Param.argumentKind` → `"positional"`
- `Param.flagKind` → `"string"`, `"boolean"` or `"enum"`
- `Param.Parse` → `(argv: string[]) => ParsedArgs`: the library's `parseArgs(rawArgs, argsDef)`
- `Param.Param` → `ParsedArgs<typeof args>` from citty for the inferred value type
- `Param.Single` → One entry in the `args` object
- `Param.Map` → `const port = Number(args.port)`
- `Param.Transform` → The first lines of the handler op
- `Param.Fallback` → `args.region ?? (await use(loadConfig)).region ?? await ask(…)`: the fallback chain is visible code
- `Param.Optional` → `required: false` → `string | undefined`
- `Param.Variadic` → `args._` or a `<files...>` declaration in commander
- `Param.isParam` → `typeof def === "object" && "type" in def`
- `Param.isSingle` → Nothing to write: definitions are not nested
- `Param.isFlagParam` → `def.type !== "positional"`
- `Param.Never` → Leave the entry out of `args`
- `Param.annotate` → `const meta = { port: { group: "network" } }` next to the arg definitions
- `Param.extractSingleParams` → `Object.entries(cmd.args ?? {})`
- `Param.getUnderlyingSingleOrThrow` → `cmd.args.port`
- `Param.ParamMetadata` → The definition object itself: `{ type, required, default, alias }`
- `Param.getParamMetadata` → `cmd.args.port.required`

## Use these instead
Pick one per job; none of them needs a runtime.

- Nothing to install for the basics: `parseArgs` from `node:util` handles flags and positionals in one call.
- [`citty`](https://www.npmjs.com/package/citty): typed command trees, flags and positionals from plain objects. Fits because handlers are plain `async` functions, so a handler is one `runMain(op, deps)` call; no runtime of its own.
- [`commander`](https://www.npmjs.com/package/commander): the long-standing full-featured CLI parser (variadics, custom parsers, hooks, help). Fits because MIT, no dependencies, async actions; nothing about it knows or cares what runs inside.
- [`zod`](https://www.npmjs.com/package/zod): Standard Schema validator for turning argv strings into typed values. Fits because used through `decode(schema)(input)` from `@better-effect/schema`; any Standard Schema library works.

## Notes and gaps
- `Param` is an implementation layer: upstream's `Argument` and `Flag` modules re-export most of it with the kind fixed. In better-effect neither layer exists, so the rows repeat the `Flag` / `Argument` answers (flag spelling shown; the positional spelling is in `cli/Argument`).
- The parser-tree node types and traversal helpers (`Single`, `Map`, `Transform`, `Optional`, `Variadic`, `extractSingleParams`, `getParamMetadata`, …) exist because a combinator-built parser has to be inspected to print help. A definition object needs no inspection: it is already the data.

---
<!-- file: api/packages/effect/cli/Primitive.md -->

# packages/effect/cli/Primitive → better-effect
Upstream purpose: The leaf parsers of the CLI: each primitive turns one raw argv string into a typed value (boolean, number, date, choice, path, redacted string, file contents, key=value pair) and carries a display name for help text.
Module disposition: standard → a Standard Schema validator applied to the raw string with `decode(schema)(input)` from `@better-effect/schema`; file and path primitives are `node:fs/promises` / `node:path` calls in the handler
Package fate: see package summary (cli/index)

## Exports (24)
| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Primitive` | interface | `standard` | `StandardSchemaV1<string, A>`: a validator whose input is the argv string | The ecosystem contract replaces the parser interface |
| `Primitive` | namespace | `standard` | `StandardSchemaV1.InferOutput<typeof schema>` | Type-level helper → the standard's inference type |
| `isTrueLiteral` | const | `platform` | `["true", "1", "yes", "y", "on"].includes(s.toLowerCase())` | Only needed for boolean env vars or `--flag=value` forms; boolean flags are parsed by the library |
| `isFalseLiteral` | const | `platform` | `["false", "0", "no", "n", "off"].includes(s.toLowerCase())` | Same |
| `isBoolean` | const | `platform` | `isTrue(s) \|\| isFalse(s)` with the two one-liners above | Same |
| `Boolean` | const | `standard` | `z.pipe(z.enum(['true', 'false', '1', '0', 'yes', 'no', 'on', 'off']), z.transform((s) => ['true', '1', 'yes', 'on'].includes(s)))`: accepts "true"/"false", "yes"/"no", "1"/"0", "on"/"off" | For flags, `{ type: "boolean" }` in the library is enough |
| `Finite` | const | `standard` | `z.pipe(z.pipe(z.unknown(), z.transform(Number)), z.number())` | Rejects `NaN` and infinities |
| `Int` | const | `standard` | `z.pipe(z.pipe(z.pipe(z.unknown(), z.transform(Number)), z.number()), z.int())` |  |
| `Date` | const | `standard` | `z.pipe(z.pipe(z.unknown(), z.transform((x) => new Date(x as string | number))), z.date())`; or `Temporal.Instant.from(s)` in application code | Temporal is never a `@better-effect/*` runtime dependency (C-03) Node 24 (C-02; floor is Node ≥ 24, DL-36): no native `Temporal`; use ms numbers and `Date`, or opt in to `temporal-polyfill`. |
| `String` | const | `platform` | the argv string itself | Parsing a string into a string, successfully |
| `Choice` | const | `standard` | `z.enum(["dev", "prod"])`; with mapped values: `z.transform((k) => table[k])` |  |
| `PathType` | type | `platform` | `"file" \| "directory" \| "either"` as your own union, checked with `stat(p)` | Three string literals |
| `Path` | const | `platform` | `path.resolve(s)`; existence via `await stat(p)` (`isFile()` / `isDirectory()`) | `node:path`, `node:fs/promises` |
| `Redacted` | const | `package` | `redacted(s)` from `@better-effect/config` | Existing `redacted`/`reveal` proposal |
| `FileText` | const | `platform` | `await readFile(s, "utf8")` | `node:fs/promises` |
| `FileParseOptions` | type | `platform` | `path.extname(file)` picks the parser: `.json` → `JSON.parse`, others → that format's library | No options type |
| `FileParse` | const | `platform` | `JSON.parse(await readFile(s, "utf8"))` | YAML, TOML or INI: call the parser you already depend on |
| `FileSchemaOptions` | type | `platform` | Same as `FileParseOptions`: choose the parser by extension | No options type |
| `FileSchema` | const | `package` | `await use(decode(schema)(JSON.parse(await readFile(s, "utf8"))))` | `@better-effect/schema` |
| `KeyValuePair` | const | `platform` | `const [k, val] = s.split("=", 2)`; schema form: `z.string().check(z.regex(/^[^=]+=.*$/))` |  |
| `Never` | const | `not-needed` | Do not declare the input | A parser that always fails is an absent parser |
| `getTypeName` | const | `out-of-scope` | `valueHint: "PORT"` on the arg definition | Help text names come from the definition, not from the parser |
| `getChoiceKeys` | const | `out-of-scope` | `def.options` on a citty `enum` arg; `schema.options` on a zod enum | Read the array you wrote |
| `getPathType` | const | `not-needed` | Nothing to write: the check you perform (`isFile()` / `isDirectory()`) is the path type | No primitive object to introspect |

## You already have this
`Number(s)`, but with a module of its own.

**Built into the language or runtime (`platform`, 11)**

- `Primitive.isTrueLiteral` → `["true", "1", "yes", "y", "on"].includes(s.toLowerCase())`
- `Primitive.isFalseLiteral` → `["false", "0", "no", "n", "off"].includes(s.toLowerCase())`
- `Primitive.isBoolean` → `isTrue(s) || isFalse(s)` with the two one-liners above
- `Primitive.String` → the argv string itself
- `Primitive.PathType` → `"file" | "directory" | "either"` as your own union, checked with `stat(p)`
- `Primitive.Path` → `path.resolve(s)`; existence via `await stat(p)` (`isFile()` / `isDirectory()`)
- `Primitive.FileText` → `await readFile(s, "utf8")`
- `Primitive.FileParseOptions` → `path.extname(file)` picks the parser: `.json` → `JSON.parse`, others → that format's library
- `Primitive.FileParse` → `JSON.parse(await readFile(s, "utf8"))`
- `Primitive.FileSchemaOptions` → Same as `FileParseOptions`: choose the parser by extension
- `Primitive.KeyValuePair` → `const [k, val] = s.split("=", 2)`; schema form: `z.string().check(z.regex(/^[^=]+=.*$/))`

**Covered by an open standard (`standard`, 7)**

- `Primitive.Primitive` → `StandardSchemaV1<string, A>`: a validator whose input is the argv string
- `Primitive.Primitive` → `StandardSchemaV1.InferOutput<typeof schema>`
- `Primitive.Boolean` → `z.pipe(z.enum(['true', 'false', '1', '0', 'yes', 'no', 'on', 'off']), z.transform((s) => ['true', '1', 'yes', 'on'].includes(s)))`: accepts "true"/"false", "yes"/"no", "1"/"0", "on"/"off"
- `Primitive.Finite` → `z.pipe(z.pipe(z.unknown(), z.transform(Number)), z.number())`
- `Primitive.Int` → `z.pipe(z.pipe(z.pipe(z.unknown(), z.transform(Number)), z.number()), z.int())`
- `Primitive.Date` → `z.pipe(z.pipe(z.unknown(), z.transform((x) => new Date(x as string | number))), z.date())`; or `Temporal.Instant.from(s)` in application code (Node 24 (C-02; floor is Node ≥ 24, DL-36): no native `Temporal`; use ms numbers and `Date`, or opt in to `temporal-polyfill`)
- `Primitive.Choice` → `z.enum(["dev", "prod"])`; with mapped values: `z.transform((k) => table[k])`

**Provided by a `@better-effect/*` package (`package`, 2)**

- `Primitive.Redacted` → `redacted(s)` from `@better-effect/config`
- `Primitive.FileSchema` → `await use(decode(schema)(JSON.parse(await readFile(s, "utf8"))))`

**Not ours to ship; this is what you use (`out-of-scope`, 2)**

- `Primitive.getTypeName` → `valueHint: "PORT"` on the arg definition
- `Primitive.getChoiceKeys` → `def.options` on a citty `enum` arg; `schema.options` on a zod enum

**The concept is gone; this is what you write instead (`not-needed`, 2)**

- `Primitive.Never` → Do not declare the input
- `Primitive.getPathType` → Nothing to write: the check you perform (`isFile()` / `isDirectory()`) is the path type

## Use these instead
Pick one per job; none of them needs a runtime.

- Nothing to install for the basics: `Number()`, `new Date()`, `path.resolve()`, `readFile()`, `JSON.parse()`.
- [`zod`](https://www.npmjs.com/package/zod): Standard Schema validator for turning argv strings into typed values. Fits because used through `decode(schema)(input)` from `@better-effect/schema`; any Standard Schema library works.
- [`valibot`](https://www.npmjs.com/package/valibot): modular Standard Schema validator. Fits because same `decode(schema)(input)` path, smaller bundles.

## Notes and gaps
- Parsing one string into one typed value is what Standard Schema validators do (DL-03). `decode(schema)(input)` from `@better-effect/schema` turns the validator into an `Op<A, ParseError>`, so a bad `--port` is a typed failure the handler can report.
- The file primitives perform I/O during parsing. In better-effect that I/O is an ordinary step of the handler op.

---
<!-- file: api/packages/effect/cli/Prompt.md -->

# packages/effect/cli/Prompt → better-effect
Upstream purpose: Interactive terminal prompts as composable values: text, password, hidden, list, integer, number, date, confirm, toggle, select, multi-select, autocomplete and file pickers; a custom-prompt constructor driven by render and input handlers; theming; and combinators to map, chain and group prompts before running them against the terminal.
Module disposition: out-of-scope → a prompt library whose prompts are promises accepting an `AbortSignal`, wrapped with `airlock` from `@better-effect/core` when the answer is needed inside an op
Package fate: see package summary (cli/index)

## Exports (45)
| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Prompt` | interface | `out-of-scope` | `() => Promise<A \| symbol>`: a `@clack/prompts` call; inside an op: `airlock({ classify: … })((signal) => text({ message, signal }))` | A prompt is a promise, not a description to run |
| `isPrompt` | const | `not-needed` | Nothing to check: there is no prompt value, only the promise |  |
| `Environment` | type | `not-needed` | `process.stdin` / `process.stdout`; override with clack's `input` / `output` options in tests | No service environment |
| `Action` | type | `not-needed` | In `@inquirer/core`: call `setState(next)` to re-render or `done(value)` to submit | No action union; two functions |
| `ActionDefinition` | interface | `not-needed` | Same: `setState` / `done` | Type-level definition of the union above |
| `ProcessInput` | type | `out-of-scope` | `useKeypress((key, rl) => { … })` in `@inquirer/core` | Key handler hook |
| `Handlers` | interface | `out-of-scope` | The body of `createPrompt((config, done) => { … return frame })` in `@inquirer/core` | Render = the returned string; input = `useKeypress`; no separate clear handler |
| `Theme` | interface | `out-of-scope` | `theme` option on each `@inquirer/prompts` call (`{ prefix, style: { … } }`); clack exposes its symbols as `S_*` constants |  |
| `ThemeOptions` | interface | `out-of-scope` | `{ theme: { prefix: "?" } }` as part of the prompt's config (inquirer) |  |
| `ConfirmOptions` | interface | `out-of-scope` | `ConfirmOptions` from `@clack/prompts`: `{ message, active, inactive, initialValue }` |  |
| `DateOptions` | interface | `out-of-scope` | `DateOptions` from `@clack/prompts`: `{ message, format, locale, … }` |  |
| `IntOptions` | interface | `out-of-scope` | `number({ message, min, max, step: 1 })` config in `@inquirer/prompts` |  |
| `NumberOptions` | interface | `out-of-scope` | `number({ message, min, max, step: "any" })` config in `@inquirer/prompts` |  |
| `ListOptions` | interface | `platform` | `(await text({ message })).split(",").map((s) => s.trim())` | A text prompt and `split` |
| `FileOptions` | interface | `out-of-scope` | `PathOptions` from `@clack/prompts`: `{ message, root, directory }` |  |
| `SelectOptions` | interface | `out-of-scope` | `SelectOptions<Value>` from `@clack/prompts`: `{ message, options, initialValue, maxItems }` |  |
| `AutoCompleteOptions` | interface | `out-of-scope` | `AutocompleteOptions<Value>` from `@clack/prompts` |  |
| `MultiSelectOptions` | interface | `out-of-scope` | `MultiSelectOptions<Value>` from `@clack/prompts`: `{ message, options, initialValues, required }` |  |
| `SelectChoice` | interface | `out-of-scope` | `{ value: "prod", label: "Production", hint: "careful" }` | clack option object |
| `TextOptions` | interface | `out-of-scope` | `TextOptions` from `@clack/prompts`: `{ message, placeholder, defaultValue, validate }` |  |
| `ToggleOptions` | interface | `out-of-scope` | `ConfirmOptions` with custom labels: `{ message, active: "on", inactive: "off" }` |  |
| `makeTheme` | const | `out-of-scope` | `unicodeOr("◆", "*")` from `@clack/prompts` picks a glyph by terminal support | Per-symbol fallback helper |
| `Theme` | const | `not-needed` | Pass `theme` in each call, or wrap the call once: `const ask = (message: string) => input({ message, theme })` | No context reference; a closure shares the theme |
| `Any` | type | `not-needed` | `() => Promise<unknown>` |  |
| `All` | namespace | `not-needed` | The return type of `group({ … })` is inferred from the object you pass | Type-level helper |
| `all` | const | `out-of-scope` | `const a = await group({ name: () => text({ message: "Name?" }), ok: () => confirm({ message: "Sure?" }) })` | `group` from `@clack/prompts`; later entries receive earlier `results` |
| `Confirm` | const | `out-of-scope` | `await confirm({ message: "Deploy to prod?" })` → `boolean` |  |
| `Custom` | const | `out-of-scope` | `createPrompt<string, Config>((config, done) => { const [v, setV] = useState(""); useKeypress(…); return frame })` from `@inquirer/core` | State + key handler + returned frame |
| `Date` | const | `out-of-scope` | `await date({ message: "Start date" })` → `Date` | `@clack/prompts` |
| `File` | const | `out-of-scope` | `await path({ message: "Config file", root: process.cwd() })` → `string` | `@clack/prompts`; `directory: true` for folders only |
| `flatMap` | const | `platform` | `const kind = await select({ … }); const name = await text({ message: "Name of the " + kind + "?" })` | Two `await`s in a row (CC-08 bans the word anyway) |
| `Number` | const | `out-of-scope` | `await number({ message: "Ratio", step: "any" })` → `number \| undefined` | `@inquirer/prompts` |
| `Hidden` | const | `out-of-scope` | `await password({ message: "Token" })` from `@inquirer/prompts` | Without a `mask` option inquirer echoes nothing while typing |
| `Int` | const | `out-of-scope` | `await number({ message: "Replicas", min: 1, max: 10 })` | `@inquirer/prompts` |
| `List` | const | `platform` | `(await text({ message: "Tags (comma separated)" })).split(",").map((s) => s.trim())` |  |
| `map` | const | `platform` | `const port = Number(await text({ message: "Port" }))` | An expression on the awaited answer |
| `Password` | const | `out-of-scope` | `const token = redacted(await password({ message: "API token" }))` | Masked input; `redacted` from `@better-effect/config` keeps it out of logs |
| `run` | const | `core` | `const name = await use(airlock({ classify: (cause) => new PromptFailed({ cause }) })((signal) => text({ message: "Name?", signal })))`; check `isCancel(name)` → `fail(new Cancelled())` | Outside an op just `await` it. Ctrl+C resolves to clack's cancel symbol |
| `Select` | const | `out-of-scope` | `await select({ message: "Environment", options: [{ value: "staging" }, { value: "prod", hint: "careful" }] })` |  |
| `AutoComplete` | const | `out-of-scope` | `await autocomplete({ message: "Region", options })` | `@clack/prompts`; `search` in `@inquirer/prompts` for async sources |
| `MultiSelect` | const | `out-of-scope` | `await multiselect({ message: "Features", options, required: false })` → `Value[]` |  |
| `succeed` | const | `platform` | `const answer = presetValue` | A constant; in an op `return ok(value)` |
| `String` | const | `out-of-scope` | `await text({ message: "Project name", placeholder: "my-app", validate: (s) => (s ? undefined : "required") })` |  |
| `Toggle` | const | `out-of-scope` | `await confirm({ message: "Telemetry", active: "on", inactive: "off" })` |  |
| `OnSuccess` | interface | `not-needed` | Code after the `await` | No callback type for "prompt finished" |

## You already have this
A monad for asking "are you sure?".

**Built into the language or runtime (`platform`, 5)**

- `Prompt.ListOptions` → `(await text({ message })).split(",").map((s) => s.trim())`
- `Prompt.flatMap` → `const kind = await select({ … }); const name = await text({ message: "Name of the " + kind + "?" })`
- `Prompt.List` → `(await text({ message: "Tags (comma separated)" })).split(",").map((s) => s.trim())`
- `Prompt.map` → `const port = Number(await text({ message: "Port" }))`
- `Prompt.succeed` → `const answer = presetValue`

**Provided by `@better-effect/core` (`core`, 1)**

- `Prompt.run` → `const name = await use(airlock({ classify: (cause) => new PromptFailed({ cause }) })((signal) => text({ message: "Name?", signal })))`; check `isCancel(name)` → `fail(new Cancelled())`

**Not ours to ship; this is what you use (`out-of-scope`, 31)**

- `Prompt.Prompt` → `() => Promise<A | symbol>`: a `@clack/prompts` call; inside an op: `airlock({ classify: … })((signal) => text({ message, signal }))`
- `Prompt.ProcessInput` → `useKeypress((key, rl) => { … })` in `@inquirer/core`
- `Prompt.Handlers` → The body of `createPrompt((config, done) => { … return frame })` in `@inquirer/core`
- `Prompt.Theme` → `theme` option on each `@inquirer/prompts` call (`{ prefix, style: { … } }`); clack exposes its symbols as `S_*` constants
- `Prompt.ThemeOptions` → `{ theme: { prefix: "?" } }` as part of the prompt's config (inquirer)
- `Prompt.ConfirmOptions` → `ConfirmOptions` from `@clack/prompts`: `{ message, active, inactive, initialValue }`
- `Prompt.DateOptions` → `DateOptions` from `@clack/prompts`: `{ message, format, locale, … }`
- `Prompt.IntOptions` → `number({ message, min, max, step: 1 })` config in `@inquirer/prompts`
- `Prompt.NumberOptions` → `number({ message, min, max, step: "any" })` config in `@inquirer/prompts`
- `Prompt.FileOptions` → `PathOptions` from `@clack/prompts`: `{ message, root, directory }`
- `Prompt.SelectOptions` → `SelectOptions<Value>` from `@clack/prompts`: `{ message, options, initialValue, maxItems }`
- `Prompt.AutoCompleteOptions` → `AutocompleteOptions<Value>` from `@clack/prompts`
- `Prompt.MultiSelectOptions` → `MultiSelectOptions<Value>` from `@clack/prompts`: `{ message, options, initialValues, required }`
- `Prompt.SelectChoice` → `{ value: "prod", label: "Production", hint: "careful" }`
- `Prompt.TextOptions` → `TextOptions` from `@clack/prompts`: `{ message, placeholder, defaultValue, validate }`
- `Prompt.ToggleOptions` → `ConfirmOptions` with custom labels: `{ message, active: "on", inactive: "off" }`
- `Prompt.makeTheme` → `unicodeOr("◆", "*")` from `@clack/prompts` picks a glyph by terminal support
- `Prompt.all` → `const a = await group({ name: () => text({ message: "Name?" }), ok: () => confirm({ message: "Sure?" }) })`
- `Prompt.Confirm` → `await confirm({ message: "Deploy to prod?" })` → `boolean`
- `Prompt.Custom` → `createPrompt<string, Config>((config, done) => { const [v, setV] = useState(""); useKeypress(…); return frame })` from `@inquirer/core`
- `Prompt.Date` → `await date({ message: "Start date" })` → `Date`
- `Prompt.File` → `await path({ message: "Config file", root: process.cwd() })` → `string`
- `Prompt.Number` → `await number({ message: "Ratio", step: "any" })` → `number | undefined`
- `Prompt.Hidden` → `await password({ message: "Token" })` from `@inquirer/prompts`
- `Prompt.Int` → `await number({ message: "Replicas", min: 1, max: 10 })`
- `Prompt.Password` → `const token = redacted(await password({ message: "API token" }))`
- `Prompt.Select` → `await select({ message: "Environment", options: [{ value: "staging" }, { value: "prod", hint: "careful" }] })`
- `Prompt.AutoComplete` → `await autocomplete({ message: "Region", options })`
- `Prompt.MultiSelect` → `await multiselect({ message: "Features", options, required: false })` → `Value[]`
- `Prompt.String` → `await text({ message: "Project name", placeholder: "my-app", validate: (s) => (s ? undefined : "required") })`
- `Prompt.Toggle` → `await confirm({ message: "Telemetry", active: "on", inactive: "off" })`

**The concept is gone; this is what you write instead (`not-needed`, 8)**

- `Prompt.isPrompt` → Nothing to check: there is no prompt value, only the promise
- `Prompt.Environment` → `process.stdin` / `process.stdout`; override with clack's `input` / `output` options in tests
- `Prompt.Action` → In `@inquirer/core`: call `setState(next)` to re-render or `done(value)` to submit
- `Prompt.ActionDefinition` → Same: `setState` / `done`
- `Prompt.Theme` → Pass `theme` in each call, or wrap the call once: `const ask = (message: string) => input({ message, theme })`
- `Prompt.Any` → `() => Promise<unknown>`
- `Prompt.All` → The return type of `group({ … })` is inferred from the object you pass
- `Prompt.OnSuccess` → Code after the `await`

## Use these instead
Pick one per job; none of them needs a runtime.

- Nothing to install for the basics: `(await readline.createInterface({ input: process.stdin, output: process.stdout }).question("Name? ", { signal }))` from `node:readline/promises`.
- [`@clack/prompts`](https://www.npmjs.com/package/@clack/prompts): text, password, confirm, select, multiselect, autocomplete, path and date prompts. Fits because each prompt is a promise and takes an `AbortSignal`, which is exactly what `airlock({ classify })((signal) => …)` wants.
- [`@inquirer/prompts`](https://www.npmjs.com/package/@inquirer/prompts): input, number, confirm, select, checkbox, search, password and editor prompts. Fits because promise per prompt, `{ signal }` for cancellation, MIT.
- [`@inquirer/core`](https://www.npmjs.com/package/@inquirer/core): hooks-style toolkit for writing a custom prompt (`createPrompt`, `useState`, `useKeypress`). Fits because the custom prompt is still a function returning a promise.

## Notes and gaps
- A prompt in better-effect is a promise from a prompt library. Inside an op it is wrapped once with `airlock({ classify })((signal) => …)`, which gives cancellation (CC-02) and a typed failure. A small helper keeps handlers tidy:

  ```ts reference
  import { isCancel } from "@clack/prompts";

  const ask = <A,>(prompt: (signal: AbortSignal) => Promise<A | symbol>) =>
    op<{ errors: [Cancelled, PromptFailed] }>('loadUser')(async ({ use, fail }) => {
      const answer = await use(airlock({ classify: (cause) => new PromptFailed({ cause }) })(prompt));
      return isCancel(answer) ? fail(new Cancelled()) : (answer as A);
    });
  ```
- Testing: prompts are I/O, so code that must be testable takes the answers as a dep (`deps.ask.confirm(message)`) and tests pass a fake object (CC-03).
- Number prompts are shown with `@inquirer/prompts` because `@clack/prompts` has no numeric prompt; a clack-only project uses `text` with a `validate` function and `Number()`.
- Always guard prompts with `process.stdin.isTTY` (see `cli/TerminalCapabilities`); in CI a prompt is a hang.

---
<!-- file: api/packages/effect/cli/TerminalCapabilities.md -->

# packages/effect/cli/TerminalCapabilities → better-effect
Upstream purpose: Three booleans about the current terminal (can it show colour, can it animate, can it prompt), detected from stdio and environment settings and exposed as a context reference.
Module disposition: platform → `process.stdout.isTTY`, `process.stdin.isTTY`, `process.stdout.hasColors()` and the `NO_COLOR` / `FORCE_COLOR` / `CI` environment variables; a three-field object in `deps` when it must be faked
Package fate: see package summary (cli/index)

## Exports (3)
| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `TerminalCapabilities` | interface | `platform` | `type Term = { canColor: boolean; canAnimate: boolean; canPrompt: boolean }` | Your own three-field type, if you want one |
| `TerminalCapabilities` | const | `not-needed` | A field in the op's declared deps: `deps: { term: Term }`; in tests `{ term: { canColor: false, canAnimate: false, canPrompt: false } }` | No context references (CC-03) |
| `layer` | const | `platform` | `const term = { canColor: process.stdout.hasColors?.() ?? false, canAnimate: !!process.stdout.isTTY && !process.env.CI, canPrompt: !!process.stdin.isTTY && !!process.stdout.isTTY }` | `hasColors()` honours `NO_COLOR` / `FORCE_COLOR`; computed once at the entry point |

## You already have this
Three booleans and a layer to deliver them.

**Built into the language or runtime (`platform`, 2)**

- `TerminalCapabilities.TerminalCapabilities` → `type Term = { canColor: boolean; canAnimate: boolean; canPrompt: boolean }`
- `TerminalCapabilities.layer` → `const term = { canColor: process.stdout.hasColors?.() ?? false, canAnimate: !!process.stdout.isTTY && !process.env.CI, canPrompt: !!process.stdin.isTTY && !!process.stdout.isTTY }`

**The concept is gone; this is what you write instead (`not-needed`, 1)**

- `TerminalCapabilities.TerminalCapabilities` → A field in the op's declared deps: `deps: { term: Term }`; in tests `{ term: { canColor: false, canAnimate: false, canPrompt: false } }`

## Use these instead
Pick one per job; none of them needs a runtime.

- Nothing to install for the basics: `process.stdout.isTTY`, `process.stdin.isTTY`, `process.stdout.hasColors()`; `styleText` from `node:util` already respects `NO_COLOR`.
- [`std-env`](https://www.npmjs.com/package/std-env): runtime, CI and TTY detection (`isCI`, `hasTTY`, `isColorSupported`). Fits because plain constants, works on Node, Bun and Deno.
- [`supports-color`](https://www.npmjs.com/package/supports-color): detects colour depth of a stream, honouring `NO_COLOR` / `FORCE_COLOR`. Fits because a value you read once and pass in `deps`.

## Notes and gaps
- Detection is three expressions over `process`. The packages listed are optional and only earn their place when you need colour depth or a CI-provider list.

---
<!-- file: api/packages/effect/cli/index.md -->

# packages/effect/cli/index → better-effect
Upstream purpose: Barrel of the CLI package (`effect/unstable/cli`): a framework for building command-line tools with typed flags and arguments, subcommands, generated help, shell completions, interactive prompts and a wizard mode, all expressed as effects with services.
Module disposition: out-of-scope → a CLI library of your choice for parsing, help and dispatch, plus a prompt library; handlers call `runMain(op, deps)` from the process-main recipe (`airlocks/main.ts`). better-effect ships no CLI framework (G1 parity row "HTTP, RPC, SQL, CLI, …": out of core)
Package fate: out of scope

## Exports (14)
| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Argument` | namespace-re-export:./Argument.ts | `out-of-scope` | positional entries in the CLI library's definition: `{ type: "positional", required: true }` | See `cli/Argument` |
| `CliConfig` | namespace-re-export:./CliConfig.ts | `out-of-scope` | options passed to the library call: `runCli(main, { rawArgs })` | See `cli/CliConfig` |
| `CliError` | namespace-re-export:./CliError.ts | `out-of-scope` | the library's own usage errors (`CommanderError`); your rules are `NamedError` failures | See `cli/CliError` |
| `CliOutput` | namespace-re-export:./CliOutput.ts | `out-of-scope` | `program.configureHelp({ … })` / `configureOutput({ … })`; `styleText` from `node:util` | See `cli/CliOutput` |
| `Command` | namespace-re-export:./Command.ts | `open` | Q-C14-01. Today: `defineCommand({ meta, args, run: ({ args }) => runMain(op(args), deps) })` with citty and `runMain` from the process-main recipe (`airlocks/main.ts`) | Ship a thin a user-owned cli recipe (DL-05; not listed in recipes-plan.md, name open) (`airlocks/cli.ts`) (handler → `runMain` glue, tagged failure → stderr message and exit code, argv → `decode`), or only document the recipe? G1's parity row lists CLI among recipes, but G2's the `airlocks/` recipes (DL-05) list names no CLI recipe |
| `CommandSpec` | namespace-re-export:./CommandSpec.ts | `out-of-scope` | the library's command objects: `program.commands`, `cmd.options` | See `cli/CommandSpec` |
| `Completions` | namespace-re-export:./Completions.ts | `out-of-scope` | `import tab from "@bomb.sh/tab/citty"; await tab(root)` | See `cli/Completions` |
| `Flag` | namespace-re-export:./Flag.ts | `out-of-scope` | flag entries in the library's definition: `{ type: "string", alias: "p" }` | See `cli/Flag` |
| `GlobalFlag` | namespace-re-export:./GlobalFlag.ts | `out-of-scope` | built-in `--help` / `--version`; other root options read at the entry point and passed in `deps` | See `cli/GlobalFlag` |
| `HelpDoc` | namespace-re-export:./HelpDoc.ts | `out-of-scope` | `await renderUsage(cmd)` (citty) / `program.helpInformation()` (commander) | See `cli/HelpDoc` |
| `Param` | namespace-re-export:./Param.ts | `not-needed` | nothing to import: flags and positionals are entries of one `args` object | See `cli/Param` |
| `Primitive` | namespace-re-export:./Primitive.ts | `standard` | a Standard Schema validator on the argv string: `decode(z.pipe(z.pipe(z.pipe(z.unknown(), z.transform(Number)), z.number()), z.int()))(args.port)` | See `cli/Primitive` |
| `Prompt` | namespace-re-export:./Prompt.ts | `out-of-scope` | `await text({ message: "Name?" })` from `@clack/prompts`; in an op via `airlock({ classify })((signal) => …)` | See `cli/Prompt` |
| `TerminalCapabilities` | namespace-re-export:./TerminalCapabilities.ts | `platform` | `process.stdout.isTTY`, `process.stdin.isTTY`, `process.stdout.hasColors()` | See `cli/TerminalCapabilities` |

## You already have this
`effect/unstable/cli`: an argv parser that needs a runtime, a layer and a service environment before it will read `--help`. The ecosystem solved this a decade ago, several times.

**Built into the language or runtime (`platform`, 1)**

- `index.TerminalCapabilities` → `process.stdout.isTTY`, `process.stdin.isTTY`, `process.stdout.hasColors()`

**Covered by an open standard (`standard`, 1)**

- `index.Primitive` → a Standard Schema validator on the argv string: `decode(z.pipe(z.pipe(z.pipe(z.unknown(), z.transform(Number)), z.number()), z.int()))(args.port)`

**Not ours to ship; this is what you use (`out-of-scope`, 10)**

- `index.Argument` → positional entries in the CLI library's definition: `{ type: "positional", required: true }`
- `index.CliConfig` → options passed to the library call: `runCli(main, { rawArgs })`
- `index.CliError` → the library's own usage errors (`CommanderError`); your rules are `NamedError` failures
- `index.CliOutput` → `program.configureHelp({ … })` / `configureOutput({ … })`; `styleText` from `node:util`
- `index.CommandSpec` → the library's command objects: `program.commands`, `cmd.options`
- `index.Completions` → `import tab from "@bomb.sh/tab/citty"; await tab(root)`
- `index.Flag` → flag entries in the library's definition: `{ type: "string", alias: "p" }`
- `index.GlobalFlag` → built-in `--help` / `--version`; other root options read at the entry point and passed in `deps`
- `index.HelpDoc` → `await renderUsage(cmd)` (citty) / `program.helpInformation()` (commander)
- `index.Prompt` → `await text({ message: "Name?" })` from `@clack/prompts`; in an op via `airlock({ classify })((signal) => …)`

**The concept is gone; this is what you write instead (`not-needed`, 1)**

- `index.Param` → nothing to import: flags and positionals are entries of one `args` object

**Undecided; what you write today (`open`, 1)**

- `index.Command` → Q-C14-01. Today: `defineCommand({ meta, args, run: ({ args }) => runMain(op(args), deps) })` with citty and `runMain` from the process-main recipe (`airlocks/main.ts`)

## Use these instead
One wry line was spent above; here are the tools.

- Nothing to install for the basics: `parseArgs` from `node:util` (flags, short aliases, positionals, tokens) and `node:readline/promises` for a quick question.
- [`citty`](https://www.npmjs.com/package/citty): typed command trees, flags and positionals from plain objects. Fits because handlers are plain `async` functions, so a handler is one `runMain(op, deps)` call; no runtime of its own.
- [`commander`](https://www.npmjs.com/package/commander): the long-standing full-featured CLI parser (variadics, custom parsers, hooks, help). Fits because MIT, no dependencies, async actions; nothing about it knows or cares what runs inside.
- [`@clack/prompts`](https://www.npmjs.com/package/@clack/prompts): text, password, confirm, select, multiselect, autocomplete, path and date prompts. Fits because each prompt is a promise and takes an `AbortSignal`, which is exactly what `airlock({ classify })((signal) => …)` wants.

## Notes and gaps
- **Package fate: out of scope.** The upstream CLI package is a product area. better-effect's job ends at "a handler is an op": the CLI library parses and dispatches, `@better-effect/schema` converts argv strings, `@better-effect/config` merges flags with env, the process-main recipe (`airlocks/main.ts`) `runMain` maps the outcome to an exit code and handles SIGINT/SIGTERM.
- **What better-effect already contributes** (all existing or already proposed, nothing new in this batch): `runMain(op, deps, { exitCode })` (the process-main recipe (`airlocks/main.ts`)), `decode(schema)(input)` (`@better-effect/schema`), `config(schema, source)` and `redacted` / `reveal` (`@better-effect/config`), `airlock` and `NamedError` (`@better-effect/core`), `wire` (`@better-effect/wire`).
- **Open, Q-C14-01:** G1's parity row puts CLI under "thin recipes over existing libraries", while G2's recipe list (Hono, Fastify, AWS Lambda, Cloudflare Workers, Drizzle, Kysely, oRPC, React) has no CLI entry. Decide between (a) no recipe, a documented recipe (the stance taken in these files), or (b) a small a user-owned cli recipe (DL-05; not listed in recipes-plan.md, name open) (`airlocks/cli.ts`) over one library that removes the per-handler `runMain` line and standardises error printing. The recipe is about five lines, which argues for (a).
- **Docs target:** a new better-effect page "Command-line tools: bring a CLI library", next to "Files, paths and terminals: use the runtime". Outline: argv with `parseArgs`; a command tree with a library; handler → `runMain`; converting flags with `decode`; flags over env with `@better-effect/config`; prompts through `airlock`; completions; testing with `runCommand` and fake deps. Every upstream module name appears as a section heading there.
- Library choice in snippets: citty for declarations (plain objects, inferred arg types), commander where a feature is missing from citty (variadic and optional-value flags, per-option hiding, help introspection), `@clack/prompts` for prompts with `@inquirer/prompts` for numeric input. These are examples, not dependencies of any `@better-effect/*` package (C-03).
