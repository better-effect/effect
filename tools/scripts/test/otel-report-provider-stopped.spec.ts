import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { run } from '@better-effect/kernel';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import {
  DEFAULT_LIMITS,
  limitNameOf,
  report,
  verdictText,
} from '../../../ze-factory/adapters/telemetry/src/index.ts';
import type {
  Options,
  SessionTelemetry,
  Verdict,
} from '../../../ze-factory/adapters/telemetry/src/index.ts';
import { OTEL_ENTRIES as ENTRIES } from '../../../ze-factory/apps/registry/src/index.ts';

const NOW = Date.parse('2026-12-16T15:00:00Z');
const MINUTE = 60_000;
const BRIEF = 'First run: git fetch. Then: you are worker worker-3, model m. Work unattended.';

type Step = readonly [minutesAgo: number, event: string, values?: Readonly<Record<string, string>>];

function lineOf(steps: readonly Step[]): string {
  const records = steps.map(([minutesAgo, event, values = {}]) => ({
    timeUnixNano: `${String(NOW - minutesAgo * MINUTE)}000000`,
    body: { stringValue: event },
    attributes: Object.entries({ 'session.id': 'stop-1', 'event.name': event, ...values }).map(
      ([key, value]) => ({ key, value: { stringValue: value } }),
    ),
  }));
  return JSON.stringify({
    resourceLogs: [
      {
        resource: { attributes: [{ key: 'service.name', value: { stringValue: 'claude-code' } }] },
        scopeLogs: [{ logRecords: records }],
      },
    ],
  });
}

describe('[provider-stopped] a session that a provider error ended is stopped, not hung', () => {
  let folder = '';

  beforeEach(() => {
    folder = mkdtempSync(path.join(tmpdir(), 'provider-stopped-'));
  });

  afterEach(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  async function verdictOfSteps(steps: readonly Step[]): Promise<Verdict | undefined> {
    writeFileSync(path.join(folder, 'logs.jsonl'), `${lineOf(steps)}\n`);
    const options: Options = {
      layout: { folder: 'ai-sdlc', entry: 'AGENTS.md' },
      directory: folder,
      window: 240 * MINUTE,
      limits: DEFAULT_LIMITS,
      slot: undefined,
      session: undefined,
      all: true,
      json: false,
    };
    const outer = await run(report(ENTRIES, options, NOW));
    if (outer.kind !== 'ok' || outer.value.kind !== 'ok') return undefined;
    const sessions: readonly SessionTelemetry[] = outer.value.value.sessions;
    return sessions[0]?.verdict;
  }

  it('[PST-01] the last API event is an error with no event after it: PROVIDER-STOPPED with the status', async () => {
    const verdict = await verdictOfSteps([
      [30, 'user_prompt', { prompt: BRIEF }],
      [29, 'api_error', { status_code: '429' }],
    ]);
    expect(verdict).toEqual({ kind: 'provider-stopped', status: '429', age: 29 * MINUTE });
  });

  it('[PST-02] [regression] a model call in flight with no error still gives HUNG-MODEL after the limit', async () => {
    const verdict = await verdictOfSteps([
      [30, 'user_prompt', { prompt: BRIEF }],
      [29, 'api_error', { status_code: '529' }],
      [28, 'api_request', { model: 'm' }],
      [27, 'tool_decision', { decision: 'accept', tool_name: 'Read', tool_use_id: 't1' }],
      [26, 'tool_result', { tool_name: 'Read', tool_use_id: 't1', success: 'true' }],
    ]);
    expect(verdict).toEqual({ kind: 'hung-model', age: 26 * MINUTE });
  });

  it('[PST-03] [regression] an error younger than the hung limit is not a verdict yet', async () => {
    const verdict = await verdictOfSteps([
      [3, 'user_prompt', { prompt: BRIEF }],
      [2, 'api_error', { status_code: '429' }],
    ]);
    expect(verdict).toEqual({ kind: 'ok' });
  });

  it('[PST-04] the verdict names the spend or usage limit of its status, and only the status for another code', () => {
    expect(limitNameOf('402')).toBe('spend limit');
    expect(limitNameOf('429')).toBe('rate or usage limit');
    expect(limitNameOf('500')).toBeUndefined();
    expect(verdictText({ kind: 'provider-stopped', status: '402', age: MINUTE })).toBe(
      'PROVIDER-STOPPED 402 (spend limit)',
    );
    expect(verdictText({ kind: 'provider-stopped', status: '500', age: MINUTE })).toBe(
      'PROVIDER-STOPPED 500',
    );
  });
});
