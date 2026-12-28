import { mapError, timeout } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { isRecord } from '@better-effect/kernel/guards';
import { DEFAULT_OTEL, tracesURLOf } from '@better-effect/zf-model';
import { parseLine } from '@better-effect/zf-harness-contract/otel';
import { loopbackPost } from './airlocks/loopback-post.ts';
import type { LoopbackAnswer } from './airlocks/loopback-post.ts';
import { OtelReportError } from './errors.ts';

export type OtlpPost = (url: string, body: string) => Op<LoopbackAnswer, OtelReportError>;
export interface OtlpTarget {
  readonly endpoint?: string;
  readonly post?: OtlpPost;
  readonly limitMs?: number;
}

export const LOCAL_COLLECTOR: string = DEFAULT_OTEL.endpoint;
const SEND_LIMIT_MS = 10_000;

function rejectedIn(text: string): number {
  const answer = parseLine(text);
  const partial = isRecord(answer) ? answer['partialSuccess'] : undefined;
  const count = isRecord(partial) ? Number(partial['rejectedSpans'] ?? 0) : 0;
  return Number.isFinite(count) ? count : 0;
}

function problemOf({ status, text }: LoopbackAnswer): string | undefined {
  if (status !== 200) return `HTTP ${String(status)}`;
  const rejected = rejectedIn(text);
  return rejected > 0 ? `it refused ${String(rejected)} spans` : undefined;
}

export function sendOtlp(
  bodies: readonly string[],
  target: OtlpTarget = {},
): Op<string, OtelReportError> {
  return op<{ errors: OtelReportError }>('otlp-send')(async (ctx) => {
    const { endpoint = LOCAL_COLLECTOR, post = loopbackPost, limitMs = SEND_LIMIT_MS } = target;
    const url = tracesURLOf(endpoint);
    if (url === undefined) {
      const message = 'the collector address is not a loopback address, so nothing was sent';
      return ctx.fail(new OtelReportError({ message }));
    }
    for (const [index, body] of bodies.entries()) {
      const failed = (why: string): OtelReportError => {
        const done = `${String(index)} of ${String(bodies.length)} batches were sent`;
        return new OtelReportError({ message: `the collector at ${url} failed: ${why}; ${done}` });
      };
      const answer = await ctx.use(
        mapError(timeout(post(url, body), limitMs), (error) => failed(error.message)),
      );
      const problem = problemOf(answer);
      if (problem !== undefined) return ctx.fail(failed(problem));
    }
    return url;
  });
}
