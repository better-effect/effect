import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from '@rstest/core';
import { isRecord } from '../../../../lint/src/kit/ast.ts';
import { effectiveRules } from '../../../../lint/test/support/effective-rules.ts';

const ID = 'consistent-type-assertions';
const ESLINT_ID = `@typescript-eslint/${ID}`;
const NEVER = { assertionStyle: 'never' };
const REPO_ROOT = path.resolve(import.meta.dirname, '../../../../..');
const PACKAGE_ROOT = path.join(REPO_ROOT, 'packages/lint');
const OXLINT_PRESETS = path.join(PACKAGE_ROOT, 'presets/oxlint');
const OXLINTRC = '.oxlintrc.json';
const ASSERTED_FILES: readonly string[] = [
  'packages/core/src/a.ts',
  'packages/core/test/a.spec.ts',
  'tools/scripts/a.ts',
  'packages/kernel/src/a.ts',
  'tools/lint-fixtures/clean/a.ts',
  'packages/lint/test/fixtures/typed/a.ts',
];

const listOf = (value: unknown): readonly unknown[] => {
  if (!Array.isArray(value)) {
    return [];
  }
  const list: readonly unknown[] = value;
  return list;
};

const ruleNamesOf = (blocks: readonly unknown[]): readonly string[] =>
  blocks.flatMap((block) => {
    const rules = isRecord(block) ? block['rules'] : undefined;
    return isRecord(rules) ? Object.keys(rules) : [];
  });

const loadRootConfig = async (file: string): Promise<readonly unknown[]> => {
  const loaded: unknown = await import(pathToFileURL(path.join(REPO_ROOT, file)).href);
  return listOf(isRecord(loaded) ? loaded['default'] : undefined);
};

describe('[borrowed-type-assertions] the as ban is a catalogue row', () => {
  it('[CR-4] [regression] the generated oxlint config and the shipped oxlint presets hold no entry for the ban', () => {
    const oxlintFiles = [
      path.join(REPO_ROOT, OXLINTRC),
      ...readdirSync(OXLINT_PRESETS)
        .filter((name) => name.endsWith('.json'))
        .map((name) => path.join(OXLINT_PRESETS, name)),
    ];
    expect(oxlintFiles.length).toBeGreaterThan(1);
    for (const file of oxlintFiles) {
      expect(readFileSync(file, 'utf8'), file).not.toContain(ID);
    }
  });

  it('[CR-8] eslint.config.ts holds the ban once, at error with its option, after the generated repo blocks load', async () => {
    const blocks = await loadRootConfig('eslint.config.ts');
    expect(blocks.length).toBeGreaterThan(0);
    expect(ruleNamesOf(blocks).filter((name) => name.endsWith(ID))).toEqual([ESLINT_ID]);
    const entries = blocks.flatMap((block) => {
      const rules = isRecord(block) ? block['rules'] : undefined;
      return isRecord(rules) && rules[ESLINT_ID] !== undefined ? [rules[ESLINT_ID]] : [];
    });
    expect(entries).toEqual([['error', NEVER]]);
  });

  it('[CR-9] the ESLint host holds the ban at error with its option on a source file, a spec, a tool script, a kernel file and a clean fixture, and the oxlint host holds no entry', async () => {
    for (const file of ASSERTED_FILES) {
      expect((await effectiveRules('eslint', file))[ESLINT_ID], file).toEqual(['error', NEVER]);
      const oxlint = await effectiveRules('oxlint', file);
      expect(
        Object.keys(oxlint).filter((name) => name.endsWith(ID)),
        file,
      ).toEqual([]);
    }
  });
});
