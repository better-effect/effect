import { readFileSync } from 'node:fs';
import { describe, expect, it } from '@rstest/core';
import { Linter } from 'eslint';
import tseslint from 'typescript-eslint';
import { isRecord } from '../src/kit/ast.ts';
import { OXLINT_PRESET_FILES, configs, renderOxlintPreset } from '../src/presets.ts';

const ENTRY = '../src/internal/index.ts';
const LISTED: readonly string[] = ['db', 'deps', 'ms', 'op'];

const isLinterConfig = (value: unknown): value is Linter.Config => isRecord(value);

async function loadRule(): Promise<Readonly<Record<string, unknown>>> {
  const loaded: unknown = await import(ENTRY);
  const rule = isRecord(loaded) ? loaded['NAME_LENGTH_RULE'] : undefined;
  return isRecord(rule) ? rule : {};
}

function firstOption(rule: Readonly<Record<string, unknown>>): Readonly<Record<string, unknown>> {
  const options: readonly unknown[] = Array.isArray(rule['options']) ? rule['options'] : [];
  return isRecord(options[0]) ? options[0] : {};
}

describe('the name length rule', () => {
  it('[NLR-01] the entry exports the frozen rule with the reviewed names', async () => {
    const rule = await loadRule();
    expect(rule).toStrictEqual({
      id: 'id-length',
      level: 'error',
      options: [{ min: 2, exceptions: LISTED, properties: 'never' }],
      note: 'Give the name a whole word that says its role, as in `scope(async (group) => ...)` in place of `scope(async (s) => ...)`.',
    });
    const option = firstOption(rule);
    for (const level of [rule, rule['options'], option, option['exceptions']]) {
      expect(Object.isFrozen(level)).toBe(true);
    }
  });

  it('[NLR-02] a higher minimum reports an unlisted name and no listed name', async () => {
    const option = { ...firstOption(await loadRule()), min: 5 };
    const config: unknown = {
      files: ['**/*.ts'],
      languageOptions: { parser: tseslint.parser },
      rules: { 'id-length': ['error', option] },
    };
    const source =
      'export function measure(abc: number, db: number, deps: number, ms: number, op: number) {}\n';
    const linter = new Linter({ configType: 'flat' });
    const found = linter.verify(source, [config].filter(isLinterConfig), { filename: 'sample.ts' });
    expect(found.map((message) => message.message)).toStrictEqual([
      "Identifier name 'abc' is too short (< 5).",
    ]);
  });

  it('[NLR-03] [regression] no preset and no oxlint file names the rule', () => {
    const texts: readonly (readonly [string, string])[] = [
      ...Object.entries(configs).map(
        ([name, entries]) =>
          [`config ${name}`, JSON.stringify(entries.map(({ rules }) => rules))] as const,
      ),
      ...OXLINT_PRESET_FILES.map((name) => [`render ${name}`, renderOxlintPreset(name)] as const),
      ...OXLINT_PRESET_FILES.map(
        (name) =>
          [
            `file ${name}`,
            readFileSync(new URL(`../presets/oxlint/${name}.json`, import.meta.url), 'utf8'),
          ] as const,
      ),
    ];
    const without = (part: string): readonly string[] =>
      texts.filter(([, text]) => !text.includes(part)).map(([name]) => name);
    expect(texts.map(([name]) => name)).toContain('file recommended');
    expect(without('better-effect/')).toStrictEqual([]);
    expect(without('id-length')).toStrictEqual(texts.map(([name]) => name));
  });
});
