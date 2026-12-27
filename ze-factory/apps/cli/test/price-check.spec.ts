import { describe, expect, it } from '@rstest/core';
import { err, ok } from '@better-effect/kernel';
import { fakeHarnesses } from '@better-effect/zf-harness-contract/testkit';
import type { HarnessPlugin } from '@better-effect/zf-harness-contract';
import { PricingError } from '@better-effect/zf-pricing';
import type { PriceTable } from '@better-effect/zf-pricing';
import { priceCheck } from '../src/price-check.ts';

const FILE = '/x/prices.json';
const TABLE: PriceTable = {
  checked: '2026-12-21',
  models: {
    'claude-sonnet-5-5': { input: 2, cachedInput: 0.1, output: 10 },
    'gpt-6-luna': { input: 0.1, cachedInput: 0.01, output: 0.5 },
  },
};
const FIX =
  'add a row for each model from the official price page of its vendor, or start with --allow-unpriced';
const PLUGINS: readonly HarnessPlugin[] = fakeHarnesses({}).map((plugin) =>
  plugin.id === 'opencode' ? { ...plugin, usage: { ...plugin.usage, tokens: 'none' } } : plugin,
);

function input(
  lines: readonly {
    readonly harness: 'claude' | 'codex' | 'grok' | 'opencode';
    readonly model: string;
  }[],
  over: { readonly allowUnpriced?: boolean; readonly broken?: boolean } = {},
): Parameters<typeof priceCheck>[0] {
  return {
    lines,
    prices:
      over.broken === true
        ? err(new PricingError({ message: `the price table ${FILE} has no checked date` }))
        : ok(TABLE),
    file: FILE,
    allowUnpriced: over.allowUnpriced ?? false,
    plugins: PLUGINS,
  };
}

describe('price check: unit tests generated from this BDD description: Given the slots of a start and the price table, When the start is checked before go, Then a model with no row stops the start with the model and the file named, the flag allow-unpriced turns it into a warning, and a harness that reports no tokens gets a warning', () => {
  it('[AD-CHK-27] every model has a row: line 12 is OK with the file and the date, and the checked date is returned (valid)', () => {
    const found = priceCheck(
      input([
        { harness: 'claude', model: 'claude-sonnet-5-5' },
        { harness: 'codex', model: 'gpt-6-luna' },
      ]),
    );
    expect(found.lines.at(0)).toStrictEqual({
      id: '12',
      name: 'prices',
      level: 'OK',
      detail: `every model of the slots has an API list price in ${FILE} (checked 2026-12-21)`,
      fix: undefined,
      stops: false,
    });
    expect(found.lines.at(1)?.level).toBe('OK');
    expect(found.refusal).toBeUndefined();
    expect(found.checked).toBe('2026-12-21');
  });

  it('[AD-CHK-28] a model with no row fails line 12 with the model and the file, and refuses the start with the fix (invalid)', () => {
    const found = priceCheck(input([{ harness: 'grok', model: 'grok-4.7' }]));
    expect(found.lines[0]).toMatchObject({
      id: '12',
      level: 'FAIL',
      detail: `no API list price for grok-4.7 in ${FILE}`,
      fix: FIX,
      stops: true,
    });
    expect(found.refusal?.message).toBe(`prices: no API list price for grok-4.7 in ${FILE}`);
    expect(found.refusal?.fix).toBe(FIX);
  });

  it('[AD-CHK-29] the same slot with allow-unpriced gives a warning and no refusal, and each model is named once (valid)', () => {
    const found = priceCheck(
      input(
        [
          { harness: 'grok', model: 'grok-4.7' },
          { harness: 'grok', model: 'grok-4.7' },
          { harness: 'claude', model: 'claude-fable-5-2' },
        ],
        { allowUnpriced: true },
      ),
    );
    expect(found.lines[0]).toMatchObject({
      id: '12',
      level: 'WARN',
      detail: `no API list price for grok-4.7, claude-fable-5-2 in ${FILE}: their traces hold cost=unpriced`,
      stops: false,
    });
    expect(found.refusal).toBeUndefined();
  });

  it('[AD-CHK-30] a harness that reports no tokens gets a warning on line 12b, and one that reports tokens gets an OK (valid)', () => {
    const warned = priceCheck(input([{ harness: 'opencode', model: 'gpt-6-luna' }]));
    expect(warned.lines.map((line) => [line.id, line.level])).toStrictEqual([
      ['12', 'OK'],
      ['12b', 'WARN'],
    ]);
    expect(warned.lines[1]?.detail).toBe(
      'opencode reports no tokens: its traces hold tokens=unknown usage=harness-reports-none',
    );
    expect(warned.refusal).toBeUndefined();
    const fine = priceCheck(input([{ harness: 'claude', model: 'claude-sonnet-5-5' }]));
    expect(fine.lines[1]).toMatchObject({
      id: '12b',
      level: 'OK',
      detail: 'every harness of the slots reports tokens',
    });
  });

  it('[AD-CHK-31] an unreadable table counts every model as unpriced and puts the read error in the detail (exceptional)', () => {
    const found = priceCheck(
      input([{ harness: 'claude', model: 'claude-sonnet-5-5' }], { broken: true }),
    );
    expect(found.lines[0]).toMatchObject({
      id: '12',
      level: 'FAIL',
      detail: `no API list price for claude-sonnet-5-5: the price table ${FILE} has no checked date`,
      fix: FIX,
    });
    expect(found.refusal?.message).toBe(
      `prices: no API list price for claude-sonnet-5-5: the price table ${FILE} has no checked date`,
    );
    expect(found.checked).toBe('unknown');
    const allowed = priceCheck(
      input([{ harness: 'claude', model: 'claude-sonnet-5-5' }], {
        broken: true,
        allowUnpriced: true,
      }),
    );
    expect(allowed.lines[0]?.level).toBe('WARN');
    expect(allowed.refusal).toBeUndefined();
  });

  it('[AD-CHK-40] a table checked more than 90 days ago adds a WARN line that names the age, and a fresh one adds none (invalid, valid)', () => {
    const stale = priceCheck({
      ...input([{ harness: 'claude', model: 'claude-sonnet-5-5' }]),
      now: Date.parse('2027-03-22T00:00:00Z'),
    });
    expect(stale.lines.at(-1)).toStrictEqual({
      id: '12',
      name: 'prices age',
      level: 'WARN',
      detail: 'the price table was checked 91 days ago; check the vendor pages',
      fix: undefined,
      stops: false,
    });
    expect(stale.refusal).toBeUndefined();
    const fresh = priceCheck({
      ...input([{ harness: 'claude', model: 'claude-sonnet-5-5' }]),
      now: Date.parse('2027-01-20T00:00:00Z'),
    });
    expect(fresh.lines.map((line) => line.name)).toStrictEqual(['prices', 'token reports']);
  });

  it('[AD-CHK-41] an unreadable table adds no age line (exceptional)', () => {
    const broken = priceCheck({
      ...input([{ harness: 'claude', model: 'claude-sonnet-5-5' }], { broken: true }),
      now: Date.parse('2027-03-22T00:00:00Z'),
    });
    expect(broken.lines.map((line) => line.name)).toStrictEqual(['prices', 'token reports']);
  });
});
