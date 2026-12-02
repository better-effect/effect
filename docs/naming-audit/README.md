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

Decisions the owner took during the row-by-row review of this audit. A decided row shows the verdict **revert (decided Qnn)** in its Tag column.

| ID | Date | Decision | Rows |
| --- | --- | --- | --- |
| Q51 | 2026-12-02 | Error classes in recipes and integrations keep Effect's `XError` names: they match JS and Rust, and the naming rule puts platform and JS names first. One exception (DL-144): never reuse a platform name (`TimeoutError`, `AbortError`, `TypeError`, `UnknownError`, `NetworkError`, …); those keep a distinct name such as `TimeoutLimitError` or a prefixed `McpTimeoutError`. | 56 rows, every `XError` → `XFailed` / `BadX` / shortened-noun revert-candidate |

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
| keep                          | 1094 |
| revert-candidate              | 34   |
| revert (decided by the owner) | 56   |
| unclear                       | 21   |
| **total**                     | 1205 |

| Kind         | Rows |
| ------------ | ---- |
| same-name    | 103  |
| rename       | 166  |
| shape-change | 676  |
| merged       | 243  |
| split        | 17   |

Rule that justifies the name, for the 1102 rows that are not `same-name`: rule 1 (platform) 205, rule 2 (Effect name kept for the surviving API) 236, rule 3 (Rust) 96, rule 4 (new name with a reason) 555, none (unclear rows) 10. Of the 166 one-to-one renames, 98 are keep, 16 revert-candidate and 9 unclear. 16 of the 34 revert-candidates are one-to-one renames; the rest are merges or shape changes whose surviving name could have stayed Effect's.

## Files

| File | Modules | Rows | keep | revert-candidate | revert (decided) | unclear |
| --- | --- | --- | --- | --- | --- | --- |
| [effect-core-a-l.md](effect-core-a-l.md) | Effect module, exports a–l | 42 | 39 | 3 | 0 | 0 |
| [effect-core-m-z.md](effect-core-m-z.md) | Effect module, exports m–z | 80 | 76 | 4 | 0 | 0 |
| [effect-modules.md](effect-modules.md) | Module-level rows of the `effect` barrel | 36 | 32 | 2 | 0 | 2 |
| [stream.md](stream.md) | Stream | 84 | 82 | 1 | 0 | 1 |
| [channel-and-sink.md](channel-and-sink.md) | Channel, Sink and ChannelSchema | 64 | 62 | 1 | 0 | 1 |
| [queue-and-pubsub.md](queue-and-pubsub.md) | Queue, TxQueue, PubSub, TxPubSub | 99 | 93 | 2 | 0 | 4 |
| [sync.md](sync.md) | Semaphores, latches, locks and refs | 93 | 92 | 1 | 0 | 0 |
| [errors-and-results.md](errors-and-results.md) | Cause, Exit, Result and other error and data modules | 55 | 53 | 1 | 0 | 1 |
| [fibers-and-resources.md](fibers-and-resources.md) | Fibers, scopes, resources and runtimes | 64 | 61 | 2 | 0 | 1 |
| [layer-and-context.md](layer-and-context.md) | Layer, Context and Config | 37 | 37 | 0 | 0 | 0 |
| [schedule.md](schedule.md) | Schedule, ExecutionPlan and RateLimiter | 33 | 30 | 3 | 0 | 0 |
| [cache.md](cache.md) | Cache, ScopedCache, Request and RequestResolver | 46 | 43 | 1 | 0 | 2 |
| [schema.md](schema.md) | Schema and related modules | 44 | 44 | 0 | 0 | 0 |
| [time-console-testing.md](time-console-testing.md) | Time, console, logging, files and testing | 32 | 29 | 3 | 0 | 0 |
| [ai-and-chat.md](ai-and-chat.md) | AI, MCP and chat | 57 | 33 | 3 | 12 | 9 |
| [cli.md](cli.md) | CLI | 56 | 55 | 0 | 1 | 0 |
| [http-and-api.md](http-and-api.md) | HTTP and HttpApi | 77 | 70 | 0 | 7 | 0 |
| [rpc-socket-encoding.md](rpc-socket-encoding.md) | RPC, sockets, encodings, GraphQL, workers | 82 | 61 | 2 | 19 | 0 |
| [data-and-persistence.md](data-and-persistence.md) | SQL, persistence, event log, reactivity, cluster | 66 | 56 | 0 | 10 | 0 |
| [platform-and-security.md](platform-and-security.md) | Platform packages, JOSE, crypto, tools | 58 | 46 | 5 | 7 | 0 |

## Top 30 revert-candidates (of 34)

Ordered by impact, then by file. The full list is the rows tagged **revert-candidate** in the files above.

| ID | Effect export | better-effect today | Impact | Proposal |
| --- | --- | --- | --- | --- |
| [ERR-052](errors-and-results.md) | `Result.getOrThrow` | `unwrap(result)` | 3 | use `getOrThrow(result)` (rule 2 comes before rule 3); keep lint `unwrap-at-edges` under the new name |
| [EFA-033](effect-core-a-l.md) | `Effect.cached` | `@better-effect/cache` `memo(() => sub)` | 2 | use `cached(op, options)` (participle wrapper like `traced`, PC-103) or record why `memo` |
| [EFM-066](effect-core-m-z.md) | `Effect.withSpan` | `traced(name, sub)` (`@better-effect/opentelemetry`) | 2 | use `withSpan(name, op)`, or record PC-103 as an accepted rule-4 reason |
| [MOD-019](effect-modules.md) | `index.PubSub` | `@better-effect/sync` `topic({ replay })` | 2 | use `pubSub()` / `PubSub` (or Rust's `broadcast`), else record why `topic`; fix the page to the spec |
| [QPS-001](queue-and-pubsub.md) | `PubSub.PubSub` | `Topic<T>` from `topic<T>({ capacity, overflow, replay })` | 2 | use `PubSub<T>` with factory `pubSub()` (or Rust rule-3 `broadcast()`), or record a rule-4 reason for `topic` in D1/DV |
| [SCH-016](schedule.md) | `Schedule.jittered` | `jitter(policy)` | 2 | use `jittered(policy)` |
| [SCH-024](schedule.md) | `RateLimiter.RateLimiter` | `limiter(options)(op)` wrapper | 2 | use `rateLimiter(options)(op)` (bare-noun factory of Effect's `RateLimiter`) |
| [SCH-025](schedule.md) | `RateLimiter.make` | `limiter({ limit, windowMs, key })` | 2 | use `rateLimiter({ limit, windowMs, key })` |
| [TIM-031](time-console-testing.md) | `utils.assertSuccess` | `expectOk(result)` → value | 2 | use `assertOk(result)` |
| [TIM-032](time-console-testing.md) | `utils.assertFailure` | `expectFailure(result, name)` → error | 2 | use `assertFailure(result, name)` |
| [AI-025](ai-and-chat.md) | `Chat.makePersisted` | `wire({ kv: … })` + `Kv` dep type (`@better-effect/cache`) | 2 | rename the port type `Kv` → `KeyValueStore` |
| [EFA-034](effect-core-a-l.md) | `Effect.cachedWithTTL` | `memo(() => sub, { ttl })` | 1 | keep the `ttl` option, name the function `cached` |
| [EFA-035](effect-core-a-l.md) | `Effect.cachedInvalidateWithTTL` | `memo(...)` handle `.invalidate()` | 1 | keep `.invalidate()`, name the function `cached` |
| [EFM-067](effect-core-m-z.md) | `Effect.withSpanScoped` | `traced(name, sub)` | 1 | merge into `withSpan` |
| [EFM-070](effect-core-m-z.md) | `Effect.RunOptions` | `RunContext` `{ signal, clock }` (third arg of `run`) | 1 | name the type `RunOptions` (and `CallOptions` stays) |
| [EFM-080](effect-core-m-z.md) | `Effect.withLogSpan` | `traced(name, sub)` | 1 | merge into `withSpan` |
| [MOD-012](effect-modules.md) | `index.Latch` | `@better-effect/sync` `gate({ open })` | 1 | use `latch({ open })` / `Latch`, or record why `gate` (same as SYN-001) |
| [STR-074](stream.md) | `Stream.withSpan` | otel `traced(name, consume)` around the consuming op | 1 | use `withSpan(name, op)` for the otel wrapper, or record why `traced` (decide on the effect/Effect withSpan row) |
| [CHS-030](channel-and-sink.md) | `Channel.withSpan` | otel `traced(name, op)` around the consuming op | 1 | use `withSpan(name, op)` for the otel wrapper, or record why `traced` (decide on the effect/Effect withSpan row) |
| [QPS-056](queue-and-pubsub.md) | `TxPubSub.TxPubSub` | `Topic<T>` from `topic<T>({ capacity, overflow, replay })` | 1 | follow the PubSub row: `PubSub<T>` (Tx prefix dropped, no STM) or a recorded reason for `topic` |
| [SYN-001](sync.md) | `Latch.Latch` | `Gate` from `gate({ open })` | 1 | use `Latch` / `latch({ open })`, or record the reason for `gate` (same as MOD-012) |
| [FIB-014](fibers-and-resources.md) | `FiberHandle.awaitEmpty` | `slot.idle(signal)` | 1 | use `awaitEmpty(signal)`, or record the reason for `idle` in N-C09-02 |
| [FIB-026](fibers-and-resources.md) | `FiberMap.awaitEmpty` | `tasks.idle(signal)` | 1 | use `awaitEmpty(signal)`, or record the reason for `idle` in N-C09-02 |
| [CAC-032](cache.md) | `RequestResolver.withSpan` | `traced(name, op)` inside the loader | 1 | use `withSpan(name, op)` (decide with the `Effect.withSpan` row) |
| [TIM-027](time-console-testing.md) | `TestClock.setTime` | `clock.set(time)` | 1 | use `clock.setTime(time)` |
| [AI-004](ai-and-chat.md) | `OpenRouterWorkloadIdentity.Options` | app-owned `Wif` options type | 1 | use `WorkloadIdentityOptions` (same as the Anthropic page), field `identityToken` |
| [AI-032](ai-and-chat.md) | `LanguageModel.streamText` | `stream(options)` op returning `ReadableStream` | 1 | use `streamText` |
| [RPC-058](rpc-socket-encoding.md) | `DatagramSocket.IoErrorKind` | app type `IoKind` (field on the failure) | 1 | name the app type `IoErrorKind` |
| [RPC-063](rpc-socket-encoding.md) | `DatagramSocket.DatagramSocketErrorReason` | app union type `UdpFailure` | 1 | name the union `DatagramSocketFailure` (follows the class names) |
| [PLT-015](platform-and-security.md) | `Jwk.AsymmetricAlgorithm` | app-defined schema `SigAlg` (`z.enum`) | 1 | name the example schema `AsymmetricAlgorithm` |

### Patterns behind the revert-candidates

- **Error classes in recipes and examples**: decided by Q51 (56 rows, see Owner decisions); they are no longer in this list. The error-related types and helpers that follow the class names (`IoErrorKind`, `DatagramSocketErrorReason`, `GeolocationErrorReason`, `dnsErrorFromCause`) are still revert-candidates.
- **Tracing**: `Effect.withSpan`, `withSpanScoped`, `withLogSpan`, `Stream.withSpan`, `Channel.withSpan` and `RequestResolver.withSpan` → `traced`. The only written basis is the PC-103 word-class rule, and `withSpan` reads correctly.
- **Caching**: `Effect.cached*` → `memo`, with no written reason; `cached` is a participle wrapper that PC-103 allows.
- **Concurrency primitives**: `PubSub` → `topic` and `Latch` → `gate` have no written reason. `Queue` → `channel` is a Rust name over a readable Effect name (unclear).
- **Small synonyms**: `Schedule.jittered` → `jitter`, `RateLimiter` → `limiter`, `assertSuccess`/`assertFailure` → `expectOk`/`expectFailure`, `TestClock.setTime` → `set`, `awaitEmpty` → `idle`, and `Result.getOrThrow` → `unwrap` (rule 2 comes before rule 3).

## Unclear rows: decisions needed (21)

| ID | Effect export | better-effect today | Question |
| --- | --- | --- | --- |
| [MOD-020](effect-modules.md) | `index.Queue` | `@better-effect/sync` `channel` | Rule 2 comes before rule 3: is Effect's `Queue` misread by a JS developer (the reason given: they expect a plain array FIFO with no waiting or closing)? If not, rule 2 keeps `Queue` / `queue()`; Rust's `channel` holds only if it is. Not decided in any DL row. |
| [MOD-030](effect-modules.md) | `index.ScopedCache` | `@better-effect/wire` `keyed` (leases, dispose on eviction) | same question as CAC-035: is `keyed` (an adjective, G8 V-35) the factory name? It also names the targets of LayerMap and RcMap |
| [STR-018](stream.md) | `Stream.mapEffect` | `mapOp(src, f, { concurrency, use })` (spec); DL-131 says `map(f, { concurrency })` | Decide if DL-131 `map(f, { concurrency })` replaces `mapOp` (then mapEffect → `map`, rule 1) or `mapOp` stays (then two ways, DL-21) |
| [CHS-009](channel-and-sink.md) | `Channel.mapEffect` | `mapOp(src, f, { concurrency, use })` (spec); DL-131 says `map(f, { concurrency })` | Decide if DL-131 `map(f, { concurrency })` replaces `mapOp` (then mapEffect → `map`, rule 1) or `mapOp` stays (then two ways, DL-21) |
| [QPS-029](queue-and-pubsub.md) | `Queue.Queue` | `Channel<T>` | Rule 2 comes before rule 3: is Effect's `Queue` misread by a JS developer (the reason given: they expect a plain array FIFO with no waiting or closing)? If not, rule 2 keeps `Queue` / `queue()`; Rust's `channel` holds only if it is. Not decided in any DL row. |
| [QPS-030](queue-and-pubsub.md) | `Queue.make` | `channel<T>({ capacity, overflow })` | follows the `Queue` row: `channel()` or `queue()` |
| [QPS-034](queue-and-pubsub.md) | `Queue.offer` | `ch.send(value, signal)` | follows the `Queue` row: if `Queue` stays, rule 2 keeps `offer`; `send` pairs only with `channel` |
| [QPS-080](queue-and-pubsub.md) | `TxQueue.offer` | `ch.send(value, signal)` | follows the `Queue.offer` row |
| [ERR-046](errors-and-results.md) | `Result.Failure` | `Err<E>` type (`kind: 'failure'`) | Pick one word: `Err<E>` (Rust, matches `err()`) or `Failure<E>` (Effect, matches `kind: 'failure'`); today type and kind disagree |
| [FIB-021](fibers-and-resources.md) | `FiberMap.remove` | none in spec (migration text: `tasks.abort(key, reason)`) | Add a per-key abort to TaskMap (spec: only `abort(reason)` for all) and choose its name: `abort(key, reason)` (platform verb) or keep `remove` |
| [CAC-035](cache.md) | `ScopedCache.ScopedCache` | `Keyed` handle from `@better-effect/wire` `keyed(factory, options)` | owner: keep `keyed` (record a PC-103 exception), take V-35's `resourcePool`, or keep Effect's `scopedCache`? |
| [CAC-036](cache.md) | `ScopedCache.make` | `keyed(factory, { idleTtl, capacity })` | same question as `ScopedCache`: the factory name |
| [AI-030](ai-and-chat.md) | `LanguageModel.generateText` | `generate(options)` (merged with generateObject) | owner: keep `generate` (avoids shadowing the AI SDK `generateText` in the same file; reason not written) or revert to `generateText`? |
| [AI-031](ai-and-chat.md) | `LanguageModel.generateObject` | `generate({ output })` (merged) | owner: keep `generate` (avoids shadowing the AI SDK `generateText` in the same file; reason not written) or revert to `generateText`? |
| [AI-036](ai-and-chat.md) | `McpClientError.UnsupportedError` | `McpUnavailable { code: 'CAPABILITY_NOT_SUPPORTED' }` | owner: `McpUnavailable` is the retry-with-backoff tag, but this case must not be retried; keep Effect's separate reason (e.g. `McpUnsupportedError` / `McpLimitError` / `McpValidationError`) or confirm the merge with `code`? |
| [AI-039](ai-and-chat.md) | `McpClientError.LimitError` | `McpUnavailable { code: 'LIST_PAGINATION_EXCEEDED' }` | owner: `McpUnavailable` is the retry-with-backoff tag, but this case must not be retried; keep Effect's separate reason (e.g. `McpUnsupportedError` / `McpLimitError` / `McpValidationError`) or confirm the merge with `code`? |
| [AI-040](ai-and-chat.md) | `McpClientError.ValidationError` | `McpUnavailable { code: 'INVALID_RESULT' }` / `McpToolError` | owner: `McpUnavailable` is the retry-with-backoff tag, but this case must not be retried; keep Effect's separate reason (e.g. `McpUnsupportedError` / `McpLimitError` / `McpValidationError`) or confirm the merge with `code`? |
| [AI-044](ai-and-chat.md) | `McpSchema.McpReverseOperationUnsupported` | `McpUnavailable { code: 'CAPABILITY_NOT_SUPPORTED' }` from `elicit` (spec) | owner: one answer for "client cannot do this": spec's `McpFailure` via `elicit`, or a named class; if a class, keep Effect's readable word (e.g. `McpUnsupportedError`) |
| [AI-046](ai-and-chat.md) | `McpServer.registerToolkit` | `mcpTool(op, { deps, failures })` per tool, SDK `registerTool` | owner: confirm `mcpTool` (CC-08 rule 7 lists it as an open working name) |
| [AI-050](ai-and-chat.md) | `Tool.make` | `opTool(config, { deps, failures })` | owner: confirm `opTool` (CC-08 rule 7 / V-25 list it as open) |
| [AI-053](ai-and-chat.md) | `index.Tool` | `opTool(…)` | owner: confirm `opTool` (CC-08 rule 7 / V-25) |

## Inconsistencies

165 entries in [inconsistencies-1.md](inconsistencies-1.md), [inconsistencies-2.md](inconsistencies-2.md), [inconsistencies-3.md](inconsistencies-3.md), grouped by audit file. The cross-cutting ones:

- **`retryIf` vs Q17.** The planned lint rule `no-retry-if` (`packages/lint/src/catalogue/rows.ts:1105`, message at :1113) says to rename `retryIf` to `retryOnError`. That contradicts Q17, where `retryIf` filters values and `retryOnError` filters errors. The same claim is in `docs/architecture/specs/api-sources/lint.d.ts:37` (`RuleName`), `api-spec-all.md:8769` and `:8840`, `plans/lint-and-tooling-plan.md:259` (Q-LT-15 at :722 is still open), G2:297 (RT-03 example), and the frozen tests `packages/lint/test/catalogue.spec.ts:612` and `presets.spec.ts:48`. Seven migration and conversion pages use `retryIf` for errors (for example `rpc/RpcClient.md:139`, `rpc/RpcClientError.md:18`, `platform/node/NodeHttpClient.md:92`). Proposal: drop or narrow `no-retry-if` to "a `retryIf` callback that inspects an error", via a lint issue with a RED test change, and fix the Drive pages.
- **Timeout failure name.** The code and DL-144 say `TimeoutLimitError`, but `core.d.ts:513`, `schedule.d.ts`, the MCP spec comment and the pages still say `TimeoutError` (and one place says `Timeout`).
- **`asResult`** is still exported by `packages/core/src/index.ts` although DL-91 dropped it. The `core.d.ts` header garbles the sentence (it says "`settle` is dropped").
- **PubSub target.** The pages map PubSub to `channel`, while DL-109, N-C10-02 and `sync.d.ts` say `topic`.
- **Stream grouping.** The spec says `chunk`, while G2 and the Sink and Stream pages say `batch` (with two argument shapes).
- **One word, two meanings:** `scope` (region vs lease holder, Q-P3-50), `Lease` (core vs wire), `drain` (stream vs receiver, G8 V-28), `onExit` (Effect callback vs our `scope` option), `Resource` (core value+release vs refreshable handle), `StoreError` (two example meanings).
- **Two names for one concept:** `Err`/`err()` vs kind `'failure'`; `Memoised` (spec) vs `Memoized` (code); `Memoised.invalidateAll()` vs `Keyed.clear()`; `max` vs `maxDelay` for the exponential cap; the uneven `Ms` suffix (`windowMs`, `openMs`, `retryAfterMs`); `ValueOf`/`ErrorOf` vs `Deps`.
- **Names not yet settled by a decision:** `keyed` and `lazy` (adjectives, G8 V-35); `opTool` and `mcpTool` (CC-08 rule 7); `Kv` (abbreviation, V-25 recommends `KeyValueStore`); `semaphore(n)` vs `semaphore({ capacity })` (V-15).
- **Stale snippets on the pages:** `isTransient` (dropped, DL-92); the old `{ ok: true/false }` result shape (DL-62); a `Settled` type that does not exist; `lazy(() => wire())` and handles called like promise getters (DL-32, DL-110); non-null `!` in snippets; `Date` timestamps (C3 says epoch ms).

## Changing this audit

These files are hand-reviewable Markdown, not generated by a repository script. When the owner decides a row, record the decision (DL id) in Drive, then edit the row's tag and reason here or in the follow-up issue that applies the rename.
