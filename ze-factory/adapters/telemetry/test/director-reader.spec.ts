import { op, run } from '@better-effect/kernel';
import { ExecError } from '@better-effect/zf-model/internal/errors.ts';
import type { Limits } from '@better-effect/zf-model/internal/model.ts';
import type { Exec, ExecInput } from '@better-effect/zf-ports/internal/exec.ts';
import { describe, expect, it } from '@rstest/core';
import { telemetryReader } from '../src/director-reader.ts';

const AGENT = 'octo/mbp/mbp-worker-1';
const RUN = `${AGENT}@20261218T100000Z`;
const RUN_START = Date.UTC(2026, 11, 18, 10);
const MINUTE = 60_000;
const EACH = 3;
const LIMITS: Limits = {
  lease: 30 * MINUTE,
  beat: MINUTE,
  silence: 5 * MINUTE,
  hungTool: 20 * MINUTE,
  hungModel: 10 * MINUTE,
  silentRun: 30 * MINUTE,
  activeRun: 120 * MINUTE,
  breaker: 30 * MINUTE,
  sweep: 5 * MINUTE,
  watch: 15 * MINUTE,
  heal: 60 * MINUTE,
  polish: 60 * MINUTE,
  itemCooldown: 10 * MINUTE,
  pickWait: MINUTE,
  wipPlan: 15,
  wipCode: 10,
  retry: {
    outage: EACH,
    'rate-limited': EACH,
    'ambiguous-write': EACH,
    stale: EACH,
    'credentials-lost': EACH,
    'permission-denied': EACH,
    'invalid-transition': EACH,
    unrecognized: EACH,
  },
};
const LAYOUT = { folder: 'ai-sdlc', entry: 'AGENTS.md' };

interface Scripted {
  readonly exec: Exec;
  readonly calls: ExecInput[];
}

function scripted(answer: { readonly code?: number; readonly stdout?: string } | 'lost'): Scripted {
  const calls: ExecInput[] = [];
  const exec: Exec = (input) =>
    op<{ errors: ExecError }>('director-reader-exec')(async (ctx) => {
      calls.push(input);
      if (answer === 'lost')
        return Promise.resolve(
          ctx.fail(new ExecError({ message: 'lost', command: [input.command], reason: 'timeout' })),
        );
      return Promise.resolve({ code: answer.code ?? 0, stdout: answer.stdout ?? '', stderr: '' });
    });
  return { exec, calls };
}

function reportOf(tokensIn: number, tokensOut: number, cost: number): string {
  return JSON.stringify({
    sessions: [
      {
        slot: AGENT,
        lastEventAt: RUN_START + MINUTE,
        verdict: { kind: 'ok' },
        state: { kind: 'model' },
        counts: { tokensIn, tokensOut, cost },
      },
    ],
  });
}

function readerOver(found: Scripted, times: number[]) {
  return telemetryReader({
    exec: found.exec,
    mainClone: '/main',
    entry: '/r/otel-report-main.ts',
    layout: LAYOUT,
    limits: LIMITS,
    clock: () => times.shift() ?? RUN_START + 5 * MINUTE,
  });
}

describe('director reader: unit tests generated from this BDD description: Given the telemetry reader port that the director holds, When read or usage runs for a run of a slot, Then the row of the slot and the sums of its tokens and cost come back, the clock is read once for each call, and a failed report, a lost command, a run id without a time or no run at all gives no-data and unknown values without a throw (DRD-01, DRD-02, DRD-03, DRD-04, DRD-05)', () => {
  it('[DRD-01] read gives the row of the slot of the run, and the command gets the window from the clock (valid)', async () => {
    const found = scripted({ stdout: reportOf(10, 5, 0.5) });
    const reader = readerOver(found, [RUN_START + 5 * MINUTE]);
    const result = await run(reader.read([{ agentId: AGENT, runId: RUN }]));
    expect(result.kind).toBe('ok');
    if (result.kind !== 'ok') return;
    expect(result.value.get(AGENT)).toStrictEqual({
      state: 'model',
      verdict: 'ok',
      lastEventAt: RUN_START + MINUTE,
      sessions: 1,
      tokensIn: 10,
      tokensOut: 5,
      cost: 0.5,
    });
    expect(found.calls[0]?.command).toBe('node');
    expect(found.calls[0]?.args).toContain('10');
  });

  it('[DRD-02] usage gives the sum of the tokens and the cost of the run, and reads the clock once for each call (valid)', async () => {
    const found = scripted({ stdout: reportOf(10, 5, 0.5) });
    const times = [RUN_START + 5 * MINUTE, RUN_START + 30 * MINUTE];
    const reader = readerOver(found, times);
    const first = await run(reader.usage({ agentId: AGENT, runId: RUN }));
    const second = await run(reader.usage({ agentId: AGENT, runId: RUN }));
    expect(first).toStrictEqual({ kind: 'ok', value: { tokens: 15, cost: 0.5 } });
    expect(second).toStrictEqual({ kind: 'ok', value: { tokens: 15, cost: 0.5 } });
    expect(times).toStrictEqual([]);
    expect(found.calls.map((call) => call.args[call.args.indexOf('--window') + 1])).toStrictEqual([
      '10',
      '30',
    ]);
  });

  it('[DRD-03] a failing report and a lost command give no-data and unknown usage (invalid)', async () => {
    for (const answer of [{ code: 1 }, { stdout: 'not json' }, 'lost'] as const) {
      const reader = readerOver(scripted(answer), []);
      const read = await run(reader.read([{ agentId: AGENT, runId: RUN }]));
      expect(read.kind === 'ok' ? read.value.get(AGENT) : undefined).toBe('no-data');
      const usage = await run(reader.usage({ agentId: AGENT, runId: RUN }));
      expect(usage).toStrictEqual({ kind: 'ok', value: { tokens: 'unknown', cost: 'unknown' } });
    }
  });

  it('[DRD-04] a run id without a time runs no command and gives no-data (exceptional)', async () => {
    const found = scripted({ stdout: reportOf(1, 1, 1) });
    const reader = readerOver(found, []);
    const read = await run(reader.read([{ agentId: AGENT, runId: `${AGENT}@later` }]));
    expect(read.kind === 'ok' ? read.value.get(AGENT) : undefined).toBe('no-data');
    expect(found.calls).toStrictEqual([]);
  });

  it('[DRD-05] no run gives an empty map and runs no command (exceptional)', async () => {
    const found = scripted({ stdout: reportOf(1, 1, 1) });
    const reader = readerOver(found, []);
    const read = await run(reader.read([]));
    expect(read.kind === 'ok' ? read.value.size : -1).toBe(0);
    expect(found.calls).toStrictEqual([]);
  });
});
