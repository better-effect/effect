// @better-effect/adapter-lambda — examples (API spec, phase 2 step 2).
// Type-checked with @types/aws-lambda 8.10.164, @types/node 24.19.4 and @opentelemetry/sdk-trace 3.1.1.
// Clean room (ST-46): written for better-effect.
import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2, SQSEvent, SQSBatchResponse } from "aws-lambda";
import { TracerProvider } from "@opentelemetry/sdk-trace";
import { NamedError, allSettled, op, run, type Op } from "./core.js";
import { wire } from "./wire.js";
import { lambdaHandler } from "./adapter-lambda.js";

interface Db {
  insertOrder(order: { id: string; total: number }, signal: AbortSignal): Promise<void>;
}
declare function openDb(url: string): Promise<Db & AsyncDisposable>;

class Conflict extends NamedError("Conflict")<{ id: string }> {}
class BadInput extends NamedError("BadInput")<{ message: string }> {}

const provider = new TracerProvider({});

// ── 6.1 API Gateway: typed failures become responses, telemetry flushed per invocation ──
type Deps = { db: Db };

const placeOrder = (body: string | undefined) =>
  op<{ errors: Conflict | BadInput; deps: Deps }>("placeOrder")(async ({ deps, fail, signal, waitUntil }): Promise<APIGatewayProxyStructuredResultV2> => {
    const order = body ? (JSON.parse(body) as { id: string; total: number }) : undefined;
    if (!order) return fail(new BadInput({ message: "empty body" }));
    await deps.db.insertOrder(order, signal);
    // Detached work (DL-102): the Lambda recipe awaits it before the handler returns (Lambda does not wait for promises after it returns).
    waitUntil(sendReceipt(order.id));
    return { statusCode: 201, body: order.id };
  });

declare const sendReceipt: (id: string) => Op<void, never, { db: Db }>;

// DL-32: the wiring is lazy and is an op. This recipe draft runs it and hands the built deps on.
const buildDeps = async (signal: AbortSignal) => {
  const built = await run(wire({ db: () => openDb(process.env.DB_URL ?? "") }), {}, { signal });
  if (built.kind !== "ok") throw built.kind === "defect" ? built.defect : new Error(`deps build ended: ${built.kind}`);
  return built.value;
};

export const handler = lambdaHandler({
  deps: buildDeps,
  handle: (event: APIGatewayProxyEventV2) => placeOrder(event.body),
  onFailure: (e): APIGatewayProxyStructuredResultV2 =>
    e.name === "Conflict" ? { statusCode: 409, body: e.id } : { statusCode: 400, body: e.message },
  flush: () => provider.forceFlush(),
});

// ── 6.2 SQS with partial batch responses ───────────────────────────────────────
declare const processMessage: (body: string) => Op<void, BadInput, { db: Db }>;

export const consumer = lambdaHandler({
  deps: async () => ({ db: await openDb(process.env.DB_URL ?? "") }),
  handle: (event: SQSEvent) =>
    op<{ deps: { db: Db } }>("handle")(async ({ use }): Promise<SQSBatchResponse> => {
      const results = await use(allSettled(event.Records.map((r) => processMessage(r.body)), { concurrency: 8 }));
      return {
        batchItemFailures: results.flatMap((r, i) => (r.kind === "ok" ? [] : [{ itemIdentifier: event.Records[i]!.messageId }])),
      };
    }),
});
