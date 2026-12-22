import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from '@rstest/core';
import { PRICE_AGE_DAYS, parsePrices, priceAgeDays, priceOf, readPrices } from '../src/index.ts';

const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function fileOf(text: string): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'zf-pricing-'));
  dirs.push(dir);
  const file = path.join(dir, 'prices.json');
  writeFileSync(file, text);
  return file;
}

const TABLE = {
  checked: '2026-12-21',
  models: {
    'claude-sonnet-5-5': {
      input: 2,
      cachedInput: 0.1,
      output: 10,
      source: 'https://example.test/claude',
    },
    'gpt-6-luna': {
      input: 0.1,
      cachedInput: 0.01,
      output: 0.5,
      longContext: { above: 272_000, input: 0.2, cachedInput: 0.02, output: 0.75 },
      aliases: ['luna-latest'],
    },
  },
};

describe('price table: unit tests generated from this BDD description: Given a price table file, When it is parsed or a model is looked up, Then valid rows load, a row with no rates or a table with no checked date is refused, and a model id with a context mark, a date or an alias finds its row', () => {
  it('[PRC-01] parses a table with its checked date, its rows and an optional source into the whole table (valid)', () => {
    expect(parsePrices(TABLE)).toStrictEqual({
      checked: '2026-12-21',
      models: {
        'claude-sonnet-5-5': {
          input: 2,
          cachedInput: 0.1,
          output: 10,
          source: 'https://example.test/claude',
        },
        'gpt-6-luna': {
          input: 0.1,
          cachedInput: 0.01,
          output: 0.5,
          longContext: { above: 272_000, input: 0.2, cachedInput: 0.02, output: 0.75 },
          aliases: ['luna-latest'],
        },
      },
    });
    expect(
      parsePrices({
        checked: '2026-12-21',
        models: { m: { input: 1, cachedInput: 0, output: 2 } },
      }),
    ).toStrictEqual({
      checked: '2026-12-21',
      models: { m: { input: 1, cachedInput: 0, output: 2 } },
    });
  });

  it('[PRC-02] finds a model id with a context mark, with a date or by an alias (valid)', () => {
    const table = parsePrices(TABLE);
    expect(table).toBeDefined();
    if (table === undefined) return;
    expect(priceOf(table, 'claude-sonnet-5-5')).toMatchObject({ input: 2 });
    expect(priceOf(table, 'claude-sonnet-5-5[1m]')).toMatchObject({ input: 2 });
    expect(priceOf(table, 'gpt-6-luna-20261201')).toMatchObject({ input: 0.1 });
    expect(priceOf(table, 'luna-latest')).toMatchObject({ output: 0.5 });
    expect(priceOf(table, 'luna-latest[1m]')).toMatchObject({ output: 0.5 });
  });

  it('[PRC-03] refuses a row with a negative or missing rate, a table with no checked date and a value that is no table (invalid)', () => {
    const row = { input: 1, cachedInput: 0, output: 2 };
    expect(
      parsePrices({ checked: '2026-12-21', models: { m: { input: 1, output: 2 } } }),
    ).toBeUndefined();
    expect(
      parsePrices({
        checked: '2026-12-21',
        models: { m: { input: -1, cachedInput: 0, output: 2 } },
      }),
    ).toBeUndefined();
    expect(parsePrices({ models: { m: row } })).toBeUndefined();
    expect(parsePrices({ checked: '', models: { m: row } })).toBeUndefined();
    expect(parsePrices({ checked: 20_261_221, models: { m: row } })).toBeUndefined();
    expect(
      parsePrices({ checked: '2026-12-21', models: { m: { ...row, aliases: [1] } } }),
    ).toBeUndefined();
    expect(
      parsePrices({ checked: '2026-12-21', models: { m: { ...row, source: 4 } } }),
    ).toBeUndefined();
    expect(parsePrices({ checked: '2026-12-21' })).toBeUndefined();
    expect(parsePrices('prices')).toBeUndefined();
    expect(parsePrices(undefined)).toBeUndefined();
  });

  it('[PRC-04] fails to read a missing file, bad JSON and a table with no checked date with the exact messages (exceptional)', () => {
    const missing = path.join(tmpdir(), 'zf-pricing-no-such-folder', 'prices.json');
    const gone = readPrices(missing);
    expect(gone.kind).toBe('failure');
    if (gone.kind === 'failure') {
      expect(gone.error.message).toContain(`the price table ${missing} cannot be read: `);
    }
    const bad = fileOf('{not json');
    const broken = readPrices(bad);
    expect(broken.kind).toBe('failure');
    if (broken.kind === 'failure') {
      expect(broken.error.message).toContain(`the price table ${bad} cannot be read: `);
    }
    const undated = fileOf(
      JSON.stringify({ models: { m: { input: 1, cachedInput: 0, output: 2 } } }),
    );
    const refused = readPrices(undated);
    expect(refused.kind).toBe('failure');
    if (refused.kind === 'failure') {
      expect(refused.error.message).toBe(`the price table ${undated} has no checked date`);
    }
    const rated = fileOf(JSON.stringify({ checked: '2026-12-21', models: { m: { input: 1 } } }));
    const norates = readPrices(rated);
    expect(norates.kind).toBe('failure');
    if (norates.kind === 'failure') {
      expect(norates.error.message).toBe(
        `the price table ${rated} has a model with no valid rates`,
      );
    }
    const good = readPrices(fileOf(JSON.stringify(TABLE)));
    expect(good.kind).toBe('ok');
  });

  it('[PRC-16] parses an optional cache-write rate of a row and of its long tier, and refuses one that is not a rate (valid)', () => {
    const rows = {
      input: 2,
      cacheWrite: 2.5,
      cachedInput: 0.1,
      output: 10,
      longContext: { above: 100_000, input: 4, cacheWrite: 5, cachedInput: 0.2, output: 20 },
    };
    expect(parsePrices({ checked: '2026-12-21', models: { 'claude-w': rows } })).toStrictEqual({
      checked: '2026-12-21',
      models: { 'claude-w': rows },
    });
    expect(
      parsePrices({ checked: '2026-12-21', models: { 'claude-w': { ...rows, cacheWrite: -1 } } }),
    ).toBeUndefined();
    expect(
      parsePrices({ checked: '2026-12-21', models: { 'claude-w': { ...rows, cacheWrite: '2' } } }),
    ).toBeUndefined();
  });

  it('[PRA-01] a table checked 30 days before now is 30 days old and under the limit (valid)', () => {
    const now = Date.parse('2027-01-20T12:00:00Z');
    expect(priceAgeDays({ checked: '2026-12-21', models: {} }, now)).toBe(30);
    expect(PRICE_AGE_DAYS).toBe(90);
  });

  it('[PRA-02] a table checked 91 days before now is 91 days old (invalid)', () => {
    const now = Date.parse('2027-03-22T00:00:00Z');
    expect(priceAgeDays({ checked: '2026-12-21', models: {} }, now)).toBe(91);
  });

  it('[PRA-03] a bad date gives undefined and a date in the future gives 0 (exceptional)', () => {
    const now = Date.parse('2026-12-22T00:00:00Z');
    expect(priceAgeDays({ checked: 'soon', models: {} }, now)).toBeUndefined();
    expect(priceAgeDays({ checked: '2027-02-01', models: {} }, now)).toBe(0);
  });
});
