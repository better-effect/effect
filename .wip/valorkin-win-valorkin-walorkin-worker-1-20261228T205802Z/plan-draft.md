Base: 7b9dbf9f38ed2a07d55e52e50bb6a9fa15d6a15d

## 🎯 What

The generate stage writes two recipe files: the shared HTTP route module `airlocks/http-route.ts` and the Hono route recipe `airlocks/hono.ts` (R-12). The Hono recipe turns an op into a Hono handler under the shared contract (S-http-01..11, DL-244, DL-449). The Fastify recipe (R-13) is split out to #3063, which reuses the same module and the same contract cases.

## 🧠 Why

The generate registry has no inbound HTTP route recipe: `TEMPLATES` in `packages/cli/src/generate.ts` lists `airlocks/http.ts` (outbound fetch) but no `hono.ts` or `fastify.ts`. The owner settled every open row: DL-244 (failure map checked by the compiler, JSON bodies only, context before signal), DL-449 (abort statuses 499 and 503, no error handler), DL-348 (callbacks get `{ signal }` in an object), DL-389 (a `context` option given once per entry). Owner answers: [Q159 / DL-244](https://github.com/better-effect/effect/issues/1393) and [Q375 / DL-449](https://github.com/better-effect/effect/issues/2833). [DL-05, DL-129, DL-244, DL-348, DL-389, DL-449, D-54, Q-B-http01-03, Q-API-adapter-http-01..06, R-12, S-http-01..11, S-hono-01..03]

**Split** (`ai-sdlc/responsibilities/plan/split-a-large-issue.md`): this issue keeps slice 1 (shared module) and slice 2 (Hono). Slice 3 (Fastify) is #3063. The per-request `traceparent` part of DL-389 needs a `parent` field and `extractTraceParent`, which do not exist yet (#264, #945); it is #3064.

## ✅ Acceptance criteria

Criteria 1 to 10, 12, 14 and 15 are cases of `packages/cli/test/templates-hono.spec.ts` (the ids are in its block below). Criterion 11 is the all-templates case of `packages/cli/test/generate.spec.ts`. Criterion 13 is the repository gate. The probe cases live in the shared tables `packages/cli/test/support/http-route-cases.ts` and `packages/cli/test/support/http-route-ending-cases.ts`, so #3063 runs the same tables for Fastify.

1. **Given** a route whose op can fail with `UserNotFound | RateLimited` and a `failures` map without `RateLimited`, **when** tsc checks the fixture, **then** it reports a compile error (an `@ts-expect-error` line that must fail). The same holds **when** tsc checks a map with an extra key, and **when** tsc checks a route whose `input` declares a slot and whose map has no `ParseError`. (DL-244 item 1, S-http-05)
2. **Given** a number entry `UserNotFound: 404`, **when** the op fails with `UserNotFound`, **then** the response has status 404, `content-type: application/json` and the body `JSON.stringify(failure)` (`{ name, ...fields }`). **Given** a function entry that returns a `Reply` `{ status: 429, headers, body }`, **when** the op fails with `RateLimited`, **then** the response has that status, those headers and that body. (DL-244 item 2, S-http-04)
3. **Given** a route with `input.body` and a request with `content-type: text/plain`, **when** the request arrives, **then** `failures.ParseError` receives a `ParseError` with one issue at path `['body']`; its function entry returns an empty 415 (`UNSUPPORTED_MEDIA_TYPE_STATUS`), and `make` and `app.onError` are not called. **When** a request arrives with a `…+json` media type or with `application/json; charset=utf-8`, **then** the body is accepted. (DL-244 item 3, Q-API-adapter-http-04, S-http-09)
4. **Given** a route, **when** a request arrives, **then** `make` gets `(c, input)` and a deps function gets `(c, { signal })`. **When** that request aborts afterwards, **then** `signal` is aborted. (DL-244 item 4, DL-348, G8 V-10)
5. **Given** the remaining D-149 rows (DL-244 item 5). Each line is one probe case:
   - ParseError path, params and body: **given** a route with `input.params` and `input.body`. **When** a request arrives whose params value the validator rejects, **then** `failures.ParseError` gets a `ParseError` whose issue paths start with `'params'`. **When** a request arrives with a JSON media type and a body text that is not JSON, **then** `failures.ParseError` gets one issue at `['body']`. (S-http-09, Q-API-schema-08)
   - query slot: **given** a route with `input.query` and a validator that turns the record `{ page: '3' }` into `{ page: 3 }`. **When** a request for `/users/7?page=3` arrives, **then** `make` gets `{ query: { page: 3 } }`. **When** a request for `/users/7?page=x` arrives and the validator rejects it, **then** `failures.ParseError` gets a `ParseError` whose issue paths start with `'query'` and `make` is not called. (S-http-09)
   - headers slot: **given** a route with `input.headers` and a validator that reads the lower-case key `x-request-id`. **When** a request arrives with `x-request-id: abc`, **then** `make` gets `{ headers: { 'x-request-id': 'abc' } }` (the decoded value of the validator). **When** a request arrives without that header and the validator rejects the missing value, **then** `failures.ParseError` gets a `ParseError` whose issue paths start with `'headers'` and `make` is not called. (S-http-09)
   - slot order: **given** a route with `input.params` and `input.query`, both validators rejecting. **When** a request arrives, **then** `failures.ParseError` is called once and its issue paths start with `'params'` only: the first failing slot ends the decoding. (S-http-09)
   - deps order and call count: **when** the handler is built, **then** neither `make` nor `deps` is called. **When** one request arrives, **then** each is called exactly once. (S-http-01, S-http-11)
   - Hono path params: **given** `input.params` with a validator that turns `'7'` into `7`, **when** a request for `/users/7` arrives, **then** `make` gets the number `7`. (Q-API-adapter-http-06)
   - no-body responses, one case for each row (S-http-07). The platform `Response` constructor throws a `TypeError` for a body with status 204, 205 or 304 (measured on Node 26.4.0 in an earlier round), so only a HEAD request can meet an op `Response` that holds a stream. Rows (b), (c) and (d) give the op a `Response` built with no body, and check the headers. Row (a) gives it a `Response` whose body is a stream with a cancel counter.
     - (a) **Given** an op that returns a 200 `Response` with a stream body that counts its cancel calls, with `content-length` and `content-type`. **When** a HEAD request arrives, **then** the response has no body, keeps both headers, and the stream was cancelled exactly once.
     - (b) **Given** an op that returns a bodyless 204 `Response` with a `content-length` header. **When** a request arrives, **then** the response has no body and no `content-length`.
     - (c) **Given** an op that returns a bodyless 205 `Response` with a `content-length` header. **When** a request arrives, **then** the response has no body and no `content-length`.
     - (d) **Given** an op that returns a bodyless 304 `Response` with `content-length` and `content-type`. **When** a request arrives, **then** the response has no body and keeps both headers.
   - client aborts after the head (S-http-08): **given** an op that returns a 200 `Response` with a stream body whose producer counts its cleanup. **When** the client reads the first chunk and then aborts (the request signal aborts and the reader cancels), **then** the producer cleanup ran exactly once. No `failures` entry is called and `app.onError` is not called.
   - upload limits: **given** `hono/body-limit` placed before the route, **when** a request with a large body arrives, **then** the response is 413 and `make` is not called (limits are framework middleware, Q-B-http02-13).
   - Fastify argument order: moved to #3063.
6. **Given** a route, **when** the request signal aborts while the op runs, **then** the response is empty with status 499 (`CLIENT_CLOSED_STATUS`). No `failures` entry is called and `app.onError` is not called. **When** a request arrives whose signal is already aborted, **then** the same holds. **Given** the route `context.signal` (the server's stop signal), **when** it aborts while the request signal does not, **then** the response is empty with status 503 (`SERVER_STOPPED_STATUS`) and `app.onError` is not called. (DL-449, S-http-02)
7. **Given** an op that throws, **when** a request arrives, **then** `app.onError` is called exactly once with the same value and no `failures` entry is called. The same holds **when** a request arrives and `deps`, `make` or a `failures` entry throws. **Given** an op whose value is not a `Response` (untyped code), **when** a request arrives, **then** `app.onError` gets a `TypeError` with the message `GET /users/:id: op value is not a Response`. (S-http-03, S-http-06, S-http-10)
8. **Given** an op that returns a `Response` with status 200, **when** a request arrives, **then** the handler returns that same object. (S-http-03)
9. **Given** a route created with `context: { clock }`, **when** a request arrives and the op calls `now()`, **then** it reads that clock on every request. (DL-389)
10. **Given** a migrated file that imports `../airlocks/hono.ts`, **when** the generate stage runs, **then** it writes `airlocks/hono.ts` and `airlocks/http-route.ts`, and leaves an existing file untouched. (PC-116)
11. **Given** the other recipes, **when** `packages/cli/test/generate.spec.ts` type-checks every template together, **then** they still compile and behave as before.
12. **Given** the page `docs/migration/http-route-airlocks.md` and the text `HTTP_ROUTE_EXAMPLE` of `packages/cli/test/support/http-route-example.ts`, **when** the spec reads both, **then** the page holds that text in a `ts reference` block. **Given** the same text written as `routes/user.ts` of the fixture project, **when** tsc checks it with the generated recipe and the probe sends a request for a known user and one for an unknown user, **then** tsc reports no error, the first response is 200 and the second is 404. **When** the spec reads `docs/migration/effect-to-better-effect.md`, **then** it holds a link to the page. (PC-116, the page and guide-link check of `[TX-17]` in `packages/cli/test/templates-transaction.spec.ts`)
13. **Given** the head of the PR, **when** `pnpm check` runs on it, **then** every required gate completes successfully.
14. **Hostile input** (section "Hostile input", PC-053). Each line is one probe case:
   - throwing getter on the failure entry: **given** a `failures` map whose `UserNotFound` getter throws `boom`. **When** the op fails with `UserNotFound`, **then** `app.onError` is called once with `boom` and no response comes from a `failures` entry.
   - throwing getter on a reply: **given** a function entry that returns a `Reply` whose `status` getter throws `boom`. **When** the op fails with that failure, **then** `app.onError` is called once with `boom`.
   - throwing getter on the options: **given** an `options.deps` getter that throws `boom`. **When** a request arrives, **then** `app.onError` is called once with `boom` and `make` is not called.
   - proxy: **given** a `failures` map wrapped in a `Proxy` that has only a `get` trap. **When** the op fails with `UserNotFound` mapped to 404, **then** the response has status 404 and the trap saw the key `UserNotFound` read exactly once.
   - value that changes between reads: **given** a `failures` map whose `UserNotFound` getter returns 404 on its first read and 500 on every later read. **When** one request ends with that failure, **then** the status is 404 and the getter ran exactly once.
15. **Given** the Hono spec files after this change, **when** tsc checks `docs/specs/api-sources/recipe-hono.typetest.ts` with the installed `hono`, **then** it reports no error: `satisfies FailureMap<E>` compiles, the deps functions `(context)` and `(context, { signal })` compile, a route with `context: { signal }` compiles, and each `@ts-expect-error` line absorbs an error (a missing failure entry, the old deps order, the import of the removed name `Failures`). (DL-244 item 1, DL-348, DL-389)

## 📦 Public API & types

Recipe code (user-owned once generated, DL-05). The cli package API changes only by two new `GeneratedModuleId` members: `'airlocks/http-route.ts'` and `'airlocks/hono.ts'` (API report and changeset).

`airlocks/http-route.ts` (no framework import; imports `@better-effect/core` and `@better-effect/schema`):

```ts
export const CLIENT_CLOSED_STATUS = 499;          // DL-449: the client went away
export const SERVER_STOPPED_STATUS = 503;         // DL-449: the server stopped the work
export const UNSUPPORTED_MEDIA_TYPE_STATUS = 415; // DL-244: JSON bodies only
export interface Reply { readonly status: number; readonly headers?: { readonly [name: string]: string | undefined }; readonly body?: BodyInit | null }
export type FailureEntry<F> = number | ((failure: F) => Response | Reply | PromiseLike<Response | Reply>);
export type FailureMap<E> = { readonly [T in NameOf<E>]: FailureEntry<Extract<E, { readonly name: T }>> };
export type DepsSource<R, C> = R | ((context: C, options: { readonly signal: AbortSignal }) => R | PromiseLike<R>);
export interface InputSchemas { readonly params?: StandardSchema; readonly query?: StandardSchema; readonly headers?: StandardSchema; readonly body?: StandardSchema }
export type DecodedInput<I extends InputSchemas> = { readonly [K in keyof I]: I[K] extends StandardSchema ? InferOutput<I[K]> : never };
export type WithInputFailure<E, I> = [keyof I] extends [never] ? E : E | ParseError;
export interface RouteOptions<E, R, I extends InputSchemas, C> { readonly input?: I; readonly deps: DepsSource<R, C>; readonly failures: NoInfer<FailureMap<WithInputFailure<E, I>>>; readonly context?: RunContext }
export interface RouteRequest<C> { readonly method: string; readonly route: string; readonly context: C; readonly signal: AbortSignal; readonly mediaType: string | undefined; params(): unknown; query(): unknown; headers(): unknown; body(): Promise<unknown> }
export function routeResponse<E, R, I extends InputSchemas, C>(request: RouteRequest<C>, make: (input: DecodedInput<I>) => Op<Response, E, R>, options: RouteOptions<E, R, I, C>): Promise<Response>;
```

`airlocks/hono.ts` (imports `hono` types, the type `Op` of `@better-effect/core` and `./http-route.ts`):

```ts
export function opRoute<E, R, const I extends InputSchemas = {}, HE extends Env = Env, P extends string = string, HI extends Input = {}>(
  make: (c: Context<HE, P, HI>, input: DecodedInput<I>) => Op<Response, E, R>,
  options: RouteOptions<E, R, I, Context<HE, P, HI>>,
): Handler<HE, P, HI>;
```

Why an agent reads each new name correctly (`ai-sdlc/common-knowledge/planning/names-an-agent-can-read.md`):
- `CLIENT_CLOSED_STATUS`, `SERVER_STOPPED_STATUS`: the owner's names (DL-449); each says who ended the request. `ABORTED_STATUS` is banned (#2025).
- `UNSUPPORTED_MEDIA_TYPE_STATUS`: the RFC 9110 reason phrase of 415.
- `FailureMap<E>`: the owner's name in DL-244 (`satisfies FailureMap<E>`). It replaces `Failures<E>` of the Hono draft spec. The Fastify draft keeps `Failures<E>` until #3063 renames it in its first commit.
- `DepsSource`, `InputSchemas`, `DecodedInput`, `WithInputFailure`, `RouteOptions`, `Reply`, `FailureEntry`: the draft spec names, kept so the docs and the code agree.
- `RouteRequest<C>`: what a framework recipe reads from one request; the fields carry the platform names.
- `routeResponse`: gives the `Response` for one route request; a defect is rethrown, so its only result is a `Response`.
- `opRoute`: the name that the lint rule `no-unmapped-failure` already recognises (`DEFAULT_ROUTE_FUNCTIONS` in `packages/lint/src/rules/no-unmapped-failure/recipe.ts`).
- `context`: the option name of `runMain(main, { context })` (DL-389). Its type here is `RunContext` and not `MainContext` (DL-591): `MainContext` leaves out `signal`, and the 503 needs it. The Hono `c` is called "the framework context" in the docs.

## ⚙️ Runtime & behaviour

`routeResponse`, per request, in this order:
1. When `input.body` is declared and the media type (lower case, without parameters) is neither `application/json` nor `…+json`, produce a `ParseError` with one issue at `['body']` and send it through the same `failures.ParseError` mapping used for other input errors. The entry of the app decides the answer; the documented one is an empty 415. Do not call `make` or `app.onError` for this mapped failure.
2. Run one op with signal `AbortSignal.any([request.signal, options.context.signal])` (only the request signal when the context has none; no own `AbortController`, CC-02) and the other `options.context` fields. The op: decode the declared slots in the order params, query, headers, body with `decode(schema)` from `@better-effect/schema`. The first failing slot ends with `ParseError`: each issue path gets the slot name in front, and `message` is rebuilt with `formatIssues`. Body text that is not JSON gives one issue at `['body']`. Then resolve deps once (object as is; function called with `(request.context, { signal })`), call `make(input)` once, and use the op it returns.
3. Map the ending:
   - ok: a value that is not a `Response` is a defect `TypeError` with the message `<METHOD> <route>: op value is not a Response`. A `Response` goes out as is, except the no-body rule: for HEAD or a status of 204, 205 or 304 a new `Response` without a body is built, `content-length` is dropped for 204 and 205, `content-length` and `content-type` stay for HEAD and 304, and the stream body is cancelled exactly once. A streamed body of any other `Response` is not wrapped and not read, so the cancel of the platform after a client abort reaches the producer exactly once (S-http-08).
   - failure: `failures[error.name]`. A number gives that status, `content-type: application/json` and `JSON.stringify(error)`. A function is called once; a `Response` goes out as is; a `Reply` becomes a `Response` (an `undefined` header is left out; declared headers win over the ones the body implies).
   - defect: `panic(defect)`, the same value, so the framework error handler sees it once. A throw in `deps`, `make` or a `failures` entry is a defect too.
   - aborted: `request.signal.aborted` gives an empty 499, also when the signal was aborted before the request reached the handler (S-http-02); else an empty 503. No `failures` entry and no error handler.

Hono reads: `c.req.method`, `c.req.routePath`, `c.req.raw.signal`, `c.req.param()`, the query record (one string, or an array for a repeated key), `c.req.header()` (lower-case names), `c.req.header('content-type')`, and `c.req.json()` only when `input.body` is declared (S-hono-02). The handler returns the `Response`. The recipe opens no span and writes no log line (S-http-10).

**Interruptions.** The waits are the body read, `deps`, the op and an async `failures` entry. Nothing is written or retried, and no state is kept between requests.
- Abort during the body read, `deps` or the op: the run ends `aborted`, 499 or 503 (`[HRT-25]`, `[HRT-26]`, `[HRT-27]`).
- Abort during a `failures` entry: the op has ended with a failure, so the entry's answer stands. The platform drops it when the client is gone.
- Client gone after the head: `[HRT-23]`.
- Process restart or a second caller: none. Each request has its own run.

**Input forms** of the content type: `application/json`, a `+json` suffix, parameters after `;`, upper case (all accepted, `[HRT-07]`), another type or a missing header (the `ParseError`, `[HRT-06]`). **Near miss:** `application/jsonp` and `text/json` are not accepted; both are rows of `[HRT-06]`.

## 🧱 Hostile input

PC-053, `ai-sdlc/common-knowledge/planning/plan-sections.md`. The recipe reads these objects that a caller passes. Rules 1 to 4 have the probe cases of criterion 14. Rule 5 is checked by the call counts of `[HRT-17]`, and rule 6 by `[HRT-32]` and `[HRT-33]`.

1. `options` (`input`, `deps`, `failures`, `context`): `routeResponse` reads each field once per request, at the start, into a local value. A later step uses the local value. `context` is copied by one object spread per request.
2. A getter that throws, on `options`, on `context`, on the `failures` map, on a `Reply` (`status`, `headers`, `body`) or on a failure value (`name`, `toJSON`): the throw is a defect. It is rethrown as the same value (`panic`), so `app.onError` sees it once; no `failures` entry and no 499 or 503 answer follows.
3. `failures[error.name]` is one property read for each ending. A value that changes between two requests is read again for the next request, and once for the request in flight. An entry that is missing, `null` or of another type (untyped code) is a defect `TypeError`.
4. A `Proxy` is treated as a plain object: the recipe uses property reads (`get`) only on `options` and on the `failures` map: no `has`, no `ownKeys`, no spread, no `Object.keys`. Own keys are listed only for `Reply.headers` (`Object.entries`, once) and by the spread of `context`.
5. `RouteRequest`: `routeResponse` calls `params()`, `query()`, `headers()` and `body()` at most once for each request, and only for a slot that `input` declares. The Hono `c` is read only through the methods listed above.
6. The `Response` that the op returns is a platform object. The recipe tests it with `instanceof Response`: a value that is not one gives the `TypeError` defect. It reads `status` once for the no-body rule and passes every other `Response` through untouched.

## 🔍 Lint & CLI

The generate stage gets two templates. A migrated file that imports `airlocks/hono.ts` also gets `airlocks/http-route.ts` through the existing import scan (`addTemplateImports`). No lint change: `no-unmapped-failure` already knows `opRoute`.

## 📚 Docs & migration

New page `docs/migration/http-route-airlocks.md`; one link line in `docs/migration/effect-to-better-effect.md`. Glue pages for all frameworks stay in #418.

## 🚫 Out of scope

- Fastify recipe `airlocks/fastify.ts`: #3063.
- Per-request `traceparent` as the run parent (DL-389 second half): #3064, after #264.
- Tests for all 17 S-rules and 30 behaviour statements: #428.
- Glue pages and the Use-these-instead list: #418.
- Vocabulary rows for `CLIENT_CLOSED_STATUS`, `SERVER_STOPPED_STATUS` and the `ABORTED_STATUS` ban: #2025 (DL-449 names it).
- `migrate` generating `opRoute` calls (D-73): #447.
- A gate that type-checks all of `docs/specs/api-sources`: #2054, with the package choice of #3876.
- The missing root export of `@better-effect/kit`: it concerns every template that main has. See the block of `packages/cli/src/templates/imports.ts`.

## 🛠️ How (one PR closes this issue)

Test files first. The package `hono` is on main before RED starts ({{issue:hono}}), so no block here changes a manifest or the lockfile.

**Backbone** (the first commit of RED): the two union members, the two `TEMPLATES` entries with stub templates (`text: notImplemented`), and the wider `PackageImport.from`. No existing function changes its type. `cli:typecheck` with the `imports.ts` change and the example file exits 0 on the Base.

**Readers that stay as they are.** These specs call `text()` of every entry of `TEMPLATES`, so they need the real text of GREEN and fail on the stub: `packages/cli/test/airlock-templates.spec.ts` (`[ATD-03]` to `[ATD-06]`, `[ATD-09]`, `[ATD-18]` to `[ATD-22]`, `[ATD-24]`) and `packages/cli/test/migrated-fixture-gates.spec.ts` (`[CG-06]`, `[CG-08]`). GREEN makes them pass with no edit. The specs that import one template, and the files that import another type of `packages/cli/src/types.ts`, do not change. `packages/tools/repo-checks/test/api-spec-copies.spec.ts` pairs a section with a source file of the same name: the section is `adapter-hono` and the file is `recipe-hono.d.ts`, so it compares nothing here.

### packages/cli/test/templates-hono.spec.ts (new)
- Who: RED writes; red review reviews.
- What: cases for criteria 1 to 10, 12, 14 and 15. Each title starts with its id and contains `airlocks/hono.ts` or `airlocks/http-route.ts` (the tested-reuse gate looks for the recipe id in a test name). It uses `honoFixture()`: tsc runs once over the recipes, the probe and the example (criteria 1 and 12 read its output), the probe runs once with `node --conditions=@better-effect/source`, and each case asserts its JSON facts.
- Test ids: the behaviour ledger has no row for this spec with a one-case-one-row mapping, so the spec takes its own prefix `HRT` (HTTP route). No file on the Base holds `[HRT-`. The ids: `[HRT-01]` missing entry, `[HRT-02]` extra key, `[HRT-03]` slot without `ParseError` (criterion 1); `[HRT-04]` number entry, `[HRT-05]` `Reply` entry (2); `[HRT-06]` 415, `[HRT-07]` `+json` and `charset` accepted (3); `[HRT-08]` arguments of `make` and `deps`, `[HRT-09]` abort reaches `signal` (4); criterion 5: `[HRT-10]` params `ParseError`, `[HRT-11]` body that is not JSON, `[HRT-12]` query decoded, `[HRT-13]` query rejected, `[HRT-14]` header decoded, `[HRT-15]` header rejected, `[HRT-16]` slot order, `[HRT-17]` deps order and call count, `[HRT-18]` path params, `[HRT-19]` HEAD stream cancelled, `[HRT-20]` 204, `[HRT-21]` 205, `[HRT-22]` 304, `[HRT-23]` client aborts after the head, `[HRT-24]` upload limit; `[HRT-25]` abort while the op runs, `[HRT-26]` signal already aborted, `[HRT-27]` server stop 503 (6); `[HRT-28]` op throws, `[HRT-29]` `deps` throws, `[HRT-30]` `make` throws, `[HRT-31]` `failures` entry throws, `[HRT-32]` value is not a `Response` (7); `[HRT-33]` identity of the `Response` (8); `[HRT-34]` `context: { clock }` (9); `[HRT-35]` both modules written, `[HRT-36]` existing file untouched (10); `[HRT-37]` page holds the example text, `[HRT-38]` example compiles and answers 200 and 404, `[HRT-39]` guide link (12); `[HRT-40]` throwing failure entry, `[HRT-41]` throwing `status`, `[HRT-42]` throwing `deps` getter, `[HRT-43]` proxy, `[HRT-44]` changing value (14); `[HRT-45] [regression]` the Hono spec fixture compiles (15). `[HRT-45]` has the tag because RED edits the spec files that it reads, so it passes at RED.
- Where: cli project, test folder; imports `../src/generate.ts` and `./support/*.ts`.
- When: RED, after the backbone commit.
- Why: criteria 1 to 10, 12, 14 and 15; S-http-01..11, S-hono-01..03; PC-053; DL-244, DL-348, DL-389, DL-449.
- How: 1) `generateModules` into a fixture project; 2) the probe mounts the shared cases on a Hono app through the Hono driver and calls `app.request()`; 3) `app.onError` counts its calls; 4) abort cases pass a request with an `AbortController` signal that aborts inside the op; 5) `[HRT-45]` copies `core.d.ts`, `schema.d.ts`, `recipe-hono.d.ts` and `recipe-hono.typetest.ts` of `docs/specs/api-sources` into a second small project with the linked `hono` and runs tsc with `skipLibCheck: false`; 6) the page and the guide are read with `readFile`, as TX-17 does; 7) run `pnpm nx test cli -- test/templates-hono.spec.ts`.

### packages/cli/test/support/http-route-cases.ts (new)
- Who: RED writes; red review reviews.
- What: `HTTP_ROUTE_CASES`, the probe source of the shared contract cases for criteria 2 to 5 and the expected facts per case. It re-exports the rows of `http-route-ending-cases.ts` in the same array. It is written against a small `RouteDriver` interface (`route(make, options)`, `request(init)`, `errorHandlerCalls()`). No Hono name in it.
- Where: cli test support; under 400 lines.
- When: with the spec above.
- Why: PC-106 (one table, not two copies); #3063 adds a Fastify driver only.
- How: each case gives the op, the `failures` map, the request and the expected status, headers, body, `make` and `deps` call counts, stream cancel count and error-handler calls.

### packages/cli/test/support/http-route-ending-cases.ts (new)
- Who: RED writes; red review reviews.
- What: `HTTP_ROUTE_ENDING_CASES`, the rows for criteria 6 to 9 and 14. Same `RouteDriver` interface; no Hono name.
- Where: cli test support; its own file keeps `http-route-cases.ts` under 400 lines.
- When: with the spec above.
- Why: S-http-02, S-http-03, S-http-06, S-http-10; PC-053; DL-389, DL-449.
- How: same case shape; the abort rows pass a request with an `AbortController` signal (aborted before the call, or inside the op); the hostile rows build the `options` or the `failures` map with `Object.defineProperty` getters and a counting `Proxy`, and assert the read counts.

### packages/cli/test/support/http-route-fixture.ts (new)
- Who: RED writes; red review reviews.
- What: `honoFixture()`: writes the templates, the Hono driver, the probe and `HTTP_ROUTE_EXAMPLE` as `routes/user.ts` into a project, links `core`, `schema`, `test` and `hono`, runs tsc and the probe once and caches both. The probe also mounts the example app and asks for a known and an unknown user.
- Where: cli test support; imports `./project.ts` (no change to it).
- When: with the spec above.
- Why: keeps the spec under 400 lines; #3063 adds `fastifyFixture()` beside it.
- How: symlink `join(PACKAGES_DIR, 'cli', 'node_modules', 'hono')` to `<fixture>/node_modules/hono`. `FIXTURE_TSCONFIG` includes `src`, `airlocks` and `*.ts` only, so the fixture writes its own `tsconfig.json` that also includes `routes`.

### packages/cli/test/support/http-route-example.ts (new)
- Who: RED writes; red review reviews. GREEN copies its text into the page.
- What: one exported string constant, `HTTP_ROUTE_EXAMPLE`, with the source of `routes/user.ts`: the class `UserNotFound`, a `getUser` op, `{ UserNotFound: 404 } satisfies FailureMap<UserNotFound>`, and one `opRoute` mount `GET /users/:id` on an exported Hono `app`. The imports inside the text (`../airlocks/hono.ts`, `../airlocks/http-route.ts`, `hono`) resolve only in the fixture project.
- Where: cli test support. It is text and not a module that imports the recipe: `packages/cli/tsconfig.spec.json` includes `test/**/*.ts`, and `packages/cli/test/airlocks/hono.ts` does not exist. `PROBE` in `packages/cli/test/generate.spec.ts` has the same form.
- When: with the spec above.
- Why: criterion 12; the code rule that every code sample is checked and run.
- How: `String.raw`, in the format that `oxfmt` gives a page block, so that the page and the constant are equal. The fixture writes it, tsc checks it, the probe imports it, and `[HRT-37]` compares the page with it. `cli:typecheck` with this file in place exits 0. The sample is in a collapsed section below.

### packages/cli/test/generate.spec.ts
- Who: RED edits; red review reviews.
- What: 1) the all-templates fixture also links `schema` and `hono`, so the two new templates type-check with every other one. 2) The import-style case adds `schema` to its pattern of package names that the `kit` text must not hold: `(core|schema|wire|cache|schedule|test)`.
- Where: the function `fixture` (`linkWorkspace(dir, ['core', 'wire', 'cache', 'schedule', 'test'])`) and the case `importStyle kit changes the import specifiers inside templates`.
- When: RED, in the same commit as `templates-hono.spec.ts`.
- Why: criterion 11.
- How: add the two links, change the pattern, keep the case names; run `pnpm nx test cli -- test/generate.spec.ts`.

### tools/scripts/test/tested-reuse.spec.ts
- Who: RED edits; red review reviews.
- What: `expect(report.recipes).toBe(16)` becomes `toBe(18)`. `TEMPLATES` holds 16 entries on the Base, and this PR adds two.
- Where: tools project test.
- When: RED.
- Why: the count is the size of the registry.
- How: `pnpm nx test tools -- tools/scripts/test/tested-reuse.spec.ts`. When main adds a template first, the number is the new size plus two.

### docs/specs/api-spec-all.md
- Who: RED edits (the path is in the `red-files` block). Red review reviews.
- What: every place of the Hono and the shared HTTP text that holds the old deps order, the old abort rule or the old type name. The place is named by its text.
  - **Deps order** `(context, { signal })` (DL-244 item 4, DL-348):
    - S-http-11: the HTTP routes call `(context, { signal }) => deps`; the oRPC order `(signal, context)` stays until #429.
    - the shared diagram: `deps = resolve(deps, signal, context)` becomes `deps = resolve(deps, context, { signal })`.
    - the `DepsSource<R, C>` row of the Hono table: `(signal, c)` becomes `(c, { signal })`.
    - the Hono "Inputs" line: `(signal, c)` becomes `(c, { signal })`, and its Workers sample becomes `(c: Context<AppEnv>) => c.env.deps`.
    - item 5 of the Hono best practices: `deps: (_signal, c) => c.env.deps` becomes `deps: (c) => c.env.deps`.
    - the Workers section: the sentence "receives the request signal and the Hono context" becomes "receives the Hono context and `{ signal }`"; the sample `deps: (_signal, c: Context<AppEnv>) => c.env.deps,` loses `_signal, `; the row with "(example 6.1b" takes `(c) => c.env.deps` and names the shape `(context, { signal })` for Hono.
    - the answer cell of Q-API-adapter-http-05 gets one sentence: "Superseded for the callback shape by DL-244 item 4 and DL-348: `(context, { signal })`."
  - **Abort** (DL-449): 499 (`CLIENT_CLOSED_STATUS`) when the request signal aborted, 503 (`SERVER_STOPPED_STATUS`) when only `context.signal` aborted. Both answers are empty, and neither calls `failures` or the framework error handler.
    - S-http-02, and the diagram node `empty 499 (HTTP) / rethrow reason (oRPC)`.
    - S-hono-03: "An abort returns `new Response(null, { status: 499 })`".
    - the `opRoute` row of the Hono table: `abort → 499`. Its signature cell takes `context?`.
    - the row `⚑ Q-B-http01-03` "499 on abort", and "Q-B-http01-03 adopted" in the list of the behaviour batches: decided by DL-449.
    - Q-API-adapter-http-02: the shared module exports the two constants. `ABORTED_STATUS` goes away.
  - **`context` option** (DL-389): the `RouteOptions` block of the Hono section gets `readonly context?: RunOptions;`, the name that the draft core spec gives to `RunContext`.
  - **S-http-09**: an unsupported body media type gives a `ParseError` at `['body']` and reaches `failures.ParseError`; the documented Hono entry returns an empty 415. Fastify may answer 415 earlier through its content-type parser (S-fastify-01).
  - **Rename** `Failures` to `FailureMap` in the Hono section: the list of type-only exports, the row `Failures<E>`, and `NoInfer<Failures<WithInputFailure<E, I>>>` of `RouteOptions`.
  - Unchanged: the Fastify section with S-fastify-03 (#3063), and the oRPC `ProcedureDeps` lines (#429).
- Where: `docs/specs`, no build project. It is a hand-written master file (`docs/specs/README.md`: change a spec with an ordinary PR).
- When: RED, before the contract tests run.
- Why: acceptance criteria 4, 6, 9 and 15. DL-244 items 1 and 4, DL-348, DL-389, DL-449, PC-102, G8 V-10.
- How: 1) Edit in place. 2) Search the file for `_signal, `: no hit is left. 3) Search for `(signal, `: the hits left are the Fastify line, the oRPC lines and the old answer of Q-API-adapter-http-05. 4) Search the Hono section for `499` and for the word `Failures`: each `499` stands beside the 503 rule, and no `Failures` is left.

### docs/specs/api-sources/recipe-hono.d.ts
- Who: RED edits (red-files). Red review reviews.
- What: 1) `export type Failures<E>` becomes `export type FailureMap<E>`, and `RouteOptions` reads `NoInfer<FailureMap<WithInputFailure<E, I>>>`. 2) `DepsSource<R, C = unknown>` becomes `R | ((context: C, options: { readonly signal: AbortSignal }) => R | PromiseLike<R>)`. 3) `RouteOptions` gets `readonly context?: RunOptions;`, and the import from `./core.js` takes `RunOptions`. 4) The doc comments of `DepsSource` and `opRoute` say "called with the framework context and `{ signal }`", and the Workers hint reads `(c) => c.env.deps`. 5) The doc comment of `opRoute` says: aborted gives an empty `Response`, 499 (`CLIENT_CLOSED_STATUS`) when the request signal aborted and 503 (`SERVER_STOPPED_STATUS`) when only `context.signal` aborted; `onError` is not called (DL-449).
- Where: `docs/specs/api-sources`, no build project.
- When: RED, together with `api-spec-all.md`.
- Why: criteria 4, 6, 9 and 15. S-http-11, DL-244, DL-348, DL-389, DL-449.
- How: `docs/specs/api-sources/core.d.ts` has no `RunContext`: its name for the second argument of an op call is `RunOptions`, with `signal`, `clock` and `random`. The generated recipe uses the real `RunContext` of `@better-effect/core`. A doc comment on the field says so.

### docs/specs/api-sources/recipe-hono.typetest.ts (new)
- Who: RED writes (red-files). Red review reviews.
- What: the compile-time fixture of the Hono draft, with the lines that criterion 15 names. It imports only `hono`, `./core.js` and `./recipe-hono.js`.
- Where: `docs/specs/api-sources`, beside `recipe-http.typetest.ts`.
- When: RED, together with `recipe-hono.d.ts`.
- Why: criterion 15. `recipe-http.typetest.ts` also imports `fastify` and `@orpc/*`, which this repository does not install, so no gate can compile it before #2054. This file compiles with `hono` alone.
- How: the text is in the collapsed section "The measured fixture". `[HRT-45]` compiles it with the real `hono`.

### docs/specs/api-sources/recipe-http.typetest.ts
- Who: RED edits (red-files). Red review reviews.
- What: the two Workers fixtures `deps: (_signal, c: Context<WorkersEnv>) => c.env.deps` and `deps: (_signal, c: Context<OtherEnv>) => c.env.deps` lose `_signal, `. The second keeps its `@ts-expect-error`. The Fastify fixture `deps: (_signal, req) => …` stays: it checks `recipe-fastify.d.ts`, which #3063 changes.
- Where: `docs/specs/api-sources`, no build project.
- When: RED, together with `recipe-hono.d.ts`.
- Why: criterion 4. The old order no longer compiles against the Hono draft.
- How: edit two lines in place. Round 4 compiled the whole file with these two edits and the real packages in a folder outside the repository: tsc exited 0. That run is on an older Base and is not repeated here. The gate of #2054 will run it.

### docs/specs/api-sources/recipe-workers.examples.ts
- Who: RED edits (red-files). Red review reviews.
- What: `deps: (_signal, c: Context<AppEnv>) => c.env.deps,` becomes `deps: (c: Context<AppEnv>) => c.env.deps,`.
- Where: the route of example 6.1b. The file imports `opRoute` from `./recipe-hono.js`.
- When: RED, together with `recipe-hono.d.ts`.
- Why: the same sample is in the Workers section of `api-spec-all.md`.
- How: one line, edited in place. No gate compiles this file before #2054.

### packages/cli/src/types.ts
- Who: RED adds the declarations; code review reviews.
- What: add two `GeneratedModuleId` members, `'airlocks/http-route.ts'` and `'airlocks/hono.ts'`.
- Where: the union `GeneratedModuleId`, after `'airlocks/fs.ts'`.
- When: RED, in the backbone.
- Why: criteria 1 to 11; PC-116; the union types the keys of `TEMPLATES`.
- How: add the two string literal members; no logic.

### packages/cli/src/generate.ts
- Who: RED adds the entries; code review reviews.
- What: two `import` lines (`httpRouteTemplate`, `honoTemplate`) and two `TEMPLATES` entries: `'airlocks/http-route.ts': httpRouteTemplate` and `'airlocks/hono.ts': honoTemplate`.
- Where: `TEMPLATES`, after `'airlocks/fs.ts'`. `addTemplateImports` needs no change: it finds the `./http-route.ts` import of the Hono module by scanning its text.
- When: RED, in the backbone (entries that point at stubs).
- Why: criterion 10; R-12; PC-116.
- How: the type `Record<GeneratedModuleId, Template>` makes a missing entry a compile error.

### packages/cli/src/templates/imports.ts
- Who: RED makes the type change; code review reviews.
- What: `PackageImport.from` becomes `'core' | 'schema' | 'wire'`.
- Where: the interface `PackageImport`. Every caller passes `'core'`, so no caller changes.
- When: RED, in the backbone.
- Why: `airlocks/http-route.ts` imports `decode`, `formatIssues` and types of `@better-effect/schema`. On main an entry with `from: 'schema'` is a compile error.
- How: one line; `importLines` needs no change. In the style `packages` it writes one group of lines for each package. In the style `kit` it writes one value line and one type line, and the names of both packages come together from `'@better-effect/kit'`, for example `import { decode, panic, run } from '@better-effect/kit';`. `packages/kit/package.json` has no root export, so that text does not resolve today. This holds for every template that uses `importLines`, and `generate.spec.ts` pins the text. The new recipe takes the same form, so that one later fix covers all templates.

### packages/cli/src/templates/http-route.ts (new)
- Who: RED adds the declaration and a stub; GREEN writes the template text; code review reviews.
- What: `httpRouteTemplate: Template` with the module text of "Public API & types" and "Runtime & behaviour". RED stub: `text: notImplemented` from `@better-effect/kernel`.
- Where: cli project, `src/templates`; uses `importLines` from `./imports.ts`; under 400 lines (the module text is built in a function, as in `templates/http.ts`).
- When: RED commits the stub in the backbone; GREEN replaces it.
- Why: criteria 1 to 9 and 14; R-12; PC-116; PC-053.
- How: the generated code takes signals in objects (DL-348), uses `panic` for the one rethrow, reads each `options` field once, keeps names unabbreviated and has a doc comment on each export of the generated text. `packages/cli` itself takes no doc block: the rule `no-comments` refuses it.

### packages/cli/src/templates/hono.ts (new)
- Who: RED adds the declaration and a stub; GREEN writes the template text; code review reviews.
- What: `honoTemplate: Template` with `opRoute`. RED stub the same way as above.
- Where: cli project, `src/templates`; under 400 lines.
- When: RED commits the stub in the backbone; GREEN replaces it.
- Why: criteria 1 to 10 and 14; R-12; S-hono-01..03.
- How: the Hono part only reads `c.req` (the methods in "Runtime & behaviour"), builds the `RouteRequest` and calls `routeResponse`; it imports `./http-route.ts` with the extension of the project, as `templates/sql.ts` does.

### packages/cli/etc/cli.api.md
- Who: the director's generator writes it at RED; code review reviews.
- What: the API report gains the two `GeneratedModuleId` members.
- Where: `packages/cli/etc`, generated.
- When: RED (the union changes in RED).
- Why: `ai-sdlc/repository/knowledge/scope.md`: a RED public-API change commits its report.
- How: the target `api-report-write` of `cli`; no hand edit.

### .changeset/cli-http-route-recipes.md (new)
- Who: RED writes; code review reviews.
- What: a `patch` changeset: "The generate stage writes the HTTP route recipes `airlocks/http-route.ts` and `airlocks/hono.ts`."
- Where: `.changeset`.
- When: RED, with the report.
- Why: `ai-sdlc/repository/knowledge/scope.md`: a RED public-API change commits its changeset.
- How: one file with the package `@better-effect/cli` and the sentence above.

### docs/migration/http-route-airlocks.md (new)
- Who: GREEN writes; code review reviews.
- What: one page: when to use the Hono route recipe, the example (the exact text of `HTTP_ROUTE_EXAMPLE`, the only code block of the page), JSON-only bodies and 415, the abort statuses, the `context` option, body limits as framework middleware.
- Where: `docs/migration`, beside `file-system-airlocks.md` and `sql-transaction-airlocks.md`.
- When: GREEN.
- Why: PC-116, criterion 12.
- How: the block is a `ts reference` block. `SAMPLE_PAGE_GLOBS` in `tools/scripts/doc-sample-model.ts` now takes `docs/**/*.md`, so the gate `doc-samples` would run a plain `ts` block, and it can resolve neither `hono` nor `../airlocks/hono.ts`. The transaction page marks its blocks the same way. `[HRT-37]` and `[HRT-38]` check and run the text in place of that gate.

### docs/migration/effect-to-better-effect.md
- Who: GREEN edits; code review reviews.
- What: one line: "For an HTTP route with Hono, use the recipe in [HTTP route airlocks](http-route-airlocks.md)."
- Where: after the line "For one database transaction, use the recipe in [SQL transaction airlocks](sql-transaction-airlocks.md)."
- When: GREEN, with the page.
- Why: criterion 12 (`[HRT-39]`).
- How: add the line; the spec case reads the guide.

Size estimate (added lines; specs and generated files not counted): `http-route.ts` about 250, `hono.ts` about 60, support files about 590, the page about 90, spec text and fixtures about 60, the rest about 15. Total about 1065: a little over the aim of 1000 and far under the limit of 2000. A further split would separate the shared contract cases from their first driver.

## 📏 Measurements

On `origin/main` `7b9dbf9f38ed2a07d55e52e50bb6a9fa15d6a15d`, run by the director:
- A throwaway spec with the edits of `imports.ts`, `recipe-hono.d.ts` and `recipe-hono.typetest.ts`: 3 of 3 cases pass. The fixture compiles; with the old name `Failures` kept, tsc reports the missing `FailureMap` and TS2578; the import lines are the ones quoted above. The probe used a small hand-written stand-in for the types of `hono`. The real package is not measured: `[HRT-45]` does that.
- `packages/cli/test/generate.spec.ts` with the same edits: 15 tests, 0 failed.
- `cli:typecheck` with `imports.ts` and `http-route-example.ts`: exit 0.
- `tools:changed-lint`: 7 planned files touched, `4 files, 0 findings`; `imports.ts`, `1 files, 0 findings`.

<details><summary>The measured fixture (recipe-hono.typetest.ts)</summary>

```ts
import type { Context } from "hono";
import { NamedError, op } from "./core.js";
import { opRoute } from "./recipe-hono.js";
import type { FailureMap } from "./recipe-hono.js";
// @ts-expect-error the old name `Failures` is no longer exported
import type { Failures as RemovedFailures } from "./recipe-hono.js";

class UserNotFound extends NamedError("UserNotFound")<{ id: string }> {}
class RateLimited extends NamedError("RateLimited")<{ retryAfter: number }> {}
type RouteDeps = { readonly names: ReadonlyMap<string, string> };
type RouteEnv = { Bindings: { deps: RouteDeps } };

const getUser = (id: string) =>
  op<{ errors: UserNotFound | RateLimited; deps: RouteDeps }>("getUser")(async ({ deps, fail }) => {
    const name = deps.names.get(id);
    return name === undefined ? fail(new UserNotFound({ id })) : Response.json({ id, name });
  });

const stop = new AbortController();
export const failures = { UserNotFound: 404, RateLimited: 429 } satisfies FailureMap<UserNotFound | RateLimited>;
// @ts-expect-error RateLimited has no entry
export const missing = { UserNotFound: 404 } satisfies FailureMap<UserNotFound | RateLimited>;

export const contextFirst = opRoute(() => getUser("7"), { deps: (c: Context<RouteEnv>) => c.env.deps, failures });
export const withSignal = opRoute(() => getUser("7"), {
  deps: async (c: Context<RouteEnv>, { signal }) => {
    signal.throwIfAborted();
    return c.env.deps;
  },
  failures,
});
// @ts-expect-error the signal is not the first argument
export const oldOrder = opRoute(() => getUser("7"), { deps: (_signal: AbortSignal, c: Context<RouteEnv>) => c.env.deps, failures });
export const withContext = opRoute(() => getUser("7"), { deps: { names: new Map<string, string>() }, failures, context: { signal: stop.signal } });
export type Removed = RemovedFailures;
```

tsc options: `target es2024`, `lib es2024, esnext.disposable, dom`, `module` and `moduleResolution` `nodenext`, `types: []`, `strict`, `erasableSyntaxOnly`, `skipLibCheck: false`, `noEmit`. The project holds copies of `core.d.ts`, `schema.d.ts` and `recipe-hono.d.ts`.

</details>

<details><summary>The text of HTTP_ROUTE_EXAMPLE</summary>

```ts
import { NamedError, op } from '@better-effect/core';
import { Hono } from 'hono';
import { opRoute } from '../airlocks/hono.ts';
import type { FailureMap } from '../airlocks/http-route.ts';

class UserNotFound extends NamedError('UserNotFound')<{ readonly id: string }> {}

interface UserDeps {
  readonly names: ReadonlyMap<string, string>;
}

const getUser = (id: string) =>
  op<{ errors: UserNotFound; deps: UserDeps }>('getUser')(async ({ deps, fail }) => {
    const name = deps.names.get(id);
    return name === undefined ? fail(new UserNotFound({ id })) : Response.json({ id, name });
  });

const failures = { UserNotFound: 404 } satisfies FailureMap<UserNotFound>;
const names = new Map([['7', 'Ada']]);

export const app = new Hono();

app.get(
  '/users/:id',
  opRoute((c) => getUser(c.req.param('id') ?? ''), { deps: { names }, failures }),
);
```

The text was only type-checked as a string. The recipe does not exist yet, so its first real check is `[HRT-38]`.

</details>

## 🧹 Unconverted files

None: `changed-lint` reports 0 findings on each planned file that exists and that it reads.

## 📐 Standards and patterns

- DL-513 / PC-062 / PC-063: `Id` is a word, not an initialism; the public name `GeneratedModuleId` stays.
- EA-10 Ports and adapters: the recipe is the inbound edge: platform request, op, response.
- EA-11 Make illegal states unrepresentable: `FailureMap<E>` makes a missing failure a compile error.
- PC-106 One way per task: one shared `routeResponse` and one shared case table for both frameworks.
- PC-107 Mirrored shapes: the Hono names stay (`c`, `Handler`, `Context`).
- PC-116 Recipes follow the conventions: options last, `{ signal }` in callbacks (DL-348), full names.
- PC-053 Specify fully and without ambiguity: the hostile-input rules are numbered steps with probe cases (criterion 14).
- PC-029 / PC-102: the signal comes from the request; no positional signal (G8 V-10 carried to recipe code).
- CC-15: every default is a named exported constant (499, 503, 415).
- CC-02: no own `AbortController`; `AbortSignal.any` combines the two signals.
- DL-27: defects stay native throws and never reach the client.
- ST-21 Issues · ST-22 Conventional Commits · ST-46 Clean room (no Effect source; the draft spec is ours) · EA-01 KISS (complexity at most 10) · PC-121 meaningful names.

## 🔍 Code review

- Review every modified file as a whole against G8 (boy scout rule).
- Focus: the abort split. 499 only when the request signal aborted; 503 when only `context.signal` aborted; never `app.onError`, never a `failures` entry (DL-449).
- Focus: a defect is rethrown as the same value and reaches `app.onError` exactly once; a typed failure never reaches it.
- Focus: the shared case table holds no Hono name, so #3063 adds only a driver.
- Focus: `make` and `deps` are not called when the handler is built, nor on a 415.
- Focus: each `options` field and each Hono accessor is read once per request (section "Hostile input", rules 1 and 5).

## ⚠️ Caveats and rollback

- The 415 answer applies only to a route that declares `input.body`; a route without it leaves the body unread for the op (S-http-09, streaming). This reads DL-244 "anything else is answered 415" for routes that decode a body.
- `context.signal` is the server's stop signal; that is how a 503 can happen (DL-449 "the server stopped the work").
- DL-557 and DL-558 say that a function in an airlock file returns a `Result` or an op, and that helpers live outside `airlocks/`. `opRoute` returns a Hono `Handler` and `routeResponse` a `Promise<Response>`: the framework and DL-244 need these types, and the edge is where an op becomes a platform answer. `airlocks/lambda.ts` on main has the same form. The rule `fallible-returns-result` only warns in an upgraded app.
- The Fastify draft (`recipe-fastify.d.ts`, its fixture in `recipe-http.typetest.ts` and the Fastify section of `api-spec-all.md`) keeps `(signal, context)`, `Failures<E>` and S-fastify-03 until #3063 changes them in its first commit. The oRPC draft (`ProcedureDeps`) keeps its order until #429.
- The `test` target of `cli` does not name `docs/` in its inputs. A later PR that changes only the page or the draft spec can therefore get a cached pass of `[HRT-37]` and `[HRT-45]`. `[TX-17]` has the same limit today.
- Undo: git revert; files that users already generated stay theirs.

## 🔗 Dependencies

**Depends on:** {{issue:hono}} (a person adds `hono` as a development dependency of `@better-effect/cli`). Decisions: DL-244, DL-348, DL-389, DL-449, DL-513, DL-557, DL-558, DL-591. Blocks #3063, #3064, #428. · **Priority:** P1

Soft order, no blocker: #3876 and #2054 install the packages for a check of all spec files. They do not put `hono` where the cli tests can load it.

## 📎 Drive sources (6 statements)

Offset = 0-based character index into the Drive doc text export (`text/plain`, a leading BOM counts as char 0); search the quote in the doc to jump there. Line = 1-based line in that export.

| Drive doc | Heading | Offset | Line | Status | Ids | Quote |
|---|---|---|---|---|---|---|
| [G1 Requirements, quality goals and constraints part 1 of 3 (](https://docs.google.com/document/d/1C4OShELecFq-4UBkZ5dkgTrrDEP9nbvspn-KLQ07n08/edit) | Capability parity (Effect v4 → better-effect) | 10576 | 46 | decided | DL-05,D-54,Q-B-http01-03 | Library used directly (Hono, Fastify or the runtime's own server); optional inbound airlock recipe that runs t |
| [G2 Context, strategy, building blocks, runtime, deployment p](https://docs.google.com/document/d/1hW6JRm1pfBlgUmvEfmGC5xs4lnM1FF1QCR-StjelDjg/edit) | 5.3 Airlock recipes (docs and agent guide, not pac | 16268 | 88 | decided | DL-05 | \| Hono route; Fastify route \| inbound \| `adapter-hono`, `adapter-fastify`, `adapter-http` (`opRoute`) \| `r |
| [Recipes plan (DL-05, airlocks) part 1 of 3](https://docs.google.com/document/d/1bhRgxG9Q9hJOAHLKmQTOCG2aR0TZ4jJ17VrmVyxQQ3Q/edit) | 2.1 | 5937 | 58 | decided | RP-HONO,R-12,R-13,S-http-01..11 | \| Recipes \| **Inbound:** "HTTP route with Hono" → `airlocks/hono.ts`; "HTTP route with Fastify" → `airlocks/ |
| [Recipes plan (DL-05, airlocks) part 1 of 3](https://docs.google.com/document/d/1bhRgxG9Q9hJOAHLKmQTOCG2aR0TZ4jJ17VrmVyxQQ3Q/edit) | 2.11 | 17531 | 186 | decided | R-12 | \| R-12 \| HTTP route (Hono) \| inbound \| `airlocks/hono.ts` \| hono, http \| |
| [Recipes plan (DL-05, airlocks) part 1 of 3](https://docs.google.com/document/d/1bhRgxG9Q9hJOAHLKmQTOCG2aR0TZ4jJ17VrmVyxQQ3Q/edit) | 2.11 | 17604 | 187 | decided | R-13 | \| R-13 \| HTTP route (Fastify) \| inbound \| `airlocks/fastify.ts` \| fastify, http \| |
| [Recipes plan (DL-05, airlocks) part 3 of 3](https://docs.google.com/document/d/1XR4NlbbGl3TVaxR89AD1nWO7ArKDlUkFTVgaRyw0FDE/edit) | 6.3 | 11494 | 80 | decided | Q-API-adapter-http-02,Q-B-http01-03 | \| adapter-http-02 \| **moot** (export part) \| Was: export the 499 status constant. The value stays Q-B-http0 |

## 📝 Links

Epic #248 · task ids from the earlier plan are in the Drive archive `ai-plans-2026-12-01-handoff.tgz`.
