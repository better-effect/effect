import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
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
import { messageOf } from '@better-effect/tools-test-support/results';
import { assertOk } from '../../../packages/kernel/test/support/outcomes.ts';
import { useConsoleCapture } from '@better-effect/tools-test-support/console';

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
    const docs = assertOk(parseBundle('C01-x.md', bundle()));
    expect(docs.map((d) => d.id)).toStrictEqual(['effect/Effect', 'effect/Option']);
    expect(docs[0]?.purpose).toBe('Runs things.');
    expect(docs[0]?.moduleDisposition).toContain('@better-effect/core');
    expect(docs[1]?.rows.map((r) => r.name)).toStrictEqual(['some']);
    expect(docs[0]?.rest).toContain('## You already have this');
    expect(docs[0]?.rest).toContain('`runSync` has no counterpart (DL-01).');
    expect(docs[0]?.rest.endsWith('---')).toBe(false);
  });

  it('[EM-02] an escaped pipe stays inside its cell', () => {
    expect(splitRow('| `a` | b | `c` | `T \\| undefined` | n |')).toHaveLength(5);
    const flat = assertOk(parseBundle('C01-x.md', bundle()))[0]?.rows.find(
      (r) => r.name === 'flatMap',
    );
    expect(flat?.instead).toContain('T \\| undefined');
  });

  it('[EM-03] value and type of one name are one row; differing text stays apart', () => {
    const doc = assertOk(parseBundle('C01-x.md', bundle()))[0];
    expect(doc?.rows.filter((r) => r.name === 'TypeId')).toHaveLength(1);
    expect(doc?.rows.find((r) => r.name === 'TypeId')?.kinds).toStrictEqual(['const', 'type']);
    const split = assertOk(
      parseBundle(
        'C01-x.md',
        moduleFile('effect/A', [
          '| `x` | const | `core` | `one` | |',
          '| `x` | const | `core` | `two` | |',
        ]),
      ),
    )[0];
    expect(split?.rows).toHaveLength(2);
  });

  it('[EM-04] a different declared count is listed in the index', () => {
    const doc = assertOk(parseBundle('C01-x.md', moduleFile('effect/A', rows, 3)))[0];
    expect(doc?.declared).toBe(3);
    expect(doc?.listed).toBe(7);
    const readme =
      assertOk(generate(new Map([['C01-x.md', moduleFile('effect/A', rows, 3)]]))).get(
        'README.md',
      ) ?? '';
    expect(readme).toContain('- [effect/A](effect/A.md): heading 3, table 7');
    expect(assertOk(generate(new Map([['C01-x.md', bundle()]]))).get('README.md')).toContain(
      '## Count differences in the source\n\nnone',
    );
  });

  it('[EM-05] a short row is an error', () => {
    expect(
      messageOf(parseBundle('C01-x.md', moduleFile('effect/A', ['| `x` | const | `core` |']))),
    ).toContain('row has 3 cells');
  });

  it('[EM-06] a module without an Exports section is an error', () => {
    expect(
      messageOf(parseBundle('C01-x.md', '<!-- file: api/packages/effect/A.md -->\n# a\n')),
    ).toContain('has no "## Exports" section');
  });

  it('[EM-06] text before the first file marker and files outside api/packages are ignored (edge)', () => {
    const text = `intro\n<!-- file: other/X.md -->\nbody\n${moduleFile('effect/A', [])}`;
    expect(assertOk(parseBundle('C01-x.md', text)).map((d) => d.id)).toStrictEqual(['effect/A']);
  });
});

describe('ids', () => {
  it('[EM-08] finds decision and question ids once, in order', () => {
    expect(idsIn('see DL-01 and Q-C08-02, then DL-01 again, CC-08, N-C08-03')).toStrictEqual([
      'DL-01',
      'Q-C08-02',
      'CC-08',
      'N-C08-03',
    ]);
    expect(idsIn('no ids here')).toStrictEqual([]);
  });
});

describe('generate', () => {
  it('[EM-08] groups the exports, with use-instead, reason, ids and an anchor', () => {
    const page =
      assertOk(generate(new Map([['C01-x.md', bundle()]]), guide)).get('effect/Effect.md') ?? '';
    const heads = [...page.matchAll(/^## (.+)$/gm)].map((m) => m[1]);
    expect(heads).toStrictEqual([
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
    expect(page).toContain('(../../../conversion/C01-x.md)');
  });

  it('[EM-08] a group without exports has no table', () => {
    const page =
      assertOk(generate(new Map([['C01-x.md', bundle()]]))).get('effect/Option.md') ?? '';
    expect(page).toContain('## Becomes a better-effect API');
    expect(page).not.toContain('## Removed');
  });

  it('[EM-09] links the guide for the effect package only, never to the placeholder section', () => {
    const out = assertOk(
      generate(
        new Map([
          [
            'C01-x.md',
            bundle() + moduleFile('other/Effect', ['| `runSync` | const | `core` | `x` | |']),
          ],
        ]),
        guide,
      ),
    );
    const effect = out.get('effect/Effect.md') ?? '';
    expect(effect).toContain('[running](../../effect-to-better-effect.md#running) (exact, high)');
    expect(effect).not.toContain('#not-yet-covered');
    expect(out.get('other/Effect.md')).not.toContain('effect-to-better-effect.md#running');
  });

  it('[EM-10] the index counts exports and lists Effect 3 names', () => {
    const readme =
      assertOk(generate(new Map([['C01-x.md', bundle()]]), guide)).get('README.md') ?? '';
    expect(readme).toContain('7 export rows in 2 modules of 1 packages.');
    expect(readme).toContain('| [Effect](effect/Effect.md) | 6 |');
    expect(readme).toContain(
      '| `Effect.gen` | [generators](../effect-to-better-effect.md#generators) |',
    );
    expect(readme).not.toContain('| `Effect.runSync` | [running]');
  });

  it('[EM-10] without mapping data the Effect 3 list says none', () => {
    expect(assertOk(generate(new Map([['C01-x.md', bundle()]]))).get('README.md')).toContain(
      '## Effect 3 names with no Effect 4 export\n\nnone',
    );
  });

  it('[EM-07] the same module in two bundles is an error', () => {
    expect(
      messageOf(
        generate(
          new Map([
            ['C01-x.md', bundle()],
            ['C02-y.md', moduleFile('effect/Option', [])],
          ]),
        ),
      ),
    ).toContain('module effect/Option appears in two bundles');
  });
});

describe('drift and main', () => {
  const capture = useConsoleCapture();
  const setup = (): void => {
    write('docs/conversion/C01-x.md', bundle());
  };

  it('[EM-11] reports missing, changed and stale files', async () => {
    setup();
    expect(await main(['--write', '--root', root], '/')).toBe(0);
    const out = assertOk(generate(assertOk(readBundles(root))));
    expect(drift(root, out)).toStrictEqual([]);
    expect(await main(['--check', '--root', root], '/')).toBe(0);
    rmSync(path.join(root, 'docs/migration/exports/effect/Option.md'));
    write('docs/migration/exports/effect/Effect.md', 'edited');
    write('docs/migration/exports/effect/Old.md', 'stale');
    expect([...drift(root, out)].toSorted()).toStrictEqual([
      'changed effect/Effect.md',
      'missing effect/Option.md',
      'stale effect/Old.md',
    ]);
    expect(await main(['--check', '--root', root], '/')).toBe(1);
    expect(capture.errors.length).toBeGreaterThan(0);
    expect(await main(['--write', '--root', root], '/')).toBe(0);
    expect(drift(root, out)).toStrictEqual([]);
  });

  it('[EM-12] a missing bundle folder is exit code 2', async () => {
    expect(await main(['--root', root], '/')).toBe(2);
    expect(capture.errors).toStrictEqual(['docs/conversion not found']);
  });

  it('[EM-12] a mapping module that exports no array is an error', async () => {
    write('packages/lint/src/mapping.ts', 'export const MAPPING = 1;\n');
    expect(messageOf(await loadGuide(root))).toContain('does not export an array "MAPPING"');
    expect(assertOk(await loadGuide(path.join(root, 'nowhere'))).size).toBe(0);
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
    expect([...assertOk(await loadGuide(root)).keys()]).toStrictEqual(['Effect.gen']);
  });

  it('[EM-14] a root without the bundle folder gives a named failure value', () => {
    const missing = readBundles(root);
    expect(missing.kind === 'failure' ? missing.error.name : missing.kind).toBe(
      'ExportMigrationError',
    );
    expect(messageOf(missing)).toBe('docs/conversion not found');
  });

  it('[EM-15] [regression] a mapping module that throws on import is exit code 2 with its message', async () => {
    setup();
    write('packages/lint/src/mapping.ts', "throw new Error('mapping failed to load');\n");
    expect(await main(['--check', '--root', root], '/')).toBe(2);
    expect(capture.errors).toStrictEqual(['mapping failed to load']);
    expect(capture.logs).toStrictEqual([]);
  });
});

describe('this repository', () => {
  it('[EM-13] the committed pages equal a fresh render of the committed bundles', async () => {
    const repo = path.resolve(import.meta.dirname, '../../..');
    const bundles = assertOk(readBundles(repo));
    const out = assertOk(generate(bundles, assertOk(await loadGuide(repo))));
    expect(drift(repo, out)).toStrictEqual([]);
    expect(out.size).toBeGreaterThan(bundles.size);
    expect(readFileSync(path.join(repo, 'docs/migration/exports/README.md'), 'utf8')).toContain(
      '# Every Effect export and what it becomes',
    );
  });
});

const MIGRATION_DEFAULT = /\bdefault of the migration\b/i;
const NPM_NAME = /npmjs\.com\/package\/([^)\s]+)/g;
const DROPPED_PACKAGES: readonly string[] = ['graphology', 'big.js', 'fraction.js'];

const useInstead = (module: string): readonly string[] => {
  const file = `../../../docs/migration/exports/effect/${module}.md`;
  const page = readFileSync(path.join(import.meta.dirname, file), 'utf8');
  const section = page.split('\n## Use these instead\n')[1]?.split('\n## ')[0] ?? '';
  return section.split('\n').filter((line) => line.startsWith('- '));
};
const defaultsIn = (list: readonly string[]): readonly string[] =>
  list.filter((line) => MIGRATION_DEFAULT.test(line));
const packagesIn = (list: readonly string[]): readonly string[] =>
  list.flatMap((line) => [...line.matchAll(NPM_NAME)].flatMap((match) => match[1] ?? []));
const droppedIn = (list: readonly string[]): readonly string[] =>
  list.filter((line) => DROPPED_PACKAGES.some((name) => line.includes(name)));

describe('the default picks of the migration', () => {
  it('[EM-2782-1] the Graph page names its new default and no dropped package @DL-604', () => {
    const list = useInstead('Graph');
    expect(packagesIn(defaultsIn(list))).toStrictEqual(['@dagrejs/graphlib']);
    expect(droppedIn(list)).toStrictEqual([]);
  });

  it('[EM-2782-2] the BigDecimal page names its new default and no dropped package @DL-605', () => {
    const list = useInstead('BigDecimal');
    expect(packagesIn(defaultsIn(list))).toStrictEqual(['bignumber.js']);
    expect(droppedIn(list)).toStrictEqual([]);
  });

  it('[EM-2782-3] the Rational page names generated code and no dropped package @DL-606', () => {
    const list = useInstead('Rational');
    const defaults = defaultsIn(list);
    expect(defaults).toHaveLength(1);
    expect(defaults[0]).toContain('`src/migrated/rational.ts`');
    expect(packagesIn(defaults)).toStrictEqual([]);
    expect(droppedIn(list)).toStrictEqual([]);
  });
});
