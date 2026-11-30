/**
 * Type fixtures for @better-effect/adapter-ai (adapter-ai.d.ts) and the MCP recipe surface
 * (adapter-ai.mcp.d.ts). Compile-only: `tsc --noEmit --strict --erasableSyntaxOnly` against `ai` 7.0.184,
 * `@modelcontextprotocol/server` 2.4.0, `valibot` 1.5.0 and `@valibot/to-json-schema` 1.8.0
 * (phase2/scripts/api-ai/tc/tsconfig.json). Every `@ts-expect-error` pins a rule of adapter-ai.md.
 */
import { Output, isStepCount, jsonSchema, type LanguageModel, type EmbeddingModel } from "ai";
import { McpServer, type CallToolResult, type ServerContext } from "@modelcontextprotocol/server";
import { toStandardJsonSchema } from "@valibot/to-json-schema";
import * as v from "valibot";
import { Tagged, op, recover, run, settle, type Op, type Result } from "./core.js";
import { retry } from "./schedule.js";
import {
  embed,
  generate,
  opTool,
  stream,
  toAiFailure,
  type AiFailure,
  type ModelDeps,
  type ToolFailureOutput,
} from "./adapter-ai.js";
import { elicit, mcpTool, toMcpFailure, type McpFailure } from "./adapter-ai.mcp.js";

class InvoiceNotFound extends Tagged("InvoiceNotFound")<{ id: string }> {}
class RateLimited extends Tagged("RateLimited")<{ retryAfterMs: number }> {}
type Db = { invoice(id: string, signal: AbortSignal): Promise<{ id: string; total: number } | undefined> };

const getInvoice = (id: string) =>
  op<{ errors: InvoiceNotFound | RateLimited; deps: { db: Db } }>("getInvoice")(async ({ deps, fail, signal }) => {
    const row = await deps.db.invoice(id, signal);
    if (!row) return fail(new InvoiceNotFound({ id }));
    return row;
  });

declare const db: Db;
declare const model: LanguageModel;
declare const embedder: EmbeddingModel;
const Input = toStandardJsonSchema(v.object({ id: v.string() }));

// ── T1 generate: value, failure union and deps are inferred ─────────────────
const g1 = generate({ prompt: "Summarise" });
const g1check: Op<{ readonly text: string }, AiFailure, ModelDeps> = g1;
// @ts-expect-error adapter-owned option: the model comes from deps (S-ai-01)
generate({ prompt: "x", model });
// @ts-expect-error adapter-owned option: retries live in @better-effect/schedule (S-ai-02)
generate({ prompt: "x", maxRetries: 2 });
// @ts-expect-error adapter-owned option: the signal is the op's (S-ai-01)
generate({ prompt: "x", abortSignal: new AbortController().signal });
// @ts-expect-error adapter-owned option: deadlines are core `timeout` (⚑ Q-API-ai-05)
generate({ prompt: "x", timeout: 1000 });

// ── T2 structured output keeps its type ─────────────────────────────────────
const Answer = toStandardJsonSchema(v.object({ verdict: v.picklist(["yes", "no"]), score: v.number() }));
const g2 = generate({ prompt: "Judge", output: Output.object({ schema: Answer }) });
const useG2 = op<{ errors: AiFailure; deps: ModelDeps }>("useG2")(async ({ use }) => {
  const r = await use(g2);
  const verdict: "yes" | "no" = r.output.verdict;
  return verdict;
});

// ── T3 recover narrows the eight-tag union ──────────────────────────────────
const g3 = recover(generate({ prompt: "x" }), { AiInvalidOutput: () => undefined });
const g3check: Op<unknown, Exclude<AiFailure, { name: "AiInvalidOutput" }>, ModelDeps> = g3;
// @ts-expect-error a tag that is not in AiFailure (B-AiError-ai01-01)
recover(generate({ prompt: "x" }), { AiTimeout: () => 1 });

// ── T4 retry by tag, policy reads retryAfterMs (B-AiError-ai01-02, -05) ─────
// Inline `retry(generate(…), { retryOnError })` infers since schedule's `retry` became op-generic
// (consistency pass, 29 Nov; was Q-API-ai-12).
const plain = generate({ prompt: "x" });
const g4 = retry(generate({ prompt: "x" }), {
  times: 3,
  retryOnError: ["AiRateLimited", "AiUnavailable", "AiInvalidOutput"],
  policy: ({ error }) => (error?.name === "AiRateLimited" ? error.retryAfterMs : undefined) ?? 1_000,
});
// @ts-expect-error retryOnError only accepts tags of the op (S-ai-04)
retry(plain, { retryOnError: "AiTimeout" });

// ── T5 opTool: failures map is exhaustive and exact (B-Tool-ai01-06) ────────
const invoiceTool = opTool(
  { description: "Look up one invoice", inputSchema: Input, op: ({ id }) => getInvoice(id) },
  {
    deps: { db },
    failures: { InvoiceNotFound: (e) => "No invoice " + e.id, RateLimited: (e) => "Busy, retry in " + e.retryAfterMs + " ms" },
  },
);
// @ts-expect-error missing RateLimited renderer
opTool({ inputSchema: Input, op: ({ id }) => getInvoice(id) }, { deps: { db }, failures: { InvoiceNotFound: (e) => e.id } });
// @ts-expect-error extra key that is not a tag of the op
opTool({ inputSchema: Input, op: ({ id }) => getInvoice(id) }, { deps: { db }, failures: { InvoiceNotFound: (e) => e.id, RateLimited: () => "busy", Typo: () => "x" } });
// @ts-expect-error a failing op cannot omit the options
opTool({ inputSchema: Input, op: ({ id }) => getInvoice(id) });
// @ts-expect-error deps are required when the op needs them
opTool({ inputSchema: Input, op: ({ id }) => getInvoice(id) }, { failures: { InvoiceNotFound: () => "", RateLimited: () => "" } });

// An op that cannot fail and needs nothing: options may be omitted.
const clockTool = opTool({ description: "Current time", op: () => op("op")(async ({ now }) => new Date(now()).toISOString()) });
const clockToolOutput: string | ToolFailureOutput = null as unknown as Parameters<NonNullable<typeof clockTool.toModelOutput>>[0]["output"];

// The call id reaches the factory (⚑ Q-B-ai01-08).
opTool({ inputSchema: Input, op: (input, call) => op("op")(async () => call.toolCallId + input.id) });

// Raw JSON Schema input is typed by the SDK's `jsonSchema<T>()` (⚑ Q-B-ai04-07).
opTool({
  inputSchema: jsonSchema<unknown>({ type: "object", properties: { query: { type: "string" } } }),
  op: (input) => op("op")(async () => typeof input),
});

// ── T6 tools flow into generate; step loop and concurrency pass through ─────
const g6 = generate({
  prompt: "What is invoice 7?",
  tools: { getInvoice: invoiceTool, now: clockTool },
  stopWhen: isStepCount(4),
  toolCallConcurrency: 2,
  toolApproval: { getInvoice: "approved" },
});

// ── T7 stream: no E on the stream; the consuming op fails with toAiFailure ──
const answer = op<{ errors: AiFailure; deps: ModelDeps }>("answer")(async ({ use, fail }) => {
  let text = "";
  const parts = await use(stream({ prompt: "Tell me" }));
  for await (const part of parts) {
    if (part.type === "text-delta") text += part.text;
    if (part.type === "error") return fail(toAiFailure(part.error));
  }
  const messages = await parts.responseMessages;
  return { text, messages: messages.length };
});

// ── T8 embed ────────────────────────────────────────────────────────────────
const e8 = op<{ errors: AiFailure; deps: { embedder: EmbeddingModel } }>("e8")(async ({ use }) => {
  const { embeddings, usage } = await use(embed(["first", "second"]));
  return { n: embeddings.length, tokens: usage.tokens };
});
// @ts-expect-error embed needs the embedder dep, not the model dep
const e8bad = op<{ errors: AiFailure; deps: ModelDeps }>("e8bad")(async ({ use }) => use(embed(["x"])));

// ── T9 `run` reports the four endings (DL-27); `settle` does the same inside a body ──
async function edge(): Promise<Result<unknown, AiFailure>> {
  void settle(generate({ prompt: "x" }));
  return run(generate({ prompt: "x" }), { model });
}

// ── T10 MCP recipe surface (⚑ D-14 / Q-C07-02) ──────────────────────────────
const server = new McpServer({ name: "billing", version: "1.0.0" });
server.registerTool(
  "get_invoice",
  { description: "Look up one invoice", inputSchema: Input },
  mcpTool((input: { id: string }) => getInvoice(input.id), {
    deps: { db },
    failures: { InvoiceNotFound: (e) => "No invoice " + e.id, RateLimited: () => "Busy" },
  }),
);
server.registerTool(
  "bad",
  { inputSchema: Input },
  // @ts-expect-error mcpTool failures are exhaustive too
  mcpTool((input: { id: string }) => getInvoice(input.id), { deps: { db }, failures: { InvoiceNotFound: () => "" } }),
);
const callRemote = (ctxSignalUser: (signal: AbortSignal) => Promise<CallToolResult>) =>
  op<{ errors: McpFailure }>("callRemote")(async ({ use, signal }) => {
    const { airlock } = await import("./core.js");
    const r = await use(airlock({ classify: toMcpFailure })(() => ctxSignalUser(signal)));
    return r.isError === true;
  });
const Contact = toStandardJsonSchema(v.object({ name: v.string() }));
const askName = (ctx: ServerContext) => elicit(ctx, { message: "Who are you?", schema: Contact });
const askNameCheck: Op<{ name: string }, import("./adapter-ai.mcp.js").ElicitationDeclined | McpFailure, {}> = askName(null as unknown as ServerContext);

export { g1check, useG2, g3check, g4, g6, answer, e8, e8bad, edge, clockToolOutput, callRemote, askNameCheck };

