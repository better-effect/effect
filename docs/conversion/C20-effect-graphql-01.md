# Conversion bundle C20-effect-graphql-01 (C20-effect-graphql-01 (R6 ledger fixes 29 Nov))


---
<!-- file: api/packages/effect/graphql/GraphQL.md -->

# packages/effect/graphql/GraphQL → better-effect

Upstream purpose: Describes one GraphQL operation as a value: its kind, name, document text (or a pre-split template used for aliasing), a schema for the variables, a schema for the result, and the middleware attached to it. Also two lenient result schemas for enums and `__typename` that accept values the server adds later.

Module disposition: out-of-scope → a typed document (`gql.tada` or GraphQL Code Generator output) or an app-owned `{ name, document, variables, result }` object with Standard Schema validators, turned into an `Op` by a small `gqlOp` helper

Package fate: see package summary (`graphql/index`)

## Exports (17)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Kind` | type | `platform` | `type Kind = 'query' \| 'mutation' \| 'subscription'` | Or `OperationTypeNode` from the `graphql` package if you already depend on it |
| `DocumentTemplate` | interface | `standard` | `import { parse, visit, print, type DocumentNode } from 'graphql'`; `const ast: DocumentNode = parse(document)` | The GraphQL specification already defines a document AST. Upstream's pre-split template exists only so `GraphQLResolver.aliased` can rename fields; `visit` does that on the real AST |
| `DocumentTemplate` | namespace | `standard` | `VariableDefinitionNode`, `FieldNode`, `FragmentDefinitionNode` from `graphql` | The template's variable, selection and fragment pieces are the spec's AST nodes with fewer fields |
| `Operation` | interface | `out-of-scope` | `type GqlDoc<V, A> = { name: string; document: string; variables: StandardSchemaV1<V>; result: StandardSchemaV1<unknown, A> }`; or the `TypedDocumentNode<A, V>` your generator emits | Part of the app-owned recipe (about 40 lines, see `graphql/index`), not a `@better-effect/*` export. The kind is which helper you called; middleware is not part of the document (see `graphql/GraphQLMiddleware`) |
| `Any` | type | `not-needed` | `GqlDoc<unknown, unknown>` where a helper must accept every document | Two type parameters, so there is little to erase |
| `Middleware` | type | `not-needed` | Nothing to write. Middleware wraps the transport in `wire()`, so no type has to carry it | Its errors show up in the op's declared `errors` (DL-02) |
| `Variables` | type | `standard` | `StandardSchemaV1.InferInput<typeof RepoIssues.variables>`; with gql.tada: `VariablesOf<typeof RepoIssuesQuery>` | Standard Schema's own inference helpers |
| `Result` | type | `standard` | `StandardSchemaV1.InferOutput<typeof RepoIssues.result>`; with gql.tada: `ResultOf<typeof RepoIssuesQuery>` | Same |
| `Error` | type | `new-in-be` | `ErrorOf<ReturnType<typeof repoIssues>>` (N-C08-03) | Reuses the accepted type helper; usually you just read the op's declared `errors` |
| `Services` | type | `core` | `Deps<ReturnType<typeof repoIssues>>` from `@better-effect/core` | Existing helper (G2 5.2); in the recipe it is `{ gql: GqlTransport }` |
| `AddMiddleware` | type | `not-needed` | Nothing to write: `wire({ gql: ({ auth }: { auth: Auth }) => withAuth(auth)(httpTransport({ url })) })` | Wrapping the transport does not change the operation's type |
| `isOperation` | const | `not-needed` | Nothing to write. If you truly hold an `unknown`: `typeof x === 'object' && x !== null && 'document' in x` | Documents are imported constants; nobody loses track of which is which |
| `query` | const | `out-of-scope` | `const repoIssues = gqlOp({ name: 'RepoIssues', document: 'query RepoIssues($owner:String!){…}', variables: z.object({ owner: z.string() }), result: z.object({ … }) })`, then `const data = await use(repoIssues({ owner: 'acme' }))` | Part of the app-owned recipe (about 40 lines, see `graphql/index`), not a `@better-effect/*` export. `gqlOp` validates variables, calls `deps.gql.execute`, fails with `GqlResponseError` on `errors`, then `decode(doc.result)(body.data)`. Validators are valibot here; any Standard Schema validator works |
| `mutation` | const | `out-of-scope` | The same `gqlOp({ … })` call with a `mutation …` document | The helper does not need to know the kind. CC-06 still applies: never wrap a mutation in `retry` unless the server makes it idempotent |
| `subscription` | const | `out-of-scope` | `async function* onIssue(v: Vars, signal: AbortSignal) { for await (const m of ws.iterate({ query, variables: v })) yield unwrap(await run(decode(IssueEvent)(m.data), {}, { signal })); }` with `ws = createClient({ url })` from `graphql-ws` | A subscription is an `AsyncIterable`; `@better-effect/stream` operators apply to it. How a mid-stream failure is typed is Q-C08-10 |
| `otherTypename` | const | `standard` | `z.custom<Exclude<NodeType, 'Issue'>>((s) => typeof s === 'string' && s !== 'Issue')` | A custom check typed as the remaining names; unknown future names pass, as upstream intends |
| `enumLiterals` | const | `standard` | `z.custom<'OPEN' \| 'CLOSED'>((s) => typeof s === 'string')` for results; `z.enum(['OPEN', 'CLOSED'])` for inputs | Lenient on the way in from the server, strict on the way out, same split as upstream |

## You already have this

A GraphQL document is a string, and its variables are an object. Both were already typed before they got five type parameters.

**Already in the language or runtime** (`platform`, 1)

- `GraphQL.Kind` (type) → `type Kind = 'query' | 'mutation' | 'subscription'`

**Covered by an open standard** (`standard`, 6)

- `GraphQL.DocumentTemplate` (interface) → `import { parse, visit, print, type DocumentNode } from 'graphql'`; `const ast: DocumentNode = parse(document)`
- `GraphQL.DocumentTemplate` (namespace) → `VariableDefinitionNode`, `FieldNode`, `FragmentDefinitionNode` from `graphql`
- `GraphQL.Variables` (type) → `StandardSchemaV1.InferInput<typeof RepoIssues.variables>`; with gql.tada: `VariablesOf<typeof RepoIssuesQuery>`
- `GraphQL.Result` (type) → `StandardSchemaV1.InferOutput<typeof RepoIssues.result>`; with gql.tada: `ResultOf<typeof RepoIssuesQuery>`
- `GraphQL.otherTypename` → `z.custom<Exclude<NodeType, 'Issue'>>((s) => typeof s === 'string' && s !== 'Issue')`
- `GraphQL.enumLiterals` → `z.custom<'OPEN' | 'CLOSED'>((s) => typeof s === 'string')` for results; `z.enum(['OPEN', 'CLOSED'])` for inputs

**The concept is gone; write this instead** (`not-needed`, 4)

- `GraphQL.Any` (type) → `GqlDoc<unknown, unknown>` where a helper must accept every document
- `GraphQL.Middleware` (type) → Nothing to write. Middleware wraps the transport in `wire()`, so no type has to carry it
- `GraphQL.AddMiddleware` (type) → Nothing to write: `wire({ gql: ({ auth }: { auth: Auth }) => withAuth(auth)(httpTransport({ url })) })`
- `GraphQL.isOperation` → Nothing to write. If you truly hold an `unknown`: `typeof x === 'object' && x !== null && 'document' in x`

**Not ours to ship; write or use this instead** (`out-of-scope`, 4)

- `GraphQL.Operation` (interface) → `type GqlDoc<V, A> = { name: string; document: string; variables: StandardSchemaV1<V>; result: StandardSchemaV1<unknown, A> }`; or the `TypedDocumentNode<A, V>` your generator emits
- `GraphQL.query` → `const repoIssues = gqlOp({ name: 'RepoIssues', document: 'query RepoIssues($owner:String!){…}', variables: z.object({ owner: z.string() }), result: z.object({ … }) })`, then `const data = await use(repoIssues({ owner: 'acme' }))`
- `GraphQL.mutation` → The same `gqlOp({ … })` call with a `mutation …` document
- `GraphQL.subscription` → `async function* onIssue(v: Vars, signal: AbortSignal) { for await (const m of ws.iterate({ query, variables: v })) yield unwrap(await run(decode(IssueEvent)(m.data), {}, { signal })); }` with `ws = createClient({ url })` from `graphql-ws`

**Provided by better-effect** (2)

- `GraphQL.Error` → `ErrorOf<ReturnType<typeof repoIssues>>` (N-C08-03) (`new-in-be`)
- `GraphQL.Services` → `Deps<ReturnType<typeof repoIssues>>` from `@better-effect/core` (`core`)

## Use these instead

`GraphQL.query`: a tagged, branded, pipeable wrapper around a string you were going to send to `fetch`.

- [gql.tada](https://www.npmjs.com/package/gql.tada): infers result and variable types from the document string, with no generation step. Fits because: produces plain typed documents; no runtime to adopt, works with any client or bare `fetch`.
- [@graphql-codegen/cli](https://www.npmjs.com/package/@graphql-codegen/cli): generates typed documents (and optionally validators) from a schema. Fits because: output is plain TypeScript you own; nothing at run time.
- [valibot](https://www.npmjs.com/package/valibot): small Standard Schema validator for variables and results. Fits because: Standard Schema v1, so `decode(schema)(input)` from `@better-effect/schema` takes it as is.

## Notes and gaps

- GraphQL clients are a product area (G1 parity table last rows, DL-05). G2 lists no GraphQL recipe, so by the recorded convention this is out of scope with a recipe and picks; Q-C20-01 (on `graphql/index`) asks whether a thin recipe should exist after all.
- Run-time result validation is optional in the recipe. Teams that trust generated types can drop the `result` validator and cast; teams that want the upstream behaviour keep it. Either way the choice is one line in `gqlOp`, not a framework setting.
- Upstream's generator (it emits these operation values from a schema) is not in this batch; if it appears in a tooling batch, the answer is GraphQL Code Generator or gql.tada.
- Encoding of variables (decoded → wire form) depends on Q-C08-11 (schema encode direction). With validators that only validate, variables are sent as given.

---
<!-- file: api/packages/effect/graphql/GraphQLClient.md -->

# packages/effect/graphql/GraphQLClient → better-effect

Upstream purpose: Builds a client object with one method per operation in a group: queries and mutations return an effect (optionally returning partial data together with response errors), subscriptions return a stream that resubscribes on retryable failures. Adds cursor paging over Relay-style connections and a mock client for tests.

Module disposition: out-of-scope → module-level op functions made with the `gqlOp` recipe over a `GqlTransport` port in `deps`; a `for` loop for paging; a plain fake object for tests

Package fate: see package summary (`graphql/index`)

## Exports (21)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `PartialResult` | interface | `out-of-scope` | `type PartialData<A> = { data: A; errors: readonly GraphQLFormattedError[] }` (`GraphQLFormattedError` from `graphql`), returned by a second helper `gqlOpPartial` that does not fail on `errors` | Part of the app-owned recipe (about 40 lines, see `graphql/index`), not a `@better-effect/*` export. Two functions instead of a `partial: true` flag that changes the return type |
| `OperationMethod` | interface | `out-of-scope` | `(variables: V, opts?: { headers?: HeadersInit }) => Op<A, GqlResponseError \| GqlTransportError \| ParseError, { gql: GqlTransport }>` | What `gqlOp(doc)` returns. No overloads; `opts.context` has no equivalent because deps are passed to `run`/`provide` |
| `SubscriptionMethod` | interface | `out-of-scope` | `(variables: V, signal: AbortSignal) => AsyncIterable<A>` | Consumed with `for await` or `@better-effect/stream`; error typing is Q-C08-10 |
| `Method` | type | `not-needed` | Nothing to write; a query function and a subscription function are two different function types | No conditional type that picks by kind (CC-09) |
| `GraphQLClient` | type | `not-needed` | `import * as github from './github.ops.ts'`, or `const github = { repoIssues, viewer }`; the type is `typeof github` | A mapped type keyed by operation name is what an object literal already is |
| `FromGroup` | type | `not-needed` | `typeof github` | No group to derive from |
| `defaultSubscriptionRetry` | const | `package` | `@better-effect/schedule` policy function: `({ attempt, error }) => Math.max(Math.min(500 * 1.5 ** (attempt - 1), 5_000), error?.retryAfterMs ?? 0)` | Exponential from 500 ms, capped at 5 s, never shorter than the server's Retry-After. Assumes `attempt` starts at 1. With `graphql-ws` the client already reconnects (`retryAttempts`, `retryWait`), so this is only for the SSE or hand-rolled path |
| `make` | const | `out-of-scope` | No client to build. `wire({ gql: () => httpTransport({ url, headers }) })` once, then `await use(repoIssues({ owner }))` anywhere `deps.gql` is declared | Upstream needs the group to collect middleware requirements; here the transport is already wrapped when it is wired |
| `PageInfo` | interface | `standard` | `type PageInfo = { hasNextPage: boolean; endCursor: string \| null }` | GraphQL Cursor Connections Specification; write the two fields you select |
| `Connection` | interface | `standard` | `type Connection = { pageInfo: PageInfo }` | Same specification |
| `NodesConnection` | interface | `standard` | `type NodesConnection<N> = { pageInfo: PageInfo; nodes: readonly (N \| null)[] \| null }` | Same specification |
| `MissingAfterVariable` | interface | `not-needed` | Nothing to write: constrain the helper with `V extends { after?: string \| null }` and let the compiler report the mismatch | No error-message-as-interface types (CC-09) |
| `InvalidAfterVariable` | interface | `not-needed` | Same constraint: `V extends { after?: string \| null }` | Same |
| `PagingVariables` | type | `platform` | `Omit<V, 'after'>` | Built-in utility type |
| `pages` | const | `platform` | `for (let after: string \| undefined; ; ) { const c = pick(await use(repoIssues({ ...vars, after }))); if (!c) break; handle(c); if (!c.pageInfo.hasNextPage) break; if (!c.pageInfo.endCursor \|\| c.pageInfo.endCursor === after) return fail(new PagingStuck({ cursor: after ?? null })); after = c.pageInfo.endCursor; }` | A loop inside an op: pages are fetched only while the loop runs, `break` stops further requests. Wrap it in an `async function*` if you want to hand out an `AsyncIterable` (then Q-C08-10) |
| `items` | const | `platform` | Inside the same loop: `for (const node of c.nodes ?? []) handle(node);` (add `if (node === null) continue;` if you do not want the holes) | Upstream keeps `null` entries; here you decide in one line |
| `TestCallOptions` | interface | `not-needed` | Nothing to write; a fake receives the same arguments as the real function | No separate test-side option type |
| `TestHandler` | type | `not-needed` | `typeof repoIssues`, or for the transport: `GqlTransport['execute']` | A fake has the type of the thing it replaces |
| `TestHandlers` | type | `not-needed` | `Partial<typeof github>`, or just a fake `GqlTransport` | Same |
| `makeTest` | const | `package` | `@better-effect/test`: `await run(listIssues('acme'), fakeDeps({ gql: { execute: async () => ({ body: { data: { repository: { issues: { totalCount: 6 } } } } }) } }))` | Fake the transport port and the real validate/decode path is exercised too. An operation you did not script throws, which is a defect and so cannot be swallowed by `recover` (assumed `fakeDeps` behaviour for missing members) |
| `layerTest` | const | `not-needed` | `run(op, { gql: fakeTransport })` | No layers (CC-08); the composition root is `wire()`. Tests pass fakes as the deps argument (CC-03) |

## You already have this

A client with one method per operation. Also known as: some exported functions.

**Already in the language or runtime** (`platform`, 3)

- `GraphQLClient.PagingVariables` (type) → `Omit<V, 'after'>`
- `GraphQLClient.pages` → `for (let after: string | undefined; ; ) { const c = pick(await use(repoIssues({ ...vars, after }))); if (!c) break; handle(c); if (!c.pageInfo.hasNextPage) break; if (!c.pageInfo.endCursor || c.pageInfo.endCursor === after) return fail(new PagingStuck({ cursor: after ?? null })); after = c.pageInfo.endCursor; }`
- `GraphQLClient.items` → Inside the same loop: `for (const node of c.nodes ?? []) handle(node);` (add `if (node === null) continue;` if you do not want the holes)

**Covered by an open standard** (`standard`, 3)

- `GraphQLClient.PageInfo` (interface) → `type PageInfo = { hasNextPage: boolean; endCursor: string | null }`
- `GraphQLClient.Connection` (interface) → `type Connection = { pageInfo: PageInfo }`
- `GraphQLClient.NodesConnection` (interface) → `type NodesConnection<N> = { pageInfo: PageInfo; nodes: readonly (N | null)[] | null }`

**The concept is gone; write this instead** (`not-needed`, 9)

- `GraphQLClient.Method` (type) → Nothing to write; a query function and a subscription function are two different function types
- `GraphQLClient.GraphQLClient` (type) → `import * as github from './github.ops.ts'`, or `const github = { repoIssues, viewer }`; the type is `typeof github`
- `GraphQLClient.FromGroup` (type) → `typeof github`
- `GraphQLClient.MissingAfterVariable` (interface) → Nothing to write: constrain the helper with `V extends { after?: string | null }` and let the compiler report the mismatch
- `GraphQLClient.InvalidAfterVariable` (interface) → Same constraint: `V extends { after?: string | null }`
- `GraphQLClient.TestCallOptions` (interface) → Nothing to write; a fake receives the same arguments as the real function
- `GraphQLClient.TestHandler` (type) → `typeof repoIssues`, or for the transport: `GqlTransport['execute']`
- `GraphQLClient.TestHandlers` (type) → `Partial<typeof github>`, or just a fake `GqlTransport`
- `GraphQLClient.layerTest` → `run(op, { gql: fakeTransport })`

**Not ours to ship; write or use this instead** (`out-of-scope`, 4)

- `GraphQLClient.PartialResult` (interface) → `type PartialData<A> = { data: A; errors: readonly GraphQLFormattedError[] }` (`GraphQLFormattedError` from `graphql`), returned by a second helper `gqlOpPartial` that does not fail on `errors`
- `GraphQLClient.OperationMethod` (interface) → `(variables: V, opts?: { headers?: HeadersInit }) => Op<A, GqlResponseError | GqlTransportError | ParseError, { gql: GqlTransport }>`
- `GraphQLClient.SubscriptionMethod` (interface) → `(variables: V, signal: AbortSignal) => AsyncIterable<A>`
- `GraphQLClient.make` → No client to build. `wire({ gql: () => httpTransport({ url, headers }) })` once, then `await use(repoIssues({ owner }))` anywhere `deps.gql` is declared

**Provided by better-effect** (2)

- `GraphQLClient.defaultSubscriptionRetry` → `@better-effect/schedule` policy function: `({ attempt, error }) => Math.max(Math.min(500 * 1.5 ** (attempt - 1), 5_000), error?.retryAfterMs ?? 0)` (`package`)
- `GraphQLClient.makeTest` → `@better-effect/test`: `await run(listIssues('acme'), fakeDeps({ gql: { execute: async () => ({ body: { data: { repository: { issues: { totalCount: 6 } } } } }) } }))` (`package`)

## Use these instead

`GraphQLClient.make`: assembles a client from a group of operations so you can call the operations.

- [@urql/core](https://www.npmjs.com/package/@urql/core): framework-free GraphQL client core: document caching, exchanges, subscriptions. Fits because: promise API (`client.query(doc, vars).toPromise()`) that one `airlock` turns into an `Op`; accepts typed documents.
- [graphql-ws](https://www.npmjs.com/package/graphql-ws): client (and server) for the graphql-ws WebSocket protocol. Fits because: `client.iterate()` returns an `AsyncIterable`; reconnect and keep-alive are built in.
- [msw](https://www.npmjs.com/package/msw): intercepts HTTP at the network level for tests, with GraphQL handlers. Fits because: for the cases where faking the `gql` port is not enough; no test layer needed.

## Notes and gaps

- The whole client is: a transport port (`graphql/GraphQLProtocol`), the `gqlOp` helper (`graphql/GraphQL`) and tagged failures (`graphql/GraphQLClientError`). Nothing here needs a `@better-effect/*` export beyond `op`, `decode`, `retry` and `fakeDeps`.
- Paging: upstream returns a pull-based stream. The honest equivalent in better-effect is a loop in the op body. A reusable `paginate` operator was considered and not proposed: the loop is seven lines and every API's stop condition differs slightly.
- Subscription resubscribe: with `graphql-ws` it is client configuration. For graphql-sse or a hand-written SSE reader, wrap the connect step in `retry(connect, { policy, retryOnError: 'GqlTransportError' })`; an unbounded retry is not allowed (CC-06), so give it a `times` or `maxElapsed`.
- Spans: upstream opens a span per call. Here: `traced('graphql.RepoIssues', repoIssues(vars))` or do it once inside `gqlOp` (CC-07).

---
<!-- file: api/packages/effect/graphql/GraphQLClientError.md -->

# packages/effect/graphql/GraphQLClientError → better-effect

Upstream purpose: The failure model of the client: one wrapper error naming the operation and holding one of five reasons (the server returned `errors`, the transport failed, variables did not encode, the response did not decode, paging could not continue), each saying whether a retry is safe and how long the server asked to wait. Includes the schema for one entry of a response's `errors` array and the WebSocket close-code rule.

Module disposition: out-of-scope → app-defined `NamedError` classes from `@better-effect/core` (`GqlResponseError`, `GqlTransportError`), `ParseError` from `@better-effect/schema`, joined in a flat union

Package fate: see package summary (`graphql/index`)

## Exports (11)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `GraphQLError` | const | `standard` | `const GqlError = z.looseObject({ message: z.string(), locations: z.optional(z.array(z.object({ line: z.number(), column: z.number() }))), path: z.optional(z.array(z.union([z.string(), z.number()]))), extensions: z.optional(z.record(z.string(), z.unknown())) })` | The error shape is fixed by the GraphQL specification (section Errors); extra keys are allowed |
| `GraphQLError` | type | `standard` | `import type { GraphQLFormattedError } from 'graphql'`, or `z.output<typeof GqlError>` | The reference implementation already exports this type |
| `ResponseError` | class | `out-of-scope` | `class GqlResponseError extends NamedError('GqlResponseError')<{ operation: string; errors: readonly GraphQLFormattedError[]; data?: unknown; status?: number; retryAfterMs?: number }> {}` | App-defined. `retryAfterMs` is a number of milliseconds computed once by the transport from the Retry-After header (durations are ms by convention) |
| `isFatalCloseCode` | const | `out-of-scope` | `createClient({ url, shouldRetry: (e) => !(e instanceof CloseEvent && myFatalCodes.has(e.code)) })` from `graphql-ws` | `graphql-ws` already stops reconnecting on the protocol's fatal 44xx codes; `shouldRetry` is where you add your own. The protocol library owns this table, not an effect library |
| `TransportError` | class | `out-of-scope` | `class GqlTransportError extends NamedError('GqlTransportError')<{ operation: string; status?: number; retryAfterMs?: number; closeCode?: number; cause?: unknown }> {}` | App-defined; raised by the transport via `airlock({ classify: (cause) => new GqlTransportError({ operation, cause }) })(…)` |
| `EncodeError` | class | `package` | `ParseError` from `@better-effect/schema`: `const vars = await use(decode(doc.variables)(input))` | Bad variables are a validation failure like any other; nothing is sent. Encode direction is Q-C08-11 |
| `DecodeError` | class | `package` | `ParseError` from `@better-effect/schema`: `return use(decode(doc.result)(body.data))` | Same class for both directions; the op that failed tells you which |
| `PaginationError` | class | `out-of-scope` | `class PagingStuck extends NamedError('PagingStuck')<{ cursor: string \| null }> {}` | App-defined, raised by the paging loop when the server says there is more but gives no new cursor |
| `Reason` | type | `not-needed` | `type GqlFailure = GqlResponseError \| GqlTransportError \| ParseError` | A flat union of tagged classes; no reason wrapper (same call as `chat/ChatError`, C13) |
| `GraphQLClientError` | class | `not-needed` | No wrapper. `recover(op, { GqlResponseError: (e) => …, GqlTransportError: (e) => … })`; retry decision: `retry(op, { times: 3, retryOnError: 'GqlTransportError', policy: ({ error }) => error?.retryAfterMs })` | `recover` matches on `name` directly, so nesting buys nothing. `operation` is a field on each class. `isRetryable` becomes the retry options at the call site (CC-06) |
| `isGraphQLClientError` | const | `platform` | `e instanceof GqlTransportError`, or `switch (e.name)` | Plain classes; inside `recover` the handler is already narrowed |

## You already have this

An error that contains a reason that contains the error. The union type was available the whole time.

**Already in the language or runtime** (`platform`, 1)

- `GraphQLClientError.isGraphQLClientError` → `e instanceof GqlTransportError`, or `switch (e.name)`

**Covered by an open standard** (`standard`, 2)

- `GraphQLClientError.GraphQLError` → `const GqlError = z.looseObject({ message: z.string(), locations: z.optional(z.array(z.object({ line: z.number(), column: z.number() }))), path: z.optional(z.array(z.union([z.string(), z.number()]))), extensions: z.optional(z.record(z.string(), z.unknown())) })`
- `GraphQLClientError.GraphQLError` (type) → `import type { GraphQLFormattedError } from 'graphql'`, or `z.output<typeof GqlError>`

**The concept is gone; write this instead** (`not-needed`, 2)

- `GraphQLClientError.Reason` (type) → `type GqlFailure = GqlResponseError | GqlTransportError | ParseError`
- `GraphQLClientError.GraphQLClientError` → No wrapper. `recover(op, { GqlResponseError: (e) => …, GqlTransportError: (e) => … })`; retry decision: `retry(op, { times: 3, retryOnError: 'GqlTransportError', policy: ({ error }) => error?.retryAfterMs })`

**Not ours to ship; write or use this instead** (`out-of-scope`, 4)

- `GraphQLClientError.ResponseError` → `class GqlResponseError extends NamedError('GqlResponseError')<{ operation: string; errors: readonly GraphQLFormattedError[]; data?: unknown; status?: number; retryAfterMs?: number }> {}`
- `GraphQLClientError.isFatalCloseCode` → `createClient({ url, shouldRetry: (e) => !(e instanceof CloseEvent && myFatalCodes.has(e.code)) })` from `graphql-ws`
- `GraphQLClientError.TransportError` → `class GqlTransportError extends NamedError('GqlTransportError')<{ operation: string; status?: number; retryAfterMs?: number; closeCode?: number; cause?: unknown }> {}`
- `GraphQLClientError.PaginationError` → `class PagingStuck extends NamedError('PagingStuck')<{ cursor: string | null }> {}`

**Provided by better-effect** (2)

- `GraphQLClientError.EncodeError` → `ParseError` from `@better-effect/schema`: `const vars = await use(decode(doc.variables)(input))` (`package`)
- `GraphQLClientError.DecodeError` → `ParseError` from `@better-effect/schema`: `return use(decode(doc.result)(body.data))` (`package`)

## Use these instead

`GraphQLClientError`: five reasons, one wrapper, and a getter that asks the reason what the wrapper should say.

- Nothing to install: `NamedError` from `@better-effect/core` for your own failure classes; types from the picks below
- [graphql](https://www.npmjs.com/package/graphql): reference implementation; exports `GraphQLFormattedError`, `ExecutionResult` and the AST types. Fits because: types only at the call sites that need them (`import type`), no runtime cost.
- [graphql-ws](https://www.npmjs.com/package/graphql-ws): owns the graphql-ws close codes and the reconnect decision. Fits because: `shouldRetry` and `retryAttempts` are plain options.
- [valibot](https://www.npmjs.com/package/valibot): validator for the `errors` entries if you want them checked. Fits because: Standard Schema v1.

## Notes and gaps

- Whether a failure is retryable is not a property on the error in better-effect; it is the `retryIf` / `retryOnError` / `policy` of the `retry` call, where idempotency is also known (CC-06). The fields the decision needs (`status`, `retryAfterMs`, `closeCode`) are on the classes.
- Upstream's errors are schema-backed so they can cross process boundaries. If that is needed here, it is the already recorded Q-C11-09 (schema-backed `NamedError`).
- Retry-After parsing (seconds or an HTTP date) is `Number(h)` or `Date.parse(h) - now()`; it lives in the transport recipe, four lines.

---
<!-- file: api/packages/effect/graphql/GraphQLGroup.md -->

# packages/effect/graphql/GraphQLGroup → better-effect

Upstream purpose: A named bundle of operations plus middleware attached to the bundle, with a constructor that rejects duplicate operation names and a merge function. The client is built from a group.

Module disposition: not-needed → an ES module (or object literal) of op functions; `import * as github from './github.ops.ts'`

Package fate: see package summary (`graphql/index`)

## Exports (6)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `GraphQLGroup` | interface | `not-needed` | `import * as github from './github.ops.ts'`, or `const github = { repoIssues, viewer }` | The group exists upstream to carry middleware types into the client; middleware is on the transport here |
| `Any` | type | `not-needed` | Nothing to write; if a helper takes any such object: `Record<string, (v: never) => unknown>` | No erased group type |
| `Operations` | type | `not-needed` | `(typeof github)[keyof typeof github]` | Indexed access on the object type |
| `isGraphQLGroup` | const | `not-needed` | Nothing to write | There is no group value to recognise |
| `make` | const | `not-needed` | `export const github = { repoIssues, viewer };` | A duplicate key in an object literal is already a compile error (TS1117), and duplicate `export const` names are too |
| `merge` | const | `platform` | `const api = { ...issues, ...users };` | Object spread. Group-level middleware has no equivalent because each op already points at the transport it uses (`deps.gql`, `deps.billingGql`) |

## You already have this

A group of operations. JavaScript calls this a file.

**Already in the language or runtime** (`platform`, 1)

- `GraphQLGroup.merge` → `const api = { ...issues, ...users };`

**The concept is gone; write this instead** (`not-needed`, 5)

- `GraphQLGroup.GraphQLGroup` (interface) → `import * as github from './github.ops.ts'`, or `const github = { repoIssues, viewer }`
- `GraphQLGroup.Any` (type) → Nothing to write; if a helper takes any such object: `Record<string, (v: never) => unknown>`
- `GraphQLGroup.Operations` (type) → `(typeof github)[keyof typeof github]`
- `GraphQLGroup.isGraphQLGroup` → Nothing to write
- `GraphQLGroup.make` → `export const github = { repoIssues, viewer };`

## Use these instead

`GraphQLGroup.make`: for when `export` felt too informal.

- Nothing to install: ES modules and object literals
- [@graphql-codegen/cli](https://www.npmjs.com/package/@graphql-codegen/cli): generates one typed-document module per schema, if you want the grouping done for you. Fits because: plain generated TypeScript, no runtime.

## Notes and gaps

- Two APIs with different middleware (auth, headers) are two transports in deps, for example `{ gql: GqlTransport; billingGql: GqlTransport }`, each wrapped once in `wire()`.

---
<!-- file: api/packages/effect/graphql/GraphQLMiddleware.md -->

# packages/effect/graphql/GraphQLMiddleware → better-effect

Upstream purpose: Client middleware as a service: a declared tag whose implementation wraps every query/mutation (`execute`) and every subscription (`subscribe`), may rewrite the request, see the raw result, add its own error type and require per-call services. A helper builds one from a request-rewriting function.

Module disposition: not-needed → a plain function `(next: GqlTransport) => GqlTransport` applied in `wire()`

Package fate: see package summary (`graphql/index`)

## Exports (8)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Implementation` | interface | `not-needed` | `type GqlMiddleware = (next: GqlTransport) => GqlTransport`, where `type GqlTransport = { execute(req: GqlRequest, signal: AbortSignal): Promise<GqlAnswer>; subscribe(req: GqlRequest, signal: AbortSignal): AsyncIterable<GqlAnswer> }` and `type GqlAnswer = { body: GqlBody; status?: number; headers?: Headers }` | Same two entry points. A transport method may equally return an `Op` if you want typed transport failures at this level |
| `ServiceClass` | interface | `not-needed` | Nothing to write | No service tags or class-expression services (CC-03, C-07) |
| `AnyService` | interface | `not-needed` | Nothing to write | No service tags or class-expression services (CC-03, C-07) |
| `Identifier` | type | `not-needed` | Nothing to write | No service identifiers; deps are addressed by name (CC-03) |
| `Error` | type | `not-needed` | Declare what the wrapper can add in the op spec: `op<{ errors: GqlFailure \| TokenExpired; deps: { gql: GqlTransport } }>()` | Declared, not extracted (DL-02) |
| `Requires` | type | `not-needed` | Factory parameters: `const withAuth = (auth: Auth): GqlMiddleware => (next) => ({ …next, execute: async (r, s) => next.execute(await sign(auth, r), s) })` | What a middleware needs is an argument when it is created in `wire()`. Per-call values (a request ID) travel in `opts.headers` |
| `Service` | const | `not-needed` | `wire({ auth: () => makeAuth(), gql: ({ auth }: { auth: Auth }) => withAuth(auth)(httpTransport({ url })) })` | No layers (CC-08); the composition root is `wire()`. Order of middleware is the order of function application, visible on one line |
| `mapRequest` | const | `platform` | `const mapRequest = (f: (r: GqlRequest) => GqlRequest \| Promise<GqlRequest>): GqlMiddleware => (next) => ({ execute: async (r, s) => next.execute(await f(r), s), subscribe: async function* (r, s) { yield* next.subscribe(await f(r), s); } })` | A closure. For header-only changes most clients take a `fetch` or `headers` option and you need no middleware at all |

## You already have this

Middleware as a service class with an identifier, an error channel and a requirements channel. Or: a function that takes a function.

**Already in the language or runtime** (`platform`, 1)

- `GraphQLMiddleware.mapRequest` → `const mapRequest = (f: (r: GqlRequest) => GqlRequest | Promise<GqlRequest>): GqlMiddleware => (next) => ({ execute: async (r, s) => next.execute(await f(r), s), subscribe: async function* (r, s) { yield* next.subscribe(await f(r), s); } })`

**The concept is gone; write this instead** (`not-needed`, 7)

- `GraphQLMiddleware.Implementation` (interface) → `type GqlMiddleware = (next: GqlTransport) => GqlTransport`, where `type GqlTransport = { execute(req: GqlRequest, signal: AbortSignal): Promise<GqlAnswer>; subscribe(req: GqlRequest, signal: AbortSignal): AsyncIterable<GqlAnswer> }` and `type GqlAnswer = { body: GqlBody; status?: number; headers?: Headers }`
- `GraphQLMiddleware.ServiceClass` (interface) → Nothing to write
- `GraphQLMiddleware.AnyService` (interface) → Nothing to write
- `GraphQLMiddleware.Identifier` (type) → Nothing to write
- `GraphQLMiddleware.Error` (type) → Declare what the wrapper can add in the op spec: `op<{ errors: GqlFailure | TokenExpired; deps: { gql: GqlTransport } }>()`
- `GraphQLMiddleware.Requires` (type) → Factory parameters: `const withAuth = (auth: Auth): GqlMiddleware => (next) => ({ …next, execute: async (r, s) => next.execute(await sign(auth, r), s) })`
- `GraphQLMiddleware.Service` → `wire({ auth: () => makeAuth(), gql: ({ auth }: { auth: Auth }) => withAuth(auth)(httpTransport({ url })) })`

## Use these instead

`GraphQLMiddleware.Service`: dependency injection for the act of adding a header.

- Nothing to install: a closure over the transport; `fetch`'s own `headers` and `signal`
- [@urql/core](https://www.npmjs.com/package/@urql/core): ships a ready-made middleware model (exchanges: auth, retry, dedup, cache) if you want one. Fits because: exchanges are plain functions; the client stays promise-based.
- [graphql-ws](https://www.npmjs.com/package/graphql-ws): `connectionParams` (sync or async function) covers auth for WebSocket subscriptions. Fits because: no middleware needed for the common case.

## Notes and gaps

- Because middleware is applied where the transport is built, ops do not mention it and their `deps` stay `{ gql: GqlTransport }`. Upstream threads middleware requirements through the operation, group and client types; none of that typing is needed.
- Reading response-wide fields (such as a rate-limit object selected on every query) is done in a wrapper that looks at the raw body before `gqlOp` validates it, same as upstream.

---
<!-- file: api/packages/effect/graphql/GraphQLProtocol.md -->

# packages/effect/graphql/GraphQLProtocol → better-effect

Upstream purpose: The transport behind the client: a service with `execute` (query/mutation → raw JSON body with status and headers) and `subscribe` (subscription → stream of raw events). Ships two implementations: GraphQL over HTTP (POST or GET, subscriptions over server-sent events or delegated to a WebSocket) and the graphql-ws WebSocket protocol with connection init, keep-alive, idle close and reconnect.

Module disposition: out-of-scope → an app-owned `GqlTransport` port in `deps`, implemented with `fetch` for HTTP and the `graphql-ws` / `graphql-sse` clients for subscriptions

Package fate: see package summary (`graphql/index`)

## Exports (9)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `GraphQLRequest` | interface | `standard` | `type GqlRequest = { query: string; operationName?: string; variables?: unknown; extensions?: Record<string, unknown>; headers?: HeadersInit }` | The first four fields are the GraphQL over HTTP request parameters; `RequestParams` in `graphql-http` is the same shape. URL parameters go in the URL |
| `ExecutionResult` | const | `standard` | `const GqlBody = z.object({ data: z.optional(z.unknown()), errors: z.optional(z.array(GqlError)), extensions: z.optional(z.record(z.string(), z.unknown())) })` | Response shape from the GraphQL specification (section Response); validate it once in the transport |
| `ExecutionResult` | type | `standard` | `import type { FormattedExecutionResult } from 'graphql'`, or `z.output<typeof GqlBody>` | Already exported by the reference implementation |
| `GraphQLProtocol` | class | `out-of-scope` | `deps: { gql: GqlTransport }`; call `await deps.gql.execute(req, signal)` or `for await (const m of deps.gql.subscribe(req, signal))` | App-owned port, a plain interface. No service tags or class-expression services (CC-03, C-07) |
| `Url` | type | `platform` | `string \| URL \| ((req: GqlRequest) => string \| URL)` | A union type; resolve it with `typeof url === 'function' ? url(req) : url` |
| `makeHttp` | const | `out-of-scope` | `const httpTransport = ({ url, headers }: Opts): Pick<GqlTransport, 'execute'> => ({ execute: async (req, signal) => { const res = await fetch(url, { method: 'POST', signal, headers: { 'content-type': 'application/json', accept: 'application/graphql-response+json, application/json', ...headers }, body: JSON.stringify(req) }); return { status: res.status, headers: res.headers, body: await res.json() }; } })` | `fetch` is the HTTP client (C-03). `gqlOp` lifts it with `airlock({ classify: (cause) => new GqlTransportError({ operation, cause }) })((signal) => deps.gql.execute(req, signal))`. Subscriptions over SSE: `createClient({ url }).iterate(req)` from `graphql-sse` |
| `layerHttp` | const | `not-needed` | `wire({ gql: () => httpTransport({ url: env.GITHUB_GRAPHQL_URL, headers: { authorization: 'Bearer ' + token } }) })` | No layers (CC-08); the composition root is `wire()` |
| `makeWebSocket` | const | `out-of-scope` | `const ws = createClient({ url, connectionParams: async () => ({ token: await getToken() }), keepAlive: 10_000, lazyCloseTimeout: 30_000, retryAttempts: 5 })` from `graphql-ws`; then `ws.iterate({ query, variables })` | Connection init/ack, ping/pong, idle close, one socket for all operations and reconnect are the library's job. Queries and mutations work over the same client |
| `layerWebSocket` | const | `not-needed` | `wire({ ws: () => resource(async () => createClient({ url }), (c) => c.dispose()) })` | No layers (CC-08); the composition root is `wire()`; `resource` from `@better-effect/core` gives the socket a lifetime that ends with the deps (CC-05) |

## You already have this

A thousand lines to POST some JSON and to re-implement a WebSocket protocol whose authors already publish a client.

**Already in the language or runtime** (`platform`, 1)

- `GraphQLProtocol.Url` (type) → `string | URL | ((req: GqlRequest) => string | URL)`

**Covered by an open standard** (`standard`, 3)

- `GraphQLProtocol.GraphQLRequest` (interface) → `type GqlRequest = { query: string; operationName?: string; variables?: unknown; extensions?: Record<string, unknown>; headers?: HeadersInit }`
- `GraphQLProtocol.ExecutionResult` → `const GqlBody = z.object({ data: z.optional(z.unknown()), errors: z.optional(z.array(GqlError)), extensions: z.optional(z.record(z.string(), z.unknown())) })`
- `GraphQLProtocol.ExecutionResult` (type) → `import type { FormattedExecutionResult } from 'graphql'`, or `z.output<typeof GqlBody>`

**The concept is gone; write this instead** (`not-needed`, 2)

- `GraphQLProtocol.layerHttp` → `wire({ gql: () => httpTransport({ url: env.GITHUB_GRAPHQL_URL, headers: { authorization: 'Bearer ' + token } }) })`
- `GraphQLProtocol.layerWebSocket` → `wire({ ws: () => resource(async () => createClient({ url }), (c) => c.dispose()) })`

**Not ours to ship; write or use this instead** (`out-of-scope`, 3)

- `GraphQLProtocol.GraphQLProtocol` → `deps: { gql: GqlTransport }`; call `await deps.gql.execute(req, signal)` or `for await (const m of deps.gql.subscribe(req, signal))`
- `GraphQLProtocol.makeHttp` → `const httpTransport = ({ url, headers }: Opts): Pick<GqlTransport, 'execute'> => ({ execute: async (req, signal) => { const res = await fetch(url, { method: 'POST', signal, headers: { 'content-type': 'application/json', accept: 'application/graphql-response+json, application/json', ...headers }, body: JSON.stringify(req) }); return { status: res.status, headers: res.headers, body: await res.json() }; } })`
- `GraphQLProtocol.makeWebSocket` → `const ws = createClient({ url, connectionParams: async () => ({ token: await getToken() }), keepAlive: 10_000, lazyCloseTimeout: 30_000, retryAttempts: 5 })` from `graphql-ws`; then `ws.iterate({ query, variables })`

## Use these instead

`GraphQLProtocol.layerWebSocket`: the graphql-ws protocol, rewritten from the spec, so it can be provided as a layer.

- Nothing to install: `fetch` with `AbortSignal` for queries and mutations, on every target runtime (C-02)
- [graphql-ws](https://www.npmjs.com/package/graphql-ws): the reference client for the graphql-ws protocol. Fits because: `iterate()` gives an `AsyncIterable`, `dispose()` fits `resource`; zero dependencies.
- [graphql-sse](https://www.npmjs.com/package/graphql-sse): client for GraphQL over server-sent events. Fits because: same author and same `iterate()` shape as graphql-ws; uses `fetch` and takes a `signal`.
- [graphql-http](https://www.npmjs.com/package/graphql-http): reference implementation of the GraphQL over HTTP spec (types, a small client, server handlers). Fits because: use its `RequestParams` type or its client instead of hand-writing the `fetch` call; spec-first, zero dependencies.

## Notes and gaps

- Upstream's HTTP transport runs on its own HTTP client module. better-effect has no HTTP client; `fetch` plus `airlock` is the client (R3 section 3, same mapping as `tryPromise`).
- Cancellation: pass the op's `signal` to `fetch` and stop a subscription by leaving the `for await` loop (the iterator's `return()` closes the server-side operation in graphql-ws). This is CC-02 with no extra code.
- Per-attempt timeout on queries: `timeout(repoIssues(vars), 10_000)`; for mutations remember CC-06 before adding `retry`.
- GET for queries (cacheable, persisted queries) is a choice inside your `httpTransport`: put `query` and `variables` in `URLSearchParams`. Not shown as a row because upstream exposes it only as an option.
- Idle timeout on a quiet subscription stream is the already recorded Q-P03-02.

---
<!-- file: api/packages/effect/graphql/GraphQLResolver.md -->

# packages/effect/graphql/GraphQLResolver → better-effect

Upstream purpose: Batches many single-key lookups into one GraphQL call on top of the request-batching machinery: match results to keys by position, match them by a key read from each item, or repeat one operation under generated aliases in a single document. A helper turns a resolver into a `(key) => effect` function.

Module disposition: package → `@better-effect/cache` `batch(loader)`, with the GraphQL call inside the loader

Package fate: see package summary (`graphql/index`)

## Exports (4)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `request` | const | `package` | `const getRepo = batch(loadRepos);` then `await use(getRepo(id))` | `batch` already returns `(key) => Op`; there is no separate resolver value to convert |
| `ordered` | const | `package` | `const getRepo = batch<string, Repository, GqlFailure \| NotFound>(async (ids, { signal }) => { const r = await run(repoNodes({ ids: [...ids] }), deps, { signal }); return r.kind === 'ok' ? ok(r.value.nodes.map((n, i) => n?.__typename === 'Repository' ? ok(n) : err(new NotFound({ id: ids[i]! })))) : r }, { maxBatch: 100 })` | One `Result` per key in key order (loader contract proposed in Q-C11-02). The `typename` filter is the `?.__typename ===` check; a missing entry is your own tagged `NotFound` |
| `findById` | const | `package` | Same `batch(…)`, loader body: `const byId = new Map(r.search.nodes.map((n) => [n.id, n])); return ids.map((id) => byId.has(id) ? ok(byId.get(id)!) : err(new NotFound({ id })));` | A `Map` built from the response; order and gaps in the server's answer stop mattering |
| `aliased` | const | `out-of-scope` | Loader body builds one document with a variable and an alias per key: `const query = 'query(' + ids.map((_, i) => '$n' + i + ':Int!') + '){' + ids.map((_, i) => 'a' + i + ':repository(owner:"acme",name:"app"){pullRequest(number:$n' + i + '){title}}') + '}';` then `const { body } = await deps.gql.execute({ query, variables: Object.fromEntries(ids.map((n, i) => ['n' + i, n])) }, signal);` and `return ids.map((_, i) => ok(body.data['a' + i]));` | Still `batch(loader)`; only the document building is yours. Values always travel as variables, never interpolated. For arbitrary documents use `parse`/`visit`/`print` from `graphql` instead of a template string |

## You already have this

DataLoader was invented for GraphQL. It is reassuring to see it find its way back.

**Not ours to ship; write or use this instead** (`out-of-scope`, 1)

- `GraphQLResolver.aliased` → Loader body builds one document with a variable and an alias per key: `const query = 'query(' + ids.map((_, i) => '$n' + i + ':Int!') + '){' + ids.map((_, i) => 'a' + i + ':repository(owner:"acme",name:"app"){pullRequest(number:$n' + i + '){title}}') + '}';` then `const { body } = await deps.gql.execute({ query, variables: Object.fromEntries(ids.map((n, i) => ['n' + i, n])) }, signal);` and `return ids.map((_, i) => ok(body.data['a' + i]));`

**Provided by better-effect** (3)

- `GraphQLResolver.request` → `const getRepo = batch(loadRepos);` then `await use(getRepo(id))` (`package`)
- `GraphQLResolver.ordered` → `const getRepo = batch<string, Repository, GqlFailure | NotFound>(async (ids, { signal }) => { const r = await run(repoNodes({ ids: [...ids] }), deps, { signal }); return r.kind === 'ok' ? ok(r.value.nodes.map((n, i) => n?.__typename === 'Repository' ? ok(n) : err(new NotFound({ id: ids[i]! })))) : r }, { maxBatch: 100 })` (`package`)
- `GraphQLResolver.findById` → Same `batch(…)`, loader body: `const byId = new Map(r.search.nodes.map((n) => [n.id, n])); return ids.map((id) => byId.has(id) ? ok(byId.get(id)!) : err(new NotFound({ id })));` (`package`)

## Use these instead

`GraphQLResolver.ordered`: `results.map((r, i) => …)`, with a type-level path checker.

- Nothing to install: `batch` from `@better-effect/cache`
- [graphql](https://www.npmjs.com/package/graphql): `parse` / `visit` / `print` for rewriting a document with aliases. Fits because: the specification's own AST; only needed for the aliased case.
- [dataloader](https://www.npmjs.com/package/dataloader): the original batching utility, if you are not using `@better-effect/cache`. Fits because: plain promises; listed for completeness, `batch` has the same semantics.

## Notes and gaps

- Batch window and size are `batch(loader, { window, maxBatch })` (Q-C11-02), replacing upstream's `setDelay` and `batchN` pipes.
- Open sub-question added to Q-C11-02 (recorded here as Q-C20-02): upstream needs a `batchKey` so that lookups made with different services do not share a batch. In better-effect the batched function returns an `Op` that each caller runs with its own `deps` and `signal`. Whose `deps` and `signal` does the single loader call use: the first caller's, or must `batch` take a `groupBy: (deps) => unknown` option and split? And does one caller's abort cancel the shared call?
- Caching on top is `memo(batch(loader))`, in that order (C11 note).
- The type-level path argument (`path: ['repository', 'issues', 'nodes']`) has no equivalent: you write `r.repository?.issues.nodes` and the compiler checks it.

---
<!-- file: api/packages/effect/graphql/index.md -->

# packages/effect/graphql/index → better-effect

Upstream purpose: Barrel for upstream's typed GraphQL client: operation definitions with schemas, a generated-looking client object, a transport service with HTTP, SSE and graphql-ws implementations, middleware, a structured error, cursor paging, request batching and test mocks. It is a client only; there is no server or schema-building side.

Module disposition: out-of-scope → no `@better-effect/*` package; a 40-line app-owned recipe (`GqlTransport` port + `gqlOp` helper + two `NamedError` failures) over `fetch`, `graphql-ws` and a typed-document tool

Package fate: out of scope (GraphQL client is a product area, DL-05; no recipe in G2). Pieces that do land in better-effect: batching → `@better-effect/cache` `batch`, decode failures → `@better-effect/schema` `ParseError`, retry → `@better-effect/schedule`, test fakes → `@better-effect/test`. Whether a thin a user-owned graphql recipe (DL-05; not listed in recipes-plan.md, name open) (`airlocks/graphql.ts`) should exist is open (Q-C20-01)

## Exports (7)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `GraphQL` | namespace-re-export | `out-of-scope` | `const repoIssues = gqlOp({ name, document, variables: z.object({ … }), result: z.object({ … }) })`, or a typed document from gql.tada / GraphQL Code Generator | See `graphql/GraphQL` |
| `GraphQLClient` | namespace-re-export | `open` | Q-C20-01. Today: `const gqlOp = <V, A>(doc: GqlDoc<V, A>) => (input: V) => op<{ errors: GqlFailure; deps: { gql: GqlTransport } }>('gqlOp')(async ({ use, deps, fail }) => { const variables = await use(decode(doc.variables)(input)); const { body } = await use(airlock({ classify: (cause) => new GqlTransportError({ operation: doc.name, cause }) })((s) => deps.gql.execute({ query: doc.document, operationName: doc.name, variables }, s))); if (body.errors?.length) return fail(new GqlResponseError({ operation: doc.name, errors: body.errors })); return use(decode(doc.result)(body.data)); })` | Ship a thin a user-owned graphql recipe (DL-05; not listed in recipes-plan.md, name open) (`airlocks/graphql.ts`) (this helper, the `GqlTransport` port with a `fetch` implementation, the two tagged failures, a paging loop) or only document the recipe? G1's parity row lists RPC among recipes and G2 has an oRPC recipe, but nothing for GraphQL. This file set assumes recipe only |
| `GraphQLClientError` | namespace-re-export | `out-of-scope` | `type GqlFailure = GqlResponseError \| GqlTransportError \| ParseError` (two app-defined `NamedError` classes plus `@better-effect/schema`'s) | See `graphql/GraphQLClientError` |
| `GraphQLGroup` | namespace-re-export | `not-needed` | `import * as github from './github.ops.ts'` | See `graphql/GraphQLGroup`; a group is a module |
| `GraphQLMiddleware` | namespace-re-export | `not-needed` | `wire({ gql: ({ auth }: { auth: Auth }) => withAuth(auth)(httpTransport({ url })) })` | See `graphql/GraphQLMiddleware`; middleware is a function around the transport |
| `GraphQLProtocol` | namespace-re-export | `out-of-scope` | `deps: { gql: GqlTransport }` implemented with `fetch`; subscriptions with `createClient` from `graphql-ws` or `graphql-sse` | See `graphql/GraphQLProtocol` |
| `GraphQLResolver` | namespace-re-export | `package` | `batch(loader)` from `@better-effect/cache` | See `graphql/GraphQLResolver` |

## You already have this

Seven modules whose combined job is `fetch(url, { method: 'POST', body: JSON.stringify({ query, variables }) })`, with types.

**The concept is gone; write this instead** (`not-needed`, 2)

- `index.GraphQLGroup` → `import * as github from './github.ops.ts'`
- `index.GraphQLMiddleware` → `wire({ gql: ({ auth }: { auth: Auth }) => withAuth(auth)(httpTransport({ url })) })`

**Not ours to ship; write or use this instead** (`out-of-scope`, 3)

- `index.GraphQL` → `const repoIssues = gqlOp({ name, document, variables: z.object({ … }), result: z.object({ … }) })`, or a typed document from gql.tada / GraphQL Code Generator
- `index.GraphQLClientError` → `type GqlFailure = GqlResponseError | GqlTransportError | ParseError` (two app-defined `NamedError` classes plus `@better-effect/schema`'s)
- `index.GraphQLProtocol` → `deps: { gql: GqlTransport }` implemented with `fetch`; subscriptions with `createClient` from `graphql-ws` or `graphql-sse`

**Undecided; what you write today** (`open`, 1)

- `index.GraphQLClient` → Q-C20-01. Today: `const gqlOp = <V, A>(doc: GqlDoc<V, A>) => (input: V) => op<{ errors: GqlFailure; deps: { gql: GqlTransport } }>('gqlOp')(async ({ use, deps, fail }) => { const variables = await use(decode(doc.variables)(input)); const { body } = await use(airlock({ classify: (cause) => new GqlTransportError({ operation: doc.name, cause }) })((s) => deps.gql.execute({ query: doc.document, operationName: doc.name, variables }, s))); if (body.errors?.length) return fail(new GqlResponseError({ operation: doc.name, errors: body.errors })); return use(decode(doc.result)(body.data)); })`

**Provided by better-effect** (1)

- `index.GraphQLResolver` → `batch(loader)` from `@better-effect/cache` (`package`)

## Use these instead

`effect/graphql`: a GraphQL client in the standard library of an effect system, next to the chat bots.

- Nothing to install: `fetch` for queries and mutations
- [@urql/core](https://www.npmjs.com/package/@urql/core): complete framework-free client if you want caching, dedup and exchanges rather than a recipe. Fits because: promise API, typed documents, one `airlock` per call.
- [graphql-ws](https://www.npmjs.com/package/graphql-ws): subscriptions (and optionally everything) over the graphql-ws protocol. Fits because: `AsyncIterable` results, built-in reconnect, zero dependencies.
- [gql.tada](https://www.npmjs.com/package/gql.tada): typed documents inferred from the query string. Fits because: types only; pairs with any client including bare `fetch`.

## Notes and gaps

- **Open, Q-C20-01:** thin a user-owned graphql recipe (DL-05; not listed in recipes-plan.md, name open) (`airlocks/graphql.ts`) or recipe only? Options: (a) recipe on a docs page (the stance taken in these files; smallest surface, DL-03/DL-05), or (b) a recipe exporting `gqlOp`, `httpTransport`, `GqlResponseError`, `GqlTransportError` and `pages`, with `graphql-ws`/`graphql-sse` as optional peers (C-04). Argument for (b): every team would otherwise write the same 40 lines, and the failure classes would differ per repo. Argument against: G2's recipe list is already eight entries and GraphQL clients are well served.
- **Open, Q-C20-02** (sub-question of Q-C11-02, see `graphql/GraphQLResolver`): whose `deps` and `signal` a shared `batch` loader call runs with.
- Suggested docs page (per the convention for product areas): "GraphQL: bring a GraphQL client". Outline: typed documents; the `GqlTransport` port and `fetch`; `gqlOp`; failures and `recover`; retry with Retry-After; paging loop; subscriptions as `AsyncIterable`; batching with `batch`; testing with a fake transport.
- Upstream marks the whole area experimental (every export in the batch carries that stability tag), another reason not to mirror its shape.
- The server side (schema building, resolvers, execution) is not part of the upstream package and is equally out of scope; `graphql-http` and `graphql-ws` cover the server protocols.
