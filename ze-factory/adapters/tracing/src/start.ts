import { timeout } from '@better-effect/core';
import { op, settle } from '@better-effect/kernel';
import type { Op, RunHook } from '@better-effect/kernel';
import { messageOf, tracesURLOf } from '@better-effect/zf-model';
import type { OtelConfig } from '@better-effect/zf-model';
import type { Log, Tracing } from '@better-effect/zf-ports';
import { frameStore } from './frame-store.ts';
import { TRACING_HOST } from './airlocks/host.ts';
import type { TracingHost } from './airlocks/host.ts';
import { opTally } from './op-tally.ts';
import { spanBudget } from './span-budget.ts';
import type { SpanBudget } from './span-budget.ts';
import type { SpanSink } from './span-sink.ts';
import { tracerOf } from './tracer.ts';

export const COUNTS_EVERY_MS = 60_000;
export const CLOSE_LIMIT_MS = 2000;
const WHY_LIMIT = 200;

export type OpenSink = (input: {
  readonly url: string;
  readonly serviceName: string;
  readonly budget: SpanBudget;
}) => Promise<SpanSink>;

export interface TracingInput {
  readonly config: OtelConfig;
  readonly log: Log;
  readonly open?: OpenSink;
  readonly host?: TracingHost;
}
export interface LiveTracing {
  readonly hook: RunHook;
  readonly tracing: Tracing;
  readonly parent: () => string | undefined;
  readonly close: Op<void>;
}

const openSDK: OpenSink = async (input) => {
  const { otelSink } = await import('./otel-sdk.ts');
  return otelSink(input);
};

function sinkOf(input: TracingInput, budget: SpanBudget): Op<SpanSink | undefined> {
  const { config, log, open = openSDK } = input;
  return op('tracing-open')(async (ctx) => {
    const url = tracesURLOf(config.endpoint);
    const failed = (why: string): void => {
      log.event({ event: 'otel-failed', detail: { why: why.slice(0, WHY_LIMIT) } });
    };
    if (url === undefined) {
      failed('the endpoint is not a loopback address');
      return undefined;
    }
    const { serviceName } = config;
    const opened = await ctx.use(
      settle(op('tracing-sdk')(async () => open({ url, serviceName, budget }))),
    );
    if (opened.kind === 'ok') return opened.value;
    failed(messageOf(opened));
    return undefined;
  });
}

export function startTracing(input: TracingInput): Op<LiveTracing> {
  const { config, log, host = TRACING_HOST } = input;
  return op('tracing-start')(async (ctx) => {
    const { sample, minSpanMs, maxSpansPerSecond } = config;
    const { now, tick } = host;
    const budget = spanBudget({ perSecond: maxSpansPerSecond, tick });
    const tally = opTally();
    const sink = await ctx.use(sinkOf(input, budget));
    const tracer = tracerOf({
      frames: frameStore(),
      tally,
      sink,
      seed: host.seed(),
      sample,
      minSpanMs,
      now,
      tick,
    });
    if (sink !== undefined) log.event({ event: 'otel-started', detail: { sample, minSpanMs } });
    const report = (): void => {
      const ops = tally.take();
      if (ops !== undefined) log.event({ event: 'op-counts', detail: ops });
      if (sink !== undefined) log.event({ event: 'otel-spans', detail: { ...budget.counts() } });
    };
    const stop = host.every(COUNTS_EVERY_MS, report);
    return {
      hook: tracer.hook,
      tracing: tracer.tracing,
      parent: tracer.parent,
      close: op('tracing-close')(async (end) => {
        stop();
        if (sink !== undefined) {
          await end.use(
            settle(
              timeout(
                op('tracing-flush')(async () => sink.close()),
                CLOSE_LIMIT_MS,
              ),
            ),
          );
        }
        report();
      }),
    };
  });
}
