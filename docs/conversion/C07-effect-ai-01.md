# Conversion bundle C07-effect-ai-01 (effect/ai core (LanguageModel, Tool, Prompt, Response, MCP, AG-UI) (R6 ledger fixes 29 Nov))


---
<!-- file: api/packages/effect/ai/AgUi.md -->

# packages/effect/ai/AgUi → better-effect

Upstream purpose: Three converters between upstream's AI data model and AG-UI: run input messages to a prompt (dropping client-supplied system and developer messages unless told to trust them), streamed response parts to AG-UI events (text, reasoning, tool call start / args / end, tool results, a generic run error), and a wrapper that brackets an event stream with run-started and run-finished events and turns a failure into a run error.

Module disposition: out-of-scope → an app-owned mapper (about forty lines, shown below) from AI SDK stream parts to `@ag-ui/core` events; better-effect ships no AG-UI package unless Q-C07-07 says otherwise. When the front end is not an AG-UI client, `result.toUIMessageStreamResponse()` from the AI SDK replaces all of it

Package fate: see package summary (`ai/index`): the `effect/unstable/ai` subpath becomes the AI recipe (`airlocks/ai.ts`) over the Vercel AI SDK (proposed, N-C07-01) and the MCP recipes (`airlocks/mcp-client.ts`, `airlocks/mcp-server.ts`) over the official MCP SDK (proposed, N-C07-06); AG-UI, tokenizers and agent frameworks are out of scope. There is no `@better-effect/ai` (DL-05)

## Exports (3)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `toPrompt` | const | `out-of-scope` | `const messages = toModelMessages(input.messages)` (recipe): user and assistant messages become `ModelMessage`s; system and developer messages sent by the client are dropped | Keep upstream's safety default: instructions arriving from a browser are untrusted input. Server-side instructions go in `instructions` on the call |
| `fromStreamParts` | const | `out-of-scope` | `for await (const event of toAgUiEvents(parts, { threadId, runId })) …` (recipe): a `switch` over `part.type` yielding `@ag-ui/core` events | An async generator is pulled by the response stream, so backpressure reaches the model stream. The error branch sends a fixed message, as upstream does |
| `withRunLifecycle` | const | `out-of-scope` | The first and last `yield` of `toAgUiEvents`: `RUN_STARTED` before the loop, `RUN_FINISHED` after it, `RUN_ERROR` and `return` on an error part | Lifecycle bracketing is two lines in the same generator. A thrown defect ends the response stream; whether a typed stream failure exists at all is Q-C08-10 |

## You already have this

Glue between two event vocabularies. It is a `switch` statement, and it is yours to keep.

**Not our product area; write this instead** (`out-of-scope`, 3)

- `AgUi.toPrompt` → `const messages = toModelMessages(input.messages)` (recipe): user and assistant messages become `ModelMessage`s; system and developer messages sent by the client are dropped
- `AgUi.fromStreamParts` → `for await (const event of toAgUiEvents(parts, { threadId, runId })) …` (recipe): a `switch` over `part.type` yielding `@ag-ui/core` events
- `AgUi.withRunLifecycle` → The first and last `yield` of `toAgUiEvents`: `RUN_STARTED` before the loop, `RUN_FINISHED` after it, `RUN_ERROR` and `return` on an error part

## Use these instead

`AgUi`: a mapper between two streams. Types from the protocol package, the `switch` from you.

- [@ag-ui/core](https://www.npmjs.com/package/@ag-ui/core): the AG-UI protocol's own types (`RunAgentInput`, `AGUIEvent`, `Message`, `EventType`) and, under `@ag-ui/core/schemas`, a Zod schema per type. Fits because: types and Standard Schemas from the protocol's maintainers; `decode(RunAgentInputSchema)` works unchanged
- [@ag-ui/encoder](https://www.npmjs.com/package/@ag-ui/encoder): `EventEncoder`: frames events as Server-Sent Events (or the binary encoding when the client accepts it). Fits because: a pure function of an event; the response body is a Web `ReadableStream`
- [@copilotkit/runtime](https://www.npmjs.com/package/@copilotkit/runtime): a ready-made AG-UI back end runtime, if you would rather not own the mapper. Fits because: plain HTTP endpoint next to your routes; ops are called from its actions

### Recipe: AI SDK stream parts → AG-UI events, served from Hono

Type-checked against `@ag-ui/core@1.0.5`, `@ag-ui/encoder@1.0.5`, `ai@7.0.184` and `hono@4`. `stream` is the proposed helper from `ai/LanguageModel` (N-C07-05); without it, call `streamText` and read `result.stream`.

```ts reference
import { EventType } from '@ag-ui/core';
import type { AGUIEvent, Message, RunAgentInput } from '@ag-ui/core';
import { RunAgentInputSchema } from '@ag-ui/core/schemas';
import { EventEncoder } from '@ag-ui/encoder';
import type { ModelMessage, TextStreamPart, ToolSet } from 'ai';

// upstream `toPrompt`
export const toModelMessages = (messages: Message[]): ModelMessage[] =>
  messages.flatMap((m): ModelMessage[] => {
    if (m.role === 'user') return [{ role: 'user', content: typeof m.content === 'string' ? m.content : '' }];
    if (m.role === 'assistant') return [{ role: 'assistant', content: m.content ?? '' }];
    return []; // system / developer messages from a client are untrusted and dropped; tool and multimodal content left out for brevity
  });

// upstream `fromStreamParts` + `withRunLifecycle`
export async function* toAgUiEvents(parts: AsyncIterable<TextStreamPart<ToolSet>>, ids: { threadId: string; runId: string }): AsyncGenerator<AGUIEvent> {
  yield { type: EventType.RUN_STARTED, threadId: ids.threadId, runId: ids.runId };
  for await (const part of parts) {
    switch (part.type) {
      case 'text-start': yield { type: EventType.TEXT_MESSAGE_START, messageId: part.id, role: 'assistant' }; break;
      case 'text-delta': yield { type: EventType.TEXT_MESSAGE_CONTENT, messageId: part.id, delta: part.text }; break;
      case 'text-end': yield { type: EventType.TEXT_MESSAGE_END, messageId: part.id }; break;
      case 'tool-input-start': yield { type: EventType.TOOL_CALL_START, toolCallId: part.id, toolCallName: part.toolName }; break;
      case 'tool-input-delta': yield { type: EventType.TOOL_CALL_ARGS, toolCallId: part.id, delta: part.delta }; break;
      case 'tool-input-end': yield { type: EventType.TOOL_CALL_END, toolCallId: part.id }; break;
      case 'tool-result': yield { type: EventType.TOOL_CALL_RESULT, messageId: crypto.randomUUID(), toolCallId: part.toolCallId, content: JSON.stringify(part.output) }; break;
      case 'error': yield { type: EventType.RUN_ERROR, message: 'The model call failed' }; return; // log part.error on the server; never send it
    }
  }
  yield { type: EventType.RUN_FINISHED, threadId: ids.threadId, runId: ids.runId };
}

// upstream `AgUiServer.layerHttp`
app.post('/agent', async (c) => {
  const parsed = z.safeParse(RunAgentInputSchema, await c.req.json());
  if (!parsed.success) return c.json({ error: 'Invalid AG-UI run input' }, 400);
  const input: RunAgentInput = parsed.data;
  const started = await run(stream({ messages: toModelMessages(input.messages), tools }), unwrap(await run(wired)), { signal: c.req.raw.signal });
  if (!started.ok) return c.json({ error: started.error.name }, 502);
  const encoder = new EventEncoder();
  const events = toAgUiEvents(started.value, input);
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      const next = await events.next();
      if (next.done) controller.close();
      else controller.enqueue(new TextEncoder().encode(encoder.encodeSSE(next.value)));
    },
    cancel: () => { void events.return(undefined); },
  });
  return new Response(body, { headers: { 'content-type': encoder.getContentType() } });
});
```

## Notes and gaps

- The recipe covers the same event families as upstream's converter except reasoning (map `reasoning-start` / `-delta` / `-end` to the `REASONING_*` events the same way) and tool calls that arrive without streamed input (emit start, args and end from the `tool-call` part).
- Front-end tools: AG-UI lets the client offer tools (`input.tools`). Pass them to the model as tools without `execute` (`dynamicTool`-style definitions built from their JSON Schema with `jsonSchema(…)`); the calls travel to the client as `TOOL_CALL_*` events.
- State events (`STATE_SNAPSHOT`, `STATE_DELTA` with JSON Patch) are application-specific and have no counterpart in model stream parts; emit them from your own code. Libraries for the patch: `fast-json-patch`, `rfc6902`.
- Open: Q-C07-07 (user-owned, package-or-recipe): AG-UI. G2 has no recipe for it and upstream's server is a thin layer over its HTTP API package. Candidates: (a) out of scope with a recipe: types and schemas from `@ag-ui/core`, `EventEncoder` from `@ag-ui/encoder`, a forty-line mapper from AI SDK stream parts to AG-UI events, one Hono route (assumed here); (b) a user-owned agui recipe (DL-05; not listed in recipes-plan.md, name open) (`airlocks/agui.ts`) shipping that mapper and a `runAgent(op)` route helper. The mapper is the only real code; the AI SDK's own UI stream (`toUIMessageStreamResponse()`) is the alternative when the front end is not an AG-UI client

---
<!-- file: api/packages/effect/ai/AgUiSchema.md -->

# packages/effect/ai/AgUiSchema → better-effect

Upstream purpose: Upstream's transcription of the AG-UI protocol (the event stream between an agent back end and a user-facing front end) as schemas: the run input (thread, run, messages, tools, context, state, resume entries), message types per role, multimodal content parts and their sources, and every event: run lifecycle, steps, streamed text and reasoning messages, tool calls and results, state and message snapshots and JSON Patch deltas, activity, sub-agents, raw and custom events, plus the protocol version constant.

Module disposition: standard → the AG-UI protocol package: types from `@ag-ui/core`, one schema per type from `@ag-ui/core/schemas` (`<Name>Schema`), `PROTOCOL_VERSION` for the version. Every export maps by name

Package fate: see package summary (`ai/index`): the `effect/unstable/ai` subpath becomes the AI recipe (`airlocks/ai.ts`) over the Vercel AI SDK (proposed, N-C07-01) and the MCP recipes (`airlocks/mcp-client.ts`, `airlocks/mcp-server.ts`) over the official MCP SDK (proposed, N-C07-06); AG-UI, tokenizers and agent frameworks are out of scope. There is no `@better-effect/ai` (DL-05)

## Exports (123)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `protocolVersion` | const | `standard` | `import { PROTOCOL_VERSION } from '@ag-ui/core'` | The protocol version the installed package implements (`'1.0'` in `@ag-ui/core@1.0.5`, the same value upstream declares) |
| `Metadata` | const | `standard` | `import { MetadataSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(MetadataSchema)(value))` | AG-UI protocol schema from the protocol's own package (a Zod schema, therefore a Standard Schema) |
| `Metadata` | type | `standard` | `import type { Metadata } from '@ag-ui/core'` | AG-UI protocol type from the protocol's own package |
| `DataSource` | const | `standard` | `import { DataSourceSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(DataSourceSchema)(value))` | AG-UI protocol schema from the protocol's own package (a Zod schema, therefore a Standard Schema) |
| `DataSource` | type | `standard` | `import type { DataSource } from '@ag-ui/core'` | AG-UI protocol type from the protocol's own package |
| `UrlSource` | const | `standard` | `import { UrlSourceSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(UrlSourceSchema)(value))` | AG-UI protocol schema from the protocol's own package (a Zod schema, therefore a Standard Schema) |
| `UrlSource` | type | `standard` | `import type { UrlSource } from '@ag-ui/core'` | AG-UI protocol type from the protocol's own package |
| `FileSource` | const | `standard` | `import { FileSourceSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(FileSourceSchema)(value))` | AG-UI protocol schema from the protocol's own package (a Zod schema, therefore a Standard Schema) |
| `FileSource` | type | `standard` | `import type { FileSource } from '@ag-ui/core'` | AG-UI protocol type from the protocol's own package |
| `PartSource` | const | `standard` | `import { PartSourceSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(PartSourceSchema)(value))` | AG-UI protocol schema from the protocol's own package (a Zod schema, therefore a Standard Schema) |
| `PartSource` | type | `standard` | `import type { PartSource } from '@ag-ui/core'` | AG-UI protocol type from the protocol's own package |
| `TextPart` | const | `standard` | `import { TextPartSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(TextPartSchema)(value))` | AG-UI protocol schema from the protocol's own package (a Zod schema, therefore a Standard Schema) |
| `TextPart` | type | `standard` | `import type { TextPart } from '@ag-ui/core'` | AG-UI protocol type from the protocol's own package |
| `ImagePart` | const | `standard` | `import { ImagePartSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(ImagePartSchema)(value))` | AG-UI protocol schema from the protocol's own package (a Zod schema, therefore a Standard Schema) |
| `ImagePart` | type | `standard` | `import type { ImagePart } from '@ag-ui/core'` | AG-UI protocol type from the protocol's own package |
| `AudioPart` | const | `standard` | `import { AudioPartSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(AudioPartSchema)(value))` | AG-UI protocol schema from the protocol's own package (a Zod schema, therefore a Standard Schema) |
| `AudioPart` | type | `standard` | `import type { AudioPart } from '@ag-ui/core'` | AG-UI protocol type from the protocol's own package |
| `VideoPart` | const | `standard` | `import { VideoPartSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(VideoPartSchema)(value))` | AG-UI protocol schema from the protocol's own package (a Zod schema, therefore a Standard Schema) |
| `VideoPart` | type | `standard` | `import type { VideoPart } from '@ag-ui/core'` | AG-UI protocol type from the protocol's own package |
| `DocumentPart` | const | `standard` | `import { DocumentPartSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(DocumentPartSchema)(value))` | AG-UI protocol schema from the protocol's own package (a Zod schema, therefore a Standard Schema) |
| `DocumentPart` | type | `standard` | `import type { DocumentPart } from '@ag-ui/core'` | AG-UI protocol type from the protocol's own package |
| `ContentPart` | const | `standard` | `import { ContentPartSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(ContentPartSchema)(value))` | AG-UI protocol schema from the protocol's own package (a Zod schema, therefore a Standard Schema) |
| `ContentPart` | type | `standard` | `import type { ContentPart } from '@ag-ui/core'` | AG-UI protocol type from the protocol's own package |
| `DeveloperMessage` | const | `standard` | `import { DeveloperMessageSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(DeveloperMessageSchema)(value))` | AG-UI protocol schema from the protocol's own package (a Zod schema, therefore a Standard Schema) |
| `DeveloperMessage` | type | `standard` | `import type { DeveloperMessage } from '@ag-ui/core'` | AG-UI protocol type from the protocol's own package |
| `SystemMessage` | const | `standard` | `import { SystemMessageSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(SystemMessageSchema)(value))` | AG-UI protocol schema from the protocol's own package (a Zod schema, therefore a Standard Schema) |
| `SystemMessage` | type | `standard` | `import type { SystemMessage } from '@ag-ui/core'` | AG-UI protocol type from the protocol's own package |
| `ToolCall` | const | `standard` | `import { ToolCallSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(ToolCallSchema)(value))` | AG-UI protocol schema from the protocol's own package (a Zod schema, therefore a Standard Schema) |
| `ToolCall` | type | `standard` | `import type { ToolCall } from '@ag-ui/core'` | AG-UI protocol type from the protocol's own package |
| `AssistantMessage` | const | `standard` | `import { AssistantMessageSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(AssistantMessageSchema)(value))` | AG-UI protocol schema from the protocol's own package (a Zod schema, therefore a Standard Schema) |
| `AssistantMessage` | type | `standard` | `import type { AssistantMessage } from '@ag-ui/core'` | AG-UI protocol type from the protocol's own package |
| `UserMessage` | const | `standard` | `import { UserMessageSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(UserMessageSchema)(value))` | AG-UI protocol schema from the protocol's own package (a Zod schema, therefore a Standard Schema) |
| `UserMessage` | type | `standard` | `import type { UserMessage } from '@ag-ui/core'` | AG-UI protocol type from the protocol's own package |
| `ToolMessage` | const | `standard` | `import { ToolMessageSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(ToolMessageSchema)(value))` | AG-UI protocol schema from the protocol's own package (a Zod schema, therefore a Standard Schema) |
| `ToolMessage` | type | `standard` | `import type { ToolMessage } from '@ag-ui/core'` | AG-UI protocol type from the protocol's own package |
| `ActivityMessage` | const | `standard` | `import { ActivityMessageSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(ActivityMessageSchema)(value))` | AG-UI protocol schema from the protocol's own package (a Zod schema, therefore a Standard Schema) |
| `ActivityMessage` | type | `standard` | `import type { ActivityMessage } from '@ag-ui/core'` | AG-UI protocol type from the protocol's own package |
| `ReasoningMessage` | const | `standard` | `import { ReasoningMessageSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(ReasoningMessageSchema)(value))` | AG-UI protocol schema from the protocol's own package (a Zod schema, therefore a Standard Schema) |
| `ReasoningMessage` | type | `standard` | `import type { ReasoningMessage } from '@ag-ui/core'` | AG-UI protocol type from the protocol's own package |
| `Message` | const | `standard` | `import { MessageSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(MessageSchema)(value))` | AG-UI protocol schema from the protocol's own package (a Zod schema, therefore a Standard Schema) |
| `Message` | type | `standard` | `import type { Message } from '@ag-ui/core'` | AG-UI protocol type from the protocol's own package |
| `Tool` | const | `standard` | `import { ToolSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(ToolSchema)(value))` | AG-UI protocol schema from the protocol's own package (a Zod schema, therefore a Standard Schema) |
| `Tool` | type | `standard` | `import type { Tool } from '@ag-ui/core'` | AG-UI protocol type from the protocol's own package |
| `Context` | const | `standard` | `import { ContextSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(ContextSchema)(value))` | AG-UI protocol schema from the protocol's own package (a Zod schema, therefore a Standard Schema) |
| `Context` | type | `standard` | `import type { Context } from '@ag-ui/core'` | AG-UI protocol type from the protocol's own package |
| `ResumeEntry` | const | `standard` | `import { ResumeEntrySchema } from '@ag-ui/core/schemas'`; use: `await use(decode(ResumeEntrySchema)(value))` | AG-UI protocol schema from the protocol's own package (a Zod schema, therefore a Standard Schema) |
| `ResumeEntry` | type | `standard` | `import type { ResumeEntry } from '@ag-ui/core'` | AG-UI protocol type from the protocol's own package |
| `RunAgentInput` | const | `standard` | `import { RunAgentInputSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(RunAgentInputSchema)(value))` | AG-UI protocol schema from the protocol's own package (a Zod schema, therefore a Standard Schema) |
| `RunAgentInput` | type | `standard` | `import type { RunAgentInput } from '@ag-ui/core'` | AG-UI protocol type from the protocol's own package |
| `TextMessageRole` | const | `standard` | `import { TextMessageRoleSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(TextMessageRoleSchema)(value))` | AG-UI protocol schema from the protocol's own package (a Zod schema, therefore a Standard Schema) |
| `TextMessageRole` | type | `standard` | `import type { TextMessageRole } from '@ag-ui/core'` | AG-UI protocol type from the protocol's own package |
| `TextMessageStartEvent` | const | `standard` | `import { TextMessageStartEventSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(TextMessageStartEventSchema)(value))` | AG-UI protocol schema from the protocol's own package (a Zod schema, therefore a Standard Schema) |
| `TextMessageStartEvent` | type | `standard` | `import type { TextMessageStartEvent } from '@ag-ui/core'` | AG-UI protocol type from the protocol's own package |
| `TextMessageContentEvent` | const | `standard` | `import { TextMessageContentEventSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(TextMessageContentEventSchema)(value))` | AG-UI protocol schema from the protocol's own package (a Zod schema, therefore a Standard Schema) |
| `TextMessageContentEvent` | type | `standard` | `import type { TextMessageContentEvent } from '@ag-ui/core'` | AG-UI protocol type from the protocol's own package |
| `TextMessageEndEvent` | const | `standard` | `import { TextMessageEndEventSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(TextMessageEndEventSchema)(value))` | AG-UI protocol schema from the protocol's own package (a Zod schema, therefore a Standard Schema) |
| `TextMessageEndEvent` | type | `standard` | `import type { TextMessageEndEvent } from '@ag-ui/core'` | AG-UI protocol type from the protocol's own package |
| `TextMessageChunkEvent` | const | `standard` | `import { TextMessageChunkEventSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(TextMessageChunkEventSchema)(value))` | AG-UI protocol schema from the protocol's own package (a Zod schema, therefore a Standard Schema) |
| `TextMessageChunkEvent` | type | `standard` | `import type { TextMessageChunkEvent } from '@ag-ui/core'` | AG-UI protocol type from the protocol's own package |
| `ToolCallStartEvent` | const | `standard` | `import { ToolCallStartEventSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(ToolCallStartEventSchema)(value))` | AG-UI protocol schema from the protocol's own package (a Zod schema, therefore a Standard Schema) |
| `ToolCallStartEvent` | type | `standard` | `import type { ToolCallStartEvent } from '@ag-ui/core'` | AG-UI protocol type from the protocol's own package |
| `ToolCallArgsEvent` | const | `standard` | `import { ToolCallArgsEventSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(ToolCallArgsEventSchema)(value))` | AG-UI protocol schema from the protocol's own package (a Zod schema, therefore a Standard Schema) |
| `ToolCallArgsEvent` | type | `standard` | `import type { ToolCallArgsEvent } from '@ag-ui/core'` | AG-UI protocol type from the protocol's own package |
| `ToolCallEndEvent` | const | `standard` | `import { ToolCallEndEventSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(ToolCallEndEventSchema)(value))` | AG-UI protocol schema from the protocol's own package (a Zod schema, therefore a Standard Schema) |
| `ToolCallEndEvent` | type | `standard` | `import type { ToolCallEndEvent } from '@ag-ui/core'` | AG-UI protocol type from the protocol's own package |
| `ToolCallChunkEvent` | const | `standard` | `import { ToolCallChunkEventSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(ToolCallChunkEventSchema)(value))` | AG-UI protocol schema from the protocol's own package (a Zod schema, therefore a Standard Schema) |
| `ToolCallChunkEvent` | type | `standard` | `import type { ToolCallChunkEvent } from '@ag-ui/core'` | AG-UI protocol type from the protocol's own package |
| `ToolCallResultEvent` | const | `standard` | `import { ToolCallResultEventSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(ToolCallResultEventSchema)(value))` | AG-UI protocol schema from the protocol's own package (a Zod schema, therefore a Standard Schema) |
| `ToolCallResultEvent` | type | `standard` | `import type { ToolCallResultEvent } from '@ag-ui/core'` | AG-UI protocol type from the protocol's own package |
| `JsonPatchOperation` | const | `standard` | `import { JsonPatchOperationSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(JsonPatchOperationSchema)(value))` | AG-UI protocol schema from the protocol's own package (a Zod schema, therefore a Standard Schema) |
| `JsonPatchOperation` | type | `standard` | `import type { JsonPatchOperation } from '@ag-ui/core'` | AG-UI protocol type from the protocol's own package |
| `StateSnapshotEvent` | const | `standard` | `import { StateSnapshotEventSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(StateSnapshotEventSchema)(value))` | AG-UI protocol schema from the protocol's own package (a Zod schema, therefore a Standard Schema) |
| `StateSnapshotEvent` | type | `standard` | `import type { StateSnapshotEvent } from '@ag-ui/core'` | AG-UI protocol type from the protocol's own package |
| `StateDeltaEvent` | const | `standard` | `import { StateDeltaEventSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(StateDeltaEventSchema)(value))` | AG-UI protocol schema from the protocol's own package (a Zod schema, therefore a Standard Schema) |
| `StateDeltaEvent` | type | `standard` | `import type { StateDeltaEvent } from '@ag-ui/core'` | AG-UI protocol type from the protocol's own package |
| `MessagesSnapshotEvent` | const | `standard` | `import { MessagesSnapshotEventSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(MessagesSnapshotEventSchema)(value))` | AG-UI protocol schema from the protocol's own package (a Zod schema, therefore a Standard Schema) |
| `MessagesSnapshotEvent` | type | `standard` | `import type { MessagesSnapshotEvent } from '@ag-ui/core'` | AG-UI protocol type from the protocol's own package |
| `ActivitySnapshotEvent` | const | `standard` | `import { ActivitySnapshotEventSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(ActivitySnapshotEventSchema)(value))` | AG-UI protocol schema from the protocol's own package (a Zod schema, therefore a Standard Schema) |
| `ActivitySnapshotEvent` | type | `standard` | `import type { ActivitySnapshotEvent } from '@ag-ui/core'` | AG-UI protocol type from the protocol's own package |
| `ActivityDeltaEvent` | const | `standard` | `import { ActivityDeltaEventSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(ActivityDeltaEventSchema)(value))` | AG-UI protocol schema from the protocol's own package (a Zod schema, therefore a Standard Schema) |
| `ActivityDeltaEvent` | type | `standard` | `import type { ActivityDeltaEvent } from '@ag-ui/core'` | AG-UI protocol type from the protocol's own package |
| `RawEvent` | const | `standard` | `import { RawEventSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(RawEventSchema)(value))` | AG-UI protocol schema from the protocol's own package (a Zod schema, therefore a Standard Schema) |
| `RawEvent` | type | `standard` | `import type { RawEvent } from '@ag-ui/core'` | AG-UI protocol type from the protocol's own package |
| `CustomEvent` | const | `standard` | `import { CustomEventSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(CustomEventSchema)(value))` | AG-UI protocol schema from the protocol's own package (a Zod schema, therefore a Standard Schema) |
| `CustomEvent` | type | `standard` | `import type { CustomEvent } from '@ag-ui/core'` | AG-UI protocol type from the protocol's own package |
| `RunStartedEvent` | const | `standard` | `import { RunStartedEventSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(RunStartedEventSchema)(value))` | AG-UI protocol schema from the protocol's own package (a Zod schema, therefore a Standard Schema) |
| `RunStartedEvent` | type | `standard` | `import type { RunStartedEvent } from '@ag-ui/core'` | AG-UI protocol type from the protocol's own package |
| `Interrupt` | const | `standard` | `import { InterruptSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(InterruptSchema)(value))` | AG-UI protocol schema from the protocol's own package (a Zod schema, therefore a Standard Schema) |
| `Interrupt` | type | `standard` | `import type { Interrupt } from '@ag-ui/core'` | AG-UI protocol type from the protocol's own package |
| `RunFinishedOutcome` | const | `standard` | `import { RunFinishedOutcomeSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(RunFinishedOutcomeSchema)(value))` | AG-UI protocol schema from the protocol's own package (a Zod schema, therefore a Standard Schema) |
| `RunFinishedOutcome` | type | `standard` | `import type { RunFinishedOutcome } from '@ag-ui/core'` | AG-UI protocol type from the protocol's own package |
| `TokenUsage` | const | `standard` | `import { TokenUsageSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(TokenUsageSchema)(value))` | AG-UI protocol schema from the protocol's own package (a Zod schema, therefore a Standard Schema) |
| `TokenUsage` | type | `standard` | `import type { TokenUsage } from '@ag-ui/core'` | AG-UI protocol type from the protocol's own package |
| `RunFinishedEvent` | const | `standard` | `import { RunFinishedEventSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(RunFinishedEventSchema)(value))` | AG-UI protocol schema from the protocol's own package (a Zod schema, therefore a Standard Schema) |
| `RunFinishedEvent` | type | `standard` | `import type { RunFinishedEvent } from '@ag-ui/core'` | AG-UI protocol type from the protocol's own package |
| `RunErrorEvent` | const | `standard` | `import { RunErrorEventSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(RunErrorEventSchema)(value))` | AG-UI protocol schema from the protocol's own package (a Zod schema, therefore a Standard Schema) |
| `RunErrorEvent` | type | `standard` | `import type { RunErrorEvent } from '@ag-ui/core'` | AG-UI protocol type from the protocol's own package |
| `StepStartedEvent` | const | `standard` | `import { StepStartedEventSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(StepStartedEventSchema)(value))` | AG-UI protocol schema from the protocol's own package (a Zod schema, therefore a Standard Schema) |
| `StepStartedEvent` | type | `standard` | `import type { StepStartedEvent } from '@ag-ui/core'` | AG-UI protocol type from the protocol's own package |
| `StepFinishedEvent` | const | `standard` | `import { StepFinishedEventSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(StepFinishedEventSchema)(value))` | AG-UI protocol schema from the protocol's own package (a Zod schema, therefore a Standard Schema) |
| `StepFinishedEvent` | type | `standard` | `import type { StepFinishedEvent } from '@ag-ui/core'` | AG-UI protocol type from the protocol's own package |
| `ReasoningStartEvent` | const | `standard` | `import { ReasoningStartEventSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(ReasoningStartEventSchema)(value))` | AG-UI protocol schema from the protocol's own package (a Zod schema, therefore a Standard Schema) |
| `ReasoningStartEvent` | type | `standard` | `import type { ReasoningStartEvent } from '@ag-ui/core'` | AG-UI protocol type from the protocol's own package |
| `ReasoningMessageStartEvent` | const | `standard` | `import { ReasoningMessageStartEventSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(ReasoningMessageStartEventSchema)(value))` | AG-UI protocol schema from the protocol's own package (a Zod schema, therefore a Standard Schema) |
| `ReasoningMessageStartEvent` | type | `standard` | `import type { ReasoningMessageStartEvent } from '@ag-ui/core'` | AG-UI protocol type from the protocol's own package |
| `ReasoningMessageContentEvent` | const | `standard` | `import { ReasoningMessageContentEventSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(ReasoningMessageContentEventSchema)(value))` | AG-UI protocol schema from the protocol's own package (a Zod schema, therefore a Standard Schema) |
| `ReasoningMessageContentEvent` | type | `standard` | `import type { ReasoningMessageContentEvent } from '@ag-ui/core'` | AG-UI protocol type from the protocol's own package |
| `ReasoningMessageEndEvent` | const | `standard` | `import { ReasoningMessageEndEventSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(ReasoningMessageEndEventSchema)(value))` | AG-UI protocol schema from the protocol's own package (a Zod schema, therefore a Standard Schema) |
| `ReasoningMessageEndEvent` | type | `standard` | `import type { ReasoningMessageEndEvent } from '@ag-ui/core'` | AG-UI protocol type from the protocol's own package |
| `ReasoningMessageChunkEvent` | const | `standard` | `import { ReasoningMessageChunkEventSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(ReasoningMessageChunkEventSchema)(value))` | AG-UI protocol schema from the protocol's own package (a Zod schema, therefore a Standard Schema) |
| `ReasoningMessageChunkEvent` | type | `standard` | `import type { ReasoningMessageChunkEvent } from '@ag-ui/core'` | AG-UI protocol type from the protocol's own package |
| `ReasoningEndEvent` | const | `standard` | `import { ReasoningEndEventSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(ReasoningEndEventSchema)(value))` | AG-UI protocol schema from the protocol's own package (a Zod schema, therefore a Standard Schema) |
| `ReasoningEndEvent` | type | `standard` | `import type { ReasoningEndEvent } from '@ag-ui/core'` | AG-UI protocol type from the protocol's own package |
| `ReasoningEncryptedValueEvent` | const | `standard` | `import { ReasoningEncryptedValueEventSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(ReasoningEncryptedValueEventSchema)(value))` | AG-UI protocol schema from the protocol's own package (a Zod schema, therefore a Standard Schema) |
| `ReasoningEncryptedValueEvent` | type | `standard` | `import type { ReasoningEncryptedValueEvent } from '@ag-ui/core'` | AG-UI protocol type from the protocol's own package |
| `SubagentStartedEvent` | const | `standard` | `import { SubagentStartedEventSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(SubagentStartedEventSchema)(value))` | AG-UI protocol schema from the protocol's own package (a Zod schema, therefore a Standard Schema) |
| `SubagentStartedEvent` | type | `standard` | `import type { SubagentStartedEvent } from '@ag-ui/core'` | AG-UI protocol type from the protocol's own package |
| `SubagentFinishedEvent` | const | `standard` | `import { SubagentFinishedEventSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(SubagentFinishedEventSchema)(value))` | AG-UI protocol schema from the protocol's own package (a Zod schema, therefore a Standard Schema) |
| `SubagentFinishedEvent` | type | `standard` | `import type { SubagentFinishedEvent } from '@ag-ui/core'` | AG-UI protocol type from the protocol's own package |
| `SubagentErrorEvent` | const | `standard` | `import { SubagentErrorEventSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(SubagentErrorEventSchema)(value))` | AG-UI protocol schema from the protocol's own package (a Zod schema, therefore a Standard Schema) |
| `SubagentErrorEvent` | type | `standard` | `import type { SubagentErrorEvent } from '@ag-ui/core'` | AG-UI protocol type from the protocol's own package |
| `Event` | const | `standard` | `import { EventSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(EventSchema)(value))` | AG-UI protocol schema from the protocol's own package (a Zod schema, therefore a Standard Schema) |
| `Event` | type | `standard` | `import type { Event } from '@ag-ui/core'` | AG-UI protocol type. `AGUIEvent` is the same union under a name that does not shadow the DOM `Event` |

## You already have this

Sixty-one schemas and sixty-one types for a protocol that publishes sixty-one schemas and sixty-one types.

**A standard already covers it** (`standard`, 123)

- `AgUiSchema.protocolVersion` → `import { PROTOCOL_VERSION } from '@ag-ui/core'`
- `AgUiSchema.Metadata (const)` → `import { MetadataSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(MetadataSchema)(value))`
- `AgUiSchema.Metadata (type)` → `import type { Metadata } from '@ag-ui/core'`
- `AgUiSchema.DataSource (const)` → `import { DataSourceSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(DataSourceSchema)(value))`
- `AgUiSchema.DataSource (type)` → `import type { DataSource } from '@ag-ui/core'`
- `AgUiSchema.UrlSource (const)` → `import { UrlSourceSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(UrlSourceSchema)(value))`
- `AgUiSchema.UrlSource (type)` → `import type { UrlSource } from '@ag-ui/core'`
- `AgUiSchema.FileSource (const)` → `import { FileSourceSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(FileSourceSchema)(value))`
- `AgUiSchema.FileSource (type)` → `import type { FileSource } from '@ag-ui/core'`
- `AgUiSchema.PartSource (const)` → `import { PartSourceSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(PartSourceSchema)(value))`
- `AgUiSchema.PartSource (type)` → `import type { PartSource } from '@ag-ui/core'`
- `AgUiSchema.TextPart (const)` → `import { TextPartSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(TextPartSchema)(value))`
- `AgUiSchema.TextPart (type)` → `import type { TextPart } from '@ag-ui/core'`
- `AgUiSchema.ImagePart (const)` → `import { ImagePartSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(ImagePartSchema)(value))`
- `AgUiSchema.ImagePart (type)` → `import type { ImagePart } from '@ag-ui/core'`
- `AgUiSchema.AudioPart (const)` → `import { AudioPartSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(AudioPartSchema)(value))`
- `AgUiSchema.AudioPart (type)` → `import type { AudioPart } from '@ag-ui/core'`
- `AgUiSchema.VideoPart (const)` → `import { VideoPartSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(VideoPartSchema)(value))`
- `AgUiSchema.VideoPart (type)` → `import type { VideoPart } from '@ag-ui/core'`
- `AgUiSchema.DocumentPart (const)` → `import { DocumentPartSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(DocumentPartSchema)(value))`
- `AgUiSchema.DocumentPart (type)` → `import type { DocumentPart } from '@ag-ui/core'`
- `AgUiSchema.ContentPart (const)` → `import { ContentPartSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(ContentPartSchema)(value))`
- `AgUiSchema.ContentPart (type)` → `import type { ContentPart } from '@ag-ui/core'`
- `AgUiSchema.DeveloperMessage (const)` → `import { DeveloperMessageSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(DeveloperMessageSchema)(value))`
- `AgUiSchema.DeveloperMessage (type)` → `import type { DeveloperMessage } from '@ag-ui/core'`
- `AgUiSchema.SystemMessage (const)` → `import { SystemMessageSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(SystemMessageSchema)(value))`
- `AgUiSchema.SystemMessage (type)` → `import type { SystemMessage } from '@ag-ui/core'`
- `AgUiSchema.ToolCall (const)` → `import { ToolCallSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(ToolCallSchema)(value))`
- `AgUiSchema.ToolCall (type)` → `import type { ToolCall } from '@ag-ui/core'`
- `AgUiSchema.AssistantMessage (const)` → `import { AssistantMessageSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(AssistantMessageSchema)(value))`
- `AgUiSchema.AssistantMessage (type)` → `import type { AssistantMessage } from '@ag-ui/core'`
- `AgUiSchema.UserMessage (const)` → `import { UserMessageSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(UserMessageSchema)(value))`
- `AgUiSchema.UserMessage (type)` → `import type { UserMessage } from '@ag-ui/core'`
- `AgUiSchema.ToolMessage (const)` → `import { ToolMessageSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(ToolMessageSchema)(value))`
- `AgUiSchema.ToolMessage (type)` → `import type { ToolMessage } from '@ag-ui/core'`
- `AgUiSchema.ActivityMessage (const)` → `import { ActivityMessageSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(ActivityMessageSchema)(value))`
- `AgUiSchema.ActivityMessage (type)` → `import type { ActivityMessage } from '@ag-ui/core'`
- `AgUiSchema.ReasoningMessage (const)` → `import { ReasoningMessageSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(ReasoningMessageSchema)(value))`
- `AgUiSchema.ReasoningMessage (type)` → `import type { ReasoningMessage } from '@ag-ui/core'`
- `AgUiSchema.Message (const)` → `import { MessageSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(MessageSchema)(value))`
- `AgUiSchema.Message (type)` → `import type { Message } from '@ag-ui/core'`
- `AgUiSchema.Tool (const)` → `import { ToolSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(ToolSchema)(value))`
- `AgUiSchema.Tool (type)` → `import type { Tool } from '@ag-ui/core'`
- `AgUiSchema.Context (const)` → `import { ContextSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(ContextSchema)(value))`
- `AgUiSchema.Context (type)` → `import type { Context } from '@ag-ui/core'`
- `AgUiSchema.ResumeEntry (const)` → `import { ResumeEntrySchema } from '@ag-ui/core/schemas'`; use: `await use(decode(ResumeEntrySchema)(value))`
- `AgUiSchema.ResumeEntry (type)` → `import type { ResumeEntry } from '@ag-ui/core'`
- `AgUiSchema.RunAgentInput (const)` → `import { RunAgentInputSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(RunAgentInputSchema)(value))`
- `AgUiSchema.RunAgentInput (type)` → `import type { RunAgentInput } from '@ag-ui/core'`
- `AgUiSchema.TextMessageRole (const)` → `import { TextMessageRoleSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(TextMessageRoleSchema)(value))`
- `AgUiSchema.TextMessageRole (type)` → `import type { TextMessageRole } from '@ag-ui/core'`
- `AgUiSchema.TextMessageStartEvent (const)` → `import { TextMessageStartEventSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(TextMessageStartEventSchema)(value))`
- `AgUiSchema.TextMessageStartEvent (type)` → `import type { TextMessageStartEvent } from '@ag-ui/core'`
- `AgUiSchema.TextMessageContentEvent (const)` → `import { TextMessageContentEventSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(TextMessageContentEventSchema)(value))`
- `AgUiSchema.TextMessageContentEvent (type)` → `import type { TextMessageContentEvent } from '@ag-ui/core'`
- `AgUiSchema.TextMessageEndEvent (const)` → `import { TextMessageEndEventSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(TextMessageEndEventSchema)(value))`
- `AgUiSchema.TextMessageEndEvent (type)` → `import type { TextMessageEndEvent } from '@ag-ui/core'`
- `AgUiSchema.TextMessageChunkEvent (const)` → `import { TextMessageChunkEventSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(TextMessageChunkEventSchema)(value))`
- `AgUiSchema.TextMessageChunkEvent (type)` → `import type { TextMessageChunkEvent } from '@ag-ui/core'`
- `AgUiSchema.ToolCallStartEvent (const)` → `import { ToolCallStartEventSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(ToolCallStartEventSchema)(value))`
- `AgUiSchema.ToolCallStartEvent (type)` → `import type { ToolCallStartEvent } from '@ag-ui/core'`
- `AgUiSchema.ToolCallArgsEvent (const)` → `import { ToolCallArgsEventSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(ToolCallArgsEventSchema)(value))`
- `AgUiSchema.ToolCallArgsEvent (type)` → `import type { ToolCallArgsEvent } from '@ag-ui/core'`
- `AgUiSchema.ToolCallEndEvent (const)` → `import { ToolCallEndEventSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(ToolCallEndEventSchema)(value))`
- `AgUiSchema.ToolCallEndEvent (type)` → `import type { ToolCallEndEvent } from '@ag-ui/core'`
- `AgUiSchema.ToolCallChunkEvent (const)` → `import { ToolCallChunkEventSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(ToolCallChunkEventSchema)(value))`
- `AgUiSchema.ToolCallChunkEvent (type)` → `import type { ToolCallChunkEvent } from '@ag-ui/core'`
- `AgUiSchema.ToolCallResultEvent (const)` → `import { ToolCallResultEventSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(ToolCallResultEventSchema)(value))`
- `AgUiSchema.ToolCallResultEvent (type)` → `import type { ToolCallResultEvent } from '@ag-ui/core'`
- `AgUiSchema.JsonPatchOperation (const)` → `import { JsonPatchOperationSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(JsonPatchOperationSchema)(value))`
- `AgUiSchema.JsonPatchOperation (type)` → `import type { JsonPatchOperation } from '@ag-ui/core'`
- `AgUiSchema.StateSnapshotEvent (const)` → `import { StateSnapshotEventSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(StateSnapshotEventSchema)(value))`
- `AgUiSchema.StateSnapshotEvent (type)` → `import type { StateSnapshotEvent } from '@ag-ui/core'`
- `AgUiSchema.StateDeltaEvent (const)` → `import { StateDeltaEventSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(StateDeltaEventSchema)(value))`
- `AgUiSchema.StateDeltaEvent (type)` → `import type { StateDeltaEvent } from '@ag-ui/core'`
- `AgUiSchema.MessagesSnapshotEvent (const)` → `import { MessagesSnapshotEventSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(MessagesSnapshotEventSchema)(value))`
- `AgUiSchema.MessagesSnapshotEvent (type)` → `import type { MessagesSnapshotEvent } from '@ag-ui/core'`
- `AgUiSchema.ActivitySnapshotEvent (const)` → `import { ActivitySnapshotEventSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(ActivitySnapshotEventSchema)(value))`
- `AgUiSchema.ActivitySnapshotEvent (type)` → `import type { ActivitySnapshotEvent } from '@ag-ui/core'`
- `AgUiSchema.ActivityDeltaEvent (const)` → `import { ActivityDeltaEventSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(ActivityDeltaEventSchema)(value))`
- `AgUiSchema.ActivityDeltaEvent (type)` → `import type { ActivityDeltaEvent } from '@ag-ui/core'`
- `AgUiSchema.RawEvent (const)` → `import { RawEventSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(RawEventSchema)(value))`
- `AgUiSchema.RawEvent (type)` → `import type { RawEvent } from '@ag-ui/core'`
- `AgUiSchema.CustomEvent (const)` → `import { CustomEventSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(CustomEventSchema)(value))`
- `AgUiSchema.CustomEvent (type)` → `import type { CustomEvent } from '@ag-ui/core'`
- `AgUiSchema.RunStartedEvent (const)` → `import { RunStartedEventSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(RunStartedEventSchema)(value))`
- `AgUiSchema.RunStartedEvent (type)` → `import type { RunStartedEvent } from '@ag-ui/core'`
- `AgUiSchema.Interrupt (const)` → `import { InterruptSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(InterruptSchema)(value))`
- `AgUiSchema.Interrupt (type)` → `import type { Interrupt } from '@ag-ui/core'`
- `AgUiSchema.RunFinishedOutcome (const)` → `import { RunFinishedOutcomeSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(RunFinishedOutcomeSchema)(value))`
- `AgUiSchema.RunFinishedOutcome (type)` → `import type { RunFinishedOutcome } from '@ag-ui/core'`
- `AgUiSchema.TokenUsage (const)` → `import { TokenUsageSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(TokenUsageSchema)(value))`
- `AgUiSchema.TokenUsage (type)` → `import type { TokenUsage } from '@ag-ui/core'`
- `AgUiSchema.RunFinishedEvent (const)` → `import { RunFinishedEventSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(RunFinishedEventSchema)(value))`
- `AgUiSchema.RunFinishedEvent (type)` → `import type { RunFinishedEvent } from '@ag-ui/core'`
- `AgUiSchema.RunErrorEvent (const)` → `import { RunErrorEventSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(RunErrorEventSchema)(value))`
- `AgUiSchema.RunErrorEvent (type)` → `import type { RunErrorEvent } from '@ag-ui/core'`
- `AgUiSchema.StepStartedEvent (const)` → `import { StepStartedEventSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(StepStartedEventSchema)(value))`
- `AgUiSchema.StepStartedEvent (type)` → `import type { StepStartedEvent } from '@ag-ui/core'`
- `AgUiSchema.StepFinishedEvent (const)` → `import { StepFinishedEventSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(StepFinishedEventSchema)(value))`
- `AgUiSchema.StepFinishedEvent (type)` → `import type { StepFinishedEvent } from '@ag-ui/core'`
- `AgUiSchema.ReasoningStartEvent (const)` → `import { ReasoningStartEventSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(ReasoningStartEventSchema)(value))`
- `AgUiSchema.ReasoningStartEvent (type)` → `import type { ReasoningStartEvent } from '@ag-ui/core'`
- `AgUiSchema.ReasoningMessageStartEvent (const)` → `import { ReasoningMessageStartEventSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(ReasoningMessageStartEventSchema)(value))`
- `AgUiSchema.ReasoningMessageStartEvent (type)` → `import type { ReasoningMessageStartEvent } from '@ag-ui/core'`
- `AgUiSchema.ReasoningMessageContentEvent (const)` → `import { ReasoningMessageContentEventSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(ReasoningMessageContentEventSchema)(value))`
- `AgUiSchema.ReasoningMessageContentEvent (type)` → `import type { ReasoningMessageContentEvent } from '@ag-ui/core'`
- `AgUiSchema.ReasoningMessageEndEvent (const)` → `import { ReasoningMessageEndEventSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(ReasoningMessageEndEventSchema)(value))`
- `AgUiSchema.ReasoningMessageEndEvent (type)` → `import type { ReasoningMessageEndEvent } from '@ag-ui/core'`
- `AgUiSchema.ReasoningMessageChunkEvent (const)` → `import { ReasoningMessageChunkEventSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(ReasoningMessageChunkEventSchema)(value))`
- `AgUiSchema.ReasoningMessageChunkEvent (type)` → `import type { ReasoningMessageChunkEvent } from '@ag-ui/core'`
- `AgUiSchema.ReasoningEndEvent (const)` → `import { ReasoningEndEventSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(ReasoningEndEventSchema)(value))`
- `AgUiSchema.ReasoningEndEvent (type)` → `import type { ReasoningEndEvent } from '@ag-ui/core'`
- `AgUiSchema.ReasoningEncryptedValueEvent (const)` → `import { ReasoningEncryptedValueEventSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(ReasoningEncryptedValueEventSchema)(value))`
- `AgUiSchema.ReasoningEncryptedValueEvent (type)` → `import type { ReasoningEncryptedValueEvent } from '@ag-ui/core'`
- `AgUiSchema.SubagentStartedEvent (const)` → `import { SubagentStartedEventSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(SubagentStartedEventSchema)(value))`
- `AgUiSchema.SubagentStartedEvent (type)` → `import type { SubagentStartedEvent } from '@ag-ui/core'`
- `AgUiSchema.SubagentFinishedEvent (const)` → `import { SubagentFinishedEventSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(SubagentFinishedEventSchema)(value))`
- `AgUiSchema.SubagentFinishedEvent (type)` → `import type { SubagentFinishedEvent } from '@ag-ui/core'`
- `AgUiSchema.SubagentErrorEvent (const)` → `import { SubagentErrorEventSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(SubagentErrorEventSchema)(value))`
- `AgUiSchema.SubagentErrorEvent (type)` → `import type { SubagentErrorEvent } from '@ag-ui/core'`
- `AgUiSchema.Event (const)` → `import { EventSchema } from '@ag-ui/core/schemas'`; use: `await use(decode(EventSchema)(value))`
- `AgUiSchema.Event (type)` → `import type { Event } from '@ag-ui/core'`

## Use these instead

`AgUiSchema`: the AG-UI spec, retyped. The spec ships as `@ag-ui/core`.

- [@ag-ui/core](https://www.npmjs.com/package/@ag-ui/core): the AG-UI protocol's own types (`RunAgentInput`, `AGUIEvent`, `Message`, `EventType`) and, under `@ag-ui/core/schemas`, a Zod schema per type. Fits because: types and Standard Schemas from the protocol's maintainers; `decode(RunAgentInputSchema)` works unchanged
- [@ag-ui/encoder](https://www.npmjs.com/package/@ag-ui/encoder): `EventEncoder`: frames events as Server-Sent Events (or the binary encoding when the client accepts it). Fits because: a pure function of an event; the response body is a Web `ReadableStream`
- [@ag-ui/client](https://www.npmjs.com/package/@ag-ui/client): `HttpAgent` for the consuming side, and stream verification helpers. Fits because: for tests and non-browser consumers; UI frameworks ship their own clients

## Notes and gaps

- Uniform mapping, still listed row by row: all 61 schema constants map to `<Name>Schema` in `@ag-ui/core/schemas`, all 61 types map to the same-named type in `@ag-ui/core`, and `protocolVersion` maps to `PROTOCOL_VERSION`. The generator checked every target name against the export list of `@ag-ui/core@1.0.5` (snapshot in `gen/C07/sdk-names.json`); no rule row was needed.
- Event `type` values are the members of `EventType` (`EventType.TEXT_MESSAGE_CONTENT` is the string `'TEXT_MESSAGE_CONTENT'`).
- The schemas need `zod` as a peer dependency. If the app's own validator is valibot, both coexist: `decode` does not care which library produced a schema (DL-03).
- Area fate: Q-C07-07 (user-owned, package-or-recipe): AG-UI. G2 has no recipe for it and upstream's server is a thin layer over its HTTP API package. Candidates: (a) out of scope with a recipe: types and schemas from `@ag-ui/core`, `EventEncoder` from `@ag-ui/encoder`, a forty-line mapper from AI SDK stream parts to AG-UI events, one Hono route (assumed here); (b) a user-owned agui recipe (DL-05; not listed in recipes-plan.md, name open) (`airlocks/agui.ts`) shipping that mapper and a `runAgent(op)` route helper. The mapper is the only real code; the AI SDK's own UI stream (`toUIMessageStreamResponse()`) is the alternative when the front end is not an AG-UI client

---
<!-- file: api/packages/effect/ai/AgUiServer.md -->

# packages/effect/ai/AgUiServer → better-effect

Upstream purpose: Serves AG-UI runs over HTTP on upstream's HTTP API package: an endpoint declaration for `POST` with the run input as payload and an SSE event stream as response, a handler built from a function that returns an event stream, a layer that mounts it on the current router, and an `agent` constructor that answers each run with the current language model and a toolkit, exposing the run input as a service.

Module disposition: out-of-scope → one route in the web framework you already use (Hono in the recipe of `ai/AgUi`): validate the body with `RunAgentInputSchema`, start the stream op with the request's `AbortSignal`, encode events with `EventEncoder`. No a user-owned agui recipe (DL-05; not listed in recipes-plan.md, name open) (`airlocks/agui.ts`) unless Q-C07-07 says otherwise

Package fate: see package summary (`ai/index`): the `effect/unstable/ai` subpath becomes the AI recipe (`airlocks/ai.ts`) over the Vercel AI SDK (proposed, N-C07-01) and the MCP recipes (`airlocks/mcp-client.ts`, `airlocks/mcp-server.ts`) over the official MCP SDK (proposed, N-C07-06); AG-UI, tokenizers and agent frameworks are out of scope. There is no `@better-effect/ai` (DL-05)

## Exports (7)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `endpoint` | const | `out-of-scope` | `app.post('/agent', handler)`; if the API is contract-first (C21), an oRPC procedure with `eventIterator(EventSchema)` as output | A route. The contract-first form depends on how streaming procedures meet the recipe (Q-C27-01) |
| `handler` | const | `out-of-scope` | The route body in the recipe: `z.safeParse(RunAgentInputSchema, body)`, `run(stream(…), deps, { signal: c.req.raw.signal })`, `new Response(sseBody, { headers: { 'content-type': encoder.getContentType() } })` | The function-returning-a-stream shape is an async generator of events here |
| `layerHttp` | const | `out-of-scope` | `app.post('/agent', …)` on the app's Hono instance | No layers; C22 decided there is no `@better-effect/http` |
| `agentHandler` | const | `out-of-scope` | The same route with the model call inside: `stream({ messages: toModelMessages(input.messages), instructions, tools, stopWhen: isStepCount(maxSteps) })` | Upstream's agent is: run the current model with a toolkit until it stops calling tools |
| `RunInput` | class | `out-of-scope` | `const input: RunAgentInput = parsed.data`, passed as an argument to whatever needs it | A value in scope, not a service (CC-03 Dependencies) |
| `Agent` | interface | `out-of-scope` | `type Agent = (input: RunAgentInput) => Op<ReadableStream<TextStreamPart<ToolSet>>, AiFailure, { model: LanguageModel }>` | A function from run input to a stream op |
| `agent` | const | `out-of-scope` | `const agent = (input: RunAgentInput) => stream({ instructions, messages: toModelMessages(input.messages), tools, stopWhen: isStepCount(8) })` | The tool loop is the SDK's `stopWhen`. A reusable agent object also exists there (`ToolLoopAgent`) |

## You already have this

An endpoint declaration, a handler factory, a layer and a service, to accept a POST and answer with an event stream.

**Not our product area; write this instead** (`out-of-scope`, 7)

- `AgUiServer.endpoint` → `app.post('/agent', handler)`; if the API is contract-first (C21), an oRPC procedure with `eventIterator(EventSchema)` as output
- `AgUiServer.handler` → The route body in the recipe: `z.safeParse(RunAgentInputSchema, body)`, `run(stream(…), deps, { signal: c.req.raw.signal })`, `new Response(sseBody, { headers: { 'content-type': encoder.getContentType() } })`
- `AgUiServer.layerHttp` → `app.post('/agent', …)` on the app's Hono instance
- `AgUiServer.agentHandler` → The same route with the model call inside: `stream({ messages: toModelMessages(input.messages), instructions, tools, stopWhen: isStepCount(maxSteps) })`
- `AgUiServer.RunInput` → `const input: RunAgentInput = parsed.data`, passed as an argument to whatever needs it
- `AgUiServer.Agent` → `type Agent = (input: RunAgentInput) => Op<ReadableStream<TextStreamPart<ToolSet>>, AiFailure, { model: LanguageModel }>`
- `AgUiServer.agent` → `const agent = (input: RunAgentInput) => stream({ instructions, messages: toModelMessages(input.messages), tools, stopWhen: isStepCount(8) })`

## Use these instead

`AgUiServer`: one POST route that streams. Your framework has routes.

- [hono](https://www.npmjs.com/package/hono): the route and the streaming response on every runtime C-02 lists. Fits because: a G2 recipe target already; the handler returns a standard `Response`
- [@ag-ui/encoder](https://www.npmjs.com/package/@ag-ui/encoder): `EventEncoder`: frames events as Server-Sent Events (or the binary encoding when the client accepts it). Fits because: a pure function of an event; the response body is a Web `ReadableStream`
- [@copilotkit/runtime](https://www.npmjs.com/package/@copilotkit/runtime): a packaged AG-UI server runtime. Fits because: an alternative to owning the route

## Notes and gaps

- Cancellation: the request's `AbortSignal` is passed to `run`, so a client that disconnects aborts the model call and any running tool (CC-02 Cancellation). The response stream's `cancel` also ends the generator.
- Failures before the first event (bad input, the model refusing the request up front) can still be an HTTP status; failures after the stream has started can only be a `RUN_ERROR` event. Which side of that line a stream failure lands on is the practical face of Q-C08-10 and Q-C27-01.
- Detached work: nothing in the recipe outlives the request. If a run must continue after the client disconnects, that is Q-C08-04 (detached work) and a durable store, not an HTTP handler.
- Open: Q-C07-07 (user-owned, package-or-recipe): AG-UI. G2 has no recipe for it and upstream's server is a thin layer over its HTTP API package. Candidates: (a) out of scope with a recipe: types and schemas from `@ag-ui/core`, `EventEncoder` from `@ag-ui/encoder`, a forty-line mapper from AI SDK stream parts to AG-UI events, one Hono route (assumed here); (b) a user-owned agui recipe (DL-05; not listed in recipes-plan.md, name open) (`airlocks/agui.ts`) shipping that mapper and a `runAgent(op)` route helper. The mapper is the only real code; the AI SDK's own UI stream (`toUIMessageStreamResponse()`) is the alternative when the front end is not an AG-UI client

---
<!-- file: api/packages/effect/ai/AiError.md -->

# packages/effect/ai/AiError → better-effect

Upstream purpose: The error model of upstream's AI package: one wrapper error class that carries a `reason`, and about twenty reason classes for transport problems (network, rate limit, quota, authentication, provider 5xx), request and response problems (invalid request, content policy, malformed response, output that does not match a schema, unsupported schema) and tool problems (unknown tool, bad parameters, bad result, bad configuration, missing toolkit). Each reason is a schema-backed class with an `isRetryable` flag and an optional retry-after hint, plus per-reason metadata interfaces that provider packages extend, a status-code-to-reason mapper and guards.

Module disposition: new-in-be → `AiFailure` in the AI recipe (`airlocks/ai.ts`) (proposed, N-C07-03): a flat union of eight `NamedError` classes and one classifier `toAiFailure(cause)` over the AI SDK's error classes. Retryability is not a field; it is the `retryOnError` list given to `retry` (C20 convention). Tag set is Q-C07-03; a wire schema for failures that leave the process is Q-C11-09

Package fate: see package summary (`ai/index`): the `effect/unstable/ai` subpath becomes the AI recipe (`airlocks/ai.ts`) over the Vercel AI SDK (proposed, N-C07-01) and the MCP recipes (`airlocks/mcp-client.ts`, `airlocks/mcp-server.ts`) over the official MCP SDK (proposed, N-C07-06); AG-UI, tokenizers and agent frameworks are out of scope. There is no `@better-effect/ai` (DL-05)

## Exports (44)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `HttpResponseDetails` | const | `out-of-scope` | `APICallError` fields: `e.cause.statusCode`, `e.cause.responseHeaders`, `e.cause.responseBody` | Kept on the failure as `cause`, not copied into a schema; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `NetworkError` | class | `new-in-be` | `new AiUnavailable({ status: undefined, cause })`: a call that never got a response | N-C07-03 typed AI failures: a flat `NamedError` union `AiFailure` plus one classifier `toAiFailure(cause)` that reads the SDK's error classes (`APICallError.isInstance`, status code, `retry-after`). Network failures and provider 5xx share one tag because the reaction is the same (retry with backoff) |
| `ProviderMetadata` | const | `not-needed` | Nothing to write; `e.cause` holds the SDK error and `APICallError.data` holds the parsed provider error body | No schema for provider-specific blobs |
| `ProviderMetadata` | type | `not-needed` | `unknown`, narrowed where one provider is known: `const data = (e.cause as APICallError).data` | Same |
| `RateLimitErrorMetadata` | interface | `not-needed` | Nothing to write; provider detail stays on the failure as `e.cause` (the SDK's `APICallError`, with `statusCode`, `responseHeaders`, `responseBody`, `data`) | Upstream lets provider packages add fields to `RateLimitError` by declaration merging. A `cause` field needs no registry |
| `QuotaExhaustedErrorMetadata` | interface | `not-needed` | Nothing to write; provider detail stays on the failure as `e.cause` (the SDK's `APICallError`, with `statusCode`, `responseHeaders`, `responseBody`, `data`) | Upstream lets provider packages add fields to `QuotaExhaustedError` by declaration merging. A `cause` field needs no registry |
| `AuthenticationErrorMetadata` | interface | `not-needed` | Nothing to write; provider detail stays on the failure as `e.cause` (the SDK's `APICallError`, with `statusCode`, `responseHeaders`, `responseBody`, `data`) | Upstream lets provider packages add fields to `AuthenticationError` by declaration merging. A `cause` field needs no registry |
| `ContentPolicyErrorMetadata` | interface | `not-needed` | Nothing to write; provider detail stays on the failure as `e.cause` (the SDK's `APICallError`, with `statusCode`, `responseHeaders`, `responseBody`, `data`) | Upstream lets provider packages add fields to `ContentPolicyError` by declaration merging. A `cause` field needs no registry |
| `InvalidRequestErrorMetadata` | interface | `not-needed` | Nothing to write; provider detail stays on the failure as `e.cause` (the SDK's `APICallError`, with `statusCode`, `responseHeaders`, `responseBody`, `data`) | Upstream lets provider packages add fields to `InvalidRequestError` by declaration merging. A `cause` field needs no registry |
| `InvalidResponseErrorMetadata` | interface | `not-needed` | Nothing to write; provider detail stays on the failure as `e.cause` (the SDK's `APICallError`, with `statusCode`, `responseHeaders`, `responseBody`, `data`) | Upstream lets provider packages add fields to `InvalidResponseError` by declaration merging. A `cause` field needs no registry |
| `InternalProviderErrorMetadata` | interface | `not-needed` | Nothing to write; provider detail stays on the failure as `e.cause` (the SDK's `APICallError`, with `statusCode`, `responseHeaders`, `responseBody`, `data`) | Upstream lets provider packages add fields to `InternalProviderError` by declaration merging. A `cause` field needs no registry |
| `InvalidOutputErrorMetadata` | interface | `not-needed` | Nothing to write; provider detail stays on the failure as `e.cause` (the SDK's `APICallError`, with `statusCode`, `responseHeaders`, `responseBody`, `data`) | Upstream lets provider packages add fields to `InvalidOutputError` by declaration merging. A `cause` field needs no registry |
| `StructuredOutputErrorMetadata` | interface | `not-needed` | Nothing to write; provider detail stays on the failure as `e.cause` (the SDK's `APICallError`, with `statusCode`, `responseHeaders`, `responseBody`, `data`) | Upstream lets provider packages add fields to `StructuredOutputError` by declaration merging. A `cause` field needs no registry |
| `UnsupportedSchemaErrorMetadata` | interface | `not-needed` | Nothing to write; provider detail stays on the failure as `e.cause` (the SDK's `APICallError`, with `statusCode`, `responseHeaders`, `responseBody`, `data`) | Upstream lets provider packages add fields to `UnsupportedSchemaError` by declaration merging. A `cause` field needs no registry |
| `UnknownErrorMetadata` | interface | `not-needed` | Nothing to write; provider detail stays on the failure as `e.cause` (the SDK's `APICallError`, with `statusCode`, `responseHeaders`, `responseBody`, `data`) | Upstream lets provider packages add fields to `UnknownError` by declaration merging. A `cause` field needs no registry |
| `UsageInfo` | const | `out-of-scope` | `import type { LanguageModelUsage } from 'ai'`: `{ inputTokens, outputTokens, totalTokens, inputTokenDetails, outputTokenDetails }` | Usage is on the result (`result.usage`, `result.totalUsage`); on a failed structured output it is `NoObjectGeneratedError.usage`; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `HttpContext` | const | `out-of-scope` | `APICallError` fields `url`, `requestBodyValues`, `statusCode`, `responseHeaders`, `responseBody` | Do not log `requestBodyValues` unredacted; it contains the prompt; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `buildErrorDescription` | const | `not-needed` | `e.cause instanceof Error ? e.cause.message : String(e.cause)` | The SDK error already has a message |
| `RateLimitError` | class | `new-in-be` | `class AiRateLimited extends NamedError('AiRateLimited')<{ retryAfter: number \| undefined }> {}`; use: `retry(op, { times: 5, retryOnError: 'AiRateLimited', policy: ({ error }) => error?.retryAfter ?? 1_000 })` | N-C07-03 typed AI failures: a flat `NamedError` union `AiFailure` plus one classifier `toAiFailure(cause)` that reads the SDK's error classes (`APICallError.isInstance`, status code, `retry-after`). HTTP 429. `retryAfter` comes from the `retry-after` header |
| `QuotaExhaustedError` | class | `new-in-be` | `class AiQuotaExceeded extends NamedError('AiQuotaExceeded')<{ cause: unknown }> {}` | N-C07-03 typed AI failures: a flat `NamedError` union `AiFailure` plus one classifier `toAiFailure(cause)` that reads the SDK's error classes (`APICallError.isInstance`, status code, `retry-after`). Billing or account limit (HTTP 402, or a provider-specific 429 body). Not retried |
| `AuthenticationError` | class | `new-in-be` | `class AiAuthFailed extends NamedError('AiAuthFailed')<{ status: number }> {}` | N-C07-03 typed AI failures: a flat `NamedError` union `AiFailure` plus one classifier `toAiFailure(cause)` that reads the SDK's error classes (`APICallError.isInstance`, status code, `retry-after`). HTTP 401 / 403. A missing API key at start-up is a config failure instead (`@better-effect/config`), raised before any call |
| `ContentPolicyError` | class | `new-in-be` | `class AiContentFiltered extends NamedError('AiContentFiltered')<{ cause: unknown }> {}` | N-C07-03 typed AI failures: a flat `NamedError` union `AiFailure` plus one classifier `toAiFailure(cause)` that reads the SDK's error classes (`APICallError.isInstance`, status code, `retry-after`). Only for a request the provider rejects. A reply that was cut by a filter is `result.finishReason === 'content-filter'`, a value (Q-C07-03 b) |
| `InvalidRequestError` | class | `new-in-be` | `class AiInvalidRequest extends NamedError('AiInvalidRequest')<{ status: number; message: string }> {}` | N-C07-03 typed AI failures: a flat `NamedError` union `AiFailure` plus one classifier `toAiFailure(cause)` that reads the SDK's error classes (`APICallError.isInstance`, status code, `retry-after`). Other 4xx. Usually a bug in the caller; kept typed because context-length overflows land here and apps do react to those |
| `InternalProviderError` | class | `new-in-be` | `new AiUnavailable({ status: 503, cause })` | N-C07-03 typed AI failures: a flat `NamedError` union `AiFailure` plus one classifier `toAiFailure(cause)` that reads the SDK's error classes (`APICallError.isInstance`, status code, `retry-after`). Provider 5xx, same tag as network failure |
| `InvalidResponseError` | class | `new-in-be` | `AiInvalidOutput { text: undefined, cause }` (B-AiError-ai01-09, S-ai-03), not `AiError`, where `cause` is the SDK's `InvalidResponseDataError`, `JSONParseError` or `TypeValidationError` | N-C07-03 typed AI failures: a flat `NamedError` union `AiFailure` plus one classifier `toAiFailure(cause)` that reads the SDK's error classes (`APICallError.isInstance`, status code, `retry-after`). A provider reply the SDK could not parse is `AiInvalidOutput` (rare; not actionable by tag beyond that) |
| `InvalidOutputError` | class | `new-in-be` | `class AiInvalidOutput extends NamedError('AiInvalidOutput')<{ text: string \| undefined; cause: unknown }> {}` | N-C07-03 typed AI failures: a flat `NamedError` union `AiFailure` plus one classifier `toAiFailure(cause)` that reads the SDK's error classes (`APICallError.isInstance`, status code, `retry-after`). The model answered, but not with what was asked for |
| `StructuredOutputError` | class | `new-in-be` | `new AiInvalidOutput({ text: cause.text, cause })` from `NoObjectGeneratedError.isInstance(cause)`; react with `retry(op, { times: 2, retryOnError: 'AiInvalidOutput' })` | N-C07-03 typed AI failures: a flat `NamedError` union `AiFailure` plus one classifier `toAiFailure(cause)` that reads the SDK's error classes (`APICallError.isInstance`, status code, `retry-after`). Same tag as `InvalidOutputError`: one reaction, one tag |
| `UnsupportedSchemaError` | class | `not-needed` | A thrown `Error` (defect): the schema passed to `Output.object` or a tool cannot be expressed as JSON Schema for this provider | Misuse is a defect, not a typed failure (DL-27, C17 convention). It fails the first test that runs the op |
| `UnknownError` | class | `new-in-be` | `class AiError extends NamedError('AiError')<{ cause: unknown }> {}` | N-C07-03 typed AI failures: a flat `NamedError` union `AiFailure` plus one classifier `toAiFailure(cause)` that reads the SDK's error classes (`APICallError.isInstance`, status code, `retry-after`). Catch-all tag, the `DbError` pattern from C29 |
| `ToolNotFoundError` | class | `out-of-scope` | `NoSuchToolError.isInstance(cause)`; give the model a chance first with the `repairToolCall` option of `generateText` | The model named a tool that was not offered. When it surfaces as a throw, `toAiFailure` maps it to `AiInvalidOutput`; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `ToolParameterValidationError` | class | `out-of-scope` | `InvalidToolInputError.isInstance(cause)`; same `repairToolCall` hook | The tool input failed its schema. Same mapping as `ToolNotFoundError`; recipe: airlocks/ai-tools.ts (Q-P3-18 open: disposition word) |
| `InvalidToolResultError` | class | `not-needed` | A thrown `Error` (defect): the tool op returned a value that violates its own `outputSchema` | A handler that breaks its own contract is a bug (DL-27) |
| `ToolResultEncodingError` | class | `not-needed` | A thrown `Error` (defect): the tool result is not JSON-serializable | Same |
| `ToolConfigurationError` | class | `not-needed` | A thrown `Error` (defect) from the provider package when a provider tool gets invalid `args` | Misconfiguration is a defect |
| `ToolkitRequiredError` | class | `not-needed` | Nothing to write; `tools` is a typed option, an approval flow without tools does not compile | A runtime check for something the option type already says |
| `InvalidUserInputError` | class | `new-in-be` | `new AiInvalidRequest({ status: 400, message })`; the SDK raises `InvalidPromptError` / `UnsupportedFunctionalityError` before sending | N-C07-03 typed AI failures: a flat `NamedError` union `AiFailure` plus one classifier `toAiFailure(cause)` that reads the SDK's error classes (`APICallError.isInstance`, status code, `retry-after`). Input the provider cannot take (for example an unsupported file type) |
| `AiErrorReason` | type | `new-in-be` | `type AiFailure = AiRateLimited \| AiQuotaExceeded \| AiAuthFailed \| AiContentFiltered \| AiInvalidRequest \| AiUnavailable \| AiInvalidOutput \| AiError` | N-C07-03 typed AI failures: a flat `NamedError` union `AiFailure` plus one classifier `toAiFailure(cause)` that reads the SDK's error classes (`APICallError.isInstance`, status code, `retry-after`). Flat union, discriminated by `name` (C20 convention). Q-C07-03: the `AiFailure` tag set and its classifier (N-C07-03). Confirm (a) the eight tags (`AiRateLimited`, `AiQuotaExceeded`, `AiAuthFailed`, `AiContentFiltered`, `AiInvalidRequest`, `AiUnavailable`, `AiInvalidOutput`, catch-all `AiError`); (b) that a `content-filter` or `length` finish reason stays a value on the result (`result.finishReason`) and is not turned into a failure; (c) that the recipe always passes `maxRetries: 0` so retries exist in one place, `@better-effect/schedule` `retry` (CC-06), with `retryAfter` read from the `retry-after` header; (d) that the classifier is replaceable per call (same question as Q-C29-02 for `toDbError`) |
| `AiErrorReason` | const | `open` | Q-C11-09. Today, class plus wire schema side by side: `const AiFailureWire = z.discriminatedUnion('name', [z.object({ name: z.literal('AiRateLimited'), retryAfter: z.optional(z.number()) }), z.object({ name: z.literal('AiUnavailable'), status: z.optional(z.number()) }) /* … */])` | Q-C11-09 (existing): does `NamedError` get a schema-backed variant for failures that cross a process boundary? AI failures cross one in three places: a persisted conversation, a streamed UI response, an MCP tool result. Note that `cause` must be dropped on the wire: it can contain the prompt and request headers |
| `AiError` | class | `not-needed` | Nothing to write; the failure is the tagged value itself: `recover(op, { AiRateLimited: (e) => … })` | No wrapper class with a `reason` inside. One level, so `recover` can remove a tag from `E` |
| `AiErrorEncoded` | type | `open` | Q-C11-09. Today: `z.output<typeof AiFailureWire>` | Q-C11-09 (existing): the serialized form of a failure; see `AiErrorReason (const)` |
| `isAiError` | const | `core` | `r.kind === 'failure' && r.error.name.startsWith('Ai')` is rarely needed; `recover(op, { AiRateLimited: …, AiUnavailable: … })` handles by tag and narrows `E` | The union is closed and declared in the op spec, so there is nothing to guard at runtime |
| `isAiErrorReason` | const | `not-needed` | Nothing to write; `switch (e.name)` is exhaustive under `--strict` | With one level there is one guard |
| `make` | const | `not-needed` | `fail(new AiRateLimited({ retryAfter: 2_000 }))` | Constructors are the class constructors |
| `reasonFromHttpStatus` | const | `new-in-be` | `toAiFailure(cause)`, used as the second argument of `airlock` or inside `generate` | N-C07-03 typed AI failures: a flat `NamedError` union `AiFailure` plus one classifier `toAiFailure(cause)` that reads the SDK's error classes (`APICallError.isInstance`, status code, `retry-after`). One classifier for status codes and SDK error classes. Table: 429 → `AiRateLimited`; 401 / 403 → `AiAuthFailed`; 402 → `AiQuotaExceeded`; no status or ≥ 500 → `AiUnavailable`; other 4xx → `AiInvalidRequest`; `NoObjectGeneratedError` → `AiInvalidOutput`; anything else → `AiError` |

## You already have this

An error that wraps a reason that carries metadata that providers extend by declaration merging. Three layers to say "429, try again in two seconds".

**The concept is gone; write this instead** (`not-needed`, 22)

- `AiError.ProviderMetadata (const)` → Nothing to write; `e.cause` holds the SDK error and `APICallError.data` holds the parsed provider error body
- `AiError.ProviderMetadata (type)` → `unknown`, narrowed where one provider is known: `const data = (e.cause as APICallError).data`
- `AiError.RateLimitErrorMetadata` → Nothing to write; provider detail stays on the failure as `e.cause` (the SDK's `APICallError`, with `statusCode`, `responseHeaders`, `responseBody`, `data`)
- `AiError.QuotaExhaustedErrorMetadata` → Nothing to write; provider detail stays on the failure as `e.cause` (the SDK's `APICallError`, with `statusCode`, `responseHeaders`, `responseBody`, `data`)
- `AiError.AuthenticationErrorMetadata` → Nothing to write; provider detail stays on the failure as `e.cause` (the SDK's `APICallError`, with `statusCode`, `responseHeaders`, `responseBody`, `data`)
- `AiError.ContentPolicyErrorMetadata` → Nothing to write; provider detail stays on the failure as `e.cause` (the SDK's `APICallError`, with `statusCode`, `responseHeaders`, `responseBody`, `data`)
- `AiError.InvalidRequestErrorMetadata` → Nothing to write; provider detail stays on the failure as `e.cause` (the SDK's `APICallError`, with `statusCode`, `responseHeaders`, `responseBody`, `data`)
- `AiError.InvalidResponseErrorMetadata` → Nothing to write; provider detail stays on the failure as `e.cause` (the SDK's `APICallError`, with `statusCode`, `responseHeaders`, `responseBody`, `data`)
- `AiError.InternalProviderErrorMetadata` → Nothing to write; provider detail stays on the failure as `e.cause` (the SDK's `APICallError`, with `statusCode`, `responseHeaders`, `responseBody`, `data`)
- `AiError.InvalidOutputErrorMetadata` → Nothing to write; provider detail stays on the failure as `e.cause` (the SDK's `APICallError`, with `statusCode`, `responseHeaders`, `responseBody`, `data`)
- `AiError.StructuredOutputErrorMetadata` → Nothing to write; provider detail stays on the failure as `e.cause` (the SDK's `APICallError`, with `statusCode`, `responseHeaders`, `responseBody`, `data`)
- `AiError.UnsupportedSchemaErrorMetadata` → Nothing to write; provider detail stays on the failure as `e.cause` (the SDK's `APICallError`, with `statusCode`, `responseHeaders`, `responseBody`, `data`)
- `AiError.UnknownErrorMetadata` → Nothing to write; provider detail stays on the failure as `e.cause` (the SDK's `APICallError`, with `statusCode`, `responseHeaders`, `responseBody`, `data`)
- `AiError.buildErrorDescription` → `e.cause instanceof Error ? e.cause.message : String(e.cause)`
- `AiError.UnsupportedSchemaError` → A thrown `Error` (defect): the schema passed to `Output.object` or a tool cannot be expressed as JSON Schema for this provider
- `AiError.InvalidToolResultError` → A thrown `Error` (defect): the tool op returned a value that violates its own `outputSchema`
- `AiError.ToolResultEncodingError` → A thrown `Error` (defect): the tool result is not JSON-serializable
- `AiError.ToolConfigurationError` → A thrown `Error` (defect) from the provider package when a provider tool gets invalid `args`
- `AiError.ToolkitRequiredError` → Nothing to write; `tools` is a typed option, an approval flow without tools does not compile
- `AiError.AiError` → Nothing to write; the failure is the tagged value itself: `recover(op, { AiRateLimited: (e) => … })`
- `AiError.isAiErrorReason` → Nothing to write; `switch (e.name)` is exhaustive under `--strict`
- `AiError.make` → `fail(new AiRateLimited({ retryAfter: 2_000 }))`

**Done by a recipe over the library you already picked** (`out-of-scope`, recipe (Q-P3-18), 5)

- `AiError.HttpResponseDetails` → `APICallError` fields: `e.cause.statusCode`, `e.cause.responseHeaders`, `e.cause.responseBody`
- `AiError.UsageInfo` → `import type { LanguageModelUsage } from 'ai'`: `{ inputTokens, outputTokens, totalTokens, inputTokenDetails, outputTokenDetails }`
- `AiError.HttpContext` → `APICallError` fields `url`, `requestBodyValues`, `statusCode`, `responseHeaders`, `responseBody`
- `AiError.ToolNotFoundError` → `NoSuchToolError.isInstance(cause)`; give the model a chance first with the `repairToolCall` option of `generateText`
- `AiError.ToolParameterValidationError` → `InvalidToolInputError.isInstance(cause)`; same `repairToolCall` hook

**Provided by `@better-effect/core`** (`core`, 1)

- `AiError.isAiError` → `r.kind === 'failure' && r.error.name.startsWith('Ai')` is rarely needed; `recover(op, { AiRateLimited: …, AiUnavailable: … })` handles by tag and narrows `E`

**Proposed addition** (`new-in-be`, 14)

- `AiError.NetworkError` → `new AiUnavailable({ status: undefined, cause })`: a call that never got a response
- `AiError.RateLimitError` → `class AiRateLimited extends NamedError('AiRateLimited')<{ retryAfter: number | undefined }> {}`; use: `retry(op, { times: 5, retryOnError: 'AiRateLimited', policy: ({ error }) => error?.retryAfter ?? 1_000 })`
- `AiError.QuotaExhaustedError` → `class AiQuotaExceeded extends NamedError('AiQuotaExceeded')<{ cause: unknown }> {}`
- `AiError.AuthenticationError` → `class AiAuthFailed extends NamedError('AiAuthFailed')<{ status: number }> {}`
- `AiError.ContentPolicyError` → `class AiContentFiltered extends NamedError('AiContentFiltered')<{ cause: unknown }> {}`
- `AiError.InvalidRequestError` → `class AiInvalidRequest extends NamedError('AiInvalidRequest')<{ status: number; message: string }> {}`
- `AiError.InternalProviderError` → `new AiUnavailable({ status: 503, cause })`
- `AiError.InvalidResponseError` → `AiInvalidOutput { text: undefined, cause }` (B-AiError-ai01-09, S-ai-03), not `AiError`, where `cause` is the SDK's `InvalidResponseDataError`, `JSONParseError` or `TypeValidationError`
- `AiError.InvalidOutputError` → `class AiInvalidOutput extends NamedError('AiInvalidOutput')<{ text: string | undefined; cause: unknown }> {}`
- `AiError.StructuredOutputError` → `new AiInvalidOutput({ text: cause.text, cause })` from `NoObjectGeneratedError.isInstance(cause)`; react with `retry(op, { times: 2, retryOnError: 'AiInvalidOutput' })`
- `AiError.UnknownError` → `class AiError extends NamedError('AiError')<{ cause: unknown }> {}`
- `AiError.InvalidUserInputError` → `new AiInvalidRequest({ status: 400, message })`; the SDK raises `InvalidPromptError` / `UnsupportedFunctionalityError` before sending
- `AiError.AiErrorReason (type)` → `type AiFailure = AiRateLimited | AiQuotaExceeded | AiAuthFailed | AiContentFiltered | AiInvalidRequest | AiUnavailable | AiInvalidOutput | AiError`
- `AiError.reasonFromHttpStatus` → `toAiFailure(cause)`, used as the second argument of `airlock` or inside `generate`

**Still open; what you write today** (`open`, 2)

- `AiError.AiErrorReason (const)` → Q-C11-09. Today, class plus wire schema side by side: `const AiFailureWire = z.discriminatedUnion('name', [z.object({ name: z.literal('AiRateLimited'), retryAfter: z.optional(z.number()) }), z.object({ name: z.literal('AiUnavailable'), status: z.optional(z.number()) }) /* … */])`
- `AiError.AiErrorEncoded` → Q-C11-09. Today: `z.output<typeof AiFailureWire>`

## Use these instead

`AiError`: a taxonomy of provider failures. The SDK already throws classes with a status code on them; the recipe sorts them into tags once.

- [ai](https://www.npmjs.com/package/ai): `APICallError`, `NoObjectGeneratedError`, `NoSuchToolError`, `InvalidToolInputError`, `RetryError`, each with a static `isInstance`. Fits because: `isInstance` works across duplicated package copies, so the classifier is a short `if` chain
- [@anthropic-ai/sdk](https://www.npmjs.com/package/@anthropic-ai/sdk): provider SDK errors (`APIError` with `status` and `headers`) when calling one vendor directly. Fits because: same status-code table, same tags
- [valibot](https://www.npmjs.com/package/valibot): a wire schema for a failure that must cross a process boundary. Fits because: `z.discriminatedUnion('name', [...])` beside the classes until Q-C11-09 is answered

## Notes and gaps

- Design position (N-C07-03): upstream models failures as wrapper → reason → metadata. better-effect conventions already settled the shape in earlier batches: failures are a flat `NamedError` union, retryability lives in the retry call, provider detail is `cause` (C20, C29). The AI area follows that; the only new design is the tag list.
- Why eight tags and not twenty: a tag earns its place when callers react differently to it. Tool-contract violations by our own code are defects; malformed provider replies share the catch-all. Upstream's `isRetryable` getter becomes `retryOnError: ['AiRateLimited', 'AiUnavailable']`, written where the retry is.
- `cause` hygiene: `APICallError` carries `requestBodyValues` (the prompt) and response headers. Log `e.name` and status; never serialize `cause` to a client. This is the same rule C17 set for untrusted-input failures.
- Tool failures are not here on purpose. A typed failure of a tool op is rendered for the model by `toTool`'s `failures` record and never reaches `AiFailure`; see `ai/Tool` and Q-C07-04.
- Open (tag set): Q-C07-03: the `AiFailure` tag set and its classifier (N-C07-03). Confirm (a) the eight tags (`AiRateLimited`, `AiQuotaExceeded`, `AiAuthFailed`, `AiContentFiltered`, `AiInvalidRequest`, `AiUnavailable`, `AiInvalidOutput`, catch-all `AiError`); (b) that a `content-filter` or `length` finish reason stays a value on the result (`result.finishReason`) and is not turned into a failure; (c) that the recipe always passes `maxRetries: 0` so retries exist in one place, `@better-effect/schedule` `retry` (CC-06), with `retryAfter` read from the `retry-after` header; (d) that the classifier is replaceable per call (same question as Q-C29-02 for `toDbError`)
- Open (`AiErrorReason (const)`): Q-C11-09 (existing): does `NamedError` get a schema-backed variant for failures that cross a process boundary? AI failures cross one in three places: a persisted conversation, a streamed UI response, an MCP tool result. Note that `cause` must be dropped on the wire: it can contain the prompt and request headers
- Open (`AiErrorEncoded`): Q-C11-09 (existing): the serialized form of a failure; see `AiErrorReason (const)`

---
<!-- file: api/packages/effect/ai/AnthropicStructuredOutput.md -->

# packages/effect/ai/AnthropicStructuredOutput → better-effect

Upstream purpose: One function that rewrites a schema into the subset of JSON Schema that Anthropic's structured-output mode accepts (unsupported constraints are moved into descriptions or removed, optional fields are reshaped) and returns the rewritten codec together with the JSON Schema, failing when a schema cannot be expressed at all.

Module disposition: not-needed → nothing to write: `output: Output.object({ schema })` and the Anthropic provider package adapts the JSON Schema for its API; the reply is validated against your original schema afterwards

Package fate: see package summary (`ai/index`): the `effect/unstable/ai` subpath becomes the AI recipe (`airlocks/ai.ts`) over the Vercel AI SDK (proposed, N-C07-01) and the MCP recipes (`airlocks/mcp-client.ts`, `airlocks/mcp-server.ts`) over the official MCP SDK (proposed, N-C07-06); AG-UI, tokenizers and agent frameworks are out of scope. There is no `@better-effect/ai` (DL-05)

## Exports (1)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `toCodecAnthropic` | function | `not-needed` | `generate({ prompt, output: Output.object({ schema: toStandardJsonSchema(Answer) }) })`; strict tool inputs: `tool({ inputSchema, strict: true, … })` | The rewrite happens in `@ai-sdk/anthropic`. A constraint the vendor ignores is still enforced when the SDK validates the reply, and a mismatch is `AiInvalidOutput` |

## You already have this

A schema-to-schema compiler so that a schema library can talk to Anthropic. Passing JSON Schema to the provider package turned out to be allowed.

**The concept is gone; write this instead** (`not-needed`, 1)

- `AnthropicStructuredOutput.toCodecAnthropic` → `generate({ prompt, output: Output.object({ schema: toStandardJsonSchema(Answer) }) })`; strict tool inputs: `tool({ inputSchema, strict: true, … })`

## Use these instead

`toCodecAnthropic`: provider-specific schema surgery, done inside the provider package.

- [@ai-sdk/anthropic](https://www.npmjs.com/package/@ai-sdk/anthropic): the Anthropic provider: applies the vendor's structured-output restrictions to the JSON Schema it is given. Fits because: you keep one schema; the provider-specific part is not your code
- [@valibot/to-json-schema](https://www.npmjs.com/package/@valibot/to-json-schema): `toStandardJsonSchema(schema)`: gives a valibot schema the JSON Schema side the SDK needs. Fits because: Standard Schema in, Standard JSON Schema out; verified with `ai@7`
- [zod](https://www.npmjs.com/package/zod): a validator whose schemas carry JSON Schema natively. Fits because: accepted by the SDK as-is; no converter call

## Notes and gaps

- Standard Schema has no structural introspection (C18 note), so better-effect could not implement this rewrite generically even if it wanted to. The JSON Schema is produced by the validator's own converter; whether `@better-effect/schema` wraps that as `jsonSchema(schema)` is Q-C11-08.

---
<!-- file: api/packages/effect/ai/Chat.md -->

# packages/effect/ai/Chat → better-effect

Upstream purpose: A stateful conversation: a mutable history plus `generateText`, `streamText` and `generateObject` methods that append the user's input and the model's reply to that history, one call at a time. A chat can be exported to and restored from a structure or JSON. A second service persists chats in a key-value backing store by id, with optional time-to-live, and returns chats that save themselves after each call.

Module disposition: not-needed → nothing to write: the history is a `ModelMessage[]` the caller owns; after each call `history.push(...result.responseMessages)`; export is `JSON.stringify`, import is `decode(z.array(modelMessageSchema))`; persistence is the app's `KeyValueStore` port. Whether a helper ships is Q-C07-06

Package fate: see package summary (`ai/index`): the `effect/unstable/ai` subpath becomes the AI recipe (`airlocks/ai.ts`) over the Vercel AI SDK (proposed, N-C07-01) and the MCP recipes (`airlocks/mcp-client.ts`, `airlocks/mcp-server.ts`) over the official MCP SDK (proposed, N-C07-06); AG-UI, tokenizers and agent frameworks are out of scope. There is no `@better-effect/ai` (DL-05)

## Exports (15)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Chat` | const | `not-needed` | `const history: ModelMessage[] = []` in the scope that owns the conversation (a request handler, a Durable Object, a UI store) | No service; state that belongs to one conversation is a local value, state shared across requests is storage |
| `StreamTextOptions` | interface | `out-of-scope` | `stream({ messages: history, tools, stopWhen: isStepCount(8) })` | Upstream's `maxSteps` is the SDK's `stopWhen`; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `TypeId` | type | `not-needed` | Nothing to write | No runtime brand |
| `TypeId` | const | `not-needed` | Nothing to write | No runtime brand |
| `Chat` | interface | `out-of-scope` | `history.push({ role: 'user', content: text }); const r = await use(generate({ messages: history })); history.push(...r.responseMessages)` | Three lines per turn. For a stream, append `await result.responseMessages` after it finishes; with the proposed `stream` helper, fold the parts or use `streamText` directly for this; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `empty` | const | `platform` | `const history: ModelMessage[] = []` | An array |
| `fromPrompt` | const | `platform` | `const history: ModelMessage[] = [{ role: 'user', content: 'Hello' }]`; system text goes in `instructions` on the call | An array literal |
| `fromExport` | const | `package` | `const history = await use(decode(z.array(modelMessageSchema))(data))` (`@better-effect/schema`, with the SDK's `modelMessageSchema`) | Validate anything that comes back from storage; `ParseError` on mismatch |
| `fromJson` | const | `package` | `const history = await use(decode(z.array(modelMessageSchema))(JSON.parse(text)))` | Same, after `JSON.parse`. Invalid JSON is a `SyntaxError`; catch it and `fail` if the text is untrusted |
| `ChatNotFoundError` | class | `core` | `class ConversationNotFound extends NamedError('ConversationNotFound')<{ id: string }> {}` | An app-declared failure |
| `Persistence` | class | `open` | Q-C07-06. Today: `await deps.store.set('chat:' + id, JSON.stringify(history), ttl)` and `const text = await deps.store.get('chat:' + id)` on the app's `KeyValueStore` port | Q-C07-06: conversation state. Upstream ships a stateful `Chat` with history, export / import and a persistence service. The AI SDK keeps history as a plain `ModelMessage[]` that the caller owns. Candidates: (a) nothing ships: an array in a variable, `JSON.stringify` to the app's own `KeyValueStore` port (this file set assumes this); (b) a small `conversation(store, id)` helper in the AI recipe (`airlocks/ai.ts`) that loads, appends `result.responseMessages` and saves, which needs the general KV port of Q-C25-01 and the stored-failure answer of Q-C11-09 |
| `Persistence` | namespace | `not-needed` | Nothing to write; the port type is `KeyValueStore` (`get`, `set(key, value, ttl?)`, `delete`), see C25 | No namespaces (C-09 erasable syntax) |
| `Persisted` | interface | `not-needed` | Nothing to write; save after the turn, as in the recipe | A chat object that saves itself is a turn function that ends with `store.set` |
| `makePersisted` | const | `package` | `wire({ store: () => new Keyv(config.redisUrl) })` (`@better-effect/wire`); the turn op declares `deps: { store: KeyValueStore }` | The store is a dep. Whether better-effect exports the `KeyValueStore` port type is Q-C25-01 |
| `layerPersisted` | const | `not-needed` | Nothing to write; see `makePersisted` | No layers (CC-03 Dependencies) |

## You already have this

A service that owns an array so that it can push to it for you, with a semaphore so the pushes take turns.

**The platform already does it** (`platform`, 2)

- `Chat.empty` → `const history: ModelMessage[] = []`
- `Chat.fromPrompt` → `const history: ModelMessage[] = [{ role: 'user', content: 'Hello' }]`; system text goes in `instructions` on the call

**The concept is gone; write this instead** (`not-needed`, 6)

- `Chat.Chat (const)` → `const history: ModelMessage[] = []` in the scope that owns the conversation (a request handler, a Durable Object, a UI store)
- `Chat.TypeId (type)` → Nothing to write
- `Chat.TypeId (const)` → Nothing to write
- `Chat.Persistence (namespace)` → Nothing to write; the port type is `KeyValueStore` (`get`, `set(key, value, ttl?)`, `delete`), see C25
- `Chat.Persisted` → Nothing to write; save after the turn, as in the recipe
- `Chat.layerPersisted` → Nothing to write; see `makePersisted`

**Done by a recipe over the library you already picked** (`out-of-scope`, recipe (Q-P3-18), 2)

- `Chat.StreamTextOptions` → `stream({ messages: history, tools, stopWhen: isStepCount(8) })`
- `Chat.Chat (interface)` → `history.push({ role: 'user', content: text }); const r = await use(generate({ messages: history })); history.push(...r.responseMessages)`

**Provided by `@better-effect/core`** (`core`, 1)

- `Chat.ChatNotFoundError` → `class ConversationNotFound extends NamedError('ConversationNotFound')<{ id: string }> {}`

**Provided by another `@better-effect/*` package** (`package`, 3)

- `Chat.fromExport` → `const history = await use(decode(z.array(modelMessageSchema))(data))` (`@better-effect/schema`, with the SDK's `modelMessageSchema`)
- `Chat.fromJson` → `const history = await use(decode(z.array(modelMessageSchema))(JSON.parse(text)))`
- `Chat.makePersisted` → `wire({ store: () => new Keyv(config.redisUrl) })` (`@better-effect/wire`); the turn op declares `deps: { store: KeyValueStore }`

**Still open; what you write today** (`open`, 1)

- `Chat.Persistence (class)` → Q-C07-06. Today: `await deps.store.set('chat:' + id, JSON.stringify(history), ttl)` and `const text = await deps.store.get('chat:' + id)` on the app's `KeyValueStore` port

## Use these instead

`Chat`: an array of messages and a place to save it.

- [ai](https://www.npmjs.com/package/ai): `ModelMessage`, `result.responseMessages`, `modelMessageSchema`, `pruneMessages`. Fits because: history is plain JSON data you own, so storing and trimming are ordinary code
- [keyv](https://www.npmjs.com/package/keyv): key-value storage with TTL and many backends. Fits because: structurally the `KeyValueStore` port from C25; or use the port directly
- [@ai-sdk/react](https://www.npmjs.com/package/@ai-sdk/react): `useChat` when the conversation lives in a browser UI. Fits because: talks to a route that returns `result.toUIMessageStreamResponse()`; the server side stays an op

### Recipe: a conversation turn with saved history

```ts reference
import { modelMessageSchema, type ModelMessage } from 'ai';
import { z } from "zod/mini"; // the SDK's message schema is a Zod schema; Zod schemas are Standard Schemas, so `decode` takes it

class ConversationNotFound extends NamedError('ConversationNotFound')<{ id: string }> {}

export const turn = (id: string, userText: string) =>
  op<{ errors: AiFailure | ConversationNotFound | ParseError; deps: { model: LanguageModel; store: KeyValueStore } }>('turn')(async ({ use, deps, fail }) => {
    const saved = await deps.store.get(`chat:${id}`);
    if (saved === undefined) return fail(new ConversationNotFound({ id }));
    const history: ModelMessage[] = await use(decode(z.array(modelMessageSchema))(JSON.parse(saved)));
    history.push({ role: 'user', content: userText });
    const result = await use(generate({ messages: history }));
    history.push(...result.responseMessages);
    await deps.store.set(`chat:${id}`, JSON.stringify(history), 30 * 24 * 60 * 60 * 1000);
    return result.text;
  });
```

## Notes and gaps

- Concurrent turns on one conversation: upstream serialises calls with a semaphore inside the chat object. With storage in the picture the real guard is at the store (optimistic version check, or a single-writer runtime such as a Durable Object, Q-C15-01); in one process, `semaphore(1)` from `@better-effect/sync` around the turn.
- What is stored: `ModelMessage[]` is the model-facing history. UI-facing history (`UIMessage[]`, with tool states and data parts) is a different shape; convert with `convertToModelMessages` at the route.
- History growth: trim with `pruneMessages` or summarise older turns; see `ai/Tokenizer`.
- Stored failures: if a turn that failed is recorded in the history store, its encoding is Q-C11-09.
- Open (`Persistence (class)`): Q-C07-06: conversation state. Upstream ships a stateful `Chat` with history, export / import and a persistence service. The AI SDK keeps history as a plain `ModelMessage[]` that the caller owns. Candidates: (a) nothing ships: an array in a variable, `JSON.stringify` to the app's own `KeyValueStore` port (this file set assumes this); (b) a small `conversation(store, id)` helper in the AI recipe (`airlocks/ai.ts`) that loads, appends `result.responseMessages` and saves, which needs the general KV port of Q-C25-01 and the stored-failure answer of Q-C11-09

---
<!-- file: api/packages/effect/ai/Decision.md -->

# packages/effect/ai/Decision → better-effect

Upstream purpose: A small vocabulary for asking a model closed questions about an input: classify it into one of several labelled criteria, rate it on an ordered scale, estimate the probability that a statement holds, or locate a target in an image as a bounding box. Several named decisions and one input schema form a definition that is answered in a single provider call; each answer type is derived from its decision, and a failed validation is reported per decision as unanswered with a reason.

Module disposition: out-of-scope (recipe: airlocks/ai.ts; Q-P3-18 open: disposition word) → the AI SDK's decision API used directly: `experimental_decide({ model, state, questions })`, where a question is `{ type: 'choice' | 'score' | 'boolean' | 'box', instructions, criteria }`; lifted with `airlock` and `toAiFailure`. No wrapper while the API is experimental (Q-C07-08)

Package fate: see package summary (`ai/index`): the `effect/unstable/ai` subpath becomes the AI recipe (`airlocks/ai.ts`) over the Vercel AI SDK (proposed, N-C07-01) and the MCP recipes (`airlocks/mcp-client.ts`, `airlocks/mcp-server.ts`) over the official MCP SDK (proposed, N-C07-06); AG-UI, tokenizers and agent frameworks are out of scope. There is no `@better-effect/ai` (DL-05)

## Exports (29)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `TypeId` | type | `not-needed` | Nothing to write | No runtime brand |
| `TypeId` | const | `not-needed` | Nothing to write | No runtime brand |
| `Description` | type | `out-of-scope` | A string, a JSON object or an array, wherever a question takes `instructions` or a criterion | Same three shapes in the SDK; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `Classify` | interface | `out-of-scope` | `{ type: 'choice', instructions: 'Which team handles this ticket?', criteria: { billing: 'Invoices and payments', tech: 'Bugs and outages', other: null } }` | Question type `choice`; criteria keys are the labels; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `Rate` | interface | `out-of-scope` | `{ type: 'score', instructions: 'How urgent is it?', criteria: ['can wait', 'this week', 'today', 'now'] }` | Question type `score`; criteria are ordered; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `Probability` | interface | `out-of-scope` | `{ type: 'boolean', instructions: 'The customer is asking for a refund', criteria: { true: 'explicit or implied request', false: null } }` | Question type `boolean`; the answer is a probability; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `Locate` | interface | `out-of-scope` | `{ type: 'box', instructions: 'The total amount on the receipt' }`, with the image in `state` as a file part | Question type `box`; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `ImageKey` | const | `not-needed` | Nothing to write; an image is a `{ type: 'file', mediaType: 'image/png', data }` part in `state` | Upstream marks image fields inside an encoded input; the SDK takes parts |
| `ImageEncoded` | interface | `out-of-scope` | `{ type: 'file', mediaType: 'image/png', data: bytes }` or `data: new URL(…)` in a `state` array | SDK file part; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `Image` | interface | `not-needed` | `Uint8Array \| URL` | Platform types |
| `Image` | const | `not-needed` | Nothing to write; build the file part where you build `state` | No schema-level image field |
| `ImagePaths` | type | `not-needed` | Nothing to write | Type-level helper for locating image fields in an input type |
| `Any` | type | `not-needed` | The `questions` record's value type (`Experimental_DecisionQuestion` from `ai`) | Union type from the SDK |
| `ClassifyAnswer` | interface | `out-of-scope` | `r.answers.team` → `{ type: 'choice', choice: 'billing', probabilities?: { billing: 0.91, … } }` | Typed from the criteria keys; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `RateAnswer` | interface | `out-of-scope` | `r.answers.urgency` → `{ type: 'score', score: 2, probabilities? }` | Index into the ordered criteria; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `ProbabilityAnswer` | interface | `out-of-scope` | `r.answers.refund` → `{ type: 'boolean', probability: 0.83 }` | A number between 0 and 1; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `BoundingBox` | interface | `out-of-scope` | `{ top, bottom, left, right }`, each a fraction of the image | Same four edges; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `LocateAnswer` | interface | `out-of-scope` | `r.answers.total` → `{ type: 'box', box: { top, bottom, left, right } }` | SDK answer shape; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `Answer` | type | `not-needed` | `Experimental_DecisionAnswer<Q>` from `ai`, or `typeof r.answers.team` | Type helper shipped by the SDK |
| `Answers` | type | `not-needed` | `typeof r.answers` | Keyed by question id, inferred from the `questions` object |
| `Unanswered` | interface | `out-of-scope` | A refusal rejects the call with `Experimental_DecisionRefusalError` (`questionIds`); map it in the lifter: `Experimental_DecisionRefusalError.isInstance(cause) ? new AiContentFiltered({ cause }) : toAiFailure(cause)` | Gap: upstream can report one unanswered decision while returning the others (`decideSettled`). The SDK call is all-or-nothing; ask the questions in separate calls with `allSettled` if partial answers matter; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `Outcome` | type | `not-needed` | `Result<Answer, AiFailure>` per call when questions are asked separately | See `Unanswered` |
| `Outcomes` | type | `not-needed` | The array `allSettled` returns | See `Unanswered` |
| `Definition` | interface | `not-needed` | `const questions = { team: { … }, urgency: { … } } as const` plus the type of `state` | A const object; the input schema is whatever you validate `state` with |
| `classify` | const | `out-of-scope` | `team: { type: 'choice', instructions, criteria: { billing: '…', tech: '…' } }` | An object literal; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `rate` | const | `out-of-scope` | `urgency: { type: 'score', instructions, criteria: ['low', 'medium', 'high'] }` | An object literal; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `probability` | const | `out-of-scope` | `refund: { type: 'boolean', instructions }` | An object literal; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `locate` | const | `out-of-scope` | `total: { type: 'box', instructions }` | An object literal; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `make` | const | `out-of-scope` | `airlock({ classify: toAiFailure })((signal) => experimental_decide({ model: deps.decider, state: { ticket }, questions, abortSignal: signal, maxRetries: 0 }))` inside an op that declares `deps: { decider: Experimental_DecisionModel }` | The definition is the `questions` object plus the function that builds `state`; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |

## You already have this

Four constructors that return object literals with a brand on them. The SDK takes the object literals.

**The concept is gone; write this instead** (`not-needed`, 12)

- `Decision.TypeId (type)` → Nothing to write
- `Decision.TypeId (const)` → Nothing to write
- `Decision.ImageKey` → Nothing to write; an image is a `{ type: 'file', mediaType: 'image/png', data }` part in `state`
- `Decision.Image (interface)` → `Uint8Array | URL`
- `Decision.Image (const)` → Nothing to write; build the file part where you build `state`
- `Decision.ImagePaths` → Nothing to write
- `Decision.Any` → The `questions` record's value type (`Experimental_DecisionQuestion` from `ai`)
- `Decision.Answer` → `Experimental_DecisionAnswer<Q>` from `ai`, or `typeof r.answers.team`
- `Decision.Answers` → `typeof r.answers`
- `Decision.Outcome` → `Result<Answer, AiFailure>` per call when questions are asked separately
- `Decision.Outcomes` → The array `allSettled` returns
- `Decision.Definition` → `const questions = { team: { … }, urgency: { … } } as const` plus the type of `state`

**Done by a recipe over the library you already picked** (`out-of-scope`, recipe (Q-P3-18), 17)

- `Decision.Description` → A string, a JSON object or an array, wherever a question takes `instructions` or a criterion
- `Decision.Classify` → `{ type: 'choice', instructions: 'Which team handles this ticket?', criteria: { billing: 'Invoices and payments', tech: 'Bugs and outages', other: null } }`
- `Decision.Rate` → `{ type: 'score', instructions: 'How urgent is it?', criteria: ['can wait', 'this week', 'today', 'now'] }`
- `Decision.Probability` → `{ type: 'boolean', instructions: 'The customer is asking for a refund', criteria: { true: 'explicit or implied request', false: null } }`
- `Decision.Locate` → `{ type: 'box', instructions: 'The total amount on the receipt' }`, with the image in `state` as a file part
- `Decision.ImageEncoded` → `{ type: 'file', mediaType: 'image/png', data: bytes }` or `data: new URL(…)` in a `state` array
- `Decision.ClassifyAnswer` → `r.answers.team` → `{ type: 'choice', choice: 'billing', probabilities?: { billing: 0.91, … } }`
- `Decision.RateAnswer` → `r.answers.urgency` → `{ type: 'score', score: 2, probabilities? }`
- `Decision.ProbabilityAnswer` → `r.answers.refund` → `{ type: 'boolean', probability: 0.83 }`
- `Decision.BoundingBox` → `{ top, bottom, left, right }`, each a fraction of the image
- `Decision.LocateAnswer` → `r.answers.total` → `{ type: 'box', box: { top, bottom, left, right } }`
- `Decision.Unanswered` → A refusal rejects the call with `Experimental_DecisionRefusalError` (`questionIds`); map it in the lifter: `Experimental_DecisionRefusalError.isInstance(cause) ? new AiContentFiltered({ cause }) : toAiFailure(cause)`
- `Decision.classify` → `team: { type: 'choice', instructions, criteria: { billing: '…', tech: '…' } }`
- `Decision.rate` → `urgency: { type: 'score', instructions, criteria: ['low', 'medium', 'high'] }`
- `Decision.probability` → `refund: { type: 'boolean', instructions }`
- `Decision.locate` → `total: { type: 'box', instructions }`
- `Decision.make` → `airlock({ classify: toAiFailure })((signal) => experimental_decide({ model: deps.decider, state: { ticket }, questions, abortSignal: signal, maxRetries: 0 }))` inside an op that declares `deps: { decider: Experimental_DecisionModel }`

## Use these instead

`Decision`: closed questions for a model. The SDK calls it `decide`, with an `experimental_` prefix it means.

- [ai](https://www.npmjs.com/package/ai): `experimental_decide({ model, state, questions })`: choice, score, boolean and box questions answered in one call, with probabilities where the provider reports them. Fits because: plain async with `abortSignal`; lift with `airlock`. Experimental: pin the version
- [@ai-sdk/gateway](https://www.npmjs.com/package/@ai-sdk/gateway): a provider that exposes decision-capable models by id string. Fits because: the `model` argument accepts the id; nothing else changes
- [valibot](https://www.npmjs.com/package/valibot): validating the state object before it is sent. Fits because: any Standard Schema validator through `decode`

## Notes and gaps

- Why no `decide` helper in the proposed recipe: the SDK marks the API experimental (the export is `experimental_decide`, with `experimental_evaluate` as an alias). A wrapper would freeze a moving target under our stability rules (QG-06, CC-11).
- Probabilities are only present when the provider reports a distribution; treat `probabilities` as optional.
- Open: Q-C07-08: experimental upstream-of-upstream APIs. Decisions (`experimental_decide`), extraction, skills upload and tool approval are marked experimental in the AI SDK and may change in a minor release, which collides with QG-06 API stability if the AI recipe (`airlocks/ai.ts`) wraps them. Candidates: (a) no wrapper: the docs show `airlock({ classify: toAiFailure })((signal) => experimental_decide({ …, abortSignal: signal }))` and the recipe's stable surface stays at six exports (assumed here); (b) wrap them under an `@better-effect/labs-ai` package per DL-06

---
<!-- file: api/packages/effect/ai/DecisionModel.md -->

# packages/effect/ai/DecisionModel → better-effect

Upstream purpose: The service that answers decision definitions: `decide` returns every answer or fails, `decideSettled` returns a per-decision outcome. A provider implements one function that receives the JSON-encoded input, extracted images and the decisions, and returns raw answers; the module validates them (labels exist, probabilities sum, boxes are in range), computes labels from distributions and reports usage.

Module disposition: out-of-scope (recipe: airlocks/ai.ts; Q-P3-18 open: disposition word) → `experimental_decide` from `ai`, with the decision model as a declared dep (`deps: { decider: Experimental_DecisionModel }`); answer validation is done by the SDK. No wrapper while the API is experimental (Q-C07-08)

Package fate: see package summary (`ai/index`): the `effect/unstable/ai` subpath becomes the AI recipe (`airlocks/ai.ts`) over the Vercel AI SDK (proposed, N-C07-01) and the MCP recipes (`airlocks/mcp-client.ts`, `airlocks/mcp-server.ts`) over the official MCP SDK (proposed, N-C07-06); AG-UI, tokenizers and agent frameworks are out of scope. There is no `@better-effect/ai` (DL-05)

## Exports (22)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `DecisionModel` | const | `out-of-scope` | `op<{ errors: AiFailure; deps: { decider: Experimental_DecisionModel } }>('loadUser')(…)` | A declared dep, like the language model (N-C07-02); recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `TypeId` | type | `not-needed` | Nothing to write | No runtime brand |
| `TypeId` | const | `not-needed` | Nothing to write | No runtime brand |
| `DecisionUsage` | class | `out-of-scope` | `r.usage` → `{ inputTokens, outputTokens, totalTokens }`, each `number \| undefined` | On the result; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `DecideOptions` | interface | `out-of-scope` | `{ model, state, questions, maxOutputTokens?, reasoning?, abortSignal?, providerOptions? }` | Options of `experimental_decide`. Upstream's schema-typed `input` is `state`: a string, a JSON object, or an array of text / file / json parts; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `Image` | interface | `out-of-scope` | `{ type: 'file', mediaType: 'image/jpeg', data: bytes }` in `state` | SDK file part; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `ProviderImage` | interface | `not-needed` | Nothing to write; the SDK downloads or forwards URLs depending on what the model supports | Provider-side detail |
| `DecideResponseMetadata` | interface | `out-of-scope` | `r.providerMetadata` | Keyed by provider name; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `DecideResponse` | interface | `out-of-scope` | `const r = await experimental_decide(…)` → `{ answers, usage, warnings, rounding, providerMetadata, response }` | Type `Experimental_DecisionResult` from `ai`; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `DecideSettledResponse` | interface | `not-needed` | `await use(allSettled([askTeam, askUrgency]))` over one-question ops | The SDK has no settled variant; see `Decision.Unanswered` |
| `ProviderOptions` | interface | `out-of-scope` | `Experimental_DecisionModelV4CallOptions` from `@ai-sdk/provider` | Provider authors only; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `ProviderClassifyAnswer` | interface | `out-of-scope` | `{ type: 'choice', choice, probabilities? }` (`Experimental_DecisionModelV4Answer`) | Provider authors only; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `ProviderRateAnswer` | interface | `out-of-scope` | `{ type: 'score', score, probabilities? }` | Provider authors only; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `ProviderProbabilityAnswer` | interface | `out-of-scope` | `{ type: 'boolean', probability }` | Provider authors only; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `ProviderRefusalAnswer` | interface | `out-of-scope` | `throw new Experimental_DecisionRefusalError({ questionIds, provider, modelId })` | A refusal is an error in the SDK's provider contract, not an answer; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `ProviderLocateAnswer` | interface | `out-of-scope` | `{ type: 'box', box: { top, bottom, left, right } }` | Provider authors only; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `ProviderAnswer` | type | `out-of-scope` | `Experimental_DecisionModelV4Answer` from `@ai-sdk/provider` | Union type; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `ProviderResponse` | interface | `out-of-scope` | `Experimental_DecisionModelV4Result` from `@ai-sdk/provider` | Provider authors only; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `DecisionModel` | interface | `out-of-scope` | `Experimental_DecisionModel` from `ai`: a model id string for a gateway, or a provider's decision-model object | The provider contract is `Experimental_DecisionModelV4`; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `make` | const | `out-of-scope` | A provider package, or an object implementing `Experimental_DecisionModelV4` from `@ai-sdk/provider` | No second provider contract (DL-03); recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `decide` | const | `out-of-scope` | `const r = await use(airlock({ classify: toAiFailure })((signal) => experimental_decide({ model: deps.decider, state: { ticket }, questions, abortSignal: signal, maxRetries: 0 })))` | All answers or a failure. A refusal maps to `AiContentFiltered` in the lifter (see `Decision.Unanswered`); recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `decideSettled` | const | `out-of-scope` | `const [team, urgency] = await use(allSettled([ask({ team: teamQuestion }), ask({ urgency: urgencyQuestion })]))`, where `ask` is the lifted call above | One provider call per question instead of one for all: costs more tokens, gives independent outcomes. `allSettled` is the core helper from the docs pages; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |

## You already have this

A service whose provider interface has five answer types, one of which is "refused". The SDK throws for that one, which is at least honest.

**The concept is gone; write this instead** (`not-needed`, 4)

- `DecisionModel.TypeId (type)` → Nothing to write
- `DecisionModel.TypeId (const)` → Nothing to write
- `DecisionModel.ProviderImage` → Nothing to write; the SDK downloads or forwards URLs depending on what the model supports
- `DecisionModel.DecideSettledResponse` → `await use(allSettled([askTeam, askUrgency]))` over one-question ops

**Done by a recipe over the library you already picked** (`out-of-scope`, recipe (Q-P3-18), 18)

- `DecisionModel.DecisionModel (const)` → `op<{ errors: AiFailure; deps: { decider: Experimental_DecisionModel } }>('loadUser')(…)`
- `DecisionModel.DecisionUsage` → `r.usage` → `{ inputTokens, outputTokens, totalTokens }`, each `number | undefined`
- `DecisionModel.DecideOptions` → `{ model, state, questions, maxOutputTokens?, reasoning?, abortSignal?, providerOptions? }`
- `DecisionModel.Image` → `{ type: 'file', mediaType: 'image/jpeg', data: bytes }` in `state`
- `DecisionModel.DecideResponseMetadata` → `r.providerMetadata`
- `DecisionModel.DecideResponse` → `const r = await experimental_decide(…)` → `{ answers, usage, warnings, rounding, providerMetadata, response }`
- `DecisionModel.ProviderOptions` → `Experimental_DecisionModelV4CallOptions` from `@ai-sdk/provider`
- `DecisionModel.ProviderClassifyAnswer` → `{ type: 'choice', choice, probabilities? }` (`Experimental_DecisionModelV4Answer`)
- `DecisionModel.ProviderRateAnswer` → `{ type: 'score', score, probabilities? }`
- `DecisionModel.ProviderProbabilityAnswer` → `{ type: 'boolean', probability }`
- `DecisionModel.ProviderRefusalAnswer` → `throw new Experimental_DecisionRefusalError({ questionIds, provider, modelId })`
- `DecisionModel.ProviderLocateAnswer` → `{ type: 'box', box: { top, bottom, left, right } }`
- `DecisionModel.ProviderAnswer` → `Experimental_DecisionModelV4Answer` from `@ai-sdk/provider`
- `DecisionModel.ProviderResponse` → `Experimental_DecisionModelV4Result` from `@ai-sdk/provider`
- `DecisionModel.DecisionModel (interface)` → `Experimental_DecisionModel` from `ai`: a model id string for a gateway, or a provider's decision-model object
- `DecisionModel.make` → A provider package, or an object implementing `Experimental_DecisionModelV4` from `@ai-sdk/provider`
- `DecisionModel.decide` → `const r = await use(airlock({ classify: toAiFailure })((signal) => experimental_decide({ model: deps.decider, state: { ticket }, questions, abortSignal: signal, maxRetries: 0 })))`
- `DecisionModel.decideSettled` → `const [team, urgency] = await use(allSettled([ask({ team: teamQuestion }), ask({ urgency: urgencyQuestion })]))`, where `ask` is the lifted call above

## Use these instead

`DecisionModel`: the same call as `ai/Decision`, seen from the provider side.

- [ai](https://www.npmjs.com/package/ai): `experimental_decide({ model, state, questions })`: choice, score, boolean and box questions answered in one call, with probabilities where the provider reports them. Fits because: plain async with `abortSignal`; lift with `airlock`. Experimental: pin the version
- [@ai-sdk/gateway](https://www.npmjs.com/package/@ai-sdk/gateway): a provider that exposes decision-capable models by id string. Fits because: the `model` argument accepts the id; nothing else changes
- [valibot](https://www.npmjs.com/package/valibot): validating the state object before it is sent. Fits because: any Standard Schema validator through `decode`

## Notes and gaps

- Retries and timeouts wrap the lifted call like any op: `retry(timeout(ask(questions), 20_000), { times: 2, retryOnError: ['AiRateLimited', 'AiUnavailable'] })`.
- Open: Q-C07-08: experimental upstream-of-upstream APIs. Decisions (`experimental_decide`), extraction, skills upload and tool approval are marked experimental in the AI SDK and may change in a minor release, which collides with QG-06 API stability if the AI recipe (`airlocks/ai.ts`) wraps them. Candidates: (a) no wrapper: the docs show `airlock({ classify: toAiFailure })((signal) => experimental_decide({ …, abortSignal: signal }))` and the recipe's stable surface stays at six exports (assumed here); (b) wrap them under an `@better-effect/labs-ai` package per DL-06

---
<!-- file: api/packages/effect/ai/EmbeddingModel.md -->

# packages/effect/ai/EmbeddingModel → better-effect

Upstream purpose: A service for turning text into vectors: embed one string or many, with usage totals. Single embeds issued close together are collected by a request resolver and sent as one provider call. A provider implements one batch function; a separate service carries the configured vector dimension.

Module disposition: out-of-scope (recipe: airlocks/ai.ts; Q-P3-18 open: disposition word) → the AI recipe (`airlocks/ai.ts`) (proposed, N-C07-01): `deps: { embedder: EmbeddingModel }` (type from `ai`) and `embed(values)` as an op over `embedMany`; coalescing single embeds is `batch(loader)` from `@better-effect/cache`

Package fate: see package summary (`ai/index`): the `effect/unstable/ai` subpath becomes the AI recipe (`airlocks/ai.ts`) over the Vercel AI SDK (proposed, N-C07-01) and the MCP recipes (`airlocks/mcp-client.ts`, `airlocks/mcp-server.ts`) over the official MCP SDK (proposed, N-C07-06); AG-UI, tokenizers and agent frameworks are out of scope. There is no `@better-effect/ai` (DL-05)

## Exports (12)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `EmbeddingModel` | const | `new-in-be` | `op<{ errors: AiFailure; deps: { embedder: EmbeddingModel } }>('loadUser')(…)` with `import type { EmbeddingModel } from 'ai'`; wired: `wire({ embedder: () => openai.embedding(config.embeddingModelId) })` | N-C07-02 model ports in `deps`: no port type of our own; `deps: { model: LanguageModel }` and `deps: { embedder: EmbeddingModel }` use the AI SDK's provider-neutral types. `generate(options)` and `embed(values)` are ops that read the model from `deps`, pass the op's `signal` as `abortSignal` and set `maxRetries: 0`. One more field in the declared deps |
| `TypeId` | type | `not-needed` | Nothing to write | No runtime brand |
| `TypeId` | const | `not-needed` | Nothing to write | No runtime brand |
| `Dimensions` | class | `out-of-scope` | `embedMany({ model, values, dimensions: 256 })`, or keep the number in config: `deps: { embedder, dimensions: number }` | A call option where the provider supports it, a config value where the app needs it for the index schema; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `EmbeddingUsage` | class | `out-of-scope` | `result.usage.tokens` (`EmbeddingModelUsage` from `ai`) | One number; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `EmbedResponse` | class | `out-of-scope` | `const { embedding, usage } = await embed({ model, value, abortSignal })` (`EmbedResult`) | For one value. Through the helper: `const [vector] = await use(embed([text]))`; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `EmbedManyResponse` | class | `out-of-scope` | `const { embeddings, usage } = await embedMany({ model, values, abortSignal })` (`EmbedManyResult`); `embeddings[i]` belongs to `values[i]` | Order is preserved; the SDK splits large inputs into several provider calls (`maxParallelCalls`); recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `ProviderOptions` | interface | `out-of-scope` | `import type { EmbeddingModelV4 } from '@ai-sdk/provider'`; `doEmbed({ values, abortSignal })` | Provider authors only; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `ProviderResponse` | interface | `out-of-scope` | The return of `doEmbed`: `{ embeddings, usage: { tokens }, warnings }` | Provider authors only; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `EmbeddingRequest` | class | `package` | `const embedOne = batch(async (texts: readonly string[], signal: AbortSignal) => { const r = await run(embed([...texts]), { embedder }, { signal }); return r.kind === 'ok' ? ok(r.value.embeddings.map(ok)) : r })` from `@better-effect/cache`, then `await use(embedOne(text))` | Coalescing concurrent single embeds is DataLoader behaviour, which `batch` provides for any op. Options (window, max size) are Q-C11-02 |
| `EmbeddingModel` | interface | `new-in-be` | `const { embeddings } = await use(embed(['first text', 'second text']))` → `Op<Embeddings, AiFailure, { embedder: EmbeddingModel }>` (`Embeddings` is `{ embeddings, usage }`, ⚑ Q-API-ai-15). Today without the helper: `airlock({ classify: toAiFailure })((signal) => embedMany({ model, values, abortSignal: signal, maxRetries: 0 }))` | N-C07-02 model ports in `deps`: no port type of our own; `deps: { model: LanguageModel }` and `deps: { embedder: EmbeddingModel }` use the AI SDK's provider-neutral types. `generate(options)` and `embed(values)` are ops that read the model from `deps`, pass the op's `signal` as `abortSignal` and set `maxRetries: 0`. One function: an array of one is the single case |
| `make` | const | `out-of-scope` | A provider package, or `const embedder: EmbeddingModelV4 = { specificationVersion: 'v4', provider, modelId, maxEmbeddingsPerCall: 96, supportsParallelCalls: true, doEmbed }`; in tests `new MockEmbeddingModelV4({ doEmbed: async ({ values }) => ({ embeddings: values.map(() => [0, 1]), usage: { tokens: 0 }, warnings: [] }) })` | The provider contract is `EmbeddingModelV4` in `@ai-sdk/provider`; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |

## You already have this

A request resolver, a tagged request class and a batch key, so that two calls made in the same tick share a round trip. `embedMany(values)` takes an array.

**The concept is gone; write this instead** (`not-needed`, 2)

- `EmbeddingModel.TypeId (type)` → Nothing to write
- `EmbeddingModel.TypeId (const)` → Nothing to write

**Done by a recipe over the library you already picked** (`out-of-scope`, recipe (Q-P3-18), 7)

- `EmbeddingModel.Dimensions` → `embedMany({ model, values, dimensions: 256 })`, or keep the number in config: `deps: { embedder, dimensions: number }`
- `EmbeddingModel.EmbeddingUsage` → `result.usage.tokens` (`EmbeddingModelUsage` from `ai`)
- `EmbeddingModel.EmbedResponse` → `const { embedding, usage } = await embed({ model, value, abortSignal })` (`EmbedResult`)
- `EmbeddingModel.EmbedManyResponse` → `const { embeddings, usage } = await embedMany({ model, values, abortSignal })` (`EmbedManyResult`); `embeddings[i]` belongs to `values[i]`
- `EmbeddingModel.ProviderOptions` → `import type { EmbeddingModelV4 } from '@ai-sdk/provider'`; `doEmbed({ values, abortSignal })`
- `EmbeddingModel.ProviderResponse` → The return of `doEmbed`: `{ embeddings, usage: { tokens }, warnings }`
- `EmbeddingModel.make` → A provider package, or `const embedder: EmbeddingModelV4 = { specificationVersion: 'v4', provider, modelId, maxEmbeddingsPerCall: 96, supportsParallelCalls: true, doEmbed }`; in tests `new MockEmbeddingModelV4({ doEmbed: async ({ values }) => ({ embeddings: values.map(() => [0, 1]), usage: { tokens: 0 }, warnings: [] }) })`

**Provided by another `@better-effect/*` package** (`package`, 1)

- `EmbeddingModel.EmbeddingRequest` → `const embedOne = batch(async (texts: readonly string[], signal: AbortSignal) => { const r = await run(embed([...texts]), { embedder }, { signal }); return r.kind === 'ok' ? ok(r.value.embeddings.map(ok)) : r })` from `@better-effect/cache`, then `await use(embedOne(text))`

**Proposed addition** (`new-in-be`, 2)

- `EmbeddingModel.EmbeddingModel (const)` → `op<{ errors: AiFailure; deps: { embedder: EmbeddingModel } }>('loadUser')(…)` with `import type { EmbeddingModel } from 'ai'`; wired: `wire({ embedder: () => openai.embedding(config.embeddingModelId) })`
- `EmbeddingModel.EmbeddingModel (interface)` → `const { embeddings } = await use(embed(['first text', 'second text']))` → `Op<Embeddings, AiFailure, { embedder: EmbeddingModel }>` (`Embeddings` is `{ embeddings, usage }`, ⚑ Q-API-ai-15). Today without the helper: `airlock({ classify: toAiFailure })((signal) => embedMany({ model, values, abortSignal: signal, maxRetries: 0 }))`

## Use these instead

`EmbeddingModel`: text in, numbers out. The SDK function is called `embedMany`.

- [ai](https://www.npmjs.com/package/ai): `embed`, `embedMany`, `cosineSimilarity`, `EmbeddingModel` type, automatic chunking to the provider's batch limit. Fits because: Promise API with `abortSignal`; `MockEmbeddingModelV4` in `ai/test`
- [@ai-sdk/openai](https://www.npmjs.com/package/@ai-sdk/openai): a provider with embedding models (`openai.embedding(id)`); other `@ai-sdk/*` providers follow the same shape. Fits because: the model is a value for `deps`
- [@upstash/vector](https://www.npmjs.com/package/@upstash/vector): a hosted vector index, if you need somewhere to put the vectors. Fits because: HTTP client, works on edge runtimes; pgvector through Drizzle or Kysely (C29) is the SQL route

## Notes and gaps

- Caching embeddings: `memo(embedOne, { key: (text) => hash(text), ttl: () => Infinity, capacity: 10_000 })` from `@better-effect/cache`; a persistent store is Q-C11-03.
- Similarity: `cosineSimilarity(a, b)` from `ai`, or three lines of arithmetic. Upstream has no helper.
- Open (package): Q-C07-01 (user-owned, package-or-recipe): does AI get a package? G1 §1.1 and D1 DL-05 name AI as a recipe area, but G2 §5.1 lists no AI recipe. Candidates: (a) the AI recipe (`airlocks/ai.ts`) over the Vercel AI SDK (`ai`), about six exports: `generate`, `stream`, `embed`, `toTool`, `toAiFailure`, the `AiFailure` classes (N-C07-01..05); (b) recipe only: the same sixty lines shown in the docs, each app owns them (the chat / cli / graphql treatment); (c) recipes over provider SDKs directly (`@anthropic-ai/sdk`, `openai`), which means one recipe per provider. This file set assumes (a) and shows the `airlock` spelling beside every helper so (b) costs nothing to switch to

---
<!-- file: api/packages/effect/ai/IdGenerator.md -->

# packages/effect/ai/IdGenerator → better-effect

Upstream purpose: A service that produces identifiers for tool calls and response parts when the provider does not supply them, with a configurable alphabet, prefix, separator and length, and a layer to install a custom generator.

Module disposition: platform → `crypto.randomUUID()`; where the SDK's own short prefixed ids are wanted, `createIdGenerator({ prefix, size })` from `ai`

Package fate: see package summary (`ai/index`): the `effect/unstable/ai` subpath becomes the AI recipe (`airlocks/ai.ts`) over the Vercel AI SDK (proposed, N-C07-01) and the MCP recipes (`airlocks/mcp-client.ts`, `airlocks/mcp-server.ts`) over the official MCP SDK (proposed, N-C07-06); AG-UI, tokenizers and agent frameworks are out of scope. There is no `@better-effect/ai` (DL-05)

## Exports (6)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `IdGenerator` | class | `platform` | `crypto.randomUUID()`; when a test needs fixed ids, declare it: `deps: { newId: () => string }` and pass `() => 'id-1'` | Not ambient on the context; whether randomness becomes ambient is Q-C10-05 |
| `Service` | interface | `platform` | `type NewId = () => string` | A function type |
| `MakeOptions` | interface | `out-of-scope` | `createIdGenerator({ prefix: 'call', separator: '_', size: 12, alphabet: '0123456789abcdef' })` from `ai` | Same four options; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `defaultIdGenerator` | const | `out-of-scope` | `generateId()` from `ai` | Sixteen random characters; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `make` | const | `out-of-scope` | `const newId = createIdGenerator({ prefix: 'msg', size: 16 })` | Returns a plain function; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `layer` | const | `not-needed` | Nothing to write; put the function in `deps`: `wire({ newId: () => createIdGenerator({ prefix: 'msg' }) })` | No layers (CC-03 Dependencies) |

## You already have this

A service, a layer and an options interface for making up a string. `crypto.randomUUID()` has been making up strings since Node 14.17.

**The platform already does it** (`platform`, 2)

- `IdGenerator.IdGenerator` → `crypto.randomUUID()`; when a test needs fixed ids, declare it: `deps: { newId: () => string }` and pass `() => 'id-1'`
- `IdGenerator.Service` → `type NewId = () => string`

**The concept is gone; write this instead** (`not-needed`, 1)

- `IdGenerator.layer` → Nothing to write; put the function in `deps`: `wire({ newId: () => createIdGenerator({ prefix: 'msg' }) })`

**Done by a recipe over the library you already picked** (`out-of-scope`, recipe (Q-P3-18), 3)

- `IdGenerator.MakeOptions` → `createIdGenerator({ prefix: 'call', separator: '_', size: 12, alphabet: '0123456789abcdef' })` from `ai`
- `IdGenerator.defaultIdGenerator` → `generateId()` from `ai`
- `IdGenerator.make` → `const newId = createIdGenerator({ prefix: 'msg', size: 16 })`

## Use these instead

`IdGenerator`: nothing to install for the common case.

- [ai](https://www.npmjs.com/package/ai): `generateId()` and `createIdGenerator({ prefix, size, alphabet, separator })`. Fits because: already in the dependency tree when you use the SDK
- [nanoid](https://www.npmjs.com/package/nanoid): short URL-safe ids with a custom alphabet. Fits because: one function, no state, works on every runtime
- [uuid](https://www.npmjs.com/package/uuid): UUID v7 when ids should sort by time. Fits because: `v7()`; `crypto.randomUUID()` covers v4 with nothing installed

## Notes and gaps

- Tool-call ids normally come from the provider; the generator only matters for ids the application invents (message ids, conversation ids).

---
<!-- file: api/packages/effect/ai/LanguageModel.md -->

# packages/effect/ai/LanguageModel → better-effect

Upstream purpose: The central service of upstream's AI package: one interface with three operations (generate text, generate a schema-checked object, stream text), each taking a prompt, an optional toolkit and a tool-choice mode. A provider package implements two low-level functions and the module adds tool-call resolution, tool approval, response-id reuse, structured-output decoding and telemetry spans around them. About a third of the exports are type-level helpers that compute the response type, error type and service requirements from the options object.

Module disposition: out-of-scope (recipe: airlocks/ai.ts; Q-P3-18 open: disposition word) → the AI recipe (`airlocks/ai.ts`) (proposed, N-C07-01) over the Vercel AI SDK: the model is a declared dep (`deps: { model: LanguageModel }`, type from `ai`), `generate(options)` and `stream(options)` are ops over `generateText` / `streamText`, structured output is `output: Output.object({ schema })` with any Standard Schema. Package or recipe is Q-C07-01

Package fate: see package summary (`ai/index`): the `effect/unstable/ai` subpath becomes the AI recipe (`airlocks/ai.ts`) over the Vercel AI SDK (proposed, N-C07-01) and the MCP recipes (`airlocks/mcp-client.ts`, `airlocks/mcp-server.ts`) over the official MCP SDK (proposed, N-C07-06); AG-UI, tokenizers and agent frameworks are out of scope. There is no `@better-effect/ai` (DL-05)

## Exports (25)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `LanguageModel` | const | `new-in-be` | `op<{ errors: AiFailure; deps: { model: LanguageModel } }>('loadUser')(…)` with `import type { LanguageModel } from 'ai'`; wired once: `wire({ model: () => anthropic(config.modelId) })` | N-C07-02 model ports in `deps`: no port type of our own; `deps: { model: LanguageModel }` and `deps: { embedder: EmbeddingModel }` use the AI SDK's provider-neutral types. `generate(options)` and `embed(values)` are ops that read the model from `deps`, pass the op's `signal` as `abortSignal` and set `maxRetries: 0`. The service key becomes one field in the declared deps (CC-03); tests pass `new MockLanguageModelV4({ doGenerate })` from `ai/test` |
| `TypeId` | type | `not-needed` | Nothing to write; a model is a value of type `LanguageModel` | No runtime brand (CC-08 Naming) |
| `TypeId` | const | `not-needed` | Nothing to write; for generic tooling `typeof model === 'object' && 'doGenerate' in model` | No runtime brand |
| `LanguageModel` | interface | `out-of-scope` | `import type { LanguageModel } from 'ai'`: what `anthropic(id)` / `openai(id)` return; the calls are the functions `generateText`, `streamText` that take it as `model` | Upstream puts the three operations on the service; the SDK keeps the model a dumb value and the operations free functions, which is what lets it live in `deps`; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `CodecTransformer` | type | `not-needed` | Nothing to write; `output: Output.object({ schema })` and the provider package rewrites the JSON Schema for its API | The per-provider schema rewriting upstream exposes as a hook is internal to each `@ai-sdk/*` provider |
| `defaultCodecTransformer` | const | `not-needed` | Nothing to write; the default is whatever the provider package does | Same as `CodecTransformer` |
| `GenerateTextOptions` | interface | `out-of-scope` | `generate({ prompt, instructions, tools, toolChoice, activeTools, toolCallConcurrency, stopWhen })`: the options of `generateText` minus `model`, `abortSignal`, `maxRetries`; not `timeout` (recipe-owned, ⚑ Q-API-ai-05); `toolApproval` is an SDK option passed through | Upstream → SDK: `prompt` → `prompt` or `messages` (+ `instructions`); `toolkit` → `tools`; `concurrency` → `toolCallConcurrency`; `disableToolCallResolution` → pass tools without `execute` and read `result.toolCalls`; `toolCallValidation: 'deferred'` → `dynamicTool(…)`. Like upstream, the default is one model call plus its tool calls; `stopWhen: isStepCount(n)` opts into a loop; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `GenerateObjectOptions` | interface | `out-of-scope` | `generate({ prompt, output: Output.object({ schema: Answer }) })` then `result.output`; `Answer` is any Standard Schema that carries JSON Schema, e.g. `toStandardJsonSchema(z.object({ … }))` | `objectName` → `Output.object({ schema, name })`. `allowEmpty` has no option: a missing object is the `AiInvalidOutput` failure, handle it with `recover`. A schema with no JSON Schema converter is rejected by the SDK at call time (see `Tool.getJsonSchema`, Q-C11-08); recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `ToolChoice` | type | `out-of-scope` | `toolChoice: 'auto' \| 'none' \| 'required' \| { type: 'tool', toolName: 'getInvoice' }`; upstream's `oneOf` is `activeTools: ['getInvoice', 'listInvoices']` plus `toolChoice: 'required'` | Type `ToolChoice<TOOLS>` from `ai`; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `GenerateTextResponse` | class | `out-of-scope` | `const r = await use(generate({ prompt })); r.text; r.reasoningText; r.toolCalls; r.toolResults; r.finishReason; r.usage; r.responseMessages` | Type `GenerateTextResult` from `ai`. Same accessors, already computed; `r.steps` lists each model call when a loop ran; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `GenerateObjectResponse` | class | `out-of-scope` | `r.output` on the same result object: typed from the schema, already validated | No second response class; structured output is an option of the one call; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `ToolkitOption` | type | `not-needed` | Nothing to write; `tools` is an object literal `{ getInvoice, listInvoices }` | Type-level helper for the options-to-result computation |
| `ToolkitInput` | type | `not-needed` | Nothing to write; build the object inside the op: `const tools = { getInvoice: toTool(…, { deps, failures }) }` | Upstream accepts a toolkit or an effect that yields one; an op body builds the object where `deps` is in scope |
| `ExtractTools` | type | `not-needed` | Nothing to write; `typeof tools` | Type-level helper |
| `ExtractObjectValue` | type | `not-needed` | Nothing to write; `typeof result.output`, or `z.output<typeof Answer>` | Type-level helper |
| `ExtractToolParametersMode` | type | `not-needed` | Nothing to write; a call from a `dynamicTool` has `dynamic: true` and `input: unknown`, a static one is typed | Type-level helper |
| `ExtractToolParametersModeWithoutToolkit` | type | `not-needed` | Nothing to write | Type-level helper |
| `ExtractError` | type | `not-needed` | Nothing to write; the op declares `errors: AiFailure` (DL-02 declared, not inferred) | Upstream computes the error union from the toolkit's failure modes. A declared spec does not need the computation |
| `ExtractServices` | type | `not-needed` | Nothing to write; the op declares `deps: { model: LanguageModel; db: Db }` | Tool handler requirements are the op's own declared deps |
| `ProviderOptions` | interface | `out-of-scope` | `import type { LanguageModelV4CallOptions } from '@ai-sdk/provider'`: what a provider's `doGenerate` / `doStream` receives | Only provider authors see this. Response-id reuse fields are provider options on the call (see `ResponseIdTracker`); recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `make` | const | `out-of-scope` | A provider package, or by hand: `const model: LanguageModelV4 = { specificationVersion: 'v4', provider: 'acme', modelId, supportedUrls: {}, doGenerate, doStream }`; wrap an existing one with `wrapLanguageModel({ model, middleware })`; in tests `new MockLanguageModelV4({ doGenerate: async () => ({ content: [{ type: 'text', text: 'ok' }], finishReason, usage, warnings: [] }) })` | The provider contract is the `LanguageModelV4` interface in `@ai-sdk/provider`. better-effect does not define a second one (DL-03); recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `generateText` | const | `new-in-be` | `const r = await use(generate({ prompt: 'Summarise this', tools }))`. Today without the helper: `airlock({ classify: toAiFailure })((signal) => generateText({ model, prompt, abortSignal: signal, maxRetries: 0 }))` | N-C07-02 model ports in `deps`: no port type of our own; `deps: { model: LanguageModel }` and `deps: { embedder: EmbeddingModel }` use the AI SDK's provider-neutral types. `generate(options)` and `embed(values)` are ops that read the model from `deps`, pass the op's `signal` as `abortSignal` and set `maxRetries: 0`. Failures are `AiFailure` (N-C07-03). Wrap as usual: `withSpan('summarise', retry(timeout(generate(…), 30_000), { times: 3, retryOnError: ['AiRateLimited', 'AiUnavailable'] }))` |
| `generateObject` | const | `new-in-be` | `const r = await use(generate({ prompt, output: Output.object({ schema: Answer }) })); r.output` | N-C07-02 model ports in `deps`: no port type of our own; `deps: { model: LanguageModel }` and `deps: { embedder: EmbeddingModel }` use the AI SDK's provider-neutral types. `generate(options)` and `embed(values)` are ops that read the model from `deps`, pass the op's `signal` as `abortSignal` and set `maxRetries: 0`. One function for text and objects, because the SDK made structured output an option. A reply that does not match the schema fails with `AiInvalidOutput { text, cause }` |
| `streamText` | const | `new-in-be` | `for await (const part of await use(stream({ prompt }))) { if (part.type === 'text-delta') write(part.text); if (part.type === 'error') return fail(toAiFailure(part.error)); }` | N-C07-05 `stream(options)`: an op whose value is the SDK's `ReadableStream<TextStreamPart>`, consumed with `for await` or `@better-effect/stream` operators; failure typing depends on Q-C08-10. The SDK never throws from a stream: every failure, including a 401 before the first token, arrives as an in-band `{ type: 'error', error }` part, and `textStream` just ends. Whether the helper keeps that, converts it to a stream error, or fails the op when the first part is an error is Q-C08-10 (existing, user-owned core semantics): how a stream ends with a typed failure; the same choice decides how an oRPC streaming procedure forwards it (Q-C27-01) |
| `getObjectName` | const | `not-needed` | Nothing to write; `Output.object({ schema, name: 'Answer' })` when the provider wants a name | Helper that derives a name from schema annotations |

## You already have this

A service with three methods and nine exported types whose job is to work out what the three methods return. The replacement is a function that returns a result object you can hover over.

**The concept is gone; write this instead** (`not-needed`, 13)

- `LanguageModel.TypeId (type)` → Nothing to write; a model is a value of type `LanguageModel`
- `LanguageModel.TypeId (const)` → Nothing to write; for generic tooling `typeof model === 'object' && 'doGenerate' in model`
- `LanguageModel.CodecTransformer` → Nothing to write; `output: Output.object({ schema })` and the provider package rewrites the JSON Schema for its API
- `LanguageModel.defaultCodecTransformer` → Nothing to write; the default is whatever the provider package does
- `LanguageModel.ToolkitOption` → Nothing to write; `tools` is an object literal `{ getInvoice, listInvoices }`
- `LanguageModel.ToolkitInput` → Nothing to write; build the object inside the op: `const tools = { getInvoice: toTool(…, { deps, failures }) }`
- `LanguageModel.ExtractTools` → Nothing to write; `typeof tools`
- `LanguageModel.ExtractObjectValue` → Nothing to write; `typeof result.output`, or `z.output<typeof Answer>`
- `LanguageModel.ExtractToolParametersMode` → Nothing to write; a call from a `dynamicTool` has `dynamic: true` and `input: unknown`, a static one is typed
- `LanguageModel.ExtractToolParametersModeWithoutToolkit` → Nothing to write
- `LanguageModel.ExtractError` → Nothing to write; the op declares `errors: AiFailure` (DL-02 declared, not inferred)
- `LanguageModel.ExtractServices` → Nothing to write; the op declares `deps: { model: LanguageModel; db: Db }`
- `LanguageModel.getObjectName` → Nothing to write; `Output.object({ schema, name: 'Answer' })` when the provider wants a name

**Done by a recipe over the library you already picked** (`out-of-scope`, recipe (Q-P3-18), 8)

- `LanguageModel.LanguageModel (interface)` → `import type { LanguageModel } from 'ai'`: what `anthropic(id)` / `openai(id)` return; the calls are the functions `generateText`, `streamText` that take it as `model`
- `LanguageModel.GenerateTextOptions` → `generate({ prompt, instructions, tools, toolChoice, activeTools, toolCallConcurrency, stopWhen })`: the options of `generateText` minus `model`, `abortSignal`, `maxRetries`; not `timeout` (recipe-owned, ⚑ Q-API-ai-05); `toolApproval` is an SDK option passed through
- `LanguageModel.GenerateObjectOptions` → `generate({ prompt, output: Output.object({ schema: Answer }) })` then `result.output`; `Answer` is any Standard Schema that carries JSON Schema, e.g. `toStandardJsonSchema(z.object({ … }))`
- `LanguageModel.ToolChoice` → `toolChoice: 'auto' | 'none' | 'required' | { type: 'tool', toolName: 'getInvoice' }`; upstream's `oneOf` is `activeTools: ['getInvoice', 'listInvoices']` plus `toolChoice: 'required'`
- `LanguageModel.GenerateTextResponse` → `const r = await use(generate({ prompt })); r.text; r.reasoningText; r.toolCalls; r.toolResults; r.finishReason; r.usage; r.responseMessages`
- `LanguageModel.GenerateObjectResponse` → `r.output` on the same result object: typed from the schema, already validated
- `LanguageModel.ProviderOptions` → `import type { LanguageModelV4CallOptions } from '@ai-sdk/provider'`: what a provider's `doGenerate` / `doStream` receives
- `LanguageModel.make` → A provider package, or by hand: `const model: LanguageModelV4 = { specificationVersion: 'v4', provider: 'acme', modelId, supportedUrls: {}, doGenerate, doStream }`; wrap an existing one with `wrapLanguageModel({ model, middleware })`; in tests `new MockLanguageModelV4({ doGenerate: async () => ({ content: [{ type: 'text', text: 'ok' }], finishReason, usage, warnings: [] }) })`

**Proposed addition** (`new-in-be`, 4)

- `LanguageModel.LanguageModel (const)` → `op<{ errors: AiFailure; deps: { model: LanguageModel } }>('loadUser')(…)` with `import type { LanguageModel } from 'ai'`; wired once: `wire({ model: () => anthropic(config.modelId) })`
- `LanguageModel.generateText` → `const r = await use(generate({ prompt: 'Summarise this', tools }))`. Today without the helper: `airlock({ classify: toAiFailure })((signal) => generateText({ model, prompt, abortSignal: signal, maxRetries: 0 }))`
- `LanguageModel.generateObject` → `const r = await use(generate({ prompt, output: Output.object({ schema: Answer }) })); r.output`
- `LanguageModel.streamText` → `for await (const part of await use(stream({ prompt }))) { if (part.type === 'text-delta') write(part.text); if (part.type === 'error') return fail(toAiFailure(part.error)); }`

## Use these instead

`LanguageModel`: a provider-neutral model interface. The ecosystem already agreed on one; it is the `LanguageModel` type every `@ai-sdk/*` provider returns.

- [ai](https://www.npmjs.com/package/ai): `generateText`, `streamText`, `Output.object`, tool loop, provider-neutral `LanguageModel` type. Fits because: plain async functions, `abortSignal` on every call, Standard Schema for tools and structured output, `ai/test` mock models
- [@ai-sdk/anthropic](https://www.npmjs.com/package/@ai-sdk/anthropic): one of the provider packages (`@ai-sdk/openai`, `@ai-sdk/google`, … follow the same shape). Fits because: a provider is a function returning a model value, so it goes in `deps` and is swapped in tests
- [@anthropic-ai/sdk](https://www.npmjs.com/package/@anthropic-ai/sdk): a provider SDK used directly when one vendor is enough. Fits because: Promise API with `signal`; lift each call with `airlock` and the same failure tags

### Sketch: what the AI recipe (`airlocks/ai.ts`) would contain (N-C07-01..05)

Type-checked against `ai@7.0.184` with `--strict --erasableSyntaxOnly`. This is also the recipe if Q-C07-01 lands on "no package".

```ts reference
import { APICallError, NoObjectGeneratedError, generateText, streamText } from 'ai';
import type { LanguageModel, TextStreamPart, ToolSet } from 'ai';
import { NamedError, op } from '@better-effect/core';

// N-C07-03: flat failures, one classifier
export class AiRateLimited extends NamedError('AiRateLimited')<{ retryAfter: number | undefined }> {}
export class AiAuthFailed extends NamedError('AiAuthFailed')<{ status: number }> {}
export class AiQuotaExceeded extends NamedError('AiQuotaExceeded')<{ cause: unknown }> {}
export class AiContentFiltered extends NamedError('AiContentFiltered')<{ cause: unknown }> {}
export class AiInvalidRequest extends NamedError('AiInvalidRequest')<{ status: number; message: string }> {}
export class AiUnavailable extends NamedError('AiUnavailable')<{ status: number | undefined; cause: unknown }> {}
export class AiInvalidOutput extends NamedError('AiInvalidOutput')<{ text: string | undefined; cause: unknown }> {}
export class AiError extends NamedError('AiError')<{ cause: unknown }> {}
export type AiFailure = AiRateLimited | AiAuthFailed | AiQuotaExceeded | AiContentFiltered | AiInvalidRequest | AiUnavailable | AiInvalidOutput | AiError;

export const toAiFailure = (cause: unknown): AiFailure => {
  if (NoObjectGeneratedError.isInstance(cause)) return new AiInvalidOutput({ text: cause.text, cause });
  if (!APICallError.isInstance(cause)) return new AiError({ cause });
  const status = cause.statusCode;
  if (status === 429) {
    const seconds = Number(cause.responseHeaders?.['retry-after']);
    return new AiRateLimited({ retryAfter: Number.isFinite(seconds) ? seconds * 1000 : undefined });
  }
  if (status === 401 || status === 403) return new AiAuthFailed({ status });
  if (status === 402) return new AiQuotaExceeded({ cause });
  if (status === undefined || status >= 500) return new AiUnavailable({ status, cause });
  return new AiInvalidRequest({ status, message: cause.message });
};

// N-C07-02: the model is a dep, the signal is the op's signal, retries belong to @better-effect/schedule
type GenerateOptions = Omit<Parameters<typeof generateText>[0], 'model' | 'abortSignal' | 'maxRetries'>;
export const generate = (options: GenerateOptions) =>
  op<{ errors: AiFailure; deps: { model: LanguageModel } }>('generate')(async ({ deps, signal, fail }) => {
    try {
      return await generateText({ ...options, model: deps.model, abortSignal: signal, maxRetries: 0 } as Parameters<typeof generateText>[0]);
    } catch (cause) {
      if (signal.aborted) throw cause; // cancellation is not a failure (CC-02)
      return fail(toAiFailure(cause));
    }
  });

// N-C07-05: the value is the SDK's own ReadableStream of parts
export const stream = (options: GenerateOptions) =>
  op<{ errors: AiFailure; deps: { model: LanguageModel } }>('stream')(async ({ deps, signal }) => {
    const result = streamText({ ...options, model: deps.model, abortSignal: signal, maxRetries: 0, onError: () => {} } as Parameters<typeof streamText>[0]);
    const parts: ReadableStream<TextStreamPart<ToolSet>> = result.stream;
    return parts;
  });
```

Usage, with the pieces better-effect already has:

```ts reference
const Answer = toStandardJsonSchema(z.object({ total: z.number(), currency: z.string() }));

export const answer = (question: string) =>
  op<{ errors: AiFailure; deps: { model: LanguageModel; db: Db } }>('answer')(async ({ use, deps }) => {
    const tools = {
      getInvoice: toTool(
        { description: 'Look up one invoice by id', inputSchema: toStandardJsonSchema(z.object({ id: z.string() })), op: ({ id }) => getInvoice(id) },
        { deps, failures: { InvoiceNotFound: (e) => `No invoice ${e.id}` } },
      ),
    };
    const result = await use(
      withSpan('answer', retry(
        generate({ instructions: 'You are a billing assistant.', prompt: question, tools, stopWhen: isStepCount(5), output: Output.object({ schema: Answer }) }),
        { times: 3, retryOnError: ['AiRateLimited', 'AiUnavailable'] },
      )),
    );
    return { answer: result.output, usage: result.totalUsage };
  });
```

## Notes and gaps

- Design position (N-C07-02): better-effect does not define a model port. The AI SDK's `LanguageModel` type is already the provider-neutral contract with dozens of implementations; a `@better-effect` interface on top would be a third layer with one implementation. The recipe adds only what an `Op` needs: the model comes from `deps`, the op's `signal` is passed as `abortSignal`, thrown SDK errors become `NamedError` failures.
- Retries: the SDK retries twice by default. The helper passes `maxRetries: 0` so that the only retry policy is the visible one (`retry` from `@better-effect/schedule`, CC-06 Retries). With the SDK's own retries on, a failure arrives wrapped in `RetryError` (`reason: 'maxRetriesExceeded'`, `lastError`). Part of Q-C07-03.
- Cancellation: verified that `generateText` rejects when `abortSignal` aborts. The helper rethrows in that case instead of classifying, so `settle(op)` reports `{ kind: 'aborted' }` (CC-02 Cancellation).
- Tool loop: upstream resolves the tool calls of one model reply and returns. The SDK does the same by default (verified: one step) and loops only with `stopWhen`. Keep every loop bounded: `stopWhen: isStepCount(5)`.
- Tool approval (`needsApproval`, approval request / response parts) exists in the SDK with the same shape as upstream; it is experimental there (Q-C07-08).
- Telemetry: upstream opens a span per operation and writes GenAI attributes. Here the SDK's OpenTelemetry integration does that and `withSpan` gives the parent span; see `ai/Telemetry` (Q-C07-05).
- Open (package): Q-C07-01 (user-owned, package-or-recipe): does AI get a package? G1 §1.1 and D1 DL-05 name AI as a recipe area, but G2 §5.1 lists no AI recipe. Candidates: (a) the AI recipe (`airlocks/ai.ts`) over the Vercel AI SDK (`ai`), about six exports: `generate`, `stream`, `embed`, `toTool`, `toAiFailure`, the `AiFailure` classes (N-C07-01..05); (b) recipe only: the same sixty lines shown in the docs, each app owns them (the chat / cli / graphql treatment); (c) recipes over provider SDKs directly (`@anthropic-ai/sdk`, `openai`), which means one recipe per provider. This file set assumes (a) and shows the `airlock` spelling beside every helper so (b) costs nothing to switch to
- Open (failures): Q-C07-03: the `AiFailure` tag set and its classifier (N-C07-03). Confirm (a) the eight tags (`AiRateLimited`, `AiQuotaExceeded`, `AiAuthFailed`, `AiContentFiltered`, `AiInvalidRequest`, `AiUnavailable`, `AiInvalidOutput`, catch-all `AiError`); (b) that a `content-filter` or `length` finish reason stays a value on the result (`result.finishReason`) and is not turned into a failure; (c) that the recipe always passes `maxRetries: 0` so retries exist in one place, `@better-effect/schedule` `retry` (CC-06), with `retryAfter` read from the `retry-after` header; (d) that the classifier is replaceable per call (same question as Q-C29-02 for `toDbError`)

---
<!-- file: api/packages/effect/ai/McpClient.md -->

# packages/effect/ai/McpClient → better-effect

Upstream purpose: An MCP client: a scoped connection to one server over stdio (spawning a subprocess) or Streamable HTTP, with protocol-revision negotiation, list caching, limits, and methods for tools, resources and prompts. Remote tools can be bound into a native toolkit so a language model can call them, with configurable result and failure modes.

Module disposition: out-of-scope (recipe: airlocks/ai.ts; Q-P3-18 open: disposition word) → the official client used as a dep: `deps: { mcp: Client }` from `@modelcontextprotocol/client`, each call lifted with `airlock({ classify: toMcpFailure })((signal) => client.callTool(params, { signal }))` (the MCP recipes (`airlocks/mcp-client.ts`, `airlocks/mcp-server.ts`), proposed, N-C07-06). For handing remote tools to a model, `createMCPClient(…).tools()` from `@ai-sdk/mcp`

Package fate: see package summary (`ai/index`): the `effect/unstable/ai` subpath becomes the AI recipe (`airlocks/ai.ts`) over the Vercel AI SDK (proposed, N-C07-01) and the MCP recipes (`airlocks/mcp-client.ts`, `airlocks/mcp-server.ts`) over the official MCP SDK (proposed, N-C07-06); AG-UI, tokenizers and agent frameworks are out of scope. There is no `@better-effect/ai` (DL-05)

## Exports (16)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `ProtocolVersion` | type | `standard` | `client.getNegotiatedProtocolVersion()`; the set the SDK speaks is `SUPPORTED_PROTOCOL_VERSIONS` | Negotiated by the SDK during `connect` |
| `InputCapabilities` | interface | `out-of-scope` | `new Client(info, { capabilities: { elicitation: {}, sampling: {} } })` | `ClientCapabilities` in the client options; the handlers are set on the client; recipe: airlocks/mcp-client.ts (Q-P3-18 open: disposition word) |
| `McpClient` | const | `out-of-scope` | `op<{ errors: McpFailure; deps: { mcp: Client } }>('loadUser')(…)`; several servers: `deps: { billingMcp: Client; searchMcp: Client }` | A declared dep, one field per server (CC-03 Dependencies: by name); recipe: airlocks/mcp-client.ts (Q-P3-18 open: disposition word) |
| `ListCacheHint` | interface | `out-of-scope` | `await client.listTools(undefined, { cacheMode })` (`CacheableRequestOptions`); the SDK keeps a response cache (`InMemoryResponseCacheStore`) | List caching is an SDK feature of the newer revision; recipe: airlocks/mcp-client.ts (Q-P3-18 open: disposition word) |
| `McpClient` | interface | `out-of-scope` | `Client` from `@modelcontextprotocol/client`: `listTools()`, `callTool(params, { signal })`, `listResources()`, `readResource({ uri })`, `listPrompts()`, `getPrompt(params)`, `complete(params)`, `ping()`, `close()` | Every method returns a Promise and takes request options with `signal` and `timeout`; recipe: airlocks/mcp-client.ts (Q-P3-18 open: disposition word) |
| `isMcpClient` | const | `not-needed` | `x instanceof Client` | A class has `instanceof` |
| `make` | const | `out-of-scope` | `const mcpClient = resource(async () => { const c = new Client({ name: 'billing-app', version: '1.0.0' }); await c.connect(new StreamableHTTPClientTransport(new URL(config.mcpUrl))); return c; }, (c) => c.close())`, then in `wire`: `mcp: mcpClient` | A scoped connection is a `resource` (CC-05 Resources). For Lambda or Workers, `lazy()` keeps it per warm container (RT-04); recipe: airlocks/mcp-client.ts (Q-P3-18 open: disposition word) |
| `ToolDescriptor` | class | `out-of-scope` | `const { tools } = await client.listTools(); tools[0].name; tools[0].inputSchema` | The remote descriptor is the spec's `Tool` type; recipe: airlocks/mcp-client.ts (Q-P3-18 open: disposition word) |
| `RemoteTool` | type | `out-of-scope` | An entry of `await mcp.tools()` from `@ai-sdk/mcp`: a ready AI SDK tool whose `execute` calls the server | Typed inputs are possible by passing `schemas` to `tools()`; otherwise inputs are validated against the server's JSON Schema; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `toolkit` | function | `out-of-scope` | `const mcp = await createMCPClient({ transport: { type: 'http', url: config.mcpUrl } }); try { const r = await use(generate({ prompt, tools: { ...localTools, ...(await mcp.tools()) } })); return r.text } finally { await mcp.close() }` | Binding remote tools for a model is the AI SDK's MCP client. Failures of a remote tool reach the model as tool errors, like any tool (Q-C07-04); recipe: airlocks/mcp-client.ts (Q-P3-18 open: disposition word) |
| `Transport` | const | `not-needed` | Nothing to write; a transport is a value you pass to `connect` | No service tag |
| `Transport` | interface | `out-of-scope` | `import type { Transport } from '@modelcontextprotocol/client'`: `start()`, `send(message)`, `close()`, `onmessage`, `onclose`, `onerror` | Implement it for a custom channel; `InMemoryTransport.createLinkedPair()` for tests; recipe: airlocks/mcp-client.ts (Q-P3-18 open: disposition word) |
| `stdio` | const | `out-of-scope` | `new StdioClientTransport({ command: 'node', args: ['server.js'], env })` from `@modelcontextprotocol/client/stdio` | Spawns the subprocess with an argument array, never a shell string (C30 convention). Node-only entry point; recipe: airlocks/mcp-client.ts (Q-P3-18 open: disposition word) |
| `layerStdio` | const | `out-of-scope` | The `resource` from `make` with a `StdioClientTransport` | No layers; recipe: airlocks/mcp-client.ts (Q-P3-18 open: disposition word) |
| `http` | const | `out-of-scope` | `new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers: { authorization: 'Bearer ' + token } } })`; OAuth: the `authProvider` option | Uses `fetch`; works on every runtime C-02 lists; recipe: airlocks/mcp-client.ts (Q-P3-18 open: disposition word) |
| `layerHttp` | const | `out-of-scope` | The `resource` from `make` with a `StreamableHTTPClientTransport` | No layers; recipe: airlocks/mcp-client.ts (Q-P3-18 open: disposition word) |

## You already have this

A second implementation of the client half of a protocol whose reference client is one `npm install` away.

**A standard already covers it** (`standard`, 1)

- `McpClient.ProtocolVersion` → `client.getNegotiatedProtocolVersion()`; the set the SDK speaks is `SUPPORTED_PROTOCOL_VERSIONS`

**The concept is gone; write this instead** (`not-needed`, 2)

- `McpClient.isMcpClient` → `x instanceof Client`
- `McpClient.Transport (const)` → Nothing to write; a transport is a value you pass to `connect`

**Done by a recipe over the library you already picked** (`out-of-scope`, recipe (Q-P3-18), 13)

- `McpClient.InputCapabilities` → `new Client(info, { capabilities: { elicitation: {}, sampling: {} } })`
- `McpClient.McpClient (const)` → `op<{ errors: McpFailure; deps: { mcp: Client } }>('loadUser')(…)`; several servers: `deps: { billingMcp: Client; searchMcp: Client }`
- `McpClient.ListCacheHint` → `await client.listTools(undefined, { cacheMode })` (`CacheableRequestOptions`); the SDK keeps a response cache (`InMemoryResponseCacheStore`)
- `McpClient.McpClient (interface)` → `Client` from `@modelcontextprotocol/client`: `listTools()`, `callTool(params, { signal })`, `listResources()`, `readResource({ uri })`, `listPrompts()`, `getPrompt(params)`, `complete(params)`, `ping()`, `close()`
- `McpClient.make` → `const mcpClient = resource(async () => { const c = new Client({ name: 'billing-app', version: '1.0.0' }); await c.connect(new StreamableHTTPClientTransport(new URL(config.mcpUrl))); return c; }, (c) => c.close())`, then in `wire`: `mcp: mcpClient`
- `McpClient.ToolDescriptor` → `const { tools } = await client.listTools(); tools[0].name; tools[0].inputSchema`
- `McpClient.RemoteTool` → An entry of `await mcp.tools()` from `@ai-sdk/mcp`: a ready AI SDK tool whose `execute` calls the server
- `McpClient.toolkit` → `const mcp = await createMCPClient({ transport: { type: 'http', url: config.mcpUrl } }); try { const r = await use(generate({ prompt, tools: { ...localTools, ...(await mcp.tools()) } })); return r.text } finally { await mcp.close() }`
- `McpClient.Transport (interface)` → `import type { Transport } from '@modelcontextprotocol/client'`: `start()`, `send(message)`, `close()`, `onmessage`, `onclose`, `onerror`
- `McpClient.stdio` → `new StdioClientTransport({ command: 'node', args: ['server.js'], env })` from `@modelcontextprotocol/client/stdio`
- `McpClient.layerStdio` → The `resource` from `make` with a `StdioClientTransport`
- `McpClient.http` → `new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers: { authorization: 'Bearer ' + token } } })`; OAuth: the `authProvider` option
- `McpClient.layerHttp` → The `resource` from `make` with a `StreamableHTTPClientTransport`

## Use these instead

`McpClient`: connect, list, call. The reference client does that with Promises and an `AbortSignal`.

- [@modelcontextprotocol/client](https://www.npmjs.com/package/@modelcontextprotocol/client): the official MCP client SDK (v2 line): `Client`, Streamable HTTP and stdio transports, OAuth helpers. Fits because: Promise API with `{ signal }` on every request; lift with `airlock`
- [@ai-sdk/mcp](https://www.npmjs.com/package/@ai-sdk/mcp): `createMCPClient({ transport })` whose `tools()` returns AI SDK tools for a model to call. Fits because: the result spreads into the `tools` option of `generate`; close it when the op ends
- [@modelcontextprotocol/sdk](https://www.npmjs.com/package/@modelcontextprotocol/sdk): the v1 single-package SDK, now the maintenance line (spec up to 2025-11-25). Fits because: same concepts under `@modelcontextprotocol/sdk/server/mcp.js`; choose it only if a dependency pins v1 (Q-C07-02)

### Sketch: client-side failures (N-C07-06) and a lifted call

Type-checked against `@modelcontextprotocol/client@2.4.0`.

```ts reference
import { Client, ProtocolError, SdkError, SdkErrorCode } from '@modelcontextprotocol/client';
import type { CallToolResult } from '@modelcontextprotocol/client';

export class McpUnavailable extends NamedError('McpUnavailable')<{ code: string; cause: unknown }> {}
export class McpTimeout extends NamedError('McpTimeout') {}
export class McpUnauthorized extends NamedError('McpUnauthorized')<{ cause: unknown }> {}
export class McpProtocolError extends NamedError('McpProtocolError')<{ code: number; message: string }> {}
export class McpToolError extends NamedError('McpToolError')<{ result: CallToolResult }> {}
export class McpError extends NamedError('McpError')<{ cause: unknown }> {}
export type McpFailure = McpUnavailable | McpTimeout | McpUnauthorized | McpProtocolError | McpToolError | McpError;

export const toMcpFailure = (cause: unknown): McpFailure => {
  if (cause instanceof ProtocolError) return new McpProtocolError({ code: cause.code, message: cause.message });
  if (cause instanceof SdkError) {
    if (cause.code === SdkErrorCode.RequestTimeout) return new McpTimeout();
    if (cause.code === SdkErrorCode.ClientHttpAuthentication || cause.code === SdkErrorCode.ClientHttpForbidden) return new McpUnauthorized({ cause });
    return new McpUnavailable({ code: cause.code, cause });
  }
  return new McpError({ cause });
};

export const callInvoice = (id: string) =>
  op<{ errors: McpFailure; deps: { mcp: Client } }>('callInvoice')(async ({ deps, use, fail }) => {
    const result = await use(airlock({ classify: toMcpFailure })((signal) => deps.mcp.callTool({ name: 'get_invoice', arguments: { id } }, { signal })));
    if (result.isError) return fail(new McpToolError({ result: result as CallToolResult }));
    return result.content;
  });
```

## Notes and gaps

- Two clients, two jobs: `@modelcontextprotocol/client` when your code calls specific tools or reads resources (typed failures through `toMcpFailure`); `@ai-sdk/mcp` when a model chooses the tools. They can point at the same server.
- Cancellation: passing `{ signal }` aborts the request and sends the protocol's cancellation notification. Verified detail: an aborted request rejects with `SdkError` code `REQUEST_TIMEOUT`, so check `signal.aborted` before classifying (the `airlock` lifter does, as in `generate`).
- Timeouts: the SDK has a default request timeout (`DEFAULT_REQUEST_TIMEOUT_MSEC`). Prefer one visible deadline: `timeout(callInvoice(id), 10_000)`.
- A tool result with `isError: true` is a value from the SDK. Whether it becomes the `McpToolError` failure (as in the sketch) or stays a value is the caller's choice; upstream makes it configurable per binding.
- Open (package and SDK line): Q-C07-02 (user-owned, package-or-recipe): does MCP get the MCP recipes (`airlocks/mcp-client.ts`, `airlocks/mcp-server.ts`) (N-C07-06: `toMCPTool` for server callbacks, `toMcpFailure` for client calls), or is it a recipe over the official SDK? Second half of the question: which SDK line. `@modelcontextprotocol/sdk` 1.x (MIT) is now the maintenance line and stops at spec 2025-11-25; the current line is the split v2 packages `@modelcontextprotocol/server` and `@modelcontextprotocol/client` (Apache-2.0, spec 2026-07-28, Standard Schema tool inputs). This file set assumes the recipe and the v2 packages

---
<!-- file: api/packages/effect/ai/McpClientError.md -->

# packages/effect/ai/McpClientError → better-effect

Upstream purpose: The error model of upstream's MCP client: one wrapper error with a `reason`, and eleven reason classes for transport failure, protocol error, HTTP status error, unsupported operation, closed connection, timeout, exceeded limit, invalid configuration, validation failure, a tool that reported `isError`, and a tool call paused for input. Plus the reason union, its schema and guards.

Module disposition: new-in-be → `McpFailure` in the MCP recipes (`airlocks/mcp-client.ts`, `airlocks/mcp-server.ts`) (proposed, N-C07-06): a flat union of six `NamedError` classes and one classifier `toMcpFailure(cause)` over the SDK's `ProtocolError` and `SdkError` (`SdkErrorCode`). Package or recipe is Q-C07-02; a wire schema is Q-C11-09

Package fate: see package summary (`ai/index`): the `effect/unstable/ai` subpath becomes the AI recipe (`airlocks/ai.ts`) over the Vercel AI SDK (proposed, N-C07-01) and the MCP recipes (`airlocks/mcp-client.ts`, `airlocks/mcp-server.ts`) over the official MCP SDK (proposed, N-C07-06); AG-UI, tokenizers and agent frameworks are out of scope. There is no `@better-effect/ai` (DL-05)

## Exports (16)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `TransportError` | class | `new-in-be` | `class McpUnavailable extends NamedError('McpUnavailable')<{ code: string; cause: unknown }> {}` from `SdkError` codes `SEND_FAILED`, `NOT_CONNECTED`, `CLIENT_HTTP_FAILED_TO_OPEN_STREAM` | N-C07-06 the MCP recipes (`airlocks/mcp-client.ts`, `airlocks/mcp-server.ts`): `toMCPTool(op, { deps, failures })` returns the callback for `McpServer.registerTool`; `toMcpFailure(cause)` classifies client-side errors into flat `NamedError` failures. Could not reach the server; retry with backoff |
| `ProtocolError` | class | `new-in-be` | `class McpProtocolError extends NamedError('McpProtocolError')<{ code: number; message: string }> {}` from `cause instanceof ProtocolError` | N-C07-06 the MCP recipes (`airlocks/mcp-client.ts`, `airlocks/mcp-server.ts`): `toMCPTool(op, { deps, failures })` returns the callback for `McpServer.registerTool`; `toMcpFailure(cause)` classifies client-side errors into flat `NamedError` failures. The server answered with a JSON-RPC error (`ProtocolErrorCode.InvalidParams`, `MethodNotFound`, …) |
| `HttpError` | class | `new-in-be` | `McpUnauthorized { cause }` for `SdkErrorCode.ClientHttpAuthentication` / `ClientHttpForbidden`; other HTTP failures → `McpUnavailable` | N-C07-06 the MCP recipes (`airlocks/mcp-client.ts`, `airlocks/mcp-server.ts`): `toMCPTool(op, { deps, failures })` returns the callback for `McpServer.registerTool`; `toMcpFailure(cause)` classifies client-side errors into flat `NamedError` failures. The SDK reports HTTP problems as `SdkError` codes (`SdkHttpError` carries the status) |
| `UnsupportedError` | class | `new-in-be` | `new McpUnavailable({ code: 'CAPABILITY_NOT_SUPPORTED', cause })` | N-C07-06 the MCP recipes (`airlocks/mcp-client.ts`, `airlocks/mcp-server.ts`): `toMCPTool(op, { deps, failures })` returns the callback for `McpServer.registerTool`; `toMcpFailure(cause)` classifies client-side errors into flat `NamedError` failures. The server lacks the capability. Check first with `client.getServerCapabilities()` when the feature is optional |
| `ClosedError` | class | `new-in-be` | `new McpUnavailable({ code: 'CONNECTION_CLOSED', cause })` | N-C07-06 the MCP recipes (`airlocks/mcp-client.ts`, `airlocks/mcp-server.ts`): `toMCPTool(op, { deps, failures })` returns the callback for `McpServer.registerTool`; `toMcpFailure(cause)` classifies client-side errors into flat `NamedError` failures. The connection is gone; reconnect is the `resource` being re-acquired |
| `TimeoutError` | class | `new-in-be` | `class McpTimeout extends NamedError('McpTimeout') {}` from `SdkErrorCode.RequestTimeout` | N-C07-06 the MCP recipes (`airlocks/mcp-client.ts`, `airlocks/mcp-server.ts`): `toMCPTool(op, { deps, failures })` returns the callback for `McpServer.registerTool`; `toMcpFailure(cause)` classifies client-side errors into flat `NamedError` failures. The SDK's own request timeout. A `timeout(op, ms)` from `@better-effect/core` fails with the core timeout instead (Q-C08-01) |
| `LimitError` | class | `new-in-be` | `new McpUnavailable({ code: 'LIST_PAGINATION_EXCEEDED', cause })` | N-C07-06 the MCP recipes (`airlocks/mcp-client.ts`, `airlocks/mcp-server.ts`): `toMCPTool(op, { deps, failures })` returns the callback for `McpServer.registerTool`; `toMcpFailure(cause)` classifies client-side errors into flat `NamedError` failures. The SDK's pagination guard; message-size limits are transport options |
| `ConfigurationError` | class | `not-needed` | A thrown `Error` (defect): bad client options | Misuse is a defect (DL-27) |
| `ValidationError` | class | `new-in-be` | `new McpUnavailable({ code: 'INVALID_RESULT', cause })` when the server's reply fails the SDK's validation; invalid arguments are rejected by the server as an `isError` result → `McpToolError` | N-C07-06 the MCP recipes (`airlocks/mcp-client.ts`, `airlocks/mcp-server.ts`): `toMCPTool(op, { deps, failures })` returns the callback for `McpServer.registerTool`; `toMcpFailure(cause)` classifies client-side errors into flat `NamedError` failures. Two different situations upstream folds into one reason |
| `ToolError` | class | `new-in-be` | `class McpToolError extends NamedError('McpToolError')<{ result: CallToolResult }> {}`, raised by the op when `result.isError` | N-C07-06 the MCP recipes (`airlocks/mcp-client.ts`, `airlocks/mcp-server.ts`): `toMCPTool(op, { deps, failures })` returns the callback for `McpServer.registerTool`; `toMcpFailure(cause)` classifies client-side errors into flat `NamedError` failures. The tool ran and reported failure; the full result is kept so the text can be shown or passed to a model |
| `InputRequiredError` | class | `out-of-scope` | `if (isInputRequiredResult(result)) { … }` from `@modelcontextprotocol/client`; the SDK can drive the rounds for you with `withInputRequired` | A paused call is a value in the SDK, not an error; recipe: airlocks/mcp-client.ts (Q-P3-18 open: disposition word) |
| `McpClientErrorReason` | type | `new-in-be` | `type McpFailure = McpUnavailable \| McpTimeout \| McpUnauthorized \| McpProtocolError \| McpToolError \| McpError` | N-C07-06 the MCP recipes (`airlocks/mcp-client.ts`, `airlocks/mcp-server.ts`): `toMCPTool(op, { deps, failures })` returns the callback for `McpServer.registerTool`; `toMcpFailure(cause)` classifies client-side errors into flat `NamedError` failures. Flat union, catch-all `McpError { cause }` last (C20 / C29 convention) |
| `McpClientErrorReason` | const | `open` | Q-C11-09. Today: `const McpFailureWire = z.discriminatedUnion('name', [z.object({ name: z.literal('McpTimeout') }), z.object({ name: z.literal('McpProtocolError'), code: z.number(), message: z.string() }) /* … */])` | Q-C11-09 (existing): does `NamedError` get a schema-backed variant for failures that cross a process boundary? Same question as `AiError.AiErrorReason` |
| `McpClientError` | class | `not-needed` | Nothing to write; the failure is the tagged value: `recover(op, { McpTimeout: () => …, McpToolError: (e) => … })` | No wrapper with a `reason` inside |
| `isMcpClientError` | const | `not-needed` | Nothing to write; the op declares `errors: McpFailure` | Declared, closed union |
| `isMcpClientErrorReason` | const | `not-needed` | `switch (e.name)` | One level, one discriminant |

## You already have this

The same wrapper-around-a-reason construction as the AI errors, for the same reason: so that eleven things can be one thing in a signature.

**The concept is gone; write this instead** (`not-needed`, 4)

- `McpClientError.ConfigurationError` → A thrown `Error` (defect): bad client options
- `McpClientError.McpClientError` → Nothing to write; the failure is the tagged value: `recover(op, { McpTimeout: () => …, McpToolError: (e) => … })`
- `McpClientError.isMcpClientError` → Nothing to write; the op declares `errors: McpFailure`
- `McpClientError.isMcpClientErrorReason` → `switch (e.name)`

**Done by a recipe over the library you already picked** (`out-of-scope`, recipe (Q-P3-18), 1)

- `McpClientError.InputRequiredError` → `if (isInputRequiredResult(result)) { … }` from `@modelcontextprotocol/client`; the SDK can drive the rounds for you with `withInputRequired`

**Proposed addition** (`new-in-be`, 10)

- `McpClientError.TransportError` → `class McpUnavailable extends NamedError('McpUnavailable')<{ code: string; cause: unknown }> {}` from `SdkError` codes `SEND_FAILED`, `NOT_CONNECTED`, `CLIENT_HTTP_FAILED_TO_OPEN_STREAM`
- `McpClientError.ProtocolError` → `class McpProtocolError extends NamedError('McpProtocolError')<{ code: number; message: string }> {}` from `cause instanceof ProtocolError`
- `McpClientError.HttpError` → `McpUnauthorized { cause }` for `SdkErrorCode.ClientHttpAuthentication` / `ClientHttpForbidden`; other HTTP failures → `McpUnavailable`
- `McpClientError.UnsupportedError` → `new McpUnavailable({ code: 'CAPABILITY_NOT_SUPPORTED', cause })`
- `McpClientError.ClosedError` → `new McpUnavailable({ code: 'CONNECTION_CLOSED', cause })`
- `McpClientError.TimeoutError` → `class McpTimeout extends NamedError('McpTimeout') {}` from `SdkErrorCode.RequestTimeout`
- `McpClientError.LimitError` → `new McpUnavailable({ code: 'LIST_PAGINATION_EXCEEDED', cause })`
- `McpClientError.ValidationError` → `new McpUnavailable({ code: 'INVALID_RESULT', cause })` when the server's reply fails the SDK's validation; invalid arguments are rejected by the server as an `isError` result → `McpToolError`
- `McpClientError.ToolError` → `class McpToolError extends NamedError('McpToolError')<{ result: CallToolResult }> {}`, raised by the op when `result.isError`
- `McpClientError.McpClientErrorReason (type)` → `type McpFailure = McpUnavailable | McpTimeout | McpUnauthorized | McpProtocolError | McpToolError | McpError`

**Still open; what you write today** (`open`, 1)

- `McpClientError.McpClientErrorReason (const)` → Q-C11-09. Today: `const McpFailureWire = z.discriminatedUnion('name', [z.object({ name: z.literal('McpTimeout') }), z.object({ name: z.literal('McpProtocolError'), code: z.number(), message: z.string() }) /* … */])`

## Use these instead

`McpClientError`: the SDK rejects with two error classes that carry a code. One function sorts them into tags.

- [@modelcontextprotocol/client](https://www.npmjs.com/package/@modelcontextprotocol/client): the official MCP client SDK (v2 line): `Client`, Streamable HTTP and stdio transports, OAuth helpers. Fits because: Promise API with `{ signal }` on every request; lift with `airlock`
- [@ai-sdk/mcp](https://www.npmjs.com/package/@ai-sdk/mcp): `MCPClientError` when you use the AI SDK's MCP client instead. Fits because: one error class; classify it with the same function shape
- [valibot](https://www.npmjs.com/package/valibot): a wire schema for a failure that must leave the process. Fits because: `z.discriminatedUnion('name', […])` until Q-C11-09 is answered

## Notes and gaps

- Tag count: upstream has eleven reasons, the proposal six tags. The collapsed ones (transport, HTTP, unsupported, closed, limit) keep the SDK's code on `McpUnavailable.code` for logging while callers react to one tag.
- Retry guidance: `retryOnError: ['McpUnavailable', 'McpTimeout']`, and only for calls that are safe to repeat (CC-06 Retries; a timed-out tool call may have run). `annotations.idempotentHint` from `listTools` is the server's statement about that.
- Open (package): Q-C07-02 (user-owned, package-or-recipe): does MCP get the MCP recipes (`airlocks/mcp-client.ts`, `airlocks/mcp-server.ts`) (N-C07-06: `toMCPTool` for server callbacks, `toMcpFailure` for client calls), or is it a recipe over the official SDK? Second half of the question: which SDK line. `@modelcontextprotocol/sdk` 1.x (MIT) is now the maintenance line and stops at spec 2025-11-25; the current line is the split v2 packages `@modelcontextprotocol/server` and `@modelcontextprotocol/client` (Apache-2.0, spec 2026-07-28, Standard Schema tool inputs). This file set assumes the recipe and the v2 packages
- Open (`McpClientErrorReason (const)`): Q-C11-09 (existing): does `NamedError` get a schema-backed variant for failures that cross a process boundary? Same question as `AiError.AiErrorReason`

---
<!-- file: api/packages/effect/ai/McpProtocol.md -->

# packages/effect/ai/McpProtocol → better-effect

Upstream purpose: The seam that lets upstream's MCP server and client speak several protocol revisions: a protocol interface (payload codecs, how notifications are projected, which RPC groups apply, stateful versus stateless lifecycle, transport policy) and five recipe values, one per supported MCP revision from 2024-11-05 to 2026-07-28.

Module disposition: not-needed → nothing to write: revision negotiation is inside the official SDK (`client.getNegotiatedProtocolVersion()` tells you the outcome; `SUPPORTED_PROTOCOL_VERSIONS` lists what the installed SDK speaks)

Package fate: see package summary (`ai/index`): the `effect/unstable/ai` subpath becomes the AI recipe (`airlocks/ai.ts`) over the Vercel AI SDK (proposed, N-C07-01) and the MCP recipes (`airlocks/mcp-client.ts`, `airlocks/mcp-server.ts`) over the official MCP SDK (proposed, N-C07-06); AG-UI, tokenizers and agent frameworks are out of scope. There is no `@better-effect/ai` (DL-05)

## Exports (18)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `ProtocolVersion` | type | `standard` | `(typeof SUPPORTED_PROTOCOL_VERSIONS)[number]`; the newest the SDK proposes by default is `LATEST_PROTOCOL_VERSION` | Constants from the SDK |
| `StatefulProtocolVersion` | type | `not-needed` | Nothing to write; whether a session exists is `ctx.sessionId !== undefined` | Protocol-revision plumbing. The SDK negotiates the revision during `connect` and adapts internally |
| `PayloadCodecs` | interface | `not-needed` | Nothing to write | Protocol-revision plumbing. The SDK negotiates the revision during `connect` and adapts internally |
| `ProjectedNotification` | interface | `not-needed` | Nothing to write; `server.sendToolListChanged()` and friends send the right shape for the negotiated revision | Protocol-revision plumbing. The SDK negotiates the revision during `connect` and adapts internally |
| `ErasedRpcGroup` | interface | `not-needed` | Nothing to write | Protocol-revision plumbing. The SDK negotiates the revision during `connect` and adapts internally |
| `ErasedClientRpcGroup` | interface | `not-needed` | Nothing to write | Protocol-revision plumbing. The SDK negotiates the revision during `connect` and adapts internally |
| `TransportPolicy` | interface | `not-needed` | Nothing to write; transport behaviour is an option of the transport (`createMcpHandler(factory, { legacy: 'stateless' })`) | Protocol-revision plumbing. The SDK negotiates the revision during `connect` and adapts internally |
| `StatelessRuntimeProfile` | interface | `not-needed` | Nothing to write | Protocol-revision plumbing. The SDK negotiates the revision during `connect` and adapts internally |
| `StatefulRuntimeDescriptor` | interface | `not-needed` | Nothing to write | Protocol-revision plumbing. The SDK negotiates the revision during `connect` and adapts internally |
| `StatelessRuntimeDescriptor` | interface | `not-needed` | Nothing to write | Protocol-revision plumbing. The SDK negotiates the revision during `connect` and adapts internally |
| `RuntimeDescriptor` | type | `not-needed` | Nothing to write | Protocol-revision plumbing. The SDK negotiates the revision during `connect` and adapts internally |
| `AnyProtocolAdapter` | interface | `not-needed` | Nothing to write | Protocol-revision plumbing. The SDK negotiates the revision during `connect` and adapts internally |
| `ProtocolAdapter` | interface | `not-needed` | Nothing to write; pin a revision only when you must: `client.setVersionNegotiation(options)` | Protocol-revision plumbing. The SDK negotiates the revision during `connect` and adapts internally |
| `v2026_07_28` | const | `not-needed` | Nothing to write; use an SDK release that implements the revision (per the SDK's README, the v2 packages are the line that carries 2026-07-28) | A revision is a property of the SDK version you install |
| `v2025_11_25` | const | `not-needed` | Nothing to write; in `SUPPORTED_PROTOCOL_VERSIONS` of `@modelcontextprotocol/server@2.4.0` (checked) | Same |
| `v2025_06_18` | const | `not-needed` | Nothing to write; in `SUPPORTED_PROTOCOL_VERSIONS` (checked) | Same |
| `v2025_03_26` | const | `not-needed` | Nothing to write; in `SUPPORTED_PROTOCOL_VERSIONS` (checked) | Same |
| `v2024_11_05` | const | `not-needed` | Nothing to write; in `SUPPORTED_PROTOCOL_VERSIONS` (checked) | Same |

## You already have this

Five protocol recipes, so that one implementation can be wrong in five dialects. The SDK team maintains theirs.

**A standard already covers it** (`standard`, 1)

- `McpProtocol.ProtocolVersion` → `(typeof SUPPORTED_PROTOCOL_VERSIONS)[number]`; the newest the SDK proposes by default is `LATEST_PROTOCOL_VERSION`

**The concept is gone; write this instead** (`not-needed`, 17)

- `McpProtocol.StatefulProtocolVersion` → Nothing to write; whether a session exists is `ctx.sessionId !== undefined`
- `McpProtocol.PayloadCodecs` → Nothing to write
- `McpProtocol.ProjectedNotification` → Nothing to write; `server.sendToolListChanged()` and friends send the right shape for the negotiated revision
- `McpProtocol.ErasedRpcGroup` → Nothing to write
- `McpProtocol.ErasedClientRpcGroup` → Nothing to write
- `McpProtocol.TransportPolicy` → Nothing to write; transport behaviour is an option of the transport (`createMcpHandler(factory, { legacy: 'stateless' })`)
- `McpProtocol.StatelessRuntimeProfile` → Nothing to write
- `McpProtocol.StatefulRuntimeDescriptor` → Nothing to write
- `McpProtocol.StatelessRuntimeDescriptor` → Nothing to write
- `McpProtocol.RuntimeDescriptor` → Nothing to write
- `McpProtocol.AnyProtocolAdapter` → Nothing to write
- `McpProtocol.ProtocolAdapter` → Nothing to write; pin a revision only when you must: `client.setVersionNegotiation(options)`
- `McpProtocol.v2026_07_28` → Nothing to write; use an SDK release that implements the revision (per the SDK's README, the v2 packages are the line that carries 2026-07-28)
- `McpProtocol.v2025_11_25` → Nothing to write; in `SUPPORTED_PROTOCOL_VERSIONS` of `@modelcontextprotocol/server@2.4.0` (checked)
- `McpProtocol.v2025_06_18` → Nothing to write; in `SUPPORTED_PROTOCOL_VERSIONS` (checked)
- `McpProtocol.v2025_03_26` → Nothing to write; in `SUPPORTED_PROTOCOL_VERSIONS` (checked)
- `McpProtocol.v2024_11_05` → Nothing to write; in `SUPPORTED_PROTOCOL_VERSIONS` (checked)

## Use these instead

`McpProtocol`: version negotiation. It belongs to whoever implements the protocol, and that is the SDK.

- [@modelcontextprotocol/server](https://www.npmjs.com/package/@modelcontextprotocol/server): the official MCP server SDK (v2 line): `McpServer`, `registerTool` / `registerResource` / `registerPrompt`, `createMcpHandler` (fetch), `serveStdio`, every protocol type and `specTypeSchemas`. Fits because: handlers are async functions with `ctx.mcpReq.signal`; tool inputs are Standard Schemas with JSON Schema; the HTTP handler is `(Request) => Promise<Response>`, so it mounts on Hono, Workers or `node:http`
- [@modelcontextprotocol/client](https://www.npmjs.com/package/@modelcontextprotocol/client): the official MCP client SDK (v2 line): `Client`, Streamable HTTP and stdio transports, OAuth helpers. Fits because: Promise API with `{ signal }` on every request; lift with `airlock`
- [@modelcontextprotocol/sdk](https://www.npmjs.com/package/@modelcontextprotocol/sdk): the v1 single-package SDK, now the maintenance line (spec up to 2025-11-25). Fits because: same concepts under `@modelcontextprotocol/sdk/server/mcp.js`; choose it only if a dependency pins v1 (Q-C07-02)

## Notes and gaps

- Checked in 2.4.0: `SUPPORTED_PROTOCOL_VERSIONS` is `['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05', '2024-10-07']` and `LATEST_PROTOCOL_VERSION` is `'2025-11-25'`. The SDK also has a separate legacy / modern era switch (`ctx.era`, the `legacy` handler option) for the 2026 stateless revision; consult the SDK's v2 documentation before relying on a specific revision.
- Open (SDK line): Q-C07-02 (user-owned, package-or-recipe): does MCP get the MCP recipes (`airlocks/mcp-client.ts`, `airlocks/mcp-server.ts`) (N-C07-06: `toMCPTool` for server callbacks, `toMcpFailure` for client calls), or is it a recipe over the official SDK? Second half of the question: which SDK line. `@modelcontextprotocol/sdk` 1.x (MIT) is now the maintenance line and stops at spec 2025-11-25; the current line is the split v2 packages `@modelcontextprotocol/server` and `@modelcontextprotocol/client` (Apache-2.0, spec 2026-07-28, Standard Schema tool inputs). This file set assumes the recipe and the v2 packages

---
<!-- file: api/packages/effect/ai/McpSchema.md -->

# packages/effect/ai/McpSchema → better-effect

Upstream purpose: Upstream's own transcription of the Model Context Protocol specification as schemas: JSON-RPC envelopes, request / result / notification classes for every method (initialize, ping, resources, prompts, tools, logging, sampling, completion, roots, elicitation, input-required), content blocks, capabilities, error codes and error classes, elicitation form fields, the Skills extension types, RPC groups for both directions with their encoded message unions, the service through which a server handler reaches its client, and helpers for URI-template parameters and conditional tool visibility.

Module disposition: standard → the MCP specification types as shipped by the official SDK: `import type { CallToolResult, Tool, … } from '@modelcontextprotocol/server'` (the client package exports the same types), with `specTypeSchemas.<Name>` (Standard Schema) and `isSpecType.<Name>` for run-time checks. Requests are method calls on `Client` or `ctx.mcpReq`

Package fate: see package summary (`ai/index`): the `effect/unstable/ai` subpath becomes the AI recipe (`airlocks/ai.ts`) over the Vercel AI SDK (proposed, N-C07-01) and the MCP recipes (`airlocks/mcp-client.ts`, `airlocks/mcp-server.ts`) over the official MCP SDK (proposed, N-C07-06); AG-UI, tokenizers and agent frameworks are out of scope. There is no `@better-effect/ai` (DL-05)

## Exports (178)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `optionalWithDefault` | interface | `not-needed` | Nothing to write | Schema helper for upstream's own struct definitions |
| `optionalWithDefault` | const | `not-needed` | `z.prefault(z.number(), 10)` in your own schemas | Schema helper |
| `optional` | const | `not-needed` | `z.optional(z.string())` in your own schemas | Schema helper |
| `RequestId` | const | `standard` | Type `RequestId`; at run time `isSpecType.RequestId(value)` or `await use(decode(specTypeSchemas.RequestId)(value))` from `@modelcontextprotocol/server` | MCP specification type. `specTypeSchemas` holds a Standard Schema per spec type, so `decode` from `@better-effect/schema` takes it |
| `RequestId` | type | `standard` | `import type { RequestId } from '@modelcontextprotocol/server'` | MCP specification type, shipped by the official SDK (the client package exports it too) |
| `JsonRpcRequest` | const | `standard` | Type `JSONRPCRequest`; at run time `isSpecType.JSONRPCRequest(value)` or `decode(specTypeSchemas.JSONRPCRequest)(value)` | MCP specification type; the SDK's name for upstream's `JsonRpcRequest`. In the SDK the `…Schema` suffix on elicitation fields is part of the spec's type name, not a validator |
| `JsonRpcRequest` | type | `standard` | `import type { JSONRPCRequest } from '@modelcontextprotocol/server'` | MCP specification type; the SDK's name for upstream's `JsonRpcRequest` |
| `JsonRpcNotification` | const | `standard` | Type `JSONRPCNotification`; at run time `isSpecType.JSONRPCNotification(value)` or `decode(specTypeSchemas.JSONRPCNotification)(value)` | MCP specification type; the SDK's name for upstream's `JsonRpcNotification`. In the SDK the `…Schema` suffix on elicitation fields is part of the spec's type name, not a validator |
| `JsonRpcNotification` | type | `standard` | `import type { JSONRPCNotification } from '@modelcontextprotocol/server'` | MCP specification type; the SDK's name for upstream's `JsonRpcNotification` |
| `JsonRpcResponse` | const | `standard` | Type `JSONRPCResponse`; at run time `isSpecType.JSONRPCResponse(value)` or `decode(specTypeSchemas.JSONRPCResponse)(value)` | MCP specification type; the SDK's name for upstream's `JsonRpcResponse`. In the SDK the `…Schema` suffix on elicitation fields is part of the spec's type name, not a validator |
| `JsonRpcResponse` | type | `standard` | `import type { JSONRPCResponse } from '@modelcontextprotocol/server'` | MCP specification type; the SDK's name for upstream's `JsonRpcResponse` |
| `JsonRpcMessage` | const | `standard` | Type `JSONRPCMessage`; at run time `isSpecType.JSONRPCMessage(value)` or `decode(specTypeSchemas.JSONRPCMessage)(value)` | MCP specification type; the SDK's name for upstream's `JsonRpcMessage`. In the SDK the `…Schema` suffix on elicitation fields is part of the spec's type name, not a validator |
| `JsonRpcMessage` | type | `standard` | `import type { JSONRPCMessage } from '@modelcontextprotocol/server'` | MCP specification type; the SDK's name for upstream's `JsonRpcMessage` |
| `ProgressToken` | const | `standard` | Type `ProgressToken`; at run time `isSpecType.ProgressToken(value)` or `await use(decode(specTypeSchemas.ProgressToken)(value))` from `@modelcontextprotocol/server` | MCP specification type. `specTypeSchemas` holds a Standard Schema per spec type, so `decode` from `@better-effect/schema` takes it |
| `ProgressToken` | type | `standard` | `import type { ProgressToken } from '@modelcontextprotocol/server'` | MCP specification type, shipped by the official SDK (the client package exports it too) |
| `RequestMeta` | class | `standard` | Type `RequestMeta`; at run time `isSpecType.RequestMeta(value)` or `await use(decode(specTypeSchemas.RequestMeta)(value))` from `@modelcontextprotocol/server` | MCP specification type. `specTypeSchemas` holds a Standard Schema per spec type, so `decode` from `@better-effect/schema` takes it |
| `ResultMeta` | class | `standard` | Type `ResultMetaObject`; at run time `isSpecType.ResultMetaObject(value)` or `decode(specTypeSchemas.ResultMetaObject)(value)` | MCP specification type; the SDK's name for upstream's `ResultMeta`. In the SDK the `…Schema` suffix on elicitation fields is part of the spec's type name, not a validator |
| `NotificationMeta` | class | `standard` | `import type { MetaObject } from '@modelcontextprotocol/server'`: the open `_meta` record on a notification | MCP `_meta` object |
| `Cursor` | const | `standard` | Type `Cursor`; at run time `isSpecType.Cursor(value)` or `await use(decode(specTypeSchemas.Cursor)(value))` from `@modelcontextprotocol/server` | MCP specification type. `specTypeSchemas` holds a Standard Schema per spec type, so `decode` from `@better-effect/schema` takes it |
| `Cursor` | type | `standard` | `import type { Cursor } from '@modelcontextprotocol/server'` | MCP specification type, shipped by the official SDK (the client package exports it too) |
| `PaginatedRequestMeta` | class | `standard` | Type `PaginatedRequestParams`; at run time `isSpecType.PaginatedRequestParams(value)` or `decode(specTypeSchemas.PaginatedRequestParams)(value)` | MCP specification type; the SDK's name for upstream's `PaginatedRequestMeta`. In the SDK the `…Schema` suffix on elicitation fields is part of the spec's type name, not a validator |
| `PaginatedResultMeta` | class | `standard` | Type `PaginatedResult`; at run time `isSpecType.PaginatedResult(value)` or `decode(specTypeSchemas.PaginatedResult)(value)` | MCP specification type; the SDK's name for upstream's `PaginatedResultMeta`. In the SDK the `…Schema` suffix on elicitation fields is part of the spec's type name, not a validator |
| `Role` | const | `standard` | Type `Role`; at run time `isSpecType.Role(value)` or `await use(decode(specTypeSchemas.Role)(value))` from `@modelcontextprotocol/server` | MCP specification type. `specTypeSchemas` holds a Standard Schema per spec type, so `decode` from `@better-effect/schema` takes it |
| `Role` | type | `standard` | `import type { Role } from '@modelcontextprotocol/server'` | MCP specification type, shipped by the official SDK (the client package exports it too) |
| `Annotations` | class | `standard` | Type `Annotations`; at run time `isSpecType.Annotations(value)` or `await use(decode(specTypeSchemas.Annotations)(value))` from `@modelcontextprotocol/server` | MCP specification type. `specTypeSchemas` holds a Standard Schema per spec type, so `decode` from `@better-effect/schema` takes it |
| `Icon` | class | `standard` | Type `Icon`; at run time `isSpecType.Icon(value)` or `await use(decode(specTypeSchemas.Icon)(value))` from `@modelcontextprotocol/server` | MCP specification type. `specTypeSchemas` holds a Standard Schema per spec type, so `decode` from `@better-effect/schema` takes it |
| `Implementation` | class | `standard` | Type `Implementation`; at run time `isSpecType.Implementation(value)` or `await use(decode(specTypeSchemas.Implementation)(value))` from `@modelcontextprotocol/server` | MCP specification type. `specTypeSchemas` holds a Standard Schema per spec type, so `decode` from `@better-effect/schema` takes it |
| `ClientCapabilities` | class | `standard` | Type `ClientCapabilities`; at run time `isSpecType.ClientCapabilities(value)` or `await use(decode(specTypeSchemas.ClientCapabilities)(value))` from `@modelcontextprotocol/server` | MCP specification type. `specTypeSchemas` holds a Standard Schema per spec type, so `decode` from `@better-effect/schema` takes it |
| `ServerCapabilities` | class | `standard` | Type `ServerCapabilities`; at run time `isSpecType.ServerCapabilities(value)` or `await use(decode(specTypeSchemas.ServerCapabilities)(value))` from `@modelcontextprotocol/server` | MCP specification type. `specTypeSchemas` holds a Standard Schema per spec type, so `decode` from `@better-effect/schema` takes it |
| `McpErrorBase` | class | `standard` | `ProtocolError` from `@modelcontextprotocol/server`: `{ code: number; message: string; data?: unknown }` | The JSON-RPC error object as a class |
| `INVALID_REQUEST_ERROR_CODE` | const | `standard` | `ProtocolErrorCode.InvalidRequest` from `@modelcontextprotocol/server` | JSON-RPC / MCP error code, one member of the SDK's code table |
| `METHOD_NOT_FOUND_ERROR_CODE` | const | `standard` | `ProtocolErrorCode.MethodNotFound` from `@modelcontextprotocol/server` | JSON-RPC / MCP error code, one member of the SDK's code table |
| `INVALID_PARAMS_ERROR_CODE` | const | `standard` | `ProtocolErrorCode.InvalidParams` from `@modelcontextprotocol/server` | JSON-RPC / MCP error code, one member of the SDK's code table |
| `INTERNAL_ERROR_CODE` | const | `standard` | `ProtocolErrorCode.InternalError` from `@modelcontextprotocol/server` | JSON-RPC / MCP error code, one member of the SDK's code table |
| `PARSE_ERROR_CODE` | const | `standard` | `ProtocolErrorCode.ParseError` from `@modelcontextprotocol/server` | JSON-RPC / MCP error code, one member of the SDK's code table |
| `HEADER_MISMATCH_ERROR_CODE` | const | `not-needed` | Nothing to write; the SDK's HTTP handler checks protocol headers and answers the mismatch itself | Transport-internal code |
| `UNSUPPORTED_PROTOCOL_VERSION_ERROR_CODE` | const | `standard` | `ProtocolErrorCode.UnsupportedProtocolVersion` from `@modelcontextprotocol/server` | JSON-RPC / MCP error code, one member of the SDK's code table |
| `ParseError` | class | `standard` | `new ProtocolError(ProtocolErrorCode.ParseError, 'message')`; on the receiving side `e instanceof ProtocolError && e.code === ProtocolErrorCode.ParseError` | One error class with a `code` instead of a class per code. Note: thrown from a tool callback it becomes an `isError` result, not a protocol error (verified; Q-C07-04) |
| `InvalidRequest` | class | `standard` | `new ProtocolError(ProtocolErrorCode.InvalidRequest, 'message')`; on the receiving side `e instanceof ProtocolError && e.code === ProtocolErrorCode.InvalidRequest` | One error class with a `code` instead of a class per code. Note: thrown from a tool callback it becomes an `isError` result, not a protocol error (verified; Q-C07-04) |
| `MethodNotFound` | class | `standard` | `new ProtocolError(ProtocolErrorCode.MethodNotFound, 'message')`; on the receiving side `e instanceof ProtocolError && e.code === ProtocolErrorCode.MethodNotFound` | One error class with a `code` instead of a class per code. Note: thrown from a tool callback it becomes an `isError` result, not a protocol error (verified; Q-C07-04) |
| `InvalidParams` | class | `standard` | `new ProtocolError(ProtocolErrorCode.InvalidParams, 'message')`; on the receiving side `e instanceof ProtocolError && e.code === ProtocolErrorCode.InvalidParams` | One error class with a `code` instead of a class per code. Note: thrown from a tool callback it becomes an `isError` result, not a protocol error (verified; Q-C07-04) |
| `InternalError` | class | `standard` | `new ProtocolError(ProtocolErrorCode.InternalError, 'message')`; on the receiving side `e instanceof ProtocolError && e.code === ProtocolErrorCode.InternalError` | One error class with a `code` instead of a class per code. Note: thrown from a tool callback it becomes an `isError` result, not a protocol error (verified; Q-C07-04) |
| `McpError` | const | `standard` | Type `JSONRPCErrorResponse`; at run time `isJSONRPCErrorResponse(message)` | The error response as wire data |
| `McpError` | type | `standard` | `ProtocolError` (class) or `JSONRPCErrorResponse['error']` (data) | Same |
| `Ping` | class | `out-of-scope` | `await client.ping()`; request type `PingRequest` | Upstream defines the RPC as a schema class. In the SDK the request is a method call and its wire type is exported for tooling; recipe: airlocks/mcp-client.ts (Q-P3-18 open: disposition word) |
| `InitializeResult` | class | `standard` | Type `InitializeResult`; at run time `isSpecType.InitializeResult(value)` or `await use(decode(specTypeSchemas.InitializeResult)(value))` from `@modelcontextprotocol/server` | MCP specification type. `specTypeSchemas` holds a Standard Schema per spec type, so `decode` from `@better-effect/schema` takes it |
| `Initialize` | class | `out-of-scope` | `await client.connect(transport)  // sends initialize and waits for the result`; request type `InitializeRequest` | Upstream defines the RPC as a schema class. In the SDK the request is a method call and its wire type is exported for tooling; recipe: airlocks/mcp-client.ts (Q-P3-18 open: disposition word) |
| `InitializedNotification` | class | `standard` | Type `InitializedNotification`; at run time `isSpecType.InitializedNotification(value)` or `await use(decode(specTypeSchemas.InitializedNotification)(value))` from `@modelcontextprotocol/server` | MCP specification type. `specTypeSchemas` holds a Standard Schema per spec type, so `decode` from `@better-effect/schema` takes it |
| `CancelledNotification` | class | `standard` | Type `CancelledNotification`; at run time `isSpecType.CancelledNotification(value)` or `await use(decode(specTypeSchemas.CancelledNotification)(value))` from `@modelcontextprotocol/server` | MCP specification type. `specTypeSchemas` holds a Standard Schema per spec type, so `decode` from `@better-effect/schema` takes it |
| `ProgressNotification` | class | `standard` | Type `ProgressNotification`; at run time `isSpecType.ProgressNotification(value)` or `await use(decode(specTypeSchemas.ProgressNotification)(value))` from `@modelcontextprotocol/server` | MCP specification type. `specTypeSchemas` holds a Standard Schema per spec type, so `decode` from `@better-effect/schema` takes it |
| `Resource` | class | `standard` | Type `Resource`; at run time `isSpecType.Resource(value)` or `await use(decode(specTypeSchemas.Resource)(value))` from `@modelcontextprotocol/server` | MCP specification type. `specTypeSchemas` holds a Standard Schema per spec type, so `decode` from `@better-effect/schema` takes it |
| `ResourceTemplate` | class | `standard` | Type `ResourceTemplateType` (the name `ResourceTemplate` in `@modelcontextprotocol/server` is the registration helper class); at run time `isSpecType.ResourceTemplate(value)` | MCP specification type. Mind the name clash in the server package |
| `ResourceContents` | class | `standard` | Type `ResourceContents`; at run time `isSpecType.ResourceContents(value)` or `await use(decode(specTypeSchemas.ResourceContents)(value))` from `@modelcontextprotocol/server` | MCP specification type. `specTypeSchemas` holds a Standard Schema per spec type, so `decode` from `@better-effect/schema` takes it |
| `TextResourceContents` | class | `standard` | Type `TextResourceContents`; at run time `isSpecType.TextResourceContents(value)` or `await use(decode(specTypeSchemas.TextResourceContents)(value))` from `@modelcontextprotocol/server` | MCP specification type. `specTypeSchemas` holds a Standard Schema per spec type, so `decode` from `@better-effect/schema` takes it |
| `BlobResourceContents` | class | `standard` | Type `BlobResourceContents`; at run time `isSpecType.BlobResourceContents(value)` or `await use(decode(specTypeSchemas.BlobResourceContents)(value))` from `@modelcontextprotocol/server` | MCP specification type. `specTypeSchemas` holds a Standard Schema per spec type, so `decode` from `@better-effect/schema` takes it |
| `ListResourcesResult` | class | `standard` | Type `ListResourcesResult`; at run time `isSpecType.ListResourcesResult(value)` or `await use(decode(specTypeSchemas.ListResourcesResult)(value))` from `@modelcontextprotocol/server` | MCP specification type. `specTypeSchemas` holds a Standard Schema per spec type, so `decode` from `@better-effect/schema` takes it |
| `ListResources` | class | `out-of-scope` | `const { resources, nextCursor } = await client.listResources({ cursor })`; request type `ListResourcesRequest` | Upstream defines the RPC as a schema class. In the SDK the request is a method call and its wire type is exported for tooling; recipe: airlocks/mcp-client.ts (Q-P3-18 open: disposition word) |
| `ListResourceTemplatesResult` | class | `standard` | Type `ListResourceTemplatesResult`; at run time `isSpecType.ListResourceTemplatesResult(value)` or `await use(decode(specTypeSchemas.ListResourceTemplatesResult)(value))` from `@modelcontextprotocol/server` | MCP specification type. `specTypeSchemas` holds a Standard Schema per spec type, so `decode` from `@better-effect/schema` takes it |
| `ListResourceTemplates` | class | `out-of-scope` | `const { resourceTemplates } = await client.listResourceTemplates()`; request type `ListResourceTemplatesRequest` | Upstream defines the RPC as a schema class. In the SDK the request is a method call and its wire type is exported for tooling; recipe: airlocks/mcp-client.ts (Q-P3-18 open: disposition word) |
| `ReadResourceResult` | class | `standard` | Type `ReadResourceResult`; at run time `isSpecType.ReadResourceResult(value)` or `await use(decode(specTypeSchemas.ReadResourceResult)(value))` from `@modelcontextprotocol/server` | MCP specification type. `specTypeSchemas` holds a Standard Schema per spec type, so `decode` from `@better-effect/schema` takes it |
| `ReadResource` | class | `out-of-scope` | `const { contents } = await client.readResource({ uri: 'invoice://42' })`; request type `ReadResourceRequest` | Upstream defines the RPC as a schema class. In the SDK the request is a method call and its wire type is exported for tooling; recipe: airlocks/mcp-client.ts (Q-P3-18 open: disposition word) |
| `ResourceListChangedNotification` | class | `standard` | Type `ResourceListChangedNotification`; at run time `isSpecType.ResourceListChangedNotification(value)` or `await use(decode(specTypeSchemas.ResourceListChangedNotification)(value))` from `@modelcontextprotocol/server` | MCP specification type. `specTypeSchemas` holds a Standard Schema per spec type, so `decode` from `@better-effect/schema` takes it |
| `Subscribe` | class | `out-of-scope` | `await client.subscribeResource({ uri })`; request type `SubscribeRequest` | Upstream defines the RPC as a schema class. In the SDK the request is a method call and its wire type is exported for tooling; recipe: airlocks/mcp-client.ts (Q-P3-18 open: disposition word) |
| `Unsubscribe` | class | `out-of-scope` | `await client.unsubscribeResource({ uri })`; request type `UnsubscribeRequest` | Upstream defines the RPC as a schema class. In the SDK the request is a method call and its wire type is exported for tooling; recipe: airlocks/mcp-client.ts (Q-P3-18 open: disposition word) |
| `ResourceUpdatedNotification` | class | `standard` | Type `ResourceUpdatedNotification`; at run time `isSpecType.ResourceUpdatedNotification(value)` or `await use(decode(specTypeSchemas.ResourceUpdatedNotification)(value))` from `@modelcontextprotocol/server` | MCP specification type. `specTypeSchemas` holds a Standard Schema per spec type, so `decode` from `@better-effect/schema` takes it |
| `SkillResource` | class | `out-of-scope` | `import type { SkillResourceEntry } from '@modelcontextprotocol/server/ext/skills'` | Skills are an MCP extension, shipped under the SDK's `ext/skills` entry point; recipe: airlocks/mcp-client.ts (Q-P3-18 open: disposition word) |
| `SkillFrontmatter` | const | `out-of-scope` | Type `SkillFrontmatter` from `@modelcontextprotocol/server/ext/skills`; to validate your own files see the recipe in `ai/Skill` | Extension type; recipe: airlocks/mcp-client.ts (Q-P3-18 open: disposition word) |
| `SkillFrontmatter` | type | `out-of-scope` | `import type { SkillFrontmatter } from '@modelcontextprotocol/server/ext/skills'` | Extension type; recipe: airlocks/mcp-client.ts (Q-P3-18 open: disposition word) |
| `Skill` | class | `out-of-scope` | `import type { Skill } from '@modelcontextprotocol/server/ext/skills'`; build one from a file map with `await skillEntry('skills/invoice-review', files)` | Extension type; recipe: airlocks/mcp-client.ts (Q-P3-18 open: disposition word) |
| `PromptArgument` | class | `standard` | Type `PromptArgument`; at run time `isSpecType.PromptArgument(value)` or `await use(decode(specTypeSchemas.PromptArgument)(value))` from `@modelcontextprotocol/server` | MCP specification type. `specTypeSchemas` holds a Standard Schema per spec type, so `decode` from `@better-effect/schema` takes it |
| `Prompt` | class | `standard` | Type `Prompt`; at run time `isSpecType.Prompt(value)` or `await use(decode(specTypeSchemas.Prompt)(value))` from `@modelcontextprotocol/server` | MCP specification type. `specTypeSchemas` holds a Standard Schema per spec type, so `decode` from `@better-effect/schema` takes it |
| `TextContent` | class | `standard` | Type `TextContent`; at run time `isSpecType.TextContent(value)` or `await use(decode(specTypeSchemas.TextContent)(value))` from `@modelcontextprotocol/server` | MCP specification type. `specTypeSchemas` holds a Standard Schema per spec type, so `decode` from `@better-effect/schema` takes it |
| `ImageContent` | class | `standard` | Type `ImageContent`; at run time `isSpecType.ImageContent(value)` or `await use(decode(specTypeSchemas.ImageContent)(value))` from `@modelcontextprotocol/server` | MCP specification type. `specTypeSchemas` holds a Standard Schema per spec type, so `decode` from `@better-effect/schema` takes it |
| `AudioContent` | class | `standard` | Type `AudioContent`; at run time `isSpecType.AudioContent(value)` or `await use(decode(specTypeSchemas.AudioContent)(value))` from `@modelcontextprotocol/server` | MCP specification type. `specTypeSchemas` holds a Standard Schema per spec type, so `decode` from `@better-effect/schema` takes it |
| `EmbeddedResource` | class | `standard` | Type `EmbeddedResource`; at run time `isSpecType.EmbeddedResource(value)` or `await use(decode(specTypeSchemas.EmbeddedResource)(value))` from `@modelcontextprotocol/server` | MCP specification type. `specTypeSchemas` holds a Standard Schema per spec type, so `decode` from `@better-effect/schema` takes it |
| `ResourceLink` | class | `standard` | Type `ResourceLink`; at run time `isSpecType.ResourceLink(value)` or `await use(decode(specTypeSchemas.ResourceLink)(value))` from `@modelcontextprotocol/server` | MCP specification type. `specTypeSchemas` holds a Standard Schema per spec type, so `decode` from `@better-effect/schema` takes it |
| `ContentBlock` | const | `standard` | Type `ContentBlock`; at run time `isSpecType.ContentBlock(value)` or `await use(decode(specTypeSchemas.ContentBlock)(value))` from `@modelcontextprotocol/server` | MCP specification type. `specTypeSchemas` holds a Standard Schema per spec type, so `decode` from `@better-effect/schema` takes it |
| `ContentBlock` | type | `standard` | `import type { ContentBlock } from '@modelcontextprotocol/server'` | MCP specification type, shipped by the official SDK (the client package exports it too) |
| `PromptMessage` | class | `standard` | Type `PromptMessage`; at run time `isSpecType.PromptMessage(value)` or `await use(decode(specTypeSchemas.PromptMessage)(value))` from `@modelcontextprotocol/server` | MCP specification type. `specTypeSchemas` holds a Standard Schema per spec type, so `decode` from `@better-effect/schema` takes it |
| `ListPromptsResult` | class | `standard` | Type `ListPromptsResult`; at run time `isSpecType.ListPromptsResult(value)` or `await use(decode(specTypeSchemas.ListPromptsResult)(value))` from `@modelcontextprotocol/server` | MCP specification type. `specTypeSchemas` holds a Standard Schema per spec type, so `decode` from `@better-effect/schema` takes it |
| `ListPrompts` | class | `out-of-scope` | `const { prompts } = await client.listPrompts()`; request type `ListPromptsRequest` | Upstream defines the RPC as a schema class. In the SDK the request is a method call and its wire type is exported for tooling; recipe: airlocks/mcp-client.ts (Q-P3-18 open: disposition word) |
| `GetPromptResult` | class | `standard` | Type `GetPromptResult`; at run time `isSpecType.GetPromptResult(value)` or `await use(decode(specTypeSchemas.GetPromptResult)(value))` from `@modelcontextprotocol/server` | MCP specification type. `specTypeSchemas` holds a Standard Schema per spec type, so `decode` from `@better-effect/schema` takes it |
| `GetPrompt` | class | `out-of-scope` | `const { messages } = await client.getPrompt({ name: 'summarise', arguments: { id: '42' } })`; request type `GetPromptRequest` | Upstream defines the RPC as a schema class. In the SDK the request is a method call and its wire type is exported for tooling; recipe: airlocks/mcp-client.ts (Q-P3-18 open: disposition word) |
| `PromptListChangedNotification` | class | `standard` | Type `PromptListChangedNotification`; at run time `isSpecType.PromptListChangedNotification(value)` or `await use(decode(specTypeSchemas.PromptListChangedNotification)(value))` from `@modelcontextprotocol/server` | MCP specification type. `specTypeSchemas` holds a Standard Schema per spec type, so `decode` from `@better-effect/schema` takes it |
| `ToolAnnotations` | class | `standard` | Type `ToolAnnotations`; at run time `isSpecType.ToolAnnotations(value)` or `await use(decode(specTypeSchemas.ToolAnnotations)(value))` from `@modelcontextprotocol/server` | MCP specification type. `specTypeSchemas` holds a Standard Schema per spec type, so `decode` from `@better-effect/schema` takes it |
| `ToolJson` | type | `standard` | `Tool['inputSchema']` from `@modelcontextprotocol/server` | Object-rooted JSON Schema |
| `ToolJson` | const | `standard` | `specTypeSchemas.Tool` validates the whole tool definition, including `inputSchema` | No separate schema value |
| `ToolOutputJson` | type | `standard` | `Tool['outputSchema']` | JSON Schema of the structured output |
| `ToolOutputJson` | const | `standard` | `specTypeSchemas.Tool` | No separate schema value |
| `Tool` | class | `standard` | Type `Tool`; at run time `isSpecType.Tool(value)` or `await use(decode(specTypeSchemas.Tool)(value))` from `@modelcontextprotocol/server` | MCP specification type. `specTypeSchemas` holds a Standard Schema per spec type, so `decode` from `@better-effect/schema` takes it |
| `ListToolsResult` | class | `standard` | Type `ListToolsResult`; at run time `isSpecType.ListToolsResult(value)` or `await use(decode(specTypeSchemas.ListToolsResult)(value))` from `@modelcontextprotocol/server` | MCP specification type. `specTypeSchemas` holds a Standard Schema per spec type, so `decode` from `@better-effect/schema` takes it |
| `ListTools` | class | `out-of-scope` | `const { tools } = await client.listTools()`; request type `ListToolsRequest` | Upstream defines the RPC as a schema class. In the SDK the request is a method call and its wire type is exported for tooling; recipe: airlocks/mcp-client.ts (Q-P3-18 open: disposition word) |
| `CallToolResult` | class | `standard` | Type `CallToolResult`; at run time `isSpecType.CallToolResult(value)` or `await use(decode(specTypeSchemas.CallToolResult)(value))` from `@modelcontextprotocol/server` | MCP specification type. `specTypeSchemas` holds a Standard Schema per spec type, so `decode` from `@better-effect/schema` takes it |
| `CallTool` | class | `out-of-scope` | `const result = await client.callTool({ name: 'get_invoice', arguments: { id: '42' } }, { signal })`; request type `CallToolRequest` | Upstream defines the RPC as a schema class. In the SDK the request is a method call and its wire type is exported for tooling; recipe: airlocks/mcp-client.ts (Q-P3-18 open: disposition word) |
| `ToolListChangedNotification` | class | `standard` | Type `ToolListChangedNotification`; at run time `isSpecType.ToolListChangedNotification(value)` or `await use(decode(specTypeSchemas.ToolListChangedNotification)(value))` from `@modelcontextprotocol/server` | MCP specification type. `specTypeSchemas` holds a Standard Schema per spec type, so `decode` from `@better-effect/schema` takes it |
| `LoggingLevel` | const | `standard` | Type `LoggingLevel`; at run time `isSpecType.LoggingLevel(value)` or `await use(decode(specTypeSchemas.LoggingLevel)(value))` from `@modelcontextprotocol/server` | MCP specification type. `specTypeSchemas` holds a Standard Schema per spec type, so `decode` from `@better-effect/schema` takes it |
| `LoggingLevel` | type | `standard` | `import type { LoggingLevel } from '@modelcontextprotocol/server'` | MCP specification type, shipped by the official SDK (the client package exports it too) |
| `SetLevel` | class | `out-of-scope` | `await client.setLoggingLevel('info')`; request type `SetLevelRequest` | Upstream defines the RPC as a schema class. In the SDK the request is a method call and its wire type is exported for tooling; recipe: airlocks/mcp-client.ts (Q-P3-18 open: disposition word) |
| `LoggingMessageNotification` | class | `standard` | Type `LoggingMessageNotification`; at run time `isSpecType.LoggingMessageNotification(value)` or `await use(decode(specTypeSchemas.LoggingMessageNotification)(value))` from `@modelcontextprotocol/server` | MCP specification type. `specTypeSchemas` holds a Standard Schema per spec type, so `decode` from `@better-effect/schema` takes it |
| `ToolUseContent` | class | `standard` | Type `ToolUseContent`; at run time `isSpecType.ToolUseContent(value)` or `await use(decode(specTypeSchemas.ToolUseContent)(value))` from `@modelcontextprotocol/server` | MCP specification type. `specTypeSchemas` holds a Standard Schema per spec type, so `decode` from `@better-effect/schema` takes it |
| `ToolResultContent` | class | `standard` | Type `ToolResultContent`; at run time `isSpecType.ToolResultContent(value)` or `await use(decode(specTypeSchemas.ToolResultContent)(value))` from `@modelcontextprotocol/server` | MCP specification type. `specTypeSchemas` holds a Standard Schema per spec type, so `decode` from `@better-effect/schema` takes it |
| `SamplingMessageContentBlock` | const | `standard` | Type `SamplingMessageContentBlock`; at run time `isSpecType.SamplingMessageContentBlock(value)` or `await use(decode(specTypeSchemas.SamplingMessageContentBlock)(value))` from `@modelcontextprotocol/server` | MCP specification type. `specTypeSchemas` holds a Standard Schema per spec type, so `decode` from `@better-effect/schema` takes it |
| `SamplingMessageContentBlock` | type | `standard` | `import type { SamplingMessageContentBlock } from '@modelcontextprotocol/server'` | MCP specification type, shipped by the official SDK (the client package exports it too) |
| `SamplingMessage` | class | `standard` | Type `SamplingMessage`; at run time `isSpecType.SamplingMessage(value)` or `await use(decode(specTypeSchemas.SamplingMessage)(value))` from `@modelcontextprotocol/server` | MCP specification type. `specTypeSchemas` holds a Standard Schema per spec type, so `decode` from `@better-effect/schema` takes it |
| `ToolChoice` | class | `standard` | Type `ToolChoice`; at run time `isSpecType.ToolChoice(value)` or `await use(decode(specTypeSchemas.ToolChoice)(value))` from `@modelcontextprotocol/server` | MCP specification type. `specTypeSchemas` holds a Standard Schema per spec type, so `decode` from `@better-effect/schema` takes it |
| `ModelHint` | class | `standard` | Type `ModelHint`; at run time `isSpecType.ModelHint(value)` or `await use(decode(specTypeSchemas.ModelHint)(value))` from `@modelcontextprotocol/server` | MCP specification type. `specTypeSchemas` holds a Standard Schema per spec type, so `decode` from `@better-effect/schema` takes it |
| `ModelPreferences` | class | `standard` | Type `ModelPreferences`; at run time `isSpecType.ModelPreferences(value)` or `await use(decode(specTypeSchemas.ModelPreferences)(value))` from `@modelcontextprotocol/server` | MCP specification type. `specTypeSchemas` holds a Standard Schema per spec type, so `decode` from `@better-effect/schema` takes it |
| `CreateMessageResult` | class | `standard` | Type `CreateMessageResult`; at run time `isSpecType.CreateMessageResult(value)` or `await use(decode(specTypeSchemas.CreateMessageResult)(value))` from `@modelcontextprotocol/server` | MCP specification type. `specTypeSchemas` holds a Standard Schema per spec type, so `decode` from `@better-effect/schema` takes it |
| `CreateMessage` | class | `out-of-scope` | `const reply = await ctx.mcpReq.requestSampling({ messages, maxTokens: 500 })  // server asks the client's model`; request type `CreateMessageRequest` | Upstream defines the RPC as a schema class. In the SDK the request is a method call and its wire type is exported for tooling; recipe: airlocks/mcp-client.ts (Q-P3-18 open: disposition word) |
| `ResourceReference` | class | `standard` | Type `ResourceTemplateReference`; at run time `isSpecType.ResourceTemplateReference(value)` or `decode(specTypeSchemas.ResourceTemplateReference)(value)` | MCP specification type; the SDK's name for upstream's `ResourceReference`. In the SDK the `…Schema` suffix on elicitation fields is part of the spec's type name, not a validator |
| `PromptReference` | class | `standard` | Type `PromptReference`; at run time `isSpecType.PromptReference(value)` or `await use(decode(specTypeSchemas.PromptReference)(value))` from `@modelcontextprotocol/server` | MCP specification type. `specTypeSchemas` holds a Standard Schema per spec type, so `decode` from `@better-effect/schema` takes it |
| `CompleteResult` | class | `standard` | Type `CompleteResult`; at run time `isSpecType.CompleteResult(value)` or `await use(decode(specTypeSchemas.CompleteResult)(value))` from `@modelcontextprotocol/server` | MCP specification type. `specTypeSchemas` holds a Standard Schema per spec type, so `decode` from `@better-effect/schema` takes it |
| `Complete` | class | `out-of-scope` | `const { completion } = await client.complete({ ref: { type: 'ref/prompt', name: 'summarise' }, argument: { name: 'id', value: '4' } })`; request type `CompleteRequest` | Upstream defines the RPC as a schema class. In the SDK the request is a method call and its wire type is exported for tooling; recipe: airlocks/mcp-client.ts (Q-P3-18 open: disposition word) |
| `Root` | class | `standard` | Type `Root`; at run time `isSpecType.Root(value)` or `await use(decode(specTypeSchemas.Root)(value))` from `@modelcontextprotocol/server` | MCP specification type. `specTypeSchemas` holds a Standard Schema per spec type, so `decode` from `@better-effect/schema` takes it |
| `ListRootsResult` | class | `standard` | Type `ListRootsResult`; at run time `isSpecType.ListRootsResult(value)` or `await use(decode(specTypeSchemas.ListRootsResult)(value))` from `@modelcontextprotocol/server` | MCP specification type. `specTypeSchemas` holds a Standard Schema per spec type, so `decode` from `@better-effect/schema` takes it |
| `ListRoots` | class | `out-of-scope` | `const { roots } = await ctx.mcpReq.send({ method: 'roots/list' })  // server asks the client`; request type `ListRootsRequest` | Upstream defines the RPC as a schema class. In the SDK the request is a method call and its wire type is exported for tooling; recipe: airlocks/mcp-client.ts (Q-P3-18 open: disposition word) |
| `RootsListChangedNotification` | class | `standard` | Type `RootsListChangedNotification`; at run time `isSpecType.RootsListChangedNotification(value)` or `await use(decode(specTypeSchemas.RootsListChangedNotification)(value))` from `@modelcontextprotocol/server` | MCP specification type. `specTypeSchemas` holds a Standard Schema per spec type, so `decode` from `@better-effect/schema` takes it |
| `ElicitationString` | class | `standard` | Type `StringSchema`; at run time `isSpecType.StringSchema(value)` or `decode(specTypeSchemas.StringSchema)(value)` | MCP specification type; the SDK's name for upstream's `ElicitationString`. In the SDK the `…Schema` suffix on elicitation fields is part of the spec's type name, not a validator |
| `ElicitationNumber` | class | `standard` | Type `NumberSchema`; at run time `isSpecType.NumberSchema(value)` or `decode(specTypeSchemas.NumberSchema)(value)` | MCP specification type; the SDK's name for upstream's `ElicitationNumber`. In the SDK the `…Schema` suffix on elicitation fields is part of the spec's type name, not a validator |
| `ElicitationBoolean` | class | `standard` | Type `BooleanSchema`; at run time `isSpecType.BooleanSchema(value)` or `decode(specTypeSchemas.BooleanSchema)(value)` | MCP specification type; the SDK's name for upstream's `ElicitationBoolean`. In the SDK the `…Schema` suffix on elicitation fields is part of the spec's type name, not a validator |
| `UntitledSingleSelectEnum` | class | `standard` | Type `UntitledSingleSelectEnumSchema`; at run time `isSpecType.UntitledSingleSelectEnumSchema(value)` or `decode(specTypeSchemas.UntitledSingleSelectEnumSchema)(value)` | MCP specification type; the SDK's name for upstream's `UntitledSingleSelectEnum`. In the SDK the `…Schema` suffix on elicitation fields is part of the spec's type name, not a validator |
| `TitledSingleSelectEnum` | class | `standard` | Type `TitledSingleSelectEnumSchema`; at run time `isSpecType.TitledSingleSelectEnumSchema(value)` or `decode(specTypeSchemas.TitledSingleSelectEnumSchema)(value)` | MCP specification type; the SDK's name for upstream's `TitledSingleSelectEnum`. In the SDK the `…Schema` suffix on elicitation fields is part of the spec's type name, not a validator |
| `SingleSelectEnum` | const | `standard` | Type `SingleSelectEnumSchema`; at run time `isSpecType.SingleSelectEnumSchema(value)` or `decode(specTypeSchemas.SingleSelectEnumSchema)(value)` | MCP specification type; the SDK's name for upstream's `SingleSelectEnum`. In the SDK the `…Schema` suffix on elicitation fields is part of the spec's type name, not a validator |
| `SingleSelectEnum` | type | `standard` | `import type { SingleSelectEnumSchema } from '@modelcontextprotocol/server'` | MCP specification type; the SDK's name for upstream's `SingleSelectEnum` |
| `UntitledMultiSelectEnum` | class | `standard` | Type `UntitledMultiSelectEnumSchema`; at run time `isSpecType.UntitledMultiSelectEnumSchema(value)` or `decode(specTypeSchemas.UntitledMultiSelectEnumSchema)(value)` | MCP specification type; the SDK's name for upstream's `UntitledMultiSelectEnum`. In the SDK the `…Schema` suffix on elicitation fields is part of the spec's type name, not a validator |
| `TitledMultiSelectEnum` | class | `standard` | Type `TitledMultiSelectEnumSchema`; at run time `isSpecType.TitledMultiSelectEnumSchema(value)` or `decode(specTypeSchemas.TitledMultiSelectEnumSchema)(value)` | MCP specification type; the SDK's name for upstream's `TitledMultiSelectEnum`. In the SDK the `…Schema` suffix on elicitation fields is part of the spec's type name, not a validator |
| `MultiSelectEnum` | const | `standard` | Type `MultiSelectEnumSchema`; at run time `isSpecType.MultiSelectEnumSchema(value)` or `decode(specTypeSchemas.MultiSelectEnumSchema)(value)` | MCP specification type; the SDK's name for upstream's `MultiSelectEnum`. In the SDK the `…Schema` suffix on elicitation fields is part of the spec's type name, not a validator |
| `MultiSelectEnum` | type | `standard` | `import type { MultiSelectEnumSchema } from '@modelcontextprotocol/server'` | MCP specification type; the SDK's name for upstream's `MultiSelectEnum` |
| `LegacyTitledEnum` | class | `standard` | Type `LegacyTitledEnumSchema`; at run time `isSpecType.LegacyTitledEnumSchema(value)` or `decode(specTypeSchemas.LegacyTitledEnumSchema)(value)` | MCP specification type; the SDK's name for upstream's `LegacyTitledEnum`. In the SDK the `…Schema` suffix on elicitation fields is part of the spec's type name, not a validator |
| `ElicitationEnum` | const | `standard` | Type `EnumSchema`; at run time `isSpecType.EnumSchema(value)` or `decode(specTypeSchemas.EnumSchema)(value)` | MCP specification type; the SDK's name for upstream's `ElicitationEnum`. In the SDK the `…Schema` suffix on elicitation fields is part of the spec's type name, not a validator |
| `ElicitationEnum` | type | `standard` | `import type { EnumSchema } from '@modelcontextprotocol/server'` | MCP specification type; the SDK's name for upstream's `ElicitationEnum` |
| `PrimitiveSchemaDefinition` | const | `standard` | Type `PrimitiveSchemaDefinition`; at run time `isSpecType.PrimitiveSchemaDefinition(value)` or `await use(decode(specTypeSchemas.PrimitiveSchemaDefinition)(value))` from `@modelcontextprotocol/server` | MCP specification type. `specTypeSchemas` holds a Standard Schema per spec type, so `decode` from `@better-effect/schema` takes it |
| `PrimitiveSchemaDefinition` | type | `standard` | `import type { PrimitiveSchemaDefinition } from '@modelcontextprotocol/server'` | MCP specification type, shipped by the official SDK (the client package exports it too) |
| `ElicitRequestFormParams` | class | `standard` | Type `ElicitRequestFormParams`; at run time `isSpecType.ElicitRequestFormParams(value)` or `await use(decode(specTypeSchemas.ElicitRequestFormParams)(value))` from `@modelcontextprotocol/server` | MCP specification type. `specTypeSchemas` holds a Standard Schema per spec type, so `decode` from `@better-effect/schema` takes it |
| `ElicitRequestURLParams` | class | `standard` | Type `ElicitRequestURLParams`; at run time `isSpecType.ElicitRequestURLParams(value)` or `await use(decode(specTypeSchemas.ElicitRequestURLParams)(value))` from `@modelcontextprotocol/server` | MCP specification type. `specTypeSchemas` holds a Standard Schema per spec type, so `decode` from `@better-effect/schema` takes it |
| `ElicitRequestParams` | const | `standard` | Type `ElicitRequestParams`; at run time `isSpecType.ElicitRequestParams(value)` or `await use(decode(specTypeSchemas.ElicitRequestParams)(value))` from `@modelcontextprotocol/server` | MCP specification type. `specTypeSchemas` holds a Standard Schema per spec type, so `decode` from `@better-effect/schema` takes it |
| `ElicitRequestParams` | type | `standard` | `import type { ElicitRequestParams } from '@modelcontextprotocol/server'` | MCP specification type, shipped by the official SDK (the client package exports it too) |
| `ElicitAcceptResult` | class | `standard` | `Extract<ElicitResult, { action: 'accept' }>`; in code `if (answer.action === 'accept') use(answer.content)` | One result type discriminated by `action` |
| `ElicitDeclineResult` | class | `standard` | `answer.action === 'decline' \|\| answer.action === 'cancel'` | Same type, other branch |
| `ElicitResult` | const | `standard` | Type `ElicitResult`; at run time `isSpecType.ElicitResult(value)` or `await use(decode(specTypeSchemas.ElicitResult)(value))` from `@modelcontextprotocol/server` | MCP specification type. `specTypeSchemas` holds a Standard Schema per spec type, so `decode` from `@better-effect/schema` takes it |
| `ElicitResult` | type | `standard` | `import type { ElicitResult } from '@modelcontextprotocol/server'` | MCP specification type, shipped by the official SDK (the client package exports it too) |
| `McpInputRequest` | const | `standard` | Type `InputRequest`; build with `inputRequired(…)` from `@modelcontextprotocol/server` | The input-required mechanism of the newer protocol revision |
| `McpInputRequest` | type | `standard` | `import type { InputRequest } from '@modelcontextprotocol/server'` | Same |
| `McpInputResponse` | type | `standard` | `import type { InputResponse } from '@modelcontextprotocol/server'` | Same |
| `InputRequired` | class | `standard` | Type `InputRequiredResult`; check with `isInputRequiredResult(result)` | A tool result that asks the client for more input |
| `Elicit` | class | `out-of-scope` | `const answer = await ctx.mcpReq.elicitInput({ message: 'Which account?', requestedSchema })  // server asks the user through the client`; request type `ElicitRequest` | Upstream defines the RPC as a schema class. In the SDK the request is a method call and its wire type is exported for tooling; recipe: airlocks/mcp-client.ts (Q-P3-18 open: disposition word) |
| `ElicitationCompleteNotification` | class | `standard` | Type `ElicitationCompleteNotification`; at run time `isSpecType.ElicitationCompleteNotification(value)` or `await use(decode(specTypeSchemas.ElicitationCompleteNotification)(value))` from `@modelcontextprotocol/server` | MCP specification type. `specTypeSchemas` holds a Standard Schema per spec type, so `decode` from `@better-effect/schema` takes it |
| `ElicitationDeclined` | class | `core` | `class ElicitationDeclined extends NamedError('ElicitationDeclined')<{ action: 'decline' \| 'cancel' }> {}`, raised by your op: `if (answer.action !== 'accept') return fail(new ElicitationDeclined({ action: answer.action }))` | An app-declared failure. The SDK returns the decline as a value; turning it into a failure is the op's decision |
| `McpReverseOperationUnsupported` | class | `core` | `class ClientCannotElicit extends NamedError('ClientCannotElicit') {}`, raised after `server.server.getClientCapabilities()?.elicitation === undefined` | An app-declared failure. Without the check the SDK rejects with `MissingRequiredClientCapabilityError` |
| `McpReverseOperationError` | class | `new-in-be` | `toMcpFailure(cause)` on the rejected `ctx.mcpReq.elicitInput(…)` / `requestSampling(…)` promise: `airlock({ classify: toMcpFailure })(() => ctx.mcpReq.elicitInput(params))` | N-C07-06 the MCP recipes (`airlocks/mcp-client.ts`, `airlocks/mcp-server.ts`): `toMCPTool(op, { deps, failures })` returns the callback for `McpServer.registerTool`; `toMcpFailure(cause)` classifies client-side errors into flat `NamedError` failures. Server-to-client requests fail the same ways client-to-server ones do |
| `McpReverseClient` | interface | `out-of-scope` | `ctx.mcpReq` in any handler: `elicitInput(params)`, `requestSampling(params)`, `send({ method, params })`, `notify(notification)`, `log(level, data)` | The second argument of every SDK callback (`ServerContext`); recipe: airlocks/mcp-client.ts (Q-P3-18 open: disposition word) |
| `McpRequestContext` | class | `out-of-scope` | `ctx: ServerContext` in a callback (`ctx.mcpReq.id`, `ctx.mcpReq.signal`, `ctx.sessionId`, `ctx.http?.authInfo`); per HTTP request, the factory argument: `createMcpHandler((reqCtx) => buildServer(depsFor(reqCtx)))` | Request information is an argument, not an ambient service (CC-03 Dependencies); recipe: airlocks/mcp-client.ts (Q-P3-18 open: disposition word) |
| `McpServerClient` | class | `out-of-scope` | `server.server.getClientCapabilities()`, `server.server.getClientVersion()`, plus `ctx.mcpReq` for requests to the client | Fields on the server object; recipe: airlocks/mcp-server.ts (Q-P3-18 open: disposition word) |
| `McpServerClientMiddleware` | class | `not-needed` | Nothing to write; `ctx` is passed to every callback | Upstream needs middleware to put the client into its context |
| `RequestEncoded` | type | `standard` | `import type { JSONRPCRequest } from '@modelcontextprotocol/server'` | The wire shape is the specification type; there is no separate encoded form because the SDK's types describe JSON |
| `NotificationEncoded` | type | `standard` | `import type { JSONRPCNotification } from '@modelcontextprotocol/server'` | The wire shape is the specification type; there is no separate encoded form because the SDK's types describe JSON |
| `SuccessEncoded` | type | `standard` | `import type { JSONRPCResultResponse } from '@modelcontextprotocol/server'` | The wire shape is the specification type; there is no separate encoded form because the SDK's types describe JSON |
| `FailureEncoded` | type | `standard` | `import type { JSONRPCErrorResponse } from '@modelcontextprotocol/server'` | The wire shape is the specification type; there is no separate encoded form because the SDK's types describe JSON |
| `ClientRequestRpcs` | class | `not-needed` | Nothing to write; the method table lives inside the SDK's `Client` and `McpServer` classes | Upstream builds MCP on its own RPC package, so it needs RPC group values. The SDK is the protocol implementation |
| `ClientRequestEncoded` | type | `standard` | `import type { ClientRequest } from '@modelcontextprotocol/server'` | The wire shape is the specification type; there is no separate encoded form because the SDK's types describe JSON |
| `ClientNotificationRpcs` | class | `not-needed` | Nothing to write; the method table lives inside the SDK's `Client` and `McpServer` classes | Upstream builds MCP on its own RPC package, so it needs RPC group values. The SDK is the protocol implementation |
| `ClientNotificationEncoded` | type | `standard` | `import type { ClientNotification } from '@modelcontextprotocol/server'` | The wire shape is the specification type; there is no separate encoded form because the SDK's types describe JSON |
| `ClientRpcs` | class | `not-needed` | Nothing to write; the method table lives inside the SDK's `Client` and `McpServer` classes | Upstream builds MCP on its own RPC package, so it needs RPC group values. The SDK is the protocol implementation |
| `ClientSuccessEncoded` | type | `standard` | `import type { ClientResult } from '@modelcontextprotocol/server'` | The wire shape is the specification type; there is no separate encoded form because the SDK's types describe JSON |
| `ClientFailureEncoded` | type | `standard` | `import type { JSONRPCErrorResponse } from '@modelcontextprotocol/server'` | The wire shape is the specification type; there is no separate encoded form because the SDK's types describe JSON |
| `ServerRequestRpcs` | class | `not-needed` | Nothing to write; the method table lives inside the SDK's `Client` and `McpServer` classes | Upstream builds MCP on its own RPC package, so it needs RPC group values. The SDK is the protocol implementation |
| `ServerRequestEncoded` | type | `standard` | `import type { ServerRequest } from '@modelcontextprotocol/server'` | The wire shape is the specification type; there is no separate encoded form because the SDK's types describe JSON |
| `ServerNotificationRpcs` | class | `not-needed` | Nothing to write; the method table lives inside the SDK's `Client` and `McpServer` classes | Upstream builds MCP on its own RPC package, so it needs RPC group values. The SDK is the protocol implementation |
| `ServerNotificationEncoded` | type | `standard` | `import type { ServerNotification } from '@modelcontextprotocol/server'` | The wire shape is the specification type; there is no separate encoded form because the SDK's types describe JSON |
| `ServerSuccessEncoded` | type | `standard` | `import type { ServerResult } from '@modelcontextprotocol/server'` | The wire shape is the specification type; there is no separate encoded form because the SDK's types describe JSON |
| `ServerFailureEncoded` | type | `standard` | `import type { JSONRPCErrorResponse } from '@modelcontextprotocol/server'` | The wire shape is the specification type; there is no separate encoded form because the SDK's types describe JSON |
| `ServerResultEncoded` | type | `standard` | `import type { JSONRPCResponse } from '@modelcontextprotocol/server'` | The wire shape is the specification type; there is no separate encoded form because the SDK's types describe JSON |
| `FromClientEncoded` | type | `standard` | `import type { JSONRPCMessage } from '@modelcontextprotocol/server'` | The wire shape is the specification type; there is no separate encoded form because the SDK's types describe JSON |
| `FromServerEncoded` | type | `standard` | `import type { JSONRPCMessage } from '@modelcontextprotocol/server'` | The wire shape is the specification type; there is no separate encoded form because the SDK's types describe JSON |
| `isParam` | function | `not-needed` | Nothing to write; template variables are the `{name}` segments of the URI template string | Guard for upstream's schema-wrapper parameters |
| `Param` | interface | `not-needed` | Nothing to write; the callback receives `variables: Record<string, string \| string[]>`; validate with `decode(z.object({ id: z.string() }))(variables)` if needed | Schema wrapper type |
| `param` | function | `out-of-scope` | `new ResourceTemplate('invoice://{id}', { list: undefined, complete: { id: (value) => ids.filter((i) => i.startsWith(value)) } })` | A URI template (RFC 6570 syntax) names its parameters; completions are callbacks keyed by variable; recipe: airlocks/mcp-client.ts (Q-P3-18 open: disposition word) |
| `EnabledWhen` | class | `out-of-scope` | `const reg = server.registerTool(…); if (!caps?.elicitation) reg.disable()`, or build the server per request and register only what this client may see | A registration handle has `enable()`, `disable()`, `update()`, `remove()`; recipe: airlocks/mcp-server.ts (Q-P3-18 open: disposition word) |

## You already have this

A hand-written copy of a specification that is published, versioned and shipped as types by the people who write the specification.

**A standard already covers it** (`standard`, 138)

- `McpSchema.RequestId (const)` → Type `RequestId`; at run time `isSpecType.RequestId(value)` or `await use(decode(specTypeSchemas.RequestId)(value))` from `@modelcontextprotocol/server`
- `McpSchema.RequestId (type)` → `import type { RequestId } from '@modelcontextprotocol/server'`
- `McpSchema.JsonRpcRequest (const)` → Type `JSONRPCRequest`; at run time `isSpecType.JSONRPCRequest(value)` or `decode(specTypeSchemas.JSONRPCRequest)(value)`
- `McpSchema.JsonRpcRequest (type)` → `import type { JSONRPCRequest } from '@modelcontextprotocol/server'`
- `McpSchema.JsonRpcNotification (const)` → Type `JSONRPCNotification`; at run time `isSpecType.JSONRPCNotification(value)` or `decode(specTypeSchemas.JSONRPCNotification)(value)`
- `McpSchema.JsonRpcNotification (type)` → `import type { JSONRPCNotification } from '@modelcontextprotocol/server'`
- `McpSchema.JsonRpcResponse (const)` → Type `JSONRPCResponse`; at run time `isSpecType.JSONRPCResponse(value)` or `decode(specTypeSchemas.JSONRPCResponse)(value)`
- `McpSchema.JsonRpcResponse (type)` → `import type { JSONRPCResponse } from '@modelcontextprotocol/server'`
- `McpSchema.JsonRpcMessage (const)` → Type `JSONRPCMessage`; at run time `isSpecType.JSONRPCMessage(value)` or `decode(specTypeSchemas.JSONRPCMessage)(value)`
- `McpSchema.JsonRpcMessage (type)` → `import type { JSONRPCMessage } from '@modelcontextprotocol/server'`
- `McpSchema.ProgressToken (const)` → Type `ProgressToken`; at run time `isSpecType.ProgressToken(value)` or `await use(decode(specTypeSchemas.ProgressToken)(value))` from `@modelcontextprotocol/server`
- `McpSchema.ProgressToken (type)` → `import type { ProgressToken } from '@modelcontextprotocol/server'`
- `McpSchema.RequestMeta` → Type `RequestMeta`; at run time `isSpecType.RequestMeta(value)` or `await use(decode(specTypeSchemas.RequestMeta)(value))` from `@modelcontextprotocol/server`
- `McpSchema.ResultMeta` → Type `ResultMetaObject`; at run time `isSpecType.ResultMetaObject(value)` or `decode(specTypeSchemas.ResultMetaObject)(value)`
- `McpSchema.NotificationMeta` → `import type { MetaObject } from '@modelcontextprotocol/server'`: the open `_meta` record on a notification
- `McpSchema.Cursor (const)` → Type `Cursor`; at run time `isSpecType.Cursor(value)` or `await use(decode(specTypeSchemas.Cursor)(value))` from `@modelcontextprotocol/server`
- `McpSchema.Cursor (type)` → `import type { Cursor } from '@modelcontextprotocol/server'`
- `McpSchema.PaginatedRequestMeta` → Type `PaginatedRequestParams`; at run time `isSpecType.PaginatedRequestParams(value)` or `decode(specTypeSchemas.PaginatedRequestParams)(value)`
- `McpSchema.PaginatedResultMeta` → Type `PaginatedResult`; at run time `isSpecType.PaginatedResult(value)` or `decode(specTypeSchemas.PaginatedResult)(value)`
- `McpSchema.Role (const)` → Type `Role`; at run time `isSpecType.Role(value)` or `await use(decode(specTypeSchemas.Role)(value))` from `@modelcontextprotocol/server`
- `McpSchema.Role (type)` → `import type { Role } from '@modelcontextprotocol/server'`
- `McpSchema.Annotations` → Type `Annotations`; at run time `isSpecType.Annotations(value)` or `await use(decode(specTypeSchemas.Annotations)(value))` from `@modelcontextprotocol/server`
- `McpSchema.Icon` → Type `Icon`; at run time `isSpecType.Icon(value)` or `await use(decode(specTypeSchemas.Icon)(value))` from `@modelcontextprotocol/server`
- `McpSchema.Implementation` → Type `Implementation`; at run time `isSpecType.Implementation(value)` or `await use(decode(specTypeSchemas.Implementation)(value))` from `@modelcontextprotocol/server`
- `McpSchema.ClientCapabilities` → Type `ClientCapabilities`; at run time `isSpecType.ClientCapabilities(value)` or `await use(decode(specTypeSchemas.ClientCapabilities)(value))` from `@modelcontextprotocol/server`
- `McpSchema.ServerCapabilities` → Type `ServerCapabilities`; at run time `isSpecType.ServerCapabilities(value)` or `await use(decode(specTypeSchemas.ServerCapabilities)(value))` from `@modelcontextprotocol/server`
- `McpSchema.McpErrorBase` → `ProtocolError` from `@modelcontextprotocol/server`: `{ code: number; message: string; data?: unknown }`
- `McpSchema.INVALID_REQUEST_ERROR_CODE` → `ProtocolErrorCode.InvalidRequest` from `@modelcontextprotocol/server`
- `McpSchema.METHOD_NOT_FOUND_ERROR_CODE` → `ProtocolErrorCode.MethodNotFound` from `@modelcontextprotocol/server`
- `McpSchema.INVALID_PARAMS_ERROR_CODE` → `ProtocolErrorCode.InvalidParams` from `@modelcontextprotocol/server`
- `McpSchema.INTERNAL_ERROR_CODE` → `ProtocolErrorCode.InternalError` from `@modelcontextprotocol/server`
- `McpSchema.PARSE_ERROR_CODE` → `ProtocolErrorCode.ParseError` from `@modelcontextprotocol/server`
- `McpSchema.UNSUPPORTED_PROTOCOL_VERSION_ERROR_CODE` → `ProtocolErrorCode.UnsupportedProtocolVersion` from `@modelcontextprotocol/server`
- `McpSchema.ParseError` → `new ProtocolError(ProtocolErrorCode.ParseError, 'message')`; on the receiving side `e instanceof ProtocolError && e.code === ProtocolErrorCode.ParseError`
- `McpSchema.InvalidRequest` → `new ProtocolError(ProtocolErrorCode.InvalidRequest, 'message')`; on the receiving side `e instanceof ProtocolError && e.code === ProtocolErrorCode.InvalidRequest`
- `McpSchema.MethodNotFound` → `new ProtocolError(ProtocolErrorCode.MethodNotFound, 'message')`; on the receiving side `e instanceof ProtocolError && e.code === ProtocolErrorCode.MethodNotFound`
- `McpSchema.InvalidParams` → `new ProtocolError(ProtocolErrorCode.InvalidParams, 'message')`; on the receiving side `e instanceof ProtocolError && e.code === ProtocolErrorCode.InvalidParams`
- `McpSchema.InternalError` → `new ProtocolError(ProtocolErrorCode.InternalError, 'message')`; on the receiving side `e instanceof ProtocolError && e.code === ProtocolErrorCode.InternalError`
- `McpSchema.McpError (const)` → Type `JSONRPCErrorResponse`; at run time `isJSONRPCErrorResponse(message)`
- `McpSchema.McpError (type)` → `ProtocolError` (class) or `JSONRPCErrorResponse['error']` (data)
- `McpSchema.InitializeResult` → Type `InitializeResult`; at run time `isSpecType.InitializeResult(value)` or `await use(decode(specTypeSchemas.InitializeResult)(value))` from `@modelcontextprotocol/server`
- `McpSchema.InitializedNotification` → Type `InitializedNotification`; at run time `isSpecType.InitializedNotification(value)` or `await use(decode(specTypeSchemas.InitializedNotification)(value))` from `@modelcontextprotocol/server`
- `McpSchema.CancelledNotification` → Type `CancelledNotification`; at run time `isSpecType.CancelledNotification(value)` or `await use(decode(specTypeSchemas.CancelledNotification)(value))` from `@modelcontextprotocol/server`
- `McpSchema.ProgressNotification` → Type `ProgressNotification`; at run time `isSpecType.ProgressNotification(value)` or `await use(decode(specTypeSchemas.ProgressNotification)(value))` from `@modelcontextprotocol/server`
- `McpSchema.Resource` → Type `Resource`; at run time `isSpecType.Resource(value)` or `await use(decode(specTypeSchemas.Resource)(value))` from `@modelcontextprotocol/server`
- `McpSchema.ResourceTemplate` → Type `ResourceTemplateType` (the name `ResourceTemplate` in `@modelcontextprotocol/server` is the registration helper class); at run time `isSpecType.ResourceTemplate(value)`
- `McpSchema.ResourceContents` → Type `ResourceContents`; at run time `isSpecType.ResourceContents(value)` or `await use(decode(specTypeSchemas.ResourceContents)(value))` from `@modelcontextprotocol/server`
- `McpSchema.TextResourceContents` → Type `TextResourceContents`; at run time `isSpecType.TextResourceContents(value)` or `await use(decode(specTypeSchemas.TextResourceContents)(value))` from `@modelcontextprotocol/server`
- `McpSchema.BlobResourceContents` → Type `BlobResourceContents`; at run time `isSpecType.BlobResourceContents(value)` or `await use(decode(specTypeSchemas.BlobResourceContents)(value))` from `@modelcontextprotocol/server`
- `McpSchema.ListResourcesResult` → Type `ListResourcesResult`; at run time `isSpecType.ListResourcesResult(value)` or `await use(decode(specTypeSchemas.ListResourcesResult)(value))` from `@modelcontextprotocol/server`
- `McpSchema.ListResourceTemplatesResult` → Type `ListResourceTemplatesResult`; at run time `isSpecType.ListResourceTemplatesResult(value)` or `await use(decode(specTypeSchemas.ListResourceTemplatesResult)(value))` from `@modelcontextprotocol/server`
- `McpSchema.ReadResourceResult` → Type `ReadResourceResult`; at run time `isSpecType.ReadResourceResult(value)` or `await use(decode(specTypeSchemas.ReadResourceResult)(value))` from `@modelcontextprotocol/server`
- `McpSchema.ResourceListChangedNotification` → Type `ResourceListChangedNotification`; at run time `isSpecType.ResourceListChangedNotification(value)` or `await use(decode(specTypeSchemas.ResourceListChangedNotification)(value))` from `@modelcontextprotocol/server`
- `McpSchema.ResourceUpdatedNotification` → Type `ResourceUpdatedNotification`; at run time `isSpecType.ResourceUpdatedNotification(value)` or `await use(decode(specTypeSchemas.ResourceUpdatedNotification)(value))` from `@modelcontextprotocol/server`
- `McpSchema.PromptArgument` → Type `PromptArgument`; at run time `isSpecType.PromptArgument(value)` or `await use(decode(specTypeSchemas.PromptArgument)(value))` from `@modelcontextprotocol/server`
- `McpSchema.Prompt` → Type `Prompt`; at run time `isSpecType.Prompt(value)` or `await use(decode(specTypeSchemas.Prompt)(value))` from `@modelcontextprotocol/server`
- `McpSchema.TextContent` → Type `TextContent`; at run time `isSpecType.TextContent(value)` or `await use(decode(specTypeSchemas.TextContent)(value))` from `@modelcontextprotocol/server`
- `McpSchema.ImageContent` → Type `ImageContent`; at run time `isSpecType.ImageContent(value)` or `await use(decode(specTypeSchemas.ImageContent)(value))` from `@modelcontextprotocol/server`
- `McpSchema.AudioContent` → Type `AudioContent`; at run time `isSpecType.AudioContent(value)` or `await use(decode(specTypeSchemas.AudioContent)(value))` from `@modelcontextprotocol/server`
- `McpSchema.EmbeddedResource` → Type `EmbeddedResource`; at run time `isSpecType.EmbeddedResource(value)` or `await use(decode(specTypeSchemas.EmbeddedResource)(value))` from `@modelcontextprotocol/server`
- `McpSchema.ResourceLink` → Type `ResourceLink`; at run time `isSpecType.ResourceLink(value)` or `await use(decode(specTypeSchemas.ResourceLink)(value))` from `@modelcontextprotocol/server`
- `McpSchema.ContentBlock (const)` → Type `ContentBlock`; at run time `isSpecType.ContentBlock(value)` or `await use(decode(specTypeSchemas.ContentBlock)(value))` from `@modelcontextprotocol/server`
- `McpSchema.ContentBlock (type)` → `import type { ContentBlock } from '@modelcontextprotocol/server'`
- `McpSchema.PromptMessage` → Type `PromptMessage`; at run time `isSpecType.PromptMessage(value)` or `await use(decode(specTypeSchemas.PromptMessage)(value))` from `@modelcontextprotocol/server`
- `McpSchema.ListPromptsResult` → Type `ListPromptsResult`; at run time `isSpecType.ListPromptsResult(value)` or `await use(decode(specTypeSchemas.ListPromptsResult)(value))` from `@modelcontextprotocol/server`
- `McpSchema.GetPromptResult` → Type `GetPromptResult`; at run time `isSpecType.GetPromptResult(value)` or `await use(decode(specTypeSchemas.GetPromptResult)(value))` from `@modelcontextprotocol/server`
- `McpSchema.PromptListChangedNotification` → Type `PromptListChangedNotification`; at run time `isSpecType.PromptListChangedNotification(value)` or `await use(decode(specTypeSchemas.PromptListChangedNotification)(value))` from `@modelcontextprotocol/server`
- `McpSchema.ToolAnnotations` → Type `ToolAnnotations`; at run time `isSpecType.ToolAnnotations(value)` or `await use(decode(specTypeSchemas.ToolAnnotations)(value))` from `@modelcontextprotocol/server`
- `McpSchema.ToolJson (type)` → `Tool['inputSchema']` from `@modelcontextprotocol/server`
- `McpSchema.ToolJson (const)` → `specTypeSchemas.Tool` validates the whole tool definition, including `inputSchema`
- `McpSchema.ToolOutputJson (type)` → `Tool['outputSchema']`
- `McpSchema.ToolOutputJson (const)` → `specTypeSchemas.Tool`
- `McpSchema.Tool` → Type `Tool`; at run time `isSpecType.Tool(value)` or `await use(decode(specTypeSchemas.Tool)(value))` from `@modelcontextprotocol/server`
- `McpSchema.ListToolsResult` → Type `ListToolsResult`; at run time `isSpecType.ListToolsResult(value)` or `await use(decode(specTypeSchemas.ListToolsResult)(value))` from `@modelcontextprotocol/server`
- `McpSchema.CallToolResult` → Type `CallToolResult`; at run time `isSpecType.CallToolResult(value)` or `await use(decode(specTypeSchemas.CallToolResult)(value))` from `@modelcontextprotocol/server`
- `McpSchema.ToolListChangedNotification` → Type `ToolListChangedNotification`; at run time `isSpecType.ToolListChangedNotification(value)` or `await use(decode(specTypeSchemas.ToolListChangedNotification)(value))` from `@modelcontextprotocol/server`
- `McpSchema.LoggingLevel (const)` → Type `LoggingLevel`; at run time `isSpecType.LoggingLevel(value)` or `await use(decode(specTypeSchemas.LoggingLevel)(value))` from `@modelcontextprotocol/server`
- `McpSchema.LoggingLevel (type)` → `import type { LoggingLevel } from '@modelcontextprotocol/server'`
- `McpSchema.LoggingMessageNotification` → Type `LoggingMessageNotification`; at run time `isSpecType.LoggingMessageNotification(value)` or `await use(decode(specTypeSchemas.LoggingMessageNotification)(value))` from `@modelcontextprotocol/server`
- `McpSchema.ToolUseContent` → Type `ToolUseContent`; at run time `isSpecType.ToolUseContent(value)` or `await use(decode(specTypeSchemas.ToolUseContent)(value))` from `@modelcontextprotocol/server`
- `McpSchema.ToolResultContent` → Type `ToolResultContent`; at run time `isSpecType.ToolResultContent(value)` or `await use(decode(specTypeSchemas.ToolResultContent)(value))` from `@modelcontextprotocol/server`
- `McpSchema.SamplingMessageContentBlock (const)` → Type `SamplingMessageContentBlock`; at run time `isSpecType.SamplingMessageContentBlock(value)` or `await use(decode(specTypeSchemas.SamplingMessageContentBlock)(value))` from `@modelcontextprotocol/server`
- `McpSchema.SamplingMessageContentBlock (type)` → `import type { SamplingMessageContentBlock } from '@modelcontextprotocol/server'`
- `McpSchema.SamplingMessage` → Type `SamplingMessage`; at run time `isSpecType.SamplingMessage(value)` or `await use(decode(specTypeSchemas.SamplingMessage)(value))` from `@modelcontextprotocol/server`
- `McpSchema.ToolChoice` → Type `ToolChoice`; at run time `isSpecType.ToolChoice(value)` or `await use(decode(specTypeSchemas.ToolChoice)(value))` from `@modelcontextprotocol/server`
- `McpSchema.ModelHint` → Type `ModelHint`; at run time `isSpecType.ModelHint(value)` or `await use(decode(specTypeSchemas.ModelHint)(value))` from `@modelcontextprotocol/server`
- `McpSchema.ModelPreferences` → Type `ModelPreferences`; at run time `isSpecType.ModelPreferences(value)` or `await use(decode(specTypeSchemas.ModelPreferences)(value))` from `@modelcontextprotocol/server`
- `McpSchema.CreateMessageResult` → Type `CreateMessageResult`; at run time `isSpecType.CreateMessageResult(value)` or `await use(decode(specTypeSchemas.CreateMessageResult)(value))` from `@modelcontextprotocol/server`
- `McpSchema.ResourceReference` → Type `ResourceTemplateReference`; at run time `isSpecType.ResourceTemplateReference(value)` or `decode(specTypeSchemas.ResourceTemplateReference)(value)`
- `McpSchema.PromptReference` → Type `PromptReference`; at run time `isSpecType.PromptReference(value)` or `await use(decode(specTypeSchemas.PromptReference)(value))` from `@modelcontextprotocol/server`
- `McpSchema.CompleteResult` → Type `CompleteResult`; at run time `isSpecType.CompleteResult(value)` or `await use(decode(specTypeSchemas.CompleteResult)(value))` from `@modelcontextprotocol/server`
- `McpSchema.Root` → Type `Root`; at run time `isSpecType.Root(value)` or `await use(decode(specTypeSchemas.Root)(value))` from `@modelcontextprotocol/server`
- `McpSchema.ListRootsResult` → Type `ListRootsResult`; at run time `isSpecType.ListRootsResult(value)` or `await use(decode(specTypeSchemas.ListRootsResult)(value))` from `@modelcontextprotocol/server`
- `McpSchema.RootsListChangedNotification` → Type `RootsListChangedNotification`; at run time `isSpecType.RootsListChangedNotification(value)` or `await use(decode(specTypeSchemas.RootsListChangedNotification)(value))` from `@modelcontextprotocol/server`
- `McpSchema.ElicitationString` → Type `StringSchema`; at run time `isSpecType.StringSchema(value)` or `decode(specTypeSchemas.StringSchema)(value)`
- `McpSchema.ElicitationNumber` → Type `NumberSchema`; at run time `isSpecType.NumberSchema(value)` or `decode(specTypeSchemas.NumberSchema)(value)`
- `McpSchema.ElicitationBoolean` → Type `BooleanSchema`; at run time `isSpecType.BooleanSchema(value)` or `decode(specTypeSchemas.BooleanSchema)(value)`
- `McpSchema.UntitledSingleSelectEnum` → Type `UntitledSingleSelectEnumSchema`; at run time `isSpecType.UntitledSingleSelectEnumSchema(value)` or `decode(specTypeSchemas.UntitledSingleSelectEnumSchema)(value)`
- `McpSchema.TitledSingleSelectEnum` → Type `TitledSingleSelectEnumSchema`; at run time `isSpecType.TitledSingleSelectEnumSchema(value)` or `decode(specTypeSchemas.TitledSingleSelectEnumSchema)(value)`
- `McpSchema.SingleSelectEnum (const)` → Type `SingleSelectEnumSchema`; at run time `isSpecType.SingleSelectEnumSchema(value)` or `decode(specTypeSchemas.SingleSelectEnumSchema)(value)`
- `McpSchema.SingleSelectEnum (type)` → `import type { SingleSelectEnumSchema } from '@modelcontextprotocol/server'`
- `McpSchema.UntitledMultiSelectEnum` → Type `UntitledMultiSelectEnumSchema`; at run time `isSpecType.UntitledMultiSelectEnumSchema(value)` or `decode(specTypeSchemas.UntitledMultiSelectEnumSchema)(value)`
- `McpSchema.TitledMultiSelectEnum` → Type `TitledMultiSelectEnumSchema`; at run time `isSpecType.TitledMultiSelectEnumSchema(value)` or `decode(specTypeSchemas.TitledMultiSelectEnumSchema)(value)`
- `McpSchema.MultiSelectEnum (const)` → Type `MultiSelectEnumSchema`; at run time `isSpecType.MultiSelectEnumSchema(value)` or `decode(specTypeSchemas.MultiSelectEnumSchema)(value)`
- `McpSchema.MultiSelectEnum (type)` → `import type { MultiSelectEnumSchema } from '@modelcontextprotocol/server'`
- `McpSchema.LegacyTitledEnum` → Type `LegacyTitledEnumSchema`; at run time `isSpecType.LegacyTitledEnumSchema(value)` or `decode(specTypeSchemas.LegacyTitledEnumSchema)(value)`
- `McpSchema.ElicitationEnum (const)` → Type `EnumSchema`; at run time `isSpecType.EnumSchema(value)` or `decode(specTypeSchemas.EnumSchema)(value)`
- `McpSchema.ElicitationEnum (type)` → `import type { EnumSchema } from '@modelcontextprotocol/server'`
- `McpSchema.PrimitiveSchemaDefinition (const)` → Type `PrimitiveSchemaDefinition`; at run time `isSpecType.PrimitiveSchemaDefinition(value)` or `await use(decode(specTypeSchemas.PrimitiveSchemaDefinition)(value))` from `@modelcontextprotocol/server`
- `McpSchema.PrimitiveSchemaDefinition (type)` → `import type { PrimitiveSchemaDefinition } from '@modelcontextprotocol/server'`
- `McpSchema.ElicitRequestFormParams` → Type `ElicitRequestFormParams`; at run time `isSpecType.ElicitRequestFormParams(value)` or `await use(decode(specTypeSchemas.ElicitRequestFormParams)(value))` from `@modelcontextprotocol/server`
- `McpSchema.ElicitRequestURLParams` → Type `ElicitRequestURLParams`; at run time `isSpecType.ElicitRequestURLParams(value)` or `await use(decode(specTypeSchemas.ElicitRequestURLParams)(value))` from `@modelcontextprotocol/server`
- `McpSchema.ElicitRequestParams (const)` → Type `ElicitRequestParams`; at run time `isSpecType.ElicitRequestParams(value)` or `await use(decode(specTypeSchemas.ElicitRequestParams)(value))` from `@modelcontextprotocol/server`
- `McpSchema.ElicitRequestParams (type)` → `import type { ElicitRequestParams } from '@modelcontextprotocol/server'`
- `McpSchema.ElicitAcceptResult` → `Extract<ElicitResult, { action: 'accept' }>`; in code `if (answer.action === 'accept') use(answer.content)`
- `McpSchema.ElicitDeclineResult` → `answer.action === 'decline' || answer.action === 'cancel'`
- `McpSchema.ElicitResult (const)` → Type `ElicitResult`; at run time `isSpecType.ElicitResult(value)` or `await use(decode(specTypeSchemas.ElicitResult)(value))` from `@modelcontextprotocol/server`
- `McpSchema.ElicitResult (type)` → `import type { ElicitResult } from '@modelcontextprotocol/server'`
- `McpSchema.McpInputRequest (const)` → Type `InputRequest`; build with `inputRequired(…)` from `@modelcontextprotocol/server`
- `McpSchema.McpInputRequest (type)` → `import type { InputRequest } from '@modelcontextprotocol/server'`
- `McpSchema.McpInputResponse` → `import type { InputResponse } from '@modelcontextprotocol/server'`
- `McpSchema.InputRequired` → Type `InputRequiredResult`; check with `isInputRequiredResult(result)`
- `McpSchema.ElicitationCompleteNotification` → Type `ElicitationCompleteNotification`; at run time `isSpecType.ElicitationCompleteNotification(value)` or `await use(decode(specTypeSchemas.ElicitationCompleteNotification)(value))` from `@modelcontextprotocol/server`
- `McpSchema.RequestEncoded` → `import type { JSONRPCRequest } from '@modelcontextprotocol/server'`
- `McpSchema.NotificationEncoded` → `import type { JSONRPCNotification } from '@modelcontextprotocol/server'`
- `McpSchema.SuccessEncoded` → `import type { JSONRPCResultResponse } from '@modelcontextprotocol/server'`
- `McpSchema.FailureEncoded` → `import type { JSONRPCErrorResponse } from '@modelcontextprotocol/server'`
- `McpSchema.ClientRequestEncoded` → `import type { ClientRequest } from '@modelcontextprotocol/server'`
- `McpSchema.ClientNotificationEncoded` → `import type { ClientNotification } from '@modelcontextprotocol/server'`
- `McpSchema.ClientSuccessEncoded` → `import type { ClientResult } from '@modelcontextprotocol/server'`
- `McpSchema.ClientFailureEncoded` → `import type { JSONRPCErrorResponse } from '@modelcontextprotocol/server'`
- `McpSchema.ServerRequestEncoded` → `import type { ServerRequest } from '@modelcontextprotocol/server'`
- `McpSchema.ServerNotificationEncoded` → `import type { ServerNotification } from '@modelcontextprotocol/server'`
- `McpSchema.ServerSuccessEncoded` → `import type { ServerResult } from '@modelcontextprotocol/server'`
- `McpSchema.ServerFailureEncoded` → `import type { JSONRPCErrorResponse } from '@modelcontextprotocol/server'`
- `McpSchema.ServerResultEncoded` → `import type { JSONRPCResponse } from '@modelcontextprotocol/server'`
- `McpSchema.FromClientEncoded` → `import type { JSONRPCMessage } from '@modelcontextprotocol/server'`
- `McpSchema.FromServerEncoded` → `import type { JSONRPCMessage } from '@modelcontextprotocol/server'`

**The concept is gone; write this instead** (`not-needed`, 12)

- `McpSchema.optionalWithDefault (interface)` → Nothing to write
- `McpSchema.optionalWithDefault (const)` → `z.prefault(z.number(), 10)` in your own schemas
- `McpSchema.optional` → `z.optional(z.string())` in your own schemas
- `McpSchema.HEADER_MISMATCH_ERROR_CODE` → Nothing to write; the SDK's HTTP handler checks protocol headers and answers the mismatch itself
- `McpSchema.McpServerClientMiddleware` → Nothing to write; `ctx` is passed to every callback
- `McpSchema.ClientRequestRpcs` → Nothing to write; the method table lives inside the SDK's `Client` and `McpServer` classes
- `McpSchema.ClientNotificationRpcs` → Nothing to write; the method table lives inside the SDK's `Client` and `McpServer` classes
- `McpSchema.ClientRpcs` → Nothing to write; the method table lives inside the SDK's `Client` and `McpServer` classes
- `McpSchema.ServerRequestRpcs` → Nothing to write; the method table lives inside the SDK's `Client` and `McpServer` classes
- `McpSchema.ServerNotificationRpcs` → Nothing to write; the method table lives inside the SDK's `Client` and `McpServer` classes
- `McpSchema.isParam` → Nothing to write; template variables are the `{name}` segments of the URI template string
- `McpSchema.Param` → Nothing to write; the callback receives `variables: Record<string, string | string[]>`; validate with `decode(z.object({ id: z.string() }))(variables)` if needed

**Done by a recipe over the library you already picked** (`out-of-scope`, recipe (Q-P3-18), 25)

- `McpSchema.Ping` → `await client.ping()`; request type `PingRequest`
- `McpSchema.Initialize` → `await client.connect(transport)  // sends initialize and waits for the result`; request type `InitializeRequest`
- `McpSchema.ListResources` → `const { resources, nextCursor } = await client.listResources({ cursor })`; request type `ListResourcesRequest`
- `McpSchema.ListResourceTemplates` → `const { resourceTemplates } = await client.listResourceTemplates()`; request type `ListResourceTemplatesRequest`
- `McpSchema.ReadResource` → `const { contents } = await client.readResource({ uri: 'invoice://42' })`; request type `ReadResourceRequest`
- `McpSchema.Subscribe` → `await client.subscribeResource({ uri })`; request type `SubscribeRequest`
- `McpSchema.Unsubscribe` → `await client.unsubscribeResource({ uri })`; request type `UnsubscribeRequest`
- `McpSchema.SkillResource` → `import type { SkillResourceEntry } from '@modelcontextprotocol/server/ext/skills'`
- `McpSchema.SkillFrontmatter (const)` → Type `SkillFrontmatter` from `@modelcontextprotocol/server/ext/skills`; to validate your own files see the recipe in `ai/Skill`
- `McpSchema.SkillFrontmatter (type)` → `import type { SkillFrontmatter } from '@modelcontextprotocol/server/ext/skills'`
- `McpSchema.Skill` → `import type { Skill } from '@modelcontextprotocol/server/ext/skills'`; build one from a file map with `await skillEntry('skills/invoice-review', files)`
- `McpSchema.ListPrompts` → `const { prompts } = await client.listPrompts()`; request type `ListPromptsRequest`
- `McpSchema.GetPrompt` → `const { messages } = await client.getPrompt({ name: 'summarise', arguments: { id: '42' } })`; request type `GetPromptRequest`
- `McpSchema.ListTools` → `const { tools } = await client.listTools()`; request type `ListToolsRequest`
- `McpSchema.CallTool` → `const result = await client.callTool({ name: 'get_invoice', arguments: { id: '42' } }, { signal })`; request type `CallToolRequest`
- `McpSchema.SetLevel` → `await client.setLoggingLevel('info')`; request type `SetLevelRequest`
- `McpSchema.CreateMessage` → `const reply = await ctx.mcpReq.requestSampling({ messages, maxTokens: 500 })  // server asks the client's model`; request type `CreateMessageRequest`
- `McpSchema.Complete` → `const { completion } = await client.complete({ ref: { type: 'ref/prompt', name: 'summarise' }, argument: { name: 'id', value: '4' } })`; request type `CompleteRequest`
- `McpSchema.ListRoots` → `const { roots } = await ctx.mcpReq.send({ method: 'roots/list' })  // server asks the client`; request type `ListRootsRequest`
- `McpSchema.Elicit` → `const answer = await ctx.mcpReq.elicitInput({ message: 'Which account?', requestedSchema })  // server asks the user through the client`; request type `ElicitRequest`
- `McpSchema.McpReverseClient` → `ctx.mcpReq` in any handler: `elicitInput(params)`, `requestSampling(params)`, `send({ method, params })`, `notify(notification)`, `log(level, data)`
- `McpSchema.McpRequestContext` → `ctx: ServerContext` in a callback (`ctx.mcpReq.id`, `ctx.mcpReq.signal`, `ctx.sessionId`, `ctx.http?.authInfo`); per HTTP request, the factory argument: `createMcpHandler((reqCtx) => buildServer(depsFor(reqCtx)))`
- `McpSchema.McpServerClient` → `server.server.getClientCapabilities()`, `server.server.getClientVersion()`, plus `ctx.mcpReq` for requests to the client
- `McpSchema.param` → `new ResourceTemplate('invoice://{id}', { list: undefined, complete: { id: (value) => ids.filter((i) => i.startsWith(value)) } })`
- `McpSchema.EnabledWhen` → `const reg = server.registerTool(…); if (!caps?.elicitation) reg.disable()`, or build the server per request and register only what this client may see

**Provided by `@better-effect/core`** (`core`, 2)

- `McpSchema.ElicitationDeclined` → `class ElicitationDeclined extends NamedError('ElicitationDeclined')<{ action: 'decline' | 'cancel' }> {}`, raised by your op: `if (answer.action !== 'accept') return fail(new ElicitationDeclined({ action: answer.action }))`
- `McpSchema.McpReverseOperationUnsupported` → `class ClientCannotElicit extends NamedError('ClientCannotElicit') {}`, raised after `server.server.getClientCapabilities()?.elicitation === undefined`

**Proposed addition** (`new-in-be`, 1)

- `McpSchema.McpReverseOperationError` → `toMcpFailure(cause)` on the rejected `ctx.mcpReq.elicitInput(…)` / `requestSampling(…)` promise: `airlock({ classify: toMcpFailure })(() => ctx.mcpReq.elicitInput(params))`

## Use these instead

`McpSchema`: 178 exports restating the MCP spec. The spec's authors publish it as a package.

- [@modelcontextprotocol/server](https://www.npmjs.com/package/@modelcontextprotocol/server): the official MCP server SDK (v2 line): `McpServer`, `registerTool` / `registerResource` / `registerPrompt`, `createMcpHandler` (fetch), `serveStdio`, every protocol type and `specTypeSchemas`. Fits because: handlers are async functions with `ctx.mcpReq.signal`; tool inputs are Standard Schemas with JSON Schema; the HTTP handler is `(Request) => Promise<Response>`, so it mounts on Hono, Workers or `node:http`
- [@modelcontextprotocol/client](https://www.npmjs.com/package/@modelcontextprotocol/client): the official MCP client SDK (v2 line): `Client`, Streamable HTTP and stdio transports, OAuth helpers. Fits because: Promise API with `{ signal }` on every request; lift with `airlock`
- [@modelcontextprotocol/sdk](https://www.npmjs.com/package/@modelcontextprotocol/sdk): the v1 single-package SDK, now the maintenance line (spec up to 2025-11-25). Fits because: same concepts under `@modelcontextprotocol/sdk/server/mcp.js`; choose it only if a dependency pins v1 (Q-C07-02)

## Notes and gaps

- Not rule-covered: the 178 exports do not all map the same way, so each has its own row. The mapping was generated from a table and checked against the export list of `@modelcontextprotocol/server@2.4.0` (snapshot in `gen/C07/sdk-names.json`): same-name spec types (the majority), request classes that become method calls (16), renamed types (19, for example `JsonRpcRequest` → `JSONRPCRequest`, `ElicitationString` → `StringSchema`), error codes and classes that become `ProtocolErrorCode` and `ProtocolError`, RPC-group plumbing that disappears, and three app-declared failures.
- Run-time validation: `specTypeSchemas` is a record of Standard Schemas keyed by spec type name (173 entries in 2.4.0), so `decode(specTypeSchemas.CallToolResult)(value)` works with `@better-effect/schema` unchanged. Most code never needs it; the SDK validates messages itself.
- Protocol revisions: upstream implements several revisions behind recipes (`ai/McpProtocol`). With the SDK, the revision is negotiated for you; the types you import describe the SDK's current revision.
- Name clash to remember: in the server package `ResourceTemplate` is the registration helper class and the spec type is `ResourceTemplateType`.
- Open (package and SDK line): Q-C07-02 (user-owned, package-or-recipe): does MCP get the MCP recipes (`airlocks/mcp-client.ts`, `airlocks/mcp-server.ts`) (N-C07-06: `toMCPTool` for server callbacks, `toMcpFailure` for client calls), or is it a recipe over the official SDK? Second half of the question: which SDK line. `@modelcontextprotocol/sdk` 1.x (MIT) is now the maintenance line and stops at spec 2025-11-25; the current line is the split v2 packages `@modelcontextprotocol/server` and `@modelcontextprotocol/client` (Apache-2.0, spec 2026-07-28, Standard Schema tool inputs). This file set assumes the recipe and the v2 packages

---
<!-- file: api/packages/effect/ai/McpServer.md -->

# packages/effect/ai/McpServer → better-effect

Upstream purpose: An MCP server built on upstream's RPC package: a service that stores registered tools, resources, resource templates, prompts and skills and serves them over stdio or Streamable HTTP (shared or request-scoped), across several protocol revisions. Registration functions take a toolkit, or an effect that produces resource contents or prompt messages, with URI-template parameters and completions typed from schemas. It also has middleware around tool calls and reads, per-request visibility filtering, client cache hints, elicitation of structured input from the client and access to the client's capabilities.

Module disposition: out-of-scope (recipe: airlocks/mcp-server.ts; Q-P3-18 open: disposition word) → the MCP recipes (`airlocks/mcp-client.ts`, `airlocks/mcp-server.ts`) (proposed, N-C07-06) over the official SDK: `new McpServer(info)`, `server.registerTool(name, config, toMCPTool(op, { deps, failures }))`, `registerResource`, `registerPrompt`; served with `createMcpHandler(factory).fetch` (any fetch runtime) or `serveStdio(factory)`. Package or recipe, and SDK line, are Q-C07-02

Package fate: see package summary (`ai/index`): the `effect/unstable/ai` subpath becomes the AI recipe (`airlocks/ai.ts`) over the Vercel AI SDK (proposed, N-C07-01) and the MCP recipes (`airlocks/mcp-client.ts`, `airlocks/mcp-server.ts`) over the official MCP SDK (proposed, N-C07-06); AG-UI, tokenizers and agent frameworks are out of scope. There is no `@better-effect/ai` (DL-05)

## Exports (40)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `McpRequest` | interface | `not-needed` | Nothing to write; per-request values are arguments: `ctx` in the callback, or deps built per request in the factory: `createMcpHandler((reqCtx) => buildServer(depsFor(reqCtx)))` | Upstream marks request-scoped services in the type of a registration. Here request scope is where you build the deps |
| `McpRequest` | namespace | `not-needed` | Nothing to write | No namespaces (C-09 erasable syntax) |
| `MiddlewareSuccess` | interface | `not-needed` | `CallToolResult` / `ReadResourceResult`: a wrapper sees the real result | Opaque result type of upstream middleware |
| `MiddlewareMethod` | type | `not-needed` | Nothing to write; you wrap the callbacks you choose | Method filter of upstream middleware |
| `MiddlewareOptions` | interface | `not-needed` | The callback arguments: `(input, ctx)` with `ctx.mcpReq.method`, `ctx.mcpReq.id`, `ctx.http?.authInfo` | Request metadata is on `ctx` |
| `Middleware` | interface | `not-needed` | `type Wrap = <F extends (...args: never[]) => Promise<unknown>>(callback: F) => F` | A function from callback to callback |
| `middleware` | const | `platform` | `const audited = <I>(cb: (input: I, ctx: ServerContext) => Promise<CallToolResult>) => async (input: I, ctx: ServerContext) => { const r = await cb(input, ctx); audit(ctx.mcpReq.method, r.isError === true); return r; }` then `registerTool(name, config, audited(toMCPTool(…)))` | Function composition. Cross-cutting behaviour that belongs to the op (tracing, retry, timeout) wraps the op instead: `toMCPTool((i) => withSpan('get_invoice', getInvoice(i.id)), …)`. HTTP-level concerns go in the web framework's middleware |
| `middleware` | namespace | `not-needed` | Nothing to write | No namespaces |
| `visibility` | const | `out-of-scope` | Per request: `createMcpHandler((reqCtx) => buildServer(deps, { admin: isAdmin(reqCtx) }))` and register only what this caller may see; on a long-lived server: `registration.disable()` / `enable()` | Visibility is which tools you register for this request. Authentication for it: `requireBearerAuth` / `verifyBearerToken` from the SDK, or the framework's auth middleware; recipe: airlocks/mcp-server.ts (Q-P3-18 open: disposition word) |
| `visibility` | namespace | `not-needed` | Nothing to write | No namespaces |
| `McpServer` | class | `out-of-scope` | `const server = new McpServer({ name: 'billing', version: '1.0.0' }, { instructions: 'Tools for invoices' })` | The SDK's server class. Build it in a function of `deps` so tests and transports share the definition; recipe: airlocks/mcp-server.ts (Q-P3-18 open: disposition word) |
| `CacheHint` | interface | `out-of-scope` | `import type { CacheHint, CacheScope } from '@modelcontextprotocol/server'` | SDK types for the newer revision's client cache hints; where a hint is attached is described in the SDK's documentation; recipe: airlocks/mcp-server.ts (Q-P3-18 open: disposition word) |
| `CacheHints` | interface | `out-of-scope` | `CacheHint` per result kind, as above | Same; recipe: airlocks/mcp-server.ts (Q-P3-18 open: disposition word) |
| `run` | const | `out-of-scope` | `await server.connect(transport)` | Connect a server to any transport; `await server.close()` to stop; recipe: airlocks/mcp-server.ts (Q-P3-18 open: disposition word) |
| `ProvidedServices` | type | `not-needed` | Nothing to write | Type-level bookkeeping for which services a registration needs. An op declares its deps (DL-02) and `toMCPTool` receives them |
| `layer` | const | `out-of-scope` | `await server.connect(transport)` inside a `resource(…)` so it closes with the scope: `await using _ = await use(resource(() => server.connect(t).then(() => server), (s) => s.close()))` | No layers; lifetime is `await using` (CC-05 Resources); recipe: airlocks/mcp-server.ts (Q-P3-18 open: disposition word) |
| `layerStdio` | const | `out-of-scope` | `serveStdio(() => buildServer(deps))` from `@modelcontextprotocol/server/stdio` | Logs must go to stderr in a stdio server; stdout is the protocol channel; recipe: airlocks/mcp-server.ts (Q-P3-18 open: disposition word) |
| `layerHttp` | const | `out-of-scope` | `const mcp = createMcpHandler(() => buildServer(deps)); app.all('/mcp', (c) => mcp.fetch(c.req.raw))` | Streamable HTTP as a fetch handler: Hono, Workers, Deno, Bun, or `node:http` through a recipe. Upstream registers on its own HTTP router; C22 decided there is no `@better-effect/http`; recipe: airlocks/mcp-server.ts (Q-P3-18 open: disposition word) |
| `layerHttpRequestScoped` | const | `out-of-scope` | `createMcpHandler((reqCtx) => buildServer(depsFor(reqCtx)))`: the factory runs per request and receives the request context | Request scope is the factory call; recipe: airlocks/mcp-server.ts (Q-P3-18 open: disposition word) |
| `ToolkitRequirements` | type | `not-needed` | Nothing to write | Type-level bookkeeping for which services a registration needs. An op declares its deps (DL-02) and `toMCPTool` receives them |
| `registerToolkit` | const | `new-in-be` | `server.registerTool('get_invoice', { description, inputSchema, annotations }, toMCPTool(({ id }) => getInvoice(id), { deps, failures: { InvoiceNotFound: (e) => 'No invoice ' + e.id } }))`, once per tool | N-C07-06 the MCP recipes (`airlocks/mcp-client.ts`, `airlocks/mcp-server.ts`): `toMCPTool(op, { deps, failures })` returns the callback for `McpServer.registerTool`; `toMcpFailure(cause)` classifies client-side errors into flat `NamedError` failures. Today without the helper: `async ({ id }, ctx) => { const r = await run(getInvoice(id), deps, { signal: ctx.mcpReq.signal }); return r.kind === 'ok' ? { content: [{ type: 'text', text: JSON.stringify(r.value) }] } : { content: [{ type: 'text', text: r.error.name }], isError: true } }` |
| `toolkit` | const | `out-of-scope` | The same `server.registerTool(…)` calls inside `buildServer(deps)` | Layer form of `registerToolkit`; there is one form here; recipe: airlocks/mcp-server.ts (Q-P3-18 open: disposition word) |
| `ValidateCompletions` | type | `not-needed` | Nothing to write; `complete` is a record keyed by template variable | Type-level check |
| `CompletionServices` | type | `not-needed` | Nothing to write | Type-level bookkeeping for which services a registration needs. An op declares its deps (DL-02) and `toMCPTool` receives them |
| `ResourceCompletions` | type | `out-of-scope` | `new ResourceTemplate('invoice://{id}', { list: undefined, complete: { id: async (value) => (await searchIds(value)).slice(0, 20) } })` | Completion callbacks per variable; for prompt arguments wrap the argument schema with `completable(schema, complete)`; recipe: airlocks/mcp-server.ts (Q-P3-18 open: disposition word) |
| `ResourceRequirements` | type | `not-needed` | Nothing to write | Type-level bookkeeping for which services a registration needs. An op declares its deps (DL-02) and `toMCPTool` receives them |
| `ResourceTemplateRequirements` | type | `not-needed` | Nothing to write | Type-level bookkeeping for which services a registration needs. An op declares its deps (DL-02) and `toMCPTool` receives them |
| `PromptRequirements` | type | `not-needed` | Nothing to write | Type-level bookkeeping for which services a registration needs. An op declares its deps (DL-02) and `toMCPTool` receives them |
| `registerResource` | const | `out-of-scope` | `server.registerResource('invoice', new ResourceTemplate('invoice://{id}', { list: undefined }), { title: 'Invoice', mimeType: 'application/json' }, async (uri, { id }, ctx) => ({ contents: [{ uri: uri.href, text: JSON.stringify(unwrap(await run(getInvoice(String(id)), deps, { signal: ctx.mcpReq.signal }))) }] }))` | Fixed URIs take a string instead of a template. A typed failure of the op should become `throw new ProtocolError(ProtocolErrorCode.ResourceNotFound, …)`; a `mcpResource` helper would do that mapping and is part of Q-C07-02's scope; recipe: airlocks/mcp-server.ts (Q-P3-18 open: disposition word) |
| `resource` | const | `out-of-scope` | The same `server.registerResource(…)` call inside `buildServer(deps)` | Layer form; recipe: airlocks/mcp-server.ts (Q-P3-18 open: disposition word) |
| `SkillFile` | type | `out-of-scope` | `string \| Uint8Array` values in a file map: `{ 'SKILL.md': text, 'scripts/check.ts': code }` | The SDK's skills extension takes a `Record<string, string \| Uint8Array>`; recipe: airlocks/mcp-server.ts (Q-P3-18 open: disposition word) |
| `SkillOptions` | interface | `out-of-scope` | Options of `skillEntry(skillPath, files, { baseUri })` from `@modelcontextprotocol/server/ext/skills` | Extension API; recipe: airlocks/mcp-server.ts (Q-P3-18 open: disposition word) |
| `SkillRegistration` | type | `out-of-scope` | The file map plus its path, as above | Extension API; recipe: airlocks/mcp-server.ts (Q-P3-18 open: disposition word) |
| `registerSkill` | const | `out-of-scope` | `const entry = await skillEntry('skills/invoice-review', files)` and the `SkillsExtension` from `@modelcontextprotocol/server/ext/skills` to serve it | The Skills extension (upstream cites SEP-2640) ships in the SDK under `ext/skills`; follow its documentation for the registration call; recipe: airlocks/mcp-server.ts (Q-P3-18 open: disposition word) |
| `skill` | const | `out-of-scope` | The same, inside `buildServer(deps)` | Layer form; recipe: airlocks/mcp-server.ts (Q-P3-18 open: disposition word) |
| `registerPrompt` | const | `out-of-scope` | `server.registerPrompt('summarise', { description: 'Summarise an invoice', argsSchema: toStandardJsonSchema(z.object({ id: z.string() })) }, async ({ id }) => ({ messages: [{ role: 'user', content: { type: 'text', text: 'Summarise invoice ' + id } }] }))` | The callback may run an op with `unwrap(await run(op, deps, { signal: ctx.mcpReq.signal }))`; recipe: airlocks/mcp-server.ts (Q-P3-18 open: disposition word) |
| `prompt` | const | `out-of-scope` | The same `server.registerPrompt(…)` call inside `buildServer(deps)` | Layer form; recipe: airlocks/mcp-server.ts (Q-P3-18 open: disposition word) |
| `elicit` | const | `out-of-scope` | `const answer = await ctx.mcpReq.elicitInput({ message: 'Which account?', requestedSchema: toStandardJsonSchema(Account) }); if (answer.action !== 'accept') return fail(new ElicitationDeclined({ action: answer.action })); const account = await use(decode(Account)(answer.content))` | The SDK accepts a Standard Schema for `requestedSchema`. Inside an op the `ctx` is passed in as an argument or a dep; recipe: airlocks/mcp-server.ts (Q-P3-18 open: disposition word) |
| `clientCapabilities` | const | `out-of-scope` | `server.server.getClientCapabilities()` | On the low-level server object; recipe: airlocks/mcp-server.ts (Q-P3-18 open: disposition word) |
| `decodeNameHeader` | const | `not-needed` | Nothing to write; the SDK's HTTP handler reads protocol headers | Transport detail |

## You already have this

An MCP server implemented on a house RPC framework, which then needs protocol recipes to stop looking like the house RPC framework.

**The platform already does it** (`platform`, 1)

- `McpServer.middleware (const)` → `const audited = <I>(cb: (input: I, ctx: ServerContext) => Promise<CallToolResult>) => async (input: I, ctx: ServerContext) => { const r = await cb(input, ctx); audit(ctx.mcpReq.method, r.isError === true); return r; }` then `registerTool(name, config, audited(toMCPTool(…)))`

**The concept is gone; write this instead** (`not-needed`, 16)

- `McpServer.McpRequest (interface)` → Nothing to write; per-request values are arguments: `ctx` in the callback, or deps built per request in the factory: `createMcpHandler((reqCtx) => buildServer(depsFor(reqCtx)))`
- `McpServer.McpRequest (namespace)` → Nothing to write
- `McpServer.MiddlewareSuccess` → `CallToolResult` / `ReadResourceResult`: a wrapper sees the real result
- `McpServer.MiddlewareMethod` → Nothing to write; you wrap the callbacks you choose
- `McpServer.MiddlewareOptions` → The callback arguments: `(input, ctx)` with `ctx.mcpReq.method`, `ctx.mcpReq.id`, `ctx.http?.authInfo`
- `McpServer.Middleware` → `type Wrap = <F extends (...args: never[]) => Promise<unknown>>(callback: F) => F`
- `McpServer.middleware (namespace)` → Nothing to write
- `McpServer.visibility (namespace)` → Nothing to write
- `McpServer.ProvidedServices` → Nothing to write
- `McpServer.ToolkitRequirements` → Nothing to write
- `McpServer.ValidateCompletions` → Nothing to write; `complete` is a record keyed by template variable
- `McpServer.CompletionServices` → Nothing to write
- `McpServer.ResourceRequirements` → Nothing to write
- `McpServer.ResourceTemplateRequirements` → Nothing to write
- `McpServer.PromptRequirements` → Nothing to write
- `McpServer.decodeNameHeader` → Nothing to write; the SDK's HTTP handler reads protocol headers

**Done by a recipe over the library you already picked** (`out-of-scope`, recipe (Q-P3-18), 22)

- `McpServer.visibility (const)` → Per request: `createMcpHandler((reqCtx) => buildServer(deps, { admin: isAdmin(reqCtx) }))` and register only what this caller may see; on a long-lived server: `registration.disable()` / `enable()`
- `McpServer.McpServer` → `const server = new McpServer({ name: 'billing', version: '1.0.0' }, { instructions: 'Tools for invoices' })`
- `McpServer.CacheHint` → `import type { CacheHint, CacheScope } from '@modelcontextprotocol/server'`
- `McpServer.CacheHints` → `CacheHint` per result kind, as above
- `McpServer.run` → `await server.connect(transport)`
- `McpServer.layer` → `await server.connect(transport)` inside a `resource(…)` so it closes with the scope: `await using _ = await use(resource(() => server.connect(t).then(() => server), (s) => s.close()))`
- `McpServer.layerStdio` → `serveStdio(() => buildServer(deps))` from `@modelcontextprotocol/server/stdio`
- `McpServer.layerHttp` → `const mcp = createMcpHandler(() => buildServer(deps)); app.all('/mcp', (c) => mcp.fetch(c.req.raw))`
- `McpServer.layerHttpRequestScoped` → `createMcpHandler((reqCtx) => buildServer(depsFor(reqCtx)))`: the factory runs per request and receives the request context
- `McpServer.toolkit` → The same `server.registerTool(…)` calls inside `buildServer(deps)`
- `McpServer.ResourceCompletions` → `new ResourceTemplate('invoice://{id}', { list: undefined, complete: { id: async (value) => (await searchIds(value)).slice(0, 20) } })`
- `McpServer.registerResource` → `server.registerResource('invoice', new ResourceTemplate('invoice://{id}', { list: undefined }), { title: 'Invoice', mimeType: 'application/json' }, async (uri, { id }, ctx) => ({ contents: [{ uri: uri.href, text: JSON.stringify(unwrap(await run(getInvoice(String(id)), deps, { signal: ctx.mcpReq.signal }))) }] }))`
- `McpServer.resource` → The same `server.registerResource(…)` call inside `buildServer(deps)`
- `McpServer.SkillFile` → `string | Uint8Array` values in a file map: `{ 'SKILL.md': text, 'scripts/check.ts': code }`
- `McpServer.SkillOptions` → Options of `skillEntry(skillPath, files, { baseUri })` from `@modelcontextprotocol/server/ext/skills`
- `McpServer.SkillRegistration` → The file map plus its path, as above
- `McpServer.registerSkill` → `const entry = await skillEntry('skills/invoice-review', files)` and the `SkillsExtension` from `@modelcontextprotocol/server/ext/skills` to serve it
- `McpServer.skill` → The same, inside `buildServer(deps)`
- `McpServer.registerPrompt` → `server.registerPrompt('summarise', { description: 'Summarise an invoice', argsSchema: toStandardJsonSchema(z.object({ id: z.string() })) }, async ({ id }) => ({ messages: [{ role: 'user', content: { type: 'text', text: 'Summarise invoice ' + id } }] }))`
- `McpServer.prompt` → The same `server.registerPrompt(…)` call inside `buildServer(deps)`
- `McpServer.elicit` → `const answer = await ctx.mcpReq.elicitInput({ message: 'Which account?', requestedSchema: toStandardJsonSchema(Account) }); if (answer.action !== 'accept') return fail(new ElicitationDeclined({ action: answer.action })); const account = await use(decode(Account)(answer.content))`
- `McpServer.clientCapabilities` → `server.server.getClientCapabilities()`

**Proposed addition** (`new-in-be`, 1)

- `McpServer.registerToolkit` → `server.registerTool('get_invoice', { description, inputSchema, annotations }, toMCPTool(({ id }) => getInvoice(id), { deps, failures: { InvoiceNotFound: (e) => 'No invoice ' + e.id } }))`, once per tool

## Use these instead

`McpServer`: a protocol server. The protocol has an official one; ops plug into its callbacks.

- [@modelcontextprotocol/server](https://www.npmjs.com/package/@modelcontextprotocol/server): the official MCP server SDK (v2 line): `McpServer`, `registerTool` / `registerResource` / `registerPrompt`, `createMcpHandler` (fetch), `serveStdio`, every protocol type and `specTypeSchemas`. Fits because: handlers are async functions with `ctx.mcpReq.signal`; tool inputs are Standard Schemas with JSON Schema; the HTTP handler is `(Request) => Promise<Response>`, so it mounts on Hono, Workers or `node:http`
- [hono](https://www.npmjs.com/package/hono): mount the fetch handler: `app.all('/mcp', (c) => mcp.fetch(c.req.raw))`. Fits because: the handler is `(Request) => Promise<Response>`; Hono is already a G2 recipe target
- [@valibot/to-json-schema](https://www.npmjs.com/package/@valibot/to-json-schema): `toStandardJsonSchema(schema)` for tool inputs and prompt arguments written in valibot. Fits because: the server accepts Standard Schemas that carry JSON Schema; verified end to end

### Sketch: `toMCPTool` (N-C07-06, server side)

Type-checked against `@modelcontextprotocol/server@2.4.0`; the round trip (list, call, typed failure, defect) was run over `InMemoryTransport`.

```ts reference
import { run, settle } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { McpServer } from '@modelcontextprotocol/server';
import type { CallToolResult, ServerContext } from '@modelcontextprotocol/server';

export const toMCPTool = <I, A, E extends { name: string }, R>(
  makeOp: (input: I) => Op<A, E, R>,
  wiring: { deps: R; failures: { [K in E['name']]: (e: Extract<E, { name: K }>) => string }; onDefect?: (cause: unknown) => void },
) =>
  async (input: I, ctx: ServerContext): Promise<CallToolResult> => {
    const text = (t: string, isError = false): CallToolResult => ({ content: [{ type: 'text', text: t }], isError });
    const r = await run(settle(makeOp(input)), wiring.deps, { signal: ctx.mcpReq.signal });
    if (r.kind !== 'ok') return text('Internal error', true);
    const outcome = r.value; // settle: { kind: 'ok' | 'failure' | 'defect' | 'aborted' } (payload field names assumed)
    if (outcome.kind === 'ok') return text(JSON.stringify(outcome.value));
    if (outcome.kind === 'failure') return text((wiring.failures[outcome.error.name as E['name']] as (e: E) => string)(outcome.error), true);
    if (outcome.kind === 'aborted') return text('Cancelled', true);
    wiring.onDefect?.(outcome.cause); // never the defect's own message
    return text('Internal error', true);
  };

export const buildServer = (deps: { db: Db }) => {
  const server = new McpServer({ name: 'billing', version: '1.0.0' });
  server.registerTool(
    'get_invoice',
    { description: 'Look up one invoice by id', inputSchema: toStandardJsonSchema(z.object({ id: z.string() })), annotations: { readOnlyHint: true } },
    toMCPTool(({ id }: { id: string }) => getInvoice(id), { deps, failures: { InvoiceNotFound: (e) => `No invoice ${e.id}` } }),
  );
  return server;
};

// HTTP on any fetch runtime, with deps built once per warm container (RT-04)
const wired = wire({ db: () => connect(config.databaseUrl) }, { onBuildFailure: 'keep' });
const mcp = createMcpHandler(async () => buildServer(unwrap(await run(wired))));
app.all('/mcp', (c) => mcp.fetch(c.req.raw));

// stdio
serveStdio(async () => buildServer(unwrap(await run(wired))));
```

## Notes and gaps

- Design position (N-C07-06): the server is the official SDK's. What better-effect adds is the edge function that runs an op inside a callback with the request's `AbortSignal`, renders typed failures as `isError` results the model can read, and keeps defect messages off the wire. That is the same job `opHandler` does for HTTP in C21, and it takes the same `{ deps, failures }` options (Q-C21-01).
- Why failures become `isError` results and not protocol errors: MCP distinguishes tool execution errors (the model should see them and may retry differently) from protocol errors (the client mishandled the protocol). A typed failure of an op is the first kind.
- Verified behaviour to design around: any throw inside a tool callback, including a `ProtocolError`, is turned by the SDK into `{ isError: true, content: [{ type: 'text', text: error.message }] }`. Without a wrapper a defect's message reaches the client; `toMCPTool` uses `settle` so it never does (Q-C07-04).
- Structured output: when a tool declares `outputSchema`, return `structuredContent` beside the text. The sketch returns text only; the helper would add `structuredContent` when the config has an output schema.
- Relation to JSON-RPC interop (Q-C27-02): MCP is JSON-RPC 2.0 underneath, but it is served by the MCP SDK, not by a generic JSON-RPC recipe. The answer to Q-C27-02 does not need to cover MCP.
- Streaming and long-running tools: progress goes through `ctx.mcpReq.notify({ method: 'notifications/progress', … })`; the task-augmented requests in the newer revision are SDK features with no upstream equivalent in this module.
- Open (package and SDK line): Q-C07-02 (user-owned, package-or-recipe): does MCP get the MCP recipes (`airlocks/mcp-client.ts`, `airlocks/mcp-server.ts`) (N-C07-06: `toMCPTool` for server callbacks, `toMcpFailure` for client calls), or is it a recipe over the official SDK? Second half of the question: which SDK line. `@modelcontextprotocol/sdk` 1.x (MIT) is now the maintenance line and stops at spec 2025-11-25; the current line is the split v2 packages `@modelcontextprotocol/server` and `@modelcontextprotocol/client` (Apache-2.0, spec 2026-07-28, Standard Schema tool inputs). This file set assumes the recipe and the v2 packages
- Open (failures and defects): Q-C07-04: what happens to failures and defects inside a tool. Both libraries swallow throws: the AI SDK turns a throw in `execute` into a `tool-error` part and lets the model continue; the MCP server turns it into `{ isError: true }` with the error message as text, which leaks internals to the client. D1 DL-27 says `run` reports defects as the `defect` kind (it supersedes the old rule under which a thrown value stayed a native throw). Candidates for `toTool` / `toMCPTool`: (a) typed failures are rendered for the model through an exhaustive `failures` record keyed by `name` (the `opHandler` shape of Q-C21-01), defects are left to the library; (b) as (a), but a defect aborts the run (the helper aborts a linked `AbortController`) and is rethrown from `generate`, and on MCP, where the SDK converts every throw (even a `ProtocolError`, verified) into an `isError` result, the helper returns the fixed text 'Internal error' and hands the original to an `onDefect` hook or the active span; (c) per-tag choice between 'tell the model' and 'fail the whole call', which is upstream's `failureMode: 'return' | 'error'`. This file set assumes (b) for defects and (a) for typed failures

---
<!-- file: api/packages/effect/ai/McpTest.md -->

# packages/effect/ai/McpTest → better-effect

Upstream purpose: A test helper that starts an MCP server from a registration layer and returns a typed in-memory client connected to it, without a real transport.

Module disposition: out-of-scope (recipe: airlocks/mcp-client.ts; Q-P3-18 open: disposition word) → `InMemoryTransport.createLinkedPair()` from the SDK: connect `buildServer(fakeDeps(…))` to one end and a `Client` to the other

Package fate: see package summary (`ai/index`): the `effect/unstable/ai` subpath becomes the AI recipe (`airlocks/ai.ts`) over the Vercel AI SDK (proposed, N-C07-01) and the MCP recipes (`airlocks/mcp-client.ts`, `airlocks/mcp-server.ts`) over the official MCP SDK (proposed, N-C07-06); AG-UI, tokenizers and agent frameworks are out of scope. There is no `@better-effect/ai` (DL-05)

## Exports (2)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Client` | interface | `out-of-scope` | `Client` from `@modelcontextprotocol/client`, the same class production code uses | No separate test client type; recipe: airlocks/mcp-client.ts (Q-P3-18 open: disposition word) |
| `makeClient` | const | `out-of-scope` | `const [a, b] = InMemoryTransport.createLinkedPair(); await server.connect(a); const client = new Client({ name: 'test', version: '0.0.0' }); await client.connect(b)` | Full protocol round trip in one process, with `fakeDeps` from `@better-effect/test` behind the server; recipe: airlocks/mcp-client.ts (Q-P3-18 open: disposition word) |

## You already have this

In-memory testing of a protocol server. The SDK ships the two-ended pipe; `fakeDeps` supplies the rest.

**Done by a recipe over the library you already picked** (`out-of-scope`, recipe (Q-P3-18), 2)

- `McpTest.Client` → `Client` from `@modelcontextprotocol/client`, the same class production code uses
- `McpTest.makeClient` → `const [a, b] = InMemoryTransport.createLinkedPair(); await server.connect(a); const client = new Client({ name: 'test', version: '0.0.0' }); await client.connect(b)`

## Use these instead

`McpTest`: a linked pair of transports, in the SDK already.

- [@modelcontextprotocol/server](https://www.npmjs.com/package/@modelcontextprotocol/server): the official MCP server SDK (v2 line): `McpServer`, `registerTool` / `registerResource` / `registerPrompt`, `createMcpHandler` (fetch), `serveStdio`, every protocol type and `specTypeSchemas`. Fits because: handlers are async functions with `ctx.mcpReq.signal`; tool inputs are Standard Schemas with JSON Schema; the HTTP handler is `(Request) => Promise<Response>`, so it mounts on Hono, Workers or `node:http`
- [@modelcontextprotocol/client](https://www.npmjs.com/package/@modelcontextprotocol/client): the official MCP client SDK (v2 line): `Client`, Streamable HTTP and stdio transports, OAuth helpers. Fits because: Promise API with `{ signal }` on every request; lift with `airlock`
- [ai](https://www.npmjs.com/package/ai): `MockLanguageModelV4` from `ai/test` when the test also needs a model that calls the tools. Fits because: scripted model replies, no network

### Recipe: test an MCP server in memory

```ts reference
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { Client } from '@modelcontextprotocol/client';

test('get_invoice reports a missing invoice to the model', async () => {
  const server = buildServer(fakeDeps<{ db: Db }>({ db: { invoice: async () => undefined } }));
  const [serverSide, clientSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  const client = new Client({ name: 'test', version: '0.0.0' });
  await client.connect(clientSide);

  const result = await client.callTool({ name: 'get_invoice', arguments: { id: '42' } });
  expect(result).toEqual({ content: [{ type: 'text', text: 'No invoice 42' }], isError: true });
  await client.close();
});
```

## Notes and gaps

- Most tool logic needs no MCP in the test at all: `await run(getInvoice('42'), fakeDeps(…))` tests the op, `expectFailure('InvoiceNotFound')` checks the failure. The in-memory pair is for testing the registration: names, schemas, annotations and how failures are rendered.

---
<!-- file: api/packages/effect/ai/Model.md -->

# packages/effect/ai/Model → better-effect

Upstream purpose: A wrapper that pairs a provider name and a model name with the layer that builds the provider's AI services, so that a model can be passed around and provided to a program as a unit. Two service tags expose the current provider name and model name.

Module disposition: not-needed → nothing to write: a model is already a value (`anthropic(id)`), it carries `model.provider` and `model.modelId`, and it is placed in `deps` by `wire()` or swapped for one call with `provide(op, { model })`

Package fate: see package summary (`ai/index`): the `effect/unstable/ai` subpath becomes the AI recipe (`airlocks/ai.ts`) over the Vercel AI SDK (proposed, N-C07-01) and the MCP recipes (`airlocks/mcp-client.ts`, `airlocks/mcp-server.ts`) over the official MCP SDK (proposed, N-C07-06); AG-UI, tokenizers and agent frameworks are out of scope. There is no `@better-effect/ai` (DL-05)

## Exports (4)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Model` | interface | `not-needed` | `const model: LanguageModel = anthropic(config.modelId)`; per call: `provide(answer(q), { model: cheapModel })` | No layers (CC-03 Dependencies, CC-08 Naming). Switching model for a sub-tree is `provide` with a different value |
| `ProviderName` | class | `out-of-scope` | `typeof deps.model === 'string' ? deps.model : deps.model.provider` | A field on the model value. The SDK also allows a gateway id string as a model; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `ModelName` | class | `out-of-scope` | `typeof deps.model === 'string' ? deps.model : deps.model.modelId` | Same; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `make` | const | `out-of-scope` | `const registry = createProviderRegistry({ anthropic, openai }); const model = registry.languageModel('anthropic:' + config.modelId)`; aliases: `customProvider({ languageModels: { fast: anthropic(config.fastModelId) } })` | When models are chosen by name at runtime. Otherwise the provider function is enough; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |

## You already have this

A layer wearing a name tag, so that a model can be handed to a program. The SDK hands you the model. It is an object.

**The concept is gone; write this instead** (`not-needed`, 1)

- `Model.Model` → `const model: LanguageModel = anthropic(config.modelId)`; per call: `provide(answer(q), { model: cheapModel })`

**Done by a recipe over the library you already picked** (`out-of-scope`, recipe (Q-P3-18), 3)

- `Model.ProviderName` → `typeof deps.model === 'string' ? deps.model : deps.model.provider`
- `Model.ModelName` → `typeof deps.model === 'string' ? deps.model : deps.model.modelId`
- `Model.make` → `const registry = createProviderRegistry({ anthropic, openai }); const model = registry.languageModel('anthropic:' + config.modelId)`; aliases: `customProvider({ languageModels: { fast: anthropic(config.fastModelId) } })`

## Use these instead

`Model`: packaging for a value that did not need packaging.

- [ai](https://www.npmjs.com/package/ai): `createProviderRegistry` and `customProvider` for picking models by string id (`registry.languageModel('anthropic:fast')`). Fits because: returns the same `LanguageModel` value, so nothing downstream changes
- [@ai-sdk/gateway](https://www.npmjs.com/package/@ai-sdk/gateway): one provider that routes to many vendors by model id string. Fits because: still a `LanguageModel` in `deps`; failover lives outside the app
- [@ai-sdk/anthropic](https://www.npmjs.com/package/@ai-sdk/anthropic): a direct provider package. Fits because: `anthropic(id)` is the whole constructor

## Notes and gaps

- Fallback between models (upstream combines `Model` with its execution-plan module): `fallback` from `@better-effect/schedule` (N-C09-01) over two ops that differ only in the provided model: `fallback(provide(answer(q), { model: primary }), provide(answer(q), { model: secondary }))`.

---
<!-- file: api/packages/effect/ai/OpenAiStructuredOutput.md -->

# packages/effect/ai/OpenAiStructuredOutput → better-effect

Upstream purpose: One function that rewrites a schema into the subset of JSON Schema that OpenAI's structured-output mode accepts (unsupported constraints are moved into descriptions or removed, optional fields are reshaped) and returns the rewritten codec together with the JSON Schema, failing when a schema cannot be expressed at all.

Module disposition: not-needed → nothing to write: `output: Output.object({ schema })` and the OpenAI provider package adapts the JSON Schema for its API; the reply is validated against your original schema afterwards

Package fate: see package summary (`ai/index`): the `effect/unstable/ai` subpath becomes the AI recipe (`airlocks/ai.ts`) over the Vercel AI SDK (proposed, N-C07-01) and the MCP recipes (`airlocks/mcp-client.ts`, `airlocks/mcp-server.ts`) over the official MCP SDK (proposed, N-C07-06); AG-UI, tokenizers and agent frameworks are out of scope. There is no `@better-effect/ai` (DL-05)

## Exports (1)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `toCodecOpenAI` | function | `not-needed` | `generate({ prompt, output: Output.object({ schema: toStandardJsonSchema(Answer) }) })`; strict tool inputs: `tool({ inputSchema, strict: true, … })` | The rewrite happens in `@ai-sdk/openai`. A constraint the vendor ignores is still enforced when the SDK validates the reply, and a mismatch is `AiInvalidOutput` |

## You already have this

A schema-to-schema compiler so that a schema library can talk to OpenAI. Passing JSON Schema to the provider package turned out to be allowed.

**The concept is gone; write this instead** (`not-needed`, 1)

- `OpenAiStructuredOutput.toCodecOpenAI` → `generate({ prompt, output: Output.object({ schema: toStandardJsonSchema(Answer) }) })`; strict tool inputs: `tool({ inputSchema, strict: true, … })`

## Use these instead

`toCodecOpenAI`: provider-specific schema surgery, done inside the provider package.

- [@ai-sdk/openai](https://www.npmjs.com/package/@ai-sdk/openai): the OpenAI provider: applies the vendor's structured-output restrictions to the JSON Schema it is given. Fits because: you keep one schema; the provider-specific part is not your code
- [@valibot/to-json-schema](https://www.npmjs.com/package/@valibot/to-json-schema): `toStandardJsonSchema(schema)`: gives a valibot schema the JSON Schema side the SDK needs. Fits because: Standard Schema in, Standard JSON Schema out; verified with `ai@7`
- [zod](https://www.npmjs.com/package/zod): a validator whose schemas carry JSON Schema natively. Fits because: accepted by the SDK as-is; no converter call

## Notes and gaps

- Standard Schema has no structural introspection (C18 note), so better-effect could not implement this rewrite generically even if it wanted to. The JSON Schema is produced by the validator's own converter; whether `@better-effect/schema` wraps that as `jsonSchema(schema)` is Q-C11-08.

---
<!-- file: api/packages/effect/ai/Prompt.md -->

# packages/effect/ai/Prompt → better-effect

Upstream purpose: The data model for what is sent to a model: a prompt is a list of messages (system, user, assistant, tool), a message is a role plus content parts (text, reasoning, file, tool call, tool result, tool approval request and response). Every part and message exists five times: a decoded interface, an encoded interface, a provider-options interface, a schema and a constructor function. On top are guards, a constructor that accepts strings or message lists, concatenation and three helpers that set, prepend or append system text.

Module disposition: out-of-scope (recipe: airlocks/ai.ts; Q-P3-18 open: disposition word) → the AI SDK's message data, used as plain objects: `ModelMessage[]` with object-literal parts; `instructions` for system text; validation of stored history with the SDK's `modelMessageSchema` through `decode`. Nothing in `@better-effect/*` wraps it

Package fate: see package summary (`ai/index`): the `effect/unstable/ai` subpath becomes the AI recipe (`airlocks/ai.ts`) over the Vercel AI SDK (proposed, N-C07-01) and the MCP recipes (`airlocks/mcp-client.ts`, `airlocks/mcp-server.ts`) over the official MCP SDK (proposed, N-C07-06); AG-UI, tokenizers and agent frameworks are out of scope. There is no `@better-effect/ai` (DL-05)

## Exports (99)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `ProviderOptions` | const | `out-of-scope` | `providerOptions: { anthropic: { cacheControl: { type: 'ephemeral' } } }` on a message or part; validated as part of `modelMessageSchema` | Provider-specific options ride on the message data; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `ProviderOptions` | type | `out-of-scope` | `import type { SharedV4ProviderOptions } from '@ai-sdk/provider'` (`Record<string, JSONObject>`) | Open record keyed by provider name; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `isPart` | const | `not-needed` | `typeof x === 'object' && x !== null && 'type' in x`; for untrusted data validate the whole message with `modelMessageSchema` | Parts are discriminated by `type` |
| `Part` | type | `out-of-scope` | `Exclude<UserContent \| AssistantContent \| ToolContent, string>[number]` from `ai`: text, image, file, reasoning, tool-call, tool-result and approval parts | The SDK types content per role instead of exporting one union; recipe: airlocks/ai-tools.ts (Q-P3-18 open: disposition word) |
| `PartEncoded` | type | `not-needed` | `JSON.stringify(value)` is the encoding: the same object: a part is already plain JSON data | No separate encoded form. Parts and messages are plain objects, so `JSON.stringify` is the encoder. One caveat: binary file data must be a base64 string or a URL before it is stringified, not a `Uint8Array` |
| `BasePart` | interface | `not-needed` | Nothing to write; every part has `type` and optional `providerOptions` | Base interface |
| `BasePartEncoded` | interface | `not-needed` | Nothing to write | Base interface |
| `makePart` | const | `platform` | `{ type: 'text', text: 'Hello' }` | A part is an object literal |
| `PartConstructorParams` | type | `not-needed` | Nothing to write | Type-level helper for the constructors |
| `TextPart` | interface | `out-of-scope` | `{ type: 'text', text: 'Hello' }` (`TextPart` from `ai`) | SDK message part, a plain object; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `TextPartEncoded` | interface | `not-needed` | `JSON.stringify(value)` is the encoding: the same object: this part is already plain JSON data | No separate encoded form. Parts and messages are plain objects, so `JSON.stringify` is the encoder. One caveat: binary file data must be a base64 string or a URL before it is stringified, not a `Uint8Array` |
| `TextPartOptions` | interface | `out-of-scope` | `providerOptions: { anthropic: { cacheControl: { type: 'ephemeral' } } }` on the part | An open record keyed by provider name (`SharedV4ProviderOptions` from `@ai-sdk/provider`). Upstream extends per-part option interfaces by declaration merging; here the provider package documents its keys; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `TextPart` | const | `out-of-scope` | `await use(decode(modelMessageSchema)(input))` | The part is validated by the SDK's exported Zod schema. Zod schemas are Standard Schemas, so `decode` from `@better-effect/schema` takes them. There is no exported per-part schema; validate the message that contains it; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `textPart` | const | `platform` | `{ type: 'text', text: 'Hello' }` | An object literal; the type checks it |
| `ReasoningPart` | interface | `out-of-scope` | `{ type: 'reasoning', text: 'First compare the totals' }` (an element of `AssistantContent`) | SDK message part, a plain object; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `ReasoningPartEncoded` | interface | `not-needed` | `JSON.stringify(value)` is the encoding: the same object: this part is already plain JSON data | No separate encoded form. Parts and messages are plain objects, so `JSON.stringify` is the encoder. One caveat: binary file data must be a base64 string or a URL before it is stringified, not a `Uint8Array` |
| `ReasoningPartOptions` | interface | `out-of-scope` | `providerOptions: { anthropic: { cacheControl: { type: 'ephemeral' } } }` on the part | An open record keyed by provider name (`SharedV4ProviderOptions` from `@ai-sdk/provider`). Upstream extends per-part option interfaces by declaration merging; here the provider package documents its keys; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `ReasoningPart` | const | `out-of-scope` | `await use(decode(modelMessageSchema)(input))` | The part is validated by the SDK's exported Zod schema. Zod schemas are Standard Schemas, so `decode` from `@better-effect/schema` takes them. There is no exported per-part schema; validate the message that contains it; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `reasoningPart` | const | `platform` | `{ type: 'reasoning', text: 'First compare the totals' }` | An object literal; the type checks it |
| `FilePart` | interface | `out-of-scope` | `{ type: 'file', data: bytes, mediaType: 'application/pdf', filename: 'invoice.pdf' }` (`FilePart` from `ai`; images also have `{ type: 'image', image }` (`ImagePart`)) | SDK message part, a plain object; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `FilePartEncoded` | interface | `not-needed` | `JSON.stringify(value)` is the encoding: the same object: this part is already plain JSON data | No separate encoded form. Parts and messages are plain objects, so `JSON.stringify` is the encoder. One caveat: binary file data must be a base64 string or a URL before it is stringified, not a `Uint8Array` |
| `FilePartOptions` | interface | `out-of-scope` | `providerOptions: { anthropic: { cacheControl: { type: 'ephemeral' } } }` on the part | An open record keyed by provider name (`SharedV4ProviderOptions` from `@ai-sdk/provider`). Upstream extends per-part option interfaces by declaration merging; here the provider package documents its keys; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `FilePart` | const | `out-of-scope` | `await use(decode(modelMessageSchema)(input))` | The part is validated by the SDK's exported Zod schema. Zod schemas are Standard Schemas, so `decode` from `@better-effect/schema` takes them. There is no exported per-part schema; validate the message that contains it; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `filePart` | const | `platform` | `{ type: 'file', data: bytes, mediaType: 'application/pdf', filename: 'invoice.pdf' }` | An object literal; the type checks it |
| `ToolCallPart` | interface | `out-of-scope` | `{ type: 'tool-call', toolCallId: 'c1', toolName: 'getInvoice', input: { id: '42' } }` (`ToolCallPart` from `ai`) | SDK message part, a plain object; recipe: airlocks/ai-tools.ts (Q-P3-18 open: disposition word) |
| `ToolCallPartEncoded` | interface | `not-needed` | `JSON.stringify(value)` is the encoding: the same object: this part is already plain JSON data | No separate encoded form. Parts and messages are plain objects, so `JSON.stringify` is the encoder. One caveat: binary file data must be a base64 string or a URL before it is stringified, not a `Uint8Array` |
| `ToolCallPartOptions` | interface | `out-of-scope` | `providerOptions: { anthropic: { cacheControl: { type: 'ephemeral' } } }` on the part | An open record keyed by provider name (`SharedV4ProviderOptions` from `@ai-sdk/provider`). Upstream extends per-part option interfaces by declaration merging; here the provider package documents its keys; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `ToolCallPart` | const | `out-of-scope` | `await use(decode(modelMessageSchema)(input))` | The part is validated by the SDK's exported Zod schema. Zod schemas are Standard Schemas, so `decode` from `@better-effect/schema` takes them. There is no exported per-part schema; validate the message that contains it; recipe: airlocks/ai-tools.ts (Q-P3-18 open: disposition word) |
| `toolCallPart` | const | `platform` | `{ type: 'tool-call', toolCallId: 'c1', toolName: 'getInvoice', input: { id: '42' } }` | An object literal; the type checks it |
| `ToolModelOutputPart` | type | `out-of-scope` | `ToolResultPart['output']`: `{ type: 'text', value }`, `{ type: 'json', value }`, `{ type: 'error-text', value }`, `{ type: 'error-json', value }`, `{ type: 'execution-denied', reason }` or a content list | What a tool result looks like to the model; a tool customises it with `toModelOutput`; recipe: airlocks/ai-tools.ts (Q-P3-18 open: disposition word) |
| `ToolModelOutputPart` | const | `out-of-scope` | `await use(decode(modelMessageSchema)(input))` | The output is validated by the SDK's exported Zod schema. Zod schemas are Standard Schemas, so `decode` from `@better-effect/schema` takes them; recipe: airlocks/ai-tools.ts (Q-P3-18 open: disposition word) |
| `toolModelOutputToText` | const | `platform` | `output.type === 'text' \|\| output.type === 'error-text' ? output.value : JSON.stringify(output)` | Provider packages do this themselves; an app rarely needs it |
| `ToolResultPart` | interface | `out-of-scope` | `{ type: 'tool-result', toolCallId: 'c1', toolName: 'getInvoice', output: { type: 'json', value: invoice } }` (`ToolResultPart` from `ai`) | SDK message part, a plain object; recipe: airlocks/ai-tools.ts (Q-P3-18 open: disposition word) |
| `ToolResultPartEncoded` | interface | `not-needed` | `JSON.stringify(value)` is the encoding: the same object: this part is already plain JSON data | No separate encoded form. Parts and messages are plain objects, so `JSON.stringify` is the encoder. One caveat: binary file data must be a base64 string or a URL before it is stringified, not a `Uint8Array` |
| `ToolResultPartOptions` | interface | `out-of-scope` | `providerOptions: { anthropic: { cacheControl: { type: 'ephemeral' } } }` on the part | An open record keyed by provider name (`SharedV4ProviderOptions` from `@ai-sdk/provider`). Upstream extends per-part option interfaces by declaration merging; here the provider package documents its keys; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `ToolResultPart` | const | `out-of-scope` | `await use(decode(modelMessageSchema)(input))` | The part is validated by the SDK's exported Zod schema. Zod schemas are Standard Schemas, so `decode` from `@better-effect/schema` takes them. There is no exported per-part schema; validate the message that contains it; recipe: airlocks/ai-tools.ts (Q-P3-18 open: disposition word) |
| `toolResultPart` | const | `platform` | `{ type: 'tool-result', toolCallId: 'c1', toolName: 'getInvoice', output: { type: 'json', value: invoice } }` | An object literal; the type checks it |
| `ToolApprovalResponsePart` | interface | `out-of-scope` | `{ type: 'tool-approval-response', approvalId: 'a1', approved: true }` (`ToolApprovalResponse` from `ai`, inside a `tool` message) | SDK message part, a plain object; recipe: airlocks/ai-tools.ts (Q-P3-18 open: disposition word) |
| `ToolApprovalResponsePartEncoded` | interface | `not-needed` | `JSON.stringify(value)` is the encoding: the same object: this part is already plain JSON data | No separate encoded form. Parts and messages are plain objects, so `JSON.stringify` is the encoder. One caveat: binary file data must be a base64 string or a URL before it is stringified, not a `Uint8Array` |
| `ToolApprovalResponsePartOptions` | interface | `out-of-scope` | `providerOptions: { anthropic: { cacheControl: { type: 'ephemeral' } } }` on the part | An open record keyed by provider name (`SharedV4ProviderOptions` from `@ai-sdk/provider`). Upstream extends per-part option interfaces by declaration merging; here the provider package documents its keys; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `ToolApprovalResponsePart` | const | `out-of-scope` | `await use(decode(modelMessageSchema)(input))` | The part is validated by the SDK's exported Zod schema. Zod schemas are Standard Schemas, so `decode` from `@better-effect/schema` takes them. There is no exported per-part schema; validate the message that contains it; recipe: airlocks/ai-tools.ts (Q-P3-18 open: disposition word) |
| `toolApprovalResponsePart` | const | `platform` | `{ type: 'tool-approval-response', approvalId: 'a1', approved: true }` | An object literal; the type checks it |
| `ToolApprovalRequestPart` | interface | `out-of-scope` | `{ type: 'tool-approval-request', approvalId: 'a1', toolCallId: 'c1' }` (`ToolApprovalRequest` from `ai`, inside an assistant message) | SDK message part, a plain object; recipe: airlocks/ai-tools.ts (Q-P3-18 open: disposition word) |
| `ToolApprovalRequestPartEncoded` | interface | `not-needed` | `JSON.stringify(value)` is the encoding: the same object: this part is already plain JSON data | No separate encoded form. Parts and messages are plain objects, so `JSON.stringify` is the encoder. One caveat: binary file data must be a base64 string or a URL before it is stringified, not a `Uint8Array` |
| `ToolApprovalRequestPartOptions` | interface | `out-of-scope` | `providerOptions: { anthropic: { cacheControl: { type: 'ephemeral' } } }` on the part | An open record keyed by provider name (`SharedV4ProviderOptions` from `@ai-sdk/provider`). Upstream extends per-part option interfaces by declaration merging; here the provider package documents its keys; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `ToolApprovalRequestPart` | const | `out-of-scope` | `await use(decode(modelMessageSchema)(input))` | The part is validated by the SDK's exported Zod schema. Zod schemas are Standard Schemas, so `decode` from `@better-effect/schema` takes them. There is no exported per-part schema; validate the message that contains it; recipe: airlocks/ai-tools.ts (Q-P3-18 open: disposition word) |
| `toolApprovalRequestPart` | const | `platform` | `{ type: 'tool-approval-request', approvalId: 'a1', toolCallId: 'c1' }` | An object literal; the type checks it |
| `Part` | const | `out-of-scope` | `await use(decode(modelMessageSchema)(input))` | Every part is validated by the SDK's exported Zod schema. Zod schemas are Standard Schemas, so `decode` from `@better-effect/schema` takes them; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `isMessage` | const | `out-of-scope` | `modelMessageSchema.safeParse(x).success`, or `decode(modelMessageSchema)(x)` to get an op with `ParseError` | A structural check through the SDK's schema; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `BaseMessage` | interface | `not-needed` | Nothing to write; every message has `role`, `content`, optional `providerOptions` | Base interface |
| `BaseMessageEncoded` | interface | `not-needed` | Nothing to write | Base interface |
| `makeMessage` | const | `platform` | `{ role: 'user', content: 'Hello' }` | An object literal; the type checks it |
| `MessageConstructorParams` | type | `not-needed` | Nothing to write | Type-level helper for the constructors |
| `ContentFromString` | const | `not-needed` | Nothing to write; `content` accepts a string wherever text-only content is allowed: `{ role: 'user', content: 'Hello' }` | The SDK's message types already allow the string shorthand |
| `SystemMessage` | interface | `out-of-scope` | `{ role: 'system', content: 'You are a billing assistant.' }` (`SystemModelMessage` from `ai`) | Usually not a message at all: pass `instructions` on the call; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `SystemMessageEncoded` | interface | `not-needed` | `JSON.stringify(value)` is the encoding: the same object: the message is already plain JSON data | No separate encoded form. Parts and messages are plain objects, so `JSON.stringify` is the encoder. One caveat: binary file data must be a base64 string or a URL before it is stringified, not a `Uint8Array` |
| `SystemMessageOptions` | interface | `out-of-scope` | `providerOptions: { anthropic: { cacheControl: { type: 'ephemeral' } } }` on the message | An open record keyed by provider name (`SharedV4ProviderOptions` from `@ai-sdk/provider`). Upstream extends per-part option interfaces by declaration merging; here the provider package documents its keys; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `SystemMessage` | const | `out-of-scope` | `await use(decode(systemModelMessageSchema)(input))` | The message is validated by the SDK's exported Zod schema. Zod schemas are Standard Schemas, so `decode` from `@better-effect/schema` takes them; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `systemMessage` | const | `platform` | `{ role: 'system', content: 'You are a billing assistant.' }` | An object literal; or `generate({ instructions: '…', messages })` |
| `UserMessage` | interface | `out-of-scope` | `{ role: 'user', content: [{ type: 'text', text: 'What is on this invoice?' }, { type: 'file', data: pdf, mediaType: 'application/pdf' }] }` (`UserModelMessage` from `ai`) | SDK message type, a plain object; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `UserMessagePart` | type | `out-of-scope` | `Exclude<UserContent, string>[number]` from `ai` | The parts allowed in a user message; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `UserMessageEncoded` | interface | `not-needed` | `JSON.stringify(value)` is the encoding: the same object: the message is already plain JSON data | No separate encoded form. Parts and messages are plain objects, so `JSON.stringify` is the encoder. One caveat: binary file data must be a base64 string or a URL before it is stringified, not a `Uint8Array` |
| `UserMessagePartEncoded` | type | `not-needed` | `JSON.stringify(value)` is the encoding: the same object: the part is already plain JSON data | No separate encoded form. Parts and messages are plain objects, so `JSON.stringify` is the encoder. One caveat: binary file data must be a base64 string or a URL before it is stringified, not a `Uint8Array` |
| `UserMessagePart` | const | `out-of-scope` | `await use(decode(userModelMessageSchema)(input))` | The part is validated by the SDK's exported Zod schema. Zod schemas are Standard Schemas, so `decode` from `@better-effect/schema` takes them, as part of its message; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `UserMessageOptions` | interface | `out-of-scope` | `providerOptions: { anthropic: { cacheControl: { type: 'ephemeral' } } }` on the message | An open record keyed by provider name (`SharedV4ProviderOptions` from `@ai-sdk/provider`). Upstream extends per-part option interfaces by declaration merging; here the provider package documents its keys; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `UserMessage` | const | `out-of-scope` | `await use(decode(userModelMessageSchema)(input))` | The message is validated by the SDK's exported Zod schema. Zod schemas are Standard Schemas, so `decode` from `@better-effect/schema` takes them; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `userMessage` | const | `platform` | `{ role: 'user', content: [{ type: 'text', text: 'What is on this invoice?' }, { type: 'file', data: pdf, mediaType: 'application/pdf' }] }` | An object literal; the type checks it |
| `AssistantMessage` | interface | `out-of-scope` | `{ role: 'assistant', content: [{ type: 'text', text: 'Let me check.' }, { type: 'tool-call', toolCallId: 'c1', toolName: 'getInvoice', input: { id: '42' } }] }` (`AssistantModelMessage` from `ai`) | SDK message type, a plain object; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `AssistantMessagePart` | type | `out-of-scope` | `Exclude<AssistantContent, string>[number]` from `ai` | The parts allowed in a assistant message; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `AssistantMessageEncoded` | interface | `not-needed` | `JSON.stringify(value)` is the encoding: the same object: the message is already plain JSON data | No separate encoded form. Parts and messages are plain objects, so `JSON.stringify` is the encoder. One caveat: binary file data must be a base64 string or a URL before it is stringified, not a `Uint8Array` |
| `AssistantMessagePartEncoded` | type | `not-needed` | `JSON.stringify(value)` is the encoding: the same object: the part is already plain JSON data | No separate encoded form. Parts and messages are plain objects, so `JSON.stringify` is the encoder. One caveat: binary file data must be a base64 string or a URL before it is stringified, not a `Uint8Array` |
| `AssistantMessagePart` | const | `out-of-scope` | `await use(decode(assistantModelMessageSchema)(input))` | The part is validated by the SDK's exported Zod schema. Zod schemas are Standard Schemas, so `decode` from `@better-effect/schema` takes them, as part of its message; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `AssistantMessageOptions` | interface | `out-of-scope` | `providerOptions: { anthropic: { cacheControl: { type: 'ephemeral' } } }` on the message | An open record keyed by provider name (`SharedV4ProviderOptions` from `@ai-sdk/provider`). Upstream extends per-part option interfaces by declaration merging; here the provider package documents its keys; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `AssistantMessage` | const | `out-of-scope` | `await use(decode(assistantModelMessageSchema)(input))` | The message is validated by the SDK's exported Zod schema. Zod schemas are Standard Schemas, so `decode` from `@better-effect/schema` takes them; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `assistantMessage` | const | `platform` | `{ role: 'assistant', content: [{ type: 'text', text: 'Let me check.' }, { type: 'tool-call', toolCallId: 'c1', toolName: 'getInvoice', input: { id: '42' } }] }` | An object literal; the type checks it |
| `ToolMessage` | interface | `out-of-scope` | `{ role: 'tool', content: [{ type: 'tool-result', toolCallId: 'c1', toolName: 'getInvoice', output: { type: 'json', value: invoice } }] }` (`ToolModelMessage` from `ai`) | SDK message type, a plain object; recipe: airlocks/ai-tools.ts (Q-P3-18 open: disposition word) |
| `ToolMessagePart` | type | `out-of-scope` | `Exclude<ToolContent, string>[number]` from `ai` | The parts allowed in a tool message; recipe: airlocks/ai-tools.ts (Q-P3-18 open: disposition word) |
| `ToolMessageEncoded` | interface | `not-needed` | `JSON.stringify(value)` is the encoding: the same object: the message is already plain JSON data | No separate encoded form. Parts and messages are plain objects, so `JSON.stringify` is the encoder. One caveat: binary file data must be a base64 string or a URL before it is stringified, not a `Uint8Array` |
| `ToolMessagePartEncoded` | type | `not-needed` | `JSON.stringify(value)` is the encoding: the same object: the part is already plain JSON data | No separate encoded form. Parts and messages are plain objects, so `JSON.stringify` is the encoder. One caveat: binary file data must be a base64 string or a URL before it is stringified, not a `Uint8Array` |
| `ToolMessagePart` | const | `out-of-scope` | `await use(decode(toolModelMessageSchema)(input))` | The part is validated by the SDK's exported Zod schema. Zod schemas are Standard Schemas, so `decode` from `@better-effect/schema` takes them, as part of its message; recipe: airlocks/ai-tools.ts (Q-P3-18 open: disposition word) |
| `ToolMessageOptions` | interface | `out-of-scope` | `providerOptions: { anthropic: { cacheControl: { type: 'ephemeral' } } }` on the message | An open record keyed by provider name (`SharedV4ProviderOptions` from `@ai-sdk/provider`). Upstream extends per-part option interfaces by declaration merging; here the provider package documents its keys; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `ToolMessage` | const | `out-of-scope` | `await use(decode(toolModelMessageSchema)(input))` | The message is validated by the SDK's exported Zod schema. Zod schemas are Standard Schemas, so `decode` from `@better-effect/schema` takes them; recipe: airlocks/ai-tools.ts (Q-P3-18 open: disposition word) |
| `toolMessage` | const | `platform` | `{ role: 'tool', content: [{ type: 'tool-result', toolCallId: 'c1', toolName: 'getInvoice', output: { type: 'json', value: invoice } }] }` | An object literal; the type checks it |
| `Message` | type | `out-of-scope` | `import type { ModelMessage } from 'ai'` | Union of the four roles; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `MessageEncoded` | type | `not-needed` | `JSON.stringify(value)` is the encoding: the same object: a message is already plain JSON data | No separate encoded form. Parts and messages are plain objects, so `JSON.stringify` is the encoder. One caveat: binary file data must be a base64 string or a URL before it is stringified, not a `Uint8Array` |
| `Message` | const | `out-of-scope` | `await use(decode(modelMessageSchema)(input))` | A message is validated by the SDK's exported Zod schema. Zod schemas are Standard Schemas, so `decode` from `@better-effect/schema` takes them; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `isPrompt` | const | `not-needed` | `Array.isArray(x)`; for untrusted data `decode(z.array(modelMessageSchema))(x)` | A prompt is an array of messages |
| `Prompt` | interface | `out-of-scope` | `ModelMessage[]` | No prompt class. A conversation is an array you can `push` to, `slice` and `JSON.stringify`; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `PromptEncoded` | interface | `not-needed` | `JSON.stringify(value)` is the encoding: the same object: the array is already plain JSON data | No separate encoded form. Parts and messages are plain objects, so `JSON.stringify` is the encoder. One caveat: binary file data must be a base64 string or a URL before it is stringified, not a `Uint8Array` |
| `Prompt` | const | `out-of-scope` | `await use(decode(z.array(modelMessageSchema))(input))` | A stored conversation is validated by the SDK's exported Zod schema. Zod schemas are Standard Schemas, so `decode` from `@better-effect/schema` takes them; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `RawInput` | type | `out-of-scope` | `prompt: string \| ModelMessage[]` or `messages: ModelMessage[]` on the call | The SDK accepts a string for the one-shot case; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `empty` | const | `platform` | `[]` | An empty array |
| `make` | const | `platform` | `generate({ prompt: 'Summarise this' })`, or `const messages: ModelMessage[] = [{ role: 'user', content: text }]` | Nothing to construct; strings are accepted directly |
| `fromMessages` | const | `not-needed` | Nothing to write; the array of messages is the prompt | Identity |
| `fromResponseParts` | const | `out-of-scope` | `history.push(...result.responseMessages)` | The SDK folds the reply (text, reasoning, tool calls, tool results) into assistant and tool messages for you; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `concat` | const | `platform` | `[...history, { role: 'user', content: next }]` | Array spread |
| `setSystem` | const | `out-of-scope` | `generate({ instructions: 'You are a billing assistant.', messages })` | System text is a call option, so it is never stored in the history by accident; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `prependSystem` | const | `out-of-scope` | `generate({ instructions: extra + '\n\n' + base, messages })` | String concatenation; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `appendSystem` | const | `out-of-scope` | `generate({ instructions: base + '\n\n' + extra, messages })` | String concatenation; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |

## You already have this

Ninety-nine exports to describe `{ role, content }`. Each part has a type, an encoded type, an options type, a schema and a constructor; TypeScript object literals were available throughout.

**The platform already does it** (`platform`, 17)

- `Prompt.makePart` → `{ type: 'text', text: 'Hello' }`
- `Prompt.textPart` → `{ type: 'text', text: 'Hello' }`
- `Prompt.reasoningPart` → `{ type: 'reasoning', text: 'First compare the totals' }`
- `Prompt.filePart` → `{ type: 'file', data: bytes, mediaType: 'application/pdf', filename: 'invoice.pdf' }`
- `Prompt.toolCallPart` → `{ type: 'tool-call', toolCallId: 'c1', toolName: 'getInvoice', input: { id: '42' } }`
- `Prompt.toolModelOutputToText` → `output.type === 'text' || output.type === 'error-text' ? output.value : JSON.stringify(output)`
- `Prompt.toolResultPart` → `{ type: 'tool-result', toolCallId: 'c1', toolName: 'getInvoice', output: { type: 'json', value: invoice } }`
- `Prompt.toolApprovalResponsePart` → `{ type: 'tool-approval-response', approvalId: 'a1', approved: true }`
- `Prompt.toolApprovalRequestPart` → `{ type: 'tool-approval-request', approvalId: 'a1', toolCallId: 'c1' }`
- `Prompt.makeMessage` → `{ role: 'user', content: 'Hello' }`
- `Prompt.systemMessage` → `{ role: 'system', content: 'You are a billing assistant.' }`
- `Prompt.userMessage` → `{ role: 'user', content: [{ type: 'text', text: 'What is on this invoice?' }, { type: 'file', data: pdf, mediaType: 'application/pdf' }] }`
- `Prompt.assistantMessage` → `{ role: 'assistant', content: [{ type: 'text', text: 'Let me check.' }, { type: 'tool-call', toolCallId: 'c1', toolName: 'getInvoice', input: { id: '42' } }] }`
- `Prompt.toolMessage` → `{ role: 'tool', content: [{ type: 'tool-result', toolCallId: 'c1', toolName: 'getInvoice', output: { type: 'json', value: invoice } }] }`
- `Prompt.empty` → `[]`
- `Prompt.make` → `generate({ prompt: 'Summarise this' })`, or `const messages: ModelMessage[] = [{ role: 'user', content: text }]`
- `Prompt.concat` → `[...history, { role: 'user', content: next }]`

**The concept is gone; write this instead** (`not-needed`, 27)

- `Prompt.isPart` → `typeof x === 'object' && x !== null && 'type' in x`; for untrusted data validate the whole message with `modelMessageSchema`
- `Prompt.PartEncoded` → `JSON.stringify(value)` is the encoding: the same object: a part is already plain JSON data
- `Prompt.BasePart` → Nothing to write; every part has `type` and optional `providerOptions`
- `Prompt.BasePartEncoded` → Nothing to write
- `Prompt.PartConstructorParams` → Nothing to write
- `Prompt.TextPartEncoded` → `JSON.stringify(value)` is the encoding: the same object: this part is already plain JSON data
- `Prompt.ReasoningPartEncoded` → `JSON.stringify(value)` is the encoding: the same object: this part is already plain JSON data
- `Prompt.FilePartEncoded` → `JSON.stringify(value)` is the encoding: the same object: this part is already plain JSON data
- `Prompt.ToolCallPartEncoded` → `JSON.stringify(value)` is the encoding: the same object: this part is already plain JSON data
- `Prompt.ToolResultPartEncoded` → `JSON.stringify(value)` is the encoding: the same object: this part is already plain JSON data
- `Prompt.ToolApprovalResponsePartEncoded` → `JSON.stringify(value)` is the encoding: the same object: this part is already plain JSON data
- `Prompt.ToolApprovalRequestPartEncoded` → `JSON.stringify(value)` is the encoding: the same object: this part is already plain JSON data
- `Prompt.BaseMessage` → Nothing to write; every message has `role`, `content`, optional `providerOptions`
- `Prompt.BaseMessageEncoded` → Nothing to write
- `Prompt.MessageConstructorParams` → Nothing to write
- `Prompt.ContentFromString` → Nothing to write; `content` accepts a string wherever text-only content is allowed: `{ role: 'user', content: 'Hello' }`
- `Prompt.SystemMessageEncoded` → `JSON.stringify(value)` is the encoding: the same object: the message is already plain JSON data
- `Prompt.UserMessageEncoded` → `JSON.stringify(value)` is the encoding: the same object: the message is already plain JSON data
- `Prompt.UserMessagePartEncoded` → `JSON.stringify(value)` is the encoding: the same object: the part is already plain JSON data
- `Prompt.AssistantMessageEncoded` → `JSON.stringify(value)` is the encoding: the same object: the message is already plain JSON data
- `Prompt.AssistantMessagePartEncoded` → `JSON.stringify(value)` is the encoding: the same object: the part is already plain JSON data
- `Prompt.ToolMessageEncoded` → `JSON.stringify(value)` is the encoding: the same object: the message is already plain JSON data
- `Prompt.ToolMessagePartEncoded` → `JSON.stringify(value)` is the encoding: the same object: the part is already plain JSON data
- `Prompt.MessageEncoded` → `JSON.stringify(value)` is the encoding: the same object: a message is already plain JSON data
- `Prompt.isPrompt` → `Array.isArray(x)`; for untrusted data `decode(z.array(modelMessageSchema))(x)`
- `Prompt.PromptEncoded` → `JSON.stringify(value)` is the encoding: the same object: the array is already plain JSON data
- `Prompt.fromMessages` → Nothing to write; the array of messages is the prompt

**Done by a recipe over the library you already picked** (`out-of-scope`, recipe (Q-P3-18), 55)

- `Prompt.ProviderOptions (const)` → `providerOptions: { anthropic: { cacheControl: { type: 'ephemeral' } } }` on a message or part; validated as part of `modelMessageSchema`
- `Prompt.ProviderOptions (type)` → `import type { SharedV4ProviderOptions } from '@ai-sdk/provider'` (`Record<string, JSONObject>`)
- `Prompt.Part (type)` → `Exclude<UserContent | AssistantContent | ToolContent, string>[number]` from `ai`: text, image, file, reasoning, tool-call, tool-result and approval parts
- `Prompt.TextPart (interface)` → `{ type: 'text', text: 'Hello' }` (`TextPart` from `ai`)
- `Prompt.TextPartOptions` → `providerOptions: { anthropic: { cacheControl: { type: 'ephemeral' } } }` on the part
- `Prompt.TextPart (const)` → `await use(decode(modelMessageSchema)(input))`
- `Prompt.ReasoningPart (interface)` → `{ type: 'reasoning', text: 'First compare the totals' }` (an element of `AssistantContent`)
- `Prompt.ReasoningPartOptions` → `providerOptions: { anthropic: { cacheControl: { type: 'ephemeral' } } }` on the part
- `Prompt.ReasoningPart (const)` → `await use(decode(modelMessageSchema)(input))`
- `Prompt.FilePart (interface)` → `{ type: 'file', data: bytes, mediaType: 'application/pdf', filename: 'invoice.pdf' }` (`FilePart` from `ai`; images also have `{ type: 'image', image }` (`ImagePart`))
- `Prompt.FilePartOptions` → `providerOptions: { anthropic: { cacheControl: { type: 'ephemeral' } } }` on the part
- `Prompt.FilePart (const)` → `await use(decode(modelMessageSchema)(input))`
- `Prompt.ToolCallPart (interface)` → `{ type: 'tool-call', toolCallId: 'c1', toolName: 'getInvoice', input: { id: '42' } }` (`ToolCallPart` from `ai`)
- `Prompt.ToolCallPartOptions` → `providerOptions: { anthropic: { cacheControl: { type: 'ephemeral' } } }` on the part
- `Prompt.ToolCallPart (const)` → `await use(decode(modelMessageSchema)(input))`
- `Prompt.ToolModelOutputPart (type)` → `ToolResultPart['output']`: `{ type: 'text', value }`, `{ type: 'json', value }`, `{ type: 'error-text', value }`, `{ type: 'error-json', value }`, `{ type: 'execution-denied', reason }` or a content list
- `Prompt.ToolModelOutputPart (const)` → `await use(decode(modelMessageSchema)(input))`
- `Prompt.ToolResultPart (interface)` → `{ type: 'tool-result', toolCallId: 'c1', toolName: 'getInvoice', output: { type: 'json', value: invoice } }` (`ToolResultPart` from `ai`)
- `Prompt.ToolResultPartOptions` → `providerOptions: { anthropic: { cacheControl: { type: 'ephemeral' } } }` on the part
- `Prompt.ToolResultPart (const)` → `await use(decode(modelMessageSchema)(input))`
- `Prompt.ToolApprovalResponsePart (interface)` → `{ type: 'tool-approval-response', approvalId: 'a1', approved: true }` (`ToolApprovalResponse` from `ai`, inside a `tool` message)
- `Prompt.ToolApprovalResponsePartOptions` → `providerOptions: { anthropic: { cacheControl: { type: 'ephemeral' } } }` on the part
- `Prompt.ToolApprovalResponsePart (const)` → `await use(decode(modelMessageSchema)(input))`
- `Prompt.ToolApprovalRequestPart (interface)` → `{ type: 'tool-approval-request', approvalId: 'a1', toolCallId: 'c1' }` (`ToolApprovalRequest` from `ai`, inside an assistant message)
- `Prompt.ToolApprovalRequestPartOptions` → `providerOptions: { anthropic: { cacheControl: { type: 'ephemeral' } } }` on the part
- `Prompt.ToolApprovalRequestPart (const)` → `await use(decode(modelMessageSchema)(input))`
- `Prompt.Part (const)` → `await use(decode(modelMessageSchema)(input))`
- `Prompt.isMessage` → `modelMessageSchema.safeParse(x).success`, or `decode(modelMessageSchema)(x)` to get an op with `ParseError`
- `Prompt.SystemMessage (interface)` → `{ role: 'system', content: 'You are a billing assistant.' }` (`SystemModelMessage` from `ai`)
- `Prompt.SystemMessageOptions` → `providerOptions: { anthropic: { cacheControl: { type: 'ephemeral' } } }` on the message
- `Prompt.SystemMessage (const)` → `await use(decode(systemModelMessageSchema)(input))`
- `Prompt.UserMessage (interface)` → `{ role: 'user', content: [{ type: 'text', text: 'What is on this invoice?' }, { type: 'file', data: pdf, mediaType: 'application/pdf' }] }` (`UserModelMessage` from `ai`)
- `Prompt.UserMessagePart (type)` → `Exclude<UserContent, string>[number]` from `ai`
- `Prompt.UserMessagePart (const)` → `await use(decode(userModelMessageSchema)(input))`
- `Prompt.UserMessageOptions` → `providerOptions: { anthropic: { cacheControl: { type: 'ephemeral' } } }` on the message
- `Prompt.UserMessage (const)` → `await use(decode(userModelMessageSchema)(input))`
- `Prompt.AssistantMessage (interface)` → `{ role: 'assistant', content: [{ type: 'text', text: 'Let me check.' }, { type: 'tool-call', toolCallId: 'c1', toolName: 'getInvoice', input: { id: '42' } }] }` (`AssistantModelMessage` from `ai`)
- `Prompt.AssistantMessagePart (type)` → `Exclude<AssistantContent, string>[number]` from `ai`
- `Prompt.AssistantMessagePart (const)` → `await use(decode(assistantModelMessageSchema)(input))`
- `Prompt.AssistantMessageOptions` → `providerOptions: { anthropic: { cacheControl: { type: 'ephemeral' } } }` on the message
- `Prompt.AssistantMessage (const)` → `await use(decode(assistantModelMessageSchema)(input))`
- `Prompt.ToolMessage (interface)` → `{ role: 'tool', content: [{ type: 'tool-result', toolCallId: 'c1', toolName: 'getInvoice', output: { type: 'json', value: invoice } }] }` (`ToolModelMessage` from `ai`)
- `Prompt.ToolMessagePart (type)` → `Exclude<ToolContent, string>[number]` from `ai`
- `Prompt.ToolMessagePart (const)` → `await use(decode(toolModelMessageSchema)(input))`
- `Prompt.ToolMessageOptions` → `providerOptions: { anthropic: { cacheControl: { type: 'ephemeral' } } }` on the message
- `Prompt.ToolMessage (const)` → `await use(decode(toolModelMessageSchema)(input))`
- `Prompt.Message (type)` → `import type { ModelMessage } from 'ai'`
- `Prompt.Message (const)` → `await use(decode(modelMessageSchema)(input))`
- `Prompt.Prompt (interface)` → `ModelMessage[]`
- `Prompt.Prompt (const)` → `await use(decode(z.array(modelMessageSchema))(input))`
- `Prompt.RawInput` → `prompt: string | ModelMessage[]` or `messages: ModelMessage[]` on the call
- `Prompt.fromResponseParts` → `history.push(...result.responseMessages)`
- `Prompt.setSystem` → `generate({ instructions: 'You are a billing assistant.', messages })`
- `Prompt.prependSystem` → `generate({ instructions: extra + '\n\n' + base, messages })`
- `Prompt.appendSystem` → `generate({ instructions: base + '\n\n' + extra, messages })`

## Use these instead

`Prompt`: message data. The SDK's message types are plain objects, which is the whole API.

- [ai](https://www.npmjs.com/package/ai): `ModelMessage` and its part types, `modelMessageSchema`, `pruneMessages`, `convertToModelMessages` (from UI messages). Fits because: plain JSON-shaped data: build with literals, store with `JSON.stringify`, check with `decode`
- [zod](https://www.npmjs.com/package/zod): needed to wrap the SDK's message schema in an array (`z.array(modelMessageSchema)`; a valibot `z.array` cannot hold a zod schema). Fits because: the SDK's schemas are Zod schemas; they are Standard Schemas, so they work with `decode` unchanged
- [@ai-sdk/provider](https://www.npmjs.com/package/@ai-sdk/provider): `SharedV4ProviderOptions` and the provider-level prompt types, for provider authors. Fits because: types only

## Notes and gaps

- Validator dialect: everywhere else these files show valibot. Here the schemas come from the SDK and are Zod, so the snippets use `z.array()` around them. `decode(schema)` is validator-neutral, which is the point of Standard Schema (DL-03).
- System text: upstream keeps system messages inside the prompt and offers three combinators to edit them. The SDK takes `instructions` beside the messages (system messages inside `messages` need `allowSystemInMessages`), so stored history stays free of instructions and the combinators become string concatenation.
- Images: upstream models images as file parts. The SDK has both `{ type: 'image', image }` and `{ type: 'file', data, mediaType }`; either works for image input.
- Binary data and storage: a `Uint8Array` inside a file part does not survive `JSON.stringify`. Store a base64 string (`bytes.toBase64()` on ES2026 runtimes, `Buffer.from(bytes).toString('base64')` on Node 24; C17 runtime-floor note) or a URL.
- Related: conversation state is Q-C07-06: conversation state. Upstream ships a stateful `Chat` with history, export / import and a persistence service. The AI SDK keeps history as a plain `ModelMessage[]` that the caller owns. Candidates: (a) nothing ships: an array in a variable, `JSON.stringify` to the app's own `KeyValueStore` port (this file set assumes this); (b) a small `conversation(store, id)` helper in the AI recipe (`airlocks/ai.ts`) that loads, appends `result.responseMessages` and saves, which needs the general KV port of Q-C25-01 and the stored-failure answer of Q-C11-09

---
<!-- file: api/packages/effect/ai/Response.md -->

# packages/effect/ai/Response → better-effect

Upstream purpose: The data model for what comes back from a model: about twenty part kinds covering complete text and reasoning, their streaming start / delta / end forms, streamed tool parameters, tool calls, tool results (success or failure), tool approval requests, files, document and URL sources, response metadata, the finish marker with usage and finish reason, and an in-band error part. As in the prompt module every part has a decoded interface, an encoded interface, a provider-metadata interface and a schema; schemas for tool calls and results are built per toolkit so that parameters and results are typed.

Module disposition: out-of-scope (recipe: airlocks/ai.ts; Q-P3-18 open: disposition word) → the AI SDK's result data: `GenerateTextResult` accessors (`text`, `toolCalls`, `toolResults`, `usage`, `finishReason`, `content`) and `TextStreamPart` values from `result.stream`, both typed from the tools object. No schemas in-process; over the wire the SDK's UI message stream is the format

Package fate: see package summary (`ai/index`): the `effect/unstable/ai` subpath becomes the AI recipe (`airlocks/ai.ts`) over the Vercel AI SDK (proposed, N-C07-01) and the MCP recipes (`airlocks/mcp-client.ts`, `airlocks/mcp-server.ts`) over the official MCP SDK (proposed, N-C07-06); AG-UI, tokenizers and agent frameworks are out of scope. There is no `@better-effect/ai` (DL-05)

## Exports (111)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `isPart` | const | `not-needed` | `switch (part.type) { case 'text-delta': … }` | Parts are a discriminated union on `type` |
| `AnyPart` | type | `out-of-scope` | `TextStreamPart<typeof tools> \| ContentPart<typeof tools>` from `ai` | Streaming parts and final content parts are two SDK unions; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `AnyPartEncoded` | type | `not-needed` | `JSON.stringify(value)` is the encoding: the same object; parts are plain data | No separate encoded form. `providerMetadata` and tool inputs are JSON values already |
| `AllParts` | type | `out-of-scope` | `TextStreamPart<typeof tools> \| ContentPart<typeof tools>` | Typed by the tools object, so `part.input` of a `tool-call` is the tool's input type; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `AllPartsEncoded` | type | `not-needed` | `JSON.stringify(value)` is the encoding: the same object; parts are plain data | No separate encoded form. `providerMetadata` and tool inputs are JSON values already |
| `AllParts` | const | `not-needed` | Nothing to write in-process: response parts are produced by the SDK, already typed. To send them to a browser use the SDK's UI stream (`result.toUIMessageStreamResponse()`) and `uiMessageChunkSchema()` on the other side | Upstream needs schemas because its parts cross its own RPC and persistence layers. Here the wire format between server and UI is the SDK's UI message stream |
| `Part` | type | `out-of-scope` | `ContentPart<typeof tools>` from `ai`: the elements of `result.content` | Non-streaming parts: text, reasoning, source, file, tool-call, tool-result, tool-error, approval request; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `PartEncoded` | type | `not-needed` | `JSON.stringify(value)` is the encoding: the same object; parts are plain data | No separate encoded form. `providerMetadata` and tool inputs are JSON values already |
| `Part` | const | `not-needed` | Nothing to write in-process: content parts are produced by the SDK, already typed. To send them to a browser use the SDK's UI stream (`result.toUIMessageStreamResponse()`) and `uiMessageChunkSchema()` on the other side | Upstream needs schemas because its parts cross its own RPC and persistence layers. Here the wire format between server and UI is the SDK's UI message stream |
| `StreamPart` | type | `out-of-scope` | `TextStreamPart<typeof tools>` from `ai`: the elements of `result.stream` | Streaming parts; see `LanguageModel.streamText` for how failures appear in the stream; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `StreamPartEncoded` | type | `not-needed` | `JSON.stringify(value)` is the encoding: the same object; parts are plain data | No separate encoded form. `providerMetadata` and tool inputs are JSON values already |
| `StreamPart` | const | `out-of-scope` | Server: `return result.toUIMessageStreamResponse()`. Client or test: `decode(uiMessageChunkSchema())(chunk)` | The schema-checked wire format for streamed parts is the SDK's UI message chunk, not the in-process part; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `ToolCallParts` | type | `out-of-scope` | `TypedToolCall<typeof tools>` from `ai` | Union of typed tool calls; recipe: airlocks/ai-tools.ts (Q-P3-18 open: disposition word) |
| `ToolParametersMode` | type | `not-needed` | Nothing to write; a call to a `dynamicTool` has `dynamic: true` and `input: unknown` | Upstream's decoded / deferred switch is a field on the part |
| `ToolResultParts` | type | `out-of-scope` | `TypedToolResult<typeof tools>` from `ai` | Union of typed tool results; recipe: airlocks/ai-tools.ts (Q-P3-18 open: disposition word) |
| `ProviderMetadata` | const | `not-needed` | Nothing to write; `part.providerMetadata` is a JSON record | No schema for provider blobs |
| `ProviderMetadata` | type | `out-of-scope` | `import type { ProviderMetadata } from 'ai'` | Open record keyed by provider name; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `BasePart` | interface | `not-needed` | Nothing to write; every part has `type` and optional `providerMetadata` | Base interface |
| `BasePartEncoded` | interface | `not-needed` | Nothing to write | Base interface |
| `makePart` | const | `not-needed` | Nothing to construct in application code. In tests the mock model returns content: `new MockLanguageModelV4({ doGenerate: async () => ({ content: [{ type: 'text', text: 'ok' }], finishReason, usage, warnings: [] }) })` | Response parts are outputs; only tests and provider authors create them |
| `ConstructorParams` | type | `not-needed` | Nothing to write | Type-level helper for the constructors |
| `TextPart` | interface | `out-of-scope` | `{ type: 'text', text }` in `result.content`; all of it: `result.text` | SDK part, a plain object; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `TextPartEncoded` | interface | `not-needed` | `JSON.stringify(value)` is the encoding: the same object; parts are plain data | No separate encoded form. `providerMetadata` and tool inputs are JSON values already |
| `TextPartMetadata` | interface | `out-of-scope` | `part.providerMetadata?.anthropic` | `ProviderMetadata` from `ai`: an open record keyed by provider name; the provider package documents its keys; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `TextPart` | const | `not-needed` | Nothing to write in-process: these parts are produced by the SDK, already typed. To send them to a browser use the SDK's UI stream (`result.toUIMessageStreamResponse()`) and `uiMessageChunkSchema()` on the other side | Upstream needs schemas because its parts cross its own RPC and persistence layers. Here the wire format between server and UI is the SDK's UI message stream |
| `TextStartPart` | interface | `out-of-scope` | `{ type: 'text-start', id }` | Streaming text is bracketed by start and end parts with the same `id`; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `TextStartPartEncoded` | interface | `not-needed` | `JSON.stringify(value)` is the encoding: the same object; parts are plain data | No separate encoded form. `providerMetadata` and tool inputs are JSON values already |
| `TextStartPartMetadata` | interface | `out-of-scope` | `part.providerMetadata?.anthropic` | `ProviderMetadata` from `ai`: an open record keyed by provider name; the provider package documents its keys; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `TextStartPart` | const | `not-needed` | Nothing to write in-process: these parts are produced by the SDK, already typed. To send them to a browser use the SDK's UI stream (`result.toUIMessageStreamResponse()`) and `uiMessageChunkSchema()` on the other side | Upstream needs schemas because its parts cross its own RPC and persistence layers. Here the wire format between server and UI is the SDK's UI message stream |
| `TextDeltaPart` | interface | `out-of-scope` | `{ type: 'text-delta', id, text }` | Note the field is `text`; upstream calls it `delta`; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `TextDeltaPartEncoded` | interface | `not-needed` | `JSON.stringify(value)` is the encoding: the same object; parts are plain data | No separate encoded form. `providerMetadata` and tool inputs are JSON values already |
| `TextDeltaPartMetadata` | interface | `out-of-scope` | `part.providerMetadata?.anthropic` | `ProviderMetadata` from `ai`: an open record keyed by provider name; the provider package documents its keys; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `TextDeltaPart` | const | `not-needed` | Nothing to write in-process: these parts are produced by the SDK, already typed. To send them to a browser use the SDK's UI stream (`result.toUIMessageStreamResponse()`) and `uiMessageChunkSchema()` on the other side | Upstream needs schemas because its parts cross its own RPC and persistence layers. Here the wire format between server and UI is the SDK's UI message stream |
| `TextEndPart` | interface | `out-of-scope` | `{ type: 'text-end', id }` | SDK part, a plain object; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `TextEndPartEncoded` | interface | `not-needed` | `JSON.stringify(value)` is the encoding: the same object; parts are plain data | No separate encoded form. `providerMetadata` and tool inputs are JSON values already |
| `TextEndPartMetadata` | interface | `out-of-scope` | `part.providerMetadata?.anthropic` | `ProviderMetadata` from `ai`: an open record keyed by provider name; the provider package documents its keys; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `TextEndPart` | const | `not-needed` | Nothing to write in-process: these parts are produced by the SDK, already typed. To send them to a browser use the SDK's UI stream (`result.toUIMessageStreamResponse()`) and `uiMessageChunkSchema()` on the other side | Upstream needs schemas because its parts cross its own RPC and persistence layers. Here the wire format between server and UI is the SDK's UI message stream |
| `ReasoningPart` | interface | `out-of-scope` | `{ type: 'reasoning', text }` in `result.content`; all of it: `result.reasoningText` | SDK part, a plain object; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `ReasoningPartEncoded` | interface | `not-needed` | `JSON.stringify(value)` is the encoding: the same object; parts are plain data | No separate encoded form. `providerMetadata` and tool inputs are JSON values already |
| `ReasoningPartMetadata` | interface | `out-of-scope` | `part.providerMetadata?.anthropic` | `ProviderMetadata` from `ai`: an open record keyed by provider name; the provider package documents its keys; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `ReasoningPart` | const | `not-needed` | Nothing to write in-process: these parts are produced by the SDK, already typed. To send them to a browser use the SDK's UI stream (`result.toUIMessageStreamResponse()`) and `uiMessageChunkSchema()` on the other side | Upstream needs schemas because its parts cross its own RPC and persistence layers. Here the wire format between server and UI is the SDK's UI message stream |
| `ReasoningStartPart` | interface | `out-of-scope` | `{ type: 'reasoning-start', id }` | SDK part, a plain object; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `ReasoningStartPartEncoded` | interface | `not-needed` | `JSON.stringify(value)` is the encoding: the same object; parts are plain data | No separate encoded form. `providerMetadata` and tool inputs are JSON values already |
| `ReasoningStartPartMetadata` | interface | `out-of-scope` | `part.providerMetadata?.anthropic` | `ProviderMetadata` from `ai`: an open record keyed by provider name; the provider package documents its keys; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `ReasoningStartPart` | const | `not-needed` | Nothing to write in-process: these parts are produced by the SDK, already typed. To send them to a browser use the SDK's UI stream (`result.toUIMessageStreamResponse()`) and `uiMessageChunkSchema()` on the other side | Upstream needs schemas because its parts cross its own RPC and persistence layers. Here the wire format between server and UI is the SDK's UI message stream |
| `ReasoningDeltaPart` | interface | `out-of-scope` | `{ type: 'reasoning-delta', id, text }` | SDK part, a plain object; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `ReasoningDeltaPartEncoded` | interface | `not-needed` | `JSON.stringify(value)` is the encoding: the same object; parts are plain data | No separate encoded form. `providerMetadata` and tool inputs are JSON values already |
| `ReasoningDeltaPartMetadata` | interface | `out-of-scope` | `part.providerMetadata?.anthropic` | `ProviderMetadata` from `ai`: an open record keyed by provider name; the provider package documents its keys; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `ReasoningDeltaPart` | const | `not-needed` | Nothing to write in-process: these parts are produced by the SDK, already typed. To send them to a browser use the SDK's UI stream (`result.toUIMessageStreamResponse()`) and `uiMessageChunkSchema()` on the other side | Upstream needs schemas because its parts cross its own RPC and persistence layers. Here the wire format between server and UI is the SDK's UI message stream |
| `ReasoningEndPart` | interface | `out-of-scope` | `{ type: 'reasoning-end', id }` | SDK part, a plain object; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `ReasoningEndPartEncoded` | interface | `not-needed` | `JSON.stringify(value)` is the encoding: the same object; parts are plain data | No separate encoded form. `providerMetadata` and tool inputs are JSON values already |
| `ReasoningEndPartMetadata` | interface | `out-of-scope` | `part.providerMetadata?.anthropic` | `ProviderMetadata` from `ai`: an open record keyed by provider name; the provider package documents its keys; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `ReasoningEndPart` | const | `not-needed` | Nothing to write in-process: these parts are produced by the SDK, already typed. To send them to a browser use the SDK's UI stream (`result.toUIMessageStreamResponse()`) and `uiMessageChunkSchema()` on the other side | Upstream needs schemas because its parts cross its own RPC and persistence layers. Here the wire format between server and UI is the SDK's UI message stream |
| `ToolParamsStartPart` | interface | `out-of-scope` | `{ type: 'tool-input-start', id, toolName }` | Upstream says tool params, the SDK says tool input; recipe: airlocks/ai-tools.ts (Q-P3-18 open: disposition word) |
| `ToolParamsStartPartEncoded` | interface | `not-needed` | `JSON.stringify(value)` is the encoding: the same object; parts are plain data | No separate encoded form. `providerMetadata` and tool inputs are JSON values already |
| `ToolParamsStartPartMetadata` | interface | `out-of-scope` | `part.providerMetadata?.anthropic` | `ProviderMetadata` from `ai`: an open record keyed by provider name; the provider package documents its keys; recipe: airlocks/ai-tools.ts (Q-P3-18 open: disposition word) |
| `ToolParamsStartPart` | const | `not-needed` | Nothing to write in-process: these parts are produced by the SDK, already typed. To send them to a browser use the SDK's UI stream (`result.toUIMessageStreamResponse()`) and `uiMessageChunkSchema()` on the other side | Upstream needs schemas because its parts cross its own RPC and persistence layers. Here the wire format between server and UI is the SDK's UI message stream |
| `ToolParamsDeltaPart` | interface | `out-of-scope` | `{ type: 'tool-input-delta', id, delta }` | A fragment of the JSON text of the tool input; recipe: airlocks/ai-tools.ts (Q-P3-18 open: disposition word) |
| `ToolParamsDeltaPartEncoded` | interface | `not-needed` | `JSON.stringify(value)` is the encoding: the same object; parts are plain data | No separate encoded form. `providerMetadata` and tool inputs are JSON values already |
| `ToolParamsDeltaPartMetadata` | interface | `out-of-scope` | `part.providerMetadata?.anthropic` | `ProviderMetadata` from `ai`: an open record keyed by provider name; the provider package documents its keys; recipe: airlocks/ai-tools.ts (Q-P3-18 open: disposition word) |
| `ToolParamsDeltaPart` | const | `not-needed` | Nothing to write in-process: these parts are produced by the SDK, already typed. To send them to a browser use the SDK's UI stream (`result.toUIMessageStreamResponse()`) and `uiMessageChunkSchema()` on the other side | Upstream needs schemas because its parts cross its own RPC and persistence layers. Here the wire format between server and UI is the SDK's UI message stream |
| `ToolParamsEndPart` | interface | `out-of-scope` | `{ type: 'tool-input-end', id }` | SDK part, a plain object; recipe: airlocks/ai-tools.ts (Q-P3-18 open: disposition word) |
| `ToolParamsEndPartEncoded` | interface | `not-needed` | `JSON.stringify(value)` is the encoding: the same object; parts are plain data | No separate encoded form. `providerMetadata` and tool inputs are JSON values already |
| `ToolParamsEndPartMetadata` | interface | `out-of-scope` | `part.providerMetadata?.anthropic` | `ProviderMetadata` from `ai`: an open record keyed by provider name; the provider package documents its keys; recipe: airlocks/ai-tools.ts (Q-P3-18 open: disposition word) |
| `ToolParamsEndPart` | const | `not-needed` | Nothing to write in-process: these parts are produced by the SDK, already typed. To send them to a browser use the SDK's UI stream (`result.toUIMessageStreamResponse()`) and `uiMessageChunkSchema()` on the other side | Upstream needs schemas because its parts cross its own RPC and persistence layers. Here the wire format between server and UI is the SDK's UI message stream |
| `ToolCallPart` | interface | `out-of-scope` | `{ type: 'tool-call', toolCallId, toolName, input }` in `result.toolCalls` | SDK part, a plain object; recipe: airlocks/ai-tools.ts (Q-P3-18 open: disposition word) |
| `ToolCallPartEncoded` | interface | `not-needed` | `JSON.stringify(value)` is the encoding: the same object; parts are plain data | No separate encoded form. `providerMetadata` and tool inputs are JSON values already |
| `ToolCallPartMetadata` | interface | `out-of-scope` | `part.providerMetadata?.anthropic` | `ProviderMetadata` from `ai`: an open record keyed by provider name; the provider package documents its keys; recipe: airlocks/ai-tools.ts (Q-P3-18 open: disposition word) |
| `ToolCallPart` | const | `not-needed` | Nothing to write in-process: these parts are produced by the SDK, already typed. To send them to a browser use the SDK's UI stream (`result.toUIMessageStreamResponse()`) and `uiMessageChunkSchema()` on the other side | Upstream needs schemas because its parts cross its own RPC and persistence layers. Here the wire format between server and UI is the SDK's UI message stream |
| `toolCallPart` | const | `not-needed` | Nothing to construct in application code; in a mock model: `{ type: 'tool-call', toolCallId: 'c1', toolName: 'getInvoice', input: JSON.stringify({ id: '42' }) }` | At the provider level the input is JSON text; the SDK parses and validates it |
| `BaseToolResult` | interface | `not-needed` | Nothing to write; shared fields are `toolCallId`, `toolName`, `input` | Base interface |
| `ToolResultSuccess` | interface | `out-of-scope` | `{ type: 'tool-result', toolCallId, toolName, input, output }` in `result.toolResults` | `output` is typed from the tool; recipe: airlocks/ai-tools.ts (Q-P3-18 open: disposition word) |
| `ToolResultFailure` | interface | `out-of-scope` | `{ type: 'tool-error', toolCallId, toolName, input, error }` in `result.content`; a typed failure of an `toTool` is instead a normal result with `output: { kind: 'failure', tag, text }` (`ToolFailureOutput`, ⚑ Q-API-ai-07); the model sees `text` as an `error-text` result | A separate part type for a thrown tool; see Q-C07-04 for what `toTool` does with failures and defects; recipe: airlocks/ai-tools.ts (Q-P3-18 open: disposition word) |
| `ToolResultPart` | type | `out-of-scope` | `TypedToolResult<typeof tools>` for results, the `tool-error` member of `ContentPart<typeof tools>` for throws | Success and failure are two part types in the SDK, one union upstream; recipe: airlocks/ai-tools.ts (Q-P3-18 open: disposition word) |
| `ToolResultPartEncoded` | interface | `not-needed` | `JSON.stringify(value)` is the encoding: the same object; parts are plain data | No separate encoded form. `providerMetadata` and tool inputs are JSON values already |
| `ToolResultPartMetadata` | interface | `out-of-scope` | `part.providerMetadata?.anthropic` | `ProviderMetadata` from `ai`: an open record keyed by provider name; the provider package documents its keys; recipe: airlocks/ai-tools.ts (Q-P3-18 open: disposition word) |
| `ToolResultPart` | const | `not-needed` | Nothing to write in-process: tool results are produced by the SDK, already typed. To send them to a browser use the SDK's UI stream (`result.toUIMessageStreamResponse()`) and `uiMessageChunkSchema()` on the other side | Upstream needs schemas because its parts cross its own RPC and persistence layers. Here the wire format between server and UI is the SDK's UI message stream |
| `toolResultPart` | const | `not-needed` | Nothing to construct in application code; tool results are produced by running the tool | Only provider-executed tools return results from the model side |
| `ToolApprovalRequestPart` | interface | `out-of-scope` | `{ type: 'tool-approval-request', approvalId, toolCallId }` | SDK part, a plain object; recipe: airlocks/ai-tools.ts (Q-P3-18 open: disposition word) |
| `ToolApprovalRequestPartEncoded` | interface | `not-needed` | `JSON.stringify(value)` is the encoding: the same object; parts are plain data | No separate encoded form. `providerMetadata` and tool inputs are JSON values already |
| `ToolApprovalRequestPartMetadata` | interface | `out-of-scope` | `part.providerMetadata?.anthropic` | `ProviderMetadata` from `ai`: an open record keyed by provider name; the provider package documents its keys; recipe: airlocks/ai-tools.ts (Q-P3-18 open: disposition word) |
| `ToolApprovalRequestPart` | const | `not-needed` | Nothing to write in-process: these parts are produced by the SDK, already typed. To send them to a browser use the SDK's UI stream (`result.toUIMessageStreamResponse()`) and `uiMessageChunkSchema()` on the other side | Upstream needs schemas because its parts cross its own RPC and persistence layers. Here the wire format between server and UI is the SDK's UI message stream |
| `toolApprovalRequestPart` | const | `not-needed` | Nothing to construct; the SDK emits it when a tool has `needsApproval` | Output of the SDK |
| `FilePart` | interface | `out-of-scope` | `{ type: 'file', file }` with `file.mediaType`, `file.uint8Array`, `file.base64`; all of them: `result.files` | A generated file, with both byte and base64 views; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `FilePartEncoded` | interface | `not-needed` | `JSON.stringify(value)` is the encoding: the same object; parts are plain data | No separate encoded form. `providerMetadata` and tool inputs are JSON values already |
| `FilePartMetadata` | interface | `out-of-scope` | `part.providerMetadata?.anthropic` | `ProviderMetadata` from `ai`: an open record keyed by provider name; the provider package documents its keys; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `FilePart` | const | `not-needed` | Nothing to write in-process: these parts are produced by the SDK, already typed. To send them to a browser use the SDK's UI stream (`result.toUIMessageStreamResponse()`) and `uiMessageChunkSchema()` on the other side | Upstream needs schemas because its parts cross its own RPC and persistence layers. Here the wire format between server and UI is the SDK's UI message stream |
| `DocumentSourcePart` | interface | `out-of-scope` | `{ type: 'source', sourceType: 'document', id, mediaType, title }` in `result.sources` | SDK part, a plain object; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `DocumentSourcePartEncoded` | interface | `not-needed` | `JSON.stringify(value)` is the encoding: the same object; parts are plain data | No separate encoded form. `providerMetadata` and tool inputs are JSON values already |
| `DocumentSourcePartMetadata` | interface | `out-of-scope` | `part.providerMetadata?.anthropic` | `ProviderMetadata` from `ai`: an open record keyed by provider name; the provider package documents its keys; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `DocumentSourcePart` | const | `not-needed` | Nothing to write in-process: these parts are produced by the SDK, already typed. To send them to a browser use the SDK's UI stream (`result.toUIMessageStreamResponse()`) and `uiMessageChunkSchema()` on the other side | Upstream needs schemas because its parts cross its own RPC and persistence layers. Here the wire format between server and UI is the SDK's UI message stream |
| `UrlSourcePart` | interface | `out-of-scope` | `{ type: 'source', sourceType: 'url', id, url, title }` in `result.sources` | SDK part, a plain object; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `UrlSourcePartEncoded` | interface | `not-needed` | `JSON.stringify(value)` is the encoding: the same object; parts are plain data | No separate encoded form. `providerMetadata` and tool inputs are JSON values already |
| `UrlSourcePartMetadata` | interface | `out-of-scope` | `part.providerMetadata?.anthropic` | `ProviderMetadata` from `ai`: an open record keyed by provider name; the provider package documents its keys; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `UrlSourcePart` | const | `not-needed` | Nothing to write in-process: these parts are produced by the SDK, already typed. To send them to a browser use the SDK's UI stream (`result.toUIMessageStreamResponse()`) and `uiMessageChunkSchema()` on the other side | Upstream needs schemas because its parts cross its own RPC and persistence layers. Here the wire format between server and UI is the SDK's UI message stream |
| `HttpResponseDetails` | const | `out-of-scope` | `result.response.headers`, `result.response.id`, `result.response.modelId`, `result.response.timestamp` | Response details are on the result; on a failure they are on `APICallError` (see `AiError.HttpResponseDetails`); recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `ResponseMetadataPart` | interface | `out-of-scope` | `result.response` → `{ id, modelId, timestamp, headers }`; in a stream it is on the `finish-step` part: `part.response` | Not a part in the SDK; a field on the result and on each step; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `ResponseMetadataPartEncoded` | interface | `not-needed` | `JSON.stringify(value)` is the encoding: the same object; parts are plain data | No separate encoded form. `providerMetadata` and tool inputs are JSON values already |
| `ResponseMetadataPartMetadata` | interface | `out-of-scope` | `part.providerMetadata?.anthropic` | `ProviderMetadata` from `ai`: an open record keyed by provider name; the provider package documents its keys; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `ResponseMetadataPart` | const | `not-needed` | Nothing to write in-process: these parts are produced by the SDK, already typed. To send them to a browser use the SDK's UI stream (`result.toUIMessageStreamResponse()`) and `uiMessageChunkSchema()` on the other side | Upstream needs schemas because its parts cross its own RPC and persistence layers. Here the wire format between server and UI is the SDK's UI message stream |
| `FinishReason` | const | `not-needed` | Nothing to write; compare with string literals: `result.finishReason === 'length'` | No schema for a string union |
| `FinishReason` | type | `out-of-scope` | `import type { FinishReason } from 'ai'`: `'stop' \| 'length' \| 'content-filter' \| 'tool-calls' \| 'error' \| 'interrupted' \| 'other'` | The provider's own value is `result.rawFinishReason`; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `Usage` | class | `out-of-scope` | `result.usage` / `result.totalUsage`: `{ inputTokens, outputTokens, totalTokens, inputTokenDetails: { cacheReadTokens, cacheWriteTokens, noCacheTokens }, outputTokenDetails: { textTokens, reasoningTokens } }` | `LanguageModelUsage` from `ai`. Every count may be `undefined` when the provider does not report it; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `FinishPart` | interface | `out-of-scope` | `{ type: 'finish', finishReason, totalUsage }` in a stream; otherwise `result.finishReason`, `result.usage` | SDK part, a plain object; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `FinishPartEncoded` | interface | `not-needed` | `JSON.stringify(value)` is the encoding: the same object; parts are plain data | No separate encoded form. `providerMetadata` and tool inputs are JSON values already |
| `FinishPartMetadata` | interface | `out-of-scope` | `part.providerMetadata?.anthropic` | `ProviderMetadata` from `ai`: an open record keyed by provider name; the provider package documents its keys; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `FinishPart` | const | `not-needed` | Nothing to write in-process: these parts are produced by the SDK, already typed. To send them to a browser use the SDK's UI stream (`result.toUIMessageStreamResponse()`) and `uiMessageChunkSchema()` on the other side | Upstream needs schemas because its parts cross its own RPC and persistence layers. Here the wire format between server and UI is the SDK's UI message stream |
| `ErrorPart` | interface | `out-of-scope` | `{ type: 'error', error }` in a stream (`error` is `unknown`): `if (part.type === 'error') return fail(toAiFailure(part.error))` | The SDK reports stream failures in-band and never throws from the stream. How better-effect surfaces that is Q-C08-10 (see `LanguageModel.streamText`); recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `ErrorPartEncoded` | interface | `not-needed` | `JSON.stringify(value)` is the encoding: the same object; parts are plain data | No separate encoded form. `providerMetadata` and tool inputs are JSON values already |
| `ErrorPartMetadata` | interface | `out-of-scope` | `part.providerMetadata?.anthropic` | `ProviderMetadata` from `ai`: an open record keyed by provider name; the provider package documents its keys; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `ErrorPart` | const | `not-needed` | Nothing to write in-process: these parts are produced by the SDK, already typed. To send them to a browser use the SDK's UI stream (`result.toUIMessageStreamResponse()`) and `uiMessageChunkSchema()` on the other side | Upstream needs schemas because its parts cross its own RPC and persistence layers. Here the wire format between server and UI is the SDK's UI message stream |

## You already have this

One hundred and eleven exports, four per part, so that a `text-delta` can be decoded, encoded, annotated and validated. Most programs wanted `part.text`.

**The concept is gone; write this instead** (`not-needed`, 58)

- `Response.isPart` → `switch (part.type) { case 'text-delta': … }`
- `Response.AnyPartEncoded` → `JSON.stringify(value)` is the encoding: the same object; parts are plain data
- `Response.AllPartsEncoded` → `JSON.stringify(value)` is the encoding: the same object; parts are plain data
- `Response.AllParts (const)` → Nothing to write in-process: response parts are produced by the SDK, already typed. To send them to a browser use the SDK's UI stream (`result.toUIMessageStreamResponse()`) and `uiMessageChunkSchema()` on the other side
- `Response.PartEncoded` → `JSON.stringify(value)` is the encoding: the same object; parts are plain data
- `Response.Part (const)` → Nothing to write in-process: content parts are produced by the SDK, already typed. To send them to a browser use the SDK's UI stream (`result.toUIMessageStreamResponse()`) and `uiMessageChunkSchema()` on the other side
- `Response.StreamPartEncoded` → `JSON.stringify(value)` is the encoding: the same object; parts are plain data
- `Response.ToolParametersMode` → Nothing to write; a call to a `dynamicTool` has `dynamic: true` and `input: unknown`
- `Response.ProviderMetadata (const)` → Nothing to write; `part.providerMetadata` is a JSON record
- `Response.BasePart` → Nothing to write; every part has `type` and optional `providerMetadata`
- `Response.BasePartEncoded` → Nothing to write
- `Response.makePart` → Nothing to construct in application code. In tests the mock model returns content: `new MockLanguageModelV4({ doGenerate: async () => ({ content: [{ type: 'text', text: 'ok' }], finishReason, usage, warnings: [] }) })`
- `Response.ConstructorParams` → Nothing to write
- `Response.TextPartEncoded` → `JSON.stringify(value)` is the encoding: the same object; parts are plain data
- `Response.TextPart (const)` → Nothing to write in-process: these parts are produced by the SDK, already typed. To send them to a browser use the SDK's UI stream (`result.toUIMessageStreamResponse()`) and `uiMessageChunkSchema()` on the other side
- `Response.TextStartPartEncoded` → `JSON.stringify(value)` is the encoding: the same object; parts are plain data
- `Response.TextStartPart (const)` → Nothing to write in-process: these parts are produced by the SDK, already typed. To send them to a browser use the SDK's UI stream (`result.toUIMessageStreamResponse()`) and `uiMessageChunkSchema()` on the other side
- `Response.TextDeltaPartEncoded` → `JSON.stringify(value)` is the encoding: the same object; parts are plain data
- `Response.TextDeltaPart (const)` → Nothing to write in-process: these parts are produced by the SDK, already typed. To send them to a browser use the SDK's UI stream (`result.toUIMessageStreamResponse()`) and `uiMessageChunkSchema()` on the other side
- `Response.TextEndPartEncoded` → `JSON.stringify(value)` is the encoding: the same object; parts are plain data
- `Response.TextEndPart (const)` → Nothing to write in-process: these parts are produced by the SDK, already typed. To send them to a browser use the SDK's UI stream (`result.toUIMessageStreamResponse()`) and `uiMessageChunkSchema()` on the other side
- `Response.ReasoningPartEncoded` → `JSON.stringify(value)` is the encoding: the same object; parts are plain data
- `Response.ReasoningPart (const)` → Nothing to write in-process: these parts are produced by the SDK, already typed. To send them to a browser use the SDK's UI stream (`result.toUIMessageStreamResponse()`) and `uiMessageChunkSchema()` on the other side
- `Response.ReasoningStartPartEncoded` → `JSON.stringify(value)` is the encoding: the same object; parts are plain data
- `Response.ReasoningStartPart (const)` → Nothing to write in-process: these parts are produced by the SDK, already typed. To send them to a browser use the SDK's UI stream (`result.toUIMessageStreamResponse()`) and `uiMessageChunkSchema()` on the other side
- `Response.ReasoningDeltaPartEncoded` → `JSON.stringify(value)` is the encoding: the same object; parts are plain data
- `Response.ReasoningDeltaPart (const)` → Nothing to write in-process: these parts are produced by the SDK, already typed. To send them to a browser use the SDK's UI stream (`result.toUIMessageStreamResponse()`) and `uiMessageChunkSchema()` on the other side
- `Response.ReasoningEndPartEncoded` → `JSON.stringify(value)` is the encoding: the same object; parts are plain data
- `Response.ReasoningEndPart (const)` → Nothing to write in-process: these parts are produced by the SDK, already typed. To send them to a browser use the SDK's UI stream (`result.toUIMessageStreamResponse()`) and `uiMessageChunkSchema()` on the other side
- `Response.ToolParamsStartPartEncoded` → `JSON.stringify(value)` is the encoding: the same object; parts are plain data
- `Response.ToolParamsStartPart (const)` → Nothing to write in-process: these parts are produced by the SDK, already typed. To send them to a browser use the SDK's UI stream (`result.toUIMessageStreamResponse()`) and `uiMessageChunkSchema()` on the other side
- `Response.ToolParamsDeltaPartEncoded` → `JSON.stringify(value)` is the encoding: the same object; parts are plain data
- `Response.ToolParamsDeltaPart (const)` → Nothing to write in-process: these parts are produced by the SDK, already typed. To send them to a browser use the SDK's UI stream (`result.toUIMessageStreamResponse()`) and `uiMessageChunkSchema()` on the other side
- `Response.ToolParamsEndPartEncoded` → `JSON.stringify(value)` is the encoding: the same object; parts are plain data
- `Response.ToolParamsEndPart (const)` → Nothing to write in-process: these parts are produced by the SDK, already typed. To send them to a browser use the SDK's UI stream (`result.toUIMessageStreamResponse()`) and `uiMessageChunkSchema()` on the other side
- `Response.ToolCallPartEncoded` → `JSON.stringify(value)` is the encoding: the same object; parts are plain data
- `Response.ToolCallPart (const)` → Nothing to write in-process: these parts are produced by the SDK, already typed. To send them to a browser use the SDK's UI stream (`result.toUIMessageStreamResponse()`) and `uiMessageChunkSchema()` on the other side
- `Response.toolCallPart` → Nothing to construct in application code; in a mock model: `{ type: 'tool-call', toolCallId: 'c1', toolName: 'getInvoice', input: JSON.stringify({ id: '42' }) }`
- `Response.BaseToolResult` → Nothing to write; shared fields are `toolCallId`, `toolName`, `input`
- `Response.ToolResultPartEncoded` → `JSON.stringify(value)` is the encoding: the same object; parts are plain data
- `Response.ToolResultPart (const)` → Nothing to write in-process: tool results are produced by the SDK, already typed. To send them to a browser use the SDK's UI stream (`result.toUIMessageStreamResponse()`) and `uiMessageChunkSchema()` on the other side
- `Response.toolResultPart` → Nothing to construct in application code; tool results are produced by running the tool
- `Response.ToolApprovalRequestPartEncoded` → `JSON.stringify(value)` is the encoding: the same object; parts are plain data
- `Response.ToolApprovalRequestPart (const)` → Nothing to write in-process: these parts are produced by the SDK, already typed. To send them to a browser use the SDK's UI stream (`result.toUIMessageStreamResponse()`) and `uiMessageChunkSchema()` on the other side
- `Response.toolApprovalRequestPart` → Nothing to construct; the SDK emits it when a tool has `needsApproval`
- `Response.FilePartEncoded` → `JSON.stringify(value)` is the encoding: the same object; parts are plain data
- `Response.FilePart (const)` → Nothing to write in-process: these parts are produced by the SDK, already typed. To send them to a browser use the SDK's UI stream (`result.toUIMessageStreamResponse()`) and `uiMessageChunkSchema()` on the other side
- `Response.DocumentSourcePartEncoded` → `JSON.stringify(value)` is the encoding: the same object; parts are plain data
- `Response.DocumentSourcePart (const)` → Nothing to write in-process: these parts are produced by the SDK, already typed. To send them to a browser use the SDK's UI stream (`result.toUIMessageStreamResponse()`) and `uiMessageChunkSchema()` on the other side
- `Response.UrlSourcePartEncoded` → `JSON.stringify(value)` is the encoding: the same object; parts are plain data
- `Response.UrlSourcePart (const)` → Nothing to write in-process: these parts are produced by the SDK, already typed. To send them to a browser use the SDK's UI stream (`result.toUIMessageStreamResponse()`) and `uiMessageChunkSchema()` on the other side
- `Response.ResponseMetadataPartEncoded` → `JSON.stringify(value)` is the encoding: the same object; parts are plain data
- `Response.ResponseMetadataPart (const)` → Nothing to write in-process: these parts are produced by the SDK, already typed. To send them to a browser use the SDK's UI stream (`result.toUIMessageStreamResponse()`) and `uiMessageChunkSchema()` on the other side
- `Response.FinishReason (const)` → Nothing to write; compare with string literals: `result.finishReason === 'length'`
- `Response.FinishPartEncoded` → `JSON.stringify(value)` is the encoding: the same object; parts are plain data
- `Response.FinishPart (const)` → Nothing to write in-process: these parts are produced by the SDK, already typed. To send them to a browser use the SDK's UI stream (`result.toUIMessageStreamResponse()`) and `uiMessageChunkSchema()` on the other side
- `Response.ErrorPartEncoded` → `JSON.stringify(value)` is the encoding: the same object; parts are plain data
- `Response.ErrorPart (const)` → Nothing to write in-process: these parts are produced by the SDK, already typed. To send them to a browser use the SDK's UI stream (`result.toUIMessageStreamResponse()`) and `uiMessageChunkSchema()` on the other side

**Done by a recipe over the library you already picked** (`out-of-scope`, recipe (Q-P3-18), 53)

- `Response.AnyPart` → `TextStreamPart<typeof tools> | ContentPart<typeof tools>` from `ai`
- `Response.AllParts (type)` → `TextStreamPart<typeof tools> | ContentPart<typeof tools>`
- `Response.Part (type)` → `ContentPart<typeof tools>` from `ai`: the elements of `result.content`
- `Response.StreamPart (type)` → `TextStreamPart<typeof tools>` from `ai`: the elements of `result.stream`
- `Response.StreamPart (const)` → Server: `return result.toUIMessageStreamResponse()`. Client or test: `decode(uiMessageChunkSchema())(chunk)`
- `Response.ToolCallParts` → `TypedToolCall<typeof tools>` from `ai`
- `Response.ToolResultParts` → `TypedToolResult<typeof tools>` from `ai`
- `Response.ProviderMetadata (type)` → `import type { ProviderMetadata } from 'ai'`
- `Response.TextPart (interface)` → `{ type: 'text', text }` in `result.content`; all of it: `result.text`
- `Response.TextPartMetadata` → `part.providerMetadata?.anthropic`
- `Response.TextStartPart (interface)` → `{ type: 'text-start', id }`
- `Response.TextStartPartMetadata` → `part.providerMetadata?.anthropic`
- `Response.TextDeltaPart (interface)` → `{ type: 'text-delta', id, text }`
- `Response.TextDeltaPartMetadata` → `part.providerMetadata?.anthropic`
- `Response.TextEndPart (interface)` → `{ type: 'text-end', id }`
- `Response.TextEndPartMetadata` → `part.providerMetadata?.anthropic`
- `Response.ReasoningPart (interface)` → `{ type: 'reasoning', text }` in `result.content`; all of it: `result.reasoningText`
- `Response.ReasoningPartMetadata` → `part.providerMetadata?.anthropic`
- `Response.ReasoningStartPart (interface)` → `{ type: 'reasoning-start', id }`
- `Response.ReasoningStartPartMetadata` → `part.providerMetadata?.anthropic`
- `Response.ReasoningDeltaPart (interface)` → `{ type: 'reasoning-delta', id, text }`
- `Response.ReasoningDeltaPartMetadata` → `part.providerMetadata?.anthropic`
- `Response.ReasoningEndPart (interface)` → `{ type: 'reasoning-end', id }`
- `Response.ReasoningEndPartMetadata` → `part.providerMetadata?.anthropic`
- `Response.ToolParamsStartPart (interface)` → `{ type: 'tool-input-start', id, toolName }`
- `Response.ToolParamsStartPartMetadata` → `part.providerMetadata?.anthropic`
- `Response.ToolParamsDeltaPart (interface)` → `{ type: 'tool-input-delta', id, delta }`
- `Response.ToolParamsDeltaPartMetadata` → `part.providerMetadata?.anthropic`
- `Response.ToolParamsEndPart (interface)` → `{ type: 'tool-input-end', id }`
- `Response.ToolParamsEndPartMetadata` → `part.providerMetadata?.anthropic`
- `Response.ToolCallPart (interface)` → `{ type: 'tool-call', toolCallId, toolName, input }` in `result.toolCalls`
- `Response.ToolCallPartMetadata` → `part.providerMetadata?.anthropic`
- `Response.ToolResultSuccess` → `{ type: 'tool-result', toolCallId, toolName, input, output }` in `result.toolResults`
- `Response.ToolResultFailure` → `{ type: 'tool-error', toolCallId, toolName, input, error }` in `result.content`; a typed failure of an `toTool` is instead a normal result with `output: { kind: 'failure', tag, text }` (`ToolFailureOutput`, ⚑ Q-API-ai-07); the model sees `text` as an `error-text` result
- `Response.ToolResultPart (type)` → `TypedToolResult<typeof tools>` for results, the `tool-error` member of `ContentPart<typeof tools>` for throws
- `Response.ToolResultPartMetadata` → `part.providerMetadata?.anthropic`
- `Response.ToolApprovalRequestPart (interface)` → `{ type: 'tool-approval-request', approvalId, toolCallId }`
- `Response.ToolApprovalRequestPartMetadata` → `part.providerMetadata?.anthropic`
- `Response.FilePart (interface)` → `{ type: 'file', file }` with `file.mediaType`, `file.uint8Array`, `file.base64`; all of them: `result.files`
- `Response.FilePartMetadata` → `part.providerMetadata?.anthropic`
- `Response.DocumentSourcePart (interface)` → `{ type: 'source', sourceType: 'document', id, mediaType, title }` in `result.sources`
- `Response.DocumentSourcePartMetadata` → `part.providerMetadata?.anthropic`
- `Response.UrlSourcePart (interface)` → `{ type: 'source', sourceType: 'url', id, url, title }` in `result.sources`
- `Response.UrlSourcePartMetadata` → `part.providerMetadata?.anthropic`
- `Response.HttpResponseDetails` → `result.response.headers`, `result.response.id`, `result.response.modelId`, `result.response.timestamp`
- `Response.ResponseMetadataPart (interface)` → `result.response` → `{ id, modelId, timestamp, headers }`; in a stream it is on the `finish-step` part: `part.response`
- `Response.ResponseMetadataPartMetadata` → `part.providerMetadata?.anthropic`
- `Response.FinishReason (type)` → `import type { FinishReason } from 'ai'`: `'stop' | 'length' | 'content-filter' | 'tool-calls' | 'error' | 'interrupted' | 'other'`
- `Response.Usage` → `result.usage` / `result.totalUsage`: `{ inputTokens, outputTokens, totalTokens, inputTokenDetails: { cacheReadTokens, cacheWriteTokens, noCacheTokens }, outputTokenDetails: { textTokens, reasoningTokens } }`
- `Response.FinishPart (interface)` → `{ type: 'finish', finishReason, totalUsage }` in a stream; otherwise `result.finishReason`, `result.usage`
- `Response.FinishPartMetadata` → `part.providerMetadata?.anthropic`
- `Response.ErrorPart (interface)` → `{ type: 'error', error }` in a stream (`error` is `unknown`): `if (part.type === 'error') return fail(toAiFailure(part.error))`
- `Response.ErrorPartMetadata` → `part.providerMetadata?.anthropic`

## Use these instead

`Response`: result data. The SDK types it from your tools object and hands it over as plain objects.

- [ai](https://www.npmjs.com/package/ai): `GenerateTextResult`, `TextStreamPart`, `ContentPart`, `TypedToolCall` / `TypedToolResult`, `LanguageModelUsage`, UI message stream helpers. Fits because: discriminated unions on `type`; the stream is a Web `ReadableStream` that is also async-iterable, so `@better-effect/stream` operators apply
- [@ai-sdk/react](https://www.npmjs.com/package/@ai-sdk/react): consumes the UI message stream in a browser (`useChat`). Fits because: the documented wire format for streamed parts, so you do not design one
- [eventsource-parser](https://www.npmjs.com/package/eventsource-parser): parse the SSE response yourself when the consumer is not an SDK client. Fits because: a `TransformStream`; composes with `@better-effect/stream`

## Notes and gaps

- Name changes to expect when porting: tool params → tool input (`tool-input-start` / `-delta` / `-end`, `input` on calls); `delta` → `text` on text and reasoning deltas; document / URL source parts → one `source` part with `sourceType`; the response-metadata part → `result.response`.
- Parts the SDK has and upstream does not: `start`, `start-step`, `finish-step` (step boundaries of a tool loop), `tool-error`, `tool-output-denied`, `abort`, `raw`. A `switch` over `part.type` with a `default` branch that ignores the rest is the forward-compatible way to consume the stream.
- Streams and `@better-effect/stream`: `result.stream` is a `ReadableStream<TextStreamPart>`; text only is `filter` + `map` (N-C08-05): `map(filter(parts, (p) => p.type === 'text-delta'), (p) => p.text)`, or the SDK's own `result.textStream`.
- Stream failures: Q-C08-10 (existing, user-owned core semantics): how a stream ends with a typed failure. The SDK's in-band `error` part is one of the candidate shapes for that question, already in production use; evidence, not a decision

---
<!-- file: api/packages/effect/ai/ResponseIdTracker.md -->

# packages/effect/ai/ResponseIdTracker → better-effect

Upstream purpose: An in-memory tracker that remembers which prompt parts were already sent under which provider response id, so that the next request can send only the new messages plus a previous-response id (for providers that keep conversation state server-side) instead of the whole history.

Module disposition: out-of-scope (recipe: airlocks/ai.ts; Q-P3-18 open: disposition word) → a provider option on the call: keep the last response id in a variable and pass it back through `providerOptions` (for OpenAI's Responses API: `providerOptions: { openai: { previousResponseId } }`), sending only the new messages

Package fate: see package summary (`ai/index`): the `effect/unstable/ai` subpath becomes the AI recipe (`airlocks/ai.ts`) over the Vercel AI SDK (proposed, N-C07-01) and the MCP recipes (`airlocks/mcp-client.ts`, `airlocks/mcp-server.ts`) over the official MCP SDK (proposed, N-C07-06); AG-UI, tokenizers and agent frameworks are out of scope. There is no `@better-effect/ai` (DL-05)

## Exports (4)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `PrepareResult` | interface | `not-needed` | `{ previousResponseId: string; messages: ModelMessage[] }`, an object literal at the call site | Two fields |
| `Service` | interface | `not-needed` | `let lastResponseId: string \| undefined` in the conversation object you already keep | Identity tracking of parts is unnecessary when the app decides what is new: the messages appended since the last call |
| `ResponseIdTracker` | class | `out-of-scope` | `const r = await use(generate({ messages: newMessages, providerOptions: { openai: { previousResponseId: lastResponseId } } })); lastResponseId = r.providerMetadata?.openai?.responseId as string \| undefined` | Provider-specific by nature. With a provider that has no such feature, send the full history; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `make` | const | `not-needed` | Nothing to construct | See `Service` |

## You already have this

A mutable service that tracks object identities of prompt parts to work out what the server has already seen. Or: a string in a variable.

**The concept is gone; write this instead** (`not-needed`, 3)

- `ResponseIdTracker.PrepareResult` → `{ previousResponseId: string; messages: ModelMessage[] }`, an object literal at the call site
- `ResponseIdTracker.Service` → `let lastResponseId: string | undefined` in the conversation object you already keep
- `ResponseIdTracker.make` → Nothing to construct

**Done by a recipe over the library you already picked** (`out-of-scope`, recipe (Q-P3-18), 1)

- `ResponseIdTracker.ResponseIdTracker` → `const r = await use(generate({ messages: newMessages, providerOptions: { openai: { previousResponseId: lastResponseId } } })); lastResponseId = r.providerMetadata?.openai?.responseId as string | undefined`

## Use these instead

`ResponseIdTracker`: server-side conversation state is a provider feature, reached through provider options.

- [@ai-sdk/openai](https://www.npmjs.com/package/@ai-sdk/openai): the provider whose Responses API has `previousResponseId`. Fits because: set through `providerOptions.openai`, read back from `result.providerMetadata`
- [openai](https://www.npmjs.com/package/openai): the vendor SDK, when you want the Responses or Conversations API without a neutral layer. Fits because: Promise API with `signal`
- [keyv](https://www.npmjs.com/package/keyv): somewhere to keep `{ conversationId → lastResponseId }` between requests. Fits because: a get / set store; or the app's own `KeyValueStore` port (Q-C25-01)

## Notes and gaps

- Field names under `providerOptions.openai` and `providerMetadata.openai` belong to the provider package and are documented there; treat the snippet as the shape, not a contract of better-effect.
- Related: where the conversation itself lives is Q-C07-06: conversation state. Upstream ships a stateful `Chat` with history, export / import and a persistence service. The AI SDK keeps history as a plain `ModelMessage[]` that the caller owns. Candidates: (a) nothing ships: an array in a variable, `JSON.stringify` to the app's own `KeyValueStore` port (this file set assumes this); (b) a small `conversation(store, id)` helper in the AI recipe (`airlocks/ai.ts`) that loads, appends `result.responseMessages` and saves, which needs the general KV port of Q-C25-01 and the stored-failure answer of Q-C11-09

---
<!-- file: api/packages/effect/ai/Skill.md -->

# packages/effect/ai/Skill → better-effect

Upstream purpose: A schema and class for an Agent Skill bundle: the YAML frontmatter of `SKILL.md` (name, description, optional licence, compatibility, metadata, allowed tools), the Markdown instructions and a map of additional files. Two functions convert between that value and a flat file map, rejecting unsafe relative paths.

Module disposition: out-of-scope → a twenty-line recipe: frontmatter parsed with `yaml`, checked with any Standard Schema validator through `decode`, files as a `Record<string, string | Uint8Array>`; uploading is `uploadSkill` from `ai`, serving over MCP is the SDK's skills extension. better-effect ships no skill codec

Package fate: see package summary (`ai/index`): the `effect/unstable/ai` subpath becomes the AI recipe (`airlocks/ai.ts`) over the Vercel AI SDK (proposed, N-C07-01) and the MCP recipes (`airlocks/mcp-client.ts`, `airlocks/mcp-server.ts`) over the official MCP SDK (proposed, N-C07-06); AG-UI, tokenizers and agent frameworks are out of scope. There is no `@better-effect/ai` (DL-05)

## Exports (6)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Frontmatter` | const | `out-of-scope` | `const Frontmatter = z.looseObject({ name: z.string().check(z.maxLength(64), z.regex()), description: z.string().check(z.minLength(1), z.maxLength(1024)), license: z.optional(z.string()), … })` | Any Standard Schema validator; extra keys are allowed, as upstream allows them |
| `Frontmatter` | type | `out-of-scope` | `z.output<typeof Frontmatter>` | Read off the validator |
| `Skill` | class | `out-of-scope` | `type Skill = { frontmatter: Frontmatter; instructions: string; files: Record<string, string \| Uint8Array> }` | A plain object type; data unions and records are plain data in better-effect |
| `make` | const | `out-of-scope` | `const skill = { frontmatter: await use(decode(Frontmatter)(input)), instructions, files }` | Validation through `decode`; no constructor |
| `toFiles` | const | `out-of-scope` | `({ ...skill.files, 'SKILL.md': '---\n' + stringify(skill.frontmatter) + '---\n' + skill.instructions })` with `stringify` from `yaml` | See the recipe |
| `fromFiles` | const | `out-of-scope` | The `fromFiles` op in the recipe: split the frontmatter, `parse` it with `yaml`, `decode(Frontmatter)`, reject unsafe paths with a `BadSkill` failure | Upstream fails with an illegal-argument error; here it is a typed failure because the files are untrusted input (C17 convention) |

## You already have this

A class for a folder with a Markdown file in it.

**Not our product area; write this instead** (`out-of-scope`, 6)

- `Skill.Frontmatter (const)` → `const Frontmatter = z.looseObject({ name: z.string().check(z.maxLength(64), z.regex()), description: z.string().check(z.minLength(1), z.maxLength(1024)), license: z.optional(z.string()), … })`
- `Skill.Frontmatter (type)` → `z.output<typeof Frontmatter>`
- `Skill.Skill` → `type Skill = { frontmatter: Frontmatter; instructions: string; files: Record<string, string | Uint8Array> }`
- `Skill.make` → `const skill = { frontmatter: await use(decode(Frontmatter)(input)), instructions, files }`
- `Skill.toFiles` → `({ ...skill.files, 'SKILL.md': '---\n' + stringify(skill.frontmatter) + '---\n' + skill.instructions })` with `stringify` from `yaml`
- `Skill.fromFiles` → The `fromFiles` op in the recipe: split the frontmatter, `parse` it with `yaml`, `decode(Frontmatter)`, reject unsafe paths with a `BadSkill` failure

## Use these instead

`Skill`: a file format. Bring a YAML parser.

- [yaml](https://www.npmjs.com/package/yaml): parse and stringify the `SKILL.md` frontmatter. Fits because: pure JS, runs on every runtime, ISC
- [ai](https://www.npmjs.com/package/ai): `uploadSkill({ api, files, displayTitle })` to register a skill with a provider that supports them. Fits because: Promise API; lift with `airlock`
- [@modelcontextprotocol/server](https://www.npmjs.com/package/@modelcontextprotocol/server): the MCP skills extension (`@modelcontextprotocol/server/ext/skills`) for serving skills to MCP clients. Fits because: takes the same file map

### Recipe: read and write a skill bundle

```ts reference
import { parse, stringify } from 'yaml';
import { z } from 'zod/mini';

const Frontmatter = z.looseObject({
  name: z.string().check(z.maxLength(64), z.regex(/^[a-z0-9]+(-[a-z0-9]+)*$/)),
  description: z.string().check(z.minLength(1), z.maxLength(1024)),
  license: z.optional(z.string()),
  compatibility: z.optional(z.string().check(z.minLength(1), z.maxLength(500))),
  metadata: z.optional(z.record(z.string(), z.string())),
  'allowed-tools': z.optional(z.string()),
});
type SkillFiles = Record<string, string | Uint8Array>;
class BadSkill extends NamedError('BadSkill')<{ reason: string }> {}

const isSafePath = (p: string) => p !== '' && p !== 'SKILL.md' && !p.includes('\\') && !/^[A-Za-z]:/.test(p) && p.split('/').every((s) => s !== '' && s !== '.' && s !== '..');

export const fromFiles = (files: SkillFiles) =>
  op<{ errors: BadSkill | ParseError }>('fromFiles')(async ({ use, fail }) => {
    const main = files['SKILL.md'];
    const match = typeof main === 'string' ? /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(main) : null;
    if (!match) return fail(new BadSkill({ reason: 'SKILL.md with frontmatter is required' }));
    const { 'SKILL.md': _, ...rest } = files;
    const bad = Object.keys(rest).find((p) => !isSafePath(p));
    if (bad !== undefined) return fail(new BadSkill({ reason: `unsafe path ${bad}` }));
    return { frontmatter: await use(decode(Frontmatter)(parse(match[1]!))), instructions: match[2]!, files: rest };
  });

export const toFiles = (skill: { frontmatter: z.output<typeof Frontmatter>; instructions: string; files: SkillFiles }): SkillFiles => ({
  ...skill.files,
  'SKILL.md': `---\n${stringify(skill.frontmatter)}---\n${skill.instructions}`,
});
```

The name pattern above is the usual lower-case-with-hyphens rule; check it against the Agent Skills specification version you target.

## Notes and gaps

- Why out of scope: a skill bundle is a file layout defined by an external specification, in the same category as the data formats of C18 (page "Data formats: bring a parser").
- Path safety matters when the file map is later written to disk or served: keep the `isSafePath` check wherever the map crosses a trust boundary.
- Using a skill: providers that support skills take them by upload (`uploadSkill`), MCP clients fetch them from a server (`ai/McpServer` `registerSkill`).

---
<!-- file: api/packages/effect/ai/Telemetry.md -->

# packages/effect/ai/Telemetry → better-effect

Upstream purpose: Upstream's typing of the OpenTelemetry GenAI semantic conventions: interfaces for the `gen_ai.*` attribute groups (provider, operation, output type, token usage, request settings, response), unions of the well-known values, a helper that writes those attributes onto a span with the right prefixes and snake_case names, and a service through which an application can add its own attributes to every model-call span.

Module disposition: standard → the OpenTelemetry GenAI semantic conventions as published: constants from `@opentelemetry/semantic-conventions/incubating`, spans emitted by the AI SDK's OpenTelemetry integration (`registerTelemetry(new OpenTelemetry({ tracer }))` from `@ai-sdk/otel`), parent span from `withSpan('generateAnswer', op)` (`@better-effect/opentelemetry`). Ownership and span options are Q-C07-05

Package fate: see package summary (`ai/index`): the `effect/unstable/ai` subpath becomes the AI recipe (`airlocks/ai.ts`) over the Vercel AI SDK (proposed, N-C07-01) and the MCP recipes (`airlocks/mcp-client.ts`, `airlocks/mcp-server.ts`) over the official MCP SDK (proposed, N-C07-06); AG-UI, tokenizers and agent frameworks are out of scope. There is no `@better-effect/ai` (DL-05)

## Exports (17)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `GenAITelemetryAttributes` | type | `standard` | `import { ATTR_GEN_AI_OPERATION_NAME, ATTR_GEN_AI_REQUEST_MODEL, ATTR_GEN_AI_USAGE_INPUT_TOKENS } from '@opentelemetry/semantic-conventions/incubating'`; the value type is `Attributes` from `@opentelemetry/api` | The attribute set is defined by the OpenTelemetry GenAI semantic conventions, not by a library type |
| `ProviderAttributes` | interface | `standard` | `{ [ATTR_GEN_AI_PROVIDER_NAME]: GEN_AI_PROVIDER_NAME_VALUE_ANTHROPIC }` | `gen_ai.provider.name`. Set by `@ai-sdk/otel` from the model value |
| `OperationAttributes` | interface | `standard` | `{ [ATTR_GEN_AI_OPERATION_NAME]: GEN_AI_OPERATION_NAME_VALUE_CHAT }` | `gen_ai.operation.name` |
| `OutputAttributes` | interface | `standard` | `{ [ATTR_GEN_AI_OUTPUT_TYPE]: GEN_AI_OUTPUT_TYPE_VALUE_JSON }` | `gen_ai.output.type` |
| `UsageAttributes` | interface | `standard` | `{ [ATTR_GEN_AI_USAGE_INPUT_TOKENS]: usage.inputTokens, [ATTR_GEN_AI_USAGE_OUTPUT_TOKENS]: usage.outputTokens }` | `gen_ai.usage.*` |
| `RequestAttributes` | interface | `standard` | `{ [ATTR_GEN_AI_REQUEST_MODEL]: modelId, [ATTR_GEN_AI_REQUEST_TEMPERATURE]: 0.2 }` | `gen_ai.request.*` |
| `ResponseAttributes` | interface | `standard` | `{ [ATTR_GEN_AI_RESPONSE_ID]: id, [ATTR_GEN_AI_RESPONSE_MODEL]: modelId, [ATTR_GEN_AI_RESPONSE_FINISH_REASONS]: ['stop'] }` | `gen_ai.response.*` |
| `WellKnownOperationName` | type | `standard` | `GEN_AI_OPERATION_NAME_VALUE_CHAT`, `…_EMBEDDINGS`, `…_EXECUTE_TOOL` and the other `GEN_AI_OPERATION_NAME_VALUE_*` constants | String constants; any other string is allowed by the convention |
| `WellKnownOutputType` | type | `standard` | `GEN_AI_OUTPUT_TYPE_VALUE_JSON` and the other `GEN_AI_OUTPUT_TYPE_VALUE_*` constants | Same |
| `WellKnownProviderName` | type | `standard` | `GEN_AI_PROVIDER_NAME_VALUE_ANTHROPIC`, `…_OPENAI` and the other `GEN_AI_PROVIDER_NAME_VALUE_*` constants | Same |
| `AttributesWithPrefix` | type | `not-needed` | Nothing to write; the constants are already full attribute names | Type-level string manipulation |
| `FormatAttributeName` | type | `not-needed` | Nothing to write; `ATTR_GEN_AI_USAGE_INPUT_TOKENS === 'gen_ai.usage.input_tokens'` | Type-level camelCase to snake_case conversion |
| `addSpanAttributes` | const | `standard` | `trace.getActiveSpan()?.setAttributes({ 'app.tenant': tenant, 'app.plan': plan })` | `Span.setAttributes` from `@opentelemetry/api` takes a record |
| `GenAITelemetryAttributeOptions` | type | `not-needed` | Nothing to write; an `Attributes` object literal keyed by the constants | Options type of the upstream writer |
| `addGenAIAnnotations` | const | `standard` | Automatic with `registerTelemetry(new OpenTelemetry({ tracer }))` (`@ai-sdk/otel`). By hand, for a call made through a provider SDK: `span.setAttributes({ [ATTR_GEN_AI_OPERATION_NAME]: 'chat', [ATTR_GEN_AI_REQUEST_MODEL]: modelId, [ATTR_GEN_AI_USAGE_INPUT_TOKENS]: usage.input_tokens })` | The by-hand form runs inside a `withSpan` op today; setting span kind CLIENT and attributes at span start needs Q-C12-02 |
| `SpanTransformer` | interface | `out-of-scope` | `new OpenTelemetry({ enrichSpan: ({ spanType, operationId, callId, runtimeContext }) => ({ 'app.tenant': tenant }) })` from `@ai-sdk/otel` | A function from call information to extra attributes. Unlike upstream it does not receive the response; response-derived attributes are set in the op after the call; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `CurrentSpanTransformer` | class | `open` | Q-C07-05. Today: the `enrichSpan` option above, set once at the composition root; per request, set attributes on the `withSpan` parent span: `trace.getActiveSpan()?.setAttributes(…)` | Q-C07-05: who emits GenAI telemetry. Today the AI SDK does it when the app registers `registerTelemetry(new OpenTelemetry({ tracer }))` from `@ai-sdk/otel` at the composition root, and `withSpan('answer', op)` supplies the parent span. Open points: (a) does the AI recipe (`airlocks/ai.ts`) register the integration itself or leave it to the app (assumed: the app, like every other SDK setup in C24); (b) which tracer and instrumentation scope it uses (Q-C24-03); (c) calls made through a provider SDK without the AI SDK need `gen_ai.*` attributes and span kind CLIENT on the `withSpan` span, which needs span options on `withSpan` (Q-C12-02); (d) prompt and completion text in spans (`recordInputs` / `recordOutputs`) default off or on; (e) flushing per invocation is Q-C24-01 and the fetch-only setup is Q-C24-02 |

## You already have this

Template-literal types that convert `inputTokens` to `gen_ai.usage.input_tokens` at compile time. The OpenTelemetry project ships that string as a constant.

**A standard already covers it** (`standard`, 12)

- `Telemetry.GenAITelemetryAttributes` → `import { ATTR_GEN_AI_OPERATION_NAME, ATTR_GEN_AI_REQUEST_MODEL, ATTR_GEN_AI_USAGE_INPUT_TOKENS } from '@opentelemetry/semantic-conventions/incubating'`; the value type is `Attributes` from `@opentelemetry/api`
- `Telemetry.ProviderAttributes` → `{ [ATTR_GEN_AI_PROVIDER_NAME]: GEN_AI_PROVIDER_NAME_VALUE_ANTHROPIC }`
- `Telemetry.OperationAttributes` → `{ [ATTR_GEN_AI_OPERATION_NAME]: GEN_AI_OPERATION_NAME_VALUE_CHAT }`
- `Telemetry.OutputAttributes` → `{ [ATTR_GEN_AI_OUTPUT_TYPE]: GEN_AI_OUTPUT_TYPE_VALUE_JSON }`
- `Telemetry.UsageAttributes` → `{ [ATTR_GEN_AI_USAGE_INPUT_TOKENS]: usage.inputTokens, [ATTR_GEN_AI_USAGE_OUTPUT_TOKENS]: usage.outputTokens }`
- `Telemetry.RequestAttributes` → `{ [ATTR_GEN_AI_REQUEST_MODEL]: modelId, [ATTR_GEN_AI_REQUEST_TEMPERATURE]: 0.2 }`
- `Telemetry.ResponseAttributes` → `{ [ATTR_GEN_AI_RESPONSE_ID]: id, [ATTR_GEN_AI_RESPONSE_MODEL]: modelId, [ATTR_GEN_AI_RESPONSE_FINISH_REASONS]: ['stop'] }`
- `Telemetry.WellKnownOperationName` → `GEN_AI_OPERATION_NAME_VALUE_CHAT`, `…_EMBEDDINGS`, `…_EXECUTE_TOOL` and the other `GEN_AI_OPERATION_NAME_VALUE_*` constants
- `Telemetry.WellKnownOutputType` → `GEN_AI_OUTPUT_TYPE_VALUE_JSON` and the other `GEN_AI_OUTPUT_TYPE_VALUE_*` constants
- `Telemetry.WellKnownProviderName` → `GEN_AI_PROVIDER_NAME_VALUE_ANTHROPIC`, `…_OPENAI` and the other `GEN_AI_PROVIDER_NAME_VALUE_*` constants
- `Telemetry.addSpanAttributes` → `trace.getActiveSpan()?.setAttributes({ 'app.tenant': tenant, 'app.plan': plan })`
- `Telemetry.addGenAIAnnotations` → Automatic with `registerTelemetry(new OpenTelemetry({ tracer }))` (`@ai-sdk/otel`). By hand, for a call made through a provider SDK: `span.setAttributes({ [ATTR_GEN_AI_OPERATION_NAME]: 'chat', [ATTR_GEN_AI_REQUEST_MODEL]: modelId, [ATTR_GEN_AI_USAGE_INPUT_TOKENS]: usage.input_tokens })`

**The concept is gone; write this instead** (`not-needed`, 3)

- `Telemetry.AttributesWithPrefix` → Nothing to write; the constants are already full attribute names
- `Telemetry.FormatAttributeName` → Nothing to write; `ATTR_GEN_AI_USAGE_INPUT_TOKENS === 'gen_ai.usage.input_tokens'`
- `Telemetry.GenAITelemetryAttributeOptions` → Nothing to write; an `Attributes` object literal keyed by the constants

**Done by a recipe over the library you already picked** (`out-of-scope`, recipe (Q-P3-18), 1)

- `Telemetry.SpanTransformer` → `new OpenTelemetry({ enrichSpan: ({ spanType, operationId, callId, runtimeContext }) => ({ 'app.tenant': tenant }) })` from `@ai-sdk/otel`

**Still open; what you write today** (`open`, 1)

- `Telemetry.CurrentSpanTransformer` → Q-C07-05. Today: the `enrichSpan` option above, set once at the composition root; per request, set attributes on the `withSpan` parent span: `trace.getActiveSpan()?.setAttributes(…)`

## Use these instead

`Telemetry`: a private copy of a public convention. Import the convention.

- [@opentelemetry/semantic-conventions](https://www.npmjs.com/package/@opentelemetry/semantic-conventions): `ATTR_GEN_AI_*` attribute names and `GEN_AI_*_VALUE_*` well-known values (incubating entry point). Fits because: the standard itself, as constants; no wrapper to keep in sync
- [@ai-sdk/otel](https://www.npmjs.com/package/@ai-sdk/otel): the AI SDK's OpenTelemetry integration: one span per call, step, model call and tool execution, with `gen_ai.*` attributes and metrics. Fits because: takes your `Tracer`, so spans nest under `withSpan` spans; `enrichSpan` adds your attributes
- [@opentelemetry/api](https://www.npmjs.com/package/@opentelemetry/api): `trace.getActiveSpan()?.setAttributes(…)` for anything custom. Fits because: the API better-effect already uses (CC-07 Observability)

### Recipe: GenAI spans today

```ts reference
// composition root, next to the NodeSDK setup from C24
import { registerTelemetry } from 'ai';
import { OpenTelemetry } from '@ai-sdk/otel';
import { trace } from '@opentelemetry/api';

registerTelemetry(new OpenTelemetry({
  tracer: trace.getTracer('billing-assistant', '1.4.2'),
  enrichSpan: ({ spanType }) => ({ 'app.tenant': currentTenant(), 'app.span_type': spanType }),
}));

// in the app: the parent span is an ordinary traced op
const answerTraced = withSpan('answer', answer(question));
```

## Notes and gaps

- Design position: nothing GenAI-specific goes into `@better-effect/opentelemetry`. C24 and C40 settled that better-effect uses the stock OpenTelemetry API and SDK; the GenAI conventions are one more set of attribute names, and the AI SDK integration already writes them.
- Stability: the GenAI conventions are still published under the incubating entry point, so attribute names can change between semantic-conventions releases. Pin the package and treat a rename as a dashboard migration.
- What `@ai-sdk/otel` emits was checked in its build: `gen_ai.operation.name`, `gen_ai.provider.name`, `gen_ai.request.*`, `gen_ai.response.*`, `gen_ai.usage.*`, `gen_ai.tool.*` and the client duration metrics. `LegacyOpenTelemetry` keeps the SDK's older `ai.*` attribute names for existing dashboards.
- Prompt and completion text in spans is governed per call by `telemetry: { recordInputs, recordOutputs }`. Decide the default before production; upstream has the same switch for tool arguments (`Toolkit.RecordToolArguments`).
- Open (`CurrentSpanTransformer`): Q-C07-05: who emits GenAI telemetry. Today the AI SDK does it when the app registers `registerTelemetry(new OpenTelemetry({ tracer }))` from `@ai-sdk/otel` at the composition root, and `withSpan('answer', op)` supplies the parent span. Open points: (a) does the AI recipe (`airlocks/ai.ts`) register the integration itself or leave it to the app (assumed: the app, like every other SDK setup in C24); (b) which tracer and instrumentation scope it uses (Q-C24-03); (c) calls made through a provider SDK without the AI SDK need `gen_ai.*` attributes and span kind CLIENT on the `withSpan` span, which needs span options on `withSpan` (Q-C12-02); (d) prompt and completion text in spans (`recordInputs` / `recordOutputs`) default off or on; (e) flushing per invocation is Q-C24-01 and the fetch-only setup is Q-C24-02

---
<!-- file: api/packages/effect/ai/Tokenizer.md -->

# packages/effect/ai/Tokenizer → better-effect

Upstream purpose: A service that turns a prompt into token ids and truncates a prompt to a token budget by dropping content from the start. A provider package supplies the tokenizing function; truncation is built on top of it.

Module disposition: out-of-scope → a tokenizer library called directly (`encode(text).length`), or the provider's token-count endpoint; trimming history is `pruneMessages` from `ai` or `messages.slice(-n)`. better-effect ships no tokenizer

Package fate: see package summary (`ai/index`): the `effect/unstable/ai` subpath becomes the AI recipe (`airlocks/ai.ts`) over the Vercel AI SDK (proposed, N-C07-01) and the MCP recipes (`airlocks/mcp-client.ts`, `airlocks/mcp-server.ts`) over the official MCP SDK (proposed, N-C07-06); AG-UI, tokenizers and agent frameworks are out of scope. There is no `@better-effect/ai` (DL-05)

## Exports (3)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Tokenizer` | class | `out-of-scope` | `import { encode } from 'gpt-tokenizer'; const tokens = encode(text)`; as a dep where the model family varies: `deps: { countTokens: (text: string) => number }` | No service tag; a function in `deps` if it must be swappable |
| `Service` | interface | `out-of-scope` | `type CountTokens = (text: string) => number`; truncation: `decode(encode(text).slice(-budget))`, or drop whole messages: `pruneMessages({ messages, toolCalls: 'before-last-2-messages' })` from `ai` | Truncating by whole messages keeps tool-call / tool-result pairs intact, which token slicing does not |
| `make` | const | `out-of-scope` | Nothing to construct; `const countTokens = (text: string) => encode(text).length` | The library function is the implementation |

## You already have this

A service tag around `encode(text)`. Token counts are a property of one vendor's model; no interface makes them portable.

**Not our product area; write this instead** (`out-of-scope`, 3)

- `Tokenizer.Tokenizer` → `import { encode } from 'gpt-tokenizer'; const tokens = encode(text)`; as a dep where the model family varies: `deps: { countTokens: (text: string) => number }`
- `Tokenizer.Service` → `type CountTokens = (text: string) => number`; truncation: `decode(encode(text).slice(-budget))`, or drop whole messages: `pruneMessages({ messages, toolCalls: 'before-last-2-messages' })` from `ai`
- `Tokenizer.make` → Nothing to construct; `const countTokens = (text: string) => encode(text).length`

## Use these instead

`Tokenizer`: counting is vendor-specific, so use the vendor-specific counter.

- [gpt-tokenizer](https://www.npmjs.com/package/gpt-tokenizer): OpenAI encodings in pure TypeScript: `encode`, `decode`, `isWithinTokenLimit`, `encodeChat`. Fits because: synchronous, no WASM, tree-shakable per encoding
- [ai-tokenizer](https://www.npmjs.com/package/ai-tokenizer): approximate counts for several model families, shaped for AI SDK messages. Fits because: plain functions over `ModelMessage[]`
- [@anthropic-ai/sdk](https://www.npmjs.com/package/@anthropic-ai/sdk): exact counts from the provider: `client.messages.countTokens({ model, messages })`. Fits because: a Promise with `signal`; lift with `airlock` when the budget must be exact

## Notes and gaps

- After the call the exact numbers are free: `result.usage.inputTokens` and `result.usage.outputTokens`.
- Context-window overflow reaches the app as `AiInvalidRequest` (HTTP 400). Reacting to it with `recover` and a pruned history is often simpler than counting first.

---
<!-- file: api/packages/effect/ai/Tool.md -->

# packages/effect/ai/Tool → better-effect

Upstream purpose: Definition of a tool a model can call: a name, a description, schemas for parameters, success and failure, a failure mode (fail the whole call, or hand the failure back to the model), an approval requirement, declared service dependencies and whether it runs in the application or on the client. Three flavours exist: user-defined, provider-defined (built into a provider, such as web search) and dynamic (schema known only at run time). The module also holds annotations (title, read-only, destructive, idempotent, open-world, strict, MCP metadata), JSON Schema extraction, a provider-name mapper, a prototype-pollution-safe JSON parser and roughly thirty type-level extractors.

Module disposition: new-in-be → `toTool(config, { deps, failures })` in the AI recipe (`airlocks/ai.ts`) (proposed, N-C07-04): an `Op` exposed as an AI SDK tool, with the input schema a Standard Schema that carries JSON Schema. Provider-defined and dynamic tools are the SDK's own (`openai.tools.webSearch()`, `dynamicTool`). Behaviour on failure and defect is Q-C07-04; JSON Schema from a validator is Q-C11-08

Package fate: see package summary (`ai/index`): the `effect/unstable/ai` subpath becomes the AI recipe (`airlocks/ai.ts`) over the Vercel AI SDK (proposed, N-C07-01) and the MCP recipes (`airlocks/mcp-client.ts`, `airlocks/mcp-server.ts`) over the official MCP SDK (proposed, N-C07-06); AG-UI, tokenizers and agent frameworks are out of scope. There is no `@better-effect/ai` (DL-05)

## Exports (69)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `TypeId` | const | `not-needed` | Nothing to write; a tool is an object with `inputSchema` and optionally `execute` | No runtime brand (CC-08 Naming) |
| `TypeId` | type | `not-needed` | Nothing to write | No runtime brand |
| `ProviderDefinedTypeId` | const | `not-needed` | Nothing to write; `tool.type === 'provider'` | No runtime brand; the SDK uses a `type` field |
| `ProviderDefinedTypeId` | type | `not-needed` | Nothing to write | No runtime brand |
| `DynamicTypeId` | const | `not-needed` | Nothing to write; `tool.type === 'dynamic'` | No runtime brand |
| `DynamicTypeId` | type | `not-needed` | Nothing to write | No runtime brand |
| `FailureMode` | type | `open` | Q-C07-04. Today: every typed failure of the tool op is rendered for the model: `failures: { InvoiceNotFound: (e) => 'No invoice ' + e.id }`; to fail the whole call instead, do the work before `generate` and `fail` in the op | Q-C07-04: what happens to failures and defects inside a tool. Both libraries swallow throws: the AI SDK turns a throw in `execute` into a `tool-error` part and lets the model continue; the MCP server turns it into `{ isError: true }` with the error message as text, which leaks internals to the client. D1 DL-27 says `run` reports defects as the `defect` kind (it supersedes the old rule under which a thrown value stayed a native throw). Candidates for `toTool` / `toMCPTool`: (a) typed failures are rendered for the model through an exhaustive `failures` record keyed by `name` (the `opHandler` shape of Q-C21-01), defects are left to the library; (b) as (a), but a defect aborts the run (the helper aborts a linked `AbortController`) and is rethrown from `generate`, and on MCP, where the SDK converts every throw (even a `ProtocolError`, verified) into an `isError` result, the helper returns the fixed text 'Internal error' and hands the original to an `onDefect` hook or the active span; (c) per-tag choice between 'tell the model' and 'fail the whole call', which is upstream's `failureMode: 'return' \| 'error'`. This file set assumes (b) for defects and (a) for typed failures |
| `NeedsApprovalContext` | interface | `out-of-scope` | The second argument of `needsApproval`: `{ toolCallId, messages, context }` (`ai` 7 deprecates the tool field `needsApproval` in favour of the call-level `toolApproval` option of `generate` / `stream`; ⚑ Q-API-ai-06) | SDK type; same two fields as upstream plus the tool context; recipe: airlocks/ai-tools.ts (Q-P3-18 open: disposition word) |
| `NeedsApprovalFunction` | type | `out-of-scope` | `needsApproval: async ({ amount }, { messages }) => amount > 1_000` (`ai` 7 deprecates the tool field `needsApproval` in favour of the call-level `toolApproval` option of `generate` / `stream`; ⚑ Q-API-ai-06) | Type `ToolNeedsApprovalFunction` in the SDK. May return a Promise, so it can `run` an op; recipe: airlocks/ai-tools.ts (Q-P3-18 open: disposition word) |
| `NeedsApproval` | type | `out-of-scope` | `generate({ …, toolApproval: { deleteInvoice: 'user-approval' } })` (call-level, `ai` 7; the tool field `needsApproval: true` or the function form is deprecated, ⚑ Q-API-ai-06); the run then stops with a `tool-approval-request` part and resumes when a `tool-approval-response` is appended | Experimental in the SDK (Q-C07-08). `toTool` would pass the option through; recipe: airlocks/ai-tools.ts (Q-P3-18 open: disposition word) |
| `Tool` | interface | `new-in-be` | `const getInvoiceTool = toTool({ description: 'Look up one invoice by id', inputSchema: toStandardJsonSchema(z.object({ id: z.string() })), op: ({ id }) => getInvoice(id) }, { deps, failures: { InvoiceNotFound: (e) => 'No invoice ' + e.id } })` | N-C07-04 `toTool(config, { deps, failures })`: an `Op` exposed as an AI SDK tool; input from any Standard Schema that carries JSON Schema; typed failures rendered for the model through an exhaustive `failures` record. Upstream's four schema slots map to: parameters → `inputSchema`; success → the op's value type (optionally `outputSchema`); failure → the op's declared errors; dependencies → the op's declared deps |
| `ProviderDefined` | interface | `out-of-scope` | `tools: { search: openai.tools.webSearch({}) }` | Provider-defined tools come from the provider package's `tools` object and are passed like any other tool; recipe: airlocks/ai-tools.ts (Q-P3-18 open: disposition word) |
| `Dynamic` | interface | `out-of-scope` | `dynamicTool({ description, inputSchema: jsonSchema(rawJsonSchema), execute: async (input) => callRemote(input) })` | For tools discovered at run time (MCP servers, user-defined functions). `input` is `unknown`; validate with `decode(schema)(input)` if you have a schema; recipe: airlocks/mcp-client.ts (Q-P3-18 open: disposition word) |
| `isUserDefined` | const | `out-of-scope` | `tool.type === undefined \|\| tool.type === 'function'` | Discriminated by `type`; recipe: airlocks/ai-tools.ts (Q-P3-18 open: disposition word) |
| `isProviderDefined` | const | `out-of-scope` | `tool.type === 'provider'` | Same; recipe: airlocks/ai-tools.ts (Q-P3-18 open: disposition word) |
| `isDynamic` | const | `out-of-scope` | `tool.type === 'dynamic'` | Same; recipe: airlocks/ai-tools.ts (Q-P3-18 open: disposition word) |
| `isClientExecuted` | const | `out-of-scope` | `tool.execute === undefined` | A tool without `execute` is returned to the caller as a tool call (`result.toolCalls`) for the client or the UI to run; recipe: airlocks/ai-tools.ts (Q-P3-18 open: disposition word) |
| `Any` | interface | `not-needed` | `Tool` from `ai` in generic code; `ToolSet` for a record of them | Erased type for library authors |
| `AnyProviderDefined` | interface | `not-needed` | `Extract<Tool, { type: 'provider' }>` | Erased type |
| `AnyDynamic` | interface | `not-needed` | `Extract<Tool, { type: 'dynamic' }>` | Erased type |
| `Name` | type | `not-needed` | `keyof typeof tools` | The name is the key in the tools object, not a field of the tool |
| `Parameters` | type | `out-of-scope` | `InferToolInput<typeof getInvoiceTool>` from `ai`, or `z.output<typeof Input>` from the schema | Type helper shipped by the SDK; recipe: airlocks/ai-tools.ts (Q-P3-18 open: disposition word) |
| `ParametersEncoded` | type | `not-needed` | `z.input<typeof Input>` | Read off the validator; Standard Schema types carry input and output |
| `ParametersSchema` | type | `not-needed` | `typeof Input`: keep the schema in a const and reuse it | Type-level helper for upstream's schema-carrying tool type |
| `Success` | type | `out-of-scope` | `InferToolOutput<typeof getInvoiceTool>` from `ai`, or `ValueOf<ReturnType<typeof getInvoice>>` from the op (N-C08-03) | Type helper shipped by the SDK; recipe: airlocks/ai-tools.ts (Q-P3-18 open: disposition word) |
| `SuccessEncoded` | type | `not-needed` | `JSON.stringify(value)` is the encoding: the same type; tool outputs are JSON values and are sent as they are | No separate encoded form unless you add `toModelOutput` |
| `SuccessSchema` | type | `not-needed` | `typeof Output` when you pass `outputSchema` | Type-level helper for upstream's schema-carrying tool type |
| `Failure` | type | `core` | `ErrorOf<ReturnType<typeof getInvoice>>` (N-C08-03) | The failure type of a tool is the failure type of its op |
| `FailureEncoded` | type | `not-needed` | `string`: what the `failures` record returns for the model | The model sees text, not a class |
| `FailureResult` | type | `not-needed` | `{ error: string }` in the tool output, or the SDK's `tool-error` part for a throw | Type-level helper for upstream's schema-carrying tool type |
| `FailureResultEncoded` | type | `not-needed` | Same as `FailureResult` | Type-level helper for upstream's schema-carrying tool type |
| `Result` | type | `out-of-scope` | `TypedToolResult<typeof tools>` from `ai` (`{ toolName, toolCallId, input, output }`) | On the generate result: `r.toolResults`; recipe: airlocks/ai-tools.ts (Q-P3-18 open: disposition word) |
| `ResultEncoded` | type | `not-needed` | `JSON.stringify(value)` is the encoding: the same object; it is already JSON | Type-level helper for upstream's schema-carrying tool type |
| `HandlerServices` | type | `not-needed` | `Deps<typeof getInvoice>`-style: the op's declared deps (`{ db: Db }`) | Requirements are declared on the op (DL-02) |
| `Requirements` | type | `not-needed` | The op's declared deps | Same |
| `SchemaServices` | type | `not-needed` | Nothing to write; a Standard Schema validator needs no services | Upstream schemas can require services to decode; Standard Schema validation is a function call |
| `ResultEncodingServices` | type | `not-needed` | Nothing to write | Same |
| `ResultDecodingServices` | type | `not-needed` | Nothing to write | Same |
| `ParametersDecodingServices` | type | `not-needed` | Nothing to write | Same |
| `ParametersEncodingServices` | type | `not-needed` | Nothing to write | Same |
| `Handler` | interface | `core` | `(input: { id: string }) => Op<Invoice, InvoiceNotFound, { db: Db }>` | A handler is a function returning an op. It can be tested with `run(getInvoice('42'), fakeDeps(…))` without a model |
| `FailureOrigin` | type | `not-needed` | Nothing to write; the three phases surface differently: bad input → the SDK's `InvalidToolInputError` (never reaches the op); op failure → the `failures` record; bad output → a defect | The phase is visible from where the problem appears |
| `HandlerResult` | interface | `out-of-scope` | `r.toolResults[0].output` for a success; a `{ type: 'tool-error', toolCallId, toolName, input, error }` part in `r.content` for a throw | SDK result parts; recipe: airlocks/ai-tools.ts (Q-P3-18 open: disposition word) |
| `HandlerOutput` | type | `out-of-scope` | `execute: async function* (input) { yield { status: 'searching' }; yield await search(input) }`: every yield but the last is a preliminary output | The SDK accepts an async generator. `toTool` covers the single-result case; a tool with progress is written with `tool()` directly and calls `const r = await run(op, deps, { signal })` per step; recipe: airlocks/ai-tools.ts (Q-P3-18 open: disposition word) |
| `HandlerError` | type | `not-needed` | The op's declared `errors` | Declared, not computed (DL-02) |
| `HandlersFor` | type | `not-needed` | Nothing to write; each `toTool` call carries its op | No separate handler record to keep in sync with the definitions |
| `RequiresHandler` | type | `not-needed` | Nothing to write; `execute` present or absent | Type-level helper for upstream's schema-carrying tool type |
| `Execution` | type | `out-of-scope` | Server-executed: a tool with `execute`. Client-executed: `tool({ description, inputSchema })` without `execute`; read `r.toolCalls` and answer with a `tool` message | Presence of `execute` is the switch; recipe: airlocks/ai-tools.ts (Q-P3-18 open: disposition word) |
| `make` | const | `new-in-be` | `toTool({ description, inputSchema, op }, { deps, failures })`. Today without the helper: `tool({ description, inputSchema, execute: async (input, { abortSignal }) => { const r = await run(getInvoice(input.id), deps, { signal: abortSignal }); return r.kind === 'ok' ? r.value : { error: r.error.name } } })` | N-C07-04 `toTool(config, { deps, failures })`: an `Op` exposed as an AI SDK tool; input from any Standard Schema that carries JSON Schema; typed failures rendered for the model through an exhaustive `failures` record. Q-C07-04: what happens to failures and defects inside a tool. Both libraries swallow throws: the AI SDK turns a throw in `execute` into a `tool-error` part and lets the model continue; the MCP server turns it into `{ isError: true }` with the error message as text, which leaks internals to the client. D1 DL-27 says `run` reports defects as the `defect` kind (it supersedes the old rule under which a thrown value stayed a native throw). Candidates for `toTool` / `toMCPTool`: (a) typed failures are rendered for the model through an exhaustive `failures` record keyed by `name` (the `opHandler` shape of Q-C21-01), defects are left to the library; (b) as (a), but a defect aborts the run (the helper aborts a linked `AbortController`) and is rethrown from `generate`, and on MCP, where the SDK converts every throw (even a `ProtocolError`, verified) into an `isError` result, the helper returns the fixed text 'Internal error' and hands the original to an `onDefect` hook or the active span; (c) per-tag choice between 'tell the model' and 'fail the whole call', which is upstream's `failureMode: 'return' \| 'error'`. This file set assumes (b) for defects and (a) for typed failures Without the helper a tool must not let a defect reach the model: the hand-written `execute` rethrows a generic error (S-ai-15); prefer `toTool`. |
| `dynamic` | const | `out-of-scope` | `dynamicTool({ description, inputSchema: jsonSchema(raw), execute })` from `ai` | See `Dynamic`; recipe: airlocks/ai-tools.ts (Q-P3-18 open: disposition word) |
| `providerDefined` | const | `out-of-scope` | Nothing to define; `openai.tools.webSearch({})`, `anthropic.tools.<name>(args)` from the provider package | Provider packages ship their tools with typed arguments; recipe: airlocks/ai-tools.ts (Q-P3-18 open: disposition word) |
| `NameMapper` | class | `not-needed` | Nothing to write; the key you choose in `tools` is the name the model sees, the provider package maps it to the vendor's tool id | Internal to providers |
| `getDescription` | const | `out-of-scope` | `tool.description` | A field; recipe: airlocks/ai-tools.ts (Q-P3-18 open: disposition word) |
| `getJsonSchema` | const | `open` | Q-C11-08. Today: `await asSchema(tool.inputSchema).jsonSchema` from `ai`, or straight from the validator: `toJsonSchema(Input)` (`@valibot/to-json-schema`), `z.toJSONSchema(Input)` | Q-C11-08 (existing): should `@better-effect/schema` export `jsonSchema(schema, { target })` over the Standard JSON Schema interface? Tool definitions are the second consumer after OpenAPI. New fact for the answer: valibot 1.5 does not implement the Standard JSON Schema side by itself (verified: the SDK rejects a bare valibot schema), it needs `toStandardJsonSchema` from `@valibot/to-json-schema`; Zod 4 and ArkType do |
| `getJsonSchemaFromSchema` | const | `open` | Q-C11-08. Today: `toJsonSchema(Input)` from `@valibot/to-json-schema`, or `Input['~standard'].jsonSchema.input({ target: 'draft-2020-12' })` where the validator implements it | Q-C11-08 (existing), same question as `getJsonSchema` |
| `Title` | class | `out-of-scope` | `tool({ title: 'Look up invoice', … })`; on MCP: `registerTool(name, { title, … }, cb)`; `title` is deprecated by `ai` 7 (provider metadata) and passed through by `toTool` | A field on the tool, not an annotation service; recipe: airlocks/mcp-server.ts (Q-P3-18 open: disposition word) |
| `Meta` | class | `out-of-scope` | `registerTool(name, { _meta: { 'acme/owner': 'billing' }, … }, cb)` on MCP; `tool({ metadata: { … } })` in the SDK | A field; recipe: airlocks/mcp-server.ts (Q-P3-18 open: disposition word) |
| `Readonly` | const | `out-of-scope` | `registerTool(name, { annotations: { readOnlyHint: true }, … }, cb)` | MCP tool annotations are a field of the registration (`ToolAnnotations`); recipe: airlocks/mcp-server.ts (Q-P3-18 open: disposition word) |
| `Destructive` | const | `out-of-scope` | `annotations: { destructiveHint: true }` | Same; recipe: airlocks/ai-tools.ts (Q-P3-18 open: disposition word) |
| `Idempotent` | const | `out-of-scope` | `annotations: { idempotentHint: true }` | Same. If G3 BP-02 (`op.idempotent()` marker) is adopted, `toMCPTool` could set this hint from the op; recipe: airlocks/mcp-server.ts (Q-P3-18 open: disposition word) |
| `OpenWorld` | const | `out-of-scope` | `annotations: { openWorldHint: true }` | Same; recipe: airlocks/ai-tools.ts (Q-P3-18 open: disposition word) |
| `Strict` | const | `out-of-scope` | `tool({ strict: true, … })` | A field; recipe: airlocks/ai-tools.ts (Q-P3-18 open: disposition word) |
| `getStrictMode` | const | `out-of-scope` | `tool.strict` | A field; recipe: airlocks/ai-tools.ts (Q-P3-18 open: disposition word) |
| `unsafeSecureJsonParse` | const | `platform` | `JSON.parse(text, (key, value) => (key === '__proto__' \|\| key === 'constructor' ? undefined : value))` | Rarely needed: the SDK parses tool input itself with a pollution-safe parser, and `decode(schema)(value)` drops unknown keys. Unlike upstream's function this strips the keys instead of throwing |
| `ExecutionFailure` | const | `out-of-scope` | A tool result with `output: { type: 'execution-denied', reason }` (and the `tool-output-denied` stream part) | SDK data shape for a denied approval. An aborted run is `settle(op)` → `{ kind: 'aborted' }`, not a tool result; recipe: airlocks/ai-tools.ts (Q-P3-18 open: disposition word) |
| `failureResultSchema` | const | `not-needed` | Nothing to write | Internal schema plumbing shared by two upstream modules |
| `EmptyParams` | interface | `standard` | `z.output<typeof NoInput>` → `{}` | Any Standard Schema validator |
| `EmptyParams` | const | `standard` | `const NoInput = toStandardJsonSchema(z.object({}))` | A tool with no parameters has an empty object schema |
| `isEmptyParamsRecord` | function | `not-needed` | Nothing to write | Internal check |

## You already have this

Thirty utility types to recover, from a tool value, the things you wrote down when you defined it. In better-effect the handler is an op, and an op already says what it needs and how it fails.

**The platform already does it** (`platform`, 1)

- `Tool.unsafeSecureJsonParse` → `JSON.parse(text, (key, value) => (key === '__proto__' || key === 'constructor' ? undefined : value))`

**A standard already covers it** (`standard`, 2)

- `Tool.EmptyParams (interface)` → `z.output<typeof NoInput>` → `{}`
- `Tool.EmptyParams (const)` → `const NoInput = toStandardJsonSchema(z.object({}))`

**The concept is gone; write this instead** (`not-needed`, 32)

- `Tool.TypeId (const)` → Nothing to write; a tool is an object with `inputSchema` and optionally `execute`
- `Tool.TypeId (type)` → Nothing to write
- `Tool.ProviderDefinedTypeId (const)` → Nothing to write; `tool.type === 'provider'`
- `Tool.ProviderDefinedTypeId (type)` → Nothing to write
- `Tool.DynamicTypeId (const)` → Nothing to write; `tool.type === 'dynamic'`
- `Tool.DynamicTypeId (type)` → Nothing to write
- `Tool.Any` → `Tool` from `ai` in generic code; `ToolSet` for a record of them
- `Tool.AnyProviderDefined` → `Extract<Tool, { type: 'provider' }>`
- `Tool.AnyDynamic` → `Extract<Tool, { type: 'dynamic' }>`
- `Tool.Name` → `keyof typeof tools`
- `Tool.ParametersEncoded` → `z.input<typeof Input>`
- `Tool.ParametersSchema` → `typeof Input`: keep the schema in a const and reuse it
- `Tool.SuccessEncoded` → `JSON.stringify(value)` is the encoding: the same type; tool outputs are JSON values and are sent as they are
- `Tool.SuccessSchema` → `typeof Output` when you pass `outputSchema`
- `Tool.FailureEncoded` → `string`: what the `failures` record returns for the model
- `Tool.FailureResult` → `{ error: string }` in the tool output, or the SDK's `tool-error` part for a throw
- `Tool.FailureResultEncoded` → Same as `FailureResult`
- `Tool.ResultEncoded` → `JSON.stringify(value)` is the encoding: the same object; it is already JSON
- `Tool.HandlerServices` → `Deps<typeof getInvoice>`-style: the op's declared deps (`{ db: Db }`)
- `Tool.Requirements` → The op's declared deps
- `Tool.SchemaServices` → Nothing to write; a Standard Schema validator needs no services
- `Tool.ResultEncodingServices` → Nothing to write
- `Tool.ResultDecodingServices` → Nothing to write
- `Tool.ParametersDecodingServices` → Nothing to write
- `Tool.ParametersEncodingServices` → Nothing to write
- `Tool.FailureOrigin` → Nothing to write; the three phases surface differently: bad input → the SDK's `InvalidToolInputError` (never reaches the op); op failure → the `failures` record; bad output → a defect
- `Tool.HandlerError` → The op's declared `errors`
- `Tool.HandlersFor` → Nothing to write; each `toTool` call carries its op
- `Tool.RequiresHandler` → Nothing to write; `execute` present or absent
- `Tool.NameMapper` → Nothing to write; the key you choose in `tools` is the name the model sees, the provider package maps it to the vendor's tool id
- `Tool.failureResultSchema` → Nothing to write
- `Tool.isEmptyParamsRecord` → Nothing to write

**Done by a recipe over the library you already picked** (`out-of-scope`, recipe (Q-P3-18), 27)

- `Tool.NeedsApprovalContext` → The second argument of `needsApproval`: `{ toolCallId, messages, context }` (`ai` 7 deprecates the tool field `needsApproval` in favour of the call-level `toolApproval` option of `generate` / `stream`; ⚑ Q-API-ai-06)
- `Tool.NeedsApprovalFunction` → `needsApproval: async ({ amount }, { messages }) => amount > 1_000` (`ai` 7 deprecates the tool field `needsApproval` in favour of the call-level `toolApproval` option of `generate` / `stream`; ⚑ Q-API-ai-06)
- `Tool.NeedsApproval` → `generate({ …, toolApproval: { deleteInvoice: 'user-approval' } })` (call-level, `ai` 7; the tool field `needsApproval: true` or the function form is deprecated, ⚑ Q-API-ai-06); the run then stops with a `tool-approval-request` part and resumes when a `tool-approval-response` is appended
- `Tool.ProviderDefined` → `tools: { search: openai.tools.webSearch({}) }`
- `Tool.Dynamic` → `dynamicTool({ description, inputSchema: jsonSchema(rawJsonSchema), execute: async (input) => callRemote(input) })`
- `Tool.isUserDefined` → `tool.type === undefined || tool.type === 'function'`
- `Tool.isProviderDefined` → `tool.type === 'provider'`
- `Tool.isDynamic` → `tool.type === 'dynamic'`
- `Tool.isClientExecuted` → `tool.execute === undefined`
- `Tool.Parameters` → `InferToolInput<typeof getInvoiceTool>` from `ai`, or `z.output<typeof Input>` from the schema
- `Tool.Success` → `InferToolOutput<typeof getInvoiceTool>` from `ai`, or `ValueOf<ReturnType<typeof getInvoice>>` from the op (N-C08-03)
- `Tool.Result` → `TypedToolResult<typeof tools>` from `ai` (`{ toolName, toolCallId, input, output }`)
- `Tool.HandlerResult` → `r.toolResults[0].output` for a success; a `{ type: 'tool-error', toolCallId, toolName, input, error }` part in `r.content` for a throw
- `Tool.HandlerOutput` → `execute: async function* (input) { yield { status: 'searching' }; yield await search(input) }`: every yield but the last is a preliminary output
- `Tool.Execution` → Server-executed: a tool with `execute`. Client-executed: `tool({ description, inputSchema })` without `execute`; read `r.toolCalls` and answer with a `tool` message
- `Tool.dynamic` → `dynamicTool({ description, inputSchema: jsonSchema(raw), execute })` from `ai`
- `Tool.providerDefined` → Nothing to define; `openai.tools.webSearch({})`, `anthropic.tools.<name>(args)` from the provider package
- `Tool.getDescription` → `tool.description`
- `Tool.Title` → `tool({ title: 'Look up invoice', … })`; on MCP: `registerTool(name, { title, … }, cb)`; `title` is deprecated by `ai` 7 (provider metadata) and passed through by `toTool`
- `Tool.Meta` → `registerTool(name, { _meta: { 'acme/owner': 'billing' }, … }, cb)` on MCP; `tool({ metadata: { … } })` in the SDK
- `Tool.Readonly` → `registerTool(name, { annotations: { readOnlyHint: true }, … }, cb)`
- `Tool.Destructive` → `annotations: { destructiveHint: true }`
- `Tool.Idempotent` → `annotations: { idempotentHint: true }`
- `Tool.OpenWorld` → `annotations: { openWorldHint: true }`
- `Tool.Strict` → `tool({ strict: true, … })`
- `Tool.getStrictMode` → `tool.strict`
- `Tool.ExecutionFailure` → A tool result with `output: { type: 'execution-denied', reason }` (and the `tool-output-denied` stream part)

**Provided by `@better-effect/core`** (`core`, 2)

- `Tool.Failure` → `ErrorOf<ReturnType<typeof getInvoice>>` (N-C08-03)
- `Tool.Handler` → `(input: { id: string }) => Op<Invoice, InvoiceNotFound, { db: Db }>`

**Proposed addition** (`new-in-be`, 2)

- `Tool.Tool` → `const getInvoiceTool = toTool({ description: 'Look up one invoice by id', inputSchema: toStandardJsonSchema(z.object({ id: z.string() })), op: ({ id }) => getInvoice(id) }, { deps, failures: { InvoiceNotFound: (e) => 'No invoice ' + e.id } })`
- `Tool.make` → `toTool({ description, inputSchema, op }, { deps, failures })`. Today without the helper: `tool({ description, inputSchema, execute: async (input, { abortSignal }) => { const r = await run(getInvoice(input.id), deps, { signal: abortSignal }); return r.kind === 'ok' ? r.value : { error: r.error.name } } })`

**Still open; what you write today** (`open`, 3)

- `Tool.FailureMode` → Q-C07-04. Today: every typed failure of the tool op is rendered for the model: `failures: { InvoiceNotFound: (e) => 'No invoice ' + e.id }`; to fail the whole call instead, do the work before `generate` and `fail` in the op
- `Tool.getJsonSchema` → Q-C11-08. Today: `await asSchema(tool.inputSchema).jsonSchema` from `ai`, or straight from the validator: `toJsonSchema(Input)` (`@valibot/to-json-schema`), `toJsonSchema(Input)`
- `Tool.getJsonSchemaFromSchema` → Q-C11-08. Today: `toJsonSchema(Input)` from `@valibot/to-json-schema`, or `Input['~standard'].jsonSchema.input({ target: 'draft-2020-12' })` where the validator implements it

## Use these instead

`Tool`: a schema, a description and a function. The SDK's `tool()` takes exactly those, and takes any Standard Schema.

- [ai](https://www.npmjs.com/package/ai): `tool`, `dynamicTool`, `jsonSchema`, `asSchema`, `InferToolInput` / `InferToolOutput`, approval and strict mode. Fits because: `execute(input, { abortSignal, toolCallId, messages })` is a plain async function, so an op runs inside it with `run(op, deps, { signal })`
- [@valibot/to-json-schema](https://www.npmjs.com/package/@valibot/to-json-schema): `toStandardJsonSchema(schema)`: the JSON Schema side a valibot schema needs before the SDK or the MCP server accepts it. Fits because: verified with `ai@7` and `@modelcontextprotocol/server@2`; Zod and ArkType schemas need no converter
- [@modelcontextprotocol/server](https://www.npmjs.com/package/@modelcontextprotocol/server): the same tool served over MCP with `registerTool` and `annotations`. Fits because: takes the same schema value; see `ai/McpServer`

### Sketch: `toTool` (N-C07-04)

Type-checked against `ai@7.0.184`. The cast is internal: the SDK's `Tool` type is conditional on the output type, which a generic helper cannot resolve.

```ts reference
import { run } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import type { FlexibleSchema, Tool } from 'ai';

export const toTool = <I, A, E extends { name: string }, R>(
  config: { description: string; inputSchema: FlexibleSchema<I>; op: (input: I) => Op<A, E, R> },
  wiring: { deps: R; failures: { [K in E['name']]: (e: Extract<E, { name: K }>) => string } },
): Tool<I, A | { error: string }> =>
  ({
    description: config.description,
    inputSchema: config.inputSchema,
    execute: async (input: I, { abortSignal }: { abortSignal?: AbortSignal }) => {
      const r = await run(config.op(input), wiring.deps, { signal: abortSignal });
      if (r.kind === 'ok') return r.value;
      const render = wiring.failures[r.error.name as E['name']] as (e: E) => string;
      return { error: render(r.error) }; // the model reads this and can react
    },
  }) as unknown as Tool<I, A | { error: string }>;
```

A missing entry in `failures` is a compile error, the same exhaustiveness `opHandler` gives HTTP handlers (Q-C21-01).

## Notes and gaps

- Design position (N-C07-04): better-effect does not define a tool type. The tool is the SDK's; the handler is an op. `toTool` is the bridge, and it has the same two-part shape as `opHandler` in C21: what the op is (description, schema, op) and how it is wired at this edge (deps, failures).
- Tool input schemas must be Standard Schemas that also expose JSON Schema, because the model needs the JSON Schema and the SDK needs to validate. This is the same pairing OpenAPI generation needed in C21; Q-C11-08 decides whether `@better-effect/schema` hides the difference.
- Deps for tools: `toTool` is called inside an op body where `deps` is in scope, so a tool can use anything the surrounding op declares. The SDK's own injection path (`contextSchema` / `toolsContext`) is not used; it would be a second dependency mechanism (CC-03 Dependencies).
- Cancellation: the SDK passes the call's `abortSignal` to `execute`; `toTool` hands it to `run`, so aborting `generate` aborts running tools (CC-02).
- Defects: verified with `ai@7` that a throw inside `execute` does not reject `generateText`; it becomes a `tool-error` part and the model continues. That hides bugs unless the helper intervenes (Q-C07-04).
- Open (failure modes and defects): Q-C07-04: what happens to failures and defects inside a tool. Both libraries swallow throws: the AI SDK turns a throw in `execute` into a `tool-error` part and lets the model continue; the MCP server turns it into `{ isError: true }` with the error message as text, which leaks internals to the client. D1 DL-27 says `run` reports defects as the `defect` kind (it supersedes the old rule under which a thrown value stayed a native throw). Candidates for `toTool` / `toMCPTool`: (a) typed failures are rendered for the model through an exhaustive `failures` record keyed by `name` (the `opHandler` shape of Q-C21-01), defects are left to the library; (b) as (a), but a defect aborts the run (the helper aborts a linked `AbortController`) and is rethrown from `generate`, and on MCP, where the SDK converts every throw (even a `ProtocolError`, verified) into an `isError` result, the helper returns the fixed text 'Internal error' and hands the original to an `onDefect` hook or the active span; (c) per-tag choice between 'tell the model' and 'fail the whole call', which is upstream's `failureMode: 'return' | 'error'`. This file set assumes (b) for defects and (a) for typed failures
- Open (`FailureMode`): Q-C07-04: what happens to failures and defects inside a tool. Both libraries swallow throws: the AI SDK turns a throw in `execute` into a `tool-error` part and lets the model continue; the MCP server turns it into `{ isError: true }` with the error message as text, which leaks internals to the client. D1 DL-27 says `run` reports defects as the `defect` kind (it supersedes the old rule under which a thrown value stayed a native throw). Candidates for `toTool` / `toMCPTool`: (a) typed failures are rendered for the model through an exhaustive `failures` record keyed by `name` (the `opHandler` shape of Q-C21-01), defects are left to the library; (b) as (a), but a defect aborts the run (the helper aborts a linked `AbortController`) and is rethrown from `generate`, and on MCP, where the SDK converts every throw (even a `ProtocolError`, verified) into an `isError` result, the helper returns the fixed text 'Internal error' and hands the original to an `onDefect` hook or the active span; (c) per-tag choice between 'tell the model' and 'fail the whole call', which is upstream's `failureMode: 'return' | 'error'`. This file set assumes (b) for defects and (a) for typed failures
- Open (`getJsonSchema`): Q-C11-08 (existing): should `@better-effect/schema` export `jsonSchema(schema, { target })` over the Standard JSON Schema interface? Tool definitions are the second consumer after OpenAPI. New fact for the answer: valibot 1.5 does not implement the Standard JSON Schema side by itself (verified: the SDK rejects a bare valibot schema), it needs `toStandardJsonSchema` from `@valibot/to-json-schema`; Zod 4 and ArkType do
- Open (`getJsonSchemaFromSchema`): Q-C11-08 (existing), same question as `getJsonSchema`

---
<!-- file: api/packages/effect/ai/Toolkit.md -->

# packages/effect/ai/Toolkit → better-effect

Upstream purpose: A named collection of tools plus the machinery to attach handlers to them: a toolkit becomes a layer or context once every tool has a handler, and exposes a `handle` function that decodes parameters, runs the handler (which may report preliminary results), encodes the result and records a tool span. Toolkits can be merged. References control how many preliminary results are buffered and whether arguments are written to spans.

Module disposition: out-of-scope (recipe: airlocks/ai-tools.ts; Q-P3-18 open: disposition word) → an object literal of tools (`ToolSet` in the AI SDK): `const tools = { getInvoice: toTool(…), listInvoices: toTool(…) }`; merge is spread; handlers are not attached later because each `toTool` already carries its op

Package fate: see package summary (`ai/index`): the `effect/unstable/ai` subpath becomes the AI recipe (`airlocks/ai.ts`) over the Vercel AI SDK (proposed, N-C07-01) and the MCP recipes (`airlocks/mcp-client.ts`, `airlocks/mcp-server.ts`) over the official MCP SDK (proposed, N-C07-06); AG-UI, tokenizers and agent frameworks are out of scope. There is no `@better-effect/ai` (DL-05)

## Exports (18)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Toolkit` | interface | `out-of-scope` | `const tools = { getInvoice: getInvoiceTool, listInvoices: listInvoicesTool } satisfies ToolSet` | Type `ToolSet` from `ai`; recipe: airlocks/ai-tools.ts (Q-P3-18 open: disposition word) |
| `HandlerContext` | interface | `out-of-scope` | The second argument of `execute`: `{ toolCallId, messages, abortSignal }` | Upstream's `preliminary(value)` is a `yield` in an async-generator `execute`; `modelOutput(parts)` is the tool's `toModelOutput` option; recipe: airlocks/ai-tools.ts (Q-P3-18 open: disposition word) |
| `Any` | interface | `not-needed` | `ToolSet` | Erased type |
| `Tools` | type | `not-needed` | `typeof tools` | Type-level helper |
| `ToolsByName` | type | `not-needed` | `typeof tools`; it is already keyed by name | Type-level helper |
| `HandlersFrom` | type | `not-needed` | Nothing to write; there is no handler record. A tool without a handler is a tool without `execute`, on purpose | The compile-time completeness upstream gets from this type comes for free when definition and handler are one value |
| `WithHandler` | interface | `not-needed` | Nothing to write; `toTool(…, { deps, failures })` returns a ready tool | No two-phase construction |
| `WithHandlerTools` | type | `not-needed` | `typeof tools` | Type-level helper |
| `FailureOrigin` | const | `not-needed` | Nothing to write; see `Tool.FailureOrigin` | A cause annotation; there is no cause tree (CC-01 Errors) |
| `PreliminaryBuffer` | const | `not-needed` | Nothing to write; an async generator is pulled, so it cannot run ahead of its consumer | Buffer limits are for push-based producers |
| `RecordToolArguments` | const | `out-of-scope` | `generate({ …, telemetry: { recordInputs: false, recordOutputs: false } })` | Per-call switch in the SDK's telemetry options; part of Q-C07-05 (d); recipe: airlocks/ai-tools.ts (Q-P3-18 open: disposition word) |
| `stringifyToolArguments` | const | `not-needed` | `JSON.stringify(input)` | The integration writes `gen_ai.tool.call.arguments` itself |
| `empty` | const | `platform` | `{}` | An object literal |
| `make` | const | `platform` | `{ getInvoice: getInvoiceTool, listInvoices: listInvoicesTool }` | An object literal; the key is the tool name |
| `SimplifyRecord` | type | `not-needed` | Nothing to write | Type-display helper |
| `MergeRecords` | type | `not-needed` | Nothing to write; the type of a spread | Type-level helper |
| `MergedTools` | type | `not-needed` | Nothing to write; `typeof { ...a, ...b }` | Type-level helper |
| `merge` | const | `platform` | `const tools = { ...billingTools, ...searchTools }` | Later keys win, as with any spread |

## You already have this

A collection with `make`, `merge`, `empty`, `of`, `toLayer` and four type utilities to describe its contents. Also known as `{ a, b }`.

**The platform already does it** (`platform`, 3)

- `Toolkit.empty` → `{}`
- `Toolkit.make` → `{ getInvoice: getInvoiceTool, listInvoices: listInvoicesTool }`
- `Toolkit.merge` → `const tools = { ...billingTools, ...searchTools }`

**The concept is gone; write this instead** (`not-needed`, 12)

- `Toolkit.Any` → `ToolSet`
- `Toolkit.Tools` → `typeof tools`
- `Toolkit.ToolsByName` → `typeof tools`; it is already keyed by name
- `Toolkit.HandlersFrom` → Nothing to write; there is no handler record. A tool without a handler is a tool without `execute`, on purpose
- `Toolkit.WithHandler` → Nothing to write; `toTool(…, { deps, failures })` returns a ready tool
- `Toolkit.WithHandlerTools` → `typeof tools`
- `Toolkit.FailureOrigin` → Nothing to write; see `Tool.FailureOrigin`
- `Toolkit.PreliminaryBuffer` → Nothing to write; an async generator is pulled, so it cannot run ahead of its consumer
- `Toolkit.stringifyToolArguments` → `JSON.stringify(input)`
- `Toolkit.SimplifyRecord` → Nothing to write
- `Toolkit.MergeRecords` → Nothing to write; the type of a spread
- `Toolkit.MergedTools` → Nothing to write; `typeof { ...a, ...b }`

**Done by a recipe over the library you already picked** (`out-of-scope`, recipe (Q-P3-18), 3)

- `Toolkit.Toolkit` → `const tools = { getInvoice: getInvoiceTool, listInvoices: listInvoicesTool } satisfies ToolSet`
- `Toolkit.HandlerContext` → The second argument of `execute`: `{ toolCallId, messages, abortSignal }`
- `Toolkit.RecordToolArguments` → `generate({ …, telemetry: { recordInputs: false, recordOutputs: false } })`

## Use these instead

`Toolkit`: a record of tools, with ceremony. The record needs no library.

- [ai](https://www.npmjs.com/package/ai): `ToolSet` type, `activeTools`, `toolChoice`, `toolCallConcurrency`, tool execution with spans. Fits because: tools are a plain object option on `generateText` / `streamText`
- [@ai-sdk/mcp](https://www.npmjs.com/package/@ai-sdk/mcp): tools discovered from an MCP server: `await mcp.tools()` returns a `ToolSet`. Fits because: spread it next to local tools: `{ ...local, ...remote }`
- [@mastra/core](https://www.npmjs.com/package/@mastra/core): an agent framework, if you want agents, memory and workflows on top of tools. Fits because: built on the same AI SDK model and tool types; outside better-effect's scope

## Notes and gaps

- Restricting tools per call: `activeTools: ['getInvoice']` on `generate`; per step: the `prepareStep` option.
- Concurrency of tool execution: `toolCallConcurrency` on the call. Inside a tool op, `all({ concurrency })` and `semaphore` from better-effect apply as usual.
- One toolkit, two edges: upstream serves the same toolkit to a model and to an MCP server. Here the shared part is the op and its schema; `toTool` wires it for the model and `toMCPTool` for MCP (`ai/McpServer`). Whether a neutral definition object should sit above both is part of Q-C07-04's answer space and is not assumed.

---
<!-- file: api/packages/effect/ai/WorkloadIdentity.md -->

# packages/effect/ai/WorkloadIdentity → better-effect

Upstream purpose: Builds an HTTP-client transform that authenticates provider requests with a short-lived access token obtained by exchanging a workload identity token (for example a platform OIDC token) at an HTTPS token endpoint. The access token is cached until shortly before it expires; the identity token is never sent anywhere but the validated endpoint, redirects are refused and error messages are scrubbed of the token.

Module disposition: package → a `fetch` wrapper given to the provider (`createAnthropic({ fetch })`) whose token comes from a `memo`-ised exchange op (`@better-effect/cache`): `memo(() => exchange, { ttl: (t) => t.expiresIn - 60_000, inFlight: 'share' })`

Package fate: see package summary (`ai/index`): the `effect/unstable/ai` subpath becomes the AI recipe (`airlocks/ai.ts`) over the Vercel AI SDK (proposed, N-C07-01) and the MCP recipes (`airlocks/mcp-client.ts`, `airlocks/mcp-server.ts`) over the official MCP SDK (proposed, N-C07-06); AG-UI, tokenizers and agent frameworks are out of scope. There is no `@better-effect/ai` (DL-05)

## Exports (1)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `make` | const | `package` | `createAnthropic({ fetch: authFetch(deps) })`, where `authFetch` sets `authorization` from `memo(() => exchange, { ttl: (t) => t.expiresIn - 60_000, inFlight: 'share' })` (`@better-effect/cache`); see the recipe | The three safety rules carry over as code, not as a package: HTTPS-only token URL (check once at wiring; a bad URL is a defect), `redirect: 'error'` on the exchange request, and no `cause` on the failure because it may contain the identity token. `ttl(result)` is B-02; a failed exchange is not cached |

## You already have this

Keyless auth, done carefully. The careful part is worth keeping; the HttpClient transform is a `fetch` argument.

**Provided by another `@better-effect/*` package** (`package`, 1)

- `WorkloadIdentity.make` → `createAnthropic({ fetch: authFetch(deps) })`, where `authFetch` sets `authorization` from `memo(() => exchange, { ttl: (t) => t.expiresIn - 60_000, inFlight: 'share' })` (`@better-effect/cache`); see the recipe

## Use these instead

`WorkloadIdentity`: token exchange plus a cache. The cache is `memo`; the exchange is one `fetch`, or the cloud's own library.

- [@vercel/oidc](https://www.npmjs.com/package/@vercel/oidc): reads the platform OIDC token on Vercel (`getVercelOidcToken()`). Fits because: one async function; the result feeds the exchange op
- [google-auth-library](https://www.npmjs.com/package/google-auth-library): Workload Identity Federation for Google Cloud, with refresh built in. Fits because: returns headers or a token as a Promise; lift with `airlock`
- [@aws-sdk/credential-providers](https://www.npmjs.com/package/@aws-sdk/credential-providers): `fromWebToken` / `fromTokenFile` for AWS (Bedrock). Fits because: the AWS SDK and `@ai-sdk/amazon-bedrock` accept the provider directly

### Recipe: exchanged token on a provider's `fetch`

```ts reference
class TokenExchangeFailed extends NamedError('TokenExchangeFailed')<{ status: number | undefined }> {}

const exchange = op<{ errors: TokenExchangeFailed; deps: { identityToken: () => Promise<string>; fetch: typeof fetch } }>('exchange')(
  async ({ deps, signal, fail, use }) => {
    const res = await deps
      .fetch(TOKEN_URL, { method: 'POST', redirect: 'error', signal, body: new URLSearchParams({ grant_type: GRANT, subject_token: await deps.identityToken() }) })
      .catch(() => fail(new TokenExchangeFailed({ status: undefined }))); // no cause: it may reference the token
    if (!res.ok) return fail(new TokenExchangeFailed({ status: res.status }));
    const body = await use(decode(z.object({ access_token: z.string().check(z.regex(/^[\x21-\x7E]+$/)), expires_in: z.prefault(z.number(), 3600) }))(await res.json()));
    return { token: body.access_token, expiresIn: body.expires_in * 1000 };
  },
);

const accessToken = memo(exchange, { key: () => 'accessToken', ttl: (t) => t.expiresIn - 60_000, inFlight: 'share' });

const authFetch = (deps: Deps): typeof fetch => async (input, init) => {
  const { token } = unwrap(await run(accessToken, deps, { signal: init?.signal ?? undefined }));
  const headers = new Headers(init?.headers);
  headers.set('authorization', `Bearer ${token}`);
  return fetch(input, { ...init, headers });
};
// wire({ model: (deps) => createAnthropic({ fetch: authFetch(deps) })(config.modelId) })
```

## Notes and gaps

- The identity token is a secret: declare it as `redacted` in `@better-effect/config` when it comes from the environment (C08 pages), and read it through a function dep when the platform rotates it.
- Concurrent first calls share one exchange through `inFlight`; upstream gets the same effect from its cache.

---
<!-- file: api/packages/effect/ai/index.md -->

# packages/effect/ai/index → better-effect

Upstream purpose: Barrel of upstream's AI package (`effect/unstable/ai`): a provider-neutral language model service with prompts, responses, tools, toolkits and typed errors; embeddings, tokenizer and id-generator services; a stateful chat; GenAI telemetry; closed-question decisions; Agent Skill bundles; a complete MCP implementation (schemas, protocol recipes, server, client, client errors, test client); the AG-UI protocol (schemas, converters, server); and three provider-facing helpers (structured-output schema rewriters for two vendors, response-id tracking, workload-identity authentication).

Module disposition: out-of-scope (recipe: airlocks/mcp-client.ts; Q-P3-18 open: disposition word) → the AI recipe (`airlocks/ai.ts`) over the Vercel AI SDK (proposed, N-C07-01) and the MCP recipes (`airlocks/mcp-client.ts`, `airlocks/mcp-server.ts`) over the official MCP SDK (proposed, N-C07-06). No `@better-effect/ai` (DL-05). Both packages are thin: ops in, the library's own types out

Package fate: recipe. `effect/unstable/ai` is not rebuilt. Twenty-nine modules: `LanguageModel`, `EmbeddingModel`, `Tool`, `Toolkit`, `AiError` → the AI recipe (`airlocks/ai.ts`) over `ai` (N-C07-01..05: model in `deps`, `generate` / `stream` / `embed`, `toTool`, flat `AiFailure`); `Prompt`, `Response`, `Decision`, `DecisionModel`, `ResponseIdTracker` → the AI SDK's own data and calls, used directly; `McpServer`, `McpClient`, `McpClientError`, `McpTest` → the MCP recipes (`airlocks/mcp-client.ts`, `airlocks/mcp-server.ts`) over `@modelcontextprotocol/server` / `client` (N-C07-06); `McpSchema`, `AgUiSchema`, `Telemetry` → standard (protocol packages, OpenTelemetry GenAI conventions); `McpProtocol`, `Model`, `Chat`, `AnthropicStructuredOutput`, `OpenAiStructuredOutput` → not needed; `IdGenerator` → platform; `WorkloadIdentity` → `@better-effect/cache` `memo` plus a `fetch` wrapper; `AgUi`, `AgUiServer`, `Tokenizer`, `Skill` → out of scope with recipes. Open: Q-C07-01 (AI package or recipe), Q-C07-02 (MCP package or recipe, SDK line), Q-C07-03 (failure tags), Q-C07-04 (tool failures and defects), Q-C07-05 (GenAI telemetry ownership), Q-C07-06 (conversation state), Q-C07-07 (AG-UI), Q-C07-08 (experimental SDK APIs); reused: Q-C08-10, Q-C11-08, Q-C11-09, Q-C12-02, Q-C21-01, Q-C24-01..03, Q-C25-01, Q-C27-01

## Exports (28)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `AgUi` | namespace-re-export | `out-of-scope` | The `toAgUiEvents` async generator in the `ai/AgUi` recipe | See `ai/AgUi`. Q-C07-07 |
| `AgUiSchema` | namespace-re-export | `standard` | `import type { RunAgentInput, AGUIEvent } from '@ag-ui/core'`; `import { RunAgentInputSchema } from '@ag-ui/core/schemas'` | See `ai/AgUiSchema` |
| `AgUiServer` | namespace-re-export | `open` | Q-C07-07. Today: `app.post('/agent', …)` returning an SSE `Response` built with `EventEncoder` from `@ag-ui/encoder` (recipe in `ai/AgUi`) | See `ai/AgUiServer`. Q-C07-07 (user-owned, package-or-recipe): AG-UI. G2 has no recipe for it and upstream's server is a thin layer over its HTTP API package. Candidates: (a) out of scope with a recipe: types and schemas from `@ag-ui/core`, `EventEncoder` from `@ag-ui/encoder`, a forty-line mapper from AI SDK stream parts to AG-UI events, one Hono route (assumed here); (b) a user-owned agui recipe (DL-05; not listed in recipes-plan.md, name open) (`airlocks/agui.ts`) shipping that mapper and a `runAgent(op)` route helper. The mapper is the only real code; the AI SDK's own UI stream (`toUIMessageStreamResponse()`) is the alternative when the front end is not an AG-UI client |
| `AiError` | namespace-re-export | `open` | Q-C07-03. Today (proposed N-C07-03): `type AiFailure = AiRateLimited \| AiQuotaExceeded \| AiAuthFailed \| AiContentFiltered \| AiInvalidRequest \| AiUnavailable \| AiInvalidOutput \| AiError` and `toAiFailure(cause)` | See `ai/AiError`. Q-C07-03: the `AiFailure` tag set and its classifier (N-C07-03). Confirm (a) the eight tags (`AiRateLimited`, `AiQuotaExceeded`, `AiAuthFailed`, `AiContentFiltered`, `AiInvalidRequest`, `AiUnavailable`, `AiInvalidOutput`, catch-all `AiError`); (b) that a `content-filter` or `length` finish reason stays a value on the result (`result.finishReason`) and is not turned into a failure; (c) that the recipe always passes `maxRetries: 0` so retries exist in one place, `@better-effect/schedule` `retry` (CC-06), with `retryAfter` read from the `retry-after` header; (d) that the classifier is replaceable per call (same question as Q-C29-02 for `toDbError`) |
| `AnthropicStructuredOutput` | namespace-re-export | `not-needed` | `output: Output.object({ schema })`; `@ai-sdk/anthropic` adapts the JSON Schema | See `ai/AnthropicStructuredOutput` |
| `Chat` | namespace-re-export | `not-needed` | `const history: ModelMessage[] = []` and `history.push(...result.responseMessages)` | See `ai/Chat`. Q-C07-06 |
| `Decision` | namespace-re-export | `out-of-scope` | `{ team: { type: 'choice', instructions, criteria: { billing: '…', tech: '…' } } }` passed as `questions` | See `ai/Decision`. Q-C07-08; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `DecisionModel` | namespace-re-export | `open` | Q-C07-08. Today: `airlock({ classify: toAiFailure })((signal) => experimental_decide({ model, state, questions, abortSignal: signal }))` | See `ai/DecisionModel`. Q-C07-08: experimental upstream-of-upstream APIs. Decisions (`experimental_decide`), extraction, skills upload and tool approval are marked experimental in the AI SDK and may change in a minor release, which collides with QG-06 API stability if the AI recipe (`airlocks/ai.ts`) wraps them. Candidates: (a) no wrapper: the docs show `airlock({ classify: toAiFailure })((signal) => experimental_decide({ …, abortSignal: signal }))` and the recipe's stable surface stays at six exports (assumed here); (b) wrap them under an `@better-effect/labs-ai` package per DL-06 |
| `EmbeddingModel` | namespace-re-export | `out-of-scope` | `deps: { embedder: EmbeddingModel }` and `const { embeddings } = await use(embed(['text one', 'text two']))` | See `ai/EmbeddingModel`. N-C07-02; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `IdGenerator` | namespace-re-export | `platform` | `crypto.randomUUID()` | See `ai/IdGenerator` |
| `LanguageModel` | namespace-re-export | `open` | Q-C07-01. Today (proposed N-C07-01, N-C07-02, N-C07-05): `deps: { model: LanguageModel }` and `await use(generate({ prompt, tools, output: Output.object({ schema }) }))`; with no package: `airlock({ classify: toAiFailure })((signal) => generateText({ model, prompt, abortSignal: signal, maxRetries: 0 }))` | See `ai/LanguageModel`. Q-C07-01 (user-owned, package-or-recipe): does AI get a package? G1 §1.1 and D1 DL-05 name AI as a recipe area, but G2 §5.1 lists no AI recipe. Candidates: (a) the AI recipe (`airlocks/ai.ts`) over the Vercel AI SDK (`ai`), about six exports: `generate`, `stream`, `embed`, `toTool`, `toAiFailure`, the `AiFailure` classes (N-C07-01..05); (b) recipe only: the same sixty lines shown in the docs, each app owns them (the chat / cli / graphql treatment); (c) recipes over provider SDKs directly (`@anthropic-ai/sdk`, `openai`), which means one recipe per provider. This file set assumes (a) and shows the `airlock` spelling beside every helper so (b) costs nothing to switch to |
| `McpClient` | namespace-re-export | `out-of-scope` | `deps: { mcp: Client }` and `airlock({ classify: toMcpFailure })((signal) => deps.mcp.callTool({ name, arguments: args }, { signal }))` | See `ai/McpClient`. N-C07-06, Q-C07-02; recipe: airlocks/mcp-client.ts (Q-P3-18 open: disposition word) |
| `McpClientError` | namespace-re-export | `new-in-be` | `type McpFailure = McpUnavailable \| McpTimeout \| McpUnauthorized \| McpProtocolError \| McpToolError \| McpError` and `toMcpFailure(cause)` | See `ai/McpClientError`. N-C07-06 |
| `McpProtocol` | namespace-re-export | `not-needed` | Nothing to write; the SDK negotiates the protocol revision | See `ai/McpProtocol` |
| `McpSchema` | namespace-re-export | `standard` | `import type { CallToolResult, Tool } from '@modelcontextprotocol/server'`; `specTypeSchemas.CallToolResult` for run-time checks | See `ai/McpSchema` |
| `McpServer` | namespace-re-export | `open` | Q-C07-02. Today (proposed N-C07-06): `server.registerTool('get_invoice', { description, inputSchema }, toMCPTool(({ id }) => getInvoice(id), { deps, failures }))` and `createMcpHandler(() => buildServer(deps)).fetch` | See `ai/McpServer`. Q-C07-02 (user-owned, package-or-recipe): does MCP get the MCP recipes (`airlocks/mcp-client.ts`, `airlocks/mcp-server.ts`) (N-C07-06: `toMCPTool` for server callbacks, `toMcpFailure` for client calls), or is it a recipe over the official SDK? Second half of the question: which SDK line. `@modelcontextprotocol/sdk` 1.x (MIT) is now the maintenance line and stops at spec 2025-11-25; the current line is the split v2 packages `@modelcontextprotocol/server` and `@modelcontextprotocol/client` (Apache-2.0, spec 2026-07-28, Standard Schema tool inputs). This file set assumes the recipe and the v2 packages |
| `McpTest` | namespace-re-export | `out-of-scope` | `const [a, b] = InMemoryTransport.createLinkedPair()` | See `ai/McpTest`; recipe: airlocks/mcp-client.ts (Q-P3-18 open: disposition word) |
| `Model` | namespace-re-export | `not-needed` | `const model = anthropic(config.modelId)`; swap with `provide(op, { model })` | See `ai/Model` |
| `OpenAiStructuredOutput` | namespace-re-export | `not-needed` | `output: Output.object({ schema })`; `@ai-sdk/openai` adapts the JSON Schema | See `ai/OpenAiStructuredOutput` |
| `Prompt` | namespace-re-export | `out-of-scope` | `const messages: ModelMessage[] = [{ role: 'user', content: 'Hello' }]` | See `ai/Prompt`; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `Response` | namespace-re-export | `out-of-scope` | `result.text`, `result.toolCalls`, `result.usage`; streaming: `for await (const part of parts) if (part.type === 'text-delta') …` | See `ai/Response`; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `ResponseIdTracker` | namespace-re-export | `out-of-scope` | `providerOptions: { openai: { previousResponseId } }` | See `ai/ResponseIdTracker`; recipe: airlocks/ai.ts (Q-P3-18 open: disposition word) |
| `Skill` | namespace-re-export | `out-of-scope` | `parse` / `stringify` from `yaml` plus `decode(Frontmatter)`; upload with `uploadSkill` from `ai` | See `ai/Skill` |
| `Telemetry` | namespace-re-export | `standard` | `registerTelemetry(new OpenTelemetry({ tracer }))` from `@ai-sdk/otel`; constants from `@opentelemetry/semantic-conventions/incubating`; parent span `withSpan('answer', op)` | See `ai/Telemetry`. Q-C07-05 |
| `Tokenizer` | namespace-re-export | `out-of-scope` | `encode(text).length` from `gpt-tokenizer`, or the provider's count endpoint | See `ai/Tokenizer` |
| `Tool` | namespace-re-export | `new-in-be` | `toTool({ description, inputSchema, op }, { deps, failures })` | See `ai/Tool`. N-C07-04, Q-C07-04, Q-C11-08 |
| `Toolkit` | namespace-re-export | `out-of-scope` | `const tools = { getInvoice: getInvoiceTool, listInvoices: listInvoicesTool }` | See `ai/Toolkit`; recipe: airlocks/ai-tools.ts (Q-P3-18 open: disposition word) |
| `WorkloadIdentity` | namespace-re-export | `package` | `createAnthropic({ fetch: authFetch(deps) })` with the token from `memo(() => exchange, { ttl: (t) => t.expiresIn - 60_000 })` (`@better-effect/cache`) | See `ai/WorkloadIdentity` |

## You already have this

Twenty-nine modules: a model abstraction, two protocols re-implemented from their specifications, and a stateful chat. The ecosystem had all four; they are listed below.

**The platform already does it** (`platform`, 1)

- `ai.IdGenerator` → `crypto.randomUUID()`

**A standard already covers it** (`standard`, 3)

- `ai.AgUiSchema` → `import type { RunAgentInput, AGUIEvent } from '@ag-ui/core'`; `import { RunAgentInputSchema } from '@ag-ui/core/schemas'`
- `ai.McpSchema` → `import type { CallToolResult, Tool } from '@modelcontextprotocol/server'`; `specTypeSchemas.CallToolResult` for run-time checks
- `ai.Telemetry` → `registerTelemetry(new OpenTelemetry({ tracer }))` from `@ai-sdk/otel`; constants from `@opentelemetry/semantic-conventions/incubating`; parent span `withSpan('answer', op)`

**The concept is gone; write this instead** (`not-needed`, 5)

- `ai.AnthropicStructuredOutput` → `output: Output.object({ schema })`; `@ai-sdk/anthropic` adapts the JSON Schema
- `ai.Chat` → `const history: ModelMessage[] = []` and `history.push(...result.responseMessages)`
- `ai.McpProtocol` → Nothing to write; the SDK negotiates the protocol revision
- `ai.Model` → `const model = anthropic(config.modelId)`; swap with `provide(op, { model })`
- `ai.OpenAiStructuredOutput` → `output: Output.object({ schema })`; `@ai-sdk/openai` adapts the JSON Schema

**Not our product area; write this instead** (`out-of-scope`, 3)

- `ai.AgUi` → The `toAgUiEvents` async generator in the `ai/AgUi` recipe
- `ai.Skill` → `parse` / `stringify` from `yaml` plus `decode(Frontmatter)`; upload with `uploadSkill` from `ai`
- `ai.Tokenizer` → `encode(text).length` from `gpt-tokenizer`, or the provider's count endpoint

**Done by a recipe over the library you already picked** (`out-of-scope`, recipe (Q-P3-18), 8)

- `ai.Decision` → `{ team: { type: 'choice', instructions, criteria: { billing: '…', tech: '…' } } }` passed as `questions`
- `ai.EmbeddingModel` → `deps: { embedder: EmbeddingModel }` and `const { embeddings } = await use(embed(['text one', 'text two']))`
- `ai.McpClient` → `deps: { mcp: Client }` and `airlock({ classify: toMcpFailure })((signal) => deps.mcp.callTool({ name, arguments: args }, { signal }))`
- `ai.McpTest` → `const [a, b] = InMemoryTransport.createLinkedPair()`
- `ai.Prompt` → `const messages: ModelMessage[] = [{ role: 'user', content: 'Hello' }]`
- `ai.Response` → `result.text`, `result.toolCalls`, `result.usage`; streaming: `for await (const part of parts) if (part.type === 'text-delta') …`
- `ai.ResponseIdTracker` → `providerOptions: { openai: { previousResponseId } }`
- `ai.Toolkit` → `const tools = { getInvoice: getInvoiceTool, listInvoices: listInvoicesTool }`

**Provided by another `@better-effect/*` package** (`package`, 1)

- `ai.WorkloadIdentity` → `createAnthropic({ fetch: authFetch(deps) })` with the token from `memo(() => exchange, { ttl: (t) => t.expiresIn - 60_000 })` (`@better-effect/cache`)

**Proposed addition** (`new-in-be`, 2)

- `ai.McpClientError` → `type McpFailure = McpUnavailable | McpTimeout | McpUnauthorized | McpProtocolError | McpToolError | McpError` and `toMcpFailure(cause)`
- `ai.Tool` → `toTool({ description, inputSchema, op }, { deps, failures })`

**Still open; what you write today** (`open`, 5)

- `ai.AgUiServer` → Q-C07-07. Today: `app.post('/agent', …)` returning an SSE `Response` built with `EventEncoder` from `@ag-ui/encoder` (recipe in `ai/AgUi`)
- `ai.AiError` → Q-C07-03. Today (proposed N-C07-03): `type AiFailure = AiRateLimited | AiQuotaExceeded | AiAuthFailed | AiContentFiltered | AiInvalidRequest | AiUnavailable | AiInvalidOutput | AiError` and `toAiFailure(cause)`
- `ai.DecisionModel` → Q-C07-08. Today: `airlock({ classify: toAiFailure })((signal) => experimental_decide({ model, state, questions, abortSignal: signal }))`
- `ai.LanguageModel` → Q-C07-01. Today (proposed N-C07-01, N-C07-02, N-C07-05): `deps: { model: LanguageModel }` and `await use(generate({ prompt, tools, output: Output.object({ schema }) }))`; with no package: `airlock({ classify: toAiFailure })((signal) => generateText({ model, prompt, abortSignal: signal, maxRetries: 0 }))`
- `ai.McpServer` → Q-C07-02. Today (proposed N-C07-06): `server.registerTool('get_invoice', { description, inputSchema }, toMCPTool(({ id }) => getInvoice(id), { deps, failures }))` and `createMcpHandler(() => buildServer(deps)).fetch`

## Use these instead

`effect/unstable/ai`: an AI platform inside a utility library. Three maintained projects cover it, and each speaks Promise and `AbortSignal`.

- [ai](https://www.npmjs.com/package/ai): provider-neutral models, tools, structured output, streaming, embeddings, telemetry hooks. Fits because: plain async, `abortSignal`, Standard Schema, mock models for tests; the base of the AI recipe (`airlocks/ai.ts`)
- [@modelcontextprotocol/server](https://www.npmjs.com/package/@modelcontextprotocol/server): the official MCP server SDK (with `@modelcontextprotocol/client` for the other side). Fits because: fetch-handler transport, Standard Schema inputs, per-request `AbortSignal`; the base of the MCP recipes (`airlocks/mcp-client.ts`, `airlocks/mcp-server.ts`)
- [@ag-ui/core](https://www.npmjs.com/package/@ag-ui/core): AG-UI protocol types and schemas. Fits because: types and Standard Schemas only; the server is one route

### Proposed shape of the area

```mermaid
flowchart LR
  App["Application ops<br/>deps: { model, embedder, mcp, db }"]
  subgraph BE["better-effect (proposed)"]
    AAI["./airlocks/ai.ts<br/>generate, stream, embed,<br/>toTool, toAiFailure, AiFailure"]
    AMCP["./airlocks/mcp-client.ts<br/>toMCPTool, toMcpFailure, McpFailure"]
  end
  SDK["ai (Vercel AI SDK)<br/>+ @ai-sdk/* providers"]
  MCP["@modelcontextprotocol/server<br/>@modelcontextprotocol/client"]
  OT["@ai-sdk/otel → OpenTelemetry<br/>gen_ai.* spans"]
  AG["@ag-ui/core + one route<br/>(recipe, out of scope)"]
  App --> AAI --> SDK
  App --> AMCP --> MCP
  SDK --> OT
  App -. recipe .-> AG
  App -- "@better-effect/core, @better-effect/schedule, @better-effect/cache, @better-effect/opentelemetry, @better-effect/stream" --> BE
```

| Proposal | What | Depends on |
|---|---|---|
| N-C07-01 | the AI recipe (`airlocks/ai.ts`) over `ai` | Q-C07-01 (package or recipe, user-owned) |
| N-C07-02 | Model ports in `deps` (`LanguageModel`, `EmbeddingModel` types from `ai`); `generate`, `embed` | Q-C07-01 |
| N-C07-03 | `AiFailure` flat `NamedError` union and `toAiFailure` | Q-C07-03 (tag set); Q-C11-09 (wire schema) |
| N-C07-04 | `toTool(config, { deps, failures })` | Q-C07-04 (failures and defects in tools); Q-C21-01 (`{ deps, failures }` shape); Q-C11-08 (JSON Schema from Standard Schema) |
| N-C07-05 | `stream(options)` returning the SDK's `ReadableStream` of parts | Q-C08-10 (typed stream failures); Q-C27-01 (streaming procedures); Q-P03-01 (operator scope) |
| N-C07-06 | the MCP recipes (`airlocks/mcp-client.ts`, `airlocks/mcp-server.ts`): `toMCPTool`, `toMcpFailure`, `McpFailure` | Q-C07-02 (package or recipe, SDK line); Q-C07-04; Q-C11-09 |
| (no proposal) | GenAI telemetry through `@ai-sdk/otel` and `withSpan` | Q-C07-05; Q-C12-02 (span options); Q-C24-01..03 (flush, fetch-only runtimes, scope) |

## Notes and gaps

- Why a recipe and not out-of-scope: G1 §1.1 (parity table) and D1 DL-05 list AI among the recipe areas, unlike chat, CLI or GraphQL. G2 §5.1 does not yet list an AI recipe, which is the gap N-C07-01 records. The decision itself is user-owned (Q-C07-01); every row shows the spelling without the helper, so the answer changes packaging, not the mapping.
- Why the Vercel AI SDK as the base: it already is the provider-neutral contract (one `LanguageModel` type, dozens of providers), every call takes an `AbortSignal`, tools and structured output take Standard Schemas, tests have mock models, telemetry goes to OpenTelemetry, and the licence is Apache-2.0. Provider SDKs remain usable directly with `airlock` and the same failure tags.
- What the recipes deliberately do not contain: a prompt or response data model (the SDK's plain objects), a tool type (the SDK's), protocol types (the protocol packages), a conversation class (an array), a tokenizer, an agent framework. Proposed surface: six exports for AI, three for MCP.
- Finding for the brief: `@modelcontextprotocol/sdk` (named in the task) is now the v1 maintenance line; its README points to the split v2 packages `@modelcontextprotocol/server` and `@modelcontextprotocol/client` as current. The sketches here were type-checked and run against v2 (Q-C07-02).
- Sketches in this batch were compiled with `tsc --strict --erasableSyntaxOnly` against the real packages (`ai@7.0.184`, `@modelcontextprotocol/server@2.4.0`, `@modelcontextprotocol/client@2.4.0`, `@ag-ui/core@1.0.5`) using a stand-in for `@better-effect/core`; the behaviours cited as verified (stream failures in-band, throws in tools swallowed, valibot needing a JSON Schema converter, single-step default) were observed with the SDK's mock models and an in-memory MCP transport.
- Docs page suggestions: "AI: models, tools and structured output" (recipe page), "MCP: serve and call tools" (recipe page), "Agent UIs: bring a protocol package" (out-of-scope recipe page for AG-UI and the AI SDK UI stream), plus a section "GenAI telemetry" in "Observability with OpenTelemetry".
- Open (`AgUiServer`): See `ai/AgUiServer`. Q-C07-07 (user-owned, package-or-recipe): AG-UI. G2 has no recipe for it and upstream's server is a thin layer over its HTTP API package. Candidates: (a) out of scope with a recipe: types and schemas from `@ag-ui/core`, `EventEncoder` from `@ag-ui/encoder`, a forty-line mapper from AI SDK stream parts to AG-UI events, one Hono route (assumed here); (b) a user-owned agui recipe (DL-05; not listed in recipes-plan.md, name open) (`airlocks/agui.ts`) shipping that mapper and a `runAgent(op)` route helper. The mapper is the only real code; the AI SDK's own UI stream (`toUIMessageStreamResponse()`) is the alternative when the front end is not an AG-UI client
- Open (`AiError`): See `ai/AiError`. Q-C07-03: the `AiFailure` tag set and its classifier (N-C07-03). Confirm (a) the eight tags (`AiRateLimited`, `AiQuotaExceeded`, `AiAuthFailed`, `AiContentFiltered`, `AiInvalidRequest`, `AiUnavailable`, `AiInvalidOutput`, catch-all `AiError`); (b) that a `content-filter` or `length` finish reason stays a value on the result (`result.finishReason`) and is not turned into a failure; (c) that the recipe always passes `maxRetries: 0` so retries exist in one place, `@better-effect/schedule` `retry` (CC-06), with `retryAfter` read from the `retry-after` header; (d) that the classifier is replaceable per call (same question as Q-C29-02 for `toDbError`)
- Open (`DecisionModel`): See `ai/DecisionModel`. Q-C07-08: experimental upstream-of-upstream APIs. Decisions (`experimental_decide`), extraction, skills upload and tool approval are marked experimental in the AI SDK and may change in a minor release, which collides with QG-06 API stability if the AI recipe (`airlocks/ai.ts`) wraps them. Candidates: (a) no wrapper: the docs show `airlock({ classify: toAiFailure })((signal) => experimental_decide({ …, abortSignal: signal }))` and the recipe's stable surface stays at six exports (assumed here); (b) wrap them under an `@better-effect/labs-ai` package per DL-06
- Open (`LanguageModel`): See `ai/LanguageModel`. Q-C07-01 (user-owned, package-or-recipe): does AI get a package? G1 §1.1 and D1 DL-05 name AI as a recipe area, but G2 §5.1 lists no AI recipe. Candidates: (a) the AI recipe (`airlocks/ai.ts`) over the Vercel AI SDK (`ai`), about six exports: `generate`, `stream`, `embed`, `toTool`, `toAiFailure`, the `AiFailure` classes (N-C07-01..05); (b) recipe only: the same sixty lines shown in the docs, each app owns them (the chat / cli / graphql treatment); (c) recipes over provider SDKs directly (`@anthropic-ai/sdk`, `openai`), which means one recipe per provider. This file set assumes (a) and shows the `airlock` spelling beside every helper so (b) costs nothing to switch to
- Open (`McpServer`): See `ai/McpServer`. Q-C07-02 (user-owned, package-or-recipe): does MCP get the MCP recipes (`airlocks/mcp-client.ts`, `airlocks/mcp-server.ts`) (N-C07-06: `toMCPTool` for server callbacks, `toMcpFailure` for client calls), or is it a recipe over the official SDK? Second half of the question: which SDK line. `@modelcontextprotocol/sdk` 1.x (MIT) is now the maintenance line and stops at spec 2025-11-25; the current line is the split v2 packages `@modelcontextprotocol/server` and `@modelcontextprotocol/client` (Apache-2.0, spec 2026-07-28, Standard Schema tool inputs). This file set assumes the recipe and the v2 packages
