# Naming audit: HTTP and HttpApi

Part of the [naming audit](README.md). Rows: the Effect exports of these modules that become a better-effect API (disposition core, package or new-in-be). The column "Effect export" links to the migration page of the export.

77 rows: keep 70, keep (decided by the owner) 0, revert-candidate 0, revert (decided by the owner) 7, other owner decision 0, unclear 0. Kinds: same-name 3, rename 8, shape-change 54, merged 11, split 1.

Columns: ID (quote it in review comments); Effect export; better-effect name or shape; Kind; Rule (1 platform, 2 Effect, 3 Rust, 4 new name with a reason); Reason; Decision ids; Tag; Proposal or question.

## effect/http-api/HttpApiClient

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| HTP-001 | [`HttpApiClient.decodeResponse`](../migration/exports/effect/http-api/HttpApiClient.md#decodeResponse) | `res.json()` + `decode(schema)` (@better-effect/schema) | shape-change | 2 | client helper replaced by platform `fetch`/`json()` plus Effect's `decode` name |  | keep |  |

## effect/http-api/HttpApiEndpoint

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| HTP-002 | [`HttpApiEndpoint.Error`](../migration/exports/effect/http-api/HttpApiEndpoint.md#Error) | `ErrorOf<T>` type | rename | 4 | a bare `Error` type export would shadow the global `Error` class (platform clash) | N-C08-03 | keep |  |
| HTP-003 | [`HttpApiEndpoint.Errors`](../migration/exports/effect/http-api/HttpApiEndpoint.md#Errors) | `ErrorOf<T>` type | merged | 4 | one declared failure union read from the op; `Error`/`Errors` would shadow the global `Error` | N-C08-03 | keep |  |
| HTP-004 | [`HttpApiEndpoint.ErrorsWithIdentifier`](../migration/exports/effect/http-api/HttpApiEndpoint.md#ErrorsWithIdentifier) | `ErrorOf<T>` type | merged | 4 | failures belong to the op, not the route; same helper as `Error` | N-C08-03 | keep |  |

## effect/http-api/HttpApiError

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| HTP-005 | [`HttpApiError.BadRequest`](../migration/exports/effect/http-api/HttpApiError.md#BadRequest) | app `NamedError` named after the domain + `failures: { X: 400 }` on `opRoute` | shape-change | 4 | status-code classes dropped: the failure is named after the domain and the status is mapped once at the HTTP edge | D-54, Q-C21-01, DL-58 | keep |  |
| HTP-006 | [`HttpApiError.Unauthorized`](../migration/exports/effect/http-api/HttpApiError.md#Unauthorized) | app `NamedError` named after the domain + `failures: { X: 401 }` on `opRoute` | shape-change | 4 | status-code classes dropped: the failure is named after the domain and the status is mapped once at the HTTP edge | D-54, Q-C21-01, DL-58 | keep |  |
| HTP-007 | [`HttpApiError.Forbidden`](../migration/exports/effect/http-api/HttpApiError.md#Forbidden) | app `NamedError` named after the domain + `failures: { X: 403 }` on `opRoute` | shape-change | 4 | status-code classes dropped: the failure is named after the domain and the status is mapped once at the HTTP edge | D-54, Q-C21-01, DL-58 | keep |  |
| HTP-008 | [`HttpApiError.NotFound`](../migration/exports/effect/http-api/HttpApiError.md#NotFound) | app `NamedError` named after the domain + `failures: { X: 404 }` on `opRoute` | shape-change | 4 | status-code classes dropped: the failure is named after the domain and the status is mapped once at the HTTP edge | D-54, Q-C21-01, DL-58 | keep |  |
| HTP-009 | [`HttpApiError.MethodNotAllowed`](../migration/exports/effect/http-api/HttpApiError.md#MethodNotAllowed) | app `NamedError` named after the domain + `failures: { X: 405 }` on `opRoute` | shape-change | 4 | status-code classes dropped: the failure is named after the domain and the status is mapped once at the HTTP edge | D-54, Q-C21-01, DL-58 | keep |  |
| HTP-010 | [`HttpApiError.NotAcceptable`](../migration/exports/effect/http-api/HttpApiError.md#NotAcceptable) | app `NamedError` named after the domain + `failures: { X: 406 }` on `opRoute` | shape-change | 4 | status-code classes dropped: the failure is named after the domain and the status is mapped once at the HTTP edge | D-54, Q-C21-01, DL-58 | keep |  |
| HTP-011 | [`HttpApiError.RequestTimeout`](../migration/exports/effect/http-api/HttpApiError.md#RequestTimeout) | app `NamedError` + `failures: { X: 408 }`; own deadline: core `timeout` | shape-change | 4 | status class dropped; core timeout failure is `TimeoutLimitError` because `TimeoutError` is a DOMException name | D-54, Q-C08-01, DL-144 | keep |  |
| HTP-012 | [`HttpApiError.Conflict`](../migration/exports/effect/http-api/HttpApiError.md#Conflict) | app `NamedError` named after the domain + `failures: { X: 409 }` on `opRoute` | shape-change | 4 | status-code classes dropped: the failure is named after the domain and the status is mapped once at the HTTP edge | D-54, Q-C21-01, DL-58 | keep |  |
| HTP-013 | [`HttpApiError.Gone`](../migration/exports/effect/http-api/HttpApiError.md#Gone) | app `NamedError` named after the domain + `failures: { X: 410 }` on `opRoute` | shape-change | 4 | status-code classes dropped: the failure is named after the domain and the status is mapped once at the HTTP edge | D-54, Q-C21-01, DL-58 | keep |  |
| HTP-014 | [`HttpApiError.UnprocessableEntity`](../migration/exports/effect/http-api/HttpApiError.md#UnprocessableEntity) | app `NamedError` named after the domain + `failures: { X: 422 }` on `opRoute` | shape-change | 4 | status-code classes dropped: the failure is named after the domain and the status is mapped once at the HTTP edge | D-54, Q-C21-01, DL-58 | keep |  |
| HTP-015 | [`HttpApiError.InternalServerError`](../migration/exports/effect/http-api/HttpApiError.md#InternalServerError) | declared domain `NamedError` + `failures: { X: 500 }`; unexpected throw = defect | shape-change | 4 | an unexpected throw is a defect turned into 500 by the framework; no status class | DL-27, D-54 | keep |  |
| HTP-016 | [`HttpApiError.NotImplemented`](../migration/exports/effect/http-api/HttpApiError.md#NotImplemented) | app `NamedError` named after the domain + `failures: { X: 501 }` on `opRoute` | shape-change | 4 | status-code classes dropped: the failure is named after the domain and the status is mapped once at the HTTP edge | D-54, Q-C21-01, DL-58 | keep |  |
| HTP-017 | [`HttpApiError.ServiceUnavailable`](../migration/exports/effect/http-api/HttpApiError.md#ServiceUnavailable) | app `NamedError` named after the domain + `failures: { X: 503 }` on `opRoute` | shape-change | 4 | status-code classes dropped: the failure is named after the domain and the status is mapped once at the HTTP edge | D-54, Q-C21-01, DL-58 | keep |  |
| HTP-018 | [`HttpApiError.BadRequestProblem`](../migration/exports/effect/http-api/HttpApiError.md#BadRequestProblem) | `ParseError` + one `failures` mapping entry | merged | 2 | validation failures collapse into the schema package's `ParseError` (Effect's readable name); problem rendering is app code | Q-C21-03 | keep |  |
| HTP-019 | [`HttpApiError.HttpApiSchemaError`](../migration/exports/effect/http-api/HttpApiError.md#HttpApiSchemaError) | `ParseError` (@better-effect/schema) | merged | 2 | one validation failure for every slot; `ParseError` is a readable Effect name |  | keep |  |

## effect/http-api/HttpApiMiddleware

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| HTP-020 | [`HttpApiMiddleware.layerClient`](../migration/exports/effect/http-api/HttpApiMiddleware.md#layerClient) | `wire({ api: … })` (@better-effect/wire) | shape-change | 4 | `Layer` is banned FP vocabulary; the composition root is `wire` | CC-08, DL-32 | keep |  |

## effect/http-api/HttpApiSchema

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| HTP-021 | [`HttpApiSchema.StreamNdjson`](../migration/exports/effect/http-api/HttpApiSchema.md#StreamNdjson) | stream `map` / `mapOp` / `splitLines` + platform streams | shape-change | 2 | schema marker replaced by stream operators; `map`/`splitLines` keep Effect names, `mapOp` replaces `mapEffect` (no Effect type) | N-C08-05, N-C18-01, D-06 | keep |  |

## effect/http-api/index

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| HTP-022 | [`index.HttpApiError`](../migration/exports/effect/http-api/index.md#HttpApiError) | domain `NamedError` classes + `failures` map | shape-change | 4 | status classes become domain failures mapped at the edge | D-54, DL-58 | keep |  |

## effect/http/Cookies

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| HTP-023 | [`Cookies.CookiesError`](../migration/exports/effect/http/Cookies.md#CookiesError) | app `NamedError` `InvalidCookie { field }` | rename | 4 | flat app class with a `field`; nothing forces the new name, `CookiesError` reads fine and does not clash | DL-27 | **revert (decided Q51)** | name the recipe class `CookiesError` (flat, with `field`) |
| HTP-024 | [`Cookies.makeCookie`](../migration/exports/effect/http/Cookies.md#makeCookie) | object literal of type `SetCookie` (cookie library) | shape-change | 4 | constructor dropped: a literal plus validation only for untrusted parts |  | keep |  |

## effect/http/Headers

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| HTP-025 | [`Headers.redact`](../migration/exports/effect/http/Headers.md#redact) | `redacted(v)` per value (@better-effect/config) | shape-change | 2 | header-specific helper replaced by Effect's readable `Redacted` concept applied per value |  | keep |  |
| HTP-026 | [`Headers.HeaderParseError`](../migration/exports/effect/http/Headers.md#HeaderParseError) | app `NamedError` `BadHeader { name, value }` | rename | 4 | usually no failure at all (absent header); when needed the app class got a synonym name with no rule-4 reason |  | **revert (decided Q51)** | name the optional recipe class `HeaderParseError` |
| HTP-027 | [`Headers.retryAfterDelay`](../migration/exports/effect/http/Headers.md#retryAfterDelay) | recipe helper `parseRetryAfter(value, now())` | merged | 2 | merges into the other Effect name `parseRetryAfter`; clock comes from the op (`now()`) | DL-08 | keep |  |

## effect/http/HttpBody

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| HTP-028 | [`HttpBody.HttpBodyError`](../migration/exports/effect/http/HttpBody.md#HttpBodyError) | `ParseError` for the schema case; bad own value = defect | shape-change | 4 | encoding your own value wrongly is a bug (defect), not a typed failure | DL-27 | keep |  |

## effect/http/HttpClient

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| HTP-029 | [`HttpClient.catch`](../migration/exports/effect/http/HttpClient.md#catch) | `orElse` (@better-effect/core) | rename | 2 | `catch` is a JS reserved word; `orElse` is Effect's own readable name for the same thing | DL-21 | keep |  |
| HTP-030 | [`HttpClient.catchTag`](../migration/exports/effect/http/HttpClient.md#catchTag) | `recover(op, { Name: handler })` | merged | 4 | failures are keyed by platform `name`, not `_tag`; `Tag` is a banned word and `catch` is reserved; one call for one or many | CC-08, DL-58, DV-35 | keep |  |
| HTP-031 | [`HttpClient.catchTags`](../migration/exports/effect/http/HttpClient.md#catchTags) | `recover(op, { A: …, B: … })` | merged | 4 | same as `catchTag`: keyed by `name` (no `_tag`), banned `Tag`, reserved `catch` | CC-08, DL-58, DV-35 | keep |  |
| HTP-032 | [`HttpClient.filterOrElse`](../migration/exports/effect/http/HttpClient.md#filterOrElse) | plain `if` in the op body | shape-change | 1 | a language `if` replaces the combinator (one way per task) | DL-21 | keep |  |
| HTP-033 | [`HttpClient.filterOrFail`](../migration/exports/effect/http/HttpClient.md#filterOrFail) | `if` + `fail(new X(…))` | shape-change | 2 | a language `if` plus Effect's readable `fail` | DL-21 | keep |  |
| HTP-034 | [`HttpClient.filterStatus`](../migration/exports/effect/http/HttpClient.md#filterStatus) | `if` on `res.status` + `fail` | shape-change | 1 | a language `if` on the platform `Response.status` | DL-21 | keep |  |
| HTP-035 | [`HttpClient.Retry`](../migration/exports/effect/http/HttpClient.md#Retry) | `RetryOptions` type of `retry` (@better-effect/schedule) | shape-change | 4 | namespace of helper types becomes one options type of `retry` | DL-33, Q17 | keep |  |
| HTP-036 | [`HttpClient.retry`](../migration/exports/effect/http/HttpClient.md#retry) | `retry(op, { times, policy })` (@better-effect/schedule) | same-name | 2 | same name and meaning; count is `times`, delay cap `maxDelay` | CC-06, DL-33, Q-API-schedule-02 | keep |  |
| HTP-037 | [`HttpClient.retryTransient`](../migration/exports/effect/http/HttpClient.md#retryTransient) | `retry` with `retryOnError` / `policy` (transient classes) | merged | 2 | the transient variant folds into `retry`; retry safety is an error class, not a predicate | CC-06, DL-92, DV-43 | keep |  |
| HTP-038 | [`HttpClient.timeout`](../migration/exports/effect/http/HttpClient.md#timeout) | `timeout(op, ms)` (@better-effect/core) | same-name | 1 | same name and meaning; backed by platform `AbortSignal.timeout` | CC-02, DL-114, DL-144 | keep |  |
| HTP-039 | [`HttpClient.tap`](../migration/exports/effect/http/HttpClient.md#tap) | `tap` (@better-effect/core) | same-name | 2 | same name and meaning |  | keep |  |
| HTP-040 | [`HttpClient.withScope`](../migration/exports/effect/http/HttpClient.md#withScope) | `scope(fn, { onExit })` (@better-effect/core) | shape-change | 2 | every op already has a signal linked to its scope; `scope` keeps Effect's readable noun | CC-02, DL-28 | keep |  |
| HTP-041 | [`HttpClient.SpanNameGenerator`](../migration/exports/effect/http/HttpClient.md#SpanNameGenerator) | `traced(name, op)` (@better-effect/opentelemetry) | shape-change | 4 | a client-level name generator becomes the first argument of `traced` | Q-C12-02, PC-103 | keep |  |

## effect/http/HttpClientError

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| HTP-042 | [`HttpClientError.TransportError`](../migration/exports/effect/http/HttpClientError.md#TransportError) | app `NamedError` `NetworkError { url, cause }` | rename | 4 | `NetworkError` is a DOMException name, so the rename creates the platform clash DL-144 forbids; `TransportError` reads fine | Q-C22-01, D-55, DL-144 | **revert (decided Q51)** | use `TransportError` (the current `NetworkError` is itself a DOMException name, DL-144) |
| HTP-043 | [`HttpClientError.StatusCodeError`](../migration/exports/effect/http/HttpClientError.md#StatusCodeError) | app `NamedError` `HttpStatusError { status, url, retryAfterMs? }` | rename | 4 | same concept, flat class; no reason written for leaving the readable Effect name | D-55, DL-92 | **revert (decided Q51)** | name the recipe class `StatusCodeError` (and its transient twin after it), or record the reason in D-55 |
| HTP-044 | [`HttpClientError.DecodeError`](../migration/exports/effect/http/HttpClientError.md#DecodeError) | app `BadBody` (not JSON) + `ParseError` (wrong shape) | split | 4 | one Effect failure splits into two distinct failures: unparsable body vs wrong shape |  | keep |  |
| HTP-045 | [`HttpClientError.EmptyBodyError`](../migration/exports/effect/http/HttpClientError.md#EmptyBodyError) | app `NamedError` `EmptyBodyError { url }` (own class; `cause` only for an underlying error) | merged | 4 | merged into the new `BadBody`; the surviving name could have been a readable Effect name | Q73a | **revert (decided Q51); own class, no cause category (Q73a)** | own class `EmptyBodyError`, drop `cause: 'empty'`; follow-up [#732](https://github.com/better-effect/effect/issues/732) |

## effect/http/HttpClientResponse

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| HTP-046 | [`HttpClientResponse.schemaBodyJson`](../migration/exports/effect/http/HttpClientResponse.md#schemaBodyJson) | `decode(schema)` on `await res.json()` | shape-change | 2 | body/header reading is platform code; validation is Effect's readable `decode` name, curried, failing with `ParseError` | N-C08-03 | keep |  |
| HTP-047 | [`HttpClientResponse.schemaBodyUrlParams`](../migration/exports/effect/http/HttpClientResponse.md#schemaBodyUrlParams) | `decode(schema)` on `URLSearchParams` of the body text | shape-change | 2 | body/header reading is platform code; validation is Effect's readable `decode` name, curried, failing with `ParseError` | N-C08-03 | keep |  |
| HTP-048 | [`HttpClientResponse.schemaHeaders`](../migration/exports/effect/http/HttpClientResponse.md#schemaHeaders) | `decode(schema)` on `Object.fromEntries(res.headers)` | shape-change | 2 | body/header reading is platform code; validation is Effect's readable `decode` name, curried, failing with `ParseError` | N-C08-03 | keep |  |
| HTP-049 | [`HttpClientResponse.schemaJson`](../migration/exports/effect/http/HttpClientResponse.md#schemaJson) | `decode(schema)` on a built `{ status, headers, body }` object | shape-change | 2 | body/header reading is platform code; validation is Effect's readable `decode` name, curried, failing with `ParseError` | N-C08-03 | keep |  |
| HTP-050 | [`HttpClientResponse.schemaNoBody`](../migration/exports/effect/http/HttpClientResponse.md#schemaNoBody) | `decode(schema)` on `{ status, headers }` | shape-change | 2 | body/header reading is platform code; validation is Effect's readable `decode` name, curried, failing with `ParseError` | N-C08-03 | keep |  |
| HTP-051 | [`HttpClientResponse.filterStatus`](../migration/exports/effect/http/HttpClientResponse.md#filterStatus) | `if` on `res.status` + `fail` | shape-change | 1 | a language `if` on the platform `Response.status` | DL-21 | keep |  |

## effect/http/HttpEffect

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| HTP-052 | [`HttpEffect.toWebHandlerLayerWith`](../migration/exports/effect/http/HttpEffect.md#toWebHandlerLayerWith) | `lazy(() => wire({ … }))` (@better-effect/wire) | shape-change | 4 | `Layer` is banned FP vocabulary; warm-container deps built once by `lazy` | CC-08, DL-32, RT-04, N-C09-05 | keep |  |
| HTP-053 | [`HttpEffect.toWebHandlerLayer`](../migration/exports/effect/http/HttpEffect.md#toWebHandlerLayer) | `lazy(() => wire({ … }))` + async dispose | shape-change | 4 | same as the `With` form; disposal is the wire result's async dispose | CC-08, DL-32, N-C09-05 | keep |  |

## effect/http/HttpIncomingMessage

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| HTP-054 | [`HttpIncomingMessage.schemaBodyJson`](../migration/exports/effect/http/HttpIncomingMessage.md#schemaBodyJson) | `decode(schema)` on `await req.json()` | shape-change | 2 | body/header reading is platform code; validation is Effect's readable `decode` name, curried, failing with `ParseError` | N-C08-03 | keep |  |
| HTP-055 | [`HttpIncomingMessage.schemaBodyUrlParams`](../migration/exports/effect/http/HttpIncomingMessage.md#schemaBodyUrlParams) | `decode(schema)` on `URLSearchParams` of `req.text()` | shape-change | 2 | body/header reading is platform code; validation is Effect's readable `decode` name, curried, failing with `ParseError` | N-C08-03 | keep |  |
| HTP-056 | [`HttpIncomingMessage.schemaHeaders`](../migration/exports/effect/http/HttpIncomingMessage.md#schemaHeaders) | `decode(schema)` on `Object.fromEntries(req.headers)` | shape-change | 2 | body/header reading is platform code; validation is Effect's readable `decode` name, curried, failing with `ParseError` | N-C08-03 | keep |  |

## effect/http/HttpRouter

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| HTP-057 | [`HttpRouter.Route`](../migration/exports/effect/http/HttpRouter.md#Route) | `ErrorOf<typeof op>` / `Deps<typeof op>` | shape-change | 4 | error and dependency types belong to the op; `Error` alone would shadow the global | N-C08-03 | keep |  |
| HTP-058 | [`HttpRouter.provideRequest`](../migration/exports/effect/http/HttpRouter.md#provideRequest) | `provide(op, partial)` (@better-effect/core) | merged | 2 | request-scoped provide folds into Effect's `provide` name with a partial deps object |  | keep |  |

## effect/http/HttpServer

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| HTP-059 | [`HttpServer.serveEffect`](../migration/exports/effect/http/HttpServer.md#serveEffect) | `runMain` recipe + platform `serve` | shape-change | 2 | process lifecycle goes to `runMain` (Effect's readable name); serving is platform/framework code | DL-05 | keep |  |

## effect/http/HttpServerError

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| HTP-060 | [`HttpServerError.RequestParseError`](../migration/exports/effect/http/HttpServerError.md#RequestParseError) | `ParseError` (+ app `BadRequest` for malformed JSON) | merged | 2 | request validation collapses into `ParseError`, a readable Effect name |  | keep |  |
| HTP-061 | [`HttpServerError.ClientAbort`](../migration/exports/effect/http/HttpServerError.md#ClientAbort) | `settle(op)` result kind `aborted` | shape-change | 1 | client disconnect is the op's `AbortSignal` firing; `aborted` is the platform word | CC-01, DL-113 | keep |  |

## effect/http/HttpServerRequest

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| HTP-062 | [`HttpServerRequest.schemaCookies`](../migration/exports/effect/http/HttpServerRequest.md#schemaCookies) | `decode(schema)` on `parseCookie(…)` (cookie library) | shape-change | 2 | body/header reading is platform code; validation is Effect's readable `decode` name, curried, failing with `ParseError` | N-C08-03 | keep |  |
| HTP-063 | [`HttpServerRequest.schemaHeaders`](../migration/exports/effect/http/HttpServerRequest.md#schemaHeaders) | `decode(schema)` on `Object.fromEntries(req.headers)` | shape-change | 2 | body/header reading is platform code; validation is Effect's readable `decode` name, curried, failing with `ParseError` | N-C08-03 | keep |  |
| HTP-064 | [`HttpServerRequest.schemaSearchParams`](../migration/exports/effect/http/HttpServerRequest.md#schemaSearchParams) | `decode(schema)` on `new URL(req.url).searchParams` | shape-change | 2 | body/header reading is platform code; validation is Effect's readable `decode` name, curried, failing with `ParseError` | N-C08-03 | keep |  |
| HTP-065 | [`HttpServerRequest.schemaBodyJson`](../migration/exports/effect/http/HttpServerRequest.md#schemaBodyJson) | `decode(schema)` on `await req.json()` | shape-change | 2 | body/header reading is platform code; validation is Effect's readable `decode` name, curried, failing with `ParseError` | N-C08-03 | keep |  |
| HTP-066 | [`HttpServerRequest.schemaBodyForm`](../migration/exports/effect/http/HttpServerRequest.md#schemaBodyForm) | `decode(schema)` on `await req.formData()` | shape-change | 2 | body/header reading is platform code; validation is Effect's readable `decode` name, curried, failing with `ParseError` | N-C08-03 | keep |  |
| HTP-067 | [`HttpServerRequest.schemaBodyUrlParams`](../migration/exports/effect/http/HttpServerRequest.md#schemaBodyUrlParams) | `decode(schema)` on `URLSearchParams` of `req.text()` | shape-change | 2 | body/header reading is platform code; validation is Effect's readable `decode` name, curried, failing with `ParseError` | N-C08-03 | keep |  |
| HTP-068 | [`HttpServerRequest.schemaBodyFormJson`](../migration/exports/effect/http/HttpServerRequest.md#schemaBodyFormJson) | `decode(schema)` on `JSON.parse` of a form field | shape-change | 2 | body/header reading is platform code; validation is Effect's readable `decode` name, curried, failing with `ParseError` | N-C08-03 | keep |  |

## effect/http/Multipart

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| HTP-069 | [`Multipart.MultipartError`](../migration/exports/effect/http/Multipart.md#MultipartError) | app `NamedError` `MultipartError { kind, cause? }` via `airlock` | rename | 4 | flat app class for untrusted uploads; the synonym name has no rule-4 reason | Q73a | **revert (decided Q51); field kind, not reason (Q73a)** | name the recipe class `MultipartError`, field `kind`; follow-up [#732](https://github.com/better-effect/effect/issues/732) |
| HTP-070 | [`Multipart.schemaPersisted`](../migration/exports/effect/http/Multipart.md#schemaPersisted) | `decode(schema)` on `Object.fromEntries(form)` | shape-change | 2 | body/header reading is platform code; validation is Effect's readable `decode` name, curried, failing with `ParseError` | N-C08-03 | keep |  |
| HTP-071 | [`Multipart.schemaJson`](../migration/exports/effect/http/Multipart.md#schemaJson) | `decode(schema)` on `JSON.parse` of a form field | shape-change | 2 | body/header reading is platform code; validation is Effect's readable `decode` name, curried, failing with `ParseError` | N-C08-03 | keep |  |

## effect/http/index

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| HTP-072 | [`index.HttpClientError`](../migration/exports/effect/http/index.md#HttpClientError) | flat union of app `NamedError` classes | shape-change | 4 | no namespace or `reason` wrapper; failures are a flat union told apart by `name` | CC-01, DL-58 | keep |  |

## effect/http/ProblemDetails

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| HTP-073 | [`ProblemDetails.optionalMember`](../migration/exports/effect/http/ProblemDetails.md#optionalMember) | validator fallback (`z.catch(z.optional(…))`) | shape-change | 4 | no better-effect API: the validator expresses it (RFC 9457 recipe is app-owned) | Q-C21-03, DL-104 | keep |  |
| HTP-074 | [`ProblemDetails.fixedMember`](../migration/exports/effect/http/ProblemDetails.md#fixedMember) | validator literal with fallback | shape-change | 4 | no better-effect API: the validator expresses it | Q-C21-03, DL-104 | keep |  |
| HTP-075 | [`ProblemDetails.Schema`](../migration/exports/effect/http/ProblemDetails.md#Schema) | app validator schema + `decode(Problem)` | shape-change | 4 | no shipped problem schema; app-owned RFC 9457 recipe decoded with `decode` | Q-C21-03 | keep |  |

## effect/http/Url

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| HTP-076 | [`Url.UrlError`](../migration/exports/effect/http/Url.md#UrlError) | app `NamedError` `BadUrl { input }` | rename | 4 | only needed for outside input; the synonym name has no rule-4 reason (`UrlError` is not a platform name) | Q-C22-01 | **revert (decided Q51)** | name the recipe class `UrlError` |

## effect/http/UrlParams

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| HTP-077 | [`UrlParams.redact`](../migration/exports/effect/http/UrlParams.md#redact) | `redacted(v)` per value (@better-effect/config) | shape-change | 2 | same as `Headers.redact`: Effect's `Redacted` concept applied per value |  | keep |  |

Inconsistencies found while auditing this group: 9, listed under "http-and-api" in the [inconsistency files](README.md#inconsistencies).
