import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { parseBundle } from '../render-export-migration.ts';
import { buildLinks } from '../api-map-links.ts';
import {
  buildReport,
  generate,
  loadMigration,
  refsOf,
  renderPackage,
  renderUpgrade,
} from '../api-map.ts';
import { messageOf, valueOf } from '@better-effect/tools-test-support/api-map-results';

let root = '';
const write = (file: string, content: string): string => {
  const full = path.join(root, file);
  mkdirSync(path.dirname(full), { recursive: true });
  writeFileSync(full, content);
  return full;
};
const SPECS = 'docs/specs/api-sources';

function workspace(tracking?: string): void {
  write(
    `${SPECS}/alpha.d.ts`,
    'export declare function run(): void;\nexport type Mode = "a";\nexport declare const gone: number;\n',
  );
  write(`${SPECS}/beta.d.ts`, 'export interface Cfg {}\n');
  write(
    'packages/alpha/package.json',
    JSON.stringify({ name: '@x/alpha', exports: { '.': './src/index.ts' } }),
  );
  write(
    'packages/alpha/src/index.ts',
    'export function run(): void {}\nexport const Mode = 1;\nexport const added = 2;\n',
  );
  write('packages/other/package.json', JSON.stringify({ name: '@x/other', exports: {} }));
  if (tracking !== undefined) {
    write('docs/api-map/tracking.json', tracking);
  }
}
const beta = { key: 'beta', spec: 'beta.d.ts' };
const map = [{ key: 'alpha', spec: 'alpha.d.ts', pkg: '@x/alpha', subpath: '.' }, beta];

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'api-map-'));
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

const row = (key: string, target: string, introduces: string[], outcome = 'inferred') => ({
  key,
  target,
  replacement: `uses ${introduces.join(' ')}`,
  introduces,
  outcome,
  confidence: 'high',
  fix: 'auto',
  group: 'MG-01',
  anchor: 'retry',
  deviations: ['DV-01'],
  decisions: ['D-01'],
});
const migration = {
  upgrade: [
    row('Effect.run', '@x/alpha', ['run']),
    row('Effect.ghost', '@x/alpha', ['ghost'], 'defaulted'),
    row('Duration.millis', 'platform', [], 'exact'),
  ],
  adopt: { rules: [] },
  docs: [],
  links: new Map(),
};

describe('upgrade from Effect', () => {
  it('[AM-13] export tables get a From Effect column and the package page an upgrade section', async () => {
    workspace();
    const alpha = valueOf(await generate(root, map, migration)).get('alpha.md') ?? '';
    expect(alpha).toContain('| Export | Kind | Spec | On main | From Effect | Issues |');
    expect(alpha).toMatch(/\| run \| function \|.*`Effect\.run`/);
    expect(alpha).toContain('## Upgrade from Effect');
    expect(alpha).toContain('2 Effect APIs are rewritten into this package');
    expect(alpha).toContain('[retry](../migration/effect-to-better-effect.md#retry)');
    expect(alpha).not.toContain('Duration.millis');
  });

  it('[AM-13] more than four Effect APIs for one export are cut with a count', async () => {
    const many = Array.from({ length: 6 }, (_, i) =>
      row(`Effect.f${String(i)}`, '@x/alpha', ['run']),
    );
    workspace();
    const alpha =
      valueOf(await generate(root, map, { ...migration, upgrade: many })).get('alpha.md') ?? '';
    expect(alpha).toContain('2 more');
  });

  it('[AM-13] upgrade.md has one table per target; the README reports unlisted names and adopt', async () => {
    workspace();
    const out = valueOf(await generate(root, map, migration));
    const upgrade = out.get('upgrade.md') ?? '';
    expect(upgrade).toContain('3 Effect APIs: exact 1, inferred 1, defaulted 1, fallback 0.');
    expect(upgrade).toContain('## @x/alpha');
    expect(upgrade).toContain('## platform');
    expect(upgrade).toBe(renderUpgrade(migration.upgrade));
    const readme = out.get('README.md') ?? '';
    expect(readme).toContain('`@x/alpha: ghost`');
    expect(readme).not.toContain('`@x/alpha: run`');
    expect(readme).toContain('The preset has 0 built rules');
    expect(readme).toContain('/issues/369');
  });

  it('[AM-13] without mapping data the pages have no From Effect column and no upgrade.md', async () => {
    workspace();
    const out = valueOf(await generate(root, map));
    expect(out.has('upgrade.md')).toBe(false);
    expect(out.get('alpha.md')).not.toContain('From Effect');
    expect(out.get('README.md')).toContain('No mapping data was loaded.');
  });

  it('[AM-13] a package entry at a subpath does not repeat the upgrade section (edge)', () => {
    workspace();
    const report = buildReport(
      { key: 'alpha-sub', spec: 'a.d.ts', pkg: '@x/alpha', subpath: './sub' },
      [],
      [],
      {},
    );
    expect(renderPackage(report, root, migration)).not.toContain('## Upgrade from Effect');
  });
});

describe('loadMigration', () => {
  it('[AM-14] reads the mapping rows and the built adopt rules', async () => {
    write(
      'packages/lint/src/mapping.ts',
      `export const MAPPING = ${JSON.stringify([row('Effect.run', '@x/alpha', ['run']), 'junk'])};\n`,
    );
    write(
      'packages/lint/src/catalogue.ts',
      `export const CATALOGUE = ${JSON.stringify([
        { id: 'b-rule', status: 'built', presets: ['adopt'] },
        { id: 'a-rule', status: 'built', presets: ['adopt', 'strict'] },
        { id: 'backlog-rule', status: 'backlog', presets: ['adopt'] },
        { id: 'other', status: 'built', presets: ['strict'] },
      ])};\n`,
    );
    const loaded = valueOf(await loadMigration(root));
    expect(loaded.upgrade.map((u) => u.key)).toStrictEqual(['Effect.run']);
    expect(loaded.upgrade[0]?.introduces).toStrictEqual(['run']);
    expect(loaded.adopt.rules).toStrictEqual(['a-rule', 'b-rule']);
  });

  it('[AM-14] absent files give no data', async () => {
    expect(valueOf(await loadMigration(root))).toStrictEqual({
      upgrade: [],
      adopt: { rules: [] },
      docs: [],
      links: new Map(),
    });
  });

  it('[AM-14] a mapping module that exports no array is an error (invalid)', async () => {
    write('packages/lint/src/mapping.ts', 'export const MAPPING = 1;\n');
    expect(messageOf(await loadMigration(root))).toContain('does not export an array "MAPPING"');
  });
});

describe('From Effect from the conversion bundles', () => {
  const BUNDLE = [
    '<!-- file: api/packages/effect/Effect.md -->',
    '# packages/effect/Effect → better-effect',
    'Upstream purpose: Runs things.',
    'Module disposition: core → `@better-effect/core`',
    '',
    '## Exports (4)',
    '| Export | Kind | Disposition | better-effect equivalent | Note |',
    '|---|---|---|---|---|',
    '| `runSync` | const | `not-needed` | `await run(op, deps)` | DL-01 |',
    '| `succeed` | const | `core` | `ok(value)` | |',
    '| `log` | const | `platform` | `const o = await use(run(sub)); console.info(o)` | |',
    '| `timeout` | const | `core` | `{ timeout: 5, other }` | |',
    '',
    '## Notes and gaps',
    '- none',
    '',
  ].join('\n');
  const docs = valueOf(parseBundle('C01-x.md', BUNDLE));

  const coreWorkspace = (): void => {
    write(
      `${SPECS}/alpha.d.ts`,
      'export declare function run(): void;\nexport declare function ok(): void;\n',
    );
    write(
      'packages/core/package.json',
      JSON.stringify({ name: '@better-effect/core', exports: { '.': './src/index.ts' } }),
    );
    write(
      'packages/core/src/index.ts',
      'export function run(): void {}\nexport function ok(): void {}\nexport function other(): void {}\n',
    );
  };
  const coreMap = [{ key: 'alpha', spec: 'alpha.d.ts', pkg: '@better-effect/core', subpath: '.' }];
  const withDocs = { ...migration, upgrade: [], docs };

  it('[AM-15] links an export to the Effect exports whose replacement starts with it', async () => {
    coreWorkspace();
    const alpha = valueOf(await generate(root, coreMap, withDocs)).get('alpha.md') ?? '';
    expect(alpha).toContain('| Export | Kind | Spec | On main | From Effect |');
    expect(alpha).toMatch(
      /\| run \| function \|.*\[`Effect\.runSync`\]\(\.\.\/migration\/exports\/effect\/Effect\.md#runSync\), used in 1 more/,
    );
    expect(alpha).toMatch(/\| ok \| function \|.*\[`Effect\.succeed`\]/);
    expect(alpha).toContain('## From Effect');
    expect(alpha).toContain('3 exports of this page are written in the replacement');
    expect(alpha).not.toMatch(/\| other \| function \|[^\n]*Effect\./);
  });

  it('[AM-15] a name that is only an object key is not linked (edge)', async () => {
    coreWorkspace();
    write(
      'packages/core/src/index.ts',
      'export function run(): void {}\nexport function ok(): void {}\nexport function timeout(): void {}\nexport function use(): void {}\n',
    );
    write(
      `${SPECS}/alpha.d.ts`,
      'export declare function timeout(): void;\nexport declare function use(): void;\nexport declare function run(): void;\n',
    );
    const alpha = valueOf(await generate(root, coreMap, withDocs)).get('alpha.md') ?? '';
    expect(alpha).not.toMatch(/\| timeout \| function \|[^\n]*Effect\.timeout/);
  });

  it('[AM-15] without bundles and without mapping rows there is no From Effect column', async () => {
    coreWorkspace();
    const alpha = valueOf(await generate(root, coreMap)).get('alpha.md') ?? '';
    expect(alpha).not.toContain('From Effect');
  });

  it('[AM-15] a mapping row still adds an export when no bundle names it (Effect 3 name)', () => {
    const links = buildLinks(docs, new Map([['@better-effect/core', new Set(['run', 'ok'])]]));
    const refs = refsOf('ok', '@better-effect/core', {
      ...migration,
      docs,
      links,
      upgrade: [row('Effect.succeedLegacy', '@better-effect/core', ['ok'])],
    });
    expect(refs.map((r) => r.label)).toStrictEqual(['Effect.succeed', 'Effect.succeedLegacy']);
    expect(refsOf('nothing', '@better-effect/core', { ...migration, docs, links })).toStrictEqual(
      [],
    );
    expect(refsOf('ok', undefined, { ...migration, docs, links })).toStrictEqual([]);
  });
});
