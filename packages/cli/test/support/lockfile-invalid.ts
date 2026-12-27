import { MAX_NPM_NESTING } from '../../src/check/lockfile-reader.ts';
import {
  PNPM,
  v9,
  FOO_ROWS,
  resolved,
  NPM,
  npm,
  barProject,
  v6,
  YARN,
  berry,
  text,
  bootLock,
  CONFIG_ENTRY,
  MANAGER_ENTRY,
  locked,
  classic,
  nestedV1,
  FILES,
} from './lockfile-samples.ts';

type Invalid = readonly [row: string, file: string, source: string, reason: string];

type Row = readonly [row: string, source: string, reason: string];

const inFile = (file: string, rows: readonly Row[]): readonly Invalid[] =>
  rows.map(([row, source, reason]): Invalid => [row, file, source, reason]);

export const EMPTY: readonly Invalid[] = FILES.flatMap((file): readonly Invalid[] => [
  ['1', file, '', 'the file is empty'],
  ['1', file, '  \n   \n', 'the file is empty'],
]);

const TOO_DEEP = '"dependencies" nest deeper than 256 levels';

export const NPM_INVALID: readonly Invalid[] = inFile(NPM, [
  ['2', '{', 'not valid JSON'],
  ['3', '[]', 'the top level is not an object'],
  ['4', '{"packages":{}}', 'no lockfileVersion'],
  ['5', npm(4, {}), 'lockfileVersion 4 is not supported (1, 2 or 3)'],
  ['6', '{"lockfileVersion":3}', '"packages" is missing'],
  [
    '7',
    npm(3, { 'node_modules/foo': '1.0.0' }),
    '"packages" entry node_modules/foo is not an object',
  ],
  ['8', npm(3, { 'node_modules/foo': {} }), '"packages" entry node_modules/foo has no version'],
  ['9', '{"lockfileVersion":1,"dependencies":[]}', '"dependencies" is not an object'],
  [
    '10',
    '{"lockfileVersion":1,"dependencies":{"foo":{"version":"1.0.0","dependencies":{"bar":{}}}}}',
    '"dependencies" entry foo > bar has no version',
  ],
  [
    '39',
    '{"lockfileVersion":1,"dependencies":{},"packages":{}}',
    'lockfileVersion 1 has "packages", which only versions 2 and 3 have',
  ],
  [
    '40',
    npm(3, { 'node_modules/foo': { version: '1.0.0', dependencies: ['bar'] } }),
    '"packages" entry node_modules/foo: dependencies is not an object',
  ],
  [
    '41',
    npm(3, { '': { dependencies: { foo: 1 } } }),
    '"packages" entry "": dependencies entry foo is not a string',
  ],
  [
    '42',
    npm(2, { 'node_modules/foo': { version: '1.0.0', name: 7 } }),
    '"packages" entry node_modules/foo: name is not a string',
  ],
  ['43', nestedV1(MAX_NPM_NESTING + 1), TOO_DEEP],
  ['43', nestedV1(100_000), TOO_DEEP],
  [
    '49',
    npm(3, { '': { dependencies: { effect: '^3.10.0' } } }),
    '"packages" entry "" depends on effect, which resolves to no entry (node_modules/effect)',
  ],
  [
    '50',
    npm(3, { '': { dependencies: { app: '*' } }, 'node_modules/app': { link: true } }),
    '"packages" entry node_modules/app is a link without a resolved path',
  ],
  [
    '51',
    npm(3, {
      '': { dependencies: { app: '*' } },
      'node_modules/app': { resolved: 'packages/app', link: true },
    }),
    '"packages" entry node_modules/app links to packages/app, which has no entry',
  ],
  [
    '53',
    npm(3, {
      '': { dependencies: { app: '*' } },
      'node_modules/app': { resolved: 'node_modules/other', link: true },
      'node_modules/other': { resolved: 'packages/other', link: true },
      'packages/other': { name: 'other' },
    }),
    '"packages" entry node_modules/app links to node_modules/other, which is itself a link',
  ],
]);

const noEntry = (from: string): string =>
  `document 1: ${from} depends on effect@3.10.0, which has no entry in packages or snapshots`;

export const PNPM_INVALID: readonly Invalid[] = inFile(PNPM, [
  ['11', 'hello world', 'document 1 has no top-level lockfileVersion'],
  [
    '12',
    text("lockfileVersion: '10.0'", 'importers:'),
    'document 1: lockfileVersion 10.0 is not supported (5.x, 6.x or 9.x)',
  ],
  [
    '13',
    text('---', v9('---', 'importers:', '  .: {}')),
    'document 2 has no top-level lockfileVersion',
  ],
  [
    '14',
    v9('importers:', '  .:', '    dependencies:', '      effect'),
    'line 5 is not a YAML mapping: effect',
  ],
  ['15', v9('importers:', '\t.: {}'), 'line 3 is indented with a tab'],
  ['16', v9('packages:', ...resolved('effect')), 'line 3: package key effect has no version'],
  [
    '17',
    v9('importers:', '  .:', '    dependencies:', '      effect:', '        specifier: ^3.10.0'),
    'line 5: importers > . > dependencies > effect has no version',
  ],
  ['25', '---', 'the file has no YAML document'],
  ['26', v9('packages: garbage'), 'line 2: packages is not a map'],
  [
    '27',
    v9('importers:', '  .:', '    dependencies: effect'),
    'line 4: importers > . > dependencies is not a map',
  ],
  [
    '28',
    v9('importers:', '  .:', '    dependencies:', '      - effect'),
    'line 5: a list item under importers > . > dependencies',
  ],
  ['29', v9('snapshots:', '  - foo@1.0.0'), 'line 3: a list item under snapshots'],
  [
    '30',
    v9('snapshots:', '  foo@1.0.0:', '    dependencies:', '      bar: {}'),
    'line 5: snapshots > foo@1.0.0 > dependencies > bar has no version',
  ],
  ['31', text('lockfileVersion: 5.4', 'dependencies: effect'), 'line 2: dependencies is not a map'],
  [
    '44',
    v9('packages:', ...resolved('foo@1.0.0'), 'packages:', ...resolved('effect@3.10.0')),
    'line 5: duplicate key packages',
  ],
  [
    '45',
    v9('importers:', '  .:', '    dependencies: {}', '    dependencies: {}'),
    'line 5: duplicate key importers > . > dependencies',
  ],
  [
    '46',
    v9('importers:', '  .: {}', '    dependencies:'),
    'line 4 is indented under importers > ., which has a value',
  ],
  [
    '47',
    v9('importers:', '  .:', '    dependencies:', ...locked('effect', '^3.10.0', '3.10.0')),
    noEntry('importers > .'),
  ],
  [
    '48',
    v9(...FOO_ROWS, 'snapshots:', '  foo@1.0.0:', '    dependencies:', '      effect: 3.10.0'),
    noEntry('snapshots > foo@1.0.0'),
  ],
  [
    '54',
    barProject(
      ['bar@1.0.0'],
      ['  bar@1.0.0:', '    dependencies:', '      my-effect: effect@3.10.0'],
    ),
    noEntry('snapshots > bar@1.0.0'),
  ],
  [
    '55',
    v6('dependencies:', '  effect:', '    specifier: ^3.10.0'),
    'line 3: dependencies > effect has no version',
  ],
  ['56', v9('packages: |-', '  effect'), 'line 2: packages is not a map'],
  [
    '57',
    text('lockfileVersion: 5.4', 'packages:', ...resolved('/@scope/foo')),
    'line 3: package key /@scope/foo has no version',
  ],
]);

const FOO_BLOCK: readonly string[] = ['foo@^1.0.0:', '  version "1.0.0"'];

const BERRY_FOO = '"foo@npm:^1.0.0":';

export const YARN_INVALID: readonly Invalid[] = inFile(YARN, [
  ['18', text(...FOO_BLOCK), 'neither a yarn v1 header nor __metadata'],
  ['19', text('__metadata:', '  version: 99'), '__metadata version 99 is not supported (4 to 8)'],
  ['20', text('__metadata:', '  cacheKey: 10'), '__metadata has no version'],
  ['21', classic('foo@^1.0.0', '  version "1.0.0"'), 'line 3 is not a block header: foo@^1.0.0'],
  [
    '22',
    classic('foo@^1.0.0:', '  resolved "https://example.test/foo.tgz"'),
    'block foo@^1.0.0 has no version',
  ],
  [
    '23',
    classic('foo:', '  version "1.0.0"'),
    'block foo is not a package descriptor (name@range)',
  ],
  [
    '24',
    text('# yarn lockfile v1', '  version "1.0.0"'),
    'line 2 is indented but belongs to no block',
  ],
  [
    '32',
    classic(...FOO_BLOCK, '  dependencies:', '    effect'),
    'line 6 is not a dependency entry: effect',
  ],
  [
    '33',
    classic(...FOO_BLOCK, '  dependencies:', '      effect "^3.0.0"'),
    'line 6 has unexpected indentation',
  ],
  [
    '34',
    classic(...FOO_BLOCK, '    resolved "x"'),
    'line 5 is indented under version, which is not a section',
  ],
  ['35', classic('foo@^1.0.0:', '   version "1.0.0"'), 'line 4 has unexpected indentation'],
  [
    '36',
    berry(BERRY_FOO, '  version: 1.0.0', '  dependencies: effect'),
    'line 6: dependencies is not a section',
  ],
  [
    '37',
    berry(BERRY_FOO, '  version: 1.0.0', '  dependencies:', '    effect ^3.0.0'),
    'line 7 is not a dependency entry: effect ^3.0.0',
  ],
  ['38', berry(BERRY_FOO, '  version 1.0.0'), 'line 5 is not a field: version 1.0.0'],
  [
    '52',
    classic(...FOO_BLOCK, '  dependencies:', '    effect "^3.10.0"'),
    'block foo@^1.0.0 depends on effect@^3.10.0, which no block provides',
  ],
]);

export const BOOT_GAPS: readonly (readonly [field: string, dependency: string, source: string])[] =
  [
    [
      'packageManagerDependencies',
      'pnpm@12\\.6\\.1',
      bootLock(CONFIG_ENTRY, locked('pnpm', '12.6.1', '12.6.1')),
    ],
    [
      'configDependencies',
      'config-a@1\\.0\\.1',
      bootLock(locked('config-a', '1.0.1', '1.0.1'), MANAGER_ENTRY),
    ],
  ];
