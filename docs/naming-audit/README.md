# Naming audit: Effect names and their better-effect counterparts

**READY FOR OWNER REVIEW.** Review row by row; quote the row ID (for example `SCH-016`) in comments. Nothing here is decided until the owner says so.

## The naming rule

Owner decision, 2 Dec 2026 (added to `AGENTS.md` section 2 by #705). A public better-effect name is chosen in this order:

1. The platform or JS standard name, when the concept is the same.
2. Else Effect's name, when a JS developer without an FP background reads it correctly and the meaning is the same. Keeping it helps migration.
3. Else Rust's name, when it is clearer than both.
4. A new name only with a written reason: Scala/FP vocabulary (`flatMap`, `Layer`, `Fiber`…), different semantics, a shape change (for example a function became an option), or a clash with a platform name (for example `TimeoutLimitError`, DL-144).

Every rename carries its reason. Owner decision Q17 (2 Dec 2026): in `retry`, `retryOnError` filters on errors and `retryIf` filters on values.

## Owner decisions

Decisions the owner took during the row-by-row review of this audit. A decided row shows the verdict **keep (decided Qnn)**, **revert (decided Qnn)** or **decided Qnn: …** (another outcome) in its Tag column.

| ID | Date | Decision | Rows |
| --- | --- | --- | --- |
| Q51 | 2026-12-02 | Error classes in recipes and integrations keep Effect's `XError` names: they match JS and Rust, and the naming rule puts platform and JS names first. One exception (DL-144): never reuse a platform name (`TimeoutError`, `AbortError`, `TypeError`, `UnknownError`, `NetworkError`, …); those keep a distinct name such as `TimeoutLimitError` or a prefixed `McpTimeoutError`. | 56 rows: every `XError` → `XFailed` / `BadX` / shortened-noun revert-candidate |
| Q52 | 2026-12-02 | Keep `unwrap` for `Result.getOrThrow`. Reason: DL-62 (the result shape), the lint rule `unwrap-at-edges`, and Rust familiarity. | 1 row: ERR-052 |
| Q53 | 2026-12-02 | Revert `traced` to Effect's `withSpan`. `withSpanScoped` and `withLogSpan` merge into `withSpan` where the meaning matches. No aliases (Q23). Follow-ups: rename `traced` → `withSpan` in core; update the DL-68 wording; rename the lint rule `no-traced-single-op` → `no-span-single-op`. | 6 rows: EFM-066, EFM-067, EFM-080, STR-074, CHS-030, CAC-032 |
| Q54 | 2026-12-02 | Keep `memo`. One function covers Effect's `cached*` and the keyed `Cache`, and "memoize" is everyday JS vocabulary. | 3 rows: EFA-033, EFA-034, EFA-035 |
| Q55 | 2026-12-02 | Keep `topic` / `Topic<T>` for PubSub. Owner's choice: a short word from message-broker vocabulary. | 3 rows: MOD-019, QPS-001, QPS-056 |
| Q56 | 2026-12-02 | Keep `channel` / `send` / `receive` for Queue. Waiting, closing and backpressure are channel semantics (Rust mpsc, Go), and a JS "queue" reads as a plain FIFO array. | 5 rows: MOD-020, QPS-029, QPS-030, QPS-034, QPS-080 |
| Q57 | 2026-12-02 | Keep `gate` for Latch. It opens and closes repeatedly, and it avoids Java's one-shot meaning of "latch". | 2 rows: MOD-012, SYN-001 |
| Q58 | 2026-12-02 | Keep `Ok` / `Err` / `ok()` / `err()`, and the kind value stays `'failure'`. `succeed` is banned and `fail` already ends an op body, so the builders follow Rust; `'failure'` names one of `run`'s four outcomes. | 1 row: ERR-046 |
| Q59 | 2026-12-02 | Revert to Effect's `RunOptions` for the options-last argument of `run`. Follow-ups: rename `RunContext` → `RunOptions` in `core.d.ts` and the API spec; no alias (Q23). | 1 row: EFM-070 |
| Q60 | 2026-12-02 | Drop `mapOp`; stream mapping is only `map(fn, { concurrency })` (DL-131, one way per task DL-21). Follow-ups: remove `mapOp` from `stream.d.ts` and the channel spec. | 2 rows: STR-018, CHS-009 |
| Q62 | 2026-12-02 | Keep `jitter` for `Schedule.jittered`. JS retry libraries (p-retry, exponential-backoff, AWS) and Rust (tokio-retry, backoff) use the noun "jitter", and it reads naturally as an option. | 1 row: SCH-016 |
| Q63 | 2026-12-02 | Revert to Effect's `rateLimiter()` / `RateLimiter`. Follow-ups: rename `limiter` → `rateLimiter` in `schedule.d.ts`; no alias. | 2 rows: SCH-024, SCH-025 |
| Q64 | 2026-12-02 | Test helpers are `assertOk` / `assertFailure`. Follow-ups: rename `expectOk` / `expectFailure` in `@better-effect/test`; no alias. | 2 rows: TIM-031, TIM-032 |
| Q65 | 2026-12-02 | Revert to Effect's `setTime` on the fake clock: `clock.setTime`. Follow-ups: rename `clock.set` → `clock.setTime` in `@better-effect/test`; no alias. | 1 row: TIM-027 |
| Q66 | 2026-12-02 | The method that waits until a `taskMap` / `taskSlot` has no running tasks is `whenEmpty()`. It keeps the live "empty" meaning of Effect's `FiberMap.awaitEmpty`: it resolves the first moment zero tasks are running, including tasks spawned after the call. Platform precedent: `customElements.whenDefined()`. Rejected: `awaitEmpty` (double "await"), `settled` (a snapshot plus results, like `Promise.allSettled`), `untilEmpty` (no precedent), an `empty` getter, `wait`, `drain`. Follow-ups: rename `idle()` → `whenEmpty()` on `TaskMap` / `TaskSlot`, no alias (Q23), and update the docs and tests that use it: [#716](https://github.com/better-effect/effect/issues/716). | 2 rows: FIB-014, FIB-026 |
| Q67 | 2026-12-02 | Effect's `FiberMap.remove` becomes `TaskMap.delete(key, reason?)`, named like `Map.prototype.delete`. It aborts the signal of the task under `key` with `reason` (the default reason when omitted) and returns `true` if the key existed, synchronously, not a promise. Rejected: `remove`, `abort(key, reason)`, a `delete` + `abort` pair, a promise-returning `delete`. Follow-ups: add `delete(key, reason?)` to `TaskMap` (spec, docs, tests), no alias (Q23): [#717](https://github.com/better-effect/effect/issues/717). | 1 row: FIB-021 |
| Q68 | 2026-12-02 | Effect's `RcMap`, `ScopedCache` and `LayerMap` become `leaseMap(...)` with the method `lease(key)`, replacing the audit's `keyed`. One resource per key, opened once and shared; each caller takes a lease (`using x = await pools.lease(key)`); the resource closes when the last lease ends and the idle time passes. The differences between the three Effect types are options (idle time, capacity), not separate types. Rejected: `keyed`, `resourcePool`, `sharedMap`, `rcMap`, `resourceMap`, `refCountedMap`, `perKey`. Follow-ups: rename `keyed` → `leaseMap` and `get(key)` → `lease(key)` in `@better-effect/wire`, no alias (Q23), docs and tests: [#718](https://github.com/better-effect/effect/issues/718). Open questions for the owner in [#718](https://github.com/better-effect/effect/issues/718): the word "lease" already names the core `Lease` holder (`scope()`, `lease.adopt`), the wire `Lease<T>` acquisition and `lazy(…).lease`; and the spec's `get` returns an op to adopt, not a promise for `using`. | 21 rows: FIB-035..FIB-042, CAC-035..CAC-041, LAY-033..LAY-035, MOD-014, MOD-021, MOD-030 |
| Q69 | 2026-12-02 | The key-value storage type is `KeyValueStore`, Effect's name; `Kv` is reverted. Rejected: `Kv`, `KvStore`, `Storage`. Follow-ups: rename the `@better-effect/cache` port type `Kv` → `KeyValueStore`, no alias (Q23), docs and tests: [#719](https://github.com/better-effect/effect/issues/719). Open in [#719](https://github.com/better-effect/effect/issues/719): the `kv` field of memo's `store` option and the `memoryKv` / `storageKv` / `idbKv` recipe helpers. | 1 row: AI-025 (DAT-021 stays under Q51) |
| Q70 | 2026-12-02 | The AI model-call ops are `generateText` / `generateObject` / `streamText`, Effect's names and the common JS names. Rejected: `generate` / `stream`, `prompt` / `promptStreaming`, `generateText` + `streamText` with a schema option. Follow-ups: rename `generate` → `generateText` (plus a separate `generateObject`) and `stream` → `streamText` in the AI spec and docs, no alias (Q23): [#720](https://github.com/better-effect/effect/issues/720). Open in [#720](https://github.com/better-effect/effect/issues/720): the `generateObject` shape, streamed structured output, shadowing the SDK's `generateText`, derived type names, export count. | 3 rows: AI-030, AI-031, AI-032 |
| Q71 | 2026-12-02 | The MCP client failures folded into `McpUnavailable` with a `code` (Effect `UnsupportedError`, `LimitError`, `ValidationError`) become separate classes `McpUnsupportedError`, `McpLimitError`, `McpValidationError`, each a `NamedError` with its own typed data, told apart by `name`. Rejected: one class with `code`, unprefixed Effect names, one `McpError` with a `kind` union. Follow-ups: the three classes in the C07 conversion docs and the MCP recipe sketch (`McpFailure` union, `toMcpFailure` rules): [#721](https://github.com/better-effect/effect/issues/721). Open in [#721](https://github.com/better-effect/effect/issues/721): each class's fields, invalid arguments staying `McpToolError`, `elicit` refusal (AI-044), suffix mix with `McpUnavailable` / `McpUnauthorized`. | 3 rows: AI-036, AI-039, AI-040 |
| Q72 | 2026-12-02 | The op-to-tool converters are `toTool(op, …)` (AI SDK tool) and `toMcpTool(op, …)` (MCP server callback), replacing `opTool` / `mcpTool`. Reason: the `to` prefix means conversion and matches `toAiFailure` / `toMcpFailure`. Related types follow (names proposed, not decided). Rejected: keep `opTool` / `mcpTool`, `aiTool`, `asTool`, `tool`. Follow-ups: rename in the AI spec, the MCP recipe sketch, G1, G2, G3 item 7, G8 V-25, R4, C02, C07 and #431, no alias (Q23): [#722](https://github.com/better-effect/effect/issues/722). Proposed type names in [#722](https://github.com/better-effect/effect/issues/722): `ToToolConfig`, `ToToolOptions`, `ToMcpToolOptions`, `ToMcpToolExtras`. | 4 rows: AI-046, AI-047, AI-050, AI-053 |
| Q73a | 2026-12-02 | Error vocabulary: one meaning per word, close to its original usage. `name`: which error class it is (`Error.name`); errors are told apart by `name`. `code`: a raw identifier assigned by an outside system, kept as received (`ENOENT`, JSON-RPC `-32602`, HTTP-provider codes); never a category we invent. `kind`: a portable category we define and map raw codes into (as Rust `io::ErrorKind`); also the tag of data unions. `reason`: only as `AbortSignal.reason` / a promise rejection reason, the value saying why something was aborted or rejected; never a category field. `cause`: the underlying error (`Error.cause`). `failure` / `XxxFailure`: an expected error (`fail()`); `XxxFailure` names a union of expected error classes. Audit item 21 was split into Q73b–Q73e. Applied 2 Dec to three rows that kept their Q51 class names: HTP-045 (`EmptyBodyError` is its own class; no `cause: 'empty'` category field), HTP-069 (`MultipartError { kind }`, not `reason`), RPC-070 (`SocketCloseError { code, reason }` already complies: the WebSocket close code and the peer's close text, as in `CloseEvent.reason`). Follow-ups: snippets of the three applications, with Q76: [#732](https://github.com/better-effect/effect/issues/732). | 3 rows: rule; applied to HTP-045, HTP-069, RPC-070 (verdicts stay Q51) |
| Q73b | 2026-12-02 | Datagram socket I/O category: field `kind: IoErrorKind` (Effect's name; today `IoKind`, values unchanged: `MessageTooLarge \| Unreachable \| ConnectionRefused \| PermissionDenied \| Unknown`) plus the raw errno kept as `code: string` (as received, e.g. `'EHOSTUNREACH'`) on `DatagramSocketReadError` / `DatagramSocketWriteError`, per the Q73a vocabulary rule. Follow-ups: C30 and `DatagramSocket.md` conversion snippets: [#723](https://github.com/better-effect/effect/issues/723). Open in [#723](https://github.com/better-effect/effect/issues/723): `code` when the error carries no errno. | 1 row: RPC-058 |
| Q73c | 2026-12-02 | The datagram socket error union is `type DatagramSocketFailure = DatagramSocketReadError \| DatagramSocketWriteError` (today `UdpFailure`; no `reason` field). Rejected: one class with an `operation` field, `DatagramFailure`, keep `UdpFailure`. Follow-ups: C30 and `DatagramSocket.md` snippets, with Q73b: [#723](https://github.com/better-effect/effect/issues/723). Open in [#723](https://github.com/better-effect/effect/issues/723): the open and closed errors (RPC-059, RPC-062) are no longer in the union. | 1 row: RPC-063 |
| Q73d | 2026-12-02 | Geolocation union `GeolocationFailure` and classifier `toGeolocationFailure` (today `GeoFailure` / `toGeoFailure`); the classes `PermissionDenied \| PositionUnavailable \| PositionTimeout` stay; no raw `code` field. Rejected: a raw `code` per class, one `GeolocationError` with `kind`, keep `GeoFailure`. Follow-ups: C32 and `Geolocation.md` snippets: [#725](https://github.com/better-effect/effect/issues/725). | 1 row: PLT-026 |
| Q73e | 2026-12-02 | The DNS error is `DnsError` with classifier `toDnsError` (today `DnsFailed` / `toDnsFailed`), carrying `kind: DnsErrorKind` (our category, e.g. `'NotFound' \| 'Timeout' \| 'Refused' \| 'Unknown'`, mapped from Node's codes) and the raw `code: string` as received (e.g. `'ENOTFOUND'`), plus `hostname` and `cause`. Rejected: without `kind`, `dnsErrorFromCause`, keep `DnsFailed`. Audit item 21 is complete (Q73a–Q73e). Follow-ups: NodeDns and the other DNS migration snippets (C23, C32–C35), with the proposed code → kind map: [#726](https://github.com/better-effect/effect/issues/726). Open in [#726](https://github.com/better-effect/effect/issues/726): `Temporary` / `ServerFailure` kinds, a missing code, `code` on Deno, `ECANCELLED`. | 1 row: PLT-047 (RPC-036 keeps its Q51 class name) |
| Q74 | 2026-12-02 | Revert the example abbreviations: `Wif` → `WorkloadIdentityOptions` (field `identityToken`); `SigAlg` → `AsymmetricAlgorithm`; `Registered` → `RegisteredClaims`; `Alg` → `JwsAlgorithm`, not `Algorithm`, which would shadow the DOM / WebCrypto global type `Algorithm` (JWS algorithm is the JOSE spec's own term). Rejected: a plain revert including `Algorithm`, a general no-abbreviation rule (not decided now), keeping the short names. With Q74 all 22 audit items are decided. Follow-ups: migration snippets in C04 and C23: [#728](https://github.com/better-effect/effect/issues/728). | 4 rows: AI-004, PLT-015, PLT-016, PLT-018 |
| Q76 | 2026-12-02 | `SerializationFailure` → `SerializationError` (Effect's name; Q51 class pattern; "Failure" only names unions, Q73a), carrying the raw SQLSTATE as `code: '40001'` and `cause`. Rejected: keep `SerializationFailure`, a general `SqlError` with `kind`, an exception to the rule. Follow-ups: SQL recipe spec, examples, plans, C29, migration pages and the frozen lint test `no-unsafe-transient.spec.ts` (RED): [#732](https://github.com/better-effect/effect/issues/732). | 1 row: DAT-045 |
| Q77 | 2026-12-02 | When the MCP client cannot elicit, `elicit` fails with the Q71 class `McpUnsupportedError { capability: 'elicitation' }` (expected failure, typed in the op spec), and a `canElicit(ctx)` check lets code branch without a failure (the SDK / platform pattern: check capabilities first). The same pattern applies to other client capabilities when needed. Rejected: failure only, a per-capability class (`McpElicitUnsupportedError` / `ClientCannotElicit`), an invented `{ action: 'unsupported' }` result. Follow-ups: C07 / `McpSchema.md` snippet and the MCP recipe sketch, as a comment on [#721](https://github.com/better-effect/effect/issues/721). | 1 row: AI-044 |
| Q78 | 2026-12-02 | `DnsErrorKind = 'NotFound' \| 'Timeout' \| 'Refused' \| 'Temporary' \| 'Unknown'`. One `Temporary` kind covers both `EAI_AGAIN` and `ESERVFAIL` (callers decide retry or give up; the raw `code` still tells them apart). Rejected: separate `Temporary` + `ServerFailure`, no new kind, a `retryable` boolean. Answers question 1 of #726 (Q73e). Follow-ups: updated code → kind map in [#726](https://github.com/better-effect/effect/issues/726) (comment and issue body). | 1 row: PLT-047 (refines Q73e) |
| Q79 | 2026-12-02 | When the outside error has no code, the field is absent: `code?: string` is optional and present only when the outside system gave one (a missing Node `code` means none, like Rust's `Option`); `kind` is then `'Unknown'`. Never write an invented placeholder like `'UNKNOWN'`. Applies to `DnsError`, the datagram socket errors and every error that carries a raw `code`. Rejected: `code: string \| null`, the `'UNKNOWN'` placeholder, reading the code only from `cause`. Follow-ups: comments and updated snippets on [#726](https://github.com/better-effect/effect/issues/726) and [#723](https://github.com/better-effect/effect/issues/723); G4 Vocabulary `code` row note ("optional; absent when the source gave none") proposed to the owner on [PR #727](https://github.com/better-effect/effect/pull/727). | 2 rows: every error with a raw `code`; rows PLT-047, RPC-058 |
| Q80 | 2026-12-02 | `code` holds whatever raw identifier the runtime gives: Node's `err.code` (`'ENOTFOUND'`), Deno's error name (`'NotFound'` from `Deno.errors.NotFound`). It is platform-specific and meant for logs; portable code branches on `kind` (as Rust's `raw_os_error()` vs `kind()`). Rejected: no `code` on Deno, translating Deno names to Node codes, an extra `source` field. Answers question 3 of #726. Follow-ups: Deno table and raw-identifier reader in the `toDnsError` snippet: [#726](https://github.com/better-effect/effect/issues/726) (comment and issue body). | 1 row: PLT-047 (refines Q73e, Q79) |
| Q81 | 2026-12-02 | A cancelled DNS lookup (`ECANCELLED`) settles as `aborted` with the signal's reason when our op signal aborted and we called `resolver.cancel()`; an `ECANCELLED` that arrives without our signal aborting (e.g. a shared resolver cancelled elsewhere) is `DnsError { kind: 'Unknown', code: 'ECANCELLED' }`. No `'Cancelled'` kind; never a defect. Pattern: `classify: (e) => signal.aborted ? signal.reason : toDnsError(e, hostname)`. Answers question 4 of #726; all four #726 questions are answered (Q78–Q81). Follow-ups: resolver snippet in [#726](https://github.com/better-effect/effect/issues/726) (comment and issue body). | 1 row: PLT-047 (refines Q73e) |

## Vocabulary and full sweep (Q90, DL-170)

Owner decision Q90 / DL-170 (2 Dec 2026): one name per meaning, checked by a vocabulary file with a strict check and by a background agent pass. Before those, one full sweep of every API export and every option and property name, not only the Effect → better-effect rows above.

- [vocabulary.json](vocabulary.json): 122 entries `{ meaning, name, banned, decision }`, seeded from Q51–Q90 and DL-144..170. `banned` lists only names a decision replaced or rejected.
- [exports-sweep.md](exports-sweep.md): 827 export sites (684 names) and 1683 option / property sites (618 names) swept; 58 groups, 40 of them for the owner, ordered by the sites they touch. Nothing in it is decided.

## Scope and sources

- Rows: every Effect export whose disposition is `core`, `package` or `new-in-be` in the conversion bundles (`docs/architecture/conversion`, rendered as [docs/migration/exports](../migration/exports/README.md)): **1205 rows** in 222 modules. These are the places where better-effect has its own API in place of an Effect export.
- Counted, not audited: 10843 rows with another disposition (platform 3188, standard 1391, not-needed 2717, out-of-scope 2976, open 299, tooling 268, recipe 4). Total 12048 export rows, as in the migration index.
- Checked against: the spec `.d.ts` files (`docs/architecture/specs/api-sources`), the built exports (`packages/*/src`), the API map (`docs/api-map`), the decisions (`docs/architecture/arc42/D1.md` DL rows, `effect-deviations*.md` DV rows, G3 CC-08, G8 PC rows, `decisions/R5-decision-list.md`) and the lint catalogue and mapping (`packages/lint/src`).

## Method

1. The rows were read from the conversion bundles with the parser of `tools/scripts/render-export-migration.ts`, so the row set equals the migration pages.
2. The rows were split into 20 module groups. Eight auditor agents (Claude Opus 5.5, one per two or three groups) classified every row against the rule. They used one shared brief, and each checked the better-effect name against the spec, the code and the decisions. Where the migration page, the spec and the code disagree, the row uses the spec name and the disagreement is listed as an inconsistency.
3. Per row: the Effect export; the better-effect name or shape; the kind (`same-name`, `rename`, `shape-change`, `merged`, `split`); the rule (1–4) that justifies the chosen name; a one-line reason; the decision ids; a tag; and a proposal or a question.
4. Tags: **keep**: the same name, or a rename justified by rule 1, 3 or 4 with a real reason. **revert-candidate**: a readable Effect name with the same meaning was replaced without a rule-4 reason, and the proposal is to use the Effect name. **unclear**: the owner must decide something first, and the row says what. **revert (decided Qnn)**: the owner decided to use the Effect name (see Owner decisions).
5. The supervisor pass reconciled tags where two groups judged the same concept differently: `Latch` → `gate` became revert-candidate in both places, `Queue` → `channel` became unclear (it was rule 3 over a readable Effect name), and `index.ScopedCache` follows CAC-035. The pass also spot-checked every `rename` row and the `Effect` module shape changes.
6. Limits: the tags are an auditor's judgment, and the owner decides. The audit was written by one vendor; under AGENTS.md section 7, the owner's row-by-row review is the cross-check. Each "impact" score (3 = everyday core API, 1 = rare or an example class) only orders the list below.

## Totals

| Tag                           | Rows |
| ----------------------------- | ---- |
| keep                          | 1074 |
| keep (decided by the owner)   | 16   |
| revert-candidate              | 0    |
| revert (decided by the owner) | 67   |
| other owner decision          | 48   |
| unclear                       | 0    |
| **total**                     | 1205 |

| Kind         | Rows |
| ------------ | ---- |
| same-name    | 106  |
| rename       | 167  |
| shape-change | 677  |
| merged       | 238  |
| split        | 17   |

Rule that justifies the name, for the 1099 rows that are not `same-name`: rule 1 (platform) 207, rule 2 (Effect name kept for the surviving API) 243, rule 3 (Rust) 96, rule 4 (new name with a reason) 553, none (unclear rows) 0. Of the 167 one-to-one renames, 94 are keep, 0 revert-candidate and 0 unclear. 0 of the 0 revert-candidates are one-to-one renames; the rest are merges or shape changes whose surviving name could have stayed Effect's.

## Files

| File | Modules | Rows | keep | keep (decided) | revert-candidate | revert (decided) | other decision | unclear |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| [effect-core-a-l.md](effect-core-a-l.md) | Effect module, exports a–l | 42 | 39 | 3 | 0 | 0 | 0 | 0 |
| [effect-core-m-z.md](effect-core-m-z.md) | Effect module, exports m–z | 80 | 76 | 0 | 0 | 4 | 0 | 0 |
| [effect-modules.md](effect-modules.md) | Module-level rows of the `effect` barrel | 36 | 30 | 3 | 0 | 0 | 3 | 0 |
| [stream.md](stream.md) | Stream | 84 | 82 | 0 | 0 | 1 | 1 | 0 |
| [channel-and-sink.md](channel-and-sink.md) | Channel, Sink and ChannelSchema | 64 | 62 | 0 | 0 | 1 | 1 | 0 |
| [queue-and-pubsub.md](queue-and-pubsub.md) | Queue, TxQueue, PubSub, TxPubSub | 99 | 93 | 6 | 0 | 0 | 0 | 0 |
| [sync.md](sync.md) | Semaphores, latches, locks and refs | 93 | 92 | 1 | 0 | 0 | 0 | 0 |
| [errors-and-results.md](errors-and-results.md) | Cause, Exit, Result and other error and data modules | 55 | 53 | 2 | 0 | 0 | 0 | 0 |
| [fibers-and-resources.md](fibers-and-resources.md) | Fibers, scopes, resources and runtimes | 64 | 53 | 0 | 0 | 0 | 11 | 0 |
| [layer-and-context.md](layer-and-context.md) | Layer, Context and Config | 37 | 34 | 0 | 0 | 0 | 3 | 0 |
| [schedule.md](schedule.md) | Schedule, ExecutionPlan and RateLimiter | 33 | 30 | 1 | 0 | 2 | 0 | 0 |
| [cache.md](cache.md) | Cache, ScopedCache, Request and RequestResolver | 46 | 38 | 0 | 0 | 1 | 7 | 0 |
| [schema.md](schema.md) | Schema and related modules | 44 | 44 | 0 | 0 | 0 | 0 | 0 |
| [time-console-testing.md](time-console-testing.md) | Time, console, logging, files and testing | 32 | 29 | 0 | 0 | 1 | 2 | 0 |
| [ai-and-chat.md](ai-and-chat.md) | AI, MCP and chat | 57 | 32 | 0 | 0 | 12 | 13 | 0 |
| [cli.md](cli.md) | CLI | 56 | 55 | 0 | 0 | 1 | 0 | 0 |
| [http-and-api.md](http-and-api.md) | HTTP and HttpApi | 77 | 70 | 0 | 0 | 7 | 0 | 0 |
| [rpc-socket-encoding.md](rpc-socket-encoding.md) | RPC, sockets, encodings, GraphQL, workers | 82 | 61 | 0 | 0 | 19 | 2 | 0 |
| [data-and-persistence.md](data-and-persistence.md) | SQL, persistence, event log, reactivity, cluster | 66 | 55 | 0 | 0 | 11 | 0 | 0 |
| [platform-and-security.md](platform-and-security.md) | Platform packages, JOSE, crypto, tools | 58 | 46 | 0 | 0 | 7 | 5 | 0 |

## Open revert-candidates (all 0)

None. Every revert-candidate has an owner decision (Q51–Q74, see Owner decisions).

### Patterns behind the revert-candidates

- **Error classes in recipes and examples**: decided by Q51 (56 rows, see Owner decisions); they are no longer in this list. The error-related types and helpers that follow the class names are decided by Q73b–Q73e (`IoErrorKind`, `DatagramSocketFailure`, `GeolocationFailure`, `DnsError` / `toDnsError`), under the Q73a error vocabulary.
- **Tracing**: decided by Q53 (revert to `withSpan`, six rows); no longer in this list.
- **Caching**: decided by Q54 (keep `memo`, three rows); no longer in this list.
- **Concurrency primitives**: `PubSub` → `topic` is decided by Q55 (keep). `Latch` → `gate` is decided by Q57 (keep). `Queue` → `channel` is decided by Q56 (keep).
- **Small synonyms** (decided: `Schedule.jittered` → `jitter` keep by Q62; `RateLimiter` revert by Q63; test helpers `assertOk` / `assertFailure` by Q64; `clock.setTime` revert by Q65; `awaitEmpty` → `whenEmpty` by Q66).
- **Example abbreviations**: decided by Q74 (`WorkloadIdentityOptions`, `AsymmetricAlgorithm`, `JwsAlgorithm`, `RegisteredClaims`). None left open.

## Unclear rows: decisions needed (0)

None. Every unclear row has an owner decision (see Owner decisions).

## Inconsistencies

165 entries in [inconsistencies-1.md](inconsistencies-1.md), [inconsistencies-2.md](inconsistencies-2.md), [inconsistencies-3.md](inconsistencies-3.md), grouped by audit file. The cross-cutting ones:

- **`retryIf` vs Q17.** The planned lint rule `no-retry-if` (`packages/lint/src/catalogue/rows.ts:1105`, message at :1113) says to rename `retryIf` to `retryOnError`. That contradicts Q17, where `retryIf` filters values and `retryOnError` filters errors. The same claim is in `docs/architecture/specs/api-sources/lint.d.ts:37` (`RuleName`), `api-spec-all.md:8769` and `:8840`, `plans/lint-and-tooling-plan.md:259` (Q-LT-15 at :722 is still open), G2:297 (RT-03 example), and the frozen tests `packages/lint/test/catalogue.spec.ts:612` and `presets.spec.ts:48`. Seven migration and conversion pages use `retryIf` for errors (for example `rpc/RpcClient.md:139`, `rpc/RpcClientError.md:18`, `platform/node/NodeHttpClient.md:92`). Proposal: drop or narrow `no-retry-if` to "a `retryIf` callback that inspects an error", via a lint issue with a RED test change, and fix the Drive pages.
- **Timeout failure name.** The code and DL-144 say `TimeoutLimitError`, but `core.d.ts:513`, `schedule.d.ts`, the MCP spec comment and the pages still say `TimeoutError` (and one place says `Timeout`).
- **`asResult`** is still exported by `packages/core/src/index.ts` although DL-91 dropped it. The `core.d.ts` header garbles the sentence (it says "`settle` is dropped").
- **PubSub target.** The pages map PubSub to `channel`, while DL-109, N-C10-02 and `sync.d.ts` say `topic`.
- **Stream grouping.** The spec says `chunk`, while G2 and the Sink and Stream pages say `batch` (with two argument shapes).
- **One word, two meanings:** `scope` (region vs lease holder, Q-P3-50), `Lease` (core vs wire), `drain` (stream vs receiver, G8 V-28), `onExit` (Effect callback vs our `scope` option), `Resource` (core value+release vs refreshable handle), `StoreError` (two example meanings).
- **Two names for one concept:** `Err`/`err()` vs kind `'failure'` (accepted by Q58); `Memoised` (spec) vs `Memoized` (code); `Memoised.invalidateAll()` vs `Keyed.clear()`; `max` vs `maxDelay` for the exponential cap; the uneven `Ms` suffix (`windowMs`, `openMs`, `retryAfterMs`); `ValueOf`/`ErrorOf` vs `Deps`.
- **Names not yet settled by a decision:** `lazy` (adjective, G8 V-35; `keyed` became `leaseMap` by Q68); `semaphore(n)` vs `semaphore({ capacity })` (V-15).
- **Stale snippets on the pages:** `isTransient` (dropped, DL-92); the old `{ ok: true/false }` result shape (DL-62); a `Settled` type that does not exist; `lazy(() => wire())` and handles called like promise getters (DL-32, DL-110); non-null `!` in snippets; `Date` timestamps (C3 says epoch ms).

## Changing this audit

These files are hand-reviewable Markdown, not generated by a repository script. When the owner decides a row, record the decision (DL id) in Drive, then edit the row's tag and reason here or in the follow-up issue that applies the rename.
