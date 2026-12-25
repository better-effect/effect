import { op, run } from '@better-effect/kernel';
import { ExecError, gapUsage } from '@better-effect/zf-model';
import type { Limits } from '@better-effect/zf-model';
import type { Exec, ExecInput } from '@better-effect/zf-ports';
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
  triage: 10 * MINUTE,
  itemCooldown: 10 * MINUTE,
  itemFailureWindow: 24 * 60 * MINUTE,
  capDrain: 60 * MINUTE,
  pickWait: MINUTE,
  providerWait: 7_200_000,
  wipPlan: 15,
  wipCode: 10,
  failedRuns: { slotInRow: 3, runnerCount: 6, runnerWindowMs: 30 * MINUTE },
  failedPasses: 3,
  inputRounds: 5,
  gateRounds: 3,
  prepareStepMs: { install: 20 * MINUTE },
  prepareAttempts: 2,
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

interface ReportFacts {
  readonly tokensIn: number;
  readonly tokensCached: number;
  readonly tokensOut: number;
  readonly cost: number;
  readonly unpriced?: readonly { readonly model: string; readonly tokens: number }[];
  readonly first?: number;
  readonly last?: number;
}

function reportOf(facts: ReportFacts, checked = '2026-12-21'): string {
  return JSON.stringify({
    ...(checked === 'none' ? {} : { prices: { checked } }),
    sessions: [
      {
        slot: AGENT,
        firstEventAt: facts.first ?? RUN_START + 30_000,
        lastEventAt: facts.last ?? RUN_START + MINUTE,
        verdict: { kind: 'ok' },
        state: { kind: 'model' },
        counts: {
          tokensIn: facts.tokensIn,
          tokensCached: facts.tokensCached,
          tokensOut: facts.tokensOut,
          cost: facts.cost,
          unpriced: facts.unpriced ?? [],
        },
      },
    ],
  });
}

const SMALL: ReportFacts = { tokensIn: 10, tokensCached: 20, tokensOut: 5, cost: 0.5 };

interface Answer {
  readonly code?: number;
  readonly stdout?: string;
}

function sequenced(answers: readonly Answer[]): Exec {
  let count = 0;
  return () =>
    op<{ errors: ExecError }>('sequenced-exec')(async () => {
      const answer = answers[count] ?? { code: 1 };
      count += 1;
      return Promise.resolve({ code: answer.code ?? 0, stdout: answer.stdout ?? '', stderr: '' });
    });
}

function readerWith(exec: Exec, times: number[], onFailure?: (reason: string) => void) {
  const base = {
    exec,
    mainClone: '/main',
    entry: '/r/otel-report-main.ts',
    layout: LAYOUT,
    limits: LIMITS,
    clock: () => times.shift() ?? RUN_START + 5 * MINUTE,
  };
  return telemetryReader(onFailure === undefined ? base : { ...base, onFailure });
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

describe('director reader: unit tests generated from this BDD description: Given the telemetry reader port that the director holds, When read or usage runs for a run of a slot, Then the row of the slot and the sums of its tokens and cost come back, the clock is read once for each call, and a failed report, a lost command, a run id without a time or no run at all gives no-data and unknown values without a throw (DRD-01, DRD-02, DRD-03, DRD-04, DRD-05, DRD-06, DRD-07, DRD-08, DRD-09, DRD-10, DRR-01, DRR-02); and when the loop read runs, Then its window stops at the hung limits plus five minutes while a usage read keeps the start of the run (DRD-11, DRD-12), a failed scan serves the last good reading of the same run for three minutes, tells why through onFailure and then gives no-data (DRD-13, DRD-14, DRD-15), and calls that fall within five seconds share one scan when its window covers them and it began after the end of their runs (DRD-16, DRD-17, DRD-18, DRD-19)', () => {
  it('[DRD-01] read gives the row of the slot of the run, and the command gets the window from the clock (valid)', async () => {
    const found = scripted({ stdout: reportOf(SMALL) });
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
      tokensCached: 20,
      tokensOut: 5,
      cost: 0.5,
      unpriced: [],
      pricesChecked: '2026-12-21',
    });
    expect(found.calls[0]?.command).toBe('node');
    expect(found.calls[0]?.args).toContain('10');
  });

  it('[DRD-02] usage gives the sum of the tokens and the cost of the run, and reads the clock once for each call (valid)', async () => {
    const found = scripted({ stdout: reportOf(SMALL) });
    const times = [RUN_START + 5 * MINUTE, RUN_START + 30 * MINUTE];
    const reader = readerOver(found, times);
    const first = await run(reader.usage({ agentId: AGENT, runId: RUN }));
    const second = await run(reader.usage({ agentId: AGENT, runId: RUN }));
    const reported = {
      tokens: 35,
      tokensIn: 10,
      tokensCached: 20,
      tokensOut: 5,
      cost: 0.5,
      price: '2026-12-21',
      usage: 'reported',
      unpriced: [],
    };
    expect(first).toStrictEqual({ kind: 'ok', value: reported });
    expect(second).toStrictEqual({ kind: 'ok', value: reported });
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
      expect(usage).toStrictEqual({ kind: 'ok', value: gapUsage('no-telemetry', 'unknown') });
    }
  });

  it('[DRD-04] a run id without a time runs no command and gives no-data (exceptional)', async () => {
    const found = scripted({ stdout: reportOf(SMALL) });
    const reader = readerOver(found, []);
    const read = await run(reader.read([{ agentId: AGENT, runId: `${AGENT}@later` }]));
    expect(read.kind === 'ok' ? read.value.get(AGENT) : undefined).toBe('no-data');
    expect(found.calls).toStrictEqual([]);
  });

  it('[DRD-05] no run gives an empty map and runs no command (exceptional)', async () => {
    const found = scripted({ stdout: reportOf(SMALL) });
    const reader = readerOver(found, []);
    const read = await run(reader.read([]));
    expect(read.kind === 'ok' ? read.value.size : -1).toBe(0);
    expect(found.calls).toStrictEqual([]);
  });

  it('[DRD-06] a report with the price date and counts gives a reported usage whose tokens are the sum of the three counts and whose price is the date (valid)', async () => {
    const reader = readerOver(scripted({ stdout: reportOf(SMALL, '2026-12-20') }), []);
    const usage = await run(reader.usage({ agentId: AGENT, runId: RUN }));
    expect(usage).toStrictEqual({
      kind: 'ok',
      value: {
        tokens: 35,
        tokensIn: 10,
        tokensCached: 20,
        tokensOut: 5,
        cost: 0.5,
        price: '2026-12-20',
        usage: 'reported',
        unpriced: [],
      },
    });
    const dateless = readerOver(scripted({ stdout: reportOf(SMALL, 'none') }), []);
    const unknownDate = await run(dateless.usage({ agentId: AGENT, runId: RUN }));
    expect(unknownDate.kind === 'ok' ? unknownDate.value.price : '').toBe('unknown');
  });

  it('[DRD-07] a report with no session of the agent gives no-telemetry with every count unknown (invalid)', async () => {
    const stdout = JSON.stringify({ prices: { checked: '2026-12-21' }, sessions: [] });
    const reader = readerOver(scripted({ stdout }), []);
    const usage = await run(reader.usage({ agentId: AGENT, runId: RUN }));
    expect(usage).toStrictEqual({ kind: 'ok', value: gapUsage('no-telemetry', 'unknown') });
  });

  it('[DRD-08] a session with zero counts gives no-telemetry and never a false 0 (invalid)', async () => {
    const zero: ReportFacts = { tokensIn: 0, tokensCached: 0, tokensOut: 0, cost: 0 };
    const reader = readerOver(scripted({ stdout: reportOf(zero) }), []);
    const usage = await run(reader.usage({ agentId: AGENT, runId: RUN }));
    expect(usage).toStrictEqual({ kind: 'ok', value: gapUsage('no-telemetry', '2026-12-21') });
  });

  it('[DRD-09] a session with a model that has no price keeps the cost of the priced part and names the model, and the cost is unpriced only when the model of the run has no price (valid)', async () => {
    const side = { model: 'codex-auto-review', tokens: 40 };
    const facts: ReportFacts = { ...SMALL, cost: 0.2, unpriced: [side] };
    const reader = readerOver(scripted({ stdout: reportOf(facts) }), []);
    const usage = await run(reader.usage({ agentId: AGENT, runId: RUN, model: 'gpt-6-luna' }));
    expect(usage).toStrictEqual({
      kind: 'ok',
      value: {
        tokens: 35,
        tokensIn: 10,
        tokensCached: 20,
        tokensOut: 5,
        cost: 0.2,
        price: '2026-12-21',
        usage: 'reported',
        unpriced: [side],
      },
    });
    const own = readerOver(scripted({ stdout: reportOf(facts) }), []);
    const ownUsage = await run(
      own.usage({ agentId: AGENT, runId: RUN, model: 'codex-auto-review-20261201' }),
    );
    expect(ownUsage.kind === 'ok' ? ownUsage.value.cost : '').toBe('unpriced');
    expect(ownUsage.kind === 'ok' ? ownUsage.value.unpriced : []).toStrictEqual([side]);
    const read = await run(reader.read([{ agentId: AGENT, runId: RUN }]));
    const cell = read.kind === 'ok' ? read.value.get(AGENT) : undefined;
    expect(cell !== undefined && cell !== 'no-data' ? cell.unpriced : []).toStrictEqual([side]);
  });

  it('[DRD-10] a session that started after the end of the run is left out, and a report that is no JSON gives no-telemetry (exceptional)', async () => {
    const late: ReportFacts = {
      ...SMALL,
      first: RUN_START + 20 * MINUTE,
      last: RUN_START + 25 * MINUTE,
    };
    const stdout = reportOf(late);
    const bounded = readerOver(scripted({ stdout }), []);
    const ended = await run(
      bounded.usage({ agentId: AGENT, runId: RUN, endedAt: RUN_START + 10 * MINUTE }),
    );
    expect(ended).toStrictEqual({ kind: 'ok', value: gapUsage('no-telemetry', 'unknown') });
    const open = readerOver(scripted({ stdout }), []);
    const unbounded = await run(open.usage({ agentId: AGENT, runId: RUN }));
    expect(unbounded.kind === 'ok' ? unbounded.value.usage : '').toBe('reported');
    const broken = readerOver(scripted({ stdout: '{' }), []);
    const none = await run(broken.usage({ agentId: AGENT, runId: RUN, endedAt: RUN_START }));
    expect(none).toStrictEqual({ kind: 'ok', value: gapUsage('no-telemetry', 'unknown') });
  });

  it('[DRR-01] a row of the previous session that began before the run and ended after its start is not summed (invalid)', async () => {
    const earlier: ReportFacts = {
      ...SMALL,
      first: RUN_START - 5 * MINUTE,
      last: RUN_START + MINUTE,
    };
    const reader = readerOver(scripted({ stdout: reportOf(earlier) }), []);
    const result = await run(reader.usage({ agentId: AGENT, runId: RUN }));
    expect(result).toStrictEqual({ kind: 'ok', value: gapUsage('no-telemetry', 'unknown') });
  });

  it('[DRR-02] a row that begins exactly at the start of the run is summed (valid)', async () => {
    const edge: ReportFacts = { ...SMALL, first: RUN_START, last: RUN_START + MINUTE };
    const reader = readerOver(scripted({ stdout: reportOf(edge) }), []);
    const result = await run(reader.usage({ agentId: AGENT, runId: RUN }));
    expect(result.kind === 'ok' ? result.value.usage : '').toBe('reported');
  });

  it('[DRD-11] the loop read asks for the hung limit plus five minutes, and a young run keeps the minimum window (valid)', async () => {
    const old = `${AGENT}@20261218T050000Z`;
    const found = scripted({ stdout: reportOf(SMALL) });
    const reader = readerOver(found, [RUN_START + 5 * MINUTE, RUN_START + 6 * MINUTE]);
    await run(reader.read([{ agentId: AGENT, runId: old }]));
    await run(reader.read([{ agentId: AGENT, runId: RUN }]));
    expect(found.calls.map((call) => call.args[call.args.indexOf('--window') + 1])).toStrictEqual([
      '25',
      '10',
    ]);
  });

  it('[DRD-12] the usage read keeps the whole age of the run and is never cut by the loop bound (valid)', async () => {
    const old = `${AGENT}@20261218T050000Z`;
    const found = scripted({ stdout: reportOf(SMALL) });
    const reader = readerOver(found, [RUN_START + 5 * MINUTE]);
    await run(reader.usage({ agentId: AGENT, runId: old }));
    expect(found.calls[0]?.args[found.calls[0].args.indexOf('--window') + 1]).toBe('305');
  });

  it('[DRD-13] a failed scan gives the last good reading of the run for three minutes and then no-data, and tells why (valid, exceptional)', async () => {
    const exec = sequenced([{ stdout: reportOf(SMALL) }, { code: 1 }, { code: 1 }]);
    const reasons: string[] = [];
    const times = [RUN_START + 5 * MINUTE, RUN_START + 6 * MINUTE, RUN_START + 9 * MINUTE];
    const reader = readerWith(exec, times, (reason) => reasons.push(reason));
    const runs = [{ agentId: AGENT, runId: RUN }];
    const good = await run(reader.read(runs));
    const kept = await run(reader.read(runs));
    const stale = await run(reader.read(runs));
    const cellOf = (result: typeof good): unknown =>
      result.kind === 'ok' ? result.value.get(AGENT) : undefined;
    expect(cellOf(good)).toMatchObject({ tokensIn: 10, sessions: 1 });
    expect(cellOf(kept)).toStrictEqual(cellOf(good));
    expect(cellOf(stale)).toBe('no-data');
    expect(reasons).toStrictEqual([
      'the command exited with code 1',
      'the command exited with code 1',
    ]);
  });

  it('[DRD-14] a failed scan gives no-data for a new run of the same agent, and a good scan with no row forgets the old reading (invalid)', async () => {
    const next = `${AGENT}@20261218T100400Z`;
    const exec = sequenced([
      { stdout: reportOf(SMALL) },
      { code: 1 },
      { stdout: JSON.stringify({ sessions: [] }) },
      { code: 1 },
    ]);
    const times = [5, 7, 9, 11].map((minutes) => RUN_START + minutes * MINUTE);
    const reader = readerWith(exec, times);
    const cellAt = async (target: string): Promise<unknown> => {
      const result = await run(reader.read([{ agentId: AGENT, runId: target }]));
      return result.kind === 'ok' ? result.value.get(AGENT) : undefined;
    };
    expect(await cellAt(RUN)).toMatchObject({ sessions: 1 });
    expect(await cellAt(next)).toBe('no-data');
    expect(await cellAt(RUN)).toBe('no-data');
    expect(await cellAt(RUN)).toBe('no-data');
  });

  it('[DRD-15] a usage read that fails gives a gap and does not call onFailure of the loop, and a lost command tells its message (exceptional)', async () => {
    const reasons: string[] = [];
    const found = scripted('lost');
    const reader = readerWith(found.exec, [], (reason) => reasons.push(reason));
    const usage = await run(reader.usage({ agentId: AGENT, runId: RUN }));
    expect(usage).toStrictEqual({ kind: 'ok', value: gapUsage('no-telemetry', 'unknown') });
    expect(reasons).toStrictEqual([]);
    await run(reader.read([{ agentId: AGENT, runId: RUN }]));
    expect(reasons).toStrictEqual(['lost']);
  });

  it('[DRD-16] two calls at the same moment share one scan (valid)', async () => {
    const found = scripted({ stdout: reportOf(SMALL) });
    const reader = readerOver(found, []);
    const both = await Promise.all([
      run(reader.usage({ agentId: AGENT, runId: RUN })),
      run(reader.read([{ agentId: AGENT, runId: RUN }])),
    ]);
    expect(found.calls).toHaveLength(1);
    expect(both[0].kind === 'ok' ? both[0].value.usage : '').toBe('reported');
    const cell = both[1].kind === 'ok' ? both[1].value.get(AGENT) : undefined;
    expect(cell).toMatchObject({ tokensIn: 10 });
  });

  it('[DRD-17] a scan that began before the end of the run is not shared with it, and one that began after is (valid, invalid)', async () => {
    const found = scripted({ stdout: reportOf(SMALL) });
    const start = RUN_START + 5 * MINUTE;
    const times = [start, start + 2000, start + 2000];
    const reader = readerOver(found, times);
    await run(reader.usage({ agentId: AGENT, runId: RUN }));
    await run(reader.usage({ agentId: AGENT, runId: RUN, endedAt: start + 1000 }));
    expect(found.calls).toHaveLength(2);
    await run(reader.usage({ agentId: AGENT, runId: RUN, endedAt: start }));
    expect(found.calls).toHaveLength(2);
  });

  it('[DRD-18] a call with an older run than the shared scan covers starts its own scan, and a call after five seconds starts one too (exceptional)', async () => {
    const found = scripted({ stdout: reportOf(SMALL) });
    const start = RUN_START + 12 * MINUTE;
    const times = [start, start, start + 6000];
    const reader = readerOver(found, times);
    const old = `${AGENT}@20261218T080000Z`;
    await run(reader.usage({ agentId: AGENT, runId: RUN }));
    await run(reader.usage({ agentId: AGENT, runId: old }));
    expect(found.calls).toHaveLength(2);
    await run(reader.usage({ agentId: AGENT, runId: old }));
    expect(found.calls).toHaveLength(3);
  });

  it('[DRD-19] a failed scan is shared too, so a failing machine is not asked twice in five seconds (invalid)', async () => {
    const found = scripted({ code: 1 });
    const reader = readerOver(found, []);
    const runs = [{ agentId: AGENT, runId: RUN }];
    await run(reader.read(runs));
    await run(reader.read(runs));
    expect(found.calls).toHaveLength(1);
  });
  it('[DRD-14] a run started with a family name matches the exact id that the session reported, so its unpriced use makes the cost unpriced, and another family does not (valid, invalid)', async () => {
    const side = { model: 'claude-opus-9-9[1m]', tokens: 40 };
    const facts: ReportFacts = { ...SMALL, cost: 0.2, unpriced: [side] };
    const costOf = async (model: string): Promise<unknown> => {
      const reader = readerOver(scripted({ stdout: reportOf(facts) }), []);
      const usage = await run(reader.usage({ agentId: AGENT, runId: RUN, model }));
      return usage.kind === 'ok' ? usage.value.cost : '';
    };
    expect(await costOf('opus')).toBe('unpriced');
    expect(await costOf('claude-opus-9-9')).toBe('unpriced');
    expect(await costOf('sonnet')).toBe(0.2);
    expect(await costOf('claude-opus-5-5')).toBe(0.2);
  });
});
