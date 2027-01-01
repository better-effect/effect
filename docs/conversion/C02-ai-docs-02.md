# Conversion bundle C02-ai-docs-02 (Conversion batch C02-ai-docs-02 (R6 ledger fixes 29 Nov))


---
<!-- file: api/ai-docs/51_http-server/fixtures/api/Users.md -->

# ai-docs/51_http-server/fixtures/api/Users → better-effect

Upstream purpose: The contract half of upstream's HTTP server example: one endpoint group (list, search, get by id, create, update, "me") with typed query, path and body inputs, two failure kinds mapped to status codes, a group-wide auth middleware, a path prefix and OpenAPI annotations. Implementation lives in sibling files.

Module disposition: out-of-scope (recipe: airlocks/orpc-client.ts; Q-P3-18 open: disposition word) → the oRPC recipes (`airlocks/orpc-server.ts`, `airlocks/orpc-client.ts`) contract (code-first: the Hono recipe (`airlocks/hono.ts`) routes), schemas as Standard Schema validators

Package fate: `ai-docs` is not a library: a private cookbook of runnable examples, not shipped as a package; its examples become better-effect cookbook recipes (Q-C01-01, batch C01), one per module, and this batch's 16 modules cover the HTTP-server fixtures, GraphQL, child process, AI and cluster examples. The areas they touch follow their own fates: and the product areas it touches follow their own fates (http-api: recipe C21, http: platform fetch C22, graphql / cluster / chat: out-of-scope, process: platform C30, AI: Q-C02-01)

## Exports (1)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `UsersApiGroup` | class | `out-of-scope` | `export const usersContract = oc.tag('users').prefix('/users').router({ list, search, getById, create, update, me })` with each route built by `oc.route({ method, path }).input(…).output(…).errors({ NOT_FOUND: {} })` (full contract in the recipe below) | A group is a nested object of procedures; `tag` feeds the OpenAPI tag, `prefix` prepends the path. Group middleware is `os.use(requireUser)` on the implementation side, not a property of the contract. Which recipe surface (`opHandler` spelling) is Q-C21-01; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |

## Recipe

```ts reference
import { oc } from '@orpc/contract';
import { z } from 'zod/mini';

// UserId, UserJson, UserCreateBody, UserPatchBody: see domain/User
export const usersContract = oc.tag('users').prefix('/users').router({
  list: oc
    .route({ method: 'GET', path: '/', summary: 'List users' })
    .input(z.object({ search: z.optional(z.string()) }))
    .output(z.array(UserJson)),

  // GET with a body-shaped input: the query string carries it
  search: oc
    .route({ method: 'GET', path: '/search' })
    .input(z.object({ search: z.string() }))
    .output(z.array(UserJson))
    .errors({ UNPROCESSABLE_CONTENT: {}, REQUEST_TIMEOUT: {} }),

  getById: oc
    .route({ method: 'GET', path: '/{id}' })
    .input(z.object({ id: UserId }))
    .output(UserJson)
    .errors({ NOT_FOUND: {} }),

  create: oc.route({ method: 'POST', path: '/' }).input(UserCreateBody).output(UserJson),

  update: oc
    .route({ method: 'PATCH', path: '/{id}' })
    .input(z.object({ id: UserId, ...UserPatchBody.entries }))
    .output(UserJson)
    .errors({ NOT_FOUND: {} }),

  me: oc.route({ method: 'GET', path: '/me' }).output(UserJson).errors({ NOT_FOUND: {} }),
});
```
The CSV alternative of `search` (a second success shape with `text/csv`) is a plain route outside the contract: a Hono handler that returns `new Response(csv, { headers: { 'content-type': 'text/csv' } })`.

## You already have this

**Done by a recipe over a library you already picked** (`out-of-scope`, recipe (Q-P3-18), 1)

- `UsersApiGroup` → `export const usersContract = oc.tag('users').prefix('/users').router({ list, search, getById, create, update, me })` with each route built by `oc.route({ method, path }).input(…).output(…).errors({ NOT_FOUND: {} })` (full contract in the recipe below)

## Use these instead

A group value, an endpoint value, a schema DSL and an annotation API, so that `GET /users/:id` can be described without ever being written down as a function.

- [@orpc/contract](https://www.npmjs.com/package/@orpc/contract): contract-first API definitions: routes, inputs, outputs, typed error codes. Fits because: Standard Schema in and out, so the validators are yours; one contract gives server, client and OpenAPI; MIT.
- [@orpc/openapi](https://www.npmjs.com/package/@orpc/openapi): OpenAPI 3 document and REST-style handler from the same contract. Fits because: the standard is the product (C21 OpenApi row); MIT.
- [hono](https://www.npmjs.com/package/hono): small web framework on the Fetch API, for the code-first variant. Fits because: plain handlers over `Request` / `Response`, runs on every runtime in `C-02`; MIT.

## Notes and gaps

- Disposition detail: the six endpoints become six procedures in one object; nothing here is a runtime-built group value (see `http-api/HttpApiGroup`).
- Status codes: upstream put them on the error class (`httpApiStatus`) or on the endpoint. Here the contract names oRPC error codes (`NOT_FOUND` is 404) and the implementation maps `name` to a code at the call site (see `server/Users/http`).
- `asNoContent` / `asText` / `status(404)` annotations are transport facts: `new Response(null, { status: 404 })` or the oRPC error code. Record: see `http-api/HttpApiSchema` (platform).
- Built-in `HttpApiError` classes (`RequestTimeoutNoContent`) are app-defined `NamedError` failures mapped to a code (`http-api/HttpApiError`, core).
- Open (existing): Q-C21-01 recipe surface; Q-C28-01 recommended model-variant route (feeds `UserJson` and the two body schemas).
- Docs: cookbook recipe "HTTP server: users API" (C01 `51_http-server/10_basics` is the entry); concept page 'HTTP APIs: bring a router' (C21).

---
<!-- file: api/ai-docs/51_http-server/fixtures/domain/User.md -->

# ai-docs/51_http-server/fixtures/domain/User → better-effect

Upstream purpose: The domain type of the example: a branded id and a model class that derives database variants (insert, update) and JSON variants (json, jsonCreate, jsonUpdate) from one field list, with generated id and managed timestamps.

Module disposition: standard → plain validators (valibot-style `v.`, any Standard Schema validator) with sibling consts per variant; no model class

Package fate: see package summary (`ai-docs`: not shipped as a package; examples become cookbook recipes, Q-C01-01)

## Exports (3)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `UserId` | const | `standard` | `export const UserId = z.uuid().brand<'UserId'>();` | A branded string validator. Upstream's declaration only branded a string; the `z.uuid()` is an addition because the model says "UUID v4 key" |
| `UserId` | type | `standard` | `export type UserId = z.output<typeof UserId>;` | The const and the type share a name, as upstream does |
| `User` | class | `standard` | `export const User = z.object({ id: UserId, name: z.string(), email: z.string(), createdAt: z.date(), updatedAt: z.date() });` plus sibling consts `UserInsert`, `UserUpdate`, `UserJson`, `UserCreateBody`, `UserPatchBody` (recipe below) | Q-C28-01 (open) is the recommended variant route; this file assumes schema-first siblings with `z.omit` / `z.partial`, no helper. Insert defaults are a line in the op (`crypto.randomUUID()`, `new Date(now())`), not a field annotation |

## Recipe

```ts reference
import { z } from 'zod/mini';

export const UserId = z.uuid().brand<'UserId'>();
export type UserId = z.output<typeof UserId>;

// The one declaration of the fields (the "select" variant)
export const User = z.object({
  id: UserId,
  name: z.string(),
  email: z.string(),
  createdAt: z.date(),
  updatedAt: z.date(),
});
export type User = z.output<typeof User>;

// Database variants: what the app supplies on insert and update
export const UserInsert = z.omit(User, { 'id': true, 'createdAt': true, 'updatedAt': true });
export const UserUpdate = z.partial(UserInsert);

// JSON variants: dates travel as ISO strings, clients never send id or timestamps
export const UserJson = z.object({
  ...User.entries,
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export const UserCreateBody = UserInsert;
export const UserPatchBody = UserUpdate;

export const toJson = (u: User): z.output<typeof UserJson> => ({
  ...u,
  createdAt: u.createdAt.toISOString(),
  updatedAt: u.updatedAt.toISOString(),
});
```

## You already have this

**Covered by an open standard or ecosystem contract** (`standard`, 3)

- `UserId` → `export const UserId = z.uuid().brand<'UserId'>();`
- `UserId` (type) → `export type UserId = z.output<typeof UserId>;`
- `User` → `export const User = z.object({ id: UserId, name: z.string(), email: z.string(), createdAt: z.date(), updatedAt: z.date() });` plus sibling consts `UserInsert`, `UserUpdate`, `UserJson`, `UserCreateBody`, `UserPatchBody` (recipe below)

## Use these instead

A class whose job is to be three schemas in a trench coat; here the three schemas are just three constants.

- [valibot](https://www.npmjs.com/package/valibot): schema library with `omit`, `partial`, `brand`, `InferOutput`. Fits because: implements Standard Schema, tree-shakeable, no classes; MIT.
- [drizzle-valibot](https://www.npmjs.com/package/drizzle-valibot): derive select / insert / update validators from a Drizzle table. Fits because: the table-first route to the same variants (Q-C28-01); Apache-2.0.
- [kysely](https://www.npmjs.com/package/kysely): typed query builder whose `Selectable` / `Insertable` / `Updateable` are the three database variants. Fits because: types only on the model side, nothing to import at runtime; MIT.

## Notes and gaps

- The upstream JSON variant "can encode values differently": here that is the `toJson` line and the `UserJson` schema (strings instead of `Date`). Date handling is the one place the variants really differ.
- Why the id is validated as a UUID: the upstream key is an application-generated v4 value; if you do not want that check, drop `z.uuid()`.
- Cross-reference: Q-C28-01 (model-variant route), `schema/Model` rows in batch C28.
- Docs: section "Model variants (upstream `Model` / `VariantSchema`)" in "Validation with Standard Schema" (C28).

---
<!-- file: api/ai-docs/51_http-server/fixtures/domain/UserErrors.md -->

# ai-docs/51_http-server/fixtures/domain/UserErrors → better-effect

Upstream purpose: Three error classes: "user not found" (404), "search query too short" (422, with a static minimum length), and a wrapper error whose single field is a union of the two so that services declare one error type instead of many.

Module disposition: core → `NamedError` failures from `@better-effect/core`; status codes are chosen where the failure is mapped, not on the class

Package fate: see package summary (`ai-docs`: not shipped as a package; examples become cookbook recipes, Q-C01-01)

## Exports (3)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `UserNotFound` | class | `core` | `export class UserNotFound extends NamedError('UserNotFound')<{}> {}` | The status is not a property of the class: `failures: { UserNotFound: 404 }` at the airlock call (C21 convention) |
| `SearchQueryTooShort` | class | `core` | `export class SearchQueryTooShort extends NamedError('SearchQueryTooShort')<{}> {}` and `export const minSearchLength = 2;` | The static member becomes a module constant; a static property would also be erasable-safe, a constant is easier to import |
| `UsersError` | class | `not-needed` | `export type UsersFailure = UserNotFound \| SearchQueryTooShort;` | Failures are flat NamedError unions (CONVENTIONS, C20). The wrapper only existed to keep error unions short in service types; an alias does that, and nested `reason` matching (`catchReason`) becomes one `switch (e.name)` or a `recover` table |

## Recipe

```ts
import { NamedError } from '@better-effect/core';

export class UserNotFound extends NamedError('UserNotFound')<{}> {}
export class SearchQueryTooShort extends NamedError('SearchQueryTooShort')<{}> {}
export const minSearchLength = 2;

// One name for "everything the users port can fail with"
export type UsersFailure = UserNotFound | SearchQueryTooShort;

// Mapping to HTTP happens at the edge, exhaustively, keyed by name
export const usersFailures = {
  UserNotFound: 404,
  SearchQueryTooShort: 422,
} as const satisfies Record<UsersFailure['name'], number>;
```

## You already have this

**Provided by `@better-effect/core`** (`core`, 2)

- `UserNotFound` → `export class UserNotFound extends NamedError('UserNotFound')<{}> {}`
- `SearchQueryTooShort` → `export class SearchQueryTooShort extends NamedError('SearchQueryTooShort')<{}> {}` and `export const minSearchLength = 2;`

**The concept is gone; write this instead** (`not-needed`, 1)

- `UsersError` → `export type UsersFailure = UserNotFound | SearchQueryTooShort;`

## Notes and gaps

- Module disposition core for two of three rows; the third is `not-needed`. No "Use these instead" list is needed for a core module; the one `not-needed` row shows its replacement above.
- Q-C21-01 covers whether a `failures` record is the recipe's mapping shape; the `satisfies` line is the part that makes it exhaustive.
- Docs: section "Errors and HTTP status" in the page "Errors", with the HTTP mapping table from 'HTTP APIs: bring a router'.

---
<!-- file: api/ai-docs/51_http-server/fixtures/server/Authorization.md -->

# ai-docs/51_http-server/fixtures/server/Authorization → better-effect

Upstream purpose: The server-side implementation of the bearer-token middleware: a layer built at startup (with a startup log line) that checks the token, fails with an "unauthorized" error, and otherwise runs the rest of the request with a "current user" provided. It is kept apart from the contract so a client never imports it.

Module disposition: out-of-scope (recipe: airlocks/orpc-server.ts; Q-P3-18 open: disposition word) → framework middleware (oRPC `os.use` / Hono `bearerAuth`); the layer wrapper is not-needed

Package fate: see package summary (`ai-docs`: not shipped as a package; examples become cookbook recipes, Q-C01-01)

## Exports (1)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `AuthorizationLayer` | const | `out-of-scope` | `const requireUser = os.$context<{ headers: Headers }>().middleware(async ({ context, next }) => { … return next({ context: { user } }); });` (recipe below); Hono: `app.use('/users/*', bearerAuth({ verifyToken }))` | A middleware is the framework's middleware. `Effect.provideService(httpEffect, CurrentUser, user)` becomes `next({ context: { user } })`, and the handler passes `user` to the op as a dep (`provide(op, { user })`). The startup log line is a line in the composition root. `Redacted.value` is `reveal(token)` (@better-effect/config, accepted from the page batches); recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |

## Recipe

```ts reference
import { ORPCError, os } from '@orpc/server';
import { reveal, type Redacted } from '@better-effect/config';
import { timingSafeEqual } from 'node:crypto';

const same = (a: string, b: string) =>
  a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

// Created in the composition root, so it can close over whatever it needs
// (a token store, an auth provider client). Nothing is "provided" to a client.
export const makeRequireUser = (opts: { token: Redacted<string>; devUser: User }) =>
  os.$context<{ headers: Headers }>().middleware(async ({ context, next }) => {
    const header = context.headers.get('authorization') ?? '';
    const given = header.startsWith('Bearer ') ? header.slice(7) : '';
    if (!same(given, reveal(opts.token))) {
      throw new ORPCError('UNAUTHORIZED', { message: 'Missing or invalid bearer token' });
    }
    // Everything after this middleware sees context.user
    return next({ context: { user: opts.devUser } });
  });
```
Hono spelling of the same check:
```ts reference
import { bearerAuth } from 'hono/bearer-auth';
app.use('/users/*', bearerAuth({ verifyToken: async (t, c) => { const ok = same(t, reveal(token)); if (ok) c.set('user', devUser); return ok; } }));
```

## You already have this

**Done by a recipe over a library you already picked** (`out-of-scope`, recipe (Q-P3-18), 1)

- `AuthorizationLayer` → `const requireUser = os.$context<{ headers: Headers }>().middleware(async ({ context, next }) => { … return next({ context: { user } }); });` (recipe below); Hono: `app.use('/users/*', bearerAuth({ verifyToken }))`

## Use these instead

A layer with a startup log line, so a string comparison can feel properly provisioned.

- [@orpc/server](https://www.npmjs.com/package/@orpc/server): procedure implementation with typed context and middleware. Fits because: `next({ context })` is the whole "provide a service to the rest of the stack" feature; MIT.
- [hono](https://www.npmjs.com/package/hono): `hono/bearer-auth` and `c.set` / `c.get` for request-scoped values. Fits because: no extra package; middleware are plain async functions; MIT.
- [jose](https://www.npmjs.com/package/jose): verify real JWTs instead of comparing to a dev token. Fits because: Web Crypto based, runs on Node, Bun, Deno and Workers; MIT.

## Notes and gaps

- Unauthorized failure: upstream failed with an `Unauthorized` error class declared in the (not batched) API file. Here the middleware throws the framework's 401 error; the ops behind it never see unauthenticated calls, so no op needs `Unauthorized` in its spec.
- Constant-time comparison is an addition: the example compares with `!==` against a fixed dev token, which is fine for a demo and wrong for a real secret.
- The `Layer.effect` wrapper (build once at startup, with an effectful constructor) is a factory function called in `wire()` (see `Layer.effect` in batch C09). `Effect.logInfo` at startup is a logger-port call or `console.info`.
- Docs: cookbook recipe "HTTP server: auth middleware"; concept page 'HTTP APIs: bring a router'.

---
<!-- file: api/ai-docs/51_http-server/fixtures/server/Users.md -->

# ai-docs/51_http-server/fixtures/server/Users → better-effect

Upstream purpose: The service behind the users API: an interface with four operations, a SQL implementation (in-memory SQLite, migrations, a model-derived repository plus hand-written queries), an in-memory implementation for tests, and layers that wire each.

Module disposition: core → a deps port (`Users` type with Op-returning methods), implementations as plain functions (`kyselyUsers`, `memoryUsers`), wired with `wire`

Package fate: see package summary (`ai-docs`: not shipped as a package; examples become cookbook recipes, Q-C01-01)

## Exports (1)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Users` | class | `core` | `export type Users = { list(search): Op<User[], SearchQueryTooShort, {}>; getById(id): Op<User, UserNotFound, {}>; create(input): Op<User, never, {}>; update(id, input): Op<User, UserNotFound, {}> };` with `kyselyUsers(db)` and `memoryUsers(seed)` as the two implementations (recipe below) | The service tag, `layerNoDeps`, `layer` and `layerMemory` statics disappear: a port is a type, an implementation is a function, `wire({ users: ({ db }: { db: Db }) => kyselyUsers(db) })` is the layer. Database failures stay defects (a throw in the op), as upstream's `orDie` did; `Op`'s default error / dep parameters are spelled out here because their defaults are not confirmed |

## Recipe

```ts reference
import { op, type Op } from '@better-effect/core';
import type { Kysely } from 'kysely';
import { trace } from '@opentelemetry/api';
import { z } from 'zod/mini';
// User, UserId, UserCreateBody, UserPatchBody: see domain/User; failures: see domain/UserErrors

export type Users = {
  list(search: string | undefined): Op<User[], SearchQueryTooShort, {}>;
  getById(id: UserId): Op<User, UserNotFound, {}>;
  create(input: z.output<typeof UserCreateBody>): Op<User, never, {}>;
  update(id: UserId, input: z.output<typeof UserPatchBody>): Op<User, UserNotFound, {}>;
};

type Row = { id: string; name: string; email: string; createdAt: string; updatedAt: string };
type DB = { users: Row };
const toUser = (r: Row): User =>
  z.parse(User, { ...r, createdAt: new Date(r.createdAt), updatedAt: new Date(r.updatedAt) }); // a bad row is a defect

export const kyselyUsers = (db: Kysely<DB>): Users => ({
  list: (search) =>
    op<{ errors: SearchQueryTooShort; deps: {} }>('list')(async ({ fail }) => {
      if (search === undefined || search === '') {
        return (await db.selectFrom('users').selectAll().orderBy('createdAt').execute()).map(toUser);
      }
      if (search.length < minSearchLength) return fail(new SearchQueryTooShort());
      trace.getActiveSpan()?.setAttribute('search', search);
      const p = `%${search}%`;
      const rows = await db
        .selectFrom('users')
        .selectAll()
        .where((eb) => eb.or([eb('name', 'like', p), eb('email', 'like', p)]))
        .execute();
      return rows.map(toUser);
    }),

  getById: (id) =>
    op<{ errors: UserNotFound; deps: {} }>('getById')(async ({ fail }) => {
      const row = await db.selectFrom('users').selectAll().where('id', '=', id).executeTakeFirst();
      return row ? toUser(row) : fail(new UserNotFound());
    }),

  create: (input) =>
    op<{ errors: never; deps: {} }>('create')(async ({ now }) => {
      const t = new Date(now()).toISOString(); // tests control now(), as TestClock did
      const row: Row = { id: crypto.randomUUID(), ...input, createdAt: t, updatedAt: t };
      return toUser(await db.insertInto('users').values(row).returningAll().executeTakeFirstOrThrow());
    }),

  update: (id, input) =>
    op<{ errors: UserNotFound; deps: {} }>('update')(async ({ fail, now }) => {
      const row = await db
        .updateTable('users')
        .set({ ...input, updatedAt: new Date(now()).toISOString() })
        .where('id', '=', id)
        .returningAll()
        .executeTakeFirst();
      return row ? toUser(row) : fail(new UserNotFound()); // one statement: no check-then-write race
    }),
});

// The test implementation: a Map, same port
export const memoryUsers = (seed: User[] = []): Users => {
  const rows = new Map(seed.map((u) => [u.id, u]));
  return {
    list: (search) =>
      op<{ errors: SearchQueryTooShort; deps: {} }>('list')(async ({ fail }) => {
        const all = [...rows.values()];
        if (!search) return all;
        if (search.length < minSearchLength) return fail(new SearchQueryTooShort());
        const q = search.toLowerCase();
        return all.filter((u) => u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q));
      }),
    getById: (id) =>
      op<{ errors: UserNotFound; deps: {} }>('getById')(async ({ fail }) => rows.get(id) ?? fail(new UserNotFound())),
    create: (input) =>
      op<{ errors: never; deps: {} }>('create')(async ({ now }) => {
        const t = new Date(now());
        const u: User = { id: z.parse(UserId, crypto.randomUUID()), ...input, createdAt: t, updatedAt: t };
        rows.set(u.id, u);
        return u;
      }),
    update: (id, input) =>
      op<{ errors: UserNotFound; deps: {} }>('update')(async ({ fail, now }) => {
        const prev = rows.get(id);
        if (!prev) return fail(new UserNotFound());
        const u = { ...prev, ...input, updatedAt: new Date(now()) };
        rows.set(id, u);
        return u;
      }),
  };
};

// Wiring: the "layer" is a named factory per dep
export const wireUsers = wire({
  db: () => new Kysely<DB>({ dialect: new SqliteDialect({ database: new Database(':memory:') }) }),
  users: ({ db }: { db: Db }) => kyselyUsers(db),
});
```
Migrations are tooling, not application code: Kysely's `Migrator` with `FileMigrationProvider` (one file per migration, ordered by name, run once), or `drizzle-kit`.

## You already have this

**Provided by `@better-effect/core`** (`core`, 1)

- `Users` → `export type Users = { list(search): Op<User[], SearchQueryTooShort, {}>; getById(id): Op<User, UserNotFound, {}>; create(input): Op<User, never, {}>; update(id, input): Op<User, UserNotFound, {}> };` with `kyselyUsers(db)` and `memoryUsers(seed)` as the two implementations (recipe below)

## Use these instead

A service tag, two layers and a repository generator for four queries; the queries are still four queries.

- [kysely](https://www.npmjs.com/package/kysely): typed SQL builder and migrator. Fits because: plain promises, the transaction is just another `db` dep; replaces `SqlClient` + `SqlSchema` + `SqlModel`; MIT.
- [better-sqlite3](https://www.npmjs.com/package/better-sqlite3): synchronous SQLite driver for local and test databases. Fits because: `':memory:'` for tests, no server; behind Kysely's `SqliteDialect`; MIT.
- [drizzle-orm](https://www.npmjs.com/package/drizzle-orm): table-first alternative with its own schema and drizzle-kit migrations. Fits because: the same `db` dep, validators from `drizzle-valibot`; Apache-2.0.

## Notes and gaps

- Behaviour kept: unknown id → `UserNotFound`; short search → `SearchQueryTooShort` only when a non-empty search is shorter than 2; database and decoding problems are defects.
- Behaviour changed on purpose: `update` is one `UPDATE … RETURNING` instead of "fetch, then encode, then write", which removes a race and a round trip; the in-memory version still checks first because a Map has no statements.
- `SqlModel.makeRepository` (derive CRUD from the model) has no equivalent and none is proposed: four queries are shorter than a repository abstraction (see C29 notes; Q-C29-01 is the transaction helper).
- Open (existing): Q-C28-01 variant route; Q-C29-01 recipe helper `transaction` / `query`; Q-C29-02 error classifier; Q-C09-04 whether `wire` factories may fail with typed failures.
- Docs: section "A port with two implementations" in "Dependencies and wiring"; SQL part in 'SQL: bring a query builder' (C29).

---
<!-- file: api/ai-docs/51_http-server/fixtures/server/Users/http.md -->

# ai-docs/51_http-server/fixtures/server/Users/http → better-effect

Upstream purpose: The HTTP handlers for the users group: each endpoint calls the users service, turns unexpected errors into 500s, re-fails the expected ones with the right error value, and one endpoint reads the current user the middleware provided. A second value provides the real service and auth layers so the handlers are ready to serve.

Module disposition: out-of-scope (recipe: airlocks/orpc-client.ts; Q-P3-18 open: disposition word) → the oRPC recipes (`airlocks/orpc-server.ts`, `airlocks/orpc-client.ts`) router implementation with `opHandler` (assumed spelling, Q-C21-01); dependency wiring is `wire`

Package fate: see package summary (`ai-docs`: not shipped as a package; examples become cookbook recipes, Q-C01-01)

## Exports (2)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `UsersApiHandlersNoDeps` | const | `out-of-scope` | `export const usersRouter = (getDeps: () => AppDeps) => { const os = implement(usersContract); return { list: os.list.handler(opHandler(…, { deps: getDeps, failures: … })), … }; };` (recipe below) | "No deps" is just a function that takes them. `Effect.orDie` is `orElse(sub, (e) => { throw new Error('unexpected', { cause: e }); })`; `catchReason` / `catchReasons` are a `switch` on a flat `name` (or an exhaustive `failures` record); the handler-time `CurrentUser` read is `context.user`. `opHandler` spelling and the `failures` record are Q-C21-01 (open, assumed here); recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| `UsersApiHandlers` | const | `package` | `const deps = await wire({ db: () => openDb(), users: ({ db }: { db: Db }) => kyselyUsers(db) }); const router = usersRouter(() => deps);` (`@better-effect/wire`) | `Layer.provide([Users.layer, AuthorizationLayer])` is the `wire` record plus the middleware created with its own arguments; there is no feeding step (`Layer.provide` is not-needed, C09). Tests call `usersRouter(() => ({ users: memoryUsers() }))` |

## Recipe

```ts reference
import { implement } from '@orpc/server';
import { opHandler } from './airlocks/orpc-server.ts'; // assumed spelling, Q-C21-01
import { op, orElse, NamedError } from '@better-effect/core';
// usersContract: api/Users. Users, kyselyUsers, memoryUsers: server/Users. toJson: domain/User.

type AppDeps = { users: Users };

// An app-defined failure instead of upstream's built-in "request timeout" error class
export class RequestTimeout extends NamedError('RequestTimeout')<{}> {}

export const usersRouter = (getDeps: () => AppDeps) => {
  const os = implement(usersContract).$context<{ user: User }>();

  return {
    list: os.list.handler(
      opHandler(
        ({ input }) =>
          op<{ errors: never; deps: AppDeps }>('list')(async ({ use, deps }) => {
            // upstream: Effect.orDie. "Not expected here" is stated, not implied.
            const users = await use(
              orElse(deps.users.list(input.search), (e) => {
                throw new Error("unexpected failure in list", { cause: e });
              }),
            );
            return users.map(toJson);
          }),
        { deps: getDeps, failures: {} },
      ),
    ),

    search: os.search.handler(
      opHandler(
        ({ input }) =>
          op<{ errors: RequestTimeout | SearchQueryTooShort; deps: AppDeps }>('search')(async ({ use, deps, fail }) => {
            if (input.search === 'bad-request') return fail(new RequestTimeout());
            return (await use(deps.users.list(input.search))).map(toJson);
          }),
        { deps: getDeps, failures: { RequestTimeout: 408, SearchQueryTooShort: 422 } },
      ),
    ),

    getById: os.getById.handler(
      opHandler(
        ({ input }) =>
          op<{ errors: UserNotFound; deps: AppDeps }>('getById')(async ({ use, deps }) => toJson(await use(deps.users.getById(input.id)))),
        { deps: getDeps, failures: { UserNotFound: 404 } },
      ),
    ),

    // create and update follow the same two shapes: unexpected → defect, UserNotFound → 404
    me: os.me.handler(({ context }) => toJson(context.user)),
  };
};
```
Reading it side by side: upstream's three error operators become (a) a thrown error for "this cannot happen" (`orDie`), (b) a `failures` entry for "map this to a status" (`catchReason` + `Effect.fail`), and (c) `switch (e.name)` for anything cleverer.

## You already have this

**Provided by another `@better-effect/*` package** (`package`, 1)

- `UsersApiHandlers` → `const deps = await wire({ db: () => openDb(), users: ({ db }: { db: Db }) => kyselyUsers(db) }); const router = usersRouter(() => deps);` (`@better-effect/wire`)

**Done by a recipe over a library you already picked** (`out-of-scope`, recipe (Q-P3-18), 1)

- `UsersApiHandlersNoDeps` → `export const usersRouter = (getDeps: () => AppDeps) => { const os = implement(usersContract); return { list: os.list.handler(opHandler(…, { deps: getDeps, failures: … })), … }; };` (recipe below)

## Use these instead

Three error operators to say "this cannot happen", "send a 404" and "send a 422"; a `switch` was available the whole time.

- [@orpc/server](https://www.npmjs.com/package/@orpc/server): typed router implementation, middleware, context. Fits because: handlers are async functions, so an `Op` runs inside one with `run` / `opHandler`; MIT.
- [hono](https://www.npmjs.com/package/hono): code-first alternative: `app.get('/users/:id', …)`. Fits because: no schema DSL to learn; `app.request()` for tests; MIT.
- [@hono/standard-validator](https://www.npmjs.com/package/@hono/standard-validator): validate params, query and JSON bodies with any Standard Schema validator. Fits because: the same valibot schemas as the contract; MIT.

## Notes and gaps

- The `UsersApiHandlers` row is `package` (`@better-effect/wire` `wire`) because the dependency graph is the part better-effect owns; the route table is the recipe's.
- `opHandler` is written in its assumed spelling (Q-C21-01); treat the sketch as shape, not as final API.
- Q-C21-01 also asks whether defects reach the framework's error handler (`HTTP 500`): yes in this sketch, as upstream's `orDie` did.
- Behaviour difference worth a line in docs: upstream's `list` route turned a one-character search into a 500; the sketch keeps that to stay faithful. Mapping `SearchQueryTooShort` to 422 there is the one-word change most teams would make.
- Docs: cookbook recipe "HTTP server: handlers"; concept page 'HTTP APIs: bring a router'.

---
<!-- file: api/ai-docs/52_graphql/10_basics.md -->

# ai-docs/52_graphql/10_basics → better-effect

Upstream purpose: First GraphQL client example: generated result shapes for a "repository issues" query, the query itself, an auth middleware that adds a bearer header from config, a client service built over HTTP, and a program that runs the query and then pages through a cursor connection as a stream.

Module disposition: out-of-scope → app-owned GraphQL recipe (`GqlTransport` port + `gqlOp` helper, C20) with validators for the result shapes; no `@better-effect/*` package

Package fate: see package summary (`ai-docs`: not shipped as a package; examples become cookbook recipes, Q-C01-01). The GraphQL area itself: out of scope (C20; Q-C20-01 recipe vs recipe is open, assumed recipe)

## Exports (13)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `PageInfo` | const | `standard` | `const PageInfo = z.object({ hasNextPage: z.boolean(), endCursor: z.nullable(z.string()) });` | A validator; generated code from `@graphql-codegen/client-preset` or `gql.tada` gives you the types without writing it |
| `PageInfo` | interface | `standard` | `type PageInfo = z.output<typeof PageInfo>;` | Upstream keeps a same-named interface so hovers show a name; a type alias does the same and needs no `interface … extends` line |
| `Issue` | const | `standard` | `const Issue = z.object({ number: z.int(), title: z.string() });` | `Schema.Int` is `z.int()` |
| `Issue` | interface | `standard` | `type Issue = z.output<typeof Issue>;` | Same alias pattern |
| `IssueConnection` | const | `standard` | `const IssueConnection = z.object({ pageInfo: PageInfo, nodes: z.nullable(z.array(z.nullable(Issue))) });` | Nullable list of nullable nodes, because the GraphQL schema says so |
| `IssueConnection` | interface | `standard` | `type IssueConnection = z.output<typeof IssueConnection>;` | Same alias pattern |
| `Repository` | const | `standard` | `const Repository = z.object({ issues: IssueConnection });` | One validator per selection set |
| `Repository` | interface | `standard` | `type Repository = z.output<typeof Repository>;` | Same alias pattern |
| `RepoIssues` | const | `out-of-scope` | `const repoIssues = gqlOp({ name: 'RepoIssues', document: repoIssuesDoc, variables: z.object({ owner: z.string(), name: z.string(), after: z.optional(z.nullable(z.string())) }), result: z.object({ repository: z.nullable(Repository) }) });` | `gqlOp` is the app-owned helper from `graphql/index` (about 40 lines). Or a typed document from gql.tada / GraphQL Code Generator and one generic caller. The document string stays a string |
| `GitHubAuth` | class | `not-needed` | `const withAuth = (token: Redacted<string>): GqlMiddleware => mapRequest((r) => ({ ...r, headers: { ...r.headers, authorization: `Bearer ${reveal(token)}` } }));` | A middleware is a function around the transport (`graphql/GraphQLMiddleware`); no service tag. `Config.Redacted('GITHUB_TOKEN')` is `config(z.object({ GITHUB_TOKEN: z.string() }), envSource())` plus `redacted` (@better-effect/config) |
| `GitHubGraphQLGroup` | const | `not-needed` | `export const github = { repoIssues };` (or `import * as github from './github.ops.ts'`) | The group existed to carry middleware types into the client; middleware lives on the transport (`graphql/GraphQLGroup`) |
| `GitHub` | class | `not-needed` | `deps: { gql: GqlTransport }`, built with `wire({ gql: ({ config }: { config: Config }) => withAuth(config.token)(httpTransport({ url: 'https://api.github.com/graphql' })) })` | The service tag, `layer` and `layerTest` disappear: tests pass `fakeDeps({ gql: fakeTransport(…) })`. Queries go out as POST; subscriptions use `graphql-sse` or `graphql-ws` behind the same port |
| `program` | const | `core` | `export const program = op<{ errors: GqlFailure; deps: { gql: GqlTransport } }>('program')(async ({ use }) => { … });` (recipe below) | A function of deps, run with `run(program, deps)` at the edge. `Effect.provide(GitHub.layer)` is "pass the deps you wired". Paging is a loop (`graphql/GraphQLClient` rows `pages`, `items`); `Stream.take(120)` is a counter and a `break` |

## Recipe

```ts reference
import { op } from '@better-effect/core';
import { z } from 'zod/mini';
// gqlOp, GqlTransport, GqlFailure, GqlMiddleware, mapRequest, httpTransport: app-owned recipe, see graphql/index

const repoIssues = gqlOp({ name: 'RepoIssues', document: repoIssuesDoc, /* variables, result as in the table */ });

export const program = op<{ errors: GqlFailure; deps: { gql: GqlTransport } }>('program')(async ({ use }) => {
  const vars = { owner: 'acme', name: 'app' };

  // Variables are validated on the way out and the result on the way in; GraphQL `errors`
  // fail with GqlResponseError (a partial-data variant is a second helper)
  const first = await use(repoIssues(vars));
  console.info(`First page has ${first.repository?.issues.nodes?.length ?? 0} issues`);

  // Page through the connection, one request at a time, only while this loop runs
  const titles: (string | undefined)[] = [];
  for (let after: string | undefined; titles.length < 120; ) {
    const page = (await use(repoIssues({ ...vars, after }))).repository?.issues;
    if (!page) break;
    for (const node of page.nodes ?? []) titles.push(node?.title);
    if (!page.pageInfo.hasNextPage || !page.pageInfo.endCursor) break;
    after = page.pageInfo.endCursor;
  }
  console.info(`Fetched ${Math.min(titles.length, 120)} issues`);
});

// Composition root
const deps = await wire({
  gql: () => withAuth(redacted(process.env.GITHUB_TOKEN!))(httpTransport({ url: 'https://api.github.com/graphql' })),
});
await run(program, deps);
```
Paging past the target count fetches a whole last page and then stops, as the stream version does; trim with `titles.slice(0, 120)` if the exact count matters. A stuck cursor guard (`PagingStuck`) is in the `GraphQLClient` rows.

## You already have this

**Provided by `@better-effect/core`** (`core`, 1)

- `program` → `export const program = op<{ errors: GqlFailure; deps: { gql: GqlTransport } }>('program')(async ({ use }) => { … });` (recipe below)

**Covered by an open standard or ecosystem contract** (`standard`, 8)

- `PageInfo` → `const PageInfo = z.object({ hasNextPage: z.boolean(), endCursor: z.nullable(z.string()) });`
- `PageInfo` (interface) → `type PageInfo = z.output<typeof PageInfo>;`
- `Issue` → `const Issue = z.object({ number: z.int(), title: z.string() });`
- `Issue` (interface) → `type Issue = z.output<typeof Issue>;`
- `IssueConnection` → `const IssueConnection = z.object({ pageInfo: PageInfo, nodes: z.nullable(z.array(z.nullable(Issue))) });`
- `IssueConnection` (interface) → `type IssueConnection = z.output<typeof IssueConnection>;`
- `Repository` → `const Repository = z.object({ issues: IssueConnection });`
- `Repository` (interface) → `type Repository = z.output<typeof Repository>;`

**The concept is gone; write this instead** (`not-needed`, 3)

- `GitHubAuth` → `const withAuth = (token: Redacted<string>): GqlMiddleware => mapRequest((r) => ({ ...r, headers: { ...r.headers, authorization: `Bearer ${reveal(token)}` } }));`
- `GitHubGraphQLGroup` → `export const github = { repoIssues };` (or `import * as github from './github.ops.ts'`)
- `GitHub` → `deps: { gql: GqlTransport }`, built with `wire({ gql: ({ config }: { config: Config }) => withAuth(config.token)(httpTransport({ url: 'https://api.github.com/graphql' })) })`

**Not ours to ship; write or use this instead** (`out-of-scope`, 1)

- `RepoIssues` → `const repoIssues = gqlOp({ name: 'RepoIssues', document: repoIssuesDoc, variables: z.object({ owner: z.string(), name: z.string(), after: z.optional(z.nullable(z.string())) }), result: z.object({ repository: z.nullable(Repository) }) });`

## Use these instead

A middleware service, a group, a client service and a layer stack to put one header on one POST.

- [@urql/core](https://www.npmjs.com/package/@urql/core): framework-free GraphQL client: dedup, caching, exchanges. Fits because: promise API (`client.query(…).toPromise()`), typed documents, one `airlock` per call; MIT.
- [graphql-request](https://www.npmjs.com/package/graphql-request): minimal GraphQL-over-HTTP client. Fits because: a typed-document-friendly `request(url, doc, vars)` with headers and an `AbortSignal`; MIT.
- [gql.tada](https://www.npmjs.com/package/gql.tada): types for queries inferred from the query string. Fits because: types only; replaces the generator and every `Schema.Struct` above; MIT.

## Notes and gaps

- Package rule: every GraphQL row defers to the C20 decision (recipe; Q-C20-01 open). Nothing here proposes new API.
- The generated-code story (`graphqlgen` writing `.graphql.ts` modules) is tooling: GraphQL Code Generator's client preset (C39: generators out-of-scope).
- Docs: cookbook recipe "GraphQL client: getting started" in the page 'GraphQL: bring a GraphQL client' (C20).

---
<!-- file: api/ai-docs/52_graphql/30_batching.md -->

# ai-docs/52_graphql/30_batching → better-effect

Upstream purpose: Shows how concurrent single-id lookups collapse into one `nodes(ids:)` request: a generated result shape with a "some other node type" escape, a resolver that hands back one result per id and limits a batch to 100, and a function that fires many lookups at once.

Module disposition: package → `batch(loader)` from `@better-effect/cache` (key-ordered results), with an app-owned GraphQL loader; the generated shapes are validators

Package fate: see package summary (`ai-docs`: not shipped as a package; examples become cookbook recipes, Q-C01-01)

## Exports (11)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Repository` | const | `standard` | `const Repository = z.object({ __typename: z.literal('Repository'), nameWithOwner: z.string() });` | One validator per selection |
| `Repository` | interface | `standard` | `type Repository = z.output<typeof Repository>;` | Alias pattern as in `10_basics` |
| `NodeOther` | const | `standard` | `const NodeOther = z.object({ __typename: z.enum(['Issue', 'PullRequest', 'User']) });` | "Any other node type" is the remaining typenames, listed. Upstream computes them from the schema; `graphql-codegen` emits the same union |
| `NodeOther` | interface | `standard` | `type NodeOther = z.output<typeof NodeOther>;` | Alias pattern |
| `RepoNodes` | const | `out-of-scope` | `const repoNodes = gqlOp({ name: 'RepoNodes', document: 'query RepoNodes($ids:[ID!]!){nodes(ids:$ids){__typename ...on Repository{nameWithOwner}}}', variables: z.object({ ids: z.array(z.string()) }), result: z.object({ nodes: z.array(z.nullable(z.union([Repository, NodeOther]))) }) });` | App-owned `gqlOp` recipe (C20). The document-as-template object (variables / selections / fragments) exists only so `aliased` can rewrite names; a plain string is enough here |
| `RepoNodes` | namespace | `not-needed` | `type RepoNodesVariables = z.input<>…variables schema…>; type RepoNodesResult = z.output<>…result schema…>;` | Two type aliases next to the const; no merged namespace (type aliases are the better-effect style; no merged namespaces) |
| `RepoNodesGraphQLGroup` | const | `not-needed` | `export const ops = { repoNodes };` | A module or an object literal (`graphql/GraphQLGroup`) |
| `GitHubGraphQLGroup` | const | `not-needed` | `const github = { ...ops };` with middleware on the transport: `withAuth(token)(transport)` | "Your code attaches the middleware" is a function application on the transport, not a group method |
| `GitHub` | class | `package` | `const getRepo = batch<string, Repository, GqlFailure \| RepoNotFound>((ids, { signal }) => run(loadRepos(ids), deps, { signal }), { maxBatch: 100 });` then `await use(getRepo(id))` (recipe below) | `GraphQLResolver.ordered` + `RequestResolver.batchN(100)` + `request` are one `batch` call (see `graphql/GraphQLResolver`). A per-user `batchKey` is a separate `batch` instance per key (Q-C11-02, Q-C20-02: whose deps and signal a shared loader runs with) |
| `repoNames` | const | `core` | `const repoNames = (ids: readonly string[]) => op<…>('repoNames')(async ({ use }) => (await use(all(ids.map(getRepo), { concurrency: 'unbounded' }))).map((r) => r.nameWithOwner));` | `Effect.forEach(…, { concurrency: 'unbounded' })` is `all(xs.map(f), …)` (R3 mapping); the span is `withSpan('repoNames', …)` |
| `program` | const | `core` | `await run(repoNames(['R_1', 'R_2']), deps)` | The two lookups are one POST because both calls land in the same batch window |

## Recipe

```ts reference
import { op, ok, err, all, run, NamedError } from '@better-effect/core';
import { batch } from '@better-effect/cache';
import { withSpan } from '@better-effect/opentelemetry';

class RepoNotFound extends NamedError('RepoNotFound')<{ id: string }> {}

// Loader contract (Q-C11-02, proposed): one Result per key, in key order
const loadRepos = (ids: readonly string[]) =>
  op<{ errors: GqlFailure; deps: { gql: GqlTransport } }>('loadRepos')(async ({ use }) => {
    const r = await use(repoNodes({ ids: [...ids] }));
    return r.nodes.map((n, i) =>
      n?.__typename === 'Repository' ? ok(n) : err(new RepoNotFound({ id: ids[i]! })),
    );
  });

// GitHub accepts at most 100 ids per request; `deps` is closed over where the app is wired
export const getRepo = batch<string, Repository, GqlFailure | RepoNotFound>((ids, { signal }) => run(loadRepos(ids), deps, { signal }), { maxBatch: 100 });

export const repoNames = (ids: readonly string[]) =>
  withSpan(
    'repoNames',
    op<{ errors: GqlFailure | RepoNotFound; deps: { gql: GqlTransport } }>('repoNames')(async ({ use }) => {
      const repos = await use(all(ids.map(getRepo), { concurrency: 'unbounded' }));
      return repos.map((r) => r.nameWithOwner);
    }),
  );

await run(repoNames(['R_1', 'R_2']), deps);
```

## You already have this

**Provided by `@better-effect/core`** (`core`, 2)

- `repoNames` → `const repoNames = (ids: readonly string[]) => op<…>('repoNames')(async ({ use }) => (await use(all(ids.map(getRepo), { concurrency: 'unbounded' }))).map((r) => r.nameWithOwner));`
- `program` → `await run(repoNames(['R_1', 'R_2']), deps)`

**Provided by another `@better-effect/*` package** (`package`, 1)

- `GitHub` → `const getRepo = batch<string, Repository, GqlFailure | RepoNotFound>((ids, { signal }) => run(loadRepos(ids), deps, { signal }), { maxBatch: 100 });` then `await use(getRepo(id))` (recipe below)

**Covered by an open standard or ecosystem contract** (`standard`, 4)

- `Repository` → `const Repository = z.object({ __typename: z.literal('Repository'), nameWithOwner: z.string() });`
- `Repository` (interface) → `type Repository = z.output<typeof Repository>;`
- `NodeOther` → `const NodeOther = z.object({ __typename: z.enum(['Issue', 'PullRequest', 'User']) });`
- `NodeOther` (interface) → `type NodeOther = z.output<typeof NodeOther>;`

**The concept is gone; write this instead** (`not-needed`, 3)

- `RepoNodes` (namespace) → `type RepoNodesVariables = z.input<>…variables schema…>; type RepoNodesResult = z.output<>…result schema…>;`
- `RepoNodesGraphQLGroup` → `export const ops = { repoNodes };`
- `GitHubGraphQLGroup` → `const github = { ...ops };` with middleware on the transport: `withAuth(token)(transport)`

**Not ours to ship; write or use this instead** (`out-of-scope`, 1)

- `RepoNodes` → `const repoNodes = gqlOp({ name: 'RepoNodes', document: 'query RepoNodes($ids:[ID!]!){nodes(ids:$ids){__typename ...on Repository{nameWithOwner}}}', variables: z.object({ ids: z.array(z.string()) }), result: z.object({ nodes: z.array(z.nullable(z.union([Repository, NodeOther]))) }) });`

## Use these instead

A resolver, a request resolver and a batch limiter to collect ids into an array.

- [dataloader](https://www.npmjs.com/package/dataloader): per-tick batching and caching of key lookups. Fits because: the long-standing GraphQL batching primitive; promise API, so `airlock` lifts it; MIT.
- [@urql/core](https://www.npmjs.com/package/@urql/core): client with request dedup and a batching exchange. Fits because: batching as configuration rather than code; MIT.
- [gql.tada](https://www.npmjs.com/package/gql.tada): typed documents. Fits because: keeps `nodes(ids:)` results typed without hand-written unions; MIT.

## Notes and gaps

- Q-C11-02 (batch options and loader contract) and Q-C20-02 (deps and abort of a shared batch) are the existing open questions; no new ones.
- The `RepoNodes` document template exists to feed `aliased`; the next module (`40_aliased-batching`) shows how that becomes a loader that builds a string.
- Upstream's error type for a missing node was `NoSuchElementError`; here the app names it (`RepoNotFound { id }`).
- Docs: cookbook recipe "GraphQL client: batching by id", cross-linked to "Batching and caching".

---
<!-- file: api/ai-docs/52_graphql/40_aliased-batching.md -->

# ai-docs/52_graphql/40_aliased-batching → better-effect

Upstream purpose: For APIs with no "list of keys" field: many single-item lookups are sent as one request in which the same root field appears under numbered aliases, each slice is decoded on its own, and an error in one slice fails only that call. Batches hold ten slices by default.

Module disposition: package → `batch(loader)` from `@better-effect/cache`, with an app-owned loader that builds one aliased document; the generated shapes are validators

Package fate: see package summary (`ai-docs`: not shipped as a package; examples become cookbook recipes, Q-C01-01)

## Exports (11)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `PullRequestPullRequest` | const | `standard` | `const PullRequestPullRequest = z.object({ number: Int, title: z.string() });` | `Int` is `z.int()` (add `z.gte(-2147483648)` / `z.lte(2147483647)` for the 32-bit range GraphQL `Int` promises) |
| `PullRequestPullRequest` | interface | `standard` | `type PullRequestPullRequest = z.output<typeof PullRequestPullRequest>;` | Alias pattern |
| `Repository` | const | `standard` | `const Repository = z.object({ pullRequest: z.nullable(PullRequestPullRequest) });` | Nullable because a missing pull request is data, not an error |
| `Repository` | interface | `standard` | `type Repository = z.output<typeof Repository>;` | Alias pattern |
| `PullRequest` | const | `out-of-scope` | `const pullRequest = gqlOp({ name: 'PullRequest', document: prDoc, variables: z.object({ owner: z.string(), name: z.string(), number: Int }), result: z.object({ repository: z.nullable(Repository) }) });` | App-owned `gqlOp` (C20). The template form (odd entries of `body` are renameable names) only serves `aliased`; the loader below builds its own string instead |
| `PullRequest` | namespace | `not-needed` | `type PrVariables = z.input<typeof prVariables>; type PrResult = z.output<typeof prResult>;` | Two aliases; no merged namespace |
| `PrGraphQLGroup` | const | `not-needed` | `export const ops = { pullRequest };` | A module or an object literal |
| `GitHubGraphQLGroup` | const | `not-needed` | `const transport = withAuth(token)(httpTransport({ url }));` | Middleware is applied to the transport |
| `GitHub` | class | `package` | `const getPullRequest = batch<PrKey, Repository, GqlFailure \| PrLookupFailed>((keys, { signal }) => run(loadPullRequests(keys), deps, { signal }), { maxBatch: 10 });` (recipe below) | `GraphQLResolver.aliased` + `request` become `batch` plus a loader that writes the aliased document (the aliasing itself is app code and out-of-scope, C20 row `aliased`). The default of 10 slices is stated as `maxBatch: 10`, because GitHub's query cost grows with query size. Q-C11-02 / Q-C20-02 apply |
| `pullRequestTitles` | const | `core` | `const titles = (numbers: readonly number[]) => withSpan('pullRequestTitles', op<…>('titles')(async ({ use }) => { const rs = await use(all(numbers.map((n) => getPullRequest({ owner, name, number: n })), { concurrency: 'unbounded' })); return rs.map((r) => r.repository?.pullRequest?.title ?? null); }));` | `all` with `concurrency: 'unbounded'`; `?? null` is `Option.getOrElse`; a missing pull request is `null` and fails nobody |
| `program` | const | `core` | `await run(titles([1, 2, 3]), deps)` | One POST for three lookups, one aliased root field each |

## Recipe

```ts reference
import { op, ok, err, all, run, NamedError } from '@better-effect/core';
import { batch } from '@better-effect/cache';

type PrKey = { owner: string; name: string; number: number };
class PrLookupFailed extends NamedError('PrLookupFailed')<{ key: PrKey; messages: string[] }> {}

// One document for the whole batch: a variable group and an alias per key
const buildDocument = (keys: readonly PrKey[]) => {
  const vars = keys.map((_, i) => `$o${i}:String!,$n${i}:String!,$p${i}:Int!`).join(',');
  const body = keys
    .map((_, i) => `_${i}_repository:repository(owner:$o${i},name:$n${i}){pullRequest(number:$p${i}){number title}}`)
    .join(' ');
  return `query PullRequests(${vars}){${body}}`;
};

const loadPullRequests = (keys: readonly PrKey[]) =>
  op<{ errors: GqlFailure; deps: { gql: GqlTransport } }>('loadPullRequests')(async ({ deps, signal }) => {
    const variables = Object.fromEntries(
      keys.flatMap((k, i) => [[`o${i}`, k.owner], [`n${i}`, k.name], [`p${i}`, k.number]]),
    );
    const { body } = await deps.gql.execute({ query: buildDocument(keys), variables }, signal);
    return keys.map((key, i) => {
      // An error under `_i_repository` fails that key only
      const mine = (body.errors ?? []).filter((e) => e.path?.[0] === `_${i}_repository`);
      if (mine.length) return err(new PrLookupFailed({ key, messages: mine.map((e) => e.message) }));
      return ok(z.parse(Repository, (body.data as Record<string, unknown>)[`_${i}_repository`]));
    });
  });

// GitHub's query cost and timeouts grow with query size: keep batches small; `deps` is closed over where the app is wired
export const getPullRequest = batch<PrKey, Repository, GqlFailure | PrLookupFailed>((keys, { signal }) => run(loadPullRequests(keys), deps, { signal }), { maxBatch: 10 });
```
Two properties to check in your own copy: that `GqlTransport.execute` hands back partial `data` together with `errors` (the recipe's `GqlAnswer` does), and that the loader's `signal` is the first caller's or a shared one (Q-C20-02).

## You already have this

**Provided by `@better-effect/core`** (`core`, 2)

- `pullRequestTitles` → `const titles = (numbers: readonly number[]) => withSpan('pullRequestTitles', op<…>('titles')(async ({ use }) => { const rs = await use(all(numbers.map((n) => getPullRequest({ owner, name, number: n })), { concurrency: 'unbounded' })); return rs.map((r) => r.repository?.pullRequest?.title ?? null); }));`
- `program` → `await run(titles([1, 2, 3]), deps)`

**Provided by another `@better-effect/*` package** (`package`, 1)

- `GitHub` → `const getPullRequest = batch<PrKey, Repository, GqlFailure | PrLookupFailed>((keys, { signal }) => run(loadPullRequests(keys), deps, { signal }), { maxBatch: 10 });` (recipe below)

**Covered by an open standard or ecosystem contract** (`standard`, 4)

- `PullRequestPullRequest` → `const PullRequestPullRequest = z.object({ number: Int, title: z.string() });`
- `PullRequestPullRequest` (interface) → `type PullRequestPullRequest = z.output<typeof PullRequestPullRequest>;`
- `Repository` → `const Repository = z.object({ pullRequest: z.nullable(PullRequestPullRequest) });`
- `Repository` (interface) → `type Repository = z.output<typeof Repository>;`

**The concept is gone; write this instead** (`not-needed`, 3)

- `PullRequest` (namespace) → `type PrVariables = z.input<typeof prVariables>; type PrResult = z.output<typeof prResult>;`
- `PrGraphQLGroup` → `export const ops = { pullRequest };`
- `GitHubGraphQLGroup` → `const transport = withAuth(token)(httpTransport({ url }));`

**Not ours to ship; write or use this instead** (`out-of-scope`, 1)

- `PullRequest` → `const pullRequest = gqlOp({ name: 'PullRequest', document: prDoc, variables: z.object({ owner: z.string(), name: z.string(), number: Int }), result: z.object({ repository: z.nullable(Repository) }) });`

## Use these instead

Aliases for the APIs that did not give you a list field, and a template type so the aliases can be renamed; it is still string concatenation.

- [dataloader](https://www.npmjs.com/package/dataloader): per-tick batching. Fits because: one loader function per batch, same shape as `batch`; MIT.
- [graphql](https://www.npmjs.com/package/graphql): reference implementation: parse and print documents instead of concatenating strings. Fits because: build the aliased document as an AST when strings stop being enough; MIT.
- [@urql/core](https://www.npmjs.com/package/@urql/core): client with request dedup. Fits because: cheaper than writing the loader if you can accept its exchange model; MIT.

## Notes and gaps

- Disposition rationale: the part better-effect provides is the batching window and the key-to-result contract (`batch`). The aliasing is a GraphQL trick and not a utility-belt feature, consistent with C20's out-of-scope row for `aliased`.
- Open (existing): Q-C11-02 batch options and loader contract; Q-C20-02 deps and abort of a shared batch. No new questions.
- `Schema.Number.check(Schema.isInt32())` → see the `Int` row note above.
- Docs: cookbook recipe "GraphQL client: batching with aliases", cross-linked to "Batching and caching".

---
<!-- file: api/ai-docs/52_graphql/50_errors-and-retries.md -->

# ai-docs/52_graphql/50_errors-and-retries → better-effect

Upstream purpose: Reads rate-limit headers in middleware and logs when few points remain, tells GraphQL errors apart by an extra "type" field, and retries timeouts and rate limits with a policy that honours the server's own retry-after hint or the primary-limit reset time. Subscriptions retry by themselves; queries and mutations never do.

Module disposition: package → `@better-effect/schedule` `retry` with a plain policy function, around an app-owned GraphQL failure type; middleware is a function

Package fate: see package summary (`ai-docs`: not shipped as a package; examples become cookbook recipes, Q-C01-01)

## Exports (4)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `RateLimit` | class | `not-needed` | `const logRateLimit = (log: Logger): GqlMiddleware => (next) => ({ execute: async (r, s) => { const a = await next.execute(r, s); … return a; }, subscribe: next.subscribe });` (recipe below) | A middleware is a function around the transport; there is no service tag or layer. Headers are on the answer (`a.headers?.get('x-ratelimit-remaining')`), which is why a middleware, not the caller, sees them |
| `hasErrorType` | const | `platform` | `const hasErrorType = (e: GqlFailure, type: string) => e.name === 'GqlResponseError' && e.errors.every((x) => x.type === type);` | A plain function over the flat failure. `GraphQLFormattedError` keeps unknown keys, so `x.type` is read with a small cast or a typed extension |
| `retryGitHub` | const | `package` | `const retryGitHub = <A, E, R>(sub: Op<A, E \| GqlFailure, R>) => retry(sub, { times: 5, policy: gitHubPolicy(now) });` | `Effect.retry` with `schedule` + `while` + `times` is `retry` with a policy function that returns `undefined` to stop, so retryability is decided in one place and no predicate option is needed (attempt numbering from 1 is assumed; Q-P03-06 is the generic policy type) |
| `program` | const | `core` | `const program = op<…>('program')(async ({ use }) => { const r = await use(recover(retryGitHub(repoIssues({ owner: 'acme', name: 'missing' })), { GqlResponseError: (e) => (hasErrorType(e, 'NOT_FOUND') ? null : fail(e)) })); console.info(r === null ? 'No such repository' : `${r.repository?.issues.nodes?.length} issues`); });` | `catchIf` is a `recover` handler that returns a value for the case you want and `fail(e)` for the rest, as the `catchReason` rows in batch C08 show |

## Recipe

```ts reference
import { retry, exponential } from '@better-effect/schedule';
import { recover } from '@better-effect/core';
// GqlFailure = GqlResponseError | GqlTransportError | ParseError (graphql/index); the two app-defined
// failures carry { status?: number; headers?: Headers } (an app-level choice; assumed here)

// Middleware: look at every answer, including ones that carry GraphQL `errors`
export const logRateLimit = (log: { warn(msg: string): void }): GqlMiddleware => (next) => ({
  execute: async (r, s) => {
    const answer = await next.execute(r, s);
    const remaining = Number(answer.headers?.get('x-ratelimit-remaining'));
    if (remaining < 500) log.warn(`GitHub rate limit: ${remaining} points left`);
    return answer;
  },
  subscribe: next.subscribe,
});

const header = (e: GqlFailure, name: string) =>
  'headers' in e ? e.headers?.get(name) ?? undefined : undefined;
const status = (e: GqlFailure) => ('status' in e ? e.status : undefined);

const primaryLimitHit = (e: GqlFailure) => header(e, 'x-ratelimit-remaining') === '0';

// Retryable: a network failure, a 429 or 5xx, or anything with Retry-After
const isRetryable = (e: GqlFailure) =>
  e.name === 'GqlTransportError' ||
  (status(e) !== undefined && (status(e) === 429 || status(e)! >= 500)) ||
  header(e, 'retry-after') !== undefined;

// A policy is a function: delay in ms, or undefined to stop.
// The clock is a parameter, so tests pass fakeClock's now.
export const gitHubPolicy = (now: () => number) => {
  const backoff = exponential({ base: 1000 });
  return (info: { attempt: number; error?: GqlFailure }) => {
    const e = info.error;
    if (!e || !(isRetryable(e) || primaryLimitHit(e))) return undefined;
    const retryAfter = header(e, 'retry-after');
    if (retryAfter !== undefined) return Number(retryAfter) * 1000;
    if (!primaryLimitHit(e)) return backoff(info);
    const reset = Number(header(e, 'x-ratelimit-reset')) * 1000;
    return Number.isFinite(reset) ? Math.max(0, reset - now()) : 60_000; // never plain backoff while limited
  };
};

export const retryGitHub = <A, E, R>(sub: Op<A, E | GqlFailure, R>, now: () => number) =>
  retry(sub, { times: 5, policy: gitHubPolicy(now) });
```
Queries and mutations are not retried by anything unless you wrap them; retry only mutations that are safe to send twice. With a paging loop, wrap the single page request (as above), not the whole loop, so a retry does not restart from page one. Subscriptions: `graphql-ws` and `graphql-sse` reconnect options are the client library's; a primary rate limit without retry-after should end the subscription and wait for the reset time, as upstream says.

## You already have this

**Provided by `@better-effect/core`** (`core`, 1)

- `program` → `const program = op<…>('program')(async ({ use }) => { const r = await use(recover(retryGitHub(repoIssues({ owner: 'acme', name: 'missing' })), { GqlResponseError: (e) => (hasErrorType(e, 'NOT_FOUND') ? null : fail(e)) })); console.info(r === null ? 'No such repository' : `${r.repository?.issues.nodes?.length} issues`); });`

**Provided by another `@better-effect/*` package** (`package`, 1)

- `retryGitHub` → `const retryGitHub = <A, E, R>(sub: Op<A, E | GqlFailure, R>) => retry(sub, { times: 5, policy: gitHubPolicy(now) });`

**Already in the language or runtime** (`platform`, 1)

- `hasErrorType` → `const hasErrorType = (e: GqlFailure, type: string) => e.name === 'GqlResponseError' && e.errors.every((x) => x.type === type);`

**The concept is gone; write this instead** (`not-needed`, 1)

- `RateLimit` → `const logRateLimit = (log: Logger): GqlMiddleware => (next) => ({ execute: async (r, s) => { const a = await next.execute(r, s); … return a; }, subscribe: next.subscribe });` (recipe below)

## Use these instead

A schedule modifier whose real content is "read two headers and wait that long".

- [cockatiel](https://www.npmjs.com/package/cockatiel): retry, circuit breaker, timeout, bulkhead policies. Fits because: promise-based, takes an `AbortSignal`; a `retry` policy with a custom backoff can replace `gitHubPolicy` if you do not want `@better-effect/schedule` here; MIT.
- [p-retry](https://www.npmjs.com/package/p-retry): retry a promise-returning function with backoff. Fits because: `shouldRetry` and `AbortSignal` options, tiny; MIT.
- [graphql-ws](https://www.npmjs.com/package/graphql-ws): subscriptions with built-in reconnect and `retryWait`. Fits because: covers the "subscriptions retry by themselves" half; MIT.

## Notes and gaps

- Assumption to confirm at reconciliation: policy attempt numbering starts at 1 and `info.error` is present on every retry decision (CONVENTIONS; Q-P03-06 generic `Policy<E, A>`).
- `Effect.catchIf` → `recover` handler returning a value or `fail(e)`: same spelling as the nested-reason rows in C08; no new proposal.
- Docs: section "Errors, retries and rate limits" in 'GraphQL: bring a GraphQL client', cross-linked to "Retry and repeat".

---
<!-- file: api/ai-docs/60_child-process/10_working-with-child-processes.md -->

# ai-docs/60_child-process/10_working-with-child-processes → better-effect

Upstream purpose: A small "dev tools" service built on the process API: collect a command's output as a string, list changed files via line output, build a two-command pipeline, and stream a long-running command's output line by line while checking the exit code. Spawning needs a scope so the child is cleaned up.

Module disposition: platform → `node:child_process` (`spawn`, `execFile`) called inside an op with the op's `signal`; an `Exec` port in deps for tests

Package fate: see package summary (`ai-docs`: not shipped as a package; examples become cookbook recipes, Q-C01-01). Process area: platform, no `@better-effect/process` (C30; Q-C30-01 helper vs recipe is open, assumed recipe)

## Exports (3)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `DevToolsError` | class | `core` | `export class DevToolsError extends NamedError('DevToolsError')<{ cause: unknown }> {}` | Or use C30's `CommandFailed { file, code, signal, stderr }` directly and skip the wrapper; kept here so the example's error type survives. The `Schema.Defect()` field is `unknown` |
| `DevTools` | class | `platform` | `type Exec = (file: string, args: string[], opts?: { env?: Record<string, string> }) => Op<{ stdout: string; stderr: string }, CommandFailed, {}>;` and four functions over `deps.exec` (recipe below) | The service tag, `layer` and `NodeServices.layer` vanish: the port is a function type, the Node implementation is `promisify(execFile)`, tests pass a fake `Exec`. Span names are `withSpan('DevTools.changedTypeScriptFiles', …)`; `annotateCurrentSpan` is `trace.getActiveSpan()?.setAttribute('baseRef', baseRef)` |
| `program` | const | `core` | `const program = op<{ errors: CommandFailed; deps: { exec: Exec } }>('program')(async ({ use }) => { console.info(`node=${await use(nodeVersion)}`); });` | `Effect.provide(DevTools.layer)` is "run with the deps you wired": `await run(program, { exec: nodeExec })` |

## Recipe

```ts reference
import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { promisify } from 'node:util';
import { op, airlock, NamedError, type Op } from '@better-effect/core';
import { withSpan } from '@better-effect/opentelemetry';
import { trace } from '@opentelemetry/api';

class CommandFailed extends NamedError('CommandFailed')<{ file: string; code: number | null; signal: string | null; stderr: string }> {}
export type Exec = (file: string, args: string[], opts?: { env?: Record<string, string> }) =>
  Op<{ stdout: string; stderr: string }, CommandFailed, {}>;

const execFileP = promisify(execFile);

// Node implementation. Arguments are an array: nothing is quoted, nothing is a shell string.
export const nodeExec: Exec = (file, args, opts) =>
  airlock({ classify: (cause: any) => new CommandFailed({ file, code: cause?.code ?? null, signal: cause?.signal ?? null, stderr: String(cause?.stderr ?? '') }) })((signal) => execFileP(file, args, { signal, env: { ...process.env, ...opts?.env } }));

const lines = (s: string) => s.split('\n').filter(Boolean);

export const nodeVersion = op<{ errors: CommandFailed; deps: { exec: Exec } }>('nodeVersion')(async ({ use, deps }) =>
  (await use(deps.exec('node', ['--version']))).stdout.trim());

export const changedTypeScriptFiles = (baseRef: string) =>
  withSpan('DevTools.changedTypeScriptFiles', op<{ errors: CommandFailed; deps: { exec: Exec } }>('changedTypeScriptFiles')(async ({ use, deps }) => {
    trace.getActiveSpan()?.setAttribute('baseRef', baseRef);
    const { stdout } = await use(deps.exec('git', ['diff', '--name-only', `${baseRef}...HEAD`]));
    return lines(stdout).filter((f) => f.endsWith('.ts'));
  }));

// The pipeline `git log | head -n 5` needs no second process: ask git for five lines
export const recentCommitSubjects = op<{ errors: CommandFailed; deps: { exec: Exec } }>('recentCommitSubjects')(async ({ use, deps }) =>
  lines((await use(deps.exec('git', ['log', '--pretty=format:%s', '-n', '5']))).stdout));
// (When a real pipe is needed: execa('git', ['log']).pipe('head', ['-n', '5']))

// Streaming: spawn, read lines while it runs, then check the exit code. The op's signal kills the child.
export const runLintFix = op<{ errors: CommandFailed; deps: {} }>('runLintFix')(async ({ signal, fail }) => {
  const child = spawn('pnpm', ['lint-fix'], { env: { ...process.env, FORCE_COLOR: '1' }, signal, stdio: ['ignore', 'pipe', 'pipe'] });
  const out = createInterface({ input: child.stdout! });
  const err = createInterface({ input: child.stderr! });
  const pump = async (rl: typeof out) => { for await (const line of rl) console.log(`[lint-fix] ${line}`); };
  await Promise.all([pump(out), pump(err), once(child, 'close')]);
  if (child.exitCode !== 0) return fail(new CommandFailed({ file: 'pnpm', code: child.exitCode, signal: child.signalCode, stderr: '' }));
});
```
Two honest differences from upstream: `all` (stdout and stderr interleaved) is two readers here (or `stdio: ['ignore', 'pipe', 'inherit']` to pass stderr through); and the scope that closes the child is the abort signal, because a Node child process is not disposable.

## You already have this

**Provided by `@better-effect/core`** (`core`, 2)

- `DevToolsError` → `export class DevToolsError extends NamedError('DevToolsError')<{ cause: unknown }> {}`
- `program` → `const program = op<{ errors: CommandFailed; deps: { exec: Exec } }>('program')(async ({ use }) => { console.info(`node=${await use(nodeVersion)}`); });`

**Already in the language or runtime** (`platform`, 1)

- `DevTools` → `type Exec = (file: string, args: string[], opts?: { env?: Record<string, string> }) => Op<{ stdout: string; stderr: string }, CommandFailed, {}>;` and four functions over `deps.exec` (recipe below)

## Use these instead

A service, a spawner layer and a scope to run `git diff`.

- [execa](https://www.npmjs.com/package/execa): process execution with a promise API, `cancelSignal`, pipes between processes, line iteration. Fits because: takes the op's `AbortSignal`; arguments are an array, nothing is quoted; MIT.
- [tinyexec](https://www.npmjs.com/package/tinyexec): tiny `spawn` wrapper returning `{ stdout, stderr, exitCode }`. Fits because: `signal` and `timeout` options, almost no dependencies; MIT.
- [nano-spawn](https://www.npmjs.com/package/nano-spawn): minimal promise `spawn` with line iteration. Fits because: passes every `node:child_process` option through, including `signal`; MIT.

## Notes and gaps

- Picks repeat C30 `process/index` on purpose, so the recipe page is self-contained.
- Open (existing): Q-C30-01 (user-owned, package-or-recipe): does the process-main recipe (`airlocks/main.ts`) ship the `exec` helper above?
- Behaviour kept: the example's pipeline value is kept as a one-liner note; `Stream.decodeText` + `Stream.splitLines` is `readline` (platform), or `splitLines` from `@better-effect/stream` (N-C18-01) for a Web Streams source.
- Docs: section "Running other programs (upstream `ChildProcess`)" in "Files, paths and terminals: use the runtime" (C30).

---
<!-- file: api/ai-docs/71_ai/10_language-model.md -->

# ai-docs/71_ai/10_language-model → better-effect

Upstream purpose: Configure two providers from environment secrets, wrap model calls in a service that offers plain text generation (with usage and finish reason), schema-validated object generation and streamed text, and try a cheaper model up to three times before falling back to a stronger one from another provider.

Module disposition: open → Q-C02-01 (is there a the AI recipe (`airlocks/ai.ts`) (C07, N-C07-01), or only an app-written `generate` / `stream` recipe over `deps: { model: LanguageModel }`?); working assumption: out-of-scope recipe

Package fate: see package summary (`ai-docs`: not shipped as a package; examples become cookbook recipes, Q-C01-01). AI area: DL-05 says recipes; no AI recipe is listed in G2 `3.1, so the working assumption is a recipe (Q-C02-01). Core AI abstractions (`LanguageModel`, `Model`, `AiError`, `Prompt`, `Response`) are converted in C07; cross-references only here

## Exports (3)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `AiWriterError` | class | `core` | `export class AiWriterError extends NamedError('AiWriterError')<{ reason: AiFailure }>` with `AiFailure` from C07 (`toAiFailure`) | C07 flattens the failure into tags (`AiRateLimited { retryAfterMs }`, `AiAuthFailed`, …), so the wrapper is optional: an op can declare `errors: AiFailure` directly |
| `AiWriter` | class | `open` | Q-C02-01. Today: `deps: { model: LanguageModel }` (type from `ai`, C07 N-C07-02); the service's three methods are `generate({ prompt })`, `generate({ prompt, output: Output.object({ schema }) })` and `stream({ prompt })` ops over `deps.model` (recipe below) | Ship a thin the AI recipe (`airlocks/ai.ts`) (C07: `generate` / `stream` / `embed` over `deps: { model: LanguageModel }`, `toAiFailure`, the `AiFailure` tag set) or only document the recipe? G1's parity row lists AI among recipes (DL-05) but G2 has none. This file set assumes recipe. User-owned (package-or-recipe, H1 `6) |
| `program` | const | `core` | `await run(draftAnnouncement('Acme Cloud'), deps)` | `Effect.Effect<void, AiWriterError, AiWriter>` is the op's spec: `op<{ errors: AiFailure; deps: { model: LanguageModel } }>()` |

## Recipe

```ts reference
import { op, NamedError } from '@better-effect/core';
import { fallback } from '@better-effect/schedule'; // N-C09-01
import { withSpan } from '@better-effect/opentelemetry';
import { config, envSource } from '@better-effect/config';
import { z } from 'zod/mini';
import { generate, type AiFailure } from './airlocks/ai.ts'; // proposed, N-C07-01 (or the recipe in C07)
import type { LanguageModel } from 'ai';
import { openai } from '@ai-sdk/openai';
import { anthropic } from '@ai-sdk/anthropic';

// Provider secrets: validated at startup (the provider factories read them from the environment)
const env = config(z.object({ OPENAI_API_KEY: z.string(), ANTHROPIC_API_KEY: z.string() }), envSource(process.env));

// The model is a dep: the SDK's own LanguageModel value (N-C07-02). No port type of our own.
const draft = (product: string) =>
  op<{ errors: AiFailure; deps: { model: LanguageModel } }>('draft')(async ({ use }) => {
    const r = await use(generate({ prompt: `Write a short launch announcement for ${product}. Keep it concise and include one concrete user benefit.` }));
    console.info(`finished with ${r.finishReason}. outputTokens=${r.usage.outputTokens}`);
    return { text: r.text };
  });

// Cheaper model first (3 tries), then a stronger one from another provider (2 tries): N-C09-01
export const draftAnnouncement = (product: string) =>
  withSpan(
    'AiWriter.draftAnnouncement',
    fallback(draft(product), [
      { deps: { model: openai('<cheaper-model-id>') }, times: 3 },
      { deps: { model: anthropic('<stronger-model-id>') }, times: 2 },
    ]),
  );
```
Object generation validates the model's JSON with the app's validator (`generate({ prompt, output: Output.object({ schema }) })` is the SDK's object mode, or ask for JSON text and `decode(LaunchPlan)(JSON.parse(text))`); a bad answer is a typed `BadModelOutput` failure, not a defect. Streaming is `for await (const chunk of llm.streamText(req, signal))`, or a `@better-effect/stream` pipeline over the iterable (error typing: Q-C08-10); `Stream.filter(part.type === 'text-delta')` disappears because the SDK's `textStream` already carries only text.

## You already have this

**Provided by `@better-effect/core`** (`core`, 2)

- `AiWriterError` → `export class AiWriterError extends NamedError('AiWriterError')<{ reason: AiFailure }>` with `AiFailure` from C07 (`toAiFailure`)
- `program` → `await run(draftAnnouncement('Acme Cloud'), deps)`

**Undecided; what you write today** (`open`, 1)

- `AiWriter` → Q-C02-01. Today: `deps: { model: LanguageModel }` (type from `ai`, C07 N-C07-02); the service's three methods are `generate({ prompt })`, `generate({ prompt, output: Output.object({ schema }) })` and `stream({ prompt })` ops over `deps.model` (recipe below)

## Use these instead

Two provider layers, an execution plan and a captured requirement list; underneath it is one call and a second call if the first one fails.

- [ai](https://www.npmjs.com/package/ai): provider-neutral `generateText` / `streamText` with tools and structured output. Fits because: promise and `AsyncIterable` API with `abortSignal`, so one `airlock` lifts a call; Apache-2.0.
- [@ai-sdk/openai](https://www.npmjs.com/package/@ai-sdk/openai): OpenAI provider for the `ai` SDK. Fits because: model objects are plain values you pass into deps; Apache-2.0.
- [@ai-sdk/anthropic](https://www.npmjs.com/package/@ai-sdk/anthropic): Anthropic provider for the `ai` SDK. Fits because: the fallback step is a second value, not a second runtime; Apache-2.0.

## Notes and gaps

- Q-C02-01 (new, user-owned: package-or-recipe, H1 `6): is there a the AI recipe (`airlocks/ai.ts`)? Sketch if yes: C07's `generate` / `stream` / `embed` over `deps: { model: LanguageModel }`, `toAiFailure`, the `AiFailure` tag set (rate limit with `retryAfterMs`, auth, bad input, content filtered, unknown), `decode`-validated object output and a Web-Streams text stream. Sub-question: does it include the tool loop and chat history of `71_ai/20_tools` and `71_ai/30_chat`? Working assumption in all AI rows: recipe, no recipe.
- Cross-reference (C07, not decided here): `LanguageModel`, `Model` (`ProviderName`), `AiError` / `AiErrorReason`, `Response` parts.
- Fallback retries use the same policy conventions as every retry: N-C09-01 (accepted), attempt numbering from 1.
- Secrets: `Config.Redacted` → `redacted` / `reveal` (accepted from page batches); the SDK takes the key as a string, so `reveal` appears once, in the provider factory.
- Docs: suggested new page 'AI: models, tools and structured output' (recipes for text, structured output, streaming, fallback); cookbook recipe "Language model: text, objects, streams".

---
<!-- file: api/ai-docs/71_ai/20_tools.md -->

# ai-docs/71_ai/20_tools → better-effect

Upstream purpose: Defines two tools with schemas and descriptions, groups them in a toolkit, implements handlers as a layer, wraps tool-enabled generation in a service (forcing a tool call, then inspecting the calls and results), and shows how provider-built tools such as web search join the same toolkit.

Module disposition: out-of-scope → recipe over a provider SDK's tool support: tools as plain objects (name, description, Standard Schema input, an op as handler) over `deps: { model: LanguageModel }` and C07's `generate` (Q-C02-01); no toolkit abstraction

Package fate: see package summary (`ai-docs`: not shipped as a package; examples become cookbook recipes, Q-C01-01). Tool, Toolkit and provider-defined tool abstractions themselves are C07; cross-references only

## Exports (3)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `ProductAssistantError` | class | `core` | `export class ProductAssistantError extends NamedError('ProductAssistantError')<{ provider: string; cause: unknown }> {}` | Same note as `AiWriterError` in `10_language-model`: nested `AiErrorReason` vs flat tags is C07's call |
| `ProductAssistant` | class | `out-of-scope` | `export const answer = (question: string) => op<{ errors: AiFailure; deps: { model: LanguageModel; tools: ProductTools } }>('answer')(async ({ use, deps }) => { … });` (recipe below) | Tool definitions, the handler layer and the toolkit value are one plain object (below). `toolChoice: 'required'` is the SDK's own option; `response.toolCalls` / `response.toolResults` are fields of the SDK result. Assumes the C07 `generate` op (Q-C07-01 decides package vs recipe). `Effect.catchTag('AiError', …, Effect.die)` has no counterpart: `generate` already maps SDK throws to `AiFailure` (`toAiFailure`) and lets cancellation through |
| `AssistantToolkitLayer` | const | `not-needed` | `const assistantTools = { SearchProducts: searchProducts, GetInventory: getInventory, web_search: openai.tools.webSearch({ searchContextSize: 'medium' }) };` | A layer that supplies handlers is an object that holds them. Provider-defined tools (web search, code interpreter) run on the provider's side and are the provider package's own constructors; only user-defined tools carry a handler. The `Layer` and its startup `logInfo` are a factory called in `wire` |

## Recipe

```ts reference
import { op, settle, NamedError, type Op } from '@better-effect/core';
import { generate, type AiFailure } from './airlocks/ai.ts'; // proposed, N-C07-01
import type { LanguageModel } from 'ai';
import { z } from 'zod/mini';

const ProductId = z.string().brand<'ProductId'>().check(z.describe("A unique identifier for a product, e.g. 'p-123'"));
const Product = z.object({ id: ProductId, name: z.string(), price: z.number() });
type Product = z.output<typeof Product>;

// A tool: name, text for the model, input schema (the model fills it in), output schema, and an op as handler.
type ToolDef<I, O, E, D> = {
  description: string;
  input: z.ZodMiniType<unknown, I>;
  output: z.ZodMiniType<unknown, O>;
  run: (input: I) => Op<O, E, D>;
};
const tool = <I, O, E, D>(t: ToolDef<I, O, E, D>) => t;

export const searchProducts = tool({
  description: 'Search the product catalog by keyword',
  input: z.object({
    query: z.string().check(z.describe("The search query, e.g. 'wireless headphones'")),
    maxResults: z.prefault(z.int().check(z.gte(0), z.describe('The maximum number of results to return')), 10),
  }),
  output: z.array(Product),
  run: ({ query, maxResults }) =>
    op<{ errors: never; deps: {} }>('run')(async () =>
      [{ id: z.parse(ProductId, 'p-1'), name: `${query} widget`, price: 19.99 },
       { id: z.parse(ProductId, 'p-2'), name: `${query} gadget`, price: 29.99 }].slice(0, maxResults)),
});

export const getInventory = tool({
  description: 'Check current stock level for a product',
  input: z.object({ productId: ProductId }),
  output: z.object({ productId: ProductId, available: z.int().check(z.gte(0)) }),
  run: ({ productId }) => op<{ errors: never; deps: {} }>('run')(async () => ({ productId, available: 42 })),
});

export const productTools = { SearchProducts: searchProducts, GetInventory: getInventory };
```
Handing tools to a model: convert each `input` to JSON Schema (`@valibot/to-json-schema` or `@standard-community/standard-json`), pass name, description and schema to the SDK's tool list, and execute calls with `run(tool.run(decoded), deps, { signal })`. `failureMode: 'error'` (the default) is "let the failure propagate"; `failureMode: 'return'` is `settle`:
```ts reference
const execute = async (t: typeof searchProducts, raw: unknown, deps: {}, signal: AbortSignal) => {
  const input = z.parse(t.input, raw);
  const r = await use(settle(t.run(input), deps, { signal })); // { kind: 'ok' | 'failure' | 'defect' | 'aborted', … }
  return r.kind === 'ok' ? { ok: true, value: r.value } : { ok: false, message: `tool failed: ${r.kind}` };
};
```
The service itself:
```ts reference
export const answer = (question: string) =>
  op<{ errors: AiFailure; deps: { model: LanguageModel; tools: typeof productTools } }>('answer')(async ({ use, deps }) => {
    // tools: the SDK tool map; build each entry from deps.tools with toTool (C07, N-C07-04)
    const res = await use(generate({ prompt: question, tools: toSdkTools(deps.tools), toolChoice: 'required' }));
    for (const call of res.toolCalls) console.info(`Tool call: ${call.toolName} id=${call.toolCallId}`);
    for (const r of res.toolResults) console.info(`Tool result: ${r.toolName} id=${r.toolCallId}`);
    return { text: res.text, toolCallCount: res.toolCalls.length };
  });
```
`generate` is C07's op over the SDK's `generateText` (it takes `tools`); the `ok` field above is the app's own result shape for tool outputs.

## You already have this

**Provided by `@better-effect/core`** (`core`, 1)

- `ProductAssistantError` → `export class ProductAssistantError extends NamedError('ProductAssistantError')<{ provider: string; cause: unknown }> {}`

**The concept is gone; write this instead** (`not-needed`, 1)

- `AssistantToolkitLayer` → `const assistantTools = { SearchProducts: searchProducts, GetInventory: getInventory, web_search: openai.tools.webSearch({ searchContextSize: 'medium' }) };`

**Not ours to ship; write or use this instead** (`out-of-scope`, 1)

- `ProductAssistant` → `export const answer = (question: string) => op<{ errors: AiFailure; deps: { model: LanguageModel; tools: ProductTools } }>('answer')(async ({ use, deps }) => { … });` (recipe below)

## Use these instead

A toolkit, a layer for the toolkit and a layer for the layer; the tools are objects with an `execute` function.

- [ai](https://www.npmjs.com/package/ai): `generateText` with a `tools` option, multi-step tool loops, provider-defined tools. Fits because: tools are plain objects with an `execute` function, so a handler is an op run with `run`; Apache-2.0.
- [@modelcontextprotocol/sdk](https://www.npmjs.com/package/@modelcontextprotocol/sdk): expose or consume tools over the Model Context Protocol. Fits because: the tool list becomes a server any client can use; MIT.
- [@valibot/to-json-schema](https://www.npmjs.com/package/@valibot/to-json-schema): turn a valibot schema into JSON Schema for tool parameters. Fits because: keeps `z.describe` text as the field descriptions the model sees; MIT.

## Notes and gaps

- Open (existing): Q-C02-01 (this batch) whether an AI recipe owns the tool loop; the core `Tool` / `Toolkit` shapes and their questions are recorded by batch C07 and not duplicated here.
- Behaviour to flag in docs: `Schema.withDecodingDefault` → `z.prefault(schema, 10)`; `Schema.Natural` → non-negative `z.int()`; both changes keep what the model is told (a schema with a default).
- `Schema.Class` for `Product` becomes a plain validator and a type alias (C28 convention).
- Docs: section "Tools" in 'AI: models, tools and structured output'; cookbook recipe "Defining and using AI tools".

---
<!-- file: api/ai-docs/71_ai/30_chat.md -->

# ai-docs/71_ai/30_chat → better-effect

Upstream purpose: Shows a stateful chat session that keeps history automatically and can be exported to JSON and restored, and an agent loop that sends the history plus tools to the model repeatedly until it answers without calling a tool. Different turns may use different models.

Module disposition: out-of-scope → recipe: a conversation is a plain array of messages held in app state (or a `keyed` store per conversation), with a bounded tool loop over `generate` and `deps: { model: LanguageModel }` (C07); no chat object

Package fate: see package summary (`ai-docs`: not shipped as a package; examples become cookbook recipes, Q-C01-01). `Chat` / `Prompt` abstractions are C07; this file records cross-references only

## Exports (2)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `AiAssistantError` | class | `core` | `export class AiAssistantError extends NamedError('AiAssistantError')<{ cause: AiFailure }> {}` | Same note as `AiWriterError`; the `fromAiError` static is a one-line constructor call at the single place that catches |
| `AiAssistant` | class | `out-of-scope` | `const history: Message[] = [{ role: 'system', content: '…' }];` and `chat = (m) => op<…>('chat')(async ({ use, deps }) => { history.push({ role: 'user', content: m }); const r = await use(…); history.push(…r.messages); return r.text; })` (recipe below) | History is data you own: `Chat.empty` / `fromPrompt` is the initial array, `exportJson` / `fromJson` is `JSON.stringify` and `decode(z.array(Message))(JSON.parse(s))`, the history `Ref` is a variable or one entry in a `keyed` store (N-C09-04). The agent loop is bounded (`maxSteps`); the upstream one is `while (true)`. Assumes C07 `generate` recipe |

## Recipe

```ts reference
import { op, NamedError } from '@better-effect/core';
import { generate, type AiFailure } from './airlocks/ai.ts'; // proposed, N-C07-01
import { stepCountIs, type LanguageModel, type ModelMessage, type ToolSet } from 'ai';
import { z } from 'zod/mini';

const Message = z.discriminatedUnion('role', [
  z.object({ role: z.literal('system'), content: z.string() }),
  z.object({ role: z.literal('user'), content: z.string() }),
  z.object({ role: z.literal('assistant'), content: z.string(), toolCalls: z.optional(z.array(z.object({ id: z.string(), name: z.string(), input: z.unknown() }))) }),
  z.object({ role: z.literal('tool'), callId: z.string(), content: z.string() }),
]);
type Message = z.output<typeof Message>;

class AiAssistantError extends NamedError('AiAssistantError')<{ cause: AiFailure }> {} // optional: ops can declare errors: AiFailure directly

// A conversation is a value plus two ops. Keep many in a keyed store (N-C09-04) or a database.
export const makeAssistant = (system: string, tools: ToolSet) => {
  const history: ModelMessage[] = [{ role: 'system', content: system }];

  const chat = (message: string) =>
    op<{ errors: AiFailure; deps: { model: LanguageModel } }>('chat')(async ({ use }) => {
      history.push({ role: 'user', content: message });
      const r = await use(generate({ messages: history })); // C07 generate: the model comes from deps
      history.push(...r.response.messages);
      console.info(`Conversation has ${history.length} messages`);
      return r.text;
    });

  const agent = (question: string, maxSteps = 8) =>
    op<{ errors: AiFailure; deps: { model: LanguageModel } }>('agent')(async ({ use }) => {
      const messages: ModelMessage[] = [{ role: 'system', content: 'You are an assistant that can use tools to answer questions.' }, { role: 'user', content: question }];
      for (let step = 0; step < maxSteps; step++) {
        const r = await use(generate({ messages, tools, stopWhen: stepCountIs(1) })); // one model turn per call
        messages.push(...r.response.messages); // tool results are appended by the SDK, ready for the next turn
        if (r.finishReason !== 'tool-calls') return r.text;
      }
      return 'Stopped: too many tool steps'; // or fail(new TooManySteps({ maxSteps }))
    });

  return { chat, agent, export: () => JSON.stringify(history), restore: (s: string) => { history.splice(0, history.length, ...(z.parse(z.array(Message), JSON.parse(s)) as ModelMessage[])); } };
};
```
Switching model per turn is passing a different `model` in deps. If the SDK already runs the tool loop for you (`stopWhen` with a step limit), one `generate` call is that loop and the explicit loop disappears.

## You already have this

**Provided by `@better-effect/core`** (`core`, 1)

- `AiAssistantError` → `export class AiAssistantError extends NamedError('AiAssistantError')<{ cause: AiFailure }> {}`

**Not ours to ship; write or use this instead** (`out-of-scope`, 1)

- `AiAssistant` → `const history: Message[] = [{ role: 'system', content: '…' }];` and `chat = (m) => op<…>('chat')(async ({ use, deps }) => { history.push({ role: 'user', content: m }); const r = await use(…); history.push(…r.messages); return r.text; })` (recipe below)

## Use these instead

A chat object, so that an array of messages can have methods.

- [ai](https://www.npmjs.com/package/ai): messages, tool loops with a step limit, streaming. Fits because: its message arrays are plain JSON, which is what the history above is; Apache-2.0.
- [@anthropic-ai/sdk](https://www.npmjs.com/package/@anthropic-ai/sdk): direct Anthropic client when you do not want an abstraction layer. Fits because: promise API with abort `signal`; Apache-2.0.
- [openai](https://www.npmjs.com/package/openai): direct OpenAI client. Fits because: same: plain promises, abortable; Apache-2.0.

## Notes and gaps

- Open (existing): Q-C02-01 (recipe vs recipe); Q-C12-01 (observable value) only if a UI wants to subscribe to history changes.
- The upstream loop has no bound. The recipe adds `maxSteps` on purpose (CC-06: retries and loops bounded by construction); this is a deliberate difference to show in docs.
- Cross-reference (C07): `Chat`, `Prompt`, `Response` parts.
- Docs: section "Conversations and agent loops" in 'AI: models, tools and structured output'; cookbook recipe "Stateful chat sessions".

---
<!-- file: api/ai-docs/71_ai/fixtures/domain/LaunchPlan.md -->

# ai-docs/71_ai/fixtures/domain/LaunchPlan → better-effect

Upstream purpose: The target shape for structured model output: audience (one of three), channels, launch date, summary and key risks.

Module disposition: standard → a validator (`z.object`) plus a type alias

Package fate: see package summary (`ai-docs`: not shipped as a package; examples become cookbook recipes, Q-C01-01)

## Exports (1)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `LaunchPlan` | class | `standard` | `export const LaunchPlan = z.object({ audience: z.enum(['developers', 'operators', 'platform teams']), channels: z.array(z.string()), launchDate: z.string(), summary: z.string(), keyRisks: z.array(z.string()) }); export type LaunchPlan = z.output<typeof LaunchPlan>;` | A class here only carried a schema and a type. The same validator is what an SDK's structured-output call or `decode(LaunchPlan)(JSON.parse(text))` checks the model's answer against |

## Recipe

```ts reference
import { z } from 'zod/mini';

export const LaunchPlan = z.object({
  audience: z.enum(['developers', 'operators', 'platform teams']),
  channels: z.array(z.string()),
  launchDate: z.string(),
  summary: z.string(),
  keyRisks: z.array(z.string()),
});
export type LaunchPlan = z.output<typeof LaunchPlan>;

// Model output is untrusted input: failure is typed, not thrown
import { NamedError } from '@better-effect/core';
class BadModelOutput extends NamedError('BadModelOutput')<{ issues: unknown }> {}
const parsePlan = (text: string) => {
  try { return z.safeParse(LaunchPlan, JSON.parse(text)); } catch (cause) { return { success: false as const, issues: cause }; }
};
```

## You already have this

**Covered by an open standard or ecosystem contract** (`standard`, 1)

- `LaunchPlan` → `export const LaunchPlan = z.object({ audience: z.enum(['developers', 'operators', 'platform teams']), channels: z.array(z.string()), launchDate: z.string(), summary: z.string(), keyRisks: z.array(z.string()) }); export type LaunchPlan = z.output<typeof LaunchPlan>;`

## Use these instead

A class that is a schema that is a type.

- [valibot](https://www.npmjs.com/package/valibot): validator for structured model output. Fits because: implements Standard Schema; `@valibot/to-json-schema` turns it into the schema you hand to the model; MIT.
- [@valibot/to-json-schema](https://www.npmjs.com/package/@valibot/to-json-schema): JSON Schema from a valibot schema. Fits because: lets the same type drive the request and the check on the answer; MIT.
- [@standard-community/standard-json](https://www.npmjs.com/package/@standard-community/standard-json): JSON Schema from any Standard Schema validator. Fits because: validator-neutral, for teams not on valibot; MIT.

## Notes and gaps

- Standard Schema has no structural introspection (CONVENTIONS, C18), so the JSON-Schema step is a library per validator family or `standard-json`.
- Cross-reference: Q-C28-01 (variants) does not apply; this is a single shape.
- Docs: used by the structured-output recipe in 'AI: models, tools and structured output'.

---
<!-- file: api/ai-docs/80_cluster/10_entities.md -->

# ai-docs/80_cluster/10_entities → better-effect

Upstream purpose: Defines a "counter" entity: two RPCs (increment with an integer payload, get count marked as persisted), an entity with per-instance in-memory state that is passivated after five idle minutes, a handler that opts out of sequential execution, a client lookup by entity id, and layers that run the entity in a real cluster or in a single process for tests.

Module disposition: out-of-scope → a durable platform chosen by the app (Cloudflare Durable Objects shown; Restate virtual objects, Temporal workflows) with handlers that run `Op`s; no cluster runtime

Package fate: see package summary (`ai-docs`: not shipped as a package; examples become cookbook recipes, Q-C01-01). Cluster area: out of scope, no `@better-effect/cluster` (C15 / C16; Q-C15-01 Durable Object helper in the Workers recipe (`airlocks/workers.ts`) is open, assumed user code)

## Exports (6)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Increment` | const | `out-of-scope` | `async increment(amount: number) { … }` as a method of the Durable Object class (payload validated with `z.parse(z.int(), amount)`) | An RPC definition is a method signature; with oRPC it is a contract entry (C27). Q-C15-01 stays open |
| `GetCount` | const | `out-of-scope` | `async getCount() { return (await this.ctx.storage.get<number>('count')) ?? 0; }` | `ClusterSchema.Persisted` (persist this message) is where the count lives: `ctx.storage` for state, a queue for messages; there is no annotation read by a runtime (`cluster/ClusterSchema` row) |
| `Counter` | const | `out-of-scope` | `export class Counter extends DurableObject<Env> { … }` (recipe below) | `Entity.make('Counter', rpcs)` is the class: one instance per id, addressed by name. Q-C15-01 (open): does the Workers recipe (`airlocks/workers.ts`) cover Durable Object classes, or is that user code? |
| `CounterEntityLayer` | const | `out-of-scope` | the class body: a field for in-memory state, `this.ctx.storage` for durable state; passivation is the platform's eviction | `maxIdleTime: '5 minutes'` has no equivalent setting on Workers (idle objects are evicted by the platform); on Restate or Temporal the engine owns the lifecycle. `Ref.updateAndGet` is a plain `this.count += amount` because an instance runs single-threaded |
| `useCounter` | const | `out-of-scope` | `const counter = env.COUNTER.get(env.COUNTER.idFromName('counter-123')); const after = await counter.increment(1); const current = await counter.getCount();` | The client for an entity id is the platform's stub; `Counter.client` + `clientFor(id)` is `idFromName` + `get` |
| `TestLayer` | const | `not-needed` | keep the logic in an op over a small store port and call it: `await run(add(5), { store: memoryStore() })` | `TestRunner.layer` (a single-process cluster) exists because the entity runtime is the unit of test; with the logic in an op the unit of test is the op, with `fakeDeps` and the fake clock. Platform integration tests: `@cloudflare/vitest-plugin` |

## Recipe

```ts reference
import { DurableObject } from 'cloudflare:workers';
import { op, run } from '@better-effect/core';
import { z } from 'zod/mini';

type Store = { get(key: string): Promise<number | undefined>; put(key: string, value: number): Promise<void> };

// The logic: an op over a store port. This is what tests exercise.
export const add = (amount: number) =>
  op<{ errors: never; deps: { store: Store } }>('add')(async ({ deps }) => {
    const next = ((await deps.store.get('count')) ?? 0) + amount;
    await deps.store.put('count', next);
    return next;
  });
export const count = op<{ errors: never; deps: { store: Store } }>('count')(async ({ deps }) => (await deps.store.get('count')) ?? 0);

const Amount = z.int();

// The entity: one instance per id, single-threaded, evicted by the platform when idle
export class Counter extends DurableObject<Env> {
  private store = (): Store => ({
    get: (k) => this.ctx.storage.get<number>(k),
    put: (k, val) => this.ctx.storage.put(k, val),
  });
  async increment(amount: number) { return unwrap(await run(add(z.parse(Amount, amount)), { store: this.store() })); }
  async getCount() { return unwrap(await run(count, { store: this.store() })); }
}

// Client side (a Worker)
const counter = env.COUNTER.get(env.COUNTER.idFromName('counter-123'));
console.log(`Count after increment: ${await counter.increment(1)}, current count: ${await counter.getCount()}`);
```
Note on `Rpc.fork`: instances are single-threaded but interleave at `await` points, so `increment` and `getCount` can overlap; the platform's input gates make storage reads and writes safe. Upstream's default of "handlers for one entity run one at a time" is the opposite default; if you need it, a `semaphore` with one permit (`@better-effect/sync`) around the handler restores it. Production wiring (`Layer.provide(ClusterLayer)`, `NodeClusterSocket`, `NodeRuntime.runMain`) is the platform's deploy: `wrangler.toml` bindings, or a worker entry under `runMain` (the process-main recipe (`airlocks/main.ts`), accepted from pages).

## You already have this

**The concept is gone; write this instead** (`not-needed`, 1)

- `TestLayer` → keep the logic in an op over a small store port and call it: `await run(add(5), { store: memoryStore() })`

**Not ours to ship; write or use this instead** (`out-of-scope`, 5)

- `Increment` → `async increment(amount: number) { … }` as a method of the Durable Object class (payload validated with `z.parse(z.int(), amount)`)
- `GetCount` → `async getCount() { return (await this.ctx.storage.get<number>('count')) ?? 0; }`
- `Counter` → `export class Counter extends DurableObject<Env> { … }` (recipe below)
- `CounterEntityLayer` → the class body: a field for in-memory state, `this.ctx.storage` for durable state; passivation is the platform's eviction
- `useCounter` → `const counter = env.COUNTER.get(env.COUNTER.idFromName('counter-123')); const after = await counter.increment(1); const current = await counter.getCount();`

## Use these instead

A distributed actor system included with your standard library, for incrementing a number.

- [@restatedev/restate-sdk](https://www.npmjs.com/package/@restatedev/restate-sdk): durable handlers, virtual objects (keyed single-writer state), workflows. Fits because: handlers are plain async functions on Node, Bun, Deno, Lambda and Workers; an `Op` runs inside unchanged; MIT.
- [@temporalio/client](https://www.npmjs.com/package/@temporalio/client): durable execution: workflows, signals, exactly-one per workflow id. Fits because: activities are async functions with cancellation, no lock-in to our types; MIT.
- [bullmq](https://www.npmjs.com/package/bullmq): Redis-backed durable queue with delay, dedupe, retries. Fits because: when the need is a persisted mailbox rather than actors; workers are plain async callbacks; MIT.
- [@cloudflare/vitest-plugin](https://www.npmjs.com/package/@cloudflare/vitest-plugin): run Vitest inside the Workers runtime. Fits because: tests the Durable Object class for real while op tests stay plain; MIT.

## Notes and gaps

- Nothing is decided here: Q-C15-01 (Durable Object helper in the Workers recipe (`airlocks/workers.ts`)) is the existing open question for the `Counter` row; no new Q-id.
- `Rpc.make`, `Entity.make` and the toLayer handler map are one thing in a class: a class with methods. Validate arguments at the boundary with the same validators as everywhere else (`decode` in an op, or `z.parse` at the method for a throw-as-defect).
- A cluster behind HTTP/WebSocket between nodes is the platform's job (DL-05, G2 `3.1 "a library, not a platform").

- Docs: suggested page 'Cluster and actors: bring a durable platform' (C15 recorded the out-of-scope fate); cookbook recipe "Defining cluster entities".
