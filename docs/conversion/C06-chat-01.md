# Conversion bundle C06-chat-01 (Chat adapters (discord, slack, teams, telegram, whatsapp) (R6 ledger fixes 29 Nov))


---
<!-- file: api/packages/chat/discord/DiscordChat.md -->

# packages/chat/discord/DiscordChat → better-effect

Upstream purpose: The Discord recipe for upstream's chat framework: a service for what the core chat service has no operation for (bot id, guild lookup, feeding gateway events and interactions in), the layer that registers the recipe, pure normalisers from raw gateway payloads to chat events, three ways to receive events (gateway process, host that sleeps and wakes, interactions), a builder for slash-command registration payloads, and per-write post options.

Module disposition: out-of-scope → the app's own Discord `ChatPort` object over `discord.js` (or `@discordjs/rest` + `@discordjs/core`); gateway listeners that call `unwrap(await run(handle(event), deps))`

Package fate: see package summary (`packages/chat/discord/index`)

## Exports (15)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `DiscordChat` | class | `out-of-scope` | `const discord = new Client({ intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent] })` then `discord.user?.id` for the bot id and `await discord.channels.fetch(id)` for the guild | A service tag with four members. A discord.js `Client` is already the service; put it in `deps` if an op needs it |
| `layer` | const | `not-needed` | `wire({ discord: ({ config }: { config: Config }) => discordPort(new REST({ version: '10' }).setToken(config.discordToken)) })` | No layers (CC-08): registering a recipe is listing a key in `wire`. The upstream rate-limit handling is discord.js' own (REST buckets), so nothing to port |
| `thread` | const | `platform` | `const thread = (channelId: string): ThreadRef => ({ platform: 'discord', id: channelId })` | A Discord channel, thread or DM is one channel id, so the address is the C13 `ThreadRef` with that id |
| `MissingChannelType` | class | `out-of-scope` | `class MissingChannelType extends NamedError('MissingChannelType')<{ channelId: string }> {}` | Only needed if you normalise raw gateway payloads yourself. discord.js hands you `message.channel.type` already |
| `normalize` | const | `out-of-scope` | `client.on(Events.MessageCreate, (m) => events.push({ kind: 'message', thread: thread(m.channelId), text: m.content, authorIsBot: m.author.bot }))` | The upstream function is pure over raw dispatch objects. If you do not use discord.js, write the same switch on `t` (`MESSAGE_CREATE`, reaction add and remove) in about 20 lines; thread types 10/11/12 are threads, 1/3 are directs |
| `member` | const | `platform` | `const member = (m: Message) => m.member ? { guildId: m.guildId, roles: [...m.member.roles.cache.keys()], nick: m.member.nickname ?? undefined } : undefined` | Optional values are `T \| undefined`, not Option. On raw payloads read `raw.member?.roles` |
| `guildId` | const | `platform` | `const guildId = (m: Message) => m.guildId ?? undefined` | On a raw payload: `(raw as { guild_id?: string }).guild_id`. Validate the raw shape with a valibot schema if you do not trust it |
| `layerGateway` | const | `out-of-scope` | `discord.on(Events.MessageCreate, (m) => void run(handle(toEvent(m)), deps, { signal: shutdown.signal }));` `await discord.login(token);` `shutdown.signal.addEventListener('abort', () => void discord.destroy())` | Fire-and-forget listener per event: the detached-work question is Q-C08-04. Intents and sharding stay in the discord.js client options, as upstream leaves them in dfx's config |
| `layerDispatchHook` | const | `open` | Candidate: a recipe in the Workers docs that forwards each raw dispatch to `handle(toEvent(...))` from a Durable Object `alarm()`/`fetch()`; helper placement is Q-C15-01 | Open (Q-C06-02): does a host that is stopped and restarted (a Durable Object holding a gateway session) get a helper in the Workers recipe (`airlocks/workers.ts`) (Q-C15-01), a documented recipe, or nothing? User-owned (package-or-recipe) |
| `layerGatewayInteractions` | const | `out-of-scope` | `discord.on(Events.InteractionCreate, async (i) => { if (i.isButton() \|\| i.isChatInputCommand()) { await i.deferReply(); unwrap(await run(handleInteraction(toInteraction(i)), deps, { signal })); } })` | Discord wants an acknowledgement within 3 seconds; `deferReply` buys 15 minutes. Upstream gave the handler 2 seconds by default; the deadline is a plain number in your listener |
| `normalizeInteraction` | const | `out-of-scope` | `const toInteraction = (i: Interaction): ChatInteraction \| undefined => i.isButton() ? { kind: 'click', id: i.customId, thread: thread(i.channelId) } : undefined` | Return `undefined` for interaction types the bot ignores. Validate modal values with `decode(schema)(values)` |
| `commandRequests` | const | `out-of-scope` | `const body = commands.map((c) => new SlashCommandBuilder().setName(c.name).setDescription(c.description).toJSON()); await rest.put(Routes.applicationCommands(appId), { body })` | One `rest.put` replaces the whole command set, which is what the upstream bulk-set does. It is a tooling step run at deploy time, not part of the bot's runtime |
| `DiscordPostOptions` | interface | `out-of-scope` | `type DiscordPostOptions = { allowedMentions?: MessageMentionOptions; suppressEmbeds?: boolean; failIfNotExists?: boolean }` | Plain type owned by the app. Upstream defaults to notifying nobody and suppressing embeds; keep those defaults in your port function |
| `withPostOptions` | const | `not-needed` | `await use(deps.chat.post(thread, content, { allowedMentions: { parse: [] }, flags: MessageFlags.SuppressEmbeds }))` | Upstream scopes the options through ambient context so they apply to every write inside. Here they are an explicit argument to `post` (dependencies are visible, CC-03); a small wrapper `(deps) => ({ ...deps, chat: withDefaults(deps.chat, opts) })` gives the scoped feel |
| `parseMention` | const | `platform` | `const mentionsBot = (m: Message, botId: string) => m.mentions.users.has(botId)`; for raw text `[...text.matchAll(/<@!?(\d+)>\|<@&(\d+)>\|<#(\d+)>/g)]` | Upstream feeds its in-memory test kit. discord.js resolves mentions for you; the regex is for tests and raw payloads |

## You already have this

The recipe machinery of a bot framework, as one bot-SDK call per row.

**Already in the language or runtime** (`platform`, 4)

- `DiscordChat.thread` → `const thread = (channelId: string): ThreadRef => ({ platform: 'discord', id: channelId })`
- `DiscordChat.member` → `const member = (m: Message) => m.member ? { guildId: m.guildId, roles: [...m.member.roles.cache.keys()], nick: m.member.nickname ?? undefined } : undefined`
- `DiscordChat.guildId` → `const guildId = (m: Message) => m.guildId ?? undefined`
- `DiscordChat.parseMention` → `const mentionsBot = (m: Message, botId: string) => m.mentions.users.has(botId)`; for raw text `[...text.matchAll(/<@!?(\d+)>|<@&(\d+)>|<#(\d+)>/g)]`

**The concept is gone; write this instead** (`not-needed`, 2)

- `DiscordChat.layer` → `wire({ discord: ({ config }: { config: Config }) => discordPort(new REST({ version: '10' }).setToken(config.discordToken)) })`
- `DiscordChat.withPostOptions` → `await use(deps.chat.post(thread, content, { allowedMentions: { parse: [] }, flags: MessageFlags.SuppressEmbeds }))`

**Not ours to ship; write or use this instead** (`out-of-scope`, 8)

- `DiscordChat.DiscordChat` → `const discord = new Client({ intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent] })` then `discord.user?.id` for the bot id and `await discord.channels.fetch(id)` for the guild
- `DiscordChat.MissingChannelType` → `class MissingChannelType extends NamedError('MissingChannelType')<{ channelId: string }> {}`
- `DiscordChat.normalize` → `client.on(Events.MessageCreate, (m) => events.push({ kind: 'message', thread: thread(m.channelId), text: m.content, authorIsBot: m.author.bot }))`
- `DiscordChat.layerGateway` → `discord.on(Events.MessageCreate, (m) => void run(handle(toEvent(m)), deps, { signal: shutdown.signal }));` `await discord.login(token);` `shutdown.signal.addEventListener('abort', () => void discord.destroy())`
- `DiscordChat.layerGatewayInteractions` → `discord.on(Events.InteractionCreate, async (i) => { if (i.isButton() || i.isChatInputCommand()) { await i.deferReply(); unwrap(await run(handleInteraction(toInteraction(i)), deps, { signal })); } })`
- `DiscordChat.normalizeInteraction` → `const toInteraction = (i: Interaction): ChatInteraction | undefined => i.isButton() ? { kind: 'click', id: i.customId, thread: thread(i.channelId) } : undefined`
- `DiscordChat.commandRequests` → `const body = commands.map((c) => new SlashCommandBuilder().setName(c.name).setDescription(c.description).toJSON()); await rest.put(Routes.applicationCommands(appId), { body })`
- `DiscordChat.DiscordPostOptions` → `type DiscordPostOptions = { allowedMentions?: MessageMentionOptions; suppressEmbeds?: boolean; failIfNotExists?: boolean }`

**Open (decision requested)** (`open`, 1)

- `DiscordChat.layerDispatchHook` → Candidate: a recipe in the Workers docs that forwards each raw dispatch to `handle(toEvent(...))` from a Durable Object `alarm()`/`fetch()`; helper placement is Q-C15-01

## Use these instead

A service, a layer and three more layers so a bot can see a message. `discord.js` was already holding the door.

- [`discord.js`](https://www.npmjs.com/package/discord.js): the full Discord client: gateway, REST, rate-limit buckets, caches, builders; plain promises, takes an AbortSignal-friendly shutdown via `client.destroy()`, no runtime of its own.
- [`@discordjs/rest`](https://www.npmjs.com/package/@discordjs/rest): REST-only client with rate-limit handling; for serverless or interaction-only bots that never open a gateway; zero framework lock-in.
- [`discord-interactions`](https://www.npmjs.com/package/discord-interactions): verify the signature of Discord's HTTP interactions and build replies; a few functions, works in Workers and Node, fits a Hono route.

## Notes and gaps

- Chat recipes follow C13 (`effect/chat`): out of scope, an app-owned `ChatPort` in `deps` per platform. C13 left no open Q-ids, so the fate is recorded as assumed. Whether better-effect ships any recipe or only recipes is user-owned (H1 §6, package-or-recipe): Q-C06-01.
- Webhook routes acknowledge fast and process after. Work that outlives the response is detached work (Q-C08-04); on serverless hosts who flushes telemetry is Q-C24-01.
- Layers, services and scoped post options have no counterpart (CC-03, CC-08): dependencies are keys in `wire`, options are arguments.
- Open row `layerDispatchHook` (Q-C06-02): a host that sleeps and wakes (a Durable Object that holds the gateway session) needs either a helper in the Workers recipe (`airlocks/workers.ts`) (Q-C15-01) or a recipe. User-owned.

---
<!-- file: api/packages/chat/discord/index.md -->

# packages/chat/discord/index → better-effect

Upstream purpose: The package entry point: re-exports the DiscordChat module as a namespace.

Module disposition: out-of-scope → no `@better-effect/*` package; `import { Client } from 'discord.js'` in your own `discord-port.ts`

Package fate: out of scope (assumed from C13: chat bots are a product area, DL-05; `@effect/chat-discord` would be an app-owned `ChatPort` over `discord.js`). Whether better-effect ships any chat recipe or only recipes is user-owned (package-or-recipe), recorded as Q-C06-01

## Exports (1)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `DiscordChat` | namespace-re-export:./DiscordChat.ts | `out-of-scope` | No namespace to import; see `DiscordChat`: `import { Client, Events } from 'discord.js'` | No namespace barrels (C-06); the area is not shipped |

## You already have this

A barrel file for a bot recipe. The import line is the whole feature.

**Not ours to ship; write or use this instead** (`out-of-scope`, 1)

- `index.DiscordChat` → No namespace to import; see `DiscordChat`: `import { Client, Events } from 'discord.js'`

## Use these instead

A service, a layer and three more layers so a bot can see a message. `discord.js` was already holding the door.

- [`discord.js`](https://www.npmjs.com/package/discord.js): the full Discord client; plain async, Apache-2.0, one dependency you control.
- [`@discordjs/rest`](https://www.npmjs.com/package/@discordjs/rest): REST-only Discord client; small, no gateway, fits serverless.
- [`discord-interactions`](https://www.npmjs.com/package/discord-interactions): verify and answer HTTP interactions; tiny, framework neutral.

## Notes and gaps

- Chat recipes follow C13 (`effect/chat`): out of scope, an app-owned `ChatPort` in `deps` per platform. C13 left no open Q-ids, so the fate is recorded as assumed. Whether better-effect ships any recipe or only recipes is user-owned (H1 §6, package-or-recipe): Q-C06-01.
- Webhook routes acknowledge fast and process after. Work that outlives the response is detached work (Q-C08-04); on serverless hosts who flushes telemetry is Q-C24-01.
- Layers, services and scoped post options have no counterpart (CC-03, CC-08): dependencies are keys in `wire`, options are arguments.

---
<!-- file: api/packages/chat/slack/SlackChat.md -->

# packages/chat/slack/SlackChat → better-effect

Upstream purpose: The Slack recipe: a service exposing the workspace id, the bot's user id, user lookup and interaction handling; the layer that registers the recipe for one workspace; two webhook layers (Events API and Interactivity) that verify signatures and answer within Slack's deadline; normalisers for Socket Mode or a custom transport; address helpers; emoji name conversion; and per-write post options.

Module disposition: out-of-scope → the app's own Slack `ChatPort` over `@slack/web-api` (or `@slack/bolt` for listeners), with webhook routes in Hono that call `unwrap(await run(handle(event), deps))`

Package fate: see package summary (`packages/chat/slack/index`)

## Exports (15)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `SlackUser` | interface | `out-of-scope` | `type SlackUser = NonNullable<UsersInfoResponse['user']>` from `@slack/web-api`, or a trimmed `{ id: string; teamId: string; name: string; isBot: boolean; isGuest: boolean }` | Vendor type is already complete. Upstream added guest and Slack Connect flags (`is_restricted`, `is_stranger`); keep what you branch on |
| `SlackChat` | class | `out-of-scope` | `const slack = new WebClient(config.slackBotToken); const { user_id } = await slack.auth.test(); const { user } = await slack.users.info({ user: id })` | The service holds `teamId`, a cached bot id, `user(id)` and `interaction`. All four are one line over `WebClient`; cache the bot id with `lazy()` (N-C09-05) |
| `layer` | const | `not-needed` | `wire({ slack: ({ config }: { config: Config }) => slackPort(new WebClient(config.slackBotToken), config.slackTeamId) })` | No layers (CC-08). The token is a `redacted`/`reveal` value in `@better-effect/config` (N-C10 pages) so it does not leak into logs |
| `SlackAttachFailed` | class | `out-of-scope` | `class SlackAttachFailed extends NamedError('SlackAttachFailed')<{ thread: ThreadRef; messageId: string; fileIds: string[]; reason: ChatFailure }> {}` | Slack uploads files in steps; a failed attach can leave the text posted. A tagged failure with the message id lets the caller delete or retry |
| `thread` | const | `platform` | `` const thread = (p: { team: string; channel: string; threadTs?: string }): ThreadRef => ({ platform: 'slack', id: p.threadTs ? `${p.team}/${p.channel}/${p.threadTs}` : `${p.team}/${p.channel}` }) `` | Upstream's address is `team/channel[/threadTs]`, the same shape as the C13 `ThreadRef` id |
| `parts` | const | `platform` | `const parts = (t: ThreadRef) => { if (t.platform !== 'slack') return undefined; const [team, channel, threadTs] = t.id.split('/'); return team && channel ? { team, channel, threadTs } : undefined }` | `undefined` for another platform's address, not Option |
| `layerWebhook` | const | `out-of-scope` | `app.post('/slack/events', async (c) => { const raw = await c.req.text(); if (!verifySlack(raw, c.req.header('x-slack-signature'), c.req.header('x-slack-request-timestamp'), secret)) return c.text('bad signature', 401); queueMicrotask(() => void run(handle(toEvent(JSON.parse(raw))), deps)); return c.text('') })` | Hono route; Slack wants a reply within 3 seconds, so answer first and process after. Replying before the work finishes is detached work (Q-C08-04) and on serverless needs the flush decision Q-C24-01. Signature check: HMAC-SHA256 over `v0:timestamp:body` with the Web Crypto API |
| `layerInteractivity` | const | `out-of-scope` | `app.post('/slack/interactive', async (c) => { const form = await c.req.formData(); const payload = JSON.parse(String(form.get('payload'))); /* verify, then */ const answer = unwrap(await run(handleInteraction(toInteraction(payload)), deps, { signal: AbortSignal.timeout(2500) })); return c.json(answer ?? {}) })` | Same shape as the events route, with a form-encoded `payload`. The 2.5 second deadline is `AbortSignal.timeout(2500)`, not a Duration |
| `normalizeInteraction` | const | `out-of-scope` | `const toInteraction = (p: BlockActionsPayload \| ViewSubmissionPayload \| SlashCommand): ChatInteraction \| undefined => …`, validated with `decode(InteractionPayload)(raw)` | Block actions, view submissions and slash commands map to one `kind`-discriminated union. Standard Schema validator at the boundary |
| `normalize` | const | `out-of-scope` | `const toEvents = (envelope: unknown, ctx: { teamId: string; botUserId: string }): ChatEvent[] => …`, or Bolt's `app.event('message', …)` | Pure function, handy for Socket Mode (`@slack/socket-mode` is what Bolt uses underneath). Bolt already delivers typed events |
| `SlackPostOptions` | interface | `out-of-scope` | `type SlackPostOptions = { unfurlLinks?: boolean; unfurlMedia?: boolean; reply_broadcast?: boolean }` | Plain type; the field names are Slack's own `chat.postMessage` arguments. Upstream's `nativeStream` and `sessionStatusAtEnd` map to Slack's streaming methods, which an app only needs if it streams assistant output |
| `withPostOptions` | const | `not-needed` | `await slack.chat.postMessage({ channel, text, thread_ts, unfurl_links: false })` | Ambient scoped options become arguments (CC-03). See Discord `withPostOptions` for the wrapper pattern |
| `emojiFromName` | const | `platform` | `const emojiFromName = (name: string): string \| undefined => emojiByName[name.replaceAll(':', '').replace(/::skin-tone-\d$/, '')]` | Needs a name table; `node-emoji` ships one, or keep the 20 emoji your bot reacts with |
| `emojiToName` | const | `platform` | `const emojiToName = (emoji: string): string \| undefined => nameByEmoji.get(emoji)` | Invert the same table with `new Map(Object.entries(emojiByName).map(([n, e]) => [e, n]))` |
| `parseMention` | const | `platform` | `const slackMentions = (text: string) => [...text.matchAll(/<@([UW][A-Z0-9]+)>\|<!subteam\^(S[A-Z0-9]+)\|[^>]*>\|<!(here\|channel\|everyone)>/g)]` | Slack ships mentions as angle-bracket tokens; Bolt gives `message.text` with them intact |

## You already have this

The recipe machinery of a bot framework, as one bot-SDK call per row.

**Already in the language or runtime** (`platform`, 5)

- `SlackChat.thread` → `` const thread = (p: { team: string; channel: string; threadTs?: string }): ThreadRef => ({ platform: 'slack', id: p.threadTs ? `${p.team}/${p.channel}/${p.threadTs}` : `${p.team}/${p.channel}` }) ``
- `SlackChat.parts` → `const parts = (t: ThreadRef) => { if (t.platform !== 'slack') return undefined; const [team, channel, threadTs] = t.id.split('/'); return team && channel ? { team, channel, threadTs } : undefined }`
- `SlackChat.emojiFromName` → `const emojiFromName = (name: string): string | undefined => emojiByName[name.replaceAll(':', '').replace(/::skin-tone-\d$/, '')]`
- `SlackChat.emojiToName` → `const emojiToName = (emoji: string): string | undefined => nameByEmoji.get(emoji)`
- `SlackChat.parseMention` → `const slackMentions = (text: string) => [...text.matchAll(/<@([UW][A-Z0-9]+)>|<!subteam\^(S[A-Z0-9]+)|[^>]*>|<!(here|channel|everyone)>/g)]`

**The concept is gone; write this instead** (`not-needed`, 2)

- `SlackChat.layer` → `wire({ slack: ({ config }: { config: Config }) => slackPort(new WebClient(config.slackBotToken), config.slackTeamId) })`
- `SlackChat.withPostOptions` → `await slack.chat.postMessage({ channel, text, thread_ts, unfurl_links: false })`

**Not ours to ship; write or use this instead** (`out-of-scope`, 8)

- `SlackChat.SlackUser` → `type SlackUser = NonNullable<UsersInfoResponse['user']>` from `@slack/web-api`, or a trimmed `{ id: string; teamId: string; name: string; isBot: boolean; isGuest: boolean }`
- `SlackChat.SlackChat` → `const slack = new WebClient(config.slackBotToken); const { user_id } = await slack.auth.test(); const { user } = await slack.users.info({ user: id })`
- `SlackChat.SlackAttachFailed` → `class SlackAttachFailed extends NamedError('SlackAttachFailed')<{ thread: ThreadRef; messageId: string; fileIds: string[]; reason: ChatFailure }> {}`
- `SlackChat.layerWebhook` → `app.post('/slack/events', async (c) => { const raw = await c.req.text(); if (!verifySlack(raw, c.req.header('x-slack-signature'), c.req.header('x-slack-request-timestamp'), secret)) return c.text('bad signature', 401); queueMicrotask(() => void run(handle(toEvent(JSON.parse(raw))), deps)); return c.text('') })`
- `SlackChat.layerInteractivity` → `app.post('/slack/interactive', async (c) => { const form = await c.req.formData(); const payload = JSON.parse(String(form.get('payload'))); /* verify, then */ const answer = unwrap(await run(handleInteraction(toInteraction(payload)), deps, { signal: AbortSignal.timeout(2500) })); return c.json(answer ?? {}) })`
- `SlackChat.normalizeInteraction` → `const toInteraction = (p: BlockActionsPayload | ViewSubmissionPayload | SlashCommand): ChatInteraction | undefined => …`, validated with `decode(InteractionPayload)(raw)`
- `SlackChat.normalize` → `const toEvents = (envelope: unknown, ctx: { teamId: string; botUserId: string }): ChatEvent[] => …`, or Bolt's `app.event('message', …)`
- `SlackChat.SlackPostOptions` → `type SlackPostOptions = { unfurlLinks?: boolean; unfurlMedia?: boolean; reply_broadcast?: boolean }`

## Use these instead

Two webhook layers and a signature service to receive a POST. A Hono route and an HMAC were free.

- [`@slack/bolt`](https://www.npmjs.com/package/@slack/bolt): Slack's app framework: Events API, interactivity, Socket Mode, signature checks; handlers are plain async functions; pairs with `unwrap(await run(op, deps))` per event.
- [`@slack/web-api`](https://www.npmjs.com/package/@slack/web-api): typed Web API client with built-in retry and rate-limit handling; promises only; the bot token stays a string in config.
- [`@slack/types`](https://www.npmjs.com/package/@slack/types): types for blocks, events and payloads; types only, zero runtime cost, keeps your port honest.

## Notes and gaps

- Chat recipes follow C13 (`effect/chat`): out of scope, an app-owned `ChatPort` in `deps` per platform. C13 left no open Q-ids, so the fate is recorded as assumed. Whether better-effect ships any recipe or only recipes is user-owned (H1 §6, package-or-recipe): Q-C06-01.
- Webhook routes acknowledge fast and process after. Work that outlives the response is detached work (Q-C08-04); on serverless hosts who flushes telemetry is Q-C24-01.
- Layers, services and scoped post options have no counterpart (CC-03, CC-08): dependencies are keys in `wire`, options are arguments.

---
<!-- file: api/packages/chat/slack/SlackWebApi.md -->

# packages/chat/slack/SlackWebApi → better-effect

Upstream purpose: A minimal Slack Web API client: one call method that posts form-encoded bodies with a bearer bot token through the HTTP client, maps HTTP and Slack error codes to typed chat errors, honours retry-after, and retries only calls that are safe to repeat.

Module disposition: out-of-scope → `WebClient` from `@slack/web-api`, or a 15-line `fetch` function owned by the app

Package fate: see package summary (`packages/chat/slack/index`)

## Exports (4)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `CallOptions` | interface | `out-of-scope` | `type CallOptions = { write?: boolean; retry?: boolean }` | With `WebClient` you set `retryConfig` on the client instead; the read-versus-write distinction matters only if you write your own retry |
| `SlackWebApi` | class | `out-of-scope` | `` const call = async (method: string, body: Record<string, unknown>, signal?: AbortSignal) => { const r = await fetch(`https://slack.com/api/${method}`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json; charset=utf-8' }, body: JSON.stringify(body), signal }); const json = await r.json(); return json.ok ? json : fail(new SlackApiError({ method, code: json.error })) } `` | Slack answers 200 with `ok: false` for most errors, so the body must be read. `fail` is the op context's, so wrap this in `op` or `airlock` |
| `make` | const | `not-needed` | `const slackCall = makeSlackCall(config.slackBotToken)` (a plain factory returning the function above) | A factory function is just a function; no `Effect.fnUntraced` generator is required |
| `layer` | const | `not-needed` | `wire({ slackApi: ({ config }: { config: Config }) => makeSlackCall(config.slackBotToken) })` | No layers (CC-08) |

## You already have this

The recipe machinery of a bot framework, as one bot-SDK call per row.

**The concept is gone; write this instead** (`not-needed`, 2)

- `SlackWebApi.make` → `const slackCall = makeSlackCall(config.slackBotToken)` (a plain factory returning the function above)
- `SlackWebApi.layer` → `wire({ slackApi: ({ config }: { config: Config }) => makeSlackCall(config.slackBotToken) })`

**Not ours to ship; write or use this instead** (`out-of-scope`, 2)

- `SlackWebApi.CallOptions` → `type CallOptions = { write?: boolean; retry?: boolean }`
- `SlackWebApi.SlackWebApi` → `` const call = async (method: string, body: Record<string, unknown>, signal?: AbortSignal) => { const r = await fetch(`https://slack.com/api/${method}`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json; charset=utf-8' }, body: JSON.stringify(body), signal }); const json = await r.json(); return json.ok ? json : fail(new SlackApiError({ method, code: json.error })) } ``

## Use these instead

Two webhook layers and a signature service to receive a POST. A Hono route and an HMAC were free.

- [`@slack/web-api`](https://www.npmjs.com/package/@slack/web-api): typed client, retries, rate-limit queue, file upload helpers; does exactly what upstream's hand-rolled client does, maintained by Slack.
- [`@slack/types`](https://www.npmjs.com/package/@slack/types): block and payload types; types only.

## Notes and gaps

- Chat recipes follow C13 (`effect/chat`): out of scope, an app-owned `ChatPort` in `deps` per platform. C13 left no open Q-ids, so the fate is recorded as assumed. Whether better-effect ships any recipe or only recipes is user-owned (H1 §6, package-or-recipe): Q-C06-01.
- Webhook routes acknowledge fast and process after. Work that outlives the response is detached work (Q-C08-04); on serverless hosts who flushes telemetry is Q-C24-01.
- Layers, services and scoped post options have no counterpart (CC-03, CC-08): dependencies are keys in `wire`, options are arguments.

---
<!-- file: api/packages/chat/slack/index.md -->

# packages/chat/slack/index → better-effect

Upstream purpose: The package entry point: re-exports the SlackChat and SlackWebApi modules as namespaces.

Module disposition: out-of-scope → no `@better-effect/*` package; `import { WebClient } from '@slack/web-api'` and `import { App } from '@slack/bolt'` in your own `slack-port.ts`

Package fate: out of scope (assumed from C13; `@effect/chat-slack` is an app-owned `ChatPort` over `@slack/web-api` or `@slack/bolt`). package-or-recipe is user-owned, Q-C06-01

## Exports (2)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `SlackChat` | namespace-re-export:./SlackChat.ts | `out-of-scope` | No namespace to import; see `SlackChat`: `const slack = new WebClient(token)` | No namespace barrels (C-06); the area is not shipped |
| `SlackWebApi` | namespace-re-export:./SlackWebApi.ts | `out-of-scope` | No namespace to import; see `SlackWebApi`: `slack.chat.postMessage({ channel, text })` | No namespace barrels (C-06); the area is not shipped |

## You already have this

A barrel file for a bot recipe. The import line is the whole feature.

**Not ours to ship; write or use this instead** (`out-of-scope`, 2)

- `index.SlackChat` → No namespace to import; see `SlackChat`: `const slack = new WebClient(token)`
- `index.SlackWebApi` → No namespace to import; see `SlackWebApi`: `slack.chat.postMessage({ channel, text })`

## Use these instead

Two webhook layers and a signature service to receive a POST. A Hono route and an HMAC were free.

- [`@slack/bolt`](https://www.npmjs.com/package/@slack/bolt): Slack app framework; plain async handlers.
- [`@slack/web-api`](https://www.npmjs.com/package/@slack/web-api): Web API client; typed, retries built in.
- [`@slack/types`](https://www.npmjs.com/package/@slack/types): payload and block types; types only.

## Notes and gaps

- Chat recipes follow C13 (`effect/chat`): out of scope, an app-owned `ChatPort` in `deps` per platform. C13 left no open Q-ids, so the fate is recorded as assumed. Whether better-effect ships any recipe or only recipes is user-owned (H1 §6, package-or-recipe): Q-C06-01.
- Webhook routes acknowledge fast and process after. Work that outlives the response is detached work (Q-C08-04); on serverless hosts who flushes telemetry is Q-C24-01.
- Layers, services and scoped post options have no counterpart (CC-03, CC-08): dependencies are keys in `wire`, options are arguments.

---
<!-- file: api/packages/chat/teams/TeamsChat.md -->

# packages/chat/teams/TeamsChat → better-effect

Upstream purpose: The Microsoft Teams recipe over the Bot Framework Connector: cloud endpoint and host allowlist configuration, credential options (client secret or a token supplier), a feature-flag set for capabilities that no live tenant has confirmed yet, a service with a generic Connector call, the layer for one tenant, the messaging-endpoint webhook, address helpers, a pure normaliser and a mention parser.

Module disposition: out-of-scope → the app's own Teams `ChatPort` over `@microsoft/teams.apps` (or hand-written Connector calls with `fetch` and `jose` for token validation)

Package fate: see package summary (`packages/chat/teams/index`)

## Exports (11)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Cloud` | interface | `out-of-scope` | `type Cloud = { connectorUrl: string; connectorHosts: string[]; openIdMetadataUrl: string; issuer: string; loginUrl: string; connectorScope: string; fileHostSuffixes: string[]; redirectHosts: string[] }` | Plain config type. The point upstream makes is right: these are privileged settings, never read from an incoming activity (SSRF and token-theft defence) |
| `publicCloud` | const | `out-of-scope` | `const publicCloud: Cloud = { connectorUrl: 'https://smba.trafficmanager.net', … }` as a `const` in your config module | Sovereign clouds (US Government, China) get their own `const` |
| `Credentials` | type | `out-of-scope` | `type Credentials = { kind: 'secret'; clientSecret: string } \| { kind: 'token'; token: string; expiresAt?: Date }` | `kind` discriminant (conventions), `Date` for time. A token supplier caches with `lazy()` (N-C09-05) and refreshes before expiry |
| `Unverified` | interface | `out-of-scope` | `type Unverified = Partial<Record<'buttons' \| 'modals' \| 'commands' \| 'startThread' \| 'download', boolean>>` | Feature flags for unconfirmed capabilities. In an app-owned port this is just which optional methods you implement |
| `TeamsChat` | class | `out-of-scope` | `` const call = async (method: 'GET' \| 'POST' \| 'PUT' \| 'DELETE', path: string, body?: unknown, signal?: AbortSignal) => fetch(`${serviceUrl}${path}`, { method, headers: { authorization: `Bearer ${await token()}` }, body: JSON.stringify(body), signal }) `` | A generic Connector call plus ids. `serviceUrl` must be checked against `cloud.connectorHosts` before use |
| `layer` | const | `not-needed` | `wire({ teams: ({ config }: { config: Config }) => teamsPort({ appId: config.teamsAppId, tenantId: config.teamsTenantId, credentials: config.teamsCredentials }) })` | No layers (CC-08). One tenant per port, as upstream |
| `layerWebhook` | const | `out-of-scope` | `app.post('/api/messages', async (c) => { const claims = await verifyTeamsJwt(c.req.header('authorization'), cloud, appId); if (!claims) return c.text('', 401); const activity = decode(Activity)(await c.req.json()); … return c.text('', 200) })` | `verifyTeamsJwt` is `jwtVerify` from `jose` with `createRemoteJWKSet` over the OpenID metadata. Same ack-then-process caveat: Q-C08-04 |
| `thread` | const | `platform` | `const thread = (conversationId: string): ThreadRef => ({ platform: 'teams', id: conversationId })` | A reply chain is the channel id with a `;messageid=<root>` suffix; keep it in the id string |
| `parts` | const | `platform` | `const parts = (t: ThreadRef) => { const [base, root] = t.id.split(';messageid='); return t.platform === 'teams' ? { conversationId: t.id, base, root } : undefined }` | `undefined` for another platform's address |
| `normalize` | const | `out-of-scope` | `const toEvents = (activity: unknown, ctx: { appId: string; cloud?: Cloud }): ChatEvent[] => …`, validated with `decode(Activity)(activity)` | Pure function that deliberately checks no token (the caller verified it already). Keep that split: verify first, normalise second |
| `parseMention` | const | `platform` | `const teamsMentions = (text: string) => [...text.matchAll(/<at>(.*?)<\/at>/g)].map((m) => m[1])` | Upstream's parser returns nothing (mentions come as entities on the activity); use `activity.entities` filtered by `type === 'mention'` |

## You already have this

The recipe machinery of a bot framework, as one bot-SDK call per row.

**Already in the language or runtime** (`platform`, 3)

- `TeamsChat.thread` → `const thread = (conversationId: string): ThreadRef => ({ platform: 'teams', id: conversationId })`
- `TeamsChat.parts` → `const parts = (t: ThreadRef) => { const [base, root] = t.id.split(';messageid='); return t.platform === 'teams' ? { conversationId: t.id, base, root } : undefined }`
- `TeamsChat.parseMention` → `const teamsMentions = (text: string) => [...text.matchAll(/<at>(.*?)<\/at>/g)].map((m) => m[1])`

**The concept is gone; write this instead** (`not-needed`, 1)

- `TeamsChat.layer` → `wire({ teams: ({ config }: { config: Config }) => teamsPort({ appId: config.teamsAppId, tenantId: config.teamsTenantId, credentials: config.teamsCredentials }) })`

**Not ours to ship; write or use this instead** (`out-of-scope`, 7)

- `TeamsChat.Cloud` → `type Cloud = { connectorUrl: string; connectorHosts: string[]; openIdMetadataUrl: string; issuer: string; loginUrl: string; connectorScope: string; fileHostSuffixes: string[]; redirectHosts: string[] }`
- `TeamsChat.publicCloud` → `const publicCloud: Cloud = { connectorUrl: 'https://smba.trafficmanager.net', … }` as a `const` in your config module
- `TeamsChat.Credentials` → `type Credentials = { kind: 'secret'; clientSecret: string } | { kind: 'token'; token: string; expiresAt?: Date }`
- `TeamsChat.Unverified` → `type Unverified = Partial<Record<'buttons' | 'modals' | 'commands' | 'startThread' | 'download', boolean>>`
- `TeamsChat.TeamsChat` → `` const call = async (method: 'GET' | 'POST' | 'PUT' | 'DELETE', path: string, body?: unknown, signal?: AbortSignal) => fetch(`${serviceUrl}${path}`, { method, headers: { authorization: `Bearer ${await token()}` }, body: JSON.stringify(body), signal }) ``
- `TeamsChat.layerWebhook` → `app.post('/api/messages', async (c) => { const claims = await verifyTeamsJwt(c.req.header('authorization'), cloud, appId); if (!claims) return c.text('', 401); const activity = decode(Activity)(await c.req.json()); … return c.text('', 200) })`
- `TeamsChat.normalize` → `const toEvents = (activity: unknown, ctx: { appId: string; cloud?: Cloud }): ChatEvent[] => …`, validated with `decode(Activity)(activity)`

## Use these instead

Eight capability flags, all politely marked 'not yet verified'. The best feature is the honesty.

- [`@microsoft/teams.apps`](https://www.npmjs.com/package/@microsoft/teams.apps): Microsoft's Teams SDK: bot app, messaging endpoint, auth; official, MIT, handlers are plain async functions.
- [`@microsoft/teams.api`](https://www.npmjs.com/package/@microsoft/teams.api): typed Bot Framework and Graph API clients and activity types; types plus a client you call with `await`.
- [`jose`](https://www.npmjs.com/package/jose): verify the JWT on an incoming activity against the OpenID metadata; Web Crypto based, runs on Node, Workers and Deno; the check upstream does by hand.

## Notes and gaps

- Chat recipes follow C13 (`effect/chat`): out of scope, an app-owned `ChatPort` in `deps` per platform. C13 left no open Q-ids, so the fate is recorded as assumed. Whether better-effect ships any recipe or only recipes is user-owned (H1 §6, package-or-recipe): Q-C06-01.
- Webhook routes acknowledge fast and process after. Work that outlives the response is detached work (Q-C08-04); on serverless hosts who flushes telemetry is Q-C24-01.
- Layers, services and scoped post options have no counterpart (CC-03, CC-08): dependencies are keys in `wire`, options are arguments.
- Upstream marks several capabilities here as built but unverified against a live service. Nothing to inherit: an app-owned port implements only what the bot uses and tests it.

---
<!-- file: api/packages/chat/teams/index.md -->

# packages/chat/teams/index → better-effect

Upstream purpose: The package entry point: re-exports the TeamsChat module as a namespace.

Module disposition: out-of-scope → no `@better-effect/*` package; `import { App } from '@microsoft/teams.apps'` in your own `teams-port.ts`

Package fate: out of scope (assumed from C13; `@effect/chat-teams` is an app-owned `ChatPort` over the Microsoft Teams SDK). Upstream marks most Teams capabilities unverified against a live tenant, which is one more reason not to inherit it. package-or-recipe is user-owned, Q-C06-01

## Exports (1)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `TeamsChat` | namespace-re-export:./TeamsChat.ts | `out-of-scope` | No namespace to import; see `TeamsChat`: `const app = new App({ clientId, clientSecret, tenantId })` | No namespace barrels (C-06); the area is not shipped |

## You already have this

A barrel file for a bot recipe. The import line is the whole feature.

**Not ours to ship; write or use this instead** (`out-of-scope`, 1)

- `index.TeamsChat` → No namespace to import; see `TeamsChat`: `const app = new App({ clientId, clientSecret, tenantId })`

## Use these instead

Eight capability flags, all politely marked 'not yet verified'. The best feature is the honesty.

- [`@microsoft/teams.apps`](https://www.npmjs.com/package/@microsoft/teams.apps): Teams SDK app and endpoint; official, MIT.
- [`@microsoft/teams.api`](https://www.npmjs.com/package/@microsoft/teams.api): typed activity and API client; types plus a plain client.
- [`jose`](https://www.npmjs.com/package/jose): JWT verification; Web Crypto, any runtime.

## Notes and gaps

- Chat recipes follow C13 (`effect/chat`): out of scope, an app-owned `ChatPort` in `deps` per platform. C13 left no open Q-ids, so the fate is recorded as assumed. Whether better-effect ships any recipe or only recipes is user-owned (H1 §6, package-or-recipe): Q-C06-01.
- Webhook routes acknowledge fast and process after. Work that outlives the response is detached work (Q-C08-04); on serverless hosts who flushes telemetry is Q-C24-01.
- Layers, services and scoped post options have no counterpart (CC-03, CC-08): dependencies are keys in `wire`, options are arguments.

---
<!-- file: api/packages/chat/telegram/TelegramBotApi.md -->

# packages/chat/telegram/TelegramBotApi → better-effect

Upstream purpose: A minimal Telegram Bot API client: a call method that posts JSON or multipart bodies to the bot's token URL, maps Telegram's error replies to typed chat errors (including the group-migrated case), honours retry-after, distinguishes production and test environments, and streams downloaded files with a byte cap.

Module disposition: out-of-scope → `Bot` from `grammy` (its `bot.api` is the client), or a short `fetch` function owned by the app

Package fate: see package summary (`packages/chat/telegram/index`)

## Exports (7)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Environment` | type | `platform` | `type Environment = 'production' \| 'test'`; the test environment URL is `https://api.telegram.org/bot<token>/test/<method>` | A two-value string union. Telegram's test servers put `/test` after the token |
| `TelegramChatMigrated` | class | `out-of-scope` | `class ChatMigrated extends NamedError('ChatMigrated')<{ newChatId: string }> {}` read from `error.parameters.migrate_to_chat_id` | When a group upgrades to a supergroup its id changes and the old id answers `chat_migrated`. The tagged failure carries the new id so the caller can update storage |
| `CallOptions` | interface | `out-of-scope` | `type CallOptions = { write?: boolean; files?: { field: string; file: File }[]; retry?: boolean }` | `File` is the Web `File`. `files` switch the body to `FormData` |
| `TelegramBotApi` | class | `out-of-scope` | `const api = new Bot(token).api; await api.sendMessage(chatId, text, { message_thread_id })`, or `` fetch(`https://api.telegram.org/bot${token}/${method}`, { method: 'POST', body, signal }) `` | Service with `botId`, `environment`, `call` and `file`. grammY exposes every method by name, typed |
| `defaultApiUrl` | const | `platform` | `const apiUrl = 'https://api.telegram.org'` | A string constant. Self-hosted Bot API servers change this and raise the upload limit |
| `make` | const | `not-needed` | `const telegramCall = makeTelegramCall({ token, apiUrl })` (plain factory) | No `fnUntraced` generator needed for a function that builds a function |
| `layer` | const | `not-needed` | `wire({ telegramApi: ({ config }: { config: Config }) => makeTelegramCall(config.telegram) })` | No layers (CC-08) |

## You already have this

The recipe machinery of a bot framework, as one bot-SDK call per row.

**Already in the language or runtime** (`platform`, 2)

- `TelegramBotApi.Environment` → `type Environment = 'production' | 'test'`; the test environment URL is `https://api.telegram.org/bot<token>/test/<method>`
- `TelegramBotApi.defaultApiUrl` → `const apiUrl = 'https://api.telegram.org'`

**The concept is gone; write this instead** (`not-needed`, 2)

- `TelegramBotApi.make` → `const telegramCall = makeTelegramCall({ token, apiUrl })` (plain factory)
- `TelegramBotApi.layer` → `wire({ telegramApi: ({ config }: { config: Config }) => makeTelegramCall(config.telegram) })`

**Not ours to ship; write or use this instead** (`out-of-scope`, 3)

- `TelegramBotApi.TelegramChatMigrated` → `class ChatMigrated extends NamedError('ChatMigrated')<{ newChatId: string }> {}` read from `error.parameters.migrate_to_chat_id`
- `TelegramBotApi.CallOptions` → `type CallOptions = { write?: boolean; files?: { field: string; file: File }[]; retry?: boolean }`
- `TelegramBotApi.TelegramBotApi` → `const api = new Bot(token).api; await api.sendMessage(chatId, text, { message_thread_id })`, or `` fetch(`https://api.telegram.org/bot${token}/${method}`, { method: 'POST', body, signal }) ``

## Use these instead

A layer for polling, a layer for webhooks and a namespace for each. `bot.start()` was one line.

- [`grammy`](https://www.npmjs.com/package/grammy): Telegram bot framework with a typed ~bot.api~, webhook recipes and middleware; plain async, runs on Node, Deno and Workers, API types are generated from Telegram's docs.
- [`@grammyjs/types`](https://www.npmjs.com/package/@grammyjs/types): types for every Bot API method and update; types only; use alone if you keep your own `fetch` client.
- [`telegraf`](https://www.npmjs.com/package/telegraf): alternative Telegram framework; MIT, also promise-based.

## Notes and gaps

- Chat recipes follow C13 (`effect/chat`): out of scope, an app-owned `ChatPort` in `deps` per platform. C13 left no open Q-ids, so the fate is recorded as assumed. Whether better-effect ships any recipe or only recipes is user-owned (H1 §6, package-or-recipe): Q-C06-01.
- Webhook routes acknowledge fast and process after. Work that outlives the response is detached work (Q-C08-04); on serverless hosts who flushes telemetry is Q-C24-01.
- Layers, services and scoped post options have no counterpart (CC-03, CC-08): dependencies are keys in `wire`, options are arguments.

---
<!-- file: api/packages/chat/telegram/TelegramChat.md -->

# packages/chat/telegram/TelegramChat → better-effect

Upstream purpose: The Telegram recipe: a service whose ~receive~ runs one update through normalise, dispatch and a deadline; the layer that registers the recipe; webhook and long-polling receivers; webhook and command registration helpers; address helpers for chats and forum topics; normalisers for events and for button clicks and commands; the de-duplication key of an update; mention parsing; and post options.

Module disposition: out-of-scope → the app's own Telegram `ChatPort` over `grammy`: `bot.on('message', …)`, `webhookCallback(bot, 'hono')` or `bot.start()` for long polling

Package fate: see package summary (`packages/chat/telegram/index`)

## Exports (20)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Unverified` | interface | `out-of-scope` | `type Unverified = Partial<Record<'files' \| 'buttons' \| 'commands', boolean>>` | Same device as Teams: capabilities built but not live-tested. Not needed once the port only implements what you use |
| `Outcome` | type | `platform` | `type Outcome = 'accepted' \| 'unhandled' \| 'notAccepted' \| 'invalid'` | String union, in the app's own webhook handler. It decides the HTTP status you return |
| `ReceiveOptions` | interface | `out-of-scope` | `type ReceiveOptions = { onUnhandled?: (update: unknown) => void; deadlineMs?: number; clickDeadlineMs?: number; commandDeadlineMs?: number }` | Durations are plain milliseconds; the deadlines become `AbortSignal.timeout(ms)` passed to `run` |
| `TelegramChat` | class | `out-of-scope` | `bot.on('message', async (ctx) => unwrap(await run(handle(toEvent(ctx.update)), deps, { signal: AbortSignal.timeout(deadlineMs) })))` | `receive(update)` is the single entry; with grammY the framework is the entry and you add one `bot.use` |
| `layer` | const | `not-needed` | `wire({ telegram: ({ config }: { config: Config }) => telegramPort(new Bot(config.telegramToken)) })` | No layers (CC-08) |
| `secretHeader` | const | `platform` | `const secretHeader = 'x-telegram-bot-api-secret-token'`; check `c.req.header(secretHeader) === secret` | Compare with `timingSafeEqual` (`node:crypto`) when you can, a plain `===` otherwise. Crypto is platform (C17) |
| `layerWebhook` | const | `out-of-scope` | `app.post('/telegram', webhookCallback(bot, 'hono', { secretToken }))` | grammY's callback checks the secret header, validates the body and answers. Add `maxBodyBytes` with Hono's `bodyLimit` middleware |
| `layerPolling` | const | `out-of-scope` | `await bot.start({ onStart: () => ready(), allowed_updates: [...] })`; stop with `signal.addEventListener('abort', () => void bot.stop())` | Long polling with `getUpdates` for a process that stays up. `run(bot)` from the runner package processes updates concurrently |
| `setWebhook` | const | `out-of-scope` | `await bot.api.setWebhook(url, { secret_token, max_connections, drop_pending_updates, allowed_updates })` | A deploy-time step (tooling), not runtime code. Keep `allowed_updates` equal to the update kinds your handler reads, or Telegram sends more than you expect |
| `commandRequests` | const | `out-of-scope` | `const body = commands.map(({ command, description }) => ({ command, description }))` | The `setMyCommands` payload is an array of two-field objects |
| `setCommands` | const | `out-of-scope` | `await bot.api.setMyCommands(commands, { scope, language_code })` | One call; a deploy-time step like `setWebhook` |
| `thread` | const | `platform` | `` const thread = (chatId: string \| number, topicId?: string \| number): ThreadRef => ({ platform: 'telegram', id: topicId === undefined ? String(chatId) : `${chatId}/${topicId}` }) `` | A forum topic is `chatId/messageThreadId`; ids stay strings so negative group ids and big ids are not mangled |
| `parts` | const | `platform` | `const parts = (t: ThreadRef) => { if (t.platform !== 'telegram') return undefined; const [chatId, messageThreadId] = t.id.split('/'); return { chatId, messageThreadId } }` | `undefined` for another platform's address |
| `NormalizeContext` | interface | `out-of-scope` | `type NormalizeContext = { botId: string; botUsername: string; environment?: 'production' \| 'test' }` | The bot username is needed to recognise `@bot` mentions and `/command@bot` suffixes |
| `normalize` | const | `out-of-scope` | `const toEvents = (update: Update, ctx: NormalizeContext): ChatEvent[] => …` with `Update` from `@grammyjs/types` | Pure; checks no secret. Validate unknown input with `decode(Update)(raw)` if the body is untrusted (it is, until the secret header passes) |
| `normalizeInteraction` | const | `out-of-scope` | `const toInteraction = (update: Update): ChatInteraction \| undefined => update.callback_query ? { kind: 'click', data: update.callback_query.data } : …` | Button clicks arrive as `callback_query` and must be answered with `answerCallbackQuery` or the client keeps a spinner |
| `deliveryKey` | const | `out-of-scope` | `` const deliveryKey = (update: Update, ctx: { botId: string; environment?: string }) => `${ctx.environment ?? 'production'}:${ctx.botId}:${update.update_id}` `` | Key for dropping a redelivered update: bot id plus `update_id`. Store it with a TTL in your own KV port (KeyValueStore in CONVENTIONS, Q-C25-01) |
| `parseMention` | const | `platform` | `const telegramMentions = (text: string, entities: MessageEntity[]) => entities.filter((e) => e.type === 'mention' \|\| e.type === 'text_mention')` | Upstream's parser returns nothing because a mention's text is a display name; the `entities` array is the source of truth |
| `TelegramPostOptions` | interface | `out-of-scope` | `type TelegramPostOptions = { disable_notification?: boolean; mentionUserIds?: string[] }` | Plain type over `sendMessage` parameters (`disable_notification` is upstream's `silent`) |
| `withPostOptions` | const | `not-needed` | `await bot.api.sendMessage(chatId, text, { disable_notification: true })` | Ambient scoped options become arguments (CC-03) |

## You already have this

The recipe machinery of a bot framework, as one bot-SDK call per row.

**Already in the language or runtime** (`platform`, 5)

- `TelegramChat.Outcome` → `type Outcome = 'accepted' | 'unhandled' | 'notAccepted' | 'invalid'`
- `TelegramChat.secretHeader` → `const secretHeader = 'x-telegram-bot-api-secret-token'`; check `c.req.header(secretHeader) === secret`
- `TelegramChat.thread` → `` const thread = (chatId: string | number, topicId?: string | number): ThreadRef => ({ platform: 'telegram', id: topicId === undefined ? String(chatId) : `${chatId}/${topicId}` }) ``
- `TelegramChat.parts` → `const parts = (t: ThreadRef) => { if (t.platform !== 'telegram') return undefined; const [chatId, messageThreadId] = t.id.split('/'); return { chatId, messageThreadId } }`
- `TelegramChat.parseMention` → `const telegramMentions = (text: string, entities: MessageEntity[]) => entities.filter((e) => e.type === 'mention' || e.type === 'text_mention')`

**The concept is gone; write this instead** (`not-needed`, 2)

- `TelegramChat.layer` → `wire({ telegram: ({ config }: { config: Config }) => telegramPort(new Bot(config.telegramToken)) })`
- `TelegramChat.withPostOptions` → `await bot.api.sendMessage(chatId, text, { disable_notification: true })`

**Not ours to ship; write or use this instead** (`out-of-scope`, 13)

- `TelegramChat.Unverified` → `type Unverified = Partial<Record<'files' | 'buttons' | 'commands', boolean>>`
- `TelegramChat.ReceiveOptions` → `type ReceiveOptions = { onUnhandled?: (update: unknown) => void; deadlineMs?: number; clickDeadlineMs?: number; commandDeadlineMs?: number }`
- `TelegramChat.TelegramChat` → `bot.on('message', async (ctx) => unwrap(await run(handle(toEvent(ctx.update)), deps, { signal: AbortSignal.timeout(deadlineMs) })))`
- `TelegramChat.layerWebhook` → `app.post('/telegram', webhookCallback(bot, 'hono', { secretToken }))`
- `TelegramChat.layerPolling` → `await bot.start({ onStart: () => ready(), allowed_updates: [...] })`; stop with `signal.addEventListener('abort', () => void bot.stop())`
- `TelegramChat.setWebhook` → `await bot.api.setWebhook(url, { secret_token, max_connections, drop_pending_updates, allowed_updates })`
- `TelegramChat.commandRequests` → `const body = commands.map(({ command, description }) => ({ command, description }))`
- `TelegramChat.setCommands` → `await bot.api.setMyCommands(commands, { scope, language_code })`
- `TelegramChat.NormalizeContext` → `type NormalizeContext = { botId: string; botUsername: string; environment?: 'production' | 'test' }`
- `TelegramChat.normalize` → `const toEvents = (update: Update, ctx: NormalizeContext): ChatEvent[] => …` with `Update` from `@grammyjs/types`
- `TelegramChat.normalizeInteraction` → `const toInteraction = (update: Update): ChatInteraction | undefined => update.callback_query ? { kind: 'click', data: update.callback_query.data } : …`
- `TelegramChat.deliveryKey` → `` const deliveryKey = (update: Update, ctx: { botId: string; environment?: string }) => `${ctx.environment ?? 'production'}:${ctx.botId}:${update.update_id}` ``
- `TelegramChat.TelegramPostOptions` → `type TelegramPostOptions = { disable_notification?: boolean; mentionUserIds?: string[] }`

## Use these instead

A layer for polling, a layer for webhooks and a namespace for each. `bot.start()` was one line.

- [`grammy`](https://www.npmjs.com/package/grammy): bot framework: update handlers, webhook callbacks for Hono and others, long polling; handlers are async functions; call `unwrap(await run(handle(event), deps))` inside.
- [`@grammyjs/runner`](https://www.npmjs.com/package/@grammyjs/runner): concurrent long polling with ordered per-chat processing; lets a polling bot handle updates in parallel without losing per-chat order.
- [`@grammyjs/types`](https://www.npmjs.com/package/@grammyjs/types): Bot API and update types; types only.

## Notes and gaps

- Chat recipes follow C13 (`effect/chat`): out of scope, an app-owned `ChatPort` in `deps` per platform. C13 left no open Q-ids, so the fate is recorded as assumed. Whether better-effect ships any recipe or only recipes is user-owned (H1 §6, package-or-recipe): Q-C06-01.
- Webhook routes acknowledge fast and process after. Work that outlives the response is detached work (Q-C08-04); on serverless hosts who flushes telemetry is Q-C24-01.
- Layers, services and scoped post options have no counterpart (CC-03, CC-08): dependencies are keys in `wire`, options are arguments.
- Upstream marks several capabilities here as built but unverified against a live service. Nothing to inherit: an app-owned port implements only what the bot uses and tests it.

---
<!-- file: api/packages/chat/telegram/index.md -->

# packages/chat/telegram/index → better-effect

Upstream purpose: The package entry point: re-exports TelegramBotApi and TelegramChat as namespaces.

Module disposition: out-of-scope → no `@better-effect/*` package; `import { Bot, webhookCallback } from 'grammy'` in your own `telegram-port.ts`

Package fate: out of scope (assumed from C13; `@effect/chat-telegram` is an app-owned `ChatPort` over `grammy`). package-or-recipe is user-owned, Q-C06-01

## Exports (2)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `TelegramBotApi` | namespace-re-export:./TelegramBotApi.ts | `out-of-scope` | No namespace to import; see `TelegramBotApi`: `bot.api.sendMessage(chatId, text)` | No namespace barrels (C-06); the area is not shipped |
| `TelegramChat` | namespace-re-export:./TelegramChat.ts | `out-of-scope` | No namespace to import; see `TelegramChat`: `bot.on('message', handler)` | No namespace barrels (C-06); the area is not shipped |

## You already have this

A barrel file for a bot recipe. The import line is the whole feature.

**Not ours to ship; write or use this instead** (`out-of-scope`, 2)

- `index.TelegramBotApi` → No namespace to import; see `TelegramBotApi`: `bot.api.sendMessage(chatId, text)`
- `index.TelegramChat` → No namespace to import; see `TelegramChat`: `bot.on('message', handler)`

## Use these instead

A layer for polling, a layer for webhooks and a namespace for each. `bot.start()` was one line.

- [`grammy`](https://www.npmjs.com/package/grammy): bot framework; plain async, any runtime.
- [`@grammyjs/runner`](https://www.npmjs.com/package/@grammyjs/runner): concurrent long polling; keeps per-chat order.
- [`@grammyjs/types`](https://www.npmjs.com/package/@grammyjs/types): Bot API types; types only.

## Notes and gaps

- Chat recipes follow C13 (`effect/chat`): out of scope, an app-owned `ChatPort` in `deps` per platform. C13 left no open Q-ids, so the fate is recorded as assumed. Whether better-effect ships any recipe or only recipes is user-owned (H1 §6, package-or-recipe): Q-C06-01.
- Webhook routes acknowledge fast and process after. Work that outlives the response is detached work (Q-C08-04); on serverless hosts who flushes telemetry is Q-C24-01.
- Layers, services and scoped post options have no counterpart (CC-03, CC-08): dependencies are keys in `wire`, options are arguments.

---
<!-- file: api/packages/chat/whatsapp/WhatsAppChat.md -->

# packages/chat/whatsapp/WhatsAppChat → better-effect

Upstream purpose: The WhatsApp Cloud API recipe: a constant for the refusal outside the 24-hour customer window, a template-message type, the union of things a webhook delivery can hold, a service for template sends, read receipts and webhook receipt, the layer for one business phone number, the webhook layer (subscription check plus signed deliveries), address helpers, normaliser, delivery and update keys for de-duplication, post options and a mention parser.

Module disposition: out-of-scope → the app's own WhatsApp `ChatPort` over `fetch` to the Graph API (or `@great-detail/whatsapp`), with a Hono webhook route

Package fate: see package summary (`packages/chat/whatsapp/index`)

## Exports (14)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `outsideWindow` | const | `platform` | `const outsideWindow = 'outside_window'`, used as the `detail` of a `Forbidden` failure raised on Graph error code 131047 | A string constant. After 24 hours without a user message only approved templates may be sent |
| `Template` | interface | `out-of-scope` | `type Template = { name: string; language: string; components?: unknown[] }` posted as `{ messaging_product: 'whatsapp', to, type: 'template', template: { name, language: { code: language }, components } }` | `language` is a code such as `en_US`. Template names need Meta's approval before they work |
| `Inbound` | type | `out-of-scope` | `type Inbound = { kind: 'message' \| 'reaction' \| 'click' \| 'status' \| 'userIdChanged' \| 'alias'; … }` (a `kind`-discriminated union) | One webhook delivery can mix messages, reactions, clicks, statuses and id changes. Keep the order they arrived in |
| `WhatsAppChat` | class | `out-of-scope` | `` const sendTemplate = (to: string, t: Template) => graph('`${phoneNumberId}/messages`', { method: 'POST', body: … }); const markRead = (messageId: string) => graph('`${phoneNumberId}/messages`', { method: 'POST', body: { messaging_product: 'whatsapp', status: 'read', message_id: messageId } }) `` | Three members: `sendTemplate`, `markRead` (with optional typing indicator) and `receive`. All are Graph calls on one phone-number id |
| `layer` | const | `not-needed` | `wire({ whatsapp: ({ config }: { config: Config }) => whatsappPort({ accessToken: config.waToken, phoneNumberId: config.waPhoneNumberId }) })` | No layers (CC-08) |
| `thread` | const | `platform` | `` const thread = (p: { phoneNumberId: string; user: string }): ThreadRef => ({ platform: 'whatsapp', id: `${p.phoneNumberId}/u/${p.user}` }) `` | Address is `{phoneNumberId}/u/{user}` (groups use `/g/`). Same `ThreadRef` shape as C13 |
| `parts` | const | `platform` | `const parts = (t: ThreadRef) => { if (t.platform !== 'whatsapp') return undefined; const [phoneNumberId, kind, id] = t.id.split('/'); return { phoneNumberId, kind: kind === 'g' ? 'group' : 'user', id } }` | `undefined` for another platform's address |
| `layerWebhook` | const | `out-of-scope` | `app.get('/whatsapp', (c) => c.req.query('hub.verify_token') === verifyToken ? c.text(c.req.query('hub.challenge') ?? '') : c.text('', 403)); app.post('/whatsapp', async (c) => { const raw = await c.req.text(); if (!(await verifyHmacSha256(raw, c.req.header('x-hub-signature-256'), appSecret))) return c.text('', 401); … })` | GET answers Meta's subscription check; POST checks `x-hub-signature-256` (HMAC-SHA256 with the app secret, Web Crypto) and acks fast. Process-after-ack is Q-C08-04 |
| `normalize` | const | `out-of-scope` | `const toEvents = (envelope: unknown, ctx: { phoneNumberId: string }): ChatEvent[] => …`, validated with `decode(WebhookEnvelope)(raw)` | Pure function for a custom transport |
| `deliveryKey` | const | `out-of-scope` | `const deliveryKey = (e: { raw: { messages?: { id?: string }[] } }) => e.raw.messages?.[0]?.id` | Key for a click or reaction delivery, used to drop redeliveries. Store in your KeyValueStore port with a TTL |
| `updateKey` | const | `out-of-scope` | `` const updateKey = (u: WhatsAppUpdate) => u.kind === 'status' ? `status:${u.messageId}:${u.status}` : u.kind === 'alias' ? `alias:${u.messageId}:${u.status}` : `id:${u.id}` `` | Key for a status, alias or id-change update, so a redelivered one is dropped |
| `WhatsAppPostOptions` | interface | `out-of-scope` | `type WhatsAppPostOptions = { linkPreview?: boolean; listButtonLabel?: string; buttonsSection?: string }` | Plain type. `linkPreview` maps to `preview_url` on text messages |
| `withPostOptions` | const | `not-needed` | `await post(thread, content, { linkPreview: false })` | Ambient scoped options become arguments (CC-03) |
| `parseMention` | const | `platform` | `const parseMention = (_slice: string): undefined => undefined` | WhatsApp has no mention tokens outside groups, so nothing parses; upstream's version also returns nothing |

## You already have this

The recipe machinery of a bot framework, as one bot-SDK call per row.

**Already in the language or runtime** (`platform`, 4)

- `WhatsAppChat.outsideWindow` → `const outsideWindow = 'outside_window'`, used as the `detail` of a `Forbidden` failure raised on Graph error code 131047
- `WhatsAppChat.thread` → `` const thread = (p: { phoneNumberId: string; user: string }): ThreadRef => ({ platform: 'whatsapp', id: `${p.phoneNumberId}/u/${p.user}` }) ``
- `WhatsAppChat.parts` → `const parts = (t: ThreadRef) => { if (t.platform !== 'whatsapp') return undefined; const [phoneNumberId, kind, id] = t.id.split('/'); return { phoneNumberId, kind: kind === 'g' ? 'group' : 'user', id } }`
- `WhatsAppChat.parseMention` → `const parseMention = (_slice: string): undefined => undefined`

**The concept is gone; write this instead** (`not-needed`, 2)

- `WhatsAppChat.layer` → `wire({ whatsapp: ({ config }: { config: Config }) => whatsappPort({ accessToken: config.waToken, phoneNumberId: config.waPhoneNumberId }) })`
- `WhatsAppChat.withPostOptions` → `await post(thread, content, { linkPreview: false })`

**Not ours to ship; write or use this instead** (`out-of-scope`, 8)

- `WhatsAppChat.Template` → `type Template = { name: string; language: string; components?: unknown[] }` posted as `{ messaging_product: 'whatsapp', to, type: 'template', template: { name, language: { code: language }, components } }`
- `WhatsAppChat.Inbound` → `type Inbound = { kind: 'message' | 'reaction' | 'click' | 'status' | 'userIdChanged' | 'alias'; … }` (a `kind`-discriminated union)
- `WhatsAppChat.WhatsAppChat` → `` const sendTemplate = (to: string, t: Template) => graph('`${phoneNumberId}/messages`', { method: 'POST', body: … }); const markRead = (messageId: string) => graph('`${phoneNumberId}/messages`', { method: 'POST', body: { messaging_product: 'whatsapp', status: 'read', message_id: messageId } }) ``
- `WhatsAppChat.layerWebhook` → `app.get('/whatsapp', (c) => c.req.query('hub.verify_token') === verifyToken ? c.text(c.req.query('hub.challenge') ?? '') : c.text('', 403)); app.post('/whatsapp', async (c) => { const raw = await c.req.text(); if (!(await verifyHmacSha256(raw, c.req.header('x-hub-signature-256'), appSecret))) return c.text('', 401); … })`
- `WhatsAppChat.normalize` → `const toEvents = (envelope: unknown, ctx: { phoneNumberId: string }): ChatEvent[] => …`, validated with `decode(WebhookEnvelope)(raw)`
- `WhatsAppChat.deliveryKey` → `const deliveryKey = (e: { raw: { messages?: { id?: string }[] } }) => e.raw.messages?.[0]?.id`
- `WhatsAppChat.updateKey` → `` const updateKey = (u: WhatsAppUpdate) => u.kind === 'status' ? `status:${u.messageId}:${u.status}` : u.kind === 'alias' ? `alias:${u.messageId}:${u.status}` : `id:${u.id}` ``
- `WhatsAppChat.WhatsAppPostOptions` → `type WhatsAppPostOptions = { linkPreview?: boolean; listButtonLabel?: string; buttonsSection?: string }`

## Use these instead

A schema for every webhook shape, so a status tick can have a tag. Valibot was already free.

- [`@great-detail/whatsapp`](https://www.npmjs.com/package/@great-detail/whatsapp): typed client for the WhatsApp Business Cloud API; async functions, MIT, tracks Graph API versions.
- [`whatsapp-api-js`](https://www.npmjs.com/package/whatsapp-api-js): Cloud API client with webhook parsing and message builders; framework neutral; typed message and webhook shapes.
- [`hono`](https://www.npmjs.com/package/hono): the HTTP router for the webhook route; Web-standard `Request`/`Response`, runs on Workers, Node, Bun.

## Notes and gaps

- Chat recipes follow C13 (`effect/chat`): out of scope, an app-owned `ChatPort` in `deps` per platform. C13 left no open Q-ids, so the fate is recorded as assumed. Whether better-effect ships any recipe or only recipes is user-owned (H1 §6, package-or-recipe): Q-C06-01.
- Webhook routes acknowledge fast and process after. Work that outlives the response is detached work (Q-C08-04); on serverless hosts who flushes telemetry is Q-C24-01.
- Layers, services and scoped post options have no counterpart (CC-03, CC-08): dependencies are keys in `wire`, options are arguments.

---
<!-- file: api/packages/chat/whatsapp/WhatsAppGraphApi.md -->

# packages/chat/whatsapp/WhatsAppGraphApi → better-effect

Upstream purpose: A minimal Meta Graph API client for WhatsApp: one call method with path, HTTP verb, JSON or form body and query params, a system-user access token, error mapping to typed chat errors, retry only for safe calls, and a default base URL pinned to the Graph version the recipe was written for.

Module disposition: out-of-scope → a `graph(path, { method, body })` function over `fetch` owned by the app, or `@great-detail/whatsapp`

Package fate: see package summary (`packages/chat/whatsapp/index`)

## Exports (5)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `CallOptions` | interface | `out-of-scope` | `type CallOptions = { method?: 'GET' \| 'POST' \| 'DELETE'; body?: Record<string, unknown>; form?: FormData; params?: Record<string, string>; write?: boolean; retry?: boolean }` | `FormData` is the Web one (media uploads) |
| `WhatsAppGraphApi` | class | `out-of-scope` | `` const graph = async (path: string, o: CallOptions = {}, signal?: AbortSignal) => { const url = new URL(`${baseUrl}/${path}`); for (const [k, v] of Object.entries(o.params ?? {})) url.searchParams.set(k, v); const r = await fetch(url, { method: o.method ?? 'GET', headers: { authorization: `Bearer ${token}` }, body: o.form ?? (o.body ? JSON.stringify(o.body) : undefined), signal }); … } `` | Graph errors come as `{ error: { code, message } }`; map codes (131047 outside window, 4/80007 rate limit) to tagged failures |
| `defaultBaseUrl` | const | `platform` | `const baseUrl = 'https://graph.facebook.com/v24.0'` | A string constant; bump the version on your own schedule (Meta retires versions roughly every two years) |
| `make` | const | `not-needed` | `const graph = makeGraph({ accessToken, baseUrl })` (plain factory) | No generator wrapper needed |
| `layer` | const | `not-needed` | `wire({ graph: ({ config }: { config: Config }) => makeGraph({ accessToken: config.waToken }) })` | No layers (CC-08) |

## You already have this

The recipe machinery of a bot framework, as one bot-SDK call per row.

**Already in the language or runtime** (`platform`, 1)

- `WhatsAppGraphApi.defaultBaseUrl` → `const baseUrl = 'https://graph.facebook.com/v24.0'`

**The concept is gone; write this instead** (`not-needed`, 2)

- `WhatsAppGraphApi.make` → `const graph = makeGraph({ accessToken, baseUrl })` (plain factory)
- `WhatsAppGraphApi.layer` → `wire({ graph: ({ config }: { config: Config }) => makeGraph({ accessToken: config.waToken }) })`

**Not ours to ship; write or use this instead** (`out-of-scope`, 2)

- `WhatsAppGraphApi.CallOptions` → `type CallOptions = { method?: 'GET' | 'POST' | 'DELETE'; body?: Record<string, unknown>; form?: FormData; params?: Record<string, string>; write?: boolean; retry?: boolean }`
- `WhatsAppGraphApi.WhatsAppGraphApi` → `` const graph = async (path: string, o: CallOptions = {}, signal?: AbortSignal) => { const url = new URL(`${baseUrl}/${path}`); for (const [k, v] of Object.entries(o.params ?? {})) url.searchParams.set(k, v); const r = await fetch(url, { method: o.method ?? 'GET', headers: { authorization: `Bearer ${token}` }, body: o.form ?? (o.body ? JSON.stringify(o.body) : undefined), signal }); … } ``

## Use these instead

A schema for every webhook shape, so a status tick can have a tag. Valibot was already free.

- [`@great-detail/whatsapp`](https://www.npmjs.com/package/@great-detail/whatsapp): typed WhatsApp Cloud API client; handles versions and uploads; plain promises.
- [`whatsapp-api-js`](https://www.npmjs.com/package/whatsapp-api-js): Cloud API client and message builders; framework neutral.

## Notes and gaps

- Chat recipes follow C13 (`effect/chat`): out of scope, an app-owned `ChatPort` in `deps` per platform. C13 left no open Q-ids, so the fate is recorded as assumed. Whether better-effect ships any recipe or only recipes is user-owned (H1 §6, package-or-recipe): Q-C06-01.
- Webhook routes acknowledge fast and process after. Work that outlives the response is detached work (Q-C08-04); on serverless hosts who flushes telemetry is Q-C24-01.
- Layers, services and scoped post options have no counterpart (CC-03, CC-08): dependencies are keys in `wire`, options are arguments.

---
<!-- file: api/packages/chat/whatsapp/WhatsAppUpdate.md -->

# packages/chat/whatsapp/WhatsAppUpdate → better-effect

Upstream purpose: Schemas and types for the WhatsApp webhook updates that are not messages: delivery status of a message the business sent, a user's changed phone number or business-scoped id, an alias linking a phone number to a business-scoped id, and the union of the three.

Module disposition: standard → valibot schemas for the three updates and their `kind`-discriminated union, decoded with `decode(WhatsAppUpdate)(raw)`

Package fate: see package summary (`packages/chat/whatsapp/index`)

## Exports (8)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Status` | const | `standard` | `const Status = z.object({ kind: z.literal('status'), messageId: z.string(), status: z.enum(['sent','delivered','read','failed']), timestamp: z.optional(z.date()), reason: z.optional(ChatFailureSchema), phone: z.optional(z.string()), userId: z.optional(z.string()), raw: z.unknown() })` | Upstream tags with `name`; better-effect data unions use `kind` (failures are told apart by the platform `name` field (DL-58)). Optional is `T \| undefined`, time is `Date` |
| `Status` | type | `standard` | `type Status = z.output<typeof Status>` | The type comes from the schema, so they cannot drift |
| `UserIdChanged` | const | `standard` | `const UserIdChanged = z.object({ kind: z.literal('userIdChanged'), id: z.string(), change: z.enum(['user_changed_number','user_changed_user_id']), userId: z.optional(z.string()), previousUserId: z.optional(z.string()), phone: z.optional(z.string()), previousPhone: z.optional(z.string()), timestamp: z.optional(z.date()), raw: z.unknown() })` | Fires when a user changes number or adopts a business-scoped id; update your contact table |
| `UserIdChanged` | type | `standard` | `type UserIdChanged = z.output<typeof UserIdChanged>` | Inferred type |
| `Alias` | const | `standard` | `const Alias = z.object({ kind: z.literal('alias'), phone: z.string(), userId: z.string(), messageId: z.string(), status: z.enum(['sent','delivered','read']), raw: z.unknown() })` | Links one phone number to one business-scoped user id |
| `Alias` | type | `standard` | `type Alias = z.output<typeof Alias>` | Inferred type |
| `WhatsAppUpdate` | const | `standard` | `const WhatsAppUpdate = z.discriminatedUnion('kind', [Status, UserIdChanged, Alias])` | `z.discriminatedUnion` discriminates on `kind`; `switch (u.kind)` then narrows |
| `WhatsAppUpdate` | type | `standard` | `type WhatsAppUpdate = z.output<typeof WhatsAppUpdate>` | Inferred type. Webhook timestamps arrive as epoch strings, so add a `z.pipe(z.string(), z.transform())` step where you need `Date`. Strings as dates and Standard Schema transforms are decode-direction only (Q-C08-11 for encode) |

## You already have this

The recipe machinery of a bot framework, as one bot-SDK call per row.

**Replaced by an open standard (Standard Schema)** (`standard`, 8)

- `WhatsAppUpdate.Status` → `const Status = z.object({ kind: z.literal('status'), messageId: z.string(), status: z.enum(['sent','delivered','read','failed']), timestamp: z.optional(z.date()), reason: z.optional(ChatFailureSchema), phone: z.optional(z.string()), userId: z.optional(z.string()), raw: z.unknown() })`
- `WhatsAppUpdate.Status` → `type Status = z.output<typeof Status>`
- `WhatsAppUpdate.UserIdChanged` → `const UserIdChanged = z.object({ kind: z.literal('userIdChanged'), id: z.string(), change: z.enum(['user_changed_number','user_changed_user_id']), userId: z.optional(z.string()), previousUserId: z.optional(z.string()), phone: z.optional(z.string()), previousPhone: z.optional(z.string()), timestamp: z.optional(z.date()), raw: z.unknown() })`
- `WhatsAppUpdate.UserIdChanged` → `type UserIdChanged = z.output<typeof UserIdChanged>`
- `WhatsAppUpdate.Alias` → `const Alias = z.object({ kind: z.literal('alias'), phone: z.string(), userId: z.string(), messageId: z.string(), status: z.enum(['sent','delivered','read']), raw: z.unknown() })`
- `WhatsAppUpdate.Alias` → `type Alias = z.output<typeof Alias>`
- `WhatsAppUpdate.WhatsAppUpdate` → `const WhatsAppUpdate = z.discriminatedUnion('kind', [Status, UserIdChanged, Alias])`
- `WhatsAppUpdate.WhatsAppUpdate` → `type WhatsAppUpdate = z.output<typeof WhatsAppUpdate>`

## Use these instead

A schema for every webhook shape, so a status tick can have a tag. Valibot was already free.

- [`valibot`](https://www.npmjs.com/package/valibot): small modular validator that implements Standard Schema; `z.output` gives the type; works with `decode(schema)(input)`.
- [`zod`](https://www.npmjs.com/package/zod): Standard Schema validator with a large ecosystem; drop-in alternative; same `decode` call.
- [`@great-detail/whatsapp`](https://www.npmjs.com/package/@great-detail/whatsapp): webhook payload types for the Cloud API; use when you want vendor types instead of writing schemas.

## Notes and gaps

- Chat recipes follow C13 (`effect/chat`): out of scope, an app-owned `ChatPort` in `deps` per platform. C13 left no open Q-ids, so the fate is recorded as assumed. Whether better-effect ships any recipe or only recipes is user-owned (H1 §6, package-or-recipe): Q-C06-01.
- Webhook routes acknowledge fast and process after. Work that outlives the response is detached work (Q-C08-04); on serverless hosts who flushes telemetry is Q-C24-01.
- Layers, services and scoped post options have no counterpart (CC-03, CC-08): dependencies are keys in `wire`, options are arguments.
- Schemas are decode-direction; encoding a WhatsApp update back to wire form is not needed (Q-C08-11 covers encode generally).

---
<!-- file: api/packages/chat/whatsapp/index.md -->

# packages/chat/whatsapp/index → better-effect

Upstream purpose: The package entry point: re-exports WhatsAppChat, WhatsAppGraphApi and WhatsAppUpdate as namespaces.

Module disposition: out-of-scope → no `@better-effect/*` package; `fetch` to the Graph API or `@great-detail/whatsapp` in your own `whatsapp-port.ts`

Package fate: out of scope (assumed from C13; `@effect/chat-whatsapp` is an app-owned `ChatPort` over the Graph API). package-or-recipe is user-owned, Q-C06-01

## Exports (3)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `WhatsAppChat` | namespace-re-export:./WhatsAppChat.ts | `out-of-scope` | No namespace to import; see `WhatsAppChat`: `graph('<phoneNumberId>/messages', { method: 'POST', body })` | No namespace barrels (C-06); the area is not shipped |
| `WhatsAppGraphApi` | namespace-re-export:./WhatsAppGraphApi.ts | `out-of-scope` | No namespace to import; see `WhatsAppGraphApi`: `graph(path, options)` | No namespace barrels (C-06); the area is not shipped |
| `WhatsAppUpdate` | namespace-re-export:./WhatsAppUpdate.ts | `out-of-scope` | No namespace to import; see `WhatsAppUpdate`: `z.discriminatedUnion('kind', [Status, UserIdChanged, Alias])` | No namespace barrels (C-06); the area is not shipped |

## You already have this

A barrel file for a bot recipe. The import line is the whole feature.

**Not ours to ship; write or use this instead** (`out-of-scope`, 3)

- `index.WhatsAppChat` → No namespace to import; see `WhatsAppChat`: `graph('<phoneNumberId>/messages', { method: 'POST', body })`
- `index.WhatsAppGraphApi` → No namespace to import; see `WhatsAppGraphApi`: `graph(path, options)`
- `index.WhatsAppUpdate` → No namespace to import; see `WhatsAppUpdate`: `z.discriminatedUnion('kind', [Status, UserIdChanged, Alias])`

## Use these instead

A schema for every webhook shape, so a status tick can have a tag. Valibot was already free.

- [`@great-detail/whatsapp`](https://www.npmjs.com/package/@great-detail/whatsapp): WhatsApp Cloud API client; plain promises.
- [`whatsapp-api-js`](https://www.npmjs.com/package/whatsapp-api-js): Cloud API client and webhook parsing; framework neutral.
- [`hono`](https://www.npmjs.com/package/hono): webhook routing; Web-standard handlers.

## Notes and gaps

- Chat recipes follow C13 (`effect/chat`): out of scope, an app-owned `ChatPort` in `deps` per platform. C13 left no open Q-ids, so the fate is recorded as assumed. Whether better-effect ships any recipe or only recipes is user-owned (H1 §6, package-or-recipe): Q-C06-01.
- Webhook routes acknowledge fast and process after. Work that outlives the response is detached work (Q-C08-04); on serverless hosts who flushes telemetry is Q-C24-01.
- Layers, services and scoped post options have no counterpart (CC-03, CC-08): dependencies are keys in `wire`, options are arguments.
