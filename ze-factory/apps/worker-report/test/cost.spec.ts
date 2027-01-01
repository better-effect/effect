import {
  copyFileSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { op, run } from '@better-effect/kernel';
import type { Result } from '@better-effect/kernel';
import { isArray, isRecord } from '@better-effect/kernel/guards';
import type { UnknownRecord } from '@better-effect/kernel/guards';
import { PickError } from '@better-effect/tools-pick';
import { OTEL_ENTRIES } from '@better-effect/zf-registry';
import type { GhFailure } from '@better-effect/tools-pick';
import { afterEach, beforeEach, describe, expect, it, rs } from '@rstest/core';
import {
  EXIT_FAILURE,
  EXIT_PASS,
  USAGE,
  claimWindowsOf,
  costView,
  parseOptions,
  workerReport,
} from '../src/index.ts';
import type { ClaimMarker, CostInput, GhRead, Outcome } from '../src/index.ts';
import { parsePrices, priceOf, usageCost } from '@better-effect/zf-pricing';
import type { PriceTable, TokenCounts } from '@better-effect/zf-pricing';

rs.mock('node:os', () => ({
  ...rs.requireActual<object>('node:os'),
  availableParallelism: () => 0,
}));

const NOW = Date.parse('2026-12-16T10:00:00Z');
const MINUTE = 60_000;
const COST_FIXTURES = path.resolve(import.meta.dirname, 'fixtures/cost');
const PRICES = path.join(COST_FIXTURES, 'prices.json');
const RUNS = path.join(COST_FIXTURES, 'runs.json');
const REPOSITORY = 'better-effect/effect';
const PULLS: Readonly<Record<string, string>> = { '100': '3601', '101': '', '102': '3602' };

function at(clock: string): number {
  return Date.parse(`2026-12-16T${clock}:00Z`);
}

function json(file: string): unknown {
  const value: unknown = JSON.parse(readFileSync(file, 'utf8'));
  return value;
}

function table(): PriceTable {
  return parsePrices(json(PRICES)) ?? { checked: '', models: {} };
}

function reading(markers: string | undefined): GhRead {
  return (args) => {
    const requested = args.find((arg) => arg.startsWith('repos/')) ?? '';
    if (requested.startsWith(`repos/${REPOSITORY}/issues/comments?`) && markers !== undefined) {
      return op('read')(async () => Promise.resolve(markers));
    }
    const head = /head=better-effect:issue-(?<issue>\d+)/u.exec(requested)?.groups?.['issue'];
    if (head !== undefined && markers !== undefined) {
      return op('read')(async () => Promise.resolve(PULLS[head] ?? ''));
    }
    return op<{ errors: GhFailure }>('unreadable')(async (ctx) =>
      Promise.resolve(ctx.fail(new PickError({ message: 'gh failed' }))),
    );
  };
}

function counts(
  model: string,
  tokensIn: number,
  tokensCached: number,
  tokensOut: number,
): TokenCounts {
  return { model, tokensIn, tokensCached, tokensOut };
}

function rowOf(view: unknown, label: string): UnknownRecord {
  const rows = isRecord(view) && isArray(view['rows']) ? view['rows'] : [];
  const found = rows.find((row) => isRecord(row) && row['label'] === label);
  return isRecord(found) ? found : {};
}

function totalOf(view: unknown): UnknownRecord {
  const total = isRecord(view) ? view['total'] : undefined;
  return isRecord(total) ? total : {};
}

function costOnlyTrace(): string {
  const attributes = [
    { key: 'session.id', value: { stringValue: 'ses_o2' } },
    { key: 'gen_ai.request.model', value: { stringValue: 'claude-sonnet-5-5' } },
    { key: 'opencode.usage.cost_usd', value: { doubleValue: 0.05 } },
  ];
  const spans = [
    {
      name: 'LLM.stream',
      startTimeUnixNano: '1797413756000000000',
      endTimeUnixNano: '1797413760000000000',
      attributes,
    },
  ];
  const service = { key: 'service.name', value: { stringValue: 'opencode' } };
  const resourceSpans = [{ resource: { attributes: [service] }, scopeSpans: [{ spans }] }];
  return `${JSON.stringify({ resourceSpans })}\n`;
}

describe('[worker-report-cost] the cost view of each issue at the API list price', () => {
  let directory = '';
  const claims = readFileSync(path.join(COST_FIXTURES, 'claims.jsonl'), 'utf8');

  beforeEach(() => {
    directory = mkdtempSync(path.join(tmpdir(), 'worker-report-cost-'));
    for (const name of ['logs.jsonl', 'traces.jsonl']) {
      const target = path.join(directory, name);
      copyFileSync(path.join(COST_FIXTURES, name), target);
      utimesSync(target, NOW / 1000, NOW / 1000);
    }
  });

  afterEach(() => {
    rmSync(directory, { recursive: true, force: true });
  });

  let textReport: Promise<Result<Outcome, never>> | undefined;
  let jsonReport: Promise<Result<Outcome, never>> | undefined;

  async function runReport(
    extra: readonly string[],
    read: GhRead = reading(claims),
    prices = PRICES,
  ): Promise<Result<Outcome, never>> {
    return run(
      workerReport(
        [
          '--cost',
          '--dir',
          directory,
          '--window',
          '1440',
          '--runs',
          RUNS,
          '--prices',
          prices,
          ...extra,
        ],
        { env: {}, cwd: '/', now: NOW, read },
      ),
    );
  }

  async function outcomeOf(report: Promise<Result<Outcome, never>>): Promise<Outcome> {
    const result = await report;
    expect(result.kind).toBe('ok');
    return result.kind === 'ok' ? { ...result.value } : { code: -1, text: '' };
  }

  async function textOutcome(): Promise<Outcome> {
    textReport ??= runReport([]);
    return outcomeOf(textReport);
  }

  async function viewOf(): Promise<unknown> {
    jsonReport ??= runReport(['--json']);
    const outcome = await outcomeOf(jsonReport);
    expect(outcome.code).toBe(EXIT_PASS);
    const view: unknown = JSON.parse(outcome.text);
    return view;
  }

  it('[WRC-01] gives one row for each issue: the issue, its PR, the sessions, the tokens and the cost', async () => {
    const view = await viewOf();
    expect(rowOf(view, '#100')).toMatchObject({
      kind: 'issue',
      issue: 100,
      pullRequest: 3601,
      sessions: 2,
      tokensIn: 71_500,
      tokensCached: 260_000,
      tokensOut: 11_300,
      noPrice: ['gpt-7-test'],
    });
    expect(rowOf(view, '#100')['cost']).toBeCloseTo(0.0368, 6);
    expect(rowOf(view, '#101')).toMatchObject({
      issue: 101,
      sessions: 1,
      tokensIn: 400,
      tokensCached: 10_000,
      tokensOut: 80,
      noPrice: [],
    });
    expect(rowOf(view, '#101')['pullRequest']).toBeUndefined();
    expect(rowOf(view, '#101')['cost']).toBeCloseTo(0.0052, 6);
    expect(rowOf(view, '#102')).toMatchObject({
      issue: 102,
      pullRequest: 3602,
      sessions: 2,
      tokensIn: 50_500,
      tokensCached: 251_500,
      tokensOut: 2300,
    });
    expect(rowOf(view, '#102')['cost']).toBeCloseTo(0.02065, 6);
  });

  it('[WRC-01] prints a table with one line for each issue', async () => {
    const outcome = await textOutcome();
    expect(outcome.code).toBe(EXIT_PASS);
    const lines = outcome.text.split('\n');
    expect(lines[0]).toMatch(/^issue\s+pr\s+sessions\s+harness\s+input\s+cached\s+output\s+cost/u);
    expect(lines.filter((line) => /^#10[012]\s/u.test(line))).toHaveLength(3);
    expect(lines.find((line) => line.startsWith('#100'))).toContain('#3601');
  });

  it('[WRC-02] prices a session with tokens and no cost from the table by model, with its cached input at its own price', async () => {
    const view = await viewOf();
    expect(rowOf(view, '#102')['cost']).toBeCloseTo(0.02065, 6);
    expect(rowOf(view, '#100')['cost']).toBeCloseTo(0.018 + 0.01 + 0.0088, 6);
    const prices = table();
    expect(usageCost(prices, counts('gpt-6-luna', 20_000, 180_000, 10_000))).toBeCloseTo(0.0088, 9);
    expect(usageCost(prices, counts('claude-opus-5-5', 400, 10_000, 80))).toBeCloseTo(0.0052, 9);
  });

  it('[WRC-02] uses the long-context rates for a call whose whole prompt is over the threshold', () => {
    expect(usageCost(table(), counts('gpt-6-luna', 50_000, 250_000, 2000))).toBeCloseTo(0.0165, 9);
  });

  it('[WRC-15] prices a Claude call that reports a cost of 0.3 from the table, so that each harness has one measure', () => {
    expect(usageCost(table(), counts('claude-opus-5-5', 400, 10_000, 80))).toBeCloseTo(0.0052, 9);
  });

  it('[WRC-02] gives no price for a model that the table does not name, and never 0', async () => {
    expect(usageCost(table(), counts('gpt-7-test', 50_000, 0, 1000))).toBeUndefined();
    expect(priceOf(table(), 'gpt-7-test')).toBeUndefined();
    const outcome = await textOutcome();
    expect(outcome.text.split('\n').find((line) => line.startsWith('#100'))).toContain(
      'no-price gpt-7-test',
    );
    expect(totalOf(await viewOf())['noPrice']).toStrictEqual(['gpt-7-test']);
  });

  it('[WRC-02] finds a price for a model id with a context mark or a date', () => {
    expect(priceOf(table(), 'claude-opus-5-5[1m]')).toMatchObject({ input: 4 });
    expect(priceOf(table(), 'claude-sonnet-5-5-20261001')).toMatchObject({ input: 2 });
  });

  it('[WRC-02] reads a price table with the three rates of each model and refuses a broken one', () => {
    expect(parsePrices(json(PRICES))?.models['gpt-6-luna']).toStrictEqual({
      input: 0.1,
      cachedInput: 0.01,
      output: 0.5,
      longContext: { above: 272_000, input: 0.2, cachedInput: 0.02, output: 0.75 },
    });
    expect(parsePrices({ models: { m: { input: 1, output: 2 } } })).toBeUndefined();
    expect(
      parsePrices({ models: { m: { input: -1, cachedInput: 0, output: 2 } } }),
    ).toBeUndefined();
    expect(parsePrices('prices')).toBeUndefined();
  });

  it('[WRC-02] fails with the name of the file when the price table cannot be read, and gives no cost', async () => {
    const missing = path.join(directory, 'missing.json');
    const outcome = await outcomeOf(runReport([], reading(claims), missing));
    expect(outcome.code).toBe(EXIT_FAILURE);
    expect(outcome.text).toContain('missing.json');
  });

  it('[WRC-03] puts a session that no claim window holds in one not linked row, with its harness and its count', async () => {
    const row = rowOf(await viewOf(), 'not linked');
    expect(row).toMatchObject({
      kind: 'not-linked',
      sessions: 3,
      harnesses: { claude: 1, codex: 1, opencode: 1 },
      tokensIn: 6100,
      tokensCached: 20_000,
      tokensOut: 250,
    });
    expect(row['cost']).toBeCloseTo(0.0054 + 0.00055 + 0.003, 6);
    const outcome = await textOutcome();
    expect(outcome.text.split('\n').find((line) => line.startsWith('not linked'))).toContain(
      'claude 1, codex 1, opencode 1',
    );
  });

  it('[WRC-03] drops no cost: the rows add up to the total, and the total to every reported and priced cost', async () => {
    const view = await viewOf();
    const rows = isRecord(view) && isArray(view['rows']) ? view['rows'] : [];
    const sum = rows.reduce<number>(
      (all, row) => all + (isRecord(row) && typeof row['cost'] === 'number' ? row['cost'] : 0),
      0,
    );
    expect(totalOf(view)['cost']).toBeCloseTo(sum, 9);
    expect(totalOf(view)['cost']).toBeCloseTo(0.0906, 6);
    expect(totalOf(view)).toMatchObject({
      tokensIn: 131_500,
      tokensCached: 631_500,
      tokensOut: 14_330,
    });
  });

  it('[WRC-5624-1] makes its own cost report without dispatching a scan to a worker', async () => {
    const dispatch = rs.spyOn(Worker.prototype, 'postMessage');
    try {
      const outcome = await outcomeOf(runReport(['--json']));
      expect(outcome.code).toBe(EXIT_PASS);
      const view: unknown = JSON.parse(outcome.text);
      expect(rowOf(view, 'team')['sessions']).toBe(1);
      expect(dispatch).not.toHaveBeenCalled();
    } finally {
      dispatch.mockRestore();
    }
  });

  it('[WRC-04] shows the sessions that serve no single issue as one team row, not spread over the issues', async () => {
    const view = await viewOf();
    expect(rowOf(view, 'team')).toMatchObject({
      kind: 'team',
      sessions: 1,
      harnesses: { claude: 1 },
      tokensIn: 3000,
      tokensCached: 90_000,
      tokensOut: 400,
    });
    expect(rowOf(view, 'team')['cost']).toBeCloseTo(0.019, 9);
    const text = (await textOutcome()).text;
    expect(text.split('\n').filter((line) => line.startsWith('team'))).toHaveLength(1);
  });

  it('[WRC-05] names each harness that sends no tokens, so that the reader knows the total is not complete', async () => {
    const view = await viewOf();
    expect(isRecord(view) ? view['noTokens'] : undefined).toStrictEqual(['grok']);
    expect((await textOutcome()).text).toContain('no tokens: grok');
  });

  it('[WRC-17] names a harness whose calls report a cost and no tokens, and keeps its session in its row with no cost', async () => {
    const traces = path.join(directory, 'traces.jsonl');
    writeFileSync(traces, costOnlyTrace());
    utimesSync(traces, NOW / 1000, NOW / 1000);
    const report = await outcomeOf(runReport(['--json']));
    expect(report.code).toBe(EXIT_PASS);
    const view: unknown = JSON.parse(report.text);
    expect(rowOf(view, 'not linked')).toMatchObject({
      sessions: 3,
      harnesses: { claude: 1, codex: 1, opencode: 1 },
      tokensIn: 5100,
      tokensCached: 20_000,
      tokensOut: 150,
    });
    expect(rowOf(view, 'not linked')['cost']).toBeCloseTo(0.0054 + 0.00055, 6);
    expect(isRecord(view) ? view['noTokens'] : undefined).toStrictEqual(['opencode', 'grok']);
    const text = (await outcomeOf(runReport([]))).text;
    expect(text).toContain('no tokens: opencode, grok (the total is not complete)');
  });

  it('[WRC-18] [regression] keeps a harness with a positive input, cached or output count off the list, also beside a call that reports only a cost', () => {
    const call = { sessionID: 's', time: NOW, model: 'gpt-6-luna', cost: 0.05 };
    const none = { tokensIn: 0, tokensCached: 0, tokensOut: 0 };
    const view = costView({
      harnesses: ['input', 'cached', 'output', 'mixed'],
      usage: [
        { ...call, ...none, harness: 'input', tokensIn: 1 },
        { ...call, ...none, harness: 'cached', tokensCached: 1 },
        { ...call, ...none, harness: 'output', tokensOut: 1 },
        { ...call, ...none, harness: 'mixed' },
        { ...call, ...none, harness: 'mixed', tokensOut: 1 },
      ],
      slots: new Map(),
      windows: [],
      pulls: new Map(),
      prices: table(),
    });
    expect(view.noTokens).toStrictEqual([]);
  });

  it('[WRC-19] [regression] takes the total and the warning from the same read of a usage list that changes between reads', () => {
    const call = {
      harness: 'opencode',
      sessionID: 's',
      time: NOW,
      model: 'gpt-6-luna',
      tokensCached: 0,
      tokensOut: 0,
      cost: 0.05,
    };
    let reads = 0;
    const view = costView({
      harnesses: ['opencode'],
      get usage() {
        reads += 1;
        return [{ ...call, tokensIn: reads === 1 ? 1 : 0 }];
      },
      slots: new Map(),
      windows: [],
      pulls: new Map(),
      prices: table(),
    });
    expect(view.total.tokensIn).toBe(1);
    expect(view.noTokens).toStrictEqual([]);
  });

  it('[WRC-21] reads a count that changes between reads once, so that the total, the price and the warning agree', () => {
    let reads = 0;
    const view = costView({
      harnesses: ['opencode'],
      usage: [
        {
          harness: 'opencode',
          sessionID: 's',
          time: NOW,
          model: 'gpt-6-luna',
          get tokensIn() {
            reads += 1;
            return reads === 1 ? 100_000 : 0;
          },
          tokensCached: 0,
          tokensOut: 0,
          cost: 0,
        },
      ],
      slots: new Map(),
      windows: [],
      pulls: new Map(),
      prices: table(),
    });
    expect(view.total.tokensIn).toBe(100_000);
    expect(view.total.cost).toBeCloseTo(0.01, 9);
    expect(view.noTokens).toStrictEqual([]);
  });

  it('[WRC-06] covers a Claude session that reports a cost and is priced by the table, a Codex session priced by the table, a model with no price and a session with no link', async () => {
    const text = (await textOutcome()).text;
    expect(text.split('\n').find((line) => line.startsWith('#101'))).toMatch(/\b0\.01\b/u);
    expect(text.split('\n').find((line) => line.startsWith('#102'))).toMatch(/\b0\.02\b/u);
    expect(text.split('\n').find((line) => line.startsWith('#100'))).toContain(
      'no-price gpt-7-test',
    );
    expect(text).toContain('not linked');
  });

  it('[WRC-07] closes a window at the RELEASED marker of the same worker and run, or at the lease, or at now', () => {
    const marker = (
      issue: number,
      created: string,
      updated: string,
      line: string,
    ): ClaimMarker => ({
      issue,
      createdAt: at(created),
      updatedAt: at(updated),
      line,
    });
    const windows = claimWindowsOf(
      [
        marker(
          1,
          '09:00',
          '09:20',
          'CLAIM stage=red worker=worker-1 model=m lease-until=2026-12-16T09:50:00Z run=a@1',
        ),
        marker(
          1,
          '09:30',
          '09:30',
          'RELEASED stage=red worker=worker-1 lease-until=none reason=done run=a@1',
        ),
        marker(
          2,
          '09:10',
          '09:20',
          'CLAIM stage=green worker=worker-2 model=m lease-until=2026-12-16T09:40:00Z run=b@1',
        ),
        marker(
          2,
          '09:15',
          '09:15',
          'RELEASED stage=green worker=worker-9 lease-until=none reason=done run=z@1',
        ),
        marker(
          3,
          '09:40',
          '09:55',
          'CLAIM stage=green worker=worker-3 model=m lease-until=2026-12-16T10:25:00Z run=c@1',
        ),
      ],
      NOW,
    );
    expect(windows).toStrictEqual([
      { issue: 1, stage: 'red', worker: 'worker-1', from: at('09:00'), to: at('09:30') },
      { issue: 2, stage: 'green', worker: 'worker-2', from: at('09:10'), to: at('09:40') },
      { issue: 3, stage: 'green', worker: 'worker-3', from: at('09:40'), to: NOW },
    ]);
  });

  it('[WRC-07] gives a call to the newest window of its slot when two windows hold it, and to none when no window holds it', () => {
    const base: CostInput = {
      harnesses: OTEL_ENTRIES.map((entry) => entry.harness),
      usage: [
        {
          harness: 'codex',
          sessionID: 's',
          time: at('09:30'),
          model: 'gpt-6-luna',
          tokensIn: 10,
          tokensCached: 0,
          tokensOut: 1,
          cost: 0,
        },
        {
          harness: 'codex',
          sessionID: 's',
          time: at('09:55'),
          model: 'gpt-6-luna',
          tokensIn: 20,
          tokensCached: 0,
          tokensOut: 1,
          cost: 0,
        },
      ],
      slots: new Map([['s', 'worker-2']]),
      windows: [
        { issue: 7, stage: 'red', worker: 'worker-2', from: at('09:00'), to: at('09:40') },
        { issue: 8, stage: 'green', worker: 'worker-2', from: at('09:20'), to: at('09:50') },
      ],
      pulls: new Map(),
      prices: table(),
    };
    const view = costView(base);
    expect(view.rows.find((row) => row.label === '#8')?.tokensIn).toBe(10);
    expect(view.rows.find((row) => row.label === '#7')).toBeUndefined();
    expect(view.rows.find((row) => row.label === 'not linked')?.tokensIn).toBe(20);
  });

  it('[WRC-07] splits the cost of one session over the issues by the claim windows of its slot', async () => {
    const view = await viewOf();
    expect(rowOf(view, '#100')['sessions']).toBe(2);
    expect(rowOf(view, '#101')['sessions']).toBe(1);
    expect(rowOf(view, 'not linked')['tokensIn']).toBe(6100);
  });

  it('[WRC-13] reads the cost of OpenCode from its spans and links it by the session of its thread', async () => {
    const view = await viewOf();
    expect(rowOf(view, '#102')['harnesses']).toStrictEqual({ codex: 1, opencode: 1 });
  });

  it('[WRC-14] puts every slot session in the not linked and team rows when the claim windows cannot be read', async () => {
    const outcome = await outcomeOf(runReport([], reading(undefined)));
    expect(outcome.code).toBe(EXIT_PASS);
    expect(outcome.text).toContain('claim windows: not read');
    expect(outcome.text).not.toMatch(/^#10[012]\s/mu);
    expect(outcome.text).toMatch(/^team\s/mu);
    expect(outcome.text).toMatch(/^not linked\s/mu);
  });

  it('[WRC-11] takes the cost view and the price table from flags, over a day of telemetry', () => {
    expect(parseOptions(['--cost', '--prices', 'p.json', '--window', '60'])).toMatchObject({
      cost: true,
      prices: 'p.json',
      window: 60 * MINUTE,
    });
    expect(parseOptions(['--cost'])).toMatchObject({ cost: true, window: 1440 * MINUTE });
    expect(USAGE).toContain('[--cost]');
    expect(USAGE).toContain('[--prices <file>]');
  });

  it('[WRC-16] fails with the message of the price reader when a table given by --prices has no checked date (invalid)', async () => {
    const undated = path.join(directory, 'undated.json');
    writeFileSync(
      undated,
      JSON.stringify({ models: { m: { input: 1, cachedInput: 0.1, output: 2 } } }),
    );
    const outcome = await outcomeOf(runReport([], reading(claims), undated));
    expect(outcome.code).toBe(EXIT_FAILURE);
    expect(outcome.text).toContain(`the price table ${undated} has no checked date`);
  });

  it('[WRC-12] [regression] keeps the window of two hours when the cost view is not asked for', () => {
    expect(parseOptions([])).toMatchObject({ window: 120 * MINUTE });
    expect(parseOptions(['--window', '30'])).toMatchObject({ window: 30 * MINUTE });
  });
});
