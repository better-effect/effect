import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import type { MigrationPaths } from '../src/migration-paths.ts';
import { takesAway } from '../src/pages-folder.ts';
import type { GuideLink } from '../src/render-export-migration.ts';
import {
  drift,
  generate,
  idsIn,
  loadGuide,
  main,
  parseBundle,
  readBundles,
  splitRow,
} from '../src/render-export-migration.ts';
import { messageOf, valueOf } from '@better-effect/tools-test-support/results';
import { useConsoleCapture } from '@better-effect/tools-test-support/console';

const PATHS: MigrationPaths = {
  bundles: 'docs/conversion',
  pages: 'docs/migration/exports',
  guide: 'docs/migration/effect-to-better-effect.md',
  mapping: 'packages/lint/src/mapping.ts',
};

const optionsOf = (paths: MigrationPaths): readonly string[] => [
  '--bundles',
  paths.bundles,
  '--pages',
  paths.pages,
  '--guide',
  paths.guide,
  '--mapping',
  paths.mapping,
];

const LOCATIONS = optionsOf(PATHS);
const NAMED_LOCATIONS: readonly (readonly [string, string])[] = [
  ['bundles', PATHS.bundles],
  ['pages', PATHS.pages],
  ['guide', PATHS.guide],
  ['mapping', PATHS.mapping],
];
const PAGES_USAGE =
  'usage: --bundles <folder> --pages <folder> --guide <file> --mapping <file> [--root <folder>] [--check | --write]';
const PATHS_USAGE =
  'usage: --bundles <folder> --mapping <file> [--root <folder>] [--strict] [--list <kind>]';
const DRIFT_USAGE =
  'usage: --bundles <folder> --upstream <folder> [--pin <commit>] [--root <folder>]';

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
  root = realpathSync(mkdtempSync(path.join(tmpdir(), 'export-migration-')));
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});
const writeAt = (base: string, file: string, content: string): void => {
  mkdirSync(path.dirname(path.join(base, file)), { recursive: true });
  writeFileSync(path.join(base, file), content);
};
const write = (file: string, content: string): void => {
  writeAt(root, file, content);
};

function treeOf(base: string, prefix = ''): readonly string[] {
  return readdirSync(path.join(base, prefix), { withFileTypes: true }).flatMap((entry) => {
    const at = path.join(prefix, entry.name);
    if (entry.isSymbolicLink()) return [`${at} -> ${readlinkSync(path.join(base, at))}`];
    if (entry.isDirectory()) return [`${at}/`, ...treeOf(base, at)];
    return [`${at}: ${readFileSync(path.join(base, at), 'utf8')}`];
  });
}

describe('parseBundle', () => {
  it('[EM-01] splits modules and keeps the sections after the table', () => {
    const docs = valueOf(parseBundle('C01-x.md', bundle()));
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
    const flat = valueOf(parseBundle('C01-x.md', bundle()))[0]?.rows.find(
      (r) => r.name === 'flatMap',
    );
    expect(flat?.instead).toContain('T \\| undefined');
  });

  it('[EM-03] value and type of one name are one row; differing text stays apart', () => {
    const doc = valueOf(parseBundle('C01-x.md', bundle()))[0];
    expect(doc?.rows.filter((r) => r.name === 'TypeId')).toHaveLength(1);
    expect(doc?.rows.find((r) => r.name === 'TypeId')?.kinds).toStrictEqual(['const', 'type']);
    const split = valueOf(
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
    const doc = valueOf(parseBundle('C01-x.md', moduleFile('effect/A', rows, 3)))[0];
    expect(doc?.declared).toBe(3);
    expect(doc?.listed).toBe(7);
    const readme =
      valueOf(generate(new Map([['C01-x.md', moduleFile('effect/A', rows, 3)]]), PATHS)).get(
        'README.md',
      ) ?? '';
    expect(readme).toContain('- [effect/A](effect/A.md): heading 3, table 7');
    expect(valueOf(generate(new Map([['C01-x.md', bundle()]]), PATHS)).get('README.md')).toContain(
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
    expect(valueOf(parseBundle('C01-x.md', text)).map((d) => d.id)).toStrictEqual(['effect/A']);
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
      valueOf(generate(new Map([['C01-x.md', bundle()]]), PATHS, guide)).get('effect/Effect.md') ??
      '';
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
      valueOf(generate(new Map([['C01-x.md', bundle()]]), PATHS)).get('effect/Option.md') ?? '';
    expect(page).toContain('## Becomes a better-effect API');
    expect(page).not.toContain('## Removed');
  });

  it('[EM-09] links the guide for the effect package only, never to the placeholder section', () => {
    const out = valueOf(
      generate(
        new Map([
          [
            'C01-x.md',
            bundle() + moduleFile('other/Effect', ['| `runSync` | const | `core` | `x` | |']),
          ],
        ]),
        PATHS,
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
      valueOf(generate(new Map([['C01-x.md', bundle()]]), PATHS, guide)).get('README.md') ?? '';
    expect(readme).toContain('7 export rows in 2 modules of 1 packages.');
    expect(readme).toContain('| [Effect](effect/Effect.md) | 6 |');
    expect(readme).toContain(
      '| `Effect.gen` | [generators](../effect-to-better-effect.md#generators) |',
    );
    expect(readme).not.toContain('| `Effect.runSync` | [running]');
  });

  it('[EM-10] without mapping data the Effect 3 list says none', () => {
    expect(valueOf(generate(new Map([['C01-x.md', bundle()]]), PATHS)).get('README.md')).toContain(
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
          PATHS,
        ),
      ),
    ).toContain('module effect/Option appears in two bundles');
  });

  it('[EM-17] each page names the command and the given locations, not a source file', () => {
    const headerOf = (page: string): readonly string[] =>
      page.split('\n').filter((line) => line.startsWith('Generated by '));
    const headersOf = (paths: MigrationPaths): Readonly<Record<string, readonly string[]>> => {
      const pages = valueOf(generate(new Map([['C01-x.md', bundle()]]), paths, guide));
      return Object.fromEntries([...pages].map(([name, page]) => [name, headerOf(page)]));
    };
    const moduleHeader = (toBundle: string): string =>
      `Generated by \`pnpm nx run tools:export-migration\` from [C01-x.md](${toBundle}); do not edit. Drive is the master of the decisions. [All modules](../README.md).`;
    const indexHeader = (bundles: string): string =>
      `Generated by \`pnpm nx run tools:export-migration\` from the conversion bundles in \`${bundles}\` (the master, DL-267); do not edit. Change a bundle, then regenerate.`;
    expect(headersOf(PATHS)).toStrictEqual({
      'effect/Effect.md': [moduleHeader('../../../conversion/C01-x.md')],
      'effect/Option.md': [moduleHeader('../../../conversion/C01-x.md')],
      'README.md': [indexHeader('docs/conversion')],
    });
    const other: MigrationPaths = {
      bundles: 'first/bundles',
      pages: 'second/pages',
      guide: 'third/guide.md',
      mapping: 'fourth/mapping.ts',
    };
    expect(headersOf(other)).toStrictEqual({
      'effect/Effect.md': [moduleHeader('../../../first/bundles/C01-x.md')],
      'effect/Option.md': [moduleHeader('../../../first/bundles/C01-x.md')],
      'README.md': [indexHeader('first/bundles')],
    });
    const out = valueOf(generate(new Map([['C01-x.md', bundle()]]), other, guide));
    expect(out.get('effect/Effect.md')).toContain(
      '[running](../../../third/guide.md#running) (exact, high)',
    );
    expect(out.get('README.md')).toContain('[guide.md](../../third/guide.md)');
    expect(out.get('README.md')).toContain('[generators](../../third/guide.md#generators)');
  });
});

describe('drift and main', () => {
  const capture = useConsoleCapture();
  const setup = (): void => {
    write('docs/conversion/C01-x.md', bundle());
  };

  it('[EM-11] reports missing, changed and stale files', async () => {
    setup();
    expect(await main(['--write', '--root', root, ...LOCATIONS], '/')).toBe(0);
    const out = valueOf(generate(valueOf(readBundles(root, PATHS.bundles)), PATHS));
    expect(drift(root, PATHS.pages, out)).toStrictEqual([]);
    expect(await main(['--check', '--root', root, ...LOCATIONS], '/')).toBe(0);
    rmSync(path.join(root, 'docs/migration/exports/effect/Option.md'));
    write('docs/migration/exports/effect/Effect.md', 'edited');
    write('docs/migration/exports/effect/Old.md', 'stale');
    expect([...drift(root, PATHS.pages, out)].toSorted()).toStrictEqual([
      'changed effect/Effect.md',
      'missing effect/Option.md',
      'stale effect/Old.md',
    ]);
    expect(await main(['--check', '--root', root, ...LOCATIONS], '/')).toBe(1);
    expect(capture.errors.length).toBeGreaterThan(0);
    expect(await main(['--write', '--root', root, ...LOCATIONS], '/')).toBe(0);
    expect(drift(root, PATHS.pages, out)).toStrictEqual([]);
  });

  it('[EM-12] a missing bundle folder is exit code 2', async () => {
    expect(await main(['--root', root, ...LOCATIONS], '/')).toBe(2);
    expect(capture.errors).toStrictEqual(['docs/conversion not found']);
  });

  it('[EM-12] a mapping module that exports no array is an error', async () => {
    write('packages/lint/src/mapping.ts', 'export const MAPPING = 1;\n');
    expect(messageOf(await loadGuide(root, PATHS.mapping))).toContain(
      'does not export an array "MAPPING"',
    );
    expect(valueOf(await loadGuide(path.join(root, 'nowhere'), PATHS.mapping)).size).toBe(0);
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
    expect([...valueOf(await loadGuide(root, PATHS.mapping)).keys()]).toStrictEqual(['Effect.gen']);
  });

  it('[EM-14] a root without the bundle folder gives a named failure value', () => {
    const missing = readBundles(root, PATHS.bundles);
    expect(missing.kind === 'failure' ? missing.error.name : missing.kind).toBe(
      'ExportMigrationError',
    );
    expect(messageOf(missing)).toBe('docs/conversion not found');
  });

  it('[EM-15] a mapping module that throws on import is exit code 2 with its message', async () => {
    setup();
    write('packages/lint/src/mapping.ts', "throw new Error('mapping failed to load');\n");
    expect(await main(['--check', '--root', root, ...LOCATIONS], '/')).toBe(2);
    expect(capture.errors).toStrictEqual(['mapping failed to load']);
    expect(capture.logs).toStrictEqual([]);
  });
});

type Form = readonly [name: string, args: readonly string[]];

interface Run {
  readonly code: number;
  readonly out: string;
  readonly err: string;
}

function unusableForms(given: ReadonlyMap<string, string>): readonly Form[] {
  return [...given].flatMap(([name, value]): readonly Form[] => {
    const flag = `--${name}`;
    const others = [...given].flatMap(([other, kept]) =>
      other === name ? [] : [`--${other}`, kept],
    );
    const forms: readonly Form[] = [
      [`${flag} as the last argument`, [...others, flag]],
      [`${flag} with an empty value`, [flag, '', ...others]],
      [`${flag}= with an empty value`, [`${flag}=`, ...others]],
      [`${flag} before another option`, [flag, ...others]],
      [`${flag}= with an option as its value`, [`${flag}=--x`, ...others]],
    ];
    if (name === 'root') return forms;
    return [
      ...forms,
      [`${flag} absent`, others],
      [`${flag} after a bare --`, [...others, '--', flag, value]],
    ];
  });
}

describe('the locations of the pages command', () => {
  const capture = useConsoleCapture();

  const run = async (args: readonly string[]): Promise<Run> => {
    capture.logs.splice(0);
    capture.errors.splice(0);
    const code = await main(args, root);
    return { code, out: capture.logs.join('\n'), err: capture.errors.join('\n') };
  };

  const resultsOf = async (forms: readonly Form[]): Promise<Readonly<Record<string, Run>>> => {
    const results: Record<string, Run> = {};
    for (const [name, args] of forms) results[name] = await run(args);
    return results;
  };

  it('[EM-16] the pages command prints its usage for each unusable form of a location, a page that was there stays, and each other form is read', async () => {
    write('docs/conversion/C01-x.md', bundle());
    write(PATHS.mapping, `export const MAPPING = ${JSON.stringify([...guide.values()])};\n`);
    write('docs/migration/exports/effect/Old.md', 'a page that was there');
    const before = treeOf(root);
    const unusable = unusableForms(new Map([['root', root], ...NAMED_LOCATIONS]));
    const usage: Run = { code: 2, out: '', err: PAGES_USAGE };
    expect(await resultsOf(unusable)).toStrictEqual(
      Object.fromEntries(unusable.map(([name]) => [name, usage])),
    );
    expect(treeOf(root)).toStrictEqual(before);

    expect((await run(LOCATIONS)).code).toBe(0);
    const pages = ['README.md', 'effect', 'effect/Effect.md', 'effect/Option.md'];
    const written = path.join(root, PATHS.pages);
    expect(readdirSync(written, { recursive: true }).map(String).toSorted()).toStrictEqual(pages);
    const usable: readonly Form[] = [
      ['no --root', ['--check', ...LOCATIONS]],
      [
        'each value after an equals sign',
        [
          '--check',
          `--root=${root}`,
          ...NAMED_LOCATIONS.map(([name, value]) => `--${name}=${value}`),
        ],
      ],
      [
        'each location given twice',
        [
          '--check',
          '--root',
          'nowhere',
          '--bundles',
          'nowhere',
          '--pages',
          'nowhere',
          '--guide',
          'nowhere.md',
          '--mapping',
          'nowhere.ts',
          '--root',
          root,
          ...LOCATIONS,
        ],
      ],
      ['an unknown option', ['--check', '--nope', ...LOCATIONS]],
    ];
    const clean: Run = { code: 0, out: '', err: '' };
    expect(await resultsOf(usable)).toStrictEqual(
      Object.fromEntries(usable.map(([name]) => [name, clean])),
    );

    rmSync(written, { recursive: true });
    const absolute = await run(
      optionsOf({
        bundles: `/${PATHS.bundles}`,
        pages: `/${PATHS.pages}`,
        guide: `/${PATHS.guide}`,
        mapping: `/${PATHS.mapping}`,
      }),
    );
    expect({ code: absolute.code, err: absolute.err }).toStrictEqual({ code: 0, err: '' });
    expect(readdirSync(written, { recursive: true }).map(String).toSorted()).toStrictEqual(pages);
  });
});

interface GuardRow {
  readonly name: string;
  readonly links?: readonly (readonly [at: string, to: string])[];
  readonly pages?: string;
  readonly guide?: string;
}

const FOLDER_LINKS = [
  ['out', '../outside'],
  ['alias', 'docs'],
] as const;
const NESTED = ['pages/nested', 'docs/migration'] as const;

const folderRow = (pages: string): GuardRow => ({
  name: `--pages ${pages}`,
  links: FOLDER_LINKS,
  pages,
});

const REFUSED_ROWS: readonly GuardRow[] = [
  ...[
    '.',
    '..',
    'docs/../..',
    '../repo-2',
    'docs',
    'docs/migration',
    'docs/conversion',
    'lint/mapping.ts',
    'out/pages',
    'alias',
    'alias/migration',
  ].map(folderRow),
  { name: 'a linked folder in the pages', links: [NESTED], guide: 'pages/nested/guide.md' },
  {
    name: 'a linked file in the pages',
    links: [['pages/guide.md', 'docs/migration/guide.md']],
    guide: 'pages/guide.md',
  },
  {
    name: 'a link in the pages behind an alias',
    links: [NESTED, ['alias', 'pages']],
    guide: 'alias/nested/guide.md',
  },
  {
    name: 'a link to a link in the pages',
    links: [NESTED, ['first', 'pages/nested']],
    guide: 'first/guide.md',
  },
  {
    name: 'two dots after a link in the pages',
    links: [NESTED, ['first', 'pages/nested/../migration']],
    guide: 'first/guide.md',
  },
  {
    name: 'a bundle that links into the pages',
    links: [['docs/conversion/C02-b.md', 'pages/C02-b.md']],
  },
  { name: 'pages that are a link', links: [['shown', 'pages']], pages: 'shown' },
  { name: 'pages that are a link, with a slash', links: [['shown', 'pages']], pages: 'shown/' },
];

const ALLOWED_ROWS: readonly GuardRow[] = [
  ...[
    'docs/migration/exports',
    'alias/migration/exports',
    'pages',
    'pages/',
    'docs/conversion-pages',
    '..pages',
  ].map(folderRow),
  {
    name: 'a link in a sibling of the pages',
    links: [['other/nested', 'docs/migration']],
    guide: 'other/nested/guide.md',
  },
  { name: 'a link in the pages that no input uses', links: [NESTED] },
  {
    name: 'an input outside the root',
    links: [['away', '../outside']],
    guide: 'away/guide.md',
  },
];

const LOOP_ROW: GuardRow = {
  name: 'a loop of links',
  links: [['loop', 'loop']],
  guide: 'loop/guide.md',
};

describe('the guard of the pages folder', () => {
  const capture = useConsoleCapture();

  const sceneOf = (row: GuardRow, index: number): string => {
    const base = path.join(root, String(index));
    const files: readonly (readonly [string, string])[] = [
      ['repo/docs/conversion/C01-a.md', moduleFile('effect/Effect', rows)],
      ['repo/docs/migration/guide.md', 'the guide'],
      ['repo/lint/mapping.ts', 'export const MAPPING = [];\n'],
      ['repo/pages/C02-b.md', moduleFile('effect/Option', [])],
      ['repo/other/note.md', 'a note'],
      ['outside/guide.md', 'the guide outside'],
    ];
    for (const [file, content] of files) writeAt(base, file, content);
    const repo = path.join(base, 'repo');
    for (const [at, to] of row.links ?? []) symlinkSync(`${repo}/${to}`, path.join(repo, at));
    return base;
  };

  const pathsOf = (row: GuardRow): MigrationPaths => ({
    bundles: 'docs/conversion',
    pages: row.pages ?? 'pages',
    guide: row.guide ?? 'docs/migration/guide.md',
    mapping: 'lint/mapping.ts',
  });

  const runIn = async (base: string, row: GuardRow): Promise<Run> => {
    capture.logs.splice(0);
    capture.errors.splice(0);
    const args = ['--root', path.join(base, 'repo'), ...optionsOf(pathsOf(row))];
    const code = await main(args, '/');
    return { code, out: capture.logs.join('\n'), err: capture.errors.join('\n') };
  };

  const inputsOf = (base: string, row: GuardRow): readonly string[] => {
    const paths = pathsOf(row);
    return [`${paths.bundles}/C01-a.md`, paths.guide, paths.mapping].map((file) => {
      const at = path.join(base, 'repo', file);
      return existsSync(at) ? readFileSync(at, 'utf8') : `${file} is lost`;
    });
  };

  it('[EM-19] a pages folder that takes a location or a link away is refused and keeps each file, and a safe one is written', async () => {
    for (const [index, row] of REFUSED_ROWS.entries()) {
      const base = sceneOf(row, index);
      const before = treeOf(base);
      expect(await runIn(base, row), row.name).toStrictEqual({
        code: 2,
        out: '',
        err: `--pages ${pathsOf(row).pages} is not a safe output folder`,
      });
      expect(treeOf(base), row.name).toStrictEqual(before);
    }

    for (const [index, row] of ALLOWED_ROWS.entries()) {
      const base = sceneOf(row, REFUSED_ROWS.length + index);
      const before = inputsOf(base, row);
      const { code, err } = await runIn(base, row);
      expect({ code, err }, row.name).toStrictEqual({ code: 0, err: '' });
      expect(inputsOf(base, row), row.name).toStrictEqual(before);
      const readme = path.join(base, 'repo', pathsOf(row).pages, 'README.md');
      expect(existsSync(readme), row.name).toBe(true);
    }

    const looped = sceneOf(LOOP_ROW, REFUSED_ROWS.length + ALLOWED_ROWS.length);
    const loopedTree = treeOf(looped);
    expect(await runIn(looped, LOOP_ROW)).toStrictEqual({
      code: 2,
      out: '',
      err: `too many links in ${path.join(looped, 'repo/loop/guide.md')}`,
    });
    expect(treeOf(looped)).toStrictEqual(loopedTree);
  });

  it('[EM-22] on Windows paths another drive or share is outside the root, and a place is taken away only from inside the folder', () => {
    const table: readonly (readonly [string, readonly string[], boolean])[] = [
      ['D:\\data\\pages', ['D:\\data\\guide.md'], true],
      ['C:\\repo\\pages', ['D:\\', 'D:\\data', 'D:\\data\\guide.md'], false],
      ['\\\\host\\share\\pages', [], true],
      ['C:\\repo\\pages', ['\\\\host\\share\\guide.md'], false],
      ['C:\\repo', [], true],
      ['c:\\REPO', [], true],
      ['C:\\', [], true],
      ['C:\\repo-2', [], true],
      ['C:\\repo\\pages', ['C:\\repo\\pages\\nested'], true],
      ['C:\\repo\\pages', ['C:\\repo\\pages-2'], false],
    ];
    expect(
      table.map(([folder, places]) => [
        folder,
        places,
        takesAway('C:\\repo', folder, places, path.win32),
      ]),
    ).toStrictEqual(table);
  });
});

const SOURCE_FOLDER = path.resolve(import.meta.dirname, '../src');
const NODE_FLAGS: readonly string[] = [
  '--conditions=@better-effect/source',
  '--disable-warning=ExperimentalWarning',
];
const COLOR_VARIABLES: ReadonlySet<string> = new Set(['FORCE_COLOR', 'NO_COLOR']);

interface Ended {
  readonly status: number | null;
  readonly signal: string | null;
  readonly stdout: string;
  readonly stderr: string;
}

function start(args: readonly string[]): Ended {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !COLOR_VARIABLES.has(name)),
  );
  const done = spawnSync(process.execPath, [...NODE_FLAGS, ...args], {
    cwd: root,
    encoding: 'utf8',
    env,
  });
  return { status: done.status, signal: done.signal, stdout: done.stdout, stderr: done.stderr };
}

function startMain(body: string): Ended {
  const entry = pathToFileURL(path.join(SOURCE_FOLDER, 'entry.ts')).href;
  const source = `import { runEntry } from ${JSON.stringify(entry)}; runEntry(${body});`;
  return start(['--input-type=module', '-e', source]);
}

describe('the entries of the commands', () => {
  it('[EM-20] each of the three entries with no option exits with 2 and prints its usage once on stderr', () => {
    const usages = {
      'export-pages-entry.ts': PAGES_USAGE,
      'export-paths-entry.ts': PATHS_USAGE,
      'export-drift.ts': DRIFT_USAGE,
    };
    expect(
      Object.fromEntries(
        Object.keys(usages).map((file) => [file, start([path.join(SOURCE_FOLDER, file)])]),
      ),
    ).toStrictEqual(
      Object.fromEntries(
        Object.entries(usages).map(([file, usage]) => [
          file,
          { status: 2, signal: null, stdout: '', stderr: `${usage}\n` },
        ]),
      ),
    );
  });

  it('[EM-21] a main that throws or rejects exits with 1 and its message is printed once', () => {
    const ended = (message: string): Ended => ({
      status: 1,
      signal: null,
      stdout: '',
      stderr: `${message}\n`,
    });
    expect(startMain("() => { throw new Error('thrown at once'); }")).toStrictEqual(
      ended('thrown at once'),
    );
    expect(startMain("async () => { throw new Error('rejected later'); }")).toStrictEqual(
      ended('rejected later'),
    );
  });

  it('[EM-23] SIGTERM ends a command at once, with no output', () => {
    const body =
      "async () => { process.kill(process.pid, 'SIGTERM'); await new Promise((done) => setTimeout(done, 5000)); return 0; }";
    expect(startMain(body)).toStrictEqual({
      status: null,
      signal: 'SIGTERM',
      stdout: '',
      stderr: '',
    });
  });
});
