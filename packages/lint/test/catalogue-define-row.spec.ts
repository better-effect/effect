import { createHash } from 'node:crypto';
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
import { rowOf } from '../src/catalogue.ts';
import type { CatalogueRow } from '../src/catalogue/row-types.ts';
import { generateCatalogue, ruleFoldersWithRow } from '../src/catalogue/generate.ts';
import { ALL_ROWS as LEGACY_ROWS } from '../src/catalogue/rows.ts';
import { defineRow } from '../src/internal/index.ts';
import { renderOxlintPreset } from '../src/presets.ts';

const PACKAGE_ROOT = path.resolve(import.meta.dirname, '..');
const RULES_DIR = path.join(PACKAGE_ROOT, 'src/rules');
const GENERATED_FILE = path.join(PACKAGE_ROOT, 'src/catalogue/generated.ts');
const DEFINE_ROW_URL = pathToFileURL(path.join(PACKAGE_ROOT, 'src/internal/define-row.ts')).href;
const GEN_COMMAND = 'pnpm --filter @better-effect/lint gen:catalogue';
const ROWS_FILE = path.join(PACKAGE_ROOT, 'src/catalogue/rows.ts');
const ROWS_DIR = path.join(PACKAGE_ROOT, 'src/catalogue/rows');
const scratchRoots: string[] = [];

const ROW_DIGESTS: Readonly<Record<string, string>> = {
  'airlock-at-edges': 'a3c6349b65246cd4c3f668b9c1dc82ee50b0bf43da1e9770e4ef22d91eaf227f',
  'bound-hard-deadlines': '090263086d269b01504bf808e7ca4aa736da1004d169a7ee303a13efa3435647',
  'check-signal-in-loops': 'd483433d1d78040910b0796980d13bcd06b36c1e7cd2dd6202f24118bca16a50',
  'core-mcwa-only': 'ad9e5484a37ffa2c24172a2b24c9a62a51b24f4ab686d27d57800b702f5cdf8c',
  'explicit-return-type': 'fc0f55b292eadc46da93c6bed2af7b4066651c00c512677b577360fc6f10cb11',
  'explicit-scope-exit': 'b96a5de4153ed42f9ff24a1c60f018031295d8b8e00a7bf797c0c70221c611f1',
  'forward-signal': '36d63b3f387ef4dc02d27cc213ce2ea6c523b2824628f8d863107e6cc26fd804',
  'kernel-boundary': 'e0f83f7fcee0f52c56aa88fdfad345a669302ad3915369792d5dcd254fd5bfd7',
  'max-wrapper-depth': 'e274c88e52fbaef7c0bd11867c8bcf2c60fe7ed4f209a7e5cfd0e825779f9b82',
  'name-your-ops': '8c8ffaacb7e02e58906512dcbdfca3d0e3e8890978d1efe321ae04dc15f251e1',
  'no-ambient-clock': 'f52408f2b753442edefedd7d17546e32a05bee4d905ee8949c7d0e52b5d771ca',
  'no-ambient-deps': 'ff4c0e9613fcc4812022e5593bb70b0ed2ea89d955116c978214d498b8fe077d',
  'no-catch-all-in-op': 'e65937289d222ba0b298067aded15439d8b13d521ea6e002733abc6bdffbbda2',
  'no-comments': 'e377afbe2d1fe3b46fbe434b4bb32d2f1f70aea207f092ce959ece944a234934',
  'no-detached-work': 'cb274181415aec6eadcad843cab84a2091313a289fbc3fe6d58bb6dae031a0fd',
  'no-duplicate-error-name': '0d4c4a6a62112c9047bbd2509ced03c6a65f43e328dfcaf04b97f02f0a07eb41',
  'no-duration-string': '1fbafaa3b4069a2eb17b70aff0a2922a53e46ede1fc5f4bdf16b0b4044c504f9',
  'no-dynamic-span-name': '3b00533190e93868a9edcf9df306054b7442894f85d5df8ed28155eb537eb4ee',
  'no-effect-data-shape': '636754d6ebdfe96aa285e1fbea29bd232e4947709672c5506b0918dfb09090b8',
  'no-effect-import': '176e8b326c4cb87bdc124b65b1f3f20c1ac17955fc6670d5a55daa5663103b36',
};
const MOVED_IDS = Object.keys(ROW_DIGESTS);
const BORROWED_KEYS = {
  recommended: [
    'no-empty',
    'no-eval',
    'no-new-func',
    'no-unsafe-finally',
    'no-async-promise-executor',
    'complexity',
    'max-depth',
    'max-lines-per-function',
    'typescript/no-namespace',
    'typescript/consistent-type-imports',
  ],
  'migrate-from-effect': ['no-empty', 'typescript/consistent-type-imports'],
} as const;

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
    expect(text).toMatch(/import \{ deepFreeze \} from '\.\/freeze\.ts'/);
    expect(text).toMatch(/import type \{ CatalogueRow \} from '\.\/row-types\.ts'/);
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

  it('[CDR-18] each moved rule from airlock-at-edges to no-effect-import has a row.ts in its folder', () => {
    const folders = new Set(ruleFoldersWithRow(RULES_DIR));
    expect(MOVED_IDS).toHaveLength(20);
    expect(MOVED_IDS.filter((id) => !folders.has(id))).toStrictEqual([]);
  });

  it('[CDR-19] no shared row file names a moved rule id', () => {
    const shared = [
      ROWS_FILE,
      ...readdirSync(ROWS_DIR, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => path.join(entry.parentPath, entry.name)),
    ];
    expect(shared).toContain(path.join(ROWS_DIR, 'factory.ts'));
    const found = shared.flatMap((file) => {
      const text = readFileSync(file, 'utf8');
      return MOVED_IDS.filter((id) => text.includes(id)).map(
        (id) => `${path.relative(PACKAGE_ROOT, file)}: ${id}`,
      );
    });
    expect(found).toStrictEqual([]);
  });

  it('[CDR-20][regression] each moved row keeps every field and the order of its messages', () => {
    for (const [id, digest] of Object.entries(ROW_DIGESTS)) {
      const fields = Object.entries(rowOf(id) ?? {}).toSorted(([left], [right]) =>
        left < right ? -1 : 1,
      );
      expect(createHash('sha256').update(JSON.stringify(fields)).digest('hex'), id).toBe(digest);
    }
  });

  it('[CDR-21] the rendered oxlint presets list the plugin rules sorted by id, then the borrowed rules in their order', () => {
    for (const name of ['recommended', 'migrate-from-effect'] as const) {
      const parsed: unknown = JSON.parse(renderOxlintPreset(name));
      const rules: unknown = Reflect.get(Object(parsed), 'rules');
      const keys = typeof rules === 'object' && rules !== null ? Object.keys(rules) : [];
      const own = keys.filter((id) => id.startsWith('@better-effect/'));
      expect(own.length, name).toBeGreaterThan(0);
      expect(keys, name).toStrictEqual([...own.toSorted(), ...BORROWED_KEYS[name]]);
    }
  });
});
