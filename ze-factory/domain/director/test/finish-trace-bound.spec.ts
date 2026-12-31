import { describe, expect, it } from '@rstest/core';
import { gapUsage } from '@better-effect/zf-model';
import {
  SAMPLE_AGENT,
  SAMPLE_MODEL,
  SAMPLE_PRICE_DATE,
  SAMPLE_RUN,
} from '@better-effect/zf-testkit';
import { SAMPLE_RECORD } from '@better-effect/zf-process-rules/testkit';
import { traceBody, TRACE_MAX } from '../src/finish-trace.ts';
import type { TraceInput } from '../src/finish-trace.ts';

function inputOf(patch: Partial<TraceInput>): TraceInput {
  return {
    agentId: SAMPLE_AGENT,
    model: SAMPLE_MODEL,
    runId: SAMPLE_RUN,
    outcome: 'handed-off',
    offPath: [],
    usage: { ...gapUsage('no-telemetry', SAMPLE_PRICE_DATE), cost: 3 },
    record: SAMPLE_RECORD,
    steps: [],
    read: [],
    selfCheck: 'clean',
    cause: undefined,
    summary: undefined,
    kept: [],
    route: undefined,
    retry: undefined,
    stop: undefined,
    processFolder: 'ai-sdlc',
    ...patch,
  };
}

const LONG = 'x'.repeat(512);
const READS = Array.from({ length: 200 }, (_, n) => `ai-sdlc/${String(n)}/${LONG}`);
const OFF = Array.from({ length: 50 }, (_, n) => ({
  kind: 'guess' as const,
  file: `${String(n)}/${LONG}`,
  missing: 'y'.repeat(1000),
}));

describe('trace body bound: unit tests generated from this BDD description: Given a result whose trace lists the most that the schema allows, When the TRACE body is built, Then the whole body stays under the limit of GitHub with a margin, holds the first line, the self-check line and the summary line, and names how many entries were cut (TRB-01, TRB-02); Given a short trace, Then nothing is cut (TRB-03)', () => {
  it('[TRB-01] 200 long read entries and 50 long off-path entries give one body under the limit that keeps the marker line, the summary and the cut note (exceptional)', () => {
    const body = traceBody(inputOf({ read: READS, offPath: OFF, summary: 'handed off the plan' }));
    expect(TRACE_MAX).toBe(60_000);
    expect(body.length).toBeLessThanOrEqual(TRACE_MAX);
    expect(body.startsWith('TRACE worker=')).toBe(true);
    expect(body).toContain('summary: handed off the plan');
    expect(body).toContain('self-check: clean');
    expect(body).toMatch(/\n\[cut \d+ entries\]/u);
  });

  it('[TRB-02] lines that stay long after both lists are empty are cut by characters with a mark, and the first line stays (invalid)', () => {
    const body = traceBody(inputOf({ kept: Array.from({ length: 200 }, () => LONG) }));
    expect(body.length).toBeLessThanOrEqual(TRACE_MAX);
    expect(body.startsWith('TRACE worker=')).toBe(true);
    expect(body.endsWith('[cut]')).toBe(true);
  });

  it('[TRB-03] a short trace is posted whole and has no cut note (valid)', () => {
    const body = traceBody(inputOf({ read: ['ai-sdlc/a.md'], summary: 'ok' }));
    expect(body).toContain('read: a.md');
    expect(body).not.toContain('[cut');
  });
});
