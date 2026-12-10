import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { Linter } from 'eslint';
import type { ESLint } from 'eslint';
import { CATALOGUE, rowOf } from '../src/catalogue.ts';
import { borrowed, configs, plugin, presets, renderOxlintPreset } from '../src/presets.ts';
import { isRecord } from '../src/kit/ast.ts';
import type { FlatConfigEntry } from '../src/presets.ts';
import { HOST_NAMES, effectiveRules } from './support/effective-rules.ts';
import type { HostName } from './support/effective-rules.ts';

const isEslintPlugin = (value: unknown): value is ESLint.Plugin => isRecord(value);

const pluginsOf = (value: unknown): Record<string, ESLint.Plugin> =>
  isEslintPlugin(value) ? { '@better-effect': value } : {};

const PRESET_KEYS: readonly string[] = [
  'recommended',
  'recommended-type-checked',
  'strict',
  'strict-type-checked',
  'migrate-from-effect',
  'adopt',
];
const presetMap: Readonly<Record<string, Readonly<Record<string, unknown>> | undefined>> = presets;
const configMap: Readonly<Record<string, readonly FlatConfigEntry[] | undefined>> = configs;
const SOURCE_ROOT = path.resolve(import.meta.dirname, '../src');
const REMOVAL_NAMES = [
  'RULE_REMOVALS',
  'RuleRemoval',
  'removedRule',
  'REMOVED_RULE_MESSAGE_ID',
] as const;

function oxlintRulesOf(
  name: 'recommended' | 'migrate-from-effect',
): Readonly<Record<string, unknown>> {
  const parsed: unknown = JSON.parse(renderOxlintPreset(name));
  const rulesOf = isRecord(parsed) ? parsed['rules'] : undefined;
  return isRecord(rulesOf) ? rulesOf : {};
}

describe('DL-85 catalogue', () => {
  it('[DL-85] the enforce row no-empty-catch is gone and a borrowed row no-empty replaces it', () => {
    expect(CATALOGUE.some((row) => row.id === 'no-empty-catch')).toBe(false);
    const row = rowOf('no-empty');
    expect(row?.kind).toBe('borrowed');
    expect(row?.status).toBe('built');
    expect(row?.severity).toBe('error');
    expect(row?.needs).toBe('syntax');
    expect(row?.fix).toBe('none');
    expect(row?.engine).toBe('L1');
    expect(row?.renamedFrom).toBe('no-empty-catch');
  });

  it('[DL-85] the fix note is ours: a what about the catch block and a how naming recover by name and rethrow', () => {
    const found = rowOf('no-empty')?.messages['found'];
    expect(Object.keys(rowOf('no-empty')?.messages ?? {})).toStrictEqual(['found']);
    expect(found?.what).toContain('`catch`');
    expect(found?.what.trimEnd().endsWith('.')).toBe(false);
    expect(found?.fix).toContain('`recover`');
    expect(found?.fix).toContain('`name`');
    expect(found?.fix).toMatch(/rethrow/i);
  });
});

describe('DL-85 borrowed list', () => {
  it('[DL-85] borrowed.recommended holds core no-empty at error with allowEmptyCatch false and a note', () => {
    const entry = borrowed.recommended.find((rule) => rule.id === 'no-empty');
    expect(entry?.level).toBe('error');
    expect(entry?.options).toStrictEqual([{ allowEmptyCatch: false }]);
    expect(entry?.note).toContain('`recover`');
    expect(borrowed.typed.some((rule) => rule.id === 'no-empty')).toBe(false);
  });
});

describe('DL-85 presets', () => {
  it('[DL-85] no generated preset names the old rule or the borrowed one', () => {
    for (const name of PRESET_KEYS) {
      expect(Object.keys(presetMap[name] ?? {}), name).not.toContain(
        '@better-effect/no-empty-catch',
      );
      expect(Object.keys(presetMap[name] ?? {}), name).not.toContain('@better-effect/no-empty');
    }
  });

  it('[DL-85] the flat configs and the oxlint presets switch the core rule on', () => {
    const expected = ['error', { allowEmptyCatch: false }];
    for (const name of ['recommended', 'strict', 'migrate-from-effect'] as const) {
      expect(configs[name][0]?.rules['no-empty'], name).toStrictEqual(expected);
    }
    for (const name of ['recommended', 'migrate-from-effect'] as const) {
      expect(oxlintRulesOf(name)['no-empty'], name).toStrictEqual(expected);
    }
    for (const name of ['recommended-type-checked', 'strict-type-checked']) {
      expect((configMap[name] ?? [])[0]?.rules['no-empty'], name).toEqual(expected);
    }
  });

  it('[DL-85] the ESLint root config only switches the core rule on for source files', async () => {
    const expected: Readonly<Record<HostName, unknown>> = {
      eslint: ['error', { allowEmptyCatch: false }],
      oxlint: undefined,
    };
    for (const host of HOST_NAMES) {
      const found = await effectiveRules(host, 'packages/core/src/index.ts');
      expect({ host, entry: found['no-empty'] }).toStrictEqual({ host, entry: expected[host] });
    }
  });

  it('[DL-85] the shipped oxlint preset files do not name the old rule', () => {
    for (const file of ['recommended.json', 'migrate-from-effect.json']) {
      const text = readFileSync(
        path.join(import.meta.dirname, '..', 'presets', 'oxlint', file),
        'utf8',
      );
      expect(text, file).not.toContain('no-empty-catch');
    }
  });
});

describe('Q23 no stand-in for the removed rule', () => {
  it('[Q23-01] the old rule id is not registered', () => {
    expect(Object.keys(plugin.rules)).not.toContain('no-empty-catch');
  });

  it('[Q23-02] no source file keeps the removal table or its builder', () => {
    const files = readdirSync(SOURCE_ROOT, { recursive: true, encoding: 'utf8' }).filter((file) =>
      file.endsWith('.ts'),
    );
    expect(files).toContain('presets.ts');
    const holders = files.filter((file) => {
      const text = readFileSync(path.join(SOURCE_ROOT, file), 'utf8');
      return REMOVAL_NAMES.some((name) => text.includes(name));
    });
    expect(holders).toStrictEqual([]);
    expect(existsSync(path.join(SOURCE_ROOT, 'kit', 'removed-rule.ts'))).toBe(false);
  });

  it('[Q23-03] exceptional: a config that names the old id finds no rule', () => {
    const linter = new Linter({ cwd: process.cwd() });
    const config: Linter.Config[] = [
      {
        plugins: pluginsOf(plugin),
        rules: { '@better-effect/no-empty-catch': 'error' },
      },
    ];
    expect(() => linter.verify('export const a = 1;', config)).toThrow(
      /Could not find "no-empty-catch"/,
    );
  });
});
