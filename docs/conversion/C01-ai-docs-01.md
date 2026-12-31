# Conversion bundle C01-ai-docs-01 (Conversion batch C01-ai-docs-01 (R6 ledger fixes 29 Nov))


---
<!-- file: api/ai-docs/01_effect/01_basics/01_effect-gen.md -->

# ai-docs/01_effect/01_basics/01_effect-gen → better-effect

Upstream purpose: Shows the generator style for writing effectful code, a tagged error, a catch-all handler and a tracing span with attributes. In better-effect this is the first page of "Writing ops": an async function body with `await use(...)`.

Upstream file: `ai-docs/src/01_effect/01_basics/01_effect-gen.ts`

Module disposition: core → recipe on page "Writing ops": `op(...)` + `traced(...)`

Package fate: ai-docs is not a library: a private cookbook of runnable examples. Not shipped as a package; its 30 listed examples become better-effect recipe pages (cookbook), one per module. Q-C01-01 asks whether the cookbook mirrors the upstream order.

## Recipe in better-effect

```ts reference
const processFile = traced("fileProcessing", op<{ errors: FileProcessingError; deps: { log: Logger } }>('processFile')(async ({ deps, fail }) => {
  deps.log.info("Starting the file processing...");
  deps.log.info("Reading file...");
  return fail(new FileProcessingError({ message: "Failed to read the file" }));
}));
// catch-all: no handler needed to log, use orElse
const safe = orElse(processFile, (error) => { log.error("An error occurred: " + error.message); });
```

## Exports (1)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `FileProcessingError` | class | core | `class FileProcessingError extends NamedError("FileProcessingError")<{ message: string }> {}` | A NamedError failure class, not a schema class. If it must cross a process boundary see Q-C11-09. The upstream "always return the failure" comment survives as `return fail(...)`. |

## You already have this

Nothing in this module is replaced by the platform alone: every row maps to a better-effect API (`core` or `package`), shown in the table above. The nearest built-ins are the language features used in the recipe (`async`/`await`, `switch`, `??`).

## Use these instead

Nothing to install: `async`/`await` and a class were already the generator. Everything here is `@better-effect/core`.

- Nothing to install: this is covered by the language and `@better-effect/*` packages.

## Notes and gaps

- Q-C01-01 (open): should the better-effect cookbook mirror the upstream ai-docs set page for page (same 30 recipe modules, same order, including the HTTP server fixtures), or be regrouped by better-effect package (@better-effect/core, @better-effect/stream, @better-effect/wire, ...)? Assumption used here: one recipe per upstream module.
- `Effect.gen` is the generator-as-do-notation trick; here the body is an `async` function and `await use(sub)` replaces `yield*` (see `Effect#gen` in C08).
- Span attributes (`method: "Effect.gen"`): see Q-C12-02 (`traced` span options).
- Logging in the body goes through the logger dep: Q-C09-06 (ambient or declared).
- Question ids referenced in this module: Q-C11-09.
- Upstream prose and code are not reproduced (ST-46); only names and behaviour are described.

---
<!-- file: api/ai-docs/01_effect/01_basics/02_effect-fn.md -->

# ai-docs/01_effect/01_basics/02_effect-fn → better-effect

Upstream purpose: Contrasts a traced named function with an untraced one, both written with generators, plus a tagged error. In better-effect both are plain functions that return an op; tracing is opt-in by wrapping in `traced`.

Upstream file: `ai-docs/src/01_effect/01_basics/02_effect-fn.ts`

Module disposition: core → recipe on page "Writing ops"

Package fate: see package summary (ai-docs: not shipped as a package; examples become cookbook recipes, Q-C01-01)

## Recipe in better-effect

```ts reference
// traced: the span name is the function name
const effectFunction = (n: number) =>
  traced("effectFunction", op<{ errors: SomeError; deps: { log: Logger } }>('effectFunction')(async ({ deps, fail }) => {
    deps.log.info("Received number", n);
    return fail(new SomeError({ message: "Failed to read the file" }));
  }));
// untraced (library code, hot paths): same function without the wrapper
const validateBatchSize = (size: number) =>
  op<{ errors: SomeError }>('validateBatchSize')(async ({ fail }) =>
    Number.isInteger(size) && size > 0 ? size : fail(new SomeError({ message: "Batch size must be a positive integer" })));
```

## Exports (3)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `effectFunction` | const | core | `const effectFunction = (n: number) => traced("effectFunction", op<{ errors: SomeError; deps: { log: Logger } }>('effectFunction')(async ({ deps, fail }) => { deps.log.info("Received number", n); return fail(new SomeError({ message: "Failed to read the file" })); }))` | Trailing catch and `annotateLogs` become `orElse(...)` outside the op and a child logger (Q-C09-06). Q-C12-02 for span options. |
| `validateBatchSize` | const | core | `const validateBatchSize = (size: number) => op<{ errors: SomeError }>('validateBatchSize')(async ({ fail }) => Number.isInteger(size) && size > 0 ? size : fail(new SomeError({ message: "Batch size must be a positive integer" })))` | `fnUntraced` is "do not wrap in `traced`". The upstream advice to avoid functions that only wrap an `Effect.gen` is the same as: do not wrap an `op` in a function that adds nothing. |
| `SomeError` | class | core | `class SomeError extends NamedError("SomeError")<{ message: string }> {}` | Same shape as `FileProcessingError`. |

## You already have this

Nothing in this module is replaced by the platform alone: every row maps to a better-effect API (`core` or `package`), shown in the table above. The nearest built-ins are the language features used in the recipe (`async`/`await`, `switch`, `??`).

## Use these instead

Nothing to install: a function that returns an `op` is the whole feature.

- Nothing to install: this is covered by the language and `@better-effect/*` packages.

## Notes and gaps

- `Effect.fn("name")` bundled three things: a generator, a span and extra pipe stages. Here they are three visible things: a function, `traced`, and `orElse` where you want a handler.
- Question ids referenced in this module: Q-C09-06, Q-C12-02.
- Upstream prose and code are not reproduced (ST-46); only names and behaviour are described.

---
<!-- file: api/ai-docs/01_effect/01_basics/10_creating-effects.md -->

# ai-docs/01_effect/01_basics/10_creating-effects → better-effect

Upstream purpose: Catalogue of ways to lift a value, a synchronous side effect, throwing sync code, a Promise API, a nullable value and a callback API into an effect. In better-effect most of these are plain language features; only the Promise lift is a named helper.

Upstream file: `ai-docs/src/01_effect/01_basics/10_creating-effects.ts`

Module disposition: platform → platform-note section "Creating effects (upstream: succeed, sync, try, tryPromise, fromNullishOr, callback)" in page "Writing ops"

Package fate: see package summary (ai-docs: not shipped as a package; examples become cookbook recipes, Q-C01-01)

## Recipe in better-effect

```ts reference
const fromValue = { env: "prod", retries: 3 };                     // a value is a value
const stamp = op()(async ({ now }) => now());                     // ambient clock, not Date.now()
const parsePayload = (input: string) => op<{ errors: InvalidPayload }>('parsePayload')(async ({ fail }) => {
  try { return JSON.parse(input) as { userId: number }; } catch (cause) { return fail(new InvalidPayload({ input, cause })); }
});
const fetchUser = (userId: number) => airlock({ classify: (cause) => new UserLookupError({ userId, cause }) })(() => lookup(userId));
const workspace = op<{ errors: MissingWorkspaceId }>('workspace')(async ({ fail }) => headers.get("x-workspace-id") ?? fail(new MissingWorkspaceId()));
const after10ms = (signal: AbortSignal) => new Promise<number>((resolve, reject) => {
  const id = setTimeout(() => resolve(200), 10);
  signal.addEventListener("abort", () => { clearTimeout(id); reject(signal.reason); }, { once: true });
});
```

## Exports (6)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `fromValue` | const | platform | `const fromValue = { env: "prod", retries: 3 }` | A value in memory is a value. If a call site needs an op: `op()(async () => value)`. The wrapper for "this is already here" is the thing itself. |
| `fromSyncSideEffect` | const | core | `op()(async ({ now }) => now())` | Upstream wraps `Date.now()`; better-effect reads the ambient clock so `fakeClock` works (CC-04). Any other sync side effect is just a line in the body. |
| `parsePayload` | const | platform | `try { return JSON.parse(input) } catch (cause) { return fail(new InvalidPayload({ input, cause })) }` | Same as `Effect#try` in C08: a native `try`/`catch` and a typed `fail`. |
| `fetchUser` | const | core | `airlock({ classify: (cause) => new UserLookupError({ userId, cause }) })((signal) => lookup(userId, { signal }))` | Same as `Effect#tryPromise`. The signal is handed to the API so cancellation reaches it (CC-02). |
| `fromNullishHeader` | const | platform | `headers.get("x-workspace-id") ?? fail(new MissingWorkspaceId())` | Nullish coalescing replaces the Option-to-effect bridge. |
| `fromCallback` | const | platform | `await new Promise<number>((resolve, reject) => { const id = setTimeout(() => resolve(200), 10); signal.addEventListener("abort", () => { clearTimeout(id); reject(signal.reason); }, { once: true }); })` | The returned finalizer becomes the abort listener. For a timer specifically: `await sleep(10)`. Lift with `airlock` to type a failure. |

## You already have this

### Platform built-ins

- `fromValue` (const): `const fromValue = { env: "prod", retries: 3 }`
- `parsePayload` (const): `try { return JSON.parse(input) } catch (cause) { return fail(new InvalidPayload({ input, cause })) }`
- `fromNullishHeader` (const): `headers.get("x-workspace-id") ?? fail(new MissingWorkspaceId())`
- `fromCallback` (const): `await new Promise<number>((resolve, reject) => { const id = setTimeout(() => resolve(200), 10); signal.addEventListener("abort", () => { clearTimeout(id); reject(signal.reason); }, { once: true }); })`

The remaining rows map to better-effect APIs and are covered in the table above.

## Use these instead

Nothing to install: `Promise`, `try`/`catch`, `??` and `AbortSignal`. Six constructors, zero imports.

- Nothing to install: this is covered by the language and `@better-effect/*` packages.

## Notes and gaps

- The three error classes in the upstream file (`InvalidPayload`, `UserLookupError`, `MissingWorkspaceId`) are not exported, so they have no rows; each is a `NamedError` class (see `FileProcessingError`).
- Upstream prose and code are not reproduced (ST-46); only names and behaviour are described.

---
<!-- file: api/ai-docs/01_effect/02_schema/10_schema-basics.md -->

# ai-docs/01_effect/02_schema/10_schema-basics → better-effect

Upstream purpose: Defines a validated domain class, derives its decoded and encoded types, reuses decoders and encoders at the edges, and maps parse errors to an app error. In better-effect the schema is any Standard Schema validator and `decode(schema)` from `@better-effect/schema` makes it an op.

Upstream file: `ai-docs/src/01_effect/02_schema/10_schema-basics.ts`

Module disposition: standard → recipe on page "Validation with Standard Schema"; `decode(schema)` from `@better-effect/schema`

Package fate: see package summary (ai-docs: not shipped as a package; examples become cookbook recipes, Q-C01-01)

## Recipe in better-effect

```ts reference
import * as z from 'zod/mini';   // any Standard Schema validator works
const User = z.object({
  id: z.int(),
  name: z.string().check(z.minLength(1)),
  email: z.string(),
  role: z.enum(["admin", "member"]),
});
type User = z.output<typeof User>;
type UserEncoded = z.input<typeof User>;
const decodeUser = decode(User);                                   // (input: unknown) => Op<User, ParseError>
const parseUserPayload = (input: unknown) =>
  mapError(decodeUser(input), (e) => new InvalidUserPayload({ message: e.message }));
```

## Exports (7)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `User` | class | standard | `const User = z.object({ id: z.int(), name: z.string().check(z.minLength(1)), email: z.string(), role: z.enum(["admin", "member"]) })` | No class that is also a validator (C-07). The domain type is inferred; if you want a nominal class, write one and construct it after `decode`. |
| `UserType` | type | standard | `type User = z.output<typeof User>` | Value and type share one name, as is idiomatic. |
| `UserEncoded` | type | standard | `type UserEncoded = z.input<typeof User>` | Standard Schema exposes input and output types through `StandardSchemaV1.InferInput` / `InferOutput` as well. |
| `decodeUser` | const | package | `const decodeUser = decode(User)` | Curried `decode(schema)(input)` (C11 convention) returning an op that fails with `ParseError`. Q-P03-03 (applied in R-B: curried; user to confirm, H1 §6) records the `decode(schema, input)` alternative. |
| `encodeUser` | const | open | Q-C08-11. Today: for a transform-free schema, nothing: `JSON.stringify(user)`; for transforming schemas write the inverse by hand | Standard Schema describes validation, not the inverse direction. Question: does `@better-effect/schema` ship `encode(schema)`, and for which validators? (Q-C08-11). |
| `InvalidUserPayload` | class | core | `class InvalidUserPayload extends NamedError("InvalidUserPayload")<{ message: string }> {}` | App-declared failure (CC-01). |
| `parseUserPayload` | const | core | `const parseUserPayload = (input: unknown) => mapError(decodeUser(input), (e) => new InvalidUserPayload({ message: e.message }))` | Reuse the decoder; map the failure at the edge. |

## You already have this

### Standards and ecosystem contracts

- `User` (class): `const User = z.object({ id: z.int(), name: z.string().check(z.minLength(1)), email: z.string(), role: z.enum(["admin", "member"]) })`
- `UserType` (type): `type User = z.output<typeof User>`
- `UserEncoded` (type): `type UserEncoded = z.input<typeof User>`

The remaining rows map to better-effect APIs and are covered in the table above.

## Use these instead

`@effect/schema`-style classes needed a runtime of their own; a validator that speaks Standard Schema needs a `import`.

- [`valibot`](https://www.npmjs.com/package/valibot) (1.5.0): schema validation; small, tree-shakeable, implements Standard Schema (the dialect of these snippets).
- [`zod`](https://www.npmjs.com/package/zod) (4.6.7): schema validation; implements Standard Schema, huge ecosystem; same `decode(schema)` call.
- [`arktype`](https://www.npmjs.com/package/arktype) (2.2.10): schema validation; implements Standard Schema, schemas written as type strings.

## Notes and gaps

- Snippets use valibot spelling (`v.`); say "any Standard Schema validator" on the page.
- Upstream uses a class id string `path/to/module/User`; nothing replaces it, there is no registry.
- Question ids referenced in this module: Q-P03-03 (applied in R-B: curried; user to confirm, H1 §6), Q-C08-11.
- Upstream prose and code are not reproduced (ST-46); only names and behaviour are described.

---
<!-- file: api/ai-docs/01_effect/03_services/01_service.md -->

# ai-docs/01_effect/03_services/01_service → better-effect

Upstream purpose: Shows the default way to declare a service: a class that extends a service base with an interface, a string key, a static layer and a service type extractor. In better-effect a service is a TypeScript interface (the port) plus a name in the deps object; the layer is a factory in `wire`.

Upstream file: `ai-docs/src/01_effect/03_services/01_service.ts`

Module disposition: not-needed → recipe on page "Dependencies and wiring": interface + deps entry + `wire` factory

Package fate: see package summary (ai-docs: not shipped as a package; examples become cookbook recipes, Q-C01-01)

## Recipe in better-effect

```ts reference
interface Database { query(sql: string): Op<unknown[], DatabaseError, {}>; }
class DatabaseError extends NamedError("DatabaseError")<{ cause: unknown }> {}
// consumer declares the dep by name
const listUsers = op<{ errors: DatabaseError; deps: { db: Database } }>('listUsers')(async ({ deps, use }) => use(deps.db.query("select * from users")));
// composition root
await using deps = await wire({
  db: (): Database => ({ query: (sql) => op()(async () => [{ id: 1, name: "Alice" }, { id: 2, name: "Bob" }]) }),
});
```

## Exports (3)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Database` | class | not-needed | `interface Database { query(sql: string): Op<unknown[], DatabaseError, {}> }  // deps: { db: Database }` | No service key (C-07, CC-03): the name in the deps object is the key. The static `layer` is a factory in `wire({ db: () => ... })`. |
| `DatabaseError` | class | core | `class DatabaseError extends NamedError("DatabaseError")<{ cause: unknown }> {}` | In real code use the app-wide `DbError` catch-all (C29 convention). |
| `DatabaseService` | type | not-needed | `type DatabaseService = Database` | There is no wrapper type to peel; the interface is the service type. |

## You already have this

### Not needed in better-effect

- `Database` (class): `interface Database { query(sql: string): Op<unknown[], DatabaseError, {}> }  // deps: { db: Database }`
- `DatabaseService` (type): `type DatabaseService = Database`

The remaining rows map to better-effect APIs and are covered in the table above.

## Use these instead

Nothing to install: an `interface`, an object and a function. The service key was a string you had to keep unique; the property name is free and checked.

- Nothing to install: this is covered by the language and `@better-effect/*` packages.

## Notes and gaps

- The upstream string identifier convention (package + path) disappears with the key.
- Upstream prose and code are not reproduced (ST-46); only names and behaviour are described.

---
<!-- file: api/ai-docs/01_effect/03_services/10_reference.md -->

# ai-docs/01_effect/03_services/10_reference → better-effect

Upstream purpose: Defines a configuration value or feature flag as a service with a default so callers need not provide it. In better-effect it is an optional dep with `??` and, for real flags, config.

Upstream file: `ai-docs/src/01_effect/03_services/10_reference.ts`

Module disposition: not-needed → section "Optional deps with defaults (upstream: Context.Reference)" in page "Dependencies and wiring"

Package fate: see package summary (ai-docs: not shipped as a package; examples become cookbook recipes, Q-C01-01)

## Recipe in better-effect

```ts reference
const handler = op<{ deps: { featureFlag?: boolean } }>('handler')(async ({ deps }) => {
  const enabled = deps.featureFlag ?? false;   // default lives at the use site
  // ...
});
```

## Exports (1)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `FeatureFlag` | const | not-needed | `deps: { featureFlag?: boolean }  // read as deps.featureFlag ?? false` | Same target as `Context#Reference` in C08. For flags that change at runtime see the feature-flag work (not a library concern). |

## You already have this

### Not needed in better-effect

- `FeatureFlag` (const): `deps: { featureFlag?: boolean }  // read as deps.featureFlag ?? false`


## Use these instead

Nothing to install: an optional property and `??`.

- Nothing to install: this is covered by the language and `@better-effect/*` packages.

## Notes and gaps

- Upstream prose and code are not reproduced (ST-46); only names and behaviour are described.

---
<!-- file: api/ai-docs/01_effect/03_services/20_layer-composition.md -->

# ai-docs/01_effect/03_services/20_layer-composition → better-effect

Upstream purpose: Builds a database client layer from config, a repository service that depends on it, and shows the two ways to compose them (hide the client or keep it visible). In better-effect both ways are the same `wire` call; what is visible is decided by the type you export.

Upstream file: `ai-docs/src/01_effect/03_services/20_layer-composition.ts`

Module disposition: package → recipe on page "Dependencies and wiring": `wire` with named factories; db is a Kysely/Drizzle dep (recipe, Q-C29-01)

Package fate: see package summary (ai-docs: not shipped as a package; examples become cookbook recipes, Q-C01-01)

## Recipe in better-effect

```ts reference
const config = z.object({ DATABASE_URL: z.url() });
await using deps = await wire({
  db: ({ config }: { config: Config }) => new Kysely<DB>({ dialect: new PostgresDialect({ pool: new Pool({ connectionString: config.DATABASE_URL }) }) }),
  users: ({ db }: { db: Db }) => makeUserRepository(db),
});
// "layer" (hide db): export type Deps = Pick<typeof deps, "users">
// "layerWithSqlClient" (keep db): export type Deps = typeof deps
const findById = (id: string) => op<{ errors: UserRepositoryError; deps: { db: Kysely<DB> } }>('findById')(async ({ deps, use }) =>
  use(airlock({ classify: (reason) => new UserRepositoryError({ reason: toDbError(reason) }) })((signal) => deps.db.selectFrom("users").select(["id", "name"]).where("id", "=", id).executeTakeFirst({ signal }))));
```

## Exports (3)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `SqlClientLayer` | const | recipe | `wire({ db: ({ config }: { config: Config }) => new Kysely<DB>({ dialect: new PostgresDialect({ pool: new Pool({ connectionString: config.DATABASE_URL }) }) }) })` | A Kysely (or Drizzle) instance as the `db` dep; Q-C29-01 for the assumed recipe helpers. The redacted URL is `redacted`/`reveal` from `@better-effect/config`. |
| `UserRespositoryError` | class | core | `class UserRespositoryError extends NamedError("UserRespositoryError")<{ reason: DbError }> {}` | Upstream spelling (sic) preserved as the export name. Flat NamedError with `DbError` catch-all (C29). |
| `UserRepository` | class | not-needed | `interface UserRepository { findById(id: string): Op<{ id: string; name: string } \| undefined, UserRepositoryError, {}> }  // wire({ users: ({ db }: { db: Db }) => makeUserRepository(db) })` | Service class, `layerNoDeps`, `layer` and `layerWithSqlClient` all become one `wire` line. `Layer.provide` vs `Layer.provideMerge` is only "does the exported type mention `db`". Option becomes `T \| undefined`. Note: the upstream query interpolates the id inside quotes in a template; with a query builder the value is always a bound parameter. |

## You already have this

### Not needed in better-effect

- `UserRepository` (class): `interface UserRepository { findById(id: string): Op<{ id: string; name: string } | undefined, UserRepositoryError, {}> }  // wire({ users: ({ db }: { db: Db }) => makeUserRepository(db) })`

The remaining rows map to better-effect APIs and are covered in the table above.

## Use these instead

`Layer.provide` and `Layer.provideMerge` differ by one word and a whiteboard; `wire` differs by nothing.

- [`kysely`](https://www.npmjs.com/package/kysely) (0.29.9): typed SQL query builder; plain promises, `signal` forwarded to `execute`, MIT.
- [`drizzle-orm`](https://www.npmjs.com/package/drizzle-orm) (0.45.4): typed SQL toolkit; table-first alternative, Apache-2.0, no runtime of its own.
- [`pg`](https://www.npmjs.com/package/pg) (8.23.1): PostgreSQL driver; the driver under both.

## Notes and gaps

- Config error type (`ConfigError`): config is read once in `wire`; see Q-C09-04 for typed wire failures.
- Question ids referenced in this module: Q-C29-01.
- Upstream prose and code are not reproduced (ST-46); only names and behaviour are described.

---
<!-- file: api/ai-docs/01_effect/03_services/20_layer-unwrap.md -->

# ai-docs/01_effect/03_services/20_layer-unwrap → better-effect

Upstream purpose: Chooses between an in-memory and a remote implementation of a service by reading config, using layer unwrapping. In better-effect it is an `if` inside a `wire` factory.

Upstream file: `ai-docs/src/01_effect/03_services/20_layer-unwrap.ts`

Module disposition: not-needed → recipe on page "Dependencies and wiring": choose the implementation in the factory

Package fate: see package summary (ai-docs: not shipped as a package; examples become cookbook recipes, Q-C01-01)

## Recipe in better-effect

```ts reference
interface MessageStore { append(message: string): Op<void, never, {}>; all(): Op<readonly string[], never, {}>; }
const makeInMemory = (): MessageStore => { const messages: string[] = []; return { append: (m) => op()(async () => { messages.push(m); }), all: () => op()(async () => [...messages]) }; };
const makeRemote = (url: URL): MessageStore => { /* open connection; prefix with url.host */ return makeInMemory(); };
await using deps = await wire({
  config: () => config(AppConfig, envSource(process.env)),    // MESSAGE_STORE_IN_MEMORY (boolean, default false), MESSAGE_STORE_URL
  store: ({ config }: { config: Config }) => (config.inMemory ? makeInMemory() : makeRemote(config.url)),
});
```

## Exports (2)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `MessageStoreError` | class | core | `class MessageStoreError extends NamedError("MessageStoreError")<{ cause: unknown }> {}` | Declared only if opening the remote store can fail with a typed failure (Q-C09-04). |
| `MessageStore` | class | not-needed | `wire({ store: ({ config }: { config: Config }) => (config.inMemory ? makeInMemory() : makeRemote(config.url)) })` | The service class, `layerInMemory`, `layerRemote` and `Layer.unwrap` collapse into a ternary. A getter-style member (`all`) is a method returning an op, or a plain async function if no failure needs declaring. |

## You already have this

### Not needed in better-effect

- `MessageStore` (class): `wire({ store: ({ config }: { config: Config }) => (config.inMemory ? makeInMemory() : makeRemote(config.url)) })`

The remaining rows map to better-effect APIs and are covered in the table above.

## Use these instead

Nothing to install: a ternary, which is what `Layer.unwrap` was a Layer-shaped way to say.

- Nothing to install: this is covered by the language and `@better-effect/*` packages.

## Notes and gaps

- Same disposition as `Layer#unwrap` (C09, package: `wire`).
- Question ids referenced in this module: Q-C09-04.
- Upstream prose and code are not reproduced (ST-46); only names and behaviour are described.

---
<!-- file: api/ai-docs/01_effect/04_errors/01_error-handling.md -->

# ai-docs/01_effect/04_errors/01_error-handling → better-effect

Upstream purpose: Declares two tagged errors, recovers from several of them with one handler, then handles one tag specifically with a catch-all behind it. In better-effect handled tags leave the error type and the catch-all is `orElse`.

Upstream file: `ai-docs/src/01_effect/04_errors/01_error-handling.ts`

Module disposition: core → recipe on page "Errors": `recover` and `orElse`

Package fate: see package summary (ai-docs: not shipped as a package; examples become cookbook recipes, Q-C01-01)

## Recipe in better-effect

```ts reference
declare const loadPort: (input: string) => Op<number, BadPortInput | ReservedPortError, {}>;
const recovered = recover(loadPort("80"), { BadPortInput: () => 3000, ReservedPortError: () => 3000 });  // E = never
const withFinalFallback = orElse(recover(loadPort("invalid"), { ReservedPortError: () => 3000 }), () => 3000);
```

## Exports (4)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `ParseError` | class | core | `class BadPortInput extends NamedError("BadPortInput")<{ input: string; message: string }> {}` | Renamed from upstream `ParseError` (R-B): `@better-effect/schema` exports `ParseError` for decode failures, so app-defined parse errors get domain names. |
| `ReservedPortError` | class | core | `class ReservedPortError extends NamedError("ReservedPortError")<{ port: number }> {}` | Integer-ness is a validator concern, not a type. |
| `recovered` | const | core | `recover(loadPort("80"), { BadPortInput: () => 3000, ReservedPortError: () => 3000 })` | One handler per tag; both tags handled, so the result type has no error. |
| `withFinalFallback` | const | core | `orElse(recover(loadPort("invalid"), { ReservedPortError: () => 3000 }), () => 3000)` | `Effect#catch` is `orElse` (C08). |

## You already have this

Nothing in this module is replaced by the platform alone: every row maps to a better-effect API (`core` or `package`), shown in the table above. The nearest built-ins are the language features used in the recipe (`async`/`await`, `switch`, `??`).

## Use these instead

Nothing to install: it is `@better-effect/core`.

- Nothing to install: this is covered by the language and `@better-effect/*` packages.

## Notes and gaps

- `catchTag` with an array of tags is a handler map with the same function listed twice, or one named function: `const toDefault = () => 3000`.
- Upstream prose and code are not reproduced (ST-46); only names and behaviour are described.

---
<!-- file: api/ai-docs/01_effect/04_errors/10_catch-tags.md -->

# ai-docs/01_effect/04_errors/10_catch-tags → better-effect

Upstream purpose: Handles several tagged errors in one place with a handler per tag. In better-effect that is `recover` with a handler map.

Upstream file: `ai-docs/src/01_effect/04_errors/10_catch-tags.ts`

Module disposition: core → recipe on page "Errors": `recover(op, { Tag: handler })`

Package fate: see package summary (ai-docs: not shipped as a package; examples become cookbook recipes, Q-C01-01)

## Recipe in better-effect

```ts reference
declare const fetchUser: (id: string) => Op<string, ValidationError | NetworkError, {}>;
const userOrFallback = recover(fetchUser("123"), {
  ValidationError: (e) => "Validation failed: " + e.message,
  NetworkError: (e) => "Network request failed with status " + e.statusCode,
});
```

## Exports (3)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `ValidationError` | class | core | `class ValidationError extends NamedError("ValidationError")<{ message: string }> {}` |  |
| `NetworkError` | class | core | `class NetworkError extends NamedError("NetworkError")<{ statusCode: number }> {}` | Failures are flat NamedError unions; retryability lives in retry options, not on the error. |
| `userOrFallback` | const | core | `recover(fetchUser("123"), { ValidationError: (e) => "Validation failed: " + e.message, NetworkError: (e) => "Network request failed with status " + e.statusCode })` | Same as `Effect#catchTags` (C08). The compiler checks the keys are real tags. |

## You already have this

Nothing in this module is replaced by the platform alone: every row maps to a better-effect API (`core` or `package`), shown in the table above. The nearest built-ins are the language features used in the recipe (`async`/`await`, `switch`, `??`).

## Use these instead

Nothing to install: object keys and the compiler.

- Nothing to install: this is covered by the language and `@better-effect/*` packages.

## Notes and gaps

- Upstream prose and code are not reproduced (ST-46); only names and behaviour are described.

---
<!-- file: api/ai-docs/01_effect/04_errors/20_reason-errors.md -->

# ai-docs/01_effect/04_errors/20_reason-errors → better-effect

Upstream purpose: Shows an error that carries a nested tagged "reason" and three ways to handle it: one reason, several reasons, or lifting reasons into the error channel. better-effect prefers a flat tagged union and a `switch` when nesting is kept.

Upstream file: `ai-docs/src/01_effect/04_errors/20_reason-errors.ts`

Module disposition: not-needed → recipe on page "Errors": flat NamedError union (preferred) or `switch (e.reason.name)` inside the handler

Package fate: see package summary (ai-docs: not shipped as a package; examples become cookbook recipes, Q-C01-01)

## Recipe in better-effect

```ts reference
// Preferred: flatten. Three failures instead of one wrapper with a reason.
class RateLimitError extends NamedError("RateLimitError")<{ retryAfter: number }> {}
class QuotaExceededError extends NamedError("QuotaExceededError")<{ limit: number }> {}
class SafetyBlockedError extends NamedError("SafetyBlockedError")<{ category: string }> {}
declare const callModel: Op<string, RateLimitError | QuotaExceededError | SafetyBlockedError, {}>;
const handled = recover(callModel, {
  RateLimitError: (r) => "Back off for " + r.retryAfter + " seconds",
  QuotaExceededError: (r) => "Increase quota beyond " + r.limit,
  SafetyBlockedError: (r) => "Blocked by safety category: " + r.category,
});
// If you keep the wrapper (AiError { reason }), switch inside one handler:
const nested = recover(callModelNested, { AiError: (e) => { switch (e.reason.name) { case "RateLimitError": return "Retry after " + e.reason.retryAfter + " seconds"; default: return "Model call failed: " + e.reason.name; } } });
```

## Exports (7)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `RateLimitError` | class | core | `class RateLimitError extends NamedError("RateLimitError")<{ retryAfter: number }> {}` | Seconds as in the upstream example; better-effect durations are milliseconds elsewhere (`retryAfterMs`, C22 convention), so name the unit in the field. |
| `QuotaExceededError` | class | core | `class QuotaExceededError extends NamedError("QuotaExceededError")<{ limit: number }> {}` |  |
| `SafetyBlockedError` | class | core | `class SafetyBlockedError extends NamedError("SafetyBlockedError")<{ category: string }> {}` |  |
| `AiError` | class | core | `class AiError extends NamedError("AiError")<{ reason: RateLimitError \| QuotaExceededError \| SafetyBlockedError }> {}` | Cross-reference: the real AI error shape (wrapper with reason vs flat union) belongs to the core AI batch C07. Nothing is decided here. |
| `handleOneReason` | const | not-needed | `recover(callModel, { AiError: (e) => { switch (e.reason.name) { case "RateLimitError": return "Retry after " + e.reason.retryAfter + " seconds"; default: return "Model call failed for reason: " + e.reason.name; } } })` | Same as `Effect#catchReason` (C08): a `switch` inside the handler. With a flat union: a plain handler map. |
| `handleMultipleReasons` | const | not-needed | `recover(callModel, { AiError: (e) => { switch (e.reason.name) { case "RateLimitError": return "Retry after " + e.reason.retryAfter + " seconds"; case "QuotaExceededError": return "Quota exceeded at " + e.reason.limit + " tokens"; default: throw new Error("unhandled reason", { cause: e }); } } })` | Same as `Effect#catchReasons`. Leaving a reason unhandled is a rethrow here, or a `fail(e)` to keep it typed. |
| `unwrapAndHandle` | const | not-needed | `recover(callModel, { RateLimitError: (r) => "Back off for " + r.retryAfter + " seconds", QuotaExceededError: (r) => "Increase quota beyond " + r.limit, SafetyBlockedError: (r) => "Blocked by safety category: " + r.category })` | With a flat union, `unwrapReason` has nothing to unwrap: the reasons already are the errors. |

## You already have this

### Not needed in better-effect

- `handleOneReason` (const): `recover(callModel, { AiError: (e) => { switch (e.reason.name) { case "RateLimitError": return "Retry after " + e.reason.retryAfter + " seconds"; default: return "Model call failed for reason: " + e.reason.name; } } })`
- `handleMultipleReasons` (const): `recover(callModel, { AiError: (e) => { switch (e.reason.name) { case "RateLimitError": return "Retry after " + e.reason.retryAfter + " seconds"; case "QuotaExceededError": return "Quota exceeded at " + e.reason.limit + " tokens"; default: throw new Error("unhandled reason", { cause: e }); } } })`
- `unwrapAndHandle` (const): `recover(callModel, { RateLimitError: (r) => "Back off for " + r.retryAfter + " seconds", QuotaExceededError: (r) => "Increase quota beyond " + r.limit, SafetyBlockedError: (r) => "Blocked by safety category: " + r.category })`

The remaining rows map to better-effect APIs and are covered in the table above.

## Use these instead

Nothing to install: a `switch` on a string tag, which the compiler already checks for exhaustiveness.

- Nothing to install: this is covered by the language and `@better-effect/*` packages.

## Notes and gaps

- Cross-reference to C07 for the AI error model; record only.
- Upstream prose and code are not reproduced (ST-46); only names and behaviour are described.

---
<!-- file: api/ai-docs/01_effect/05_resources/10_acquire-release.md -->

# ai-docs/01_effect/05_resources/10_acquire-release → better-effect

Upstream purpose: Creates an SMTP transport when a service is built and closes it when the service is torn down, then builds a mailer service on top. In better-effect the resource is created in a `wire` factory that returns a disposable object, and the mailer is a plain factory over it.

Upstream file: `ai-docs/src/01_effect/05_resources/10_acquire-release.ts`

Module disposition: not-needed → recipe on page "Resources and cleanup": `wire` factory returning an `AsyncDisposable`

Package fate: see package summary (ai-docs: not shipped as a package; examples become cookbook recipes, Q-C01-01)

## Recipe in better-effect

```ts reference
class SmtpError extends NamedError("SmtpError")<{ cause: unknown }> {}
interface Smtp { send(m: { to: string; subject: string; body: string }): Op<void, SmtpError, {}>; }
await using deps = await wire({
  config: () => config(AppConfig, envSource(process.env)),                         // SMTP_USER, SMTP_PASS (redacted)
  smtp: async ({ config }): Promise<Smtp & AsyncDisposable> => {
    const transporter = createTransport({ host: "smtp.example.com", port: 587, secure: false, auth: { user: config.SMTP_USER, pass: reveal(config.SMTP_PASS) } });
    return {
      send: (m) => airlock({ classify: (cause) => new SmtpError({ cause }) })(() => transporter.sendMail({ from: "Acme Cloud <cloud@acme.com>", to: m.to, subject: m.subject, text: m.body }).then(() => undefined)),
      async [Symbol.asyncDispose]() { transporter.close(); },
    };
  },
  mailer: ({ smtp, log }: { smtp: Smtp; log: Logger }) => makeMailer(smtp, log),
});   // leaving scope closes the transporter, in reverse order of creation
```

## Exports (4)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `SmtpError` | class | core | `class SmtpError extends NamedError("SmtpError")<{ cause: unknown }> {}` | Upstream extends an untagged error base here; better-effect failures are always NamedError. |
| `Smtp` | class | not-needed | `interface Smtp { send(m: { to: string; subject: string; body: string }): Op<void, SmtpError, {}> }  // wire({ smtp: async ({ config }: { config: Config }) => ({ send, [Symbol.asyncDispose]() { transporter.close() } }) })` | `acquireRelease` is the factory plus `Symbol.asyncDispose` (same as `Effect#acquireRelease`, C08). `Config.Redacted` is `redacted`/`reveal` from `@better-effect/config` (From pages). |
| `MailerError` | class | core | `class MailerError extends NamedError("MailerError")<{ reason: SmtpError }> {}` | Wrapping a failure in a domain failure: keep the cause field; no `reason` unwrapping needed. |
| `Mailer` | class | not-needed | `const makeMailer = (smtp: Smtp, log: Logger) => ({ sendWelcomeEmail: (to: string) => traced("Mailer.sendWelcomeEmail", op<{ errors: MailerError }>('sendWelcomeEmail')(async ({ use }) => { await use(mapError(smtp.send({ to, subject: "Welcome to Acme Cloud!", body: "Thanks for signing up for Acme Cloud. We are glad to have you!" }), (reason) => new MailerError({ reason }))); log.info("Sent welcome email to " + to); })) })` | `Layer.provide(Smtp.layer)` is the dependency order inside `wire`; there is nothing to provide by hand. |

## You already have this

### Not needed in better-effect

- `Smtp` (class): `interface Smtp { send(m: { to: string; subject: string; body: string }): Op<void, SmtpError, {}> }  // wire({ smtp: async ({ config }: { config: Config }) => ({ send, [Symbol.asyncDispose]() { transporter.close() } }) })`
- `Mailer` (class): `const makeMailer = (smtp: Smtp, log: Logger) => ({ sendWelcomeEmail: (to: string) => traced("Mailer.sendWelcomeEmail", op<{ errors: MailerError }>('sendWelcomeEmail')(async ({ use }) => { await use(mapError(smtp.send({ to, subject: "Welcome to Acme Cloud!", body: "Thanks for signing up for Acme Cloud. We are glad to have you!" }), (reason) => new MailerError({ reason }))); log.info("Sent welcome email to " + to); })) })`

The remaining rows map to better-effect APIs and are covered in the table above.

## Use these instead

`acquireRelease` needed a scope; `Symbol.asyncDispose` needed an object.

- [`nodemailer`](https://www.npmjs.com/package/nodemailer) (10.6.1): send email over SMTP; the library the example already wraps; promise API. Licence is MIT-0, permissive, but outside the usual list, so not recorded in `libs`.

## Notes and gaps

- Disposal order and what happens when a factory throws halfway: Q-C09-04 (typed wire failures) covers the failure side.
- Upstream prose and code are not reproduced (ST-46); only names and behaviour are described.

---
<!-- file: api/ai-docs/01_effect/05_resources/30_layer-map.md -->

# ai-docs/01_effect/05_resources/30_layer-map → better-effect

Upstream purpose: Builds one database pool per tenant on demand, shares it between callers, closes it after an idle period and lets you force a rebuild. The better-effect answer is the accepted `keyed` map from `@better-effect/wire`.

Upstream file: `ai-docs/src/01_effect/05_resources/30_layer-map.ts`

Module disposition: new-in-be → `@better-effect/wire` `keyed(...)` (N-C09-04, reused)

Package fate: see package summary (ai-docs: not shipped as a package; examples become cookbook recipes, Q-C01-01)

## Recipe in better-effect

```ts reference
const pools = keyed((tenantId: string): Promise<DatabasePool & AsyncDisposable> => openTenantPool(tenantId), { idleTtl: 60_000 });
const queryUsers = (tenantId: string) => op<{ errors: DatabaseQueryError }>('queryUsers')(async ({ use }) => {
  await using lease = scope();                            // releases the pool reference when the op ends
  const pool = await use(lease.adopt(pools.get(tenantId))); // first call builds; later calls share until idle
  return use(pool.query("SELECT id, email FROM users ORDER BY id"));
});
pools.invalidate("acme");                                 // rebuild on next use
```

## Exports (3)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `DatabasePool` | class | not-needed | `interface DatabasePool { tenantId: string; connectionId: number; query(sql: string): Op<readonly UserRecord[], DatabaseQueryError, {}> }` | Service class becomes an interface; the per-tenant `layer` factory is the `keyed` lookup function. The `acquireRelease` log on close is `[Symbol.asyncDispose]`. |
| `PoolMap` | class | new-in-be | `const pools = keyed((tenantId: string) => openTenantPool(tenantId), { idleTtl: 60_000 })` | N-C09-04 (+ N-C10-03, N-C10-04 idleTtl). C09 recorded `LayerMap#Service` as "not-needed: a dep entry"; this row is the same thing seen as a dep entry (`wire({ pools: () => keyed(...) })`). The static-set variant (`layers: { acme, globex }`) is a plain object of pools, no map needed. |
| `program` | const | new-in-be | `await using lease = scope(); const pool = await use(lease.adopt(pools.get("acme"))); await use(pool.query("SELECT id, email FROM users")); pools.invalidate("acme")` | The lease hands back the resource itself (`lease.adopt(…)`, DL-110; decided 1 Dec, D-16 closed: no `lease.value`, no `lease.deps`). Q-C10-03/N-C10-03 cover `keyed` extras (typed at-capacity failure). |

## You already have this

### Not needed in better-effect

- `DatabasePool` (class): `interface DatabasePool { tenantId: string; connectionId: number; query(sql: string): Op<readonly UserRecord[], DatabaseQueryError, {}> }`

The remaining rows map to better-effect APIs and are covered in the table above.

## Use these instead

Nothing to install: a `Map`, a counter and a timer are what `keyed` is; it exists so you do not rewrite it per project.

- Nothing to install: this is covered by the language and `@better-effect/*` packages.

## Notes and gaps

- H1 §6 (user-owned) decision `lease.value` vs `lease.deps` was closed 1 Dec by DL-110 (D-16): neither; the lease hands back the resource itself (`lease.adopt(…)`).
- Question ids referenced in this module: Q-C10-03.
- Upstream prose and code are not reproduced (ST-46); only names and behaviour are described.

---
<!-- file: api/ai-docs/01_effect/06_running/20_layer-launch.md -->

# ai-docs/01_effect/06_running/20_layer-launch → better-effect

Upstream purpose: Turns a layer that contains an HTTP server into the process entry point that runs until stopped. In better-effect the entry point is `runMain` with a wired deps graph and a wait on the process signal; the HTTP server is Hono (recipe).

Upstream file: `ai-docs/src/01_effect/06_running/20_layer-launch.ts`

Module disposition: out-of-scope (recipe: airlocks/hono.ts; Q-P3-18 open: disposition word) → recipe on page "Running ops": `runMain` from the process-main recipe (`airlocks/main.ts`) + Hono

Package fate: see package summary (ai-docs: not shipped as a package; examples become cookbook recipes, Q-C01-01)

## Recipe in better-effect

```ts reference
const app = new Hono();
app.get("/health", (c) => c.text("ok"));
app.get("/healthz", (c) => c.text("ok"));
runMain(async ({ signal }) => {
  await using deps = await wire({ /* background workers, db, ... */ });
  const server = serve({ fetch: app.fetch, port: 3000 });
  await aborted(signal);              // wait for SIGINT / SIGTERM, then dispose in reverse order
  server.close();
});
```

## Exports (3)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `HealthRoutes` | const | recipe | `app.get("/health", (c) => c.text("ok")); app.get("/healthz", (c) => c.text("ok"))` | Routes are Hono routes (C21/C22: HTTP server is a recipe, no `@better-effect/http`). |
| `HttpServerLive` | const | recipe | `const server = serve({ fetch: app.fetch, port: 3000 })` | `serve` from `@hono/node-server`. Provide-the-server-backend step disappears; a different runtime is a different `serve`. |
| `main` | const | package | `runMain(op()(async ({ signal }) => { await using deps = await wire({ … }); await new Promise((r) => signal.addEventListener("abort", r, { once: true })); }))` | Same as `Layer#launch` (C09): keep-alive is waiting on the process signal (a one-line promise on `signal`; `runMain` takes an op). `runMain` is the process-main recipe (`airlocks/main.ts`) (From pages); the Node runtime floor is Node ≥ 24 (DL-36). |

## You already have this

Nothing in this module is replaced by the platform alone: every row maps to a better-effect API (`core` or `package`), shown in the table above. The nearest built-ins are the language features used in the recipe (`async`/`await`, `switch`, `??`).

## Use these instead

`Layer.launch` is "never return" spelled as a type; `await aborted(signal)` is "never return" spelled as a line.

- [`hono`](https://www.npmjs.com/package/hono) (4.13.23): web framework on `fetch`; Request/Response standard, tiny, MIT.
- [`@hono/node-server`](https://www.npmjs.com/package/@hono/node-server) (2.1.11): Node recipe for Hono; turns `app.fetch` into a Node server.
- [`fastify`](https://www.npmjs.com/package/fastify) (5.12.8): Node web framework; alternative if you want a plugin ecosystem; routes call `run(op, deps, { signal })`.

## Notes and gaps

- Upstream prose and code are not reproduced (ST-46); only names and behaviour are described.

---
<!-- file: api/ai-docs/01_effect/07_pubsub/10_pubsub.md -->

# ai-docs/01_effect/07_pubsub/10_pubsub → better-effect

Upstream purpose: An in-process event bus: a bounded broadcast queue with an optional replay buffer, publish one or many, subscribe as a stream, shut down with the service. In better-effect the broadcast primitive is the proposed `topic` (N-C10-02); the exact primitive is still the user-owned H1 §6 choice (topic vs channel).

Upstream file: `ai-docs/src/01_effect/07_pubsub/10_pubsub.ts`

Module disposition: open → H1 §6 (user-owned, topic vs channel); assumed `@better-effect/sync` `topic` (N-C10-02)

Package fate: see package summary (ai-docs: not shipped as a package; examples become cookbook recipes, Q-C01-01)

## Recipe in better-effect

```ts reference
type OrderEvent =
  | { kind: "OrderPlaced"; orderId: string }
  | { kind: "PaymentCaptured"; orderId: string }
  | { kind: "OrderShipped"; orderId: string };
const orderEvents = topic<OrderEvent>({ capacity: 256 /* replay: 50 ? Q-C01-02 */ });
await orderEvents.publish({ kind: "OrderPlaced", orderId: "o1" }, signal);
using sub = orderEvents.subscribe();
for await (const event of sub) { /* each subscriber sees every event after it subscribed */ }
orderEvents.close();               // the "addFinalizer(shutdown)": dispose with the wired deps
```

## Exports (2)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `OrderEvent` | type | platform | `type OrderEvent = { kind: "OrderPlaced"; orderId: string } \| { kind: "PaymentCaptured"; orderId: string } \| { kind: "OrderShipped"; orderId: string }` | A plain TypeScript union. Data unions use `kind`; failures are told apart by the platform `name` field (DL-58). |
| `OrderEvents` | class | open | `const orderEvents = topic<OrderEvent>({ capacity: 256 }); await orderEvents.publish(event, signal); using sub = orderEvents.subscribe()` | Q-C01-02: does `topic` offer a replay buffer so late subscribers get the last N events (upstream `replay: 50`)? Also H1 §6 (user-owned): PubSub as `topic` or as `channel`. `publishAll` is a loop of `publish`; `subscribe` as a stream is the subscription (async iterable). |

## You already have this

### Platform built-ins

- `OrderEvent` (type): `type OrderEvent = { kind: "OrderPlaced"; orderId: string } | { kind: "PaymentCaptured"; orderId: string } | { kind: "OrderShipped"; orderId: string }`

The remaining rows map to better-effect APIs and are covered in the table above.

## Use these instead

In-process broadcast needs no broker: `EventTarget` is already one, and `topic` adds backpressure.

- [`mitt`](https://www.npmjs.com/package/mitt) (3.0.1): tiny event emitter; only if you do not need backpressure or async delivery.
- Nothing to install: EventTarget. platform `EventTarget` + `CustomEvent` covers unbounded fan-out.

## Notes and gaps

- Neither pick is a recommendation for the open question. Cross-process pub/sub is out of scope (queues: C25 picks).
- Question ids referenced in this module: Q-C01-02.
- Upstream prose and code are not reproduced (ST-46); only names and behaviour are described.

---
<!-- file: api/ai-docs/03_stream/10_creating-streams.md -->

# ai-docs/03_stream/10_creating-streams → better-effect

Upstream purpose: Creates streams from an iterable, a polled effect, a paginated API, an async iterable, DOM events, a callback source and a Node Readable. In better-effect a stream is an async iterable (or a Web `ReadableStream`); each source is a generator or a platform call.

Upstream file: `ai-docs/src/03_stream/10_creating-streams.ts`

Module disposition: platform → recipe on page "Streams": async iterables and Web Streams

Package fate: see package summary (ai-docs: not shipped as a package; examples become cookbook recipes, Q-C01-01)

## Recipe in better-effect

```ts reference
const numbers = [1, 2, 3, 4, 5];                                  // for await accepts any iterable
async function* samples(sleep: (ms: number) => Promise<void>) { for (let i = 0; i < 3; i++) { if (i > 0) await sleep(30_000); yield 3; } }
async function* jobs(fetchPage: (page: number) => Promise<string[]>) { for (let page = 0; page <= 11; page++) yield* await fetchPage(page); }
const letters = asyncIterable();                                  // already a stream
const clicks = new ReadableStream<PointerEvent>({ start(c) { button.addEventListener("click", (e) => c.enqueue(e), { signal: ac.signal }); }, cancel() { ac.abort(); } });
const chunks = Readable.from(["Hello", " ", "world", "!"]);       // for await (const chunk of chunks)
```

## Exports (8)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `numbers` | const | platform | `const numbers = [1, 2, 3, 4, 5]  // for await (const n of numbers)` | Same as `Stream#fromIterable` (C08). `ReadableStream.from(numbers)` when a stream object is needed. |
| `samples` | const | core | `async function* samples(sleep: (ms: number) => Promise<void>) { for (let i = 0; i < 3; i++) { if (i > 0) await sleep(30_000); yield 3; } }` | Same as `Stream#fromEffectSchedule`: a loop with the ambient `sleep` (honours the signal and `fakeClock`). With a policy: `@better-effect/schedule` policy function decides the delay. |
| `fetchJobsPage` | const | core | `async function* jobs(fetchPage: (page: number) => Promise<string[]>) { for (let page = 0; page <= 11; page++) yield* await fetchPage(page); }` | Same as `Stream#paginate`: the loop every API client writes. The cursor is a local variable; "Option for the next cursor" is `undefined`. |
| `letters` | const | platform | `async function* letters() { try { yield* asyncIterable(); } catch (cause) { throw new LetterError({ cause }); } }` | The async iterable is already the stream; the error mapper is a `try`/`catch`. How typed failures travel through a stream is Q-C08-10. |
| `events` | const | standard | `new ReadableStream<PointerEvent>({ start(c) { button.addEventListener("click", (e) => c.enqueue(e), { signal: ac.signal }); }, cancel() { ac.abort(); } })` | Web Streams. In Node, `on(emitter, "click", { signal })` from `node:events` is the async-iterator form (same as `Stream#fromEventListener`). |
| `callbackStream` | const | standard | `new ReadableStream<PointerEvent>({ start(c) { button.addEventListener("click", (e) => c.enqueue(e), { signal: ac.signal }); }, cancel() { ac.abort(); } })` | Same as `Stream#callback`: `start` registers, `cancel` is the release hook (the `acquireRelease` pair). `c.desiredSize` is the backpressure signal the upstream queue gave you. |
| `NodeStreamError` | class | core | `class NodeStreamError extends NamedError("NodeStreamError")<{ cause: unknown }> {}` | Only if you want a typed failure around the loop; Q-C08-10. |
| `nodeStream` | const | platform | `const chunks = Readable.from(["Hello", " ", "world", "!"]); for await (const chunk of chunks) { /* ... */ }` | Same as `NodeStream#fromReadable` (C35): `for await`, or `Readable.toWeb(readable)`. `closeOnDone: true` is the default of the iterator; `false` is `readable.iterator({ destroyOnReturn: false })`. |

## You already have this

### Platform built-ins

- `numbers` (const): `const numbers = [1, 2, 3, 4, 5]  // for await (const n of numbers)`
- `letters` (const): `async function* letters() { try { yield* asyncIterable(); } catch (cause) { throw new LetterError({ cause }); } }`
- `nodeStream` (const): `const chunks = Readable.from(["Hello", " ", "world", "!"]); for await (const chunk of chunks) { /* ... */ }`

### Standards and ecosystem contracts

- `events` (const): `new ReadableStream<PointerEvent>({ start(c) { button.addEventListener("click", (e) => c.enqueue(e), { signal: ac.signal }); }, cancel() { ac.abort(); } })`
- `callbackStream` (const): `new ReadableStream<PointerEvent>({ start(c) { button.addEventListener("click", (e) => c.enqueue(e), { signal: ac.signal }); }, cancel() { ac.abort(); } })`

The remaining rows map to better-effect APIs and are covered in the table above.

## Use these instead

Seven stream constructors; the platform ships all of them, each under a different name.

- Nothing to install: async generators, Web Streams, node:events `on`. built in.
- [`p-queue`](https://www.npmjs.com/package/p-queue) (10.0.0): bounded concurrency queue; only needed for producer/consumer limits; `@better-effect/sync` covers it.

## Notes and gaps

- Question ids referenced in this module: Q-C08-10.
- Upstream prose and code are not reproduced (ST-46); only names and behaviour are described.

---
<!-- file: api/ai-docs/03_stream/20_consuming-streams.md -->

# ai-docs/03_stream/20_consuming-streams → better-effect

Upstream purpose: Transforms an order stream with map, filter, flatMap with concurrency, effectful map with concurrency, then consumes it with collect, drain, for-each, fold, sink, head, last, take, drop and takeWhile. In better-effect operators come from `@better-effect/stream` (N-C08-05, N-C12-01) and terminal operations are `for await` loops.

Upstream file: `ai-docs/src/03_stream/20_consuming-streams.ts`

Module disposition: package → recipe on page "Streams": `map`, `filter`, `merge`, `mapOp`, `collect`, `drain`, `forEach`, `take`, `takeWhile`

Package fate: see package summary (ai-docs: not shipped as a package; examples become cookbook recipes, Q-C01-01)

## Recipe in better-effect

```ts reference
const normalized = map(orderEvents, (o): NormalizedOrder => ({ ...o, totalCents: o.subtotalCents + o.shippingCents }));
const paid = filter(normalized, (o) => o.status === "paid");
const all = merge(["US", "CA", "NZ"].map((country) => ordersFor(country)), { concurrency: 2 });
const enriched = mapOp(paid, (o) => enrichOrder(o), { concurrency: 4 });
const collected = await use(collect(enriched));            // or Array.fromAsync(enriched)
await use(drain(enriched));
await use(forEach(enriched, (o) => use(logOrder(o))));
let total = 0; for await (const o of enriched) total += o.grandTotalCents;
const firstTwo = await use(collect(take(enriched, 2)));
const whileNormal = await use(collect(takeWhile(enriched, (o) => o.priority === "normal")));
```

## Exports (15)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `orderEvents` | const | platform | `async function* orderEvents() { yield { id: "ord_1001", customerId: "cus_1", status: "paid", subtotalCents: 4_500, shippingCents: 500, country: "US" } }` | Same as `Stream#succeed`: a generator with one `yield`, or a one-element array. |
| `normalizedOrders` | const | package | `map(orderEvents, (o): NormalizedOrder => ({ ...o, totalCents: o.subtotalCents + o.shippingCents }))` | `map` from `@better-effect/stream` (N-C08-05). |
| `paidOrders` | const | package | `filter(normalizedOrders, (o) => o.status === "paid")` | `filter` from `@better-effect/stream`. |
| `allOrders` | const | package | `merge(["US", "CA", "NZ"].map((country) => ordersFor(country)), { concurrency: 2 })` | `flatMap` with concurrency is `merge` (assumed option shape, CONVENTIONS); sequential `flatMap` is `yield*` in a generator. `Stream.range` is `Array.from({ length: 50 }, (_, i) => i + 1)`. |
| `enrichedPaidOrders` | const | package | `mapOp(paidOrders, (o) => enrichOrder(o), { concurrency: 4 })` | `mapOp` (N-C08-05): runs an op per element. The 5 ms sleep is the ambient `sleep`. The op form of `mapOp` (takes the body's `use`?) is ⚑ Q-API-stream-01, left open by the user. |
| `collectedOrders` | const | package | `const collectedOrders = await use(collect(enrichedPaidOrders))` | Or `await Array.fromAsync(enrichedPaidOrders)` when no typed failure matters. |
| `drained` | const | package | `await use(drain(enrichedPaidOrders))` | Terminal from `@better-effect/stream`. |
| `logOrders` | const | package | `await use(forEach(enrichedPaidOrders, (o) => use(logOrder(o))))` | Or a `for await` loop calling `deps.log.info(...)`. Logger is a dep (Q-C09-06). |
| `totalRevenueCents` | const | platform | `let total = 0; for await (const o of enrichedPaidOrders) total += o.grandTotalCents;` | Same as `Stream#runFold`: a loop with an accumulator. |
| `totalRevenueViaSink` | const | platform | `let total = 0; for await (const cents of map(enrichedPaidOrders, (o) => o.grandTotalCents)) total += cents;` | Same as `Sink#sum`. A sink is a fold with a name. |
| `firstLargeOrder` | const | platform | `let head: EnrichedOrder \| undefined; for await (const o of enrichedPaidOrders) { if (o.priority === "high") { head = o; break; } }` | Same as `Stream#runHead`: `break` closes the source. |
| `lastLargeOrder` | const | platform | `let last: EnrichedOrder \| undefined; for await (const o of enrichedPaidOrders) if (o.priority === "high") last = o;` | Same as `Stream#runLast`. |
| `firstTwoOrders` | const | new-in-be | `await use(collect(take(enrichedPaidOrders, 2)))` | N-C12-01 `take` (accepted). |
| `afterWarmupOrder` | const | platform | `async function* afterWarmup() { let i = 0; for await (const o of enrichedPaidOrders) if (i++ >= 1) yield o; }` | Same as `Stream#drop` (platform in C08); wrap with `collect` if you want the array. |
| `untilLargeOrder` | const | new-in-be | `await use(collect(takeWhile(enrichedPaidOrders, (o) => o.priority === "normal")))` | N-C12-01 `takeWhile` (accepted). |

## You already have this

### Platform built-ins

- `orderEvents` (const): `async function* orderEvents() { yield { id: "ord_1001", customerId: "cus_1", status: "paid", subtotalCents: 4_500, shippingCents: 500, country: "US" } }`
- `totalRevenueCents` (const): `let total = 0; for await (const o of enrichedPaidOrders) total += o.grandTotalCents;`
- `totalRevenueViaSink` (const): `let total = 0; for await (const cents of map(enrichedPaidOrders, (o) => o.grandTotalCents)) total += cents;`
- `firstLargeOrder` (const): `let head: EnrichedOrder | undefined; for await (const o of enrichedPaidOrders) { if (o.priority === "high") { head = o; break; } }`
- `lastLargeOrder` (const): `let last: EnrichedOrder | undefined; for await (const o of enrichedPaidOrders) if (o.priority === "high") last = o;`
- `afterWarmupOrder` (const): `async function* afterWarmup() { let i = 0; for await (const o of enrichedPaidOrders) if (i++ >= 1) yield o; }`

The remaining rows map to better-effect APIs and are covered in the table above.

## Use these instead

Fifteen names for "for await", "map", "filter" and "break"; the platform has the keywords, `@better-effect/stream` has the typed bits.

- Nothing to install: for await, Array.fromAsync, generators. built in.
- [`p-limit`](https://www.npmjs.com/package/p-limit) (7.3.3): concurrency limiter; `mapOp(..., { concurrency })` already covers it.

## Notes and gaps

- New-in-be rows reuse accepted N-C12-01; no new N-id.
- Q-P03-01 (stream operator scope) is the question behind all of this module: if the operator set shrinks, these rows become loops.
- Question ids referenced in this module: Q-C09-06.
- Upstream prose and code are not reproduced (ST-46); only names and behaviour are described.

---
<!-- file: api/ai-docs/03_stream/30_encoding.md -->

# ai-docs/03_stream/30_encoding → better-effect

Upstream purpose: Decodes and encodes newline-delimited JSON streams with and without a schema, over text and bytes, optionally ignoring blank lines, handling decode errors, and a binary schema decoder. In better-effect these are `@better-effect/stream` line operators plus `JSON.parse` and `decode(schema)`; binary formats are out of scope (msgpackr).

Upstream file: `ai-docs/src/03_stream/30_encoding.ts`

Module disposition: package → recipe on page "Streams" and "Data formats: bring a parser": `splitLines`, `map`, `mapOp`, `decode(schema)`

Package fate: see package summary (ai-docs: not shipped as a package; examples become cookbook recipes, Q-C01-01)

## Recipe in better-effect

```ts reference
const LogEntry = z.object({ timestamp: z.pipe(z.iso.datetime(), z.transform((s) => new Date(s))), level: z.enum(["info", "warn", "error"]), message: z.string() });
const parseLine = (l: string) => JSON.parse(l);
const decodeUntyped = await use(collect(map(splitLines(textChunks), parseLine)));
const decodeTyped = await use(collect(mapOp(map(splitLines(textChunks), parseLine), decode(LogEntry))));
const encodeUntyped = map(values, (x) => JSON.stringify(x) + "\n");
const ignoringBlanks = map(filter(splitLines(textChunks), (l) => l.trim() !== ""), parseLine);
const bytes = map(values, (x) => new TextEncoder().encode(JSON.stringify(x) + "\n"));
```

## Exports (10)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `schemaBinaryDecoder` | const | out-of-scope | `import { unpack } from "msgpackr"; const decodeItem = (bytes: Uint8Array) => decode(Item)(unpack(bytes))  // Item = v.object({ id: v.pipe(v.number(), v.integer()), name: v.string() })` | Same as `SchemaBinary#toCodec` (C18): the library does bytes, the schema does trust. Page "Data formats: bring a parser". |
| `decodeUntyped` | const | package | `await use(collect(map(splitLines(text), (l) => JSON.parse(l))))` | Same as `Ndjson#decodeString` (C18). `splitLines` is N-C18-01. |
| `decodeTyped` | const | package | `await use(collect(mapOp(map(splitLines(text), (l) => JSON.parse(l)), decode(LogEntry))))` | Same as `Ndjson#decodeSchemaString`. `timestamp` is a `Date` (convention) via a validator transform instead of a date-time schema. The op form of `mapOp` (takes the body's `use`?) is ⚑ Q-API-stream-01, left open by the user. |
| `encodeUntyped` | const | package | `map(values, (x) => JSON.stringify(x) + "\n")` | Same as `Ndjson#encodeString`. |
| `encodeTyped` | const | open | Q-C08-11. Today: `map(entries, (e) => JSON.stringify(e) + "\n")` (a `Date` serializes to ISO by itself; any other transform needs a hand-written inverse) | Typed encoding is the schema encode direction (Q-C08-11). With no transforms, `JSON.stringify` is the whole answer. |
| `decodeBinary` | const | new-in-be | `map(splitLines(res.body.pipeThrough(new TextDecoderStream()), { maxLength: 1_000_000 }), (l) => JSON.parse(l))` | N-C18-01 (`splitLines` with `maxLength` and `LineTooLong`, accepted). `TextDecoderStream` handles multi-byte characters split across chunks. |
| `encodeBinary` | const | package | `map(values, (x) => new TextEncoder().encode(JSON.stringify(x) + "\n"))` | Same as `Ndjson#encode`; or pipe text through `new TextEncoderStream()`. |
| `decodeIgnoringBlanks` | const | package | `map(filter(splitLines(text), (l) => l.trim() !== ""), (l) => JSON.parse(l))` | `ignoreEmptyLines: true` is the `filter`; leave it out to treat an empty line as bad input. |
| `handleDecodeErrors` | const | open | Q-C08-10. Today: `try { await use(collect(map(splitLines(text), (l) => JSON.parse(l)))) } catch (e) { return { recovered: true, kind: "Parse" } }` | Typed stream failures (Q-C08-10): a stream error can be a thrown value, or a typed failure carried by `mapOp`. Same question as `Stream#catchTag`. |
| `filterAndReencode` | const | package | `map(filter(mapOp(map(splitLines(text), (l) => JSON.parse(l)), decode(LogEntry)), (e) => e.level === "error"), (e) => JSON.stringify(e) + "\n")` | Decode, filter, encode: three operators in one expression, or one `for await` loop. The op form of `mapOp` (takes the body's `use`?) is ⚑ Q-API-stream-01, left open by the user. |

## You already have this

### Out of scope (bring a library)

- `schemaBinaryDecoder` (const): `import { unpack } from "msgpackr"; const decodeItem = (bytes: Uint8Array) => decode(Item)(unpack(bytes))  // Item = v.object({ id: v.pipe(v.number(), v.integer()), name: v.string() })`

The remaining rows map to better-effect APIs and are covered in the table above.

## Use these instead

`pipeThroughChannel` makes a stream wear a channel; `for await` just reads it.

- [`msgpackr`](https://www.npmjs.com/package/msgpackr) (2.1.4): MessagePack encode/decode; bytes in, plain values out; `decode(schema)` does the trust.
- [`split2`](https://www.npmjs.com/package/split2) (4.2.0): split a Node stream by lines; ISC; useful when you have a Node `Readable`, `splitLines` for async iterables.
- [`ndjson`](https://www.npmjs.com/package/ndjson) (2.0.0): newline-delimited JSON streams; BSD-3-Clause; old (2022), Node streams; prefer `splitLines` + `JSON.parse`.

## Notes and gaps

- `ndjson` is stale (last modified 2022); listed only because people search for it. Not recorded in `libs`.
- Related open: Q-C08-10, Q-C08-11; docs page suggestion "Data formats: bring a parser" is C18.
- Question ids referenced in this module: Q-C08-11, Q-C08-10.
- Upstream prose and code are not reproduced (ST-46); only names and behaviour are described.

---
<!-- file: api/ai-docs/04_integration/10_managed-runtime.md -->

# ai-docs/04_integration/10_managed-runtime → better-effect

Upstream purpose: Runs effect programs from an external framework (Hono) by keeping the service graph in a managed runtime that is built lazily, shared across requests and disposed on shutdown. In better-effect it is a `wire(..., { onBuildFailure: 'keep' })` plus `run(op, deps, { signal })` in each handler.

Upstream file: `ai-docs/src/04_integration/10_managed-runtime.ts`

Module disposition: package → recipe on page "Running ops": `lazy` + `wire` from `@better-effect/wire`, `run` in a Hono handler

Package fate: see package summary (ai-docs: not shipped as a package; examples become cookbook recipes, Q-C01-01)

## Recipe in better-effect

```ts reference
const wired = wire({ todoRepo: () => makeTodoRepo() }, { onBuildFailure: 'keep' });
const app = new Hono();
app.get("/todos/:id", async (c) => {
  const id = Number(c.req.param("id"));
  if (!Number.isFinite(id)) return c.json({ message: "Todo id must be a number" }, 400);
  const r = await run(getTodoById(id), unwrap(await run(wired)), { signal: c.req.raw.signal });
  return r.kind === 'ok' ? c.json(r.value) : c.json({ message: "Todo not found" }, 404);
});
const body = await decodeOrThrow(CreateTodoPayload)(await c.req.json());
process.once("SIGTERM", () => void wired[Symbol.asyncDispose]());    // dispose the wired graph on shutdown
```

## Exports (4)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `TodoRepo` | class | not-needed | `interface TodoRepo { getAll(): Op<readonly Todo[], never, {}>; getById(id: number): Op<Todo, TodoNotFound, {}>; create(p: CreateTodoPayload): Op<Todo, never, {}> }` | Service class becomes an interface. The `Ref` counter is `let nextId = 1` in the factory; `Ref.getAndUpdate` is `nextId++`. Spans: `traced("TodoRepo.getById", ...)`. |
| `appMemoMap` | const | not-needed | `const app = wire({ ... }, { onBuildFailure: 'keep' })` | Same as `Layer#makeMemoMapUnsafe` (C09): no memo map; `lazy` is the sharing. |
| `runtime` | const | package | `const getDeps = lazy(() => wire({ todoRepo: () => makeTodoRepo() }, { onBuildFailure: 'keep' }))` | Same as `ManagedRuntime#make` (C09): built on first call, kept while warm, and not retried after a failed build (new code retries by default). Dispose on SIGINT/SIGTERM through the lazy handle (assumed `dispose()`; C09 N-C09-05 lists `refresh`/`invalidate`/`lease`, so exact dispose spelling is part of N-C09-05). |
| `app` | const | recipe | `app.get("/todos/:id", async (c) => { const r = await run(getTodoById(id), unwrap(await run(wired)), { signal: c.req.raw.signal }); return r.kind === 'ok' ? c.json(r.value) : c.json({ message: "Todo not found" }, 404); })` | Hono handler calling `run`; typed failure mapped to a status by hand (recipe helpers: Q-C21-01). `catchTag("TodoNotFound", () => null)` is the `r.kind === 'ok'` branch. Request body decode: `decode(CreateTodoPayload)` (op) or a validator hook in Hono. |

## You already have this

### Not needed in better-effect

- `TodoRepo` (class): `interface TodoRepo { getAll(): Op<readonly Todo[], never, {}>; getById(id: number): Op<Todo, TodoNotFound, {}>; create(p: CreateTodoPayload): Op<Todo, never, {}> }`
- `appMemoMap` (const): `const app = wire({ ... }, { onBuildFailure: 'keep' })`

The remaining rows map to better-effect APIs and are covered in the table above.

## Use these instead

`ManagedRuntime` is a runtime you bring to the framework; `app.fetch` is a function the framework hands you.

- [`hono`](https://www.npmjs.com/package/hono) (4.13.23): web framework on `fetch`; handlers are plain async functions that call `run`.
- [`@hono/node-server`](https://www.npmjs.com/package/@hono/node-server) (2.1.11): Node recipe for Hono; serve `app.fetch` on Node.
- [`@orpc/server`](https://www.npmjs.com/package/@orpc/server) (1.16.7): type-safe RPC/OpenAPI server; contract-first alternative when you want validated inputs and outputs (C21).

## Notes and gaps

- Cross-reference to C21 (http-api → recipe) and C22 (http). Q-C21-01 covers the op→handler helper.
- Question ids referenced in this module: Q-C21-01.
- Upstream prose and code are not reproduced (ST-46); only names and behaviour are described.

---
<!-- file: api/ai-docs/05_batching/10_request-resolver.md -->

# ai-docs/05_batching/10_request-resolver → better-effect

Upstream purpose: Batches many single lookups into one resolver call with a small delay window, caches results and reports tracing context. In better-effect that is `batch(loader)` and `memo(...)` from `@better-effect/cache`.

Upstream file: `ai-docs/src/05_batching/10_request-resolver.ts`

Module disposition: package → recipe on page "Batching and caching": `batch` + `memo` from `@better-effect/cache`

Package fate: see package summary (ai-docs: not shipped as a package; examples become cookbook recipes, Q-C01-01)

## Recipe in better-effect

```ts reference
const loadUsers = batch(async (ids: readonly number[]) => ids.map((id) => (usersTable.has(id) ? ok(usersTable.get(id)!) : err(new UserNotFound({ id })))), { window: 10 });
const getUserById = memo(loadUsers, { key: (id: number) => id, capacity: 1_024 });
const lookup = op<{ errors: UserNotFound }>('lookup')(async ({ use }) => {
  const users = await use(all([1, 2, 1, 3, 2].map((id) => traced("Users.getUserById", getUserById(id))), { concurrency: "unbounded" }));
});
```

## Exports (4)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `User` | class | standard | `const User = z.object({ id: z.int(), name: z.string(), email: z.string() }); type User = z.output<typeof User>` | Validator plus inferred type (C-07). |
| `UserNotFound` | class | core | `class UserNotFound extends NamedError("UserNotFound")<{ id: number }> {}` | Per-key failure: how a loader reports one missing key without failing the batch is Q-C11-02 (loader contract). |
| `Users` | class | package | `const loadUsers = batch(async (ids: readonly number[]) => ids.map((id) => (usersTable.has(id) ? ok(usersTable.get(id)!) : err(new UserNotFound({ id })))), { window: 10 })` | `Request.Class`, `RequestResolver.make`, `setDelay` (= `window`) and `Effect.request` collapse into `batch(loader)`; same as `RequestResolver#make` (C11). Service class is an interface. |
| `batchedLookupExample` | const | package | `await use(all([1, 2, 1, 3, 2].map((id) => getUserById(id)), { concurrency: "unbounded" }))` | Same-key calls inside one window share one lookup (assumed dedupe; Q-C11-02). `withCache` is `memo(batch(...), { capacity })` (`RequestResolver#withCache`). The parent-span peek in the resolver is OTel context: `trace.getActiveSpan()` (not needed as an op feature). |

## You already have this

### Standards and ecosystem contracts

- `User` (class): `const User = z.object({ id: z.int(), name: z.string(), email: z.string() }); type User = z.output<typeof User>`

The remaining rows map to better-effect APIs and are covered in the table above.

## Use these instead

Request classes, resolvers and a delay knob: DataLoader had one function, and so does `batch`.

- [`dataloader`](https://www.npmjs.com/package/dataloader) (2.2.3): batching and per-request cache; the reference design `batch` follows.
- Nothing to install: `batch`/`memo` from `@better-effect/cache`. part of better-effect.

## Notes and gaps

- Question ids referenced in this module: Q-C11-02.
- Upstream prose and code are not reproduced (ST-46); only names and behaviour are described.

---
<!-- file: api/ai-docs/06_schedule/10_schedules.md -->

# ai-docs/06_schedule/10_schedules → better-effect

Upstream purpose: Builds retry and repeat schedules: capped exponential backoff with jitter and a retry limit, retry only when the error says it is retryable, fixed spacing for polling, and logging each retry. In better-effect a schedule is a plain policy function and `retry`/`repeat` take it as an option.

Upstream file: `ai-docs/src/06_schedule/10_schedules.ts`

Module disposition: package → recipe on page "Retry and repeat": `retry(op, { times, policy })`, `repeat`, `jitter`, `exponential` from `@better-effect/schedule`

Package fate: see package summary (ai-docs: not shipped as a package; examples become cookbook recipes, Q-C01-01)

## Recipe in better-effect

```ts reference
const retryableOnly = ({ attempt, error }: { attempt: number; error?: HttpError }) =>
  error?.retryable ? Math.min(250 * 2 ** (attempt - 1), 10_000) : undefined;      // undefined = stop
const loadUser = retry(fetchUserProfile("user-123"), {
  times: 5,
  policy: jitter(retryableOnly),
  onAttempt: (event) => {
    if (event.kind === 'failure' && event.delay !== undefined) {
      const { attempt, step, stepAttempt } = event.position;
      log.debug({ attempt, step, stepAttempt, duration: event.duration, status: event.error.status, delay: event.delay });
    }
  },
});
const polling = repeat(poll, { delay: 30_000 });
const backoff = exponential({ base: 200 });
```

## Exports (12)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `productionRetrySchedule` | const | package | `retry(call, { times: 5, policy: jitter(({ attempt, error }) => error?.retryable ? Math.min(250 * 2 ** (attempt - 1), 10_000) : undefined) })` | Five pieces of the upstream pipe: min of exponential and spaced (a capped delay), jitter, upTo times 5, input type, `while` retryable. Jitter is on by default (PT-20) so the explicit `jitter` is optional. Attempt numbering assumed to start at 1. Q-P03-06 asks for a generic `Policy<E, A>`. |
| `fetchUserProfile` | const | core | `const fetchUserProfile = (userId: string) => op<{ errors: HttpError }>('fetchUserProfile')(async ({ fail }) => { const r = Math.random(); const status = r > 0.7 ? 200 : r > 0.3 ? 503 : 401; return status !== 200 ? fail(new HttpError({ message: "Request for " + userId + " failed", status, retryable: status >= 500 })) : { id: userId, name: "Ada Lovelace" }; })` | `Random.next` is `Math.random()`; ambient random for tests is Q-C10-05. |
| `loadUserWithRetry` | const | package | `orElse(retry(fetchUserProfile("user-123"), { times: 5, policy: productionRetry }), (e) => { throw new Error("unexpected", { cause: e }); })` | Same as `Effect#retry` and `Effect#orDie`: a failure after the retries become a defect on purpose. |
| `loadUserWithInferredInput` | const | package | `retry(fetchUserProfile("user-123"), { policy: ({ error }) => error?.retryable ? 1_000 : undefined })` | The "$ builder" that infers the input type exists because schedules are typed values; a policy function gets the op's error type from the call. |
| `HttpError` | class | core | `class HttpError extends NamedError("HttpError")<{ message: string; status: number; retryable: boolean }> {}` | Convention note: retryability lives in retry options (`retryIf` / policy), not on the error; the field stays here to mirror the example. |
| `maxRetries` | const | package | `retry(op, { times: 5 })` | Same as `Schedule#recurs` (C09). |
| `spacedPolling` | const | package | `repeat(poll, { delay: 30_000 })` | Same as `Schedule#spaced`: fixed delay is opt-in (R3). |
| `exponentialBackoff` | const | package | `exponential({ base: 200 })` | Same as `Schedule#exponential` (RT-03). |
| `retryBackoffWithLimit` | const | package | `retry(op, { times: 6, policy: exponential({ base: 250 }) })` | `Schedule.max` of exponential and `recurs(6)` keeps going while both continue: the retry limit is `times`. |
| `keepTryingUpToTwoSeconds` | const | platform | `({ attempt }) => Math.min(500 * 2 ** (attempt - 1), 2_000)` | Same as `Schedule#min` (C09): continue while either continues, shorter delay: that is a delay capped at 2 s that never stops. The name suggests a 2 s budget; for a time budget use `maxElapsed(policy, 2_000)`. |
| `retryableOnly` | const | package | `({ attempt, error }: { attempt: number; error?: HttpError }) => error?.retryable ? 200 * 2 ** (attempt - 1) : undefined` | Same as `Schedule#while`: the predicate is the `undefined` branch. Value-based variant: `retryIf`. |
| `instrumentedRetrySchedule` | const | package | `retry(op, { times: 5, policy: retryableOnly, onAttempt: (event) => { if (event.kind === 'failure' && event.delay !== undefined) log.debug({ attempt: event.position.attempt, step: event.position.step, stepAttempt: event.position.stepAttempt, duration: event.duration, message: event.error.message, delay: event.delay }); } })` | Q-C01-03 is answered by DL-375: a `failure` event carries the upcoming `delay` in ms, `undefined` when no retry follows. `onAttempt` itself is N-C09-01. |

## You already have this

### Platform built-ins

- `keepTryingUpToTwoSeconds` (const): `({ attempt }) => Math.min(500 * 2 ** (attempt - 1), 2_000)`

The remaining rows map to better-effect APIs and are covered in the table above.

## Use these instead

A schedule algebra with `min`, `max`, `while`, `upTo`, `tap`, and a builder for inference. A function returning a number or `undefined` does all of it.

- [`cockatiel`](https://www.npmjs.com/package/cockatiel) (4.0.0): retry, circuit breaker, timeout policies; plain promises and AbortSignal; see C22/C25 for how it pairs with typed failures.
- Nothing to install: `@better-effect/schedule`. policy functions, `jitter`, `exponential`.

## Notes and gaps

- `Schedule.min`/`max` semantics (continue while either/both) taken from the C09 rows; `tap` becomes `onAttempt` (N-C09-01).
- Question ids referenced in this module: Q-P03-06, Q-C10-05, Q-C01-03.
- Upstream prose and code are not reproduced (ST-46); only names and behaviour are described.

---
<!-- file: api/ai-docs/08_observability/10_logging.md -->

# ai-docs/08_observability/10_logging → better-effect

Upstream purpose: Configures loggers: JSON to console, a minimum level, a file logger, a batched custom logger, switching by environment, and annotating logs with fields and a named span. better-effect ships no logger (CC-07, DL-03): the logger is an ordinary dep (pino) or OpenTelemetry Logs.

Upstream file: `ai-docs/src/08_observability/10_logging.ts`

Module disposition: out-of-scope → section "Logging: bring your own logger" in page "Observability with OpenTelemetry"; logger is a dep (Q-C09-06)

Package fate: see package summary (ai-docs: not shipped as a package; examples become cookbook recipes, Q-C01-01)

## Recipe in better-effect

```ts reference
const log = pino({ level: process.env.LOG_LEVEL ?? "warn" });       // JSON lines on stdout by default
const fileLog = pino(pino.destination({ dest: "app.log", sync: false }));
await using deps = await wire({ config: () => config(AppConfig, envSource(process.env)), log: ({ config }: { config: Config }) => (config.nodeEnv === "production" ? prodLogger : devLogger) });
const logCheckoutFlow = traced("checkout", op<{ deps: { log: Logger } }>('logCheckoutFlow')(async ({ deps }) => {
  const log = deps.log.child({ service: "checkout-api", route: "POST /checkout" });
  log.debug("loading checkout state"); log.info("validating cart"); log.warn("inventory is low for one line item"); log.error("payment provider timeout");
}));
```

## Exports (7)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `JsonLoggerLayer` | const | platform | `const log = pino()  // or console.log(JSON.stringify({ level, msg, ...fields }))` | Same as `Logger#consoleJson` (C24 area): enough for Lambda and container logs. |
| `WarnAndAbove` | const | not-needed | `const log = pino({ level: "warn" })` | Same as `References#MinimumLogLevel` (C08): logger configuration, not a ref. |
| `FileLoggerLayer` | const | out-of-scope | `const log = pino(pino.destination({ dest: "app.log", sync: false }))` | Same as `Logger#toFile`. In containers, `console.log` and let the platform collect. |
| `appLogger` | const | standard | `new BatchLogRecordProcessor(exporter, { scheduledDelayMillis: 1_000 })` | Same as `Logger#batched`: batching is an exporter concern (OTel SDK). A custom flush function is a custom `LogRecordExporter`. |
| `AppLoggerLayer` | const | not-needed | `wire({ log: ({ config }: { config: Config }) => pino({ level: "warn" }) })` | No `Logger.layer`/`provideMerge`: the logger is a dep entry. |
| `LoggerLayer` | const | package | `wire({ log: ({ config }: { config: Config }) => (config.nodeEnv === "production" ? makeProdLogger(config) : makeDevLogger()) })` | Same shape as `Layer#unwrap` (package: `wire`); `NODE_ENV` read in config, default "development". |
| `logCheckoutFlow` | const | package | `traced("checkout", op<{ deps: { log: Logger } }>('checkout')(async ({ deps }) => { const log = deps.log.child({ service: "checkout-api", route: "POST /checkout" }); log.info("validating cart"); }))` | `annotateLogs` is a child logger (`Effect#annotateLogs` platform); `withLogSpan` is `traced(...)` (`Effect#withLogSpan`). Log levels are the logger's. |

## You already have this

### Platform built-ins

- `JsonLoggerLayer` (const): `const log = pino()  // or console.log(JSON.stringify({ level, msg, ...fields }))`

### Not needed in better-effect

- `WarnAndAbove` (const): `const log = pino({ level: "warn" })`
- `AppLoggerLayer` (const): `wire({ log: ({ config }: { config: Config }) => pino({ level: "warn" }) })`

### Out of scope (bring a library)

- `FileLoggerLayer` (const): `const log = pino(pino.destination({ dest: "app.log", sync: false }))`

### Standards and ecosystem contracts

- `appLogger` (const): `new BatchLogRecordProcessor(exporter, { scheduledDelayMillis: 1_000 })`

The remaining rows map to better-effect APIs and are covered in the table above.

## Use these instead

A Logger service, a Logger layer, a Logger formatter and a log level reference. `pino({ level })` is one call.

- [`pino`](https://www.npmjs.com/package/pino) (10.4.0): fast JSON logger; child loggers for annotations, destinations for files, MIT.
- [`@opentelemetry/sdk-logs`](https://www.npmjs.com/package/@opentelemetry/sdk-logs) (3.1.1): OpenTelemetry logs SDK; batching and export through `BatchLogRecordProcessor`.
- [`@opentelemetry/exporter-logs-otlp-http`](https://www.npmjs.com/package/@opentelemetry/exporter-logs-otlp-http) (0.301.2): OTLP logs exporter; the standard wire format to any collector.

## Notes and gaps

- Logger shape and where it lives (ambient vs dep): Q-C09-06. Observability fate (C24): no package, stock OpenTelemetry SDK.
- Upstream prose and code are not reproduced (ST-46); only names and behaviour are described.

---
<!-- file: api/ai-docs/08_observability/20_otlp-tracing.md -->

# ai-docs/08_observability/20_otlp-tracing → better-effect

Upstream purpose: Configures OTLP trace and log export with a service resource, merged into one observability layer, then traces a checkout service with spans, attributes and a launched test program. In better-effect this is stock OpenTelemetry SDK setup at the composition root plus `traced`.

Upstream file: `ai-docs/src/08_observability/20_otlp-tracing.ts`

Module disposition: standard → recipe on page "Observability with OpenTelemetry": `new NodeSDK({ resource, spanProcessors, logRecordProcessors }).start()` (C24)

Package fate: see package summary (ai-docs: not shipped as a package; examples become cookbook recipes, Q-C01-01)

## Recipe in better-effect

```ts reference
const sdk = new NodeSDK({
  resource: resourceFromAttributes({ "service.name": "checkout-api", "service.version": "1.0.0", "deployment.environment": "staging" }),
  spanProcessors: [new BatchSpanProcessor(new OTLPTraceExporter({ url: "http://localhost:4318/v1/traces" }))],
  logRecordProcessors: [new BatchLogRecordProcessor(new OTLPLogExporter({ url: "http://localhost:4318/v1/logs" }))],
});
sdk.start();
const processCheckout = (orderId: string) => traced("Checkout.processCheckout", op<{ deps: { log: Logger } }>('processCheckout')(async ({ deps, use, sleep }) => {
  deps.log.info("starting checkout", { orderId });
  await use(traced("checkout.charge-card", op()(async () => { trace.getActiveSpan()?.setAttributes({ "checkout.order_id": orderId, "checkout.provider": "acme-pay" }); await sleep(50); })));
  await use(traced("checkout.persist-order", op()(async ({ sleep }) => { await sleep(20); })));
}));
runMain(async () => { try { await run(traced("checkout-test-run", processCheckout("ord_123")), deps); } finally { await sdk.shutdown(); } });
```

## Exports (4)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `OtlpTracingLayer` | const | standard | `new NodeSDK({ resource, spanProcessors: [new BatchSpanProcessor(new OTLPTraceExporter({ url: "http://localhost:4318/v1/traces" }))] })` | Same as `OtlpTracer#layer` (C24). Use `spanProcessors` and `resource`, not `traceExporter`/`serviceName`. |
| `OtlpLoggingLayer` | const | standard | `new NodeSDK({ resource, logRecordProcessors: [new BatchLogRecordProcessor(new OTLPLogExporter({ url: "http://localhost:4318/v1/logs" }))] })` | Same as `OtlpLogger#layer`. |
| `ObservabilityLayer` | const | standard | `const sdk = new NodeSDK({ resource, spanProcessors, logRecordProcessors }); sdk.start()` | One SDK object replaces merge + two provides. `OtlpSerialization.layerJson` is the import (`-otlp-http` is JSON, `-otlp-proto` is protobuf); `FetchHttpClient.layer` is not needed (exporter has its own transport). Who flushes at exit: Q-C24-01; fetch-only runtimes: Q-C24-02. |
| `Checkout` | class | package | `const processCheckout = (orderId: string) => traced("Checkout.processCheckout", op<{ deps: { log: Logger } }>('processCheckout')(async ({ deps, use, sleep }) => { ... }))` | `withSpan` is `traced`; `annotateSpans` is `trace.getActiveSpan()?.setAttributes(...)` (`Effect#annotateCurrentSpan` standard); `Layer.withSpan` for a build step is Q-C09-05; `Layer.launch` + `NodeRuntime.runMain` is `runMain` (see `20_layer-launch`). Instrumentation scope reported by `traced`: Q-C24-03. |

## You already have this

### Standards and ecosystem contracts

- `OtlpTracingLayer` (const): `new NodeSDK({ resource, spanProcessors: [new BatchSpanProcessor(new OTLPTraceExporter({ url: "http://localhost:4318/v1/traces" }))] })`
- `OtlpLoggingLayer` (const): `new NodeSDK({ resource, logRecordProcessors: [new BatchLogRecordProcessor(new OTLPLogExporter({ url: "http://localhost:4318/v1/logs" }))] })`
- `ObservabilityLayer` (const): `const sdk = new NodeSDK({ resource, spanProcessors, logRecordProcessors }); sdk.start()`

The remaining rows map to better-effect APIs and are covered in the table above.

## Use these instead

`@effect/opentelemetry` and its in-house cousins exist to wear the same costume as everything else; `@opentelemetry/api` was already right there.

- [`@opentelemetry/api`](https://www.npmjs.com/package/@opentelemetry/api) (1.10.0): tracing/metrics/logs API; what `traced` calls; Apache-2.0.
- [`@opentelemetry/sdk-node`](https://www.npmjs.com/package/@opentelemetry/sdk-node) (0.301.2): Node SDK bundle; `NodeSDK` at the composition root.
- [`@opentelemetry/exporter-trace-otlp-http`](https://www.npmjs.com/package/@opentelemetry/exporter-trace-otlp-http) (0.301.2): OTLP trace exporter; JSON over HTTP to any collector.
- [`@opentelemetry/resources`](https://www.npmjs.com/package/@opentelemetry/resources) (3.1.1): service resource; `resourceFromAttributes` for service name/version.

## Notes and gaps

- `resourceFromAttributes` import path depends on the resources major version; check at page-writing time.
- Observability fate (C24): no package.
- Question ids referenced in this module: Q-C24-01, Q-C24-02, Q-C09-05, Q-C24-03.
- Upstream prose and code are not reproduced (ST-46); only names and behaviour are described.

---
<!-- file: api/ai-docs/09_testing/20_layer-tests.md -->

# ai-docs/09_testing/20_layer-tests → better-effect

Upstream purpose: Tests services that depend on other services with shared test layers: an in-memory store held in a ref, a repository over it, a service over the repository, and a test runner that shares the layer across tests. In better-effect fakes are plain objects passed through `fakeDeps`, run with plain vitest.

Upstream file: `ai-docs/src/09_testing/20_layer-tests.ts`

Module disposition: package → recipe on page "Testing": `fakeDeps`, plain vitest, `run(op, deps)`

Package fate: see package summary (ai-docs: not shipped as a package; examples become cookbook recipes, Q-C01-01)

## Recipe in better-effect

```ts reference
const store: Todo[] = [];                                         // shared across tests in the file on purpose
const todoRepo: TodoRepo = {
  create: (title) => op()(async () => { const todo = { id: store.length + 1, title }; store.push(todo); return todo; }),
  list: () => op()(async () => [...store]),
};
const deps = fakeDeps({ todoRepo });
describe("TodoRepo", () => {
  it("creates", async () => { expect(expectOk(await run(todoRepo.list(), deps))).toHaveLength(0); expectOk(await run(todoRepo.create("Write docs"), deps)); expect(store).toHaveLength(1); });
  it("shares state", async () => { expectOk(await run(todoRepo.create("Write docs again"), deps)); expect(store).toHaveLength(2); });
});
```

## Exports (2)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Todo` | interface | platform | `interface Todo { readonly id: number; readonly title: string }` | A plain interface; nothing changes. |
| `TodoRepoTestRef` | class | not-needed | `const store: Todo[] = []  // passed as the fake repo's state` | No ref service: shared mutable test state is a variable in the test file. `Layer.effect(TodoRepoTestRef, Ref.make(...))` is `[]`. Layer sharing across tests (`layer(...)(...)`) is "create it once at file scope" (or `beforeAll`). |

## You already have this

### Platform built-ins

- `Todo` (interface): `interface Todo { readonly id: number; readonly title: string }`

### Not needed in better-effect

- `TodoRepoTestRef` (class): `const store: Todo[] = []  // passed as the fake repo's state`


## Use these instead

A test layer needs a test layer; a fake needs an object.

- [`vitest`](https://www.npmjs.com/package/vitest) (5.1.2): test runner; plain async tests, no wrapper package, MIT.
- [`fast-check`](https://www.npmjs.com/package/fast-check) (4.11.0): property-based testing; pairs with `decode` and `fakeClock`; MIT.

## Notes and gaps

- `@effect/vitest` is not recommended; plain vitest with `run` and `expectOk` replaces `it.effect` (`@better-effect/test` fakeDeps, `fakeClock`). Q-P03-05 covers the `fakeClock` surface.
- Module-level fate: testing helpers → `@better-effect/test` (C30 convention).
- Upstream prose and code are not reproduced (ST-46); only names and behaviour are described.

---
<!-- file: api/ai-docs/40_sql/10_basics.md -->

# ai-docs/40_sql/10_basics → better-effect

Upstream purpose: Defines a schema-backed model with insert/update/select/json variants, runs a migration on an in-memory SQLite database, and exposes a repository (insert, update, find by id, list) through a service with not-found as a typed error. In better-effect: Kysely or Drizzle as the `db` dep, sibling validators for variants, migrations as tooling, typed `GroupNotFound` and a `DbError` catch-all.

Upstream file: `ai-docs/src/40_sql/10_basics.ts`

Module disposition: out-of-scope (recipe: airlocks/sql.ts; Q-P3-18 open: disposition word) → recipe on page "SQL: bring a query builder" (C29): Kysely/Drizzle dep; variants Q-C28-01; migrations tooling

Package fate: see package summary (ai-docs: not shipped as a package; examples become cookbook recipes, Q-C01-01)

## Recipe in better-effect

```ts reference
const GroupId = z.string().brand<"GroupId">();
const Group = z.object({ id: GroupId, name: z.string().check(z.minLength(1)), slug: z.string().check(z.minLength(1)), notes: z.nullable(z.string()), memberCount: z.int(), createdAt: z.date(), updatedAt: z.date() });
const GroupInsert = z.object({ name: Group.entries.name, slug: Group.entries.slug, notes: Group.entries.notes });   // variants are sibling validators (Q-C28-01)
await using deps = await wire({ db: () => new Kysely<DB>({ dialect: new SqliteDialect({ database: new Database(":memory:") }) }) });
const findById = (id: GroupId) => op<{ errors: GroupNotFound; deps: { db: Kysely<DB> } }>('findById')(async ({ deps, use, fail }) => {
  const row = await use(airlock({ classify: toDbError })((signal) => deps.db.selectFrom("groups").selectAll().where("id", "=", id).executeTakeFirst({ signal })));
  return row === undefined ? fail(new GroupNotFound({ id })) : use(decode(Group)(row));
});
```

## Exports (5)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `GroupId` | const | standard | `const GroupId = z.string().brand<"GroupId">()` | A branded validator. |
| `GroupId` | type | standard | `type GroupId = z.output<typeof GroupId>` | Value and type share a name. Duplicate ledger id: the batch lists `GroupId` as const and as type, so ledger rows are keyed on id + kind. |
| `Group` | class | open | Q-C28-01. Today: `const Group = z.object({ id: GroupId, name: z.string().check(z.minLength(1)), ... }); const GroupInsert = z.omit(Group, { "id": true, "createdAt": true, "updatedAt": true, "memberCount": true }); const GroupUpdate = z.omit(Group, { "slug": true, "createdAt": true })` | Which model-variant route the docs recommend (table-first, schema-first, both) is Q-C28-01. `UuidV4Insert` is `crypto.randomUUID()` in the op; `DateTimeInsert`/`DateTimeUpdate` are `new Date(now())` in the op (C28 convention). |
| `GroupNotFound` | class | core | `class GroupNotFound extends NamedError("GroupNotFound")<{ id: GroupId }> {}` | Typed failure for the expected "no row" case. |
| `Groups` | class | recipe | `const groups = { create, rename, findById, list }  // ops over deps.db: Kysely<DB>; SqliteDialect + better-sqlite3 (or Drizzle) in wire` | SqlClient and `SqlModel.makeRepository` are not provided (Q-C29-01, Q-C28-01): a repository is a handful of ops traced with `traced("Groups.create", ...)`. `orDie` on SqlError/SchemaError is "let the rejection propagate" (defect, DL-27) or declare `DbError`; `NoSuchElementError` → `GroupNotFound` is the `undefined` check. Migrations: Kysely `Migrator`, `drizzle-kit`, or inline DDL; embedded-DB exception Q-C36-03. `NodeRuntime.runMain` is `runMain`. |

## You already have this

### Standards and ecosystem contracts

- `GroupId` (const): `const GroupId = z.string().brand<"GroupId">()`
- `GroupId` (type): `type GroupId = z.output<typeof GroupId>`

The remaining rows map to better-effect APIs and are covered in the table above.

## Use these instead

A model class with five variants, a repository generator, a migrator layer and a SQL client service. A query builder and a driver, mostly.

- [`kysely`](https://www.npmjs.com/package/kysely) (0.29.9): typed query builder; plain promises; `executeTakeFirst({ signal })`; has a `Migrator`.
- [`drizzle-orm`](https://www.npmjs.com/package/drizzle-orm) (0.45.4): typed SQL toolkit; table-first schemas, `drizzle-valibot` derives validators (C28).
- [`drizzle-kit`](https://www.npmjs.com/package/drizzle-kit) (0.31.11): migrations generator; tooling, runs outside the app.
- [`better-sqlite3`](https://www.npmjs.com/package/better-sqlite3) (13.2.0): SQLite driver for Node; what Kysely `SqliteDialect` wraps.

## Notes and gaps

- Duplicate `GroupId` export (const and type): both have rows; the ledger id repeats, kind differs.
- Do not list `postgres` (Unlicense), see C29.
- Question ids referenced in this module: Q-C28-01, Q-C29-01, Q-C36-03.
- Upstream prose and code are not reproduced (ST-46); only names and behaviour are described.

---
<!-- file: api/ai-docs/50_http-client/10_basics.md -->

# ai-docs/50_http-client/10_basics → better-effect

Upstream purpose: A service that wraps an external JSON API: base URL, accept header, status filter, transient retries with backoff, response decoding with a schema, spans and annotations, and a typed error. In better-effect it is `fetch` inside ops, `retry` from `@better-effect/schedule` and `decode(schema)`.

Upstream file: `ai-docs/src/50_http-client/10_basics.ts`

Module disposition: package → recipe on page "HTTP client: use fetch" (C22): `fetch` + `retry` + `decode`

Package fate: see package summary (ai-docs: not shipped as a package; examples become cookbook recipes, Q-C01-01)

## Recipe in better-effect

```ts reference
const base = "https://jsonplaceholder.typicode.com";
const send = (path: string, init?: RequestInit) => airlock({ classify: (cause) => new JsonPlaceholderError({ cause }) })(async (signal) => {
  const res = await fetch(base + path, { ...init, signal, headers: { accept: "application/json", ...init?.headers } });
  if (!res.ok) throw new HttpStatusError({ status: res.status });          // filterStatusOk
  return res.json();
});
const getTodo = (id: number) => traced("JsonPlaceholder.getTodo", op<{ errors: JsonPlaceholderError | ParseError }>('getTodo')(async ({ use }) => {
  trace.getActiveSpan()?.setAttributes({ id });
  return use(decode(Todo)(await use(retry(send("/todos/" + id + "?format=json"), { times: 3, policy: exponential({ base: 100 }) }))));
}));
const createTodo = (todo: Omit<Todo, "id">) => send("/todos?format=json", { method: "POST", body: JSON.stringify(todo), headers: { "content-type": "application/json" } });
```

## Exports (2)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `JsonPlaceholder` | class | package | `const getTodo = (id: number) => traced("JsonPlaceholder.getTodo", op<{ errors: JsonPlaceholderError \| ParseError }>('getTodo')(async ({ use }) => use(decode(Todo)(await use(retry(send("/todos/" + id), { times: 3, policy: exponential({ base: 100 }) }))))))` | `HttpClient.mapRequest(prependUrl, acceptJson)` is a base-URL constant and a header; `filterStatusOk` is an `if (!res.ok)` throw; `retryTransient` is `retry` (same as `HttpClient#retryTransient`, C22; policy attempt numbering assumed from 1); `schemaBodyJson` is `decode(schema)(await res.json())` (C22 row). The `send` lifter shape is Q-C22-01. `urlParams`/`bodyJsonUnsafe` are `URLSearchParams` and `JSON.stringify`. Retrying `POST` needs an idempotency key (C22 note). |
| `JsonPlaceholderError` | class | core | `class JsonPlaceholderError extends NamedError("JsonPlaceholderError")<{ cause: unknown }> {}` | Wraps transport failure; status errors are better as their own flat failure (C22 `HttpStatusError`). |

## You already have this

Nothing in this module is replaced by the platform alone: every row maps to a better-effect API (`core` or `package`), shown in the table above. The nearest built-ins are the language features used in the recipe (`async`/`await`, `switch`, `??`).

## Use these instead

A client service, a request builder, a response schema helper and a retry layer. `fetch` has had them all along, minus the layer.

- [`ky`](https://www.npmjs.com/package/ky) (2.2.0): fetch wrapper with retry and hooks; MIT; uses `fetch` and `AbortSignal`, retry is built in.
- [`ofetch`](https://www.npmjs.com/package/ofetch) (1.5.1): fetch wrapper with JSON helpers; MIT; base URL and retry options; last published 2025.
- [`undici`](https://www.npmjs.com/package/undici) (8.14.0): Node HTTP client (fetch implementation); MIT; what Node `fetch` is built on, with pools and dispatchers.

## Notes and gaps

- Cross-reference to C22 (no `@better-effect/http`: fetch + recipes); Q-C22-01..04 stay with C22.
- Question ids referenced in this module: Q-C22-01.
- Upstream prose and code are not reproduced (ST-46); only names and behaviour are described.

---
<!-- file: api/ai-docs/51_http-server/10_basics.md -->

# ai-docs/51_http-server/10_basics → better-effect

Upstream purpose: Defines a schema-first HTTP API, implements handlers, adds auth middleware, serves it on Node, exposes docs and a web handler, and builds a typed client with auth and retry. In better-effect the server is Hono (or oRPC contract + handlers) and the typed client is an oRPC client (recipes, C21).

Upstream file: `ai-docs/src/51_http-server/10_basics.ts`

Module disposition: out-of-scope (recipe: airlocks/orpc-server.ts; Q-P3-18 open: disposition word) → recipe on page "HTTP APIs: bring a router" (C21): oRPC contract + Hono; Q-C21-01..03

Package fate: see package summary (ai-docs: not shipped as a package; examples become cookbook recipes, Q-C01-01)

## Recipe in better-effect

```ts reference
const contract = oc.router({ health: oc.route({ method: "GET", path: "/health" }).output(z.undefined()) /* + users */ });
const router = os.router({ health: os.health.handler(async () => undefined) });
const handler = new OpenAPIHandler(router);
const app = new Hono();
app.use("/api/*", async (c, next) => { const { matched, response } = await handler.handle(c.req.raw, { prefix: "/api", context: {} }); return matched ? c.newResponse(response.body, response) : next(); });
app.get("/docs", Scalar({ url: "/openapi.json" }));
serve({ fetch: app.fetch, port: 3000 });
export const handlerWeb = app.fetch;                      // web handler; dispose with the wired graph
const client = createORPCClient(new OpenAPILink(contract, { url: "http://localhost:3000", headers: () => ({ authorization: "Bearer dev-token" }) }));
await client.health();
```

## Exports (5)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `HttpServerLayer` | const | recipe | `serve({ fetch: app.fetch, port: 3000 })  // app = Hono with the API routes and /docs mounted` | Same as `HttpRouter#serve` plus `NodeHttpServer.layer` (C22/C21): a router, a `serve` call. |
| `{ handler, dispose }` | const | recipe | `export const handler = app.fetch; export const dispose = () => deps[Symbol.asyncDispose]()` | Same as `HttpRouter#toWebHandler` (C21): `app.fetch` is already a Web handler; dispose is the wired graph's async dispose. Export name is the destructuring pattern as listed by the batch. |
| `AuthorizationClient` | const | recipe | `new OpenAPILink(contract, { url: "http://localhost:3000", headers: () => ({ authorization: "Bearer dev-token" }) })` | Client-side middleware that adds the bearer token is a link option (oRPC `headers`); `requiredForClient` becomes "the link is created with the header". Typed per-call middleware: Q-C21-02. |
| `ApiClient` | class | open | Q-C21-02. Today: `const client: ContractRouterClient<typeof contract> = createORPCClient(new OpenAPILink(contract, { url })); const health = () => airlock({ classify: toApiFailure })((signal) => client.health(undefined, { signal }))` | Q-C21-02: should the oRPC recipes (`airlocks/orpc-server.ts`, `airlocks/orpc-client.ts`) ship a `clientOps(client)` helper lifting every procedure of a contract client into an `Op` with typed failures? The `transformClient` retry is `retry(...)` around each call (C22 row). |
| `callApi` | const | recipe | `await run(retry(health(), { times: 3, policy: exponential({ base: 100 }) }), deps, { signal })` | Provide-the-client layer disappears; the retry is on the call. Same as the `HttpApiClient#make` handling in C21. |

## You already have this

Nothing in this module is replaced by the platform alone: every row maps to a better-effect API (`core` or `package`), shown in the table above. The nearest built-ins are the language features used in the recipe (`async`/`await`, `switch`, `??`).

## Use these instead

An API definition, a builder, a router, a scalar docs layer and a generated client. A contract, a handler and a link.

- [`hono`](https://www.npmjs.com/package/hono) (4.13.23): web framework on `fetch`; MIT; `app.fetch` is a web handler.
- [`@orpc/server`](https://www.npmjs.com/package/@orpc/server) (1.16.7): contract-first typed server; OpenAPI via `@orpc/openapi`; Standard Schema validators.
- [`@orpc/client`](https://www.npmjs.com/package/@orpc/client) (1.16.7): typed client for the contract; `OpenAPILink`/`RPCLink`, `headers` option.
- [`@orpc/openapi`](https://www.npmjs.com/package/@orpc/openapi) (1.16.7): OpenAPI handler and generator; serves `/openapi.json` from the contract.
- [`@scalar/hono-api-reference`](https://www.npmjs.com/package/@scalar/hono-api-reference) (0.12.26): API reference page for Hono; one route for `/docs`.

## Notes and gaps

- Cross-reference only: `http-api` → recipe (C21), `http` → fetch + recipes (C22). Open questions are the existing Q-C21-01..03 and Q-C22-01..04.
- Question ids referenced in this module: Q-C21-02.
- Upstream prose and code are not reproduced (ST-46); only names and behaviour are described.

---
<!-- file: api/ai-docs/51_http-server/fixtures/api/Api.md -->

# ai-docs/51_http-server/fixtures/api/Api → better-effect

Upstream purpose: Fixture: the top-level API definition that merges the users group and the system group and sets the OpenAPI title. In better-effect a contract is one `oc.router({...})` and the title is an `OpenAPIGenerator` option.

Upstream file: `ai-docs/src/51_http-server/fixtures/api/Api.ts`

Module disposition: out-of-scope (recipe: airlocks/orpc-server.ts; Q-P3-18 open: disposition word) → oRPC contract (C21)

Package fate: see package summary (ai-docs: not shipped as a package; examples become cookbook recipes, Q-C01-01)

## Recipe in better-effect

```ts reference
export const contract = oc.router({ users, system });
const spec = await new OpenAPIGenerator().generate(contract, { info: { title: "Acme User API", version: "1.0.0" } });
```

## Exports (1)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Api` | class | recipe | `export const contract = oc.router({ users, system })` | Same as `HttpApi#make` (C21): adding a group is adding a key. `annotateMerge(OpenApi.annotations({ title }))` is the generator's `info.title`. |

## You already have this

Nothing in this module is replaced by the platform alone: every row maps to a better-effect API (`core` or `package`), shown in the table above. The nearest built-ins are the language features used in the recipe (`async`/`await`, `switch`, `??`).

## Use these instead

A class that extends a builder chain that merges annotations. An object with two keys.

- [`@orpc/contract`](https://www.npmjs.com/package/@orpc/contract) (1.16.7): contract builder (`oc`); Standard Schema inputs and outputs.
- [`@orpc/openapi`](https://www.npmjs.com/package/@orpc/openapi) (1.16.7): OpenAPI generator; `OpenAPIGenerator` with `info.title`.

## Notes and gaps

- Upstream prose and code are not reproduced (ST-46); only names and behaviour are described.

---
<!-- file: api/ai-docs/51_http-server/fixtures/api/Authorization.md -->

# ai-docs/51_http-server/fixtures/api/Authorization → better-effect

Upstream purpose: Fixture: a current-user service, an `Unauthorized` error mapped to status 401, and a middleware definition that reads a bearer token, provides the current user and must also run on the client. In better-effect the user is a dep per request, the error is a NamedError failure mapped to 401 and the middleware is an oRPC middleware.

Upstream file: `ai-docs/src/51_http-server/fixtures/api/Authorization.ts`

Module disposition: out-of-scope (recipe: airlocks/orpc-server.ts; Q-P3-18 open: disposition word) → oRPC middleware (C21) + `provide(op, { user })`

Package fate: see package summary (ai-docs: not shipped as a package; examples become cookbook recipes, Q-C01-01)

## Recipe in better-effect

```ts reference
class Unauthorized extends NamedError("Unauthorized")<{ message: string }> {}      // recipe maps tag -> 401
const authed = os.$context<{ headers: Headers }>().use(async ({ context, next }) => {
  const token = context.headers.get("authorization")?.replace(/^Bearer /, "");
  if (!token) throw new ORPCError("UNAUTHORIZED");
  return next({ context: { user: await verify(token) } });
});
// inside an op: deps: { user: User }  provided per request with provide(op, { user })
```

## Exports (3)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `CurrentUser` | class | not-needed | `deps: { user: User }  // provide(op, { user }) per request` | Same as `Context#Service` (C08): a deps entry, not a service key. |
| `Unauthorized` | class | core | `class Unauthorized extends NamedError("Unauthorized")<{ message: string }> {}` | `httpApiStatus: 401` is a mapping in the recipe's failure table (`failures: { Unauthorized: 401 }`, assumed spelling Q-C21-01); RFC 9457 body is Q-C21-03. |
| `Authorization` | class | recipe | `os.$context<{ headers: Headers }>().use(async ({ context, next }) => { const token = context.headers.get("authorization")?.replace(/^Bearer /, ""); if (!token) throw new ORPCError("UNAUTHORIZED"); return next({ context: { user: await verify(token) } }); })` | `provides`/`requires` are the context types before and after the middleware; `security: bearer` is an OpenAPI security scheme on the contract; `requiredForClient` is the client link's `headers` (see `AuthorizationClient`). Q-C21-01 for the typed-failure helper. |

## You already have this

### Not needed in better-effect

- `CurrentUser` (class): `deps: { user: User }  // provide(op, { user }) per request`

The remaining rows map to better-effect APIs and are covered in the table above.

## Use these instead

A middleware service that declares what it provides, what it requires and which error it may add. A function that calls `next`.

- [`@orpc/server`](https://www.npmjs.com/package/@orpc/server) (1.16.7): contract-first server with middleware; `.use()` chains with typed context.
- [`hono`](https://www.npmjs.com/package/hono) (4.13.23): web framework; `bearerAuth` middleware in `hono/bearer-auth`.
- [`jose`](https://www.npmjs.com/package/jose) (6.2.18): JWT verification; Web Crypto based; verified under C23 (jose → out-of-scope).

## Notes and gaps

- `jose` is listed as a pointer to C23 and not recorded in `libs` here.
- Question ids referenced in this module: Q-C21-01, Q-C21-03.
- Upstream prose and code are not reproduced (ST-46); only names and behaviour are described.

---
<!-- file: api/ai-docs/51_http-server/fixtures/api/System.md -->

# ai-docs/51_http-server/fixtures/api/System → better-effect

Upstream purpose: Fixture: a top-level system group with a health endpoint that returns no content. In better-effect it is a contract route with an undefined output and status 204.

Upstream file: `ai-docs/src/51_http-server/fixtures/api/System.ts`

Module disposition: out-of-scope (recipe: airlocks/orpc-server.ts; Q-P3-18 open: disposition word) → oRPC contract route (C21)

Package fate: see package summary (ai-docs: not shipped as a package; examples become cookbook recipes, Q-C01-01)

## Recipe in better-effect

```ts reference
const health = oc.route({ method: "GET", path: "/health", successStatus: 204 }).output(z.undefined());
// Hono, no contract: app.get("/health", (c) => c.body(null, 204));
```

## Exports (1)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `SystemApi` | class | recipe | `const system = { health: oc.route({ method: "GET", path: "/health", successStatus: 204 }).output(z.undefined()) }` | Same as `HttpApiGroup#make` / `HttpApiSchema#NoContent` (C21): a group is an object; `topLevel` is "do not nest it under a key"; `NoContent` is `successStatus: 204`. |

## You already have this

Nothing in this module is replaced by the platform alone: every row maps to a better-effect API (`core` or `package`), shown in the table above. The nearest built-ins are the language features used in the recipe (`async`/`await`, `switch`, `??`).

## Use these instead

A class to hold one route. One route.

- [`@orpc/contract`](https://www.npmjs.com/package/@orpc/contract) (1.16.7): contract builder; `oc.route({ method, path, successStatus })`.
- [`hono`](https://www.npmjs.com/package/hono) (4.13.23): web framework; `c.body(null, 204)`.

## Notes and gaps

- Upstream prose and code are not reproduced (ST-46); only names and behaviour are described.
