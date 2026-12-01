/*
Feature: Every Effect export has a page that says what it becomes (tools/scripts/render-export-migration.ts)
  As a person or an agent upgrading from Effect 3 or 4
  I want, for each exported name of an Effect module, what it becomes in better-effect, why, and which decision says so
  So that a removed name (for example Effect.runSync) points at what to use instead

  These unit tests are generated from this BDD description; they run on small bundles built in the test.
  The conversion bundles in docs/architecture/conversion (a mirror of Drive) are the input; the pages in docs/migration/exports are the output.

  Scenario: [EM-01] a bundle is split into module files with their export rows (valid)
    Given a bundle with two module files, each with purpose, module disposition, an export table and notes
    Then each module has its rows, and the notes and "use these instead" sections are kept verbatim

  Scenario: [EM-02] a cell that holds an escaped pipe stays one cell (edge)
    Given an export whose equivalent is `x === undefined ? undefined : f(x)` with `T \| undefined` in the text
    Then the row has five cells and the text keeps its pipe

  Scenario: [EM-03] the same name as a value and as a type is one row with both kinds (edge)
    Given TypeId listed as const and as type with the same disposition and text
    Then one row lists the kinds "const, type"; rows that differ in text stay two rows

  Scenario: [EM-04] a table whose row count differs from "Exports (n)" is listed in the index, not an error (edge)
  Scenario: [EM-05] a row with fewer than five cells is an error (invalid)
  Scenario: [EM-06] a module without an Exports section is an error (invalid)
  Scenario: [EM-07] the same module in two bundles is an error (invalid)

  Scenario: [EM-08] the page groups exports by what happens to them (valid)
    Given exports with dispositions core, platform, not-needed, out-of-scope and open
    Then the page has one table per group with the group's lead sentence
    And a removed export shows "Use instead", the reason, the decision ids found in the text, and an anchor named after the export
    And a group with no export has no table

  Scenario: [EM-09] a row links the upgrade guide when the mapping table knows the name (valid, edge)
    Given a mapping row for Effect.runSync with the guide section "running"
    Then the row of the effect package links the section with outcome and confidence
    And a package other than effect, and the placeholder section "not-yet-covered", get no link

  Scenario: [EM-10] the index counts per package and module, and lists Effect 3 names (valid)
    Given a mapping row whose name is in no module of the effect package
    Then the index counts exports by group and lists that name under "Effect 3 names with no Effect 4 export"

  Scenario: [EM-11] the drift check names missing, changed and stale files (valid, exceptional)
    Given an output folder written from a render, then one file removed, one edited and one added
    Then the check reports missing, changed and stale; main --write rewrites the folder; main --check exits 1 on drift, 0 when clean

  Scenario: [EM-12] a missing bundle folder is exit code 2; a mapping module without an array is an error (invalid)

  Scenario: [EM-13] the committed pages equal a fresh render of the committed bundles (gate)
    Given this repository
    Then the render has no drift and every bundle module has a page
*/
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, rs } from '@rstest/core';
import type { GuideLink } from '../render-export-migration.ts';
import {
  drift,
  generate,
  idsIn,
  loadGuide,
  main,
  parseBundle,
  readBundles,
  splitRow,
} from '../render-export-migration.ts';

const HEADER =
  '| Export | Kind | Disposition | better-effect equivalent | Note |\n|---|---|---|---|---|';
const moduleFile = (id: string, rows: string[], count = rows.length): string =>
  [
    `<!-- file: api/packages/${id}.md -->`,
    '',
    `# packages/${id} → better-effect`,
    'Upstream purpose: Runs things.',
    'Module disposition: core → `@better-effect/core`',
    'Package fate: see package summary',
    '',
    `## Exports (${String(count)})`,
    HEADER,
    ...rows,
    '',
    '## You already have this',
    'Most of it.',
    '',
    '## Notes and gaps',
    '- `runSync` has no counterpart (DL-01).',
    '',
    '---',
    '',
  ].join('\n');

const rows = [
  '| `TypeId` | const | `not-needed` | nothing to write | No brand |',
  '| `TypeId` | type | `not-needed` | nothing to write | No brand |',
  '| `Effect` | interface | `core` | `Op<A, E, R>` | G1 row 1 |',
  '| `flatMap` | const | `platform` | `x === undefined ? undefined : f(x)` for `T \\| undefined` | Does not nest |',
  '| `runSync` | const | `not-needed` | `await run(op, deps)` | An op is async (DL-01), see Q-C08-02 |',
  '| `arbitrary` | const | `out-of-scope` | `fc.property(arb, check)` | Library job |',
  '| `later` | const | `open` | undecided | Q-C08-04 |',
];
const bundle = (): string =>
  moduleFile('effect/Effect', rows) +
  moduleFile('effect/Option', ['| `some` | const | `core` | `value` | |']);

const guide = new Map<string, GuideLink>([
  [
    'Effect.runSync',
    { key: 'Effect.runSync', anchor: 'running', outcome: 'exact', confidence: 'high' },
  ],
  [
    'Effect.later',
    { key: 'Effect.later', anchor: 'not-yet-covered', outcome: 'fallback', confidence: 'low' },
  ],
  [
    'Effect.gen',
    { key: 'Effect.gen', anchor: 'generators', outcome: 'inferred', confidence: 'high' },
  ],
]);

let root = '';
beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'export-migration-'));
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});
const write = (file: string, content: string): void => {
  mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  writeFileSync(path.join(root, file), content);
};

describe('parseBundle', () => {
  it('[EM-01] splits modules and keeps the sections after the table', () => {
    const docs = parseBundle('C01-x.md', bundle());
    expect(docs.map((d) => d.id)).toEqual(['effect/Effect', 'effect/Option']);
    expect(docs[0]?.purpose).toBe('Runs things.');
    expect(docs[0]?.moduleDisposition).toContain('@better-effect/core');
    expect(docs[1]?.rows.map((r) => r.name)).toEqual(['some']);
    expect(docs[0]?.rest).toContain('## You already have this');
    expect(docs[0]?.rest).toContain('`runSync` has no counterpart (DL-01).');
    expect(docs[0]?.rest.endsWith('---')).toBe(false);
  });

  it('[EM-02] an escaped pipe stays inside its cell', () => {
    expect(splitRow('| `a` | b | `c` | `T \\| undefined` | n |')).toHaveLength(5);
    const flat = parseBundle('C01-x.md', bundle())[0]?.rows.find((r) => r.name === 'flatMap');
    expect(flat?.instead).toContain('T \\| undefined');
  });

  it('[EM-03] value and type of one name are one row; differing text stays apart', () => {
    const doc = parseBundle('C01-x.md', bundle())[0];
    expect(doc?.rows.filter((r) => r.name === 'TypeId')).toHaveLength(1);
    expect(doc?.rows.find((r) => r.name === 'TypeId')?.kinds).toEqual(['const', 'type']);
    const split = parseBundle(
      'C01-x.md',
      moduleFile('effect/A', [
        '| `x` | const | `core` | `one` | |',
        '| `x` | const | `core` | `two` | |',
      ]),
    )[0];
    expect(split?.rows).toHaveLength(2);
  });

  it('[EM-04] a different declared count is listed in the index', () => {
    const doc = parseBundle('C01-x.md', moduleFile('effect/A', rows, 3))[0];
    expect(doc?.declared).toBe(3);
    expect(doc?.listed).toBe(7);
    const readme =
      generate(new Map([['C01-x.md', moduleFile('effect/A', rows, 3)]])).get('README.md') ?? '';
    expect(readme).toContain('- [effect/A](effect/A.md): heading 3, table 7');
    expect(generate(new Map([['C01-x.md', bundle()]])).get('README.md')).toContain(
      '## Count differences in the source\n\nnone',
    );
  });

  it('[EM-05] a short row is an error', () => {
    expect(() =>
      parseBundle('C01-x.md', moduleFile('effect/A', ['| `x` | const | `core` |'])),
    ).toThrow('row has 3 cells');
  });

  it('[EM-06] a module without an Exports section is an error', () => {
    expect(() => parseBundle('C01-x.md', '<!-- file: api/packages/effect/A.md -->\n# a\n')).toThrow(
      'has no "## Exports" section',
    );
  });

  it('[EM-06] text before the first file marker and files outside api/packages are ignored (edge)', () => {
    const text = `intro\n<!-- file: other/X.md -->\nbody\n${moduleFile('effect/A', [])}`;
    expect(parseBundle('C01-x.md', text).map((d) => d.id)).toEqual(['effect/A']);
  });
});

describe('ids', () => {
  it('[EM-08] finds decision and question ids once, in order', () => {
    expect(idsIn('see DL-01 and Q-C08-02, then DL-01 again, CC-08, N-C08-03')).toEqual([
      'DL-01',
      'Q-C08-02',
      'CC-08',
      'N-C08-03',
    ]);
    expect(idsIn('no ids here')).toEqual([]);
  });
});

describe('generate', () => {
  it('[EM-08] groups the exports, with use-instead, reason, ids and an anchor', () => {
    const page = generate(new Map([['C01-x.md', bundle()]]), guide).get('effect/Effect.md') ?? '';
    const heads = [...page.matchAll(/^## (.+)$/gm)].map((m) => m[1]);
    expect(heads).toEqual([
      'Becomes a better-effect API',
      'Becomes plain JavaScript or a standard API',
      'Removed: nothing to write',
      'Out of scope: use a library',
      'Open or tooling',
      'You already have this',
      'Notes and gaps',
    ]);
    expect(page).toContain(
      '| <a id="runSync"></a>`Effect.runSync` | const | not-needed | `await run(op, deps)` | An op is async (DL-01), see Q-C08-02 | DL-01, Q-C08-02 |',
    );
    expect(page).toContain('6 exports: ');
    expect(page).toContain('(../../../architecture/conversion/C01-x.md)');
  });

  it('[EM-08] a group without exports has no table', () => {
    const page = generate(new Map([['C01-x.md', bundle()]])).get('effect/Option.md') ?? '';
    expect(page).toContain('## Becomes a better-effect API');
    expect(page).not.toContain('## Removed');
  });

  it('[EM-09] links the guide for the effect package only, never to the placeholder section', () => {
    const out = generate(
      new Map([
        [
          'C01-x.md',
          bundle() + moduleFile('other/Effect', ['| `runSync` | const | `core` | `x` | |']),
        ],
      ]),
      guide,
    );
    const effect = out.get('effect/Effect.md') ?? '';
    expect(effect).toContain('[running](../../effect-to-better-effect.md#running) (exact, high)');
    expect(effect).not.toContain('#not-yet-covered');
    expect(out.get('other/Effect.md')).not.toContain('effect-to-better-effect.md#running');
  });

  it('[EM-10] the index counts exports and lists Effect 3 names', () => {
    const readme = generate(new Map([['C01-x.md', bundle()]]), guide).get('README.md') ?? '';
    expect(readme).toContain('7 export rows in 2 modules of 1 packages.');
    expect(readme).toContain('| [Effect](effect/Effect.md) | 6 |');
    expect(readme).toContain(
      '| `Effect.gen` | [generators](../effect-to-better-effect.md#generators) |',
    );
    expect(readme).not.toContain('| `Effect.runSync` | [running]');
  });

  it('[EM-10] without mapping data the Effect 3 list says none', () => {
    expect(generate(new Map([['C01-x.md', bundle()]])).get('README.md')).toContain(
      '## Effect 3 names with no Effect 4 export\n\nnone',
    );
  });

  it('[EM-07] the same module in two bundles is an error', () => {
    expect(() =>
      generate(
        new Map([
          ['C01-x.md', bundle()],
          ['C02-y.md', moduleFile('effect/Option', [])],
        ]),
      ),
    ).toThrow('module effect/Option appears in two bundles');
  });
});

describe('drift and main', () => {
  const setup = (): void => {
    write('docs/architecture/conversion/C01-x.md', bundle());
  };

  it('[EM-11] reports missing, changed and stale files', async () => {
    setup();
    rs.spyOn(console, 'log').mockImplementation(() => undefined);
    const errors = rs.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(await main(['--write', '--root', root], '/')).toBe(0);
    const out = generate(readBundles(root));
    expect(drift(root, out)).toEqual([]);
    expect(await main(['--check', '--root', root], '/')).toBe(0);
    rmSync(path.join(root, 'docs/migration/exports/effect/Option.md'));
    write('docs/migration/exports/effect/Effect.md', 'edited');
    write('docs/migration/exports/effect/Old.md', 'stale');
    expect([...drift(root, out)].sort()).toEqual([
      'changed effect/Effect.md',
      'missing effect/Option.md',
      'stale effect/Old.md',
    ]);
    expect(await main(['--check', '--root', root], '/')).toBe(1);
    expect(errors).toHaveBeenCalled();
    expect(await main(['--write', '--root', root], '/')).toBe(0);
    expect(drift(root, out)).toEqual([]);
  });

  it('[EM-12] a missing bundle folder is exit code 2', async () => {
    const errors = rs.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(await main(['--root', root], '/')).toBe(2);
    expect(errors).toHaveBeenCalledWith('docs/architecture/conversion not found');
  });

  it('[EM-12] a mapping module that exports no array is an error', async () => {
    write('packages/lint/src/mapping.ts', 'export const MAPPING = 1;\n');
    await expect(loadGuide(root)).rejects.toThrow('does not export an array "MAPPING"');
    expect((await loadGuide(path.join(root, 'nowhere'))).size).toBe(0);
  });

  it('[EM-12] reads mapping rows with a guide anchor and skips the others', async () => {
    write(
      'packages/lint/src/mapping.ts',
      `export const MAPPING = ${JSON.stringify([
        { key: 'Effect.gen', anchor: 'generators', outcome: 'exact', confidence: 'high' },
        { key: 'Effect.x', anchor: '' },
        'junk',
      ])};\n`,
    );
    expect([...(await loadGuide(root)).keys()]).toEqual(['Effect.gen']);
  });
});

describe('this repository', () => {
  it('[EM-13] the committed pages equal a fresh render of the committed bundles', async () => {
    const repo = path.resolve(import.meta.dirname, '../../..');
    const bundles = readBundles(repo);
    const out = generate(bundles, await loadGuide(repo));
    expect(drift(repo, out)).toEqual([]);
    expect(out.size).toBeGreaterThan(bundles.size);
    expect(readFileSync(path.join(repo, 'docs/migration/exports/README.md'), 'utf8')).toContain(
      '# Every Effect export and what it becomes',
    );
  });
});
