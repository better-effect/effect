import { describe, expect, it } from '@rstest/core';
import { Linter } from 'eslint';
import unicorn from 'eslint-plugin-unicorn';
import tseslint from 'typescript-eslint';
import { isRecord } from '../src/kit/ast.ts';
import { configs } from '../src/presets.ts';
import { borrowed } from '../src/presets/borrowed.ts';
import type { BorrowedRule } from '../src/presets/borrowed.ts';
import { PRESET_NAMES } from './support/preset-rows.ts';
import { CLEAN_CODE, UNICORN_SAMPLES } from './support/unicorn-samples.ts';

const lists: Readonly<Record<string, readonly BorrowedRule[] | undefined>> = { ...borrowed };
const RULES = lists['unicorn'] ?? [];
const LEVELS: Linter.RulesRecord = Object.fromEntries(RULES.map((rule) => [rule.id, rule.level]));

function reportedIDs(code: string): readonly (string | null)[] {
  const linter = new Linter({ configType: 'flat' });
  const config: Linter.Config = {
    files: ['**/*.ts'],
    languageOptions: { parser: tseslint.parser },
    plugins: { unicorn },
    rules: LEVELS,
  };
  return linter.verify(code, config, { filename: 'a.ts' }).map((message) => message.ruleId);
}

describe('borrowed unicorn rules', () => {
  it('[UL-01] borrowed.unicorn holds the 21 rules, each once, at error, with a note', () => {
    expect(RULES.map(({ id, note }) => ({ id, note }))).toStrictEqual(
      UNICORN_SAMPLES.map(({ name, note }) => ({ id: `unicorn/${name}`, note })),
    );
    expect(new Set(RULES.map((rule) => rule.id)).size).toBe(21);
    for (const rule of RULES) {
      expect(rule.level, rule.id).toBe('error');
      expect(rule.options, rule.id).toStrictEqual([]);
      expect(rule.note, rule.id).toMatch(/^.{20,}: .+\.$/);
    }
  });

  it('[UL-02] each rule exists in the installed plugin and is not deprecated', () => {
    expect(RULES).toHaveLength(21);
    const installed: Readonly<Record<string, unknown>> = { ...unicorn.rules };
    for (const { id } of RULES) {
      const rule = installed[id.replace('unicorn/', '')];
      const meta = isRecord(rule) ? rule['meta'] : undefined;
      expect(isRecord(meta), id).toBe(true);
      expect(isRecord(meta) ? (meta['deprecated'] ?? false) : true, id).toBe(false);
    }
  });

  it('[UL-03] ESLint with the plugin registered once as unicorn reports each rule on its sample and nothing on clean code', () => {
    expect(RULES).toHaveLength(21);
    const silent = UNICORN_SAMPLES.filter(
      ({ name, code }) => !reportedIDs(code).includes(`unicorn/${name}`),
    );
    expect(silent).toStrictEqual([]);
    expect(reportedIDs(CLEAN_CODE)).toStrictEqual([]);
  });

  it('[UL-04] exceptional: ESLint without the plugin names unicorn when a config adds the list', () => {
    const linter = new Linter({ configType: 'flat' });
    expect(RULES).toHaveLength(21);
    expect(() => linter.verify('', { rules: LEVELS })).toThrow(/Could not find plugin "unicorn"/);
  });

  it('[UL-05][regression] no preset holds a unicorn rule, so a host without the plugin runs every preset', () => {
    for (const tier of PRESET_NAMES) {
      const ids = configs[tier].flatMap((entry) => Object.keys(entry.rules));
      expect(ids.length, tier).toBeGreaterThan(0);
      expect(
        ids.filter((id) => id.startsWith('unicorn/')),
        tier,
      ).toStrictEqual([]);
    }
  });
});
