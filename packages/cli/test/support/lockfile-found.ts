import { readFileSync } from 'node:fs';
import path from 'node:path';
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
  PROJECT,
  bootLock,
  CONFIG_ENTRY,
  MANAGER_ENTRY,
  locked,
  classic,
  nestedV1,
} from './lockfile-samples.ts';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../../..');

type Item = readonly [name: string, chain: string];

type Found = readonly [shape: string, file: string, source: string, items: readonly Item[]];

type Clean = readonly [shape: string, file: string, source: string];

export const FOUND: readonly Found[] = [
  [
    'pnpm v9',
    PNPM,
    v9(
      ...FOO_ROWS,
      ...resolved('effect@3.10.0'),
      'snapshots:',
      '  foo@1.0.0:',
      '    dependencies:',
      '      effect: 3.10.0',
      '  effect@3.10.0: {}',
    ),
    [['effect', 'foo@1.0.0 > effect@3.10.0']],
  ],
  [
    'npm v3 alias',
    NPM,
    npm(3, {
      '': { dependencies: { local: 'npm:effect@3.10.0' } },
      'node_modules/local': { name: 'effect', version: '3.10.0' },
    }),
    [['effect', 'effect@3.10.0']],
  ],
  [
    'npm v3 sorted by chain',
    NPM,
    npm(3, {
      '': { dependencies: { effect: '^3.10.0', '@effect/platform': '^0.70.0' } },
      'node_modules/effect': { version: '3.10.0' },
      'node_modules/@effect/platform': { version: '0.70.0' },
    }),
    [
      ['@effect/platform', '@effect/platform@0.70.0'],
      ['effect', 'effect@3.10.0'],
    ],
  ],
  [
    'pnpm v9 alias edge',
    PNPM,
    barProject(
      ['bar@1.0.0', 'effect@3.10.0'],
      [
        '  bar@1.0.0:',
        '    dependencies:',
        '      my-effect: effect@3.10.0',
        '  effect@3.10.0: {}',
      ],
    ),
    [['effect', 'bar@1.0.0 > effect@3.10.0']],
  ],
  [
    'pnpm v9 alias with an underscore in the target',
    PNPM,
    barProject(
      ['bar@1.0.0', 'string_decoder@1.3.0', 'effect@3.10.0'],
      [
        '  bar@1.0.0:',
        '    dependencies:',
        '      dec: string_decoder@1.3.0',
        '  string_decoder@1.3.0:',
        '    dependencies:',
        '      effect: 3.10.0',
        '  effect@3.10.0: {}',
      ],
    ),
    [['effect', 'bar@1.0.0 > string_decoder@1.3.0 > effect@3.10.0']],
  ],
  [
    'pnpm v6 alias edge',
    PNPM,
    v6(
      'dependencies:',
      '  bar:',
      '    specifier: 1.0.0',
      '    version: 1.0.0',
      'packages:',
      ...resolved('/bar@1.0.0'),
      '    dependencies:',
      '      my-effect: /effect@3.10.0',
      ...resolved('/effect@3.10.0'),
    ),
    [['effect', 'bar@1.0.0 > effect@3.10.0']],
  ],
  [
    'yarn berry',
    YARN,
    berry('"@effect/platform@npm:0.70.0":', '  version: 0.70.0'),
    [['@effect/platform', '@effect/platform@0.70.0']],
  ],
];

export const CLEAN: readonly Clean[] = [
  [
    'pnpm v5',
    PNPM,
    text(
      'lockfileVersion: 5.4',
      'specifiers:',
      '  foo: ^1.0.0',
      'dependencies:',
      '  foo: 1.0.0',
      'packages:',
      ...resolved('/foo/1.0.0'),
      '    dependencies:',
      '      bar: 2.0.0',
      '    dev: false',
      ...resolved('/bar/2.0.0'),
      '    dev: false',
    ),
  ],
  [
    'pnpm v6 with an alias',
    PNPM,
    v6(
      'dependencies:',
      '  foo:',
      '    specifier: ^1.0.0',
      '    version: 1.0.0',
      '  sd:',
      '    specifier: npm:string_decoder@^1.3.0',
      '    version: /string_decoder@1.3.0',
      'packages:',
      ...resolved('/foo@1.0.0'),
      ...resolved('/string_decoder@1.3.0'),
    ),
  ],
  ['pnpm v9, one document', PNPM, PROJECT],
  ['pnpm v9, two documents', PNPM, bootLock(CONFIG_ENTRY, MANAGER_ENTRY)],
  ['pnpm v9, empty maps', PNPM, v9('importers:', '  .: {}', 'packages: {}', 'snapshots: {}')],
  [
    'pnpm v9, alias and peer versions',
    PNPM,
    v9(
      'importers:',
      '  .:',
      '    dependencies:',
      ...locked('sd', 'npm:string_decoder@^1.3.0', 'string_decoder@1.3.0'),
      ...locked('jsrpath', 'npm:@jsr/std__path@^1.0.8', "'@jsr/std__path@1.0.8'"),
      ...locked('rd', 'npm:react-dom@^18.3.1', 'react-dom@18.3.1(react@18.3.1)'),
      ...locked('react', '^18.3.1', '18.3.1'),
      ...locked('react-dom', '^18.3.1', '18.3.1(react@18.3.1)'),
      'packages:',
      ...resolved('string_decoder@1.3.0'),
      ...resolved("'@jsr/std__path@1.0.8'"),
      ...resolved('react-dom@18.3.1'),
      '    peerDependencies:',
      '      react: ^18.3.1',
      ...resolved('react@18.3.1'),
      'snapshots:',
      '  string_decoder@1.3.0: {}',
      "  '@jsr/std__path@1.0.8': {}",
      '  react-dom@18.3.1(react@18.3.1):',
      '    dependencies:',
      '      react: 18.3.1',
      '  react@18.3.1: {}',
    ),
  ],
  [
    'pnpm v9, block text',
    PNPM,
    v9(
      ...FOO_ROWS,
      '    deprecated: |-',
      '      first line',
      '      second: line',
      '',
      '      - last',
      'snapshots:',
      '  foo@1.0.0: {}',
    ),
  ],
  [
    'pnpm v9, a list item',
    PNPM,
    v9(
      ...FOO_ROWS,
      'snapshots:',
      '  foo@1.0.0:',
      '    transitivePeerDependencies:',
      '      - supports-color',
    ),
  ],
  [
    'npm v1',
    NPM,
    JSON.stringify({
      lockfileVersion: 1,
      dependencies: { foo: { version: '1.0.0', dependencies: { bar: { version: '2.0.0' } } } },
    }),
  ],
  [
    'npm v2',
    NPM,
    JSON.stringify({
      lockfileVersion: 2,
      packages: {
        '': { dependencies: { foo: '^1.0.0' } },
        'node_modules/foo': { version: '1.0.0' },
      },
      dependencies: { foo: { version: '1.0.0' } },
    }),
  ],
  [
    'npm v3 with a workspace and a link',
    NPM,
    npm(3, {
      '': {},
      'packages/app': { name: 'app' },
      'node_modules/app': { resolved: 'packages/app', link: true },
    }),
  ],
  [
    'yarn classic',
    YARN,
    classic(
      'foo@^1.0.0:',
      '  version "1.0.0"',
      '  resolved "https://example.test/foo.tgz"',
      '  dependencies:',
      '    bar "^1.0.0"',
      '',
      'bar@^1.0.0:',
      '  version "1.0.0"',
    ),
  ],
  [
    'yarn berry',
    YARN,
    berry(
      '"foo@npm:^1.0.0":',
      '  version: 1.0.0',
      '  resolution: "foo@npm:1.0.0"',
      '  dependencies:',
      '    bar: ^1.0.0',
      '  peerDependencies:',
      '    react: "*"',
      '  peerDependenciesMeta:',
      '    react:',
      '      optional: true',
      '  languageName: node',
      '',
      '"bar@npm:^1.0.0":',
      '  version: 1.0.0',
    ),
  ],
  ['npm v1 at the nesting limit', NPM, nestedV1(MAX_NPM_NESTING)],
  [
    'pnpm v9, exempt edges',
    PNPM,
    v9(
      'importers:',
      '  .:',
      '    dependencies:',
      ...locked('app', 'link:packages/app', 'link:packages/app'),
      '    optionalDependencies:',
      ...locked('fsevents', '^2.3.0', '2.3.3'),
      'packages: {}',
      'snapshots: {}',
    ),
  ],
  [
    'npm v3, exempt edges',
    NPM,
    npm(3, {
      '': {
        dependencies: { app: '*' },
        optionalDependencies: { missing: '1.0.0' },
        peerDependencies: { absent: '1.0.0' },
      },
      'packages/app': { name: 'app' },
      'node_modules/app': { resolved: 'packages/app', link: true },
    }),
  ],
  [
    'yarn classic, an optional edge',
    YARN,
    classic('foo@^1.0.0:', '  version "1.0.0"', '  optionalDependencies:', '    fsevents "^2.3.0"'),
  ],
  ['this repository', PNPM, readFileSync(path.join(REPO_ROOT, PNPM), 'utf8')],
];

export const RECOGNISED: readonly Clean[] = [
  ...FOUND.map(([shape, file, source]): Clean => [shape, file, source]),
  ...CLEAN,
];
