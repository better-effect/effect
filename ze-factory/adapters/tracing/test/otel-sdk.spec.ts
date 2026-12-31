import { createServer } from 'node:http';
import type { Server } from 'node:http';
import { once } from 'node:events';
import { op, settle } from '@better-effect/kernel';
import { InMemorySpanExporter } from '@opentelemetry/sdk-trace';
import { afterEach, describe, expect, it } from '@rstest/core';
import { otelSink } from '../src/otel-sdk.ts';
import { spanBudget } from '../src/span-budget.ts';
import type { SpanBudget } from '../src/span-budget.ts';
import type { SpanSeed, SpanSink } from '../src/span-sink.ts';

const TRACE = 'a'.repeat(32);
const SEED: SpanSeed = Object.freeze({
  name: 'gate',
  traceID: TRACE,
  spanID: '1'.repeat(16),
  parentID: '2'.repeat(16),
  from: 1000,
  to: 1040,
  attributes: Object.freeze({ slot: 'w1' }),
  failed: true,
  link: Object.freeze({ traceID: 'b'.repeat(32), spanID: '3'.repeat(16) }),
});
const servers: Server[] = [];

afterEach(() => {
  for (const server of servers.splice(0)) server.close();
});

async function settled(sink: SpanSink): Promise<void> {
  await settle(op('sink-close')(async () => sink.close()))({});
}

function budgetOf(queueMax = 100): SpanBudget {
  return spanBudget({ queueMax, perSecond: 1000, tick: () => 0 });
}

async function collector(status: number, bodies: string[]): Promise<string> {
  const server = createServer((request, response) => {
    let body = '';
    request.setEncoding('utf8');
    request.on('data', (chunk: string) => {
      body += chunk;
    });
    request.on('end', () => {
      bodies.push(body);
      response.writeHead(status, { 'content-type': 'application/json' }).end('{}');
    });
  });
  servers.push(server);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  const port = typeof address === 'object' && address !== null ? address.port : 0;
  return `http://127.0.0.1:${String(port)}/v1/traces`;
}

describe('the sink with the OpenTelemetry SDK: unit tests generated from this BDD description: Given a span with its own ids, When it is added, Then the exporter gets the same ids, times, link and status, in batches and never in the call; When the queue is full, Then a span is dropped and counted; When the collector is down or refuses, Then nothing throws, the spans count as failed and the close ends in its limit', () => {
  it('[TRSD-01] a span keeps its ids, its parent, its times, its link and its status (valid)', async () => {
    const exporter = new InMemorySpanExporter();
    const sink = otelSink({ url: '', serviceName: 'zf-director', budget: budgetOf(), exporter });
    sink.add(SEED);
    sink.add({ ...SEED, spanID: '4'.repeat(16), parentID: undefined, failed: false });
    expect(exporter.getFinishedSpans()).toHaveLength(0);
    const seen: unknown[] = [];
    const keep = exporter.export.bind(exporter);
    exporter.export = (spans, told) => {
      for (const span of spans) {
        const { traceId, spanId } = span.spanContext();
        seen.push([span.name, traceId, spanId, span.parentSpanContext?.spanId]);
        seen.push([span.startTime, span.endTime, span.status.code, span.links.length]);
        seen.push([span.attributes, span.resource.attributes['service.name'], span.status.message]);
      }
      keep(spans, told);
    };
    await sink.close();
    expect(seen).toStrictEqual([
      ['gate', TRACE, '1'.repeat(16), '2'.repeat(16)],
      [[1, 0], [1, 40_000_000], 2, 1],
      [{ slot: 'w1' }, 'zf-director', undefined],
      ['gate', TRACE, '4'.repeat(16), undefined],
      [[1, 0], [1, 40_000_000], 0, 1],
      [{ slot: 'w1' }, 'zf-director', undefined],
    ]);
  });

  it('[TRSD-02] a real collector gets the spans, and they count as sent (valid)', async () => {
    const bodies: string[] = [];
    const budget = budgetOf();
    const url = await collector(200, bodies);
    const sink = otelSink({ url, serviceName: 'zf-director', budget });
    sink.add(SEED);
    await sink.close();
    expect(bodies).toHaveLength(1);
    expect(bodies[0]).toContain(TRACE);
    expect(budget.counts()).toMatchObject({ made: 1, sent: 1, failed: 0, queued: 0 });
  });

  it('[TRSD-03] a full queue drops the span and counts it (invalid)', async () => {
    const budget = budgetOf(1);
    const exporter = new InMemorySpanExporter();
    const sink = otelSink({ url: '', serviceName: 'zf-director', budget, exporter });
    sink.add(SEED);
    sink.add(SEED);
    expect(budget.counts()).toMatchObject({ made: 1, dropped: 1, queued: 1 });
    await sink.close();
  });

  it('[TRSD-04] a collector that refuses and a port with no collector give failed spans and no error (exceptional)', async () => {
    const refused = budgetOf();
    const sink = otelSink({
      url: await collector(400, []),
      serviceName: 'zf-director',
      budget: refused,
    });
    sink.add(SEED);
    await settled(sink);
    expect(refused.counts()).toMatchObject({ sent: 0, failed: 1, queued: 0 });
    const down = budgetOf();
    const dead = otelSink({
      url: 'http://127.0.0.1:1/v1/traces',
      serviceName: 'zf-director',
      budget: down,
    });
    dead.add(SEED);
    await settled(dead);
    expect(down.counts()).toMatchObject({ sent: 0, failed: 1, queued: 0 });
  });

  it('[TRSD-05] a time below the age of the process stays the time of the seed (exceptional)', async () => {
    const exporter = new InMemorySpanExporter();
    const times: unknown[] = [];
    const sink = otelSink({
      url: '',
      serviceName: 'zf-director',
      budget: budgetOf(),
      exporter: {
        export: (spans, told) => {
          for (const { startTime, endTime } of spans) times.push([startTime, endTime]);
          exporter.export(spans, told);
        },
        shutdown: async () => exporter.shutdown(),
      },
    });
    sink.add({ ...SEED, from: 0, to: 1 });
    await sink.close();
    expect(times).toStrictEqual([
      [
        [0, 0],
        [0, 1_000_000],
      ],
    ]);
  });
});
