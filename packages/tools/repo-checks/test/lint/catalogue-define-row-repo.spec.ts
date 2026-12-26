import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { CATALOGUE, messagesOf, presetMembers } from '../../../../lint/src/catalogue.ts';
import type { CatalogueRow, PresetName } from '../../../../lint/src/catalogue/row-types.ts';
import { ruleFoldersWithRow } from '../../../../lint/src/catalogue/generate.ts';
import { ALL_ROWS as LEGACY_ROWS } from '../../../../lint/src/catalogue/rows.ts';
import { compatTable } from '../../../../lint/src/compat/table.ts';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../../../..');
const RULES_DIR = path.join(REPO_ROOT, 'packages/lint/src/rules');
const PRESET_NAMES: readonly PresetName[] = [
  'recommended',
  'recommended-type-checked',
  'strict',
  'strict-type-checked',
  'migrate-from-effect',
  'adopt',
];

const sourceOf = (line: string): string => readFileSync(path.join(REPO_ROOT, line), 'utf8');

describe('[catalogue-define-row][DL-427] a rule folder holds a typed row and the catalogue index is generated from those rows', () => {
  it('[CDR-14] .gitattributes ties generated.ts to its generator command and to this spec', () => {
    const rows = sourceOf('.gitattributes')
      .split('\n')
      .filter((line) => line.startsWith('packages/lint/src/catalogue/generated.ts '));
    expect(rows).toStrictEqual([
      'packages/lint/src/catalogue/generated.ts linguist-generated=true generator=script:packages/lint/package.json:gen:catalogue gate=spec:packages/lint/test/catalogue-define-row.spec.ts',
    ]);
  });

  it('[CDR-16] the catalogue lists the legacy rows in their order, then the rule-folder rows in folder-name order, then the compat rows in table order, and messagesOf, presets and the docs table read the legacy rows unchanged', () => {
    const folderNames = ruleFoldersWithRow(RULES_DIR);
    const compatIDs = compatTable().map((piece) => piece.ruleId);
    expect(CATALOGUE.map((row) => row.id)).toStrictEqual([
      ...LEGACY_ROWS.map((row) => row.id),
      ...folderNames,
      ...compatIDs,
    ]);
    for (const legacy of LEGACY_ROWS) {
      const expected = Object.fromEntries(
        Object.entries(legacy.messages).map(([key, message]) => [
          key,
          `${message.what}. Fix: ${message.fix}`,
        ]),
      );
      expect(messagesOf(legacy.id), legacy.id).toStrictEqual(expected);
    }
    for (const preset of PRESET_NAMES) {
      const inPreset = (row: CatalogueRow): boolean =>
        row.status === 'built' && row.kind !== 'borrowed' && row.presets.includes(preset);
      const legacyMembers = LEGACY_ROWS.filter(inPreset).map((row) => row.id);
      const folderMembers = CATALOGUE.filter(
        (row) => folderNames.includes(row.id) && inPreset(row),
      ).map((row) => row.id);
      expect(presetMembers(preset), preset).toStrictEqual([
        ...legacyMembers,
        ...folderMembers,
        ...(preset === 'migrate-from-effect' ? compatIDs : []),
      ]);
    }
    const page = sourceOf('docs/rules/lint-rules.md');
    for (const row of LEGACY_ROWS.filter((candidate) => candidate.status === 'built')) {
      expect(page, row.id).toContain(`## ${row.id}\n`);
    }
  });
});
