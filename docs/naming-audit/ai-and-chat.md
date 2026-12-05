# Naming audit: AI, MCP and chat

Part of the [naming audit](README.md). Rows: the Effect exports of these modules that become a better-effect API (disposition core, package or new-in-be). The column "Effect export" links to the migration page of the export.

57 rows: keep 32, keep (decided by the owner) 0, revert-candidate 0, revert (decided by the owner) 12, other owner decision 13, unclear 0. Kinds: same-name 5, rename 11, shape-change 29, merged 10, split 2.

Columns: ID (quote it in review comments); Effect export; better-effect name or shape; Kind; Rule (1 platform, 2 Effect, 3 Rust, 4 new name with a reason); Reason; Decision ids; Tag; Proposal or question.

## ai/anthropic/AnthropicWorkloadIdentity

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| AI-001 | [`AnthropicWorkloadIdentity.Options`](../migration/exports/ai/anthropic/AnthropicWorkloadIdentity.md#Options) | `WorkloadIdentityOptions` type | same-name | 2 | namespace member `Options` folded into one identifier (no namespaces, erasable TS); same meaning | DL-117 | keep |  |

## ai/openai/OpenAiWorkloadIdentity

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| AI-002 | [`OpenAiWorkloadIdentity.make`](../migration/exports/ai/openai/OpenAiWorkloadIdentity.md#make) | `workloadToken(…)` on `lazy()` (AI recipe package) | shape-change | 4 | factory named for what it returns, a refreshed access token (PC-103, C1 bare noun); `make`/module shape gone | DL-117, RP-24, DL-58, PC-103 | keep |  |

## ai/openrouter/OpenRouterClient

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| AI-003 | [`OpenRouterClient.layerConfig`](../migration/exports/ai/openrouter/OpenRouterClient.md#layerConfig) | `config(schema, envSource())` (`@better-effect/config`) + SDK client | shape-change | 2 | `Layer` is banned FP vocabulary; config read by `config`, Effect's own concept name, client built directly (DL-05) | DL-05, DV-19, CC-08 | keep |  |

## ai/openrouter/OpenRouterWorkloadIdentity

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| AI-004 | [`OpenRouterWorkloadIdentity.Options`](../migration/exports/ai/openrouter/OpenRouterWorkloadIdentity.md#Options) | app-owned `WorkloadIdentityOptions` options type (field `identityToken`) | rename | 2 | owner Q74: the readable name of the Anthropic sibling page instead of the abbreviation `Wif` | DL-58, Q74 | **revert to WorkloadIdentityOptions (decided Q74)** | rename `Wif` → `WorkloadIdentityOptions`, `readIdentityToken` → `identityToken`, no alias (Q23); follow-up [#728](https://github.com/better-effect/effect/issues/728) |

## ai/openrouter/index

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| AI-005 | [`index.OpenRouterWorkloadIdentity`](../migration/exports/ai/openrouter/index.md#OpenRouterWorkloadIdentity) | `workloadToken(…)` on `lazy()` (AI recipe package) | shape-change | 4 | factory named for what it returns, a refreshed access token (PC-103, C1 bare noun); `make`/module shape gone | DL-117, RP-24, DL-58, PC-103 | keep |  |

## ai/typesafe/TypeSafeClient

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| AI-006 | [`TypeSafeClient.layerConfig`](../migration/exports/ai/typesafe/TypeSafeClient.md#layerConfig) | `config(schema, envSource())` (`@better-effect/config`) + SDK client | shape-change | 2 | `Layer` is banned FP vocabulary; config read by `config`, client built directly (DL-05) | DL-05, DV-19, CC-08 | keep |  |

## effect/ai/AiError

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| AI-007 | [`AiError.NetworkError`](../migration/exports/effect/ai/AiError.md#NetworkError) | `AiUnavailable { status: undefined }` | merged | 4 | `NetworkError` is a DOMException name (DL-144) and the merged tag also covers provider 5xx (one reaction: retry) | N-C07-03, DL-144, DL-58 | keep |  |
| AI-008 | [`AiError.RateLimitError`](../migration/exports/effect/ai/AiError.md#RateLimitError) | `AiRateLimited` class | rename | 4 | flattening into one class needs a unique `name` (Ai prefix, DL-58 C4); dropping the Effect word has no written reason, and DV-41/DL-86 kept the Effect reason name when flattening | N-C07-03, DL-58, DV-41, DL-86 | **revert (decided Q51)** | use `AiRateLimitError` |
| AI-009 | [`AiError.QuotaExhaustedError`](../migration/exports/effect/ai/AiError.md#QuotaExhaustedError) | `AiQuotaExceeded` class | rename | 4 | flattening into one class needs a unique `name` (Ai prefix, DL-58 C4); dropping the Effect word has no written reason, and DV-41/DL-86 kept the Effect reason name when flattening; "Exhausted" swapped for synonym "Exceeded" | N-C07-03, DL-58, DV-41 | **revert (decided Q51)** | use `AiQuotaExhaustedError` |
| AI-010 | [`AiError.AuthenticationError`](../migration/exports/effect/ai/AiError.md#AuthenticationError) | `AiAuthFailed` class | rename | 4 | flattening into one class needs a unique `name` (Ai prefix, DL-58 C4); dropping the Effect word has no written reason, and DV-41/DL-86 kept the Effect reason name when flattening; `Auth` is an abbreviation not allowed by C2 (DL-58) | N-C07-03, DL-58, PC-118 | **revert (decided Q51)** | use `AiAuthenticationError` |
| AI-011 | [`AiError.ContentPolicyError`](../migration/exports/effect/ai/AiError.md#ContentPolicyError) | `AiContentFiltered` class | rename | 4 | flattening into one class needs a unique `name` (Ai prefix, DL-58 C4); dropping the Effect word has no written reason, and DV-41/DL-86 kept the Effect reason name when flattening; same meaning (provider refused the request on policy) | N-C07-03, DL-58, DV-41 | **revert (decided Q51)** | use `AiContentPolicyError` |
| AI-012 | [`AiError.InvalidRequestError`](../migration/exports/effect/ai/AiError.md#InvalidRequestError) | `AiInvalidRequest` (merged with InvalidUserInputError) | merged | 4 | merge is fine (same reaction); surviving name is Effect's minus the `Error` word, no written reason | N-C07-03, DL-58, DV-41 | **revert (decided Q51)** | use `AiInvalidRequestError` |
| AI-013 | [`AiError.InternalProviderError`](../migration/exports/effect/ai/AiError.md#InternalProviderError) | `AiUnavailable { status: 503 }` | merged | 4 | one tag for 5xx and no-response because the reaction is the same; neither Effect name covers both | N-C07-03, DL-144 | keep |  |
| AI-014 | [`AiError.InvalidResponseError`](../migration/exports/effect/ai/AiError.md#InvalidResponseError) | `AiInvalidOutput { text: undefined }` | merged | 4 | merge into the invalid-output tag is fine; surviving name drops Effect's `Error` word without reason | N-C07-03, DL-58, DV-41 | **revert (decided Q51)** | use `AiInvalidOutputError` |
| AI-015 | [`AiError.InvalidOutputError`](../migration/exports/effect/ai/AiError.md#InvalidOutputError) | `AiInvalidOutput` class | merged | 4 | flattening into one class needs a unique `name` (Ai prefix, DL-58 C4); dropping the Effect word has no written reason, and DV-41/DL-86 kept the Effect reason name when flattening | N-C07-03, DL-58, DV-41 | **revert (decided Q51)** | use `AiInvalidOutputError` |
| AI-016 | [`AiError.StructuredOutputError`](../migration/exports/effect/ai/AiError.md#StructuredOutputError) | `AiInvalidOutput { text }` | merged | 4 | one reaction, one tag; surviving name drops Effect's `Error` word without reason | N-C07-03, DL-58 | **revert (decided Q51)** | use `AiInvalidOutputError` |
| AI-017 | [`AiError.UnknownError`](../migration/exports/effect/ai/AiError.md#UnknownError) | `AiError` (catch-all class) | rename | 4 | follows the C29 catch-all pattern (`DbError`), but Effect's `AiError` means the whole family, so migrated `AiError` handlers silently narrow to unknown errors | N-C07-03 | **revert (decided Q51)** | use `AiUnknownError`: the bare `UnknownError` is a DOMException name (DL-144 exception), and the `Ai` prefix keeps it distinct |
| AI-018 | [`AiError.InvalidUserInputError`](../migration/exports/effect/ai/AiError.md#InvalidUserInputError) | `AiInvalidRequest { status: 400 }` | merged | 4 | merge is fine; surviving name drops Effect's `Error` word without reason | N-C07-03, DL-58 | **revert (decided Q51)** | use `AiInvalidRequestError` |
| AI-019 | [`AiError.AiErrorReason`](../migration/exports/effect/ai/AiError.md#AiErrorReason) | `AiFailure` union type | shape-change | 4 | no wrapper with a reason inside: the flat union of classes is the error type; `XFailure` is the union convention (`DbFailure`) | N-C07-03, Q-C07-03, DL-58 | keep |  |
| AI-020 | [`AiError.isAiError`](../migration/exports/effect/ai/AiError.md#isAiError) | no guard; `recover(op, { AiRateLimited: … })` | shape-change | 4 | closed declared union, no runtime guard needed; `recover` replaces `catchTag(s)` (banned word `Tag`) | DV-35, DL-58, CC-08 | keep |  |
| AI-021 | [`AiError.reasonFromHttpStatus`](../migration/exports/effect/ai/AiError.md#reasonFromHttpStatus) | `toAiFailure(cause)` classifier | shape-change | 4 | one classifier over any thrown SDK value (class, status, headers), not a status-only lookup; `to…Failure` like `toDbFailure` | N-C07-03 | keep |  |

## effect/ai/Chat

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| AI-022 | [`Chat.fromExport`](../migration/exports/effect/ai/Chat.md#fromExport) | `decode(z.array(modelMessageSchema))(data)` (`@better-effect/schema`) | shape-change | 2 | no chat-specific restore; `decode` is Effect Schema's name | DL-106 | keep |  |
| AI-023 | [`Chat.fromJson`](../migration/exports/effect/ai/Chat.md#fromJson) | `JSON.parse` + `decode(schema)(…)` | shape-change | 1 | platform `JSON.parse` plus Effect's `decode` | DL-106 | keep |  |
| AI-024 | [`Chat.ChatNotFoundError`](../migration/exports/effect/ai/Chat.md#ChatNotFoundError) | app-declared `ConversationNotFound` NamedError | shape-change | 4 | app-owned class is fine, but the snippet renamed a readable Effect name for no reason | CC-01 | **revert (decided Q51)** | name the snippet class `ChatNotFoundError` |
| AI-025 | [`Chat.makePersisted`](../migration/exports/effect/ai/Chat.md#makePersisted) | `wire({ kv: … })` + `KeyValueStore` dep type (`@better-effect/cache`) | shape-change | 4 | persistence becomes a dep (no chat-store wrapper); owner Q69: the port type keeps Effect's readable `KeyValueStore`, not the abbreviation `Kv` | DV-19, V-25, Q-C25-01, Q69 | **revert to KeyValueStore (decided Q69)** | rename the port type `Kv` → `KeyValueStore`, no alias (Q23); follow-up [#719](https://github.com/better-effect/effect/issues/719) |

## effect/ai/EmbeddingModel

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| AI-026 | [`EmbeddingModel.EmbeddingModel`](../migration/exports/effect/ai/EmbeddingModel.md#EmbeddingModel) | `deps: { embedder: EmbeddingModel }` (AI SDK type) | shape-change | 2 | service tag becomes a deps field; type keeps the name `EmbeddingModel` (Effect's and the AI SDK's) | N-C07-02, CC-03 | keep |  |
| AI-027 | [`EmbeddingModel.EmbeddingRequest`](../migration/exports/effect/ai/EmbeddingModel.md#EmbeddingRequest) | `batch(loader, …)` (`@better-effect/cache`) | shape-change | 4 | request classes replaced by a DataLoader-style batched function for any op | DV-29, DL-34, Q-C11-02 | keep |  |
| AI-028 | [`EmbeddingModel.EmbeddingModel`](../migration/exports/effect/ai/EmbeddingModel.md#EmbeddingModel) | `embed(values)` op | shape-change | 2 | service methods `embed`/`embedMany` become one `embed` over an array (one way per task); Effect's verb kept | N-C07-02, DL-21 | keep |  |

## effect/ai/LanguageModel

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| AI-029 | [`LanguageModel.LanguageModel`](../migration/exports/effect/ai/LanguageModel.md#LanguageModel) | `deps: { model: LanguageModel }` (AI SDK type) | shape-change | 2 | service tag becomes a deps field; type keeps `LanguageModel` | N-C07-02, CC-03 | keep |  |
| AI-030 | [`LanguageModel.generateText`](../migration/exports/effect/ai/LanguageModel.md#generateText) | `generateText(options)` | same-name | 2 | owner Q70: Effect's names, also the common JS (AI SDK) names; the spec's merged `generate` splits back into `generateText` and `generateObject` | N-C07-02, Q70 | **revert to generateText / generateObject / streamText (decided Q70)** | rename `generate` / `stream` in `adapter-ai.d.ts`, no alias (Q23); follow-up [#720](https://github.com/better-effect/effect/issues/720) |
| AI-031 | [`LanguageModel.generateObject`](../migration/exports/effect/ai/LanguageModel.md#generateObject) | `generateObject(…)` (separate op; shape open in #720) | same-name | 2 | owner Q70: Effect's names, also the common JS (AI SDK) names; a separate op, not a schema option of `generateText` | N-C07-02, Q70 | **revert to generateText / generateObject / streamText (decided Q70)** | rename `generate` / `stream` in `adapter-ai.d.ts`, no alias (Q23); follow-up [#720](https://github.com/better-effect/effect/issues/720) |
| AI-032 | [`LanguageModel.streamText`](../migration/exports/effect/ai/LanguageModel.md#streamText) | `streamText(options)` op returning `ReadableStream` | same-name | 2 | owner Q70: Effect's names, also the common JS (AI SDK) names; avoids `stream`, which is also a noun (CC-08 rule 1) | N-C07-05, CC-08, PC-103, Q70 | **revert to generateText / generateObject / streamText (decided Q70)** | rename `generate` / `stream` in `adapter-ai.d.ts`, no alias (Q23); follow-up [#720](https://github.com/better-effect/effect/issues/720) |

## effect/ai/McpClientError

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| AI-033 | [`McpClientError.TransportError`](../migration/exports/effect/ai/McpClientError.md#TransportError) | `McpUnavailable { code }` | merged | 4 | transport-level failures share one retry tag; SDK `code` keeps the detail | N-C07-06 | keep |  |
| AI-034 | [`McpClientError.ProtocolError`](../migration/exports/effect/ai/McpClientError.md#ProtocolError) | `McpProtocolError` | rename | 2 | Effect word kept; `Mcp` prefix for a unique flat `name` and to differ from the SDK class `ProtocolError` it classifies | N-C07-06, DL-58 | keep |  |
| AI-035 | [`McpClientError.HttpError`](../migration/exports/effect/ai/McpClientError.md#HttpError) | `McpUnauthorized` (401/403) / `McpUnavailable` (other) | split | 4 | split by reaction: auth failures are not retried, other HTTP failures are; 401 is HTTP's own "Unauthorized" | N-C07-06 | keep |  |
| AI-036 | [`McpClientError.UnsupportedError`](../migration/exports/effect/ai/McpClientError.md#UnsupportedError) | `McpUnsupportedError` (NamedError, own data) | rename | 2 | owner Q71: its own NamedError class with typed data, told apart by `name`; not the retry class `McpUnavailable`; `Mcp` prefix keeps the flat `name` unique | N-C07-06, Q71 | **separate class McpUnsupportedError (decided Q71)** | add `McpUnsupportedError` to the MCP recipe sketch and `McpFailure`, no alias (Q23); follow-up [#721](https://github.com/better-effect/effect/issues/721) |
| AI-037 | [`McpClientError.ClosedError`](../migration/exports/effect/ai/McpClientError.md#ClosedError) | `McpUnavailable { code: 'CONNECTION_CLOSED' }` | merged | 4 | closed connection gets the same reaction as transport failure (re-acquire, retry) | N-C07-06 | keep |  |
| AI-038 | [`McpClientError.TimeoutError`](../migration/exports/effect/ai/McpClientError.md#TimeoutError) | `McpTimeout` | rename | 4 | bare `TimeoutError` would clash with the DOMException name (DL-144), but `McpTimeoutError` would not; dropping `Error` has no reason | N-C07-06, DL-144 | **revert (decided Q51)** | use `McpTimeoutError`: the bare `TimeoutError` is a DOMException name (DL-144 exception), and the `Mcp` prefix keeps it distinct |
| AI-039 | [`McpClientError.LimitError`](../migration/exports/effect/ai/McpClientError.md#LimitError) | `McpLimitError` (NamedError, own data) | rename | 2 | owner Q71: its own NamedError class with typed data, told apart by `name`; not the retry class `McpUnavailable`; `Mcp` prefix keeps the flat `name` unique | N-C07-06, Q71 | **separate class McpLimitError (decided Q71)** | add `McpLimitError` to the MCP recipe sketch and `McpFailure`, no alias (Q23); follow-up [#721](https://github.com/better-effect/effect/issues/721) |
| AI-040 | [`McpClientError.ValidationError`](../migration/exports/effect/ai/McpClientError.md#ValidationError) | `McpValidationError` (invalid server reply) / `McpToolError` (invalid arguments) | split | 2 | owner Q71: its own NamedError class with typed data, told apart by `name`; not the retry class `McpUnavailable`; `Mcp` prefix keeps the flat `name` unique | N-C07-06, Q71 | **separate class McpValidationError (decided Q71)** | add `McpValidationError` to the MCP recipe sketch and `McpFailure`, no alias (Q23); follow-up [#721](https://github.com/better-effect/effect/issues/721) |
| AI-041 | [`McpClientError.ToolError`](../migration/exports/effect/ai/McpClientError.md#ToolError) | `McpToolError` | rename | 2 | Effect word kept; `Mcp` prefix for a unique flat `name` | N-C07-06, DL-58 | keep |  |
| AI-042 | [`McpClientError.McpClientErrorReason`](../migration/exports/effect/ai/McpClientError.md#McpClientErrorReason) | `McpFailure` union type | shape-change | 4 | no wrapper with a reason: the flat union is the error type (`XFailure` convention) | N-C07-06, DL-58 | keep |  |

## effect/ai/McpSchema

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| AI-043 | [`McpSchema.ElicitationDeclined`](../migration/exports/effect/ai/McpSchema.md#ElicitationDeclined) | `ElicitationDeclined` (MCP recipe class) | same-name | 2 | same name and meaning | N-C07-06 | keep |  |
| AI-044 | [`McpSchema.McpReverseOperationUnsupported`](../migration/exports/effect/ai/McpSchema.md#McpReverseOperationUnsupported) | `elicit` fails with `McpUnsupportedError { capability: 'elicitation' }`; check first with `canElicit(ctx)` | shape-change | 4 | owner Q77: one Q71 class for every unsupported client capability, told apart by `capability`; a capability check before the call, as the SDK does | N-C07-06, Q77 | **decided Q77: McpUnsupportedError { capability } + canElicit(ctx)** | replace the app-declared `ClientCannotElicit` with `McpUnsupportedError` + `canElicit(ctx)`; follow-up [#721](https://github.com/better-effect/effect/issues/721) |
| AI-045 | [`McpSchema.McpReverseOperationError`](../migration/exports/effect/ai/McpSchema.md#McpReverseOperationError) | `toMcpFailure(cause)` → `McpFailure` | merged | 4 | server-to-client requests fail the same ways as client calls, so one classifier and union; "reverse operation" distinction dropped | N-C07-06 | keep |  |

## effect/ai/McpServer

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| AI-046 | [`McpServer.registerToolkit`](../migration/exports/effect/ai/McpServer.md#registerToolkit) | `toMcpTool(op, { deps, failures })` per tool, SDK `registerTool` | shape-change | 4 | registration stays the SDK's (DL-05); owner Q72: the `to` prefix marks a conversion, as in `toAiFailure` / `toMcpFailure`; bare `tool` would clash with the AI SDK `tool()` | N-C07-06, DL-05, CC-08, Q72 | **rename to toMcpTool (decided Q72)** | rename to `toMcpTool`, no alias (Q23); related types proposed in [#722](https://github.com/better-effect/effect/issues/722) |

## effect/ai/Tool

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| AI-047 | [`Tool.Tool`](../migration/exports/effect/ai/Tool.md#Tool) | AI SDK `Tool`, built by `toTool(…)` | shape-change | 2 | own Tool interface replaced by the AI SDK's `Tool` type (same name) | N-C07-04, DL-05, Q72 | **keep `Tool`, built by toTool (decided Q72)** | factory renamed to `toTool`; follow-up [#722](https://github.com/better-effect/effect/issues/722) |
| AI-048 | [`Tool.Failure`](../migration/exports/effect/ai/Tool.md#Failure) | `ErrorOf<ReturnType<typeof op>>` | shape-change | 4 | a tool's failure type is its op's; `ErrorOf` avoids the global `Error` name | N-C08-03 | keep |  |
| AI-049 | [`Tool.Handler`](../migration/exports/effect/ai/Tool.md#Handler) | plain `(input) => Op<A, E, R>` | shape-change | 4 | no named handler type: a function returning an op |  | keep |  |
| AI-050 | [`Tool.make`](../migration/exports/effect/ai/Tool.md#make) | `toTool(config, { deps, failures })` | shape-change | 4 | owner Q72: the `to` prefix marks a conversion, as in `toAiFailure` / `toMcpFailure`; bare `tool` would clash with the AI SDK `tool()` | N-C07-04, CC-08, V-25, DL-58, Q72 | **rename to toTool (decided Q72)** | rename to `toTool`, no alias (Q23); related types proposed in [#722](https://github.com/better-effect/effect/issues/722) |

## effect/ai/WorkloadIdentity

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| AI-051 | [`WorkloadIdentity.make`](../migration/exports/effect/ai/WorkloadIdentity.md#make) | `workloadToken(…)` on `lazy()` (AI recipe package) | shape-change | 4 | factory named for what it returns, a refreshed access token (PC-103, C1 bare noun); `make`/module shape gone | DL-117, RP-24, DL-58, PC-103 | keep |  |

## effect/ai/index

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| AI-052 | [`index.McpClientError`](../migration/exports/effect/ai/index.md#McpClientError) | `McpFailure` + `toMcpFailure(cause)` | shape-change | 4 | wrapper module becomes the flat union plus one classifier | N-C07-06 | keep |  |
| AI-053 | [`index.Tool`](../migration/exports/effect/ai/index.md#Tool) | `toTool(…)` | shape-change | 4 | module becomes one converter; owner Q72: the `to` prefix marks a conversion, as in `toAiFailure` / `toMcpFailure`; bare `tool` would clash with the AI SDK `tool()` | N-C07-04, CC-08, Q72 | **rename to toTool (decided Q72)** | rename to `toTool`, no alias (Q23); related types proposed in [#722](https://github.com/better-effect/effect/issues/722) |
| AI-054 | [`index.WorkloadIdentity`](../migration/exports/effect/ai/index.md#WorkloadIdentity) | `workloadToken(…)` on `lazy()` (AI recipe package) | shape-change | 4 | factory named for what it returns, a refreshed access token (PC-103, C1 bare noun); `make`/module shape gone | DL-117, RP-24, DL-58, PC-103 | keep |  |

## effect/chat/ChatAdapter

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| AI-055 | [`ChatAdapter.retrySafe`](../migration/exports/effect/chat/ChatAdapter.md#retrySafe) | `retry(send, { times, policy })` (`@better-effect/schedule`) | shape-change | 2 | ready-made helper becomes `retry` with options; Effect's `retry` name | CC-06, DL-108 | keep |  |

## effect/chat/ChatInteraction

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| AI-056 | [`ChatInteraction.decodeValue`](../migration/exports/effect/chat/ChatInteraction.md#decodeValue) | `decode(Value)(input)` (`@better-effect/schema`) | shape-change | 2 | typed `ParseError` failure instead of an optional value; `decode` is Effect Schema's name | DL-106, DL-132 | keep |  |

## effect/chat/ChatTest

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| AI-057 | [`ChatTest.ChatTest`](../migration/exports/effect/chat/ChatTest.md#ChatTest) | app-owned `fakeChat()` + `fakeDeps` (`@better-effect/test`) | shape-change | 4 | test layer becomes an app-owned fake passed explicitly; `fake*` is the test-double word of the test package | DV-32 | keep |  |

Inconsistencies found while auditing this group: 13, listed under "ai-and-chat" in the [inconsistency files](README.md#inconsistencies).
