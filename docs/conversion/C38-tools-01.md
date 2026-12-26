# Conversion bundle C38-tools-01 (Conversion batch C38-tools-01 (R6 ledger fixes 29 Nov))


---
<!-- file: api/packages/tools/ai-codegen/Config.md -->

# packages/tools/ai-codegen/Config → better-effect

Upstream purpose: The shape of the per-provider configuration file of upstream's AI client generator: where the OpenAPI document lives, where the generated file goes, the client name, a types-only switch, a file header, JSON patches for the document, path and schema allow-lists, a switch that merges error responses, text replacements for the generated code, annotations to strip and a switch that closes objects. Also the "URL or file" source union with its constructors, and two failures for a missing or unparsable config file.

Module disposition: tooling → the config file of the generator you run instead: `openapi-ts.config.ts` for `@hey-api/openapi-ts`, or the CLI flags / `redocly.yaml` of `openapi-typescript`

Package fate: not needed (`@effect/ai-codegen`, private, version 0.0.0, never published): no `@better-effect/*` counterpart and no `@better-effect/codegen`. The package regenerates upstream's own AI provider clients from the providers' OpenAPI documents, as code for upstream's runtime. In better-effect a mainstream OpenAPI generator emits plain TypeScript (types, a `fetch` client, optionally validators that implement Standard Schema), and each generated call is lifted with `airlock`. Whether AI providers get a recipe at all is the business of the AI batches (C03, C04, C07), not of this one.

## Exports (7)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Replacement` | class | `tooling` | Fix the document, not the output: `parser: { patch: { input: (spec) => { delete spec.paths['/internal'] } } }` in `openapi-ts.config.ts`. Last resort, in your own script: `code.replaceAll(from, to)` | Upstream applies `{ from, to }` string replacements to the generated source. Patching text that a tool just printed is the step that breaks on the next generator release; a spec patch survives it |
| `CodegenConfig` | class | `tooling` | `export default defineConfig({ input: 'https://api.example.com/openapi.yaml', output: { path: 'src/generated', header: '// generated, do not edit', postProcess: ['oxlint', 'prettier'] }, parser: { filters: { operations: { include: ['POST /v1/chat/completions'] } } }, plugins: ['@hey-api/client-fetch', '@hey-api/typescript', '@hey-api/sdk', 'valibot'] })` | Field by field: `spec` → `input`; `output` → `output.path`; `header` → `output.header`; `patches` → `parser.patch`; `includePaths` / `includeSchemas` → `parser.filters.operations.include` / `parser.filters.schemas.include`; `typeOnly` → leave out the `valibot` and SDK plugins; `replacements` → see `Replacement`; `name`, `collapseErrorResponses`, `excludeAnnotations`, `closeObjects` shape upstream-specific output and have nothing to configure here. `defineConfig` comes from `@hey-api/openapi-ts` |
| `SpecSource` (type) | type | `platform` | `input: 'https://api.example.com/openapi.yaml'` or `input: './openapi.yaml'`; in your own script: `type SpecSource = { kind: 'url'; url: string } \| { kind: 'file'; path: string }` | The generator accepts a URL or a path in the same field. If you model it yourself, data unions use a `kind` discriminant; failures are told apart by the platform `name` field (DL-58) |
| `SpecSource` (namespace) | namespace | `not-needed` | `type UrlSource = Extract<SpecSource, { kind: 'url' }>` | A namespace that only holds the two member types. Namespaces are not erasable syntax (C-09); `Extract` names a member when you need one |
| `SpecSource` (const) | const | `platform` | `const toSource = (spec: string, base: string): SpecSource => URL.canParse(spec) && /^https?:/.test(spec) ? { kind: 'url', url: spec } : { kind: 'file', path: join(base, spec) }` | Upstream: two constructors and a `fromString` that treats `http(s)://` as a URL and anything else as a path relative to the provider package. `join` from `node:path`. Object literals are the constructors |
| `ConfigParseError` | class | `not-needed` | Nothing to catch: `openapi-ts` validates its own config and exits non-zero with a message. In your own script: `const config = z.parse(Config, parse(text))` and let it throw | A build script that cannot read its config should stop, loudly; that is a thrown error and exit code 1, not a typed failure to recover from (DL-27 in spirit: nobody handles it). `z.parse` from valibot, `parse` from `yaml` |
| `ConfigNotFoundError` | class | `not-needed` | Nothing to catch: `readFile` rejects with `ENOENT` and the path in the message; the generator CLI prints its own "config not found" | Upstream adds the provider name and the expected path. `throw new Error('no codegen config for ' + name + ' at ' + path, { cause })` says the same in one line |

## You already have this

A schema for the config file of a generator that generates schemas. The replacement is somebody else's config file, which at least comes with its own documentation.

**The runtime already does this (`platform`)** (2)

- `Config.SpecSource` (type) → `input: 'https://api.example.com/openapi.yaml'` or `input: './openapi.yaml'`; in your own script: `type SpecSource = { kind: 'url'; url: string } | { kind: 'file'; path: string }`
- `Config.SpecSource` (const) → `const toSource = (spec: string, base: string): SpecSource => URL.canParse(spec) && /^https?:/.test(spec) ? { kind: 'url', url: spec } : { kind: 'file', path: join(base, spec) }`

**The concept disappears; write this instead (`not-needed`)** (3)

- `Config.SpecSource` (namespace) → `type UrlSource = Extract<SpecSource, { kind: 'url' }>`
- `Config.ConfigParseError` → Nothing to catch: `openapi-ts` validates its own config and exits non-zero with a message. In your own script: `const config = z.parse(Config, parse(text))` and let it throw
- `Config.ConfigNotFoundError` → Nothing to catch: `readFile` rejects with `ENOENT` and the path in the message; the generator CLI prints its own "config not found"

**A mainstream tool does this; what you run or configure instead (`tooling`)** (2)

- `Config.Replacement` → Fix the document, not the output: `parser: { patch: { input: (spec) => { delete spec.paths['/internal'] } } }` in `openapi-ts.config.ts`. Last resort, in your own script: `code.replaceAll(from, to)`
- `Config.CodegenConfig` → `export default defineConfig({ input: 'https://api.example.com/openapi.yaml', output: { path: 'src/generated', header: '// generated, do not edit', postProcess: ['oxlint', 'prettier'] }, parser: { filters: { operations: { include: ['POST /v1/chat/completions'] } } }, plugins: ['@hey-api/client-fetch', '@hey-api/typescript', '@hey-api/sdk', 'valibot'] })`

## Use these instead

- [`@hey-api/openapi-ts`](https://www.npmjs.com/package/@hey-api/openapi-ts) (MIT): OpenAPI generator: TypeScript types, an SDK of plain async functions over `fetch`, and validators through its `valibot` / `zod` / `arktype` plugins. Fits because: the output is ordinary TypeScript with no runtime of its own; the generated validators implement Standard Schema, so `decode(schema)(json)` works on them; calls take a `signal`; one `openapi-ts.config.ts` covers input, filters, spec patches, header and post-processing.
- [`openapi-typescript`](https://www.npmjs.com/package/openapi-typescript) (MIT): turns an OpenAPI 3 document into one `.d.ts` of `paths` and `components` types. Fits because: types only, zero runtime; the route when you validate by hand or trust the server; already the C21 pick for third-party APIs.
- [`openapi-fetch`](https://www.npmjs.com/package/openapi-fetch) (MIT): tiny typed `fetch` client driven by the `paths` type from `openapi-typescript`. Fits because: accepts your own `fetch` (`createClient<paths>({ baseUrl, fetch: deps.fetch })`) and a `signal` per call, so it sits behind a dep and inside `airlock` with no glue.

## Notes and gaps

- Scope of this package: it is an internal build tool of the upstream monorepo (private, version 0.0.0, wired to the `codegen` scripts of the AI provider packages). Nothing in it is a user-facing API, so nothing here becomes a `@better-effect/*` export. The rows still show what you would type instead (user rule "show everything").
- What the generated code looks like in a better-effect codebase, valibot spelling (any Standard Schema validator works): `const createChat = (body: ChatRequest) => airlock({ classify: toApiFailure })((signal) => createChatCompletion({ body, signal, throwOnError: true }).then((r) => r.data))`, where `createChatCompletion` is a generated SDK function and `toApiFailure` is your mapper to a `NamedError` failure (C17 / C21 convention). Then `retry`, `timeout` and `withSpan('createChat', op)` apply as to any op.
- Types-only route (C21 convention for third-party APIs): `npx openapi-typescript ./openapi.yaml -o ./src/generated/api.d.ts`, then `const api = createClient<paths>({ baseUrl, fetch: deps.fetch })` from `openapi-fetch`, and validate what you use with `decode(ChatResponse)(data)`.
- Referenced, not re-asked: Q-C22-01 (open since C22: does better-effect ship an HTTP client helper, or is the app-owned `send` lifter over `deps.fetch` the answer). A wrapper that turns a generated SDK call into an op is the same question; working assumption stays "recipe: `airlock` per call".
- The upstream options `collapseErrorResponses`, `excludeAnnotations` and `closeObjects` exist to keep upstream-flavoured generated schemas small or strict. With plain generated types there is nothing to collapse; strictness is a validator choice (`z.strictObject` instead of `z.object`).

---
<!-- file: api/packages/tools/ai-codegen/Discovery.md -->

# packages/tools/ai-codegen/Discovery → better-effect

Upstream purpose: Finds the provider packages that carry a codegen config file, parses each config, and resolves the spec source and the absolute output path. Offers "all providers" and "one provider by name" (failing with the list of known names), as a service with a layer.

Module disposition: tooling → the list in `openapi-ts.config.ts`: `defineConfig([{ input, output }, …])`, one entry per API; a `glob` call when the list should be discovered

Package fate: see package summary (`ai-codegen/Config`): not needed, a mainstream OpenAPI generator replaces the package

## Exports (6)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `DiscoveredProvider` | interface | `tooling` | One element of the config array: `{ input: 'packages/openai/openapi.yaml', output: 'packages/openai/src/generated' }` | Upstream bundles name, package path, parsed config, spec source and output path. The generator needs two of the five |
| `ProviderDiscovery` (interface) | interface | `tooling` | `export default defineConfig(async () => (await Array.fromAsync(glob('packages/*/openapi.yaml'))).map((input) => ({ input, output: join(dirname(input), 'src/generated') })))` | `defineConfig` accepts an array and an async function, so discovery is three lines in the config file. `glob` from `node:fs/promises` (Node 24+), `join` / `dirname` from `node:path`. A hand-written array is clearer when there are four providers |
| `ProviderDiscovery` (const) | const | `not-needed` | Nothing: there is no service to look up. If your own script is built from ops, it is a named dep: `deps: { jobs: readonly Job[] }` | No service tags (CC-03): a dep is a field in the declared `deps` type. A build script rarely needs even that |
| `DiscoveryError` | class | `not-needed` | Nothing to catch: a rejected `glob` or `readFile` already carries the path; `throw new Error('no openapi.yaml under packages/*')` when the list is empty | A message-only error class. Build scripts fail by throwing and exiting 1 |
| `ProviderNotFoundError` | class | `not-needed` | `const job = jobs.find((j) => j.name === name); if (!job) throw new Error('unknown provider ' + name + '; available: ' + jobs.map((j) => j.name).join(', '))` | Upstream carries the requested name and the available names as fields so the CLI can print them. Printing them is the whole use |
| `layer` | const | `not-needed` | Nothing to build: the config file is evaluated by `npx openapi-ts` | No layers (CC-08). Upstream's layer needs file system, path and glob services to produce the list; here the list is a value in a file |

## You already have this

A discovery service, with a tag, a layer and two error classes, for the question "which folders have a config file". The answer was an array all along.

**The concept disappears; write this instead (`not-needed`)** (4)

- `Discovery.ProviderDiscovery` (const) → Nothing: there is no service to look up. If your own script is built from ops, it is a named dep: `deps: { jobs: readonly Job[] }`
- `Discovery.DiscoveryError` → Nothing to catch: a rejected `glob` or `readFile` already carries the path; `throw new Error('no openapi.yaml under packages/*')` when the list is empty
- `Discovery.ProviderNotFoundError` → `const job = jobs.find((j) => j.name === name); if (!job) throw new Error('unknown provider ' + name + '; available: ' + jobs.map((j) => j.name).join(', '))`
- `Discovery.layer` → Nothing to build: the config file is evaluated by `npx openapi-ts`

**A mainstream tool does this; what you run or configure instead (`tooling`)** (2)

- `Discovery.DiscoveredProvider` → One element of the config array: `{ input: 'packages/openai/openapi.yaml', output: 'packages/openai/src/generated' }`
- `Discovery.ProviderDiscovery` (interface) → `export default defineConfig(async () => (await Array.fromAsync(glob('packages/*/openapi.yaml'))).map((input) => ({ input, output: join(dirname(input), 'src/generated') })))`

## Use these instead

- [`@hey-api/openapi-ts`](https://www.npmjs.com/package/@hey-api/openapi-ts) (MIT): OpenAPI generator: TypeScript types, an SDK of plain async functions over `fetch`, and validators through its `valibot` / `zod` / `arktype` plugins. Fits because: the output is ordinary TypeScript with no runtime of its own; the generated validators implement Standard Schema, so `decode(schema)(json)` works on them; calls take a `signal`; one `openapi-ts.config.ts` covers input, filters, spec patches, header and post-processing.
- [`tinyglobby`](https://www.npmjs.com/package/tinyglobby) (MIT): small glob matcher (`glob`, `globSync`) with ignore patterns. Fits because: optional: only for runtimes without `node:fs/promises` `glob`, or when you want its options; promise API; MIT (upstream wraps the `glob` package, which is BlueOak-licensed and therefore not on our list).

## Notes and gaps

- No gaps: discovery is either an explicit array or one `glob` call. Nothing skipped, nothing deferred.

---
<!-- file: api/packages/tools/ai-codegen/Generator.md -->

# packages/tools/ai-codegen/Generator → better-effect

Upstream purpose: Turns one parsed OpenAPI document into the source text of a provider client: applies the configured JSON patches (inline or from files), keeps only the allowed paths and schemas, optionally merges error responses and closes objects, calls upstream's OpenAPI generator in "runtime schemas plus client" or "types only" mode, then applies text replacements and the header. Two failures: generation and patching.

Module disposition: tooling → `npx openapi-ts` (`@hey-api/openapi-ts`: types + SDK + valibot validators) or `npx openapi-typescript` (types only); output is plain TypeScript, never code for upstream's runtime

Package fate: see package summary (`ai-codegen/Config`): not needed, a mainstream OpenAPI generator replaces the package

## Exports (7)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `GenerationError` | class | `not-needed` | Nothing to catch: the generator CLI prints the failing schema or operation and exits non-zero | Upstream wraps any generator failure with the provider name. In a script of your own: `throw new Error('generate ' + name, { cause })` |
| `PatchError` | class | `not-needed` | Nothing to catch: a patch callback that throws stops the run; with RFC 6902 files, `validate(operations, spec)` from `fast-json-patch` returns the first invalid operation | Patches that no longer apply should fail the build, which a thrown error does |
| `CodeGenerator` (interface) | interface | `tooling` | Programmatic: `await createClient({ input: spec, output: 'src/generated', plugins: ['@hey-api/typescript', '@hey-api/sdk', 'valibot'] })` from `@hey-api/openapi-ts`. Types only: `const code = astToString(await openapiTS(spec))` from `openapi-typescript` | Upstream: `generate(provider, spec)` returns the source as a string. Both replacements take the already-parsed document object, so a spec you fetched and patched yourself goes straight in |
| `CodeGenerator` (const) | const | `not-needed` | Nothing: there is no service to look up. If your own script is built from ops, it is a named dep: `deps: { generate: (spec: unknown) => Promise<string> }` | No service tags (CC-03): a dep is a field in the declared `deps` type. Injecting the generator is only useful to test the script around it |
| `layer` | const | `not-needed` | Spec patching, the one piece of logic worth keeping: `parser: { patch: { input: (spec) => { spec.components.schemas.Usage.required = ['total_tokens'] } } }`; from RFC 6902 files: `const fixed = applyPatch(spec, operations).newDocument` | No layers (CC-08). Upstream's layer wires patch parsing, filtering and the underlying generator together. `applyPatch` from `fast-json-patch`; path and schema filters are `parser.filters` (see `Config.CodegenConfig`) |
| `layerSchema` | const | `tooling` | `plugins: ['@hey-api/client-fetch', '@hey-api/typescript', { name: '@hey-api/sdk', validator: true }, 'valibot']` | The default upstream mode emits runtime schemas for upstream's own schema library. Here the validators are generated valibot schemas, which implement Standard Schema: `decode(schema)(json)` accepts them and the SDK can validate responses itself. Swap `'valibot'` for `'zod'` or `'arktype'` if that is your validator |
| `layerTypeScript` | const | `tooling` | `npx openapi-typescript ./openapi.yaml -o ./src/generated/api.d.ts`, then `const api = createClient<paths>({ baseUrl, fetch: deps.fetch })` from `openapi-fetch` | Types-only mode: no runtime validation, smallest output. `--check` fails CI when the committed file is stale; `--immutable` and `--root-types` are the usual extras |

## You already have this

A generator that wraps a generator to emit code for a runtime. Skip two of the three: one generator, plain TypeScript out.

**The concept disappears; write this instead (`not-needed`)** (4)

- `Generator.GenerationError` → Nothing to catch: the generator CLI prints the failing schema or operation and exits non-zero
- `Generator.PatchError` → Nothing to catch: a patch callback that throws stops the run; with RFC 6902 files, `validate(operations, spec)` from `fast-json-patch` returns the first invalid operation
- `Generator.CodeGenerator` (const) → Nothing: there is no service to look up. If your own script is built from ops, it is a named dep: `deps: { generate: (spec: unknown) => Promise<string> }`
- `Generator.layer` → Spec patching, the one piece of logic worth keeping: `parser: { patch: { input: (spec) => { spec.components.schemas.Usage.required = ['total_tokens'] } } }`; from RFC 6902 files: `const fixed = applyPatch(spec, operations).newDocument`

**A mainstream tool does this; what you run or configure instead (`tooling`)** (3)

- `Generator.CodeGenerator` (interface) → Programmatic: `await createClient({ input: spec, output: 'src/generated', plugins: ['@hey-api/typescript', '@hey-api/sdk', 'valibot'] })` from `@hey-api/openapi-ts`. Types only: `const code = astToString(await openapiTS(spec))` from `openapi-typescript`
- `Generator.layerSchema` → `plugins: ['@hey-api/client-fetch', '@hey-api/typescript', { name: '@hey-api/sdk', validator: true }, 'valibot']`
- `Generator.layerTypeScript` → `npx openapi-typescript ./openapi.yaml -o ./src/generated/api.d.ts`, then `const api = createClient<paths>({ baseUrl, fetch: deps.fetch })` from `openapi-fetch`

## Use these instead

- [`@hey-api/openapi-ts`](https://www.npmjs.com/package/@hey-api/openapi-ts) (MIT): OpenAPI generator: TypeScript types, an SDK of plain async functions over `fetch`, and validators through its `valibot` / `zod` / `arktype` plugins. Fits because: the output is ordinary TypeScript with no runtime of its own; the generated validators implement Standard Schema, so `decode(schema)(json)` works on them; calls take a `signal`; one `openapi-ts.config.ts` covers input, filters, spec patches, header and post-processing.
- [`openapi-typescript`](https://www.npmjs.com/package/openapi-typescript) (MIT): turns an OpenAPI 3 document into one `.d.ts` of `paths` and `components` types. Fits because: types only, zero runtime; the route when you validate by hand or trust the server; already the C21 pick for third-party APIs.
- [`fast-json-patch`](https://www.npmjs.com/package/fast-json-patch) (MIT): RFC 6902 JSON Patch: `applyPatch`, `compare`, `validate`. Fits because: for teams that keep spec fixes as reviewable patch files; plain data in, plain data out.

## Notes and gaps

- Coherence with C39 (`openapi-generator`, `graphql-generator`): the same rule applies there. No generator in better-effect emits code for upstream's runtime; OpenAPI goes to `@hey-api/openapi-ts`, `openapi-typescript` or `orval`, GraphQL to `graphql-codegen` (Q-C20-01 for the recipe question).
- Referenced, not re-asked: Q-C22-01 (HTTP client helper vs app-owned lifter) covers "should generated calls come back as ops". Working assumption: the user writes `airlock({ classify: toApiFailure })((signal) => sdkCall({ ...args, signal, throwOnError: true }))` once per call or once in a small local helper.
- Generated valibot schemas and `@better-effect/schema`: nothing to bridge. Standard Schema is the contract (C28), so generated validators need no better-effect-specific plugin.

---
<!-- file: api/packages/tools/ai-codegen/Glob.md -->

# packages/tools/ai-codegen/Glob → better-effect

Upstream purpose: A one-method service that expands glob patterns to file paths (with options such as the working directory and ignore patterns), a failure type that records the pattern, and a layer that implements it with the `glob` npm package.

Module disposition: platform → `glob` from `node:fs/promises`: `await Array.fromAsync(glob(pattern, { cwd, exclude }))`

Package fate: see package summary (`ai-codegen/Config`): not needed, a mainstream OpenAPI generator replaces the package

## Exports (4)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `GlobError` | class | `not-needed` | Nothing to catch in a build script: a rejected `glob` (unreadable directory) throws with the path. Inside an op: `airlock({ classify: (cause) => new GlobFailed({ pattern, cause }) })(() => Array.fromAsync(glob(pattern)))` | A pattern that matches nothing is an empty array, not an error, upstream and here. `GlobFailed` would be your own `NamedError` class; most scripts never need it |
| `Glob` (interface) | interface | `platform` | `const files = await Array.fromAsync(glob('packages/*/codegen.yaml', { cwd: root, exclude: ['**/node_modules/**'] }))` | `glob` from `node:fs/promises` returns an async iterator: Node 24+, also Bun and Deno through their `node:` layer. `Array.fromAsync` collects it; `for await` streams it |
| `Glob` (const) | const | `not-needed` | Nothing: there is no service to look up. If your own script is built from ops, it is a named dep: `deps: { glob: (pattern: string) => Promise<string[]> }` | No service tags (CC-03): a dep is a field in the declared `deps` type. A fake file list in a test is an array literal |
| `layer` | const | `not-needed` | Nothing to provide: `import { glob } from 'node:fs/promises'` | No layers (CC-08). Upstream's layer adapts the `glob` npm package. That package is BlueOak-1.0.0 licensed, which our licence rule excludes, so it is not offered as an alternative; `tinyglobby` (MIT) is |

## You already have this

A service, a tag, a layer and an error class around one function call. The function call is now in the standard library.

**The runtime already does this (`platform`)** (1)

- `Glob.Glob` (interface) → `const files = await Array.fromAsync(glob('packages/*/codegen.yaml', { cwd: root, exclude: ['**/node_modules/**'] }))`

**The concept disappears; write this instead (`not-needed`)** (3)

- `Glob.GlobError` → Nothing to catch in a build script: a rejected `glob` (unreadable directory) throws with the path. Inside an op: `airlock({ classify: (cause) => new GlobFailed({ pattern, cause }) })(() => Array.fromAsync(glob(pattern)))`
- `Glob.Glob` (const) → Nothing: there is no service to look up. If your own script is built from ops, it is a named dep: `deps: { glob: (pattern: string) => Promise<string[]> }`
- `Glob.layer` → Nothing to provide: `import { glob } from 'node:fs/promises'`

## Use these instead

Nothing to install: `glob` from `node:fs/promises`. Optional:

- [`tinyglobby`](https://www.npmjs.com/package/tinyglobby) (MIT): small glob matcher (`glob`, `globSync`) with ignore patterns. Fits because: optional: only for runtimes without `node:fs/promises` `glob`, or when you want its options; promise API; MIT (upstream wraps the `glob` package, which is BlueOak-licensed and therefore not on our list).

## Notes and gaps

- The same module exists three times upstream (`ai-codegen/Glob`, `ai-docgen/Glob`, `utils/Glob` in C40). All three get this answer: platform `glob`, optional `tinyglobby`.
- Runtime floor: `node:fs/promises` `glob` is available on Node 24 and later, which is the C-02 floor. The floor itself is a user-owned decision (H1 section 6); if it moves below 22, the fallback is `tinyglobby`.

---
<!-- file: api/packages/tools/ai-codegen/PostProcess.md -->

# packages/tools/ai-codegen/PostProcess → better-effect

Upstream purpose: Runs the repository's linter (with auto-fix) and formatter on a generated file as child processes, and reports a failure that carries the step, the command line, the file, the exit code and the captured output.

Module disposition: tooling → `output.postProcess: ['oxlint', 'prettier']` in `openapi-ts.config.ts`, or two commands after the generator in the npm script

Package fate: see package summary (`ai-codegen/Config`): not needed, a mainstream OpenAPI generator replaces the package

## Exports (4)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `PostProcessError` | class | `not-needed` | Nothing to catch: `&&` stops the npm script at the first failing command and the tool prints its own output. In an op-based script, the C30 failure: `class CommandFailed extends NamedError('CommandFailed')<{ file: string; code: number \| null; signal: string \| null; stderr: string }> {}` | Upstream records step, command, file, exit code, stdout and stderr. `CommandFailed` is the tag C30 already uses for process failures; do not invent a second one |
| `PostProcessor` (interface) | interface | `tooling` | `output: { path: 'src/generated', postProcess: ['oxlint', 'prettier'] }`; or `"codegen": "openapi-ts && oxlint --fix src/generated && prettier --write src/generated"`; by hand: `await promisify(execFile)('oxlint', ['--fix', file], { signal })` | Presets shipped by the generator include `oxlint`, `eslint`, `prettier` and the Biome commands; any other tool is `{ command: 'dprint', args: ['fmt', '{{path}}'] }`. `execFile` with an argument array, never a shell string (C30) |
| `PostProcessor` (const) | const | `not-needed` | Nothing: there is no service to look up. If your own script is built from ops, it is a named dep: `deps: { exec: Exec }` | No service tags (CC-03): a dep is a field in the declared `deps` type. `Exec` is the C30 port `(file, args) => Op<{ stdout, stderr }, CommandFailed, {}>` |
| `layer` | const | `not-needed` | Nothing to provide: the generator spawns the tools itself | No layers (CC-08). Upstream's layer needs the process-spawner service; here the spawning is the generator's or the shell's job |

## You already have this

A post-processor service to run two commands after a third. Shell had an operator for that: `&&`.

**The concept disappears; write this instead (`not-needed`)** (3)

- `PostProcess.PostProcessError` → Nothing to catch: `&&` stops the npm script at the first failing command and the tool prints its own output. In an op-based script, the C30 failure: `class CommandFailed extends NamedError('CommandFailed')<{ file: string; code: number | null; signal: string | null; stderr: string }> {}`
- `PostProcess.PostProcessor` (const) → Nothing: there is no service to look up. If your own script is built from ops, it is a named dep: `deps: { exec: Exec }`
- `PostProcess.layer` → Nothing to provide: the generator spawns the tools itself

**A mainstream tool does this; what you run or configure instead (`tooling`)** (1)

- `PostProcess.PostProcessor` (interface) → `output: { path: 'src/generated', postProcess: ['oxlint', 'prettier'] }`; or `"codegen": "openapi-ts && oxlint --fix src/generated && prettier --write src/generated"`; by hand: `await promisify(execFile)('oxlint', ['--fix', file], { signal })`

## Use these instead

- [`oxlint`](https://www.npmjs.com/package/oxlint) (MIT): fast linter with `--fix`. Fits because: a CLI you run on the generated folder; nothing to wrap.
- [`prettier`](https://www.npmjs.com/package/prettier) (MIT): code formatter. Fits because: a built-in post-processing preset of the generator (`postProcess: ['prettier']`).
- [`dprint`](https://www.npmjs.com/package/dprint) (MIT): pluggable formatter (what upstream runs). Fits because: works as a custom post-processor: `{ command: 'dprint', args: ['fmt', '{{path}}'] }`.

## Notes and gaps

- Formatting generated code is optional. If the generated folder is excluded from lint and format checks (a common choice), this whole module has no replacement because it has no job.
- Referenced, not re-asked: Q-C30-01 (does the process-main recipe (`airlocks/main.ts`) ship a process helper, or is `execFile` the recipe). Working assumption: recipe.

---
<!-- file: api/packages/tools/ai-codegen/SpecFetcher.md -->

# packages/tools/ai-codegen/SpecFetcher → better-effect

Upstream purpose: Loads an OpenAPI document for a provider: over HTTP (failing on non-success status) or from a file, parsed as YAML or JSON depending on the extension. One failure type that names the provider and the source.

Module disposition: platform → `fetch(url, { signal })` or `readFile(path, 'utf8')`, then `parse(text)` from `yaml`; usually nothing at all, because the generator loads `input` itself

Package fate: see package summary (`ai-codegen/Config`): not needed, a mainstream OpenAPI generator replaces the package

## Exports (4)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `SpecFetchError` | class | `not-needed` | Nothing to catch in a build script. Inside an op: `airlock({ classify: (cause) => new SpecFetchFailed({ source, cause }) })((signal) => loadSpec(source, signal))` | Untrusted-input failures become a `NamedError` through `airlock` (C17 convention). `SpecFetchFailed` would be your own class; a build script just throws |
| `SpecFetcher` (interface) | interface | `platform` | `const res = await fetch(url, { signal }); if (!res.ok) throw new Error(url + ': HTTP ' + res.status); const spec = parse(await res.text())`; from disk: `parse(await readFile(path, 'utf8'))` | `parse` from `yaml` reads JSON too, so there is no extension switch. With `@hey-api/openapi-ts` or `openapi-typescript` you pass the URL or path as `input` and skip this step entirely |
| `SpecFetcher` (const) | const | `not-needed` | Nothing: there is no service to look up. If your own script is built from ops, it is a named dep: `deps: { fetch: typeof fetch }` | No service tags (CC-03): a dep is a field in the declared `deps` type. Passing `fetch` as a dep is the standard way to fake HTTP in a test (C22) |
| `layer` | const | `not-needed` | Nothing to provide: `fetch` and `node:fs/promises` are globals and built-ins | No layers (CC-08). Upstream's layer needs its HTTP client and file-system services |

## You already have this

A fetcher service for `fetch`. The name was a hint.

**The runtime already does this (`platform`)** (1)

- `SpecFetcher.SpecFetcher` (interface) → `const res = await fetch(url, { signal }); if (!res.ok) throw new Error(url + ': HTTP ' + res.status); const spec = parse(await res.text())`; from disk: `parse(await readFile(path, 'utf8'))`

**The concept disappears; write this instead (`not-needed`)** (3)

- `SpecFetcher.SpecFetchError` → Nothing to catch in a build script. Inside an op: `airlock({ classify: (cause) => new SpecFetchFailed({ source, cause }) })((signal) => loadSpec(source, signal))`
- `SpecFetcher.SpecFetcher` (const) → Nothing: there is no service to look up. If your own script is built from ops, it is a named dep: `deps: { fetch: typeof fetch }`
- `SpecFetcher.layer` → Nothing to provide: `fetch` and `node:fs/promises` are globals and built-ins

## Use these instead

Nothing to install for fetching: `fetch` and `node:fs/promises`. For parsing and checking the document:

- [`yaml`](https://www.npmjs.com/package/yaml) (ISC): YAML 1.2 parser and serialiser. Fits because: pure function `parse(text)`; YAML is a superset of JSON, so one call reads both kinds of spec file; ISC.
- [`@scalar/openapi-parser`](https://www.npmjs.com/package/@scalar/openapi-parser) (MIT): OpenAPI validation, dereferencing and upgrade (`validate`, `dereference`, `upgrade`). Fits because: optional: check a fetched document before generating from it; pure functions on plain objects, no generated code.
- [`@hey-api/openapi-ts`](https://www.npmjs.com/package/@hey-api/openapi-ts) (MIT): OpenAPI generator: TypeScript types, an SDK of plain async functions over `fetch`, and validators through its `valibot` / `zod` / `arktype` plugins. Fits because: the output is ordinary TypeScript with no runtime of its own; the generated validators implement Standard Schema, so `decode(schema)(json)` works on them; calls take a `signal`; one `openapi-ts.config.ts` covers input, filters, spec patches, header and post-processing.

## Notes and gaps

- Pin what you fetch: generating from a moving URL makes builds irreproducible. Commit the fetched document (or its hash) and regenerate deliberately; upstream does the same by committing the generated files.

---
<!-- file: api/packages/tools/ai-codegen/main.md -->

# packages/tools/ai-codegen/main → better-effect

Upstream purpose: The command-line entry of the AI client generator: a `generate` command (all providers or one, with switches to skip linting and formatting) and a `list` command, wired to the Node services and run as the process main.

Module disposition: tooling → `"codegen": "openapi-ts"` in `package.json` scripts; the generator's own CLI is the command line

Package fate: see package summary (`ai-codegen/Config`): not needed, a mainstream OpenAPI generator replaces the package

## Exports (1)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `run` | const | `tooling` | `"scripts": { "codegen": "openapi-ts" }`, run with `npm run codegen`; one API only: `openapi-ts -f packages/openai/openapi-ts.config.ts`; a bespoke command if you must: `runMain(defineCommand({ meta: { name: 'codegen' }, args: { provider: { type: 'string' } }, run: ({ args }) => generate(args.provider) }))` from `citty` | Flag mapping: `--provider` → a per-package config file or a filter on the array; `--skip-lint` / `--skip-format` → leave them out of `output.postProcess`; `list` → read the config file. No CLI framework in better-effect (C14: `citty` recipe, `runMain` aliased to `runCli`) |

## You already have this

A CLI framework, six services and a runtime to launch what is, in the end, one npm script.

**A mainstream tool does this; what you run or configure instead (`tooling`)** (1)

- `main.run` → `"scripts": { "codegen": "openapi-ts" }`, run with `npm run codegen`; one API only: `openapi-ts -f packages/openai/openapi-ts.config.ts`; a bespoke command if you must: `runMain(defineCommand({ meta: { name: 'codegen' }, args: { provider: { type: 'string' } }, run: ({ args }) => generate(args.provider) }))` from `citty`

## Use these instead

- [`@hey-api/openapi-ts`](https://www.npmjs.com/package/@hey-api/openapi-ts) (MIT): OpenAPI generator: TypeScript types, an SDK of plain async functions over `fetch`, and validators through its `valibot` / `zod` / `arktype` plugins. Fits because: the output is ordinary TypeScript with no runtime of its own; the generated validators implement Standard Schema, so `decode(schema)(json)` works on them; calls take a `signal`; one `openapi-ts.config.ts` covers input, filters, spec patches, header and post-processing.
- [`citty`](https://www.npmjs.com/package/citty) (MIT): small CLI builder (`defineCommand`, `runMain`). Fits because: only if you insist on a bespoke command; the C14 convention (alias `runMain` to `runCli`).

## Notes and gaps

- No gaps: the one export is an entry point, replaced by an npm script. Nothing skipped, nothing deferred.

---
<!-- file: api/packages/tools/ai-docgen/Glob.md -->

# packages/tools/ai-docgen/Glob → better-effect

Upstream purpose: The glob service of upstream's LLM-docs tool: one method that expands patterns to file paths, a failure type that records the pattern, and a layer over the `glob` npm package. The tool around it (not exported) concatenates a directory of Markdown guides into one file for language models, with a watch mode.

Module disposition: platform → `glob` from `node:fs/promises`: `await Array.fromAsync(glob('docs/**/*.md'))`

Package fate: not needed (`@effect/ai-docgen`, private, version 0.0.0): no `@better-effect/*` counterpart. Its job, one Markdown file for language models, is QG-07 (versioned `llms.txt` plus API manifest) in better-effect and is done by the docs site's plugin (`vitepress-plugin-llms` or `starlight-llms-txt`) or by a ten-line script. Which docs toolchain produces it is Q-C38-03 (recorded on `docgen/Configuration#DEFAULT_THEME`).

## Exports (3)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `GlobError` | class | `not-needed` | Nothing to catch in a build script: a rejected `glob` throws with the path. Inside an op: `airlock({ classify: (cause) => new GlobFailed({ pattern, cause }) })(() => Array.fromAsync(glob(pattern)))` | Same answer as `ai-codegen/Glob#GlobError`. No match is an empty array, not a failure |
| `Glob` | class | `platform` | `const files = (await Array.fromAsync(glob('docs/**/*.md', { exclude: ['**/node_modules/**'] }))).toSorted()` | Upstream declares this one as a class-style service; the method is identical to `ai-codegen/Glob`. `glob` from `node:fs/promises` (Node 24+); sort for a stable output file |
| `layer` | const | `not-needed` | Nothing to provide: `import { glob } from 'node:fs/promises'` | No layers (CC-08). Upstream's layer adapts the `glob` npm package (BlueOak-1.0.0, excluded by our licence rule). `tinyglobby` (MIT) is the optional package |

## You already have this

The same glob service as next door, copied into a second package. Two wrappers around a function that Node now ships.

**The runtime already does this (`platform`)** (1)

- `Glob.Glob` → `const files = (await Array.fromAsync(glob('docs/**/*.md', { exclude: ['**/node_modules/**'] }))).toSorted()`

**The concept disappears; write this instead (`not-needed`)** (2)

- `Glob.GlobError` → Nothing to catch in a build script: a rejected `glob` throws with the path. Inside an op: `airlock({ classify: (cause) => new GlobFailed({ pattern, cause }) })(() => Array.fromAsync(glob(pattern)))`
- `Glob.layer` → Nothing to provide: `import { glob } from 'node:fs/promises'`

## Use these instead

Nothing to install for globbing: `glob` from `node:fs/promises`. For the tool's actual job (one file for language models):

- [`vitepress-plugin-llms`](https://www.npmjs.com/package/vitepress-plugin-llms) (MIT): VitePress plugin that writes `llms.txt`, `llms-full.txt` and a Markdown copy of every page at build time. Fits because: the docs site already knows the page order and titles; no separate tool to maintain; serves QG-07.
- [`starlight-llms-txt`](https://www.npmjs.com/package/starlight-llms-txt) (MIT): the same for Astro Starlight sites. Fits because: one line in the Starlight config; serves QG-07.
- [`tinyglobby`](https://www.npmjs.com/package/tinyglobby) (MIT): small glob matcher (`glob`, `globSync`) with ignore patterns. Fits because: optional: only for runtimes without `node:fs/promises` `glob`, or when you want its options; promise API; MIT (upstream wraps the `glob` package, which is BlueOak-licensed and therefore not on our list).

## Notes and gaps

- The whole tool as a script, for a repository without a docs site (erasable TypeScript, runs with `node scripts/llms.ts`): `const files = (await Array.fromAsync(glob('docs/**/*.md'))).toSorted(); const parts = await Promise.all(files.map(async (f) => '<!-- ' + f + ' -->\n' + (await readFile(f, 'utf8')).trim())); await writeFile('llms-full.txt', parts.join('\n\n') + '\n')`. Watch mode is `node --watch-path=docs scripts/llms.ts`; upstream builds it from a file-watch stream with debounce and switch-map.
- The package's `main` module has no exports and is therefore not in the batch inventory; it is covered by this note and by the package fate. Nothing skipped.
- QG-07 asks for a versioned `llms.txt` and an API manifest. The first is this tool's job; the second is the doc model discussed in `api-diff/Model` and `docgen/Domain`. Open: Q-C38-03.

---
<!-- file: api/packages/tools/api-diff/Annotations.md -->

# packages/tools/api-diff/Annotations → better-effect

Upstream purpose: The hand-written half of upstream's migration reference: one annotation per API id (replacement text, a note, an optional example, an "always include" switch), loaded from a directory of YAML files, validated by hand, with duplicate ids rejected.

Module disposition: open → Q-C38-02. Today: the conversion ledger, one JSON line per upstream export (`id`, `kind`, `disposition`, `target`, `reason`), read with `readFile` + `JSON.parse` and checked with a validator

Package fate: not needed (`@effect/api-diff`, private, version 0.0.0): no `@better-effect/*` counterpart and no `@better-effect/api-diff`. The capability is needed (QG-06: API surface diff gate in CI) and comes from mainstream tooling in the better-effect repository: `@microsoft/api-extractor` writes a reviewable API report per package, git shows the difference between two revisions, and `@changesets/cli` records the intended semver bump. Which tool is the gate, and whether a change classifier is wanted, is Q-C38-01. The second half of the tool, the annotation-driven migration document, corresponds to the conversion ledger of this job: Q-C38-02.

## Exports (2)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `MigrationAnnotation` | interface | `open` | Q-C38-02. Today: `type MigrationRow = { id: string; kind: string; disposition: Disposition; target: string; reason: string }`, one line of the conversion ledger; as a schema: `const Row = z.object({ id: z.string(), kind: z.string(), disposition: z.enum(DISPOSITIONS), target: z.string(), reason: z.string() })` | Q-C38-02 (open): source of truth for the Effect → better-effect migration reference. Upstream keeps one hand-written annotation per changed API (`replacement`, `note`, optional `example`, `include`) in YAML, renders its migration document from them and fails a `--check` run when an API has none. The conversion ledger of this job already has that shape for every upstream export (`id`, `kind`, `disposition`, `target`, `reason`), and the reconcile step already fails on a missing row. Is the ledger the published, versioned, machine-readable migration map that (1) the "coming from Effect" docs pages are rendered from and (2) `@better-effect/cli` reads for its mechanical rewrites, or are those two maintained by hand elsewhere? If it is the ledger: is `target` free text, or does a codemod need a structured `rewrite` field next to it? Working assumption: the ledger is the source for the docs pages; `@better-effect/cli` rules are hand-written and cite ledger ids. Field mapping: upstream `replacement` ≈ `target`, `note` ≈ `reason`, `example` is inside `target`, `include` has no counterpart because every export has a row. Valibot spelling; any Standard Schema validator works |
| `loadAnnotations` | const | `platform` | `const rows = (await readFile(file, 'utf8')).split('\n').filter(Boolean).map((line) => z.parse(Row, JSON.parse(line)))`; duplicate ids: `Object.entries(Object.groupBy(rows, (r) => r.id)).filter(([, g]) => g!.length > 1)` | Upstream reads every `.yaml` in a directory in sorted order, checks each value field by field and fails on a duplicate id. JSON Lines needs no parser package; for YAML, `parse` from `yaml`. `readFile` from `node:fs/promises`. A build script lets `z.parse` throw; inside an op it is `decode(Row)(value)` |

## You already have this

An annotation file that says, for each old API, what to write instead. You are currently reading the better-effect edition of exactly that.

**The runtime already does this (`platform`)** (1)

- `Annotations.loadAnnotations` → `const rows = (await readFile(file, 'utf8')).split('\n').filter(Boolean).map((line) => z.parse(Row, JSON.parse(line)))`; duplicate ids: `Object.entries(Object.groupBy(rows, (r) => r.id)).filter(([, g]) => g!.length > 1)`

**Still open; what you write today (`open`)** (1)

- `Annotations.MigrationAnnotation` → Q-C38-02. Today: `type MigrationRow = { id: string; kind: string; disposition: Disposition; target: string; reason: string }`, one line of the conversion ledger; as a schema: `const Row = z.object({ id: z.string(), kind: z.string(), disposition: z.enum(DISPOSITIONS), target: z.string(), reason: z.string() })`

## Use these instead

- [`valibot`](https://www.npmjs.com/package/valibot) (MIT): validator for the rows of a data file (`z.object`, `z.enum`, `z.optional`). Fits because: implements Standard Schema, so `decode(Row)(value)` works inside an op and `z.parse` in a plain script.
- [`yaml`](https://www.npmjs.com/package/yaml) (ISC): YAML 1.2 parser and serialiser. Fits because: only if annotations are kept as YAML; pure `parse(text)`; ISC.

## Notes and gaps

- Q-C38-02 (open): source of truth for the Effect → better-effect migration reference. Upstream keeps one hand-written annotation per changed API (`replacement`, `note`, optional `example`, `include`) in YAML, renders its migration document from them and fails a `--check` run when an API has none. The conversion ledger of this job already has that shape for every upstream export (`id`, `kind`, `disposition`, `target`, `reason`), and the reconcile step already fails on a missing row. Is the ledger the published, versioned, machine-readable migration map that (1) the "coming from Effect" docs pages are rendered from and (2) `@better-effect/cli` reads for its mechanical rewrites, or are those two maintained by hand elsewhere? If it is the ledger: is `target` free text, or does a codemod need a structured `rewrite` field next to it? Working assumption: the ledger is the source for the docs pages; `@better-effect/cli` rules are hand-written and cite ledger ids.
- This row is `open` rather than `tooling` on purpose: whether the ledger is a published artefact, and with which stable fields, is a product decision about `@better-effect/cli` and the docs, not a choice of npm package.
- Package-level view for the reader: upstream's tool does two jobs. Job one, "what changed between two revisions", maps to an API report plus git (modules `ApiDiff`, `Diff`, `Discovery`, `Model`, `Report`, `Snapshot`, `Worktrees`). Job two, "what do I write instead", maps to the conversion ledger (modules `Annotations`, `MigrationDoc`).

---
<!-- file: api/packages/tools/api-diff/ApiDiff.md -->

# packages/tools/api-diff/ApiDiff → better-effect

Upstream purpose: The orchestrator of the tool: resolves two git refs to commits, obtains an API snapshot for each (building each revision in a throwaway worktree, with a cache), computes the diff, and depending on the options writes the snapshots, the diff and a Markdown report to a directory, regenerates the migration document, or lists APIs without annotations and fails.

Module disposition: tooling → `api-extractor run` in CI (fails when the committed report no longer matches) and `api-extractor run --local` to update the report; comparing two revisions is `git diff <base> <head> -- etc/`

Package fate: see package summary (`api-diff/Annotations`): not needed as a package; API Extractor report + git diff + changesets (Q-C38-01), migration reference from the conversion ledger (Q-C38-02)

## Exports (2)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `ApiDiffOptions` | interface | `tooling` | No options object: `git diff origin/main...HEAD -- 'packages/*/etc/*.api.md'` (base and head refs), `api-extractor run --local` (write), `api-extractor run` (check) | Field mapping: `baseRef` / `headRef` → the two sides of `git diff`; `output` → the committed `etc/` folder; `check` → the non-local run; `writeDoc` → see `MigrationDoc` |
| `ApiDiff` | class | `tooling` | `"scripts": { "api:check": "tsc -b && api-extractor run", "api:update": "tsc -b && api-extractor run --local" }`; programmatic: `const result = Extractor.invoke(ExtractorConfig.loadFileAndPrepare('api-extractor.json'), { localBuild: false }); if (!result.succeeded) process.exitCode = 1` | No service tags or class-style services (CC-03, C-07). Upstream: a service with one `run(options)` method and a layer that needs file system, path, worktrees and process services. Because the report is committed with each change, the base revision never has to be rebuilt. `Extractor` / `ExtractorConfig` from `@microsoft/api-extractor`. Gate choice: Q-C38-01 |

## You already have this

Build two worktrees, snapshot both, cache by commit, diff the JSON. Or commit the report and let git do what git does.

**A mainstream tool does this; what you run or configure instead (`tooling`)** (2)

- `ApiDiff.ApiDiffOptions` → No options object: `git diff origin/main...HEAD -- 'packages/*/etc/*.api.md'` (base and head refs), `api-extractor run --local` (write), `api-extractor run` (check)
- `ApiDiff.ApiDiff` → `"scripts": { "api:check": "tsc -b && api-extractor run", "api:update": "tsc -b && api-extractor run --local" }`; programmatic: `const result = Extractor.invoke(ExtractorConfig.loadFileAndPrepare('api-extractor.json'), { localBuild: false }); if (!result.succeeded) process.exitCode = 1`

## Use these instead

- [`@microsoft/api-extractor`](https://www.npmjs.com/package/@microsoft/api-extractor) (MIT): reads a package's `.d.ts` entry point and writes an API report (`.api.md`), a doc model (`.api.json`) and optionally a rolled-up `.d.ts`. Fits because: the report is a text file in the repository, so the "diff" is `git diff` and the gate is `api-extractor run` failing in CI; no bespoke snapshot format to maintain; serves QG-06.
- [`@changesets/cli`](https://www.npmjs.com/package/@changesets/cli) (MIT): per-change markdown files that declare the semver bump and the changelog line. Fits because: the human states intent ("major: removed `foo`"), the API report shows the fact; together they replace a change classifier.
- [`@arethetypeswrong/cli`](https://www.npmjs.com/package/@arethetypeswrong/cli) (MIT): checks that every `exports` entry of the packed tarball resolves to types under each module-resolution mode. Fits because: covers the entry-point side that an API report on one index file does not see (C-06 per-function entry points).

## Notes and gaps

- Q-C38-01 (open): QG-06 promises an "API surface diff gate in CI". Which tool is the gate, and how much does it classify? Candidates: (a) an `@microsoft/api-extractor` report (`etc/<package>.api.md`) committed per package; CI runs `api-extractor run` and fails when the report differs; a reviewer reads the diff and the changeset declares the semver bump; (b) a TypeDoc JSON snapshot per release, compared by a small script; (c) a classifier like upstream's (27 change classes with a confidence, rename and move detection), so that "every breaking change ships a codemod" (QG-06) can be checked mechanically. Sub-question: API Extractor analyses one entry point per run, while C-06 asks for per-function entry points; is one report on the package root index enough (the sub-entries re-export the same symbols, and `publint` / `attw` check the `exports` map), or is it one report per entry point? Working assumption: (a), one report per package on the root index, no classifier.
- Minimal `api-extractor.json` for one package: `{ "mainEntryPointFilePath": "<projectFolder>/dist/index.d.ts", "apiReport": { "enabled": true, "reportFolder": "<projectFolder>/etc/" }, "docModel": { "enabled": true }, "dtsRollup": { "enabled": false } }`.
- Upstream states that its report makes no semantic-versioning claim; it is a review aid. The replacement keeps that split: the report shows facts, the changeset states intent.

---
<!-- file: api/packages/tools/api-diff/Cli.md -->

# packages/tools/api-diff/Cli → better-effect

Upstream purpose: The command definition of the tool: flags for the base ref, the head ref, an output directory, a migration-document path and a check switch, bound to the orchestrator.

Module disposition: tooling → two npm scripts (`api:check`, `api:update`); the flags are those of `api-extractor` and `git diff`

Package fate: see package summary (`api-diff/Annotations`): not needed as a package; API Extractor report + git diff + changesets (Q-C38-01), migration reference from the conversion ledger (Q-C38-02)

## Exports (1)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `cli` | const | `tooling` | `npm run api:check` in CI, `npm run api:update` before committing an intended API change; compare any two refs: `git diff v1.2.0 main -- 'packages/*/etc/*.api.md'` | Flag mapping: `--base-ref` / `--head-ref` → git refs; `--output` → the committed report folder; `--write-doc` and `--check` → the ledger scripts in `MigrationDoc`. No CLI framework in better-effect (C14); if a command is wanted, `citty` |

## You already have this

Five flags and a CLI framework in front of one function. npm scripts were available.

**A mainstream tool does this; what you run or configure instead (`tooling`)** (1)

- `Cli.cli` → `npm run api:check` in CI, `npm run api:update` before committing an intended API change; compare any two refs: `git diff v1.2.0 main -- 'packages/*/etc/*.api.md'`

## Use these instead

- [`@microsoft/api-extractor`](https://www.npmjs.com/package/@microsoft/api-extractor) (MIT): reads a package's `.d.ts` entry point and writes an API report (`.api.md`), a doc model (`.api.json`) and optionally a rolled-up `.d.ts`. Fits because: the report is a text file in the repository, so the "diff" is `git diff` and the gate is `api-extractor run` failing in CI; no bespoke snapshot format to maintain; serves QG-06.
- [`citty`](https://www.npmjs.com/package/citty) (MIT): small CLI builder (`defineCommand`, `runMain`). Fits because: only if the checks become a bespoke command; C14 convention.

## Notes and gaps

- No gaps: one export, replaced by npm scripts. Nothing skipped, nothing deferred.

---
<!-- file: api/packages/tools/api-diff/Diff.md -->

# packages/tools/api-diff/Diff → better-effect

Upstream purpose: The comparison itself: takes two API snapshots and returns a list of classified changes (packages, modules and APIs added or removed, moves and renames, overload, parameter, return-type, generic, member, heritage and documentation changes), each with a confidence, before/after signatures and a flag that separates certain findings from suggested pairings.

Module disposition: open → Q-C38-01. Today: `git diff --exit-code origin/main -- 'packages/*/etc/*.api.md'`; the reviewer classifies the change and the changeset declares the bump

Package fate: see package summary (`api-diff/Annotations`): not needed as a package; API Extractor report + git diff + changesets (Q-C38-01), migration reference from the conversion ledger (Q-C38-02)

## Exports (1)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `diffSnapshots` | const | `open` | Q-C38-01. Today: `git diff --exit-code origin/main -- 'packages/*/etc/*.api.md'` (exit 1 means the public API changed), with the intent written in a changeset: `npx changeset` → "major: `retry` no longer accepts a number" | Q-C38-01 (open): QG-06 promises an "API surface diff gate in CI". Which tool is the gate, and how much does it classify? Candidates: (a) an `@microsoft/api-extractor` report (`etc/<package>.api.md`) committed per package; CI runs `api-extractor run` and fails when the report differs; a reviewer reads the diff and the changeset declares the semver bump; (b) a TypeDoc JSON snapshot per release, compared by a small script; (c) a classifier like upstream's (27 change classes with a confidence, rename and move detection), so that "every breaking change ships a codemod" (QG-06) can be checked mechanically. Sub-question: API Extractor analyses one entry point per run, while C-06 asks for per-function entry points; is one report on the package root index enough (the sub-entries re-export the same symbols, and `publint` / `attw` check the `exports` map), or is it one report per entry point? Working assumption: (a), one report per package on the root index, no classifier. On data instead of text: `const changed = Object.keys(head).filter((id) => base[id] !== head[id])` over two maps from API id to signature string covers "added / removed / changed"; renames and moves need a human or a classifier |

## You already have this

Four hundred lines that guess whether `foo` was renamed to `bar`. The author of the change knew, and a changeset is where they say so.

**Still open; what you write today (`open`)** (1)

- `Diff.diffSnapshots` → Q-C38-01. Today: `git diff --exit-code origin/main -- 'packages/*/etc/*.api.md'` (exit 1 means the public API changed), with the intent written in a changeset: `npx changeset` → "major: `retry` no longer accepts a number"

## Use these instead

- [`@microsoft/api-extractor`](https://www.npmjs.com/package/@microsoft/api-extractor) (MIT): reads a package's `.d.ts` entry point and writes an API report (`.api.md`), a doc model (`.api.json`) and optionally a rolled-up `.d.ts`. Fits because: the report is a text file in the repository, so the "diff" is `git diff` and the gate is `api-extractor run` failing in CI; no bespoke snapshot format to maintain; serves QG-06.
- [`@changesets/cli`](https://www.npmjs.com/package/@changesets/cli) (MIT): per-change markdown files that declare the semver bump and the changelog line. Fits because: the human states intent ("major: removed `foo`"), the API report shows the fact; together they replace a change classifier.
- [`typedoc`](https://www.npmjs.com/package/typedoc) (Apache-2.0): documentation generator; `--json` writes the whole public API as one JSON model. Fits because: the alternative snapshot format (candidate (b) of Q-C38-01); handles several entry points in one run.

## Notes and gaps

- Q-C38-01 (open): QG-06 promises an "API surface diff gate in CI". Which tool is the gate, and how much does it classify? Candidates: (a) an `@microsoft/api-extractor` report (`etc/<package>.api.md`) committed per package; CI runs `api-extractor run` and fails when the report differs; a reviewer reads the diff and the changeset declares the semver bump; (b) a TypeDoc JSON snapshot per release, compared by a small script; (c) a classifier like upstream's (27 change classes with a confidence, rename and move detection), so that "every breaking change ships a codemod" (QG-06) can be checked mechanically. Sub-question: API Extractor analyses one entry point per run, while C-06 asks for per-function entry points; is one report on the package root index enough (the sub-entries re-export the same symbols, and `publint` / `attw` check the `exports` map), or is it one report per entry point? Working assumption: (a), one report per package on the root index, no classifier.
- Why this is `open` and not simply `tooling`: QG-06 also says "every breaking change in any `@better-effect/*` package ships a codemod". A text diff cannot tell breaking from additive. Either a person does (assumption), or better-effect needs a classifier, which would be a new internal tool, not an npm pick. No N-id is proposed until the question is answered.

---
<!-- file: api/packages/tools/api-diff/Discovery.md -->

# packages/tools/api-diff/Discovery → better-effect

Upstream purpose: Finds the public entry points of every package in a checkout: reads each `package.json`, walks its `exports` map, resolves conditions (types first), expands `*` subpath patterns against the built declaration files, and reports the entry points found and the requested modules that are missing.

Module disposition: tooling → the `exports` map read with `JSON.parse`; verified by `attw --pack` and `publint`; API Extractor takes one `mainEntryPointFilePath` per package

Package fate: see package summary (`api-diff/Annotations`): not needed as a package; API Extractor report + git diff + changesets (Q-C38-01), migration reference from the conversion ledger (Q-C38-02)

## Exports (2)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `DiscoveryResult` | interface | `tooling` | `type EntryPoints = { found: { subpath: string; types: string }[]; missing: string[] }`; in practice the output of `npx attw --pack .` and `npx publint` | Upstream: the entry points (package, module, declaration file) and the requested module names that were not found. The two linters report missing or unresolvable entries directly |
| `Discovery` | class | `platform` | `const { name, exports } = JSON.parse(await readFile('package.json', 'utf8')); const entries = Object.entries(exports).map(([subpath, t]) => ({ subpath, types: typeof t === 'string' ? t : t.types ?? t.import ?? t.default }))`; one resolved file: `import.meta.resolve(name + '/retry')` | No service tags or class-style services (CC-03, C-07). Upstream is a service with `discoverEntrypoints(repoRoot, requestedModules?)`. For a package you control, the map is short and explicit (C-06: per-function entry points, no `*` patterns needed); `import.meta.resolve` asks the runtime itself. Whether the API gate runs per entry point or on the root index is the sub-question of Q-C38-01 |

## You already have this

A service that re-implements Node's `exports` resolution to find out what a package exports. Two linters already do, and they also tell you when it is wrong.

**The runtime already does this (`platform`)** (1)

- `Discovery.Discovery` → `const { name, exports } = JSON.parse(await readFile('package.json', 'utf8')); const entries = Object.entries(exports).map(([subpath, t]) => ({ subpath, types: typeof t === 'string' ? t : t.types ?? t.import ?? t.default }))`; one resolved file: `import.meta.resolve(name + '/retry')`

**A mainstream tool does this; what you run or configure instead (`tooling`)** (1)

- `Discovery.DiscoveryResult` → `type EntryPoints = { found: { subpath: string; types: string }[]; missing: string[] }`; in practice the output of `npx attw --pack .` and `npx publint`

## Use these instead

- [`@arethetypeswrong/cli`](https://www.npmjs.com/package/@arethetypeswrong/cli) (MIT): checks that every `exports` entry of the packed tarball resolves to types under each module-resolution mode. Fits because: covers the entry-point side that an API report on one index file does not see (C-06 per-function entry points).
- [`publint`](https://www.npmjs.com/package/publint) (MIT): lints `package.json` `exports`, `files` and module formats of the packed package. Fits because: one command in CI; catches entry points that exist in the map but not in the tarball.
- [`@microsoft/api-extractor`](https://www.npmjs.com/package/@microsoft/api-extractor) (MIT): reads a package's `.d.ts` entry point and writes an API report (`.api.md`), a doc model (`.api.json`) and optionally a rolled-up `.d.ts`. Fits because: the report is a text file in the repository, so the "diff" is `git diff` and the gate is `api-extractor run` failing in CI; no bespoke snapshot format to maintain; serves QG-06.

## Notes and gaps

- Referenced: Q-C38-01 (sub-question on entry points). Nothing skipped, nothing deferred.

---
<!-- file: api/packages/tools/api-diff/Error.md -->

# packages/tools/api-diff/Error → better-effect

Upstream purpose: The tool's general failure: a schema-backed tagged error with a message and an optional cause, plus a type guard for it.

Module disposition: not-needed → a thrown `Error` with `{ cause }` and exit code 1 in a build script; `NamedError` from `@better-effect/core` if the script is written as ops

Package fate: see package summary (`api-diff/Annotations`): not needed as a package; API Extractor report + git diff + changesets (Q-C38-01), migration reference from the conversion ledger (Q-C38-02)

## Exports (2)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `ApiDiffError` | class | `not-needed` | `throw new Error('could not parse ' + file, { cause })`; as a typed failure in an op: `class ApiCheckFailed extends NamedError('ApiCheckFailed')<{ message: string; cause?: unknown }> {}` and `return fail(new ApiCheckFailed({ message }))` | Upstream makes it schema-backed so it can be serialised; a CI tool's failure crosses no process boundary (Q-C11-09 is about failures that do). A build script should throw: nobody recovers from "the annotations file is broken" |
| `isApiDiffError` | const | `not-needed` | `error instanceof ApiCheckFailed`, or after `run`: `if (r.kind === 'failure' && r.error.name === 'ApiCheckFailed') …` | Failures are a declared, flat union keyed by `name`, so the compiler narrows on the tag; a separate guard function per class is not needed |

## You already have this

An error class with a message and a cause, and a guard to recognise it. `Error` has had both fields for a while.

**The concept disappears; write this instead (`not-needed`)** (2)

- `Error.ApiDiffError` → `throw new Error('could not parse ' + file, { cause })`; as a typed failure in an op: `class ApiCheckFailed extends NamedError('ApiCheckFailed')<{ message: string; cause?: unknown }> {}` and `return fail(new ApiCheckFailed({ message }))`
- `Error.isApiDiffError` → `error instanceof ApiCheckFailed`, or after `run`: `if (r.kind === 'failure' && r.error.name === 'ApiCheckFailed') …`

## Use these instead

- Nothing to install: the built-ins named above cover it.

## Notes and gaps

- No gaps. Nothing to install: `Error` with `cause` is ES2022; `NamedError` is `@better-effect/core`.

---
<!-- file: api/packages/tools/api-diff/Json.md -->

# packages/tools/api-diff/Json → better-effect

`jsonText` on this page is the shared JSON-text codec: `z.codec(z.string(), z.json(), { decode: (s, ctx) => { try { return JSON.parse(s) } catch { ctx.issues.push({ code: "invalid_format", format: "json", input: s }); return z.NEVER } }, encode: (v) => JSON.stringify(v) })`, kept in `domain/schemas.ts`. Bad JSON becomes a `ParseError` issue, never a throw (S-schema-09, DL-104).

Upstream purpose: Four JSON helpers used across the tool: parse a JSON string into an unknown value as a fallible effect, serialise with recursively sorted keys so equal values give equal text, hash that text with SHA-256, and pretty-print with a trailing newline.

Module disposition: platform → `JSON.parse`, `JSON.stringify` with a key-sorting replacer, `createHash('sha256')` from `node:crypto`

Package fate: see package summary (`api-diff/Annotations`): not needed as a package; API Extractor report + git diff + changesets (Q-C38-01), migration reference from the conversion ledger (Q-C38-02)

## Exports (4)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `decodeJson` | const | `package` | `decode(jsonText)(text)` from `@better-effect/schema` → `Op<unknown, ParseError>`; with a shape: `decode(z.pipe(jsonText, Row))(text)`; in a plain script: `JSON.parse(text)` | Curried `decode(schema)(input)` (C11 convention; Q-P03-03 (applied in R-B: curried; user to confirm, H1 §6) tracks the two-argument spelling used on some pages). Valibot spelling; any Standard Schema validator works. Malformed JSON is an untrusted-input failure, hence typed |
| `stableJson` | const | `platform` | `const stable = (value: unknown) => JSON.stringify(value, (_key, v) => v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) : v)` | Sorted keys at every depth, arrays in order: the same result as upstream's recursive version. As a package: `stringify` from `safe-stable-stringify` |
| `fingerprint` | const | `platform` | `const fingerprint = (value: unknown) => createHash('sha256').update(stable(value)).digest('hex')` | `createHash` from `node:crypto`. On fetch-only runtimes: `new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(stable(value)))).toHex()`; `toHex` is ES2026 and missing on Node 24, where `Buffer.from(bytes).toString('hex')` is the spelling (C17 note on the runtime floor) |
| `prettyJson` | const | `platform` | `JSON.stringify(value, null, 2) + '\n'` | The trailing newline keeps formatters and `git diff` quiet |

## You already have this

A JSON module for a language whose object notation it is.

**In another `@better-effect/*` package** (1)

- `Json.decodeJson` → `decode(jsonText)(text)` from `@better-effect/schema` → `Op<unknown, ParseError>`; with a shape: `decode(z.pipe(jsonText, Row))(text)`; in a plain script: `JSON.parse(text)`

**The runtime already does this (`platform`)** (3)

- `Json.stableJson` → `const stable = (value: unknown) => JSON.stringify(value, (_key, v) => v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) : v)`
- `Json.fingerprint` → `const fingerprint = (value: unknown) => createHash('sha256').update(stable(value)).digest('hex')`
- `Json.prettyJson` → `JSON.stringify(value, null, 2) + '\n'`

## Use these instead

Nothing to install: `JSON` and `node:crypto` (or Web Crypto). Optional:

- [`safe-stable-stringify`](https://www.npmjs.com/package/safe-stable-stringify) (MIT): deterministic `JSON.stringify` (sorted keys, cycle-safe). Fits because: optional: one import instead of the sorting replacer; zero dependencies.
- [`valibot`](https://www.npmjs.com/package/valibot) (MIT): validator for the rows of a data file (`z.object`, `z.enum`, `z.optional`). Fits because: implements Standard Schema, so `decode(Row)(value)` works inside an op and `z.parse` in a plain script.

## Notes and gaps

- Referenced, not re-asked: Q-P03-03 (applied in R-B: curried; user to confirm, H1 §6) (`decode` call shape, to align at reconciliation). The runtime floor behind the `toHex` remark is a user-owned decision (H1 section 6).

---
<!-- file: api/packages/tools/api-diff/MigrationDoc.md -->

# packages/tools/api-diff/MigrationDoc → better-effect

Upstream purpose: Renders upstream's migration reference: keeps the hand-written import-map sections of the existing document, merges the diff with the annotations into per-module entries (replacement, note, example), lists removed modules, checks the generated Markdown for characters that would break rendering, and reports which changed APIs and removed modules still lack an annotation.

Module disposition: tooling → a short script over the conversion ledger: `Object.groupBy(rows, moduleOf)` → Markdown; the completeness check is the reconcile step that compares the ledger with the upstream inventory (Q-C38-02)

Package fate: see package summary (`api-diff/Annotations`): not needed as a package; API Extractor report + git diff + changesets (Q-C38-01), migration reference from the conversion ledger (Q-C38-02)

## Exports (6)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `extractImportMapSections` | const | `tooling` | Keep hand-written and generated text in separate files and let the docs site include both; if they must share a file: `const kept = doc.slice(doc.indexOf(BEGIN), doc.indexOf(END) + END.length)` with marker comments `<!-- generated:begin -->` / `<!-- generated:end -->` | Upstream cuts the document between known headings ("Import Map" up to the next generated heading) so regeneration does not lose hand edits. Markers are sturdier than heading names |
| `renderMigrationDocument` | const | `tooling` | `const byModule = Object.groupBy(rows, (r) => r.id.slice(0, r.id.lastIndexOf('#'))); const page = Object.entries(byModule).map(([mod, rs]) => '## ' + mod + '\n\n' + rs!.map((r) => '- ' + code(r.id.split('#')[1]) + ' → ' + r.target).join('\n')).join('\n\n')` | Upstream groups entries by module and prints replacement, note and example per API. `code` wraps a name in backticks. The per-module files of this conversion are that output; whether the ledger is their published source is Q-C38-02 |
| `markdownSafetyIssues` | const | `tooling` | Escape on the way in instead of checking on the way out: `const cell = (s: string) => s.replace(/\|/g, '\\|').replace(/\n/g, ' ')`; for a real check, parse it: `fromMarkdown(page)` from `mdast-util-from-markdown` and look for unexpected `html` nodes | Upstream scans line by line for unclosed code fences and code spans and for unescaped `~`, `<`, `*`, `_` outside code. A Markdown parser answers the same question without a hand-written scanner |
| `unannotatedApiIds` | const | `tooling` | `const missing = inventory.filter((id) => !rowIds.has(id)); const byModule = Object.groupBy(missing, (id) => id.slice(0, id.lastIndexOf('#')))` | Upstream returns a map from module to the changed API ids without an annotation. Here "changed" is "every upstream export", so the check is a set difference against the inventory: the mandatory self-check of every conversion batch |
| `unannotatedModuleIds` | const | `tooling` | `const missingModules = modules.filter((m) => !rows.some((r) => r.id === m \|\| r.id.startsWith(m + '#')))` | Upstream: removed modules that have neither a module-level annotation, nor an import-map replacement, nor any per-API annotation. Same rule here: a module is covered by a module row or by at least one export row (or a `#*` rule row) |
| `renderMissingAnnotations` | const | `tooling` | `console.log(Object.entries(byModule).map(([mod, ids]) => mod + '\n' + ids!.map((id) => '  - ' + id).join('\n')).join('\n')); process.exitCode = missing.length ? 1 : 0` | Upstream prints the missing ids grouped by module, or an "all covered" line, and the CLI exits non-zero when anything is missing. "No silent skips" is the same rule, enforced the same way |

## You already have this

A renderer, a Markdown sanitiser and a completeness check for a migration guide. The guide you are reading was produced by the same three steps, minus the classes.

**A mainstream tool does this; what you run or configure instead (`tooling`)** (6)

- `MigrationDoc.extractImportMapSections` → Keep hand-written and generated text in separate files and let the docs site include both; if they must share a file: `const kept = doc.slice(doc.indexOf(BEGIN), doc.indexOf(END) + END.length)` with marker comments `<!-- generated:begin -->` / `<!-- generated:end -->`
- `MigrationDoc.renderMigrationDocument` → `const byModule = Object.groupBy(rows, (r) => r.id.slice(0, r.id.lastIndexOf('#'))); const page = Object.entries(byModule).map(([mod, rs]) => '## ' + mod + '\n\n' + rs!.map((r) => '- ' + code(r.id.split('#')[1]) + ' → ' + r.target).join('\n')).join('\n\n')`
- `MigrationDoc.markdownSafetyIssues` → Escape on the way in instead of checking on the way out: `const cell = (s: string) => s.replace(/\|/g, '\\|').replace(/\n/g, ' ')`; for a real check, parse it: `fromMarkdown(page)` from `mdast-util-from-markdown` and look for unexpected `html` nodes
- `MigrationDoc.unannotatedApiIds` → `const missing = inventory.filter((id) => !rowIds.has(id)); const byModule = Object.groupBy(missing, (id) => id.slice(0, id.lastIndexOf('#')))`
- `MigrationDoc.unannotatedModuleIds` → `const missingModules = modules.filter((m) => !rows.some((r) => r.id === m || r.id.startsWith(m + '#')))`
- `MigrationDoc.renderMissingAnnotations` → `console.log(Object.entries(byModule).map(([mod, ids]) => mod + '\n' + ids!.map((id) => '  - ' + id).join('\n')).join('\n')); process.exitCode = missing.length ? 1 : 0`

## Use these instead

- [`mdast-util-from-markdown`](https://www.npmjs.com/package/mdast-util-from-markdown) (MIT): CommonMark parser that returns a plain syntax tree. Fits because: optional: checks generated Markdown structurally (unclosed fences, stray HTML) instead of with regular expressions; pure function, no plugin system needed.
- [`valibot`](https://www.npmjs.com/package/valibot) (MIT): validator for the rows of a data file (`z.object`, `z.enum`, `z.optional`). Fits because: implements Standard Schema, so `decode(Row)(value)` works inside an op and `z.parse` in a plain script.

## Notes and gaps

- Q-C38-02 (open): source of truth for the Effect → better-effect migration reference. Upstream keeps one hand-written annotation per changed API (`replacement`, `note`, optional `example`, `include`) in YAML, renders its migration document from them and fails a `--check` run when an API has none. The conversion ledger of this job already has that shape for every upstream export (`id`, `kind`, `disposition`, `target`, `reason`), and the reconcile step already fails on a missing row. Is the ledger the published, versioned, machine-readable migration map that (1) the "coming from Effect" docs pages are rendered from and (2) `@better-effect/cli` reads for its mechanical rewrites, or are those two maintained by hand elsewhere? If it is the ledger: is `target` free text, or does a codemod need a structured `rewrite` field next to it? Working assumption: the ledger is the source for the docs pages; `@better-effect/cli` rules are hand-written and cite ledger ids.
- Nothing here becomes a `@better-effect/*` export. If Q-C38-02 is answered with "the ledger is published", the render and check scripts become part of the docs build of the better-effect repository (tooling), still not a package.

---
<!-- file: api/packages/tools/api-diff/Model.md -->

# packages/tools/api-diff/Model → better-effect

Upstream purpose: The data model of the tool: API buckets (type or value), source locations, documentation tags, a structural model of types, declarations, type parameters and parameters, import routes, API entities with a fingerprint and display signature, entry points, compiler diagnostics, the snapshot of one revision, the list of change classes, a classified change, and the diff of two snapshots.

Module disposition: tooling → the doc model your API tool already writes: `.api.json` from API Extractor (read with `@microsoft/api-extractor-model`) or `typedoc --json` (`JSONOutput.*` types)

Package fate: see package summary (`api-diff/Annotations`): not needed as a package; API Extractor report + git diff + changesets (Q-C38-01), migration reference from the conversion ledger (Q-C38-02)

## Exports (18)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Bucket` (const) | const | `platform` | `const Bucket = z.enum(['type', 'value'])` | Upstream: a literal-union schema. Valibot spelling; any Standard Schema validator works. With API Extractor the distinction is `ApiItemKind` (interface and type alias vs function, variable and class) |
| `Bucket` (type) | type | `platform` | `type Bucket = 'type' \| 'value'` | A string-literal union. `z.output<typeof Bucket>` if you keep the schema |
| `SourceLocation` (const) | const | `platform` | `const SourceLocation = z.object({ file: z.string(), line: z.number(), column: z.number() })` | A small struct schema. Ready-made: `JSONOutput.SourceReference` (`fileName`, `line`, `character`, `url`) in TypeDoc JSON, `item.sourceLocation.fileUrlPath` in the API Extractor model |
| `SourceLocation` (type) | type | `platform` | `type SourceLocation = z.output<typeof SourceLocation>` | Derived from the schema, or written by hand: three fields |
| `Documentation` | interface | `tooling` | `item.tsdocComment` (`ApiDocumentedItem` in `@microsoft/api-extractor-model`) or `JSONOutput.Comment` (`summary`, `blockTags`) from TypeDoc | Upstream keeps summary, `@deprecated`, `@since`, `@category` and a stability value. Both doc models keep every tag; release stage is a first-class `ReleaseTag` (`@alpha`, `@beta`, `@public`, `@internal`) in API Extractor |
| `TypeModel` | interface | `tooling` | `JSONOutput.SomeType` from TypeDoc (a union of `intrinsic`, `reference`, `union`, `reflection`, …), or `Excerpt` tokens in the API Extractor model | Upstream: a recursive `{ kind, … }` tree for types. TypeDoc's is the same idea with documented members; API Extractor keeps the printed text plus reference tokens, which is enough for a diff |
| `DeclarationModel` | interface | `tooling` | `JSONOutput.DeclarationReflection` (TypeDoc) or `ApiDeclaredItem` and its subclasses `ApiFunction`, `ApiInterface`, `ApiClass`, `ApiVariable`, `ApiTypeAlias` (API Extractor model) | Upstream: kind, name, type parameters, parameters, return type, members, overloads, heritage, modifiers |
| `TypeParameterModel` | interface | `tooling` | `JSONOutput.TypeParameterReflection` or `TypeParameter` (`name`, `constraintExcerpt`, `defaultTypeExcerpt`) | Name, constraint and default |
| `ParameterModel` | interface | `tooling` | `JSONOutput.ParameterReflection` or `Parameter` (`name`, `parameterTypeExcerpt`, `isOptional`) | Name, type, optional and rest flags |
| `ImportRoute` | interface | `tooling` | `item.canonicalReference.toString()` in the API Extractor model, e.g. `@better-effect/core!retry:function(1)` | Upstream records every `module` + `path` under which an API can be imported (barrel and deep import). With per-function entry points (C-06) there are two routes at most: the root index and the function's own entry |
| `ApiEntity` | interface | `tooling` | `ApiItem` (`displayName`, `kind`, `canonicalReference`, `excerpt.text`, `tsdocComment`) from `@microsoft/api-extractor-model` | Upstream: id, package, module, path, bucket, declaration kind, import routes, declarations, display signature, fingerprint, documentation and source. A fingerprint is `fingerprint(item.excerpt.text)` (see `Json`) if you want one |
| `Entrypoint` | interface | `tooling` | `ApiEntryPoint` in the model; in config: `"mainEntryPointFilePath": "<projectFolder>/dist/index.d.ts"` | Package name, module and declaration file. API Extractor: one entry point per run (sub-question of Q-C38-01); TypeDoc: `entryPoints: ['src/index.ts', 'src/retry.ts']` |
| `SnapshotDiagnostic` (const) | const | `platform` | `const Diagnostic = z.object({ file: z.optional(z.string()), line: z.optional(z.number()), code: z.number(), message: z.string() })` | A struct schema for compiler diagnostics found while snapshotting. With API Extractor these are console messages (`ae-forgotten-export`, `ae-missing-release-tag`, TypeScript errors) configured under `messages` in `api-extractor.json` |
| `SnapshotDiagnostic` (type) | type | `platform` | `type Diagnostic = z.output<typeof Diagnostic>`; from the compiler directly: `ts.Diagnostic` | Derived type |
| `ApiSnapshot` | interface | `tooling` | The file `etc/core.api.md` (for people and git) and `temp/core.api.json` (for programs): `const pkg = new ApiModel().loadPackage('temp/core.api.json')` | Upstream: format version, compiler version, ref, commit, packages, entry points, entities and diagnostics. The report records the API; git records the ref and commit |
| `ChangeClassification` | type | `open` | Q-C38-01. Today: three words in a changeset, `major` / `minor` / `patch`, chosen by the author; if you want the union: `type Change = 'added' \| 'removed' \| 'changed'` from a keyed comparison | Upstream distinguishes 27 classes (added, removed, moved, renamed, overload, parameter, return type, generic, member, heritage, union, intersection, documentation, structural). Whether better-effect needs a mechanical classifier to back "every breaking change ships a codemod" (QG-06) is Q-C38-01, candidate (c) |
| `ApiChange` | interface | `tooling` | One hunk of `git diff -- etc/core.api.md`, plus the changeset that explains it | Upstream: id, classification, confidence, before and after signatures, source locations, review notes, and a flag for "certain" vs "suggested". A reviewed text hunk carries before and after; the explanation is prose in the changeset |
| `ApiDiff` | interface | `tooling` | `git diff v1.2.0 main -- 'packages/*/etc/*.api.md'` | Upstream: the two refs with their commits and the list of changes. Same name as the service class in `ApiDiff`; this one is the data |

## You already have this

Eighteen types to describe TypeScript declarations as JSON. Two widely used tools each ship such a model, with readers.

**The runtime already does this (`platform`)** (6)

- `Model.Bucket` (const) → `const Bucket = z.enum(['type', 'value'])`
- `Model.Bucket` (type) → `type Bucket = 'type' | 'value'`
- `Model.SourceLocation` (const) → `const SourceLocation = z.object({ file: z.string(), line: z.number(), column: z.number() })`
- `Model.SourceLocation` (type) → `type SourceLocation = z.output<typeof SourceLocation>`
- `Model.SnapshotDiagnostic` (const) → `const Diagnostic = z.object({ file: z.optional(z.string()), line: z.optional(z.number()), code: z.number(), message: z.string() })`
- `Model.SnapshotDiagnostic` (type) → `type Diagnostic = z.output<typeof Diagnostic>`; from the compiler directly: `ts.Diagnostic`

**A mainstream tool does this; what you run or configure instead (`tooling`)** (11)

- `Model.Documentation` → `item.tsdocComment` (`ApiDocumentedItem` in `@microsoft/api-extractor-model`) or `JSONOutput.Comment` (`summary`, `blockTags`) from TypeDoc
- `Model.TypeModel` → `JSONOutput.SomeType` from TypeDoc (a union of `intrinsic`, `reference`, `union`, `reflection`, …), or `Excerpt` tokens in the API Extractor model
- `Model.DeclarationModel` → `JSONOutput.DeclarationReflection` (TypeDoc) or `ApiDeclaredItem` and its subclasses `ApiFunction`, `ApiInterface`, `ApiClass`, `ApiVariable`, `ApiTypeAlias` (API Extractor model)
- `Model.TypeParameterModel` → `JSONOutput.TypeParameterReflection` or `TypeParameter` (`name`, `constraintExcerpt`, `defaultTypeExcerpt`)
- `Model.ParameterModel` → `JSONOutput.ParameterReflection` or `Parameter` (`name`, `parameterTypeExcerpt`, `isOptional`)
- `Model.ImportRoute` → `item.canonicalReference.toString()` in the API Extractor model, e.g. `@better-effect/core!retry:function(1)`
- `Model.ApiEntity` → `ApiItem` (`displayName`, `kind`, `canonicalReference`, `excerpt.text`, `tsdocComment`) from `@microsoft/api-extractor-model`
- `Model.Entrypoint` → `ApiEntryPoint` in the model; in config: `"mainEntryPointFilePath": "<projectFolder>/dist/index.d.ts"`
- `Model.ApiSnapshot` → The file `etc/core.api.md` (for people and git) and `temp/core.api.json` (for programs): `const pkg = new ApiModel().loadPackage('temp/core.api.json')`
- `Model.ApiChange` → One hunk of `git diff -- etc/core.api.md`, plus the changeset that explains it
- `Model.ApiDiff` → `git diff v1.2.0 main -- 'packages/*/etc/*.api.md'`

**Still open; what you write today (`open`)** (1)

- `Model.ChangeClassification` → Q-C38-01. Today: three words in a changeset, `major` / `minor` / `patch`, chosen by the author; if you want the union: `type Change = 'added' | 'removed' | 'changed'` from a keyed comparison

## Use these instead

- [`@microsoft/api-extractor-model`](https://www.npmjs.com/package/@microsoft/api-extractor-model) (MIT): typed reader for `.api.json` doc models (`ApiModel`, `ApiPackage`, `ApiItem`, `Excerpt`). Fits because: plain classes over a JSON file; the ready-made answer to "I want the API as data"; also a candidate for the QG-07 API manifest.
- [`typedoc`](https://www.npmjs.com/package/typedoc) (Apache-2.0): documentation generator; `--json` writes the whole public API as one JSON model. Fits because: the alternative snapshot format (candidate (b) of Q-C38-01); handles several entry points in one run.
- [`valibot`](https://www.npmjs.com/package/valibot) (MIT): validator for the rows of a data file (`z.object`, `z.enum`, `z.optional`). Fits because: implements Standard Schema, so `decode(Row)(value)` works inside an op and `z.parse` in a plain script.

## Notes and gaps

- One row is `open` (`ChangeClassification`, Q-C38-01); the rest have a direct counterpart in an existing doc model. The three schema-backed exports (`Bucket`, `SourceLocation`, `SnapshotDiagnostic`) are shown in real valibot spelling.
- QG-07 (API manifest for language models) can reuse the same file: `.api.json` or TypeDoc JSON. Recorded under Q-C38-03 (`docgen/Configuration`), not decided here.

---
<!-- file: api/packages/tools/api-diff/Report.md -->

# packages/tools/api-diff/Report → better-effect

Upstream purpose: Renders the diff as a Markdown review report: totals per change class and per module, then the certain changes and the suggested pairings with before and after signatures.

Module disposition: tooling → the API report itself (`etc/<package>.api.md`) viewed as a pull-request diff; totals with `git diff --stat`

Package fate: see package summary (`api-diff/Annotations`): not needed as a package; API Extractor report + git diff + changesets (Q-C38-01), migration reference from the conversion ledger (Q-C38-02)

## Exports (1)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `renderMarkdownReport` | const | `tooling` | `git diff --stat origin/main -- 'packages/*/etc/*.api.md'` for the summary; the hunks in the pull request for the detail; if you render your own: `Object.entries(Object.groupBy(changes, (c) => c.kind)).map(([kind, cs]) => '- ' + kind + ': ' + cs!.length).join('\n')` | The API report is already Markdown with one fenced TypeScript block, so the hosting platform shows a readable before/after without a renderer |

## You already have this

A Markdown report about a JSON diff of two JSON snapshots of some `.d.ts` files. The pull request already renders diffs.

**A mainstream tool does this; what you run or configure instead (`tooling`)** (1)

- `Report.renderMarkdownReport` → `git diff --stat origin/main -- 'packages/*/etc/*.api.md'` for the summary; the hunks in the pull request for the detail; if you render your own: `Object.entries(Object.groupBy(changes, (c) => c.kind)).map(([kind, cs]) => '- ' + kind + ': ' + cs!.length).join('\n')`

## Use these instead

- [`@microsoft/api-extractor`](https://www.npmjs.com/package/@microsoft/api-extractor) (MIT): reads a package's `.d.ts` entry point and writes an API report (`.api.md`), a doc model (`.api.json`) and optionally a rolled-up `.d.ts`. Fits because: the report is a text file in the repository, so the "diff" is `git diff` and the gate is `api-extractor run` failing in CI; no bespoke snapshot format to maintain; serves QG-06.

## Notes and gaps

- No gaps: one export, replaced by a committed report and the review UI. Nothing skipped, nothing deferred.

---
<!-- file: api/packages/tools/api-diff/Snapshot.md -->

# packages/tools/api-diff/Snapshot → better-effect

Upstream purpose: Builds the API snapshot of one checkout with the TypeScript compiler API: walks the declaration files of every public entry point, serialises each exported declaration and its types into the model, collects documentation tags and diagnostics, and computes fingerprints. Also the cache key of a snapshot (commit, compiler version, extractor generation, module filter) and a failure type that carries diagnostics.

Module disposition: tooling → `api-extractor run` (report + `.api.json`), or `typedoc --json api.json`

Package fate: see package summary (`api-diff/Annotations`): not needed as a package; API Extractor report + git diff + changesets (Q-C38-01), migration reference from the conversion ledger (Q-C38-02)

## Exports (6)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `serializeType` | const | `tooling` | `item.excerpt.text` from the API Extractor model, or `JSONOutput.SomeType` from TypeDoc; by hand with the compiler: `checker.typeToString(type, node, ts.TypeFormatFlags.NoTruncation)` | Upstream converts a type node into its own structural tree, normalising type-parameter names so renamed generics compare equal. If text is enough, `typeToString` is one call |
| `ExtractSnapshotOptions` | interface | `tooling` | `api-extractor.json`: `{ "mainEntryPointFilePath": "<projectFolder>/dist/index.d.ts", "apiReport": { "enabled": true }, "docModel": { "enabled": true } }` | Upstream: repository root, ref, commit and an optional module filter. Ref and commit are git's business; the filter is the entry point you name |
| `SnapshotExtractionError` | class | `not-needed` | Nothing to catch: `api-extractor run` prints the diagnostics and exits non-zero; programmatic: `if (!result.succeeded) throw new Error(result.errorCount + ' API errors')` | Upstream: a schema-backed failure with a message and the diagnostics list. The tool's own output is the list |
| `isSnapshotExtractionError` | const | `not-needed` | `result.succeeded` on the `ExtractorResult` | A guard for the class above; with a result object there is nothing to guard |
| `snapshotCacheKey` | const | `not-needed` | Nothing to cache: the report is committed, so the base side is read from git. If you do cache build output: `fingerprint([sha, ts.version, entryPoints])` (see `Json`) | Upstream hashes the commit, the compiler version, extractor-generation markers and the sorted module filter, so snapshots are reused across runs |
| `Snapshotter` | class | `tooling` | `const result = Extractor.invoke(ExtractorConfig.loadFileAndPrepare('api-extractor.json'), { localBuild: true })`; TypeDoc route: `npx typedoc --json api.json --entryPoints src/index.ts` | No service tags or class-style services (CC-03, C-07). Upstream: a service with `extract(options)` that returns the snapshot or fails with diagnostics. `localBuild: true` rewrites the report; `false` (CI) fails when it would change (`result.apiReportChanged`) |

## You already have this

Nine hundred lines of compiler-API traversal to print declarations in a stable order. That is the product description of API Extractor.

**The concept disappears; write this instead (`not-needed`)** (3)

- `Snapshot.SnapshotExtractionError` → Nothing to catch: `api-extractor run` prints the diagnostics and exits non-zero; programmatic: `if (!result.succeeded) throw new Error(result.errorCount + ' API errors')`
- `Snapshot.isSnapshotExtractionError` → `result.succeeded` on the `ExtractorResult`
- `Snapshot.snapshotCacheKey` → Nothing to cache: the report is committed, so the base side is read from git. If you do cache build output: `fingerprint([sha, ts.version, entryPoints])` (see `Json`)

**A mainstream tool does this; what you run or configure instead (`tooling`)** (3)

- `Snapshot.serializeType` → `item.excerpt.text` from the API Extractor model, or `JSONOutput.SomeType` from TypeDoc; by hand with the compiler: `checker.typeToString(type, node, ts.TypeFormatFlags.NoTruncation)`
- `Snapshot.ExtractSnapshotOptions` → `api-extractor.json`: `{ "mainEntryPointFilePath": "<projectFolder>/dist/index.d.ts", "apiReport": { "enabled": true }, "docModel": { "enabled": true } }`
- `Snapshot.Snapshotter` → `const result = Extractor.invoke(ExtractorConfig.loadFileAndPrepare('api-extractor.json'), { localBuild: true })`; TypeDoc route: `npx typedoc --json api.json --entryPoints src/index.ts`

## Use these instead

- [`@microsoft/api-extractor`](https://www.npmjs.com/package/@microsoft/api-extractor) (MIT): reads a package's `.d.ts` entry point and writes an API report (`.api.md`), a doc model (`.api.json`) and optionally a rolled-up `.d.ts`. Fits because: the report is a text file in the repository, so the "diff" is `git diff` and the gate is `api-extractor run` failing in CI; no bespoke snapshot format to maintain; serves QG-06.
- [`@microsoft/api-extractor-model`](https://www.npmjs.com/package/@microsoft/api-extractor-model) (MIT): typed reader for `.api.json` doc models (`ApiModel`, `ApiPackage`, `ApiItem`, `Excerpt`). Fits because: plain classes over a JSON file; the ready-made answer to "I want the API as data"; also a candidate for the QG-07 API manifest.
- [`typedoc`](https://www.npmjs.com/package/typedoc) (Apache-2.0): documentation generator; `--json` writes the whole public API as one JSON model. Fits because: the alternative snapshot format (candidate (b) of Q-C38-01); handles several entry points in one run.

## Notes and gaps

- Upstream warns that snapshots from different extractor generations must not be compared. A committed report has the same property with less ceremony: upgrading API Extractor shows up as a report diff in the upgrade pull request.
- Referenced: Q-C38-01 (which tool, and one report per package or per entry point).

---
<!-- file: api/packages/tools/api-diff/Worktrees.md -->

# packages/tools/api-diff/Worktrees → better-effect

Upstream purpose: Git and build plumbing: resolves a ref to a commit, and for a commit without a cached snapshot creates a detached throwaway worktree, forces internal-stripping in its TypeScript config, installs dependencies, runs the build, extracts the snapshot, stores it in the cache and removes the worktree.

Module disposition: platform → `git rev-parse` and `git worktree add --detach` through `execFile` from `node:child_process`; usually not needed, because a committed API report means no old revision has to be rebuilt

Package fate: see package summary (`api-diff/Annotations`): not needed as a package; API Extractor report + git diff + changesets (Q-C38-01), migration reference from the conversion ledger (Q-C38-02)

## Exports (2)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `PrepareSnapshotOptions` | interface | `not-needed` | No options: the base report is `git show origin/main:packages/core/etc/core.api.md` | Upstream: repository root, cache and worktree roots, a "base" or "head" label, ref, commit and module filter, all needed only because old revisions are rebuilt on demand |
| `Worktrees` | class | `platform` | `const run = promisify(execFile); const sha = (await run('git', ['rev-parse', '--verify', ref + '^{commit}'])).stdout.trim(); await run('git', ['worktree', 'add', '--detach', dir, sha]); try { await run('npm', ['ci', '--ignore-scripts'], { cwd: dir }); await run('npm', ['run', 'build'], { cwd: dir }) } finally { await run('git', ['worktree', 'remove', '--force', dir]) }` | No service tags or class-style services (CC-03, C-07). Upstream: `resolveRef` and `prepareSnapshot` on a service that needs file system, path, snapshotter and process services. Argument arrays, never shell strings (C30). `try` / `finally` is the cleanup; inside an op the same with `await using` and the op's `signal` passed to `execFile`. `--ignore-scripts` matters: you are building a revision you may not trust |

## You already have this

Check out the past, install it, build it, measure it, delete it. Or have the past leave a note in the repository.

**The runtime already does this (`platform`)** (1)

- `Worktrees.Worktrees` → `const run = promisify(execFile); const sha = (await run('git', ['rev-parse', '--verify', ref + '^{commit}'])).stdout.trim(); await run('git', ['worktree', 'add', '--detach', dir, sha]); try { await run('npm', ['ci', '--ignore-scripts'], { cwd: dir }); await run('npm', ['run', 'build'], { cwd: dir }) } finally { await run('git', ['worktree', 'remove', '--force', dir]) }`

**The concept disappears; write this instead (`not-needed`)** (1)

- `Worktrees.PrepareSnapshotOptions` → No options: the base report is `git show origin/main:packages/core/etc/core.api.md`

## Use these instead

Nothing to install: `node:child_process` and git. Optional:

- [`tinyexec`](https://www.npmjs.com/package/tinyexec) (MIT): minimal process runner with a promise API. Fits because: optional sugar over `execFile` for the `git` calls; takes an `AbortSignal`.
- [`simple-git`](https://www.npmjs.com/package/simple-git) (MIT): promise wrapper around the git CLI (`revparse`, `raw(['worktree', 'add', …])`, `diff`). Fits because: optional: typed helpers instead of argument arrays; takes an `AbortSignal` through its `abort` plugin.

## Notes and gaps

- Referenced, not re-asked: Q-C30-01 (process helper in the process-main recipe (`airlocks/main.ts`) vs the `execFile` recipe). Working assumption: recipe.
- Upstream forces `stripInternal` in the old revision before building, so that `@internal` declarations do not count as public API. API Extractor does this by release tag: items marked `@internal` are left out of the public report without touching the build.

---
<!-- file: api/packages/tools/bundle/Cli.md -->

# packages/tools/bundle/Cli → better-effect

Upstream purpose: The command tree of upstream's private bundle-size tool: one root command with five subcommands. Two compare fixture bundle sizes against a base checkout (all fixtures, or only explicitly named files), two write bundle visualisations (all fixtures, or named files), and one prints a size report for named files.

Module disposition: open → Q-C38-03. Today: `"scripts": { "size": "size-limit", "size:why": "size-limit --why" }` with budgets in `.size-limit.json`

Package fate: not needed (`@effect/bundle`, private, version 0.0.0): no `@better-effect/*` counterpart and no `@better-effect/bundle`. The capability is needed (QG-08 footprint budget, C-06 tree-shaking), and mainstream tooling provides it from the better-effect repository: `size-limit` measures minified and gzipped fixtures against budgets, `esbuild` or `rollup` does the bundling, and a treemap comes from `size-limit --why` or `rollup-plugin-visualizer`. Which tool is the gate and which fixtures are budgeted is Q-C38-03.

## Exports (1)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `cli` | const | `open` | Q-C38-03. Today: `npm run size` (check budgets, exits 1 when one is exceeded), `npm run size -- --json > head.json` (data), `npm run size:why` (treemap). Subcommand mapping: `report <files>` → `size-limit --json` over those entries; `visualize` / `visualize-selected` → `size-limit --why`, or `rollup-plugin-visualizer` with `template: 'raw-data'`; `compare` / `compare-selected` → run the same command in a base checkout (`git worktree add --detach ../base origin/main`) and diff the two JSON files with a script | Q-C38-03 (open): QG-08 sets a footprint budget (core at most 3 kB min+gz, per-function entry points under C-06) but G2 names no tool that measures it. Which tool is the gate? Candidates: (a) `size-limit` with the esbuild preset, one entry per fixture file in `.size-limit.json`, CI fails when a budget is exceeded, `--json` output compared against the base branch by a short script; (b) a bespoke script of about 40 lines: bundle each fixture with `esbuild` (`bundle: true, minify: true, write: false`) and measure with `gzipSync` from `node:zlib`; (c) keep a Rollup-based measurement like upstream. Sub-question: which fixtures are budgeted, one per `@better-effect/*` function (tree-shaking proof for C-06) or a handful of representative programs (an op with retry, a cache, a stream)? Working assumption: (a), representative fixtures plus one fixture per package entry, hard budget only on `@better-effect/core`. Upstream builds the base revision in a throwaway checkout and measures every fixture twice; a committed budget makes the base build unnecessary for the pass/fail question and keeps the base build only for the "how much did it change" comment. No CLI framework in better-effect (CLI is a recipe with citty, Q-C14-01); if a command is wanted, `citty` |

## You already have this

Five subcommands to answer "did it get bigger?". The answer is a number and a budget.

**Still open; what you write today (`open`)** (1)

- `Cli.cli` → Q-C38-03. Today: `npm run size` (check budgets, exits 1 when one is exceeded), `npm run size -- --json > head.json` (data), `npm run size:why` (treemap). Subcommand mapping: `report <files>` → `size-limit --json` over those entries; `visualize` / `visualize-selected` → `size-limit --why`, or `rollup-plugin-visualizer` with `template: 'raw-data'`; `compare` / `compare-selected` → run the same command in a base checkout (`git worktree add --detach ../base origin/main`) and diff the two JSON files with a script

## Use these instead

- [`size-limit`](https://www.npmjs.com/package/size-limit) (MIT): checks the minified, gzipped size of entry files against budgets declared in `.size-limit.json` and fails CI when one is exceeded. Fits because: one config file and one command for the QG-08 budget; `--json` gives data to compare against the base branch; no bespoke measuring code to maintain.
- [`@size-limit/preset-small-lib`](https://www.npmjs.com/package/@size-limit/preset-small-lib) (MIT): size-limit plugin set (esbuild bundling plus file measurement) meant for libraries. Fits because: the right preset for a library with no framework; bundles TypeScript entries without a Rollup config.
- [`citty`](https://www.npmjs.com/package/citty) (MIT): small CLI builder (`defineCommand`, `runMain`). Fits because: only if the checks become a bespoke command with subcommands; CLI recipe convention, Q-C14-01.

## Notes and gaps

- Q-C38-03 (open): QG-08 sets a footprint budget (core at most 3 kB min+gz, per-function entry points under C-06) but G2 names no tool that measures it. Which tool is the gate? Candidates: (a) `size-limit` with the esbuild preset, one entry per fixture file in `.size-limit.json`, CI fails when a budget is exceeded, `--json` output compared against the base branch by a short script; (b) a bespoke script of about 40 lines: bundle each fixture with `esbuild` (`bundle: true, minify: true, write: false`) and measure with `gzipSync` from `node:zlib`; (c) keep a Rollup-based measurement like upstream. Sub-question: which fixtures are budgeted, one per `@better-effect/*` function (tree-shaking proof for C-06) or a handful of representative programs (an op with retry, a cache, a stream)? Working assumption: (a), representative fixtures plus one fixture per package entry, hard budget only on `@better-effect/core`.
- This row is `open` rather than `tooling` on purpose: which tool is the QG-08 gate and which fixtures carry a budget is a quality-goal decision, not a choice of npm package.
- Package-level view for the reader: upstream's tool does three jobs. Find the fixtures (`Fixtures`), bundle and gzip each one (`Rollup`, `Plugins`), and report or visualise the result (`Reporter`, `Cli`). `size-limit` does all three; each module page shows the line-by-line mapping.

---
<!-- file: api/packages/tools/bundle/Fixtures.md -->

# packages/tools/bundle/Fixtures → better-effect

Upstream purpose: A service that lists the TypeScript fixture files (small programs, one per feature) whose bundled size is tracked, and returns them in a stable sorted order.

Module disposition: platform → `const fixtures = (await Array.fromAsync(glob('fixtures/*.ts'))).toSorted()` or one `path` entry per fixture in `.size-limit.json`

Package fate: see package summary (`bundle/Cli`): not needed as a package; `size-limit` (or a short `esbuild` + `gzipSync` script) gates QG-08, Q-C38-03

## Exports (1)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Fixtures` | class | `platform` | `import { glob } from 'node:fs/promises'`; `const fixtures = (await Array.fromAsync(glob('fixtures/*.ts', { cwd }))).toSorted()`; with `size-limit` the list is the `.size-limit.json` array itself: `[{ "path": "fixtures/basic.ts", "limit": "3 kB" }]` | No service tag or layer (CC-03, C-07). Upstream resolves the file system and path services, globs the fixture directory and sorts by path. `toSorted()` needs Node 20 or newer (the Node runtime floor is Node ≥ 24 (DL-36)); `glob` from `node:fs/promises` needs a recent Node, otherwise `tinyglobby` |

## You already have this

A service whose job is `ls fixtures | sort`.

**The runtime already does this (`platform`)** (1)

- `Fixtures.Fixtures` → `import { glob } from 'node:fs/promises'`; `const fixtures = (await Array.fromAsync(glob('fixtures/*.ts', { cwd }))).toSorted()`; with `size-limit` the list is the `.size-limit.json` array itself: `[{ "path": "fixtures/basic.ts", "limit": "3 kB" }]`

## Use these instead

- [`tinyglobby`](https://www.npmjs.com/package/tinyglobby) (MIT): small, fast glob implementation with a promise API. Fits because: only if `glob` from `node:fs/promises` is not available on the Node floor (open Q: Node runtime floor, H1 §6).

## Notes and gaps

- No gaps: one export, replaced by a glob and a sort. Nothing skipped, nothing deferred.

---
<!-- file: api/packages/tools/bundle/Plugins.md -->

# packages/tools/bundle/Plugins → better-effect

Upstream purpose: Builds the Rollup plugin pipeline used to measure fixtures: a custom plugin that points imports of the monorepo's own packages at their built output, plain module resolution, a replace step for environment checks, TypeScript lowering with esbuild, minification with terser (mangling switched off when a visualisation is wanted), and optionally the visualizer plugin that writes a treemap and raw data.

Module disposition: tooling → the bundler's own config: for `size-limit` the `.size-limit.json` entry (`ignore`, `import`, `gzip`); for a Rollup script, `plugins: [nodeResolve(), esbuild(), terser()]`

Package fate: see package summary (`bundle/Cli`): not needed as a package; `size-limit` (or a short `esbuild` + `gzipSync` script) gates QG-08, Q-C38-03

## Exports (4)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `PluginOptions` | interface | `tooling` | Fields map to bundler options: `minify` → `esbuild.build({ minify: true })` (or the terser plugin), `mangle` → `mangleProps` / terser `mangle`, `visualize` → `size-limit --why`, node target → `target: 'node24'` (the Node runtime floor is Node ≥ 24 (DL-36)) | An options interface for plugin switches; the bundler already has them. `type BuildOptions = import('esbuild').BuildOptions` if a wrapper is ever written |
| `VisualizationOutput` | interface | `tooling` | `visualizer({ filename: 'out/basic.raw-data.json', template: 'raw-data', gzipSize: true })` writes the data; `template: 'treemap'` writes the HTML. Rank modules: `Object.entries(data.nodeMetas).toSorted((a, b) => b[1].renderedLength - a[1].renderedLength)` | Upstream's record of where the treemap and the raw data were written. The plugin takes the output path as an option, so the path is the record |
| `createResolveLocalPackageImports` | const | `not-needed` | nothing: workspace packages resolve through their `package.json` `exports` (`"@better-effect/core": "workspace:*"` in the fixture's dependencies), which is what a real consumer does. For an esbuild build, `conditions: ['import']` | Upstream rewrites imports of its own packages to the built output by hand because its packages export source files. A published-shape `exports` map (C-06) removes the need, and measuring the real resolution is the honest test |
| `createPlugins` | const | `tooling` | `const plugins = [nodeResolve(), esbuild({ target: 'node24' }), terser({ compress: true, mangle: true })]` for Rollup; for `size-limit`, `"modifyEsbuildConfig"` in `.size-limit.js` if a tweak is needed | Upstream also adds a replace plugin for environment checks (a `process.env.NODE_ENV` constant); `define: { 'process.env.NODE_ENV': '"production"' }` in esbuild does the same |

## You already have this

A plugin pipeline for measuring a pipeline.

**The concept disappears; write this instead (`not-needed`)** (1)

- `Plugins.createResolveLocalPackageImports` → nothing: workspace packages resolve through their `package.json` `exports` (`"@better-effect/core": "workspace:*"` in the fixture's dependencies), which is what a real consumer does. For an esbuild build, `conditions: ['import']`

**A mainstream tool does this; what you run or configure instead (`tooling`)** (3)

- `Plugins.PluginOptions` → Fields map to bundler options: `minify` → `esbuild.build({ minify: true })` (or the terser plugin), `mangle` → `mangleProps` / terser `mangle`, `visualize` → `size-limit --why`, node target → `target: 'node24'` (the Node runtime floor is Node ≥ 24 (DL-36))
- `Plugins.VisualizationOutput` → `visualizer({ filename: 'out/basic.raw-data.json', template: 'raw-data', gzipSize: true })` writes the data; `template: 'treemap'` writes the HTML. Rank modules: `Object.entries(data.nodeMetas).toSorted((a, b) => b[1].renderedLength - a[1].renderedLength)`
- `Plugins.createPlugins` → `const plugins = [nodeResolve(), esbuild({ target: 'node24' }), terser({ compress: true, mangle: true })]` for Rollup; for `size-limit`, `"modifyEsbuildConfig"` in `.size-limit.js` if a tweak is needed

## Use these instead

- [`esbuild`](https://www.npmjs.com/package/esbuild) (MIT): fast bundler and minifier with a JS API (`build`, `metafile`). Fits because: one `build({ bundle: true, minify: true, write: false })` call is the whole "bundle a fixture" step; the metafile lists what ended up in the bundle.
- [`@rollup/plugin-terser`](https://www.npmjs.com/package/@rollup/plugin-terser) (MIT): Rollup plugin that minifies output with terser. Fits because: the same minify step upstream uses, as a one-line plugin entry.
- [`rollup-plugin-visualizer`](https://www.npmjs.com/package/rollup-plugin-visualizer) (MIT): writes a treemap (HTML) or raw JSON of module sizes for a Rollup build; `template: 'raw-data'` and `gzipSize: true` options. Fits because: the raw JSON is what you hand to a script or an assistant to rank modules by size; HTML for humans.

## Notes and gaps

- Caveat (source: `.size-limit.json` and esbuild docs): `size-limit` with the esbuild preset gzips by default and can compare brotli with `"brotli": true`; the QG-08 wording is "min+gz", so keep the default.
- No gaps: every export has a replacement above. Nothing skipped, nothing deferred.

---
<!-- file: api/packages/tools/bundle/Reporter.md -->

# packages/tools/bundle/Reporter → better-effect

Upstream purpose: A service that turns bundle measurements into outputs: a Markdown table comparing fixture sizes against a base checkout (all fixtures or named files), a size report for named files, and visualisation files written to a directory. Failures are reported as a dedicated error type, and each operation has an options record.

Module disposition: tooling → a short script over `size-limit --json` output that prints a Markdown table: `rows.map((r) => `| ${r.name} | ${r.size} |`).join('\n')`; the visualisations are `size-limit --why`

Package fate: see package summary (`bundle/Cli`): not needed as a package; `size-limit` (or a short `esbuild` + `gzipSync` script) gates QG-08, Q-C38-03

## Exports (6)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `ReporterError` | class | `not-needed` | `throw new Error('bundle report failed', { cause })`; in an op, declare a tagged error class in the spec (CC-01) and return it | A tagged error for a tool script. A thrown `Error` with `cause` and a non-zero exit code is enough for a build script; inside better-effect code a declared error type is the convention (CC-01, expected failures are tagged classes in the spec) |
| `ReportOptions` | interface | `tooling` | `type CompareArgs = { base: string; out?: string }`; as flags: `--base ../base --out report.md` on a script, or two `size-limit --json` runs (head and base) as inputs | Options for comparing all fixtures against a base directory. Map: base directory → the base checkout path, output → the file the script writes |
| `VisualizeOptions` | interface | `tooling` | `size-limit --why`; or `visualizer({ filename, template: 'raw-data' })` with `filename` per fixture | Options for visualising selected entries into an output directory. The output directory is the `filename` prefix |
| `ReportSelectedOptions` | interface | `tooling` | `size-limit --json --config .size-limit.json` filtered by entry name in the script: `rows.filter((r) => wanted.has(r.name))` | Options for a report over an explicit file list. Upstream's agent guide says "measure only files the user names"; that is a filter on the JSON rows |
| `ReportSelectedComparisonOptions` | interface | `tooling` | two JSON files and a join: `const delta = head.map((h) => ({ name: h.name, diff: h.size - (base.find((b) => b.name === h.name)?.size ?? 0) }))` | Options for comparing named files against a base checkout. The base build is the cost; the join is one expression |
| `Reporter` | class | `tooling` | a script `scripts/size-report.ts` (erasable TS, runs under type stripping): reads the JSON, prints the table, exits 1 when `diff` exceeds a threshold | No service tag or layer (CC-03, C-07). Upstream's service depends on the Rollup service, the fixtures service and file system access; a script that reads two JSON files needs none of them |

## You already have this

A Reporter service, five option records and an error class, all in the service of one Markdown table.

**The concept disappears; write this instead (`not-needed`)** (1)

- `Reporter.ReporterError` → `throw new Error('bundle report failed', { cause })`; in an op, declare a tagged error class in the spec (CC-01) and return it

**A mainstream tool does this; what you run or configure instead (`tooling`)** (5)

- `Reporter.ReportOptions` → `type CompareArgs = { base: string; out?: string }`; as flags: `--base ../base --out report.md` on a script, or two `size-limit --json` runs (head and base) as inputs
- `Reporter.VisualizeOptions` → `size-limit --why`; or `visualizer({ filename, template: 'raw-data' })` with `filename` per fixture
- `Reporter.ReportSelectedOptions` → `size-limit --json --config .size-limit.json` filtered by entry name in the script: `rows.filter((r) => wanted.has(r.name))`
- `Reporter.ReportSelectedComparisonOptions` → two JSON files and a join: `const delta = head.map((h) => ({ name: h.name, diff: h.size - (base.find((b) => b.name === h.name)?.size ?? 0) }))`
- `Reporter.Reporter` → a script `scripts/size-report.ts` (erasable TS, runs under type stripping): reads the JSON, prints the table, exits 1 when `diff` exceeds a threshold

## Use these instead

- [`size-limit`](https://www.npmjs.com/package/size-limit) (MIT): checks the minified, gzipped size of entry files against budgets declared in `.size-limit.json` and fails CI when one is exceeded. Fits because: one config file and one command for the QG-08 budget; `--json` gives data to compare against the base branch; no bespoke measuring code to maintain.
- [`sonda`](https://www.npmjs.com/package/sonda) (MIT): bundle size visualiser that works with esbuild, Rollup, Vite, webpack and others. Fits because: a bundler-agnostic alternative if the fixture build uses esbuild instead of Rollup.
- [`rollup-plugin-visualizer`](https://www.npmjs.com/package/rollup-plugin-visualizer) (MIT): writes a treemap (HTML) or raw JSON of module sizes for a Rollup build; `template: 'raw-data'` and `gzipSize: true` options. Fits because: the raw JSON is what you hand to a script or an assistant to rank modules by size; HTML for humans.

## Notes and gaps

- No gaps: every export has a replacement above. Nothing skipped, nothing deferred.
- Decision record: the better-effect footprint check reports data and fails on a budget; a PR-comment table is optional and is a script over the JSON, not a package. Which CI action posts it is not a library question.

---
<!-- file: api/packages/tools/bundle/Rollup.md -->

# packages/tools/bundle/Rollup → better-effect

Upstream purpose: A service that bundles one or many fixture entry files with Rollup, minifies the result, optionally writes the output file and a visualisation, and measures the gzipped size in bytes, returning a small statistics record per entry or a rollup-specific error.

Module disposition: tooling → `size-limit` (esbuild preset) for the budget; for a script, `esbuild.build({ entryPoints, bundle: true, minify: true, write: false })` and `gzipSync(out.text).length` from `node:zlib`

Package fate: see package summary (`bundle/Cli`): not needed as a package; `size-limit` (or a short `esbuild` + `gzipSync` script) gates QG-08, Q-C38-03

## Exports (5)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `RollupError` | class | `not-needed` | `throw new Error('bundling failed', { cause })`; esbuild's own `BuildFailure` already carries `errors` with locations | A tagged error for a bundling failure. The bundler throws a descriptive error; a build script lets it propagate |
| `BundleStats` | class | `platform` | `type BundleStats = { path: string; gzipBytes: number }`, with `const gzipBytes = gzipSync(code).length` (`import { gzipSync } from 'node:zlib'`) | A tagged class holding the entry path and gzipped size. A plain object type says the same; no constructor, no tag (CC-03) |
| `BundleOptions` | interface | `tooling` | esbuild: `build({ entryPoints: [file], bundle: true, minify: true, write: false, metafile: true, format: 'esm' })`; write the file yourself: `await writeFile(out, result.outputFiles[0].text)` | Options for one entry: minified output path and a visualisation switch. `metafile: true` is the data a visualiser needs |
| `BundleAllOptions` | interface | `tooling` | `await Promise.all(entries.map((file) => measure(file)))`, or `size-limit` which iterates the config array itself | Options for many entries with a shared output directory and a visualisation switch. Concurrency over a few dozen small builds is a `Promise.all`; no scheduler (DL-01, no fibers) |
| `Rollup` | class | `tooling` | `const bundle = await rollup({ input, plugins }); const { output } = await bundle.generate({ format: 'es' }); const bytes = gzipSync(output[0].code).length; await bundle.close()` | No service tag or layer (CC-03, C-07). The build and the measuring are three awaited calls. Rollup is only needed if Rollup's tree-shaking itself is under test; otherwise use `esbuild` (see `Plugins`) |

## You already have this

Bundle, minify, gzip, count bytes. A service, an error class and two option records for `gzipSync(code).length`.

**The runtime already does this (`platform`)** (1)

- `Rollup.BundleStats` → `type BundleStats = { path: string; gzipBytes: number }`, with `const gzipBytes = gzipSync(code).length` (`import { gzipSync } from 'node:zlib'`)

**The concept disappears; write this instead (`not-needed`)** (1)

- `Rollup.RollupError` → `throw new Error('bundling failed', { cause })`; esbuild's own `BuildFailure` already carries `errors` with locations

**A mainstream tool does this; what you run or configure instead (`tooling`)** (3)

- `Rollup.BundleOptions` → esbuild: `build({ entryPoints: [file], bundle: true, minify: true, write: false, metafile: true, format: 'esm' })`; write the file yourself: `await writeFile(out, result.outputFiles[0].text)`
- `Rollup.BundleAllOptions` → `await Promise.all(entries.map((file) => measure(file)))`, or `size-limit` which iterates the config array itself
- `Rollup.Rollup` → `const bundle = await rollup({ input, plugins }); const { output } = await bundle.generate({ format: 'es' }); const bytes = gzipSync(output[0].code).length; await bundle.close()`

## Use these instead

- [`esbuild`](https://www.npmjs.com/package/esbuild) (MIT): fast bundler and minifier with a JS API (`build`, `metafile`). Fits because: one `build({ bundle: true, minify: true, write: false })` call is the whole "bundle a fixture" step; the metafile lists what ended up in the bundle.
- [`rollup`](https://www.npmjs.com/package/rollup) (MIT): ES module bundler with a promise API (`rollup()`, `bundle.generate()`). Fits because: only if exact tree-shaking behaviour of Rollup matters to consumers; plain async calls, no service wrapper.
- [`size-limit`](https://www.npmjs.com/package/size-limit) (MIT): checks the minified, gzipped size of entry files against budgets declared in `.size-limit.json` and fails CI when one is exceeded. Fits because: one config file and one command for the QG-08 budget; `--json` gives data to compare against the base branch; no bespoke measuring code to maintain.

## Notes and gaps

- No gaps: every export has a replacement above. Nothing skipped, nothing deferred.

---
<!-- file: api/packages/tools/docgen/CLI.md -->

# packages/tools/docgen/CLI → better-effect

Upstream purpose: The command-line front end of the docs tool: defines the command and its flags (source directory, output directory, theme, search, enforcement switches, example running, exclude globs, compiler options), loads and merges them with the configuration file, and runs the program.

Module disposition: tooling → `"docs": "typedoc"` and `"docs:lint": "eslint ."` in `package.json` scripts; flags are TypeDoc options in `typedoc.json` or on the command line

Package fate: see package summary (`packages/tools/docgen/index`, C39): not needed as a package; API pages from TypeDoc, doc-comment rules from `eslint-plugin-jsdoc`, examples from a doctest plugin (Q-C39-01, Q-C39-02, Q-C39-03)

## Exports (3)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `docgenCommand` | const | `tooling` | `npx typedoc --out docs/api --exclude '**/internal/**' --tsconfig tsconfig.json`; the enforcement flags become ESLint rule severities (see `Checker`) | Flag mapping: source dir → `entryPoints`, output dir → `out`, `--exclude` → `exclude`, parse compiler options → `tsconfig`, enforce description / example / since → `jsdoc/require-*` rules, run examples → the doctest plugin in the test run, theme and search → the docs site generator's own config |
| `loadConfiguration` | const | `tooling` | nothing to call: `typedoc` reads `typedoc.json` (or a `typedocOptions` key in `tsconfig.json`) itself and lets command-line flags win | Upstream merges flags with the config file by hand and reads a few `package.json` fields; TypeDoc does the file lookup and the merge |
| `cli` | const | `tooling` | `npm run docs`; no bin to ship (the packages are libraries, the tool is not published for users) | Upstream wires the command to its runtime and exits with a status. An npm script exits with the tool's status. If a bespoke command is ever wanted: `citty` (CLI is a recipe, Q-C14-01) |

## You already have this

A command with fifteen flags that mirror the config file, which mirrors the TypeDoc options.

**A mainstream tool does this; what you run or configure instead (`tooling`)** (3)

- `CLI.docgenCommand` → `npx typedoc --out docs/api --exclude '**/internal/**' --tsconfig tsconfig.json`; the enforcement flags become ESLint rule severities (see `Checker`)
- `CLI.loadConfiguration` → nothing to call: `typedoc` reads `typedoc.json` (or a `typedocOptions` key in `tsconfig.json`) itself and lets command-line flags win
- `CLI.cli` → `npm run docs`; no bin to ship (the packages are libraries, the tool is not published for users)

## Use these instead

- [`typedoc`](https://www.npmjs.com/package/typedoc) (Apache-2.0): API reference generator driven by the TypeScript compiler; `typedoc.json` configures it and `--json` writes the model. Fits because: reads plain doc comments on plain exports, so nothing in a `@better-effect/*` package is written for the doc tool.
- [`typedoc-plugin-markdown`](https://www.npmjs.com/package/typedoc-plugin-markdown) (MIT): Markdown output for TypeDoc (`outputFileStrategy`, front-matter options). Fits because: project rule: docs are Markdown; the output drops into any static site generator.
- [`eslint-plugin-jsdoc`](https://www.npmjs.com/package/eslint-plugin-jsdoc) (BSD-3-Clause): lint rules for doc comments: `require-description`, `require-example`, `require-jsdoc`, `require-tags`, `require-file-overview`. Fits because: covers every "missing description / example / since" check of upstream's checker as a rule severity.

## Notes and gaps

- No gaps: every export has a replacement above. Nothing skipped, nothing deferred.

---
<!-- file: api/packages/tools/docgen/Checker.md -->

# packages/tools/docgen/Checker → better-effect

Upstream purpose: Validates the parsed documentation model against the configured requirements: every documented declaration (function, class and its members, constant, interface, type alias, namespace, explicit export, and the module itself) must have a description, an example and a since tag when those are enforced, and each failure is printed as a message with a source excerpt.

Module disposition: tooling → lint rules in `eslint.config.ts` (`eslint-plugin-jsdoc`: `require-jsdoc`, `require-description`, `require-example`, `require-tags`, `require-file-overview`), run by `eslint .`

Package fate: see package summary (`packages/tools/docgen/index`, C39): not needed as a package; API pages from TypeDoc, doc-comment rules from `eslint-plugin-jsdoc`, examples from a doctest plugin (Q-C39-01, Q-C39-02, Q-C39-03)

## Exports (9)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `checkFunctions` | function | `tooling` | ESLint flat config: `'jsdoc/require-jsdoc': ['error', { publicOnly: true, contexts: ['FunctionDeclaration'] }]`, plus `'jsdoc/require-description': 'error'`, `'jsdoc/require-example': 'error'`, `'jsdoc/require-tags': ['error', { tags: ['since'] }]` | Upstream walks every parsed function and reports a missing description, example or since tag with a code frame. Each is a rule; ESLint prints the frame. Whether `since` stays required: Q-C39-02. Examples are better enforced by running them (doctest, Q-C39-03) than by requiring a tag |
| `checkClasses` | function | `tooling` | ESLint flat config: `'jsdoc/require-jsdoc': ['error', { publicOnly: true, contexts: ['ClassDeclaration'] }]`, plus `'jsdoc/require-description': 'error'`, `'jsdoc/require-example': 'error'`, `'jsdoc/require-tags': ['error', { tags: ['since'] }]` and `contexts: ['MethodDefinition']` for the documented members | Class plus members in one function upstream. A class-heavy API is not a goal of better-effect (no class-expression patterns, C-07), so this rule mostly covers recipe classes and `NamedError` errors |
| `checkConstants` | function | `tooling` | ESLint flat config: `'jsdoc/require-jsdoc': ['error', { publicOnly: true, contexts: ['ExportNamedDeclaration > VariableDeclaration'] }]`, plus `'jsdoc/require-description': 'error'`, `'jsdoc/require-example': 'error'`, `'jsdoc/require-tags': ['error', { tags: ['since'] }]` | Constants are the main export shape in better-effect (functions assigned to `const`), so this one rule does the most work |
| `checkInterfaces` | function | `tooling` | ESLint flat config: `'jsdoc/require-jsdoc': ['error', { publicOnly: true, contexts: ['TSInterfaceDeclaration'] }]`, plus `'jsdoc/require-description': 'error'`, `'jsdoc/require-example': 'error'`, `'jsdoc/require-tags': ['error', { tags: ['since'] }]` | Same three checks; types and interfaces are where the "why" of a public type lives |
| `checkTypeAliases` | function | `tooling` | ESLint flat config: `'jsdoc/require-jsdoc': ['error', { publicOnly: true, contexts: ['TSTypeAliasDeclaration'] }]`, plus `'jsdoc/require-description': 'error'`, `'jsdoc/require-example': 'error'`, `'jsdoc/require-tags': ['error', { tags: ['since'] }]` | Same three checks. CC-09 wants named aliases in hovers, so type aliases are public API and deserve the comment |
| `checkNamespaces` | function | `not-needed` | nothing to check: `"erasableSyntaxOnly": true` in `tsconfig.json` rejects `namespace` and `enum` at compile time | Upstream documents namespaces because its modules declare them. better-effect code is erasable-syntax-only (no namespaces, no enums), so the declaration kind cannot occur; the checker has nothing left to check |
| `checkExports` | function | `tooling` | ESLint flat config: `'jsdoc/require-jsdoc': ['error', { publicOnly: true, contexts: ['ExportNamedDeclaration[source]'] }]`, plus `'jsdoc/require-description': 'error'`, `'jsdoc/require-example': 'error'`, `'jsdoc/require-tags': ['error', { tags: ['since'] }]` for `export { x } from './x.ts'`; or API Extractor's `ae-missing-release-tag` message for re-exports | Explicit re-exports have no comment of their own in TypeScript; the lint context targets the export statement, and the barrel file can alternatively be exempt and left to the source module's own comment |
| `checkModule` | function | `tooling` | `'jsdoc/require-file-overview': ['error', { tags: { file: { initialCommentsOnly: true, mustExist: true } } }]`, or the TypeDoc tag `@module` / `@packageDocumentation` on a file-level comment | Module-level description. Tag choice (`@module` for TypeDoc) is recorded with Q-C39-02 |
| `checkModules` | function | `tooling` | `npx eslint 'packages/*/src/**/*.ts'` in the `docs:lint` script | Upstream folds the list of module results into one error list. ESLint runs the files, collects all messages and exits non-zero; nothing to aggregate by hand |

## You already have this

Nine functions that check whether you wrote a comment. ESLint has been asking that since before the package existed.

**The concept disappears; write this instead (`not-needed`)** (1)

- `Checker.checkNamespaces` → nothing to check: `"erasableSyntaxOnly": true` in `tsconfig.json` rejects `namespace` and `enum` at compile time

**A mainstream tool does this; what you run or configure instead (`tooling`)** (8)

- `Checker.checkFunctions` → ESLint flat config: `'jsdoc/require-jsdoc': ['error', { publicOnly: true, contexts: ['FunctionDeclaration'] }]`, plus `'jsdoc/require-description': 'error'`, `'jsdoc/require-example': 'error'`, `'jsdoc/require-tags': ['error', { tags: ['since'] }]`
- `Checker.checkClasses` → ESLint flat config: `'jsdoc/require-jsdoc': ['error', { publicOnly: true, contexts: ['ClassDeclaration'] }]`, plus `'jsdoc/require-description': 'error'`, `'jsdoc/require-example': 'error'`, `'jsdoc/require-tags': ['error', { tags: ['since'] }]` and `contexts: ['MethodDefinition']` for the documented members
- `Checker.checkConstants` → ESLint flat config: `'jsdoc/require-jsdoc': ['error', { publicOnly: true, contexts: ['ExportNamedDeclaration > VariableDeclaration'] }]`, plus `'jsdoc/require-description': 'error'`, `'jsdoc/require-example': 'error'`, `'jsdoc/require-tags': ['error', { tags: ['since'] }]`
- `Checker.checkInterfaces` → ESLint flat config: `'jsdoc/require-jsdoc': ['error', { publicOnly: true, contexts: ['TSInterfaceDeclaration'] }]`, plus `'jsdoc/require-description': 'error'`, `'jsdoc/require-example': 'error'`, `'jsdoc/require-tags': ['error', { tags: ['since'] }]`
- `Checker.checkTypeAliases` → ESLint flat config: `'jsdoc/require-jsdoc': ['error', { publicOnly: true, contexts: ['TSTypeAliasDeclaration'] }]`, plus `'jsdoc/require-description': 'error'`, `'jsdoc/require-example': 'error'`, `'jsdoc/require-tags': ['error', { tags: ['since'] }]`
- `Checker.checkExports` → ESLint flat config: `'jsdoc/require-jsdoc': ['error', { publicOnly: true, contexts: ['ExportNamedDeclaration[source]'] }]`, plus `'jsdoc/require-description': 'error'`, `'jsdoc/require-example': 'error'`, `'jsdoc/require-tags': ['error', { tags: ['since'] }]` for `export { x } from './x.ts'`; or API Extractor's `ae-missing-release-tag` message for re-exports
- `Checker.checkModule` → `'jsdoc/require-file-overview': ['error', { tags: { file: { initialCommentsOnly: true, mustExist: true } } }]`, or the TypeDoc tag `@module` / `@packageDocumentation` on a file-level comment
- `Checker.checkModules` → `npx eslint 'packages/*/src/**/*.ts'` in the `docs:lint` script

## Use these instead

- [`eslint-plugin-jsdoc`](https://www.npmjs.com/package/eslint-plugin-jsdoc) (BSD-3-Clause): lint rules for doc comments: `require-description`, `require-example`, `require-jsdoc`, `require-tags`, `require-file-overview`. Fits because: covers every "missing description / example / since" check of upstream's checker as a rule severity.
- [`eslint-plugin-tsdoc`](https://www.npmjs.com/package/eslint-plugin-tsdoc) (MIT): validates doc comments against the TSDoc syntax. Fits because: optional companion if API Extractor reads the comments (it uses TSDoc).
- [`@microsoft/api-extractor`](https://www.npmjs.com/package/@microsoft/api-extractor) (MIT): API report, doc model and `ae-missing-release-tag` style messages. Fits because: one more way to flag undocumented public exports; also feeds the QG-06 diff gate.

## Notes and gaps

- Q-C39-02 applies to the `since` half of the rules (is `@since` a required tag?). Description and example checks are decided as lint rules here.
- Where the checks run: the lint job in CI (`@better-effect/lint` carries project-specific rules, the doc-comment rules above come from `eslint-plugin-jsdoc`). A shared preset is proposal N-C38-01 / Q-C38-04, see `Domain`.

---
<!-- file: api/packages/tools/docgen/Configuration.md -->

# packages/tools/docgen/Configuration → better-effect

Upstream purpose: Defines and loads the settings of the docs tool: a schema for the config file (source and output directories, theme, search, enforcement switches, exclude list, compiler options for parsing and for examples), the resolved shape, a service that supplies it, default compiler options, and a loader that merges command-line flags, environment, the config file and `package.json`.

Module disposition: tooling → `typedoc.json` (a published JSON schema, loaded by TypeDoc itself) and `tsconfig.json` for compiler options

Package fate: see package summary (`packages/tools/docgen/index`, C39): not needed as a package; API pages from TypeDoc, doc-comment rules from `eslint-plugin-jsdoc`, examples from a doctest plugin (Q-C39-01, Q-C39-02, Q-C39-03)

## Exports (7)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `DEFAULT_THEME` | const | `not-needed` | nothing: pick the theme in the docs site's own config (`.vitepress/config.ts` for `vitepress`, `astro.config.mjs` for `@astrojs/starlight`) | Upstream writes a GitHub Pages (Jekyll) theme name into the `_config.yml` it generates. better-effect docs are Markdown into a static site generator (project rule), so the theme belongs to that tool, not to the docs build |
| `ConfigurationSchema` | const | `tooling` | `"$schema": "https://typedoc.org/schema.json"` as the first key of `typedoc.json`; for a home-made config file: `const Config = z.object({ srcDir: z.prefault(z.string(), 'src'), outDir: z.prefault(z.string(), 'docs'), exclude: z.prefault(z.array(z.string()), []) })` | A schema for the config file. TypeDoc publishes its own, so editors validate `typedoc.json` for free. `v.` is valibot-style; any Standard Schema validator works, `decode(Config)(value)` inside an op |
| `ConfigurationShape` | interface | `tooling` | `import type { TypeDocOptions } from 'typedoc'`; or `type Config = z.output<typeof Config>` for a home-made file | The resolved, defaulted shape. The options type already exists in the tool |
| `Configuration` | class | `not-needed` | nothing: `typedoc.json` on disk; in a script `const options = JSON.parse(await readFile('typedoc.json', 'utf8'))` passed as a plain argument | A service tag that hands configuration to the pipeline. Plain argument passing replaces it (CC-03, no service tags, C-07). Runtime configuration of libraries is `@better-effect/config`; this is build-time tooling, which does not use it |
| `defaultCompilerOptions` | const | `tooling` | `tsconfig.json`: `{ "compilerOptions": { "strict": true, "module": "nodenext", "erasableSyntaxOnly": true, "noEmit": true } }`, referenced by the `tsconfig` option of `typedoc.json` | Upstream embeds a default compiler-options object for parsing and for examples. The repository already has a `tsconfig.json`; a second hidden copy would drift |
| `load` | const | `tooling` | TypeDoc reads `typedoc.json` itself; for compiler options in a script, `const { config } = getTsconfig() ?? {}` with `getTsconfig` from `get-tsconfig` | Loads flags, environment, `docgen.json` and `package.json` into one value. TypeDoc does the file lookup and merge; flags override file values by its own rules |
| `configProviderLayer` | const | `not-needed` | nothing: flag-over-file precedence is built into the CLI; environment variables, if wanted, `process.env.DOCS_OUT ?? options.out` | A layer that feeds a config provider (flags, then environment, then file). No provider or layer in better-effect (DL-01, CC-08 bans `Layer`). The precedence is one `??` chain |

## You already have this

A config schema, a config service, a config provider layer and a loader, so that `docgen.json` can say `srcDir`.

**The concept disappears; write this instead (`not-needed`)** (3)

- `Configuration.DEFAULT_THEME` → nothing: pick the theme in the docs site's own config (`.vitepress/config.ts` for `vitepress`, `astro.config.mjs` for `@astrojs/starlight`)
- `Configuration.Configuration` → nothing: `typedoc.json` on disk; in a script `const options = JSON.parse(await readFile('typedoc.json', 'utf8'))` passed as a plain argument
- `Configuration.configProviderLayer` → nothing: flag-over-file precedence is built into the CLI; environment variables, if wanted, `process.env.DOCS_OUT ?? options.out`

**A mainstream tool does this; what you run or configure instead (`tooling`)** (4)

- `Configuration.ConfigurationSchema` → `"$schema": "https://typedoc.org/schema.json"` as the first key of `typedoc.json`; for a home-made config file: `const Config = z.object({ srcDir: z.prefault(z.string(), 'src'), outDir: z.prefault(z.string(), 'docs'), exclude: z.prefault(z.array(z.string()), []) })`
- `Configuration.ConfigurationShape` → `import type { TypeDocOptions } from 'typedoc'`; or `type Config = z.output<typeof Config>` for a home-made file
- `Configuration.defaultCompilerOptions` → `tsconfig.json`: `{ "compilerOptions": { "strict": true, "module": "nodenext", "erasableSyntaxOnly": true, "noEmit": true } }`, referenced by the `tsconfig` option of `typedoc.json`
- `Configuration.load` → TypeDoc reads `typedoc.json` itself; for compiler options in a script, `const { config } = getTsconfig() ?? {}` with `getTsconfig` from `get-tsconfig`

## Use these instead

- [`typedoc`](https://www.npmjs.com/package/typedoc) (Apache-2.0): API reference generator driven by the TypeScript compiler; `typedoc.json` configures it and `--json` writes the model. Fits because: reads plain doc comments on plain exports, so nothing in a `@better-effect/*` package is written for the doc tool.
- [`get-tsconfig`](https://www.npmjs.com/package/get-tsconfig) (MIT): finds and parses `tsconfig.json` (with comments and `extends`). Fits because: what a script uses to read compiler options instead of writing its own parser.
- [`valibot`](https://www.npmjs.com/package/valibot) (MIT): validator (`z.object`, `z.optional`, `z.enum`). Fits because: implements Standard Schema, so `decode(Schema)(value)` works inside an op.

## Notes and gaps

- No gaps: every export has a replacement above. Nothing skipped, nothing deferred.
- The tool-level decision that these rows depend on (no `@better-effect/docgen`, TypeDoc instead) is made in `docgen/index` (C39).

---
<!-- file: api/packages/tools/docgen/Core.md -->

# packages/tools/docgen/Core → better-effect

Upstream purpose: The pipeline of the docs tool: reads source files, parses them, runs the checker, in parallel type-checks and runs the code examples (extracted from doc comments and from Markdown, each written to a temporary file and executed by spawned processes) and renders the Markdown pages to the output directory, then prints a success line. Also contains the helper that runs an external command (with a Windows shell special case) and the fence-metadata marker that excludes an example from checking.

Module disposition: tooling → npm scripts: `"docs": "typedoc"`, `"docs:lint": "eslint ."`, and examples checked by `vitest run` with a doctest plugin

Package fate: see package summary (`packages/tools/docgen/index`, C39): not needed as a package; API pages from TypeDoc, doc-comment rules from `eslint-plugin-jsdoc`, examples from a doctest plugin (Q-C39-01, Q-C39-02, Q-C39-03)

## Exports (5)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `runCommand` | const | `platform` | `import { execFile } from 'node:child_process'`; `import { promisify } from 'node:util'`; `await promisify(execFile)(exe, args, { signal, shell: process.platform === 'win32' })` | Spawns a process and waits for its exit status, with a shell on Windows for `.cmd` shims. Takes an `AbortSignal` (CC-02); no scope needed. For the Windows shim case without thinking, `execa` |
| `SKIP_TYPE_CHECKING_FENCE_METADATA` | const | `tooling` | nothing to exclude: only fences marked for the doctest plugin run (the fence includes `import.meta.vitest`), unmarked fences are illustration; to keep a fence but not run it, leave the marker out | Upstream checks every TypeScript fence by default and uses a metadata word to opt out. With the doctest plugin the default is reversed (opt in by marker, see `doctest/Source#extract`), so the opt-out word disappears. Marker spelling: Q-C39-03 |
| `extractFencedCode` | const | `tooling` | `const blocks = fromMarkdown(text).children.filter((n) => n.type === 'code' && n.lang === 'ts').map((n) => n.value)` | Upstream finds fences with a regular expression and warns about an unclosed one. A Markdown parser handles both fence styles and indentation, and treats an unclosed fence as running to the end of the file (so the warning has no equivalent; a Markdown lint rule can flag it). `mdast-util-from-markdown` |
| `getModuleMarkdownFiles` | const | `not-needed` | nothing: `typedoc-plugin-markdown` decides the files; one page per module is `"outputFileStrategy": "modules"` in `typedoc.json` | Upstream computes the list of per-module Markdown paths and contents to write. The plugin writes them |
| `program` | const | `tooling` | `await Promise.all([run('eslint', ['.']), run('typedoc', []), run('vitest', ['run'])])` in `scripts/docs.ts`, or `"docs:all": "npm run docs:lint && npm run docs && npm test"` | Upstream forks two fibers (check and render) and joins them. Independent steps are separate processes with an exit code each; `Promise.all` if they should overlap (DL-01, no fibers). npm prints failures |

## You already have this

Read, parse, check, type-check examples, run examples, print Markdown, announce success in green. Three npm scripts were free.

**The runtime already does this (`platform`)** (1)

- `Core.runCommand` → `import { execFile } from 'node:child_process'`; `import { promisify } from 'node:util'`; `await promisify(execFile)(exe, args, { signal, shell: process.platform === 'win32' })`

**The concept disappears; write this instead (`not-needed`)** (1)

- `Core.getModuleMarkdownFiles` → nothing: `typedoc-plugin-markdown` decides the files; one page per module is `"outputFileStrategy": "modules"` in `typedoc.json`

**A mainstream tool does this; what you run or configure instead (`tooling`)** (3)

- `Core.SKIP_TYPE_CHECKING_FENCE_METADATA` → nothing to exclude: only fences marked for the doctest plugin run (the fence includes `import.meta.vitest`), unmarked fences are illustration; to keep a fence but not run it, leave the marker out
- `Core.extractFencedCode` → `const blocks = fromMarkdown(text).children.filter((n) => n.type === 'code' && n.lang === 'ts').map((n) => n.value)`
- `Core.program` → `await Promise.all([run('eslint', ['.']), run('typedoc', []), run('vitest', ['run'])])` in `scripts/docs.ts`, or `"docs:all": "npm run docs:lint && npm run docs && npm test"`

## Use these instead

- [`mdast-util-from-markdown`](https://www.npmjs.com/package/mdast-util-from-markdown) (MIT): parses Markdown into a syntax tree (`code` nodes carry `lang` and `meta`). Fits because: finds fenced code by parsing, not by regular expression.
- [`tinyexec`](https://www.npmjs.com/package/tinyexec) (MIT): minimal process runner with a promise API. Fits because: optional sugar over `execFile`; takes an `AbortSignal`.
- [`execa`](https://www.npmjs.com/package/execa) (MIT): process execution with promises, Windows shim handling and timeouts. Fits because: the heavier option when the Windows `.cmd` shim case matters.

## Notes and gaps

- Q-C39-03 applies to the example marker (`SKIP_TYPE_CHECKING_FENCE_METADATA`, `extractFencedCode`).
- Upstream type-checks each example by writing it to a temp file and spawning a compiler and a runner per build; here the examples are tests, which is the more direct reading of "documentation examples must work" (see the C39 doctest pages).

---
<!-- file: api/packages/tools/docgen/Domain.md -->

# packages/tools/docgen/Domain → better-effect

Upstream purpose: The data model of the docs tool: records for a parsed module and each kind of documented declaration (function, class, interface, type alias, constant, explicit export, namespace) with signature, source position and parsed doc comment (description, since, deprecated, examples, category, throws, see-also and other tags); a sort order, an output-file record, the tool's error type with its type id, and a service handing out process information.

Module disposition: tooling → TypeDoc's reflection model: `ProjectReflection`, `DeclarationReflection` (kind from `ReflectionKind`), `Comment`; or the JSON written by `typedoc --json docs/api.json`

Package fate: see package summary (`packages/tools/docgen/index`, C39): not needed as a package; API pages from TypeDoc, doc-comment rules from `eslint-plugin-jsdoc`, examples from a doctest plugin (Q-C39-01, Q-C39-02, Q-C39-03)

## Exports (17)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `DocEntry` | class | `tooling` | `DeclarationReflection`: `.name`, `.comment`, `.sources?.[0]` (file, line, character), `.signatures?.[0]` for a function signature | The base record: name, comment, signature text, position. TypeDoc's reflection has all four |
| `Doc` | class | `tooling` | `Comment`: `comment.summary` (parts), `comment.getTag('@since')`, `comment.blockTags`, `comment.modifierTags.has('@deprecated')` | Description, since, deprecated, examples, category, throws, see-also and a tag map. TypeDoc keeps tags in `blockTags`; the category tag is read by the tool itself (`@category`) |
| `Module` | class | `tooling` | `DeclarationReflection` with `kind === ReflectionKind.Module` (`project.children`) | A parsed module with its children grouped by kind. Module name and path come from the reflection tree |
| `Class` | class | `tooling` | `DeclarationReflection` with `kind === ReflectionKind.Class`; members in `.children` | Documented members are children of the class reflection |
| `Interface` | class | `tooling` | `ReflectionKind.Interface` | Same record shape; no separate class needed |
| `Position` | interface | `tooling` | `SourceReference`: `{ fileName, line, character }` from `reflection.sources` | A one-based line and column for diagnostics; TypeDoc stores one per source location |
| `Function` | class | `tooling` | `ReflectionKind.Function`, signatures in `.signatures` | Overloads appear as several signatures on one reflection |
| `TypeAlias` | class | `tooling` | `ReflectionKind.TypeAlias` | Same record shape |
| `Constant` | class | `tooling` | `ReflectionKind.Variable` (TypeDoc names `const` declarations variables) | Same record shape; in better-effect most public functions are `const` arrow functions, which TypeDoc reports as variables with a call signature (or as functions, depending on declaration form) |
| `Export` | class | `tooling` | `ReflectionKind.Reference` (a re-export of a symbol declared elsewhere) | An explicit named export record. TypeDoc models re-exports as references |
| `Namespace` | class | `not-needed` | nothing: namespaces are not written (erasable-syntax-only, `"erasableSyntaxOnly": true`); TypeDoc still has `ReflectionKind.Namespace` for third-party types | A namespace and its nested declarations. better-effect code has none, so the model has no use for the record |
| `ByPath` | const | `platform` | `modules.toSorted((a, b) => a.path.localeCompare(b.path))` | An ordering on modules by file path. A comparator in `toSorted` is the whole thing; no `Order` module (CC-08) |
| `File` | class | `platform` | `type OutputFile = { path: string; content: string; overwrite: boolean }`, written with `await writeFile(path, content, { flag: overwrite ? 'w' : 'wx' })` | A path, content and a flag meaning "may be overwritten". Flag `wx` fails when the file exists, which is the not-overwriteable case |
| `DocgenErrorTypeId` (const) | const | `not-needed` | nothing: tagged errors are matched by their `name` literal (CC-01), no symbol brand | A symbol used to brand the error class. A string tag in `E` is the better-effect convention; no `Symbol.for` ids |
| `DocgenErrorTypeId` (type) | type | `not-needed` | nothing: it is `typeof` of a symbol that does not exist | The type-level twin of the symbol above; disappears with it |
| `DocgenError` | class | `not-needed` | `throw new Error(message, { cause })` in a script; in an op a tagged class declared in the spec (CC-01) | An error with a message. A thrown `Error` and a non-zero exit code is a docs build failing, which is what it is |
| `Process` | class | `platform` | `process.cwd()`, `process.platform`, `process.argv`, `process.env`; for tests pass the values as arguments | A service exposing process information as effects. The global is already a plain object; tests inject plain values (CC-03, no service tags, C-07) |

## You already have this

A second copy of the TypeScript AST, kept in classes, so that the first copy can be printed.

**The runtime already does this (`platform`)** (3)

- `Domain.ByPath` → `modules.toSorted((a, b) => a.path.localeCompare(b.path))`
- `Domain.File` → `type OutputFile = { path: string; content: string; overwrite: boolean }`, written with `await writeFile(path, content, { flag: overwrite ? 'w' : 'wx' })`
- `Domain.Process` → `process.cwd()`, `process.platform`, `process.argv`, `process.env`; for tests pass the values as arguments

**The concept disappears; write this instead (`not-needed`)** (4)

- `Domain.Namespace` → nothing: namespaces are not written (erasable-syntax-only, `"erasableSyntaxOnly": true`); TypeDoc still has `ReflectionKind.Namespace` for third-party types
- `Domain.DocgenErrorTypeId` (const) → nothing: tagged errors are matched by their `name` literal (CC-01), no symbol brand
- `Domain.DocgenErrorTypeId` (type) → nothing: it is `typeof` of a symbol that does not exist
- `Domain.DocgenError` → `throw new Error(message, { cause })` in a script; in an op a tagged class declared in the spec (CC-01)

**A mainstream tool does this; what you run or configure instead (`tooling`)** (10)

- `Domain.DocEntry` → `DeclarationReflection`: `.name`, `.comment`, `.sources?.[0]` (file, line, character), `.signatures?.[0]` for a function signature
- `Domain.Doc` → `Comment`: `comment.summary` (parts), `comment.getTag('@since')`, `comment.blockTags`, `comment.modifierTags.has('@deprecated')`
- `Domain.Module` → `DeclarationReflection` with `kind === ReflectionKind.Module` (`project.children`)
- `Domain.Class` → `DeclarationReflection` with `kind === ReflectionKind.Class`; members in `.children`
- `Domain.Interface` → `ReflectionKind.Interface`
- `Domain.Position` → `SourceReference`: `{ fileName, line, character }` from `reflection.sources`
- `Domain.Function` → `ReflectionKind.Function`, signatures in `.signatures`
- `Domain.TypeAlias` → `ReflectionKind.TypeAlias`
- `Domain.Constant` → `ReflectionKind.Variable` (TypeDoc names `const` declarations variables)
- `Domain.Export` → `ReflectionKind.Reference` (a re-export of a symbol declared elsewhere)

## Use these instead

- [`typedoc`](https://www.npmjs.com/package/typedoc) (Apache-2.0): API reference generator driven by the TypeScript compiler; `typedoc.json` configures it and `--json` writes the model. Fits because: reads plain doc comments on plain exports, so nothing in a `@better-effect/*` package is written for the doc tool.
- [`typedoc-plugin-markdown`](https://www.npmjs.com/package/typedoc-plugin-markdown) (MIT): Markdown output for TypeDoc (`outputFileStrategy`, front-matter options). Fits because: project rule: docs are Markdown; the output drops into any static site generator.
- [`ts-morph`](https://www.npmjs.com/package/ts-morph) (MIT): friendlier wrapper over the TypeScript compiler API. Fits because: only if a home-made checker is ever written; the lint rules make it unnecessary.

## Notes and gaps

- Duplicate name: `DocgenErrorTypeId` is exported twice upstream (a value and a type of the same name). Both rows are kept, labelled by kind.
- Q-C38-04 / N-C38-01 (see the open item): a shared `docComments` lint preset in `@better-effect/lint`. Recorded as open, not decided; it is not blocking, because the same rules work when copied into each repository.
