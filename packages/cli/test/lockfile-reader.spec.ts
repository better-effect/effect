/*
@cli @ST-46 @C-05 @Q45
Feature: lockfile reader that fails closed
  As the owner of a gate that looks for installed Effect packages
  I want a reader that says when it cannot read a lockfile
  So that a file nobody understood never passes as a project without Effect

  Background:
    Given an empty result only ever means "a supported lockfile was read and holds no Effect package"
    And the reader returns either the Effect packages with their chains or the reason it cannot read the file
    And it never throws

  @RL-01
  Scenario: [RL-01] a recognised lockfile gives each Effect package with its real name and chain, sorted by chain
    Given a pnpm v9 lockfile where "foo@1.0.0" pulls in "effect@3.10.0"
    And an npm v3 lockfile with an alias "local" whose name is "effect", and one with "effect" listed before "@effect/platform"
    And a pnpm v9 and a pnpm v6 lockfile where "bar" reaches "effect" through an alias edge
    And a pnpm v9 lockfile where "bar" reaches "effect" through an alias whose target name holds "_"
    And a yarn berry lockfile with "@effect/platform"
    When the reader reads each of them
    Then it returns exactly the items with the real package names, and every alias chain keeps its parent

  @RL-02
  Scenario Outline: [RL-02] a recognised lockfile without Effect packages gives no item
    Given <shape> with every required edge reaching an entry
    When the reader reads it
    Then it returns the kind "ok" and no item

    Examples:
      | shape                                                                                                  |
      | pnpm v5 with root-level dependencies as scalar versions                                                |
      | pnpm v6 with root-level specifier and version lines, one of them an alias                              |
      | pnpm v9 with one document                                                                              |
      | pnpm v9 with two documents                                                                             |
      | pnpm v9 with explicit empty maps                                                                       |
      | pnpm v9 with alias and peer versions                                                                   |
      | pnpm v9 with a deprecation message written as block text                                               |
      | pnpm v9 with a transitivePeerDependencies list                                                         |
      | npm lockfileVersion 1 with nested dependencies                                                         |
      | npm lockfileVersion 2 with a legacy dependencies map                                                   |
      | npm lockfileVersion 3 with a workspace folder and a link to it                                         |
      | yarn classic with a dependencies section                                                               |
      | yarn berry with __metadata version 8, dependencies and peerDependenciesMeta                            |
      | npm lockfileVersion 1 with dependencies nested exactly MAX_NPM_NESTING (256) levels                    |
      | pnpm v9 with a link dependency and an optional dependency without an entry                             |
      | npm v3 with a link dependency and optional and peer dependencies without an entry                      |
      | yarn classic with an optional dependency that no block provides                                        |
      | this repository's own pnpm-lock.yaml                                                                   |

  @RL-03
  Scenario Outline: [RL-03] a text the reader cannot prove it understands is invalid, with the reason (invalid)
    Given the <file> text <text>, where " / " separates two lines
    When the reader reads it
    Then it returns the kind "invalid" with the reason <reason>
    And it does not throw

    Examples:
      | row | file              | text                                                                              | reason                                                                                                    |
      | 1   | each of the three | empty, or only spaces and newlines                                                | the file is empty                                                                                         |
      | 2   | package-lock.json | an opening brace                                                                  | not valid JSON                                                                                            |
      | 3   | package-lock.json | an empty array                                                                    | the top level is not an object                                                                            |
      | 4   | package-lock.json | packages without lockfileVersion                                                  | no lockfileVersion                                                                                        |
      | 5   | package-lock.json | lockfileVersion 4                                                                 | lockfileVersion 4 is not supported (1, 2 or 3)                                                            |
      | 6   | package-lock.json | lockfileVersion 3 alone                                                           | "packages" is missing                                                                                     |
      | 7   | package-lock.json | an entry that is a string                                                         | "packages" entry node_modules/foo is not an object                                                        |
      | 8   | package-lock.json | an installed entry without version                                                | "packages" entry node_modules/foo has no version                                                          |
      | 9   | package-lock.json | v1 with dependencies as an array                                                  | "dependencies" is not an object                                                                           |
      | 10  | package-lock.json | v1 with a nested entry without version                                            | "dependencies" entry foo > bar has no version                                                             |
      | 11  | pnpm-lock.yaml    | hello world                                                                       | document 1 has no top-level lockfileVersion                                                               |
      | 12  | pnpm-lock.yaml    | lockfileVersion 10.0 / importers:                                                 | document 1: lockfileVersion 10.0 is not supported (5.x, 6.x or 9.x)                                       |
      | 13  | pnpm-lock.yaml    | a second document without lockfileVersion                                         | document 2 has no top-level lockfileVersion                                                               |
      | 14  | pnpm-lock.yaml    | a dependency line without a colon                                                 | line 5 is not a YAML mapping: effect                                                                      |
      | 15  | pnpm-lock.yaml    | a line indented with a tab                                                        | line 3 is indented with a tab                                                                             |
      | 16  | pnpm-lock.yaml    | a package key without a version                                                   | line 3: package key effect has no version                                                                 |
      | 17  | pnpm-lock.yaml    | an importer dependency with a specifier only                                      | line 5: importers > . > dependencies > effect has no version                                              |
      | 18  | yarn.lock         | a block without the v1 header and without __metadata                              | neither a yarn v1 header nor __metadata                                                                   |
      | 19  | yarn.lock         | __metadata version 99                                                             | __metadata version 99 is not supported (4 to 8)                                                           |
      | 20  | yarn.lock         | __metadata without a version                                                      | __metadata has no version                                                                                 |
      | 21  | yarn.lock         | a header without the closing colon                                                | line 3 is not a block header: foo@^1.0.0                                                                  |
      | 22  | yarn.lock         | a block without version                                                           | block foo@^1.0.0 has no version                                                                           |
      | 23  | yarn.lock         | a block named foo                                                                 | block foo is not a package descriptor (name@range)                                                        |
      | 24  | yarn.lock         | an indented line before the first header                                          | line 2 is indented but belongs to no block                                                                |
      | 25  | pnpm-lock.yaml    | a document marker alone                                                           | the file has no YAML document                                                                             |
      | 26  | pnpm-lock.yaml    | packages with a scalar value                                                      | line 2: packages is not a map                                                                             |
      | 27  | pnpm-lock.yaml    | importer dependencies with a scalar value                                         | line 4: importers > . > dependencies is not a map                                                         |
      | 28  | pnpm-lock.yaml    | a list item under importer dependencies                                           | line 5: a list item under importers > . > dependencies                                                    |
      | 29  | pnpm-lock.yaml    | a list item under snapshots                                                       | line 3: a list item under snapshots                                                                       |
      | 30  | pnpm-lock.yaml    | a snapshot dependency with an empty map as value                                  | line 5: snapshots > foo@1.0.0 > dependencies > bar has no version                                         |
      | 31  | pnpm-lock.yaml    | v5 root dependencies with a scalar value                                          | line 2: dependencies is not a map                                                                         |
      | 32  | yarn.lock         | a classic dependency line without a range                                         | line 6 is not a dependency entry: effect                                                                  |
      | 33  | yarn.lock         | a dependency line indented six spaces                                             | line 6 has unexpected indentation                                                                         |
      | 34  | yarn.lock         | a line indented under the version field                                           | line 5 is indented under version, which is not a section                                                  |
      | 35  | yarn.lock         | a field indented three spaces                                                     | line 4 has unexpected indentation                                                                         |
      | 36  | yarn.lock         | berry dependencies with a value                                                   | line 6: dependencies is not a section                                                                     |
      | 37  | yarn.lock         | a berry dependency line without a colon                                           | line 7 is not a dependency entry: effect ^3.0.0                                                           |
      | 38  | yarn.lock         | a berry field without a colon                                                     | line 5 is not a field: version 1.0.0                                                                      |
      | 39  | package-lock.json | v1 that also has packages                                                         | lockfileVersion 1 has "packages", which only versions 2 and 3 have                                        |
      | 40  | package-lock.json | an entry whose dependencies are an array                                          | "packages" entry node_modules/foo: dependencies is not an object                                          |
      | 41  | package-lock.json | a root dependency whose range is a number                                         | "packages" entry "": dependencies entry foo is not a string                                               |
      | 42  | package-lock.json | an entry whose name is a number                                                   | "packages" entry node_modules/foo: name is not a string                                                   |
      | 43  | package-lock.json | v1 nested MAX_NPM_NESTING + 1 levels, and 100 000 levels                          | "dependencies" nest deeper than 256 levels                                                                |
      | 44  | pnpm-lock.yaml    | a second packages key                                                             | line 5: duplicate key packages                                                                            |
      | 45  | pnpm-lock.yaml    | a second dependencies key under one importer                                      | line 5: duplicate key importers > . > dependencies                                                        |
      | 46  | pnpm-lock.yaml    | dependencies indented under an importer whose value is an empty map               | line 4 is indented under importers > ., which has a value                                                 |
      | 47  | pnpm-lock.yaml    | an importer dependency without a package entry                                    | document 1: importers > . depends on effect@3.10.0, which has no entry in packages or snapshots           |
      | 48  | pnpm-lock.yaml    | a snapshot dependency without an entry                                            | document 1: snapshots > foo@1.0.0 depends on effect@3.10.0, which has no entry in packages or snapshots   |
      | 49  | package-lock.json | a root dependency without an entry                                                | "packages" entry "" depends on effect, which resolves to no entry (node_modules/effect)                   |
      | 50  | package-lock.json | a link without a resolved path                                                    | "packages" entry node_modules/app is a link without a resolved path                                       |
      | 51  | package-lock.json | a link whose target has no entry                                                  | "packages" entry node_modules/app links to packages/app, which has no entry                               |
      | 52  | yarn.lock         | a classic dependency that no block provides                                       | block foo@^1.0.0 depends on effect@^3.10.0, which no block provides                                       |
      | 53  | package-lock.json | a link to an entry that is itself a link                                          | "packages" entry node_modules/app links to node_modules/other, which is itself a link                     |
      | 54  | pnpm-lock.yaml    | an alias edge without an entry                                                    | document 1: snapshots > bar@1.0.0 depends on effect@3.10.0, which has no entry in packages or snapshots   |
      | 55  | pnpm-lock.yaml    | a v6 root dependency with a specifier only                                        | line 3: dependencies > effect has no version                                                              |
      | 56  | pnpm-lock.yaml    | packages written as block text                                                    | line 2: packages is not a map                                                                             |

  @RL-04
  Scenario: [RL-04] a file name the reader does not know is invalid (exceptional)
    Given a file named "bun.lock" or "package.json"
    When the reader reads it
    Then the reason is "<file> is not a lockfile this reader knows (pnpm-lock.yaml, package-lock.json, yarn.lock)"

  @RL-05
  Scenario: [RL-05] the reader and the walk are one walk
    Given every recognised lockfile of RL-01 and RL-02
    When both read it
    Then the chains of the walk equal the chains of the reader's items

  @RL-06
  Scenario: [RL-06] a boot dependency of pnpm without an entry makes the lockfile invalid (invalid, #905)
    Given a two-document pnpm lockfile whose first document names a version in packageManagerDependencies,
      and another one in configDependencies, that has no entry in that document
    When the reader reads each of them
    Then it returns the kind "invalid"
    And the reason names document 1, the importer and the dependency without an entry

  @RL-07
  Scenario: [RL-07] boot dependencies with their entries are read (#905)
    Given a two-document pnpm lockfile whose packageManagerDependencies and configDependencies all have entries
    When the reader reads it
    Then it returns the kind "ok" and no item

Unit tests are generated from this BDD description.
*/
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { MAX_NPM_NESTING, readLockfileEffects } from '../src/check/lockfile-reader.ts';
import { lockfileChains } from '../src/check/lockfile.ts';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../..');
const PNPM = 'pnpm-lock.yaml';
const NPM = 'package-lock.json';
const YARN = 'yarn.lock';
const FILES: readonly string[] = [PNPM, NPM, YARN];

const text = (...rows: readonly string[]): string => rows.join('\n');
const v9 = (...rows: readonly string[]): string => text("lockfileVersion: '9.0'", ...rows);
const v6 = (...rows: readonly string[]): string => text("lockfileVersion: '6.0'", ...rows);
const classic = (...rows: readonly string[]): string => text('# yarn lockfile v1', '', ...rows);
const berry = (...rows: readonly string[]): string =>
  text('__metadata:', '  version: 8', '', ...rows);
const npm = (lockfileVersion: number, packages: Readonly<Record<string, unknown>>): string =>
  JSON.stringify({ lockfileVersion, packages });

/** An npm v1 lockfile whose `dependencies` maps nest the given number of levels, built as text. */
const nestedV1 = (levels: number): string =>
  `{"lockfileVersion":1${',"dependencies":{"d":{"version":"1.0.0"'.repeat(levels)}${'}}'.repeat(levels)}}`;

/** A `packages` or `snapshots` entry of pnpm that only has a resolution. */
const resolved = (key: string): readonly string[] => [
  `  ${key}:`,
  '    resolution: {integrity: sha512-x}',
];

/** An importer dependency as pnpm 9 writes it. */
const locked = (name: string, specifier: string, version: string): readonly string[] => [
  `      ${name}:`,
  `        specifier: ${specifier}`,
  `        version: ${version}`,
];

/** A pnpm 9 project where `bar` has the given snapshot dependencies. */
const barProject = (keys: readonly string[], snapshots: readonly string[]): string =>
  v9(
    'importers:',
    '  .:',
    '    dependencies:',
    ...locked('bar', '^1.0.0', '1.0.0'),
    'packages:',
    ...keys.flatMap(resolved),
    'snapshots:',
    ...snapshots,
  );

const FOO_ROWS: readonly string[] = [
  'importers:',
  '  .:',
  '    dependencies:',
  ...locked('foo', '^1.0.0', '1.0.0'),
  'packages:',
  ...resolved('foo@1.0.0'),
];

const PROJECT = v9(...FOO_ROWS, 'snapshots:', '  foo@1.0.0: {}');

const CONFIG_ENTRY = locked('config-a', '1.0.0', '1.0.0');
const MANAGER_ENTRY = locked('pnpm', '12.6.0', '12.6.0');

/** The two documents pnpm writes: its own boot dependencies first, then the project. */
const bootLock = (config: readonly string[], manager: readonly string[]): string =>
  text(
    '---',
    v9(
      'importers:',
      '  .:',
      '    configDependencies:',
      ...config,
      '    packageManagerDependencies:',
      ...manager,
      'packages:',
      ...resolved('config-a@1.0.0'),
      ...resolved('pnpm@12.6.0'),
      'snapshots:',
      '  config-a@1.0.0: {}',
      '  pnpm@12.6.0: {}',
    ),
    '---',
    PROJECT,
  );

type Item = readonly [name: string, chain: string];
type Found = readonly [shape: string, file: string, source: string, items: readonly Item[]];
type Clean = readonly [shape: string, file: string, source: string];

const FOUND: readonly Found[] = [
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

const CLEAN: readonly Clean[] = [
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

const RECOGNISED: readonly Clean[] = [
  ...FOUND.map(([shape, file, source]): Clean => [shape, file, source]),
  ...CLEAN,
];

type Invalid = readonly [row: string, file: string, source: string, reason: string];
type Row = readonly [row: string, source: string, reason: string];

const inFile = (file: string, rows: readonly Row[]): readonly Invalid[] =>
  rows.map(([row, source, reason]): Invalid => [row, file, source, reason]);

const EMPTY: readonly Invalid[] = FILES.flatMap((file): readonly Invalid[] => [
  ['1', file, '', 'the file is empty'],
  ['1', file, '  \n   \n', 'the file is empty'],
]);

const TOO_DEEP = '"dependencies" nest deeper than 256 levels';

const NPM_INVALID: readonly Invalid[] = inFile(NPM, [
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

const PNPM_INVALID: readonly Invalid[] = inFile(PNPM, [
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
]);

const FOO_BLOCK: readonly string[] = ['foo@^1.0.0:', '  version "1.0.0"'];
const BERRY_FOO = '"foo@npm:^1.0.0":';

const YARN_INVALID: readonly Invalid[] = inFile(YARN, [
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

const BOOT_GAPS: readonly (readonly [field: string, dependency: string, source: string])[] = [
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

/** The chains of the reader's items; a lockfile it calls invalid fails the case with its reason. */
function readerChains(file: string, source: string): readonly string[] {
  const result = readLockfileEffects(file, source);
  if (result.kind === 'invalid') throw new Error(result.reason);
  return result.items.map((item) => item.chain);
}

describe('lockfile reader that fails closed', () => {
  it.each(FOUND)(
    '[RL-01] a recognised lockfile gives each Effect package with its real name and chain (%s)',
    (_shape, file, source, items) => {
      expect(readLockfileEffects(file, source)).toStrictEqual({
        kind: 'ok',
        items: items.map(([name, chain]) => ({ name, chain })),
      });
    },
  );

  it.each(CLEAN)(
    '[RL-02] a recognised lockfile without Effect packages gives no item (%s)',
    (_shape, file, source) => {
      expect(readLockfileEffects(file, source)).toStrictEqual({ kind: 'ok', items: [] });
    },
  );

  it.each([...EMPTY, ...NPM_INVALID, ...PNPM_INVALID, ...YARN_INVALID])(
    '[RL-03] a text the reader cannot prove it understands is invalid (row %s, %s)',
    (_row, file, source, reason) => {
      expect(readLockfileEffects(file, source)).toStrictEqual({ kind: 'invalid', reason });
    },
  );

  it.each(['bun.lock', 'package.json'])(
    '[RL-04] a file name the reader does not know is invalid (%s)',
    (file) => {
      expect(readLockfileEffects(file, PROJECT)).toStrictEqual({
        kind: 'invalid',
        reason: `${file} is not a lockfile this reader knows (pnpm-lock.yaml, package-lock.json, yarn.lock)`,
      });
    },
  );

  it.each(RECOGNISED)(
    '[RL-05] the reader and the walk are one walk (%s)',
    (_shape, file, source) => {
      const chains = readerChains(file, source);
      expect(lockfileChains(file, source)).toStrictEqual(chains);
    },
  );

  it.each(BOOT_GAPS)(
    '[RL-06] a boot dependency of pnpm without an entry makes the lockfile invalid (%s)',
    (_field, dependency, source) => {
      const reason: unknown = expect.stringMatching(
        new RegExp(
          `^document 1: importers > \\.[^\\n]* depends on ${dependency}, which has no entry in packages or snapshots$`,
        ),
      );
      expect(readLockfileEffects(PNPM, source)).toStrictEqual({ kind: 'invalid', reason });
    },
  );

  it('[RL-07] boot dependencies with their entries are read', () => {
    expect(readLockfileEffects(PNPM, bootLock(CONFIG_ENTRY, MANAGER_ENTRY))).toStrictEqual({
      kind: 'ok',
      items: [],
    });
  });
});
