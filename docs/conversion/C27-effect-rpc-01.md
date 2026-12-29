# Conversion bundle C27-effect-rpc-01 (effect/rpc (R6 ledger fixes 29 Nov))


---
<!-- file: api/packages/effect/rpc/OpenRpc.md -->

# packages/effect/rpc/OpenRpc → better-effect

Upstream purpose: Generates an OpenRPC 1.3.2 document (the JSON-RPC counterpart of OpenAPI) from an RPC group: one method per procedure with parameter and result descriptors as Draft-07 JSON Schema, shared component schemas, and vendor extensions describing the streaming encoding. Also defines the document model as interfaces and a set of annotations (summary, description, tags, examples, deprecated, external docs, errors) that can be attached per procedure or as group defaults.

Module disposition: standard → the OpenRPC specification as plain data, typed by `@open-rpc/meta-schema` and checked with `@open-rpc/schema-utils-js`, when you publish a JSON-RPC API (Q-C27-02). For the oRPC contract itself the description format is OpenAPI 3.1 via `@orpc/openapi` (C21 `OpenApi`)

Package fate: see package summary (`rpc/index`): the `effect/unstable/rpc` subpath becomes the oRPC recipes (`airlocks/orpc-server.ts`, `airlocks/orpc-client.ts`) over oRPC; there is no `@better-effect/rpc` (DL-05)

## Exports (20)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `OpenRPCSpec` | interface | `standard` | `const doc = { openrpc: '1.3.2', info: { title: 'Users', version: '1.0.0' }, methods: [getUserMethod] } satisfies OpenrpcDocument` | Type from `@open-rpc/meta-schema`, which is generated from the OpenRPC meta-schema itself |
| `OpenRPCInfo` | interface | `standard` | `InfoObject`: `{ title: 'Users', version: '1.0.0', license: { name: 'MIT' } }` | Type from `@open-rpc/meta-schema`, which is generated from the OpenRPC meta-schema itself |
| `OpenRPCServer` | interface | `standard` | `ServerObject`: `{ name: 'prod', url: 'https://api.example.com/jsonrpc' }` | Type from `@open-rpc/meta-schema`, which is generated from the OpenRPC meta-schema itself |
| `OpenRPCExternalDocs` | interface | `standard` | `ExternalDocumentationObject`: `{ url: 'https://docs.example.com/users' }` | Type from `@open-rpc/meta-schema`, which is generated from the OpenRPC meta-schema itself |
| `OpenRPCTag` | interface | `standard` | `TagObject`: `{ name: 'users' }` | Type from `@open-rpc/meta-schema`, which is generated from the OpenRPC meta-schema itself |
| `OpenRPCExample` | interface | `standard` | `ExampleObject`: `{ name: 'id', value: 'u_1' }` | Type from `@open-rpc/meta-schema`, which is generated from the OpenRPC meta-schema itself |
| `OpenRPCExamplePairing` | interface | `standard` | `ExamplePairingObject`: `{ name: 'found', params: [{ name: 'id', value: 'u_1' }], result: { name: 'user', value: { id: 'u_1', name: 'Ada' } } }` | Type from `@open-rpc/meta-schema`, which is generated from the OpenRPC meta-schema itself |
| `OpenRPCError` | interface | `standard` | `ErrorObject`: `{ code: -32004, message: 'User not found' }` | Type from `@open-rpc/meta-schema`, which is generated from the OpenRPC meta-schema itself. The number is whatever your failure-to-code table says |
| `OpenRPCContentDescriptor` | interface | `standard` | `ContentDescriptorObject`: `{ name: 'id', required: true, schema: toJsonSchema(z.string()) }` | `toJsonSchema` from `@valibot/to-json-schema`; a `@better-effect/schema` `jsonSchema()` helper is Q-C11-08 |
| `OpenRPCMethod` | interface | `standard` | `const getUserMethod = { name: 'users.get', paramStructure: 'by-name', params: [idParam], result: { name: 'user', schema: toJsonSchema(User) }, errors: [notFound] } satisfies MethodObject` | Type from `@open-rpc/meta-schema`, which is generated from the OpenRPC meta-schema itself |
| `OpenRPCEffectStream` | interface | `not-needed` | Nothing to write; JSON-RPC has no streaming, so there is no standard field to fill. Streaming procedures are described in OpenAPI as `text/event-stream` responses by `@orpc/openapi` | A vendor extension for a vendor protocol. It leaves with the protocol |
| `Summary` | class | `platform` | `summary: 'Fetch one user'` on the method object; in an oRPC contract `.route({ summary: 'Fetch one user' })` | A property. No annotation service |
| `Description` | class | `platform` | `description: 'Returns 404 for unknown ids.'`; oRPC: `.route({ description })` | A property |
| `Tags` | class | `platform` | `tags: [{ name: 'users' }]`; oRPC: `.route({ tags: ['users'] })` | A property |
| `Examples` | class | `platform` | `examples: [found]` on the method object | A property. In OpenAPI output, examples come from the validator metadata |
| `Deprecated` | class | `platform` | `deprecated: true`; oRPC: `.route({ deprecated: true })` | A property |
| `ExternalDocs` | class | `platform` | `externalDocs: { url: 'https://docs.example.com/users' }` | A property |
| `Errors` | class | `platform` | `errors: [{ code: -32004, message: 'User not found' }]`; in an oRPC contract `.errors({ NOT_FOUND: { message: 'User not found' } })` | A property; the oRPC error map is both the documentation and the type |
| `annotations` | const | `platform` | `const docs = { summary: 'Fetch one user', tags: [{ name: 'users' }], deprecated: false }` then `{ name: 'users.get', ...docs, params, result }` | Object spread is the merge. Group defaults are a second object spread first |
| `fromRpcGroup` | function | `open` | Q-C27-02. Today, for the oRPC contract: `const spec = await new OpenAPIGenerator({ schemaConverters: [converter] }).generate(contract, { info: { title: 'Users', version: '1.0.0' } })` (OpenAPI 3.1). For a JSON-RPC API: the hand-written `OpenrpcDocument` above, checked in a test with `expect(validateOpenRPCDocument(doc)).toBe(true)` | No picked library derives an OpenRPC document from a contract. If Q-C27-02 lands on a recipe (option b), should it include this generator (methods from op names, schemas through the validator's JSON Schema converter, errors from the failure table)? Under the working assumption (recipe) the document is written by hand and validated. Q-C27-02: JSON-RPC 2.0 interop. Upstream can serve the same procedures as JSON-RPC 2.0 (single and batch, over HTTP or newline-delimited streams) and describe them with OpenRPC, which is how its RPC servers talk to language-server style and MCP-style clients. oRPC's own protocol is not JSON-RPC and its standards-facing output is OpenAPI. Candidates: (a) out of scope: a recipe where each `json-rpc-2.0` method runs one op (`server.addMethod(name, async (params) => unwrap(await run(op(params), deps)))`) plus library picks, per the convention for areas without a G2 recipe (C13); (b) a thin a user-owned jsonrpc recipe (DL-05; not listed in recipes-plan.md, name open) (`airlocks/jsonrpc.ts`) that maps ops to methods, failure `name`s to JSON-RPC error codes and a cancel notification to `AbortSignal`, and can emit an OpenRPC document. G2 lists no such recipe. package-or-recipe is a user-owned decision (H1 §6); this file set assumes (a) |

## You already have this

A second API description format, with its own annotation services, for the second wire protocol. The first one was OpenAPI and it is still fine.

**The platform already does it** (`platform`, 8)

- `OpenRpc.Summary` → `summary: 'Fetch one user'` on the method object; in an oRPC contract `.route({ summary: 'Fetch one user' })`
- `OpenRpc.Description` → `description: 'Returns 404 for unknown ids.'`; oRPC: `.route({ description })`
- `OpenRpc.Tags` → `tags: [{ name: 'users' }]`; oRPC: `.route({ tags: ['users'] })`
- `OpenRpc.Examples` → `examples: [found]` on the method object
- `OpenRpc.Deprecated` → `deprecated: true`; oRPC: `.route({ deprecated: true })`
- `OpenRpc.ExternalDocs` → `externalDocs: { url: 'https://docs.example.com/users' }`
- `OpenRpc.Errors` → `errors: [{ code: -32004, message: 'User not found' }]`; in an oRPC contract `.errors({ NOT_FOUND: { message: 'User not found' } })`
- `OpenRpc.annotations` → `const docs = { summary: 'Fetch one user', tags: [{ name: 'users' }], deprecated: false }` then `{ name: 'users.get', ...docs, params, result }`

**A standard already covers it** (`standard`, 10)

- `OpenRpc.OpenRPCSpec` → `const doc = { openrpc: '1.3.2', info: { title: 'Users', version: '1.0.0' }, methods: [getUserMethod] } satisfies OpenrpcDocument`
- `OpenRpc.OpenRPCInfo` → `InfoObject`: `{ title: 'Users', version: '1.0.0', license: { name: 'MIT' } }`
- `OpenRpc.OpenRPCServer` → `ServerObject`: `{ name: 'prod', url: 'https://api.example.com/jsonrpc' }`
- `OpenRpc.OpenRPCExternalDocs` → `ExternalDocumentationObject`: `{ url: 'https://docs.example.com/users' }`
- `OpenRpc.OpenRPCTag` → `TagObject`: `{ name: 'users' }`
- `OpenRpc.OpenRPCExample` → `ExampleObject`: `{ name: 'id', value: 'u_1' }`
- `OpenRpc.OpenRPCExamplePairing` → `ExamplePairingObject`: `{ name: 'found', params: [{ name: 'id', value: 'u_1' }], result: { name: 'user', value: { id: 'u_1', name: 'Ada' } } }`
- `OpenRpc.OpenRPCError` → `ErrorObject`: `{ code: -32004, message: 'User not found' }`
- `OpenRpc.OpenRPCContentDescriptor` → `ContentDescriptorObject`: `{ name: 'id', required: true, schema: toJsonSchema(z.string()) }`
- `OpenRpc.OpenRPCMethod` → `const getUserMethod = { name: 'users.get', paramStructure: 'by-name', params: [idParam], result: { name: 'user', schema: toJsonSchema(User) }, errors: [notFound] } satisfies MethodObject`

**The concept is gone; write this instead** (`not-needed`, 1)

- `OpenRpc.OpenRPCEffectStream` → Nothing to write; JSON-RPC has no streaming, so there is no standard field to fill. Streaming procedures are described in OpenAPI as `text/event-stream` responses by `@orpc/openapi`

**Still open; what you write today** (`open`, 1)

- `OpenRpc.fromRpcGroup` → Q-C27-02. Today, for the oRPC contract: `const spec = await new OpenAPIGenerator({ schemaConverters: [converter] }).generate(contract, { info: { title: 'Users', version: '1.0.0' } })` (OpenAPI 3.1). For a JSON-RPC API: the hand-written `OpenrpcDocument` above, checked in a test with `expect(validateOpenRPCDocument(doc)).toBe(true)`

## Use these instead

`OpenRpc`: eleven interfaces re-declaring a published JSON Schema, and seven services to set its optional fields.

- [@open-rpc/meta-schema](https://www.npmjs.com/package/@open-rpc/meta-schema): TypeScript types for OpenRPC documents (`OpenrpcDocument`, `MethodObject`, …). Fits because: types only; the document is an object literal you can `satisfies`-check
- [@open-rpc/schema-utils-js](https://www.npmjs.com/package/@open-rpc/schema-utils-js): `validateOpenRPCDocument`, `parseOpenRPCDocument`, dereferencing. Fits because: run it in a unit test so the published document stays valid
- [@orpc/openapi](https://www.npmjs.com/package/@orpc/openapi): `OpenAPIGenerator`: OpenAPI 3.1 from the same contract. Fits because: the description format oRPC and the C21 recipes already produce
- [@valibot/to-json-schema](https://www.npmjs.com/package/@valibot/to-json-schema): `toJsonSchema(schema)` for the `schema` fields of a hand-written document. Fits because: derives JSON Schema from the validator you already have; `@better-effect/schema` `jsonSchema()` is Q-C11-08

## Notes and gaps

- Coherence with C21: `http-api/OpenApi` → `standard` (OpenAPI 3.1 generated from the contract by `@orpc/openapi`). OpenRPC is the same idea for JSON-RPC; it only matters if you publish a JSON-RPC endpoint, which is Q-C27-02.
- Upstream documents its streaming protocol through `x-effect-…` extensions with special acknowledgement and interrupt method names. A third-party JSON-RPC client cannot use those without implementing that protocol, so nothing portable is lost by not having them.
- JSON Schema dialect: upstream emits Draft-07 because OpenRPC 1.3 requires it. `toJsonSchema` from `@valibot/to-json-schema` emits Draft-07 by default as well; check the `target` option if your validator library defaults to 2020-12.
- The `validateOpenRPCDocument` result is `true` or an error object; assert on it in a test, not at start-up.
- Open (`fromRpcGroup`): No picked library derives an OpenRPC document from a contract. If Q-C27-02 lands on a recipe (option b), should it include this generator (methods from op names, schemas through the validator's JSON Schema converter, errors from the failure table)? Under the working assumption (recipe) the document is written by hand and validated. Q-C27-02: JSON-RPC 2.0 interop. Upstream can serve the same procedures as JSON-RPC 2.0 (single and batch, over HTTP or newline-delimited streams) and describe them with OpenRPC, which is how its RPC servers talk to language-server style and MCP-style clients. oRPC's own protocol is not JSON-RPC and its standards-facing output is OpenAPI. Candidates: (a) out of scope: a recipe where each `json-rpc-2.0` method runs one op (`server.addMethod(name, async (params) => unwrap(await run(op(params), deps)))`) plus library picks, per the convention for areas without a G2 recipe (C13); (b) a thin a user-owned jsonrpc recipe (DL-05; not listed in recipes-plan.md, name open) (`airlocks/jsonrpc.ts`) that maps ops to methods, failure `name`s to JSON-RPC error codes and a cancel notification to `AbortSignal`, and can emit an OpenRPC document. G2 lists no such recipe. package-or-recipe is a user-owned decision (H1 §6); this file set assumes (a)

---
<!-- file: api/packages/effect/rpc/Rpc.md -->

# packages/effect/rpc/Rpc → better-effect

Upstream purpose: The definition of one remote procedure: a string tag plus schemas for the payload, the success value, the typed error and unexpected defects, with an optional streaming flag, attached middleware, annotations and a tag prefix. Around it sit some thirty type-level extractors (payload, success, error, exit, required services, per-tag lookups), the handler signature a server must implement, a factory for custom procedure constructors, the codec for the result envelope, two annotations (parse options, which side opens spans) and a wrapper that tells the server to run a handler without the concurrency limit or without interruption.

Module disposition: out-of-scope (recipe: airlocks/orpc-client.ts; Q-P3-18 open: disposition word) → one procedure in an `@orpc/contract` contract (`oc.input(…).output(…).errors(…)`), implemented through the oRPC recipes (`airlocks/orpc-server.ts`, `airlocks/orpc-client.ts`) `opHandler` (assumed name, Q-C21-01); types are read off the contract with the library's `Infer…` helpers

Package fate: see package summary (`rpc/index`): the `effect/unstable/rpc` subpath becomes the oRPC recipes (`airlocks/orpc-server.ts`, `airlocks/orpc-client.ts`) over oRPC; there is no `@better-effect/rpc` (DL-05)

## Exports (53)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `isRpc` | const | `not-needed` | Nothing to write; a procedure is an export of your contract module and already has a type. For generic tooling: `isContractProcedure(x)` from `@orpc/contract` | No runtime brand of our own (CC-08 Naming) |
| `DefectSchema` | interface | `not-needed` | Nothing to write on the contract. A defect leaves the server as oRPC's `INTERNAL_SERVER_ERROR` and is reported once: `new RPCHandler(router, { interceptors: [onError((e) => log.error(e))] })` | Defects are bugs, not data (DL-27). They are not given a schema and they are not sent to the client in detail |
| `Rpc` | interface | `out-of-scope` | `export const getUser = oc.input(z.object({ id: z.string() })).output(User).errors({ NOT_FOUND: { data: z.object({ id: z.string() }) } })` (`oc` from `@orpc/contract`) | The procedure name is the property key it is stored under, not a string argument. `.errors()` is the typed error channel; recipe: airlocks/orpc-server.ts (Q-P3-18 open: disposition word) |
| `ServerClient` | class | `out-of-scope` | `handler.upgrade(ws, { context: { connId: crypto.randomUUID(), user } })`; handlers read `context.connId` | Per-connection metadata is the `context` you pass when the connection is accepted. Over HTTP there is no connection identity, only the request; recipe: airlocks/orpc-server.ts (Q-P3-18 open: disposition word) |
| `Handler` | interface | `out-of-scope` | `os.users.get.handler(opHandler(({ input }) => getUser(input.id), { deps: async () => unwrap(await run(app)), failures: { UserNotFound: 'NOT_FOUND' } }))` | `opHandler` is the assumed the oRPC recipes (`airlocks/orpc-server.ts`, `airlocks/orpc-client.ts`) helper (Q-C21-01): it runs the op with the request `AbortSignal` and maps each failure `name` to a contract error; recipe: airlocks/orpc-server.ts (Q-P3-18 open: disposition word) |
| `Any` | interface | `not-needed` | Nothing to write; for generic tooling `AnyContractProcedure` from `@orpc/contract` | An erased type for library authors |
| `AnyWithProps` | interface | `not-needed` | Nothing to write; `AnyContractProcedure` again | Same erased type with more fields visible |
| `Tag` | type | `platform` | `type UserProcs = keyof typeof contract.users // 'get' \| 'create'` | The name is a property key |
| `SuccessSchema` | type | `platform` | `typeof User`, where `export const User = z.object({ id: z.string(), name: z.string() })` | Export the validator from the contract module and refer to it by name |
| `Success` | type | `out-of-scope` | `type GetUserOut = InferContractRouterOutputs<typeof contract>['users']['get']` | From `@orpc/contract`. For the op that implements it: `ValueOf<ReturnType<typeof getUser>>` (N-C08-03); recipe: airlocks/orpc-server.ts (Q-P3-18 open: disposition word) |
| `SuccessEncoded` | type | `standard` | `type UserWire = z.input<typeof User>` (generic spelling: `StandardSchemaV1.InferInput<typeof User>`) | A Standard Schema validator has an input type and an output type. Whether better-effect needs an encode direction at all is Q-C08-11 |
| `SuccessExitSchema` | type | `not-needed` | Nothing to write; the output validator is `User`, and for a streaming procedure it is the item validator inside `eventIterator(Item)` | There is no exit envelope to build a schema for |
| `SuccessExit` | type | `not-needed` | `type GetUserResult = Result<User, UserNotFound \| RpcUnavailable>` | `Result` is the only outcome type (CC-01 Errors) |
| `SuccessChunk` | type | `platform` | `type LogLine = z.output<typeof LogLine>` | The item type of a streaming procedure is the output type of its item validator |
| `ErrorSchema` | type | `out-of-scope` | `.errors({ NOT_FOUND: { data: z.object({ id: z.string() }) }, RATE_LIMITED: { data: z.object({ retryAfterMs: z.number() }) } })` on the procedure, or once on a base builder | The error map is the error schema. Middleware errors are added on the base builder, so they are visible in the contract instead of unioned in behind it; recipe: airlocks/orpc-server.ts (Q-P3-18 open: disposition word) |
| `Error` | type | `out-of-scope` | `type GetUserErr = InferClientErrorUnion<typeof client.users.get>`; on the op side `ErrorOf<ReturnType<typeof getUser>>` (N-C08-03) | `InferClientErrorUnion` comes from `@orpc/client`; recipe: airlocks/orpc-client.ts (Q-P3-18 open: disposition word) |
| `ErrorExitSchema` | type | `not-needed` | Nothing to write; see `ErrorSchema` | No exit envelope |
| `ErrorExit` | type | `not-needed` | `type E = ErrorOf<ReturnType<typeof getUser>>` | The failure union of the op is the whole story |
| `Exit` | type | `not-needed` | `const r = await run(getUser(id), deps); if (r.kind !== 'ok') return toResponse(r.error)` | No `Exit`, no `Cause` (DL-01). To observe defect and abort as values: `settle(op)` returns `{ kind }` |
| `PayloadConstructor` | type | `standard` | `type GetUserIn = z.input<typeof GetUserInput>` | What the caller may pass before defaults and transforms run |
| `Payload` | type | `out-of-scope` | `type GetUserIn = InferContractRouterInputs<typeof contract>['users']['get']` | From `@orpc/contract`; or `z.output<typeof GetUserInput>` for the validated value; recipe: airlocks/orpc-server.ts (Q-P3-18 open: disposition word) |
| `Services` | type | `not-needed` | Nothing to write; a validator is a value and needs no services. What the handler needs is `deps` on the op: `op<{ errors: UserNotFound; deps: { db: Db } }>()` | Schemas with service requirements do not exist in Standard Schema |
| `ServicesClient` | type | `not-needed` | Nothing to write | Same reason |
| `ServicesServer` | type | `not-needed` | Nothing to write | Same reason |
| `Middleware` | type | `not-needed` | Nothing to write; middleware is attached with `os.use(requireUser)` and its effect on the types is the narrowed `context` | No service identifiers to extract |
| `MiddlewareClient` | type | `not-needed` | Nothing to write; the client link is built with its `headers` or `fetch` option, or it is not | No marker requirement on the client. If you forget the auth header you get a 401, which is also quite visible |
| `AddError` | type | `out-of-scope` | `const base = oc.errors({ UNAUTHORIZED: {} }); export const getUser = base.input(…).output(User)` | Errors accumulate along the builder chain; recipe: airlocks/orpc-server.ts (Q-P3-18 open: disposition word) |
| `AddMiddleware` | type | `out-of-scope` | `const authed = os.use(requireUser); authed.users.get.handler(…)` | The type change is the narrowed `context`; recipe: airlocks/orpc-server.ts (Q-P3-18 open: disposition word) |
| `ToHandler` | type | `not-needed` | Nothing to write; `os.router({ … })` does not compile until every procedure has a handler | Completeness is checked on the router object, not through one service per handler |
| `ToHandlerFn` | type | `core` | `const getUser = (id: string) => op<{ errors: UserNotFound; deps: { db: Db } }>('getUser')(async ({ deps, fail }) => (await deps.db.user(id)) ?? fail(new UserNotFound({ id })))` | The implementation is an ordinary op factory. Request metadata (headers, connection) reaches it as arguments chosen in the `opHandler` callback |
| `IsStream` | type | `platform` | `type IsStream<T> = T extends AsyncIterable<unknown> ? true : false` | One conditional type, if you ever need it |
| `ExtractTag` | type | `platform` | `type GetUser = typeof contract.users.get` | Indexed access |
| `ByTag` | type | `platform` | `typeof contract.users` | The contract object is already a record by name |
| `ExtractProvides` | type | `not-needed` | Nothing to write; what middleware adds is the type of `context` in the handler | No provides bookkeeping |
| `ExtractRequires` | type | `not-needed` | Nothing to write; the op declares `deps: { db: Db }` and `wire()` has to supply it | Dependencies are declared on the op (CC-03 Dependencies) |
| `ExcludeProvides` | type | `not-needed` | Nothing to write | No environment subtraction; `deps` is an object you build |
| `ResultFrom` | type | `core` | `Op<User, UserNotFound, { db: Db }>` | The handler result type is the op type. For streaming procedures see `RpcSchema.Stream` (Q-C27-01) |
| `Prefixed` | type | `platform` | `const api = { admin: adminContract, public: publicContract }` | Nesting replaces string prefixes; the path becomes `admin.users.get` |
| `make` | const | `out-of-scope` | `export const contract = { users: { get: oc.input(z.object({ id: z.string() })).output(User).errors({ NOT_FOUND: {} }), watch: oc.input(z.object({ id: z.string() })).output(eventIterator(UserEvent)) } }` | Upstream options map as: `payload` → `.input()`, `success` → `.output()`, `error` → `.errors()`, `stream: true` → `eventIterator()`. `primaryKey` (a de-duplication key for durable transports) has no contract field; use `memo(op, { key })` from `@better-effect/cache` or oRPC's `DedupeRequestsPlugin`; recipe: airlocks/orpc-server.ts (Q-P3-18 open: disposition word) |
| `custom` | const | `platform` | `const paged = <S extends z.ZodMiniType>(item: S) => oc.errors(commonErrors).output(z.object({ items: z.array(item), next: z.optional(z.string()) }))` | A function that returns a builder. No higher-kinded definition object required |
| `Custom` | interface | `not-needed` | Nothing to write; the function above has an inferred type | Type-level plumbing for `custom` |
| `Custom` | namespace | `not-needed` | Nothing to write | Helper types for the plumbing |
| `exitSchema` | const | `not-needed` | Nothing to write; success is validated by `.output()`, each error by its entry in `.errors()` | No envelope codec. The transport frames results itself |
| `ParseOptions` | const | `not-needed` | Options belong to the validator: `z.strictObject({ … })`, or `z.safeParse(User, x, { abortEarly: true })` | No per-procedure parse annotation |
| `TracingEnabled` | const | `standard` | Both sides: `registerInstrumentations({ instrumentations: [new ORPCInstrumentation()] })` (`@orpc/otel`). One op: `withSpan('users.get', getUser(id))` (`@better-effect/opentelemetry`). Neither: do not register | Spans are OpenTelemetry's business (C24). Trace context crosses the wire in the standard `traceparent` header, not in the message body |
| `Wrapper` | interface | `not-needed` | Nothing to write | Upstream needs a wrapper value because a handler returns a description and the server decides how to run it. Here the handler is an async function that already ran |
| `WrapperOr` | type | `not-needed` | Nothing to write | Upstream needs a wrapper value because a handler returns a description and the server decides how to run it. Here the handler is an async function that already ran |
| `isWrapper` | const | `not-needed` | Nothing to write | Nothing to test for |
| `wrap` | const | `not-needed` | Nothing to write; for the uninterruptible half use `shield(op)` | Upstream needs a wrapper value because a handler returns a description and the server decides how to run it. Here the handler is an async function that already ran |
| `unwrap` | const | `not-needed` | Nothing to write | Nothing to unwrap |
| `wrapMap` | const | `not-needed` | Nothing to write | Nothing to map over |
| `fork` | const | `not-needed` | Nothing to write; every request is its own promise and already runs concurrently. To cap instead: `const permits = semaphore(8)` then `await using _ = await permits.acquire()` in a middleware | Upstream runs handlers under a server-wide concurrency limit and `fork` opts one out. oRPC has no such limit to opt out of; `semaphore` is `@better-effect/sync` (assumed shape) |
| `uninterruptible` | const | `core` | `opHandler(({ input }) => shield(settlePayment(input.id)), { deps: async () => unwrap(await run(app)), failures })` | `shield(op)` is N-C08-02: the op finishes even if the client disconnects |

## You already have this

Fifty-three exports to say "a function with an input type, an output type and some errors". TypeScript had a notation for that.

**The platform already does it** (`platform`, 8)

- `Rpc.Tag` → `type UserProcs = keyof typeof contract.users // 'get' | 'create'`
- `Rpc.SuccessSchema` → `typeof User`, where `export const User = z.object({ id: z.string(), name: z.string() })`
- `Rpc.SuccessChunk` → `type LogLine = z.output<typeof LogLine>`
- `Rpc.IsStream` → `type IsStream<T> = T extends AsyncIterable<unknown> ? true : false`
- `Rpc.ExtractTag` → `type GetUser = typeof contract.users.get`
- `Rpc.ByTag` → `typeof contract.users`
- `Rpc.Prefixed` → `const api = { admin: adminContract, public: publicContract }`
- `Rpc.custom` → `const paged = <S extends z.ZodMiniType>(item: S) => oc.errors(commonErrors).output(z.object({ items: z.array(item), next: z.optional(z.string()) }))`

**A standard already covers it** (`standard`, 3)

- `Rpc.SuccessEncoded` → `type UserWire = z.input<typeof User>` (generic spelling: `StandardSchemaV1.InferInput<typeof User>`)
- `Rpc.PayloadConstructor` → `type GetUserIn = z.input<typeof GetUserInput>`
- `Rpc.TracingEnabled` → Both sides: `registerInstrumentations({ instrumentations: [new ORPCInstrumentation()] })` (`@orpc/otel`). One op: `withSpan('users.get', getUser(id))` (`@better-effect/opentelemetry`). Neither: do not register

**The concept is gone; write this instead** (`not-needed`, 29)

- `Rpc.isRpc` → Nothing to write; a procedure is an export of your contract module and already has a type. For generic tooling: `isContractProcedure(x)` from `@orpc/contract`
- `Rpc.DefectSchema` → Nothing to write on the contract. A defect leaves the server as oRPC's `INTERNAL_SERVER_ERROR` and is reported once: `new RPCHandler(router, { interceptors: [onError((e) => log.error(e))] })`
- `Rpc.Any` → Nothing to write; for generic tooling `AnyContractProcedure` from `@orpc/contract`
- `Rpc.AnyWithProps` → Nothing to write; `AnyContractProcedure` again
- `Rpc.SuccessExitSchema` → Nothing to write; the output validator is `User`, and for a streaming procedure it is the item validator inside `eventIterator(Item)`
- `Rpc.SuccessExit` → `type GetUserResult = Result<User, UserNotFound | RpcUnavailable>`
- `Rpc.ErrorExitSchema` → Nothing to write; see `ErrorSchema`
- `Rpc.ErrorExit` → `type E = ErrorOf<ReturnType<typeof getUser>>`
- `Rpc.Exit` → `const r = await run(getUser(id), deps); if (r.kind !== 'ok') return toResponse(r.error)`
- `Rpc.Services` → Nothing to write; a validator is a value and needs no services. What the handler needs is `deps` on the op: `op<{ errors: UserNotFound; deps: { db: Db } }>()`
- `Rpc.ServicesClient` → Nothing to write
- `Rpc.ServicesServer` → Nothing to write
- `Rpc.Middleware` → Nothing to write; middleware is attached with `os.use(requireUser)` and its effect on the types is the narrowed `context`
- `Rpc.MiddlewareClient` → Nothing to write; the client link is built with its `headers` or `fetch` option, or it is not
- `Rpc.ToHandler` → Nothing to write; `os.router({ … })` does not compile until every procedure has a handler
- `Rpc.ExtractProvides` → Nothing to write; what middleware adds is the type of `context` in the handler
- `Rpc.ExtractRequires` → Nothing to write; the op declares `deps: { db: Db }` and `wire()` has to supply it
- `Rpc.ExcludeProvides` → Nothing to write
- `Rpc.Custom (interface)` → Nothing to write; the function above has an inferred type
- `Rpc.Custom (namespace)` → Nothing to write
- `Rpc.exitSchema` → Nothing to write; success is validated by `.output()`, each error by its entry in `.errors()`
- `Rpc.ParseOptions` → Options belong to the validator: `z.strictObject({ … })`, or `z.safeParse(User, x, { abortEarly: true })`
- `Rpc.Wrapper` → Nothing to write
- `Rpc.WrapperOr` → Nothing to write
- `Rpc.isWrapper` → Nothing to write
- `Rpc.wrap` → Nothing to write; for the uninterruptible half use `shield(op)`
- `Rpc.unwrap` → Nothing to write
- `Rpc.wrapMap` → Nothing to write
- `Rpc.fork` → Nothing to write; every request is its own promise and already runs concurrently. To cap instead: `const permits = semaphore(8)` then `await using _ = await permits.acquire()` in a middleware

**Done by a recipe over the library you already picked** (`out-of-scope`, recipe (Q-P3-18), 10)

- `Rpc.Rpc` → `export const getUser = oc.input(z.object({ id: z.string() })).output(User).errors({ NOT_FOUND: { data: z.object({ id: z.string() }) } })` (`oc` from `@orpc/contract`)
- `Rpc.ServerClient` → `handler.upgrade(ws, { context: { connId: crypto.randomUUID(), user } })`; handlers read `context.connId`
- `Rpc.Handler` → `os.users.get.handler(opHandler(({ input }) => getUser(input.id), { deps: async () => unwrap(await run(app)), failures: { UserNotFound: 'NOT_FOUND' } }))`
- `Rpc.Success` → `type GetUserOut = InferContractRouterOutputs<typeof contract>['users']['get']`
- `Rpc.ErrorSchema` → `.errors({ NOT_FOUND: { data: z.object({ id: z.string() }) }, RATE_LIMITED: { data: z.object({ retryAfterMs: z.number() }) } })` on the procedure, or once on a base builder
- `Rpc.Error` → `type GetUserErr = InferClientErrorUnion<typeof client.users.get>`; on the op side `ErrorOf<ReturnType<typeof getUser>>` (N-C08-03)
- `Rpc.Payload` → `type GetUserIn = InferContractRouterInputs<typeof contract>['users']['get']`
- `Rpc.AddError` → `const base = oc.errors({ UNAUTHORIZED: {} }); export const getUser = base.input(…).output(User)`
- `Rpc.AddMiddleware` → `const authed = os.use(requireUser); authed.users.get.handler(…)`
- `Rpc.make` → `export const contract = { users: { get: oc.input(z.object({ id: z.string() })).output(User).errors({ NOT_FOUND: {} }), watch: oc.input(z.object({ id: z.string() })).output(eventIterator(UserEvent)) } }`

**Provided by `@better-effect/core`** (`core`, 3)

- `Rpc.ToHandlerFn` → `const getUser = (id: string) => op<{ errors: UserNotFound; deps: { db: Db } }>('getUser')(async ({ deps, fail }) => (await deps.db.user(id)) ?? fail(new UserNotFound({ id })))`
- `Rpc.ResultFrom` → `Op<User, UserNotFound, { db: Db }>`
- `Rpc.uninterruptible` → `opHandler(({ input }) => shield(settlePayment(input.id)), { deps: async () => unwrap(await run(app)), failures })`

## Use these instead

`Rpc`: a function signature, promoted to a class hierarchy with thirty type extractors. The contract library needs one builder.

- [@orpc/contract](https://www.npmjs.com/package/@orpc/contract): procedure and router contracts from Standard Schema validators (`oc.input().output().errors()`). Fits because: the contract is plain data shared by client and server; any Standard Schema validator works
- [@orpc/server](https://www.npmjs.com/package/@orpc/server): `implement(contract)`, middleware, handlers for fetch, Node, WebSocket and MessagePort. Fits because: handlers are async functions that receive an `AbortSignal`; `opHandler` from the oRPC recipes (`airlocks/orpc-server.ts`, `airlocks/orpc-client.ts`) is one such function
- [valibot](https://www.npmjs.com/package/valibot): the validators in the snippets (`z.object`, `z.string`). Fits because: Standard Schema; swap for Zod or ArkType without touching the contract shape

## Notes and gaps

- The mapping in one line: `Rpc.make(tag, { payload, success, error, stream })` becomes a property in a contract object, `oc.input(…).output(…).errors(…)`, with `eventIterator(Item)` as the output of a streaming procedure. This is the same contract-first shape C21 chose for `http-api`, so one contract can be served as RPC (`RPCHandler`) and as REST/OpenAPI (`OpenAPIHandler`).
- Typed errors: upstream encodes the handler's typed error with the error schema and rebuilds it on the client. Here the op fails with `NamedError` failures, `opHandler` maps each `name` to a contract error code with validated `data`, and the client gets them back as defined errors. The exhaustive `failures` record is part of Q-C21-01; lifting client calls back into ops with typed failures is Q-C21-02.
- Defects: upstream ships a defect schema so that a server crash can be shown to the caller. better-effect keeps defects out of the typed channel (DL-27); the client sees a generic internal error and the detail goes to logs and the active span.
- Gap recorded elsewhere: a streaming handler is not an `Op` (an op returns one `Result`). See `rpc/RpcSchema`, Q-C27-01.
- `primaryKey` exists upstream mainly for cluster and persisted transports (C15/C16: out of scope). Request de-duplication in process is `memo` (`@better-effect/cache`).
- Target docs page: "RPC: bring oRPC" (recipe page), section "Defining procedures (upstream `Rpc.make`)". The "You already have this" list above goes there verbatim.

---
<!-- file: api/packages/effect/rpc/RpcClient.md -->

# packages/effect/rpc/RpcClient → better-effect

Upstream purpose: Turns a group of procedure definitions into a typed client object: one method per procedure that validates and encodes the payload, sends a request through the current client transport, and returns the decoded success, the typed error, or (for streaming procedures) a stream or queue of items; per-call options add headers, a context, or fire-and-forget. The module defines the transport service and its implementations (HTTP with optional request batching, a socket with ping, reconnect and retry settings, a pool of workers), ambient request headers, and hooks that run when a transport connects or disconnects.

Module disposition: out-of-scope (recipe: airlocks/orpc-client.ts; Q-P3-18 open: disposition word) → the oRPC client over the same contract: `createORPCClient(new RPCLink({ url }))` with links for fetch, WebSocket and MessagePort; each call lifted into an op with `airlock` (C21 convention; a generated `clientOps` helper is Q-C21-02)

Package fate: see package summary (`rpc/index`): the `effect/unstable/rpc` subpath becomes the oRPC recipes (`airlocks/orpc-server.ts`, `airlocks/orpc-client.ts`) over oRPC; there is no `@better-effect/rpc` (DL-05)

## Exports (15)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `RpcClient` | type | `out-of-scope` | `type Api = ContractRouterClient<typeof contract>` (`@orpc/contract`) | Derived from the contract by the library. No extra error parameter to thread through; recipe: airlocks/orpc-client.ts (Q-P3-18 open: disposition word) |
| `RpcClient` | namespace | `not-needed` | Nothing to write; the helper types collapse into the client type. Call options are `{ signal, context }`: `client.users.get({ id }, { signal })` | Upstream's `Flat` variant (call by tag string) is `client[group][name](input)` with computed keys. `discard` is `void client.audit.log(entry)` (detached work: Q-C08-04). `asQueue` is unnecessary: a streaming call already returns an async iterator you can pull from |
| `FromGroup` | type | `out-of-scope` | `type UsersApi = ContractRouterClient<typeof contract.users>` | A sub-tree of the contract gives a sub-client type; at runtime it is `client.users`; recipe: airlocks/orpc-client.ts (Q-P3-18 open: disposition word) |
| `makeNoSerialization` | const | `out-of-scope` | `const client = createRouterClient(router, { context: {} })` (`@orpc/server`) | A client with no wire: calls go straight to the handlers. Used for tests and for server-side calls into your own router; recipe: airlocks/orpc-client.ts (Q-P3-18 open: disposition word) |
| `make` | const | `open` | Q-C21-02. Today: `const client: ContractRouterClient<typeof contract> = createORPCClient(new RPCLink({ url: 'https://api.example.com/rpc' })); const getUserRemote = (id: string) => airlock({ classify: toApiFailure })((signal) => client.users.get({ id }, { signal }))` | Same question as C21 `HttpApiClient.make`: should the oRPC recipes (`airlocks/orpc-server.ts`, `airlocks/orpc-client.ts`) ship `clientOps(client)` that lifts every procedure into an `Op` with failures derived from the contract's `.errors()` map, or is `airlock` per call with one app-owned `toApiFailure` the documented way? This batch adds one point for the answer: streaming procedures return an async iterator, so a generated helper must say what it does with them (Q-C27-01). Upstream options: `spanPrefix` / `spanAttributes` / `disableTracing` → `withSpan('rpc.users.get', op)` or `@orpc/otel` (span options: Q-C12-02); `generateRequestId` → not needed; `flatten` → computed property access |
| `CurrentHeaders` | const | `out-of-scope` | `new RPCLink<{ token?: string }>({ url, headers: ({ context }) => (context.token ? { authorization: 'Bearer ' + context.token } : {}) })` | Headers are computed by the link from the per-call client context. No ambient reference; recipe: airlocks/orpc-client.ts (Q-P3-18 open: disposition word) |
| `withHeaders` | const | `out-of-scope` | `await client.users.get({ id }, { context: { token }, signal })` | Per-call values travel in the call options. For a value that every call needs, close over it when building the link; recipe: airlocks/orpc-client.ts (Q-P3-18 open: disposition word) |
| `Protocol` | class | `out-of-scope` | `RPCLink` from `@orpc/client/fetch`, `@orpc/client/websocket` or `@orpc/client/message-port`; a custom one implements `ClientLink`: `{ call(path, input, options): Promise<unknown> }` | The transport is a constructor argument of the client, not a service looked up at call time; recipe: airlocks/orpc-client.ts (Q-P3-18 open: disposition word) |
| `makeProtocolHttp` | const | `out-of-scope` | `new RPCLink({ url, fetch: (req, init) => deps.fetch(req, init), plugins: [new BatchLinkPlugin({ groups: [{ condition: () => true, context: {} }] })] })` | Batching (upstream `batch: { window, maxSize }`) is `BatchLinkPlugin` from `@orpc/client/plugins` with `BatchHandlerPlugin` on the server; it groups calls made in the same tick and has `maxSize`. Without the plugin: one request per call; recipe: airlocks/orpc-client.ts (Q-P3-18 open: disposition word) |
| `layerProtocolHttp` | const | `package` | `wire({ api: ({ fetch }: { fetch: Fetch }) => createORPCClient<Api>(new RPCLink({ url, fetch: (req, init) => fetch(req, init) })) })` | `@better-effect/wire` builds it once. Upstream's `transformClient` is the `fetch` you pass (retrying, instrumented or fake) |
| `makeProtocolSocket` | const | `out-of-scope` | `const ws = new WebSocket('wss://api.example.com/rpc'); const client: Api = createORPCClient(new RPCLink({ websocket: ws }))` (`RPCLink` from `@orpc/client/websocket`) | Reconnect and back-off (upstream `retryTransientErrors`, `retryPolicy`): pass a `partysocket` `WebSocket` (`maxRetries`, `minReconnectionDelay`). Keepalive (upstream `pingInterval`, `pingTimeout`): protocol-level ping/pong, see `RpcMessage.Ping`; recipe: airlocks/orpc-client.ts (Q-P3-18 open: disposition word) |
| `layerProtocolSocket` | const | `package` | `wire({ api: () => createORPCClient<Api>(new RPCLink({ websocket: new ReconnectingWebSocket(url) })) })` (`import { WebSocket as ReconnectingWebSocket } from 'partysocket'`) | Built once by `@better-effect/wire`; close the socket where the app shuts down (page "Resources and cleanup") |
| `makeProtocolWorker` | const | `open` | Q-C10-02. Today, one worker: `const client: Api = createORPCClient(new RPCLink({ port: new Worker(new URL('./worker.ts', import.meta.url)) }))` (`RPCLink` from `@orpc/client/message-port`). Today, a pool for CPU work: `const pool = new Tinypool({ filename: workerUrl, minThreads: 2, maxThreads: 8, idleTimeout: 60_000 }); const out = await pool.run(input, { signal })` | Q-C10-02 (open since C10 `Pool`: ship a `pool` in `@better-effect/sync` or rely on library pools) decides this row too. Concrete sub-question from this batch: for RPC to a pool of worker threads, is the documented way (a) a task pool library (`tinypool` / `piscina`: one exported function per worker file, the pool picks an idle thread, cancellation by `AbortSignal`), which is today's answer; or (b) one oRPC MessagePort link per worker, checked out of a `@better-effect/sync` `pool` (min/max size, idle TTL), which keeps the contract and streaming but needs the pool primitive? The worker area itself (`effect/workers`) is converted in batch C30; this row must agree with it |
| `layerProtocolWorker` | const | `package` | `wire({ thumbs: () => new Tinypool({ filename: workerUrl, maxThreads: 4 }) })`, used as `airlock({ classify: toWorkerFailure })((signal) => deps.thumbs.run(job, { signal }))` | The pool is a dependency built once. Which pool this is depends on Q-C10-02, see `makeProtocolWorker` |
| `ConnectionHooks` | class | `platform` | `ws.addEventListener('open', onConnect); ws.addEventListener('close', onDisconnect)` | The socket has events. For a worker: `worker.on('online', …)` and `worker.on('exit', …)` |

## You already have this

A typed client, a transport service, three transports and an ambient header bag. The call itself is still `await client.users.get({ id })`; it just used to need a scope and a layer first.

**The platform already does it** (`platform`, 1)

- `RpcClient.ConnectionHooks` → `ws.addEventListener('open', onConnect); ws.addEventListener('close', onDisconnect)`

**The concept is gone; write this instead** (`not-needed`, 1)

- `RpcClient.RpcClient (namespace)` → Nothing to write; the helper types collapse into the client type. Call options are `{ signal, context }`: `client.users.get({ id }, { signal })`

**Done by a recipe over the library you already picked** (`out-of-scope`, recipe (Q-P3-18), 8)

- `RpcClient.RpcClient (type)` → `type Api = ContractRouterClient<typeof contract>` (`@orpc/contract`)
- `RpcClient.FromGroup` → `type UsersApi = ContractRouterClient<typeof contract.users>`
- `RpcClient.makeNoSerialization` → `const client = createRouterClient(router, { context: {} })` (`@orpc/server`)
- `RpcClient.CurrentHeaders` → `new RPCLink<{ token?: string }>({ url, headers: ({ context }) => (context.token ? { authorization: 'Bearer ' + context.token } : {}) })`
- `RpcClient.withHeaders` → `await client.users.get({ id }, { context: { token }, signal })`
- `RpcClient.Protocol` → `RPCLink` from `@orpc/client/fetch`, `@orpc/client/websocket` or `@orpc/client/message-port`; a custom one implements `ClientLink`: `{ call(path, input, options): Promise<unknown> }`
- `RpcClient.makeProtocolHttp` → `new RPCLink({ url, fetch: (req, init) => deps.fetch(req, init), plugins: [new BatchLinkPlugin({ groups: [{ condition: () => true, context: {} }] })] })`
- `RpcClient.makeProtocolSocket` → `const ws = new WebSocket('wss://api.example.com/rpc'); const client: Api = createORPCClient(new RPCLink({ websocket: ws }))` (`RPCLink` from `@orpc/client/websocket`)

**Provided by another `@better-effect/*` package** (`package`, 3)

- `RpcClient.layerProtocolHttp` → `wire({ api: ({ fetch }: { fetch: Fetch }) => createORPCClient<Api>(new RPCLink({ url, fetch: (req, init) => fetch(req, init) })) })`
- `RpcClient.layerProtocolSocket` → `wire({ api: () => createORPCClient<Api>(new RPCLink({ websocket: new ReconnectingWebSocket(url) })) })` (`import { WebSocket as ReconnectingWebSocket } from 'partysocket'`)
- `RpcClient.layerProtocolWorker` → `wire({ thumbs: () => new Tinypool({ filename: workerUrl, maxThreads: 4 }) })`, used as `airlock({ classify: toWorkerFailure })((signal) => deps.thumbs.run(job, { signal }))`

**Still open; what you write today** (`open`, 2)

- `RpcClient.make` → Q-C21-02. Today: `const client: ContractRouterClient<typeof contract> = createORPCClient(new RPCLink({ url: 'https://api.example.com/rpc' })); const getUserRemote = (id: string) => airlock({ classify: toApiFailure })((signal) => client.users.get({ id }, { signal }))`
- `RpcClient.makeProtocolWorker` → Q-C10-02. Today, one worker: `const client: Api = createORPCClient(new RPCLink({ port: new Worker(new URL('./worker.ts', import.meta.url)) }))` (`RPCLink` from `@orpc/client/message-port`). Today, a pool for CPU work: `const pool = new Tinypool({ filename: workerUrl, minThreads: 2, maxThreads: 8, idleTimeout: 60_000 }); const out = await pool.run(input, { signal })`

## Use these instead

`RpcClient`: a proxy that sends a request, plus the dependency graph required to obtain one.

- [@orpc/client](https://www.npmjs.com/package/@orpc/client): typed client from the contract; `RPCLink` for fetch, WebSocket and MessagePort; plugins for batching, retry and de-duplication. Fits because: promise API with `AbortSignal` per call; lifting to an op is one `airlock`
- [partysocket](https://www.npmjs.com/package/partysocket): reconnecting `WebSocket` with back-off, for the WebSocket link. Fits because: standard `WebSocket` interface, so it is a drop-in for `new RPCLink({ websocket })`
- [tinypool](https://www.npmjs.com/package/tinypool): worker-thread pool for CPU-bound calls (`piscina` is the larger sibling). Fits because: promise per task and `AbortSignal` cancellation; interim answer for the pooled-worker transport (Q-C10-02)
- [@trpc/server](https://www.npmjs.com/package/@trpc/server): code-first alternative with its own typed client (`@trpc/client`). Fits because: for teams that do not want a contract package; calls are promises all the same

### Recipe: a remote call as an op

```ts reference
import { createORPCClient, isDefinedError } from '@orpc/client';
import { RPCLink } from '@orpc/client/fetch';
import type { ContractRouterClient } from '@orpc/contract';
import { airlock, NamedError } from '@better-effect/core';
import { retry } from '@better-effect/schedule';
import { withSpan } from '@better-effect/opentelemetry';
import { contract } from './contract.ts';

export class UserNotFound extends NamedError('UserNotFound')<{ id: string }> {}
export class RpcUnavailable extends NamedError('RpcUnavailable')<{ cause: unknown }> {}

export type Api = ContractRouterClient<typeof contract>;
export const makeApi = (url: string, fetchImpl: typeof fetch): Api =>
  createORPCClient(new RPCLink({ url, fetch: (req, init) => fetchImpl(req, init) }));

// One mapper for the whole client: contract errors become NamedError failures, the rest is "unavailable".
const toApiFailure = (e: unknown) =>
  isDefinedError(e) && e.code === 'NOT_FOUND' ? new UserNotFound(e.data) : new RpcUnavailable({ cause: e });

export const getUserRemote = (api: Api, id: string) =>
  withSpan('rpc.users.get',
    retry(
      airlock({ classify: toApiFailure })((signal) => api.users.get({ id }, { signal })),
      { times: 3, delay: 200, retryOnError: (e) => e.name === 'RpcUnavailable' },
    ));
```

The client is a dependency like any other: `deps: { api: Api }`, built once in `wire()`. Spelling of `airlock`, `retry` and `withSpan` follows the shared conventions; `toApiFailure` is app-owned until Q-C21-02 is answered.

## Notes and gaps

- Typed failures on the client: the contract's `.errors()` map comes back as defined `ORPCError`s; `toApiFailure` turns them into `NamedError` failures so that the op's declared error union is checked by the compiler like any other op. Deriving that mapper is Q-C21-02.
- Retries: upstream retries inside the socket transport. Here retry is a property of the call, `retry(op, { times, delay, retryIf })` from `@better-effect/schedule`, so it is visible where the call is made and has an attempt limit by construction (CC-06 Retries). For streaming calls that should resume, oRPC's `ClientRetryPlugin` re-subscribes with the last event id.
- Cancellation: every call takes `{ signal }`; `airlock` hands the op's signal to it, so aborting the scope aborts the request and, over WebSocket and MessagePort, tells the server handler (CC-02 Cancellation).
- Request de-duplication and caching are not transport features here: `memo(getUserRemote, { key })` and `batch(loader)` from `@better-effect/cache`, or `DedupeRequestsPlugin` at the link.
- Open rows reuse existing ids: Q-C21-02 (`make`) and Q-C10-02 (`makeProtocolWorker`). No new question was opened in this module.
- Open (`make`): Same question as C21 `HttpApiClient.make`: should the oRPC recipes (`airlocks/orpc-server.ts`, `airlocks/orpc-client.ts`) ship `clientOps(client)` that lifts every procedure into an `Op` with failures derived from the contract's `.errors()` map, or is `airlock` per call with one app-owned `toApiFailure` the documented way? This batch adds one point for the answer: streaming procedures return an async iterator, so a generated helper must say what it does with them (Q-C27-01). Upstream options: `spanPrefix` / `spanAttributes` / `disableTracing` → `withSpan('rpc.users.get', op)` or `@orpc/otel` (span options: Q-C12-02); `generateRequestId` → not needed; `flatten` → computed property access
- Open (`makeProtocolWorker`): Q-C10-02 (open since C10 `Pool`: ship a `pool` in `@better-effect/sync` or rely on library pools) decides this row too. Concrete sub-question from this batch: for RPC to a pool of worker threads, is the documented way (a) a task pool library (`tinypool` / `piscina`: one exported function per worker file, the pool picks an idle thread, cancellation by `AbortSignal`), which is today's answer; or (b) one oRPC MessagePort link per worker, checked out of a `@better-effect/sync` `pool` (min/max size, idle TTL), which keeps the contract and streaming but needs the pool primitive? The worker area itself (`effect/workers`) is converted in batch C30; this row must agree with it

---
<!-- file: api/packages/effect/rpc/RpcClientError.md -->

# packages/effect/rpc/RpcClientError → better-effect

Upstream purpose: The two error classes an RPC client can fail with besides the procedure's own typed errors: a wrapper whose `reason` is a worker, socket or HTTP client error, and a "client defect" for protocol violations and responses that cannot be decoded.

Module disposition: core → app-declared `NamedError` failures in a flat union (`RpcUnavailable | RpcProtocolError`), produced by the one `toApiFailure` mapper given to `airlock` (C21 convention); a response that does not match the contract is a `ParseError` or a defect

Package fate: see package summary (`rpc/index`): the `effect/unstable/rpc` subpath becomes the oRPC recipes (`airlocks/orpc-server.ts`, `airlocks/orpc-client.ts`) over oRPC; there is no `@better-effect/rpc` (DL-05)

## Exports (2)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `RpcClientDefect` | class | `core` | `class RpcProtocolError extends NamedError('RpcProtocolError')<{ cause: unknown }> {}`; or let it be a defect: a server that breaks its own contract is a bug | Which of the two is a per-team call. Misuse and broken invariants are defects by default (DL-27) |
| `RpcClientError` | class | `core` | `const toApiFailure = (e: unknown) => isDefinedError(e) ? fromContractError(e) : new RpcUnavailable({ cause: e })` passed to `airlock({ classify: toApiFailure })((signal) => client.users.get({ id }, { signal }))` | A flat union, no `reason` nesting (C20 convention). Whether a retry is worthwhile is decided in `retry(op, { retryIf })`, not stored on the error |

## You already have this

An error whose only field is another error. Unwrapping is left as an exercise for every caller.

**Provided by `@better-effect/core`** (`core`, 2)

- `RpcClientError.RpcClientDefect` → `class RpcProtocolError extends NamedError('RpcProtocolError')<{ cause: unknown }> {}`; or let it be a defect: a server that breaks its own contract is a bug
- `RpcClientError.RpcClientError` → `const toApiFailure = (e: unknown) => isDefinedError(e) ? fromContractError(e) : new RpcUnavailable({ cause: e })` passed to `airlock({ classify: toApiFailure })((signal) => client.users.get({ id }, { signal }))`

## Use these instead

`RpcClientError`: the transport failed, with extra steps. The client library already throws something you can map in one function.

- [@orpc/client](https://www.npmjs.com/package/@orpc/client): throws `ORPCError` with a `code`, `status` and validated `data`; `isDefinedError(e)` separates contract errors from the rest; `safe()` returns a tuple instead of throwing. Fits because: one mapper turns these into `NamedError` failures; nothing to subclass
- [@orpc/contract](https://www.npmjs.com/package/@orpc/contract): `.errors()` map: the list of failures a procedure can return, shared by both sides. Fits because: the source for typed failures on the client (Q-C21-02)

## Notes and gaps

- Upstream nests three transport error families (worker, socket, HTTP client) inside one class. C22 (`HttpClientError`) settled on flat `NamedError` unions declared by the op; this module follows it: `NetworkError`-style failures stay what they are and the RPC layer adds at most one tag for "the remote side answered nonsense".
- Whether the oRPC recipes (`airlocks/orpc-server.ts`, `airlocks/orpc-client.ts`) derives these failures for you is the open Q-C21-02 (`clientOps(client)`): under that option the transport failure tag would be exported by the recipe instead of declared by the app. Not decided here.
- Typed failures that must survive a process boundary with their class intact are Q-C11-09 (schema-backed `NamedError`). With oRPC the wire form is `{ code, data }` and the class is rebuilt by the mapper, so the question does not block this module.

---
<!-- file: api/packages/effect/rpc/RpcGroup.md -->

# packages/effect/rpc/RpcGroup → better-effect

Upstream purpose: A named-by-tag collection of procedures. Groups can be extended, merged, trimmed, prefixed, annotated and given middleware as a whole; a group turns a record of handler functions into a context or layer (all handlers at once, or one tag at a time), and can hand back a single implemented handler for direct calls. The module also has the types that derive the handler record and its service requirements from the group.

Module disposition: out-of-scope (recipe: airlocks/orpc-client.ts; Q-P3-18 open: disposition word) → a plain nested object of `@orpc/contract` procedures; `implement(contract)` plus `os.router({ … })` with the oRPC recipes (`airlocks/orpc-server.ts`, `airlocks/orpc-client.ts`) `opHandler` for the handlers (assumed name, Q-C21-01)

Package fate: see package summary (`rpc/index`): the `effect/unstable/rpc` subpath becomes the oRPC recipes (`airlocks/orpc-server.ts`, `airlocks/orpc-client.ts`) over oRPC; there is no `@better-effect/rpc` (DL-05)

## Exports (8)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `RpcGroup` | interface | `out-of-scope` | `export const contract = { users: { get: getUser, create: createUser }, billing: billingContract }` | Upstream methods map to object syntax: `add` and `merge` → spread (`{ ...a, ...b }`), `omit` → rest destructuring (`const { remove: _, ...publicUsers } = users`), `prefix` → nest under a key, `middleware` → `os.use(m)` on the implementer, `annotate` → `z.meta()` / `.route()` on the builder; recipe: airlocks/orpc-server.ts (Q-P3-18 open: disposition word) |
| `Any` | interface | `not-needed` | Nothing to write; for generic tooling `AnyContractRouter` from `@orpc/contract` | An erased type for library authors |
| `HandlersFrom` | type | `out-of-scope` | `os.router({ users: { get: os.users.get.handler(…), create: os.users.create.handler(…) } })` | The required shape is the parameter type of `os.router`; it does not compile with a procedure missing; recipe: airlocks/orpc-server.ts (Q-P3-18 open: disposition word) |
| `HandlerFrom` | type | `out-of-scope` | `os.users.get.handler(opHandler(({ input }) => getUser(input.id), { deps: async () => unwrap(await run(app)), failures: { UserNotFound: 'NOT_FOUND' } }))` | One handler is typed by the contract entry it hangs off; recipe: airlocks/orpc-server.ts (Q-P3-18 open: disposition word) |
| `HandlersServices` | type | `not-needed` | Nothing to write; the handlers need what `unwrap(await run(app))` returns, and that is typed by the ops: `deps: () => Deps` | No service union to compute. Dependencies are an object built by `wire()` (CC-03 Dependencies) |
| `HandlerServices` | type | `not-needed` | Nothing to write | Same reason, for one handler |
| `Rpcs` | type | `platform` | `type UserProcs = (typeof contract.users)[keyof typeof contract.users]` | Indexed access on the object type |
| `make` | const | `out-of-scope` | `export const users = { get: getUser, create: createUser }` | Implementing: `const os = implement(contract); export const router = os.router({ … })`. Calling one handler in process (upstream `accessHandler`): `await call(router.users.get, { id }, { context })` from `@orpc/server`, or skip the RPC layer and `run(getUser(id), deps)`; recipe: airlocks/orpc-server.ts (Q-P3-18 open: disposition word) |

## You already have this

A group of procedures with `add`, `merge`, `omit` and `prefix` methods. JavaScript calls this an object, and the methods spread, spread, destructure and nest.

**The platform already does it** (`platform`, 1)

- `RpcGroup.Rpcs` → `type UserProcs = (typeof contract.users)[keyof typeof contract.users]`

**The concept is gone; write this instead** (`not-needed`, 3)

- `RpcGroup.Any` → Nothing to write; for generic tooling `AnyContractRouter` from `@orpc/contract`
- `RpcGroup.HandlersServices` → Nothing to write; the handlers need what `unwrap(await run(app))` returns, and that is typed by the ops: `deps: () => Deps`
- `RpcGroup.HandlerServices` → Nothing to write

**Done by a recipe over the library you already picked** (`out-of-scope`, recipe (Q-P3-18), 4)

- `RpcGroup.RpcGroup` → `export const contract = { users: { get: getUser, create: createUser }, billing: billingContract }`
- `RpcGroup.HandlersFrom` → `os.router({ users: { get: os.users.get.handler(…), create: os.users.create.handler(…) } })`
- `RpcGroup.HandlerFrom` → `os.users.get.handler(opHandler(({ input }) => getUser(input.id), { deps: async () => unwrap(await run(app)), failures: { UserNotFound: 'NOT_FOUND' } }))`
- `RpcGroup.make` → `export const users = { get: getUser, create: createUser }`

## Use these instead

`RpcGroup`: an object literal with a builder API so that it does not look like one.

- [@orpc/contract](https://www.npmjs.com/package/@orpc/contract): contract routers as nested object literals. Fits because: groups are objects, so spread, destructuring and nesting are the whole API
- [@orpc/server](https://www.npmjs.com/package/@orpc/server): `implement(contract)` and `os.router()` with compile-time completeness. Fits because: a missing handler is a type error at the router, which is the guarantee upstream gets from its handler record type
- [@trpc/server](https://www.npmjs.com/package/@trpc/server): code-first alternative when client and server live in one TypeScript repo and no contract package is wanted. Fits because: async resolvers with an `AbortSignal`; an op runs inside one with `run(op, deps, { signal })`

## Notes and gaps

- Upstream offers four ways to supply handlers (`toHandlers`, `toLayer`, `toLayerHandler`, `of`) because handlers are services in a context. Here there is one: the router object. Splitting a large router across files is ordinary module composition; oRPC also supports `lazy(() => import('./billing.ts'))` for code splitting.
- Group-level middleware is `os.use(m)` before the handlers are defined, or `os.users.use(m)` for a sub-tree. See `rpc/RpcMiddleware`.
- `annotateRpcs` (the same annotation on every procedure) is a base builder: `const base = oc.meta({ auth: true })`, then every procedure starts from `base`.
- Coherent with C21 `HttpApiGroup` (a nested object in the contract) and `HttpApiBuilder.group` (`implement(contract)` + `opHandler`).

---
<!-- file: api/packages/effect/rpc/RpcMessage.md -->

# packages/effect/rpc/RpcMessage → better-effect

Upstream purpose: The message vocabulary of the RPC wire protocol, in decoded and transport-encoded forms. Client to server: a request (id, tag, payload, headers, optional trace ids and notification/discard flags), a stream-chunk acknowledgement, an interrupt, end-of-input and a keepalive ping. Server to client: stream chunks, the terminal exit for a request, connection-level defect and protocol-error messages, client-end and pong. Plus branded id types, a schema for all encoded envelopes, constants and a "is this response terminal" predicate.

Module disposition: not-needed → nothing to write: the protocol belongs to the RPC library (oRPC over HTTP, WebSocket or MessagePort). The concepts the envelopes carry map to platform features: `AbortSignal` for interrupt, async iteration for stream flow control, WebSocket ping/pong for keepalive, the `traceparent` header for trace ids

Package fate: see package summary (`rpc/index`): the `effect/unstable/rpc` subpath becomes the oRPC recipes (`airlocks/orpc-server.ts`, `airlocks/orpc-client.ts`) over oRPC; there is no `@better-effect/rpc` (DL-05)

## Exports (34)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `FromClient` | type | `not-needed` | Nothing to write; a client message is a call: `client.users.get({ id }, { signal })` | The envelope is private to the RPC library. Application code never constructs it |
| `FromClientEncoded` | type | `not-needed` | Nothing to write | The envelope is private to the RPC library. Application code never constructs it |
| `RequestId` | type | `not-needed` | Nothing to write. For log correlation use the trace: `trace.getActiveSpan()?.spanContext().traceId` | Matching responses to requests is internal to the link. Correlation across services is what a trace id is for |
| `RequestId` | const | `not-needed` | Nothing to write; if you want your own id: `crypto.randomUUID()` in a header | No branded id constructor |
| `RequestEncoded` | interface | `not-needed` | Nothing to write; over HTTP this is the `Request`: URL path = procedure, body = input, headers = headers | The envelope is private to the RPC library. Application code never constructs it |
| `Request` | interface | `not-needed` | Inside a handler: `({ input, context, path, signal })` | The decoded request is the handler's argument object |
| `Ack` | interface | `platform` | `for await (const item of stream) { await render(item) }` | Flow control by acknowledgement is what pull-based iteration does: the producer advances when the consumer asks for the next item |
| `Interrupt` | interface | `platform` | `const ac = new AbortController(); client.users.watch({ id }, { signal: ac.signal }); ac.abort()` | The link forwards the abort and the handler's `signal` fires (CC-02 Cancellation). Inside ops this is the `signal` every op already receives |
| `AckEncoded` | interface | `not-needed` | Nothing to write | The envelope is private to the RPC library. Application code never constructs it |
| `InterruptEncoded` | interface | `not-needed` | Nothing to write | The envelope is private to the RPC library. Application code never constructs it |
| `Eof` | interface | `platform` | `ws.close()`; over stdio the `end` event of `process.stdin` | End of input is the transport closing |
| `Ping` | interface | `platform` | `ws.ping()` on an interval with `ws.on('pong', markAlive)` (`ws` package); browsers answer protocol-level pings on their own | WebSocket has ping and pong frames. Over HTTP there is nothing to keep alive; SSE streams use comment lines, which oRPC sends for you |
| `constEof` | const | `not-needed` | Nothing to write | A constant for a message you do not send |
| `constPing` | const | `not-needed` | Nothing to write | A constant for a message you do not send |
| `FromServer` | type | `not-needed` | Nothing to write; a server message is a return value, a yielded item or a thrown contract error | The envelope is private to the RPC library. Application code never constructs it |
| `FromServerEncoded` | type | `not-needed` | Nothing to write | The envelope is private to the RPC library. Application code never constructs it |
| `ResponseIdTypeId` | const | `not-needed` | Nothing to write | No brand keys (CC-08 Naming) |
| `ResponseIdTypeId` | type | `not-needed` | Nothing to write | No brand keys |
| `ResponseId` | type | `not-needed` | Nothing to write | Internal sequence number |
| `ResponseChunkEncoded` | interface | `not-needed` | Nothing to write | The envelope is private to the RPC library. Application code never constructs it |
| `ResponseChunk` | interface | `platform` | `yield item` in the handler; on the client, the value of each `for await` step | A chunk is one iteration result. Batching several items per frame is `batch(stream, { size, maxWait })` from `@better-effect/stream` if you want it |
| `ExitEncoded` | type | `not-needed` | Nothing to write; success is the response body, a contract error is `{ code, data }` with its HTTP status | No serialized cause tree (DL-01: no `Cause`) |
| `ResponseExitEncoded` | interface | `not-needed` | Nothing to write | The envelope is private to the RPC library. Application code never constructs it |
| `ClientProtocolError` | interface | `core` | `new RpcUnavailable({ cause })` from the `toApiFailure` mapper | A transport failure fails the calls that were in flight; each lifted call maps it to a `NamedError` failure (see `rpc/RpcClientError`) |
| `ResponseExit` | interface | `core` | `const r = await run(getUserRemote(id), deps) // Result<User, UserNotFound \| RpcUnavailable>` | The terminal outcome of a call is the `Result` of the op that made it |
| `ResponseDefectEncoded` | interface | `not-needed` | Nothing to write; an unexpected server error is an `INTERNAL_SERVER_ERROR` response | Defect detail stays on the server (DL-27) |
| `ResponseExitDieEncoded` | const | `not-needed` | Nothing to write; throw, and the handler answers 500 | No hand-built defect envelopes |
| `ResponseDefectEncoded` | const | `not-needed` | Nothing to write | Same |
| `ResponseDefect` | interface | `not-needed` | On the client it surfaces as a non-defined `ORPCError`, which the mapper turns into `RpcUnavailable` or rethrows as a defect | Per-team choice, see `rpc/RpcClientError` |
| `ClientEnd` | interface | `platform` | `ws.addEventListener('close', () => cleanup(connId))` | The platform event for a connection ending |
| `Pong` | interface | `platform` | `ws.on('pong', markAlive)` | See `Ping` |
| `EncodedSchema` | const | `not-needed` | Nothing to write; inputs and outputs are validated by the contract, the envelope by the library | Validating someone else's wire format is their unit test |
| `constPong` | const | `not-needed` | Nothing to write | A constant for a message you do not send |
| `isTerminalResponse` | const | `not-needed` | Nothing to write; a call is over when its promise settles or its iterator returns `{ done: true }` | The language already distinguishes "more to come" from "finished" |

## You already have this

Thirty-four exports documenting a private wire protocol, each one in a decoded and an encoded edition. HTTP has been carrying requests and responses for a while now.

**The platform already does it** (`platform`, 7)

- `RpcMessage.Ack` → `for await (const item of stream) { await render(item) }`
- `RpcMessage.Interrupt` → `const ac = new AbortController(); client.users.watch({ id }, { signal: ac.signal }); ac.abort()`
- `RpcMessage.Eof` → `ws.close()`; over stdio the `end` event of `process.stdin`
- `RpcMessage.Ping` → `ws.ping()` on an interval with `ws.on('pong', markAlive)` (`ws` package); browsers answer protocol-level pings on their own
- `RpcMessage.ResponseChunk` → `yield item` in the handler; on the client, the value of each `for await` step
- `RpcMessage.ClientEnd` → `ws.addEventListener('close', () => cleanup(connId))`
- `RpcMessage.Pong` → `ws.on('pong', markAlive)`

**The concept is gone; write this instead** (`not-needed`, 25)

- `RpcMessage.FromClient` → Nothing to write; a client message is a call: `client.users.get({ id }, { signal })`
- `RpcMessage.FromClientEncoded` → Nothing to write
- `RpcMessage.RequestId (type)` → Nothing to write. For log correlation use the trace: `trace.getActiveSpan()?.spanContext().traceId`
- `RpcMessage.RequestId (const)` → Nothing to write; if you want your own id: `crypto.randomUUID()` in a header
- `RpcMessage.RequestEncoded` → Nothing to write; over HTTP this is the `Request`: URL path = procedure, body = input, headers = headers
- `RpcMessage.Request` → Inside a handler: `({ input, context, path, signal })`
- `RpcMessage.AckEncoded` → Nothing to write
- `RpcMessage.InterruptEncoded` → Nothing to write
- `RpcMessage.constEof` → Nothing to write
- `RpcMessage.constPing` → Nothing to write
- `RpcMessage.FromServer` → Nothing to write; a server message is a return value, a yielded item or a thrown contract error
- `RpcMessage.FromServerEncoded` → Nothing to write
- `RpcMessage.ResponseIdTypeId (const)` → Nothing to write
- `RpcMessage.ResponseIdTypeId (type)` → Nothing to write
- `RpcMessage.ResponseId` → Nothing to write
- `RpcMessage.ResponseChunkEncoded` → Nothing to write
- `RpcMessage.ExitEncoded` → Nothing to write; success is the response body, a contract error is `{ code, data }` with its HTTP status
- `RpcMessage.ResponseExitEncoded` → Nothing to write
- `RpcMessage.ResponseDefectEncoded (interface)` → Nothing to write; an unexpected server error is an `INTERNAL_SERVER_ERROR` response
- `RpcMessage.ResponseExitDieEncoded` → Nothing to write; throw, and the handler answers 500
- `RpcMessage.ResponseDefectEncoded (const)` → Nothing to write
- `RpcMessage.ResponseDefect` → On the client it surfaces as a non-defined `ORPCError`, which the mapper turns into `RpcUnavailable` or rethrows as a defect
- `RpcMessage.EncodedSchema` → Nothing to write; inputs and outputs are validated by the contract, the envelope by the library
- `RpcMessage.constPong` → Nothing to write
- `RpcMessage.isTerminalResponse` → Nothing to write; a call is over when its promise settles or its iterator returns `{ done: true }`

**Provided by `@better-effect/core`** (`core`, 2)

- `RpcMessage.ClientProtocolError` → `new RpcUnavailable({ cause })` from the `toApiFailure` mapper
- `RpcMessage.ResponseExit` → `const r = await run(getUserRemote(id), deps) // Result<User, UserNotFound | RpcUnavailable>`

## Use these instead

`RpcMessage`: the packet format, exported in case you want to hand-assemble packets. The picks keep theirs to themselves.

- [@orpc/server](https://www.npmjs.com/package/@orpc/server): owns the wire protocol for fetch, WebSocket and MessagePort transports. Fits because: you see inputs, outputs, errors and an `AbortSignal`; no envelopes
- [@opentelemetry/api](https://www.npmjs.com/package/@opentelemetry/api): trace context propagation (`propagation.inject` / `extract`) instead of trace ids in the message body. Fits because: the W3C `traceparent` header is the standard carrier (C22 `HttpTraceContext`, C24)
- [partysocket](https://www.npmjs.com/package/partysocket): reconnecting WebSocket with the standard interface, for long-lived RPC connections. Fits because: a drop-in `WebSocket`, so `new RPCLink({ websocket })` takes it unchanged

## Notes and gaps

- Nothing in this module becomes better-effect API. It is listed in full so that someone porting a custom upstream transport can see where each message kind went: request/exit → call and result; chunk/ack → async iteration; interrupt → `AbortSignal`; ping/pong/eof/client-end → transport events; trace ids → `traceparent`; defect → HTTP 500.
- Notifications and `discard` (upstream: send a request and do not wait for a result): `void client.audit.log(entry).catch(report)`, or keep it inside the scope with `group.spawn(logRemote(entry))`. Whether detached work is allowed outside a scope is the already-open Q-C08-04.
- Trace propagation: upstream copies trace id, span id and sampled flag into every request envelope. With HTTP transports the OpenTelemetry HTTP/undici instrumentation injects `traceparent`; for WebSocket and MessagePort transports use `@orpc/otel` or inject into a header/metadata field yourself with `propagation.inject(context.active(), carrier)`.

---
<!-- file: api/packages/effect/rpc/RpcMiddleware.md -->

# packages/effect/rpc/RpcMiddleware → better-effect

Upstream purpose: Middleware for procedures. A middleware is declared as a service class with an id, an optional error schema, the services it provides to handlers, the services it requires, and a flag saying that clients must install a matching client-side half. The server half wraps the handler effect and sees the payload, headers, client and procedure; the client half wraps the outgoing request. The rest of the module is type-level access to those declared parts and a layer constructor for the client half.

Module disposition: out-of-scope (recipe: airlocks/orpc-client.ts; Q-P3-18 open: disposition word) → `os.middleware(…)` from `@orpc/server` on the server (what it "provides" is the narrowed `context`); on the client the link's `headers`, `interceptors` or `fetch` option. Ops receive what middleware established as arguments or through `deps` (Q-C21-01)

Package fate: see package summary (`rpc/index`): the `effect/unstable/rpc` subpath becomes the oRPC recipes (`airlocks/orpc-server.ts`, `airlocks/orpc-client.ts`) over oRPC; there is no `@better-effect/rpc` (DL-05)

## Exports (20)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `TypeId` | type | `not-needed` | Nothing to write | No brand keys (CC-08 Naming) |
| `TypeId` | const | `not-needed` | Nothing to write | No brand keys |
| `RpcMiddleware` | interface | `out-of-scope` | `const timing = os.middleware(async ({ path, next }) => { const t = performance.now(); try { return await next() } finally { log.info(path.join('.'), performance.now() - t) } })` | The server-side shape. `next()` runs the rest of the chain; its options are `{ context, path, procedure, signal, errors }` plus the input as second argument; recipe: airlocks/orpc-server.ts (Q-P3-18 open: disposition word) |
| `SuccessValue` | interface | `not-needed` | `return next()` | Upstream uses an opaque marker so a middleware cannot invent a result. Here the return type of `next` does that job |
| `RpcMiddlewareClient` | interface | `out-of-scope` | `new RPCLink({ url, interceptors: [async (o) => { const t = performance.now(); try { return await o.next() } finally { metrics.record(o.path.join('.'), performance.now() - t) } }] })` | For headers alone use the `headers` option; for transport policy wrap `fetch`; recipe: airlocks/orpc-client.ts (Q-P3-18 open: disposition word) |
| `ForClient` | interface | `not-needed` | Nothing to write; build the link with the option, or do not | No marker requirement that a client layer must satisfy |
| `Any` | interface | `not-needed` | Nothing to write; for generic tooling `AnyMiddleware` from `@orpc/server` | Erased type for library authors |
| `AnyId` | interface | `not-needed` | Nothing to write | A phantom carrier for four type parameters |
| `ServiceClass` | interface | `not-needed` | Nothing to write; a middleware is a `const` | No class-expression services (C-07) |
| `Provides` | type | `platform` | `type Authed = { user: User }`, the `context` type after `.use(requireUser)` | Written once as a type, inferred everywhere else |
| `Requires` | type | `platform` | `const requireUser = (deps: { sessions: Sessions }) => os.middleware(async ({ context, next }) => { … })` | What a middleware needs is the parameter of the function that creates it |
| `ApplyServices` | type | `not-needed` | Nothing to write | No environment arithmetic; `context` is an object type |
| `ErrorSchema` | type | `out-of-scope` | `const base = os.errors({ UNAUTHORIZED: {}, RATE_LIMITED: { data: z.object({ retryAfterMs: z.number() }) } })` | Errors a middleware may raise are declared on the builder it is created from, so they show up in every procedure built on it; recipe: airlocks/orpc-server.ts (Q-P3-18 open: disposition word) |
| `Error` | type | `out-of-scope` | `throw errors.RATE_LIMITED({ data: { retryAfterMs: 1500 } })` inside the middleware | `errors` is the typed constructor map passed to the middleware; recipe: airlocks/orpc-server.ts (Q-P3-18 open: disposition word) |
| `ErrorServicesEncode` | type | `not-needed` | Nothing to write | Validators need no services |
| `ErrorServicesDecode` | type | `not-needed` | Nothing to write | Validators need no services |
| `AnyService` | interface | `not-needed` | Nothing to write | Erased service key |
| `AnyServiceWithProps` | interface | `not-needed` | Nothing to write | Erased service key |
| `Service` | const | `out-of-scope` | `export const requireUser = base.middleware(async ({ context, next, errors }) => { const user = await sessions.verify(context.headers.get('authorization')); if (!user) throw errors.UNAUTHORIZED(); return next({ context: { user } }) })`, then `os.use(requireUser).users.me.handler(opHandler(({ context }) => loadProfile(context.user.id), { deps: async () => unwrap(await run(app)), failures }))` | Declaration and implementation in one value. The provided `user` reaches the op as an argument; passing it through `deps` instead is part of Q-C21-01 (b); recipe: airlocks/orpc-server.ts (Q-P3-18 open: disposition word) |
| `layerClient` | const | `package` | `wire({ api: ({ auth }: { auth: Auth }) => createORPCClient<ContractRouterClient<typeof contract>>(new RPCLink({ url, headers: async () => ({ authorization: 'Bearer ' + (await auth.token()) }) })) })` | `@better-effect/wire` builds the client once with its header source. No layer and no pairing with a server-side id |

## You already have this

A middleware is a function that calls `next`. Upstream agrees, eventually, after a service class, a type id, three phantom fields and a client-side twin.

**The platform already does it** (`platform`, 2)

- `RpcMiddleware.Provides` → `type Authed = { user: User }`, the `context` type after `.use(requireUser)`
- `RpcMiddleware.Requires` → `const requireUser = (deps: { sessions: Sessions }) => os.middleware(async ({ context, next }) => { … })`

**The concept is gone; write this instead** (`not-needed`, 12)

- `RpcMiddleware.TypeId (type)` → Nothing to write
- `RpcMiddleware.TypeId (const)` → Nothing to write
- `RpcMiddleware.SuccessValue` → `return next()`
- `RpcMiddleware.ForClient` → Nothing to write; build the link with the option, or do not
- `RpcMiddleware.Any` → Nothing to write; for generic tooling `AnyMiddleware` from `@orpc/server`
- `RpcMiddleware.AnyId` → Nothing to write
- `RpcMiddleware.ServiceClass` → Nothing to write; a middleware is a `const`
- `RpcMiddleware.ApplyServices` → Nothing to write
- `RpcMiddleware.ErrorServicesEncode` → Nothing to write
- `RpcMiddleware.ErrorServicesDecode` → Nothing to write
- `RpcMiddleware.AnyService` → Nothing to write
- `RpcMiddleware.AnyServiceWithProps` → Nothing to write

**Done by a recipe over the library you already picked** (`out-of-scope`, recipe (Q-P3-18), 5)

- `RpcMiddleware.RpcMiddleware` → `const timing = os.middleware(async ({ path, next }) => { const t = performance.now(); try { return await next() } finally { log.info(path.join('.'), performance.now() - t) } })`
- `RpcMiddleware.RpcMiddlewareClient` → `new RPCLink({ url, interceptors: [async (o) => { const t = performance.now(); try { return await o.next() } finally { metrics.record(o.path.join('.'), performance.now() - t) } }] })`
- `RpcMiddleware.ErrorSchema` → `const base = os.errors({ UNAUTHORIZED: {}, RATE_LIMITED: { data: z.object({ retryAfterMs: z.number() }) } })`
- `RpcMiddleware.Error` → `throw errors.RATE_LIMITED({ data: { retryAfterMs: 1500 } })` inside the middleware
- `RpcMiddleware.Service` → `export const requireUser = base.middleware(async ({ context, next, errors }) => { const user = await sessions.verify(context.headers.get('authorization')); if (!user) throw errors.UNAUTHORIZED(); return next({ context: { user } }) })`, then `os.use(requireUser).users.me.handler(opHandler(({ context }) => loadProfile(context.user.id), { deps: async () => unwrap(await run(app)), failures }))`

**Provided by another `@better-effect/*` package** (`package`, 1)

- `RpcMiddleware.layerClient` → `wire({ api: ({ auth }: { auth: Auth }) => createORPCClient<ContractRouterClient<typeof contract>>(new RPCLink({ url, headers: async () => ({ authorization: 'Bearer ' + (await auth.token()) }) })) })`

## Use these instead

`RpcMiddleware`: `(options, next) => next()` with a declaration ceremony. The server library already has the function.

- [@orpc/server](https://www.npmjs.com/package/@orpc/server): `os.middleware(({ context, next, errors }) => …)`, `.use()`, typed context narrowing, lifecycle helpers (`onStart`, `onError`). Fits because: an async function with the request `AbortSignal`; an op runs inside it with `run(op, deps, { signal })`
- [@orpc/client](https://www.npmjs.com/package/@orpc/client): link options `headers`, `interceptors`, `fetch`, and plugins (retry, batching, de-duplication). Fits because: client middleware as plain functions; `fetch` can be the one from `deps`
- [hono](https://www.npmjs.com/package/hono): HTTP-level middleware (CORS, compression, auth) in front of the RPC handler. Fits because: same split as C21: transport concerns stay in the framework

## Notes and gaps

- Same shape as C21 `HttpApiMiddleware`: server middleware belongs to the library under the recipe, client middleware is a link option or a wrapped `fetch`.
- Calling an op from a middleware (for example a rate-limit check that has typed failures): `const r = await run(checkQuota(context.user.id), deps, { signal }); if (r.kind !== 'ok') throw errors.RATE_LIMITED({ data: { retryAfterMs: r.error.retryAfterMs } }); return next()`. Whether the oRPC recipes (`airlocks/orpc-server.ts`, `airlocks/orpc-client.ts`) wraps this pattern (an `opMiddleware`) belongs to the open recipe surface, Q-C21-01; no new question is opened.
- Upstream's `requiredForClient` makes the compiler insist that a client installs the matching half. There is no equivalent check; the server answering `UNAUTHORIZED` is the feedback. Recorded as a known difference.
- Wrapping the handler (upstream middleware receives the handler effect and may retry it, time it out or run it in a transaction): in oRPC `next()` returns a promise, so `try`/`finally`, timeouts via `AbortSignal.timeout`, and transactions around `await next()` all work. Retrying `next()` re-runs the handler, same as upstream.

---
<!-- file: api/packages/effect/rpc/RpcSchema.md -->

# packages/effect/rpc/RpcSchema → better-effect

Upstream purpose: Marks a procedure's success schema as a stream: a schema value that carries the element schema and the stream error schema, plus a guard and an accessor for it. Also defines the annotation that tags an interruption as "the client went away" so servers can tell it from other interruptions.

Module disposition: out-of-scope (recipe: airlocks/orpc-client.ts; Q-P3-18 open: disposition word) → `eventIterator(Item)` from `@orpc/contract` as the procedure output; the handler is an async generator, the client consumes with `for await`; inside better-effect the items are a Web `ReadableStream` (`@better-effect/stream`). The helper shape is open (Q-C27-01)

Package fate: see package summary (`rpc/index`): the `effect/unstable/rpc` subpath becomes the oRPC recipes (`airlocks/orpc-server.ts`, `airlocks/orpc-client.ts`) over oRPC; there is no `@better-effect/rpc` (DL-05)

## Exports (5)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `isStreamSchema` | function | `not-needed` | Nothing to write; you wrote `eventIterator(…)` three lines up. For generic tooling: `getEventIteratorSchemaDetails(schema) !== undefined` from `@orpc/contract` | Whether a procedure streams is visible in the contract |
| `getStreamSchemas` | function | `out-of-scope` | `const d = getEventIteratorSchemaDetails(contract.users.watch['~orpc'].outputSchema) // { yields, returns } \| undefined` | Only tooling that walks contracts needs this. It returns `undefined`, not an `Option`; recipe: airlocks/orpc-server.ts (Q-P3-18 open: disposition word) |
| `Stream` | interface | `platform` | `AsyncIterable<UserEvent>` at the RPC edge, `ReadableStream<UserEvent>` inside (`@better-effect/stream`) | The type of a stream is the platform's type for a stream |
| `Stream` | function | `open` | Q-C27-01. Today: contract `watch: oc.input(z.object({ id: z.string() })).output(eventIterator(UserEvent))`; handler `os.users.watch.handler(async function* ({ input, signal }) { for await (const e of events.subscribe(input.id, { signal })) yield e })`; client `for await (const e of await client.users.watch({ id }, { signal })) render(e)` | Q-C27-01: how does a streaming procedure meet the oRPC recipes (`airlocks/orpc-server.ts`, `airlocks/orpc-client.ts`)? An `Op` returns one `Result`; a streaming handler returns many items and may fail in the middle. Candidates: (a) `opHandler` accepts an op whose value is a `ReadableStream<A>` or `AsyncIterable<A>` and forwards it as the event iterator, so only failures before the first item are typed; (b) a second helper (say `opStreamHandler`) that also maps a typed mid-stream failure to a contract error, which needs the stream error typing of Q-C08-10 settled first; (c) no helper, streaming handlers are written as plain async generators that call `const r = await run(op, deps, { signal })` per step. This file set assumes (c) until Q-C08-10 and Q-C21-01 are answered |
| `ClientAbort` | class | `platform` | `if (signal.aborted) return` in the handler; `settle(op)` reports `{ kind: 'aborted' }` | A client that disconnects aborts the request `AbortSignal` (CC-02 Cancellation). `signal.reason` says why, so no extra annotation is needed |

## You already have this

A schema whose decoded type is a stream, so that a boolean flag can be expressed as a type-level declaration. `async function*` was unavailable for comment.

**The platform already does it** (`platform`, 2)

- `RpcSchema.Stream (interface)` → `AsyncIterable<UserEvent>` at the RPC edge, `ReadableStream<UserEvent>` inside (`@better-effect/stream`)
- `RpcSchema.ClientAbort` → `if (signal.aborted) return` in the handler; `settle(op)` reports `{ kind: 'aborted' }`

**The concept is gone; write this instead** (`not-needed`, 1)

- `RpcSchema.isStreamSchema` → Nothing to write; you wrote `eventIterator(…)` three lines up. For generic tooling: `getEventIteratorSchemaDetails(schema) !== undefined` from `@orpc/contract`

**Done by a recipe over the library you already picked** (`out-of-scope`, recipe (Q-P3-18), 1)

- `RpcSchema.getStreamSchemas` → `const d = getEventIteratorSchemaDetails(contract.users.watch['~orpc'].outputSchema) // { yields, returns } | undefined`

**Still open; what you write today** (`open`, 1)

- `RpcSchema.Stream (function)` → Q-C27-01. Today: contract `watch: oc.input(z.object({ id: z.string() })).output(eventIterator(UserEvent))`; handler `os.users.watch.handler(async function* ({ input, signal }) { for await (const e of events.subscribe(input.id, { signal })) yield e })`; client `for await (const e of await client.users.watch({ id }, { signal })) render(e)`

## Use these instead

`RpcSchema.Stream`: a schema that describes a stream it cannot validate. The contract library spells it `eventIterator(Item)` and validates each item.

- [@orpc/contract](https://www.npmjs.com/package/@orpc/contract): `eventIterator(item, returns?)` marks a streaming output and validates every item. Fits because: the stream is an async iterator on both sides; `ReadableStream.from(it)` turns it into a `@better-effect/stream` source
- [@orpc/client](https://www.npmjs.com/package/@orpc/client): consumes streaming procedures with `for await`, cancels with `AbortSignal`, resumes with `ClientRetryPlugin`. Fits because: cancellation is the signal better-effect already threads through ops
- [eventsource-parser](https://www.npmjs.com/package/eventsource-parser): Server-Sent Events parser, if you consume a streaming endpoint without the oRPC client. Fits because: a `TransformStream`, so it composes with `@better-effect/stream` operators

## Notes and gaps

- Stream errors: upstream gives a streaming procedure a second error schema for failures in the middle of the stream. In oRPC a handler that throws a defined `ORPCError` mid-stream delivers it to the client as the rejection of the next `await`; the contract's `.errors()` map covers both phases. How a `@better-effect/stream` pipeline carries a typed failure is the already-open Q-C08-10.
- Backpressure: upstream implements it with acknowledgement messages (`RpcMessage.Ack`). An async iterator is pull-based: the server generator advances when the transport can take more, and `ReadableStream` has its own queueing strategy. Nothing to configure.
- Upstream also lets a streaming handler return a queue instead of a stream. The equivalent is `channel` from `@better-effect/sync` (assumed shape, async-iterable): `yield* ch` inside the generator.
- Resuming a dropped stream: `ClientRetryPlugin` from `@orpc/client/plugins` re-subscribes and passes the last event id; the server reads it with `withEventMeta` / `lastEventId`. Upstream has no equivalent; noted so nobody goes looking.
- Open (`Stream (function)`): Q-C27-01: how does a streaming procedure meet the oRPC recipes (`airlocks/orpc-server.ts`, `airlocks/orpc-client.ts`)? An `Op` returns one `Result`; a streaming handler returns many items and may fail in the middle. Candidates: (a) `opHandler` accepts an op whose value is a `ReadableStream<A>` or `AsyncIterable<A>` and forwards it as the event iterator, so only failures before the first item are typed; (b) a second helper (say `opStreamHandler`) that also maps a typed mid-stream failure to a contract error, which needs the stream error typing of Q-C08-10 settled first; (c) no helper, streaming handlers are written as plain async generators that call `const r = await run(op, deps, { signal })` per step. This file set assumes (c) until Q-C08-10 and Q-C21-01 are answered

---
<!-- file: api/packages/effect/rpc/RpcSerialization.md -->

# packages/effect/rpc/RpcSerialization → better-effect

Upstream purpose: The pluggable wire format of the RPC protocol: a service that creates stateful parsers (bytes or text in, protocol messages out, and back), states its content type and whether it frames messages itself, and supplies the codec used for payload values. Shipped formats: whole-message JSON, newline-delimited JSON with a buffer limit, JSON-RPC 2.0 (plain and newline-delimited, with batch tracking and optional control messages) and a schema-driven binary format; each also as a layer. Two error classes cover an oversized buffer and an unparsable line.

Module disposition: out-of-scope (recipe: airlocks/orpc-client.ts; Q-P3-18 open: disposition word) → the serializer built into oRPC's `RPCHandler` / `RPCLink` (JSON with native `Date`, `BigInt`, `Map`, `Set`, `URL`, `Blob`; extended with `customJsonSerializers`). NDJSON framing, when you need it yourself, is `splitLines` from `@better-effect/stream`. JSON-RPC 2.0 is a separate question (Q-C27-02)

Package fate: see package summary (`rpc/index`): the `effect/unstable/rpc` subpath becomes the oRPC recipes (`airlocks/orpc-server.ts`, `airlocks/orpc-client.ts`) over oRPC; there is no `@better-effect/rpc` (DL-05)

## Exports (17)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `CodecFor` | type | `not-needed` | Nothing to write; a validator validates and the link's serializer encodes. No per-schema codec is derived | Standard Schema has no encode direction (Q-C08-11) and no structural introspection (C18), so there is nothing to derive a codec from |
| `RpcSerialization` | class | `out-of-scope` | `const custom = [{ type: 21, condition: (d: unknown) => d instanceof Money, serialize: (m: Money) => m.toJSON(), deserialize: Money.fromJSON }]`, then `new RPCHandler(router, { customJsonSerializers: custom })` and `new RPCLink({ url, customJsonSerializers: custom })` | The format is a constructor option on both ends, not a service. `Date`, `BigInt`, `Map`, `Set`, `URL`, `RegExp`, `Blob` and `File` already round-trip; recipe: airlocks/orpc-client.ts (Q-P3-18 open: disposition word) |
| `Parser` | interface | `platform` | `TransformStream<Uint8Array, Msg>`, e.g. `body.pipeThrough(new TextDecoderStream())` followed by a line splitter | A stateful decoder over chunks is what a `TransformStream` is |
| `MaxBufferSizeExceeded` | class | `package` | `splitLines(text, { maxLength: 16 * 1024 * 1024 })` ends with the `LineTooLong` failure | `@better-effect/stream`, N-C18-01. Same default limit as upstream shown for comparison (16 MiB) |
| `NdjsonDecodeError` | class | `core` | `class BadFrame extends NamedError('BadFrame')<{ line: string; cause: unknown }> {}` returned from the `JSON.parse` `try`/`catch` | Untrusted input fails with a typed `NamedError` failure (C17 convention), followed by `decode(Msg)(value)` for shape |
| `StreamOptions` | interface | `package` | `{ maxLength: 1_000_000 }` passed to `splitLines` | The only option is the limit. Upstream's `"unbounded"` is `maxLength: Infinity`, with the usual consequences |
| `json` | const | `platform` | `JSON.stringify(msg)` and `JSON.parse(text)` | With oRPC you never call these for RPC traffic; the handler and link do |
| `makeNdjson` | const | `package` | `const msgs = map(splitLines(res.body!.pipeThrough(new TextDecoderStream()), { maxLength }), (line) => JSON.parse(line) as unknown)`; writing: `JSON.stringify(msg) + '\n'` | `splitLines` and `map` are `@better-effect/stream` (N-C18-01, N-C08-05). Blank lines: add `filter(lines, (l) => l !== '')` |
| `ndjson` | const | `package` | `splitLines(text)` plus `JSON.parse` per line, as above with the default limit | Streaming RPC responses over HTTP use Server-Sent Events in oRPC, so NDJSON is only needed for endpoints you frame yourself |
| `jsonRpc` | const | `open` | Q-C27-02. Today: `const rpc = new JSONRPCServer(); rpc.addMethod('users.get', async (p: { id: string }) => unwrap(await run(getUser(p.id), deps))); app.post('/jsonrpc', async (c) => c.json(await rpc.receive(await c.req.json())))` (`json-rpc-2.0`) | Q-C27-02: JSON-RPC 2.0 interop. Upstream can serve the same procedures as JSON-RPC 2.0 (single and batch, over HTTP or newline-delimited streams) and describe them with OpenRPC, which is how its RPC servers talk to language-server style and MCP-style clients. oRPC's own protocol is not JSON-RPC and its standards-facing output is OpenAPI. Candidates: (a) out of scope: a recipe where each `json-rpc-2.0` method runs one op (`server.addMethod(name, async (params) => unwrap(await run(op(params), deps)))`) plus library picks, per the convention for areas without a G2 recipe (C13); (b) a thin a user-owned jsonrpc recipe (DL-05; not listed in recipes-plan.md, name open) (`airlocks/jsonrpc.ts`) that maps ops to methods, failure `name`s to JSON-RPC error codes and a cancel notification to `AbortSignal`, and can emit an OpenRPC document. G2 lists no such recipe. package-or-recipe is a user-owned decision (H1 §6); this file set assumes (a) |
| `ndJsonRpc` | const | `out-of-scope` | `for await (const line of lines) { const res = await rpc.receive(JSON.parse(line)); if (res) out.write(JSON.stringify(res) + '\n') }` with `json-rpc-2.0`; for MCP use the transport in `@modelcontextprotocol/sdk` | Line-delimited JSON-RPC is the stdio dialect of MCP. Same library, one loop. Covered by Q-C27-02 if a recipe is chosen |
| `layerJson` | const | `not-needed` | Nothing to write; `new RPCHandler(router)` and `new RPCLink({ url })` agree on the format by construction | No layer to provide, so no way to forget it on one side |
| `layerNdjson` | const | `not-needed` | Nothing to write; a streaming procedure (`eventIterator`) is framed by the handler | Framing is the transport's job |
| `layerNdjsonWith` | const | `not-needed` | Nothing to write for RPC; request size is limited at the server: `new RPCHandler(router, { plugins: [new BodyLimitPlugin({ maxBodySize: 1024 * 1024 })] })` | `BodyLimitPlugin` is exported by `@orpc/server/fetch` and `@orpc/server/node` |
| `layerJsonRpc` | const | `not-needed` | Nothing to provide; a JSON-RPC endpoint is the `JSONRPCServer` object from the `jsonRpc` row | See Q-C27-02 |
| `layerNdJsonRpc` | const | `not-needed` | Nothing to provide; see `ndJsonRpc` | See Q-C27-02 |
| `layerSchemaBinary` | const | `out-of-scope` | `const bytes = encode(value)` and `const value = unwrap(await run(decode(User)(decodeMsgpack(bytes)), {}))` with `encode` / `decode as decodeMsgpack` from `@msgpack/msgpack` | A binary format derived from the schema needs schema introspection, which Standard Schema does not have (C18). MessagePack plus validation covers the size argument; Protocol Buffers covers the cross-language one |

## You already have this

Five wire formats behind one service, so that choosing JSON requires a layer. `JSON.stringify` declined to be provided.

**The platform already does it** (`platform`, 2)

- `RpcSerialization.Parser` → `TransformStream<Uint8Array, Msg>`, e.g. `body.pipeThrough(new TextDecoderStream())` followed by a line splitter
- `RpcSerialization.json` → `JSON.stringify(msg)` and `JSON.parse(text)`

**The concept is gone; write this instead** (`not-needed`, 6)

- `RpcSerialization.CodecFor` → Nothing to write; a validator validates and the link's serializer encodes. No per-schema codec is derived
- `RpcSerialization.layerJson` → Nothing to write; `new RPCHandler(router)` and `new RPCLink({ url })` agree on the format by construction
- `RpcSerialization.layerNdjson` → Nothing to write; a streaming procedure (`eventIterator`) is framed by the handler
- `RpcSerialization.layerNdjsonWith` → Nothing to write for RPC; request size is limited at the server: `new RPCHandler(router, { plugins: [new BodyLimitPlugin({ maxBodySize: 1024 * 1024 })] })`
- `RpcSerialization.layerJsonRpc` → Nothing to provide; a JSON-RPC endpoint is the `JSONRPCServer` object from the `jsonRpc` row
- `RpcSerialization.layerNdJsonRpc` → Nothing to provide; see `ndJsonRpc`

**Not our product area; write this instead** (`out-of-scope`, 2)

- `RpcSerialization.ndJsonRpc` → `for await (const line of lines) { const res = await rpc.receive(JSON.parse(line)); if (res) out.write(JSON.stringify(res) + '\n') }` with `json-rpc-2.0`; for MCP use the transport in `@modelcontextprotocol/sdk`
- `RpcSerialization.layerSchemaBinary` → `const bytes = encode(value)` and `const value = unwrap(await run(decode(User)(decodeMsgpack(bytes)), {}))` with `encode` / `decode as decodeMsgpack` from `@msgpack/msgpack`

**Done by a recipe over the library you already picked** (`out-of-scope`, recipe (Q-P3-18), 1)

- `RpcSerialization.RpcSerialization` → `const custom = [{ type: 21, condition: (d: unknown) => d instanceof Money, serialize: (m: Money) => m.toJSON(), deserialize: Money.fromJSON }]`, then `new RPCHandler(router, { customJsonSerializers: custom })` and `new RPCLink({ url, customJsonSerializers: custom })`

**Provided by `@better-effect/core`** (`core`, 1)

- `RpcSerialization.NdjsonDecodeError` → `class BadFrame extends NamedError('BadFrame')<{ line: string; cause: unknown }> {}` returned from the `JSON.parse` `try`/`catch`

**Provided by another `@better-effect/*` package** (`package`, 4)

- `RpcSerialization.MaxBufferSizeExceeded` → `splitLines(text, { maxLength: 16 * 1024 * 1024 })` ends with the `LineTooLong` failure
- `RpcSerialization.StreamOptions` → `{ maxLength: 1_000_000 }` passed to `splitLines`
- `RpcSerialization.makeNdjson` → `const msgs = map(splitLines(res.body!.pipeThrough(new TextDecoderStream()), { maxLength }), (line) => JSON.parse(line) as unknown)`; writing: `JSON.stringify(msg) + '\n'`
- `RpcSerialization.ndjson` → `splitLines(text)` plus `JSON.parse` per line, as above with the default limit

**Still open; what you write today** (`open`, 1)

- `RpcSerialization.jsonRpc` → Q-C27-02. Today: `const rpc = new JSONRPCServer(); rpc.addMethod('users.get', async (p: { id: string }) => unwrap(await run(getUser(p.id), deps))); app.post('/jsonrpc', async (c) => c.json(await rpc.receive(await c.req.json())))` (`json-rpc-2.0`)

## Use these instead

`RpcSerialization`: a strategy pattern for `JSON.stringify`. The RPC library ships a serializer; other formats are their own libraries.

- [@orpc/client](https://www.npmjs.com/package/@orpc/client): the RPC serializer (`StandardRPCJsonSerializer`) used by `RPCLink` and `RPCHandler`; custom types via `customJsonSerializers`. Fits because: already part of the picked RPC library; nothing to select or provide
- [json-rpc-2.0](https://www.npmjs.com/package/json-rpc-2.0): JSON-RPC 2.0 server and client objects, transport-agnostic. Fits because: methods are async functions, so a method body is `unwrap(await run(op, deps))`; interim answer for Q-C27-02
- [@msgpack/msgpack](https://www.npmjs.com/package/@msgpack/msgpack): MessagePack `encode` / `decode` for compact binary payloads. Fits because: pure functions over `Uint8Array`; works in every runtime of C-02
- [superjson](https://www.npmjs.com/package/superjson): JSON with `Date`, `Map`, `Set`, `BigInt` for code that does not go through the RPC library. Fits because: a pair of functions, no runtime

## Notes and gaps

- What crosses the wire with oRPC: its RPC protocol is JSON plus a small type-annotation side table (and multipart when a `Blob` or `File` is present). That replaces upstream's "JSON codec derived from the schema": rich values survive because the serializer knows them, not because the schema has an encoded form.
- Upstream's fingerprinted binary format (it checks that both sides were built from the same schemas) has no equivalent here. If version skew matters, put a contract version in a header and check it in a middleware; record this as a caveat on the RPC recipe page.
- New open question: Q-C27-02 (JSON-RPC 2.0 interop: recipe or a user-owned jsonrpc recipe (DL-05; not listed in recipes-plan.md, name open) (`airlocks/jsonrpc.ts`)). It also decides `OpenRpc.fromRpcGroup`.
- Target docs: "RPC: bring oRPC", section "Serialization (upstream `RpcSerialization`)"; "Streams" already has `splitLines`, add a paragraph "NDJSON (upstream `RpcSerialization.ndjson`)"; out-of-scope page "JSON-RPC: bring a library" pending Q-C27-02.
- Open (`jsonRpc`): Q-C27-02: JSON-RPC 2.0 interop. Upstream can serve the same procedures as JSON-RPC 2.0 (single and batch, over HTTP or newline-delimited streams) and describe them with OpenRPC, which is how its RPC servers talk to language-server style and MCP-style clients. oRPC's own protocol is not JSON-RPC and its standards-facing output is OpenAPI. Candidates: (a) out of scope: a recipe where each `json-rpc-2.0` method runs one op (`server.addMethod(name, async (params) => unwrap(await run(op(params), deps)))`) plus library picks, per the convention for areas without a G2 recipe (C13); (b) a thin a user-owned jsonrpc recipe (DL-05; not listed in recipes-plan.md, name open) (`airlocks/jsonrpc.ts`) that maps ops to methods, failure `name`s to JSON-RPC error codes and a cancel notification to `AbortSignal`, and can emit an OpenRPC document. G2 lists no such recipe. package-or-recipe is a user-owned decision (H1 §6); this file set assumes (a)

---
<!-- file: api/packages/effect/rpc/RpcServer.md -->

# packages/effect/rpc/RpcServer → better-effect

Upstream purpose: Runs a group of procedures as a server. The core takes decoded client messages, finds the handler, applies middleware, runs it under a concurrency limit with tracing, streams chunks with acknowledgements, honours interrupts and reports defects; a second entry point adds schema decoding and encoding on top of a transport service. Transports provided: HTTP POST (registered on a router or returned as a standalone request handler), WebSocket (same two forms), a raw socket server, standard input/output, and the inside of a worker. Each comes as a constructor and as a layer.

Module disposition: out-of-scope (recipe: airlocks/orpc-server.ts; Q-P3-18 open: disposition word) → `RPCHandler` from `@orpc/server` over a router built with `implement(contract)` and the oRPC recipes (`airlocks/orpc-server.ts`, `airlocks/orpc-client.ts`) `opHandler` (assumed name, Q-C21-01): `@orpc/server/fetch` or `/node` for HTTP, `/websocket`, `/ws`, `/bun-ws` for WebSocket, `/message-port` for workers. Raw TCP and stdio transports are out of scope (JSON-RPC libraries)

Package fate: see package summary (`rpc/index`): the `effect/unstable/rpc` subpath becomes the oRPC recipes (`airlocks/orpc-server.ts`, `airlocks/orpc-client.ts`) over oRPC; there is no `@better-effect/rpc` (DL-05)

## Exports (20)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `RpcServer` | interface | `not-needed` | Nothing to write; to push a call through the router without a transport: `await call(router.users.get, { id }, { context: {} })` (`@orpc/server`) | Upstream exposes the decoded-message boundary (`write`, `disconnect`) for transport authors. The transports here are the library's |
| `makeNoSerialization` | const | `out-of-scope` | `const client = createRouterClient(router, { context: {} })` | The in-process form: validation and middleware run, nothing is serialized. Upstream options map as: `concurrency` → a semaphore middleware (see notes), `disableTracing` / `spanPrefix` → OpenTelemetry setup, `disableClientAcks` → not needed (pull-based iteration); recipe: airlocks/orpc-server.ts (Q-P3-18 open: disposition word) |
| `make` | const | `out-of-scope` | `const handler = new RPCHandler(router, { interceptors: [onError(report)] }); const { matched, response } = await handler.handle(request, { prefix: '/rpc', context: {} })` | The server is a handler object plus whatever accepts connections. `onRequest` → `interceptors` or a root middleware; `onDisconnect` → the socket's `close` event; `disableFatalDefects` → not needed, a handler defect answers 500 and the process keeps serving; recipe: airlocks/orpc-server.ts (Q-P3-18 open: disposition word) |
| `layer` | const | `not-needed` | Nothing to provide; `export const handler = new RPCHandler(router)` | No layer. The handler is a value; you mount it where the server is created (composition root, G2 RT-04) |
| `layerHttp` | const | `out-of-scope` | `app.use('/rpc/*', async (c, next) => { const { matched, response } = await handler.handle(c.req.raw, { prefix: '/rpc', context: {} }); return matched ? c.newResponse(response.body, response) : next() })` | Same mounting line as C21 `HttpApiBuilder.layer`, with `RPCHandler` instead of `OpenAPIHandler`. Upstream's `protocol: 'websocket'` variant is the `makeProtocolWebsocket` row; recipe: airlocks/orpc-server.ts (Q-P3-18 open: disposition word) |
| `Protocol` | class | `out-of-scope` | The recipe classes: `RPCHandler` from `@orpc/server/fetch`, `/node`, `/fastify`, `/aws-lambda`, `/websocket`, `/ws`, `/bun-ws`, `/message-port` | A transport is an import path, not a service implementation. Capability flags (`supportsAck`, `supportsTransferables`, `supportsSpanPropagation`) are not something you set; recipe: airlocks/orpc-server.ts (Q-P3-18 open: disposition word) |
| `makeProtocolSocketServer` | const | `out-of-scope` | `net.createServer((socket) => { const conn = createMessageConnection(new SocketMessageReader(socket), new SocketMessageWriter(socket)); conn.onRequest('users.get', async (p: { id: string }) => unwrap(await run(getUser(p.id), deps))); conn.listen() }).listen(4000)` (`vscode-jsonrpc/node`) | oRPC has no raw TCP transport. If both ends are yours, prefer a WebSocket (next rows); if the peer speaks JSON-RPC over a socket, this is the recipe. JSON-RPC interop as a recipe or a recipe is Q-C27-02 (recorded in `rpc/RpcSerialization`); this row follows its working assumption (recipe) |
| `layerProtocolSocketServer` | const | `out-of-scope` | Nothing to provide; the `net.createServer(…)` call above, closed with `server.close()` at shutdown | Sockets as a product area are converted in batch C30 (`effect/socket`); this row must agree with it |
| `makeProtocolWithHttpEffectWebsocket` | const | `out-of-scope` | `const wsHandler = new RPCHandler(router); wss.on('connection', (ws) => wsHandler.upgrade(ws, { context: {} }))` (`RPCHandler` from `@orpc/server/ws`, `wss` a `WebSocketServer` from `ws`) | The upgrade is done by the WebSocket server; the handler takes over the open socket; recipe: airlocks/orpc-server.ts (Q-P3-18 open: disposition word) |
| `makeProtocolWebsocket` | const | `out-of-scope` | `const wss = new WebSocketServer({ server, path: '/rpc' }); wss.on('connection', (ws) => wsHandler.upgrade(ws, { context: {} }))` | Route registration is the `path` option of the WebSocket server. Bun: `@orpc/server/bun-ws`; Deno and Cloudflare Workers: `@orpc/server/websocket`; recipe: airlocks/orpc-server.ts (Q-P3-18 open: disposition word) |
| `layerProtocolWebsocket` | const | `not-needed` | Nothing to provide; see `makeProtocolWebsocket` | No layer. The handler is a value; you mount it where the server is created (composition root, G2 RT-04) |
| `makeProtocolWithHttpEffect` | const | `out-of-scope` | `const rpc = async (req: Request) => (await handler.handle(req, { prefix: '/rpc', context: {} })).response ?? new Response('Not found', { status: 404 })` | A fetch handler. Streaming responses are Server-Sent Events written by the library; upstream's `streamBufferSize` has no counterpart because the generator is pulled by the response stream; recipe: airlocks/orpc-server.ts (Q-P3-18 open: disposition word) |
| `makeProtocolHttp` | const | `out-of-scope` | `app.post('/rpc/*', (c) => rpc(c.req.raw))` | Register the fetch handler on the framework router; recipe: airlocks/orpc-server.ts (Q-P3-18 open: disposition word) |
| `layerProtocolHttp` | const | `not-needed` | Nothing to provide; see `makeProtocolHttp` | No layer. The handler is a value; you mount it where the server is created (composition root, G2 RT-04) |
| `toHttpEffect` | const | `out-of-scope` | `export default { fetch: rpc }` (Workers, Bun, Deno) or `serve({ fetch: rpc })` (`@hono/node-server`) | A standalone RPC server without a framework is the fetch handler handed to the runtime; recipe: airlocks/orpc-server.ts (Q-P3-18 open: disposition word) |
| `toHttpEffectWebsocket` | const | `out-of-scope` | `const { socket, response } = Deno.upgradeWebSocket(req); wsHandler.upgrade(socket, { context: {} }); return response` (`RPCHandler` from `@orpc/server/websocket`) | The runtime upgrades, the handler adopts the standard `WebSocket`. On Cloudflare Workers the same with `WebSocketPair`; recipe: airlocks/orpc-server.ts (Q-P3-18 open: disposition word) |
| `makeProtocolStdio` | const | `out-of-scope` | `const conn = createMessageConnection(new StreamMessageReader(process.stdin), new StreamMessageWriter(process.stdout)); conn.onRequest('users.get', async (p: { id: string }) => unwrap(await run(getUser(p.id), deps))); conn.listen()` (`vscode-jsonrpc/node`) | RPC over stdio is JSON-RPC territory (language servers, MCP). For MCP use `StdioServerTransport` from `@modelcontextprotocol/sdk`. Upstream's `onStdinEnd` is `process.stdin.on('end', () => ac.abort())` or letting in-flight work finish. JSON-RPC interop as a recipe or a recipe is Q-C27-02 (recorded in `rpc/RpcSerialization`); this row follows its working assumption (recipe) |
| `layerProtocolStdio` | const | `out-of-scope` | Nothing to provide; the connection above is created in `main` | Same recipe; no layer |
| `makeProtocolWorkerRunner` | const | `out-of-scope` | In the worker file: `new RPCHandler(router).upgrade(parentPort!, { context: {} })` (`RPCHandler` from `@orpc/server/message-port`, `parentPort` from `node:worker_threads`; in a Web Worker pass `self`) | The worker serves the same router over its message port. Start-up data: see `rpc/RpcWorker`; recipe: airlocks/orpc-server.ts (Q-P3-18 open: disposition word) |
| `layerProtocolWorkerRunner` | const | `not-needed` | Nothing to provide; the `upgrade` call is the last line of the worker entry file | No layer. The handler is a value; you mount it where the server is created (composition root, G2 RT-04) |

## You already have this

Twenty exports: one server, six transports, each available as a function, as a function returning an HTTP effect, and as a layer. The request handler underneath is `(Request) => Promise<Response>`.

**The concept is gone; write this instead** (`not-needed`, 5)

- `RpcServer.RpcServer` → Nothing to write; to push a call through the router without a transport: `await call(router.users.get, { id }, { context: {} })` (`@orpc/server`)
- `RpcServer.layer` → Nothing to provide; `export const handler = new RPCHandler(router)`
- `RpcServer.layerProtocolWebsocket` → Nothing to provide; see `makeProtocolWebsocket`
- `RpcServer.layerProtocolHttp` → Nothing to provide; see `makeProtocolHttp`
- `RpcServer.layerProtocolWorkerRunner` → Nothing to provide; the `upgrade` call is the last line of the worker entry file

**Not our product area; write this instead** (`out-of-scope`, 4)

- `RpcServer.makeProtocolSocketServer` → `net.createServer((socket) => { const conn = createMessageConnection(new SocketMessageReader(socket), new SocketMessageWriter(socket)); conn.onRequest('users.get', async (p: { id: string }) => unwrap(await run(getUser(p.id), deps))); conn.listen() }).listen(4000)` (`vscode-jsonrpc/node`)
- `RpcServer.layerProtocolSocketServer` → Nothing to provide; the `net.createServer(…)` call above, closed with `server.close()` at shutdown
- `RpcServer.makeProtocolStdio` → `const conn = createMessageConnection(new StreamMessageReader(process.stdin), new StreamMessageWriter(process.stdout)); conn.onRequest('users.get', async (p: { id: string }) => unwrap(await run(getUser(p.id), deps))); conn.listen()` (`vscode-jsonrpc/node`)
- `RpcServer.layerProtocolStdio` → Nothing to provide; the connection above is created in `main`

**Done by a recipe over the library you already picked** (`out-of-scope`, recipe (Q-P3-18), 11)

- `RpcServer.makeNoSerialization` → `const client = createRouterClient(router, { context: {} })`
- `RpcServer.make` → `const handler = new RPCHandler(router, { interceptors: [onError(report)] }); const { matched, response } = await handler.handle(request, { prefix: '/rpc', context: {} })`
- `RpcServer.layerHttp` → `app.use('/rpc/*', async (c, next) => { const { matched, response } = await handler.handle(c.req.raw, { prefix: '/rpc', context: {} }); return matched ? c.newResponse(response.body, response) : next() })`
- `RpcServer.Protocol` → The recipe classes: `RPCHandler` from `@orpc/server/fetch`, `/node`, `/fastify`, `/aws-lambda`, `/websocket`, `/ws`, `/bun-ws`, `/message-port`
- `RpcServer.makeProtocolWithHttpEffectWebsocket` → `const wsHandler = new RPCHandler(router); wss.on('connection', (ws) => wsHandler.upgrade(ws, { context: {} }))` (`RPCHandler` from `@orpc/server/ws`, `wss` a `WebSocketServer` from `ws`)
- `RpcServer.makeProtocolWebsocket` → `const wss = new WebSocketServer({ server, path: '/rpc' }); wss.on('connection', (ws) => wsHandler.upgrade(ws, { context: {} }))`
- `RpcServer.makeProtocolWithHttpEffect` → `const rpc = async (req: Request) => (await handler.handle(req, { prefix: '/rpc', context: {} })).response ?? new Response('Not found', { status: 404 })`
- `RpcServer.makeProtocolHttp` → `app.post('/rpc/*', (c) => rpc(c.req.raw))`
- `RpcServer.toHttpEffect` → `export default { fetch: rpc }` (Workers, Bun, Deno) or `serve({ fetch: rpc })` (`@hono/node-server`)
- `RpcServer.toHttpEffectWebsocket` → `const { socket, response } = Deno.upgradeWebSocket(req); wsHandler.upgrade(socket, { context: {} }); return response` (`RPCHandler` from `@orpc/server/websocket`)
- `RpcServer.makeProtocolWorkerRunner` → In the worker file: `new RPCHandler(router).upgrade(parentPort!, { context: {} })` (`RPCHandler` from `@orpc/server/message-port`, `parentPort` from `node:worker_threads`; in a Web Worker pass `self`)

## Use these instead

`RpcServer`: a request loop with a plug for every socket type. The picked library has the plugs, and the loop is the platform's.

- [@orpc/server](https://www.npmjs.com/package/@orpc/server): `RPCHandler` for fetch, Node HTTP, Fastify, AWS Lambda, WebSocket (`ws`, Bun, standard), MessagePort. Fits because: one router, many transports; every handler gets an `AbortSignal`
- [hono](https://www.npmjs.com/package/hono): the HTTP server the handler is mounted on (C22: the Hono recipe (`airlocks/hono.ts`)). Fits because: Web `Request` / `Response`, so `handler.handle(c.req.raw)` needs no conversion
- [ws](https://www.npmjs.com/package/ws): WebSocket server for Node. Fits because: the socket object is passed straight to `handler.upgrade(ws)`
- [vscode-jsonrpc](https://www.npmjs.com/package/vscode-jsonrpc): JSON-RPC 2.0 connections over stdio, sockets and pipes, with cancellation. Fits because: covers the stdio and raw-socket transports that oRPC does not have; a request handler body is `unwrap(await run(op, deps))`
- [@modelcontextprotocol/sdk](https://www.npmjs.com/package/@modelcontextprotocol/sdk): Model Context Protocol server and client, including the stdio transport. Fits because: if the reason you wanted stdio RPC is an MCP server, use the SDK that implements the protocol

### Recipe: one router, three transports

```ts reference
import { implement, onError } from '@orpc/server';
import { RPCHandler } from '@orpc/server/fetch';
import { RPCHandler as WsRPCHandler } from '@orpc/server/ws';
import { Hono } from 'hono';
import { serve } from '@hono/node-server';
import { WebSocketServer } from 'ws';
import { opHandler } from './airlocks/orpc-server.ts'; // assumed name, Q-C21-01
import { contract } from './contract.ts';
import { getUser } from './users.ts';
import { app as wired } from './wire.ts';

const os = implement(contract);
export const router = os.router({
  users: {
    get: os.users.get.handler(opHandler(({ input }) => getUser(input.id), { deps: async () => unwrap(await run(wired)), failures: { UserNotFound: 'NOT_FOUND' } })),
  },
});

// HTTP
const http = new RPCHandler(router, { interceptors: [onError((e) => console.error(e))] });
const app = new Hono();
app.use('/rpc/*', async (c, next) => {
  const { matched, response } = await http.handle(c.req.raw, { prefix: '/rpc', context: { headers: c.req.raw.headers } });
  return matched ? c.newResponse(response.body, response) : next();
});
const server = serve({ fetch: app.fetch, port: 3000 });

// WebSocket, same router
const wsHandler = new WsRPCHandler(router);
const wss = new WebSocketServer({ server: server as import('node:http').Server, path: '/ws' });
wss.on('connection', (ws, req) => wsHandler.upgrade(ws, { context: { headers: new Headers(req.headers as Record<string, string>) } }));

// Worker thread (in worker.ts): new MessagePortRPCHandler(router).upgrade(parentPort!, { context: … })
```

No server object is "run" by better-effect. Ops are run by `opHandler` once per request with the request's `AbortSignal`.

## Notes and gaps

- Server-wide concurrency (upstream `concurrency: n`): oRPC runs every request as it arrives. To bound it, one root middleware: `const permits = semaphore(64); const limited = os.use(async ({ next }) => { await using _ = await permits.acquire(); return next() })` (`semaphore` from `@better-effect/sync`, assumed shape). HTTP servers usually bound this earlier, at the connection level.
- Tracing (upstream `disableTracing`, `spanPrefix`, `spanAttributes`): register `ORPCInstrumentation` from `@orpc/otel` in the OpenTelemetry SDK setup (C24) for a span per procedure, and use `withSpan('loadUser', op)` inside for finer spans. Remote parent spans arrive through the `traceparent` header and the HTTP instrumentation, not through the RPC message.
- Client disconnects: over HTTP the request `AbortSignal` fires; over WebSocket and MessagePort the library aborts the handler's `signal` when the peer cancels or the socket closes. `opHandler` passes that signal to `run`, so scopes inside the op are cancelled and their cleanups run (CC-02 Cancellation). To finish regardless, `shield(op)` (N-C08-02).
- Defects: upstream can treat a handler defect as fatal for the whole server unless told otherwise. Here a defect in one request answers that request with an internal error and reaches `onError`; the process keeps serving. Crash-on-defect, if wanted, is a line in that interceptor.
- Out-of-scope transports: raw TCP and stdio. Both are JSON-RPC use cases in practice and are tied to Q-C27-02. They also touch `effect/socket` and `effect/process` (batch C30); the rows here use only Node built-ins plus one library, so they do not pre-empt that batch.
- The recipe surface needed by this module is exactly C21's: `opHandler`. Nothing transport-specific is asked of the oRPC recipes (`airlocks/orpc-server.ts`, `airlocks/orpc-client.ts`), because the router is transport-agnostic. The one addition this batch asks about is streaming handlers (Q-C27-01).

---
<!-- file: api/packages/effect/rpc/RpcTest.md -->

# packages/effect/rpc/RpcTest → better-effect

Upstream purpose: Builds a client for a group that is connected in memory to the group's handlers: requests and responses are passed as decoded messages between a server and a client instance, with no serialization and no transport, for use in tests.

Module disposition: out-of-scope (recipe: airlocks/orpc-server.ts; Q-P3-18 open: disposition word) → `createRouterClient(router, { context })` from `@orpc/server` (in-process, full validation and middleware), with the router built on `fakeDeps` from `@better-effect/test`; or test the op directly with `run(op, fakeDeps(…))`

Package fate: see package summary (`rpc/index`): the `effect/unstable/rpc` subpath becomes the oRPC recipes (`airlocks/orpc-server.ts`, `airlocks/orpc-client.ts`) over oRPC; there is no `@better-effect/rpc` (DL-05)

## Exports (1)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `makeClient` | const | `out-of-scope` | `const client = createRouterClient(router, { context: {} }); expect(await client.users.get({ id: '1' })).toEqual({ id: '1', name: 'Ada' })` | Build the router with `deps: () => fakeDeps({ db: { user: async () => ada } })` (`@better-effect/test`). Upstream's `flatten` option (call by tag string) is `client[group][name]` with a computed key. Most handler logic is better tested one level down: `await run(getUser('1'), fakeDeps({ … }))`; recipe: airlocks/orpc-client.ts (Q-P3-18 open: disposition word) |

## You already have this

A test helper that wires a fake client to a fake server so you can call a function. You could also call the function.

**Done by a recipe over the library you already picked** (`out-of-scope`, recipe (Q-P3-18), 1)

- `RpcTest.makeClient` → `const client = createRouterClient(router, { context: {} }); expect(await client.users.get({ id: '1' })).toEqual({ id: '1', name: 'Ada' })`

## Use these instead

`RpcTest`: an in-memory transport for code that did not need a transport to begin with.

- [@orpc/server](https://www.npmjs.com/package/@orpc/server): `createRouterClient(router, { context })`: the same typed client, calling handlers in process. Fits because: no socket, no port; middleware and validators still run
- [msw](https://www.npmjs.com/package/msw): intercepts `fetch` at the network level for tests of the real link. Fits because: works with any `fetch`-based client, including `RPCLink`

## Notes and gaps

- Same answer as C21 `HttpApiTest` (the in-process entry point of the library under the recipe plus `fakeDeps`).
- Upstream skips serialization in this helper, so a value that cannot be encoded passes the test and fails in production. `createRouterClient` also skips the wire. For a test that includes serialization, point a real `RPCLink` at `handler.handle` through a custom `fetch`: `new RPCLink({ url: 'http://test/rpc', fetch: async (req) => (await handler.handle(req, { prefix: '/rpc', context: {} })).response! })`.

---
<!-- file: api/packages/effect/rpc/RpcWorker.md -->

# packages/effect/rpc/RpcWorker → better-effect

Upstream purpose: Support for a one-time "initial message" sent to a worker before any RPC traffic: a service on the spawning side that produces the encoded value plus its transferables, helpers to build that service from a schema and an effect, and a reader on the worker side that takes the message from the server protocol and decodes it.

Module disposition: platform → `new Worker(url, { workerData })` (`node:worker_threads`) or a first `postMessage` (Web Workers), validated on arrival with `decode(schema)(workerData)` from `@better-effect/schema`

Package fate: see package summary (`rpc/index`): the `effect/unstable/rpc` subpath becomes the oRPC recipes (`airlocks/orpc-server.ts`, `airlocks/orpc-client.ts`) over oRPC; there is no `@better-effect/rpc` (DL-05)

## Exports (5)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `InitialMessage` | class | `platform` | `const worker = new Worker(new URL('./worker.ts', import.meta.url), { workerData: { tenant, logLevel } })`; Web Worker: `worker.postMessage({ kind: 'init', tenant, logLevel })` | Node passes start-up data as a constructor option. In the browser it is the first message |
| `InitialMessage` | namespace | `platform` | `type Init = { kind: 'init'; tenant: string; logLevel: string }` | The message shape is a type you write. `kind` is the discriminant for data unions (convention) |
| `makeInitialMessage` | const | `platform` | `worker.postMessage({ kind: 'init', buffer }, [buffer])` | The second argument is the transfer list. `structuredClone` semantics handle `Date`, `Map`, `Uint8Array` without a schema |
| `layerInitialMessage` | const | `package` | `wire({ worker: ({ config }: { config: Config }) => new Worker(workerUrl, { workerData: { tenant: config.tenant } }) })` | `@better-effect/wire` builds the worker once with its start-up data. No layer |
| `initialMessage` | const | `package` | `const init = unwrap(await run(decode(Init)(workerData), {}))` in the worker entry (`workerData` from `node:worker_threads`) | `decode` from `@better-effect/schema` validates what crossed the thread boundary. Web Worker: read the first `message` event, then decode |

## You already have this

A service, a namespace, an encoder, a layer and a decoder for passing one argument to a worker. `workerData` takes the argument directly.

**The platform already does it** (`platform`, 3)

- `RpcWorker.InitialMessage (class)` → `const worker = new Worker(new URL('./worker.ts', import.meta.url), { workerData: { tenant, logLevel } })`; Web Worker: `worker.postMessage({ kind: 'init', tenant, logLevel })`
- `RpcWorker.InitialMessage (namespace)` → `type Init = { kind: 'init'; tenant: string; logLevel: string }`
- `RpcWorker.makeInitialMessage` → `worker.postMessage({ kind: 'init', buffer }, [buffer])`

**Provided by another `@better-effect/*` package** (`package`, 2)

- `RpcWorker.layerInitialMessage` → `wire({ worker: ({ config }: { config: Config }) => new Worker(workerUrl, { workerData: { tenant: config.tenant } }) })`
- `RpcWorker.initialMessage` → `const init = unwrap(await run(decode(Init)(workerData), {}))` in the worker entry (`workerData` from `node:worker_threads`)

## Use these instead

`RpcWorker.InitialMessage`: constructor arguments for a thread, delivered through three abstractions.

- [@orpc/server](https://www.npmjs.com/package/@orpc/server): RPC over a `MessagePort` or `Worker` (`@orpc/server/message-port`, `@orpc/client/message-port`) once the worker is up. Fits because: the same router and contract as over HTTP; transferables through the recipe's transfer option
- [comlink](https://www.npmjs.com/package/comlink): proxy-style calls to a Web Worker when you do not need a contract. Fits because: plain promises; `Comlink.transfer(value, [buffer])` for transferables
- [birpc](https://www.npmjs.com/package/birpc): small typed bidirectional RPC over any `postMessage`-like channel. Fits because: you supply `post` and `on`; nothing else is assumed

## Notes and gaps

- Why upstream needs this: its worker transport spawns workers from a pool and the RPC server inside the worker has no other way to receive configuration. With platform workers the data arrives before any RPC library is involved.
- RPC to a worker after start-up: `new RPCHandler(router).upgrade(parentPort!, { context: init })` in the worker and `createORPCClient(new RPCLink({ port: worker }))` outside. See `rpc/RpcServer` (`makeProtocolWorkerRunner`) and `rpc/RpcClient` (`makeProtocolWorker`).
- Runtime note (C-02): `node:worker_threads` exists in Node, Bun and Deno; browsers and Cloudflare Workers have Web Workers or no workers at all. the Workers recipe (`airlocks/workers.ts`) in G2 is the Cloudflare Workers recipe and is unrelated to worker threads.

---
<!-- file: api/packages/effect/rpc/Utils.md -->

# packages/effect/rpc/Utils → better-effect

Upstream purpose: Two internal helpers for writing transports. One wraps a protocol constructor so that messages written before the protocol's `run` loop is attached are buffered (with their fiber context) and replayed in order once it is; the other does the same per client id for client protocols and tracks which client ids are active.

Module disposition: not-needed → nothing to write: transports come from the RPC library (`RPCHandler` / `RPCLink` for fetch, WebSocket, MessagePort). For a hand-written channel, an array and a flush

Package fate: see package summary (`rpc/index`): the `effect/unstable/rpc` subpath becomes the oRPC recipes (`airlocks/orpc-server.ts`, `airlocks/orpc-client.ts`) over oRPC; there is no `@better-effect/rpc` (DL-05)

## Exports (2)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `withRun` | const | `not-needed` | `const pending: Msg[] = []; let deliver = (m: Msg) => void pending.push(m); const attach = (f: (m: Msg) => void) => { for (const m of pending.splice(0)) f(m); deliver = f }` | Buffer until a consumer attaches, then flush in order. With a `channel` from `@better-effect/sync` it is `ch.send(m)` and `for await (const m of ch)`; the channel is the buffer |
| `withRunClient` | const | `not-needed` | `const queues = new Map<number, Msg[]>()` with the same three lines per client id | The per-client variant. Only relevant when several logical clients share one connection, which the picked libraries handle internally |

## You already have this

A buffer-until-ready helper, exported from a module called `Utils`, for the transport you were not going to write.

**The concept is gone; write this instead** (`not-needed`, 2)

- `Utils.withRun` → `const pending: Msg[] = []; let deliver = (m: Msg) => void pending.push(m); const attach = (f: (m: Msg) => void) => { for (const m of pending.splice(0)) f(m); deliver = f }`
- `Utils.withRunClient` → `const queues = new Map<number, Msg[]>()` with the same three lines per client id

## Use these instead

`Utils.withRun`: start-up ordering for a protocol service. The transports in the picks already start in the right order.

- [@orpc/server](https://www.npmjs.com/package/@orpc/server): ready-made server transports: fetch, Node HTTP, WebSocket, `ws`, Bun, MessagePort. Fits because: no protocol service to implement, so nothing to buffer
- [@orpc/client](https://www.npmjs.com/package/@orpc/client): ready-made client links: fetch, WebSocket, MessagePort. Fits because: the link queues calls made before a WebSocket is open
- [birpc](https://www.npmjs.com/package/birpc): when you really are writing a custom channel. Fits because: you provide `post` and `on`; it handles ids, timeouts and ordering

## Notes and gaps

- Both helpers exist because upstream protocols are services built before the server loop that consumes them. Without a service graph there is no window in which messages can arrive early: you attach the listener, then open the connection.
- The fiber-context capture (replaying each buffered write with the context of its writer) has no counterpart: there is no ambient context to restore (DL-01, CC-03 Dependencies). If trace context matters for a buffered message, store it next to the message: `{ msg, ctx: context.active() }` (`@opentelemetry/api`).

---
<!-- file: api/packages/effect/rpc/index.md -->

# packages/effect/rpc/index → better-effect

Upstream purpose: Barrel of upstream's RPC package (`effect/unstable/rpc`): procedure and group definitions, a typed client and a server with HTTP, WebSocket, socket, stdio and worker transports, middleware, the wire message model and its serialization formats (JSON, NDJSON, JSON-RPC, binary), an OpenRPC document generator, an in-memory test client and worker start-up helpers.

Module disposition: out-of-scope (recipe: airlocks/orpc-client.ts; Q-P3-18 open: disposition word) → the oRPC recipes (`airlocks/orpc-server.ts`, `airlocks/orpc-client.ts`) over oRPC (`@orpc/contract`, `@orpc/server`, `@orpc/client`), contract-first, the same contract C21 uses for HTTP APIs. No `@better-effect/rpc` package (DL-05: RPC is a recipe, not a reimplementation)

Package fate: recipe. `effect/unstable/rpc` is not rebuilt: definitions become an oRPC contract, handlers are ops behind the oRPC recipes (`airlocks/orpc-server.ts`, `airlocks/orpc-client.ts`) `opHandler`, clients are the oRPC client lifted with `airlock`. Thirteen modules: `Rpc`, `RpcGroup`, `RpcClient`, `RpcServer`, `RpcMiddleware`, `RpcSchema`, `RpcTest` → recipe (oRPC); `RpcClientError` → core (`NamedError` failures); `RpcSerialization` → recipe (the library's serializer) with JSON-RPC open (Q-C27-02); `RpcMessage`, `Utils` → not needed (private wire protocol); `OpenRpc` → standard (OpenRPC / OpenAPI as data); `RpcWorker` → platform (`workerData`, `postMessage`). Open: Q-C21-01 and Q-C21-02 (recipe surface, reused), Q-C10-02 (worker pool, reused), Q-C27-01 (streaming handlers), Q-C27-02 (JSON-RPC interop)

## Exports (13)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `OpenRpc` | namespace-re-export | `standard` | `const doc = { openrpc: '1.3.2', info, methods } satisfies OpenrpcDocument` (`@open-rpc/meta-schema`); for the oRPC contract, OpenAPI via `new OpenAPIGenerator(…).generate(contract, { info })` | See `rpc/OpenRpc`. Generation for JSON-RPC APIs is tied to Q-C27-02 |
| `Rpc` | namespace-re-export | `out-of-scope` | `export const getUser = oc.input(z.object({ id: z.string() })).output(User).errors({ NOT_FOUND: {} })` | See `rpc/Rpc`; recipe: airlocks/orpc-server.ts (Q-P3-18 open: disposition word) |
| `RpcClient` | namespace-re-export | `out-of-scope` | `const client: ContractRouterClient<typeof contract> = createORPCClient(new RPCLink({ url }))`, calls lifted with `airlock({ classify: toApiFailure })((signal) => client.users.get({ id }, { signal }))` | See `rpc/RpcClient`. A generated `clientOps` helper is Q-C21-02; recipe: airlocks/orpc-client.ts (Q-P3-18 open: disposition word) |
| `RpcClientError` | namespace-re-export | `core` | `class RpcUnavailable extends NamedError('RpcUnavailable')<{ cause: unknown }> {}` in the op's failure union | See `rpc/RpcClientError` |
| `RpcGroup` | namespace-re-export | `out-of-scope` | `export const contract = { users: { get: getUser, create: createUser } }` and `implement(contract).router({ … })` | See `rpc/RpcGroup`; recipe: airlocks/orpc-server.ts (Q-P3-18 open: disposition word) |
| `RpcMessage` | namespace-re-export | `not-needed` | Nothing to write; `await client.users.get({ id }, { signal })` is the request, the awaited value is the response | See `rpc/RpcMessage`. The wire protocol belongs to the library |
| `RpcMiddleware` | namespace-re-export | `out-of-scope` | `os.middleware(async ({ context, next }) => next({ context: { user: await verify(context) } }))`; client side: `new RPCLink({ url, headers })` | See `rpc/RpcMiddleware`; recipe: airlocks/orpc-client.ts (Q-P3-18 open: disposition word) |
| `RpcSchema` | namespace-re-export | `out-of-scope` | `watch: oc.input(…).output(eventIterator(UserEvent))` | See `rpc/RpcSchema`. How streaming handlers meet ops is Q-C27-01; recipe: airlocks/orpc-server.ts (Q-P3-18 open: disposition word) |
| `RpcSerialization` | namespace-re-export | `out-of-scope` | `new RPCHandler(router, { customJsonSerializers })` and `new RPCLink({ url, customJsonSerializers })` | See `rpc/RpcSerialization`. JSON-RPC is Q-C27-02; recipe: airlocks/orpc-client.ts (Q-P3-18 open: disposition word) |
| `RpcServer` | namespace-re-export | `out-of-scope` | `const handler = new RPCHandler(router); app.use('/rpc/*', …handler.handle(c.req.raw, { prefix: '/rpc', context: {} })…)` | See `rpc/RpcServer`; recipe: airlocks/orpc-server.ts (Q-P3-18 open: disposition word) |
| `RpcTest` | namespace-re-export | `out-of-scope` | `const client = createRouterClient(router, { context: {} })` with `fakeDeps` from `@better-effect/test` | See `rpc/RpcTest`; recipe: airlocks/orpc-client.ts (Q-P3-18 open: disposition word) |
| `RpcWorker` | namespace-re-export | `platform` | `new Worker(url, { workerData })`, read in the worker with `decode(Init)(workerData)` | See `rpc/RpcWorker` |
| `Utils` | namespace-re-export | `not-needed` | Nothing to write; transports come from the library | See `rpc/Utils` |

## You already have this

A complete RPC framework inside a utility library: its own wire protocol, five transports and four serializations. We are keeping the part where you call a function on another machine.

**The platform already does it** (`platform`, 1)

- `rpc.RpcWorker` → `new Worker(url, { workerData })`, read in the worker with `decode(Init)(workerData)`

**A standard already covers it** (`standard`, 1)

- `rpc.OpenRpc` → `const doc = { openrpc: '1.3.2', info, methods } satisfies OpenrpcDocument` (`@open-rpc/meta-schema`); for the oRPC contract, OpenAPI via `new OpenAPIGenerator(…).generate(contract, { info })`

**The concept is gone; write this instead** (`not-needed`, 2)

- `rpc.RpcMessage` → Nothing to write; `await client.users.get({ id }, { signal })` is the request, the awaited value is the response
- `rpc.Utils` → Nothing to write; transports come from the library

**Done by a recipe over the library you already picked** (`out-of-scope`, recipe (Q-P3-18), 8)

- `rpc.Rpc` → `export const getUser = oc.input(z.object({ id: z.string() })).output(User).errors({ NOT_FOUND: {} })`
- `rpc.RpcClient` → `const client: ContractRouterClient<typeof contract> = createORPCClient(new RPCLink({ url }))`, calls lifted with `airlock({ classify: toApiFailure })((signal) => client.users.get({ id }, { signal }))`
- `rpc.RpcGroup` → `export const contract = { users: { get: getUser, create: createUser } }` and `implement(contract).router({ … })`
- `rpc.RpcMiddleware` → `os.middleware(async ({ context, next }) => next({ context: { user: await verify(context) } }))`; client side: `new RPCLink({ url, headers })`
- `rpc.RpcSchema` → `watch: oc.input(…).output(eventIterator(UserEvent))`
- `rpc.RpcSerialization` → `new RPCHandler(router, { customJsonSerializers })` and `new RPCLink({ url, customJsonSerializers })`
- `rpc.RpcServer` → `const handler = new RPCHandler(router); app.use('/rpc/*', …handler.handle(c.req.raw, { prefix: '/rpc', context: {} })…)`
- `rpc.RpcTest` → `const client = createRouterClient(router, { context: {} })` with `fakeDeps` from `@better-effect/test`

**Provided by `@better-effect/core`** (`core`, 1)

- `rpc.RpcClientError` → `class RpcUnavailable extends NamedError('RpcUnavailable')<{ cause: unknown }> {}` in the op's failure union

## Use these instead

`effect/unstable/rpc`: an RPC stack that only talks to itself. These talk to browsers, other languages and your existing HTTP server.

- [@orpc/contract](https://www.npmjs.com/package/@orpc/contract): the contract: procedures with input, output and typed errors from Standard Schema validators. Fits because: plain data shared by both sides; the same contract also yields OpenAPI (C21)
- [@orpc/server](https://www.npmjs.com/package/@orpc/server): router, middleware and handlers for fetch, Node, WebSocket and MessagePort. Fits because: async handlers with `AbortSignal`; `opHandler` runs an op in each
- [@orpc/client](https://www.npmjs.com/package/@orpc/client): typed client with links for fetch, WebSocket and MessagePort. Fits because: promises in, `airlock` out; no client runtime
- [@trpc/server](https://www.npmjs.com/package/@trpc/server): code-first alternative for single-repo TypeScript teams. Fits because: also plain async functions; not covered by a the `airlocks/` recipes (DL-05) in G2
- [json-rpc-2.0](https://www.npmjs.com/package/json-rpc-2.0): JSON-RPC 2.0 when the peer is not TypeScript or the protocol is fixed. Fits because: transport-agnostic and promise-based; see Q-C27-02

## Notes and gaps

- Package fate: recipe. G1's parity table puts RPC among the recipes, D1 DL-05 says recipes and not reimplementations, and G2 already lists an oRPC recipe. C21 chose the oRPC contract for HTTP APIs; this batch uses the same contract and the same `opHandler`, so a team has one definition of its API whether it is served as RPC, as REST with OpenAPI, or both.
- What the oRPC recipes (`airlocks/orpc-server.ts`, `airlocks/orpc-client.ts`) must provide for this package (all of it already asked in C21): `opHandler` (Q-C21-01) and possibly `clientOps` (Q-C21-02). New from this batch: a decision on streaming handlers (Q-C27-01).
- What upstream has and this mapping does not, stated plainly: (1) a compile-time requirement that the client installs a middleware's client half; (2) a schema-derived binary wire format with a schema fingerprint check; (3) defects transported to the client with a schema; (4) JSON-RPC 2.0 and OpenRPC from the same definitions (Q-C27-02); (5) raw TCP and stdio transports (JSON-RPC libraries instead); (6) a built-in worker-pool transport (Q-C10-02). What this mapping has and upstream does not: OpenAPI from the same contract, non-TypeScript clients, resumable streams, and no second runtime on either side.
- Relation to cluster (C15/C16, out of scope): upstream's cluster and workflow packages are built on this RPC layer (`primaryKey`, persisted requests). Those fates are unchanged; nothing here re-opens them.
- Target docs pages: recipe page "RPC: bring oRPC" (sections named after the upstream modules: defining procedures, groups, handlers, clients, middleware, streaming, transports, testing); out-of-scope page "JSON-RPC: bring a library" (pending Q-C27-02); "Coordination primitives" gets a pointer "Worker pools (upstream `RpcClient.makeProtocolWorker`)" pending Q-C10-02. Nothing is dropped from the docs.
- No `new-in-be` proposals in this batch: every capability either exists in a picked library, in an accepted proposal (`shield` N-C08-02, `ValueOf`/`ErrorOf` N-C08-03, `@better-effect/stream` operators N-C08-05, `splitLines` N-C18-01) or is an open question.
