import { copyFileSync, mkdtempSync, readFileSync, rmSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { op, run } from '@better-effect/kernel';
import { isArray, isRecord } from '@better-effect/kernel/guards';
import type { UnknownRecord } from '@better-effect/kernel/guards';
import { PickError } from '@better-effect/tools-pick';
import { OTEL_ENTRIES } from '@better-effect/zf-registry';
import type { GhFailure } from '@better-effect/tools-pick';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import {
  EXIT_FAILURE,
  EXIT_PASS,
  USAGE,
  claimWindowsOf,
  costView,
  parseOptions,
  parsePrices,
  priceOf,
  usageCost,
  workerReport,
} from '../src/index.ts';
import type { ClaimMarker, CostInput, GhRead, PriceTable } from '../src/index.ts';

const NOW = Date.parse('2026-12-16T10:00:00Z');
const MINUTE = 60_000;
const COST_FIXTURES = path.resolve(import.meta.dirname, 'fixtures/cost');
const PRICES = path.join(COST_FIXTURES, 'prices.json');
const RUNS = path.join(COST_FIXTURES, 'runs.json');
const PACKAGE_PRICES = path.resolve(import.meta.dirname, '../prices.json');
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
  return parsePrices(json(PRICES)) ?? { models: {} };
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

function rowOf(view: unknown, label: string): UnknownRecord {
  const rows = isRecord(view) && isArray(view['rows']) ? view['rows'] : [];
  const found = rows.find((row) => isRecord(row) && row['label'] === label);
  return isRecord(found) ? found : {};
}

function totalOf(view: unknown): UnknownRecord {
  const total = isRecord(view) ? view['total'] : undefined;
  return isRecord(total) ? total : {};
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

  async function outcomeOf(
    extra: readonly string[],
    read: GhRead = reading(claims),
    prices = PRICES,
  ): Promise<{ readonly code: number; readonly text: string }> {
    const result = await run(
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
    expect(result.kind).toBe('ok');
    return result.kind === 'ok' ? result.value : { code: -1, text: '' };
  }

  async function viewOf(read: GhRead = reading(claims)): Promise<unknown> {
    const outcome = await outcomeOf(['--json'], read);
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
    expect(rowOf(view, '#100')['cost']).toBeCloseTo(2.0088, 6);
    expect(rowOf(view, '#101')).toMatchObject({
      issue: 101,
      sessions: 1,
      tokensIn: 400,
      tokensCached: 10_000,
      tokensOut: 80,
      noPrice: [],
    });
    expect(rowOf(view, '#101')['pullRequest']).toBeUndefined();
    expect(rowOf(view, '#101')['cost']).toBeCloseTo(0.3, 6);
    expect(rowOf(view, '#102')).toMatchObject({
      issue: 102,
      pullRequest: 3602,
      sessions: 2,
      tokensIn: 50_500,
      tokensCached: 251_500,
      tokensOut: 2300,
    });
    expect(rowOf(view, '#102')['cost']).toBeCloseTo(0.1365, 6);
  });

  it('[WRC-01] prints a table with one line for each issue', async () => {
    const outcome = await outcomeOf([]);
    expect(outcome.code).toBe(EXIT_PASS);
    const lines = outcome.text.split('\n');
    expect(lines[0]).toMatch(/^issue\s+pr\s+sessions\s+harness\s+input\s+cached\s+output\s+cost/u);
    expect(lines.filter((line) => /^#10[012]\s/u.test(line))).toHaveLength(3);
    expect(lines.find((line) => line.startsWith('#100'))).toContain('#3601');
  });

  it('[WRC-02] prices a session with tokens and no cost from the table by model, with its cached input at its own price', async () => {
    const view = await viewOf();
    expect(rowOf(view, '#102')['cost']).toBeCloseTo(0.0165 + 0.12, 6);
    expect(rowOf(view, '#100')['cost']).toBeCloseTo(1.5 + 0.5 + 0.0088, 6);
    const prices = table();
    expect(
      usageCost(prices, {
        harness: 'codex',
        sessionID: 'x',
        time: NOW,
        model: 'gpt-6-luna',
        tokensIn: 20_000,
        tokensCached: 180_000,
        tokensOut: 10_000,
        cost: 0,
      }),
    ).toBeCloseTo(0.0088, 9);
    expect(
      usageCost(prices, {
        harness: 'claude',
        sessionID: 'x',
        time: NOW,
        model: 'claude-opus-5-5',
        tokensIn: 400,
        tokensCached: 10_000,
        tokensOut: 80,
        cost: 0,
      }),
    ).toBeCloseTo(0.0052, 9);
  });

  it('[WRC-02] uses the long-context rates for a call whose whole prompt is over the threshold', () => {
    expect(
      usageCost(table(), {
        harness: 'codex',
        sessionID: 'x',
        time: NOW,
        model: 'gpt-6-luna',
        tokensIn: 50_000,
        tokensCached: 250_000,
        tokensOut: 2000,
        cost: 0,
      }),
    ).toBeCloseTo(0.0165, 9);
  });

  it('[WRC-02] keeps the reported cost of a call and ignores the table for it', () => {
    expect(
      usageCost(table(), {
        harness: 'claude',
        sessionID: 'x',
        time: NOW,
        model: 'claude-opus-5-5',
        tokensIn: 400,
        tokensCached: 10_000,
        tokensOut: 80,
        cost: 0.3,
      }),
    ).toBe(0.3);
  });

  it('[WRC-02] gives no price for a model that the table does not name, and never 0', async () => {
    expect(
      usageCost(table(), {
        harness: 'codex',
        sessionID: 'x',
        time: NOW,
        model: 'gpt-7-test',
        tokensIn: 50_000,
        tokensCached: 0,
        tokensOut: 1000,
        cost: 0,
      }),
    ).toBeUndefined();
    expect(priceOf(table(), 'gpt-7-test')).toBeUndefined();
    const outcome = await outcomeOf([]);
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
    const outcome = await outcomeOf([], reading(claims), path.join(directory, 'missing.json'));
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
    expect(row['cost']).toBeCloseTo(0.4 + 0.00055 + 0.05, 6);
    const outcome = await outcomeOf([]);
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
    expect(totalOf(view)['cost']).toBeCloseTo(4.89585, 6);
    expect(totalOf(view)).toMatchObject({
      tokensIn: 131_500,
      tokensCached: 631_500,
      tokensOut: 14_330,
    });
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
      cost: 2,
    });
    const text = (await outcomeOf([])).text;
    expect(text.split('\n').filter((line) => line.startsWith('team'))).toHaveLength(1);
  });

  it('[WRC-05] names each harness that sends no tokens, so that the reader knows the total is not complete', async () => {
    const view = await viewOf();
    expect(isRecord(view) ? view['noTokens'] : undefined).toStrictEqual(['grok']);
    expect((await outcomeOf([])).text).toContain('no tokens: grok');
  });

  it('[WRC-06] covers a Claude session with a cost, a Codex session priced by the table, a model with no price and a session with no link', async () => {
    const text = (await outcomeOf([])).text;
    expect(text.split('\n').find((line) => line.startsWith('#101'))).toMatch(/\b0\.30\b/u);
    expect(text.split('\n').find((line) => line.startsWith('#102'))).toMatch(/\b0\.14\b/u);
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
    const outcome = await outcomeOf([], reading(undefined));
    expect(outcome.code).toBe(EXIT_PASS);
    expect(outcome.text).toContain('claim windows: not read');
    expect(outcome.text).not.toMatch(/^#10[012]\s/mu);
    expect(outcome.text).toMatch(/^team\s/mu);
    expect(outcome.text).toMatch(/^not linked\s/mu);
  });

  it('[WRC-10] ships a price table for the models of the telemetry, with the source of each vendor', () => {
    const file = json(PACKAGE_PRICES);
    const prices = parsePrices(file);
    expect(prices).toBeDefined();
    expect(Object.keys(prices?.models ?? {}).toSorted()).toStrictEqual([
      'claude-fable-5-2',
      'claude-haiku-5-5',
      'claude-opus-5-5',
      'claude-sonnet-5-5',
      'glm-5.3-flash',
      'gpt-6-luna',
      'gpt-6.3-astra',
    ]);
    expect(prices?.models['claude-opus-5-5']).toStrictEqual({
      input: 4,
      cachedInput: 0.2,
      output: 20,
    });
    expect(prices?.models['claude-sonnet-5-5']).toStrictEqual({
      input: 2,
      cachedInput: 0.1,
      output: 10,
    });
    expect(prices?.models['claude-fable-5-2']).toStrictEqual({
      input: 8,
      cachedInput: 0.2,
      output: 40,
    });
    expect(prices?.models['claude-haiku-5-5']).toStrictEqual({
      input: 0.1,
      cachedInput: 0.01,
      output: 0.5,
      longContext: { above: 100_000, input: 0.5, cachedInput: 0.05, output: 2.5 },
    });
    expect(prices?.models['gpt-6-luna']?.cachedInput).toBe(0.01);
    expect(JSON.stringify(file)).toContain(
      'https://platform.claude.com/docs/en/about-claude/pricing',
    );
    expect(JSON.stringify(file)).toContain('https://developers.openai.com/docs/models/gpt-6-luna');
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

  it('[WRC-12] [regression] keeps the window of two hours when the cost view is not asked for', () => {
    expect(parseOptions([])).toMatchObject({ window: 120 * MINUTE });
    expect(parseOptions(['--window', '30'])).toMatchObject({ window: 30 * MINUTE });
  });
});
