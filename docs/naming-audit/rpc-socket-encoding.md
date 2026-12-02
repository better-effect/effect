# Naming audit: RPC, sockets, encodings, GraphQL, workers

Part of the [naming audit](README.md). Rows: the Effect exports of these modules that become a better-effect API (disposition core, package or new-in-be). The column "Effect export" links to the migration page of the export.

82 rows: keep 61, keep (decided by the owner) 0, revert-candidate 0, revert (decided by the owner) 19, other owner decision 2, unclear 0. Kinds: same-name 2, rename 26, shape-change 48, merged 6, split 0.

Columns: ID (quote it in review comments); Effect export; better-effect name or shape; Kind; Rule (1 platform, 2 Effect, 3 Rust, 4 new name with a reason); Reason; Decision ids; Tag; Proposal or question.

## effect/encoding/Csv

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| RPC-001 | [`Csv.decodeSchemaString`](../migration/exports/effect/encoding/Csv.md#decodeSchemaString) | stream `mapOp` + `decode(schema)` on csv-parse rows | shape-change | 2 | format codec module replaced by a parser library plus Effect's readable `decode`; `mapOp` replaces `mapEffect` | N-C08-05, Q-C08-10 | keep |  |
| RPC-002 | [`Csv.decodeSchema`](../migration/exports/effect/encoding/Csv.md#decodeSchema) | stream `mapOp` + `decode(schema)` on csv-parse rows (bytes) | shape-change | 2 | format codec module replaced by a parser library plus Effect's readable `decode`; `mapOp` replaces `mapEffect` | N-C08-05, Q-C08-10 | keep |  |
| RPC-003 | [`Csv.encodeSchemaString`](../migration/exports/effect/encoding/Csv.md#encodeSchemaString) | `encode(schema)` (@better-effect/schema) + csv-stringify | shape-change | 2 | format-specific encoder replaced by `encode(schema)(value)` (Effect's readable name) plus platform serialisation; migration text is stale (says plain `toWire`) | DL-104, D-07 | keep |  |
| RPC-004 | [`Csv.encodeSchema`](../migration/exports/effect/encoding/Csv.md#encodeSchema) | `encode(schema)` (@better-effect/schema) + csv-stringify pipeline | shape-change | 2 | format-specific encoder replaced by `encode(schema)(value)` (Effect's readable name) plus platform serialisation; migration text is stale (says plain `toWire`) | DL-104, D-07 | keep |  |

## effect/encoding/EncodingError

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| RPC-005 | [`EncodingError.EncodingError`](../migration/exports/effect/encoding/EncodingError.md#EncodingError) | app `NamedError` `BadEncoding { format, message }` | rename | 4 | `EncodingError` is a DOMException name; a same-named class would break `name`-based matching | DL-144, CC-01 | keep |  |

## effect/encoding/JsonArray

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| RPC-006 | [`JsonArray.decodeSchemaString`](../migration/exports/effect/encoding/JsonArray.md#decodeSchemaString) | `JSON.parse` + `decode(z.array(Item))` | shape-change | 2 | platform `JSON.parse` plus Effect's readable `decode` |  | keep |  |
| RPC-007 | [`JsonArray.decodeSchema`](../migration/exports/effect/encoding/JsonArray.md#decodeSchema) | stream `mapOp` + `decode(schema)` on streamed JSON array elements | shape-change | 2 | format codec module replaced by a parser library plus Effect's readable `decode`; `mapOp` replaces `mapEffect` | N-C08-05, Q-C08-10 | keep |  |
| RPC-008 | [`JsonArray.encodeSchemaString`](../migration/exports/effect/encoding/JsonArray.md#encodeSchemaString) | `encode(schema)` (@better-effect/schema) + a JSON-array writer | shape-change | 2 | format-specific encoder replaced by `encode(schema)(value)` (Effect's readable name) plus platform serialisation; migration text is stale (says plain `toWire`) | DL-104, D-07 | keep |  |
| RPC-009 | [`JsonArray.encodeSchema`](../migration/exports/effect/encoding/JsonArray.md#encodeSchema) | `encode(schema)` (@better-effect/schema) + `TextEncoder` | shape-change | 2 | format-specific encoder replaced by `encode(schema)(value)` (Effect's readable name) plus platform serialisation; migration text is stale (says plain `toWire`) | DL-104, D-07 | keep |  |

## effect/encoding/Ndjson

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| RPC-010 | [`Ndjson.NdjsonError`](../migration/exports/effect/encoding/Ndjson.md#NdjsonError) | app `NamedError` `BadLine { line, message }` | rename | 4 | app-declared flat class; the `Pack` half becomes a defect, but the parse half keeps the same meaning under a synonym name | CC-01, DL-27 | **revert (decided Q51)** | name the recipe class `NdjsonError` (parse case only) |
| RPC-011 | [`Ndjson.encodeString`](../migration/exports/effect/encoding/Ndjson.md#encodeString) | stream `map` + `JSON.stringify(v) + "\n"` | shape-change | 1 | platform `JSON.stringify` inside the stream `map` operator | N-C08-05 | keep |  |
| RPC-012 | [`Ndjson.encode`](../migration/exports/effect/encoding/Ndjson.md#encode) | stream `map` + `TextEncoder` / `TextEncoderStream` | shape-change | 1 | platform encoders inside the stream `map` operator |  | keep |  |
| RPC-013 | [`Ndjson.encodeSchema`](../migration/exports/effect/encoding/Ndjson.md#encodeSchema) | `encode(schema)` (@better-effect/schema) + `JSON.stringify` + `TextEncoder` | shape-change | 2 | format-specific encoder replaced by `encode(schema)(value)` (Effect's readable name) plus platform serialisation; migration text is stale (says plain `toWire`) | DL-104, D-07 | keep |  |
| RPC-014 | [`Ndjson.encodeSchemaString`](../migration/exports/effect/encoding/Ndjson.md#encodeSchemaString) | `encode(schema)` (@better-effect/schema) + `JSON.stringify` | shape-change | 2 | format-specific encoder replaced by `encode(schema)(value)` (Effect's readable name) plus platform serialisation; migration text is stale (says plain `toWire`) | DL-104, D-07 | keep |  |
| RPC-015 | [`Ndjson.decodeString`](../migration/exports/effect/encoding/Ndjson.md#decodeString) | `splitLines` + `filter` + `JSON.parse` | shape-change | 2 | `splitLines` keeps Effect's stream name; parsing is platform `JSON.parse` | N-C08-05 | keep |  |
| RPC-016 | [`Ndjson.decode`](../migration/exports/effect/encoding/Ndjson.md#decode) | `splitLines(src, { maxLength })` + `JSON.parse` | shape-change | 2 | Effect's `splitLines` with a bounded line length (`maxLength` counts UTF-16 units, not bytes like `maxLineBytes`) | N-C18-01 | keep |  |
| RPC-017 | [`Ndjson.decodeSchema`](../migration/exports/effect/encoding/Ndjson.md#decodeSchema) | stream `mapOp` + `decode(schema)` on `splitLines` + `JSON.parse` | shape-change | 2 | format codec module replaced by a parser library plus Effect's readable `decode`; `mapOp` replaces `mapEffect` | N-C08-05, Q-C08-10 | keep |  |
| RPC-018 | [`Ndjson.decodeSchemaString`](../migration/exports/effect/encoding/Ndjson.md#decodeSchemaString) | stream `mapOp` + `decode(schema)` on `splitLines` of text | shape-change | 2 | format codec module replaced by a parser library plus Effect's readable `decode`; `mapOp` replaces `mapEffect` | N-C08-05, Q-C08-10 | keep |  |

## effect/encoding/Sse

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| RPC-019 | [`Sse.EventTooLarge`](../migration/exports/effect/encoding/Sse.md#EventTooLarge) | app `NamedError` `EventTooLarge { max }` | same-name | 2 | same name and meaning (app-declared, enforced by the app) |  | keep |  |
| RPC-020 | [`Sse.SseError`](../migration/exports/effect/encoding/Sse.md#SseError) | concrete failures listed in the op's `errors` | shape-change | 4 | no wrapper error around one reason: flat tagged failures | CC-01 | keep |  |
| RPC-021 | [`Sse.decodeSchema`](../migration/exports/effect/encoding/Sse.md#decodeSchema) | stream `mapOp` + `decode(schema)` on parsed SSE events | shape-change | 2 | format codec module replaced by a parser library plus Effect's readable `decode`; `mapOp` replaces `mapEffect` | N-C08-05, Q-C08-10 | keep |  |
| RPC-022 | [`Sse.decodeDataSchema`](../migration/exports/effect/encoding/Sse.md#decodeDataSchema) | `mapOp` + `decode(schema)(JSON.parse(e.data))` | shape-change | 2 | platform `JSON.parse` plus Effect's readable `decode` | N-C08-05 | keep |  |
| RPC-023 | [`Sse.encodeSchema`](../migration/exports/effect/encoding/Sse.md#encodeSchema) | `encode(schema)` (@better-effect/schema) + an SSE frame writer | shape-change | 2 | format-specific encoder replaced by `encode(schema)(value)` (Effect's readable name) plus platform serialisation; migration text is stale (says plain `toWire`) | DL-104, D-07 | keep |  |

## effect/encoding/index

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| RPC-024 | [`index.EncodingError`](../migration/exports/effect/encoding/index.md#EncodingError) | app `NamedError` `BadEncoding` | rename | 4 | `EncodingError` is a DOMException name (platform clash) | DL-144, CC-01 | keep |  |
| RPC-025 | [`index.Ndjson`](../migration/exports/effect/encoding/index.md#Ndjson) | stream `splitLines` / `map` + `JSON` recipe | shape-change | 2 | no namespace; recipe on stream operators that keep Effect names | N-C18-01 | keep |  |

## effect/graphql/GraphQL

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| RPC-026 | [`GraphQL.Error`](../migration/exports/effect/graphql/GraphQL.md#Error) | `ErrorOf<T>` type | rename | 4 | a bare `Error` type export would shadow the global `Error` class | N-C08-03 | keep |  |
| RPC-027 | [`GraphQL.Services`](../migration/exports/effect/graphql/GraphQL.md#Services) | `Deps<T>` type | rename | 4 | requirements are a plain structural deps object, not a context of tagged services (different semantics; `deps` is an allowed short word) | CC-08, DL-58 | keep |  |

## effect/graphql/GraphQLClient

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| RPC-028 | [`GraphQLClient.defaultSubscriptionRetry`](../migration/exports/effect/graphql/GraphQLClient.md#defaultSubscriptionRetry) | a `Policy` function for `retry` (@better-effect/schedule) | shape-change | 4 | a default schedule value becomes a policy function the app writes; no shipped default | DL-33 | keep |  |
| RPC-029 | [`GraphQLClient.makeTest`](../migration/exports/effect/graphql/GraphQLClient.md#makeTest) | `fakeDeps({ gql: … })` (@better-effect/test) | shape-change | 4 | no test layer: the transport port is faked in the deps object (`Layer` is banned vocabulary) | CC-08 | keep |  |

## effect/graphql/GraphQLClientError

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| RPC-030 | [`GraphQLClientError.EncodeError`](../migration/exports/effect/graphql/GraphQLClientError.md#EncodeError) | `ParseError` from `decode(doc.variables)` | merged | 2 | bad variables are one validation failure; `ParseError` is a readable Effect name | DL-104 | keep |  |
| RPC-031 | [`GraphQLClientError.DecodeError`](../migration/exports/effect/graphql/GraphQLClientError.md#DecodeError) | `ParseError` from `decode(doc.result)` | merged | 2 | same class for both directions; `ParseError` is a readable Effect name |  | keep |  |

## effect/graphql/GraphQLResolver

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| RPC-032 | [`GraphQLResolver.request`](../migration/exports/effect/graphql/GraphQLResolver.md#request) | `batch(loader)` returns `(key) => Op` (@better-effect/cache) | shape-change | 4 | resolver value plus request collapse into one keyed function; no separate resolver to convert | Q-C11-02 | keep |  |
| RPC-033 | [`GraphQLResolver.ordered`](../migration/exports/effect/graphql/GraphQLResolver.md#ordered) | `batch(loader, { maxBatch })` returning one `Result` per key in order | shape-change | 4 | the ordering contract is the loader's return shape | Q-C11-02 | keep |  |
| RPC-034 | [`GraphQLResolver.findById`](../migration/exports/effect/graphql/GraphQLResolver.md#findById) | `batch(…)` with a `Map` keyed by id in the loader | shape-change | 4 | id matching is app code in the loader body | Q-C11-02 | keep |  |

## effect/graphql/index

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| RPC-035 | [`index.GraphQLResolver`](../migration/exports/effect/graphql/index.md#GraphQLResolver) | `batch(loader)` (@better-effect/cache) | shape-change | 4 | resolver module replaced by the keyed batching function | Q-C11-02 | keep |  |

## effect/net/Dns

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| RPC-036 | [`Dns.DnsError`](../migration/exports/effect/net/Dns.md#DnsError) | app `NamedError` `DnsFailed { hostname, code }` | rename | 4 | flat app class with the same meaning; the synonym name has no rule-4 reason and `DnsError` clashes with nothing |  | **revert (decided Q51)** | name the recipe class `DnsError` |

## effect/net/NetAddress

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| RPC-037 | [`NetAddress.NetAddressError`](../migration/exports/effect/net/NetAddress.md#NetAddressError) | app `NamedError` `BadAddress { input }` | rename | 4 | flat app class with the same meaning; the synonym name has no rule-4 reason and `NetAddressError` clashes with nothing | DL-27 | **revert (decided Q51)** | name the recipe class `NetAddressError` |

## effect/rpc/Rpc

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| RPC-038 | [`Rpc.ToHandlerFn`](../migration/exports/effect/rpc/Rpc.md#ToHandlerFn) | ordinary op factory `op<…>(name)(fn)` | shape-change | 4 | handler type is the op factory itself; no RPC-specific handler type | DL-50 | keep |  |
| RPC-039 | [`Rpc.ResultFrom`](../migration/exports/effect/rpc/Rpc.md#ResultFrom) | `Op<A, E, R>` type | shape-change | 4 | the handler result type is the op type; `Effect` is replaced by `Op` (no Effect data type) | Q-C27-01, DL-50 | keep |  |
| RPC-040 | [`Rpc.uninterruptible`](../migration/exports/effect/rpc/Rpc.md#uninterruptible) | `shield(op)` (@better-effect/core) | rename | 4 | different semantics: cooperative abort instead of fiber interruption; "uninterruptible" names a fiber concept | DV-09, N-C08-02, DL-139 | keep |  |

## effect/rpc/RpcClient

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| RPC-041 | [`RpcClient.layerProtocolHttp`](../migration/exports/effect/rpc/RpcClient.md#layerProtocolHttp) | `wire({ api: … })` building an oRPC client | shape-change | 4 | `Layer` is banned; the client is a dep built once by `wire` | CC-08, DL-32 | keep |  |
| RPC-042 | [`RpcClient.layerProtocolSocket`](../migration/exports/effect/rpc/RpcClient.md#layerProtocolSocket) | `wire({ api: … })` with a WebSocket link | shape-change | 4 | `Layer` is banned; the client is a dep built once by `wire` | CC-08, DL-32 | keep |  |
| RPC-043 | [`RpcClient.layerProtocolWorker`](../migration/exports/effect/rpc/RpcClient.md#layerProtocolWorker) | `wire({ thumbs: … })` worker pool + `airlock` | shape-change | 4 | `Layer` is banned; the pool is a dep, calls go through an airlock | CC-08, DL-32, Q-C10-02 | keep |  |

## effect/rpc/RpcClientError

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| RPC-044 | [`RpcClientError.RpcClientDefect`](../migration/exports/effect/rpc/RpcClientError.md#RpcClientDefect) | app `NamedError` `RpcProtocolError`, or a defect | rename | 4 | "defect" means an untyped bug here, so a typed class cannot carry the word; default is to let it be a defect | DL-27 | keep |  |
| RPC-045 | [`RpcClientError.RpcClientError`](../migration/exports/effect/rpc/RpcClientError.md#RpcClientError) | `RpcUnavailable` (oRPC recipe) via `airlock({ classify })` | rename | 4 | narrower meaning: only transport failure; contract errors map to their own classes (flat union, no `reason`) | D-56, CC-01 | keep |  |

## effect/rpc/RpcMessage

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| RPC-046 | [`RpcMessage.ClientProtocolError`](../migration/exports/effect/rpc/RpcMessage.md#ClientProtocolError) | `RpcUnavailable` from the classify mapper | merged | 4 | transport/protocol failures of in-flight calls collapse into the recipe's unavailable failure | D-56, CC-01 | keep |  |
| RPC-047 | [`RpcMessage.ResponseExit`](../migration/exports/effect/rpc/RpcMessage.md#ResponseExit) | `Result` of the op (`run(…)`) | rename | 3 | `Exit` is banned FP vocabulary; Rust's `Result` names the terminal outcome | CC-08, DL-62 | keep |  |

## effect/rpc/RpcMiddleware

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| RPC-048 | [`RpcMiddleware.layerClient`](../migration/exports/effect/rpc/RpcMiddleware.md#layerClient) | `wire({ api: … })` with an async header source | shape-change | 4 | `Layer` is banned; the client is built once by `wire` | CC-08, DL-32 | keep |  |

## effect/rpc/RpcSerialization

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| RPC-049 | [`RpcSerialization.MaxBufferSizeExceeded`](../migration/exports/effect/rpc/RpcSerialization.md#MaxBufferSizeExceeded) | `LineTooLong` from `splitLines(…, { maxLength })` (@better-effect/stream) | rename | 4 | different scope and unit: a generic stream failure per line in UTF-16 units, not an RPC buffer size in bytes | N-C18-01 | keep |  |
| RPC-050 | [`RpcSerialization.NdjsonDecodeError`](../migration/exports/effect/rpc/RpcSerialization.md#NdjsonDecodeError) | app `NamedError` `BadFrame { line, cause }` | rename | 4 | flat app class with the same meaning; the synonym name has no rule-4 reason and `NdjsonDecodeError` clashes with nothing |  | **revert (decided Q51)** | name the recipe class `NdjsonDecodeError` |
| RPC-051 | [`RpcSerialization.StreamOptions`](../migration/exports/effect/rpc/RpcSerialization.md#StreamOptions) | `{ maxLength }` option of `splitLines` | shape-change | 4 | the only option left is the line limit, an option of `splitLines` | N-C18-01 | keep |  |
| RPC-052 | [`RpcSerialization.makeNdjson`](../migration/exports/effect/rpc/RpcSerialization.md#makeNdjson) | `splitLines` + `map(JSON.parse)`; writer `JSON.stringify + "\n"` | shape-change | 2 | serialisation object replaced by stream operators with Effect names plus platform JSON | N-C18-01, N-C08-05 | keep |  |
| RPC-053 | [`RpcSerialization.ndjson`](../migration/exports/effect/rpc/RpcSerialization.md#ndjson) | `splitLines(text)` + `JSON.parse` per line | shape-change | 2 | same as `makeNdjson` with the default limit | N-C18-01 | keep |  |

## effect/rpc/RpcWorker

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| RPC-054 | [`RpcWorker.layerInitialMessage`](../migration/exports/effect/rpc/RpcWorker.md#layerInitialMessage) | `wire({ worker: … })` with `workerData` | shape-change | 4 | `Layer` is banned; the worker is a dep built once with its start-up data | CC-08, DL-32 | keep |  |
| RPC-055 | [`RpcWorker.initialMessage`](../migration/exports/effect/rpc/RpcWorker.md#initialMessage) | `decode(Init)(workerData)` (@better-effect/schema) | shape-change | 2 | platform `workerData` validated with Effect's readable `decode` |  | keep |  |

## effect/rpc/index

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| RPC-056 | [`index.RpcClientError`](../migration/exports/effect/rpc/index.md#RpcClientError) | `RpcUnavailable` in the op's failure union | rename | 4 | same as `RpcClient.RpcClientError`: narrower transport-only meaning | D-56, CC-01 | keep |  |

## effect/socket/DatagramSocket

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| RPC-057 | [`DatagramSocket.ReceiveBufferOptions`](../migration/exports/effect/socket/DatagramSocket.md#ReceiveBufferOptions) | `channel<T>({ capacity })` + `trySend` (@better-effect/sync) | shape-change | 3 | buffer strategy becomes a bounded channel (Rust name) with a non-waiting `try` twin | PC-031, D-15 | keep |  |
| RPC-058 | [`DatagramSocket.IoErrorKind`](../migration/exports/effect/socket/DatagramSocket.md#IoErrorKind) | app type `IoErrorKind` (field `kind`) + raw errno `code?: string` on the read / write failures (absent when none, Q79) | same-name | 2 | owner Q73b: Effect's name for the portable category (`kind`, Q73a); the raw errno stays as `code` | Q73b, Q79 | **decided Q73b: kind: IoErrorKind + raw code** | rename `IoKind` → `IoErrorKind`, add `code`, no alias (Q23); follow-up [#723](https://github.com/better-effect/effect/issues/723) |
| RPC-059 | [`DatagramSocket.DatagramSocketOpenError`](../migration/exports/effect/socket/DatagramSocket.md#DatagramSocketOpenError) | app `NamedError` `UdpBindFailed { code, cause }` | rename | 4 | flat app class with the same meaning; the synonym name has no rule-4 reason and `DatagramSocketOpenError` clashes with nothing |  | **revert (decided Q51)** | name the recipe class `DatagramSocketOpenError` |
| RPC-060 | [`DatagramSocket.DatagramSocketReadError`](../migration/exports/effect/socket/DatagramSocket.md#DatagramSocketReadError) | app `NamedError` `UdpReceiveFailed { kind, cause }` | rename | 4 | flat app class with the same meaning; the synonym name has no rule-4 reason and `DatagramSocketReadError` clashes with nothing |  | **revert (decided Q51)** | name the recipe class `DatagramSocketReadError` |
| RPC-061 | [`DatagramSocket.DatagramSocketWriteError`](../migration/exports/effect/socket/DatagramSocket.md#DatagramSocketWriteError) | app `NamedError` `UdpSendFailed { kind, host, port, cause }` | rename | 4 | flat app class with the same meaning; the synonym name has no rule-4 reason and `DatagramSocketWriteError` clashes with nothing |  | **revert (decided Q51)** | name the recipe class `DatagramSocketWriteError` |
| RPC-062 | [`DatagramSocket.DatagramSocketClosedError`](../migration/exports/effect/socket/DatagramSocket.md#DatagramSocketClosedError) | app `NamedError` `UdpClosed` (optional) | rename | 4 | flat app class with the same meaning; the synonym name has no rule-4 reason and `DatagramSocketClosedError` clashes with nothing |  | **revert (decided Q51)** | name the recipe class `DatagramSocketClosedError` |
| RPC-063 | [`DatagramSocket.DatagramSocketErrorReason`](../migration/exports/effect/socket/DatagramSocket.md#DatagramSocketErrorReason) | app union type `DatagramSocketFailure = DatagramSocketReadError \| DatagramSocketWriteError` | shape-change | 4 | owner Q73c: the `reason` field becomes a flat union; `XxxFailure` names a union of expected errors (Q73a), prefix follows the class names | CC-01, Q73c | **decided Q73c: DatagramSocketFailure union** | rename `UdpFailure` → `DatagramSocketFailure`, no alias (Q23); follow-up [#723](https://github.com/better-effect/effect/issues/723) |
| RPC-064 | [`DatagramSocket.isDatagramSocketError`](../migration/exports/effect/socket/DatagramSocket.md#isDatagramSocketError) | narrow by `r.error.name === '…'` (no guard function) | shape-change | 4 | failures are told apart by the platform `name` field; no guard export | CC-01, DL-58 | keep |  |

## effect/socket/Socket

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| RPC-065 | [`Socket.isSocketError`](../migration/exports/effect/socket/Socket.md#isSocketError) | narrow by `r.error.name === '…'` (no guard function) | shape-change | 4 | failures are told apart by the platform `name` field; no guard export | CC-01, DL-58 | keep |  |
| RPC-066 | [`Socket.SocketReadError`](../migration/exports/effect/socket/Socket.md#SocketReadError) | app `NamedError` `SocketReadFailed { cause }` | rename | 4 | flat app class with the same meaning; the synonym name has no rule-4 reason and `SocketReadError` clashes with nothing | Q-C08-10 | **revert (decided Q51)** | name the recipe class `SocketReadError` |
| RPC-067 | [`Socket.SocketWriteError`](../migration/exports/effect/socket/Socket.md#SocketWriteError) | app `NamedError` `SocketWriteFailed { cause }` via `airlock` | rename | 4 | flat app class with the same meaning; the synonym name has no rule-4 reason and `SocketWriteError` clashes with nothing |  | **revert (decided Q51)** | name the recipe class `SocketWriteError` |
| RPC-068 | [`Socket.SocketOpenError`](../migration/exports/effect/socket/Socket.md#SocketOpenError) | app `NamedError` `SocketOpenFailed { kind, cause }` | rename | 4 | flat app class with the same meaning; the synonym name has no rule-4 reason and `SocketOpenError` clashes with nothing |  | **revert (decided Q51)** | name the recipe class `SocketOpenError` |
| RPC-069 | [`Socket.SocketUpgradeError`](../migration/exports/effect/socket/Socket.md#SocketUpgradeError) | app `NamedError` `TlsUpgradeFailed { cause }` | rename | 4 | flat app class with the same meaning; the synonym name has no rule-4 reason and `SocketUpgradeError` clashes with nothing |  | **revert (decided Q51)** | name the recipe class `SocketUpgradeError` |
| RPC-070 | [`Socket.SocketCloseError`](../migration/exports/effect/socket/Socket.md#SocketCloseError) | app `NamedError` `SocketCloseError { code, reason }` (close code from the wire, peer's close text) | rename | 4 | close code 1000 now ends the stream instead of failing, but abnormal closes keep the same meaning; no rule-4 reason for the new name | Q73a | **revert (decided Q51); fields comply with Q73a** | name the recipe class `SocketCloseError`; `code` / `reason` stay (Q73a: the WebSocket close code and `CloseEvent.reason`) |
| RPC-071 | [`Socket.SocketErrorReason`](../migration/exports/effect/socket/Socket.md#SocketErrorReason) | app union type `SocketFailure` | shape-change | 4 | reason field becomes a flat union of classes; `Failure` union naming matches `DbFailure`/`AiFailure` | CC-01, D-57 | keep |  |
| RPC-072 | [`Socket.layerWebSocket`](../migration/exports/effect/socket/Socket.md#layerWebSocket) | `wire({ ws: … })` + `resource(open, close)` | shape-change | 4 | `Layer` is banned; the socket is a dep closed by `resource` | CC-05, CC-08, DL-140 | keep |  |

## effect/socket/SocketServer

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| RPC-073 | [`SocketServer.SocketServerOpenError`](../migration/exports/effect/socket/SocketServer.md#SocketServerOpenError) | app `NamedError` `ListenFailed { code, cause }` | rename | 4 | flat app class with the same meaning; the synonym name has no rule-4 reason and `SocketServerOpenError` clashes with nothing | DL-27 | **revert (decided Q51)** | name the recipe class `SocketServerOpenError` |
| RPC-074 | [`SocketServer.SocketServerErrorReason`](../migration/exports/effect/socket/SocketServer.md#SocketServerErrorReason) | the single class `ListenFailed` | shape-change | 4 | a union of one collapses into the class itself |  | keep |  |

## effect/workers/Worker

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| RPC-075 | [`Worker.layerSpawner`](../migration/exports/effect/workers/Worker.md#layerSpawner) | `wire({ worker: … })` + `resource(…, terminate)` | shape-change | 4 | `Layer` is banned; the worker is a dep terminated by `resource` | CC-05, CC-08 | keep |  |

## effect/workers/WorkerError

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| RPC-076 | [`WorkerError.isWorkerError`](../migration/exports/effect/workers/WorkerError.md#isWorkerError) | narrow by `r.error.name === '…'` (no guard function) | shape-change | 4 | failures are told apart by the platform `name` field; no guard export | CC-01, DL-58 | keep |  |
| RPC-077 | [`WorkerError.WorkerSpawnError`](../migration/exports/effect/workers/WorkerError.md#WorkerSpawnError) | `WorkerFailed { phase: 'spawn' }` | merged | 4 | three classes merge into one with a `phase` field (fine), but the surviving name could be Effect's `WorkerError` | CC-01 | **revert (decided Q51)** | name the merged recipe class `WorkerError` with `phase` |
| RPC-078 | [`WorkerError.WorkerSendError`](../migration/exports/effect/workers/WorkerError.md#WorkerSendError) | `WorkerFailed { phase: 'send' }` | merged | 4 | merged into one class with `phase`; surviving name could be Effect's `WorkerError` | CC-01 | **revert (decided Q51)** | name the merged recipe class `WorkerError` with `phase` |
| RPC-079 | [`WorkerError.WorkerReceiveError`](../migration/exports/effect/workers/WorkerError.md#WorkerReceiveError) | `WorkerFailed { phase: 'receive' }` | merged | 4 | merged into one class with `phase`; surviving name could be Effect's `WorkerError` | CC-01 | **revert (decided Q51)** | name the merged recipe class `WorkerError` with `phase` |
| RPC-080 | [`WorkerError.WorkerErrorReason`](../migration/exports/effect/workers/WorkerError.md#WorkerErrorReason) | field `WorkerFailed['phase']` | shape-change | 4 | reason classes become a `phase` field; `reason` is avoided because it means the abort reason on `AbortSignal` | CC-01 | keep |  |
| RPC-081 | [`WorkerError.WorkerError`](../migration/exports/effect/workers/WorkerError.md#WorkerError) | app `NamedError` `WorkerFailed { phase, cause }` | rename | 4 | flat app class with the same meaning; the synonym name has no rule-4 reason and `WorkerError` clashes with nothing | CC-01 | **revert (decided Q51)** | name the recipe class `WorkerError` |

## effect/workers/index

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| RPC-082 | [`index.WorkerError`](../migration/exports/effect/workers/index.md#WorkerError) | app `NamedError` `WorkerFailed` | rename | 4 | flat app class with the same meaning; the synonym name has no rule-4 reason and `WorkerError` clashes with nothing | CC-01 | **revert (decided Q51)** | name the recipe class `WorkerError` |

Inconsistencies found while auditing this group: 6, listed under "rpc-socket-encoding" in the [inconsistency files](README.md#inconsistencies).
