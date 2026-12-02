# Naming audit: Platform packages, JOSE, crypto, tools

Part of the [naming audit](README.md). Rows: the Effect exports of these modules that become a better-effect API (disposition core, package or new-in-be). The column "Effect export" links to the migration page of the export.

58 rows: keep 46, keep (decided by the owner) 0, revert-candidate 0, revert (decided by the owner) 7, other owner decision 5, unclear 0. Kinds: same-name 7, rename 7, shape-change 35, merged 9, split 0.

Columns: ID (quote it in review comments); Effect export; better-effect name or shape; Kind; Rule (1 platform, 2 Effect, 3 Rust, 4 new name with a reason); Reason; Decision ids; Tag; Proposal or question.

## effect/crypto/CryptoError

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PLT-001 | [`CryptoError.InvalidKey`](../migration/exports/effect/crypto/CryptoError.md#InvalidKey) | app-defined `InvalidKey` (`NamedError`) | same-name | 2 | same name and meaning; `name` replaces `_tag` (C4) | DL-58 | keep |  |
| PLT-002 | [`CryptoError.DecryptionFailed`](../migration/exports/effect/crypto/CryptoError.md#DecryptionFailed) | app-defined `DecryptFailed` (`NamedError`) | rename | 4 | Effect's `DecryptionFailed` is readable and means the same; only the noun was shortened |  | **revert (decided Q51)** | name the example class `DecryptionFailed` |
| PLT-003 | [`CryptoError.CryptoErrorReason`](../migration/exports/effect/crypto/CryptoError.md#CryptoErrorReason) | app-defined union type `CryptoFailure` | shape-change | 4 | reason-inside-wrapper becomes a flat union; unions are named `<Area>Failure` as in the specs (`DbFailure`, `AiFailure`) |  | keep |  |

## effect/crypto/index

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PLT-004 | [`index.CryptoError`](../migration/exports/effect/crypto/index.md#CryptoError) | no namespace; app-defined `NamedError` classes | shape-change | 4 | no error namespace to import; the app declares flat tagged classes | Q-C17-01 | keep |  |

## effect/jose/JoseError

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PLT-005 | [`JoseError.InvalidToken`](../migration/exports/effect/jose/JoseError.md#InvalidToken) | app-defined `TokenRejected { code }` (`NamedError`) | merged | 4 | malformed, expired and badly signed tokens collapse into one class that keeps jose's `code`; wider than `InvalidToken` |  | keep |  |
| PLT-006 | [`JoseError.AlgorithmNotAllowed`](../migration/exports/effect/jose/JoseError.md#AlgorithmNotAllowed) | app-defined `TokenRejected { code }` (`NamedError`) | merged | 4 | one rejection class carrying jose's `code`; a separate tag only where the app branches |  | keep |  |
| PLT-007 | [`JoseError.SignatureVerificationFailed`](../migration/exports/effect/jose/JoseError.md#SignatureVerificationFailed) | app-defined `TokenRejected { code }` (`NamedError`) | merged | 4 | one rejection class carrying jose's `code`; a separate tag only where the app branches |  | keep |  |
| PLT-008 | [`JoseError.DecryptionFailed`](../migration/exports/effect/jose/JoseError.md#DecryptionFailed) | app-defined `TokenRejected { code }` (`NamedError`) | merged | 4 | one rejection class carrying jose's `code`; a separate tag only where the app branches |  | keep |  |
| PLT-009 | [`JoseError.KeyNotFound`](../migration/exports/effect/jose/JoseError.md#KeyNotFound) | app-defined `TokenRejected { code }` (`NamedError`) | merged | 4 | one rejection class carrying jose's `code`; a separate tag only where the app branches |  | keep |  |
| PLT-010 | [`JoseError.AmbiguousKey`](../migration/exports/effect/jose/JoseError.md#AmbiguousKey) | app-defined `TokenRejected { code }` (`NamedError`) | merged | 4 | one rejection class carrying jose's `code`; a separate tag only where the app branches |  | keep |  |
| PLT-011 | [`JoseError.KeySetUnavailable`](../migration/exports/effect/jose/JoseError.md#KeySetUnavailable) | app-defined `KeysUnavailable` (`NamedError`) | rename | 4 | Effect's `KeySetUnavailable` is readable and means the same (JWKS fetch failed); no stated reason |  | **revert (decided Q51)** | name the example class `KeySetUnavailable` |
| PLT-012 | [`JoseError.ClaimValidationFailed`](../migration/exports/effect/jose/JoseError.md#ClaimValidationFailed) | app-defined `TokenRejected { code }` (`NamedError`) | merged | 4 | claim failures join the one rejection class; `claim` field keeps which claim failed |  | keep |  |
| PLT-013 | [`JoseError.JoseErrorReason`](../migration/exports/effect/jose/JoseError.md#JoseErrorReason) | app-defined union type `TokenFailure` | shape-change | 4 | reason-inside-wrapper becomes a flat union named `<Area>Failure` as in the specs |  | keep |  |
| PLT-014 | [`JoseError.JoseError`](../migration/exports/effect/jose/JoseError.md#JoseError) | app-defined classifier `toTokenFailure` for `airlock({ classify })` | shape-change | 4 | the base class becomes a classifier; `to<Union>` follows the spec's `toDbFailure` / `toAiFailure` | DL-16 | keep |  |

## effect/jose/Jwk

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PLT-015 | [`Jwk.AsymmetricAlgorithm`](../migration/exports/effect/jose/Jwk.md#AsymmetricAlgorithm) | app-defined schema `AsymmetricAlgorithm` (`z.enum`) | shape-change | 2 | owner Q74: Effect's readable name instead of the abbreviation `SigAlg` | DL-58, Q74 | **revert to AsymmetricAlgorithm (decided Q74)** | rename `SigAlg` → `AsymmetricAlgorithm`, no alias (Q23); follow-up [#728](https://github.com/better-effect/effect/issues/728) |
| PLT-016 | [`Jwk.Algorithm`](../migration/exports/effect/jose/Jwk.md#Algorithm) | app-defined schema `JwsAlgorithm` (`z.enum`) | shape-change | 4 | owner Q74: `Algorithm` would shadow the DOM / WebCrypto global type `Algorithm`; "JWS algorithm" is the JOSE spec's term | DL-58, Q74 | **rename to JwsAlgorithm (decided Q74)** | rename `Alg` → `JwsAlgorithm`, no alias (Q23); follow-up [#728](https://github.com/better-effect/effect/issues/728) |

## effect/jose/Jwks

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PLT-017 | [`Jwks.Jwks`](../migration/exports/effect/jose/Jwks.md#Jwks) | `jwks` field in `deps` (jose `createRemoteJWKSet`) | shape-change | 2 | a dep is a typed field, not a tagged service; keeps the name `jwks` | CC-03 | keep |  |

## effect/jose/Jwt

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PLT-018 | [`Jwt.RegisteredClaims`](../migration/exports/effect/jose/Jwt.md#RegisteredClaims) | app-defined schema `RegisteredClaims` (`z.object`) | shape-change | 2 | owner Q74: Effect's readable name instead of the truncated `Registered` | Q74 | **revert to RegisteredClaims (decided Q74)** | rename `Registered` → `RegisteredClaims`, no alias (Q23); follow-up [#728](https://github.com/better-effect/effect/issues/728) |
| PLT-019 | [`Jwt.JwtError`](../migration/exports/effect/jose/Jwt.md#JwtError) | union `TokenRejected \| KeysUnavailable \| ParseError` in op `errors` | shape-change | 4 | no named error type; the op declares the flat union |  | keep |  |

## effect/jose/index

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PLT-020 | [`index.JoseError`](../migration/exports/effect/jose/index.md#JoseError) | app-defined union type `TokenFailure` + `toTokenFailure` | shape-change | 4 | no error namespace; flat union named `<Area>Failure` |  | keep |  |

## platform/browser/BrowserRuntime

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PLT-021 | [`BrowserRuntime.runMain`](../migration/exports/platform/browser/BrowserRuntime.md#runMain) | `run(main, deps, { signal })` + `AbortController` on `pagehide` | shape-change | 1 | a browser has no process main; platform `AbortController` plus core `run` |  | keep |  |

## platform/browser/Clipboard

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PLT-022 | [`Clipboard.ClipboardError`](../migration/exports/platform/browser/Clipboard.md#ClipboardError) | app-defined `ClipboardFailed` (`NamedError`) | rename | 4 | Effect's `ClipboardError` is readable and means the same; no stated reason for the `Failed` form |  | **revert (decided Q51)** | name the example class `ClipboardError` |

## platform/browser/Geolocation

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PLT-023 | [`Geolocation.PositionUnavailable`](../migration/exports/platform/browser/Geolocation.md#PositionUnavailable) | app-defined `PositionUnavailable` (`NamedError`) | same-name | 1 | same name; also the platform code `POSITION_UNAVAILABLE` |  | keep |  |
| PLT-024 | [`Geolocation.PermissionDenied`](../migration/exports/platform/browser/Geolocation.md#PermissionDenied) | app-defined `PermissionDenied` (`NamedError`) | same-name | 1 | same name; also the platform code `PERMISSION_DENIED` |  | keep |  |
| PLT-025 | [`Geolocation.TimeoutError`](../migration/exports/platform/browser/Geolocation.md#TimeoutError) | app-defined `PositionTimeout` (`NamedError`) | rename | 4 | `TimeoutError` clashes with the DOMException name and the core timeout failure | Q-C08-01 | keep |  |
| PLT-026 | [`Geolocation.GeolocationErrorReason`](../migration/exports/platform/browser/Geolocation.md#GeolocationErrorReason) | app-defined union type `GeolocationFailure` + classifier `toGeolocationFailure` | shape-change | 4 | owner Q73d: flat union of the three classes (no `reason` wrapper); `XxxFailure` names a union of expected errors (Q73a); Effect's word `Geolocation`, not the abbreviation `Geo` | DL-58, Q73d | **decided Q73d: GeolocationFailure / toGeolocationFailure** | rename `GeoFailure` / `toGeoFailure`, no alias (Q23); follow-up [#725](https://github.com/better-effect/effect/issues/725) |

## platform/browser/IndexedDbDatabase

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PLT-027 | [`IndexedDbDatabase.IndexedDbDatabaseError`](../migration/exports/platform/browser/IndexedDbDatabase.md#IndexedDbDatabaseError) | app-defined `IdbFailed` (`NamedError`), shared with query errors | merged | 4 | merge is fine; `Idb` abbreviates and the `Failed` form has no reason; Effect's `IndexedDb…Error` is readable | DL-58 | **revert (decided Q51)** | name the merged example class `IndexedDBError` (PC-063 casing) |

## platform/browser/IndexedDbQueryBuilder

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PLT-028 | [`IndexedDbQueryBuilder.IndexedDbQueryError`](../migration/exports/platform/browser/IndexedDbQueryBuilder.md#IndexedDbQueryError) | app-defined `IdbFailed` (`NamedError`), shared with database errors | merged | 4 | merge is fine; `Idb` abbreviates and the `Failed` form has no reason; Effect's `IndexedDb…Error` is readable | DL-58 | **revert (decided Q51)** | name the merged example class `IndexedDBError` (PC-063 casing) |

## platform/browser/Permissions

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PLT-029 | [`Permissions.PermissionsInvalidStateError`](../migration/exports/platform/browser/Permissions.md#PermissionsInvalidStateError) | app-defined `PermissionQueryFailed` (`NamedError`) | rename | 4 | same meaning (query rejected, document not active); Effect's name is readable |  | **revert (decided Q51)** | name the example class `PermissionsInvalidStateError` |
| PLT-030 | [`Permissions.PermissionsTypeError`](../migration/exports/platform/browser/Permissions.md#PermissionsTypeError) | app-defined `PermissionUnsupported` (`NamedError`) | rename | 4 | different semantics: an unknown permission name is an expected outcome, `TypeError` reads as a bug |  | keep |  |
| PLT-031 | [`Permissions.PermissionsErrorReason`](../migration/exports/platform/browser/Permissions.md#PermissionsErrorReason) | app-defined union type `PermissionFailure` | shape-change | 4 | reason-inside-wrapper becomes a flat union named `<Area>Failure` |  | keep |  |

## platform/browser/index

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PLT-032 | [`index.BrowserRuntime`](../migration/exports/platform/browser/index.md#BrowserRuntime) | `run(main, deps, { signal })` aborted on `pagehide` | shape-change | 1 | no browser runtime module; platform `AbortController` plus core `run` |  | keep |  |

## platform/bun/BunDns

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PLT-033 | [`BunDns.layerConfig`](../migration/exports/platform/bun/BunDns.md#layerConfig) | `config(schema, envSource())` read once, passed as plain arguments | shape-change | 4 | Layer is banned vocabulary; settings are validated once at the entry point and become plain arguments | CC-08 | keep |  |

## platform/bun/BunHttpServer

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PLT-034 | [`BunHttpServer.layerConfig`](../migration/exports/platform/bun/BunHttpServer.md#layerConfig) | `config(schema, envSource())` read once, passed as plain arguments | shape-change | 4 | Layer is banned vocabulary; settings are validated once at the entry point and become plain arguments | CC-08 | keep |  |

## platform/bun/BunRuntime

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PLT-035 | [`BunRuntime.runMain`](../migration/exports/platform/bun/BunRuntime.md#runMain) | `runMain(main, deps)` (process-main recipe) | same-name | 2 | same name and meaning; signals are linked to an `AbortSignal` | Q-C33-01, Q-C11-04 | keep |  |

## platform/bun/index

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PLT-036 | [`index.BunRuntime`](../migration/exports/platform/bun/index.md#BunRuntime) | `runMain(main, deps)` (process-main recipe) | shape-change | 2 | the runtime module becomes one function that keeps Effect's name `runMain` | Q-C33-01 | keep |  |

## platform/cloudflare/CloudflareDurableObjectPrograms

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PLT-037 | [`CloudflareDurableObjectPrograms.SingletonWakeResult`](../migration/exports/platform/cloudflare/CloudflareDurableObjectPrograms.md#SingletonWakeResult) | `settle(op)` outcome (`Result` kinds) | shape-change | 1 | no special result type; `settle` follows `Promise.allSettled` and returns the outcome as data |  | keep |  |

## platform/cloudflare/CloudflareDurableObjects

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PLT-038 | [`CloudflareDurableObjects.Initializer`](../migration/exports/platform/cloudflare/CloudflareDurableObjects.md#Initializer) | wire function type `(env: Env) => Promise<Deps>` | shape-change | 4 | no initializer type; a plain function from `env` to deps |  | keep |  |
| PLT-039 | [`CloudflareDurableObjects.setInitializer`](../migration/exports/platform/cloudflare/CloudflareDurableObjects.md#setInitializer) | `lazy(() => wire(env))` + `ctx.blockConcurrencyWhile` | shape-change | 4 | a global setter becomes a build-once handle; a failed build is not cached | RT-04, Q-C15-01, N-C09-05 | keep |  |

## platform/deno/DenoDns

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PLT-040 | [`DenoDns.layerConfig`](../migration/exports/platform/deno/DenoDns.md#layerConfig) | `config(schema, envSource())` read once, passed as plain arguments | shape-change | 4 | Layer is banned vocabulary; settings are validated once at the entry point and become plain arguments | CC-08 | keep |  |

## platform/deno/DenoHttpServer

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PLT-041 | [`DenoHttpServer.layerConfig`](../migration/exports/platform/deno/DenoHttpServer.md#layerConfig) | `config(schema, envSource())` read once, passed as plain arguments | shape-change | 4 | Layer is banned vocabulary; settings are validated once at the entry point and become plain arguments | CC-08 | keep |  |

## platform/deno/DenoRuntime

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PLT-042 | [`DenoRuntime.runMain`](../migration/exports/platform/deno/DenoRuntime.md#runMain) | `runMain(main, deps)` (process-main recipe) | same-name | 2 | same name and meaning; signals are linked to an `AbortSignal` | Q-C33-01, Q-C11-04 | keep |  |

## platform/deno/DenoSocket

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PLT-043 | [`DenoSocket.layerTcp`](../migration/exports/platform/deno/DenoSocket.md#layerTcp) | `resource(open, close)` inside `wire({ … })` | shape-change | 4 | Layer is banned; the TCP connection is built once by `wire` and closed by `resource` | CC-05, CC-08 | keep |  |

## platform/deno/DenoWorker

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PLT-044 | [`DenoWorker.layer`](../migration/exports/platform/deno/DenoWorker.md#layer) | `resource(open, close)` inside `wire({ … })` | shape-change | 4 | Layer is banned; the worker is built once by `wire` and closed by `resource` | CC-05, CC-08 | keep |  |

## platform/deno/index

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PLT-045 | [`index.DenoRuntime`](../migration/exports/platform/deno/index.md#DenoRuntime) | `runMain(main, deps)` (process-main recipe) | shape-change | 2 | the runtime module becomes one function that keeps Effect's name `runMain` | Q-C33-01 | keep |  |

## platform/node-shared/NodeDatagramSocket

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PLT-046 | [`NodeDatagramSocket.layer`](../migration/exports/platform/node-shared/NodeDatagramSocket.md#layer) | `resource(open, close)` inside `wire({ … })` | shape-change | 4 | Layer is banned; the UDP socket is built once by `wire` and closed by `resource` | CC-05, CC-08 | keep |  |

## platform/node-shared/NodeDns

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PLT-047 | [`NodeDns.dnsErrorFromCause`](../migration/exports/platform/node-shared/NodeDns.md#dnsErrorFromCause) | app-defined classifier `toDnsError` + class `DnsError { kind: DnsErrorKind, code?, hostname, cause }`; kinds `NotFound \| Timeout \| Refused \| Temporary \| Unknown` (Q78); `code` is the runtime's raw identifier (Node `err.code`, Deno error name, Q80), absent when none (Q79) | shape-change | 2 | owner Q73e: Effect's class name, `to` + class for the classifier (as `toAiFailure`); `kind` is our category and `code` the raw Node code (Q73a) | Q73e, Q78, Q79, Q80, Q81 | **decided Q73e: DnsError / toDnsError with kind + raw code** | rename `DnsFailed` / `toDnsFailed`, add `kind`, no alias (Q23); follow-up [#726](https://github.com/better-effect/effect/issues/726) |
| PLT-048 | [`NodeDns.layerConfig`](../migration/exports/platform/node-shared/NodeDns.md#layerConfig) | `config(schema, envSource())` read once, passed as plain arguments | shape-change | 4 | Layer is banned vocabulary; settings are validated once at the entry point and become plain arguments | CC-08 | keep |  |

## platform/node-shared/NodeRuntime

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PLT-049 | [`NodeRuntime.runMain`](../migration/exports/platform/node-shared/NodeRuntime.md#runMain) | `runMain(main, deps)` (process-main recipe) | same-name | 2 | same name and meaning; signals are linked to an `AbortSignal` | Q-C33-01, Q-C11-04 | keep |  |

## platform/node-shared/index

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PLT-050 | [`index.NodeRuntime`](../migration/exports/platform/node-shared/index.md#NodeRuntime) | `runMain(main, deps)` (process-main recipe) | shape-change | 2 | the runtime module becomes one function that keeps Effect's name `runMain` | Q-C33-01 | keep |  |

## platform/node-shared/NodeStream

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PLT-051 | [`NodeStream.MaxBytesError`](../migration/exports/platform/node-shared/NodeStream.md#MaxBytesError) | app-defined `BodyTooLarge { maxBytes }` (`NamedError`) | rename | 4 | Effect's `MaxBytesError` is readable, means the same and matches the `maxBytes` field | CC-01 | **revert (decided Q51)** | name the example class `MaxBytesError` |

## platform/node/NodeDns

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PLT-052 | [`NodeDns.layerConfig`](../migration/exports/platform/node/NodeDns.md#layerConfig) | `config(schema, envSource())` read once, passed as plain arguments | shape-change | 4 | Layer is banned vocabulary; settings are validated once at the entry point and become plain arguments | CC-08 | keep |  |

## platform/node/NodeRedis

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PLT-053 | [`NodeRedis.NodeRedis`](../migration/exports/platform/node/NodeRedis.md#NodeRedis) | `redis` field in `deps` (node-redis client) | shape-change | 2 | the library is used directly as a dep; keeps the name `redis` | DL-86, DL-05, Q-C25-02 | keep |  |
| PLT-054 | [`NodeRedis.layer`](../migration/exports/platform/node/NodeRedis.md#layer) | `AsyncDisposableStack` + client in deps | shape-change | 1 | Layer is banned; platform explicit resource management closes the client | Q-C10-02 | keep |  |
| PLT-055 | [`NodeRedis.layerConfig`](../migration/exports/platform/node/NodeRedis.md#layerConfig) | `config(schema, envSource())` read once, passed as plain arguments | shape-change | 4 | Layer is banned vocabulary; settings are validated once at the entry point and become plain arguments | CC-08 | keep |  |

## platform/node/NodeRuntime

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PLT-056 | [`NodeRuntime.runMain`](../migration/exports/platform/node/NodeRuntime.md#runMain) | `runMain(main, deps)` (process-main recipe) | same-name | 2 | same name and meaning; signals are linked to an `AbortSignal` | Q-C33-01, Q-C11-04 | keep |  |

## platform/node/index

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PLT-057 | [`index.NodeRuntime`](../migration/exports/platform/node/index.md#NodeRuntime) | `runMain(main, deps)` (process-main recipe) | shape-change | 2 | the runtime module becomes one function that keeps Effect's name `runMain` | Q-C33-01 | keep |  |

## tools/api-diff/Json

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| PLT-058 | [`Json.decodeJson`](../migration/exports/tools/api-diff/Json.md#decodeJson) | `decode(jsonText)(text)` (@better-effect/schema) | shape-change | 2 | keeps Effect Schema's verb `decode`; JSON parsing is a schema step | Q-P03-03 | keep |  |

Inconsistencies found while auditing this group: 7, listed under "platform-and-security" in the [inconsistency files](README.md#inconsistencies).
