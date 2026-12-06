import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import type { ExportInfo, SpecEntry } from '../api-map.ts';
import { parseBundle } from '../render-export-migration.ts';
import { buildLinks } from '../api-map-links.ts';
import {
  buildReport,
  discoverEntries,
  generate,
  listExports,
  loadMigration,
  main,
  refsOf,
  parseTracking,
  renderPackage,
  renderUpgrade,
  resolveMainEntry,
  SPEC_MAP,
} from '../api-map.ts';
import { messageOf, valueOf } from './support/api-map-results.ts';
import { useConsoleCapture } from './support/console.ts';

let root = '';
const capture = useConsoleCapture();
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

describe('listExports', () => {
  it('[AM-01] lists names, kinds and lines', () => {
    const file = write(
      'a.ts',
      'export function f(): void {}\nexport const c = 1;\nexport class K {}\nexport interface I {}\nexport type T = string;\n',
    );
    const found = valueOf(listExports([file], root)).get(file) ?? [];
    expect(found.map((e) => [e.name, e.kinds.join('+'), e.line])).toEqual([
      ['f', 'function', 1],
      ['c', 'const', 2],
      ['K', 'class', 3],
      ['I', 'interface', 4],
      ['T', 'type', 5],
    ]);
  });

  it('[AM-02] resolves named and type-only re-exports to the original declaration', () => {
    write('impl.ts', 'export const value = 1;\nexport interface Shape {}\n');
    const index = write(
      'index.ts',
      "export { value } from './impl.ts';\nexport type { Shape } from './impl.ts';\n",
    );
    const found = valueOf(listExports([index], root)).get(index) ?? [];
    expect(found.map((e) => [e.name, e.kinds.join('+'), e.file])).toEqual([
      ['value', 'const', 'impl.ts'],
      ['Shape', 'interface', 'impl.ts'],
    ]);
  });

  it('[AM-02] a file with no exports lists nothing', () => {
    const file = write('empty.d.ts', 'export {};\n');
    expect(valueOf(listExports([file], root)).get(file)).toEqual([]);
  });

  it('[AM-10] a file the program cannot read is an error', () => {
    expect(messageOf(listExports([path.join(root, 'nope.ts')], root))).toContain(
      'cannot read nope.ts',
    );
  });
});

describe('buildReport', () => {
  const info = (name: string, kind: 'type' | 'const'): ExportInfo => ({
    name,
    kinds: [kind],
    file: 'x.ts',
    line: 1,
  });
  const spec = { key: 'k', spec: 'k.d.ts' };

  it('[AM-03][AM-04] classifies rows and orders missing, extra, built', () => {
    const report = buildReport(
      spec,
      [info('a', 'const'), info('b', 'type'), info('c', 'type')],
      [info('c', 'const'), info('a', 'const'), info('z', 'const')],
      {},
    );
    expect(report.rows.map((r) => `${r.status}:${r.name}`)).toEqual([
      'missing:b',
      'extra:z',
      'built:a',
      'built:c',
    ]);
  });

  it('[AM-07] tracking names without an export are listed sorted', () => {
    const report = buildReport(spec, [info('a', 'const')], [], { k: { a: {}, zz: {}, old: {} } });
    expect(report.unknownTracking).toEqual(['old', 'zz']);
  });
});

describe('parseTracking', () => {
  it('[AM-06] empty text and {} are empty', async () => {
    expect(valueOf(await parseTracking(''))).toEqual({});
    expect(valueOf(await parseTracking('{}'))).toEqual({});
  });

  it('[AM-08] rejects malformed input', async () => {
    expect(messageOf(await parseTracking('{'))).toContain('invalid tracking.json: not valid JSON');
    expect(messageOf(await parseTracking('[]'))).toContain('expected an object');
    expect(messageOf(await parseTracking('{"core":1}'))).toContain('"core" must map');
    expect(messageOf(await parseTracking('{"core":{"a":1}}'))).toContain('"core" must map');
  });

  it('[AM-18] an entry whose issues are not numbers is rejected', async () => {
    const texts = [
      '{"core":{"a":{"issues":["x"]}}}',
      '{"core":{"a":{"issues":"7"}}}',
      '{"core":{"a":{"notes":3}}}',
    ];
    for (const text of texts) {
      expect(messageOf(await parseTracking(text))).toContain('"core" must map');
    }
  });

  it('[AM-19] a decision without a url is rejected and one with offset and line is accepted', async () => {
    expect(messageOf(await parseTracking('{"core":{"a":{"decisions":[{"id":"D1"}]}}}'))).toContain(
      '"core" must map',
    );
    expect(messageOf(await parseTracking('{"core":{"a":{"decisions":[{"url":"u"}]}}}'))).toContain(
      '"core" must map',
    );
    const decision = { id: 'D1', url: 'https://example.test/d1', offset: 3, line: 4 };
    const text = JSON.stringify({ core: { a: { decisions: [decision] } } });
    expect(valueOf(await parseTracking(text))).toEqual({ core: { a: { decisions: [decision] } } });
  });

  it('[AM-21] a decisions value that is not a list is rejected', async () => {
    const texts = [
      '{"core":{"a":{"decisions":"D1"}}}',
      '{"core":{"a":{"decisions":{"id":"D1","url":"u"}}}}',
      '{"core":{"a":{"decisions":["D1"]}}}',
    ];
    for (const text of texts) {
      expect(messageOf(await parseTracking(text))).toContain(
        'invalid tracking.json: "core" must map export names to tracking entries',
      );
    }
  });

  it('[AM-22] a decision whose offset or line is not a number is rejected', async () => {
    const texts = [
      '{"core":{"a":{"decisions":[{"id":"D1","url":"u","offset":"3"}]}}}',
      '{"core":{"a":{"decisions":[{"id":"D1","url":"u","line":null}]}}}',
      '{"core":{"a":{"decisions":[{"id":"D1","url":"u","offset":3,"line":"4"}]}}}',
    ];
    for (const text of texts) {
      expect(messageOf(await parseTracking(text))).toContain('"core" must map');
    }
  });

  it('[AM-20] [regression] an entry with only notes is accepted', async () => {
    expect(valueOf(await parseTracking('{"core":{"a":{"notes":"n"}}}'))).toEqual({
      core: { a: { notes: 'n' } },
    });
  });
});

describe('resolveMainEntry', () => {
  it('[AM-09] uses the source condition and reports a missing subpath', () => {
    write(
      'p/package.json',
      JSON.stringify({ exports: { '.': { types: './d.ts', '@better-effect/source': './s.ts' } } }),
    );
    expect(resolveMainEntry(path.join(root, 'p'), '.')).toEqual({
      file: path.join(root, 'p/s.ts'),
    });
    expect(resolveMainEntry(path.join(root, 'p'), './shim').absent).toContain('no "./shim" entry');
  });
});

describe('generate', () => {
  it('[AM-03][AM-06] compares the spec with main with no tracking file', async () => {
    workspace();
    const out = valueOf(await generate(root, map));
    const alpha = out.get('alpha.md') ?? '';
    expect(alpha).toContain('Built 2, missing 1, extra 1.');
    expect(alpha.indexOf('| gone |')).toBeLessThan(alpha.indexOf('| added |'));
    expect(alpha).toContain('kind differs: spec type, main const');
    expect(out.get('beta.md')).toContain('Built 0, missing 1, extra 0.');
  });

  it('[AM-12] a package page has one table per kind, with counts, and no empty table', async () => {
    workspace();
    const alpha = valueOf(await generate(root, map)).get('alpha.md') ?? '';
    const heads = [...alpha.matchAll(/^## (.+)$/gm)].map((m) => m[1]);
    expect(heads).toEqual(['Functions', 'Constants', 'Types']);
    expect(alpha).toContain('| [Constants](#constants) | 2 | 0 | 1 | 1 |');
    expect(alpha).toContain('2 exports: built 0, missing 1, extra 1.');
    const constants = alpha.slice(alpha.indexOf('## Constants'), alpha.indexOf('## Types'));
    expect(constants).toContain('| gone |');
    expect(constants).not.toContain('| run |');
    expect(alpha).not.toContain('## Classes');
  });

  it('[AM-12] a spec with no exports has no kind tables (edge)', async () => {
    workspace();
    write(`${SPECS}/beta.d.ts`, 'export {};\n');
    const beta = valueOf(await generate(root, map)).get('beta.md') ?? '';
    expect(beta).toContain('Built 0, missing 0, extra 0.');
    expect(beta).not.toContain('## ');
  });

  it('[AM-09] a spec without a package is "no package yet"; adapters are recipe drafts', async () => {
    workspace();
    write(`${SPECS}/adapter-x.d.ts`, 'export declare const x: number;\n');
    const readme = valueOf(await generate(root, map)).get('README.md') ?? '';
    expect(readme).toContain('| [beta](beta.md) |  | no package yet | 0 | 1 | 0 |');
    expect(readme).toContain('no package yet (recipe draft, DL-05)');
    expect(readme).toContain('Packages on main without a spec file: `@x/other`.');
  });

  it('[AM-09] a subpath missing from "exports" makes every spec export missing', async () => {
    workspace();
    const entry = { key: 'alpha', spec: 'alpha.d.ts', pkg: '@x/alpha', subpath: './shim' };
    const out = valueOf(await generate(root, [entry, beta]));
    expect(out.get('alpha.md')).toContain('Built 0, missing 3, extra 0.');
    expect(out.get('README.md')).toContain('has no "./shim" entry');
  });

  it('[AM-05] tracking adds issue and decision links, [AM-07] unknown keys are listed', async () => {
    const tracking = JSON.stringify({
      alpha: {
        gone: {
          issues: [239],
          decisions: [
            {
              id: 'DL-110',
              url: 'https://docs.google.com/document/d/abc/edit',
              offset: 1234,
              line: 56,
            },
          ],
          notes: 'a | b',
        },
        renamed: { issues: [1] },
      },
      nokey: { x: {} },
    });
    workspace(tracking);
    const out = valueOf(await generate(root, map));
    const alpha = out.get('alpha.md') ?? '';
    expect(alpha).toContain('[#239](https://github.com/better-effect/effect/issues/239)');
    expect(alpha).toContain(
      '[DL-110](https://docs.google.com/document/d/abc/edit) (offset 1234, line 56)',
    );
    expect(alpha).toContain('a \\| b');
    const readme = out.get('README.md') ?? '';
    expect(readme).toContain('- alpha: renamed');
    expect(readme).toContain('- nokey: no such spec key');
  });

  it('[AM-08] invalid tracking stops the generation', async () => {
    workspace('not json');
    expect(messageOf(await generate(root, map))).toContain('invalid tracking.json');
  });

  it('[AM-10] missing specs folder, unmapped spec and mapped-but-absent spec are errors', async () => {
    expect(messageOf(await generate(root, map))).toContain('docs/specs/api-sources not found');
    workspace();
    write(`${SPECS}/mystery.d.ts`, 'export {};\n');
    expect(messageOf(await generate(root, map))).toContain('unmapped spec file mystery.d.ts');
    rmSync(path.join(root, SPECS, 'mystery.d.ts'));
    expect(
      messageOf(await generate(root, [...map, { key: 'ghost', spec: 'ghost.d.ts' }])),
    ).toContain('ghost.d.ts not found');
    expect(
      valueOf(discoverEntries(['adapter-q.d.ts', 'alpha.d.ts'], map)).map((e) => e.key),
    ).toEqual(['adapter-q', 'alpha', 'beta']);
  });
});

describe('main', () => {
  it('[AM-10][AM-11] exits 2 on an error and generates identical output twice', async () => {
    workspace('{}');
    expect(await main(['--root', root], '/')).toBe(2);
    expect(capture.errors).not.toEqual([]);
    const first = [...valueOf(await generate(root, map))];
    expect(first).toEqual([...valueOf(await generate(root, map))]);
  });
});

it('[AM-11] main writes README.md and a file per spec on a complete workspace', async () => {
  for (const name of [
    'core',
    'core-shim',
    'core-types',
    'schedule',
    'cache',
    'wire',
    'test',
    'schema',
    'lint',
    'codemod',
    'config',
    'stream',
    'sync',
    'otel',
  ]) {
    write(`${SPECS}/${name}.d.ts`, 'export {};\n');
  }
  expect(await main(['--root', root], '/')).toBe(0);
  expect(readFileSync(path.join(root, 'docs/api-map/README.md'), 'utf8')).toContain('# API map');
  expect(readFileSync(path.join(root, 'docs/api-map/core.md'), 'utf8')).toContain(
    'Built 0, missing 0, extra 0.',
  );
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
    expect(loaded.upgrade.map((u) => u.key)).toEqual(['Effect.run']);
    expect(loaded.upgrade[0]?.introduces).toEqual(['run']);
    expect(loaded.adopt.rules).toEqual(['a-rule', 'b-rule']);
  });

  it('[AM-14] absent files give no data', async () => {
    expect(valueOf(await loadMigration(root))).toEqual({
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
    expect(refs.map((r) => r.label)).toEqual(['Effect.succeed', 'Effect.succeedLegacy']);
    expect(refsOf('nothing', '@better-effect/core', { ...migration, docs, links })).toEqual([]);
    expect(refsOf('ok', undefined, { ...migration, docs, links })).toEqual([]);
  });
});

const REPO_ROOT = path.resolve(import.meta.dirname, '../../..');
const REPOSITORY_TIMEOUT_MS = 60_000;

describe('part of another spec', () => {
  const info = (name: string): ExportInfo => ({ name, kinds: ['const'], file: 'x.ts', line: 1 });
  const part: SpecEntry = {
    key: 'alpha-part',
    spec: 'alpha-part.d.ts',
    pkg: '@x/alpha',
    subpath: '.',
    partOf: 'alpha',
  };
  const whole: SpecEntry = { key: 'alpha', spec: 'alpha.d.ts', pkg: '@x/alpha', subpath: '.' };

  function partWorkspace(content = 'export declare function run(): void;\n'): void {
    workspace();
    write(`${SPECS}/alpha-part.d.ts`, content);
  }

  const failureOf = async (entries: readonly SpecEntry[]): Promise<string> =>
    messageOf(await generate(root, entries));

  const totalRow = (readme: string): string =>
    readme.split('\n').find((line) => line.startsWith('| **total**')) ?? 'no total row';

  it('[AM-16] SPEC_MAP maps core-types to the core root as part of core, and no entry uses ./types (valid)', () => {
    expect(SPEC_MAP.filter((e) => e.subpath === './types')).toEqual([]);
    expect(SPEC_MAP.find((e) => e.key === 'core-types')).toEqual({
      key: 'core-types',
      spec: 'core-types.d.ts',
      pkg: '@better-effect/core',
      subpath: '.',
      partOf: 'core',
    });
  });

  it('[AM-16] a part lists built and missing names and no extras (valid)', () => {
    const report = buildReport(
      part,
      [info('c'), info('b'), info('a')],
      [info('z'), info('c'), info('a'), info('d')],
      {},
    );
    expect(report.rows.map((r) => `${r.status}:${r.name}`)).toEqual([
      'missing:b',
      'built:a',
      'built:c',
    ]);
  });

  it('[AM-16] the page of a part names the whole spec and has no upgrade section (edge)', () => {
    workspace();
    const report = buildReport(part, [info('run')], [info('run')], {});
    const page = renderPackage(report, root, migration);
    expect(page).toContain(
      'Main: `@x/alpha` `.` (part of [alpha](alpha.md), which counts the names this spec does not list).\n',
    );
    expect(page).not.toContain('Upgrade from Effect');
  });

  it('[AM-16] the README marks the part and leaves it out of the total (valid)', async () => {
    workspace();
    const rootless: SpecEntry = { key: 'alpha', spec: 'alpha.d.ts', pkg: '@x/alpha' };
    const without = valueOf(await generate(root, [rootless, beta])).get('README.md') ?? '';
    write(
      `${SPECS}/alpha-part.d.ts`,
      'export declare function run(): void;\nexport declare const gone: number;\n',
    );
    const readme = valueOf(await generate(root, [rootless, beta, part])).get('README.md') ?? '';
    expect(readme).toContain(
      '| [alpha-part](alpha-part.md) | `@x/alpha` `.` | part of alpha | 1 | 1 | 0 |',
    );
    expect(totalRow(without)).toBe('| **total** | | | 2 | 2 | 1 |');
    expect(totalRow(readme)).toBe(totalRow(without));
    expect(readme).toMatch(/^- part of\b/m);
  });

  it(
    '[AM-16] on the repository, core-types is compared with the core root and nothing promises ./types (valid)',
    async () => {
      const out = valueOf(await generate(REPO_ROOT, SPEC_MAP));
      const page = out.get('core-types.md') ?? '';
      expect(page).toContain(
        'Main: `@better-effect/core` `.` (part of [core](core.md), which counts the names this spec does not list).\n',
      );
      expect(page).toMatch(/^Built [1-9]\d*, missing \d+, extra 0\.$/m);
      expect([...out].filter(([, text]) => text.includes('./types')).map(([name]) => name)).toEqual(
        [],
      );
      expect(page).not.toContain('subpath planned');
    },
    REPOSITORY_TIMEOUT_MS,
  );

  it('[AM-16] the repository tracking has no core-types section and no #469 link (valid)', async () => {
    const tracking = valueOf(
      await parseTracking(readFileSync(path.join(REPO_ROOT, 'docs/api-map/tracking.json'), 'utf8')),
    );
    expect(Object.keys(tracking)).toContain('core');
    expect(Object.keys(tracking)).not.toContain('core-types');
    const linked = Object.entries(tracking).flatMap(([key, entries]) =>
      Object.entries(entries)
        .filter(([, value]) => value.issues?.includes(469) === true)
        .map(([name]) => `${key}: ${name}`),
    );
    expect(linked).toEqual([]);
  });

  it('[AM-17] a part of itself is an error (invalid)', async () => {
    partWorkspace();
    expect(await failureOf([...map, { ...part, partOf: 'alpha-part' }])).toBe(
      'spec "alpha-part" is part of itself; set partOf to the key of the spec that covers the whole entry',
    );
  });

  it('[AM-17] a part whose own key two entries share is an error (invalid)', async () => {
    partWorkspace();
    expect(await failureOf([whole, beta, { ...part, key: 'beta' }])).toBe(
      'spec "beta" is part of "alpha", but 2 spec entries share the key "beta"; give every entry its own key',
    );
  });

  it('[AM-17] a part of a key that two entries share is an error (invalid)', async () => {
    partWorkspace();
    write(`${SPECS}/alpha-empty.d.ts`, 'export {};\n');
    expect(await failureOf([...map, { ...whole, spec: 'alpha-empty.d.ts' }, part])).toBe(
      'spec "alpha-part" is part of "alpha", a key that 2 spec entries share; give every entry its own key',
    );
  });

  const strangers: readonly (readonly [string, SpecEntry])[] = [
    ['an unknown spec', { ...part, partOf: 'nope' }],
    ['a spec of another package', { ...part, pkg: '@x/other' }],
    ['a spec of another subpath', { ...part, subpath: './extra' }],
    [
      'a package entry while it names no package',
      { key: 'alpha-part', spec: 'alpha-part.d.ts', subpath: '.', partOf: 'alpha' },
    ],
  ];
  it.each(strangers)(
    '[AM-17] a part of %s is not a part of the same package entry (invalid)',
    async (_what, stranger) => {
      partWorkspace();
      expect(await failureOf([...map, stranger])).toBe(
        `spec "alpha-part" is part of "${stranger.partOf ?? ''}", which is not a spec entry of the same package entry`,
      );
    },
  );

  it('[AM-17] a part of a part is an error that names the whole spec (invalid)', async () => {
    partWorkspace();
    write(`${SPECS}/alpha-sub.d.ts`, 'export declare function run(): void;\n');
    const sub = { ...part, key: 'alpha-sub', spec: 'alpha-sub.d.ts', partOf: 'alpha-part' };
    expect(await failureOf([...map, part, sub])).toBe(
      'spec "alpha-sub" is part of "alpha-part", which is itself part of "alpha"; set partOf to "alpha"',
    );
  });

  it('[AM-17] of two broken parts the one with the earlier key is named (invalid)', async () => {
    workspace();
    const itself = (key: string): SpecEntry => {
      write(`${SPECS}/${key}.d.ts`, 'export {};\n');
      return { key, spec: `${key}.d.ts`, pkg: '@x/alpha', subpath: '.', partOf: key };
    };
    expect(await failureOf([...map, itself('zeta'), itself('delta')])).toBe(
      'spec "delta" is part of itself; set partOf to the key of the spec that covers the whole entry',
    );
  });

  it('[AM-17] a part that lists a name the whole spec does not list is an error (exceptional)', async () => {
    partWorkspace('export declare function run(): void;\nexport declare const onlyHere: number;\n');
    expect(await failureOf([...map, part])).toBe(
      'spec "alpha-part" lists onlyHere, which spec "alpha" does not list; add it to alpha.d.ts or remove partOf',
    );
  });

  it('[AM-17] main prints the relation error, exits 2 and writes nothing (exceptional)', async () => {
    for (const { spec } of SPEC_MAP) {
      write(`${SPECS}/${spec}`, 'export {};\n');
    }
    write(`${SPECS}/core-types.d.ts`, 'export declare const onlyTypes: number;\n');
    expect(await main([], root)).toBe(2);
    expect(capture.errors).toEqual([
      'spec "core-types" lists onlyTypes, which spec "core" does not list; add it to core.d.ts or remove partOf',
    ]);
    expect(existsSync(path.join(root, 'docs/api-map'))).toBe(false);
  });
});
