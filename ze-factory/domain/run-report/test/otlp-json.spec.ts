import { isArray, isRecord } from '@better-effect/kernel/guards';
import { describe, expect, it } from '@rstest/core';
import { otlpRequests, SPANS_PER_BATCH } from '../src/otlp-json.ts';
import type { SpanRecord } from '../src/otlp-trace.ts';

function spanAt(index: number, over: Partial<SpanRecord> = {}): SpanRecord {
  return {
    traceID: 'a'.repeat(32),
    spanID: String(index).padStart(16, '0'),
    parentID: undefined,
    name: 'turn',
    from: 1_798_000_000_123,
    to: 1_798_000_001_000,
    attributes: {},
    failed: false,
    ...over,
  };
}

function firstIn(value: unknown, key: string): unknown {
  const list = isRecord(value) ? value[key] : undefined;
  return isArray(list) ? list[0] : undefined;
}

function spansIn(body: string | undefined): readonly unknown[] {
  const scope = firstIn(firstIn(JSON.parse(body ?? '{}'), 'resourceSpans'), 'scopeSpans');
  const spans = isRecord(scope) ? scope['spans'] : undefined;
  return isArray(spans) ? spans : [];
}

describe('the OTLP text of the spans: unit tests generated from this BDD description: Given spans, When the requests are made, Then each one is OTLP JSON with the service name, times in nanoseconds as text and typed attributes, an error has a code and no message, and a request holds at most 500 spans', () => {
  it('[OTJ-01] a span becomes OTLP JSON with typed attributes (valid)', () => {
    const attributes = { issue: 7, slot: 'w1', approx: true, lane: 0.5 };
    const [body] = otlpRequests([spanAt(1, { parentID: 'b'.repeat(16), attributes })]);
    expect(body).toContain('{"key":"service.name","value":{"stringValue":"zf-director"}}');
    expect(spansIn(body)).toStrictEqual([
      {
        traceId: 'a'.repeat(32),
        spanId: '0000000000000001',
        parentSpanId: 'b'.repeat(16),
        name: 'turn',
        kind: 1,
        startTimeUnixNano: '1798000000123000000',
        endTimeUnixNano: '1798000001000000000',
        attributes: [
          { key: 'issue', value: { intValue: '7' } },
          { key: 'slot', value: { stringValue: 'w1' } },
          { key: 'approx', value: { boolValue: true } },
          { key: 'lane', value: { doubleValue: 0.5 } },
        ],
        status: {},
      },
    ]);
  });

  it('[OTJ-02] an error has a status code and no message, and a root has no parent field (invalid)', () => {
    const [span] = spansIn(otlpRequests([spanAt(1, { failed: true })])[0]);
    expect(span).toMatchObject({ status: { code: 2 } });
    expect(JSON.stringify(span)).not.toContain('message');
    expect(JSON.stringify(span)).not.toContain('parentSpanId');
  });

  it('[OTJ-03] more spans than one request takes are cut into batches of 500, no span gives no request, and a size under 1 counts as 1 (valid, exceptional)', () => {
    const many = Array.from({ length: 2 * SPANS_PER_BATCH + 1 }, (_unused, index) => spanAt(index));
    expect(otlpRequests(many).map((body) => spansIn(body).length)).toStrictEqual([500, 500, 1]);
    expect(otlpRequests([])).toStrictEqual([]);
    expect(otlpRequests(many.slice(0, 2), 0)).toHaveLength(2);
  });
});
