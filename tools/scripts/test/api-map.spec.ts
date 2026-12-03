/*
Feature: API map per package (T-1602, tools/scripts/api-map.ts)
  As a maintainer
  I want each spec .d.ts compared with the real export list of the package on main, with issues and Drive decisions
  So that every export is tracked as built, missing or extra

  These unit tests are generated from this BDD description; the tests run on small fixtures in a temp dir.

  Scenario: [AM-01] exports are read from the TypeScript program, with kinds
    Given a module with a function, const, class, interface and type
    Then each export is listed with its kind and its 1-based declaration line

  Scenario: [AM-02] barrel re-exports and type-only exports are resolved (edge)
    Given an index that re-exports by name from other files, some with `export type`
    Then the names and the kinds of the original declarations are listed, and no `*` is needed

  Scenario: [AM-03] a spec export is built, missing or extra
    Given a spec and a package entry that share some names
    Then shared names are built, spec-only names missing, main-only names extra, sorted missing, extra, built

  Scenario: [AM-04] a kind difference is noted
    Given the spec has a type and main has a const of the same name
    Then the row is built and its notes say "kind differs: spec type, main const"

  Scenario: [AM-05] tracking fills Issues, Decisions and Notes
    Given tracking.json with an issue, a decision with offset and line, and a note
    Then the row links the issue and the Drive document with its offset and line text

  Scenario: [AM-06] empty tracking is fine (valid)
    Given tracking.json is "{}" or an empty file or absent
    Then the map is generated with empty Issues and Decisions

  Scenario: [AM-07] a tracking key without an export is listed (renames are noticed)
    Given tracking names an export or a package key that does not exist
    Then the README lists it under "tracking entries without an export"

  Scenario: [AM-08] malformed tracking is rejected (invalid)
    Given tracking.json is not JSON, not an object, or maps a package to a non-object
    Then parsing throws "invalid tracking.json"

  Scenario: [AM-09] a spec without a package, or a subpath missing from package.json "exports", is "no package yet" (valid)
    Then every export of that spec is missing and the state says why

  Scenario: [AM-10] a missing specs folder or an unmapped spec file is an error (exceptional)
    Then generate throws, and main exits 2; an adapter-* file is accepted as a recipe draft

  Scenario: [AM-12] a package page has one table per kind (valid, edge)
    Given exports of several kinds, or none at all
    Then the page has a count per kind and a table per non-empty kind (functions, classes, constants, enums, namespaces, interfaces, types), each sorted missing, extra, built; no empty tables

  Scenario: [AM-13] the upgrade from Effect is part of the map (valid, edge)
    Given mapping rows of Effect APIs, with targets, introduced names, outcomes and guide anchors
    Then each export table has a "From Effect" column naming the Effect APIs whose rewrite introduces the export
    And the page of the package has a section "Upgrade from Effect" with one row per API that targets it
    And upgrade.md lists every API, one table per target, with counts by outcome
    And a name the upgrade introduces that no page lists is reported in the README; with no mapping data nothing is added

  Scenario: [AM-14] the mapping table and the adopt preset are read from the lint package (valid, invalid)
    Given a workspace with packages/lint mapping and catalogue modules, or without them, or with a module that exports no array
    Then the rows and the built adopt rules are loaded, absent files give no data, and a module without the array is an error

  Scenario: [AM-15] the From Effect column is read from the conversion bundles (valid, edge, exceptional)
    Given Effect modules with the replacement text of each export, and a better-effect package that exports run and ok
    Then an export is linked to the Effect exports whose replacement text starts with it, with a link to the page of the module at the export's anchor
    And Effect exports that only use it are counted as "used in N more"
    And the section "From Effect" lists them in full, a name the package does not export is never linked, and no bundle means no column from the bundles

  Scenario: [AM-11] the output is deterministic and main writes the files
    When it runs twice Then the files are identical, and main writes README.md and one file per spec

  @Q83 @DL-166
  Scenario: [AM-16] SPEC_MAP maps core-types to the core root as part of core, and no entry uses ./types (valid)
    Given the spec map of the tool
    Then no entry has the subpath "./types"
    And the core-types entry is the spec core-types.d.ts of @better-effect/core at the subpath "." with partOf "core"

  @Q83 @DL-166
  Scenario: [AM-16] a part lists built and missing names and no extras (valid)
    Given a spec entry with partOf, and exports on main that its spec does not list
    When the report is built
    Then its rows are only the built and the missing names of the spec, sorted missing first, then built

  @Q83 @DL-166
  Scenario: [AM-16] the page of a part names the whole spec and has no upgrade section (edge)
    Given the report of a part of alpha at the root of @x/alpha, and mapping rows that target @x/alpha
    When its page is rendered
    Then the Main line reads "Main: `@x/alpha` `.` (part of [alpha](alpha.md), which counts the names this spec does not list)."
    And the page says nothing about an upgrade from Effect

  @Q83 @DL-166
  Scenario: [AM-16] the README marks the part and leaves it out of the total (valid)
    Given the fixture workspace with an alpha entry that names no subpath, which means ".",
      and one more spec, a part of alpha at the subpath "." that lists run and gone
    When the map is generated with and without the part
    Then the State cell of the part's row is "part of alpha"
    And the total row equals the total row of the map without the part
    And the list of terms explains "part of"

  @Q83 @DL-166
  Scenario: [AM-16] on the repository, core-types is compared with the core root and nothing promises ./types (valid)
    Given the repository and the spec map of the tool
    When the map is generated
    Then core-types.md says that its Main entry is @better-effect/core "." and a part of core.md, with built names and 0 extra
    And no generated file contains "./types"
    And core-types.md does not contain "subpath planned"

  @Q83 @DL-166
  Scenario: [AM-16] the repository tracking has no core-types section and no #469 link (valid)
    Given docs/api-map/tracking.json of the repository
    When it is parsed
    Then it has no core-types section
    And no entry of any section lists the issue 469

  @Q83 @DL-166
  Scenario: [AM-17] a part of itself is an error (invalid)
    Given an entry alpha-part whose partOf is alpha-part
    When the map is generated
    Then it throws: spec "alpha-part" is part of itself; set partOf to the key of the spec that covers the whole entry

  @Q83 @DL-166
  Scenario: [AM-17] a part whose own key two entries share is an error (invalid)
    Given the whole alpha, an independent entry keyed beta with no package, and a part of alpha that is also keyed beta
      and lists only names of alpha
    When the map is generated
    Then it throws: spec "beta" is part of "alpha", but 2 spec entries share the key "beta"; give every entry its own key

  @Q83 @DL-166
  Scenario: [AM-17] a part of a key that two entries share is an error (invalid)
    Given two entries keyed alpha for the root of @x/alpha, the first listing every name of the part and the second none,
      and a part of alpha
    When the map is generated
    Then it throws: spec "alpha-part" is part of "alpha", a key that 2 spec entries share; give every entry its own key

  @Q83 @DL-166
  Scenario Outline: [AM-17] a part of <what> is not a part of the same package entry (invalid)
    Given the fixture workspace and a part alpha-part that is <how>
    When the map is generated
    Then it throws: spec "alpha-part" is part of "<partOf>", which is not a spec entry of the same package entry

    Examples:
      | what                                      | how                                          | partOf |
      | an unknown spec                           | part of nope, which no entry has as key      | nope   |
      | a spec of another package                 | an entry of @x/other and part of alpha       | alpha  |
      | a spec of another subpath                 | an entry at "./extra" and part of alpha      | alpha  |
      | a package entry while it names no package | an entry without a package and part of alpha | alpha  |

  @Q83 @DL-166
  Scenario: [AM-17] a part of a part is an error that names the whole spec (invalid)
    Given alpha-part is a part of alpha, and alpha-sub is a part of alpha-part
    When the map is generated
    Then it throws: spec "alpha-sub" is part of "alpha-part", which is itself part of "alpha"; set partOf to "alpha"

  @Q83 @DL-166
  Scenario: [AM-17] of two broken parts the one with the earlier key is named (invalid)
    Given two entries that are each a part of themselves, keyed zeta and delta, with a spec file each,
      and zeta given before delta
    When the map is generated
    Then it throws: spec "delta" is part of itself; set partOf to the key of the spec that covers the whole entry

  @Q83 @DL-166
  Scenario: [AM-17] a part that lists a name the whole spec does not list is an error (exceptional)
    Given a part of alpha whose spec lists run and onlyHere, and alpha.d.ts does not list onlyHere
    When the map is generated
    Then it throws: spec "alpha-part" lists onlyHere, which spec "alpha" does not list; add it to alpha.d.ts or remove partOf

  @Q83 @DL-166
  Scenario: [AM-17] main prints the relation error, exits 2 and writes nothing (exceptional)
    Given a workspace with no packages in which every spec of the default map is empty,
      except that core-types.d.ts declares onlyTypes
    When main runs there
    Then it returns 2
    And the only error printed is: spec "core-types" lists onlyTypes, which spec "core" does not list; add it to core.d.ts or remove partOf
    And the folder docs/api-map does not exist

Unit tests are generated from this BDD description.
*/
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, rs } from '@rstest/core';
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

let root = '';
const write = (file: string, content: string): string => {
  const full = path.join(root, file);
  mkdirSync(path.dirname(full), { recursive: true });
  writeFileSync(full, content);
  return full;
};
const SPECS = 'docs/architecture/specs/api-sources';

/** A workspace with spec "alpha" (package @x/alpha) and spec "beta" (no package). */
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
    const found = listExports([file], root).get(file) ?? [];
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
    const found = listExports([index], root).get(index) ?? [];
    expect(found.map((e) => [e.name, e.kinds.join('+'), e.file])).toEqual([
      ['value', 'const', 'impl.ts'],
      ['Shape', 'interface', 'impl.ts'],
    ]);
  });

  it('[AM-02] a file with no exports lists nothing', () => {
    const file = write('empty.d.ts', 'export {};\n');
    expect(listExports([file], root).get(file)).toEqual([]);
  });

  it('[AM-10] a file the program cannot read is an error', () => {
    expect(() => listExports([path.join(root, 'nope.ts')], root)).toThrow('cannot read nope.ts');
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
  it('[AM-06] empty text and {} are empty', () => {
    expect(parseTracking('')).toEqual({});
    expect(parseTracking('{}')).toEqual({});
  });

  it('[AM-08] rejects malformed input', () => {
    expect(() => parseTracking('{')).toThrow('invalid tracking.json: not valid JSON');
    expect(() => parseTracking('[]')).toThrow('expected an object');
    expect(() => parseTracking('{"core":1}')).toThrow('"core" must map');
    expect(() => parseTracking('{"core":{"a":1}}')).toThrow('"core" must map');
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
  it('[AM-03][AM-06] compares the spec with main with no tracking file', () => {
    workspace();
    const out = generate(root, map);
    const alpha = out.get('alpha.md') ?? '';
    expect(alpha).toContain('Built 2, missing 1, extra 1.');
    expect(alpha.indexOf('| gone |')).toBeLessThan(alpha.indexOf('| added |'));
    expect(alpha).toContain('kind differs: spec type, main const');
    expect(out.get('beta.md')).toContain('Built 0, missing 1, extra 0.');
  });

  it('[AM-12] a package page has one table per kind, with counts, and no empty table', () => {
    workspace();
    const alpha = generate(root, map).get('alpha.md') ?? '';
    const heads = [...alpha.matchAll(/^## (.+)$/gm)].map((m) => m[1]);
    expect(heads).toEqual(['Functions', 'Constants', 'Types']);
    expect(alpha).toContain('| [Constants](#constants) | 2 | 0 | 1 | 1 |');
    expect(alpha).toContain('2 exports: built 0, missing 1, extra 1.');
    const constants = alpha.slice(alpha.indexOf('## Constants'), alpha.indexOf('## Types'));
    expect(constants).toContain('| gone |');
    expect(constants).not.toContain('| run |');
    expect(alpha).not.toContain('## Classes');
  });

  it('[AM-12] a spec with no exports has no kind tables (edge)', () => {
    workspace();
    write(`${SPECS}/beta.d.ts`, 'export {};\n');
    const beta = generate(root, map).get('beta.md') ?? '';
    expect(beta).toContain('Built 0, missing 0, extra 0.');
    expect(beta).not.toContain('## ');
  });

  it('[AM-09] a spec without a package is "no package yet"; adapters are recipe drafts', () => {
    workspace();
    write(`${SPECS}/adapter-x.d.ts`, 'export declare const x: number;\n');
    const readme = generate(root, map).get('README.md') ?? '';
    expect(readme).toContain('| [beta](beta.md) |  | no package yet | 0 | 1 | 0 |');
    expect(readme).toContain('no package yet (recipe draft, DL-05)');
    expect(readme).toContain('Packages on main without a spec file: `@x/other`.');
  });

  it('[AM-09] a subpath missing from "exports" makes every spec export missing', () => {
    workspace();
    const entry = { key: 'alpha', spec: 'alpha.d.ts', pkg: '@x/alpha', subpath: './shim' };
    const out = generate(root, [entry, beta]);
    expect(out.get('alpha.md')).toContain('Built 0, missing 3, extra 0.');
    expect(out.get('README.md')).toContain('has no "./shim" entry');
  });

  it('[AM-05] tracking adds issue and decision links, [AM-07] unknown keys are listed', () => {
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
    const out = generate(root, map);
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

  it('[AM-08] invalid tracking stops the generation', () => {
    workspace('not json');
    expect(() => generate(root, map)).toThrow('invalid tracking.json');
  });

  it('[AM-10] missing specs folder, unmapped spec and mapped-but-absent spec are errors', () => {
    expect(() => generate(root, map)).toThrow('docs/architecture/specs/api-sources not found');
    workspace();
    write(`${SPECS}/mystery.d.ts`, 'export {};\n');
    expect(() => generate(root, map)).toThrow('unmapped spec file mystery.d.ts');
    rmSync(path.join(root, SPECS, 'mystery.d.ts'));
    expect(() => generate(root, [...map, { key: 'ghost', spec: 'ghost.d.ts' }])).toThrow(
      'ghost.d.ts not found',
    );
    expect(discoverEntries(['adapter-q.d.ts', 'alpha.d.ts'], map).map((e) => e.key)).toEqual([
      'adapter-q',
      'alpha',
      'beta',
    ]);
  });
});

describe('main', () => {
  it('[AM-10][AM-11] exits 2 on an error and generates identical output twice', async () => {
    workspace('{}');
    // the real SPEC_MAP does not know the fixture spec "alpha", so main reports it with exit code 2
    const errors = rs.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(await main(['--root', root], '/')).toBe(2);
    expect(errors).toHaveBeenCalled();
    const first = [...generate(root, map)];
    expect(first).toEqual([...generate(root, map)]);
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
  rs.spyOn(console, 'log').mockImplementation(() => undefined);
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
  it('[AM-13] export tables get a From Effect column and the package page an upgrade section', () => {
    workspace();
    const alpha = generate(root, map, migration).get('alpha.md') ?? '';
    expect(alpha).toContain('| Export | Kind | Spec | On main | From Effect | Issues |');
    expect(alpha).toMatch(/\| run \| function \|.*`Effect\.run`/);
    expect(alpha).toContain('## Upgrade from Effect');
    expect(alpha).toContain('2 Effect APIs are rewritten into this package');
    expect(alpha).toContain('[retry](../migration/effect-to-better-effect.md#retry)');
    expect(alpha).not.toContain('Duration.millis');
  });

  it('[AM-13] more than four Effect APIs for one export are cut with a count', () => {
    const many = Array.from({ length: 6 }, (_, i) =>
      row(`Effect.f${String(i)}`, '@x/alpha', ['run']),
    );
    workspace();
    const alpha = generate(root, map, { ...migration, upgrade: many }).get('alpha.md') ?? '';
    expect(alpha).toContain('2 more');
  });

  it('[AM-13] upgrade.md has one table per target; the README reports unlisted names and adopt', () => {
    workspace();
    const out = generate(root, map, migration);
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

  it('[AM-13] without mapping data the pages have no From Effect column and no upgrade.md', () => {
    workspace();
    const out = generate(root, map);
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
    const loaded = await loadMigration(root);
    expect(loaded.upgrade.map((u) => u.key)).toEqual(['Effect.run']);
    expect(loaded.upgrade[0]?.introduces).toEqual(['run']);
    expect(loaded.adopt.rules).toEqual(['a-rule', 'b-rule']);
  });

  it('[AM-14] absent files give no data', async () => {
    expect(await loadMigration(root)).toEqual({
      upgrade: [],
      adopt: { rules: [] },
      docs: [],
      links: new Map(),
    });
  });

  it('[AM-14] a mapping module that exports no array is an error (invalid)', async () => {
    write('packages/lint/src/mapping.ts', 'export const MAPPING = 1;\n');
    await expect(loadMigration(root)).rejects.toThrow('does not export an array "MAPPING"');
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
  const docs = parseBundle('C01-x.md', BUNDLE);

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

  it('[AM-15] links an export to the Effect exports whose replacement starts with it', () => {
    coreWorkspace();
    const alpha = generate(root, coreMap, withDocs).get('alpha.md') ?? '';
    expect(alpha).toContain('| Export | Kind | Spec | On main | From Effect |');
    expect(alpha).toMatch(
      /\| run \| function \|.*\[`Effect\.runSync`\]\(\.\.\/migration\/exports\/effect\/Effect\.md#runSync\), used in 1 more/,
    );
    expect(alpha).toMatch(/\| ok \| function \|.*\[`Effect\.succeed`\]/);
    expect(alpha).toContain('## From Effect');
    expect(alpha).toContain('3 exports of this page are written in the replacement');
    expect(alpha).not.toMatch(/\| other \| function \|[^\n]*Effect\./);
  });

  it('[AM-15] a name that is only an object key is not linked (edge)', () => {
    coreWorkspace();
    write(
      'packages/core/src/index.ts',
      'export function run(): void {}\nexport function ok(): void {}\nexport function timeout(): void {}\nexport function use(): void {}\n',
    );
    write(
      `${SPECS}/alpha.d.ts`,
      'export declare function timeout(): void;\nexport declare function use(): void;\nexport declare function run(): void;\n',
    );
    const alpha = generate(root, coreMap, withDocs).get('alpha.md') ?? '';
    expect(alpha).not.toMatch(/\| timeout \| function \|[^\n]*Effect\.timeout/);
  });

  it('[AM-15] without bundles and without mapping rows there is no From Effect column', () => {
    coreWorkspace();
    const alpha = generate(root, coreMap).get('alpha.md') ?? '';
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
/** The repository case builds a TypeScript program over every published package. */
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

  /** The fixture workspace plus the spec of the part. */
  function partWorkspace(content = 'export declare function run(): void;\n'): void {
    workspace();
    write(`${SPECS}/alpha-part.d.ts`, content);
  }

  function messageOf(entries: readonly SpecEntry[]): string {
    try {
      generate(root, entries);
    } catch (error) {
      return error instanceof Error ? error.message : String(error);
    }
    return 'generate did not throw';
  }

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

  it('[AM-16] the README marks the part and leaves it out of the total (valid)', () => {
    workspace();
    const rootless: SpecEntry = { key: 'alpha', spec: 'alpha.d.ts', pkg: '@x/alpha' };
    const without = generate(root, [rootless, beta]).get('README.md') ?? '';
    write(
      `${SPECS}/alpha-part.d.ts`,
      'export declare function run(): void;\nexport declare const gone: number;\n',
    );
    const readme = generate(root, [rootless, beta, part]).get('README.md') ?? '';
    expect(readme).toContain(
      '| [alpha-part](alpha-part.md) | `@x/alpha` `.` | part of alpha | 1 | 1 | 0 |',
    );
    expect(totalRow(without)).toBe('| **total** | | | 2 | 2 | 1 |');
    expect(totalRow(readme)).toBe(totalRow(without));
    expect(readme).toMatch(/^- part of\b/m);
  });

  it(
    '[AM-16] on the repository, core-types is compared with the core root and nothing promises ./types (valid)',
    () => {
      const out = generate(REPO_ROOT, SPEC_MAP);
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

  it('[AM-16] the repository tracking has no core-types section and no #469 link (valid)', () => {
    const tracking = parseTracking(
      readFileSync(path.join(REPO_ROOT, 'docs/api-map/tracking.json'), 'utf8'),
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

  it('[AM-17] a part of itself is an error (invalid)', () => {
    partWorkspace();
    expect(messageOf([...map, { ...part, partOf: 'alpha-part' }])).toBe(
      'spec "alpha-part" is part of itself; set partOf to the key of the spec that covers the whole entry',
    );
  });

  it('[AM-17] a part whose own key two entries share is an error (invalid)', () => {
    partWorkspace();
    expect(messageOf([whole, beta, { ...part, key: 'beta' }])).toBe(
      'spec "beta" is part of "alpha", but 2 spec entries share the key "beta"; give every entry its own key',
    );
  });

  it('[AM-17] a part of a key that two entries share is an error (invalid)', () => {
    partWorkspace();
    write(`${SPECS}/alpha-empty.d.ts`, 'export {};\n');
    expect(messageOf([...map, { ...whole, spec: 'alpha-empty.d.ts' }, part])).toBe(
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
    (_what, stranger) => {
      partWorkspace();
      expect(messageOf([...map, stranger])).toBe(
        `spec "alpha-part" is part of "${stranger.partOf ?? ''}", which is not a spec entry of the same package entry`,
      );
    },
  );

  it('[AM-17] a part of a part is an error that names the whole spec (invalid)', () => {
    partWorkspace();
    write(`${SPECS}/alpha-sub.d.ts`, 'export declare function run(): void;\n');
    const sub = { ...part, key: 'alpha-sub', spec: 'alpha-sub.d.ts', partOf: 'alpha-part' };
    expect(messageOf([...map, part, sub])).toBe(
      'spec "alpha-sub" is part of "alpha-part", which is itself part of "alpha"; set partOf to "alpha"',
    );
  });

  it('[AM-17] of two broken parts the one with the earlier key is named (invalid)', () => {
    workspace();
    const itself = (key: string): SpecEntry => {
      write(`${SPECS}/${key}.d.ts`, 'export {};\n');
      return { key, spec: `${key}.d.ts`, pkg: '@x/alpha', subpath: '.', partOf: key };
    };
    expect(messageOf([...map, itself('zeta'), itself('delta')])).toBe(
      'spec "delta" is part of itself; set partOf to the key of the spec that covers the whole entry',
    );
  });

  it('[AM-17] a part that lists a name the whole spec does not list is an error (exceptional)', () => {
    partWorkspace('export declare function run(): void;\nexport declare const onlyHere: number;\n');
    expect(messageOf([...map, part])).toBe(
      'spec "alpha-part" lists onlyHere, which spec "alpha" does not list; add it to alpha.d.ts or remove partOf',
    );
  });

  it('[AM-17] main prints the relation error, exits 2 and writes nothing (exceptional)', async () => {
    for (const { spec } of SPEC_MAP) {
      write(`${SPECS}/${spec}`, 'export {};\n');
    }
    write(`${SPECS}/core-types.d.ts`, 'export declare const onlyTypes: number;\n');
    const errors = rs.spyOn(console, 'error').mockImplementation(() => undefined);
    const logs = rs.spyOn(console, 'log').mockImplementation(() => undefined);
    errors.mockClear();
    try {
      expect(await main([], root)).toBe(2);
      expect(errors.mock.calls).toEqual([
        [
          'spec "core-types" lists onlyTypes, which spec "core" does not list; add it to core.d.ts or remove partOf',
        ],
      ]);
      expect(existsSync(path.join(root, 'docs/api-map'))).toBe(false);
    } finally {
      errors.mockRestore();
      logs.mockRestore();
    }
  });
});
