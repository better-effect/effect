import { describe, expect, it } from '@rstest/core';
import { panic, run } from '@better-effect/kernel';
import type { Result, Op } from '@better-effect/kernel';
import type { Usage, Limits } from '@better-effect/zf-model';
import { TELEMETRY_STALE_MS, startedAtOf } from '@better-effect/zf-model';
import { limitsOf } from '@better-effect/zf-process-rules';
import { rowFor } from '@better-effect/zf-director';
import {
  MIN_WINDOW_MINUTES,
  otelArgs,
  otelEntry,
  readTelemetry,
  rowsOf,
  TELEMETRY_TIMEOUT_MS,
  usageOf,
  windowOf,
} from '@better-effect/tools-otel-report';
import type { TelemetryInput } from '@better-effect/tools-otel-report';
import type { TelemetryCache, TelemetryCell } from '@better-effect/zf-ports';
import { answeringExec } from '@better-effect/zf-testkit';
import type { Answer, ScriptedExec } from '@better-effect/zf-testkit';

const AGENT = 'octo/mbp/mbp-worker-1';
const OTHER = 'octo/mbp/mbp-worker-2';
const RUN = `${AGENT}@20261218T100000Z`;
const OTHER_RUN = `${OTHER}@20261218T100500Z`;
const RUN_START = Date.UTC(2026, 11, 18, 10);
const MINUTE = 60_000;
const LAYOUT = { folder: 'ai-sdlc', entry: 'AGENTS.md' };
const LIMITS: Limits = limitsOf('').limits;

interface SessionSpec {
  readonly slot: string;
  readonly lastEventAt: number;
  readonly verdict?: string;
  readonly state?: string;
  readonly tokensIn?: number;
  readonly tokensCached?: number;
  readonly tokensOut?: number;
  readonly cost?: number;
}

function sessionData(spec: SessionSpec): unknown {
  return {
    slot: spec.slot,
    firstEventAt: spec.lastEventAt - 1000,
    lastEventAt: spec.lastEventAt,
    verdict: { kind: spec.verdict ?? 'ok' },
    state: { kind: spec.state ?? 'model', since: spec.lastEventAt },
    counts: {
      tokensIn: spec.tokensIn ?? 0,
      tokensCached: spec.tokensCached ?? 0,
      tokensOut: spec.tokensOut ?? 0,
      cost: spec.cost ?? 0,
      unpriced: [],
    },
  };
}

function reportOf(specs: readonly SessionSpec[]): string {
  return JSON.stringify({
    now: RUN_START,
    window: 10,
    files: 1,
    prices: { checked: '2026-12-21' },
    sessions: specs.map(sessionData),
  });
}

function inputOf(
  answer: Answer,
  now = RUN_START + 5 * MINUTE,
): TelemetryInput & {
  readonly exec: ScriptedExec;
} {
  return {
    exec: answeringExec(answer),
    mainClone: '/main',
    entry: '/r/packages/x/src/main.ts',
    layout: LAYOUT,
    limits: LIMITS,
    now,
  };
}

async function valueOf<A>(operation: Op<A>): Promise<A> {
  const result: Result<A, unknown> = await run(operation);
  return result.kind === 'ok' ? result.value : panic(new Error(`op ended as ${result.kind}`));
}

function cellOf(
  cells: ReadonlyMap<string, TelemetryCell>,
  agent: string,
): TelemetryCell | undefined {
  return cells.get(agent);
}

describe('telemetry: unit tests generated from this BDD description: Given the JSON of the report tool for the running slots, When readTelemetry or usageOf runs, Then each run gets the row of its slot, the tokens and cost of a run are the sums of its sessions in its window, a slow, failed or unreadable report gives no-data for each run, and the start time of a run id equals the value that the removed runStartOf gave (ADTE-18)', () => {
  it('[ADTE-01] otelArgs is the exact list and the exec gets node, the main clone and 60000 ms', async () => {
    expect(otelArgs('/r/main.ts', LAYOUT, 12, LIMITS)).toStrictEqual([
      '--conditions=@better-effect/source',
      '/r/main.ts',
      '--process-folder',
      'ai-sdlc',
      '--process-entry',
      'AGENTS.md',
      '--window',
      '12',
      '--hung-tool',
      '40',
      '--hung-model',
      '10',
      '--all',
      '--json',
    ]);
    expect(
      otelArgs('/r/main.ts', { ...LAYOUT, jobs: 'ze-factory/jobs' }, 12, LIMITS),
    ).toStrictEqual(
      otelArgs('/r/main.ts', LAYOUT, 12, LIMITS).toSpliced(
        6,
        0,
        '--jobs-folder',
        'ze-factory/jobs',
      ),
    );
    const input = inputOf({ stdout: reportOf([]) });
    await valueOf(readTelemetry(input, [{ agentId: AGENT, runId: RUN }]));
    const call = input.exec.calls[0];
    expect(call?.command).toBe('node');
    expect(call?.cwd).toBe('/main');
    expect(call?.timeout).toBe(TELEMETRY_TIMEOUT_MS);
    expect(call?.args).toStrictEqual(otelArgs(input.entry, LAYOUT, 10, LIMITS));
  });

  it('[ADTE-02] otelEntry resolves otel-report-main.ts beside the package entry and decodes a space', () => {
    expect(otelEntry(() => 'file:///r/packages/x/src/index.ts')).toBe(
      '/r/packages/x/src/otel-report-main.ts',
    );
    expect(otelEntry(() => 'file:///my%20repo/x/src/index.ts')).toBe(
      '/my repo/x/src/otel-report-main.ts',
    );
  });

  it('[ADTE-03] startedAtOf reads the stamp of a run id', () => {
    expect(startedAtOf(RUN)).toBe(RUN_START);
  });

  it('[ADTE-04] windowOf is at least 10 minutes and rounds up', () => {
    expect(windowOf([RUN_START], RUN_START + 3 * MINUTE)).toBe(MIN_WINDOW_MINUTES);
    expect(windowOf([RUN_START], RUN_START + 47.2 * MINUTE)).toBe(48);
    expect(windowOf([RUN_START + 20 * MINUTE, RUN_START], RUN_START + 30 * MINUTE)).toBe(30);
  });

  it('[ADTE-05] two slots, one with hung-tool, give two rows', async () => {
    const stdout = reportOf([
      { slot: AGENT, lastEventAt: RUN_START + MINUTE, verdict: 'hung-tool', state: 'tool' },
      { slot: OTHER, lastEventAt: RUN_START + 6 * MINUTE },
    ]);
    const cells = await valueOf(
      readTelemetry(inputOf({ stdout }), [
        { agentId: AGENT, runId: RUN },
        { agentId: OTHER, runId: OTHER_RUN },
      ]),
    );
    expect(cellOf(cells, AGENT)).toMatchObject({ verdict: 'hung-tool', state: 'tool' });
    expect(cellOf(cells, OTHER)).toMatchObject({ verdict: 'ok', state: 'model' });
  });

  it('[ADTE-06] usageOf sums the tokens and the cost of two sessions of one slot', async () => {
    const stdout = reportOf([
      { slot: AGENT, lastEventAt: RUN_START + MINUTE, tokensIn: 1000, tokensOut: 200, cost: 0.4 },
      { slot: AGENT, lastEventAt: RUN_START + 2 * MINUTE, tokensIn: 300, tokensOut: 50, cost: 0.1 },
    ]);
    const usage: Usage = await valueOf(
      usageOf(inputOf({ stdout }), { agentId: AGENT, runId: RUN }),
    );
    expect(usage).toStrictEqual({
      tokens: 1550,
      tokensIn: 1300,
      tokensCached: 0,
      tokensOut: 250,
      cost: 0.5,
      price: '2026-12-21',
      usage: 'reported',
      unpriced: [],
    });
  });

  it('[ADTE-08] a session of the slot that ended before the run start is not counted', () => {
    const rows = rowsOf(
      reportOf([
        { slot: AGENT, lastEventAt: RUN_START - MINUTE, tokensIn: 900 },
        { slot: AGENT, lastEventAt: RUN_START + MINUTE, tokensIn: 100 },
      ]),
      [{ agentId: AGENT, startedAt: RUN_START }],
    );
    expect(rows?.get(AGENT)?.tokensIn).toBe(100);
    expect(rows?.get(AGENT)?.sessions).toBe(1);
  });

  it('[ADTE-09] a report with sessions that is no list is unreadable', () => {
    expect(rowsOf('{"sessions":"x"}', [{ agentId: AGENT, startedAt: RUN_START }])).toBeUndefined();
    expect(rowsOf('{"sessions":[{"slot":1}]}', [{ agentId: AGENT, startedAt: 0 }])?.size).toBe(0);
  });

  it('[ADTE-10] rows older than 180 seconds give no-data', () => {
    const rows = new Map<string, TelemetryCell>([
      [
        AGENT,
        {
          verdict: 'ok',
          state: 'idle',
          tokensIn: 0,
          tokensCached: 0,
          tokensOut: 0,
          cost: 0,
          unpriced: [],
          lastEventAt: 1,
          sessions: 1,
          pricesChecked: undefined,
        },
      ],
    ]);
    const cache: TelemetryCache = { at: RUN_START, rows };
    expect(rowFor(cache, AGENT, RUN_START + TELEMETRY_STALE_MS + 1000)).toBe('no-data');
    expect(rowFor(cache, AGENT, RUN_START + TELEMETRY_STALE_MS)).not.toBe('no-data');
    expect(rowFor(cache, OTHER, RUN_START)).toBe('no-data');
    expect(rowFor(undefined, AGENT, RUN_START)).toBe('no-data');
  });

  it('[ADTE-11] a run id with no time is no-data and the others are read', async () => {
    const stdout = reportOf([{ slot: OTHER, lastEventAt: RUN_START + 6 * MINUTE }]);
    const cells = await valueOf(
      readTelemetry(inputOf({ stdout }), [
        { agentId: AGENT, runId: 'octo/mbp/mbp-worker-1' },
        { agentId: OTHER, runId: OTHER_RUN },
      ]),
    );
    expect(cellOf(cells, AGENT)).toBe('no-data');
    expect(cellOf(cells, OTHER)).toMatchObject({ verdict: 'ok' });
  });

  it('[ADTE-12] a report that times out gives no-data for every run and unknown usage', async () => {
    const input = inputOf({ error: 'timeout' });
    const cells = await valueOf(readTelemetry(input, [{ agentId: AGENT, runId: RUN }]));
    expect(cellOf(cells, AGENT)).toBe('no-data');
    expect(await valueOf(usageOf(input, { agentId: AGENT, runId: RUN }))).toStrictEqual({
      tokens: 'unknown',
      tokensIn: 'unknown',
      tokensCached: 'unknown',
      tokensOut: 'unknown',
      cost: 'unknown',
      price: 'unknown',
      usage: 'no-telemetry',
      unpriced: [],
    });
  });

  it('[ADTE-13] exit 1 gives no-data', async () => {
    const cells = await valueOf(
      readTelemetry(
        inputOf({ code: 1, stdout: reportOf([{ slot: AGENT, lastEventAt: RUN_START }]) }),
        [{ agentId: AGENT, runId: RUN }],
      ),
    );
    expect(cellOf(cells, AGENT)).toBe('no-data');
  });

  it('[ADTE-14] stdout that is not JSON gives no-data with no throw', async () => {
    const cells = await valueOf(
      readTelemetry(inputOf({ stdout: 'not json {' }), [{ agentId: AGENT, runId: RUN }]),
    );
    expect(cellOf(cells, AGENT)).toBe('no-data');
  });

  it('[ADTE-15] no run means no exec', async () => {
    const input = inputOf({});
    const cells = await valueOf(readTelemetry(input, []));
    expect(cells.size).toBe(0);
    expect(input.exec.calls).toHaveLength(0);
  });

  it('[ADTE-18] startedAtOf gives the value that runStartOf gave: a stamp reads to its time, an id without a stamp to undefined, and month 13 rolls into the next year (valid, invalid, exceptional)', () => {
    expect(startedAtOf(`${AGENT}@20261218T100000Z`)).toBe(1797588000000);
    expect(startedAtOf(AGENT)).toBeUndefined();
    expect(startedAtOf(`${AGENT}@2026121T100000Z`)).toBeUndefined();
    expect(startedAtOf(`${AGENT}@20261318T100000Z`)).toBe(1800266400000);
  });
});
