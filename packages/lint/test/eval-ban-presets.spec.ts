import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { Linter } from 'eslint';
import tseslint from 'typescript-eslint';
import { rowOf } from '../src/catalogue.ts';
import { isRecord } from '../src/kit/ast.ts';
import {
  borrowed,
  configs,
  plugin,
  presets,
  renderOxlintPreset,
  repoConfigs,
} from '../src/presets.ts';
import type { FlatConfigEntry } from '../src/presets.ts';

const EVAL_RULES = ['no-eval', 'no-new-func'] as const;
const PRESET_KEYS = ['recommended', 'strict', 'migrate-from-effect', 'typed', 'internal'] as const;
const PACKAGE_ROOT = path.resolve(import.meta.dirname, '..');
const MIGRATE_OXLINT_ENTRIES = 68;
const ROW_SHAPE = {
  kind: 'borrowed',
  status: 'built',
  severity: 'error',
  needs: 'syntax',
  fix: 'none',
  engine: 'L1',
  docRow: 'lint-and-tooling-plan §4.2',
};

const EVAL = 'export const run = (source: string): unknown => eval(source);\n';
const NEW_FUNC = "export const build = (body: string): unknown => new Function('input', body);\n";
const BARE_FUNC = 'export const build = (body: string): unknown => Function(body);\n';
const PASSED = 'export const later = (task: () => void): number => setTimeout(task, 10);\n';

/** Rule map of the first entry of a flat config; empty when there is none. */
function rulesOf(entries: readonly FlatConfigEntry[]): Readonly<Record<string, unknown>> {
  return { ...entries[0]?.rules };
}

/** Rule map of an oxlint preset text. */
function oxlintRulesOf(text: string): Readonly<Record<string, unknown>> {
  const parsed: unknown = JSON.parse(text);
  const found = isRecord(parsed) ? parsed['rules'] : undefined;
  return isRecord(found) ? found : {};
}

function shippedPreset(file: 'recommended' | 'migrate-from-effect'): string {
  return readFileSync(path.join(PACKAGE_ROOT, 'presets', 'oxlint', `${file}.json`), 'utf8');
}

/** Rule ids ESLint reports for a snippet when only the eval entries of a preset are switched on. */
function reportedIds(name: 'recommended' | 'strict', code: string): readonly (string | null)[] {
  const entries = rulesOf(configs[name]);
  const picked: Linter.RulesRecord = {};
  for (const id of EVAL_RULES) {
    const entry = entries[id];
    if (entry === 'error' || entry === 'warn') picked[id] = entry;
  }
  const linter = new Linter({ cwd: process.cwd() });
  const config: Linter.Config[] = [
    { files: ['**/*.ts'], languageOptions: { parser: tseslint.parser }, rules: picked },
  ];
  return linter
    .verify(code, config, { filename: 'src/sample.ts' })
    .map((message) => message.ruleId ?? message.message);
}

/** The one message of a borrowed row says what is wrong and how to fix it, without a full stop. */
function expectOurMessage(id: string): void {
  const messages = rowOf(id)?.messages ?? {};
  expect(Object.keys(messages), id).toStrictEqual(['found']);
  const what = messages['found']?.what ?? '';
  const fix = messages['found']?.fix ?? '';
  expect(what, id).toMatch(/string/i);
  expect(what, id).toMatch(/code/i);
  expect(fix, id).toMatch(/pass/i);
  expect(fix, id).toMatch(/function/i);
  for (const sentence of [what, fix]) expect(sentence.trimEnd().endsWith('.'), id).toBe(false);
}

describe('borrowed no-eval and no-new-func', () => {
  // @B-EV-01 @QG-02 @DL-85
  it('[EV-01] the two borrowed rows exist and stay config only', () => {
    for (const id of EVAL_RULES) {
      const row = rowOf(id);
      expect(row, id).toMatchObject(ROW_SHAPE);
      expect(row?.presets, id).toStrictEqual(['recommended', 'strict']);
      expectOurMessage(id);
    }
    for (const name of PRESET_KEYS)
      for (const id of EVAL_RULES)
        expect(Object.keys(presets[name]), name).not.toContain(`@better-effect/${id}`);
    for (const id of EVAL_RULES) expect(Object.keys(plugin.rules)).not.toContain(id);
  });

  // @B-EV-02 @QG-02 @DL-85
  it('[EV-02] the borrowed list carries both rules with our note', () => {
    for (const id of EVAL_RULES) {
      const entry = borrowed.recommended.find((rule) => rule.id === id);
      expect(entry?.level, id).toBe('error');
      expect(entry?.options, id).toStrictEqual([]);
      expect(entry?.note, id).toMatch(/pass/i);
      expect(entry?.note, id).toMatch(/function/i);
      expect(
        borrowed.repo.some((rule) => rule.id === id),
        id,
      ).toBe(false);
      expect(
        borrowed.typed.some((rule) => rule.id === id),
        id,
      ).toBe(false);
    }
  });

  // @B-EV-03 @QG-02
  it('[EV-03] only recommended, strict and internal switch them on', () => {
    const on = [
      ['recommended', configs.recommended],
      ['strict', configs.strict],
      ['internal', repoConfigs.internal],
    ] as const;
    for (const [name, entries] of on)
      for (const id of EVAL_RULES) expect(rulesOf(entries)[id], `${name}: ${id}`).toBe('error');
    for (const name of ['migrate-from-effect', 'typed'] as const)
      for (const id of EVAL_RULES)
        expect(Object.keys(rulesOf(configs[name])), name).not.toContain(id);
  });

  // @B-EV-04 @QG-02
  it('[EV-04] only the recommended oxlint preset switches them on', () => {
    for (const text of [renderOxlintPreset('recommended'), shippedPreset('recommended')])
      for (const id of EVAL_RULES) expect(oxlintRulesOf(text)[id], id).toBe('error');
    for (const text of [
      renderOxlintPreset('migrate-from-effect'),
      shippedPreset('migrate-from-effect'),
    ])
      for (const id of EVAL_RULES) expect(Object.keys(oxlintRulesOf(text))).not.toContain(id);
    expect(Object.keys(oxlintRulesOf(shippedPreset('migrate-from-effect')))).toHaveLength(
      MIGRATE_OXLINT_ENTRIES,
    );
    for (const name of ['recommended', 'migrate-from-effect'] as const)
      expect(shippedPreset(name), name).toBe(renderOxlintPreset(name));
  });

  // @B-EV-05 @QG-02
  it('[EV-05] string evaluation is reported under recommended and strict, a passed function is not', () => {
    for (const name of ['recommended', 'strict'] as const) {
      expect(reportedIds(name, EVAL), name).toStrictEqual(['no-eval']);
      expect(reportedIds(name, NEW_FUNC), name).toStrictEqual(['no-new-func']);
      expect(reportedIds(name, BARE_FUNC), name).toStrictEqual(['no-new-func']);
      expect(reportedIds(name, PASSED), name).toStrictEqual([]);
    }
  });
});
