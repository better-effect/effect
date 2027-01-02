/**
 * Examples for recipe-ai.md §6. Compiled with the real `ai` 7.0.184, `@ai-sdk/otel` 1.0.184,
 * `@modelcontextprotocol/server` / `-client` 2.4.0, `valibot` 1.5.0 and `@valibot/to-json-schema` 1.8.0
 * (phase2/scripts/api-ai/tc). Conventions: `zod/mini` (`z.`, DL-104), curried `decode(schema)(input)`,
 * `settle(op)` → `{ kind }`, `withSpan('name', op)`, `lease.adopt(…)` (DL-110), no public `flatMap`.
 * In published docs the relative imports read `@better-effect/<pkg>`.
 */
import { Output, isStepCount, registerTelemetry, type EmbeddingModel, type LanguageModel, type ModelMessage } from "ai";
import { OpenTelemetry } from "@ai-sdk/otel";
import {
  McpServer,
  createMcpHandler,
  localhostAllowedOrigins,
  originValidationResponse,
  type CallToolResult,
} from "@modelcontextprotocol/server";
import type { Client } from "@modelcontextprotocol/client";
import { z } from 'zod/mini';
import { NamedError, airlock, ok, op, recover, run, scope, unwrap } from "./core.js";
import { retry } from "./schedule.js";
import { batch } from "./cache.js";
import { decode } from "./schema.js";
import { withSpan } from "./otel.js";
import { lazy } from "./wire.js";
import { embed, generate, toTool, stream, toAiFailure, type AiFailure, type ModelDeps } from "./recipe-ai.js";
import { McpToolError, toMCPTool, toMcpFailure, type McpFailure } from "./recipe-ai.mcp.js";

// ── Example 1: structured output, retry by tag, history checked on the way in ──
// Composition root, once: `registerTelemetry(new OpenTelemetry())` (GenAI spans, ⚑ D-58 / Q-C07-05).
registerTelemetry(new OpenTelemetry());

const Verdict = z.toJSONSchema(
  z.object({ verdict: z.enum(["refund", "reject", "escalate"]), reason: z.string().check(z.maxLength(500)) }),
);
const History = z.array(z.custom<ModelMessage>((m) => typeof m === "object" && m !== null && "role" in m));

const judgeOnce = (stored: unknown) =>
  op<{ errors: AiFailure | import("./schema.js").ParseError; deps: ModelDeps }>("judgeOnce")(async ({ use }) => {
    const messages = await use(decode(History)(stored));
    const r = await use(generate({ instructions: "You review refund requests.", messages, output: Output.object({ schema: Verdict }) }));
    return r.output; // { verdict, reason }, typed by the schema
  });

const judge = (stored: unknown) => {
  const once = judgeOnce(stored);
  return withSpan(
    "refund.judge",
    retry(once, {
      times: 3,
      retryOnError: ["AiRateLimited", "AiUnavailable", "AiInvalidOutput"],
      policy: ({ error, attempt }) => (error?.name === "AiRateLimited" ? error.retryAfter : undefined) ?? 250 * 2 ** attempt,
    }),
  );
};

// ── Example 2: a typed op as a tool; declared failures are text for the model ──
class InvoiceNotFound extends NamedError("InvoiceNotFound")<{ id: string }> {}
type Billing = { invoice(id: string, signal: AbortSignal): Promise<{ id: string; total: number } | undefined> };

const getInvoice = (id: string) =>
  op<{ errors: InvoiceNotFound; deps: { billing: Billing } }>("getInvoice")(async ({ deps, fail, signal }) => {
    const row = await deps.billing.invoice(id, signal);
    return row ?? fail(new InvoiceNotFound({ id }));
  });

const supportAnswer = (question: string, billing: Billing) =>
  op<{ errors: AiFailure; deps: ModelDeps }>("supportAnswer")(async ({ use }) => {
    const tools = {
      getInvoice: toTool(
        { description: "Look up one invoice by id", inputSchema: z.toJSONSchema(z.object({ id: z.string() })), op: ({ id }) => getInvoice(id) },
        { deps: { billing }, failures: { InvoiceNotFound: (e) => "There is no invoice " + e.id + "." } },
      ),
    };
    const r = await use(generate({ prompt: question, tools, stopWhen: isStepCount(4), toolCallConcurrency: 2 }));
    return r.text; // a defect inside getInvoice aborts the whole call and rejects this op
  });

// ── Example 3: streaming; the stream carries no E, the consuming op raises it ──
const streamAnswer = (prompt: string, write: (chunk: string) => void) =>
  op<{ errors: AiFailure; deps: ModelDeps }>("streamAnswer")(async ({ use, fail }) => {
    const parts = await use(stream({ prompt }));
    for await (const part of parts) {
      if (part.type === "text-delta") write(part.text);
      else if (part.type === "error") return fail(toAiFailure(part.error));
    }
    return await parts.responseMessages; // append to the caller-owned history
  });

// At the edge: a failure and an abort become values; only a defect is thrown.
async function edge(model: LanguageModel) {
  const outcome = await run(streamAnswer("Hello", (s) => process.stdout.write(s)), { model });
  if (outcome.kind === "failure") return outcome.error.name; // one of the eight tags
  if (outcome.kind === "aborted") return "aborted";
  return unwrap(outcome).length; // a defect is thrown again, the same object
}

// ── Example 4: embeddings, coalesced across callers with `batch` ──
const embedOneWith = (embedder: EmbeddingModel) =>
  batch(async (texts: readonly string[], { signal }) => {
    const r = await run(embed(texts), { embedder }, { signal });
    return r.kind === "ok" ? ok(r.value.embeddings.map((vector) => ok(vector))) : r; // failure, defect, aborted pass through (DL-27)
  }, { maxBatch: 64 });

const similar = (a: string, b: string, embedOne: ReturnType<typeof embedOneWith>) =>
  op<{ errors: AiFailure }>("similar")(async ({ use }) => {
    const [x, y] = await Promise.all([use(embedOne(a)), use(embedOne(b))]); // one model call
    return x.reduce((sum, xi, i) => sum + xi * (y[i] ?? 0), 0);
  });

// A model that tolerates a missing object: recover the tag, keep the rest typed.
const maybeVerdict = (stored: unknown) => recover(judgeOnce(stored), { AiInvalidOutput: () => undefined });

// ── Example 5 (MCP recipe, ⚑ D-14 / Q-C07-02): serve an op as an MCP tool ──
const buildServer = (billing: Billing) => {
  const server = new McpServer({ name: "billing", version: "1.0.0" });
  server.registerTool(
    "get_invoice",
    { description: "Look up one invoice by id", inputSchema: z.toJSONSchema(z.object({ id: z.string() })) },
    toMCPTool((input: { id: string }) => getInvoice(input.id), {
      deps: { billing },
      failures: { InvoiceNotFound: (e) => "No invoice " + e.id },
      name: "get_invoice",
      onDefect: (defect) => console.error("get_invoice failed", defect),
    }),
  );
  return server;
};

const billingClient = lazy(async () => ({ invoice: async (_id: string, _signal: AbortSignal) => undefined }) satisfies Billing);
const handler = createMcpHandler(async () => {
  await using lease = scope();
  const client = unwrap(await run(lease.adopt(billingClient.lease))); // an edge: value or throw (DL-62); the resource itself (DL-110)
  return buildServer(client); // per-request server; the client itself is shared per container
});
export const fetchMcp = (request: Request): Promise<Response> =>
  Promise.resolve(originValidationResponse(request, localhostAllowedOrigins()) ?? handler.fetch(request));

// ── Example 6 (MCP recipe): call a remote tool from an op ──
const remoteInvoice = (id: string) =>
  op<{ errors: McpFailure; deps: { mcp: Client } }>("remoteInvoice")(async ({ use, deps, fail }) => {
    const r: CallToolResult = await use(
      airlock({ classify: toMcpFailure })((signal) => deps.mcp.callTool({ name: "get_invoice", arguments: { id } }, { signal })),
    );
    if (r.isError) return fail(new McpToolError({ result: r })); // the one line that replaces a helper
    return r.content;
  });

export { judge, supportAnswer, streamAnswer, edge, embedOneWith, similar, maybeVerdict, remoteInvoice };
