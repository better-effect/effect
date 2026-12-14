import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, describe, expect, it } from '@rstest/core';
import { CATALOGUE, messagesOf, presetMembers, rowOf } from '../src/catalogue.ts';
import type { CatalogueRow, PresetName } from '../src/catalogue/row-types.ts';
import { generateCatalogue, ruleFoldersWithRow } from '../src/catalogue/generate.ts';
import { ALL_ROWS as LEGACY_ROWS } from '../src/catalogue/rows.ts';
import { defineRow } from '../src/internal/index.ts';

const PACKAGE_ROOT = path.resolve(import.meta.dirname, '..');
const REPO_ROOT = path.resolve(PACKAGE_ROOT, '../..');
const RULES_DIR = path.join(PACKAGE_ROOT, 'src/rules');
const GENERATED_FILE = path.join(PACKAGE_ROOT, 'src/catalogue/generated.ts');
const DEFINE_ROW_URL = pathToFileURL(path.join(PACKAGE_ROOT, 'src/internal/define-row.ts')).href;
const GEN_COMMAND = 'pnpm --filter @better-effect/lint gen:catalogue';
const PRESET_NAMES: readonly PresetName[] = [
  'recommended',
  'recommended-type-checked',
  'strict',
  'strict-type-checked',
  'migrate-from-effect',
  'adopt',
];

const scratchRoots: string[] = [];

afterAll(() => {
  for (const root of scratchRoots) {
    rmSync(root, { recursive: true, force: true });
  }
});

const fixtureRow = (id: string): CatalogueRow => ({
  id,
  kind: 'enforce',
  goal: 'a fixture row for the generator spec',
  severity: 'error',
  needs: 'syntax',
  fix: 'none',
  engine: 'L1',
  presets: ['strict'],
  host: ['eslint', 'oxlint'],
  internal: [],
  messages: { bad: { what: 'a fixture finding', fix: 'change the fixture' } },
  status: 'built',
  docRow: id,
});

const rowSource = (id: string): string =>
  `import { defineRow } from '${DEFINE_ROW_URL}';\nexport const row = defineRow(${JSON.stringify(fixtureRow(id))});\n`;

const makeRoot = (folders: Readonly<Record<string, string | null>>): string => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'catalogue-define-row-'));
  scratchRoots.push(root);
  for (const [folder, source] of Object.entries(folders)) {
    mkdirSync(path.join(root, folder));
    writeFileSync(
      path.join(root, folder, source === null ? 'notes.md' : 'row.ts'),
      source ?? 'no row\n',
    );
  }
  writeFileSync(path.join(root, 'index.ts'), 'export {};\n');
  return root;
};

const foldersHoldingRow = (rulesDir: string): readonly string[] =>
  readdirSync(rulesDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(path.join(rulesDir, entry.name, 'row.ts')))
    .map((entry) => entry.name)
    .toSorted();

const sourceOf = (line: string): string => readFileSync(path.join(REPO_ROOT, line), 'utf8');

describe('[catalogue-define-row][DL-427] a rule folder holds a typed row and the catalogue index is generated from those rows', () => {
  it('[CDR-01] defineRow returns the very object it receives', () => {
    const input = fixtureRow('alpha-rule');
    expect(defineRow(input)).toBe(input);
  });

  it('[CDR-02] defineRow keeps the literal types of the fields it receives', () => {
    const defined = defineRow({
      ...fixtureRow('alpha-rule'),
      id: 'alpha-rule',
      kind: 'enforce',
      severity: 'error',
      engine: 'L1+L3',
      presets: ['strict', 'strict-type-checked'],
    });
    const id: 'alpha-rule' = defined.id;
    const kind: 'enforce' = defined.kind;
    const severity: 'error' = defined.severity;
    const engine: 'L1+L3' = defined.engine;
    const presets: readonly ['strict', 'strict-type-checked'] = defined.presets;
    expect([id, kind, severity, engine, presets]).toStrictEqual([
      'alpha-rule',
      'enforce',
      'error',
      'L1+L3',
      ['strict', 'strict-type-checked'],
    ]);
  });

  it('[CDR-03] the generated text imports each supplied folder row after the legacy rows, folders in name order', async () => {
    const root = makeRoot({
      'beta-rule': rowSource('beta-rule'),
      'alpha-rule': rowSource('alpha-rule'),
    });
    const text = await generateCatalogue({ root, ruleFolders: ['beta-rule', 'alpha-rule'] });
    expect(text).toMatch(
      /import \{ row as alphaRuleRow \} from '\.\.\/rules\/alpha-rule\/row\.ts'/,
    );
    expect(text).toMatch(/import \{ row as betaRuleRow \} from '\.\.\/rules\/beta-rule\/row\.ts'/);
    expect(text.indexOf('alphaRuleRow }')).toBeLessThan(text.indexOf('betaRuleRow }'));
    expect(text).toMatch(/import \{ ALL_ROWS as LEGACY_ROWS \} from '\.\/rows\.ts'/);
    expect(text).toMatch(
      /deepFreeze<readonly CatalogueRow\[\]>\(\[\s*\.\.\.LEGACY_ROWS,\s*alphaRuleRow,\s*betaRuleRow,?\s*\]\)/,
    );
    expect(text.endsWith('\n')).toBe(true);
    expect(text.endsWith('\n\n')).toBe(false);
    expect(text).not.toContain('@better-effect/kernel');
  });

  it('[CDR-04] the generated text deep-freezes the whole list and types it as a readonly list of catalogue rows', async () => {
    const root = makeRoot({ 'alpha-rule': rowSource('alpha-rule') });
    const text = await generateCatalogue({ root, ruleFolders: ['alpha-rule'] });
    expect(text).toMatch(/import \{ deepFreeze \} from '\.\/internal-settings\.ts'/);
    expect(text).toMatch(/import type \{ CatalogueRow \} from '\.\.\/catalogue\.ts'/);
    expect(text).toMatch(
      /export const ALL_ROWS: readonly CatalogueRow\[\] =\s*Object\.freeze\(deepFreeze<readonly CatalogueRow\[\]>\(\[/,
    );
  });

  it('[CDR-05] ruleFoldersWithRow returns the folders that hold a row.ts, sorted, and skips the others and plain files', () => {
    const root = makeRoot({
      'gamma-rule': rowSource('gamma-rule'),
      'delta-rule': null,
      'alpha-rule': rowSource('alpha-rule'),
    });
    expect(ruleFoldersWithRow(root)).toStrictEqual(['alpha-rule', 'gamma-rule']);
  });

  it('[CDR-06] ruleFoldersWithRow passes none of the folders of the repository that lack a row.ts', () => {
    expect(ruleFoldersWithRow(RULES_DIR)).toStrictEqual(foldersHoldingRow(RULES_DIR));
  });

  it('[CDR-07] with no folder supplied the generated text lists exactly the legacy rows', async () => {
    const text = await generateCatalogue({ root: RULES_DIR, ruleFolders: [] });
    expect(text).toMatch(/deepFreeze<readonly CatalogueRow\[\]>\(\[\s*\.\.\.LEGACY_ROWS,?\s*\]\)/);
    expect(text).not.toMatch(/import \{ row as /);
  });

  it('[CDR-08] a supplied folder without a row.ts rejects with a message that names the folder and says to add row.ts', async () => {
    const root = makeRoot({ 'alpha-rule': rowSource('alpha-rule'), 'gamma-rule': null });
    const options = { root, ruleFolders: ['alpha-rule', 'gamma-rule'] };
    await expect(generateCatalogue(options)).rejects.toThrow('gamma-rule');
    await expect(generateCatalogue(options)).rejects.toThrow('add row.ts');
  });

  it('[CDR-09] a supplied folder that is not on disk rejects with a message that names the folder', async () => {
    const root = makeRoot({ 'alpha-rule': rowSource('alpha-rule') });
    await expect(generateCatalogue({ root, ruleFolders: ['missing-rule'] })).rejects.toThrow(
      'missing-rule',
    );
  });

  it('[CDR-10] a folder without a row.ts that is not supplied is not checked', async () => {
    const root = makeRoot({ 'alpha-rule': rowSource('alpha-rule'), 'gamma-rule': null });
    const text = await generateCatalogue({ root, ruleFolders: ['alpha-rule'] });
    expect(text).toContain('alphaRuleRow');
    expect(text).not.toContain('gammaRuleRow');
  });

  it('[CDR-11] a row.ts whose id repeats a legacy id rejects with a message that names the id and both sources', async () => {
    const legacyId = LEGACY_ROWS[0]?.id ?? '';
    expect(legacyId).not.toBe('');
    const root = makeRoot({ 'alpha-rule': rowSource(legacyId) });
    const options = { root, ruleFolders: ['alpha-rule'] };
    await expect(generateCatalogue(options)).rejects.toThrow(legacyId);
    await expect(generateCatalogue(options)).rejects.toThrow('alpha-rule');
    await expect(generateCatalogue(options)).rejects.toThrow('rows.ts');
  });

  it('[CDR-12] a row.ts whose id repeats the id of another supplied folder rejects with a message that names the id and both folders', async () => {
    const root = makeRoot({
      'alpha-rule': rowSource('shared-rule'),
      'beta-rule': rowSource('shared-rule'),
    });
    const options = { root, ruleFolders: ['alpha-rule', 'beta-rule'] };
    await expect(generateCatalogue(options)).rejects.toThrow('shared-rule');
    await expect(generateCatalogue(options)).rejects.toThrow('alpha-rule');
    await expect(generateCatalogue(options)).rejects.toThrow('beta-rule');
  });

  it('[CDR-13] generated.ts is the output of generateCatalogue for the repository input, byte for byte', async () => {
    const fresh = await generateCatalogue({
      root: RULES_DIR,
      ruleFolders: ruleFoldersWithRow(RULES_DIR),
    });
    const onDisk = existsSync(GENERATED_FILE) ? readFileSync(GENERATED_FILE, 'utf8') : '';
    expect(onDisk === fresh, `generated.ts is stale: run ${GEN_COMMAND}`).toBe(true);
  });

  it('[CDR-14] .gitattributes ties generated.ts to its generator command and to this spec', () => {
    const rows = sourceOf('.gitattributes')
      .split('\n')
      .filter((line) => line.startsWith('packages/lint/src/catalogue/generated.ts '));
    expect(rows).toStrictEqual([
      'packages/lint/src/catalogue/generated.ts linguist-generated=true generator=script:packages/lint/package.json:gen:catalogue gate=spec:packages/lint/test/catalogue-define-row.spec.ts',
    ]);
  });

  it('[CDR-15] the lint package declares the gen:catalogue script', () => {
    const manifest: unknown = JSON.parse(
      readFileSync(path.join(PACKAGE_ROOT, 'package.json'), 'utf8'),
    );
    const scripts: unknown =
      typeof manifest === 'object' && manifest !== null ? Reflect.get(manifest, 'scripts') : {};
    const command: unknown =
      typeof scripts === 'object' && scripts !== null
        ? Reflect.get(scripts, 'gen:catalogue')
        : undefined;
    expect(command).toBe('node scripts/catalogue/gen-catalogue.ts');
  });

  it('[CDR-16] the catalogue lists the legacy rows in their order, then the rule-folder rows in folder-name order, and messagesOf, presets and the docs table read the legacy rows unchanged', () => {
    const folderIds = ruleFoldersWithRow(RULES_DIR);
    expect(CATALOGUE.map((row) => row.id)).toStrictEqual([
      ...LEGACY_ROWS.map((row) => row.id),
      ...folderIds,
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
        (row) => folderIds.includes(row.id) && inPreset(row),
      ).map((row) => row.id);
      expect(presetMembers(preset), preset).toStrictEqual([...legacyMembers, ...folderMembers]);
    }
    const page = sourceOf('docs/rules/lint-rules.md');
    for (const row of LEGACY_ROWS.filter((candidate) => candidate.status === 'built')) {
      expect(page, row.id).toContain(`## ${row.id}\n`);
    }
  });

  it('[CDR-17][regression] existing callers still find the same row objects and the same exports in the catalogue module', async () => {
    const catalogueModule: object = await import('../src/catalogue.ts');
    for (const legacy of LEGACY_ROWS) {
      expect(rowOf(legacy.id), legacy.id).toBe(legacy);
    }
    expect(Object.keys(catalogueModule).toSorted()).toStrictEqual([
      'AUTOFIX_SUFFIX',
      'CATALOGUE',
      'FIX_MESSAGE_MISSING',
      'checkFixMessages',
      'formatFinding',
      'messagesOf',
      'presetMembers',
      'rowOf',
    ]);
  });
});
