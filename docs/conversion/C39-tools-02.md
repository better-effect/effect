# Conversion bundle C39-tools-02 (Conversion batch C39-tools-02 (R6 ledger fixes 29 Nov))


---
<!-- file: api/packages/tools/docgen/Parser.md -->

# packages/tools/docgen/Parser → better-effect

Upstream purpose: Reads TypeScript source files with an AST library and turns every exported interface, function, type alias, constant, re-export, namespace and class into a documentation record: name, signature text, source position and the parsed doc comment (description plus tags such as since, category, example, deprecated). Declarations tagged internal or ignore are left out. The file being parsed is passed around as a service.

Module disposition: tooling → TypeDoc's converter: `await app.convert()` returns a `ProjectReflection`; for a home-made extractor, `ts-morph` plus `comment-parser`

Package fate: see package summary (`packages/tools/docgen/index`)

## Exports (15)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `SourceShape` | interface | `not-needed` | A parameter: `const parseModule = (file: SourceFile, path: string[]) => …` | The "current file" travels as an argument |
| `Source` | class | `not-needed` | Nothing to write; with TypeDoc the file is `reflection.sources?.[0]?.fileName` | A service tag for a value every caller already holds (CC-03: deps are for things you swap, not for loop variables) |
| `parseComment` | const | `tooling` | `const [block] = parse(text); const tags = Object.groupBy(block?.tags ?? [], (t) => t.tag)` (`parse` from `comment-parser`); with TypeDoc: `reflection.comment?.getTag('@since')` | `Object.groupBy` is ES2024 |
| `parseInterfaces` | const | `tooling` | `project.getReflectionsByKind(ReflectionKind.Interface)` | TypeDoc only reports what the entry point exports; `"excludeInternal": true` drops `@internal`, and `@ignore` / `@hidden` drop single declarations |
| `parseFunctions` | const | `tooling` | `project.getReflectionsByKind(ReflectionKind.Function)` | Function-valued `const`s are reported as functions by TypeDoc as well; overloads are `reflection.signatures` |
| `parseTypeAliases` | const | `tooling` | `project.getReflectionsByKind(ReflectionKind.TypeAlias)` |  |
| `parseConstants` | const | `tooling` | `project.getReflectionsByKind(ReflectionKind.Variable)` | The declared or inferred type is `reflection.type?.toString()` |
| `parseExports` | const | `tooling` | `project.getReflectionsByKind(ReflectionKind.Reference)` | Re-exports show up as references to the original declaration, so they are documented once |
| `parseNamespaces` | const | `tooling` | `project.getReflectionsByKind(ReflectionKind.Namespace)` | better-effect sources have no namespaces (erasable syntax only), so this list is empty for `@better-effect/*` |
| `getConstructorDeclarationSignature` | const | `tooling` | `cls.getChildrenByKind(ReflectionKind.Constructor)[0]?.signatures?.[0]?.toString()` | Internal helper upstream |
| `parseClasses` | const | `tooling` | `project.getReflectionsByKind(ReflectionKind.Class)` | Members are `cls.children`; static and instance members are told apart by `child.flags.isStatic` |
| `parseModuleDocumentation` | const | `tooling` | A file-level comment tagged `@module` (or `@packageDocumentation`); read back as `moduleReflection.comment` | Upstream takes the first doc comment of the file; TypeDoc wants the tag so that a comment on the first declaration is not mistaken for it |
| `parseModule` | const | `tooling` | `project.getReflectionsByKind(ReflectionKind.Module)` (one per entry point) |  |
| `parseFile` | const | `tooling` | `project.getReflectionsByKind(ReflectionKind.All).filter((r) => r.sources?.[0]?.fullFileName === file)` | Rarely needed: TypeDoc works per entry point, not per file |
| `parseFiles` | const | `tooling` | `const app = await Application.bootstrapWithPlugins({ entryPoints }); const project = await app.convert()` | `convert()` resolves to `undefined` when the program has compile errors; treat that as a failed build. Sorting is the `sort` option |

## You already have this

Eight functions named `parseSomething`, one per declaration kind, all reading the current file from a service. A function parameter would also have known which file it was.

**The concept is gone; write this instead** (`not-needed`, 2)

- `Parser.SourceShape` (interface) → A parameter: `const parseModule = (file: SourceFile, path: string[]) => …`
- `Parser.Source` → Nothing to write; with TypeDoc the file is `reflection.sources?.[0]?.fileName`

**A mainstream dev tool does this** (`tooling`, 13)

- `Parser.parseComment` → `const [block] = parse(text); const tags = Object.groupBy(block?.tags ?? [], (t) => t.tag)` (`parse` from `comment-parser`); with TypeDoc: `reflection.comment?.getTag('@since')`
- `Parser.parseInterfaces` → `project.getReflectionsByKind(ReflectionKind.Interface)`
- `Parser.parseFunctions` → `project.getReflectionsByKind(ReflectionKind.Function)`
- `Parser.parseTypeAliases` → `project.getReflectionsByKind(ReflectionKind.TypeAlias)`
- `Parser.parseConstants` → `project.getReflectionsByKind(ReflectionKind.Variable)`
- `Parser.parseExports` → `project.getReflectionsByKind(ReflectionKind.Reference)`
- `Parser.parseNamespaces` → `project.getReflectionsByKind(ReflectionKind.Namespace)`
- `Parser.getConstructorDeclarationSignature` → `cls.getChildrenByKind(ReflectionKind.Constructor)[0]?.signatures?.[0]?.toString()`
- `Parser.parseClasses` → `project.getReflectionsByKind(ReflectionKind.Class)`
- `Parser.parseModuleDocumentation` → A file-level comment tagged `@module` (or `@packageDocumentation`); read back as `moduleReflection.comment`
- `Parser.parseModule` → `project.getReflectionsByKind(ReflectionKind.Module)` (one per entry point)
- `Parser.parseFile` → `project.getReflectionsByKind(ReflectionKind.All).filter((r) => r.sources?.[0]?.fullFileName === file)`
- `Parser.parseFiles` → `const app = await Application.bootstrapWithPlugins({ entryPoints }); const project = await app.convert()`

## Use these instead

Eight functions named `parseSomething`, one per declaration kind, all reading the current file from a service. A function parameter would also have known which file it was.

- [`typedoc`](https://www.npmjs.com/package/typedoc): API reference generator driven by the TypeScript compiler. Reads plain TSDoc/JSDoc on plain exports, so nothing in a `@better-effect/*` package has to be written for the doc tool
- [`ts-morph`](https://www.npmjs.com/package/ts-morph): TypeScript AST wrapper, for a home-made extractor. Synchronous plain objects; the same library upstream uses, without the wrapper around it
- [`comment-parser`](https://www.npmjs.com/package/comment-parser): JSDoc block parser. One function, returns plain data; replaces the unmaintained `doctrine` that upstream depends on

## Notes and gaps

- Failures: upstream collects one error string per file and reports them together. TypeDoc logs through `app.logger` and `"treatWarningsAsErrors": true` plus `"validation": { "notExported": true, "invalidLink": true, "notDocumented": true }` turns the same findings into a failing exit code.
- If the project ever needs its own extractor (for example for `api-manifest.json`, Q-C39-01), it is an ordinary script: `new Project({ tsConfigFilePath })` from `ts-morph`, then `sourceFile.getInterfaces().filter((d) => d.isExported())` and friends. It does not need `Op`; a build script that fails should throw.
- No export of this module has a runtime counterpart in `@better-effect/*`.

---
<!-- file: api/packages/tools/docgen/Printer.md -->

# packages/tools/docgen/Printer → better-effect

Upstream purpose: Turns the documentation records into Markdown: one page per module with an overview, a table-of-contents marker, declarations grouped by category then sorted by name, signatures in code fences, examples, since and deprecation notes, a front-matter header for the docs site, and a Prettier pass over the result.

Module disposition: tooling → `typedoc-plugin-markdown` renders the pages; `prettier --write docs/api` formats them

Package fate: see package summary (`packages/tools/docgen/index`)

## Exports (5)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Printable` | type | `tooling` | `import type { DeclarationReflection } from 'typedoc'` | One reflection type with a `kind` field instead of a union of seven record classes |
| `print` | const | `tooling` | Nothing to call: `await app.generateDocs(project, 'docs/api')` renders every declaration with the active theme | Per-kind rendering is a theme concern; customise through the Markdown plugin's options rather than a switch statement of your own |
| `printModule` | const | `tooling` | `npx typedoc --plugin typedoc-plugin-markdown --out docs/api`; grouping via `@category` tags and `"categorizeByGroup": false, "defaultCategory": "utils", "categoryOrder": ["constructors", "*"]` | Upstream's fallback category is also called "utils" |
| `printFrontMatter` | const | `platform` | `const frontMatter = (title: string, order: number) => '---\ntitle: ' + title + '\nnav_order: ' + order + '\n---\n'` | String concatenation. Most site generators (VitePress, Starlight, Docusaurus) build the sidebar from the file tree and do not need it at all |
| `prettify` | function | `tooling` | `const pretty = await prettier.format(markdown, { parser: 'markdown', printWidth: 120 })`, or `prettier --write "docs/api/**/*.md"` after the build | Upstream turns a formatter failure into a defect; here a rejected promise in a build script is the same thing with less ceremony |

## You already have this

A Markdown printer for a doc model for a parser for a doc generator. Each layer is someone's plugin already.

**Already in the language or runtime** (`platform`, 1)

- `Printer.printFrontMatter` → `const frontMatter = (title: string, order: number) => '---\ntitle: ' + title + '\nnav_order: ' + order + '\n---\n'`

**A mainstream dev tool does this** (`tooling`, 4)

- `Printer.Printable` (type) → `import type { DeclarationReflection } from 'typedoc'`
- `Printer.print` → Nothing to call: `await app.generateDocs(project, 'docs/api')` renders every declaration with the active theme
- `Printer.printModule` → `npx typedoc --plugin typedoc-plugin-markdown --out docs/api`; grouping via `@category` tags and `"categorizeByGroup": false, "defaultCategory": "utils", "categoryOrder": ["constructors", "*"]`
- `Printer.prettify` → `const pretty = await prettier.format(markdown, { parser: 'markdown', printWidth: 120 })`, or `prettier --write "docs/api/**/*.md"` after the build

## Use these instead

A Markdown printer for a doc model for a parser for a doc generator. Each layer is someone's plugin already.

- [`typedoc-plugin-markdown`](https://www.npmjs.com/package/typedoc-plugin-markdown): Markdown output for TypeDoc. project rule: docs are Markdown; the output drops into any static site generator
- [`prettier`](https://www.npmjs.com/package/prettier): Formats the generated Markdown. Already in every repo; a CLI call, not an API to wrap
- [`@microsoft/api-documenter`](https://www.npmjs.com/package/@microsoft/api-documenter): Markdown or YAML pages from API Extractor's `.api.json`. The alternative renderer if the API Extractor route is chosen in Q-C39-01

## Notes and gaps

- Table of contents: upstream leaves a marker comment for a TOC tool to fill in. Static site generators render an on-page outline from headings, so no marker and no TOC package is needed.
- The better-effect reference additionally has to show a stability tag per export (CC-11 Stability and versioning). That is a rendering of a doc tag and depends on the vocabulary chosen in Q-C39-02.

---
<!-- file: api/packages/tools/docgen/index.md -->

# packages/tools/docgen/index → better-effect

Upstream purpose: Barrel of upstream's own documentation generator: it re-exports the five library modules (configuration loading, the pipeline that type-checks examples and writes pages, the documentation data model, the Markdown printer and the source parser) as namespaces.

Module disposition: tooling → TypeDoc (`npx typedoc`) with `typedoc-plugin-markdown`; configuration is `typedoc.json`

Package fate: not needed: no `@better-effect/docgen`. API reference pages come from TypeDoc (`typedoc` with `typedoc-plugin-markdown`), the committed API report for the diff gate (QG-06) from API Extractor, and runnable examples from a Vitest doctest plugin (see `packages/tools/doctest/index`). Which of those feeds `api-manifest.json` is open (Q-C39-01, on `jsdocs/Jsdocs#JSDocModel`). This row states the fate for the whole docgen package; the part 1 modules converted in C38 (Configuration, Core, Domain, Checker, CLI) refer to it

## Exports (5)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Configuration` | namespace-re-export | `tooling` | `typedoc.json`: `{ "entryPoints": ["packages/*"], "entryPointStrategy": "packages", "plugin": ["typedoc-plugin-markdown"], "out": "docs/api", "excludeInternal": true }` | A JSON file with a published schema; no config service, no config layer. Row-level mapping of the module is in C38 |
| `Core` | namespace-re-export | `tooling` | `npx typedoc` in the `docs` script; examples are checked by the test run (`vitest` with a doctest plugin), not by the doc build | Upstream writes each example to a temp file and spawns a type-check and a runner per build; here that is a test concern (see `doctest/index`) |
| `Domain` | namespace-re-export | `tooling` | `import type { ProjectReflection, DeclarationReflection } from 'typedoc'`, or the JSON written by `typedoc --json docs/api.json` | The reflection tree is the data model; nobody has to maintain a second one |
| `Printer` | namespace-re-export | `tooling` | `"plugin": ["typedoc-plugin-markdown"]` in `typedoc.json` | See `docgen/Printer` |
| `Parser` | namespace-re-export | `tooling` | `const project = await (await Application.bootstrapWithPlugins({ entryPoints: ['src/index.ts'] })).convert()` | See `docgen/Parser` |

## You already have this

A documentation generator, written in the framework it documents, to document the framework. TypeDoc was not busy.

**A mainstream dev tool does this** (`tooling`, 5)

- `index.Configuration` → `typedoc.json`: `{ "entryPoints": ["packages/*"], "entryPointStrategy": "packages", "plugin": ["typedoc-plugin-markdown"], "out": "docs/api", "excludeInternal": true }`
- `index.Core` → `npx typedoc` in the `docs` script; examples are checked by the test run (`vitest` with a doctest plugin), not by the doc build
- `index.Domain` → `import type { ProjectReflection, DeclarationReflection } from 'typedoc'`, or the JSON written by `typedoc --json docs/api.json`
- `index.Printer` → `"plugin": ["typedoc-plugin-markdown"]` in `typedoc.json`
- `index.Parser` → `const project = await (await Application.bootstrapWithPlugins({ entryPoints: ['src/index.ts'] })).convert()`

## Use these instead

A documentation generator, written in the framework it documents, to document the framework. TypeDoc was not busy.

- [`typedoc`](https://www.npmjs.com/package/typedoc): API reference generator driven by the TypeScript compiler. Reads plain TSDoc/JSDoc on plain exports, so nothing in a `@better-effect/*` package has to be written for the doc tool
- [`typedoc-plugin-markdown`](https://www.npmjs.com/package/typedoc-plugin-markdown): Markdown output for TypeDoc. project rule: docs are Markdown; the output drops into any static site generator
- [`@microsoft/api-extractor`](https://www.npmjs.com/package/@microsoft/api-extractor): API report (`.api.md`), doc model (`.api.json`) and `.d.ts` rollup. The report is a reviewable text file, which is what the API diff gate in QG-06 needs

## Notes and gaps

- Package fate (decided here, C38 references it): `@effect/docgen` → not needed, replaced by mainstream tooling. Nothing in it is a runtime concern, and nothing in better-effect's design (G2 building blocks) lists a doc generator.
- What the upstream tool enforces and where that goes: missing `@since` and missing descriptions → lint rules (`eslint-plugin-jsdoc`, or API Extractor's missing-release-tag message; tag vocabulary is Q-C39-02 on `jsdocs/Jsdocs#JSDocStability`); examples that do not compile or run → the doctest plugin in the test run; one page per module sorted by category → TypeDoc `@category` plus `categoryOrder`.
- Caveat (source: `npm view typedoc peerDependencies`, `npm view @microsoft/api-extractor dependencies`): TypeDoc 0.28 accepts TypeScript 5.0 to 6.0, and API Extractor bundles TypeScript 6.0. Both use the JavaScript compiler API, so the docs job keeps a TypeScript 6 devDependency even when builds use the native compiler (C-09 is about what users need, not about our docs job).
- CC-12 AI readiness asks for `llms.txt` and an API manifest per version. Neither TypeDoc nor API Extractor writes `llms.txt`; it is a short script over the JSON output. Recorded under Q-C39-01 so it is not lost.

---
<!-- file: api/packages/tools/doctest/Plugin.md -->

# packages/tools/doctest/Plugin → better-effect

Upstream purpose: A Vite plugin factory. It resolves and loads two kinds of virtual modules (a collector per documentation file that registers one test per snippet, and one module per snippet), caches extracted snippets per file version, resolves a snippet's imports relative to its original file, keeps Markdown line numbers right in source maps, and installs its own test runner unless one is configured.

Module disposition: tooling → `doctest()` from `vite-plugin-doctest`

Package fate: see package summary (`packages/tools/doctest/index`)

## Exports (1)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `plugin` | const | `tooling` | `export default defineConfig({ plugins: [doctest()], test: { include: ['test/**/*.test.ts'], includeSource: ['src/**/*.ts', 'docs/**/*.md'] } })` | `defineConfig` from `vitest/config`, `doctest` from `vite-plugin-doctest`. Shared imports for Markdown snippets go in `doctest({ markdown: { preamble } })` |

## You already have this

One export. It is the whole product, and it is spelled `doctest()` elsewhere.

**A mainstream dev tool does this** (`tooling`, 1)

- `Plugin.plugin` → `export default defineConfig({ plugins: [doctest()], test: { include: ['test/**/*.test.ts'], includeSource: ['src/**/*.ts', 'docs/**/*.md'] } })`

## Use these instead

One export. It is the whole product, and it is spelled `doctest()` elsewhere.

- [`vite-plugin-doctest`](https://www.npmjs.com/package/vite-plugin-doctest): Runs fenced examples in JSDoc and Markdown as Vitest tests. Snippets are plain TypeScript with `expect`; an op in an example is just `await run(op, deps)`
- [`vitest`](https://www.npmjs.com/package/vitest): The test runner the snippets execute in. Stock runner, stock `expect`; `@better-effect/test` helpers work inside snippets unchanged
- [`twoslash`](https://www.npmjs.com/package/twoslash): Type-checks code fences and attaches compiler output to them. Catches examples that stopped compiling without running them; used at site build time

## Notes and gaps

- A better-effect example under this setup, for the docs style guide: a fence marked `ts @import.meta.vitest` containing `const r = await run(getUser('u1'), fakeDeps({ db }))` and `expect(r).toEqual({ kind: 'ok', value: { id: 'u1' } })`. The exact `Result` field names follow the "Result" page; nothing in the snippet is doctest-specific.
- MDX: upstream treats `.mdx` like Markdown. Check the replacement plugin against the docs site's MDX files before relying on it; if it does not pick them up, the fallback is `twoslash` at site build (type-check only).

---
<!-- file: api/packages/tools/doctest/Protocol.md -->

# packages/tools/doctest/Protocol → better-effect

Upstream purpose: The naming scheme for the plugin's virtual modules: two id prefixes (collector and snippet), a query-parameter marker for resolved ids, a request record (file, optional snippet index, optional content version), and functions that build and parse those ids with URL search parameters.

Module disposition: not-needed → nothing: an installed plugin keeps its ids to itself; if you write a Vite plugin, `URLSearchParams` is the whole toolkit

Package fate: see package summary (`packages/tools/doctest/index`)

## Exports (9)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `collectorPrefix` | const | `not-needed` | Nothing to write; in your own plugin: `const prefix = 'virtual:my-doctest/collector?'` | Vite convention: user-facing virtual ids start with `virtual:` |
| `snippetPrefix` | const | `not-needed` | Nothing to write; in your own plugin: `const prefix = 'virtual:my-doctest/snippet?'` |  |
| `resolvedMarker` | const | `not-needed` | Nothing to write; a resolved virtual id conventionally starts with `'\0'` | Upstream keeps the real file path and adds a query marker so that relative imports still resolve |
| `Request` | interface | `not-needed` | `type Request = { file: string; index?: number; version?: string }` | A three-field object type, if you need it |
| `request` | const | `platform` | `const q = new URLSearchParams(id.slice(prefix.length)); const file = q.get('file'); const index = q.get('index')` | Return `undefined` when `file` is null or `index` is not `/^\d+$/` |
| `resolvedRequest` | const | `platform` | `const [file, query = ''] = id.split('?'); const kind = new URLSearchParams(query).get('my-doctest')` |  |
| `resolvedId` | const | `platform` | `const id = file + '?' + new URLSearchParams({ 'my-doctest': kind, index: String(index) })` |  |
| `collectorId` | const | `platform` | `const id = prefix + new URLSearchParams({ file })` |  |
| `snippetId` | const | `platform` | `const id = prefix + new URLSearchParams({ file, index: String(index) })` |  |

## You already have this

Nine public exports describing how a plugin talks to itself.

**Already in the language or runtime** (`platform`, 5)

- `Protocol.request` → `const q = new URLSearchParams(id.slice(prefix.length)); const file = q.get('file'); const index = q.get('index')`
- `Protocol.resolvedRequest` → `const [file, query = ''] = id.split('?'); const kind = new URLSearchParams(query).get('my-doctest')`
- `Protocol.resolvedId` → `const id = file + '?' + new URLSearchParams({ 'my-doctest': kind, index: String(index) })`
- `Protocol.collectorId` → `const id = prefix + new URLSearchParams({ file })`
- `Protocol.snippetId` → `const id = prefix + new URLSearchParams({ file, index: String(index) })`

**The concept is gone; write this instead** (`not-needed`, 4)

- `Protocol.collectorPrefix` → Nothing to write; in your own plugin: `const prefix = 'virtual:my-doctest/collector?'`
- `Protocol.snippetPrefix` → Nothing to write; in your own plugin: `const prefix = 'virtual:my-doctest/snippet?'`
- `Protocol.resolvedMarker` → Nothing to write; a resolved virtual id conventionally starts with `'\0'`
- `Protocol.Request` (interface) → `type Request = { file: string; index?: number; version?: string }`

## Use these instead

Nine public exports describing how a plugin talks to itself.

- Nothing to install: `URLSearchParams`, `String.prototype.startsWith`
- [`vite-plugin-doctest`](https://www.npmjs.com/package/vite-plugin-doctest): Runs fenced examples in JSDoc and Markdown as Vitest tests. Snippets are plain TypeScript with `expect`; an op in an example is just `await run(op, deps)`

## Notes and gaps

- Shown only because nothing is dropped from the mapping. A better-effect user never touches this layer.

---
<!-- file: api/packages/tools/doctest/Runner.md -->

# packages/tools/doctest/Runner → better-effect

Upstream purpose: Wraps a Vitest runner class so that, during collection, any file whose text contains the snippet marker is imported through the plugin's collector module (with a content hash as version) instead of being executed itself.

Module disposition: tooling → the stock Vitest runner; marked files are selected by `test.includeSource`

Package fate: see package summary (`packages/tools/doctest/index`)

## Exports (1)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `wrap` | const | `tooling` | Nothing to write: `test: { includeSource: ['src/**/*.ts'] }`; leave `test.runner` unset | A custom runner is only needed for upstream's collector indirection. If you already have a custom runner, it stays as it is |

## You already have this

A subclass of the test runner whose job is to not run the file.

**A mainstream dev tool does this** (`tooling`, 1)

- `Runner.wrap` → Nothing to write: `test: { includeSource: ['src/**/*.ts'] }`; leave `test.runner` unset

## Use these instead

A subclass of the test runner whose job is to not run the file.

- [`vite-plugin-doctest`](https://www.npmjs.com/package/vite-plugin-doctest): Runs fenced examples in JSDoc and Markdown as Vitest tests. Snippets are plain TypeScript with `expect`; an op in an example is just `await run(op, deps)`
- [`vitest`](https://www.npmjs.com/package/vitest): Provides `includeSource` and in-source testing. No custom runner to maintain across Vitest majors

## Notes and gaps

- Content hashing for cache busting (`createHash('sha256')` upstream) is Vite's module graph's job under the replacement plugin.

---
<!-- file: api/packages/tools/doctest/Runtime.md -->

# packages/tools/doctest/Runtime → better-effect

Upstream purpose: The two helpers that generated snippet modules import: an equality assertion that compares with upstream's structural-equality trait and falls back to a deep-equality assertion for the error message, and a thin alias of the Vitest `test` function.

Module disposition: tooling → `expect(actual).toEqual(expected)` and `test` from `vitest`

Package fate: see package summary (`packages/tools/doctest/index`)

## Exports (2)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `assertEquals` | const | `tooling` | `expect(actual).toEqual(expected)`; without a runner: `assert.deepStrictEqual(actual, expected)` | better-effect values are plain data. For a NamedError failure compare fields or use `toMatchObject({ name: 'UserNotFound' })` |
| `test` | const | `tooling` | `test('adds two numbers', async () => { … })` from `vitest` | The alias exists upstream so generated code has one import source |

## You already have this

An equality assertion that needs its own trait to compare two values. Plain data compares with `toEqual`.

**A mainstream dev tool does this** (`tooling`, 2)

- `Runtime.assertEquals` → `expect(actual).toEqual(expected)`; without a runner: `assert.deepStrictEqual(actual, expected)`
- `Runtime.test` → `test('adds two numbers', async () => { … })` from `vitest`

## Use these instead

An equality assertion that needs its own trait to compare two values. Plain data compares with `toEqual`.

- Nothing to install: `node:assert/strict` (`assert.deepStrictEqual`) if you would rather not import the test runner
- [`vitest`](https://www.npmjs.com/package/vitest): `expect`, `test`. Results, `settle` outcomes and NamedError failures are plain objects, so deep equality is the right comparison (no Equal trait: C08 `Equal` → not-needed)

## Notes and gaps

- If Q-C39-03 lands on a `// =>` convention, the generated assertion would be exactly `expect(actual).toEqual(expected)`; no runtime helper module is needed either way.

---
<!-- file: api/packages/tools/doctest/Source.md -->

# packages/tools/doctest/Source → better-effect

Upstream purpose: Finds runnable snippets in text: scans doc-comment blocks (or the whole file for Markdown/MDX) for code fences whose info string starts with ts/typescript and contains the marker, strips the comment gutter, and returns each snippet's code, starting line and optional name taken from the fence metadata. Also a helper that reads a file and picks the format from its extension.

Module disposition: tooling → the doctest plugin's own extractor; for a custom checker, a Markdown parser (`mdast-util-from-markdown`) instead of regular expressions

Package fate: see package summary (`packages/tools/doctest/index`)

## Exports (5)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Snippet` | interface | `tooling` | `type Snippet = { source: string; line: number; name: string \| undefined }`; from mdast: `{ source: node.value, line: node.position?.start.line, name: /name="([^"]+)"/.exec(node.meta ?? '')?.[1] }` | Plain object type |
| `SourceFormat` | type | `not-needed` | `type SourceFormat = 'jsdoc' \| 'markdown'` | A two-member string union; inline it |
| `isMarkdown` | const | `platform` | `const isMarkdown = /\.mdx?$/.test(file)` | Or `path.extname(file)` |
| `extract` | const | `tooling` | `const blocks = fromMarkdown(text).children.filter((n) => n.type === 'code' && n.lang === 'ts' && n.meta?.includes('import.meta.vitest'))` | Top-level fences only, which is what docs pages have; use `unist-util-visit`-style walking for fences nested in lists. Inside doc comments, run it on each `comment-parser` block's description |
| `extractFile` | const | `platform` | `const text = await readFile(file, 'utf8')` (`node:fs/promises`), then the line above | Reading a file is `readFile` |

## You already have this

Markdown parsing by regular expression. It works until a fence contains a fence.

**Already in the language or runtime** (`platform`, 2)

- `Source.isMarkdown` → `const isMarkdown = /\.mdx?$/.test(file)`
- `Source.extractFile` → `const text = await readFile(file, 'utf8')` (`node:fs/promises`), then the line above

**The concept is gone; write this instead** (`not-needed`, 1)

- `Source.SourceFormat` (type) → `type SourceFormat = 'jsdoc' | 'markdown'`

**A mainstream dev tool does this** (`tooling`, 2)

- `Source.Snippet` (interface) → `type Snippet = { source: string; line: number; name: string | undefined }`; from mdast: `{ source: node.value, line: node.position?.start.line, name: /name="([^"]+)"/.exec(node.meta ?? '')?.[1] }`
- `Source.extract` → `const blocks = fromMarkdown(text).children.filter((n) => n.type === 'code' && n.lang === 'ts' && n.meta?.includes('import.meta.vitest'))`

## Use these instead

Markdown parsing by regular expression. It works until a fence contains a fence.

- [`vite-plugin-doctest`](https://www.npmjs.com/package/vite-plugin-doctest): Runs fenced examples in JSDoc and Markdown as Vitest tests. Snippets are plain TypeScript with `expect`; an op in an example is just `await run(op, deps)`
- [`mdast-util-from-markdown`](https://www.npmjs.com/package/mdast-util-from-markdown): Markdown to syntax tree, with positions. Gives `lang`, `meta`, `value` and line numbers per code block without hand-written fence regexes
- [`comment-parser`](https://www.npmjs.com/package/comment-parser): JSDoc block parser. For snippets inside doc comments: handles the comment gutter for you

## Notes and gaps

- Only relevant if the project writes its own snippet checker (for example for the conversion bundles, which are Markdown-only). Otherwise the installed plugin does this internally.

---
<!-- file: api/packages/tools/doctest/Transform.md -->

# packages/tools/doctest/Transform → better-effect

Upstream purpose: Rewrites a snippet so that a trailing `// => expected` comment after an expression statement, or after a single `const x = …` declaration, becomes a call to the equality helper comparing the expression with the expected expression. It parses the snippet to find statement boundaries, rejects misplaced markers with a file-and-line error, and keeps line positions stable.

Module disposition: open → Q-C39-03; today: explicit `expect(…)` calls in the snippet, which `vite-plugin-doctest` runs as they are

Package fate: see package summary (`packages/tools/doctest/index`)

## Exports (1)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `transform` | const | `open` | Q-C39-03. Today: `expect(add(1, 2)).toBe(3)` written in the snippet. If adopted: a repo-internal Vite plugin that turns `add(1, 2) // => 3` into `expect(add(1, 2)).toEqual(3)` with `magic-string` | Do better-effect docs adopt the trailing `// => value` assertion convention (shorter, reads like a REPL, needs a home-made transform in the docs toolchain of roughly 150 lines) or plain `expect` calls (works with the off-the-shelf plugin today, slightly noisier examples)? Assumption in these files: plain `expect` |

## You already have this

Turning a comment into an assertion is the one genuinely nice idea in the package. Whether it is nice enough to maintain a source transform for is a fair question.

Not in this list because they are decisions, not replacements: 1 `open` (see the table and the notes).

## Use these instead

Turning a comment into an assertion is the one genuinely nice idea in the package. Whether it is nice enough to maintain a source transform for is a fair question.

- [`vite-plugin-doctest`](https://www.npmjs.com/package/vite-plugin-doctest): Runs fenced examples in JSDoc and Markdown as Vitest tests. Snippets are plain TypeScript with `expect`; an op in an example is just `await run(op, deps)`
- [`magic-string`](https://www.npmjs.com/package/magic-string): String edits that keep a source map. What a home-made `// =>` transform would be built on, should Q-C39-03 go that way
- [`oxc-parser`](https://www.npmjs.com/package/oxc-parser): Fast TypeScript parser. Finds statement ends for the transform; no type-checker needed

## Notes and gaps

- Open, Q-C39-03: `// =>` convention or plain `expect`. Arguments for the convention: examples read as "call → value", and a `Result` prints well (`// => { ok: true, value: 3 }`). Against: a custom transform to maintain, editors do not type-check the comment, and CC-10 Tooling says conveniences are never requirements. Either way it lives in the docs toolchain, not in a published `@better-effect/*` package.
- Upstream's rules worth copying if the convention is adopted: the marker must trail a complete statement on the same line; promises are not awaited implicitly; `let`, `var`, destructuring and multi-declarations are rejected.

---
<!-- file: api/packages/tools/doctest/index.md -->

# packages/tools/doctest/index → better-effect

Upstream purpose: Barrel of a Vitest/Vite plugin that finds marked TypeScript code fences in doc comments, Markdown and MDX files and runs each one as its own test module. It re-exports the plugin, the virtual-module id scheme, a test-runner wrapper, the two runtime helpers injected into snippets, the snippet extractor and the assertion-comment transform.

Module disposition: tooling → `vite-plugin-doctest` in `vitest.config.ts`: `plugins: [doctest()]`, `test: { includeSource: ['src/**/*.ts', 'docs/**/*.md'] }`

Package fate: not needed: no `@better-effect/doctest`. Documentation examples run as Vitest tests through `vite-plugin-doctest` (same idea, same `import.meta.vitest` fence marker family) and are type-checked for the website by `twoslash`. `@better-effect/test` supplies what the snippets call (`fakeClock`, `fakeDeps`), not a snippet runner. One convention question is open: Q-C39-03 on `doctest/Transform#transform`

## Exports (6)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Plugin` | namespace-re-export | `tooling` | `import { doctest } from 'vite-plugin-doctest'` then `plugins: [doctest()]` | See `doctest/Plugin` |
| `Protocol` | namespace-re-export | `not-needed` | Nothing to write: virtual module ids are private to whichever plugin you install | An id scheme between a plugin and itself |
| `Runner` | namespace-re-export | `tooling` | Nothing to write: the plugin transforms files matched by `test.includeSource`, so the stock Vitest runner collects them | See `doctest/Runner` |
| `Runtime` | namespace-re-export | `tooling` | `expect(actual).toEqual(expected)` and `test(name, fn)` from `vitest` | See `doctest/Runtime` |
| `Source` | namespace-re-export | `tooling` | Nothing to call; for a custom checker `fromMarkdown(text).children.filter((n) => n.type === 'code' && n.lang === 'ts')` (`mdast-util-from-markdown`) | See `doctest/Source` |
| `Transform` | namespace-re-export | `open` | Q-C39-03. Today: write the assertion in the snippet, `expect(add(1, 2)).toBe(3)` | See `doctest/Transform#transform` for the question |

## You already have this

Six modules so that a comment can be a test. The idea is good; it is also already on npm.

**The concept is gone; write this instead** (`not-needed`, 1)

- `index.Protocol` → Nothing to write: virtual module ids are private to whichever plugin you install

**A mainstream dev tool does this** (`tooling`, 4)

- `index.Plugin` → `import { doctest } from 'vite-plugin-doctest'` then `plugins: [doctest()]`
- `index.Runner` → Nothing to write: the plugin transforms files matched by `test.includeSource`, so the stock Vitest runner collects them
- `index.Runtime` → `expect(actual).toEqual(expected)` and `test(name, fn)` from `vitest`
- `index.Source` → Nothing to call; for a custom checker `fromMarkdown(text).children.filter((n) => n.type === 'code' && n.lang === 'ts')` (`mdast-util-from-markdown`)

Not in this list because they are decisions, not replacements: 1 `open` (see the table and the notes).

## Use these instead

Six modules so that a comment can be a test. The idea is good; it is also already on npm.

- [`vite-plugin-doctest`](https://www.npmjs.com/package/vite-plugin-doctest): Runs fenced examples in JSDoc and Markdown as Vitest tests. Snippets are plain TypeScript with `expect`; an op in an example is just `await run(op, deps)`
- [`twoslash`](https://www.npmjs.com/package/twoslash): Type-checks code fences and attaches compiler output to them. Catches examples that stopped compiling without running them; used at site build time
- [`typescript-docs-verifier`](https://www.npmjs.com/package/typescript-docs-verifier): Compiles every TypeScript block in Markdown files. Smallest option: no test runner, good for README-only packages

## Notes and gaps

- Why this matters for better-effect: CC-14 Proofs says every claim has a reproducible test, and the conversion docs contain several thousand snippets. Running the doc examples in CI is the cheap way to keep them honest, so the capability is wanted; the package is not.
- Marker spelling differs: upstream writes `ts import.meta.vitest` after the fence, `vite-plugin-doctest` writes `ts @import.meta.vitest` (and `ts:file.ts@import.meta.vitest` in Markdown). A codemod for docs is a one-line regex.
- Upstream collects doc files through generated collector modules and therefore cannot also run native in-source tests in the same files. With the replacement plugin the documented behaviour is the stock `includeSource` mechanism.
- Open: Q-C39-03 (trailing `// =>` assertion convention).

---
<!-- file: api/packages/tools/graphql-generator/Config.md -->

# packages/tools/graphql-generator/Config → better-effect

Upstream purpose: The configuration file shape for a GraphQL code generator: where the schema and the operation documents are, a mapping from custom GraphQL scalars to validator codecs, where the shared output module goes, and which import extension generated files use. The default export of a config file is decoded against this shape, and a helper only gives the file type checking.

Module disposition: out-of-scope → `codegen.ts` with `defineConfig` from `@graphql-codegen/cli`: `schema`, `documents`, and `config: { scalars: { DateTime: 'string' } }`

Package fate: see package summary (`packages/tools/graphql-generator/main`)

## Exports (4)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `ScalarSpecifier` | const | `out-of-scope` | A string like `'./scalars.ts#GitObjectID'`; with codegen it is a type name instead: `config: { scalars: { GitObjectID: 'string' } }` | Upstream points at a runtime codec; the codegen route maps to a TypeScript type. For runtime validation use the valibot plugin and `decode(schema)(input)` |
| `Config` | const | `out-of-scope` | `const config: CodegenConfig = { schema: './schema/github.graphql', documents: ['src/**/*.graphql'], generates: { 'src/gql/': { preset: 'client' } } }` | Same keys (`schema`, `documents`), different spelling. Default scalar mappings (`DateTime` as a date, unknown scalars as JSON) are a decision you now make in `scalars` |
| `Config` | type | `out-of-scope` | `import type { CodegenConfig } from '@graphql-codegen/cli'` | Same name in the type namespace of the replacement tool |
| `defineConfig` | const | `out-of-scope` | `export default { schema, documents } satisfies CodegenConfig` | An identity function that exists for inference; `satisfies` does the same with no import |

## You already have this

A config schema for a generator we do not ship, spelled `defineConfig` in the tool you will use instead.

**Not provided; what to write instead** (`out-of-scope`, 4)

- `Config.ScalarSpecifier` → A string like `'./scalars.ts#GitObjectID'`; with codegen it is a type name instead: `config: { scalars: { GitObjectID: 'string' } }`
- `Config.Config` → `const config: CodegenConfig = { schema: './schema/github.graphql', documents: ['src/**/*.graphql'], generates: { 'src/gql/': { preset: 'client' } } }`
- `Config.Config` (type) → `import type { CodegenConfig } from '@graphql-codegen/cli'`
- `Config.defineConfig` → `export default { schema, documents } satisfies CodegenConfig`

## Use these instead

A config schema for a generator we do not ship, spelled `defineConfig` in the tool you will use instead.

- [`@graphql-codegen/cli`](https://www.npmjs.com/package/@graphql-codegen/cli): Generates typed documents and types from a schema plus operation files, with `--watch` and `--check`-style CI runs. Config file is `codegen.ts`; output is plain TypeScript, no runtime
- [`graphql-config`](https://www.npmjs.com/package/graphql-config): Shared `schema` and `documents` config read by editors and tools. The upstream config keys were chosen to be compatible with it; here you use it directly
- [`gql.tada`](https://www.npmjs.com/package/gql.tada): Types GraphQL documents straight from the schema with the TypeScript compiler, no generated files. No build step at all; pairs with `graphql-config` for editor support

## Notes and gaps

- GraphQL is out of scope (decided area fate). Reference Q-C20-01 for whether a thin a user-owned graphql recipe (DL-05; not listed in recipes-plan.md, name open) (`airlocks/graphql.ts`) or a docs recipe is wanted; this module adds no new question.
- Upstream decodes the config with its own schema library. A better-effect project that wants to check its own config file would write `decode(z.object({ schema: z.string(), documents: z.array(z.string()) }))(raw)`; this is only worth doing for a home-made generator.

---
<!-- file: api/packages/tools/graphql-generator/Generator.md -->

# packages/tools/graphql-generator/Generator → better-effect

Upstream purpose: The programmatic core of the generator. It takes a decoded config and a working directory, finds the schema and the documents, and returns the full text of every module to write, the files that are now stale and should be deleted, and a list of diagnostics. It does no writing itself. Generated code defines a validator per operation result, handles unions and interfaces by typename, folds conditional-field directives, and breaks cycles in input types.

Module disposition: out-of-scope → `generate(configFile)` from `@graphql-codegen/cli` (`import { generate } from '@graphql-codegen/cli'`) with `{ config, write: false }`

Package fate: see package summary (`packages/tools/graphql-generator/main`)

## Exports (5)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `GeneratedFile` | interface | `out-of-scope` | `type GeneratedFile = { path: string; content: string }`; codegen's `generate` with `write: false` returns `Types.FileOutput[]` with `filename` and `content` | Plain two-field record |
| `Diagnostic` | interface | `out-of-scope` | `type Diagnostic = { level: 'error' \| 'warning'; message: string; file?: string }`; codegen reports through thrown errors and its logger | Make your own record if you write a generator |
| `GenerateResult` | interface | `out-of-scope` | `type GenerateResult = { files: GeneratedFile[]; deletes: string[]; diagnostics: Diagnostic[] }` | Dry-run output. Stale-file deletion is not done by codegen; add a `git status --porcelain` check in CI |
| `ConfigError` | re-export | `out-of-scope` | `type ConfigError = { name: 'ConfigError'; message: string }` if you wrap a generator in an op; otherwise let codegen throw | NamedError failure for "config does not fit this schema" |
| `generate` | const | `out-of-scope` | `const files = await generate({ schema, documents, generates }, false)` (`@graphql-codegen/cli`) | Upstream returns an Effect needing a file-system service; the replacement is a plain promise and a build script has no use for `Op` |

## You already have this

Returns files instead of writing them, which is polite. So does codegen with `write: false`.

**Not provided; what to write instead** (`out-of-scope`, 5)

- `Generator.GeneratedFile` (interface) → `type GeneratedFile = { path: string; content: string }`; codegen's `generate` with `write: false` returns `Types.FileOutput[]` with `filename` and `content`
- `Generator.Diagnostic` (interface) → `type Diagnostic = { level: 'error' | 'warning'; message: string; file?: string }`; codegen reports through thrown errors and its logger
- `Generator.GenerateResult` (interface) → `type GenerateResult = { files: GeneratedFile[]; deletes: string[]; diagnostics: Diagnostic[] }`
- `Generator.ConfigError` → `type ConfigError = { name: 'ConfigError'; message: string }` if you wrap a generator in an op; otherwise let codegen throw
- `Generator.generate` → `const files = await generate({ schema, documents, generates }, false)` (`@graphql-codegen/cli`)

## Use these instead

Returns files instead of writing them, which is polite. So does codegen with `write: false`.

- [`@graphql-codegen/cli`](https://www.npmjs.com/package/@graphql-codegen/cli): Generates typed documents and types from a schema plus operation files, with `--watch` and `--check`-style CI runs. Config file is `codegen.ts`; output is plain TypeScript, no runtime
- [`@graphql-codegen/client-preset`](https://www.npmjs.com/package/@graphql-codegen/client-preset): Typed `graphql()` tag and document nodes for queries and fragments. Types only, so a call is any `fetch`-based client wrapped in `airlock`
- [`gql.tada`](https://www.npmjs.com/package/gql.tada): Types GraphQL documents straight from the schema with the TypeScript compiler, no generated files. No build step at all; pairs with `graphql-config` for editor support

## Notes and gaps

- No `Op` here on purpose: a code generator is a build-time script, and a script that fails should throw (same stance as the docgen extractor, Q-C39-01).
- Feature gap worth recording: upstream emits a runtime validator for every operation result. `@graphql-codegen/client-preset` emits types only; validators need `graphql-codegen-typescript-validation-schema` (covers input types and schema types, not per-operation result shapes). A project that wants response validation at the boundary writes the valibot schema for the one or two operations it cares about.

---
<!-- file: api/packages/tools/graphql-generator/main.md -->

# packages/tools/graphql-generator/main → better-effect

Upstream purpose: The `graphqlgen` command-line program: it loads the config file, runs the generator, writes or deletes files, prints diagnostics, and in check mode fails when the generated files on disk would change. Its three error types cover config loading, generation and a failed check.

Module disposition: out-of-scope → `graphql-codegen --config codegen.ts` (`@graphql-codegen/cli`), in CI `graphql-codegen && git diff --exit-code`

Package fate: out of scope: no `@better-effect/graphql-codegen`. GraphQL is an out-of-scope product area (C20, package-or-recipe is Q-C20-01). Typed operations come from `@graphql-codegen/client-preset` or `gql.tada`; validators for responses are valibot (Standard Schema) via `graphql-codegen-typescript-validation-schema`; a call is `await run(airlock({ classify })(() => client.request(doc, vars)), deps)`

## Exports (4)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `ConfigLoadError` | re-export | `out-of-scope` | Nothing to catch: codegen exits non-zero with a message when `codegen.ts` is missing or invalid | If wrapped: `{ name: 'ConfigLoadError'; path: string; cause: unknown }` |
| `GenerateError` | re-export | `out-of-scope` | Nothing to catch: codegen exits non-zero on a schema or document error | If wrapped: `{ name: 'GenerateError'; diagnostics: Diagnostic[] }` |
| `CheckError` | class | `not-needed` | `await exec('git', ['diff', '--exit-code', 'src/gql'])` after a normal run | Check mode as a failing diff; no error class needed |
| `run` | const | `out-of-scope` | `npx graphql-codegen --config codegen.ts`; script: `"codegen": "graphql-codegen", "codegen:check": "graphql-codegen && git diff --exit-code src/gql"` | Upstream `run` is an Effect for a runtime to execute; here it is an npm script |

## You already have this

A CLI whose main job is to say "run me again" in CI. `git diff --exit-code` has been doing that since 2005.

**The concept is gone; write this instead** (`not-needed`, 1)

- `main.CheckError` → `await exec('git', ['diff', '--exit-code', 'src/gql'])` after a normal run

**Not provided; what to write instead** (`out-of-scope`, 3)

- `main.ConfigLoadError` → Nothing to catch: codegen exits non-zero with a message when `codegen.ts` is missing or invalid
- `main.GenerateError` → Nothing to catch: codegen exits non-zero on a schema or document error
- `main.run` → `npx graphql-codegen --config codegen.ts`; script: `"codegen": "graphql-codegen", "codegen:check": "graphql-codegen && git diff --exit-code src/gql"`

## Use these instead

A CLI whose main job is to say "run me again" in CI. `git diff --exit-code` has been doing that since 2005.

- [`@graphql-codegen/cli`](https://www.npmjs.com/package/@graphql-codegen/cli): Generates typed documents and types from a schema plus operation files, with `--watch` and `--check`-style CI runs. Config file is `codegen.ts`; output is plain TypeScript, no runtime
- [`@graphql-codegen/client-preset`](https://www.npmjs.com/package/@graphql-codegen/client-preset): Typed `graphql()` tag and document nodes for queries and fragments. Types only, so a call is any `fetch`-based client wrapped in `airlock`
- [`gql.tada`](https://www.npmjs.com/package/gql.tada): Types GraphQL documents straight from the schema with the TypeScript compiler, no generated files. No build step at all; pairs with `graphql-config` for editor support

## Notes and gaps

- Package fate: out of scope. Everything in this package is generation of GraphQL operation modules for the Effect schema library; better-effect has neither the target library nor a GraphQL product area.
- A note for users migrating a generated project: generated `.graphql.ts` files are Effect-shaped, so they are regenerated with the replacement tool and the call sites change with them; `@better-effect/cli` does not attempt to translate generated code (open as part of Q-C20-01 if a codemod is wanted).

---
<!-- file: api/packages/tools/jsdocs/Jsdocs.md -->

# packages/tools/jsdocs/Jsdocs → better-effect

Upstream purpose: Repository-internal machinery for checking and dumping public documentation comments. It parses each doc block into a description, examples and tags (since, category, stability), links `@see` references to the symbols they name, collects declarations, namespaces and members per file, builds a versioned JSON model of the whole public API with import guidance, caches by an input hash, and exposes helpers used by lint rules that run in Oxlint.

Module disposition: tooling → a `ts-morph` script plus `comment-parser` to dump the model (Q-C39-01); `eslint-plugin-jsdoc` or an `@better-effect/lint` rule for tag shape (Q-C39-02)

Package fate: not needed: private, unpublished package of the Effect repo (`0.0.0`, internal bin). No `@better-effect/jsdocs`. Its jobs map to: extraction of doc comments to a JSON model (open as Q-C39-01, `api-manifest.json`), doc-tag rules at lint time (`@better-effect/lint` or plain `eslint-plugin-jsdoc`, tag vocabulary open as Q-C39-02), and TypeDoc / API Extractor for rendering

## Exports (46)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `JSDocResult` | type | `not-needed` | Return the value, `throw` the diagnostics: `const parsed = parseBlock(text)` (a build script) | A success-or-failure wrapper for a script; better-effect scripts throw (same stance as docgen) |
| `JSDocDiagnostic` | interface | `tooling` | `type Diagnostic = { message: string; line: number; column: number; rule: string }`; ESLint reports it as `context.report({ message, loc })` | Plain record; lint tools already have a diagnostic shape |
| `JSDocParseError` | interface | `not-needed` | `throw new AggregateError(diagnostics.map((d) => new Error(d.message)))` | `AggregateError` is built in |
| `ParsedSeeTag` | interface | `tooling` | `type SeeTag = { text: string; links: InlineLink[] }`; `comment-parser` gives `tag.description` | One record |
| `ParsedInlineLinkSymbol` | interface | `tooling` | `const symbol = checker.getSymbolAtLocation(node)` via `ts-morph` `node.getSymbol()` | The compiler already resolves the target |
| `ParsedInlineLink` | interface | `tooling` | `type InlineLink = { target: string; text?: string }`; TSDoc parses `{@link target \| text}` for you (`@microsoft/tsdoc`) | Inline link grammar is defined by TSDoc |
| `ParsedDescription` | interface | `tooling` | `type Description = { summary: string; remarks?: string }`; `comment-parser` splits description from tags | Own sections are a style decision (Q-C39-02) |
| `ParsedExample` | interface | `tooling` | `type Example = { title?: string; code: string; lang: string }`; from `@example` tags with `comment-parser` | Examples are also what doctest runs (see `tools/doctest`) |
| `ParsedModuleJSDoc` | interface | `tooling` | `const text = sourceFile.getStatements()[0]?.getLeadingCommentRanges().at(0)?.getText()` | The first block at the top of the file is the module doc |
| `JSDocStability` | type | `open` | Q-C39-02. Today: `type Stability = 'stable' \| 'experimental' \| 'deprecated'`, written as `@stability experimental`; untagged means stable | Which tag vocabulary does better-effect use for stability (CC-11): custom `@stability`, TSDoc standard `@beta` / `@alpha` / `@public`, or `@experimental` plus `@deprecated`? Already asked as Q-C39-02; this row records the dependency |
| `ParsedDeclarationTags` | interface | `tooling` | `type DeclTags = { since: string; category: string; stability?: Stability }` | Required tags on a root declaration; lint rule `jsdoc/require-*` or a custom `@better-effect/lint` rule (Q-C39-02) |
| `ParsedNamespaceTags` | interface | `tooling` | `type NamespaceTags = { since: string }` | better-effect has no namespaces (erasable syntax only); the type-in-namespace pattern does not exist |
| `ParsedMemberTags` | interface | `tooling` | `type MemberTags = { since?: string }` | Members are documented by TSDoc as `@remarks`; no per-member tags required |
| `ParsedMember` | interface | `tooling` | `type Member = { name: string; doc: Description; tags: MemberTags; members: Member[] }` | A tree record; `ts-morph` `getProperties()` gives the members |
| `ParsedRootDeclaration` | interface | `tooling` | `type RootDecl = { name: string; kind: ApiKind; doc: Description; tags: DeclTags; members: Member[] }` | Per-export record in the model |
| `ParsedNamespaceDeclaration` | interface | `not-needed` | Nothing: no namespaces in better-effect | Type declarations nested in a namespace are an Effect pattern; erasable TS has no `namespace` |
| `ParsedNamespace` | interface | `not-needed` | Nothing: no namespaces in better-effect | See above |
| `ParsedJSDocFile` | interface | `tooling` | `type FileDocs = { path: string; module?: string; decls: RootDecl[] }` | Per-file record |
| `ParsedJSDocBarrelImport` | type | `tooling` | `type BarrelImport = { from: string; name: string }` | Records the `import { x } from "pkg"` form. Our barrel is `@better-effect/core` etc., so it is one string |
| `ParsedJSDocImports` | interface | `tooling` | `type Imports = { module: string; barrel?: BarrelImport }` | Import specifier info for the generated reference page |
| `JSDocApiKind` | type | `tooling` | `type ApiKind = 'function' \| 'const' \| 'class' \| 'interface' \| 'type'` | Same union as the `kind` in the conversion batches. No `namespace` kind |
| `JSDocApiImportGuidance` | type | `tooling` | `type ImportHint = { statement: string; usage: string }`; `import { run } from '@better-effect/core'` | Generated per export for the reference page |
| `JSDocApiSeeLinkResolution` | type | `tooling` | `type LinkResolution = { found: true; id: string } \| { found: false; text: string }` | Data unions use `kind`/boolean per conventions; this one is a tiny sketch |
| `JSDocApiSeeLink` | interface | `tooling` | `type SeeLink = { text: string; resolution: LinkResolution }` | Link plus the answer to "does it point at a public export" |
| `JSDocApiSeeTag` | interface | `tooling` | `type SeeTag = { text: string; links: SeeLink[] }` | TypeDoc resolves `{@link}` natively if that renderer wins (Q-C39-01) |
| `JSDocApiTags` | interface | `tooling` | `type ApiTags = { since: string; category: string; stability: Stability }` | Tags as stored in the model |
| `JSDocApi` | interface | `open` | Q-C39-01. Sketch: `type ApiRecord = { id: string; kind: ApiKind; summary: string; tags: ApiTags; imports: ImportHint; see: SeeTag[] }` | Is the record shape of one export in `api-manifest.json` exactly this, or does it also carry signature text and a link to the conversion row? Already asked as Q-C39-01 |
| `ParsedJSDocFileDumpEntry` | interface | `tooling` | `type DumpEntry = { file: string; docs: FileDocs }` | Path normalised with `path.posix.relative(root, file)` (`node:path`) |
| `createJSDocFileMatcher` | function | `platform` | `const matches = picomatch(globs)` (`picomatch`), or `path.matchesGlob(file, glob)` on Node 24+ | Glob predicate. Node floor is Node ≥ 24, DL-36, so `picomatch` is the safe one |
| `getSourceText` | function | `tooling` | `context.sourceCode.getText()` (ESLint and Oxlint JS plugin API) | Lint rule context helper; the context object already has it |
| `getCwd` | function | `tooling` | `context.cwd`, or `process.cwd()` | Same |
| `findLeadingJSDoc` | function | `tooling` | `const doc = context.sourceCode.getCommentsBefore(node).findLast((c) => c.type === 'Block' && c.value.startsWith('*'))` | Nearest block comment starting with `/**` before a node |
| `parseJSDoc` | function | `tooling` | `const [block] = parse(text)` (`comment-parser`), then read `block.description` and `block.tags` | The parsing half; the "standard shape" checks are lint rules |
| `getProgram` | function | `tooling` | `const project = new Project({ tsConfigFilePath })` (`ts-morph`), cached in a module-level `Map` | Caching a TS program per config path is a three-line `Map` |
| `JSDocModelDiagnostic` | interface | `tooling` | `type ModelDiagnostic = Diagnostic & { start: number; end: number }` | Diagnostic plus source range |
| `JSDocModelFile` | interface | `tooling` | `type ModelFile = { path: string; hash: string; docs: FileDocs; diagnostics: ModelDiagnostic[] }` | Per-file entry in the persisted model |
| `JSDocModel` | interface | `open` | Q-C39-01. Sketch: `type Model = { version: 1; inputHash: string; files: ModelFile[] }` written to `api-manifest.json` | Does better-effect keep a persisted extraction model at all, or does the reference render straight from TypeDoc JSON? Already asked as Q-C39-01 |
| `JSDocConfig` | interface | `tooling` | `type JsdocConfig = { include: string[]; exclude?: string[]; out: string }` in a `jsdocs.config.json` | Same idea as `typedoc.json` `entryPoints` |
| `ExtractJSDocsOptions` | interface | `tooling` | `type ExtractOptions = JsdocConfig & { cwd?: string }` | Config plus working directory |
| `computeJSDocInputHash` | function | `platform` | `createHash('sha256').update(JSON.stringify(config)).update(sourceHashes.join()).digest('hex')` (`node:crypto`) | Cache key; crypto area is platform |
| `loadJSDocConfig` | function | `platform` | `const config = JSON.parse(await readFile(path, 'utf8')) as JsdocConfig`; with checking: `decode(JsdocConfigSchema)(raw)` | JSON read plus optional validation (valibot `z.object`) |
| `extractJSDocsSync` | function | `tooling` | `const model = buildModel(new Project({ tsConfigFilePath }), config)` | Whole extraction as one function over a `ts-morph` project |
| `extractJSDocs` | const | `not-needed` | `const model = await buildModel(project, config)` (async wrapper if needed) | Upstream has an Effect twin of the sync function; async/await is the only flavour here |
| `writeJSDocModel` | function | `platform` | `await writeFile(out, JSON.stringify(model, null, 2) + '\n')` (`node:fs/promises`) | Formatted JSON |
| `readJSDocModel` | function | `platform` | `const model = JSON.parse(await readFile(out, 'utf8'))`; check `model.version === 1` | Outer-structure check is one `if` |
| `sourceHash` | function | `platform` | `createHash('sha256').update(text).digest('hex')` (`node:crypto`) | Content hash per file |

## You already have this

Forty-six exports so that a comment can be told it forgot `@since`. The reference site would like to know too.

**Already in the language or runtime** (`platform`, 6)

- `Jsdocs.createJSDocFileMatcher` → `const matches = picomatch(globs)` (`picomatch`), or `path.matchesGlob(file, glob)` on Node 24+
- `Jsdocs.computeJSDocInputHash` → `createHash('sha256').update(JSON.stringify(config)).update(sourceHashes.join()).digest('hex')` (`node:crypto`)
- `Jsdocs.loadJSDocConfig` → `const config = JSON.parse(await readFile(path, 'utf8')) as JsdocConfig`; with checking: `decode(JsdocConfigSchema)(raw)`
- `Jsdocs.writeJSDocModel` → `await writeFile(out, JSON.stringify(model, null, 2) + '\n')` (`node:fs/promises`)
- `Jsdocs.readJSDocModel` → `const model = JSON.parse(await readFile(out, 'utf8'))`; check `model.version === 1`
- `Jsdocs.sourceHash` → `createHash('sha256').update(text).digest('hex')` (`node:crypto`)

**The concept is gone; write this instead** (`not-needed`, 5)

- `Jsdocs.JSDocResult` (type) → Return the value, `throw` the diagnostics: `const parsed = parseBlock(text)` (a build script)
- `Jsdocs.JSDocParseError` (interface) → `throw new AggregateError(diagnostics.map((d) => new Error(d.message)))`
- `Jsdocs.ParsedNamespaceDeclaration` (interface) → Nothing: no namespaces in better-effect
- `Jsdocs.ParsedNamespace` (interface) → Nothing: no namespaces in better-effect
- `Jsdocs.extractJSDocs` → `const model = await buildModel(project, config)` (async wrapper if needed)

**A mainstream dev tool does this** (`tooling`, 32)

- `Jsdocs.JSDocDiagnostic` (interface) → `type Diagnostic = { message: string; line: number; column: number; rule: string }`; ESLint reports it as `context.report({ message, loc })`
- `Jsdocs.ParsedSeeTag` (interface) → `type SeeTag = { text: string; links: InlineLink[] }`; `comment-parser` gives `tag.description`
- `Jsdocs.ParsedInlineLinkSymbol` (interface) → `const symbol = checker.getSymbolAtLocation(node)` via `ts-morph` `node.getSymbol()`
- `Jsdocs.ParsedInlineLink` (interface) → `type InlineLink = { target: string; text?: string }`; TSDoc parses `{@link target | text}` for you (`@microsoft/tsdoc`)
- `Jsdocs.ParsedDescription` (interface) → `type Description = { summary: string; remarks?: string }`; `comment-parser` splits description from tags
- `Jsdocs.ParsedExample` (interface) → `type Example = { title?: string; code: string; lang: string }`; from `@example` tags with `comment-parser`
- `Jsdocs.ParsedModuleJSDoc` (interface) → `const text = sourceFile.getStatements()[0]?.getLeadingCommentRanges().at(0)?.getText()`
- `Jsdocs.ParsedDeclarationTags` (interface) → `type DeclTags = { since: string; category: string; stability?: Stability }`
- `Jsdocs.ParsedNamespaceTags` (interface) → `type NamespaceTags = { since: string }`
- `Jsdocs.ParsedMemberTags` (interface) → `type MemberTags = { since?: string }`
- `Jsdocs.ParsedMember` (interface) → `type Member = { name: string; doc: Description; tags: MemberTags; members: Member[] }`
- `Jsdocs.ParsedRootDeclaration` (interface) → `type RootDecl = { name: string; kind: ApiKind; doc: Description; tags: DeclTags; members: Member[] }`
- `Jsdocs.ParsedJSDocFile` (interface) → `type FileDocs = { path: string; module?: string; decls: RootDecl[] }`
- `Jsdocs.ParsedJSDocBarrelImport` (type) → `type BarrelImport = { from: string; name: string }`
- `Jsdocs.ParsedJSDocImports` (interface) → `type Imports = { module: string; barrel?: BarrelImport }`
- `Jsdocs.JSDocApiKind` (type) → `type ApiKind = 'function' | 'const' | 'class' | 'interface' | 'type'`
- `Jsdocs.JSDocApiImportGuidance` (type) → `type ImportHint = { statement: string; usage: string }`; `import { run } from '@better-effect/core'`
- `Jsdocs.JSDocApiSeeLinkResolution` (type) → `type LinkResolution = { found: true; id: string } | { found: false; text: string }`
- `Jsdocs.JSDocApiSeeLink` (interface) → `type SeeLink = { text: string; resolution: LinkResolution }`
- `Jsdocs.JSDocApiSeeTag` (interface) → `type SeeTag = { text: string; links: SeeLink[] }`
- `Jsdocs.JSDocApiTags` (interface) → `type ApiTags = { since: string; category: string; stability: Stability }`
- `Jsdocs.ParsedJSDocFileDumpEntry` (interface) → `type DumpEntry = { file: string; docs: FileDocs }`
- `Jsdocs.getSourceText` → `context.sourceCode.getText()` (ESLint and Oxlint JS plugin API)
- `Jsdocs.getCwd` → `context.cwd`, or `process.cwd()`
- `Jsdocs.findLeadingJSDoc` → `const doc = context.sourceCode.getCommentsBefore(node).findLast((c) => c.type === 'Block' && c.value.startsWith('*'))`
- `Jsdocs.parseJSDoc` → `const [block] = parse(text)` (`comment-parser`), then read `block.description` and `block.tags`
- `Jsdocs.getProgram` → `const project = new Project({ tsConfigFilePath })` (`ts-morph`), cached in a module-level `Map`
- `Jsdocs.JSDocModelDiagnostic` (interface) → `type ModelDiagnostic = Diagnostic & { start: number; end: number }`
- `Jsdocs.JSDocModelFile` (interface) → `type ModelFile = { path: string; hash: string; docs: FileDocs; diagnostics: ModelDiagnostic[] }`
- `Jsdocs.JSDocConfig` (interface) → `type JsdocConfig = { include: string[]; exclude?: string[]; out: string }` in a `jsdocs.config.json`
- `Jsdocs.ExtractJSDocsOptions` (interface) → `type ExtractOptions = JsdocConfig & { cwd?: string }`
- `Jsdocs.extractJSDocsSync` → `const model = buildModel(new Project({ tsConfigFilePath }), config)`

Not in this list because they are decisions, not replacements: 3 `open` (see the table and the notes).

## Use these instead

Forty-six exports so that a comment can be told it forgot `@since`. The reference site would like to know too.

- [`ts-morph`](https://www.npmjs.com/package/ts-morph): TypeScript compiler API with a friendly wrapper: exported declarations, their JSDoc and symbols. Ordinary build script; no `Op` needed
- [`comment-parser`](https://www.npmjs.com/package/comment-parser): Parses JSDoc blocks into description, tags, names and types. Replaces a hand-written tag parser; zero dependencies
- [`eslint-plugin-jsdoc`](https://www.npmjs.com/package/eslint-plugin-jsdoc): Lint rules for JSDoc shape: required tags, tag order, example presence. Enforces "every export is documented" without custom code; works in ESLint, and oxlint can load JS plugins
- [`@microsoft/tsdoc`](https://www.npmjs.com/package/@microsoft/tsdoc): Standard doc-comment grammar with a parser. A defined syntax for tags (`@remarks`, `@example`, `{@link}`) instead of an invented one
- [`oxc-parser`](https://www.npmjs.com/package/oxc-parser): Fast parser giving an AST with comments attached. What an oxlint-style rule sees; no type-checker needed

## Notes and gaps

- Open, Q-C39-01 (shape and existence of `api-manifest.json`) and Q-C39-02 (doc-tag vocabulary) are the two real decisions here; the three rows above that say `open` only record the dependency. No new questions.
- Whether the tag-shape rules live in `@better-effect/lint` (G2 lists `no-floating-op`, `forward-signal`, `exhaustive-recover`) or in `eslint-plugin-jsdoc` configuration is part of Q-C39-02. The cheap answer is configuration, because `@better-effect/lint` is about op misuse, not documentation hygiene.
- Upstream models namespaces because its types live in `namespace` blocks. Under erasable-syntax-only TypeScript there are none, so three entries disappear with no replacement.
- Doc-comment examples feed `tools/doctest`; the extractor does not run them.

---
<!-- file: api/packages/tools/npm-promote/Cli.md -->

# packages/tools/npm-promote/Cli → better-effect

Upstream purpose: The command-line entry of the release promoter: it defines flags (dry run, overdue threshold, repository, token source), wires the live services together and runs one promotion pass.

Module disposition: tooling → a CI job step: `node scripts/promote.ts --dry-run` (an ordinary script; flags by `node:util` `parseArgs`)

Package fate: not needed: private, unpublished release automation of the Effect repo (`private`, version `0.0.0`). No `@better-effect/npm-promote`. The capability (publish every package, then move `latest` for all of them together, alert when a release is overdue) is a CI recipe: `npm dist-tag add <pkg>@<version> latest` in a GitHub Actions workflow, with versioning by `@changesets/cli` or `release-please`. How better-effect cuts releases is open as Q-C39-04

## Exports (1)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `cli` | const | `tooling` | `const { values } = parseArgs({ options: { 'dry-run': { type: 'boolean' }, 'overdue-after-hours': { type: 'string', default: '24' } } })` | No command framework needed for three flags. If a framework is wanted: `citty` |

## You already have this

A command-line parser, a service graph and a scheduler so that one dist-tag can move.

**A mainstream dev tool does this** (`tooling`, 1)

- `Cli.cli` → `const { values } = parseArgs({ options: { 'dry-run': { type: 'boolean' }, 'overdue-after-hours': { type: 'string', default: '24' } } })`

## Use these instead

A command-line parser, a service graph and a scheduler so that one dist-tag can move.

- Nothing to install: `parseArgs` from `node:util`
- [`execa`](https://www.npmjs.com/package/execa): Runs `npm` and `git` with an `AbortSignal` and a typed result. Plain promise; pass the op's `signal` through (C30 process convention)
- [`@changesets/cli`](https://www.npmjs.com/package/@changesets/cli): Per-PR release notes, version bumps and publishing for a monorepo. Plain files in the repo; `changeset publish` is idempotent per package, which is what makes a multi-package release restartable
- [`release-please`](https://www.npmjs.com/package/release-please): Release PRs from conventional commits, tags and GitHub releases. Apache-2.0; no state outside git and GitHub

## Notes and gaps

- Script, not library: it composes the other modules' functions in a fixed order. The deps record is `{ npm, github, website }` built from the real clients, or from dry-run stand-ins when `values['dry-run']`.

---
<!-- file: api/packages/tools/npm-promote/GitHub.md -->

# packages/tools/npm-promote/GitHub → better-effect

Upstream purpose: Describes a GitHub repository (owner and name) and builds a small REST client bound to it, with paths relative to the repository.

Module disposition: tooling → `new Octokit({ auth: token })` and `octokit.rest.issues.create({ owner, repo, … })` (`@octokit/rest`)

Package fate: see package summary (`packages/tools/npm-promote/Cli`)

## Exports (2)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `GitHubRepository` | interface | `tooling` | `type GitHubRepository = { owner: string; repo: string }` | The shape `octokit.rest.*` calls already take, so spread it: `{ ...repo, title, body }` |
| `makeClient` | const | `tooling` | `const github = new Octokit({ auth: process.env.GITHUB_TOKEN })` | Repository binding is `const gh = (r: object) => ({ ...repository, ...r })`. Plain `fetch` also works: the HTTP area is platform (C22) |

## You already have this

A bound HTTP client for the one API that already ships a typed SDK.

**A mainstream dev tool does this** (`tooling`, 2)

- `GitHub.GitHubRepository` (interface) → `type GitHubRepository = { owner: string; repo: string }`
- `GitHub.makeClient` → `const github = new Octokit({ auth: process.env.GITHUB_TOKEN })`

## Use these instead

A bound HTTP client for the one API that already ships a typed SDK.

- [`@octokit/rest`](https://www.npmjs.com/package/@octokit/rest): GitHub REST client for issues and workflow dispatch. Plain promises; maps to a deps port `{ issues, dispatch }`
- [`execa`](https://www.npmjs.com/package/execa): Runs `npm` and `git` with an `AbortSignal` and a typed result. Plain promise; pass the op's `signal` through (C30 process convention)

## Notes and gaps

- If the script runs in GitHub Actions, `gh issue create` and `gh workflow run` from the preinstalled CLI replace the client entirely.

---
<!-- file: api/packages/tools/npm-promote/NpmPromote.md -->

# packages/tools/npm-promote/NpmPromote → better-effect

Upstream purpose: The heart of the promoter: reads each package's `latest` tag from the registry, decides whether it is behind the target version, and once every package has the target version published moves `latest` for all of them, stopping at the first failure and reporting which packages were left behind. A diagnosis helper explains why a target version is not visible yet (not published, still propagating, or missing) by asking the registry for the version-specific document. An `npm` command service performs the dist-tag change.

Module disposition: open → Q-C39-04; today: `npm dist-tag add pkg@x.y.z latest` per package from a release workflow

Package fate: not needed: private, unpublished release automation of the Effect repo (`private`, version `0.0.0`). No `@better-effect/npm-promote`. The capability (publish every package, then move `latest` for all of them together, alert when a release is overdue) is a CI recipe: `npm dist-tag add <pkg>@<version> latest` in a GitHub Actions workflow, with versioning by `@changesets/cli` or `release-please`. How better-effect cuts releases is open as Q-C39-04

## Exports (12)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `NpmPromoteError` | re-export | `not-needed` | Re-export of the failure types; see `NpmPromoteError` module | A re-export of three error types |
| `PromotionError` | re-export | `not-needed` | `type PromotionError = { name: 'PromotionError'; pkg: string; cause: unknown }` | Failure moving `latest`; packages after it were not moved |
| `RegistryError` | re-export | `not-needed` | `type RegistryError = { name: 'RegistryError'; pkg: string; cause: unknown }` | Failure reading the registry |
| `ReleasePackage` | interface | `tooling` | `type ReleasePackage = { name: string; version: string }` | A public workspace package at a version |
| `NpmCli` | class | `not-needed` | `type NpmCli = { distTagAdd(spec: string, tag: string): Promise<void> }`, real one: `await execa('npm', ['dist-tag', 'add', spec, 'latest'], { cancelSignal: signal })` | A service class around one command; here a deps field of the script |
| `PromoteResult` | type | `tooling` | `type PromoteResult = { kind: 'promoted'; names: string[] } \| { kind: 'pending'; missing: string[] } \| { kind: 'nothing-to-do' }` | Data union with `kind` per conventions; the shape is a sketch |
| `registryUrl` | const | `platform` | `const registryUrl = process.env.npm_config_registry ?? 'https://registry.npmjs.org'` | A string; honour the user's npm config |
| `liveLatest` | const | `platform` | `const { 'dist-tags': tags } = await (await fetch(`${registryUrl}/-/package/${encodeURIComponent(name)}/dist-tags`, { signal })).json(); const latest = tags.latest` | One `fetch`; failure becomes `RegistryError` in the caller. Or `npm view <name> dist-tags.latest` |
| `needsPromotion` | const | `platform` | `const needs = latest === undefined \|\| semver.lt(latest, target)` | Comparison via `semver` (a rule about prerelease ordering is in the library, which is why not to hand-roll it) |
| `promote` | const | `open` | Q-C39-04. Today: `for (const p of pkgs) if (needs(p)) await npm.distTagAdd(`${p.name}@${target}`, 'latest')` after checking that every package already shows the target version | Does better-effect release with all-or-nothing `latest` movement (this script's two-phase promotion), with `changeset publish` straight to `latest`, or with `release-please` plus provenance publishing? This decides whether any promotion step exists in CI at all, and it touches CC-11 Stability and versioning |
| `Diagnosis` | type | `tooling` | `type Diagnosis = { kind: 'unpublished' } \| { kind: 'not-visible-yet' } \| { kind: 'published'; at: string }` | Sketch of the three outcomes; names not authoritative |
| `diagnosePending` | const | `platform` | `const res = await fetch(`${registryUrl}/${name}/${version}`, { signal }); const kind = res.status === 404 ? 'unpublished' : 'published'` | Version-specific document exists once the publish has landed; the abbreviated packument can lag behind it |

## You already have this

Two-phase release for people who publish many packages and would like `latest` to move only when all of them are ready.

**Already in the language or runtime** (`platform`, 4)

- `NpmPromote.registryUrl` → `const registryUrl = process.env.npm_config_registry ?? 'https://registry.npmjs.org'`
- `NpmPromote.liveLatest` → `const { 'dist-tags': tags } = await (await fetch(`${registryUrl}/-/package/${encodeURIComponent(name)}/dist-tags`, { signal })).json(); const latest = tags.latest`
- `NpmPromote.needsPromotion` → `const needs = latest === undefined || semver.lt(latest, target)`
- `NpmPromote.diagnosePending` → `const res = await fetch(`${registryUrl}/${name}/${version}`, { signal }); const kind = res.status === 404 ? 'unpublished' : 'published'`

**The concept is gone; write this instead** (`not-needed`, 4)

- `NpmPromote.NpmPromoteError` → Re-export of the failure types; see `NpmPromoteError` module
- `NpmPromote.PromotionError` → `type PromotionError = { name: 'PromotionError'; pkg: string; cause: unknown }`
- `NpmPromote.RegistryError` → `type RegistryError = { name: 'RegistryError'; pkg: string; cause: unknown }`
- `NpmPromote.NpmCli` → `type NpmCli = { distTagAdd(spec: string, tag: string): Promise<void> }`, real one: `await execa('npm', ['dist-tag', 'add', spec, 'latest'], { cancelSignal: signal })`

**A mainstream dev tool does this** (`tooling`, 3)

- `NpmPromote.ReleasePackage` (interface) → `type ReleasePackage = { name: string; version: string }`
- `NpmPromote.PromoteResult` (type) → `type PromoteResult = { kind: 'promoted'; names: string[] } | { kind: 'pending'; missing: string[] } | { kind: 'nothing-to-do' }`
- `NpmPromote.Diagnosis` (type) → `type Diagnosis = { kind: 'unpublished' } | { kind: 'not-visible-yet' } | { kind: 'published'; at: string }`

Not in this list because they are decisions, not replacements: 1 `open` (see the table and the notes).

## Use these instead

Two-phase release for people who publish many packages and would like `latest` to move only when all of them are ready.

- [`@changesets/cli`](https://www.npmjs.com/package/@changesets/cli): Per-PR release notes, version bumps and publishing for a monorepo. Plain files in the repo; `changeset publish` is idempotent per package, which is what makes a multi-package release restartable
- [`semver`](https://www.npmjs.com/package/semver): Compare and parse versions. The one library every release script uses; `semver.lt(current, target)` is the "needs promotion" test
- [`execa`](https://www.npmjs.com/package/execa): Runs `npm` and `git` with an `AbortSignal` and a typed result. Plain promise; pass the op's `signal` through (C30 process convention)

## Notes and gaps

- Open, Q-C39-04 (release flow). Shown here at the one function that embodies the decision. Concrete question: all-or-nothing promotion of `latest` across `@better-effect/*`, or publish-and-tag in one step? Consideration: our packages are versioned in lockstep (assumed, CC-11), so a half-promoted `latest` would hand users incompatible `@better-effect/core` and `@better-effect/schedule`; a single `changeset publish` has the same risk window of a few seconds, the promoter shrinks it to the length of `npm dist-tag` calls.
- The sequential, stop-at-first-error behaviour is a loop with a `try`; no `Op` or retry policy is needed. If retries on registry 5xx are wanted, `retry(op, { attempts: 3, … })` from `@better-effect/schedule` wraps one `fetch` op, not the loop.

---
<!-- file: api/packages/tools/npm-promote/NpmPromoteError.md -->

# packages/tools/npm-promote/NpmPromoteError → better-effect

Upstream purpose: Defines the three failure types of the promoter: a base type, one for failing to read the registry (naming the package and the ones after it that were skipped) and one for failing to move a tag.

Module disposition: not-needed → flat NamedError failure records in the script, or a plain `throw new Error(message, { cause })`

Package fate: see package summary (`packages/tools/npm-promote/Cli`)

## Exports (3)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `NpmPromoteError` | class | `not-needed` | `type ReleaseFailure = RegistryError \| PromotionError` (union, no base class) | Failures are flat NamedError unions (C20 convention) |
| `RegistryError` | class | `not-needed` | `type RegistryError = { name: 'RegistryError'; pkg: string; skipped: string[]; cause: unknown }` | Tag plus fields; `cause` carries the original |
| `PromotionError` | class | `not-needed` | `type PromotionError = { name: 'PromotionError'; pkg: string; skipped: string[]; cause: unknown }` | Same shape |

## You already have this

A three-class error hierarchy for a script that exits non-zero.

**The concept is gone; write this instead** (`not-needed`, 3)

- `NpmPromoteError.NpmPromoteError` → `type ReleaseFailure = RegistryError | PromotionError` (union, no base class)
- `NpmPromoteError.RegistryError` → `type RegistryError = { name: 'RegistryError'; pkg: string; skipped: string[]; cause: unknown }`
- `NpmPromoteError.PromotionError` → `type PromotionError = { name: 'PromotionError'; pkg: string; skipped: string[]; cause: unknown }`

## Use these instead

A three-class error hierarchy for a script that exits non-zero.

- Nothing to install: `new Error(msg, { cause })` and `AggregateError`
- [`execa`](https://www.npmjs.com/package/execa): Runs `npm` and `git` with an `AbortSignal` and a typed result. Plain promise; pass the op's `signal` through (C30 process convention)

## Notes and gaps

- In a CI script you can skip the union and `throw`. A NamedError union earns its keep only if another op consumes the failure.

---
<!-- file: api/packages/tools/npm-promote/Process.md -->

# packages/tools/npm-promote/Process → better-effect

Upstream purpose: Runs an external command and returns what it printed on standard output, failing with an error that carries the exit code and standard error when the command exits non-zero.

Module disposition: platform → `const { stdout } = await execFile('npm', args, { signal })` (`node:child_process` + `node:util` `promisify`), or `execa`

Package fate: see package summary (`packages/tools/npm-promote/Cli`)

## Exports (1)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `run` | const | `platform` | `const { stdout } = await execFile(file, args, { signal })`; failure `CommandFailed { file, code, signal, stderr }` per the C30 process convention | Argument arrays, never shell strings |

## You already have this

A process spawner, which `node:child_process` has offered since version 0.

**Already in the language or runtime** (`platform`, 1)

- `Process.run` → `const { stdout } = await execFile(file, args, { signal })`; failure `CommandFailed { file, code, signal, stderr }` per the C30 process convention

## Use these instead

A process spawner, which `node:child_process` has offered since version 0.

- Nothing to install: `promisify(execFile)`; rejects with `code` and `stderr` already on the error
- [`execa`](https://www.npmjs.com/package/execa): Runs `npm` and `git` with an `AbortSignal` and a typed result. Plain promise; pass the op's `signal` through (C30 process convention)

## Notes and gaps

- Same decision as C30 Process: no `@better-effect/process`; the open recipe question is Q-C30-01.

---
<!-- file: api/packages/tools/npm-promote/Release.md -->

# packages/tools/npm-promote/Release → better-effect

Upstream purpose: The scheduled-run orchestration. It models a release (its packages, the version-bump commit, how to list packages at that commit, and how overdue it may get), declares two collaborators (website deploys with a persisted record of deployed revisions, and a single alert issue for an overdue release), runs one pass that promotes, deploys the website for the bump and opens or closes the overdue alert, and provides stand-ins for dry runs.

Module disposition: tooling → a scheduled GitHub Actions workflow (`on: schedule`) calling a script: promote, then `gh workflow run website.yml`, then `gh issue create` / `gh issue close`

Package fate: see package summary (`packages/tools/npm-promote/Cli`)

## Exports (5)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Website` | class | `not-needed` | `type Website = { isDeployed(rev: string): Promise<boolean>; deploy(rev: string): Promise<void> }` as a field of the script's deps | A service class; recording deployed revisions is `gh run list --workflow website.yml --json headSha` |
| `Alerts` | class | `not-needed` | `type Alerts = { open(r: OverdueRelease): Promise<void>; resolve(): Promise<void> }` | One tracking issue, opened or closed; deps field |
| `Release` | interface | `tooling` | `type Release = { packages: ReleasePackage[]; bump: VersionBump; overdueAfterHours: number; dryRun?: boolean }` | Plain record of the inputs to one run |
| `promoteRelease` | const | `tooling` | `async function promoteRelease(r: Release, deps: Deps) { await promote(r.packages, deps); await deps.website.deploy(r.bump.sha); if (overdue(r)) await deps.alerts.open(…) else await deps.alerts.resolve() }` | A script function; if composed with ops, a `run` call per step. Whether the release flow is in better-effect docs at all: Q-C39-04 |
| `layerDryRun` | const | `not-needed` | `const deps = dryRun ? { website: noopWebsite, alerts: noopAlerts, npm: noopNpm } : liveDeps` | Layers are not-needed (DL-01 style); a dry run is a different deps object, the way `fakeDeps` is in tests |

## You already have this

A scheduler, a service container and a dry-run mode, to run something GitHub Actions does with `cron`.

**The concept is gone; write this instead** (`not-needed`, 3)

- `Release.Website` → `type Website = { isDeployed(rev: string): Promise<boolean>; deploy(rev: string): Promise<void> }` as a field of the script's deps
- `Release.Alerts` → `type Alerts = { open(r: OverdueRelease): Promise<void>; resolve(): Promise<void> }`
- `Release.layerDryRun` → `const deps = dryRun ? { website: noopWebsite, alerts: noopAlerts, npm: noopNpm } : liveDeps`

**A mainstream dev tool does this** (`tooling`, 2)

- `Release.Release` (interface) → `type Release = { packages: ReleasePackage[]; bump: VersionBump; overdueAfterHours: number; dryRun?: boolean }`
- `Release.promoteRelease` → `async function promoteRelease(r: Release, deps: Deps) { await promote(r.packages, deps); await deps.website.deploy(r.bump.sha); if (overdue(r)) await deps.alerts.open(…) else await deps.alerts.resolve() }`

## Use these instead

A scheduler, a service container and a dry-run mode, to run something GitHub Actions does with `cron`.

- [`@octokit/rest`](https://www.npmjs.com/package/@octokit/rest): GitHub REST client for issues and workflow dispatch. Plain promises; maps to a deps port `{ issues, dispatch }`
- [`@changesets/cli`](https://www.npmjs.com/package/@changesets/cli): Per-PR release notes, version bumps and publishing for a monorepo. Plain files in the repo; `changeset publish` is idempotent per package, which is what makes a multi-package release restartable
- [`release-please`](https://www.npmjs.com/package/release-please): Release PRs from conventional commits, tags and GitHub releases. Apache-2.0; no state outside git and GitHub

## Notes and gaps

- A "dry run swaps the real services for stand-ins" is the exact use case for passing deps explicitly; nothing special is needed.
- Deploys keyed by revision are idempotent by construction (check, then act); the persisted record is the thing that makes a rerun safe, and in Actions it is a run history lookup.

---
<!-- file: api/packages/tools/npm-promote/TrackingIssue.md -->

# packages/tools/npm-promote/TrackingIssue → better-effect

Upstream purpose: Renders the text of an "overdue release" issue and keeps exactly one such issue in sync: opens it, updates it only when the content changed, and on resolution comments on and closes every open one, returning how many it closed.

Module disposition: tooling → `gh issue list --label release-overdue --state open --json number,body`, then `gh issue edit` / `gh issue create` / `gh issue close` (GitHub CLI), or `octokit.rest.issues.*`

Package fate: see package summary (`packages/tools/npm-promote/Cli`)

## Exports (4)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `OverdueRelease` | interface | `tooling` | `type OverdueRelease = { version: string; hoursOverdue: number; missing: string[] }` | Input to the issue text |
| `render` | const | `platform` | `const body = `Release ${r.version} is ${r.hoursOverdue}h overdue.\nStill missing:\n${r.missing.map((m) => `- ${m}`).join('\n')}`` | A template literal |
| `upsert` | const | `tooling` | `const [open] = (await gh.issues.listForRepo({ labels: 'release-overdue', state: 'open' })).data; if (!open) await gh.issues.create({ title, body }); else if (open.body !== body) await gh.issues.update({ issue_number: open.number, body })` | Compare-then-write; no retries needed |
| `close` | const | `tooling` | `for (const i of open) { await gh.issues.createComment({ issue_number: i.number, body: 'Resolved.' }); await gh.issues.update({ issue_number: i.number, state: 'closed' }) }; return open.length` | Returns the count closed |

## You already have this

Idempotent issue management, which is a fancy way to say "list, compare, maybe edit".

**Already in the language or runtime** (`platform`, 1)

- `TrackingIssue.render` → `const body = `Release ${r.version} is ${r.hoursOverdue}h overdue.\nStill missing:\n${r.missing.map((m) => `- ${m}`).join('\n')}``

**A mainstream dev tool does this** (`tooling`, 3)

- `TrackingIssue.OverdueRelease` (interface) → `type OverdueRelease = { version: string; hoursOverdue: number; missing: string[] }`
- `TrackingIssue.upsert` → `const [open] = (await gh.issues.listForRepo({ labels: 'release-overdue', state: 'open' })).data; if (!open) await gh.issues.create({ title, body }); else if (open.body !== body) await gh.issues.update({ issue_number: open.number, body })`
- `TrackingIssue.close` → `for (const i of open) { await gh.issues.createComment({ issue_number: i.number, body: 'Resolved.' }); await gh.issues.update({ issue_number: i.number, state: 'closed' }) }; return open.length`

## Use these instead

Idempotent issue management, which is a fancy way to say "list, compare, maybe edit".

- [`@octokit/rest`](https://www.npmjs.com/package/@octokit/rest): GitHub REST client for issues and workflow dispatch. Plain promises; maps to a deps port `{ issues, dispatch }`
- [`execa`](https://www.npmjs.com/package/execa): Runs `npm` and `git` with an `AbortSignal` and a typed result. Plain promise; pass the op's `signal` through (C30 process convention)

## Notes and gaps

- The issue is the alert; `@better-effect/opentelemetry` is not involved. A release pipeline that wants a metric would emit one with `@opentelemetry/api` in the script (C24: no package).

---
<!-- file: api/packages/tools/npm-promote/WebsiteDeploy.md -->

# packages/tools/npm-promote/WebsiteDeploy → better-effect

Upstream purpose: Tracks which revisions have had their website deployed: a lookup that says whether a deploy was recorded for a revision, and a function that records it, sends the dispatch event that starts the website deployment and marks the record complete, so that an interrupted run can be repeated safely.

Module disposition: tooling → `gh workflow run website.yml -f revision=$SHA` in the release workflow, with a `concurrency` group keyed on the revision

Package fate: see package summary (`packages/tools/npm-promote/Cli`)

## Exports (2)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `isDeployed` | const | `tooling` | `const runs = await gh.actions.listWorkflowRuns({ workflow_id: 'website.yml', head_sha: rev, status: 'success' }); const done = runs.data.total_count > 0` | Read the history instead of keeping a second record |
| `deploy` | const | `tooling` | `await gh.actions.createWorkflowDispatch({ workflow_id: 'website.yml', ref: 'main', inputs: { revision: rev } })` | Dispatch with the revision as input. If the record must survive failed dispatches, check first with `isDeployed` |

## You already have this

A hand-made "have I already done this" ledger. Actions calls it `concurrency`.

**A mainstream dev tool does this** (`tooling`, 2)

- `WebsiteDeploy.isDeployed` → `const runs = await gh.actions.listWorkflowRuns({ workflow_id: 'website.yml', head_sha: rev, status: 'success' }); const done = runs.data.total_count > 0`
- `WebsiteDeploy.deploy` → `await gh.actions.createWorkflowDispatch({ workflow_id: 'website.yml', ref: 'main', inputs: { revision: rev } })`

## Use these instead

A hand-made "have I already done this" ledger. Actions calls it `concurrency`.

- [`@octokit/rest`](https://www.npmjs.com/package/@octokit/rest): GitHub REST client for issues and workflow dispatch. Plain promises; maps to a deps port `{ issues, dispatch }`
- [`execa`](https://www.npmjs.com/package/execa): Runs `npm` and `git` with an `AbortSignal` and a typed result. Plain promise; pass the op's `signal` through (C30 process convention)

## Notes and gaps

- Record-before-dispatch in upstream makes a crash between the two steps visible; with history lookup the equivalent is "dispatch is idempotent for the same revision input", which the `concurrency` key guarantees.

---
<!-- file: api/packages/tools/npm-promote/Workspace.md -->

# packages/tools/npm-promote/Workspace → better-effect

Upstream purpose: Reads workspace facts from git without checking anything out: which non-private packages exist with which versions at a commit, the package set of the latest release bump, and the newest commit that changed the package's own `version` field.

Module disposition: tooling → `getPackages(cwd)` from `@manypkg/get-packages`; `git log -1 --format=%H -S'"version"' -- packages/core/package.json`; `git show <sha>:path/package.json` for a past state

Package fate: see package summary (`packages/tools/npm-promote/Cli`)

## Exports (5)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `WorkspacePackage` | interface | `tooling` | `type WorkspacePackage = { name: string; version: string; private: boolean }` | Fields of a manifest |
| `releasePackages` | const | `tooling` | `const { packages } = await getPackages(cwd); const pubs = packages.filter((p) => !p.packageJson.private)` | Current tree |
| `packagesAtBump` | const | `tooling` | `const names = (await git(['ls-tree', '-r', '--name-only', sha])).split('\n').filter((f) => f.endsWith('package.json')); const manifests = await Promise.all(names.map((f) => git(['show', `${sha}:${f}`]).then(JSON.parse)))` | Read manifests at a commit with `git show`; no checkout, no install |
| `VersionBump` | interface | `tooling` | `type VersionBump = { sha: string; version: string; date: Date }` | Timestamps are `Date` per conventions |
| `versionBump` | const | `tooling` | `const sha = (await git(['log', '-1', '--format=%H', '-G', '"version":', '--', 'packages/core/package.json'])).trim()` | `-G` finds the newest commit whose diff touches a `"version"` line. With changesets the bump commit is the "Version Packages" PR merge |

## You already have this

Three git commands wearing a service interface.

**A mainstream dev tool does this** (`tooling`, 5)

- `Workspace.WorkspacePackage` (interface) → `type WorkspacePackage = { name: string; version: string; private: boolean }`
- `Workspace.releasePackages` → `const { packages } = await getPackages(cwd); const pubs = packages.filter((p) => !p.packageJson.private)`
- `Workspace.packagesAtBump` → `const names = (await git(['ls-tree', '-r', '--name-only', sha])).split('\n').filter((f) => f.endsWith('package.json')); const manifests = await Promise.all(names.map((f) => git(['show', `${sha}:${f}`]).then(JSON.parse)))`
- `Workspace.VersionBump` (interface) → `type VersionBump = { sha: string; version: string; date: Date }`
- `Workspace.versionBump` → `const sha = (await git(['log', '-1', '--format=%H', '-G', '"version":', '--', 'packages/core/package.json'])).trim()`

## Use these instead

Three git commands wearing a service interface.

- [`@manypkg/get-packages`](https://www.npmjs.com/package/@manypkg/get-packages): Lists workspace packages for npm, pnpm, yarn and bun monorepos. Reads `package.json` and the workspace globs; no custom walker
- [`execa`](https://www.npmjs.com/package/execa): Runs `npm` and `git` with an `AbortSignal` and a typed result. Plain promise; pass the op's `signal` through (C30 process convention)
- [`semver`](https://www.npmjs.com/package/semver): Compare and parse versions. The one library every release script uses; `semver.lt(current, target)` is the "needs promotion" test

## Notes and gaps

- If better-effect uses `@changesets/cli`, `changeset status --output status.json` already lists the packages and bumps; this module then has no custom code at all (Q-C39-04).

---
<!-- file: api/packages/tools/openapi-generator/HttpApiTransformer.md -->

# packages/tools/openapi-generator/HttpApiTransformer → better-effect

Upstream purpose: The backend that renders a parsed OpenAPI document as source code for a declarative server-side HTTP API definition: groups, endpoints, payloads, responses and security schemes. It builds the import block, detects when two operations would get the same endpoint name in one group, and can register its output into a shared code module.

Module disposition: out-of-scope → the contract-first route: `@orpc/openapi` (contract to spec) and `@orpc/hey-api` bridge to turn a spec into an oRPC contract; or hand-written `oc.route({ method, path }).input(z.object({…}))`

Package fate: see package summary (`packages/tools/openapi-generator/main`)

## Exports (4)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `HttpApiEndpointNameCollision` | class | `out-of-scope` | `type EndpointNameCollision = { name: 'EndpointNameCollision'; group: string; name: string; operationIds: string[] }` | Two operations resolved to one name in one group. Contracts are objects, so a duplicate key is a compile error, not a runtime check |
| `imports` | const | `out-of-scope` | `const header = "import { oc } from '@orpc/contract'\nimport * as z from "zod/mini"\n"` | The import block of generated code; with a library generator you never see it |
| `toImplementation` | const | `out-of-scope` | `await createClient({ input: 'openapi.json', plugins: ['@hey-api/typescript', 'valibot'] })` (`@hey-api/openapi-ts`); server side: write the oRPC contract by hand or generate it with the `@orpc/hey-api` bridge | Spec to API-definition source. Generating the server from the spec is unusual: most teams write the contract and derive the spec |
| `registerModule` | const | `out-of-scope` | Nothing to call; it registers fragments into a code-builder module. A generator library does its own assembly | Internal assembly step, shown for completeness |

## You already have this

A spec-to-code generator for an API definition format that does not exist here. The recipe decision (C21) means the contract is already a plain object.

**Not provided; what to write instead** (`out-of-scope`, 4)

- `HttpApiTransformer.HttpApiEndpointNameCollision` → `type EndpointNameCollision = { name: 'EndpointNameCollision'; group: string; name: string; operationIds: string[] }`
- `HttpApiTransformer.imports` → `const header = "import { oc } from '@orpc/contract'\nimport * as z from "zod/mini"\n"`
- `HttpApiTransformer.toImplementation` → `await createClient({ input: 'openapi.json', plugins: ['@hey-api/typescript', 'valibot'] })` (`@hey-api/openapi-ts`); server side: write the oRPC contract by hand or generate it with the `@orpc/hey-api` bridge
- `HttpApiTransformer.registerModule` → Nothing to call; it registers fragments into a code-builder module. A generator library does its own assembly

## Use these instead

A spec-to-code generator for an API definition format that does not exist here. The recipe decision (C21) means the contract is already a plain object.

- [`@orpc/hey-api`](https://www.npmjs.com/package/@orpc/hey-api): Bridges a Hey API / OpenAPI spec into oRPC contracts. Contract is a plain object with Standard Schema validators; implement it with the oRPC recipes (`airlocks/orpc-server.ts`, `airlocks/orpc-client.ts`) (assumed name)
- [`@orpc/openapi`](https://www.npmjs.com/package/@orpc/openapi): oRPC contracts to and from OpenAPI documents. Spec is a by-product of the contract, not the other way round
- [`@hey-api/openapi-ts`](https://www.npmjs.com/package/@hey-api/openapi-ts): Generates a client, types and (with plugins) valibot or zod schemas from a spec. Valibot output is Standard Schema, so `decode(schema)(input)` works on it

## Notes and gaps

- Recipe fate per C21: `http-api` is a recipe over oRPC / Hono / Fastify. See Q-C21-01 for the assumed recipe helper names. No new question.

---
<!-- file: api/packages/tools/openapi-generator/JsonSchemaGenerator.md -->

# packages/tools/openapi-generator/JsonSchemaGenerator → better-effect

Upstream purpose: A stateful converter that turns the JSON Schema fragments found in an OpenAPI document into schema-definition source code: it stores named schemas, resolves references and, on compile, emits a module either as runtime validators or as types only.

Module disposition: out-of-scope → `compile(schema, name)` from `json-schema-to-typescript` for types; `@valibot/to-json-schema` is the opposite direction (valibot to JSON Schema)

Package fate: see package summary (`packages/tools/openapi-generator/main`)

## Exports (2)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `make` | function | `out-of-scope` | `const store = new Map<string, JsonSchema>(); const add = (name: string, s: JsonSchema) => { if (store.has(name)) throw new Error(`duplicate ${name}`); store.set(name, s) }` | A `Map` keeping named schemas; a generator library does it internally |
| `compile` | function | `out-of-scope` | `const ts = await compile(schema, 'User', { bannerComment: '' })` (`json-schema-to-typescript`) | Type-only output is exactly what `compile` offers; runtime-validator output comes from `@hey-api/openapi-ts` with its valibot plugin |

## You already have this

JSON Schema in, source text out. The other direction (`toJsonSchema`) is the one better-effect would actually ship.

**Not provided; what to write instead** (`out-of-scope`, 2)

- `JsonSchemaGenerator.make` → `const store = new Map<string, JsonSchema>(); const add = (name: string, s: JsonSchema) => { if (store.has(name)) throw new Error(`duplicate ${name}`); store.set(name, s) }`
- `JsonSchemaGenerator.compile` → `const ts = await compile(schema, 'User', { bannerComment: '' })` (`json-schema-to-typescript`)

## Use these instead

JSON Schema in, source text out. The other direction (`toJsonSchema`) is the one better-effect would actually ship.

- [`json-schema-to-typescript`](https://www.npmjs.com/package/json-schema-to-typescript): JSON Schema to TypeScript type declarations. Types only; a runtime check is a valibot schema written or generated beside it
- [`@valibot/to-json-schema`](https://www.npmjs.com/package/@valibot/to-json-schema): valibot schema to JSON Schema. The direction better-effect needs for specs: see Q-C11-08 (`jsonSchema()` on `@better-effect/schema`)
- [`@hey-api/openapi-ts`](https://www.npmjs.com/package/@hey-api/openapi-ts): Generates a client, types and (with plugins) valibot or zod schemas from a spec. Valibot output is Standard Schema, so `decode(schema)(input)` works on it

## Notes and gaps

- Q-C11-08 (`jsonSchema()` export on `@better-effect/schema`) is the related decision for the reverse conversion; unchanged.

---
<!-- file: api/packages/tools/openapi-generator/OpenApiGenerator.md -->

# packages/tools/openapi-generator/OpenApiGenerator → better-effect

Upstream purpose: The generator service: given a spec document, it produces generated source in one of three formats (HTTP client with runtime schemas, HTTP client types only, server API definition). It reports non-fatal issues as coded warnings (dropped cookie parameters, ignored response headers, approximated optional bodies, remapped default responses, skipped streaming operations, naming collisions), accepts a hook to adjust each JSON Schema node, and is provided by two layers, one per output flavour.

Module disposition: out-of-scope → `openapi-typescript` + `openapi-fetch` for a typed client; `@hey-api/openapi-ts` when runtime validators are wanted; calls lifted with `airlock`

Package fate: see package summary (`packages/tools/openapi-generator/main`)

## Exports (9)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `OpenApiGenerator` | class | `open` | Q-C39-05. Today: `const api = createClient<paths>({ baseUrl, fetch })` (`openapi-fetch`), each call `const r = await airlock({ classify })(() => api.GET('/users/{id}', { params: { path: { id } }, signal }))` | Generated clients return promises or `{ data, error }` and throw on network failure. Does better-effect document one recipe for turning that into `Result<A, E>` with typed failures (`airlock` plus a status-to-Tagged mapper), ship a tiny the HTTP client recipe (`airlocks/http.ts`) helper, or accept that users write the lift per call? Related: C22 (no `@better-effect/http`), Q-C21-01 |
| `OpenApiGeneratorFormat` | type | `out-of-scope` | `openapi-typescript` for the type-only client; `@hey-api/openapi-ts` for client + valibot validators; contract-first server: `@orpc/contract` | Three formats map to three tools. The union is `'httpclient' \| 'httpclient-type-only' \| 'httpapi'` |
| `OpenApiGeneratorWarningCode` | type | `out-of-scope` | `type WarningCode = 'cookie-parameter-dropped' \| …`; the replacement tools report their own messages on stderr | Ten stable codes are a feature of this tool; no equivalent set exists in the picks |
| `OpenApiGeneratorWarning` | interface | `out-of-scope` | `type Warning = { code: WarningCode; operation: string; message: string }` | Plain record if you write a generator |
| `formatWarning` | const | `platform` | `const line = `${w.operation}: ${w.message} [${w.code}]`` | One template literal |
| `OpenApiGenerateOptions` | interface | `out-of-scope` | `openapiTS(spec, { transform(schemaObject) { /* edit node */ } })`; hey-api: `plugins: [{ name: '@hey-api/typescript', … }]` with a custom transform | Options: output name, format, and a per-node hook. `transform` in openapi-typescript is the hook equivalent |
| `make` | const | `out-of-scope` | Nothing to construct: you call a CLI or `createClient({ input, output })` | Service constructor |
| `layerTransformerSchema` | const | `not-needed` | Nothing: pick the tool with a validator plugin (`@hey-api/openapi-ts` + valibot) in `openapi-ts.config.ts` | Layers are not-needed; a "layer" here selects an output flavour, which is just configuration |
| `layerTransformerTs` | const | `not-needed` | Nothing: `openapi-typescript` is the types-only flavour | Same |

## You already have this

Three output formats, ten warning codes and two layers: a codegen product with a service wrapper on top.

**Already in the language or runtime** (`platform`, 1)

- `OpenApiGenerator.formatWarning` → `const line = `${w.operation}: ${w.message} [${w.code}]``

**The concept is gone; write this instead** (`not-needed`, 2)

- `OpenApiGenerator.layerTransformerSchema` → Nothing: pick the tool with a validator plugin (`@hey-api/openapi-ts` + valibot) in `openapi-ts.config.ts`
- `OpenApiGenerator.layerTransformerTs` → Nothing: `openapi-typescript` is the types-only flavour

**Not provided; what to write instead** (`out-of-scope`, 5)

- `OpenApiGenerator.OpenApiGeneratorFormat` (type) → `openapi-typescript` for the type-only client; `@hey-api/openapi-ts` for client + valibot validators; contract-first server: `@orpc/contract`
- `OpenApiGenerator.OpenApiGeneratorWarningCode` (type) → `type WarningCode = 'cookie-parameter-dropped' | …`; the replacement tools report their own messages on stderr
- `OpenApiGenerator.OpenApiGeneratorWarning` (interface) → `type Warning = { code: WarningCode; operation: string; message: string }`
- `OpenApiGenerator.OpenApiGenerateOptions` (interface) → `openapiTS(spec, { transform(schemaObject) { /* edit node */ } })`; hey-api: `plugins: [{ name: '@hey-api/typescript', … }]` with a custom transform
- `OpenApiGenerator.make` → Nothing to construct: you call a CLI or `createClient({ input, output })`

Not in this list because they are decisions, not replacements: 1 `open` (see the table and the notes).

## Use these instead

Three output formats, ten warning codes and two layers: a codegen product with a service wrapper on top.

- [`openapi-typescript`](https://www.npmjs.com/package/openapi-typescript): OpenAPI 3.x spec to TypeScript types, no runtime. Output is types only; a call is `airlock({ classify })(() => client.GET(path, init))`
- [`openapi-fetch`](https://www.npmjs.com/package/openapi-fetch): Tiny typed `fetch` client over those types; returns `{ data, error }`. Already result-shaped, so mapping to a better-effect `Result` is one line; takes an `AbortSignal` in the request init
- [`@hey-api/openapi-ts`](https://www.npmjs.com/package/@hey-api/openapi-ts): Generates a client, types and (with plugins) valibot or zod schemas from a spec. Valibot output is Standard Schema, so `decode(schema)(input)` works on it
- [`orval`](https://www.npmjs.com/package/orval): Generates clients and validators from a spec, with `fetch` and other targets. Alternative when query-library hooks are wanted

## Notes and gaps

- Open, Q-C39-05: generated-client lift to `Result`. This is the one place the module touches users: nobody wants to hand-write forty `airlock` wrappers for a vendor SDK. A thin generic helper is cheap; a codegen plugin that emits ops instead of promises (a `@hey-api/openapi-ts` custom plugin, or a template for `orval`) is more work and is not proposed, only asked.
- Features with no direct equivalent: server-sent-event operations as a stream (upstream marks them explicitly; with `openapi-fetch` you read `response.body` as a Web Stream by hand and `@better-effect/stream` consumes it), and multipart bodies (`FormData`, platform).

---
<!-- file: api/packages/tools/openapi-generator/OpenApiPatch.md -->

# packages/tools/openapi-generator/OpenApiPatch → better-effect

Upstream purpose: Applies RFC 6902 style patches to a spec before generation. It defines validators for the six operation types (add, remove, replace, move, copy, test) and for a whole patch document, accepts a patch given as a file path or as inline JSON, and applies a series of patches in order while collecting every failure into one aggregate error.

Module disposition: tooling → `fast-json-patch` (`applyPatch(doc, ops)`) or `rfc6902` in a pre-generation script; `openapi-format --overlay` for the OpenAPI Overlay standard

Package fate: see package summary (`packages/tools/openapi-generator/main`)

## Exports (14)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `JsonPatchParseError` | class | `not-needed` | `type JsonPatchParseError = { name: 'JsonPatchParseError'; input: string; cause: unknown }` or a thrown `SyntaxError` from `JSON.parse` | Parsing failure |
| `JsonPatchValidationError` | class | `not-needed` | `type JsonPatchValidationError = { name: 'JsonPatchValidationError'; issues: unknown[] }` | Returned by `decode(JsonPatchDocument)(raw)` failing; flat NamedError |
| `JsonPatchApplicationError` | class | `not-needed` | `type JsonPatchApplicationError = { name: 'JsonPatchApplicationError'; index: number; op: string; path: string }` | `fast-json-patch` throws `JsonPatchError` with `index` and `operation`; catch and map |
| `JsonPatchAggregateError` | class | `not-needed` | `throw new AggregateError(errors, 'patches failed')` | `AggregateError` is built in |
| `JsonPatchAdd` | const | `standard` | `const Add = z.object({ op: z.literal('add'), path: z.string(), value: z.unknown() })` | Validator in Standard Schema style (valibot) |
| `JsonPatchRemove` | const | `standard` | `const Remove = z.object({ op: z.literal('remove'), path: z.string() })` |  |
| `JsonPatchReplace` | const | `standard` | `const Replace = z.object({ op: z.literal('replace'), path: z.string(), value: z.unknown() })` |  |
| `JsonPatchMoveOperation` | interface | `standard` | `type MoveOperation = z.output<typeof Move>`; or `{ op: 'move'; from: string; path: string }` | Plain object type |
| `JsonPatchMove` | const | `standard` | `const Move = z.object({ op: z.literal('move'), from: z.string(), path: z.string() })` |  |
| `JsonPatchOperation` | const | `standard` | `const Operation = z.discriminatedUnion('op', [Add, Remove, Replace, Move, Copy, Test])` (valibot `variant` picks by the `op` field) | Copy and Test are the other two members; upstream names them the same way |
| `JsonPatchDocument` | const | `standard` | `const Document = z.array(Operation)` | Validator for the whole patch |
| `JsonPatchDocument` | type | `standard` | `type Document = z.output<typeof Document>`; or `import type { Operation } from 'fast-json-patch'` | The type of the same name |
| `parsePatchInput` | const | `platform` | `const text = input.trim().startsWith('[') ? input : await readFile(input, 'utf8'); const patch = decode(Document)(JSON.parse(text))` | File path or inline JSON: decide by the first character, not by probing the file system |
| `applyPatches` | const | `tooling` | `let doc = structuredClone(spec); for (const { source, patch } of patches) doc = applyPatch(doc, patch, true).newDocument` | `fast-json-patch` `applyPatch(doc, ops, validate)`; collect failures in a loop with `try`/`catch` and throw one `AggregateError` at the end |

## You already have this

A JSON Patch implementation with typed errors. JSON Patch is RFC 6902; the library you want is older than the generator.

**Already in the language or runtime** (`platform`, 1)

- `OpenApiPatch.parsePatchInput` → `const text = input.trim().startsWith('[') ? input : await readFile(input, 'utf8'); const patch = decode(Document)(JSON.parse(text))`

**The concept is gone; write this instead** (`not-needed`, 4)

- `OpenApiPatch.JsonPatchParseError` → `type JsonPatchParseError = { name: 'JsonPatchParseError'; input: string; cause: unknown }` or a thrown `SyntaxError` from `JSON.parse`
- `OpenApiPatch.JsonPatchValidationError` → `type JsonPatchValidationError = { name: 'JsonPatchValidationError'; issues: unknown[] }`
- `OpenApiPatch.JsonPatchApplicationError` → `type JsonPatchApplicationError = { name: 'JsonPatchApplicationError'; index: number; op: string; path: string }`
- `OpenApiPatch.JsonPatchAggregateError` → `throw new AggregateError(errors, 'patches failed')`

**Covered by a standard or ecosystem contract** (`standard`, 8)

- `OpenApiPatch.JsonPatchAdd` → `const Add = z.object({ op: z.literal('add'), path: z.string(), value: z.unknown() })`
- `OpenApiPatch.JsonPatchRemove` → `const Remove = z.object({ op: z.literal('remove'), path: z.string() })`
- `OpenApiPatch.JsonPatchReplace` → `const Replace = z.object({ op: z.literal('replace'), path: z.string(), value: z.unknown() })`
- `OpenApiPatch.JsonPatchMoveOperation` (interface) → `type MoveOperation = z.output<typeof Move>`; or `{ op: 'move'; from: string; path: string }`
- `OpenApiPatch.JsonPatchMove` → `const Move = z.object({ op: z.literal('move'), from: z.string(), path: z.string() })`
- `OpenApiPatch.JsonPatchOperation` → `const Operation = z.discriminatedUnion('op', [Add, Remove, Replace, Move, Copy, Test])` (valibot `variant` picks by the `op` field)
- `OpenApiPatch.JsonPatchDocument` → `const Document = z.array(Operation)`
- `OpenApiPatch.JsonPatchDocument` (type) → `type Document = z.output<typeof Document>`; or `import type { Operation } from 'fast-json-patch'`

**A mainstream dev tool does this** (`tooling`, 1)

- `OpenApiPatch.applyPatches` → `let doc = structuredClone(spec); for (const { source, patch } of patches) doc = applyPatch(doc, patch, true).newDocument`

## Use these instead

A JSON Patch implementation with typed errors. JSON Patch is RFC 6902; the library you want is older than the generator.

- Nothing to install: `JSON.parse`, `structuredClone` for a copy to patch
- [`fast-json-patch`](https://www.npmjs.com/package/fast-json-patch): RFC 6902 `applyPatch`, `compare` and validation. Small, no dependencies; apply to a parsed spec in a script
- [`rfc6902`](https://www.npmjs.com/package/rfc6902): RFC 6902 apply and diff with typed operations. Handy for a diff you want to print
- [`openapi-format`](https://www.npmjs.com/package/openapi-format): Filter, sort and overlay OpenAPI documents from the CLI. Does the "patch the vendor spec before generating" job without writing patches by hand

## Notes and gaps

- The six operation validators are the only part of this package that is plain data modelling; with valibot they are one line each, and the same validators can be reused for any patch-accepting endpoint.
- The newer OpenAPI Overlay specification (JSONPath-targeted updates) is a more natural way to say "fix the vendor spec"; `openapi-format` supports it. Prefer it for new setups.

---
<!-- file: api/packages/tools/openapi-generator/ParsedOperation.md -->

# packages/tools/openapi-generator/ParsedOperation → better-effect

Upstream purpose: The normalised in-memory model between spec parsing and code rendering: spec metadata, tags, supported security schemes, one record per operation with its parameters grouped by location, request body, responses per media type, security requirements and lifecycle metadata. It also carries two helpers (a mutable accumulator pre-filled with defaults, and a function that maps every schema in the model to another representation).

Module disposition: out-of-scope → the types of the spec itself: `OpenAPIV3_1.Document` / `OperationObject` from `openapi-types`, or `openapi3-ts`; normalise first with `@scalar/openapi-parser`

Package fate: see package summary (`packages/tools/openapi-generator/main`)

## Exports (15)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `ParsedOpenApiMetadata` | interface | `out-of-scope` | `type Metadata = Pick<OpenAPIObject, 'info' \| 'servers'>` (`openapi3-ts/oas31`) | Root metadata |
| `ParsedOpenApiTag` | interface | `out-of-scope` | `TagObject` from `openapi3-ts/oas31` | Tag name, description |
| `ParsedOpenApiSecurityScheme` | interface | `out-of-scope` | `SecuritySchemeObject` from `openapi3-ts/oas31` | Supported subset (API key, HTTP, bearer, OAuth2 flows) |
| `ParsedOpenApi` | interface | `out-of-scope` | `const doc = await dereference(spec)` (`@scalar/openapi-parser`), then walk `doc.schema.paths` | Normalised document with references resolved |
| `ParsedOperationMetadata` | interface | `out-of-scope` | `Pick<OperationObject, 'summary' \| 'description' \| 'deprecated' \| 'tags'>` | Docs and lifecycle |
| `ParsedOperationParameter` | interface | `out-of-scope` | `ParameterObject` from `openapi3-ts/oas31`; grouped: `Object.groupBy(params, (p) => p.in)` | `Object.groupBy` does the "by location" grouping |
| `ParsedOperationRequestBody` | interface | `out-of-scope` | `RequestBodyObject` | Body declaration |
| `ParsedOperationMediaTypeEncoding` | type | `out-of-scope` | `type Encoding = 'json' \| 'form' \| 'multipart' \| 'text' \| 'binary'` | How the generator reads or writes the body; `Content-Type` string match in a small `switch` |
| `ParsedOperationMediaTypeSchema` | type | `out-of-scope` | `MediaTypeObject` from `openapi3-ts/oas31` | Media type plus schema |
| `ParsedOperationResponse` | interface | `out-of-scope` | `ResponseObject` | Response metadata |
| `ParsedOperationSecurityRequirement` | type | `out-of-scope` | `SecurityRequirementObject[]` | Resolved requirement |
| `ParsedOperationHttpClientResponses` | interface | `out-of-scope` | `type ClientResponses = Record<string, ResponseObject>` | Status-keyed responses, shaped for a client renderer |
| `ParsedOperation` | interface | `out-of-scope` | `type Operation = { id: string; method: string; path: string } & OperationObject` | Normalised operation |
| `makeDeepMutable` | const | `not-needed` | `const acc: Operation = { id, method, path: template, description }` (a plain object literal) | A function returning a "mutable version" of a readonly type; plain TS objects are mutable until you annotate otherwise |
| `mapSchemas` | function | `not-needed` | `const mapped = { ...doc, responses: doc.responses.map((r) => ({ ...r, schema: f(r.schema) })) }` | Marked internal upstream; it is `map` over an array of records |

## You already have this

A second, slightly smaller OpenAPI document model, in case the first was too faithful.

**The concept is gone; write this instead** (`not-needed`, 2)

- `ParsedOperation.makeDeepMutable` → `const acc: Operation = { id, method, path: template, description }` (a plain object literal)
- `ParsedOperation.mapSchemas` → `const mapped = { ...doc, responses: doc.responses.map((r) => ({ ...r, schema: f(r.schema) })) }`

**Not provided; what to write instead** (`out-of-scope`, 13)

- `ParsedOperation.ParsedOpenApiMetadata` (interface) → `type Metadata = Pick<OpenAPIObject, 'info' | 'servers'>` (`openapi3-ts/oas31`)
- `ParsedOperation.ParsedOpenApiTag` (interface) → `TagObject` from `openapi3-ts/oas31`
- `ParsedOperation.ParsedOpenApiSecurityScheme` (interface) → `SecuritySchemeObject` from `openapi3-ts/oas31`
- `ParsedOperation.ParsedOpenApi` (interface) → `const doc = await dereference(spec)` (`@scalar/openapi-parser`), then walk `doc.schema.paths`
- `ParsedOperation.ParsedOperationMetadata` (interface) → `Pick<OperationObject, 'summary' | 'description' | 'deprecated' | 'tags'>`
- `ParsedOperation.ParsedOperationParameter` (interface) → `ParameterObject` from `openapi3-ts/oas31`; grouped: `Object.groupBy(params, (p) => p.in)`
- `ParsedOperation.ParsedOperationRequestBody` (interface) → `RequestBodyObject`
- `ParsedOperation.ParsedOperationMediaTypeEncoding` (type) → `type Encoding = 'json' | 'form' | 'multipart' | 'text' | 'binary'`
- `ParsedOperation.ParsedOperationMediaTypeSchema` (type) → `MediaTypeObject` from `openapi3-ts/oas31`
- `ParsedOperation.ParsedOperationResponse` (interface) → `ResponseObject`
- `ParsedOperation.ParsedOperationSecurityRequirement` (type) → `SecurityRequirementObject[]`
- `ParsedOperation.ParsedOperationHttpClientResponses` (interface) → `type ClientResponses = Record<string, ResponseObject>`
- `ParsedOperation.ParsedOperation` (interface) → `type Operation = { id: string; method: string; path: string } & OperationObject`

## Use these instead

A second, slightly smaller OpenAPI document model, in case the first was too faithful.

- [`@scalar/openapi-parser`](https://www.npmjs.com/package/@scalar/openapi-parser): Validates, upgrades and dereferences OpenAPI and Swagger documents. The "normalise the spec first" step; Swagger 2 to 3 included
- [`openapi3-ts`](https://www.npmjs.com/package/openapi3-ts): TypeScript types and builders for OpenAPI 3.x documents. The spec shape as plain types, no runtime model to learn
- [`openapi-typescript`](https://www.npmjs.com/package/openapi-typescript): Spec types, no runtime. Its `openapiTS(spec)` AST output is the normalised model

## Notes and gaps

- Types-only module, no runtime behaviour to port. Relevant only to someone writing their own generator.
- Note `makeDeepMutable` and `mapSchemas` are internal helpers in upstream (the second is tagged internal) but they are reachable exports, so they get rows.

---
<!-- file: api/packages/tools/openapi-generator/Utils.md -->

# packages/tools/openapi-generator/Utils → better-effect

Upstream purpose: Small string helpers for code generation: turns an OpenAPI name into camel case, turns an operation id into an exported identifier, extracts a trimmed non-empty string from an unknown value, renders a description as a JSDoc block, and appends all elements of one array to another.

Module disposition: platform → `camelCase` from `change-case`; template literals; `Array.prototype.push(...src)`

Package fate: see package summary (`packages/tools/openapi-generator/main`)

## Exports (5)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `camelize` | const | `platform` | `camelCase(name)` (`change-case`) | Name to camel case |
| `identifier` | const | `platform` | `const id = camelCase(operationId).replace(/^(\d)/, '_$1')` | Operation id to a valid exported identifier: camel-case, then guard a leading digit |
| `nonEmptyString` | const | `platform` | `const s = typeof x === 'string' && x.trim() !== '' ? x.trim() : undefined` | A one-liner; `undefined` for absent per conventions |
| `toComment` | const | `platform` | `const doc = d ? `/** ${d.replaceAll('*/', '*\\/')} */\n` : ''` | Escape the comment terminator, or the generated file stops compiling |
| `spreadElementsInto` | const | `platform` | `for (const x of source) destination.push(x)` | `destination.push(...source)` breaks on very large arrays (argument limit); the loop does not |

## You already have this

Five helpers that each fit on one line.

**Already in the language or runtime** (`platform`, 5)

- `Utils.camelize` → `camelCase(name)` (`change-case`)
- `Utils.identifier` → `const id = camelCase(operationId).replace(/^(\d)/, '_$1')`
- `Utils.nonEmptyString` → `const s = typeof x === 'string' && x.trim() !== '' ? x.trim() : undefined`
- `Utils.toComment` → `const doc = d ? `/** ${d.replaceAll('*/', '*\\/')} */\n` : ''`
- `Utils.spreadElementsInto` → `for (const x of source) destination.push(x)`

## Use these instead

Five helpers that each fit on one line.

- Nothing to install: `String.prototype.trim`, `Array.prototype.push`, template literals
- [`change-case`](https://www.npmjs.com/package/change-case): camelCase, PascalCase, snake_case and friends. Standalone ESM functions, tree-shakes to the one you use
- [`es-toolkit`](https://www.npmjs.com/package/es-toolkit): Modern utility belt (`camelCase`, `chunk`, …). Alternative if you already use it; permissive licence

## Notes and gaps

- Pure helpers, nothing hidden.

---
<!-- file: api/packages/tools/openapi-generator/main.md -->

# packages/tools/openapi-generator/main → better-effect

Upstream purpose: The command-line program of the OpenAPI generator: takes a spec path or URL, an output name and format (client with runtime schemas, type-only client, or API definition), optional patch files to modify the spec first, and prints warnings about parts of the spec it had to approximate or skip.

Module disposition: out-of-scope → `npx openapi-typescript openapi.json -o src/api.d.ts` or `npx @hey-api/openapi-ts -i openapi.json -o src/client`

Package fate: out of scope: no `@better-effect/openapi-generator`. Upstream generates Effect schema types, an HTTP client or an HTTP API definition from an OpenAPI or Swagger spec. better-effect has no `@better-effect/http` (C22) and HTTP APIs are recipes (C21: oRPC or Hono), so there is nothing for it to target. Typed clients come from `openapi-typescript` + `openapi-fetch` or `@hey-api/openapi-ts`; the contract-first server direction is `@orpc/openapi`. The one real gap (generated clients return promises and throw, we want `Result`) is open as Q-C39-05

## Exports (1)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `run` | const | `out-of-scope` | `openapi-typescript openapi.json -o src/api.d.ts` in `package.json` scripts: `"gen:api": "openapi-typescript https://example.com/openapi.json -o src/api.d.ts"` | Upstream `run` is a program value for its runtime; here it is an npm script |

## You already have this

A CLI for turning one JSON file into several other files; every generator in the picks list has one too.

**Not provided; what to write instead** (`out-of-scope`, 1)

- `main.run` → `openapi-typescript openapi.json -o src/api.d.ts` in `package.json` scripts: `"gen:api": "openapi-typescript https://example.com/openapi.json -o src/api.d.ts"`

## Use these instead

A CLI for turning one JSON file into several other files; every generator in the picks list has one too.

- [`openapi-typescript`](https://www.npmjs.com/package/openapi-typescript): OpenAPI 3.x spec to TypeScript types, no runtime. Output is types only; a call is `airlock({ classify })(() => client.GET(path, init))`
- [`openapi-fetch`](https://www.npmjs.com/package/openapi-fetch): Tiny typed `fetch` client over those types; returns `{ data, error }`. Already result-shaped, so mapping to a better-effect `Result` is one line; takes an `AbortSignal` in the request init
- [`@hey-api/openapi-ts`](https://www.npmjs.com/package/@hey-api/openapi-ts): Generates a client, types and (with plugins) valibot or zod schemas from a spec. Valibot output is Standard Schema, so `decode(schema)(input)` works on it
- [`orval`](https://www.npmjs.com/package/orval): Generates clients and validators from a spec, with `fetch` and other targets. Alternative when query-library hooks are wanted

## Notes and gaps

- Package fate: out of scope (see header). Spec patching before generation is in `OpenApiPatch`; the format switch (`httpclient`, `httpclient-type-only`, `httpapi`) is in `OpenApiGenerator`.
- Open, Q-C39-05, recorded on `OpenApiGenerator#OpenApiGenerator`.
