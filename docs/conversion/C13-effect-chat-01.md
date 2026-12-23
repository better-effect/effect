# Conversion bundle C13-effect-chat-01 (C13-effect-chat-01 (R6 ledger fixes 29 Nov))


---
<!-- file: api/packages/effect/chat/Chat.md -->

# packages/effect/chat/Chat → better-effect

Upstream purpose: The outbound side of upstream's chat-bot framework: one service with post, edit, delete, read, history, download, thread and user operations that looks at the address's platform and forwards the call to the recipe registered for it, with a span per call.

Module disposition: out-of-scope → an app-owned `ChatPort` in `deps` (a plain object of `Op`-returning methods over the platform SDK), or a multi-platform chat SDK

Package fate: see package summary (`chat/index`)

## Exports (3)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Chat` | class | `out-of-scope` | `deps.chat` typed by your own port: `type ChatPort = { post(t: ThreadRef, c: { markdown: string }): Op<Posted, ChatFailure, {}>; … }`; call `await use(deps.chat.post(thread, { markdown: 'Hello' }))` | Routing by platform is `ports[thread.platform] ?? fail(new NoAdapter({ platform }))`. Spans: `withSpan('chat.post', op)` from `@better-effect/opentelemetry` |
| `layer` | const | `not-needed` | `wire({ chat: ({ slack, discord }: { slack: SlackPort; discord: DiscordPort }) => routeByPlatform({ slack, discord }) })` | No layers (CC-08). A platform that is off is a key you leave out of the object |
| `withoutRetries` | const | `not-needed` | Call the port method directly instead of the one wrapped in `retry(…)`: `await use(deps.chat.post(t, c))` | Retries are explicit at the call site (`@better-effect/schedule`, CC-06), so there is no ambient switch to turn off |

## You already have this

A Slack bot framework, inside the effect system, inside the standard library. The router at its heart is a `Map` lookup.

**The concept is gone; write this instead** (`not-needed`, 2)

- `Chat.layer` → `wire({ chat: ({ slack, discord }: { slack: SlackPort; discord: DiscordPort }) => routeByPlatform({ slack, discord }) })`
- `Chat.withoutRetries` → Call the port method directly instead of the one wrapped in `retry(…)`: `await use(deps.chat.post(t, c))`

**Not ours to ship; write or use this instead** (`out-of-scope`, 1)

- `Chat.Chat` → `deps.chat` typed by your own port: `type ChatPort = { post(t: ThreadRef, c: { markdown: string }): Op<Posted, ChatFailure, {}>; … }`; call `await use(deps.chat.post(thread, { markdown: 'Hello' }))`

## Use these instead

`effect/chat`: because the missing piece of a typed-effects library was obviously slash commands.

- [chat](https://www.npmjs.com/package/chat): one bot API over several chat platforms, with per-platform packages that depend on a library (`@chat-adapter/*`). Fits because: plain async handlers and no runtime to adopt; wrap calls with `airlock` where you want typed failures.
- [@slack/web-api](https://www.npmjs.com/package/@slack/web-api): the official Slack Web API client. Fits because: promise-returning methods; one `airlock` per call gives an `Op` with your own tagged errors.
- [discord.js](https://www.npmjs.com/package/discord.js): the de facto Discord client. Fits because: promise API and event emitter; wrap the handful of calls you use behind your port.

## Notes and gaps

- Chat bots are a product area (G1 parity table last rows, DL-05). better-effect ships no chat abstraction and G2 lists no chat recipe; this batch does not propose one.
- `history` and `download` are upstream streams. In a port they are `AsyncIterable<ChatMessage>` and `ReadableStream<Uint8Array>`; how a mid-stream failure is typed is the already recorded Q-C08-10.
- The per-call span attributes (`chat.platform`, `chat.op`, failure reason) are a `withSpan('chat.post', op)` wrapper plus `trace.getActiveSpan()?.setAttribute(…)` from `@opentelemetry/api` (CC-07).

---
<!-- file: api/packages/effect/chat/ChatAdapter.md -->

# packages/effect/chat/ChatAdapter → better-effect

Upstream purpose: The contract a platform package implements: the list of operations, a descriptor of the platform's capabilities and size limits, optional native message streaming, a registry service that holds recipes by platform name, plus two helpers (message-length check and a shared retry loop).

Module disposition: out-of-scope → the app's own `ChatPort` type and one plain object per platform that implements it; `@better-effect/schedule` `retry` for the retry helper

Package fate: see package summary (`chat/index`)

## Exports (12)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Descriptor` | interface | `out-of-scope` | `type Limits = { messageLength: number; filesPerMessage: number; uploadBytes: number; minWriteIntervalMs: number }` as a `const` next to each platform port | Durations are plain milliseconds; capabilities are a `ReadonlySet<Capability>` or simply optional methods on the port |
| `File` | interface | `platform` | `File` (`new File([bytes], 'report.pdf', { type: 'application/pdf' })`) | The Web `File` already carries name, content type and bytes |
| `Posted` | interface | `out-of-scope` | `type Posted = { id: string; thread: ThreadRef; timestamp: Date }` | `Date` (or epoch ms) instead of an upstream DateTime; Temporal is never a runtime dependency (C-03) |
| `ThreadInfo` | interface | `out-of-scope` | `type ThreadInfo = { thread: ThreadRef; kind: 'channel' \| 'thread' \| 'direct'; name?: string; topic?: string; parent?: ThreadRef; createdAt?: Date; raw: unknown }` | Plain type owned by the app |
| `User` | interface | `out-of-scope` | `type ChatUser = { id: string; name: string; isBot: boolean; isSelf: boolean; raw: unknown }` | Plain type owned by the app |
| `Ops` | interface | `out-of-scope` | `type ChatPort = { post(t: ThreadRef, c: PostContent): Op<Posted, ChatFailure, {}>; edit(…): Op<void, ChatFailure, {}>; history(t: ThreadRef, o: { signal: AbortSignal }): AsyncIterable<ChatMessage>; opener(t: ThreadRef): Op<ChatMessage \| undefined, ChatFailure, {}> }` | Declare only the operations the bot uses. Optional results are `T \| undefined`, not Option |
| `NativeStream` | interface | `out-of-scope` | Optional port method: `streamReply?(t: ThreadRef, deltas: AsyncIterable<string>, o: { signal: AbortSignal }): Op<Posted, ChatFailure, {}>` | Start/append/stop collapse into one call that consumes an async iterable |
| `ChatAdapter` | interface | `out-of-scope` | `const slack = { post, edit, limits } satisfies ChatPort & { limits: Limits }` | A recipe is an object that satisfies the port type |
| `Registry` | class | `not-needed` | `const ports: Record<string, ChatPort> = { slack, discord }` | No service tags (CC-03); a registry of recipes is an object literal built in `wire` |
| `layer` | const | `not-needed` | `wire({ slack: ({ config }: { config: Config }) => slackPort(config.slackToken), chat: ({ slack }: { slack: SlackPort }) => routeByPlatform({ slack }) })` | No layers (CC-08); registration is listing the key |
| `checkMessageLength` | const | `out-of-scope` | `if (measure(markdown) > limits.messageLength) return fail(new TooLarge({ platform, op, subject: 'text' }))` | One `if` inside the port method |
| `retrySafe` | const | `package` | `@better-effect/schedule`: `retry(send, { times: 3, policy: ({ attempt, error }) => error?.retry !== 'retry' ? undefined : error.retryAfterMs ?? 500 * 2 ** (attempt - 1) })` | Bounded, honours the platform's retry-after, stops on anything not marked safe to retry (CC-06). Base of `attempt` (0 or 1) to match the `@better-effect/schedule` contract |

## You already have this

A recipe interface for recipes, registered in a registry that a layer provides. In better-effect it is a type and an object that satisfies it.

**Already in the language or runtime** (`platform`, 1)

- `ChatAdapter.File` (interface) → `File` (`new File([bytes], 'report.pdf', { type: 'application/pdf' })`)

**The concept is gone; write this instead** (`not-needed`, 2)

- `ChatAdapter.Registry` → `const ports: Record<string, ChatPort> = { slack, discord }`
- `ChatAdapter.layer` → `wire({ slack: ({ config }: { config: Config }) => slackPort(config.slackToken), chat: ({ slack }: { slack: SlackPort }) => routeByPlatform({ slack }) })`

**Not ours to ship; write or use this instead** (`out-of-scope`, 8)

- `ChatAdapter.Descriptor` (interface) → `type Limits = { messageLength: number; filesPerMessage: number; uploadBytes: number; minWriteIntervalMs: number }` as a `const` next to each platform port
- `ChatAdapter.Posted` (interface) → `type Posted = { id: string; thread: ThreadRef; timestamp: Date }`
- `ChatAdapter.ThreadInfo` (interface) → `type ThreadInfo = { thread: ThreadRef; kind: 'channel' | 'thread' | 'direct'; name?: string; topic?: string; parent?: ThreadRef; createdAt?: Date; raw: unknown }`
- `ChatAdapter.User` (interface) → `type ChatUser = { id: string; name: string; isBot: boolean; isSelf: boolean; raw: unknown }`
- `ChatAdapter.Ops` (interface) → `type ChatPort = { post(t: ThreadRef, c: PostContent): Op<Posted, ChatFailure, {}>; edit(…): Op<void, ChatFailure, {}>; history(t: ThreadRef, o: { signal: AbortSignal }): AsyncIterable<ChatMessage>; opener(t: ThreadRef): Op<ChatMessage | undefined, ChatFailure, {}> }`
- `ChatAdapter.NativeStream` (interface) → Optional port method: `streamReply?(t: ThreadRef, deltas: AsyncIterable<string>, o: { signal: AbortSignal }): Op<Posted, ChatFailure, {}>`
- `ChatAdapter.ChatAdapter` (interface) → `const slack = { post, edit, limits } satisfies ChatPort & { limits: Limits }`
- `ChatAdapter.checkMessageLength` → `if (measure(markdown) > limits.messageLength) return fail(new TooLarge({ platform, op, subject: 'text' }))`

**Provided by better-effect** (1)

- `ChatAdapter.retrySafe` → `@better-effect/schedule`: `retry(send, { times: 3, policy: ({ attempt, error }) => error?.retry !== 'retry' ? undefined : error.retryAfterMs ?? 500 * 2 ** (attempt - 1) })` (`package`)

## Use these instead

The "recipe" pattern, re-derived as service, registry and layer. The platforms already publish clients.

- [chat](https://www.npmjs.com/package/chat): multi-platform bot SDK whose recipes (`@chat-adapter/slack`, `@chat-adapter/discord`, …) already implement this contract. Fits because: plain async; you keep your own error and dependency typing on top.
- [@slack/bolt](https://www.npmjs.com/package/@slack/bolt): Slack's own app framework (events, actions, commands). Fits because: handlers are async functions; call `unwrap(await run(op, deps))` inside them.
- [grammy](https://www.npmjs.com/package/grammy): Telegram bot framework. Fits because: promise based, runs on Node, Deno and edge runtimes.

## Notes and gaps

- The retry helper's rule (retry only failures classified as safe, wait the server-given delay if any, otherwise exponential, three tries) maps one-to-one onto a `@better-effect/schedule` policy function; nothing new is needed.
- Upstream's `uncertain` classification (the write may have landed) is exactly the CC-06 lesson from R3; G3 BP-02 (idempotency marking) would let `retry` enforce it by type.
- Platform packages that depend on a library (`@effect/chat-slack`, `-discord`, `-teams`, `-telegram`, `-whatsapp`) are covered by batch C06.

---
<!-- file: api/packages/effect/chat/ChatError.md -->

# packages/effect/chat/ChatError → better-effect

Upstream purpose: The single error every chat operation fails with: a wrapper holding the platform, the operation and one of twelve reason classes (rate limited, unsupported, transport, unavailable, no recipe, unauthenticated, forbidden, not found, too large, invalid request, invalid response, unknown), each saying whether a retry is safe.

Module disposition: out-of-scope → app-defined `NamedError` classes from `@better-effect/core`, one per reason, joined in a union `ChatFailure`

Package fate: see package summary (`chat/index`)

## Exports (22)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Retry` | const | `standard` | `const Retry = z.enum(['retry', 'uncertain', 'denied'])` | Any Standard Schema validator; shown with valibot |
| `Retry` | type | `standard` | `type Retry = 'retry' \| 'uncertain' \| 'denied'` | Inferred from the validator; or write the plain type and skip the schema |
| `Capability` | const | `standard` | `const Capability = z.enum(['edit', 'delete', 'history', 'files', 'buttons', 'modals', 'commands'])` | Any Standard Schema validator; shown with valibot |
| `Capability` | type | `standard` | `type Capability = 'edit' \| 'delete' \| 'history' \| 'files' \| 'buttons' \| 'modals' \| 'commands'` (list the ones you use) | Inferred from the validator; or write the plain type and skip the schema |
| `fileRefused` | const | `platform` | `const fileRefused = 'file_refused'` | A string constant |
| `interactionExpired` | const | `platform` | `const interactionExpired = 'interaction_expired'` | A string constant |
| `RateLimited` | class | `out-of-scope` | `class RateLimited extends NamedError('RateLimited')<{ platform: string; op: string; retryAfterMs?: number; detail?: string; cause?: unknown }> {}` | App-defined with `@better-effect/core` `NamedError`. Retry class: retry. Flat: no wrapper error around it |
| `Unsupported` | class | `out-of-scope` | `class Unsupported extends NamedError('Unsupported')<{ platform: string; op: string; capability: Capability; detail?: string; cause?: unknown }> {}` | App-defined with `@better-effect/core` `NamedError`. Retry class: denied. Flat: no wrapper error around it |
| `Transport` | class | `out-of-scope` | `class Transport extends NamedError('Transport')<{ platform: string; op: string; retry: Retry; detail?: string; cause?: unknown }> {}` | App-defined with `@better-effect/core` `NamedError`. Retry class: set by the port (a failed connect is safe, a dropped response is uncertain). Flat: no wrapper error around it |
| `PlatformUnavailable` | class | `out-of-scope` | `class PlatformUnavailable extends NamedError('PlatformUnavailable')<{ platform: string; op: string; retry: Retry; detail?: string; cause?: unknown }> {}` | App-defined with `@better-effect/core` `NamedError`. Retry class: set by the port. Flat: no wrapper error around it |
| `NoAdapter` | class | `out-of-scope` | `class NoAdapter extends NamedError('NoAdapter')<{ platform: string; op: string; detail?: string; cause?: unknown }> {}` | App-defined with `@better-effect/core` `NamedError`. Retry class: denied. Flat: no wrapper error around it |
| `Unauthenticated` | class | `out-of-scope` | `class Unauthenticated extends NamedError('Unauthenticated')<{ platform: string; op: string; detail?: string; cause?: unknown }> {}` | App-defined with `@better-effect/core` `NamedError`. Retry class: denied. Flat: no wrapper error around it |
| `Forbidden` | class | `out-of-scope` | `class Forbidden extends NamedError('Forbidden')<{ platform: string; op: string; detail?: string; cause?: unknown }> {}` | App-defined with `@better-effect/core` `NamedError`. Retry class: denied. Flat: no wrapper error around it |
| `NotFound` | class | `out-of-scope` | `class NotFound extends NamedError('NotFound')<{ platform: string; op: string; detail?: string; cause?: unknown }> {}` | App-defined with `@better-effect/core` `NamedError`. Retry class: denied. Flat: no wrapper error around it |
| `TooLarge` | class | `out-of-scope` | `class TooLarge extends NamedError('TooLarge')<{ platform: string; op: string; subject?: 'text' \| 'files'; detail?: string; cause?: unknown }> {}` | App-defined with `@better-effect/core` `NamedError`. Retry class: denied. Flat: no wrapper error around it |
| `InvalidRequest` | class | `out-of-scope` | `class InvalidRequest extends NamedError('InvalidRequest')<{ platform: string; op: string; detail?: string; cause?: unknown }> {}` | App-defined with `@better-effect/core` `NamedError`. Retry class: denied. Flat: no wrapper error around it |
| `InvalidResponse` | class | `out-of-scope` | `class InvalidResponse extends NamedError('InvalidResponse')<{ platform: string; op: string; detail?: string; cause?: unknown }> {}` | App-defined with `@better-effect/core` `NamedError`. Retry class: denied. Flat: no wrapper error around it |
| `Unknown` | class | `out-of-scope` | `class Unknown extends NamedError('Unknown')<{ platform: string; op: string; detail?: string; cause?: unknown }> {}` | App-defined with `@better-effect/core` `NamedError`. Retry class: uncertain. Flat: no wrapper error around it |
| `ChatErrorReason` | type | `out-of-scope` | `type ChatFailure = RateLimited \| Unsupported \| Transport \| PlatformUnavailable \| NoAdapter \| Unauthenticated \| Forbidden \| NotFound \| TooLarge \| InvalidRequest \| InvalidResponse \| Unknown` | This union is the `errors` of every port method; `recover(op, { RateLimited: … })` removes handled members |
| `ChatErrorReason` | const | `standard` | `const ChatFailureJson = z.discriminatedUnion('name', [z.object({ name: z.literal('RateLimited'), platform: z.string(), op: z.string() }), …])` | Only if failures cross a process boundary; otherwise no schema is needed for an error |
| `ChatError` | class | `not-needed` | Nothing: the reason classes carry `platform` and `op` themselves, so `op<{ errors: ChatFailure }>()` is the whole story | One error level instead of wrapper plus reason (CC-01); `recover` works on the tags directly |
| `isChatError` | const | `platform` | `e instanceof RateLimited`, or `typeof e === 'object' && e !== null && 'name' in e` for the whole union | NamedError classes are real classes |

## You already have this

Twelve reasons nested inside one error, each with a schema. A union of tagged classes says the same thing in one line.

**Already in the language or runtime** (`platform`, 3)

- `ChatError.fileRefused` → `const fileRefused = 'file_refused'`
- `ChatError.interactionExpired` → `const interactionExpired = 'interaction_expired'`
- `ChatError.isChatError` → `e instanceof RateLimited`, or `typeof e === 'object' && e !== null && 'name' in e` for the whole union

**Covered by an open standard** (`standard`, 5)

- `ChatError.Retry` → `const Retry = z.enum(['retry', 'uncertain', 'denied'])`
- `ChatError.Retry` (type) → `type Retry = 'retry' | 'uncertain' | 'denied'`
- `ChatError.Capability` → `const Capability = z.enum(['edit', 'delete', 'history', 'files', 'buttons', 'modals', 'commands'])`
- `ChatError.Capability` (type) → `type Capability = 'edit' | 'delete' | 'history' | 'files' | 'buttons' | 'modals' | 'commands'` (list the ones you use)
- `ChatError.ChatErrorReason` → `const ChatFailureJson = z.discriminatedUnion('name', [z.object({ name: z.literal('RateLimited'), platform: z.string(), op: z.string() }), …])`

**The concept is gone; write this instead** (`not-needed`, 1)

- `ChatError.ChatError` → Nothing: the reason classes carry `platform` and `op` themselves, so `op<{ errors: ChatFailure }>()` is the whole story

**Not ours to ship; write or use this instead** (`out-of-scope`, 13)

- `ChatError.RateLimited` → `class RateLimited extends NamedError('RateLimited')<{ platform: string; op: string; retryAfterMs?: number; detail?: string; cause?: unknown }> {}`
- `ChatError.Unsupported` → `class Unsupported extends NamedError('Unsupported')<{ platform: string; op: string; capability: Capability; detail?: string; cause?: unknown }> {}`
- `ChatError.Transport` → `class Transport extends NamedError('Transport')<{ platform: string; op: string; retry: Retry; detail?: string; cause?: unknown }> {}`
- `ChatError.PlatformUnavailable` → `class PlatformUnavailable extends NamedError('PlatformUnavailable')<{ platform: string; op: string; retry: Retry; detail?: string; cause?: unknown }> {}`
- `ChatError.NoAdapter` → `class NoAdapter extends NamedError('NoAdapter')<{ platform: string; op: string; detail?: string; cause?: unknown }> {}`
- `ChatError.Unauthenticated` → `class Unauthenticated extends NamedError('Unauthenticated')<{ platform: string; op: string; detail?: string; cause?: unknown }> {}`
- `ChatError.Forbidden` → `class Forbidden extends NamedError('Forbidden')<{ platform: string; op: string; detail?: string; cause?: unknown }> {}`
- `ChatError.NotFound` → `class NotFound extends NamedError('NotFound')<{ platform: string; op: string; detail?: string; cause?: unknown }> {}`
- `ChatError.TooLarge` → `class TooLarge extends NamedError('TooLarge')<{ platform: string; op: string; subject?: 'text' | 'files'; detail?: string; cause?: unknown }> {}`
- `ChatError.InvalidRequest` → `class InvalidRequest extends NamedError('InvalidRequest')<{ platform: string; op: string; detail?: string; cause?: unknown }> {}`
- `ChatError.InvalidResponse` → `class InvalidResponse extends NamedError('InvalidResponse')<{ platform: string; op: string; detail?: string; cause?: unknown }> {}`
- `ChatError.Unknown` → `class Unknown extends NamedError('Unknown')<{ platform: string; op: string; detail?: string; cause?: unknown }> {}`
- `ChatError.ChatErrorReason` (type) → `type ChatFailure = RateLimited | Unsupported | Transport | PlatformUnavailable | NoAdapter | Unauthenticated | Forbidden | NotFound | TooLarge | InvalidRequest | InvalidResponse | Unknown`

## Use these instead

An error taxonomy with its own serialisation format. `class X extends NamedError('X')` was right there.

- Nothing to install: `NamedError` from `@better-effect/core` and a TypeScript union.
- [valibot](https://www.npmjs.com/package/valibot): validators for the rare case a failure is sent over the wire. Fits because: Standard Schema v1, tiny, tree-shakeable.
- [@slack/web-api](https://www.npmjs.com/package/@slack/web-api): source of the raw Slack error codes (`ratelimited`, `not_in_channel`, …) you classify into the tags. Fits because: errors are plain objects with a `code`; mapping is one `switch` in `airlock`'s error mapper.

## Notes and gaps

- Mapping a platform error to a tag happens once, in the port: `airlock({ classify: (e) => classify(e) })((signal) => client.chat.postMessage(args))`.
- The retry class of each reason is data the `retry` policy reads (see `ChatAdapter.retrySafe`); it can be a getter on the class or a lookup table keyed by `name`.
- Upstream strips `cause` when serialising. In better-effect a tagged failure is a plain object: pick the fields you log.

---
<!-- file: api/packages/effect/chat/ChatEvent.md -->

# packages/effect/chat/ChatEvent → better-effect

Upstream purpose: Schemas and types for what a chat platform delivers to a bot: a new message, a reaction added or removed, and a user's request to stop work in a thread, plus a function that derives a de-duplication key for a delivery.

Module disposition: standard → Standard Schema validators for the inbound payloads the app actually handles, with a discriminated union type

Package fate: see package summary (`chat/index`)

## Exports (13)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `ThreadKind` | const | `standard` | `const ThreadKind = z.enum(['channel', 'thread', 'direct'])` | Any Standard Schema validator; shown with valibot |
| `ThreadKind` | type | `standard` | `type ThreadKind = 'channel' \| 'thread' \| 'direct'` | Inferred from the validator; or write the plain type and skip the schema |
| `MessageCreated` | const | `standard` | `const MessageCreated = z.object({ kind: z.literal('MessageCreated'), thread: ThreadRef, threadKind: ThreadKind, message: ChatMessage, raw: z.unknown() })` | Any Standard Schema validator; shown with valibot |
| `MessageCreated` | type | `standard` | `type MessageCreated = { kind: 'MessageCreated'; thread: ThreadRef; … }` or `z.output<typeof MessageCreated>` | Inferred from the validator; or write the plain type and skip the schema |
| `ReactionAdded` | const | `standard` | `const ReactionAdded = z.object({ kind: z.literal('ReactionAdded'), thread: ThreadRef, messageId: z.string(), userId: z.string(), emoji: z.string(), raw: z.unknown() })` | Any Standard Schema validator; shown with valibot |
| `ReactionAdded` | type | `standard` | `type ReactionAdded = { kind: 'ReactionAdded'; thread: ThreadRef; … }` or `z.output<typeof ReactionAdded>` | Inferred from the validator; or write the plain type and skip the schema |
| `ReactionRemoved` | const | `standard` | `const ReactionRemoved = z.object({ kind: z.literal('ReactionRemoved'), thread: ThreadRef, messageId: z.string(), userId: z.string(), emoji: z.string(), raw: z.unknown() })` | Any Standard Schema validator; shown with valibot |
| `ReactionRemoved` | type | `standard` | `type ReactionRemoved = { kind: 'ReactionRemoved'; thread: ThreadRef; … }` or `z.output<typeof ReactionRemoved>` | Inferred from the validator; or write the plain type and skip the schema |
| `StopRequested` | const | `standard` | `const StopRequested = z.object({ kind: z.literal('StopRequested'), thread: ThreadRef, id: z.string(), userId: z.string(), messageIds: z.array(z.string()), raw: z.unknown() })` | Any Standard Schema validator; shown with valibot |
| `StopRequested` | type | `standard` | `type StopRequested = { kind: 'StopRequested'; thread: ThreadRef; … }` or `z.output<typeof StopRequested>` | Inferred from the validator; or write the plain type and skip the schema |
| `ChatEvent` | const | `standard` | `const ChatEvent = z.discriminatedUnion('kind', [MessageCreated, ReactionAdded, ReactionRemoved, StopRequested])` | Any Standard Schema validator; shown with valibot |
| `ChatEvent` | type | `standard` | `type ChatEvent = MessageCreated \| ReactionAdded \| ReactionRemoved \| StopRequested`; handle with `switch (event.kind)` | Inferred from the validator; or write the plain type and skip the schema |
| `dedupeKey` | const | `out-of-scope` | `switch (e.kind)` returning one template string per case, e.g. ``case 'MessageCreated': return `message/${e.thread.platform}:${e.thread.id}/${e.message.id}` `` | Feed the key to `@better-effect/cache` `memo({ key })` or your idempotency store |

## You already have this

Four event shapes and a string template. The union type is the documentation.

**Covered by an open standard** (`standard`, 12)

- `ChatEvent.ThreadKind` → `const ThreadKind = z.enum(['channel', 'thread', 'direct'])`
- `ChatEvent.ThreadKind` (type) → `type ThreadKind = 'channel' | 'thread' | 'direct'`
- `ChatEvent.MessageCreated` → `const MessageCreated = z.object({ kind: z.literal('MessageCreated'), thread: ThreadRef, threadKind: ThreadKind, message: ChatMessage, raw: z.unknown() })`
- `ChatEvent.MessageCreated` (type) → `type MessageCreated = { kind: 'MessageCreated'; thread: ThreadRef; … }` or `z.output<typeof MessageCreated>`
- `ChatEvent.ReactionAdded` → `const ReactionAdded = z.object({ kind: z.literal('ReactionAdded'), thread: ThreadRef, messageId: z.string(), userId: z.string(), emoji: z.string(), raw: z.unknown() })`
- `ChatEvent.ReactionAdded` (type) → `type ReactionAdded = { kind: 'ReactionAdded'; thread: ThreadRef; … }` or `z.output<typeof ReactionAdded>`
- `ChatEvent.ReactionRemoved` → `const ReactionRemoved = z.object({ kind: z.literal('ReactionRemoved'), thread: ThreadRef, messageId: z.string(), userId: z.string(), emoji: z.string(), raw: z.unknown() })`
- `ChatEvent.ReactionRemoved` (type) → `type ReactionRemoved = { kind: 'ReactionRemoved'; thread: ThreadRef; … }` or `z.output<typeof ReactionRemoved>`
- `ChatEvent.StopRequested` → `const StopRequested = z.object({ kind: z.literal('StopRequested'), thread: ThreadRef, id: z.string(), userId: z.string(), messageIds: z.array(z.string()), raw: z.unknown() })`
- `ChatEvent.StopRequested` (type) → `type StopRequested = { kind: 'StopRequested'; thread: ThreadRef; … }` or `z.output<typeof StopRequested>`
- `ChatEvent.ChatEvent` → `const ChatEvent = z.discriminatedUnion('kind', [MessageCreated, ReactionAdded, ReactionRemoved, StopRequested])`
- `ChatEvent.ChatEvent` (type) → `type ChatEvent = MessageCreated | ReactionAdded | ReactionRemoved | StopRequested`; handle with `switch (event.kind)`

**Not ours to ship; write or use this instead** (`out-of-scope`, 1)

- `ChatEvent.dedupeKey` → `switch (e.kind)` returning one template string per case, e.g. ``case 'MessageCreated': return `message/${e.thread.platform}:${e.thread.id}/${e.message.id}` ``

## Use these instead

Webhook payloads, lovingly re-modelled. The platforms publish these types themselves.

- [valibot](https://www.npmjs.com/package/valibot): validate the normalised event at the webhook boundary. Fits because: Standard Schema v1, so `@better-effect/schema` `decode(ChatEvent)(body)` gives `Op<ChatEvent, ParseError>`.
- [@slack/types](https://www.npmjs.com/package/@slack/types): TypeScript types for Slack events and Block Kit. Fits because: types only, zero runtime.
- [discord-api-types](https://www.npmjs.com/package/discord-api-types): TypeScript types for Discord gateway and interaction payloads. Fits because: types only, zero runtime.

## Notes and gaps

- Decode once at the edge: `const event = await use(decode(ChatEvent)(await request.json()))`.
- Discriminant is `kind` for data unions; failures are told apart by the platform `name` field (DL-58).
- De-duplicating redeliveries is application state (a key-value store with a TTL); better-effect only supplies the key idea above.

---
<!-- file: api/packages/effect/chat/ChatHandler.md -->

# packages/effect/chat/ChatHandler → better-effect

Upstream purpose: The inbound side: a service the application provides with one function that receives each chat event, a layer that builds it from a callback (skipping the bot's own messages unless asked) and an error for an event that was not accepted.

Module disposition: not-needed → a plain function `handle(event): Op<void, NotAccepted, Deps>` called from the webhook route

Package fate: see package summary (`chat/index`)

## Exports (3)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `NotAccepted` | class | `out-of-scope` | `class NotAccepted extends NamedError('NotAccepted') {}` | App-defined; the webhook maps it to a non-2xx so the platform redelivers |
| `ChatHandler` | class | `not-needed` | `const handle = (event: ChatEvent) => op<{ errors: NotAccepted; deps: { chat: ChatPort } }>('handle')(async ({ use, deps }) => { … })` | No service tag for a callback (CC-03); pass the function to whatever receives webhooks |
| `layer` | const | `not-needed` | `if (event.kind === 'MessageCreated' && event.message.author.isSelf) return;` then `withSpan('chat.handle', handle(event))` | No layers (CC-08). The self-message filter is one `if`; the span is `@better-effect/opentelemetry` `withSpan` |

## You already have this

A service whose interface is one function, provided by a layer that takes that function. Or: the function.

**The concept is gone; write this instead** (`not-needed`, 2)

- `ChatHandler.ChatHandler` → `const handle = (event: ChatEvent) => op<{ errors: NotAccepted; deps: { chat: ChatPort } }>('handle')(async ({ use, deps }) => { … })`
- `ChatHandler.layer` → `if (event.kind === 'MessageCreated' && event.message.author.isSelf) return;` then `withSpan('chat.handle', handle(event))`

**Not ours to ship; write or use this instead** (`out-of-scope`, 1)

- `ChatHandler.NotAccepted` → `class NotAccepted extends NamedError('NotAccepted') {}`

## Use these instead

Inversion of control for a callback. The HTTP framework you already have calls functions too.

- [@slack/bolt](https://www.npmjs.com/package/@slack/bolt): receives Slack events and calls your listener. Fits because: inside the listener: `unwrap(await run(handle(event), deps))`.
- [chat](https://www.npmjs.com/package/chat): cross-platform event handlers (mentions, messages, reactions). Fits because: plain async callbacks; your ops run inside them unchanged.
- [discord-interactions](https://www.npmjs.com/package/discord-interactions): verifies and types Discord interaction webhooks. Fits because: small helpers for a fetch-style handler; no framework to adopt.

## Notes and gaps

- Webhook wiring belongs to the HTTP recipe the app already uses (the Hono recipe (`airlocks/hono.ts`), `-lambda`, `-workers`): the route validates the signature, decodes the event and runs `handle`.
- Per-event resources are `await using` inside the op (CC-05), so there is no separate scoped wrapper.

---
<!-- file: api/packages/effect/chat/ChatInteraction.md -->

# packages/effect/chat/ChatInteraction → better-effect

Upstream purpose: Interactive chat UI end to end: schemas for clicks, select changes, modal submits and slash commands; the replies a handler may give (acknowledge, open or close a modal, field errors, respond, defer); typed definitions of buttons, selects, modals and commands whose values round-trip through a schema; groups that register handlers; and a dispatcher that enforces the platform's reply deadline.

Module disposition: out-of-scope → the platform SDK's own interaction handling (action/command/view listeners) with handlers that run `Op`s; Standard Schema validators for element values

Package fate: see package summary (`chat/index`)

## Exports (78)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `ButtonClicked` | const | `standard` | `const ButtonClicked = z.object({ kind: z.literal('ButtonClicked'), id: z.string(), value: z.optional(z.string()), thread: ThreadRef, messageId: z.string(), userId: z.string() })` | Any Standard Schema validator; shown with valibot |
| `ButtonClicked` | type | `standard` | `type ButtonClicked = { kind: 'ButtonClicked'; … }` or `z.output<typeof ButtonClicked>` | Inferred from the validator; or write the plain type and skip the schema |
| `SelectChanged` | const | `standard` | `const SelectChanged = z.object({ kind: z.literal('SelectChanged'), id: z.string(), value: z.string(), thread: ThreadRef, messageId: z.string(), userId: z.string() })` | Any Standard Schema validator; shown with valibot |
| `SelectChanged` | type | `standard` | `type SelectChanged = { kind: 'SelectChanged'; … }` or `z.output<typeof SelectChanged>` | Inferred from the validator; or write the plain type and skip the schema |
| `ModalSubmitted` | const | `standard` | `const ModalSubmitted = z.object({ kind: z.literal('ModalSubmitted'), id: z.string(), values: z.record(z.string(), z.string()), thread: ThreadRef, userId: z.string() })` | Any Standard Schema validator; shown with valibot |
| `ModalSubmitted` | type | `standard` | `type ModalSubmitted = { kind: 'ModalSubmitted'; … }` or `z.output<typeof ModalSubmitted>` | Inferred from the validator; or write the plain type and skip the schema |
| `CommandInvoked` | const | `standard` | `const CommandInvoked = z.object({ kind: z.literal('CommandInvoked'), id: z.string(), text: z.string(), thread: ThreadRef, userId: z.string() })` | Any Standard Schema validator; shown with valibot |
| `CommandInvoked` | type | `standard` | `type CommandInvoked = { kind: 'CommandInvoked'; … }` or `z.output<typeof CommandInvoked>` | Inferred from the validator; or write the plain type and skip the schema |
| `Interaction` | const | `standard` | `const Interaction = z.discriminatedUnion('kind', [ButtonClicked, SelectChanged, ModalSubmitted, CommandInvoked])` | Any Standard Schema validator; shown with valibot |
| `Interaction` | type | `standard` | `type Interaction = ButtonClicked \| SelectChanged \| ModalSubmitted \| CommandInvoked` | Inferred from the validator; or write the plain type and skip the schema |
| `Ack` | const | `standard` | `const Ack = z.object({ kind: z.literal('Ack') })` | Any Standard Schema validator; shown with valibot |
| `Ack` | type | `standard` | `type Ack = { kind: 'Ack' }` or `z.output<typeof Ack>` | Inferred from the validator; or write the plain type and skip the schema |
| `OpenModal` | const | `standard` | `const OpenModal = z.object({ kind: z.literal('OpenModal'), modal: Modal })` | Any Standard Schema validator; shown with valibot |
| `OpenModal` | type | `standard` | `type OpenModal = { kind: 'OpenModal'; … }` or `z.output<typeof OpenModal>` | Inferred from the validator; or write the plain type and skip the schema |
| `Close` | const | `standard` | `const Close = z.object({ kind: z.literal('Close') })` | Any Standard Schema validator; shown with valibot |
| `Close` | type | `standard` | `type Close = { kind: 'Close' }` or `z.output<typeof Close>` | Inferred from the validator; or write the plain type and skip the schema |
| `Errors` | const | `standard` | `const Errors = z.object({ kind: z.literal('Errors'), errors: z.record(z.string(), z.string()) })` | Any Standard Schema validator; shown with valibot |
| `Errors` | type | `standard` | `type Errors = { kind: 'Errors'; … }` or `z.output<typeof Errors>` | Inferred from the validator; or write the plain type and skip the schema |
| `ClickReply` | type | `platform` | `type ClickReply = { kind: 'Ack' } \| { kind: 'OpenModal'; modal: Modal }` | A union type |
| `SubmitReply` | type | `platform` | `type SubmitReply = { kind: 'Close' } \| { kind: 'Errors'; errors: Record<string, string> }` | A union type |
| `Visibility` | const | `standard` | `const Visibility = z.enum(['ephemeral', 'public'])` | Any Standard Schema validator; shown with valibot |
| `Visibility` | type | `standard` | `type Visibility = 'ephemeral' \| 'public'` | Inferred from the validator; or write the plain type and skip the schema |
| `Respond` | const | `standard` | `const Respond = z.object({ kind: z.literal('Respond'), markdown: z.string(), visibility: Visibility })` | Any Standard Schema validator; shown with valibot |
| `Respond` | type | `standard` | `type Respond = { kind: 'Respond'; … }` or `z.output<typeof Respond>` | Inferred from the validator; or write the plain type and skip the schema |
| `Defer` | const | `standard` | `const Defer = z.object({ kind: z.literal('Defer'), command: CommandInvoked, visibility: Visibility })` | Any Standard Schema validator; shown with valibot |
| `Defer` | type | `standard` | `type Defer = { kind: 'Defer'; … }` or `z.output<typeof Defer>` | Inferred from the validator; or write the plain type and skip the schema |
| `CommandReply` | type | `platform` | `type CommandReply = { kind: 'Ack' } \| Respond \| OpenModal \| Defer` | A union type |
| `Late` | const | `standard` | `const Late = z.object({ kind: z.literal('Late') })` | Any Standard Schema validator; shown with valibot |
| `Late` | type | `standard` | `type Late = { kind: 'Late' }` or `z.output<typeof Late>` | Inferred from the validator; or write the plain type and skip the schema |
| `FieldErrors` | interface | `platform` | `type FieldErrors<F extends string> = { kind: 'Errors'; errors: Partial<Record<F, string>> }` | The field names live in the `Record` key, no phantom property |
| `ack` | const | `platform` | `{ kind: 'Ack' } as const` | An object literal |
| `close` | const | `platform` | `{ kind: 'Close' } as const` | An object literal |
| `errors` | const | `platform` | `{ kind: 'Errors', errors: { email: 'Not a valid address' } } satisfies FieldErrors<'email' \| 'name'>` | `satisfies` checks the field names |
| `respond` | const | `platform` | `{ kind: 'Respond', markdown: 'Done', visibility: 'ephemeral' } satisfies Respond` | An object literal; write the default visibility yourself |
| `defer` | const | `platform` | `{ kind: 'Defer', command, visibility: 'ephemeral' } satisfies Defer` | An object literal |
| `Click` | interface | `out-of-scope` | `type Click<V> = { id: string; value: V; thread: ThreadRef; messageId: string; userId: string; raw: unknown }` | Plain generic type owned by the app |
| `Selected` | interface | `out-of-scope` | `type Selected<V> = Click<V>` | Same shape as a click with a decoded value |
| `Submit` | interface | `out-of-scope` | `type Submit<M, V> = { id: string; metadata: M; values: V; thread: ThreadRef; messageId?: string; userId: string; raw: unknown }` | Plain generic type owned by the app |
| `TypeId` | const | `not-needed` | Nothing; a definition is recognised by its `kind` field | No runtime type ids in better-effect |
| `ValueSchema` | type | `standard` | `StandardSchemaV1<string, V>` from `@standard-schema/spec` | Any validator whose input is the string the element carries |
| `encodeValue` | const | `platform` | `JSON.stringify(value)` | Element payloads are strings; keep them small (platform limits) |
| `decodeValue` | const | `package` | `@better-effect/schema`: `const r = await run(decode(Value)(JSON.parse(raw)), {}); const value = r.kind === 'ok' ? r.value : undefined` | `decode` gives `Op<A, ParseError>`; a bad payload is a typed failure, not an Option. Encode direction: see Q-C08-11 |
| `Button` | interface | `out-of-scope` | `const approve = { id: 'approve', label: 'Approve', style: 'primary', value: z.object({ requestId: z.string() }) } as const` | A definition is a `const` object; the SDK's builder turns it into platform JSON |
| `Button` | namespace | `not-needed` | `{ ...approve, label: 'Approve all' }` | Overrides are object spread |
| `button` | const | `out-of-scope` | `const toElement = (d: typeof approve, value: { requestId: string }) => ({ kind: 'Button', id: d.id, label: d.label, value: JSON.stringify(value) })` | Or the platform builder, e.g. a button builder from the Discord or Slack SDK |
| `Select` | interface | `out-of-scope` | `const pickEnv = { id: 'pick-env', placeholder: 'Environment' } as const` | Options are passed when the message is posted |
| `select` | const | `out-of-scope` | `{ kind: 'Select', id: pickEnv.id, options: envs.map((e) => ({ label: e.name, value: e.id })) }` | An object literal at the post call |
| `TextInput` | interface | `out-of-scope` | `{ kind: 'TextInput', id: 'reason', label: 'Reason', multiline: true, maxLength: 500 }` | Plain data; see `ChatUi.TextInput` |
| `textInput` | const | `platform` | `{ kind: 'TextInput', id: 'reason', label: 'Reason' } as const` | An object literal |
| `Choice` | interface | `out-of-scope` | `{ kind: 'SelectInput', id: 'size', label: 'Size', options: [{ label: 'Small', value: 's' }, { label: 'Large', value: 'l' }] } as const` | `as const` keeps the option values as literal types |
| `choice` | const | `platform` | The same `as const` object literal | An object literal |
| `SelectInput` | interface | `out-of-scope` | `{ kind: 'SelectInput', id: 'owner', label: 'Owner', options: users.map(toOption) }` | Options computed when the modal opens |
| `selectInput` | const | `platform` | The object literal above, built where the modal is opened | An object literal |
| `Text` | interface | `out-of-scope` | `{ kind: 'Text', text: 'This cannot be undone.' }` | Plain data |
| `text` | const | `platform` | `{ kind: 'Text', text: 'This cannot be undone.' } as const` | An object literal |
| `Field` | type | `platform` | `type Field = TextInput \| SelectInput \| Text` | A union type |
| `Fields` | interface | `platform` | `Record<string, Field>` | Built-in utility type |
| `FieldValue` | type | `not-needed` | Validate the submitted values instead: `const Values = z.object({ reason: z.string(), size: z.enum(['s', 'l']) })` | Computes a field's decoded value type. Handler and value types are written out or read off a `satisfies` check; no inference helpers in public API (DL-02, CC-09) |
| `Values` | type | `not-needed` | `type Values = z.output<typeof Values>` from the validator above | Computes the object of all submitted values. Handler and value types are written out or read off a `satisfies` check; no inference helpers in public API (DL-02, CC-09) |
| `SelectOptions` | type | `not-needed` | `openModal({ owner: users.map(toOption) })`: a normal function parameter type you write | Computes which fields need options at open time. Handler and value types are written out or read off a `satisfies` check; no inference helpers in public API (DL-02, CC-09) |
| `OpenOptions` | type | `not-needed` | `const openDeploy = (a: { requestId: string; owners: Option[] }): Modal => ({ … })` | Computes the argument of `open`. Handler and value types are written out or read off a `satisfies` check; no inference helpers in public API (DL-02, CC-09) |
| `Modal` | interface | `out-of-scope` | `const deployModal = (a: { requestId: string }): Modal => ({ kind: 'Modal', id: 'deploy', title: 'Deploy', metadata: JSON.stringify(a), elements: [ … ] })` | A modal definition is a function that returns the modal data |
| `modal` | const | `out-of-scope` | The function above; open it with the SDK call, e.g. `await use(deps.chat.openModal(triggerId, deployModal({ requestId })))` | Opening a modal is a port method over the platform's views/modals API |
| `Command` | interface | `out-of-scope` | `const deploy = { id: 'deploy', description: 'Deploy a service', argument: { name: 'service', description: 'Service name', required: true } } as const` | Registered with the platform by its own tooling (manifest or command registration API) |
| `command` | const | `platform` | The `as const` object literal above | An object literal |
| `Definition` | type | `platform` | `type Definition = typeof approve \| typeof pickEnv \| typeof deploy` | A union of your own definitions, if you need one at all |
| `HandlerFor` | type | `not-needed` | `(click: Click<{ requestId: string }>) => Op<ClickReply, never, { chat: ChatPort }>` | Computes the handler signature for a definition. Handler and value types are written out or read off a `satisfies` check; no inference helpers in public API (DL-02, CC-09) |
| `HandlersFrom` | type | `not-needed` | `const handlers = { approve: onApprove, deploy: onDeploy } satisfies Record<Definition['id'], unknown>` | Computes a handler map from a group. Handler and value types are written out or read off a `satisfies` check; no inference helpers in public API (DL-02, CC-09) |
| `HandlersServices` | type | `not-needed` | Declare it: `op<{ deps: { chat: ChatPort; db: Db } }>()` | Collects the services all handlers need. Handler and value types are written out or read off a `satisfies` check; no inference helpers in public API (DL-02, CC-09) |
| `Group` | interface | `not-needed` | `const handlers = { approve: onApprove, 'pick-env': onPickEnv, deploy: onDeploy }` | A group of handlers is an object keyed by id; merging groups is spread |
| `Group` | namespace | `not-needed` | `keyof typeof handlers` | Built-in type operators |
| `group` | const | `not-needed` | `{ ...deployHandlers, ...adminHandlers }` | Object spread |
| `Handler` | class | `out-of-scope` | The SDK's dispatcher: e.g. `app.action('approve', async ({ ack, body }) => { await ack(); unwrap(await run(onApprove(toClick(body)), deps)) })` | The platform SDK already routes interactions by id and exposes the acknowledgement call |
| `handle` | const | `out-of-scope` | `const reply = await Promise.race([work, sleep(2500).then(() => ({ kind: 'Late' } as const))]); ctx.waitUntil(work)` | Answer within the platform deadline, let the work finish afterwards. On Workers and Lambda the tail is `waitUntil`; elsewhere this is the detached-work question Q-C08-04 |
| `Registered` | interface | `not-needed` | One entry of the handlers object: `handlers[id]` | No registry record type |
| `Registry` | class | `not-needed` | `const handler = handlers[event.id as keyof typeof handlers]` | No service tags (CC-03); a property lookup |
| `Unhandled` | type | `out-of-scope` | `type Unhandled = { reason: 'UnknownId' \| 'InvalidValue' } \| { reason: 'ReplyRefused'; error: ChatFailure }` | Report it through your logger or `trace.getActiveSpan()?.addEvent('chat.unhandled', { reason })` |
| `layer` | const | `not-needed` | `wire({ interactions: ({ chat, db }: { chat: ChatPort; db: Db }) => bindHandlers(handlers, { chat, db }) })` | No layers (CC-08); binding handlers to deps is a function call in the composition root |

## You already have this

A form library, a command router and a deadline scheduler, all for buttons in a chat window. The platform SDKs dispatch by id already.

**Already in the language or runtime** (`platform`, 18)

- `ChatInteraction.ClickReply` (type) → `type ClickReply = { kind: 'Ack' } | { kind: 'OpenModal'; modal: Modal }`
- `ChatInteraction.SubmitReply` (type) → `type SubmitReply = { kind: 'Close' } | { kind: 'Errors'; errors: Record<string, string> }`
- `ChatInteraction.CommandReply` (type) → `type CommandReply = { kind: 'Ack' } | Respond | OpenModal | Defer`
- `ChatInteraction.FieldErrors` (interface) → `type FieldErrors<F extends string> = { kind: 'Errors'; errors: Partial<Record<F, string>> }`
- `ChatInteraction.ack` → `{ kind: 'Ack' } as const`
- `ChatInteraction.close` → `{ kind: 'Close' } as const`
- `ChatInteraction.errors` → `{ kind: 'Errors', errors: { email: 'Not a valid address' } } satisfies FieldErrors<'email' | 'name'>`
- `ChatInteraction.respond` → `{ kind: 'Respond', markdown: 'Done', visibility: 'ephemeral' } satisfies Respond`
- `ChatInteraction.defer` → `{ kind: 'Defer', command, visibility: 'ephemeral' } satisfies Defer`
- `ChatInteraction.encodeValue` → `JSON.stringify(value)`
- `ChatInteraction.textInput` → `{ kind: 'TextInput', id: 'reason', label: 'Reason' } as const`
- `ChatInteraction.choice` → The same `as const` object literal
- `ChatInteraction.selectInput` → The object literal above, built where the modal is opened
- `ChatInteraction.text` → `{ kind: 'Text', text: 'This cannot be undone.' } as const`
- `ChatInteraction.Field` (type) → `type Field = TextInput | SelectInput | Text`
- `ChatInteraction.Fields` (interface) → `Record<string, Field>`
- `ChatInteraction.command` → The `as const` object literal above
- `ChatInteraction.Definition` (type) → `type Definition = typeof approve | typeof pickEnv | typeof deploy`

**Covered by an open standard** (`standard`, 27)

- `ChatInteraction.ButtonClicked` → `const ButtonClicked = z.object({ kind: z.literal('ButtonClicked'), id: z.string(), value: z.optional(z.string()), thread: ThreadRef, messageId: z.string(), userId: z.string() })`
- `ChatInteraction.ButtonClicked` (type) → `type ButtonClicked = { kind: 'ButtonClicked'; … }` or `z.output<typeof ButtonClicked>`
- `ChatInteraction.SelectChanged` → `const SelectChanged = z.object({ kind: z.literal('SelectChanged'), id: z.string(), value: z.string(), thread: ThreadRef, messageId: z.string(), userId: z.string() })`
- `ChatInteraction.SelectChanged` (type) → `type SelectChanged = { kind: 'SelectChanged'; … }` or `z.output<typeof SelectChanged>`
- `ChatInteraction.ModalSubmitted` → `const ModalSubmitted = z.object({ kind: z.literal('ModalSubmitted'), id: z.string(), values: z.record(z.string(), z.string()), thread: ThreadRef, userId: z.string() })`
- `ChatInteraction.ModalSubmitted` (type) → `type ModalSubmitted = { kind: 'ModalSubmitted'; … }` or `z.output<typeof ModalSubmitted>`
- `ChatInteraction.CommandInvoked` → `const CommandInvoked = z.object({ kind: z.literal('CommandInvoked'), id: z.string(), text: z.string(), thread: ThreadRef, userId: z.string() })`
- `ChatInteraction.CommandInvoked` (type) → `type CommandInvoked = { kind: 'CommandInvoked'; … }` or `z.output<typeof CommandInvoked>`
- `ChatInteraction.Interaction` → `const Interaction = z.discriminatedUnion('kind', [ButtonClicked, SelectChanged, ModalSubmitted, CommandInvoked])`
- `ChatInteraction.Interaction` (type) → `type Interaction = ButtonClicked | SelectChanged | ModalSubmitted | CommandInvoked`
- `ChatInteraction.Ack` → `const Ack = z.object({ kind: z.literal('Ack') })`
- `ChatInteraction.Ack` (type) → `type Ack = { kind: 'Ack' }` or `z.output<typeof Ack>`
- `ChatInteraction.OpenModal` → `const OpenModal = z.object({ kind: z.literal('OpenModal'), modal: Modal })`
- `ChatInteraction.OpenModal` (type) → `type OpenModal = { kind: 'OpenModal'; … }` or `z.output<typeof OpenModal>`
- `ChatInteraction.Close` → `const Close = z.object({ kind: z.literal('Close') })`
- `ChatInteraction.Close` (type) → `type Close = { kind: 'Close' }` or `z.output<typeof Close>`
- `ChatInteraction.Errors` → `const Errors = z.object({ kind: z.literal('Errors'), errors: z.record(z.string(), z.string()) })`
- `ChatInteraction.Errors` (type) → `type Errors = { kind: 'Errors'; … }` or `z.output<typeof Errors>`
- `ChatInteraction.Visibility` → `const Visibility = z.enum(['ephemeral', 'public'])`
- `ChatInteraction.Visibility` (type) → `type Visibility = 'ephemeral' | 'public'`
- `ChatInteraction.Respond` → `const Respond = z.object({ kind: z.literal('Respond'), markdown: z.string(), visibility: Visibility })`
- `ChatInteraction.Respond` (type) → `type Respond = { kind: 'Respond'; … }` or `z.output<typeof Respond>`
- `ChatInteraction.Defer` → `const Defer = z.object({ kind: z.literal('Defer'), command: CommandInvoked, visibility: Visibility })`
- `ChatInteraction.Defer` (type) → `type Defer = { kind: 'Defer'; … }` or `z.output<typeof Defer>`
- `ChatInteraction.Late` → `const Late = z.object({ kind: z.literal('Late') })`
- `ChatInteraction.Late` (type) → `type Late = { kind: 'Late' }` or `z.output<typeof Late>`
- `ChatInteraction.ValueSchema` (type) → `StandardSchemaV1<string, V>` from `@standard-schema/spec`

**The concept is gone; write this instead** (`not-needed`, 15)

- `ChatInteraction.TypeId` → Nothing; a definition is recognised by its `kind` field
- `ChatInteraction.Button` (namespace) → `{ ...approve, label: 'Approve all' }`
- `ChatInteraction.FieldValue` (type) → Validate the submitted values instead: `const Values = z.object({ reason: z.string(), size: z.enum(['s', 'l']) })`
- `ChatInteraction.Values` (type) → `type Values = z.output<typeof Values>` from the validator above
- `ChatInteraction.SelectOptions` (type) → `openModal({ owner: users.map(toOption) })`: a normal function parameter type you write
- `ChatInteraction.OpenOptions` (type) → `const openDeploy = (a: { requestId: string; owners: Option[] }): Modal => ({ … })`
- `ChatInteraction.HandlerFor` (type) → `(click: Click<{ requestId: string }>) => Op<ClickReply, never, { chat: ChatPort }>`
- `ChatInteraction.HandlersFrom` (type) → `const handlers = { approve: onApprove, deploy: onDeploy } satisfies Record<Definition['id'], unknown>`
- `ChatInteraction.HandlersServices` (type) → Declare it: `op<{ deps: { chat: ChatPort; db: Db } }>()`
- `ChatInteraction.Group` (interface) → `const handlers = { approve: onApprove, 'pick-env': onPickEnv, deploy: onDeploy }`
- `ChatInteraction.Group` (namespace) → `keyof typeof handlers`
- `ChatInteraction.group` → `{ ...deployHandlers, ...adminHandlers }`
- `ChatInteraction.Registered` (interface) → One entry of the handlers object: `handlers[id]`
- `ChatInteraction.Registry` → `const handler = handlers[event.id as keyof typeof handlers]`
- `ChatInteraction.layer` → `wire({ interactions: ({ chat, db }: { chat: ChatPort; db: Db }) => bindHandlers(handlers, { chat, db }) })`

**Not ours to ship; write or use this instead** (`out-of-scope`, 17)

- `ChatInteraction.Click` (interface) → `type Click<V> = { id: string; value: V; thread: ThreadRef; messageId: string; userId: string; raw: unknown }`
- `ChatInteraction.Selected` (interface) → `type Selected<V> = Click<V>`
- `ChatInteraction.Submit` (interface) → `type Submit<M, V> = { id: string; metadata: M; values: V; thread: ThreadRef; messageId?: string; userId: string; raw: unknown }`
- `ChatInteraction.Button` (interface) → `const approve = { id: 'approve', label: 'Approve', style: 'primary', value: z.object({ requestId: z.string() }) } as const`
- `ChatInteraction.button` → `const toElement = (d: typeof approve, value: { requestId: string }) => ({ kind: 'Button', id: d.id, label: d.label, value: JSON.stringify(value) })`
- `ChatInteraction.Select` (interface) → `const pickEnv = { id: 'pick-env', placeholder: 'Environment' } as const`
- `ChatInteraction.select` → `{ kind: 'Select', id: pickEnv.id, options: envs.map((e) => ({ label: e.name, value: e.id })) }`
- `ChatInteraction.TextInput` (interface) → `{ kind: 'TextInput', id: 'reason', label: 'Reason', multiline: true, maxLength: 500 }`
- `ChatInteraction.Choice` (interface) → `{ kind: 'SelectInput', id: 'size', label: 'Size', options: [{ label: 'Small', value: 's' }, { label: 'Large', value: 'l' }] } as const`
- `ChatInteraction.SelectInput` (interface) → `{ kind: 'SelectInput', id: 'owner', label: 'Owner', options: users.map(toOption) }`
- `ChatInteraction.Text` (interface) → `{ kind: 'Text', text: 'This cannot be undone.' }`
- `ChatInteraction.Modal` (interface) → `const deployModal = (a: { requestId: string }): Modal => ({ kind: 'Modal', id: 'deploy', title: 'Deploy', metadata: JSON.stringify(a), elements: [ … ] })`
- `ChatInteraction.modal` → The function above; open it with the SDK call, e.g. `await use(deps.chat.openModal(triggerId, deployModal({ requestId })))`
- `ChatInteraction.Command` (interface) → `const deploy = { id: 'deploy', description: 'Deploy a service', argument: { name: 'service', description: 'Service name', required: true } } as const`
- `ChatInteraction.Handler` → The SDK's dispatcher: e.g. `app.action('approve', async ({ ack, body }) => { await ack(); unwrap(await run(onApprove(toClick(body)), deps)) })`
- `ChatInteraction.handle` → `const reply = await Promise.race([work, sleep(2500).then(() => ({ kind: 'Late' } as const))]); ctx.waitUntil(work)`
- `ChatInteraction.Unhandled` (type) → `type Unhandled = { reason: 'UnknownId' | 'InvalidValue' } | { reason: 'ReplyRefused'; error: ChatFailure }`

**Provided by better-effect** (1)

- `ChatInteraction.decodeValue` → `@better-effect/schema`: `const r = await run(decode(Value)(JSON.parse(raw)), {}); const value = r.kind === 'ok' ? r.value : undefined` (`package`)

## Use these instead

A typed UI kit for chat buttons, shipped next to `Array.map`. The vendors have builders, and they track the vendors' API.

- [@slack/bolt](https://www.npmjs.com/package/@slack/bolt): Slack actions, views (modals) and slash commands with `ack()` built in. Fits because: async listeners; the three-second rule is handled by calling `ack()` first.
- [@discordjs/builders](https://www.npmjs.com/package/@discordjs/builders): builders for Discord buttons, selects, modals and slash commands. Fits because: pure data builders that output API JSON; usable from any runtime.
- [valibot](https://www.npmjs.com/package/valibot): validate the string a button or modal carries back. Fits because: Standard Schema v1, so `decode(schema)` turns a bad payload into a typed `ParseError`.

## Notes and gaps

- The deadline rule is the only genuinely runtime-shaped part: reply before the platform's limit and keep working. With no fibers (DL-01) this is `Promise.race` plus the host's `waitUntil`; where no host hook exists it falls under the existing question Q-C08-04 (detached work). No new question is raised here.
- Typed round-trip of element values is two lines: `JSON.stringify` when building, `decode(schema)(JSON.parse(raw))` when handling.
- Twelve upstream exports are type-level helpers that compute handler and value types from definitions; with declared specs (DL-02) and the depth limit of CC-09 they have no counterpart.

---
<!-- file: api/packages/effect/chat/ChatMarkdown.md -->

# packages/effect/chat/ChatMarkdown → better-effect

Upstream purpose: Posts Markdown of any length by splitting it into as many messages as the platform's limits require (keeping code fences intact, optionally overflowing into a file), and writes a stream of text deltas as one growing reply using native streaming or throttled edits; a typed error reports what was posted and what remains.

Module disposition: out-of-scope → an app helper that loops over chunks and calls the chat port; `@better-effect/stream` `throttle` for the streaming edits

Package fate: see package summary (`chat/index`)

## Exports (6)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Part` | interface | `out-of-scope` | `type Part = { messageId: string; timestamp: Date; markdown: string; via: 'post' \| 'edit' \| 'native' }` | Plain type owned by the app |
| `Result` | interface | `out-of-scope` | `type Delivered = { parts: Part[]; stopped: boolean }` | Not named `Result`: that name is `@better-effect/core`'s `Result<A, E>` |
| `ChatMarkdownError` | class | `out-of-scope` | `class PartialPost extends NamedError('PartialPost')<{ posted: Part[]; remaining: string; cause: ChatFailure \| { name: 'Overflow' } }> {}` | App-defined `NamedError`; carries what was delivered so the caller can resume or compensate (`settle`, CC-01) |
| `Options` | interface | `out-of-scope` | `type PostOptions = { replyTo?: ReplyTo; maxParts?: number; minWriteIntervalMs?: number; onPart?: (p: Part) => void }` | Plain options type; durations in milliseconds |
| `post` | const | `out-of-scope` | `for (const chunk of splitMarkdown(markdown, limits.messageLength)) parts.push(await use(deps.chat.post(thread, { markdown: chunk })))` | `splitMarkdown` is yours or a Markdown tokenizer's; split at block boundaries so fences stay whole |
| `stream` | const | `out-of-scope` | `for await (const text of throttle(accumulate(deltas), limits.minWriteIntervalMs, { signal })) await use(deps.chat.edit(thread, id, { markdown: text }))` | `throttle` is the `@better-effect/stream` operator (N-C08-05); LLM deltas arrive as an `AsyncIterable<string>`; cancel with the op's `signal` |

## You already have this

Fourteen hundred lines to post a long message. It is a real problem; it is just not an effect system's problem.

**Not ours to ship; write or use this instead** (`out-of-scope`, 6)

- `ChatMarkdown.Part` (interface) → `type Part = { messageId: string; timestamp: Date; markdown: string; via: 'post' | 'edit' | 'native' }`
- `ChatMarkdown.Result` (interface) → `type Delivered = { parts: Part[]; stopped: boolean }`
- `ChatMarkdown.ChatMarkdownError` → `class PartialPost extends NamedError('PartialPost')<{ posted: Part[]; remaining: string; cause: ChatFailure | { name: 'Overflow' } }> {}`
- `ChatMarkdown.Options` (interface) → `type PostOptions = { replyTo?: ReplyTo; maxParts?: number; minWriteIntervalMs?: number; onPart?: (p: Part) => void }`
- `ChatMarkdown.post` → `for (const chunk of splitMarkdown(markdown, limits.messageLength)) parts.push(await use(deps.chat.post(thread, { markdown: chunk })))`
- `ChatMarkdown.stream` → `for await (const text of throttle(accumulate(deltas), limits.minWriteIntervalMs, { signal })) await use(deps.chat.edit(thread, id, { markdown: text }))`

## Use these instead

Chunking Markdown: where every abstraction eventually meets a 4000-character limit.

- [marked](https://www.npmjs.com/package/marked): tokenise Markdown into blocks so you can split between them. Fits because: pure synchronous lexer; no I/O, runs everywhere.
- [mdast-util-from-markdown](https://www.npmjs.com/package/mdast-util-from-markdown): parse Markdown into a syntax tree with positions for exact, fence-safe splitting. Fits because: small, standards-based (mdast), tree-shakeable.
- [slackify-markdown](https://www.npmjs.com/package/slackify-markdown): convert standard Markdown to Slack's dialect. Fits because: a single pure function.

## Notes and gaps

- The partial-failure contract (what was posted, what remains, whether the last write is uncertain) is worth keeping in the app helper; it maps to one tagged failure and to `settle` for compensation (PT-22).
- Streaming a reply uses only existing pieces: an `AsyncIterable<string>`, `@better-effect/stream` `throttle`, the ambient `signal` and the port's `edit`.
- Platform-native streaming is an optional port method (see `ChatAdapter.NativeStream`).

---
<!-- file: api/packages/effect/chat/ChatMessage.md -->

# packages/effect/chat/ChatMessage → better-effect

Upstream purpose: The normalised shape of a message read from any chat platform (author, text, mentions with positions, attachments, the message it replies to, timestamp, raw payload) as schemas and types, plus two predicates about the bot itself.

Module disposition: standard → a Standard Schema validator for the normalised message and its inferred type; two one-line expressions for the predicates

Package fate: see package summary (`chat/index`)

## Exports (12)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Author` | const | `standard` | `const Author = z.object({ id: z.string(), name: z.optional(z.string()), isBot: z.boolean(), isSelf: z.boolean() })` | Any Standard Schema validator; shown with valibot |
| `Author` | type | `standard` | `type Author = z.output<typeof Author>` | Inferred from the validator; or write the plain type and skip the schema |
| `Mention` | const | `standard` | `const Mention = z.object({ kind: z.enum(['user', 'role', 'channel', 'broadcast']), id: z.string(), start: z.number(), end: z.number(), isSelf: z.boolean() })` | Any Standard Schema validator; shown with valibot |
| `Mention` | type | `standard` | `type Mention = z.output<typeof Mention>` | Inferred from the validator; or write the plain type and skip the schema |
| `Attachment` | const | `standard` | `const Attachment = z.object({ id: z.string(), name: z.optional(z.string()), contentType: z.optional(z.string()), size: z.optional(z.number()) })` | Any Standard Schema validator; shown with valibot |
| `Attachment` | type | `standard` | `type Attachment = z.output<typeof Attachment>` | Inferred from the validator; or write the plain type and skip the schema |
| `ReplyTo` | const | `standard` | `const ReplyTo = z.object({ messageId: z.string(), authorId: z.optional(z.string()), isSelf: z.optional(z.boolean()) })` | Any Standard Schema validator; shown with valibot |
| `ReplyTo` | type | `standard` | `type ReplyTo = z.output<typeof ReplyTo>` | Inferred from the validator; or write the plain type and skip the schema |
| `ChatMessage` | const | `standard` | `const ChatMessage = z.object({ id: z.string(), thread: ThreadRef, author: Author, text: z.string(), mentions: z.array(Mention), replyTo: z.optional(ReplyTo), attachments: z.array(Attachment), timestamp: z.date(), raw: z.unknown() })` | Any Standard Schema validator; shown with valibot |
| `ChatMessage` | type | `standard` | `type ChatMessage = z.output<typeof ChatMessage>` | Inferred from the validator; or write the plain type and skip the schema |
| `mentionsSelf` | const | `platform` | `message.mentions.some((m) => m.isSelf)` | `Array.prototype.some` |
| `repliesToSelf` | const | `platform` | `message.replyTo?.isSelf === true` | Optional chaining |

## You already have this

A message has an author, some text and a timestamp. Now it has five schemas as well.

**Already in the language or runtime** (`platform`, 2)

- `ChatMessage.mentionsSelf` → `message.mentions.some((m) => m.isSelf)`
- `ChatMessage.repliesToSelf` → `message.replyTo?.isSelf === true`

**Covered by an open standard** (`standard`, 10)

- `ChatMessage.Author` → `const Author = z.object({ id: z.string(), name: z.optional(z.string()), isBot: z.boolean(), isSelf: z.boolean() })`
- `ChatMessage.Author` (type) → `type Author = z.output<typeof Author>`
- `ChatMessage.Mention` → `const Mention = z.object({ kind: z.enum(['user', 'role', 'channel', 'broadcast']), id: z.string(), start: z.number(), end: z.number(), isSelf: z.boolean() })`
- `ChatMessage.Mention` (type) → `type Mention = z.output<typeof Mention>`
- `ChatMessage.Attachment` → `const Attachment = z.object({ id: z.string(), name: z.optional(z.string()), contentType: z.optional(z.string()), size: z.optional(z.number()) })`
- `ChatMessage.Attachment` (type) → `type Attachment = z.output<typeof Attachment>`
- `ChatMessage.ReplyTo` → `const ReplyTo = z.object({ messageId: z.string(), authorId: z.optional(z.string()), isSelf: z.optional(z.boolean()) })`
- `ChatMessage.ReplyTo` (type) → `type ReplyTo = z.output<typeof ReplyTo>`
- `ChatMessage.ChatMessage` → `const ChatMessage = z.object({ id: z.string(), thread: ThreadRef, author: Author, text: z.string(), mentions: z.array(Mention), replyTo: z.optional(ReplyTo), attachments: z.array(Attachment), timestamp: z.date(), raw: z.unknown() })`
- `ChatMessage.ChatMessage` (type) → `type ChatMessage = z.output<typeof ChatMessage>`

## Use these instead

`mentionsSelf(message)`. For when `.some()` needed a brand name.

- [valibot](https://www.npmjs.com/package/valibot): schema for the normalised message. Fits because: Standard Schema v1; works with `@better-effect/schema` `decode`.
- [zod](https://www.npmjs.com/package/zod): the same, if the codebase already uses it. Fits because: Standard Schema v1 since v3.24; nothing better-effect-specific to learn.
- [@slack/types](https://www.npmjs.com/package/@slack/types): the raw Slack message types you normalise from. Fits because: types only.

## Notes and gaps

- A schema is only needed where a message crosses a trust boundary (webhook body, queue). Inside the app the plain type is enough.
- Timestamps are `Date` (or epoch milliseconds in JSON); Temporal is never a runtime dependency of a `@better-effect/*` package (C-03).

---
<!-- file: api/packages/effect/chat/ChatTest.md -->

# packages/effect/chat/ChatTest → better-effect

Upstream purpose: A complete in-memory chat for tests: a fake recipe with a control service to create threads, simulate user posts, clicks, commands and modal submits, inject failures and inspect recorded calls; plus invariant checks for messages, events and interactions and a conformance suite every real recipe is expected to pass.

Module disposition: package → `@better-effect/test` `fakeDeps({ chat: fakeChat() })` with a hand-written in-memory `ChatPort`; assertions with the test runner; contract tests as a shared function

Package fate: see package summary (`chat/index`)

## Exports (12)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `ParseMention` | type | `platform` | `type ParseMention = (slice: string) => { kind: Mention['kind']; id: string } \| undefined` | A function type; `undefined` instead of Option |
| `Call` | interface | `out-of-scope` | `type Call = { op: keyof ChatPort; thread: ThreadRef; markdown?: string; outcome: 'ok' \| ChatFailure['name'] }`; the fake does `calls.push(…)` | The recorded-calls log is an array on the fake |
| `NoSuchElement` | class | `out-of-scope` | ``assert.ok(message.actions.some((a) => a.id === id), `no element ${id}`)`` from `node:assert/strict` | A test helper throws; a typed failure is unnecessary in test code |
| `ChatTest` | class | `package` | `const chat = fakeChat(); const deps = fakeDeps({ chat }); await run(handle(chat.userPosts(thread, 'hi')), deps); assert.equal(chat.calls.length, 1)` | `fakeChat()` is ~50 lines the app owns: an in-memory `ChatPort` plus `userPosts`, `click`, `failNext`, `calls`. `fakeDeps` is `@better-effect/test` |
| `layer` | const | `not-needed` | `fakeDeps({ chat: fakeChat({ platform: 'test', limits: { messageLength: 40 } }) })` | No layers (CC-08); the fake is passed as deps |
| `ConformanceFailure` | class | `platform` | `assert.equal(actual, expected, rule)` (throws `AssertionError` with expected and actual) | `node:assert/strict` or the runner's `expect` |
| `sameMessage` | const | `platform` | `isDeepStrictEqual(pick(a), pick(b))` from `node:util`, where `pick` keeps id, thread, author, text, mentions, replyTo, timestamp | Or `assert.deepStrictEqual` directly |
| `checkMessage` | const | `standard` | `const r = await ChatMessage['~standard'].validate(message); assert.ok(!r.issues)` plus a loop asserting each mention's `text.slice(start, end)` parses | Schema validity through Standard Schema; the extra invariants are plain assertions |
| `checkEvent` | const | `standard` | `assert.ok(!(await ChatEvent['~standard'].validate(event)).issues); assert.equal(event.thread.platform, platform)` | Same pattern |
| `checkInteraction` | const | `standard` | `assert.ok(!(await Interaction['~standard'].validate(i)).issues); assert.deepEqual(JSON.parse(JSON.stringify(i)), i)` | Validity plus JSON round-trip |
| `Interactions` | interface | `out-of-scope` | `type Clicker = { click(messageId: string, id: string): Promise<void>; submit(values: Record<string, string>): Promise<void> }` | A plain hook type for the contract tests below |
| `conformance` | const | `out-of-scope` | `export const chatPortContract = (make: () => ChatPort) => { test('edit replaces text', async () => { … }); test('delete then fetch fails NotFound', async () => { … }) }` | A shared function of ordinary tests, called once per port implementation |

## You already have this

Twenty-six hundred lines of fake Slack. A fake in better-effect is an object with an array in it.

**Already in the language or runtime** (`platform`, 3)

- `ChatTest.ParseMention` (type) → `type ParseMention = (slice: string) => { kind: Mention['kind']; id: string } | undefined`
- `ChatTest.ConformanceFailure` → `assert.equal(actual, expected, rule)` (throws `AssertionError` with expected and actual)
- `ChatTest.sameMessage` → `isDeepStrictEqual(pick(a), pick(b))` from `node:util`, where `pick` keeps id, thread, author, text, mentions, replyTo, timestamp

**Covered by an open standard** (`standard`, 3)

- `ChatTest.checkMessage` → `const r = await ChatMessage['~standard'].validate(message); assert.ok(!r.issues)` plus a loop asserting each mention's `text.slice(start, end)` parses
- `ChatTest.checkEvent` → `assert.ok(!(await ChatEvent['~standard'].validate(event)).issues); assert.equal(event.thread.platform, platform)`
- `ChatTest.checkInteraction` → `assert.ok(!(await Interaction['~standard'].validate(i)).issues); assert.deepEqual(JSON.parse(JSON.stringify(i)), i)`

**The concept is gone; write this instead** (`not-needed`, 1)

- `ChatTest.layer` → `fakeDeps({ chat: fakeChat({ platform: 'test', limits: { messageLength: 40 } }) })`

**Not ours to ship; write or use this instead** (`out-of-scope`, 4)

- `ChatTest.Call` (interface) → `type Call = { op: keyof ChatPort; thread: ThreadRef; markdown?: string; outcome: 'ok' | ChatFailure['name'] }`; the fake does `calls.push(…)`
- `ChatTest.NoSuchElement` → ``assert.ok(message.actions.some((a) => a.id === id), `no element ${id}`)`` from `node:assert/strict`
- `ChatTest.Interactions` (interface) → `type Clicker = { click(messageId: string, id: string): Promise<void>; submit(values: Record<string, string>): Promise<void> }`
- `ChatTest.conformance` → `export const chatPortContract = (make: () => ChatPort) => { test('edit replaces text', async () => { … }); test('delete then fetch fails NotFound', async () => { … }) }`

**Provided by better-effect** (1)

- `ChatTest.ChatTest` → `const chat = fakeChat(); const deps = fakeDeps({ chat }); await run(handle(chat.userPosts(thread, 'hi')), deps); assert.equal(chat.calls.length, 1)` (`package`)

## Use these instead

A test kit for the chat kit. In plain async land, the fake is the test kit.

- Nothing to install: `node:test` and `node:assert/strict` (or the Bun and Deno equivalents).
- [vitest](https://www.npmjs.com/package/vitest): test runner if you want watch mode, snapshots and `expect`. Fits because: runs TypeScript directly; nothing better-effect-specific to configure.
- [msw](https://www.npmjs.com/package/msw): intercepts the platform's HTTP API in tests of a real port. Fits because: works at the `fetch` level, so the SDK under test is unchanged.

## Notes and gaps

- `@better-effect/test` already covers the generic parts used here: `fakeDeps`, `fakeClock` (for the reply deadline and write throttling) and `assertFailure(tag)`.
- Failure injection is a queue on the fake: `chat.failNext('post', new RateLimited({ … }))`; with `fakeClock` the retry policy is tested without waiting.
- The idea of a contract suite shared by all implementations of a port is good practice and needs no library support: export a function that declares the tests.

---
<!-- file: api/packages/effect/chat/ChatThread.md -->

# packages/effect/chat/ChatThread → better-effect

Upstream purpose: The address messages go to: a platform name plus that platform's id for a channel, thread or direct conversation, with a constructor, equality, a `platform:id` string form and a schema that decodes that string.

Module disposition: platform → a two-field object type `{ platform: string; id: string }`, a template literal and `String.prototype.indexOf` / `slice`

Package fate: see package summary (`chat/index`)

## Exports (7)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `ChatThread` | const | `standard` | `const ThreadRef = z.object({ platform: z.string(), id: z.string() })` | Any Standard Schema validator; shown with valibot |
| `ChatThread` | type | `standard` | `type ThreadRef = { platform: string; id: string }` | Inferred from the validator; or write the plain type and skip the schema |
| `make` | const | `platform` | `{ platform: 'slack', id: 'T1/C1' }` | An object literal |
| `equals` | const | `platform` | `a.platform === b.platform && a.id === b.id` | Two comparisons |
| `toString` | const | `platform` | `` `${thread.platform}:${thread.id}` `` (a template literal) | Also the natural `Map` key |
| `fromString` | const | `platform` | `const i = s.indexOf(':'); const thread = i > 0 && i < s.length - 1 ? { platform: s.slice(0, i), id: s.slice(i + 1) } : undefined` | `undefined` instead of Option; split at the first colon only, ids may contain colons |
| `FromString` | const | `standard` | `const ThreadFromString = z.pipe(z.string().check(z.regex(/^[^:]+:.+$/)), z.transform(parseThread))` | Decode side only; a validator that also encodes back is the recorded Q-C08-11. Encoding is the template literal |

## You already have this

A pair of strings, with a constructor, an equality function, a printer, a parser and two schemas.

**Already in the language or runtime** (`platform`, 4)

- `ChatThread.make` → `{ platform: 'slack', id: 'T1/C1' }`
- `ChatThread.equals` → `a.platform === b.platform && a.id === b.id`
- `ChatThread.toString` → `` `${thread.platform}:${thread.id}` `` (a template literal)
- `ChatThread.fromString` → `const i = s.indexOf(':'); const thread = i > 0 && i < s.length - 1 ? { platform: s.slice(0, i), id: s.slice(i + 1) } : undefined`

**Covered by an open standard** (`standard`, 3)

- `ChatThread.ChatThread` → `const ThreadRef = z.object({ platform: z.string(), id: z.string() })`
- `ChatThread.ChatThread` (type) → `type ThreadRef = { platform: string; id: string }`
- `ChatThread.FromString` → `const ThreadFromString = z.pipe(z.string().check(z.regex(/^[^:]+:.+$/)), z.transform(parseThread))`

## Use these instead

`ChatThread.make('slack', id)`. Object literals remain undefeated.

- Nothing to install: object literals, template literals, `indexOf` and `slice`.
- [valibot](https://www.npmjs.com/package/valibot): optional: validate the address when it arrives as a string (URL parameter, queue message). Fits because: Standard Schema v1.

## Notes and gaps

- Named `ThreadRef` in the sketches of this batch to avoid suggesting a library type; the app picks the name.
- As a `Map` or cache key use the string form, since JavaScript maps compare objects by reference.

---
<!-- file: api/packages/effect/chat/ChatUi.md -->

# packages/effect/chat/ChatUi → better-effect

Upstream purpose: Platform-neutral data for interactive elements as schemas and types: buttons, link buttons and selects on messages, and text inputs, selects and plain text inside modals, plus a constructor for link buttons.

Module disposition: out-of-scope → the platform's own element types (types-only packages) or a small app-owned union validated with a Standard Schema validator

Package fate: see package summary (`chat/index`)

## Exports (23)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `ButtonStyle` | const | `standard` | `const ButtonStyle = z.enum(['default', 'primary', 'danger'])` | Any Standard Schema validator; shown with valibot |
| `ButtonStyle` | type | `standard` | `type ButtonStyle = 'default' \| 'primary' \| 'danger'` | Inferred from the validator; or write the plain type and skip the schema |
| `Button` | const | `standard` | `const Button = z.object({ kind: z.literal('Button'), id: z.string(), label: z.string(), style: z.optional(ButtonStyle), value: z.optional(z.string()) })` | Any Standard Schema validator; shown with valibot |
| `Button` | type | `standard` | `type Button = z.output<typeof Button>` | Inferred from the validator; or write the plain type and skip the schema |
| `LinkButton` | const | `standard` | `const LinkButton = z.object({ kind: z.literal('LinkButton'), label: z.string(), url: z.url() })` | Any Standard Schema validator; shown with valibot |
| `LinkButton` | type | `standard` | `type LinkButton = z.output<typeof LinkButton>` | Inferred from the validator; or write the plain type and skip the schema |
| `SelectOption` | const | `standard` | `const SelectOption = z.object({ label: z.string(), value: z.string() })` | Any Standard Schema validator; shown with valibot |
| `SelectOption` | type | `standard` | `type SelectOption = { label: string; value: string }` | Inferred from the validator; or write the plain type and skip the schema |
| `Select` | const | `standard` | `const Select = z.object({ kind: z.literal('Select'), id: z.string(), options: z.array(SelectOption), selected: z.optional(z.string()) })` | Any Standard Schema validator; shown with valibot |
| `Select` | type | `standard` | `type Select = z.output<typeof Select>` | Inferred from the validator; or write the plain type and skip the schema |
| `Action` | const | `standard` | `const Action = z.discriminatedUnion('kind', [Button, LinkButton, Select])` | Any Standard Schema validator; shown with valibot |
| `Action` | type | `standard` | `type Action = Button \| LinkButton \| Select` | Inferred from the validator; or write the plain type and skip the schema |
| `TextInput` | const | `standard` | `const TextInput = z.object({ kind: z.literal('TextInput'), id: z.string(), label: z.string(), multiline: z.optional(z.boolean()), maxLength: z.optional(z.number()) })` | Any Standard Schema validator; shown with valibot |
| `TextInput` | type | `standard` | `type TextInput = z.output<typeof TextInput>` | Inferred from the validator; or write the plain type and skip the schema |
| `SelectInput` | const | `standard` | `const SelectInput = z.object({ kind: z.literal('SelectInput'), id: z.string(), label: z.string(), options: z.array(SelectOption), optional: z.optional(z.boolean()) })` | Any Standard Schema validator; shown with valibot |
| `SelectInput` | type | `standard` | `type SelectInput = z.output<typeof SelectInput>` | Inferred from the validator; or write the plain type and skip the schema |
| `Text` | const | `standard` | `const Text = z.object({ kind: z.literal('Text'), text: z.string() })` | Any Standard Schema validator; shown with valibot |
| `Text` | type | `standard` | `type Text = z.output<typeof Text>` | Inferred from the validator; or write the plain type and skip the schema |
| `ModalElement` | const | `standard` | `const ModalElement = z.discriminatedUnion('kind', [TextInput, SelectInput, Text])` | Any Standard Schema validator; shown with valibot |
| `ModalElement` | type | `standard` | `type ModalElement = TextInput \| SelectInput \| Text` | Inferred from the validator; or write the plain type and skip the schema |
| `Modal` | const | `standard` | `const Modal = z.object({ kind: z.literal('Modal'), id: z.string(), title: z.string(), submitLabel: z.optional(z.string()), metadata: z.optional(z.string()), elements: z.array(ModalElement) })` | Any Standard Schema validator; shown with valibot |
| `Modal` | type | `standard` | `type Modal = z.output<typeof Modal>` | Inferred from the validator; or write the plain type and skip the schema |
| `linkButton` | const | `platform` | `{ kind: 'LinkButton', label: 'Open dashboard', url } satisfies LinkButton` | An object literal |

## You already have this

A lowest-common-denominator widget set for five chat apps. Each vendor's own types are more complete and already written.

**Already in the language or runtime** (`platform`, 1)

- `ChatUi.linkButton` → `{ kind: 'LinkButton', label: 'Open dashboard', url } satisfies LinkButton`

**Covered by an open standard** (`standard`, 22)

- `ChatUi.ButtonStyle` → `const ButtonStyle = z.enum(['default', 'primary', 'danger'])`
- `ChatUi.ButtonStyle` (type) → `type ButtonStyle = 'default' | 'primary' | 'danger'`
- `ChatUi.Button` → `const Button = z.object({ kind: z.literal('Button'), id: z.string(), label: z.string(), style: z.optional(ButtonStyle), value: z.optional(z.string()) })`
- `ChatUi.Button` (type) → `type Button = z.output<typeof Button>`
- `ChatUi.LinkButton` → `const LinkButton = z.object({ kind: z.literal('LinkButton'), label: z.string(), url: z.url() })`
- `ChatUi.LinkButton` (type) → `type LinkButton = z.output<typeof LinkButton>`
- `ChatUi.SelectOption` → `const SelectOption = z.object({ label: z.string(), value: z.string() })`
- `ChatUi.SelectOption` (type) → `type SelectOption = { label: string; value: string }`
- `ChatUi.Select` → `const Select = z.object({ kind: z.literal('Select'), id: z.string(), options: z.array(SelectOption), selected: z.optional(z.string()) })`
- `ChatUi.Select` (type) → `type Select = z.output<typeof Select>`
- `ChatUi.Action` → `const Action = z.discriminatedUnion('kind', [Button, LinkButton, Select])`
- `ChatUi.Action` (type) → `type Action = Button | LinkButton | Select`
- `ChatUi.TextInput` → `const TextInput = z.object({ kind: z.literal('TextInput'), id: z.string(), label: z.string(), multiline: z.optional(z.boolean()), maxLength: z.optional(z.number()) })`
- `ChatUi.TextInput` (type) → `type TextInput = z.output<typeof TextInput>`
- `ChatUi.SelectInput` → `const SelectInput = z.object({ kind: z.literal('SelectInput'), id: z.string(), label: z.string(), options: z.array(SelectOption), optional: z.optional(z.boolean()) })`
- `ChatUi.SelectInput` (type) → `type SelectInput = z.output<typeof SelectInput>`
- `ChatUi.Text` → `const Text = z.object({ kind: z.literal('Text'), text: z.string() })`
- `ChatUi.Text` (type) → `type Text = z.output<typeof Text>`
- `ChatUi.ModalElement` → `const ModalElement = z.discriminatedUnion('kind', [TextInput, SelectInput, Text])`
- `ChatUi.ModalElement` (type) → `type ModalElement = TextInput | SelectInput | Text`
- `ChatUi.Modal` → `const Modal = z.object({ kind: z.literal('Modal'), id: z.string(), title: z.string(), submitLabel: z.optional(z.string()), metadata: z.optional(z.string()), elements: z.array(ModalElement) })`
- `ChatUi.Modal` (type) → `type Modal = z.output<typeof Modal>`

## Use these instead

Buttons, as schemas. The vendors publish theirs, with every field they actually support.

- [@slack/types](https://www.npmjs.com/package/@slack/types): Block Kit element and view types. Fits because: types only; your object literals are checked against the real API shape.
- [@discordjs/builders](https://www.npmjs.com/package/@discordjs/builders): builders for Discord components and modals. Fits because: pure data, emits API JSON.
- [valibot](https://www.npmjs.com/package/valibot): validate a neutral element union if the bot targets several platforms. Fits because: Standard Schema v1.

## Notes and gaps

- Schemas are listed as `standard` because they are plain data validators; whether to have a neutral widget model at all is the app's choice, hence the module-level `out-of-scope`.
- A single-platform bot should skip the neutral model and use the vendor types directly.

---
<!-- file: api/packages/effect/chat/index.md -->

# packages/effect/chat/index → better-effect

Upstream purpose: The entry point of the `effect/chat` subpath: re-exports the eleven chat modules as namespaces. Together they form a multi-platform chat-bot framework (outbound router, recipe contract, errors, inbound events and handler, interactive UI, Markdown posting and streaming, an in-memory test kit).

Module disposition: out-of-scope → no `@better-effect/*` package; the app defines a small `ChatPort` in `deps` over the platform SDKs, or adopts a multi-platform chat SDK

Package fate: out of scope (the `effect/chat` subpath of the `effect` package; chat bots are a product area, DL-05). Its generic pieces map to existing packages: `NamedError` and `op` in `@better-effect/core`, `retry` in `@better-effect/schedule`, `decode` in `@better-effect/schema`, `throttle` in `@better-effect/stream`, `fakeDeps` in `@better-effect/test`, `wire` in `@better-effect/wire`. The platform packages under `packages/chat/*` are decided in batch C06

## Exports (11)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Chat` | namespace-re-export | `out-of-scope` | No namespace to import; see `chat/Chat`: `await use(deps.chat.post(thread, { markdown }))` | No namespace barrels (C-06); the area is not shipped |
| `ChatAdapter` | namespace-re-export | `out-of-scope` | No namespace to import; see `chat/ChatAdapter`: `const slack = { post, edit } satisfies ChatPort` | No namespace barrels (C-06); the area is not shipped |
| `ChatError` | namespace-re-export | `out-of-scope` | No namespace to import; see `chat/ChatError`: `class RateLimited extends NamedError('RateLimited')<{ … }> {}` and a union | No namespace barrels (C-06); the area is not shipped |
| `ChatEvent` | namespace-re-export | `out-of-scope` | No namespace to import; see `chat/ChatEvent`: `switch (event.kind) { … }` over a validated union | No namespace barrels (C-06); the area is not shipped |
| `ChatHandler` | namespace-re-export | `out-of-scope` | No namespace to import; see `chat/ChatHandler`: a function `handle(event)` returning an `Op` | No namespace barrels (C-06); the area is not shipped |
| `ChatInteraction` | namespace-re-export | `out-of-scope` | No namespace to import; see `chat/ChatInteraction`: the SDK's action/command listeners calling `unwrap(await run(op, deps))` | No namespace barrels (C-06); the area is not shipped |
| `ChatMarkdown` | namespace-re-export | `out-of-scope` | No namespace to import; see `chat/ChatMarkdown`: a `for` loop over chunks; `throttle` for streamed edits | No namespace barrels (C-06); the area is not shipped |
| `ChatMessage` | namespace-re-export | `out-of-scope` | No namespace to import; see `chat/ChatMessage`: a plain message type, `message.mentions.some((m) => m.isSelf)` | No namespace barrels (C-06); the area is not shipped |
| `ChatTest` | namespace-re-export | `out-of-scope` | No namespace to import; see `chat/ChatTest`: `fakeDeps({ chat: fakeChat() })` | No namespace barrels (C-06); the area is not shipped |
| `ChatThread` | namespace-re-export | `out-of-scope` | No namespace to import; see `chat/ChatThread`: `{ platform: 'slack', id }` | No namespace barrels (C-06); the area is not shipped |
| `ChatUi` | namespace-re-export | `out-of-scope` | No namespace to import; see `chat/ChatUi`: vendor element types or object literals | No namespace barrels (C-06); the area is not shipped |

## You already have this

Eleven modules so a program can say hello in Slack. `fetch` was also an option.

**Not ours to ship; write or use this instead** (`out-of-scope`, 11)

- `index.Chat` → No namespace to import; see `chat/Chat`: `await use(deps.chat.post(thread, { markdown }))`
- `index.ChatAdapter` → No namespace to import; see `chat/ChatAdapter`: `const slack = { post, edit } satisfies ChatPort`
- `index.ChatError` → No namespace to import; see `chat/ChatError`: `class RateLimited extends NamedError('RateLimited')<{ … }> {}` and a union
- `index.ChatEvent` → No namespace to import; see `chat/ChatEvent`: `switch (event.kind) { … }` over a validated union
- `index.ChatHandler` → No namespace to import; see `chat/ChatHandler`: a function `handle(event)` returning an `Op`
- `index.ChatInteraction` → No namespace to import; see `chat/ChatInteraction`: the SDK's action/command listeners calling `run(op, deps).then(assertOk)`
- `index.ChatMarkdown` → No namespace to import; see `chat/ChatMarkdown`: a `for` loop over chunks; `throttle` for streamed edits
- `index.ChatMessage` → No namespace to import; see `chat/ChatMessage`: a plain message type, `message.mentions.some((m) => m.isSelf)`
- `index.ChatTest` → No namespace to import; see `chat/ChatTest`: `fakeDeps({ chat: fakeChat() })`
- `index.ChatThread` → No namespace to import; see `chat/ChatThread`: `{ platform: 'slack', id }`
- `index.ChatUi` → No namespace to import; see `chat/ChatUi`: vendor element types or object literals

## Use these instead

The utility belt grew a chat client. better-effect declines the honour.

- [chat](https://www.npmjs.com/package/chat): one API for Slack, Discord, Teams, Telegram and more through `@chat-adapter/*` packages. Fits because: closest like-for-like replacement; plain async, MIT, no effect runtime.
- [@slack/bolt](https://www.npmjs.com/package/@slack/bolt): Slack's official framework for events, interactivity and commands. Fits because: first-party, promise based; ops run inside listeners with `run`.
- [discord.js](https://www.npmjs.com/package/discord.js): Discord client with gateway, REST and interactions. Fits because: promise based, Apache-2.0; wrap the calls you use behind your port.
- [grammy](https://www.npmjs.com/package/grammy): Telegram bots on Node, Deno and edge runtimes. Fits because: plain async middleware; forwards `AbortSignal` to API calls.

## Notes and gaps

- Decision recorded: out of scope, not a recipe. G2 5.1 lists no chat recipe and the instructions allow either; a a user-owned chat recipe (DL-05; not listed in recipes-plan.md, name open) (`airlocks/chat.ts`) would only re-export a port type, so it is not proposed. If Zephyr later needs one bot on several platforms, the port sketched in `chat/Chat` plus the `chat` SDK covers it.
- What a migrating team writes: a `ChatPort` type with the operations it uses, one object per platform built with `airlock`, tagged failures (see `chat/ChatError`), and `retry` at the call sites that are safe to retry.
- Module stability upstream is `unstable` (added in 4.1.5), one more reason not to mirror its surface.
- Docs: one section "Chat bots (upstream `effect/chat`)" in the recipes overview, linking to these module pages so nothing vanishes.
