# Conversion bundle C21-effect-http-api-01 (effect/http-api (R6 ledger fixes 29 Nov))


---
<!-- file: api/packages/effect/http-api/HttpApi.md -->

# packages/effect/http-api/HttpApi → better-effect

Upstream purpose: The root value of a declarative HTTP API: a named collection of groups that carries annotations, lets a prefix or a middleware be applied to everything below it, and can be walked group by group and endpoint by endpoint. The module also holds annotation services for per-slot schema parse options, for extra OpenAPI component schemas, and for parameter and header names whose values must not appear in telemetry.

Module disposition: out-of-scope (recipe: airlocks/orpc-client.ts; Q-P3-18 open: disposition word) → the oRPC recipes (`airlocks/orpc-server.ts`, `airlocks/orpc-client.ts`): the API is a plain contract object built with `@orpc/contract` and Standard Schema validators; the code-first alternative is a Hono app behind the Hono recipe (`airlocks/hono.ts`)

Package fate: see package summary (`http-api/index`): the `effect/http-api` subpath becomes recipes (the Hono recipe (`airlocks/hono.ts`), the Fastify recipe (`airlocks/fastify.ts`), the oRPC recipes (`airlocks/orpc-server.ts`, `airlocks/orpc-client.ts`)) plus a recipe; there is no `@better-effect/http-api` (DL-05)

## Exports (20)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `isHttpApi` | const | `not-needed` | Nothing to write; `import { contract } from './contract.ts'` already has a type | No runtime brand to test. A contract is a module export |
| `HttpApi` | interface | `out-of-scope` | `export const contract = { users: { get: oc.route({ method: 'GET', path: '/users/{id}' }).input(z.object({ id: z.string() })).output(User) } }` (`oc` from `@orpc/contract`) | The contract is data; the oRPC recipes (`airlocks/orpc-server.ts`, `airlocks/orpc-client.ts`) turns ops into its handlers. No identifier string, because nothing looks the API up by name; recipe: airlocks/orpc-client.ts (Q-P3-18 open: disposition word) |
| `Constraint` | interface | `not-needed` | `AnyContractRouter` from `@orpc/contract`, for a helper that accepts any contract | One widened type from the library replaces the erased variant |
| `Top` | interface | `not-needed` | `AnyContractRouter` from `@orpc/contract` | Same widened type; there is no second flavour to keep runtime fields |
| `make` | const | `out-of-scope` | `export const contract = oc.prefix('/v1').router({ users, orders })` | Adding a group is adding a key. `prefix` and `tag` are builder methods on `oc`; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| `reflect` | const | `standard` | `for (const [path, item] of Object.entries(spec.paths ?? {})) for (const [method, operation] of Object.entries(item)) visit(path, method, operation)` | Walk the generated OpenAPI document, which is the standard reflection format. Code generators and linters already read it |
| `AdditionalSchemas` | class | `standard` | `spec.components = { ...spec.components, schemas: { ...spec.components?.schemas, Money: toJsonSchema(Money) } }` (`toJsonSchema` from `@valibot/to-json-schema`) | The document is JSON; add to it. A first-party `jsonSchema()` in `@better-effect/schema` is Q-C11-08 |
| `ParseOptions` | class | `not-needed` | `z.strictObject({ name: z.string() })` instead of `z.object()` where unknown keys must be rejected | Standard Schema's `validate(value)` takes no parse options, so strictness is written in the schema that needs it. No API-wide switch that silently changes six decoders |
| `ParamsParseOptions` | class | `not-needed` | `sValidator('param', z.strictObject({ id: z.string() }))` | Per-slot behaviour is the schema of that slot (`sValidator` from `@hono/standard-validator`) |
| `QueryParseOptions` | class | `not-needed` | `sValidator('query', z.strictObject({ page: z.optional(z.string()) }))` | Per-slot behaviour is the schema of that slot |
| `HeadersParseOptions` | class | `not-needed` | `sValidator('header', z.object({ 'x-tenant': z.string() }))` | Keep headers loose (`z.object`): proxies add headers you did not declare |
| `PayloadParseOptions` | class | `not-needed` | `sValidator('json', z.strictObject({ name: z.string() }))` | Per-slot behaviour is the schema of that slot |
| `SuccessParseOptions` | class | `not-needed` | `.output(z.strictObject({ id: z.string(), name: z.string() }))` in the contract | A strict output schema is what stops a handler from leaking extra fields |
| `ErrorParseOptions` | class | `not-needed` | `.errors({ NOT_FOUND: { data: z.strictObject({ id: z.string() }) } })` in the contract | Error payloads are schemas too |
| `RedactedNames` | class | `standard` | `new HttpInstrumentation({ redactedQueryParams: ['token', 'sig'], headersToSpanAttributes: { server: { requestHeaders: ['x-request-id'] } } })` | OpenTelemetry's HTTP instrumentation owns what reaches a span. Headers are opt-in, so a secret header is recorded only if you list it Redacted-typed fields, fail-closed renames and route-template span names are not covered by this row: Q-B-http02-03 (recipes produce no span text of their own; route template and URL redaction come from the framework instrumentation, `routePath(c)` from `hono/route`). |
| `SlotParseOptions` | interface | `not-needed` | Nothing to write; each `sValidator(slot, schema)` call owns its schema | There is no resolved-options record because there is no inheritance chain |
| `getSlotParseOptions` | const | `not-needed` | Nothing to write; read the schema passed to the validator of that slot | No fallback from slot to group to API to resolve |
| `EndpointRedactedNames` | interface | `standard` | `type Redaction = { query: string[]; headers: string[] }` if you want to name the config you pass to the instrumentation | A plain record |
| `getEndpointRedactedNames` | const | `standard` | `const redactedQueryParams = [...apiWide, ...billingOnly]` | Merging three annotation levels is an array spread. The instrumentation applies one list to every request |
| `getEndpointRedactedParams` | const | `standard` | `new HttpInstrumentation({ requestHook: (span, req) => { if ('url' in req && req.url?.startsWith('/reset/')) span.setAttribute('url.path', '/reset/{token}') } })` | Better: do not put secrets in path segments. If one is there, overwrite the path attribute with the route template in the instrumentation hook |

## You already have this

An API description that needs an identifier, a type id, a guard and seven annotation services. Ours is an object literal with routes in it.

**Covered by an open standard** (`standard`, 6)

- `HttpApi.reflect` → `for (const [path, item] of Object.entries(spec.paths ?? {})) for (const [method, operation] of Object.entries(item)) visit(path, method, operation)`
- `HttpApi.AdditionalSchemas` → `spec.components = { ...spec.components, schemas: { ...spec.components?.schemas, Money: toJsonSchema(Money) } }` (`toJsonSchema` from `@valibot/to-json-schema`)
- `HttpApi.RedactedNames` → `new HttpInstrumentation({ redactedQueryParams: ['token', 'sig'], headersToSpanAttributes: { server: { requestHeaders: ['x-request-id'] } } })`
- `HttpApi.EndpointRedactedNames` (interface) → `type Redaction = { query: string[]; headers: string[] }` if you want to name the config you pass to the instrumentation
- `HttpApi.getEndpointRedactedNames` → `const redactedQueryParams = [...apiWide, ...billingOnly]`
- `HttpApi.getEndpointRedactedParams` → `new HttpInstrumentation({ requestHook: (span, req) => { if ('url' in req && req.url?.startsWith('/reset/')) span.setAttribute('url.path', '/reset/{token}') } })`

**The concept is gone; write this instead** (`not-needed`, 12)

- `HttpApi.isHttpApi` → Nothing to write; `import { contract } from './contract.ts'` already has a type
- `HttpApi.Constraint` (interface) → `AnyContractRouter` from `@orpc/contract`, for a helper that accepts any contract
- `HttpApi.Top` (interface) → `AnyContractRouter` from `@orpc/contract`
- `HttpApi.ParseOptions` → `z.strictObject({ name: z.string() })` instead of `z.object()` where unknown keys must be rejected
- `HttpApi.ParamsParseOptions` → `sValidator('param', z.strictObject({ id: z.string() }))`
- `HttpApi.QueryParseOptions` → `sValidator('query', z.strictObject({ page: z.optional(z.string()) }))`
- `HttpApi.HeadersParseOptions` → `sValidator('header', z.object({ 'x-tenant': z.string() }))`
- `HttpApi.PayloadParseOptions` → `sValidator('json', z.strictObject({ name: z.string() }))`
- `HttpApi.SuccessParseOptions` → `.output(z.strictObject({ id: z.string(), name: z.string() }))` in the contract
- `HttpApi.ErrorParseOptions` → `.errors({ NOT_FOUND: { data: z.strictObject({ id: z.string() }) } })` in the contract
- `HttpApi.SlotParseOptions` (interface) → Nothing to write; each `sValidator(slot, schema)` call owns its schema
- `HttpApi.getSlotParseOptions` → Nothing to write; read the schema passed to the validator of that slot

**Done by a recipe over the framework you already picked** (`out-of-scope`, recipe (Q-P3-18), 2)

- `HttpApi.HttpApi` (interface) → `export const contract = { users: { get: oc.route({ method: 'GET', path: '/users/{id}' }).input(z.object({ id: z.string() })).output(User) } }` (`oc` from `@orpc/contract`)
- `HttpApi.make` → `export const contract = oc.prefix('/v1').router({ users, orders })`

## Use these instead

`HttpApi.make('api')`: a constructor for the thing other libraries call `{}`.

- [@orpc/contract](https://www.npmjs.com/package/@orpc/contract): contract-first API definitions (method, path, input, output, typed errors) as plain values. Fits because: any Standard Schema validator, no code generation, the same contract types the server and the client.
- [hono](https://www.npmjs.com/package/hono): code-first router on Web `Request`/`Response`. Fits because: runs on Node, Bun, Deno and Workers; handlers are async functions, `c.req.raw.signal` is a real `AbortSignal`.
- [@opentelemetry/instrumentation-http](https://www.npmjs.com/package/@opentelemetry/instrumentation-http): server and client HTTP spans with query and header redaction options. Fits because: it is the OpenTelemetry instrumentation itself, so `@better-effect/opentelemetry` spans nest under it.

## Notes and gaps

- Assumed recipe surface (to confirm, Q-C21-01): `opHandler(make, { deps, failures })` in the oRPC recipes (`airlocks/orpc-server.ts`, `airlocks/orpc-client.ts`) and `opRoute(make, { deps, failures })` in the Hono recipe (`airlocks/hono.ts`) / the Fastify recipe (`airlocks/fastify.ts`). `make` receives the validated input and returns an `Op`; the recipe runs it with the request's `AbortSignal`, returns the value on ok, maps each declared failure through the exhaustive `failures` record keyed by `name`, and lets defects reach the framework's error handler (DL-27).
- Upstream applies annotations at three levels (API, group, endpoint) and merges them. In a contract object the same effect is a shared constant or a builder prefix (`oc.tag('users').prefix('/users')`), which is visible where it is used.
- `RedactedNames` also treats schema fields of a redacted type as redacted automatically. With OpenTelemetry instrumentation the list is explicit; fields validated as secrets should still be wrapped with `redacted()` from `@better-effect/config` so they do not print in logs.
- Docs page suggestion: 'HTTP APIs: bring a router' (contract-first with oRPC, code-first with Hono or Fastify, OpenAPI out, typed client back in).

---
<!-- file: api/packages/effect/http-api/HttpApiBuilder.md -->

# packages/effect/http-api/HttpApiBuilder → better-effect

Upstream purpose: The server side of a declared API: builds a layer that implements every endpoint of one group (with a compile error for unhandled endpoints), offers reusable single-endpoint handlers, registers the whole API on a router, and exposes helpers that read credentials for a security scheme from the current request or set an API-key cookie on the response.

Module disposition: out-of-scope (recipe: airlocks/orpc-client.ts; Q-P3-18 open: disposition word) → the oRPC recipes (`airlocks/orpc-server.ts`, `airlocks/orpc-client.ts`) `opHandler` inside `implement(contract)`; for single routes the Hono recipe (`airlocks/hono.ts`) `opRoute` (assumed names, Q-C21-01)

Package fate: see package summary (`http-api/index`): the `effect/http-api` subpath becomes recipes (the Hono recipe (`airlocks/hono.ts`), the Fastify recipe (`airlocks/fastify.ts`), the oRPC recipes (`airlocks/orpc-server.ts`, `airlocks/orpc-client.ts`)) plus a recipe; there is no `@better-effect/http-api` (DL-05)

## Exports (11)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `layer` | const | `out-of-scope` | `const handler = new OpenAPIHandler(router); app.use('/api/*', async (c, next) => { const { matched, response } = await handler.handle(c.req.raw, { prefix: '/api', context: {} }); return matched ? c.newResponse(response.body, response) : next(); })` | Mounting is one middleware on whatever server you run. `OpenAPIHandler` comes from `@orpc/openapi/fetch`. Nothing is registered through a dependency graph The document route is lazy and memoised: `const doc = memo(() => buildDoc)` and `app.get('/api/openapi.json', async (c) => c.json(unwrap(await run(doc(), deps))))`; Scalar and Swagger UI rows likewise (Q-B-http02-02); recipe: airlocks/orpc-server.ts (Q-P3-18 open: disposition word) |
| `group` | const | `out-of-scope` | `const os = implement(contract); export const router = os.router({ users: { get: os.users.get.handler(opHandler(({ input }) => getUser(input.id), { deps: async () => unwrap(await run(app)), failures: { UserNotFound: 'NOT_FOUND' } })) } })` | `os.router` fails to compile when a procedure of the contract is missing, which is the guarantee upstream gets from its handler builder. `failures` must list every `name` the op declares; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| `handler` | const | `out-of-scope` | `export const getUserHandler = os.users.get.handler(opHandler(({ input }) => getUser(input.id), { deps: async () => unwrap(await run(app)), failures: { UserNotFound: 'NOT_FOUND' } }))` | A handler is a value; export it and place it in the router object; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| `HandlerRuntime` | interface | `not-needed` | Nothing to write; a handler has no separate runtime record | The raw flag and the uninterruptible flag do not exist: every handler gets the request and its `AbortSignal`, and `shield(op)` (N-C08-02) protects the part that must finish |
| `GroupService` | interface | `not-needed` | Nothing to write; a group's implementation is the nested object `{ get, create }` | No service holds routes (CC-03) |
| `Handlers` | interface | `out-of-scope` | `{ get: os.users.get.handler(…), create: os.users.create.handler(…) }` | The builder with `handle` / `handleRaw` calls is an object literal checked against the contract; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| `Handlers` | namespace | `not-needed` | Nothing to write; `implement(contract)` infers it from the contract value | Helper types for tracking which endpoints are still unhandled; the object-literal check does that |
| `endpoint` | const | `out-of-scope` | `app.get('/users/:id', sValidator('param', Params), opRoute((c) => getUser(c.req.valid('param').id), { deps: async () => unwrap(await run(wired)), failures: { UserNotFound: 404 } }))` | One route without a contract is the code-first path through the Hono recipe (`airlocks/hono.ts`). The recipe passes `c.req.raw.signal` to the op; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| `securityDecode` | const | `platform` | `const token = c.req.raw.headers.get('authorization')?.match(/^Bearer (.+)$/i)?.[1]` | Reading a credential is reading a header or a cookie (`getCookie(c, 'sid')` from `hono/cookie`). Wrap it with `redacted(token)` from `@better-effect/config` before it travels |
| `securitySetCookie` | const | `platform` | `setCookie(c, 'sid', reveal(session), { httpOnly: true, secure: true, sameSite: 'Lax', path: '/' })` (`hono/cookie`) | A `Set-Cookie` header. The framework's cookie helper serialises it |
| `handlerToRoute` | function | `not-needed` | Nothing to write; `app.get(path, handler)` is the route | Internal plumbing between the handler map and the router |

## You already have this

A layer that builds a service that holds a map of handlers that become routes. Or: `app.get(path, handler)`.

**Already in the language or runtime** (`platform`, 2)

- `HttpApiBuilder.securityDecode` → `const token = c.req.raw.headers.get('authorization')?.match(/^Bearer (.+)$/i)?.[1]`
- `HttpApiBuilder.securitySetCookie` → `setCookie(c, 'sid', reveal(session), { httpOnly: true, secure: true, sameSite: 'Lax', path: '/' })` (`hono/cookie`)

**The concept is gone; write this instead** (`not-needed`, 4)

- `HttpApiBuilder.HandlerRuntime` (interface) → Nothing to write; a handler has no separate runtime record
- `HttpApiBuilder.GroupService` (interface) → Nothing to write; a group's implementation is the nested object `{ get, create }`
- `HttpApiBuilder.Handlers` (namespace) → Nothing to write; `implement(contract)` infers it from the contract value
- `HttpApiBuilder.handlerToRoute` → Nothing to write; `app.get(path, handler)` is the route

**Done by a recipe over the framework you already picked** (`out-of-scope`, recipe (Q-P3-18), 5)

- `HttpApiBuilder.layer` → `const handler = new OpenAPIHandler(router); app.use('/api/*', async (c, next) => { const { matched, response } = await handler.handle(c.req.raw, { prefix: '/api', context: {} }); return matched ? c.newResponse(response.body, response) : next(); })`
- `HttpApiBuilder.group` → `const os = implement(contract); export const router = os.router({ users: { get: os.users.get.handler(opHandler(({ input }) => getUser(input.id), { deps: async () => unwrap(await run(app)), failures: { UserNotFound: 'NOT_FOUND' } })) } })`
- `HttpApiBuilder.handler` → `export const getUserHandler = os.users.get.handler(opHandler(({ input }) => getUser(input.id), { deps: async () => unwrap(await run(app)), failures: { UserNotFound: 'NOT_FOUND' } }))`
- `HttpApiBuilder.Handlers` (interface) → `{ get: os.users.get.handler(…), create: os.users.create.handler(…) }`
- `HttpApiBuilder.endpoint` → `app.get('/users/:id', sValidator('param', Params), opRoute((c) => getUser(c.req.valid('param').id), { deps: async () => unwrap(await run(wired)), failures: { UserNotFound: 404 } }))`

## Use these instead

`HttpApiBuilder.group`: implementing five endpoints by constructing a `Layer`. The endpoints did not ask for this.

- [@orpc/server](https://www.npmjs.com/package/@orpc/server): `implement(contract)` gives a typed implementer; handlers are async functions with `{ input, context, signal }`. Fits because: the handler body is one `run` of an op, which is exactly what the oRPC recipes (`airlocks/orpc-server.ts`, `airlocks/orpc-client.ts`) wraps.
- [@orpc/openapi](https://www.npmjs.com/package/@orpc/openapi): `OpenAPIHandler` serves the contract as ordinary REST paths on a Fetch `Request`. Fits because: Web-standard request and response, mounts in Hono, Fastify, Workers or `node:http`.
- [@hono/standard-validator](https://www.npmjs.com/package/@hono/standard-validator): `sValidator(target, schema)` request validation for Hono with any Standard Schema validator. Fits because: no validator lock-in; the validated value is typed on `c.req.valid()`.

## Notes and gaps

- Q-C21-01 (open, recorded on `http-api/index#HttpApiBuilder`): the recipe surface is not specified in G2. This file assumes `opHandler` / `opRoute` as described in `http-api/HttpApi` notes.
- Failure to status mapping lives in the airlock call, not on the failure class. This follows the convention that retryability is not stored on errors either: the same `UserNotFound` can be a 404 on one route and a 200 with an empty list on another.
- Upstream handlers that need the raw request use `handleRaw`. Here every handler can reach the raw `Request` (`c.req.raw`, or the oRPC context), so there is one handler kind.
- Per-request values (current user, request ID) are handler inputs passed into the op as arguments, or merged into deps for that run: `run(op, { ...deps, user })`.

---
<!-- file: api/packages/effect/http-api/HttpApiClient.md -->

# packages/effect/http-api/HttpApiClient → better-effect

Upstream purpose: Derives a typed client from an API description: one method per endpoint, grouped like the API, which encodes params, query, headers and body, sends the request through the HTTP client service, and decodes the response by status into the declared success or error. It also offers per-group and per-endpoint clients, a response decoder for hand-made requests, a URL builder, and a result type for endpoints that upgrade the connection to another protocol.

Module disposition: out-of-scope (recipe: airlocks/orpc-client.ts; Q-P3-18 open: disposition word) → the oRPC client over the same contract (`createORPCClient(new OpenAPILink(contract, { url }))`), each call lifted with `airlock`; for third-party APIs `openapi-fetch` over generated types

Package fate: see package summary (`http-api/index`): the `effect/http-api` subpath becomes recipes (the Hono recipe (`airlocks/hono.ts`), the Fastify recipe (`airlocks/fastify.ts`), the oRPC recipes (`airlocks/orpc-server.ts`, `airlocks/orpc-client.ts`)) plus a recipe; there is no `@better-effect/http-api` (DL-05)

## Exports (16)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Client` | type | `out-of-scope` | `type Client = ContractRouterClient<typeof contract>` (`@orpc/contract`) | The client type is derived from the contract by the library; recipe: airlocks/orpc-client.ts (Q-P3-18 open: disposition word) |
| `ForApi` | type | `out-of-scope` | `ContractRouterClient<typeof contract>` | Same type; there are no extra error and requirement parameters to thread; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| `SuccessType` | type | `platform` | `type User = Awaited<ReturnType<typeof client.users.get>>` | Or `InferContractRouterOutputs<typeof contract>['users']['get']` |
| `UpgradedTypeId` | const | `not-needed` | Nothing to write; `ws instanceof WebSocket` | No brand keys |
| `UpgradedTypeId` | type | `not-needed` | Nothing to write | No brand keys |
| `Upgraded` | interface | `platform` | `const ws = new WebSocket(url, ['chat.v1'])`; for a non-WebSocket upgrade: `http.request(url, { headers: { connection: 'Upgrade', upgrade: 'tcp' } }).on('upgrade', (res, socket) => use(res.headers, socket)).end()` | The platform returns the upgraded connection. `WebSocket` is global in Node 24+, browsers, Bun, Deno and Workers; `node:http` hands you the raw socket for other protocols |
| `isUpgraded` | const | `platform` | `req.on('upgrade', onSocket).on('response', onDeclined)` | With `node:http` an accepted and a declined upgrade are two different events, so there is no union to narrow |
| `Client` | namespace | `not-needed` | Nothing to write; `implement(contract)` infers it from the contract value | Helper types for the generated shape |
| `UrlBuilder` | type | `platform` | `type UserUrl = (id: string) => URL` | A function type you can read |
| `makeClient` | const | `not-needed` | `createORPCClient(link)` | Upstream's shared internal constructor behind `make`, `group` and `endpoint`. One constructor is enough |
| `make` | const | `open` | Q-C21-02. Today: `const client: ContractRouterClient<typeof contract> = createORPCClient(new OpenAPILink(contract, { url })); const getUser = (id: string) => airlock({ classify: toApiFailure })((signal) => client.users.get({ id }, { signal }))` | Should the oRPC recipes (`airlocks/orpc-server.ts`, `airlocks/orpc-client.ts`) ship a `clientOps(client)` helper that lifts every procedure of a contract client into an `Op` whose failures are derived from the contract's `.errors()` map, or is `airlock` per call (with one app-owned `toApiFailure` mapper) the documented way? This file set assumes `airlock` R6: re-check after ⚑ D-56 (recommended, not decided): if `clientOps(client)` ships as beta, this row (and `group` / `endpoint`, now `platform`) becomes `recipe`. |
| `makeWith` | const | `out-of-scope` | `new OpenAPILink(contract, { url, fetch: (req, init) => deps.fetch(req, init), headers: () => ({ authorization: 'Bearer ' + reveal(token) }) })` | Bring your own `fetch` (retrying, instrumented, mocked) and per-request headers through the link options; recipe: airlocks/http.ts (Q-P3-18 open: disposition word) |
| `group` | const | `platform` | `const users = client.users` | Property access |
| `endpoint` | const | `platform` | `const getUser = client.users.get` | Property access |
| `decodeResponse` | const | `package` | `const res = await fetch(url, { signal }); const user = res.ok ? await use(decode(User)(await res.json())) : fail(new UpstreamStatus({ status: res.status }))` | `res.json()` (platform) then `decode(schema)(body)` from `@better-effect/schema`, which turns a validator into an op with `ParseError`. Branching on status is an `if` |
| `urlBuilder` | const | `platform` | `const userUrl = (id: string, q: { tab?: string }) => new URL(`/users/${encodeURIComponent(id)}?${new URLSearchParams(q)}`, base)` | `URL` and `URLSearchParams` encode correctly. Validate `q` first if it comes from outside |

## You already have this

A client generator with sixteen exports. Eight of them exist to describe the other eight.

**Already in the language or runtime** (`platform`, 7)

- `HttpApiClient.SuccessType` (type) → `type User = Awaited<ReturnType<typeof client.users.get>>`
- `HttpApiClient.Upgraded` (interface) → `const ws = new WebSocket(url, ['chat.v1'])`; for a non-WebSocket upgrade: `http.request(url, { headers: { connection: 'Upgrade', upgrade: 'tcp' } }).on('upgrade', (res, socket) => use(res.headers, socket)).end()`
- `HttpApiClient.isUpgraded` → `req.on('upgrade', onSocket).on('response', onDeclined)`
- `HttpApiClient.UrlBuilder` (type) → `type UserUrl = (id: string) => URL`
- `HttpApiClient.group` → `const users = client.users`
- `HttpApiClient.endpoint` → `const getUser = client.users.get`
- `HttpApiClient.urlBuilder` → `const userUrl = (id: string, q: { tab?: string }) => new URL(`/users/${encodeURIComponent(id)}?${new URLSearchParams(q)}`, base)`

**The concept is gone; write this instead** (`not-needed`, 4)

- `HttpApiClient.UpgradedTypeId` → Nothing to write; `ws instanceof WebSocket`
- `HttpApiClient.UpgradedTypeId` (type) → Nothing to write
- `HttpApiClient.Client` (namespace) → Nothing to write; `implement(contract)` infers it from the contract value
- `HttpApiClient.makeClient` → `createORPCClient(link)`

**Done by a recipe over the framework you already picked** (`out-of-scope`, recipe (Q-P3-18), 3)

- `HttpApiClient.Client` (type) → `type Client = ContractRouterClient<typeof contract>` (`@orpc/contract`)
- `HttpApiClient.ForApi` (type) → `ContractRouterClient<typeof contract>`
- `HttpApiClient.makeWith` → `new OpenAPILink(contract, { url, fetch: (req, init) => deps.fetch(req, init), headers: () => ({ authorization: 'Bearer ' + reveal(token) }) })`

**Provided or proposed by better-effect, or still open** (2)

- `HttpApiClient.make` → Q-C21-02. Today: `const client: ContractRouterClient<typeof contract> = createORPCClient(new OpenAPILink(contract, { url })); const getUser = (id: string) => airlock({ classify: toApiFailure })((signal) => client.users.get({ id }, { signal }))` (`open`)
- `HttpApiClient.decodeResponse` → `const res = await fetch(url, { signal }); const user = res.ok ? await use(decode(User)(await res.json())) : fail(new UpstreamStatus({ status: res.status }))` (`package`)

## Use these instead

`HttpApiClient.make`: derives a client from the API, provided the API, the client and the transport all come from the same vendor.

- [@orpc/client](https://www.npmjs.com/package/@orpc/client): typed client for an oRPC contract; every call accepts `{ signal }`. Fits because: promise-based, so `airlock` lifts a call into an op in one line.
- [@orpc/openapi-client](https://www.npmjs.com/package/@orpc/openapi-client): `OpenAPILink`: the client speaks plain REST paths from the contract instead of an RPC envelope. Fits because: the server stays a normal HTTP API that non-TypeScript clients can call.
- [openapi-fetch](https://www.npmjs.com/package/openapi-fetch): typed `fetch` wrapper driven by types generated with `openapi-typescript`. Fits because: for APIs you do not own: no runtime besides `fetch`, works from any OpenAPI document.

## Notes and gaps

- Upstream client methods take a `responseMode` to return the decoded value, the raw response, or both. Here a decoded value comes from the client call; when the raw `Response` is needed, call `fetch` and `decode(schema)` yourself (see `decodeResponse`).
- Retry, timeout and tracing are not client features: `retry(getUser(id), { times: 3 })`, `timeout(op, ms)`, `withSpan('getUser', op)` apply to the lifted op like to any other.
- Client-side middleware (see `http-api/HttpApiMiddleware`) is the `fetch` and `headers` options of the link.
- The generic HTTP client (`effect/http` `HttpClient`) is converted in batch C22; this module only covers the client derived from an API description.

---
<!-- file: api/packages/effect/http-api/HttpApiEndpoint.md -->

# packages/effect/http-api/HttpApiEndpoint → better-effect

Upstream purpose: Describes one endpoint as a value: identifier, method, path and schemas for path params, query, headers, payload, success responses and error responses, plus annotations and attached middleware. Constructors exist per HTTP method. Most of the module is type machinery that extracts handler signatures, client request shapes, error unions and service requirements from that description.

Module disposition: out-of-scope (recipe: airlocks/orpc-client.ts; Q-P3-18 open: disposition word) → one procedure in an `@orpc/contract` contract (`oc.route({ method, path }).input(…).output(…).errors(…)`), implemented through the oRPC recipes (`airlocks/orpc-server.ts`, `airlocks/orpc-client.ts`); or one Hono route with `sValidator` and the Hono recipe (`airlocks/hono.ts`)

Package fate: see package summary (`http-api/index`): the `effect/http-api` subpath becomes recipes (the Hono recipe (`airlocks/hono.ts`), the Fastify recipe (`airlocks/fastify.ts`), the oRPC recipes (`airlocks/orpc-server.ts`, `airlocks/orpc-client.ts`)) plus a recipe; there is no `@better-effect/http-api` (DL-05)

## Exports (61)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `isHttpApiEndpoint` | const | `not-needed` | Nothing to write; a procedure is a typed module export | No runtime brand to test |
| `PayloadMap` | type | `not-needed` | `sValidator('json', CreateUser)` and `sValidator('form', CreateUserForm)` on the same route | One validator per content type, stated where the route is defined, replaces the media-type map |
| `HttpApiEndpoint` | interface | `out-of-scope` | `get: oc.route({ method: 'GET', path: '/users/{id}' }).input(z.object({ id: z.string() })).output(User).errors({ NOT_FOUND: { data: z.object({ id: z.string() }) } })` | Identifier is the object key. Input, output and typed errors are Standard Schema validators; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| `getPayloadSchemas` | function | `not-needed` | `import { CreateUser } from './schemas.ts'` | Schemas are named exports; import the one you want instead of asking the endpoint for it |
| `getSuccessSchemas` | function | `not-needed` | `import { User } from './schemas.ts'` | Same: a named export |
| `getErrorSchemas` | function | `not-needed` | `import { UserNotFoundBody } from './schemas.ts'` | Same: a named export |
| `Constraint` | interface | `not-needed` | `AnyContractProcedure` from `@orpc/contract` | One widened type from the library |
| `ConstraintRequest` | interface | `not-needed` | `AnyContractProcedure` from `@orpc/contract` | No phantom request and middleware fields to preserve |
| `Top` | interface | `not-needed` | `AnyContractProcedure` from `@orpc/contract` | Same widened type |
| `Identifier` | type | `platform` | `type UserProcedures = keyof typeof contract.users` | `keyof` |
| `Success` | type | `standard` | `type UserOut = StandardSchemaV1.InferOutput<typeof User>` | Standard Schema's own inference (`@standard-schema/spec`); with valibot also `z.output<typeof User>` |
| `Error` | type | `core` | `type E = ErrorOf<ReturnType<typeof getUser>>` | `ErrorOf` (N-C08-03) reads the failure union declared on the op |
| `Params` | type | `standard` | `type Params = StandardSchemaV1.InferInput<typeof Params>` | Inferred from the validator |
| `Query` | type | `standard` | `type Query = StandardSchemaV1.InferInput<typeof Query>` | Inferred from the validator |
| `Payload` | type | `standard` | `type Body = StandardSchemaV1.InferInput<typeof CreateUser>` | Inferred from the validator |
| `Headers` | type | `standard` | `type Hdrs = StandardSchemaV1.InferInput<typeof Headers>` | Inferred from the validator |
| `Middleware` | type | `not-needed` | Nothing to write; middleware is listed where it is applied: `os.use(auth)` or `app.use('/admin/*', auth)` | No middleware identifiers on the endpoint type |
| `MiddlewareProvides` | type | `not-needed` | `type Env = { Variables: { user: User } }` (Hono) or the oRPC context type `{ user: User }` | What a middleware provides is the framework's request context type. It is declared once and not tracked per endpoint |
| `MiddlewareClient` | type | `not-needed` | Nothing to write; the client's `fetch` and `headers` options are passed when the client is built | No per-endpoint marker says that a client middleware is required |
| `MiddlewareError` | type | `not-needed` | Add the tag to the op's spec: `op<{ errors: UserNotFound \| Unauthorized; deps: … }>()` | A failure a guard can produce is declared like any other failure (DL-02), or the middleware answers 401 itself before the op runs |
| `Errors` | type | `core` | `type E = ErrorOf<ReturnType<typeof getUser>>` | One declared union; no merge of endpoint errors and middleware errors |
| `ErrorServicesEncode` | type | `not-needed` | Nothing to write; a Standard Schema validator is a value with a `validate` function | Validators need no services, so there is no requirement type to compute. What a handler needs is the `deps` of its op (DL-02) |
| `Request` | type | `out-of-scope` | `({ input, context, signal }) => …` (oRPC handler argument) or Hono's `c` with `c.req.valid('json')` | The decoded request is the handler argument of the framework under the recipe; recipe: airlocks/orpc-server.ts (Q-P3-18 open: disposition word) |
| `RequestRaw` | type | `platform` | `c.req.raw`, a Fetch `Request` | The raw request is always reachable; no separate handler kind |
| `ClientRequest` | type | `platform` | `type GetUserInput = Parameters<typeof client.users.get>[0]` | `Parameters` |
| `ClientResponseMode` | type | `platform` | `const res = await fetch(url, { signal }); const user = await use(decode(User)(await res.json()))` when you need the `Response` too | The client returns decoded values. For status, headers or the body stream, hold the `Response` yourself |
| `ServerServices` | type | `not-needed` | Nothing to write; a Standard Schema validator is a value with a `validate` function | Validators need no services, so there is no requirement type to compute. What a handler needs is the `deps` of its op (DL-02) |
| `ClientServices` | type | `not-needed` | Nothing to write; a Standard Schema validator is a value with a `validate` function | Validators need no services, so there is no requirement type to compute. What a handler needs is the `deps` of its op (DL-02) |
| `MiddlewareServices` | type | `not-needed` | `const auth = (deps: { sessions: Sessions }) => createMiddleware<Env>(async (c, next) => { … })` | What a middleware needs is an argument when it is created at the composition root |
| `ErrorServicesDecode` | type | `not-needed` | Nothing to write; a Standard Schema validator is a value with a `validate` function | Validators need no services, so there is no requirement type to compute. What a handler needs is the `deps` of its op (DL-02) |
| `Handler` | type | `out-of-scope` | `opHandler(({ input }) => getUser(input.id), { deps: async () => unwrap(await run(app)), failures: { UserNotFound: 'NOT_FOUND' } })` | The handler type is the framework's; the recipe builds one from an op factory (assumed name, Q-C21-01); recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| `HandlerRaw` | type | `platform` | `(c) => new Response(stream, { headers: { 'content-type': 'application/octet-stream' } })` | A function from request to `Response` |
| `WithIdentifier` | type | `platform` | `(typeof contract.users)['get']` | Indexed access |
| `ExcludeIdentifier` | type | `platform` | `Omit<typeof contract.users, 'get'>` | `Omit` |
| `HandlerWithIdentifier` | type | `not-needed` | Nothing to write; `implement(contract)` infers it from the contract value | `os.users.get.handler(…)` is already typed for that procedure |
| `HandlerRawWithIdentifier` | type | `not-needed` | Nothing to write; `implement(contract)` infers it from the contract value | One handler kind |
| `SuccessWithIdentifier` | type | `out-of-scope` | `InferContractRouterOutputs<typeof contract>['users']['get']` | Library helper type over the contract; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| `ErrorsWithIdentifier` | type | `core` | `ErrorOf<ReturnType<typeof getUser>>` | Read from the op, not from the route |
| `ServerServicesWithIdentifier` | type | `not-needed` | Nothing to write; a Standard Schema validator is a value with a `validate` function | Validators need no services, so there is no requirement type to compute. What a handler needs is the `deps` of its op (DL-02) |
| `MiddlewareWithIdentifier` | type | `not-needed` | Nothing to write; see where `os.use(…)` is called | No middleware identifiers |
| `MiddlewareServicesWithIdentifier` | type | `not-needed` | Nothing to write; middleware factories take their deps as arguments | No middleware requirement types |
| `ExcludeProvidedWithIdentifier` | type | `not-needed` | Nothing to write; the op declares `deps`, the airlock call supplies them | No requirement subtraction. A missing dep is a compile error at `opHandler(…, { deps })` |
| `ExcludeProvided` | type | `not-needed` | Nothing to write; the op declares `deps`, the airlock call supplies them | No requirement subtraction |
| `AddPrefix` | type | `out-of-scope` | `oc.prefix('/v1').router(contract)` | The type follows the value; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| `AddMiddleware` | type | `out-of-scope` | `const authed = os.use(auth)` | The type follows the value; the narrowed context is inferred; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| `ParamsConstraint` | type | `platform` | `z.object({ id: z.pipe(z.pipe(z.string(), z.transform(Number)), z.int()) })` | Path params arrive as strings. Write the conversion in the schema; nothing else forces the encoded side to be a string |
| `HeadersConstraint` | type | `platform` | `z.object({ 'x-page-size': z.optional(z.pipe(z.string(), z.transform(Number))) })` | Header values are strings or absent |
| `QueryConstraint` | type | `platform` | `z.object({ tag: z.optional(z.union([z.string(), z.array(z.string())])) })` | Query values are a string or a repeated string; `c.req.queries('tag')` always gives the array |
| `PayloadConstraint` | type | `platform` | `sValidator('query', Filter)` on GET and `sValidator('json', Filter)` on POST | Methods without a body carry input in the query string. You pick the slot, so no conditional type picks it for you |
| `PayloadConstraintCodecs` | type | `platform` | `z.object({ since: z.iso.date() })` for a GET query | Same rule with conversions written in the schema |
| `SuccessConstraint` | type | `not-needed` | `.output(z.union([User, UserSummary]))` | Several success shapes are a union schema; several statuses are separate `Response`s in a Hono handler |
| `ErrorConstraint` | type | `not-needed` | `.errors({ NOT_FOUND: {}, CONFLICT: { data: z.object({ field: z.string() }) } })` | A record of error codes, each with an optional data schema |
| `make` | const | `out-of-scope` | `const route = (method: 'GET' \| 'POST', path: `/${string}`) => oc.route({ method, path })` | The method is a field, so a per-method constructor factory is a one-line function if you want one; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| `get` | const | `out-of-scope` | `oc.route({ method: 'GET', path: '/users/{id}' })` in a contract, or `app.get('/users/:id', …)` in Hono | Input fields are matched to path params first, the rest go to the query string; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| `query` | const | `out-of-scope` | `app.on('QUERY', '/search', sValidator('json', Search), opRoute((c) => search(c.req.valid('json')), { deps: async () => unwrap(await run(wired)), failures: {} }))` | The `QUERY` method (safe, with a body) is a custom method in Hono. oRPC's method list has no `QUERY`; use POST in a contract; recipe: airlocks/orpc-server.ts (Q-P3-18 open: disposition word) |
| `post` | const | `out-of-scope` | `oc.route({ method: 'POST', path: '/users/{id}' }).input(CreateUser)` in a contract, or `app.post('/users/:id', …)` in Hono | Input is the JSON body unless `inputStructure: 'detailed'` splits params, query, headers and body; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| `put` | const | `out-of-scope` | `oc.route({ method: 'PUT', path: '/users/{id}' })` in a contract, or `app.put('/users/:id', …)` in Hono | Same shape as POST; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| `patch` | const | `out-of-scope` | `oc.route({ method: 'PATCH', path: '/users/{id}' })` in a contract, or `app.patch('/users/:id', …)` in Hono | Same shape as POST; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| `delete` | re-export | `out-of-scope` | `oc.route({ method: 'DELETE', path: '/users/{id}' })` in a contract, or `app.delete('/users/:id', …)` in Hono | Input goes to path and query; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| `head` | const | `out-of-scope` | `oc.route({ method: 'HEAD', path: '/users/{id}' })` in a contract, or `app.head('/users/:id', …)` in Hono | Hono answers HEAD from the GET route automatically; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| `options` | const | `out-of-scope` | `app.options('/users/:id', (c) => c.body(null, 204, { allow: 'GET, PUT, DELETE' }))` | Usually you want `cors()` from `hono/cors` instead of hand-written OPTIONS routes. oRPC's method list has no `OPTIONS`; recipe: airlocks/orpc-server.ts (Q-P3-18 open: disposition word) |

## You already have this

Sixty-one exports, nine of which create endpoints. The other fifty-two are the type system explaining itself.

**Already in the language or runtime** (`platform`, 12)

- `HttpApiEndpoint.Identifier` (type) → `type UserProcedures = keyof typeof contract.users`
- `HttpApiEndpoint.RequestRaw` (type) → `c.req.raw`, a Fetch `Request`
- `HttpApiEndpoint.ClientRequest` (type) → `type GetUserInput = Parameters<typeof client.users.get>[0]`
- `HttpApiEndpoint.ClientResponseMode` (type) → `const res = await fetch(url, { signal }); const user = await use(decode(User)(await res.json()))` when you need the `Response` too
- `HttpApiEndpoint.HandlerRaw` (type) → `(c) => new Response(stream, { headers: { 'content-type': 'application/octet-stream' } })`
- `HttpApiEndpoint.WithIdentifier` (type) → `(typeof contract.users)['get']`
- `HttpApiEndpoint.ExcludeIdentifier` (type) → `Omit<typeof contract.users, 'get'>`
- `HttpApiEndpoint.ParamsConstraint` (type) → `z.object({ id: z.pipe(z.pipe(z.string(), z.transform(Number)), z.int()) })`
- `HttpApiEndpoint.HeadersConstraint` (type) → `z.object({ 'x-page-size': z.optional(z.pipe(z.string(), z.transform(Number))) })`
- `HttpApiEndpoint.QueryConstraint` (type) → `z.object({ tag: z.optional(z.union([z.string(), z.array(z.string())])) })`
- `HttpApiEndpoint.PayloadConstraint` (type) → `sValidator('query', Filter)` on GET and `sValidator('json', Filter)` on POST
- `HttpApiEndpoint.PayloadConstraintCodecs` (type) → `z.object({ since: z.iso.date() })` for a GET query

**Covered by an open standard** (`standard`, 5)

- `HttpApiEndpoint.Success` (type) → `type UserOut = StandardSchemaV1.InferOutput<typeof User>`
- `HttpApiEndpoint.Params` (type) → `type Params = StandardSchemaV1.InferInput<typeof Params>`
- `HttpApiEndpoint.Query` (type) → `type Query = StandardSchemaV1.InferInput<typeof Query>`
- `HttpApiEndpoint.Payload` (type) → `type Body = StandardSchemaV1.InferInput<typeof CreateUser>`
- `HttpApiEndpoint.Headers` (type) → `type Hdrs = StandardSchemaV1.InferInput<typeof Headers>`

**The concept is gone; write this instead** (`not-needed`, 26)

- `HttpApiEndpoint.isHttpApiEndpoint` → Nothing to write; a procedure is a typed module export
- `HttpApiEndpoint.PayloadMap` (type) → `sValidator('json', CreateUser)` and `sValidator('form', CreateUserForm)` on the same route
- `HttpApiEndpoint.getPayloadSchemas` → `import { CreateUser } from './schemas.ts'`
- `HttpApiEndpoint.getSuccessSchemas` → `import { User } from './schemas.ts'`
- `HttpApiEndpoint.getErrorSchemas` → `import { UserNotFoundBody } from './schemas.ts'`
- `HttpApiEndpoint.Constraint` (interface) → `AnyContractProcedure` from `@orpc/contract`
- `HttpApiEndpoint.ConstraintRequest` (interface) → `AnyContractProcedure` from `@orpc/contract`
- `HttpApiEndpoint.Top` (interface) → `AnyContractProcedure` from `@orpc/contract`
- `HttpApiEndpoint.Middleware` (type) → Nothing to write; middleware is listed where it is applied: `os.use(auth)` or `app.use('/admin/*', auth)`
- `HttpApiEndpoint.MiddlewareProvides` (type) → `type Env = { Variables: { user: User } }` (Hono) or the oRPC context type `{ user: User }`
- `HttpApiEndpoint.MiddlewareClient` (type) → Nothing to write; the client's `fetch` and `headers` options are passed when the client is built
- `HttpApiEndpoint.MiddlewareError` (type) → Add the tag to the op's spec: `op<{ errors: UserNotFound | Unauthorized; deps: … }>()`
- `HttpApiEndpoint.ErrorServicesEncode` (type) → Nothing to write; a Standard Schema validator is a value with a `validate` function
- `HttpApiEndpoint.ServerServices` (type) → Nothing to write; a Standard Schema validator is a value with a `validate` function
- `HttpApiEndpoint.ClientServices` (type) → Nothing to write; a Standard Schema validator is a value with a `validate` function
- `HttpApiEndpoint.MiddlewareServices` (type) → `const auth = (deps: { sessions: Sessions }) => createMiddleware<Env>(async (c, next) => { … })`
- `HttpApiEndpoint.ErrorServicesDecode` (type) → Nothing to write; a Standard Schema validator is a value with a `validate` function
- `HttpApiEndpoint.HandlerWithIdentifier` (type) → Nothing to write; `implement(contract)` infers it from the contract value
- `HttpApiEndpoint.HandlerRawWithIdentifier` (type) → Nothing to write; `implement(contract)` infers it from the contract value
- `HttpApiEndpoint.ServerServicesWithIdentifier` (type) → Nothing to write; a Standard Schema validator is a value with a `validate` function
- `HttpApiEndpoint.MiddlewareWithIdentifier` (type) → Nothing to write; see where `os.use(…)` is called
- `HttpApiEndpoint.MiddlewareServicesWithIdentifier` (type) → Nothing to write; middleware factories take their deps as arguments
- `HttpApiEndpoint.ExcludeProvidedWithIdentifier` (type) → Nothing to write; the op declares `deps`, the airlock call supplies them
- `HttpApiEndpoint.ExcludeProvided` (type) → Nothing to write; the op declares `deps`, the airlock call supplies them
- `HttpApiEndpoint.SuccessConstraint` (type) → `.output(z.union([User, UserSummary]))`
- `HttpApiEndpoint.ErrorConstraint` (type) → `.errors({ NOT_FOUND: {}, CONFLICT: { data: z.object({ field: z.string() }) } })`

**Done by a recipe over the framework you already picked** (`out-of-scope`, recipe (Q-P3-18), 15)

- `HttpApiEndpoint.HttpApiEndpoint` (interface) → `get: oc.route({ method: 'GET', path: '/users/{id}' }).input(z.object({ id: z.string() })).output(User).errors({ NOT_FOUND: { data: z.object({ id: z.string() }) } })`
- `HttpApiEndpoint.Request` (type) → `({ input, context, signal }) => …` (oRPC handler argument) or Hono's `c` with `c.req.valid('json')`
- `HttpApiEndpoint.Handler` (type) → `opHandler(({ input }) => getUser(input.id), { deps: async () => unwrap(await run(app)), failures: { UserNotFound: 'NOT_FOUND' } })`
- `HttpApiEndpoint.SuccessWithIdentifier` (type) → `InferContractRouterOutputs<typeof contract>['users']['get']`
- `HttpApiEndpoint.AddPrefix` (type) → `oc.prefix('/v1').router(contract)`
- `HttpApiEndpoint.AddMiddleware` (type) → `const authed = os.use(auth)`
- `HttpApiEndpoint.make` → `const route = (method: 'GET' | 'POST', path: `/${string}`) => oc.route({ method, path })`
- `HttpApiEndpoint.get` → `oc.route({ method: 'GET', path: '/users/{id}' })` in a contract, or `app.get('/users/:id', …)` in Hono
- `HttpApiEndpoint.query` → `app.on('QUERY', '/search', sValidator('json', Search), opRoute((c) => search(c.req.valid('json')), { deps: async () => unwrap(await run(wired)), failures: {} }))`
- `HttpApiEndpoint.post` → `oc.route({ method: 'POST', path: '/users/{id}' }).input(CreateUser)` in a contract, or `app.post('/users/:id', …)` in Hono
- `HttpApiEndpoint.put` → `oc.route({ method: 'PUT', path: '/users/{id}' })` in a contract, or `app.put('/users/:id', …)` in Hono
- `HttpApiEndpoint.patch` → `oc.route({ method: 'PATCH', path: '/users/{id}' })` in a contract, or `app.patch('/users/:id', …)` in Hono
- `HttpApiEndpoint.delete` → `oc.route({ method: 'DELETE', path: '/users/{id}' })` in a contract, or `app.delete('/users/:id', …)` in Hono
- `HttpApiEndpoint.head` → `oc.route({ method: 'HEAD', path: '/users/{id}' })` in a contract, or `app.head('/users/:id', …)` in Hono
- `HttpApiEndpoint.options` → `app.options('/users/:id', (c) => c.body(null, 204, { allow: 'GET, PUT, DELETE' }))`

**Provided or proposed by better-effect, or still open** (3)

- `HttpApiEndpoint.Error` → `type E = ErrorOf<ReturnType<typeof getUser>>` (`core`)
- `HttpApiEndpoint.Errors` → `type E = ErrorOf<ReturnType<typeof getUser>>` (`core`)
- `HttpApiEndpoint.ErrorsWithIdentifier` → `ErrorOf<ReturnType<typeof getUser>>` (`core`)

## Use these instead

`HttpApiEndpoint.ExcludeProvidedWithIdentifier`: the type you reach for when a route has become a research project.

- [@orpc/contract](https://www.npmjs.com/package/@orpc/contract): one procedure per endpoint: `route`, `input`, `output`, `errors`. Fits because: plain values, Standard Schema validators, types shared by server and client.
- [@hono/standard-validator](https://www.npmjs.com/package/@hono/standard-validator): validates `param`, `query`, `header`, `json`, `form` and `cookie` per route. Fits because: one validator per slot, typed result, any Standard Schema library.
- [@standard-schema/spec](https://www.npmjs.com/package/@standard-schema/spec): `StandardSchemaV1.InferInput` / `InferOutput` types. Fits because: type-only package; the shared contract every modern validator implements.

## Notes and gaps

- Of the 61 exports, 52 are types. 26 exports vanish (`not-needed`) because ops declare errors and deps (DL-02) and validators need no services; the rest are `keyof`, `Parameters`, `Omit`, indexed access, or a library inference helper.
- Upstream lets an endpoint take several success and error schemas and derives the status from annotations on each. Here the status is chosen where the response is produced (framework) or in the recipe's `failures` record; see `http-api/HttpApiSchema`.
- A streaming handler that must not be cancelled half-way uses `shield(op)` (N-C08-02) around the critical part instead of a handler-level uninterruptible option.

---
<!-- file: api/packages/effect/http-api/HttpApiError.md -->

# packages/effect/http-api/HttpApiError → better-effect

Upstream purpose: Ready-made error classes for thirteen common HTTP statuses, each with a no-body schema variant; a constructor for typed RFC 9457 problem classes with fixed `type`, `title` and `status` plus extension fields; two built-in problems for request validation failures and unexpected server errors; and two internal errors for schema failures and oversized streaming payloads.

Module disposition: core → app-defined `NamedError` failures in `@better-effect/core`, mapped to statuses by the recipe's `failures` record; validation failures are `ParseError` from `@better-effect/schema`; problem documents follow RFC 9457 as plain objects

Package fate: see package summary (`http-api/index`): the `effect/http-api` subpath becomes recipes (the Hono recipe (`airlocks/hono.ts`), the Fastify recipe (`airlocks/fastify.ts`), the oRPC recipes (`airlocks/orpc-server.ts`, `airlocks/orpc-client.ts`)) plus a recipe; there is no `@better-effect/http-api` (DL-05)

## Exports (41)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `BadRequest` | class | `core` | `class InvalidCoupon extends NamedError('InvalidCoupon')<{ message?: string }> {}` in the op's `errors`, then `failures: { InvalidCoupon: 400 }` in the airlock call | Name the failure after the domain, not after the status code. The status is assigned once, at the HTTP edge (400) |
| `BadRequestNoContent` | const | `platform` | server: `failures: { InvalidCoupon: () => new Response(null, { status: 400 }) }`; client: `if (res.status === 400) return fail(new InvalidCoupon({}))` | An empty 400 is a `Response` without a body on the way out and a status check on the way in |
| `Unauthorized` | class | `core` | `class SessionExpired extends NamedError('SessionExpired')<{ message?: string }> {}` in the op's `errors`, then `failures: { SessionExpired: 401 }` in the airlock call | Name the failure after the domain, not after the status code. The status is assigned once, at the HTTP edge (401) |
| `UnauthorizedNoContent` | const | `platform` | server: `failures: { SessionExpired: () => new Response(null, { status: 401 }) }`; client: `if (res.status === 401) return fail(new SessionExpired({}))` | An empty 401 is a `Response` without a body on the way out and a status check on the way in |
| `Forbidden` | class | `core` | `class NotOwner extends NamedError('NotOwner')<{ message?: string }> {}` in the op's `errors`, then `failures: { NotOwner: 403 }` in the airlock call | Name the failure after the domain, not after the status code. The status is assigned once, at the HTTP edge (403) |
| `ForbiddenNoContent` | const | `platform` | server: `failures: { NotOwner: () => new Response(null, { status: 403 }) }`; client: `if (res.status === 403) return fail(new NotOwner({}))` | An empty 403 is a `Response` without a body on the way out and a status check on the way in |
| `NotFound` | class | `core` | `class UserNotFound extends NamedError('UserNotFound')<{ message?: string }> {}` in the op's `errors`, then `failures: { UserNotFound: 404 }` in the airlock call | Name the failure after the domain, not after the status code. The status is assigned once, at the HTTP edge (404) |
| `NotFoundNoContent` | const | `platform` | server: `failures: { UserNotFound: () => new Response(null, { status: 404 }) }`; client: `if (res.status === 404) return fail(new UserNotFound({}))` | An empty 404 is a `Response` without a body on the way out and a status check on the way in |
| `MethodNotAllowed` | class | `core` | `class ReadOnlyResource extends NamedError('ReadOnlyResource')<{ message?: string }> {}` in the op's `errors`, then `failures: { ReadOnlyResource: 405 }` in the airlock call | Name the failure after the domain, not after the status code. The status is assigned once, at the HTTP edge (405) |
| `MethodNotAllowedNoContent` | const | `platform` | server: `failures: { ReadOnlyResource: () => new Response(null, { status: 405 }) }`; client: `if (res.status === 405) return fail(new ReadOnlyResource({}))` | An empty 405 is a `Response` without a body on the way out and a status check on the way in |
| `NotAcceptable` | class | `core` | `class UnsupportedFormat extends NamedError('UnsupportedFormat')<{ message?: string }> {}` in the op's `errors`, then `failures: { UnsupportedFormat: 406 }` in the airlock call | Name the failure after the domain, not after the status code. The status is assigned once, at the HTTP edge (406) |
| `NotAcceptableNoContent` | const | `platform` | server: `failures: { UnsupportedFormat: () => new Response(null, { status: 406 }) }`; client: `if (res.status === 406) return fail(new UnsupportedFormat({}))` | An empty 406 is a `Response` without a body on the way out and a status check on the way in |
| `RequestTimeout` | class | `core` | `class UploadStalled extends NamedError('UploadStalled')<{ message?: string }> {}` in the op's `errors`, then `failures: { UploadStalled: 408 }` in the airlock call | For your own deadline: `timeout(op, ms)` and map its failure to 408 or 504 (Q-C08-01 covers the name of that failure) |
| `RequestTimeoutNoContent` | const | `platform` | server: `failures: { UploadStalled: () => new Response(null, { status: 408 }) }`; client: `if (res.status === 408) return fail(new UploadStalled({}))` | An empty 408 is a `Response` without a body on the way out and a status check on the way in |
| `Conflict` | class | `core` | `class EmailTaken extends NamedError('EmailTaken')<{ message?: string }> {}` in the op's `errors`, then `failures: { EmailTaken: 409 }` in the airlock call | Name the failure after the domain, not after the status code. The status is assigned once, at the HTTP edge (409) |
| `ConflictNoContent` | const | `platform` | server: `failures: { EmailTaken: () => new Response(null, { status: 409 }) }`; client: `if (res.status === 409) return fail(new EmailTaken({}))` | An empty 409 is a `Response` without a body on the way out and a status check on the way in |
| `Gone` | class | `core` | `class LinkExpired extends NamedError('LinkExpired')<{ message?: string }> {}` in the op's `errors`, then `failures: { LinkExpired: 410 }` in the airlock call | Name the failure after the domain, not after the status code. The status is assigned once, at the HTTP edge (410) |
| `GoneNoContent` | const | `platform` | server: `failures: { LinkExpired: () => new Response(null, { status: 410 }) }`; client: `if (res.status === 410) return fail(new LinkExpired({}))` | An empty 410 is a `Response` without a body on the way out and a status check on the way in |
| `UnprocessableEntity` | class | `core` | `class CartEmpty extends NamedError('CartEmpty')<{ message?: string }> {}` in the op's `errors`, then `failures: { CartEmpty: 422 }` in the airlock call | Name the failure after the domain, not after the status code. The status is assigned once, at the HTTP edge (422) |
| `UnprocessableEntityNoContent` | const | `platform` | server: `failures: { CartEmpty: () => new Response(null, { status: 422 }) }`; client: `if (res.status === 422) return fail(new CartEmpty({}))` | An empty 422 is a `Response` without a body on the way out and a status check on the way in |
| `InternalServerError` | class | `core` | `class LedgerCorrupt extends NamedError('LedgerCorrupt')<{ message?: string }> {}` in the op's `errors`, then `failures: { LedgerCorrupt: 500 }` in the airlock call | A failure you expect and declare gets a tag. An unexpected throw is a defect (DL-27) and becomes a 500 in the framework's error handler without any class |
| `InternalServerErrorNoContent` | const | `platform` | server: `failures: { LedgerCorrupt: () => new Response(null, { status: 500 }) }`; client: `if (res.status === 500) return fail(new LedgerCorrupt({}))` | An empty 500 is a `Response` without a body on the way out and a status check on the way in |
| `NotImplemented` | class | `core` | `class ExportNotBuilt extends NamedError('ExportNotBuilt')<{ message?: string }> {}` in the op's `errors`, then `failures: { ExportNotBuilt: 501 }` in the airlock call | Name the failure after the domain, not after the status code. The status is assigned once, at the HTTP edge (501) |
| `NotImplementedNoContent` | const | `platform` | server: `failures: { ExportNotBuilt: () => new Response(null, { status: 501 }) }`; client: `if (res.status === 501) return fail(new ExportNotBuilt({}))` | An empty 501 is a `Response` without a body on the way out and a status check on the way in |
| `ServiceUnavailable` | class | `core` | `class PaymentsDown extends NamedError('PaymentsDown')<{ message?: string }> {}` in the op's `errors`, then `failures: { PaymentsDown: 503 }` in the airlock call | Name the failure after the domain, not after the status code. The status is assigned once, at the HTTP edge (503) |
| `ServiceUnavailableNoContent` | const | `platform` | server: `failures: { PaymentsDown: () => new Response(null, { status: 503 }) }`; client: `if (res.status === 503) return fail(new PaymentsDown({}))` | An empty 503 is a `Response` without a body on the way out and a status check on the way in |
| `ProblemDeclaration` | interface | `standard` | `const outOfCredit = { type: 'https://example.com/problems/out-of-credit', title: 'Out of credit', status: 403 } as const` | RFC 9457 constants as a plain object |
| `ProblemMembers` | interface | `standard` | `type Problem = { type: string; title: string; status: number; detail?: string; instance?: string }` | The five members RFC 9457 defines |
| `ProblemFields` | type | `standard` | `type OutOfCreditProblem = Problem & { balance: number }` | Extension members are an intersection |
| `ProblemExtensionFields` | type | `standard` | `z.object({ balance: z.number() })` | Do not reuse the five standard names for extensions; nothing else to enforce |
| `ProblemClass` | interface | `standard` | `class OutOfCredit extends NamedError('OutOfCredit')<{ balance: number }> {}` plus the `outOfCredit` constants | The failure stays a normal tagged class. Its HTTP rendering is separate data |
| `Problem` | const | `open` | Q-C21-03. Today: `failures: { OutOfCredit: (e) => Response.json({ ...outOfCredit, balance: e.balance }, { status: 403, headers: { 'content-type': 'application/problem+json' } }) }` | Should the HTTP recipes ship a `problem(declaration, extras?)` responder (and render `ParseError` and defects as problem documents by default), or is RFC 9457 output left to an app-owned five-line function? This file set assumes app-owned |
| `ProblemIssue` | const | `standard` | `type Issue = { message: string; path?: ReadonlyArray<PropertyKey \| { key: PropertyKey }> }` (`StandardSchemaV1.Issue`) | Standard Schema already defines the issue shape. Add `in: 'query' \| 'body' \| …` yourself if clients need the location |
| `BadRequestProblem` | class | `package` | `failures: { ParseError: (e) => Response.json({ type: 'about:blank', title: 'Bad Request', status: 400, errors: e.issues }, { status: 400, headers: { 'content-type': 'application/problem+json' } }) }` | `ParseError` from `@better-effect/schema` carries the issues; rendering them is one mapping entry |
| `InternalServerErrorProblem` | class | `platform` | `app.onError((err, c) => c.json({ type: 'about:blank', title: 'Internal Server Error', status: 500 }, 500, { 'content-type': 'application/problem+json' }))` | Defects reach the framework's error handler (DL-27). Log `err` there and never echo it to the client |
| `HttpApiSchemaErrorTypeId` | type | `not-needed` | Nothing to write; `e.name === 'ParseError'` | No type-id brands; the tag is the discriminant |
| `HttpApiSchemaErrorTypeId` | const | `not-needed` | Nothing to write; `e.name === 'ParseError'` | No type-id brands |
| `HttpApiSchemaError` | class | `package` | `ParseError` from `@better-effect/schema`: `const input = await use(decode(CreateUser)(body))` | One validation failure type for requests and responses. Which slot failed is known by where `decode` was called, or from the validator middleware's target |
| `HttpApiPayloadTooLargeTypeId` | type | `not-needed` | Nothing to write | No type-id brands |
| `HttpApiPayloadTooLargeTypeId` | const | `not-needed` | Nothing to write | No type-id brands |
| `HttpApiPayloadTooLarge` | class | `out-of-scope` | `app.post('/upload', bodyLimit({ maxSize: 5 * 1024 * 1024, onError: (c) => c.text('Payload Too Large', 413) }), handler)` (`hono/body-limit`) | Size limits are enforced by the framework while it reads the stream, before your op runs. Fastify: the `bodyLimit` server option; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |

## You already have this

Thirteen classes named after status codes, each shipped twice: once with a body and once without.

**Already in the language or runtime** (`platform`, 14)

- `HttpApiError.BadRequestNoContent` → server: `failures: { InvalidCoupon: () => new Response(null, { status: 400 }) }`; client: `if (res.status === 400) return fail(new InvalidCoupon({}))`
- `HttpApiError.UnauthorizedNoContent` → server: `failures: { SessionExpired: () => new Response(null, { status: 401 }) }`; client: `if (res.status === 401) return fail(new SessionExpired({}))`
- `HttpApiError.ForbiddenNoContent` → server: `failures: { NotOwner: () => new Response(null, { status: 403 }) }`; client: `if (res.status === 403) return fail(new NotOwner({}))`
- `HttpApiError.NotFoundNoContent` → server: `failures: { UserNotFound: () => new Response(null, { status: 404 }) }`; client: `if (res.status === 404) return fail(new UserNotFound({}))`
- `HttpApiError.MethodNotAllowedNoContent` → server: `failures: { ReadOnlyResource: () => new Response(null, { status: 405 }) }`; client: `if (res.status === 405) return fail(new ReadOnlyResource({}))`
- `HttpApiError.NotAcceptableNoContent` → server: `failures: { UnsupportedFormat: () => new Response(null, { status: 406 }) }`; client: `if (res.status === 406) return fail(new UnsupportedFormat({}))`
- `HttpApiError.RequestTimeoutNoContent` → server: `failures: { UploadStalled: () => new Response(null, { status: 408 }) }`; client: `if (res.status === 408) return fail(new UploadStalled({}))`
- `HttpApiError.ConflictNoContent` → server: `failures: { EmailTaken: () => new Response(null, { status: 409 }) }`; client: `if (res.status === 409) return fail(new EmailTaken({}))`
- `HttpApiError.GoneNoContent` → server: `failures: { LinkExpired: () => new Response(null, { status: 410 }) }`; client: `if (res.status === 410) return fail(new LinkExpired({}))`
- `HttpApiError.UnprocessableEntityNoContent` → server: `failures: { CartEmpty: () => new Response(null, { status: 422 }) }`; client: `if (res.status === 422) return fail(new CartEmpty({}))`
- `HttpApiError.InternalServerErrorNoContent` → server: `failures: { LedgerCorrupt: () => new Response(null, { status: 500 }) }`; client: `if (res.status === 500) return fail(new LedgerCorrupt({}))`
- `HttpApiError.NotImplementedNoContent` → server: `failures: { ExportNotBuilt: () => new Response(null, { status: 501 }) }`; client: `if (res.status === 501) return fail(new ExportNotBuilt({}))`
- `HttpApiError.ServiceUnavailableNoContent` → server: `failures: { PaymentsDown: () => new Response(null, { status: 503 }) }`; client: `if (res.status === 503) return fail(new PaymentsDown({}))`
- `HttpApiError.InternalServerErrorProblem` → `app.onError((err, c) => c.json({ type: 'about:blank', title: 'Internal Server Error', status: 500 }, 500, { 'content-type': 'application/problem+json' }))`

**Covered by an open standard** (`standard`, 6)

- `HttpApiError.ProblemDeclaration` (interface) → `const outOfCredit = { type: 'https://example.com/problems/out-of-credit', title: 'Out of credit', status: 403 } as const`
- `HttpApiError.ProblemMembers` (interface) → `type Problem = { type: string; title: string; status: number; detail?: string; instance?: string }`
- `HttpApiError.ProblemFields` (type) → `type OutOfCreditProblem = Problem & { balance: number }`
- `HttpApiError.ProblemExtensionFields` (type) → `z.object({ balance: z.number() })`
- `HttpApiError.ProblemClass` (interface) → `class OutOfCredit extends NamedError('OutOfCredit')<{ balance: number }> {}` plus the `outOfCredit` constants
- `HttpApiError.ProblemIssue` → `type Issue = { message: string; path?: ReadonlyArray<PropertyKey | { key: PropertyKey }> }` (`StandardSchemaV1.Issue`)

**The concept is gone; write this instead** (`not-needed`, 4)

- `HttpApiError.HttpApiSchemaErrorTypeId` (type) → Nothing to write; `e.name === 'ParseError'`
- `HttpApiError.HttpApiSchemaErrorTypeId` → Nothing to write; `e.name === 'ParseError'`
- `HttpApiError.HttpApiPayloadTooLargeTypeId` (type) → Nothing to write
- `HttpApiError.HttpApiPayloadTooLargeTypeId` → Nothing to write

**Done by a recipe over the framework you already picked** (`out-of-scope`, recipe (Q-P3-18), 1)

- `HttpApiError.HttpApiPayloadTooLarge` → `app.post('/upload', bodyLimit({ maxSize: 5 * 1024 * 1024, onError: (c) => c.text('Payload Too Large', 413) }), handler)` (`hono/body-limit`)

**Provided or proposed by better-effect, or still open** (16)

- `HttpApiError.BadRequest` → `class InvalidCoupon extends NamedError('InvalidCoupon')<{ message?: string }> {}` in the op's `errors`, then `failures: { InvalidCoupon: 400 }` in the airlock call (`core`)
- `HttpApiError.Unauthorized` → `class SessionExpired extends NamedError('SessionExpired')<{ message?: string }> {}` in the op's `errors`, then `failures: { SessionExpired: 401 }` in the airlock call (`core`)
- `HttpApiError.Forbidden` → `class NotOwner extends NamedError('NotOwner')<{ message?: string }> {}` in the op's `errors`, then `failures: { NotOwner: 403 }` in the airlock call (`core`)
- `HttpApiError.NotFound` → `class UserNotFound extends NamedError('UserNotFound')<{ message?: string }> {}` in the op's `errors`, then `failures: { UserNotFound: 404 }` in the airlock call (`core`)
- `HttpApiError.MethodNotAllowed` → `class ReadOnlyResource extends NamedError('ReadOnlyResource')<{ message?: string }> {}` in the op's `errors`, then `failures: { ReadOnlyResource: 405 }` in the airlock call (`core`)
- `HttpApiError.NotAcceptable` → `class UnsupportedFormat extends NamedError('UnsupportedFormat')<{ message?: string }> {}` in the op's `errors`, then `failures: { UnsupportedFormat: 406 }` in the airlock call (`core`)
- `HttpApiError.RequestTimeout` → `class UploadStalled extends NamedError('UploadStalled')<{ message?: string }> {}` in the op's `errors`, then `failures: { UploadStalled: 408 }` in the airlock call (`core`)
- `HttpApiError.Conflict` → `class EmailTaken extends NamedError('EmailTaken')<{ message?: string }> {}` in the op's `errors`, then `failures: { EmailTaken: 409 }` in the airlock call (`core`)
- `HttpApiError.Gone` → `class LinkExpired extends NamedError('LinkExpired')<{ message?: string }> {}` in the op's `errors`, then `failures: { LinkExpired: 410 }` in the airlock call (`core`)
- `HttpApiError.UnprocessableEntity` → `class CartEmpty extends NamedError('CartEmpty')<{ message?: string }> {}` in the op's `errors`, then `failures: { CartEmpty: 422 }` in the airlock call (`core`)
- `HttpApiError.InternalServerError` → `class LedgerCorrupt extends NamedError('LedgerCorrupt')<{ message?: string }> {}` in the op's `errors`, then `failures: { LedgerCorrupt: 500 }` in the airlock call (`core`)
- `HttpApiError.NotImplemented` → `class ExportNotBuilt extends NamedError('ExportNotBuilt')<{ message?: string }> {}` in the op's `errors`, then `failures: { ExportNotBuilt: 501 }` in the airlock call (`core`)
- `HttpApiError.ServiceUnavailable` → `class PaymentsDown extends NamedError('PaymentsDown')<{ message?: string }> {}` in the op's `errors`, then `failures: { PaymentsDown: 503 }` in the airlock call (`core`)
- `HttpApiError.Problem` → Q-C21-03. Today: `failures: { OutOfCredit: (e) => Response.json({ ...outOfCredit, balance: e.balance }, { status: 403, headers: { 'content-type': 'application/problem+json' } }) }` (`open`)
- `HttpApiError.BadRequestProblem` → `failures: { ParseError: (e) => Response.json({ type: 'about:blank', title: 'Bad Request', status: 400, errors: e.issues }, { status: 400, headers: { 'content-type': 'application/problem+json' } }) }` (`package`)
- `HttpApiError.HttpApiSchemaError` → `ParseError` from `@better-effect/schema`: `const input = await use(decode(CreateUser)(body))` (`package`)

## Use these instead

`HttpApiError.ImATeapot` is missing, which is the one honest gap in the set.

- Nothing to install: `NamedError` from `@better-effect/core`, `Response.json(body, { status })`, and a `failures` record in the airlock call
- [hono](https://www.npmjs.com/package/hono): `HTTPException`, `app.onError`, `bodyLimit` for the cases the framework must answer itself. Fits because: Web `Response` everywhere, so a failure mapper is a function returning a `Response`.
- [@orpc/server](https://www.npmjs.com/package/@orpc/server): `ORPCError` with named codes (`NOT_FOUND`, `CONFLICT`, …) and typed `data` declared in the contract. Fits because: typed errors reach the client with their data schema; the recipe maps `name` to code.
- [@standard-schema/spec](https://www.npmjs.com/package/@standard-schema/spec): the shared `Issue` type for validation problems. Fits because: the same issue shape from any validator, so one renderer serves all of them.

## Notes and gaps

- Convention reused: failures are flat `NamedError` unions and carry no transport facts. Retryability lives in retry options; by the same rule the status lives in the recipe's `failures` record. One failure can map to different statuses on different routes.
- oRPC error codes in `failures` (`'NOT_FOUND'`) and numeric statuses (`404`) are both shown in this batch: codes with the oRPC recipes (`airlocks/orpc-server.ts`, `airlocks/orpc-client.ts`), numbers or a `Response` factory with the Hono recipe (`airlocks/hono.ts`) / the Fastify recipe (`airlocks/fastify.ts`) (assumed surface, Q-C21-01).
- Q-C11-09 (schema-backed `NamedError` for cross-process errors) is the related open question for decoding a failure body back into a class on the client.

---
<!-- file: api/packages/effect/http-api/HttpApiGroup.md -->

# packages/effect/http-api/HttpApiGroup → better-effect

Upstream purpose: A named set of endpoints inside an API. A group can add endpoints, take a path prefix, attach middleware and annotations to all of its endpoints, and be marked top-level so its methods sit directly on the generated client. The rest is type helpers that collect errors, middleware and service requirements across the group's endpoints.

Module disposition: out-of-scope (recipe: airlocks/orpc-server.ts; Q-P3-18 open: disposition word) → a nested object in the `@orpc/contract` contract (`users: { get, create }`), or a Hono sub-app mounted with `app.route('/users', users)`

Package fate: see package summary (`http-api/index`): the `effect/http-api` subpath becomes recipes (the Hono recipe (`airlocks/hono.ts`), the Fastify recipe (`airlocks/fastify.ts`), the oRPC recipes (`airlocks/orpc-server.ts`, `airlocks/orpc-client.ts`)) plus a recipe; there is no `@better-effect/http-api` (DL-05)

## Exports (20)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `isHttpApiGroup` | const | `not-needed` | Nothing to write; a group is a typed object | No runtime brand to test |
| `HttpApiGroup` | interface | `out-of-scope` | `const users = oc.tag('users').prefix('/users').router({ get: …, create: … })` | Key name is the group name; `tag` feeds the OpenAPI tag; `prefix` prepends the path; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| `Service` | interface | `not-needed` | Nothing to write; the group's implementation is an object passed to `os.router` | No per-group service exists to be required or provided (CC-03) |
| `ToService` | type | `not-needed` | Nothing to write; `os.router({ users: … })` reports a missing group as a missing property | The object type is the completeness check |
| `Constraint` | interface | `not-needed` | `AnyContractRouter` from `@orpc/contract` | One widened type from the library |
| `Top` | interface | `not-needed` | `AnyContractRouter` from `@orpc/contract` | Same widened type |
| `WithIdentifier` | type | `platform` | `(typeof contract)['users']` | Indexed access |
| `Identifier` | type | `platform` | `keyof typeof contract` | `keyof` |
| `Endpoints` | type | `platform` | `(typeof contract.users)[keyof typeof contract.users]` | Indexed access over the keys |
| `ErrorServicesEncode` | type | `not-needed` | Nothing to write; a Standard Schema validator is a value with a `validate` function | Validators need no services, so there is no requirement type to compute. What a handler needs is the `deps` of its op (DL-02) |
| `ErrorServicesDecode` | type | `not-needed` | Nothing to write; a Standard Schema validator is a value with a `validate` function | Validators need no services, so there is no requirement type to compute. What a handler needs is the `deps` of its op (DL-02) |
| `MiddlewareError` | type | `not-needed` | Declare guard failures in the op spec: `op<{ errors: Unauthorized \| UserNotFound; … }>()` | No group-wide middleware error union (DL-02) |
| `MiddlewareProvides` | type | `not-needed` | `type Env = { Variables: { user: User } }` (Hono) or the oRPC context type `{ user: User }` | What a middleware provides is the framework's request context type. It is declared once and not tracked per endpoint |
| `MiddlewareClient` | type | `not-needed` | Nothing to write; client options are passed when the client is built | No client-middleware markers |
| `MiddlewareServices` | type | `not-needed` | `const auth = (deps: { sessions: Sessions }) => createMiddleware<Env>(…)` | Middleware deps are factory arguments |
| `EndpointsWithIdentifier` | type | `platform` | `(typeof contract)['users'][keyof (typeof contract)['users']]` | Indexed access |
| `ClientServices` | type | `not-needed` | Nothing to write; a Standard Schema validator is a value with a `validate` function | Validators need no services, so there is no requirement type to compute. What a handler needs is the `deps` of its op (DL-02) |
| `AddPrefix` | type | `out-of-scope` | `oc.prefix('/v1').router(users)` | The type follows the value; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| `AddMiddleware` | type | `out-of-scope` | `const adminOs = os.use(requireAdmin)`; in Hono `admin.use(requireAdmin)` on the sub-app | The type follows the value; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| `make` | const | `out-of-scope` | `const users = { get: oc.route({ method: 'GET', path: '/users/{id}' }).input(GetUser).output(User) }` | For a top-level group, spread it: `const contract = { ...health, users }`; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |

## You already have this

A group is a named collection of endpoints, also known as an object.

**Already in the language or runtime** (`platform`, 4)

- `HttpApiGroup.WithIdentifier` (type) → `(typeof contract)['users']`
- `HttpApiGroup.Identifier` (type) → `keyof typeof contract`
- `HttpApiGroup.Endpoints` (type) → `(typeof contract.users)[keyof typeof contract.users]`
- `HttpApiGroup.EndpointsWithIdentifier` (type) → `(typeof contract)['users'][keyof (typeof contract)['users']]`

**The concept is gone; write this instead** (`not-needed`, 12)

- `HttpApiGroup.isHttpApiGroup` → Nothing to write; a group is a typed object
- `HttpApiGroup.Service` (interface) → Nothing to write; the group's implementation is an object passed to `os.router`
- `HttpApiGroup.ToService` (type) → Nothing to write; `os.router({ users: … })` reports a missing group as a missing property
- `HttpApiGroup.Constraint` (interface) → `AnyContractRouter` from `@orpc/contract`
- `HttpApiGroup.Top` (interface) → `AnyContractRouter` from `@orpc/contract`
- `HttpApiGroup.ErrorServicesEncode` (type) → Nothing to write; a Standard Schema validator is a value with a `validate` function
- `HttpApiGroup.ErrorServicesDecode` (type) → Nothing to write; a Standard Schema validator is a value with a `validate` function
- `HttpApiGroup.MiddlewareError` (type) → Declare guard failures in the op spec: `op<{ errors: Unauthorized | UserNotFound; … }>()`
- `HttpApiGroup.MiddlewareProvides` (type) → `type Env = { Variables: { user: User } }` (Hono) or the oRPC context type `{ user: User }`
- `HttpApiGroup.MiddlewareClient` (type) → Nothing to write; client options are passed when the client is built
- `HttpApiGroup.MiddlewareServices` (type) → `const auth = (deps: { sessions: Sessions }) => createMiddleware<Env>(…)`
- `HttpApiGroup.ClientServices` (type) → Nothing to write; a Standard Schema validator is a value with a `validate` function

**Done by a recipe over the framework you already picked** (`out-of-scope`, recipe (Q-P3-18), 4)

- `HttpApiGroup.HttpApiGroup` (interface) → `const users = oc.tag('users').prefix('/users').router({ get: …, create: … })`
- `HttpApiGroup.AddPrefix` (type) → `oc.prefix('/v1').router(users)`
- `HttpApiGroup.AddMiddleware` (type) → `const adminOs = os.use(requireAdmin)`; in Hono `admin.use(requireAdmin)` on the sub-app
- `HttpApiGroup.make` → `const users = { get: oc.route({ method: 'GET', path: '/users/{id}' }).input(GetUser).output(User) }`

## Use these instead

`HttpApiGroup.make('users').add(a).add(b)`: fluent syntax for `{ a, b }`.

- [@orpc/contract](https://www.npmjs.com/package/@orpc/contract): nested contract routers with `prefix` and `tag`. Fits because: groups are plain nested objects, so splitting a contract across files is an import.
- [hono](https://www.npmjs.com/package/hono): `app.route('/users', users)` mounts a sub-app; `basePath` prefixes one. Fits because: sub-apps are values; middleware order is the order of the calls.
- [fastify](https://www.npmjs.com/package/fastify): encapsulated plugins with a `prefix` option. Fits because: the same grouping on Fastify, behind the Fastify recipe (`airlocks/fastify.ts`).

## Notes and gaps

- Upstream's `topLevel` option flattens a group into the client root. With objects that is a spread.
- Group-level annotations (description, external docs) are fields of the OpenAPI tag object; see `http-api/OpenApi`.

---
<!-- file: api/packages/effect/http-api/HttpApiMiddleware.md -->

# packages/effect/http-api/HttpApiMiddleware → better-effect

Upstream purpose: Middleware as declared services: a class that names the middleware, the error schemas it may fail with, the services it provides to handlers, the security schemes it enforces, and whether clients must also supply an implementation. Layers are provided for transforming schema-validation errors, for rendering validation and server errors as RFC 9457 problems, and for client-side middleware.

Module disposition: out-of-scope (recipe: airlocks/orpc-client.ts; Q-P3-18 open: disposition word) → the middleware of the framework under the recipe: `createMiddleware` in Hono or `os.middleware` in oRPC on the server, and a wrapped `fetch` on the client

Package fate: see package summary (`http-api/index`): the `effect/http-api` subpath becomes recipes (the Hono recipe (`airlocks/hono.ts`), the Fastify recipe (`airlocks/fastify.ts`), the oRPC recipes (`airlocks/orpc-server.ts`, `airlocks/orpc-client.ts`)) plus a recipe; there is no `@better-effect/http-api` (DL-05)

## Exports (23)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `isSecurity` | const | `not-needed` | Nothing to write; you know which middleware checks credentials because you wrote `bearerAuth` there | No runtime distinction to test |
| `HttpApiMiddleware` | type | `out-of-scope` | `const requestId = createMiddleware<Env>(async (c, next) => { c.set('requestId', crypto.randomUUID()); await next(); })` (`hono/factory`) | oRPC spelling: `os.middleware(({ context, next }) => next({ context: { requestId: crypto.randomUUID() } }))`; recipe: airlocks/orpc-server.ts (Q-P3-18 open: disposition word) |
| `HttpApiMiddlewareSecurity` | type | `out-of-scope` | `app.use('/api/*', bearerAuth({ verifyToken: async (token, c) => { const user = await sessions.verify(token); if (user) c.set('user', user); return !!user; } }))` (`hono/bearer-auth`) | The framework's auth middleware reads the credential and answers 401. The verified user goes into the request context; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| `HttpApiMiddlewareClient` | interface | `platform` | `const withAuth = (token: () => string) => (f: typeof fetch): typeof fetch => (input, init) => { const headers = new Headers(init?.headers); headers.set('authorization', 'Bearer ' + token()); return f(input, { ...init, headers }); }` | Client middleware is a function from `fetch` to `fetch` |
| `ForClient` | interface | `not-needed` | Nothing to write; pass the wrapped `fetch` when building the client | No marker service that a client must provide |
| `AnyService` | interface | `not-needed` | Nothing to write | No middleware service keys (CC-03, C-07) |
| `AnyServiceSecurity` | interface | `not-needed` | Nothing to write | No middleware service keys |
| `AnyId` | interface | `not-needed` | Nothing to write | No type-level middleware identifiers |
| `Provides` | type | `not-needed` | `type Env = { Variables: { user: User } }` (Hono) or the oRPC context type `{ user: User }` | What a middleware provides is the framework's request context type. It is declared once and not tracked per endpoint |
| `Requires` | type | `not-needed` | `const auth = (deps: { sessions: Sessions }) => createMiddleware<Env>(…)` | Factory arguments, supplied at the composition root |
| `ApplyServices` | type | `not-needed` | Nothing to write; the handler passes context values into the op: `opRoute((c) => getOrders(c.get('user').id), …)` | No requirement arithmetic. Request-scoped values are op arguments |
| `ErrorSchema` | type | `not-needed` | `.errors({ UNAUTHORIZED: {} })` on the contract procedures behind the guard | Declared on the contract where clients can see it |
| `Error` | type | `not-needed` | `class Unauthorized extends NamedError('Unauthorized')<{}> {}` in the op spec, if the op itself can produce it | Otherwise the middleware answers before the op runs and the op never sees it |
| `ClientError` | type | `not-needed` | Declare what the wrapped `fetch` can add in the calling op: `op<{ errors: ApiFailure \| TokenExpired; … }>()` | Declared, not extracted (DL-02) |
| `MiddlewareClient` | type | `not-needed` | Nothing to write | No client marker |
| `ErrorServicesEncode` | type | `not-needed` | Nothing to write; a Standard Schema validator is a value with a `validate` function | Validators need no services, so there is no requirement type to compute. What a handler needs is the `deps` of its op (DL-02) |
| `ErrorServicesDecode` | type | `not-needed` | Nothing to write; a Standard Schema validator is a value with a `validate` function | Validators need no services, so there is no requirement type to compute. What a handler needs is the `deps` of its op (DL-02) |
| `ServiceClass` | type | `not-needed` | Nothing to write | No class-expression services (C-07) |
| `Service` | const | `out-of-scope` | `export const requireUser = os.middleware(async ({ context, next, errors }) => { if (!context.user) throw new ORPCError('UNAUTHORIZED'); return next({ context: { user: context.user } }); })` | Declaring and implementing are one step. The narrowed context type is what upstream calls `provides`; recipe: airlocks/orpc-server.ts (Q-P3-18 open: disposition word) |
| `layerSchemaErrorTransform` | const | `out-of-scope` | `sValidator('json', CreateUser, (result, c) => { if (!result.success) return c.json({ code: 'invalid_body', issues: result.error }, 422); })` | The validator hook decides how a validation failure is answered. For `decode` inside an op: `failures: { ParseError: (e) => Response.json({ issues: e.issues }, { status: 422 }) }`; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| `ProblemDetails` | class | `open` | Q-C21-03. Today: an app-owned `const problem = (p: Problem, extra?: object) => Response.json({ ...p, ...extra }, { status: p.status, headers: { 'content-type': 'application/problem+json' } })` used in validator hooks, `failures` and `app.onError` | Same question as `HttpApiError.Problem`: do recipes ship the RFC 9457 responder and use it by default? |
| `layerProblemDetails` | const | `open` | Q-C21-03. Today: `app.onError((err, c) => problem({ type: 'about:blank', title: 'Internal Server Error', status: 500 }))` plus the validator hook above | Same question; if recipes ship it, this becomes a recipe option such as `{ problems: true }` |
| `layerClient` | const | `package` | `wire({ api: ({ auth }: { auth: Auth }) => createORPCClient(new OpenAPILink(contract, { url, fetch: withAuth(auth.token)(fetch) })) })` | `@better-effect/wire` builds the client once with its wrapped `fetch`. No layer |

## You already have this

Middleware with an identifier, a provides-type, a requires-type, an error schema and a client marker. Elsewhere it is known as `(c, next) => …`.

**Already in the language or runtime** (`platform`, 1)

- `HttpApiMiddleware.HttpApiMiddlewareClient` (interface) → `const withAuth = (token: () => string) => (f: typeof fetch): typeof fetch => (input, init) => { const headers = new Headers(init?.headers); headers.set('authorization', 'Bearer ' + token()); return f(input, { ...init, headers }); }`

**The concept is gone; write this instead** (`not-needed`, 15)

- `HttpApiMiddleware.isSecurity` → Nothing to write; you know which middleware checks credentials because you wrote `bearerAuth` there
- `HttpApiMiddleware.ForClient` (interface) → Nothing to write; pass the wrapped `fetch` when building the client
- `HttpApiMiddleware.AnyService` (interface) → Nothing to write
- `HttpApiMiddleware.AnyServiceSecurity` (interface) → Nothing to write
- `HttpApiMiddleware.AnyId` (interface) → Nothing to write
- `HttpApiMiddleware.Provides` (type) → `type Env = { Variables: { user: User } }` (Hono) or the oRPC context type `{ user: User }`
- `HttpApiMiddleware.Requires` (type) → `const auth = (deps: { sessions: Sessions }) => createMiddleware<Env>(…)`
- `HttpApiMiddleware.ApplyServices` (type) → Nothing to write; the handler passes context values into the op: `opRoute((c) => getOrders(c.get('user').id), …)`
- `HttpApiMiddleware.ErrorSchema` (type) → `.errors({ UNAUTHORIZED: {} })` on the contract procedures behind the guard
- `HttpApiMiddleware.Error` (type) → `class Unauthorized extends NamedError('Unauthorized')<{}> {}` in the op spec, if the op itself can produce it
- `HttpApiMiddleware.ClientError` (type) → Declare what the wrapped `fetch` can add in the calling op: `op<{ errors: ApiFailure | TokenExpired; … }>()`
- `HttpApiMiddleware.MiddlewareClient` (type) → Nothing to write
- `HttpApiMiddleware.ErrorServicesEncode` (type) → Nothing to write; a Standard Schema validator is a value with a `validate` function
- `HttpApiMiddleware.ErrorServicesDecode` (type) → Nothing to write; a Standard Schema validator is a value with a `validate` function
- `HttpApiMiddleware.ServiceClass` (type) → Nothing to write

**Done by a recipe over the framework you already picked** (`out-of-scope`, recipe (Q-P3-18), 4)

- `HttpApiMiddleware.HttpApiMiddleware` (type) → `const requestId = createMiddleware<Env>(async (c, next) => { c.set('requestId', crypto.randomUUID()); await next(); })` (`hono/factory`)
- `HttpApiMiddleware.HttpApiMiddlewareSecurity` (type) → `app.use('/api/*', bearerAuth({ verifyToken: async (token, c) => { const user = await sessions.verify(token); if (user) c.set('user', user); return !!user; } }))` (`hono/bearer-auth`)
- `HttpApiMiddleware.Service` → `export const requireUser = os.middleware(async ({ context, next, errors }) => { if (!context.user) throw new ORPCError('UNAUTHORIZED'); return next({ context: { user: context.user } }); })`
- `HttpApiMiddleware.layerSchemaErrorTransform` → `sValidator('json', CreateUser, (result, c) => { if (!result.success) return c.json({ code: 'invalid_body', issues: result.error }, 422); })`

**Provided or proposed by better-effect, or still open** (3)

- `HttpApiMiddleware.ProblemDetails` → Q-C21-03. Today: an app-owned `const problem = (p: Problem, extra?: object) => Response.json({ ...p, ...extra }, { status: p.status, headers: { 'content-type': 'application/problem+json' } })` used in validator hooks, `failures` and `app.onError` (`open`)
- `HttpApiMiddleware.layerProblemDetails` → Q-C21-03. Today: `app.onError((err, c) => problem({ type: 'about:blank', title: 'Internal Server Error', status: 500 }))` plus the validator hook above (`open`)
- `HttpApiMiddleware.layerClient` → `wire({ api: ({ auth }: { auth: Auth }) => createORPCClient(new OpenAPILink(contract, { url, fetch: withAuth(auth.token)(fetch) })) })` (`package`)

## Use these instead

`HttpApiMiddleware.ApplyServices`: type-level bookkeeping for the news that a request now has a user.

- [hono](https://www.npmjs.com/package/hono): `createMiddleware`, `bearerAuth`, `basicAuth`, `jwt`, `cors`, `secureHeaders` built in. Fits because: middleware is an async function; typed `Variables` carry what it sets.
- [@orpc/server](https://www.npmjs.com/package/@orpc/server): `os.middleware` with typed context narrowing and typed errors. Fits because: what a middleware adds is visible in the handler's `context` type without service tags.
- [jose](https://www.npmjs.com/package/jose): JWT and JWK verification on Web Crypto. Fits because: promise-based, runs on every runtime, pairs with `airlock` when used inside an op.

## Notes and gaps

- Upstream tracks, per endpoint, which services a middleware provides and subtracts them from the handler's requirements. Here a handler reads the request context and passes the values into the op as arguments, so the op's `deps` contain only long-lived dependencies.
- A guard that must run as an op (it needs deps and typed failures) is an ordinary op called first in the handler's op: `const user = await use(authenticate(token))`.
- Q-C21-03 is shared by `HttpApiError.Problem`, `HttpApiSchema.asProblem`, `ProblemDetails` and `layerProblemDetails`.

---
<!-- file: api/packages/effect/http-api/HttpApiScalar.md -->

# packages/effect/http-api/HttpApiScalar → better-effect

Upstream purpose: Serves a Scalar API reference page for an API: generates the OpenAPI document, embeds it in an HTML page, and loads the Scalar script either from a copy bundled inside the library or from a CDN, with a theme and layout configuration.

Module disposition: out-of-scope → Scalar's own middleware for your framework (`@scalar/hono-api-reference`, `@scalar/fastify-api-reference`), pointed at your `/openapi.json`

Package fate: see package summary (`http-api/index`): the `effect/http-api` subpath becomes recipes (the Hono recipe (`airlocks/hono.ts`), the Fastify recipe (`airlocks/fastify.ts`), the oRPC recipes (`airlocks/orpc-server.ts`, `airlocks/orpc-client.ts`)) plus a recipe; there is no `@better-effect/http-api` (DL-05)

## Exports (4)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `ScalarThemeId` | type | `out-of-scope` | `theme: 'purple'` in the options of `Scalar({ … })` | The theme list belongs to Scalar and changes with it; take the type from Scalar's package |
| `ScalarConfig` | type | `out-of-scope` | `Scalar({ url: '/openapi.json', theme: 'purple', layout: 'modern' })` | Scalar's own configuration object, always current with the UI version you installed |
| `layer` | const | `out-of-scope` | `app.get('/docs', Scalar({ url: '/openapi.json' }))` (`import { Scalar } from '@scalar/hono-api-reference'`) | One route. For an offline page, serve the standalone script from `@scalar/api-reference` as a static file and point the `cdn` option at it |
| `layerCdn` | const | `out-of-scope` | `app.get('/docs', Scalar({ url: '/openapi.json', cdn: 'https://cdn.jsdelivr.net/npm/@scalar/api-reference@1.85.0' }))` | Loading from a CDN is Scalar's default; pin the version for reproducible pages |

## You already have this

A documentation UI vendored into a concurrency library, so the bundle can carry a second product.

**Not ours to ship; write or use this instead** (`out-of-scope`, 4)

- `HttpApiScalar.ScalarThemeId` (type) → `theme: 'purple'` in the options of `Scalar({ … })`
- `HttpApiScalar.ScalarConfig` (type) → `Scalar({ url: '/openapi.json', theme: 'purple', layout: 'modern' })`
- `HttpApiScalar.layer` → `app.get('/docs', Scalar({ url: '/openapi.json' }))` (`import { Scalar } from '@scalar/hono-api-reference'`)
- `HttpApiScalar.layerCdn` → `app.get('/docs', Scalar({ url: '/openapi.json', cdn: 'https://cdn.jsdelivr.net/npm/@scalar/api-reference@1.85.0' }))`

## Use these instead

`HttpApiScalar.layer`: a `Layer` whose job is to serve one HTML file.

- [@scalar/hono-api-reference](https://www.npmjs.com/package/@scalar/hono-api-reference): Scalar API reference as a Hono handler. Fits because: one route, reads any OpenAPI URL, no coupling to how the document was produced.
- [@scalar/fastify-api-reference](https://www.npmjs.com/package/@scalar/fastify-api-reference): the same as a Fastify plugin. Fits because: works with `@fastify/swagger` output.
- [@scalar/api-reference](https://www.npmjs.com/package/@scalar/api-reference): the standalone script and web component. Fits because: self-host it when a CDN is not allowed.

## Notes and gaps

- The documentation page consumes an OpenAPI document. How that document is produced is covered in `http-api/OpenApi`.
- Protect `/docs` and `/openapi.json` with the same middleware as any other route if the API is not public.

---
<!-- file: api/packages/effect/http-api/HttpApiSchema.md -->

# packages/effect/http-api/HttpApiSchema → better-effect

Upstream purpose: Schema annotations that tell the API layer how a schema travels over HTTP: status code, body encoding (JSON, form, text, bytes, multipart buffered or streamed), empty responses, response headers bundled with a body, RFC 9457 problem rendering, streaming bodies (SSE, NDJSON, raw bytes), and protocol upgrades. Reader functions return these annotations to the server builder, the client and the OpenAPI generator.

Module disposition: platform → the Fetch API on both sides (`Response`, `Headers`, `FormData`, `ReadableStream`, status codes), with `@better-effect/stream` for streamed bodies; the validator only validates

Package fate: see package summary (`http-api/index`): the `effect/http-api` subpath becomes recipes (the Hono recipe (`airlocks/hono.ts`), the Fastify recipe (`airlocks/fastify.ts`), the oRPC recipes (`airlocks/orpc-server.ts`, `airlocks/orpc-client.ts`)) plus a recipe; there is no `@better-effect/http-api` (DL-05)

## Exports (69)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `WithHeadersAnnotation` | interface | `not-needed` | Nothing to write; there is no annotation to read back | Headers are set on the `Response`, not recorded on a schema |
| `Encoding` | type | `platform` | `type ContentType = 'application/json' \| 'application/x-www-form-urlencoded' \| 'text/plain' \| 'application/octet-stream' \| 'multipart/form-data'` | A media type string in the `content-type` header |
| `PayloadEncoding` | type | `platform` | `sValidator('json', S)`, `sValidator('form', S)`, or `await c.req.text()` / `await c.req.arrayBuffer()` | The request encoding is the validator target or the body reader you call |
| `ResponseEncoding` | type | `platform` | `c.json(x)`, `c.text(s)`, `c.body(bytes, 200, { 'content-type': 'application/octet-stream' })` | The response encoding is the helper you return with |
| `StatusLiteral` | type | `platform` | `type Status = 200 \| 201 \| 204 \| 400 \| 404`, or `ContentfulStatusCode` from `hono/utils/http-status` | Numbers |
| `status` | function | `out-of-scope` | ok: `c.json(user, 201)` or `oc.route({ method: 'POST', path: '/users', successStatus: 201 })`; failure: `failures: { EmailTaken: 409 }` | Status is chosen where the response is produced, and for failures in the recipe's `failures` record (assumed surface, Q-C21-01); recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| `Empty` | const | `platform` | `new Response(null, { status: 205 })` | An empty response is a `Response` with a null body |
| `NoContent` | interface | `platform` | `Response` | No dedicated schema type for emptiness |
| `NoContent` | const | `platform` | `c.body(null, 204)` | Contract: `.output(z.undefined())` with `successStatus: 204` |
| `Created` | interface | `platform` | `Response` | No dedicated schema type |
| `Created` | const | `platform` | `c.body(null, 201, { location: '/users/' + id })` | A 201 normally carries a `location` header, which a void schema cannot express |
| `Accepted` | interface | `platform` | `Response` | No dedicated schema type |
| `Accepted` | const | `platform` | `c.body(null, 202)` | Empty 202 |
| `asNoContent` | interface | `platform` | `boolean` (or whatever your fallback value is) | The decoded type is the type of the fallback you return |
| `asNoContent` | function | `platform` | `const exists = res.status === 204 ? true : res.status === 404 ? false : fail(new UpstreamStatus({ status: res.status }))` | An empty response decoded to a constant is a status check |
| `asProblem` | interface | `standard` | `type OutOfCreditProblem = Problem & { balance: number }` | RFC 9457 document type; see `http-api/HttpApiError` |
| `asProblem` | function | `open` | Q-C21-03. Today: `failures: { OutOfCredit: (e) => Response.json({ type: 'https://example.com/problems/out-of-credit', title: 'Out of credit', status: 403, balance: e.balance }, { status: 403, headers: { 'content-type': 'application/problem+json' } }) }` | Same question as `HttpApiError.Problem`: do the HTTP recipes ship a problem responder? |
| `StreamSseMode` | type | `platform` | `type Mode = 'events' \| 'data'` | Whether you yield whole events or only `data` is how you write the generator |
| `StreamSse` | interface | `out-of-scope` | `.output(eventIterator(z.object({ id: z.string(), price: z.number() })))` in an oRPC contract | `eventIterator` from `@orpc/contract` types and validates each event; the handler is an async generator; recipe: airlocks/orpc-server.ts (Q-P3-18 open: disposition word) |
| `SseEventFromData` | interface | `platform` | `type PriceEvent = { event?: string; id?: string; data: Price }` | An object type |
| `StreamUint8Array` | interface | `platform` | `ReadableStream<Uint8Array>` | The body type of the platform |
| `StreamNdjson` | interface | `platform` | `AsyncIterable<Row>` | A stream of validated rows; streams carry no `E` (⚑ D-06, open; was Q-C08-10) |
| `StreamSchema` | type | `platform` | `ReadableStream<Uint8Array> \| AsyncIterable<T>` | No schema kind for streams; a stream is a value |
| `StreamSse` | const | `out-of-scope` | server: `streamSSE(c, async (s) => { for await (const p of prices(c.req.raw.signal)) await s.writeSSE({ event: 'price', data: JSON.stringify(p) }); })` (`hono/streaming`); client: `res.body.pipeThrough(new TextDecoderStream()).pipeThrough(new EventSourceParserStream())` | Hono writes the frames and stops when the client disconnects. `EventSourceParserStream` comes from `eventsource-parser/stream`; validate each `data` with `decode(Price)`; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| `StreamUint8Array` | const | `platform` | server: `new Response(file.stream(), { headers: { 'content-type': 'application/octet-stream' } })`; client: `for await (const chunk of res.body) …` | Byte streams are what `Response` bodies are |
| `StreamNdjson` | const | `package` | server: `new Response(ReadableStream.from(map(rows, (r) => JSON.stringify(r) + '\n')).pipeThrough(new TextEncoderStream()), { headers: { 'content-type': 'application/x-ndjson' } })`; client: `mapOp(splitLines(res.body.pipeThrough(new TextDecoderStream())), (line) => decode(Row)(JSON.parse(line)))` | `map`, `mapOp` (N-C08-05) and `splitLines` (N-C18-01) from `@better-effect/stream`. Each line is validated; streams carry no `E` (⚑ D-06, open; was Q-C08-10) |
| `isStreamSchema` | const | `not-needed` | Nothing to write; there is no annotation to read back | You know a route streams because its handler returns a stream |
| `isStreamSse` | const | `not-needed` | `res.headers.get('content-type')?.startsWith('text/event-stream')` if a client must check | The content type says it |
| `isStreamUint8Array` | const | `not-needed` | `res.headers.get('content-type') === 'application/octet-stream'` if a client must check | The content type says it |
| `isStreamNdjson` | const | `not-needed` | `res.headers.get('content-type') === 'application/x-ndjson'` if a client must check | The content type says it |
| `Upgrade` | interface | `platform` | `WebSocket` on the client; the framework's socket context on the server | No schema type for a switched protocol |
| `Upgrade` | function | `out-of-scope` | `app.get('/ws', upgradeWebSocket((c) => ({ onMessage: (ev, ws) => ws.send(String(ev.data)) })))` with `const { upgradeWebSocket, injectWebSocket } = createNodeWebSocket({ app })` (`@hono/node-ws`) | The framework performs the 101 handshake. For a non-WebSocket protocol use the `'upgrade'` event of `node:http`. Not described in the contract; OpenAPI cannot express it either; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| `rebuildUpgrade` | const | `not-needed` | Nothing to write; there is no annotation to read back | Internal helper for re-creating the annotated schema |
| `isUpgrade` | const | `not-needed` | `c.req.header('upgrade')?.toLowerCase() === 'websocket'` | A request header check, done by the framework helper |
| `WithHeadersTypeId` | const | `not-needed` | Nothing to write | No type-id brands |
| `WithHeadersTypeId` | type | `not-needed` | Nothing to write | No type-id brands |
| `WithHeadersValueTypeId` | const | `not-needed` | Nothing to write | No type-id brands |
| `WithHeadersValueTypeId` | type | `not-needed` | Nothing to write | No type-id brands |
| `WithHeaders` | interface | `platform` | `Response` | A response already is a body together with headers |
| `withHeaders` | interface | `platform` | `{ body: User; headers: { etag: string } }` if you want to pass the pair around before responding | An object type |
| `isWithHeadersValue` | const | `not-needed` | Nothing to write | Nothing to distinguish; you built the value |
| `WithHeaders` | function | `platform` | contract: `oc.route({ method: 'GET', path: '/users/{id}', outputStructure: 'detailed' }).output(z.object({ headers: z.object({ etag: z.string() }), body: User }))` | With `outputStructure: 'detailed'` an oRPC output carries headers and body. In Hono no declaration is needed |
| `withHeaders` | const | `platform` | server: `c.json(user, 200, { etag })`; client: `const etag = res.headers.get('etag')` | Third argument of the response helper; `Headers.get` on the client |
| `isWithHeaders` | const | `not-needed` | Nothing to write; there is no annotation to read back | No schema wrapper to detect |
| `rebuildWithHeaders` | function | `not-needed` | Nothing to write; there is no annotation to read back | Internal helper |
| `encodeToWithHeaders` | interface | `platform` | `(page: Page) => Response` | A function type |
| `encodeToWithHeaders` | function | `platform` | `const toResponse = (p: Page) => Response.json(p.items, { headers: { 'x-next-cursor': p.next ?? '' } })` | Splitting one domain value into body and headers is a function that returns a `Response` |
| `MultipartTypeId` | const | `not-needed` | Nothing to write | No type-id brands |
| `MultipartTypeId` | type | `not-needed` | Nothing to write | No type-id brands |
| `asMultipart` | interface | `platform` | `FormData` | The platform type for a parsed multipart body |
| `asMultipart` | function | `platform` | `const form = await c.req.formData(); const file = form.get('file'); if (!(file instanceof File)) return c.text('file required', 400)` | Buffered multipart is `Request.formData()`. Put `bodyLimit({ maxSize })` in front of it; validate the fields with `sValidator('form', S)` |
| `MultipartStreamTypeId` | const | `not-needed` | Nothing to write | No type-id brands |
| `MultipartStreamTypeId` | type | `not-needed` | Nothing to write | No type-id brands |
| `asMultipartStream` | interface | `platform` | `AsyncIterable<MultipartPart>` | Parts arrive one at a time |
| `asMultipartStream` | function | `out-of-scope` | `for await (const part of parseMultipartRequest(c.req.raw, { maxFileSize: 50 * 1024 * 1024 })) if (part.isFile) await store.put(part.filename, part.bytes)` (`@remix-run/multipart-parser`) | Streaming multipart needs a parser library; the platform only offers the buffered `formData()`. Fastify: `@fastify/multipart` |
| `asJson` | function | `platform` | `c.json(value)` / `await c.req.json()`; custom type: `c.body(JSON.stringify(value), 200, { 'content-type': 'application/vnd.api+json' })` | JSON is the default everywhere |
| `asFormUrlEncoded` | function | `platform` | server: `sValidator('form', Login)`; client: `fetch(url, { method: 'POST', body: new URLSearchParams({ user, pass }) })` | `URLSearchParams` as a body sets the content type itself |
| `asText` | function | `platform` | `c.text('pong')` / `await c.req.text()` | Text helpers of the framework and of `Request` |
| `asUint8Array` | function | `platform` | `c.body(bytes, 200, { 'content-type': 'application/pdf' })` / `new Uint8Array(await c.req.arrayBuffer())` | Bytes in, bytes out |
| `isNoContent` | const | `not-needed` | `res.status === 204 \|\| res.headers.get('content-length') === '0'` | Checked on the response, not on a schema |
| `getWithHeadersAnnotation` | const | `not-needed` | Nothing to write; there is no annotation to read back | Annotation reader |
| `getEncodeToWithHeadersParts` | function | `not-needed` | Nothing to write; there is no annotation to read back | Annotation reader |
| `getPayloadEncoding` | function | `not-needed` | `c.req.header('content-type')` | The request states its own encoding |
| `getResponseEncoding` | function | `not-needed` | `res.headers.get('content-type')` | The response states its own encoding |
| `getStatusSuccess` | function | `not-needed` | `res.status` | Annotation reader; the status is on the response |
| `getStatusSuccessSchema` | function | `not-needed` | `res.status` | Annotation reader |
| `getResponseEncodingSchema` | function | `not-needed` | `res.headers.get('content-type')` | Annotation reader |
| `getStatusError` | function | `not-needed` | `failures[e.name]` in your own mapping record | The mapping is a record you wrote; read it directly |
| `getStatusErrorSchema` | function | `not-needed` | `failures[e.name]` in your own mapping record | Same |

## You already have this

HTTP semantics stored as annotations on schemas, so that the status code of a response is a property of its validator.

**Already in the language or runtime** (`platform`, 33)

- `HttpApiSchema.Encoding` (type) → `type ContentType = 'application/json' | 'application/x-www-form-urlencoded' | 'text/plain' | 'application/octet-stream' | 'multipart/form-data'`
- `HttpApiSchema.PayloadEncoding` (type) → `sValidator('json', S)`, `sValidator('form', S)`, or `await c.req.text()` / `await c.req.arrayBuffer()`
- `HttpApiSchema.ResponseEncoding` (type) → `c.json(x)`, `c.text(s)`, `c.body(bytes, 200, { 'content-type': 'application/octet-stream' })`
- `HttpApiSchema.StatusLiteral` (type) → `type Status = 200 | 201 | 204 | 400 | 404`, or `ContentfulStatusCode` from `hono/utils/http-status`
- `HttpApiSchema.Empty` → `new Response(null, { status: 205 })`
- `HttpApiSchema.NoContent` (interface) → `Response`
- `HttpApiSchema.NoContent` → `c.body(null, 204)`
- `HttpApiSchema.Created` (interface) → `Response`
- `HttpApiSchema.Created` → `c.body(null, 201, { location: '/users/' + id })`
- `HttpApiSchema.Accepted` (interface) → `Response`
- `HttpApiSchema.Accepted` → `c.body(null, 202)`
- `HttpApiSchema.asNoContent` (interface) → `boolean` (or whatever your fallback value is)
- `HttpApiSchema.asNoContent` → `const exists = res.status === 204 ? true : res.status === 404 ? false : fail(new UpstreamStatus({ status: res.status }))`
- `HttpApiSchema.StreamSseMode` (type) → `type Mode = 'events' | 'data'`
- `HttpApiSchema.SseEventFromData` (interface) → `type PriceEvent = { event?: string; id?: string; data: Price }`
- `HttpApiSchema.StreamUint8Array` (interface) → `ReadableStream<Uint8Array>`
- `HttpApiSchema.StreamNdjson` (interface) → `AsyncIterable<Row>`
- `HttpApiSchema.StreamSchema` (type) → `ReadableStream<Uint8Array> | AsyncIterable<T>`
- `HttpApiSchema.StreamUint8Array` → server: `new Response(file.stream(), { headers: { 'content-type': 'application/octet-stream' } })`; client: `for await (const chunk of res.body) …`
- `HttpApiSchema.Upgrade` (interface) → `WebSocket` on the client; the framework's socket context on the server
- `HttpApiSchema.WithHeaders` (interface) → `Response`
- `HttpApiSchema.withHeaders` (interface) → `{ body: User; headers: { etag: string } }` if you want to pass the pair around before responding
- `HttpApiSchema.WithHeaders` → contract: `oc.route({ method: 'GET', path: '/users/{id}', outputStructure: 'detailed' }).output(z.object({ headers: z.object({ etag: z.string() }), body: User }))`
- `HttpApiSchema.withHeaders` → server: `c.json(user, 200, { etag })`; client: `const etag = res.headers.get('etag')`
- `HttpApiSchema.encodeToWithHeaders` (interface) → `(page: Page) => Response`
- `HttpApiSchema.encodeToWithHeaders` → `const toResponse = (p: Page) => Response.json(p.items, { headers: { 'x-next-cursor': p.next ?? '' } })`
- `HttpApiSchema.asMultipart` (interface) → `FormData`
- `HttpApiSchema.asMultipart` → `const form = await c.req.formData(); const file = form.get('file'); if (!(file instanceof File)) return c.text('file required', 400)`
- `HttpApiSchema.asMultipartStream` (interface) → `AsyncIterable<MultipartPart>`
- `HttpApiSchema.asJson` → `c.json(value)` / `await c.req.json()`; custom type: `c.body(JSON.stringify(value), 200, { 'content-type': 'application/vnd.api+json' })`
- `HttpApiSchema.asFormUrlEncoded` → server: `sValidator('form', Login)`; client: `fetch(url, { method: 'POST', body: new URLSearchParams({ user, pass }) })`
- `HttpApiSchema.asText` → `c.text('pong')` / `await c.req.text()`
- `HttpApiSchema.asUint8Array` → `c.body(bytes, 200, { 'content-type': 'application/pdf' })` / `new Uint8Array(await c.req.arrayBuffer())`

**Covered by an open standard** (`standard`, 1)

- `HttpApiSchema.asProblem` (interface) → `type OutOfCreditProblem = Problem & { balance: number }`

**The concept is gone; write this instead** (`not-needed`, 28)

- `HttpApiSchema.WithHeadersAnnotation` (interface) → Nothing to write; there is no annotation to read back
- `HttpApiSchema.isStreamSchema` → Nothing to write; there is no annotation to read back
- `HttpApiSchema.isStreamSse` → `res.headers.get('content-type')?.startsWith('text/event-stream')` if a client must check
- `HttpApiSchema.isStreamUint8Array` → `res.headers.get('content-type') === 'application/octet-stream'` if a client must check
- `HttpApiSchema.isStreamNdjson` → `res.headers.get('content-type') === 'application/x-ndjson'` if a client must check
- `HttpApiSchema.rebuildUpgrade` → Nothing to write; there is no annotation to read back
- `HttpApiSchema.isUpgrade` → `c.req.header('upgrade')?.toLowerCase() === 'websocket'`
- `HttpApiSchema.WithHeadersTypeId` → Nothing to write
- `HttpApiSchema.WithHeadersTypeId` (type) → Nothing to write
- `HttpApiSchema.WithHeadersValueTypeId` → Nothing to write
- `HttpApiSchema.WithHeadersValueTypeId` (type) → Nothing to write
- `HttpApiSchema.isWithHeadersValue` → Nothing to write
- `HttpApiSchema.isWithHeaders` → Nothing to write; there is no annotation to read back
- `HttpApiSchema.rebuildWithHeaders` → Nothing to write; there is no annotation to read back
- `HttpApiSchema.MultipartTypeId` → Nothing to write
- `HttpApiSchema.MultipartTypeId` (type) → Nothing to write
- `HttpApiSchema.MultipartStreamTypeId` → Nothing to write
- `HttpApiSchema.MultipartStreamTypeId` (type) → Nothing to write
- `HttpApiSchema.isNoContent` → `res.status === 204 || res.headers.get('content-length') === '0'`
- `HttpApiSchema.getWithHeadersAnnotation` → Nothing to write; there is no annotation to read back
- `HttpApiSchema.getEncodeToWithHeadersParts` → Nothing to write; there is no annotation to read back
- `HttpApiSchema.getPayloadEncoding` → `c.req.header('content-type')`
- `HttpApiSchema.getResponseEncoding` → `res.headers.get('content-type')`
- `HttpApiSchema.getStatusSuccess` → `res.status`
- `HttpApiSchema.getStatusSuccessSchema` → `res.status`
- `HttpApiSchema.getResponseEncodingSchema` → `res.headers.get('content-type')`
- `HttpApiSchema.getStatusError` → `failures[e.name]` in your own mapping record
- `HttpApiSchema.getStatusErrorSchema` → `failures[e.name]` in your own mapping record

**Not ours to ship; write or use this instead** (`out-of-scope`, 1)

- `HttpApiSchema.asMultipartStream` → `for await (const part of parseMultipartRequest(c.req.raw, { maxFileSize: 50 * 1024 * 1024 })) if (part.isFile) await store.put(part.filename, part.bytes)` (`@remix-run/multipart-parser`)

**Done by a recipe over the framework you already picked** (`out-of-scope`, recipe (Q-P3-18), 4)

- `HttpApiSchema.status` → ok: `c.json(user, 201)` or `oc.route({ method: 'POST', path: '/users', successStatus: 201 })`; failure: `failures: { EmailTaken: 409 }`
- `HttpApiSchema.StreamSse` (interface) → `.output(eventIterator(z.object({ id: z.string(), price: z.number() })))` in an oRPC contract
- `HttpApiSchema.StreamSse` → server: `streamSSE(c, async (s) => { for await (const p of prices(c.req.raw.signal)) await s.writeSSE({ event: 'price', data: JSON.stringify(p) }); })` (`hono/streaming`); client: `res.body.pipeThrough(new TextDecoderStream()).pipeThrough(new EventSourceParserStream())`
- `HttpApiSchema.Upgrade` → `app.get('/ws', upgradeWebSocket((c) => ({ onMessage: (ev, ws) => ws.send(String(ev.data)) })))` with `const { upgradeWebSocket, injectWebSocket } = createNodeWebSocket({ app })` (`@hono/node-ws`)

**Provided or proposed by better-effect, or still open** (2)

- `HttpApiSchema.asProblem` → Q-C21-03. Today: `failures: { OutOfCredit: (e) => Response.json({ type: 'https://example.com/problems/out-of-credit', title: 'Out of credit', status: 403, balance: e.balance }, { status: 403, headers: { 'content-type': 'application/problem+json' } }) }` (`open`)
- `HttpApiSchema.StreamNdjson` → server: `new Response(ReadableStream.from(map(rows, (r) => JSON.stringify(r) + '\n')).pipeThrough(new TextEncoderStream()), { headers: { 'content-type': 'application/x-ndjson' } })`; client: `mapOp(splitLines(res.body.pipeThrough(new TextDecoderStream())), (line) => decode(Row)(JSON.parse(line)))` (`package`)

## Use these instead

`HttpApiSchema.Created`: a schema for nothing, annotated with a number.

- Nothing to install: `Response`, `Headers`, `FormData`, `URLSearchParams`, `ReadableStream`, `TextDecoderStream`, `WebSocket`
- [eventsource-parser](https://www.npmjs.com/package/eventsource-parser): parses a `text/event-stream` body into events (`EventSourceParserStream`). Fits because: a Web `TransformStream`, so it composes with `@better-effect/stream` and stops on abort.
- [@remix-run/multipart-parser](https://www.npmjs.com/package/@remix-run/multipart-parser): streaming multipart parser for Fetch `Request`s with size limits. Fits because: async-iterable parts, no temp files, runs on every runtime.
- [@hono/node-ws](https://www.npmjs.com/package/@hono/node-ws): WebSocket upgrades for Hono on Node. Fits because: keeps the upgrade next to the routes; Bun, Deno and Workers have this built into Hono.

## Notes and gaps

- The design difference: upstream derives transport behaviour from annotations on schemas, so the same schema value behaves differently depending on what was attached to it. Here a validator only validates (Standard Schema), and transport facts are stated at the route.
- Streaming responses run for the life of the connection. The op that feeds them must honour `signal`; the Hono recipe (`airlocks/hono.ts`) passes `c.req.raw.signal`, which aborts when the client disconnects (CC-05 cancellation).
- Upstream declares per-stream payload limits and fails with `HttpApiPayloadTooLarge`; here limits are middleware (`bodyLimit`) or parser options.

---
<!-- file: api/packages/effect/http-api/HttpApiSecurity.md -->

# packages/effect/http-api/HttpApiSecurity → better-effect

Upstream purpose: Values describing how a request is authenticated: HTTP token schemes (bearer or another scheme name), HTTP Basic, and API keys read from a header, query parameter or cookie. Each can carry OpenAPI annotations. The values drive credential decoding on the server and the `securitySchemes` section of the generated document.

Module disposition: standard → OpenAPI Security Scheme Objects as plain data in the generated document, enforced by the framework's auth middleware (`hono/bearer-auth`, `hono/basic-auth`, or a header check)

Package fate: see package summary (`http-api/index`): the `effect/http-api` subpath becomes recipes (the Hono recipe (`airlocks/hono.ts`), the Fastify recipe (`airlocks/fastify.ts`), the oRPC recipes (`airlocks/orpc-server.ts`, `airlocks/orpc-client.ts`)) plus a recipe; there is no `@better-effect/http-api` (DL-05)

## Exports (12)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `HttpApiSecurity` | type | `standard` | `type SecurityScheme = { type: 'http'; scheme: string; bearerFormat?: string } \| { type: 'apiKey'; name: string; in: 'header' \| 'query' \| 'cookie' }` | Or `SecuritySchemeObject` from `openapi3-ts/oas31` |
| `HttpApiSecurity` | namespace | `not-needed` | `type Token = Redacted<string>` | The credential type is whatever your `verifyToken` receives; wrap it with `redacted()` from `@better-effect/config` |
| `Http` | interface | `standard` | `{ type: 'http', scheme: 'bearer' }` | OpenAPI object |
| `ApiKey` | interface | `standard` | `{ type: 'apiKey', name: 'x-api-key', in: 'header' }` | OpenAPI object |
| `Basic` | interface | `standard` | `{ type: 'http', scheme: 'basic' }` | OpenAPI object |
| `Credentials` | interface | `platform` | `type Credentials = { username: string; password: Redacted<string> }` | A record; keep the password wrapped (`redacted`, `@better-effect/config`) |
| `http` | const | `standard` | `components: { securitySchemes: { dpop: { type: 'http', scheme: 'DPoP' } } }` plus `c.req.header('authorization')?.match(/^DPoP (.+)$/i)?.[1]` | Describe it in the document, read it from the header |
| `bearer` | const | `out-of-scope` | `app.use('/api/*', bearerAuth({ verifyToken: (token, c) => sessions.verify(token) }))` plus `{ type: 'http', scheme: 'bearer', bearerFormat: 'JWT' }` in `securitySchemes` | `hono/bearer-auth` answers 401 with the right `WWW-Authenticate` header; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| `apiKey` | const | `out-of-scope` | `const key = c.req.header('x-api-key') ?? getCookie(c, 'api_key') ?? c.req.query('api_key')` in a `createMiddleware` | Three places a key can be; read the one you documented; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| `basic` | const | `out-of-scope` | `app.use('/admin/*', basicAuth({ verifyUser: (username, password, c) => admins.check(username, password) }))` (`hono/basic-auth`) | The framework decodes the base64 pair; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| `annotateMerge` | const | `platform` | `{ ...scheme, description: 'Session token', bearerFormat: 'JWT' }` | Object spread |
| `annotate` | const | `platform` | `{ ...scheme, description: 'Session token' }` | Object spread |

## You already have this

Four constructors for four object literals that OpenAPI already specified.

**Already in the language or runtime** (`platform`, 3)

- `HttpApiSecurity.Credentials` (interface) → `type Credentials = { username: string; password: Redacted<string> }`
- `HttpApiSecurity.annotateMerge` → `{ ...scheme, description: 'Session token', bearerFormat: 'JWT' }`
- `HttpApiSecurity.annotate` → `{ ...scheme, description: 'Session token' }`

**Covered by an open standard** (`standard`, 5)

- `HttpApiSecurity.HttpApiSecurity` (type) → `type SecurityScheme = { type: 'http'; scheme: string; bearerFormat?: string } | { type: 'apiKey'; name: string; in: 'header' | 'query' | 'cookie' }`
- `HttpApiSecurity.Http` (interface) → `{ type: 'http', scheme: 'bearer' }`
- `HttpApiSecurity.ApiKey` (interface) → `{ type: 'apiKey', name: 'x-api-key', in: 'header' }`
- `HttpApiSecurity.Basic` (interface) → `{ type: 'http', scheme: 'basic' }`
- `HttpApiSecurity.http` → `components: { securitySchemes: { dpop: { type: 'http', scheme: 'DPoP' } } }` plus `c.req.header('authorization')?.match(/^DPoP (.+)$/i)?.[1]`

**The concept is gone; write this instead** (`not-needed`, 1)

- `HttpApiSecurity.HttpApiSecurity` (namespace) → `type Token = Redacted<string>`

**Done by a recipe over the framework you already picked** (`out-of-scope`, recipe (Q-P3-18), 3)

- `HttpApiSecurity.bearer` → `app.use('/api/*', bearerAuth({ verifyToken: (token, c) => sessions.verify(token) }))` plus `{ type: 'http', scheme: 'bearer', bearerFormat: 'JWT' }` in `securitySchemes`
- `HttpApiSecurity.apiKey` → `const key = c.req.header('x-api-key') ?? getCookie(c, 'api_key') ?? c.req.query('api_key')` in a `createMiddleware`
- `HttpApiSecurity.basic` → `app.use('/admin/*', basicAuth({ verifyUser: (username, password, c) => admins.check(username, password) }))` (`hono/basic-auth`)

## Use these instead

`HttpApiSecurity.annotateMerge`: object spread, with ceremony.

- Nothing to install: `Headers.get('authorization')` and an object literal for the OpenAPI scheme
- [hono](https://www.npmjs.com/package/hono): `bearerAuth`, `basicAuth`, `jwt` and cookie helpers ship with the framework. Fits because: async verification callbacks, correct 401 responses, no extra dependency.
- [jose](https://www.npmjs.com/package/jose): verify JWTs and fetch JWKS. Fits because: Web Crypto, promise-based, every runtime.
- [@fastify/bearer-auth](https://www.npmjs.com/package/@fastify/bearer-auth): bearer-token plugin for Fastify (`@fastify/basic-auth` for Basic). Fits because: the same job behind the Fastify recipe (`airlocks/fastify.ts`).

## Notes and gaps

- The verified identity is put into the request context by the middleware and passed into ops as an argument. It is not a dependency: deps are long-lived, a user is per request.
- Compare secrets in constant time (`crypto.timingSafeEqual` on equal-length buffers) when checking static API keys.

---
<!-- file: api/packages/effect/http-api/HttpApiSwagger.md -->

# packages/effect/http-api/HttpApiSwagger → better-effect

Upstream purpose: Serves a Swagger UI page for an API at a configurable path (default `/docs`), with the generated OpenAPI document and the UI assets inlined in the HTML.

Module disposition: out-of-scope → `@hono/swagger-ui` or `@fastify/swagger-ui`, pointed at your `/openapi.json`

Package fate: see package summary (`http-api/index`): the `effect/http-api` subpath becomes recipes (the Hono recipe (`airlocks/hono.ts`), the Fastify recipe (`airlocks/fastify.ts`), the oRPC recipes (`airlocks/orpc-server.ts`, `airlocks/orpc-client.ts`)) plus a recipe; there is no `@better-effect/http-api` (DL-05)

## Exports (1)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `layer` | const | `out-of-scope` | `app.get('/docs', swaggerUI({ url: '/openapi.json' }))` (`@hono/swagger-ui`) | One route. Fastify: `await app.register(swaggerUi, { routePrefix: '/docs' })` after `@fastify/swagger` |

## You already have this

Swagger UI, inlined into a library that also schedules fibers.

**Not ours to ship; write or use this instead** (`out-of-scope`, 1)

- `HttpApiSwagger.layer` → `app.get('/docs', swaggerUI({ url: '/openapi.json' }))` (`@hono/swagger-ui`)

## Use these instead

One export, one HTML page, one megabyte of vendored JavaScript.

- [@hono/swagger-ui](https://www.npmjs.com/package/@hono/swagger-ui): Swagger UI as a Hono handler. Fits because: reads any OpenAPI URL; the UI assets stay out of your bundle.
- [@fastify/swagger-ui](https://www.npmjs.com/package/@fastify/swagger-ui): Swagger UI plugin for Fastify. Fits because: pairs with `@fastify/swagger`.
- [swagger-ui-dist](https://www.npmjs.com/package/swagger-ui-dist): the UI assets themselves, for self-hosting. Fits because: static files, no framework needed.

## Notes and gaps

- See `http-api/OpenApi` for producing the document and `http-api/HttpApiScalar` for the other documentation UI.

---
<!-- file: api/packages/effect/http-api/HttpApiTest.md -->

# packages/effect/http-api/HttpApiTest → better-effect

Upstream purpose: Builds an in-memory typed client for selected groups of an API, wired directly to the group implementations without opening a socket, so handlers, middleware and schemas can be exercised in tests.

Module disposition: out-of-scope (recipe: airlocks/orpc-server.ts; Q-P3-18 open: disposition word) → the in-process entry point of the library under the recipe (`createRouterClient(router)` in oRPC, `app.request()` in Hono, `app.inject()` in Fastify) with `fakeDeps` from `@better-effect/test`

Package fate: see package summary (`http-api/index`): the `effect/http-api` subpath becomes recipes (the Hono recipe (`airlocks/hono.ts`), the Fastify recipe (`airlocks/fastify.ts`), the oRPC recipes (`airlocks/orpc-server.ts`, `airlocks/orpc-client.ts`)) plus a recipe; there is no `@better-effect/http-api` (DL-05)

## Exports (1)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `groups` | const | `out-of-scope` | `const client = createRouterClient(router, { context: {} }); expect(await client.users.get({ id: '1' })).toEqual({ id: '1', name: 'Ada' })` | `createRouterClient` from `@orpc/server` calls handlers in process with full validation and middleware. Hono: `const res = await app.request('/users/1')`. Build the router with `deps: () => fakeDeps({ db: { … } })` (`@better-effect/test`); recipe: airlocks/orpc-client.ts (Q-P3-18 open: disposition word) |

## You already have this

A test module for calling your own functions without a network. Functions were already callable.

**Done by a recipe over the framework you already picked** (`out-of-scope`, recipe (Q-P3-18), 1)

- `HttpApiTest.groups` → `const client = createRouterClient(router, { context: {} }); expect(await client.users.get({ id: '1' })).toEqual({ id: '1', name: 'Ada' })`

## Use these instead

`HttpApiTest.groups`: an in-memory client, provided through a layer, for a handler that was a function all along.

- Nothing to install: test the op itself first: `expect(await run(getUser('1'), fakeDeps({ db }))).toEqual({ kind: 'ok', value: user })`
- [@orpc/server](https://www.npmjs.com/package/@orpc/server): `createRouterClient(router, { context })` for in-process calls. Fits because: same types as the remote client, no HTTP involved.
- [hono](https://www.npmjs.com/package/hono): `app.request(path, init)` returns a real `Response` without a server. Fits because: tests the status mapping, headers and validation of the HTTP edge.
- [msw](https://www.npmjs.com/package/msw): intercepts outgoing `fetch` in tests of API clients. Fits because: network-level fakes for the client side; no code changes in the client.

## Notes and gaps

- Most logic is tested at the op level with `fakeDeps` and `fakeClock` (`@better-effect/test`); the HTTP edge needs only a few tests for routing, validation and the `failures` mapping.
- `expectFailure(tag)` from `@better-effect/test` asserts a typed failure of the op; the matching HTTP test asserts the status code.

---
<!-- file: api/packages/effect/http-api/OpenApi.md -->

# packages/effect/http-api/OpenApi → better-effect

Upstream purpose: OpenAPI support for declared APIs: annotation keys for titles, versions, descriptions, licence, servers, operation ids, deprecation, exclusion and free-form overrides or transforms; a generator that turns an API value into an OpenAPI 3.1 document including JSON Schemas, security schemes and stream metadata; and TypeScript types for that document.

Module disposition: standard → the OpenAPI 3.1 standard: document generated from the contract by `@orpc/openapi` (`OpenAPIGenerator`) or from Hono routes by `hono-openapi`; metadata is fields on the route; document types from `openapi3-ts`

Package fate: see package summary (`http-api/index`): the `effect/http-api` subpath becomes recipes (the Hono recipe (`airlocks/hono.ts`), the Fastify recipe (`airlocks/fastify.ts`), the oRPC recipes (`airlocks/orpc-server.ts`, `airlocks/orpc-client.ts`)) plus a recipe; there is no `@better-effect/http-api` (DL-05)

## Exports (40)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Identifier` | class | `standard` | `oc.route({ method: 'GET', path: '/users/{id}', operationId: 'getUser' })` | A field of the route. hono-openapi: `describeRoute({ operationId: 'getUser' })` |
| `Title` | class | `standard` | `generate(contract, { info: { title: 'Billing API', version: '1.4.0' } })` | A field of `info`; a group title is the tag name (`oc.tag('Users')`) |
| `Version` | class | `standard` | `info: { title: 'Billing API', version: '1.4.0' }` | A field of `info` |
| `Description` | class | `standard` | `oc.route({ method: 'GET', path: '/users/{id}', description: 'Returns one user.' })` | A field of the route, of `info`, or of a tag |
| `License` | class | `standard` | `info: { title, version, license: { name: 'Apache-2.0', identifier: 'Apache-2.0' } }` | A field of `info` |
| `ExternalDocs` | class | `standard` | `externalDocs: { url: 'https://docs.example.com/billing' }` | A field of the document, a tag or an operation |
| `Servers` | class | `standard` | `servers: [{ url: 'https://api.example.com/v1' }]` | A field of the document |
| `Format` | class | `standard` | `{ type: 'http', scheme: 'bearer', bearerFormat: 'JWT' }` | A field of the security scheme object |
| `Summary` | class | `standard` | `oc.route({ method: 'GET', path: '/users/{id}', summary: 'Get a user' })` | A field of the route |
| `Deprecated` | class | `standard` | `oc.route({ method: 'GET', path: '/v1/users/{id}', deprecated: true })` | A field of the route |
| `Override` | class | `platform` | `const spec = { ...generated, info: { ...generated.info, 'x-logo': { url: '/logo.svg' } } }` | The document is a JSON object; spread into it |
| `Exclude` | const | `standard` | `describeRoute({ hide: true })` (hono-openapi), or `delete spec.paths['/internal/health']` after generation | Hide at the route or remove from the document |
| `Transform` | class | `platform` | `const publish = (spec: OpenAPIObject): OpenAPIObject => ({ ...spec, servers: [{ url: publicUrl }] })` | A function from document to document, applied after generation |
| `annotations` | const | `standard` | `oc.route({ method: 'GET', path: '/users/{id}', operationId: 'getUser', summary: 'Get a user', tags: ['Users'], deprecated: false })` | All metadata in one options object, no annotation context to build |
| `FromApiOptions` | interface | `standard` | `{ info: { title, version }, servers, security: [{ bearer: [] }], components: { securitySchemes: { bearer: { type: 'http', scheme: 'bearer' } } } }` | The base document you hand to the generator |
| `fromApi` | function | `standard` | `const spec = await new OpenAPIGenerator({ schemaConverters: [new experimental_ValibotToJsonSchemaConverter()] }).generate(contract, { info: { title: 'Billing API', version: '1.4.0' } })` | `OpenAPIGenerator` from `@orpc/openapi`, converter from `@orpc/valibot` (experimental name as published). Code-first: `app.get('/openapi.json', openAPIRouteHandler(app, { documentation: { info } }))` from `hono-openapi` |
| `OpenAPISpec` | interface | `standard` | `import type { OpenAPIObject } from 'openapi3-ts/oas31'` | A type of the OpenAPI 3.1 document, maintained by people whose job is that document |
| `OpenAPISpecInfo` | interface | `standard` | `import type { InfoObject } from 'openapi3-ts/oas31'` | A type of the OpenAPI 3.1 document, maintained by people whose job is that document |
| `OpenAPISpecTag` | interface | `standard` | `import type { TagObject } from 'openapi3-ts/oas31'` | A type of the OpenAPI 3.1 document, maintained by people whose job is that document |
| `OpenAPISpecExternalDocs` | interface | `standard` | `import type { ExternalDocumentationObject } from 'openapi3-ts/oas31'` | A type of the OpenAPI 3.1 document, maintained by people whose job is that document |
| `OpenAPISpecLicense` | interface | `standard` | `import type { LicenseObject } from 'openapi3-ts/oas31'` | A type of the OpenAPI 3.1 document, maintained by people whose job is that document |
| `OpenAPISpecServer` | interface | `standard` | `import type { ServerObject } from 'openapi3-ts/oas31'` | A type of the OpenAPI 3.1 document, maintained by people whose job is that document |
| `OpenAPISpecServerVariable` | interface | `standard` | `import type { ServerVariableObject } from 'openapi3-ts/oas31'` | A type of the OpenAPI 3.1 document, maintained by people whose job is that document |
| `OpenAPISpecPaths` | type | `standard` | `import type { PathsObject } from 'openapi3-ts/oas31'` | A type of the OpenAPI 3.1 document, maintained by people whose job is that document |
| `OpenAPISpecMethodName` | type | `platform` | `type Method = 'get' \| 'put' \| 'post' \| 'delete' \| 'options' \| 'head' \| 'patch' \| 'trace'` | A string union |
| `OpenAPISpecPathItem` | type | `standard` | `import type { PathItemObject } from 'openapi3-ts/oas31'` | A type of the OpenAPI 3.1 document, maintained by people whose job is that document |
| `OpenAPISpecParameter` | interface | `standard` | `import type { ParameterObject } from 'openapi3-ts/oas31'` | A type of the OpenAPI 3.1 document, maintained by people whose job is that document |
| `OpenAPISpecResponses` | type | `standard` | `import type { ResponsesObject } from 'openapi3-ts/oas31'` | A type of the OpenAPI 3.1 document, maintained by people whose job is that document |
| `OpenApiSpecContent` | type | `standard` | `import type { ContentObject } from 'openapi3-ts/oas31'` | A type of the OpenAPI 3.1 document, maintained by people whose job is that document |
| `OpenApiSpecResponse` | interface | `standard` | `import type { ResponseObject } from 'openapi3-ts/oas31'` | A type of the OpenAPI 3.1 document, maintained by people whose job is that document |
| `OpenAPISpecHeader` | type | `standard` | `import type { HeaderObject } from 'openapi3-ts/oas31'` | A type of the OpenAPI 3.1 document, maintained by people whose job is that document |
| `OpenApiSpecMediaType` | interface | `standard` | `import type { MediaTypeObject } from 'openapi3-ts/oas31'` | A type of the OpenAPI 3.1 document, maintained by people whose job is that document |
| `OpenApiSpecEffectStream` | type | `not-needed` | `content: { 'text/event-stream': { schema: toJsonSchema(PriceEvent) } }` or `'application/x-ndjson'` | No vendor extension. A stream is described by its standard media type and the schema of one item |
| `OpenAPISpecRequestBody` | interface | `standard` | `import type { RequestBodyObject } from 'openapi3-ts/oas31'` | A type of the OpenAPI 3.1 document, maintained by people whose job is that document |
| `OpenAPIComponents` | interface | `standard` | `import type { ComponentsObject } from 'openapi3-ts/oas31'` | A type of the OpenAPI 3.1 document, maintained by people whose job is that document |
| `OpenAPIHTTPSecurityScheme` | interface | `standard` | `import type { SecuritySchemeObject } from 'openapi3-ts/oas31'` | A type of the OpenAPI 3.1 document, maintained by people whose job is that document |
| `OpenAPIApiKeySecurityScheme` | interface | `standard` | `import type { SecuritySchemeObject } from 'openapi3-ts/oas31'` | A type of the OpenAPI 3.1 document, maintained by people whose job is that document |
| `OpenAPISecurityScheme` | type | `standard` | `import type { SecuritySchemeObject } from 'openapi3-ts/oas31'` | A type of the OpenAPI 3.1 document, maintained by people whose job is that document |
| `OpenAPISecurityRequirement` | type | `standard` | `import type { SecurityRequirementObject } from 'openapi3-ts/oas31'` | A type of the OpenAPI 3.1 document, maintained by people whose job is that document |
| `OpenAPISpecOperation` | interface | `standard` | `import type { OperationObject } from 'openapi3-ts/oas31'` | A type of the OpenAPI 3.1 document, maintained by people whose job is that document |

## You already have this

Twenty-five hand-written types for a specification that publishes its own.

**Already in the language or runtime** (`platform`, 3)

- `OpenApi.Override` → `const spec = { ...generated, info: { ...generated.info, 'x-logo': { url: '/logo.svg' } } }`
- `OpenApi.Transform` → `const publish = (spec: OpenAPIObject): OpenAPIObject => ({ ...spec, servers: [{ url: publicUrl }] })`
- `OpenApi.OpenAPISpecMethodName` (type) → `type Method = 'get' | 'put' | 'post' | 'delete' | 'options' | 'head' | 'patch' | 'trace'`

**Covered by an open standard** (`standard`, 36)

- `OpenApi.Identifier` → `oc.route({ method: 'GET', path: '/users/{id}', operationId: 'getUser' })`
- `OpenApi.Title` → `generate(contract, { info: { title: 'Billing API', version: '1.4.0' } })`
- `OpenApi.Version` → `info: { title: 'Billing API', version: '1.4.0' }`
- `OpenApi.Description` → `oc.route({ method: 'GET', path: '/users/{id}', description: 'Returns one user.' })`
- `OpenApi.License` → `info: { title, version, license: { name: 'Apache-2.0', identifier: 'Apache-2.0' } }`
- `OpenApi.ExternalDocs` → `externalDocs: { url: 'https://docs.example.com/billing' }`
- `OpenApi.Servers` → `servers: [{ url: 'https://api.example.com/v1' }]`
- `OpenApi.Format` → `{ type: 'http', scheme: 'bearer', bearerFormat: 'JWT' }`
- `OpenApi.Summary` → `oc.route({ method: 'GET', path: '/users/{id}', summary: 'Get a user' })`
- `OpenApi.Deprecated` → `oc.route({ method: 'GET', path: '/v1/users/{id}', deprecated: true })`
- `OpenApi.Exclude` → `describeRoute({ hide: true })` (hono-openapi), or `delete spec.paths['/internal/health']` after generation
- `OpenApi.annotations` → `oc.route({ method: 'GET', path: '/users/{id}', operationId: 'getUser', summary: 'Get a user', tags: ['Users'], deprecated: false })`
- `OpenApi.FromApiOptions` (interface) → `{ info: { title, version }, servers, security: [{ bearer: [] }], components: { securitySchemes: { bearer: { type: 'http', scheme: 'bearer' } } } }`
- `OpenApi.fromApi` → `const spec = await new OpenAPIGenerator({ schemaConverters: [new experimental_ValibotToJsonSchemaConverter()] }).generate(contract, { info: { title: 'Billing API', version: '1.4.0' } })`
- `OpenApi.OpenAPISpec` (interface) → `import type { OpenAPIObject } from 'openapi3-ts/oas31'`
- `OpenApi.OpenAPISpecInfo` (interface) → `import type { InfoObject } from 'openapi3-ts/oas31'`
- `OpenApi.OpenAPISpecTag` (interface) → `import type { TagObject } from 'openapi3-ts/oas31'`
- `OpenApi.OpenAPISpecExternalDocs` (interface) → `import type { ExternalDocumentationObject } from 'openapi3-ts/oas31'`
- `OpenApi.OpenAPISpecLicense` (interface) → `import type { LicenseObject } from 'openapi3-ts/oas31'`
- `OpenApi.OpenAPISpecServer` (interface) → `import type { ServerObject } from 'openapi3-ts/oas31'`
- `OpenApi.OpenAPISpecServerVariable` (interface) → `import type { ServerVariableObject } from 'openapi3-ts/oas31'`
- `OpenApi.OpenAPISpecPaths` (type) → `import type { PathsObject } from 'openapi3-ts/oas31'`
- `OpenApi.OpenAPISpecPathItem` (type) → `import type { PathItemObject } from 'openapi3-ts/oas31'`
- `OpenApi.OpenAPISpecParameter` (interface) → `import type { ParameterObject } from 'openapi3-ts/oas31'`
- `OpenApi.OpenAPISpecResponses` (type) → `import type { ResponsesObject } from 'openapi3-ts/oas31'`
- `OpenApi.OpenApiSpecContent` (type) → `import type { ContentObject } from 'openapi3-ts/oas31'`
- `OpenApi.OpenApiSpecResponse` (interface) → `import type { ResponseObject } from 'openapi3-ts/oas31'`
- `OpenApi.OpenAPISpecHeader` (type) → `import type { HeaderObject } from 'openapi3-ts/oas31'`
- `OpenApi.OpenApiSpecMediaType` (interface) → `import type { MediaTypeObject } from 'openapi3-ts/oas31'`
- `OpenApi.OpenAPISpecRequestBody` (interface) → `import type { RequestBodyObject } from 'openapi3-ts/oas31'`
- `OpenApi.OpenAPIComponents` (interface) → `import type { ComponentsObject } from 'openapi3-ts/oas31'`
- `OpenApi.OpenAPIHTTPSecurityScheme` (interface) → `import type { SecuritySchemeObject } from 'openapi3-ts/oas31'`
- `OpenApi.OpenAPIApiKeySecurityScheme` (interface) → `import type { SecuritySchemeObject } from 'openapi3-ts/oas31'`
- `OpenApi.OpenAPISecurityScheme` (type) → `import type { SecuritySchemeObject } from 'openapi3-ts/oas31'`
- `OpenApi.OpenAPISecurityRequirement` (type) → `import type { SecurityRequirementObject } from 'openapi3-ts/oas31'`
- `OpenApi.OpenAPISpecOperation` (interface) → `import type { OperationObject } from 'openapi3-ts/oas31'`

**The concept is gone; write this instead** (`not-needed`, 1)

- `OpenApi.OpenApiSpecEffectStream` (type) → `content: { 'text/event-stream': { schema: toJsonSchema(PriceEvent) } }` or `'application/x-ndjson'`

## Use these instead

`OpenApi.Transform`: an annotation that holds a function that edits JSON. JSON was editable before.

- [@orpc/openapi](https://www.npmjs.com/package/@orpc/openapi): generates an OpenAPI 3.1 document from a contract or router. Fits because: Standard Schema validators converted to JSON Schema by pluggable converters; output is plain JSON.
- [hono-openapi](https://www.npmjs.com/package/hono-openapi): `describeRoute`, `resolver`, `validator` and `openAPIRouteHandler` for Hono. Fits because: code-first documents from the routes you already have, any Standard Schema validator.
- [openapi3-ts](https://www.npmjs.com/package/openapi3-ts): TypeScript types for OpenAPI 3.0 and 3.1 documents. Fits because: types only at the edge of your code; no runtime coupling.

## Notes and gaps

- JSON Schema generation depends on the validator, because Standard Schema has no structural introspection: `@valibot/to-json-schema` for valibot, `z.toJSONSchema` for zod 4. Whether `@better-effect/schema` offers a common `jsonSchema()` is Q-C11-08; nothing here decides it.
- The reverse direction is tooling, not runtime: `openapi-typescript` or `@hey-api/openapi-ts` generate client types from someone else's document, and `@redocly/cli` lints a document in CI.
- Fastify path: `@fastify/swagger` builds the document from route schemas; the Fastify recipe (`airlocks/fastify.ts`) does not change that.

---
<!-- file: api/packages/effect/http-api/index.md -->

# packages/effect/http-api/index → better-effect

Upstream purpose: Barrel for upstream's declarative HTTP API toolkit: describe an API as a value (groups, endpoints, schemas, errors, security, middleware), implement it on the server, derive a typed client, generate an OpenAPI document, and serve Scalar or Swagger UI pages for it.

Module disposition: out-of-scope (recipe: airlocks/orpc-client.ts; Q-P3-18 open: disposition word) → the oRPC recipes (`airlocks/orpc-server.ts`, `airlocks/orpc-client.ts`) (contract-first) and the Hono recipe (`airlocks/hono.ts`) / the Fastify recipe (`airlocks/fastify.ts`) (code-first) over existing libraries; OpenAPI is the interchange format

Package fate: recipe: no `@better-effect/http-api` package (DL-05). Contract-first APIs use `@orpc/contract` behind the oRPC recipes (`airlocks/orpc-server.ts`, `airlocks/orpc-client.ts`); code-first routes use Hono or Fastify behind the Hono recipe (`airlocks/hono.ts`) / the Fastify recipe (`airlocks/fastify.ts`). Pieces that land in better-effect: failures → `NamedError` (`@better-effect/core`), validation → `decode` and `ParseError` (`@better-effect/schema`), streamed bodies → `@better-effect/stream`, client construction → `@better-effect/wire`, tests → `@better-effect/test`. Documentation UIs (Scalar, Swagger UI) are out of scope. The recipe surface (Q-C21-01), a contract-client lifter (Q-C21-02) and RFC 9457 rendering (Q-C21-03) are open

## Exports (13)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `HttpApi` | namespace-re-export | `out-of-scope` | `export const contract = { users: { get: oc.route({ method: 'GET', path: '/users/{id}' }).input(GetUser).output(User) } }` | See `http-api/HttpApi`; the API is a contract object; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| `HttpApiBuilder` | namespace-re-export | `open` | Q-C21-01. Today (assumed spelling): `os.users.get.handler(opHandler(({ input }) => getUser(input.id), { deps: async () => unwrap(await run(wired)), failures: { UserNotFound: 'NOT_FOUND' } }))` and `app.get('/users/:id', opRoute((c) => getUser(c.req.param('id')), { deps: async () => unwrap(await run(wired)), failures: { UserNotFound: 404 } }))` | G2 lists the Hono, Fastify and oRPC recipes but not their surface. Confirm (a) the names `opHandler` / `opRoute`, (b) that `make` returns an `Op` and the recipe supplies `deps` and the request's `AbortSignal`, (c) that failure-to-status mapping is an exhaustive `failures` record keyed by `name` at the call (number, oRPC code, or `(e) => Response`), not a property of the `NamedError` class, and (d) that defects go to the framework's error handler |
| `HttpApiClient` | namespace-re-export | `out-of-scope` | `const client: ContractRouterClient<typeof contract> = createORPCClient(new OpenAPILink(contract, { url }))`, calls lifted with `airlock` | See `http-api/HttpApiClient`; a lifter helper is Q-C21-02; recipe: airlocks/orpc-client.ts (Q-P3-18 open: disposition word) |
| `HttpApiEndpoint` | namespace-re-export | `out-of-scope` | `oc.route({ method: 'POST', path: '/users' }).input(CreateUser).output(User).errors({ CONFLICT: {} })` | See `http-api/HttpApiEndpoint`; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| `HttpApiError` | namespace-re-export | `core` | `class UserNotFound extends NamedError('UserNotFound')<{ id: string }> {}` plus `failures: { UserNotFound: 404 }` | See `http-api/HttpApiError`; status classes become domain failures |
| `HttpApiGroup` | namespace-re-export | `out-of-scope` | `users: { get, create }` inside the contract | See `http-api/HttpApiGroup`; a group is a nested object; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| `HttpApiMiddleware` | namespace-re-export | `out-of-scope` | `app.use('/api/*', bearerAuth({ verifyToken }))` or `os.use(requireUser)` | See `http-api/HttpApiMiddleware`; middleware is the framework's; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| `HttpApiScalar` | namespace-re-export | `out-of-scope` | `app.get('/docs', Scalar({ url: '/openapi.json' }))` | See `http-api/HttpApiScalar`; a documentation UI is a separate product |
| `HttpApiSchema` | namespace-re-export | `platform` | `c.json(user, 201, { location })`, `new Response(null, { status: 204 })`, `await c.req.formData()` | See `http-api/HttpApiSchema`; transport facts are stated with the Fetch API |
| `HttpApiSecurity` | namespace-re-export | `standard` | `{ type: 'http', scheme: 'bearer' }` in `components.securitySchemes` | See `http-api/HttpApiSecurity`; OpenAPI security scheme objects |
| `HttpApiSwagger` | namespace-re-export | `out-of-scope` | `app.get('/docs', swaggerUI({ url: '/openapi.json' }))` | See `http-api/HttpApiSwagger` |
| `HttpApiTest` | namespace-re-export | `out-of-scope` | `createRouterClient(router, { context: {} })` or `await app.request('/users/1')`, with `fakeDeps` | See `http-api/HttpApiTest`; recipe: airlocks/hono.ts (Q-P3-18 open: disposition word) |
| `OpenApi` | namespace-re-export | `standard` | `await new OpenAPIGenerator({ schemaConverters }).generate(contract, { info })` | See `http-api/OpenApi`; the standard is the product |

## You already have this

Thirteen modules that describe, implement, call, document and test an HTTP API, as long as every part of it is written against one runtime.

**Already in the language or runtime** (`platform`, 1)

- `index.HttpApiSchema` → `c.json(user, 201, { location })`, `new Response(null, { status: 204 })`, `await c.req.formData()`

**Covered by an open standard** (`standard`, 2)

- `index.HttpApiSecurity` → `{ type: 'http', scheme: 'bearer' }` in `components.securitySchemes`
- `index.OpenApi` → `await new OpenAPIGenerator({ schemaConverters }).generate(contract, { info })`

**Not ours to ship; write or use this instead** (`out-of-scope`, 2)

- `index.HttpApiScalar` → `app.get('/docs', Scalar({ url: '/openapi.json' }))`
- `index.HttpApiSwagger` → `app.get('/docs', swaggerUI({ url: '/openapi.json' }))`

**Done by a recipe over the framework you already picked** (`out-of-scope`, recipe (Q-P3-18), 6)

- `index.HttpApi` → `export const contract = { users: { get: oc.route({ method: 'GET', path: '/users/{id}' }).input(GetUser).output(User) } }`
- `index.HttpApiClient` → `const client: ContractRouterClient<typeof contract> = createORPCClient(new OpenAPILink(contract, { url }))`, calls lifted with `airlock`
- `index.HttpApiEndpoint` → `oc.route({ method: 'POST', path: '/users' }).input(CreateUser).output(User).errors({ CONFLICT: {} })`
- `index.HttpApiGroup` → `users: { get, create }` inside the contract
- `index.HttpApiMiddleware` → `app.use('/api/*', bearerAuth({ verifyToken }))` or `os.use(requireUser)`
- `index.HttpApiTest` → `createRouterClient(router, { context: {} })` or `await app.request('/users/1')`, with `fakeDeps`

**Provided or proposed by better-effect, or still open** (2)

- `index.HttpApiBuilder` → Q-C21-01. Today (assumed spelling): `os.users.get.handler(opHandler(({ input }) => getUser(input.id), { deps: async () => unwrap(await run(wired)), failures: { UserNotFound: 'NOT_FOUND' } }))` and `app.get('/users/:id', opRoute((c) => getUser(c.req.param('id')), { deps: async () => unwrap(await run(wired)), failures: { UserNotFound: 404 } }))` (`open`)
- `index.HttpApiError` → `class UserNotFound extends NamedError('UserNotFound')<{ id: string }> {}` plus `failures: { UserNotFound: 404 }` (`core`)

## Use these instead

`effect/http-api`: a web framework that arrives as a dependency of your error handling.

- [@orpc/contract](https://www.npmjs.com/package/@orpc/contract): contract-first API definition shared by server and client. Fits because: Standard Schema validators, typed errors, OpenAPI out; the oRPC recipes (`airlocks/orpc-server.ts`, `airlocks/orpc-client.ts`) runs ops as its handlers.
- [hono](https://www.npmjs.com/package/hono): small Web-standard router for every runtime. Fits because: handlers are async functions over `Request`/`Response`; the Hono recipe (`airlocks/hono.ts`) runs ops as its routes.
- [fastify](https://www.npmjs.com/package/fastify): mature Node server with schema-driven routes and plugins. Fits because: the Node-first choice behind the Fastify recipe (`airlocks/fastify.ts`).

## Notes and gaps

- Open questions raised by this batch: Q-C21-01 recipe surface and failure mapping (`index#HttpApiBuilder`); Q-C21-02 contract-client lifter in the oRPC recipes (`airlocks/orpc-server.ts`, `airlocks/orpc-client.ts`) (`HttpApiClient#make`); Q-C21-03 RFC 9457 problem responder in the HTTP recipes (`HttpApiError#Problem`, `HttpApiSchema#asProblem`, `HttpApiMiddleware#ProblemDetails`, `HttpApiMiddleware#layerProblemDetails`).
- No new proposals (`new-in-be`) in this batch: every capability lands in a G2 package, the platform, a standard, or an existing accepted proposal (N-C08-02 `shield`, N-C08-03 `ErrorOf`, N-C08-05 stream operators, N-C18-01 `splitLines`).
- Coherence with batch C22 (`effect/http`): the generic HTTP server and client map to the same frameworks and to `fetch`; this batch does not assign fates to `HttpClient`, `HttpRouter` or `HttpServer`.
- Minimal end-to-end shape: contract (`@orpc/contract` + validators) → `implement(contract)` with `opHandler` → `OpenAPIHandler` mounted in Hono → `OpenAPIGenerator` for `/openapi.json` → `Scalar` at `/docs` → `createORPCClient(new OpenAPILink(contract, { url }))` on the client.
- Docs page suggestion: 'HTTP APIs: bring a router'.
