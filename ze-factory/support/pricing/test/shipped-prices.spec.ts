import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { DEFAULT_PRICES, priceOf, readPrices, usageCost } from '../src/index.ts';
import type { PriceTable } from '../src/index.ts';

const MODELS_FILE = path.resolve(
  import.meta.dirname,
  '../../../../ai-sdlc/repository/config/models.md',
);
const VENDOR_PREFIXES: readonly string[] = ['claude-', 'gpt-', 'grok-', 'deepseek-', 'glm-'];
const UNPRICED_ON_PURPOSE: readonly string[] = [];
const FAMILIES: readonly string[] = ['opus', 'sonnet', 'haiku', 'fable'];

function shipped(): PriceTable {
  const read = readPrices(DEFAULT_PRICES);
  return read.kind === 'ok' ? read.value : { checked: '', models: {} };
}

function modelsOfFile(): readonly string[] {
  const text = readFileSync(MODELS_FILE, 'utf8');
  const named = [...text.matchAll(/`([^`\s]+)`/gu)].map((found) => found[1] ?? '');
  return [
    ...new Set(
      named.filter(
        (id) =>
          FAMILIES.includes(id) ||
          (/\d/u.test(id) && VENDOR_PREFIXES.some((prefix) => id.startsWith(prefix))),
      ),
    ),
  ];
}

describe('shipped prices: unit tests generated from this BDD description: Given the price table of the package, When it is read, Then it parses, names its checked date and a source for each row, and holds a row for each model of the models file and grok-4.7', () => {
  it('[PRC-09] reads the shipped table and its checked date has the form of a date (valid)', () => {
    const read = readPrices(DEFAULT_PRICES);
    expect(read.kind).toBe('ok');
    expect(shipped().checked).toMatch(/^\d{4}-\d{2}-\d{2}$/u);
  });

  it('[PRC-10] gives each row of the shipped table a source that is an https address (valid)', () => {
    const rows = Object.entries(shipped().models);
    expect(rows.length).toBeGreaterThan(0);
    for (const [model, row] of rows) {
      expect([model, row.source?.startsWith('https://')]).toStrictEqual([model, true]);
    }
  });

  it('[PRC-11] holds a row for each model that the models file names and for grok-4.7, except the ones left out on purpose (valid)', () => {
    const wanted = [...modelsOfFile(), 'grok-4.7'];
    expect(wanted).toContain('claude-opus-5-6');
    expect(wanted).toContain('claude-sonnet-5-6');
    expect(wanted).toContain('opus');
    expect(wanted).toContain('gpt-6-luna');
    const missing = wanted.filter(
      (model) => priceOf(shipped(), model) === undefined && !UNPRICED_ON_PURPOSE.includes(model),
    );
    expect(missing).toStrictEqual([]);
  });

  it('[PRC-12] [regression] prices glm-5.3-flash, the long tier of gpt-6.3-astra and the long tier of grok-4.7, and gives no price to codex-auto-review (valid)', () => {
    expect(priceOf(shipped(), 'glm-5.3-flash')).toMatchObject({
      input: 0.15,
      cachedInput: 0.03,
      output: 0.5,
    });
    expect(
      usageCost(shipped(), {
        model: 'glm-5.3-flash',
        tokensIn: 1_000_000,
        tokensCached: 2_000_000,
        tokensOut: 100_000,
      }),
    ).toBeCloseTo(0.26, 9);
    expect(
      usageCost(shipped(), {
        model: 'gpt-6.3-astra',
        tokensIn: 100_000,
        tokensCached: 100_000,
        tokensOut: 10_000,
      }),
    ).toBeCloseTo(1.24, 9);
    expect(
      usageCost(shipped(), {
        model: 'gpt-6.3-astra',
        tokensIn: 100_000,
        tokensCached: 200_000,
        tokensOut: 10_000,
      }),
    ).toBeCloseTo(2.36, 9);
    expect(
      usageCost(shipped(), {
        model: 'grok-4.7',
        tokensIn: 100_000,
        tokensCached: 99_999,
        tokensOut: 10_000,
      }),
    ).toBeCloseTo(0.3099995, 9);
    expect(
      usageCost(shipped(), {
        model: 'grok-4.7',
        tokensIn: 100_000,
        tokensCached: 100_000,
        tokensOut: 10_000,
      }),
    ).toBeCloseTo(0.62, 9);
    expect(priceOf(shipped(), 'codex-auto-review')).toBeUndefined();
    expect(
      usageCost(shipped(), {
        model: 'codex-auto-review',
        tokensIn: 1000,
        tokensCached: 0,
        tokensOut: 100,
      }),
    ).toBeUndefined();
  });

  it('[PRC-17] gives each Claude row the 5-minute cache-write rate, 1.25 times its input rate, also in the long tier (valid)', () => {
    const claude = Object.entries(shipped().models).filter(([model]) =>
      model.startsWith('claude-'),
    );
    expect(claude.length).toBeGreaterThan(0);
    for (const [model, row] of claude) {
      expect([model, row.cacheWrite]).toStrictEqual([model, row.input * 1.25]);
    }
    const longRows = claude.flatMap(([model, row]) =>
      row.longContext === undefined ? [] : [{ model, long: row.longContext }],
    );
    for (const { model, long } of longRows) {
      expect([model, long.cacheWrite]).toStrictEqual([model, long.input * 1.25]);
    }
  });
  it('[PRC-F2] [regression] the small model of the quota check of Claude Code has a price, so a run that is started as haiku is not unpriced, and an unknown haiku still has none (valid, invalid)', () => {
    const quota = { model: 'claude-haiku-4-5-20251001', tokensCached: 0 };
    expect(usageCost(shipped(), { ...quota, tokensIn: 1_000_000, tokensOut: 100_000 })).toBeCloseTo(
      1.5,
      9,
    );
    expect(priceOf(shipped(), 'haiku')).not.toBe(priceOf(shipped(), quota.model));
    expect(priceOf(shipped(), 'claude-haiku-9-9')).toBeUndefined();
  });
  it('[PRC-F1] a family name is priced like the newest exact id of its family, and an exact id keeps its own row (valid)', () => {
    const table = shipped();
    expect(priceOf(table, 'opus')).toBe(priceOf(table, 'claude-opus-5-6'));
    expect(priceOf(table, 'sonnet')).toBe(priceOf(table, 'claude-sonnet-5-6'));
    expect(priceOf(table, 'haiku')).toBe(priceOf(table, 'claude-haiku-5-5'));
    expect(priceOf(table, 'fable')).toBe(priceOf(table, 'claude-fable-5-2'));
    expect(priceOf(table, 'opus')?.output).toBe(20);
    expect(priceOf(table, 'claude-opus-5-5[1m]')?.output).toBe(20);
  });

  it('[PRC-F2] an unknown family word and a word with another case have no price, and the cost of a family name is the cost of its row (invalid, exceptional)', () => {
    const table = shipped();
    for (const word of ['Fable', 'Opus', 'opus-5', 'claude-opus']) {
      expect(priceOf(table, word)).toBeUndefined();
    }
    const counts = { tokensIn: 1_000_000, tokensCached: 0, tokensOut: 0 };
    expect(usageCost(table, { model: 'opus', ...counts })).toBe(
      usageCost(table, { model: 'claude-opus-5-5', ...counts }),
    );
    expect(usageCost(table, { model: 'opus', ...counts })).toBe(4);
  });
});
