import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { DEFAULT_LINT_PARTS } from '@better-effect/zf-model';
import { sampleConfig } from '@better-effect/zf-testkit';
import { decodeConfig } from '../src/cli-config.ts';
import { lintPartsIn } from '../src/cli-config-lint-parts.ts';

function partsOf(patch: Record<string, unknown>): unknown {
  const found = decodeConfig(JSON.stringify({ ...sampleConfig(), ...patch }));
  return found.kind === 'ok' ? found.value.lintParts : found.error.message;
}

function refused(...keys: readonly string[]): string {
  return `the config file has no valid ${keys.join(', ')}`;
}

describe('config key lintParts: unit tests generated from this BDD description: Given the text of a config file with or without the key lintParts, When the start decodes the config, Then a missing key gives no field and an empty section is off, so the parts of a lint gate run in a row (CFLP-01), the flag and the patterns are kept as written (CFLP-02), a wrong section, flag, list or pattern is refused by its name (CFLP-03), and the file of the repository runs the parts beside each other but not for a change of the website (CFLP-04)', () => {
  it('[CFLP-01] no key gives no field, and an empty section is off (valid)', () => {
    expect(partsOf({})).toBeUndefined();
    expect(partsOf({ lintParts: {} })).toStrictEqual(DEFAULT_LINT_PARTS);
    expect(DEFAULT_LINT_PARTS).toStrictEqual({ beside: false, alone: [] });
  });

  it('[CFLP-02] the flag and the patterns are kept as written (valid)', () => {
    const lintParts = { beside: true, alone: ['^apps/', 'x$'] };
    expect(partsOf({ lintParts })).toStrictEqual(lintParts);
    expect(partsOf({ lintParts: { beside: true } })).toStrictEqual({ beside: true, alone: [] });
  });

  it('[CFLP-03] a wrong section, flag, list or pattern is refused by its name (invalid)', () => {
    expect(partsOf({ lintParts: 3 })).toBe(refused('lintParts'));
    expect(partsOf({ lintParts: { beside: 'yes' } })).toBe(refused('lintParts.beside'));
    for (const alone of ['^apps/', null, [1], [''], ['(']]) {
      expect(partsOf({ lintParts: { alone } })).toBe(refused('lintParts.alone'));
    }
    const problems: string[] = [];
    expect(lintPartsIn({ lintParts: { beside: 1, alone: 1 } }, problems)).toStrictEqual({});
    expect(problems).toStrictEqual(['lintParts.beside', 'lintParts.alone']);
  });

  it('[CFLP-04] the config file of the repository runs the parts beside each other, and a change of the website keeps the row (exceptional)', () => {
    const file = path.resolve(import.meta.dirname, '../../../config/ze-factory.json');
    expect(lintPartsIn(JSON.parse(readFileSync(file, 'utf8')), [])).toStrictEqual({
      lintParts: { beside: true, alone: ['^apps/'] },
    });
  });
});
