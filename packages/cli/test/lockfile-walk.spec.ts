import { describe, expect, it } from '@rstest/core';
import { lockfileChains } from '../src/check/lockfile.ts';
import { locked, resolved, v6, v9 } from './support/lockfile-samples.ts';

const text = (...rows: readonly string[]): string => rows.join('\n');

const json = (lock: Readonly<Record<string, unknown>>): string => JSON.stringify(lock, null, 2);

const PNPM_SELF_ROWS: readonly string[] = [
  "lockfileVersion: '9.0'",
  'importers:',
  '  .:',
  '    packageManagerDependencies:',
  '      pnpm:',
  '        specifier: 12.6.0',
  '        version: 12.6.0',
  'packages:',
  '  pnpm@12.6.0:',
  '    resolution: {integrity: sha512-aaa}',
  'snapshots:',
  '  pnpm@12.6.0: {}',
];

const PNPM_PROJECT_ROWS: readonly string[] = [
  "lockfileVersion: '9.0'",
  'importers:',
  '  .:',
  '    dependencies:',
  '      foo:',
  '        specifier: 1.0.0',
  '        version: 1.0.0',
  'packages:',
  '  foo@1.0.0:',
  '    resolution: {integrity: sha512-bbb}',
  '  effect@3.10.0:',
  '    resolution: {integrity: sha512-ccc}',
  'snapshots:',
  '  foo@1.0.0:',
  '    dependencies:',
  '      effect: 3.10.0',
  '  effect@3.10.0: {}',
];

function directDocument(packages: readonly (readonly [string, string])[]): readonly string[] {
  return [
    "lockfileVersion: '9.0'",
    'importers:',
    '  .:',
    '    dependencies:',
    ...packages.flatMap(([name, version]) => [
      `      '${name}':`,
      `        specifier: ${version}`,
      `        version: ${version}`,
    ]),
    'packages:',
    ...packages.flatMap(([name, version]) => [
      `  '${name}@${version}':`,
      '    resolution: {integrity: sha512-ddd}',
    ]),
    'snapshots:',
    ...packages.map(([name, version]) => `  '${name}@${version}': {}`),
  ];
}

const BERRY_LOCK = text(
  '__metadata:',
  '  version: 8',
  '  cacheKey: 10',
  '',
  '"local@npm:effect@3.10.0":',
  '  version: 3.10.0',
  '',
  '"effect@npm:3.8.0":',
  '  version: 3.8.0',
  '',
  '"foo@npm:^1.0.0":',
  '  version: 1.0.0',
  '  dependencies:',
  '    effect: "npm:^3.10.0"',
  '',
  '"effect@npm:^3.9.0, effect@npm:^3.10.0":',
  '  version: 3.10.0',
  '',
);

const ALIASES_AWAY_FROM_EFFECT: readonly (readonly [string, string, string])[] = [
  [
    'npm v3',
    'package-lock.json',
    json({
      lockfileVersion: 3,
      packages: {
        '': { dependencies: { effect: 'npm:lodash@4.17.21' } },
        'node_modules/effect': { name: 'lodash', version: '4.17.21' },
      },
    }),
  ],
  [
    'npm v1',
    'package-lock.json',
    json({ lockfileVersion: 1, dependencies: { effect: { version: 'npm:lodash@4.17.21' } } }),
  ],
  [
    'yarn classic',
    'yarn.lock',
    text('# yarn lockfile v1', '', '"effect@npm:lodash@^4.17.21":', '  version "4.17.21"', ''),
  ],
];

const v5 = (roots: readonly string[], ...packages: readonly (readonly string[])[]): string =>
  text(
    'lockfileVersion: 5.4',
    'dependencies:',
    ...roots.map((root) => `  ${root}`),
    'packages:',
    ...packages.flat(),
  );

const onEffect = (key: string, version: string): readonly string[] => [
  ...resolved(key),
  '    dependencies:',
  `      effect: ${version}`,
];

const v6Foo = (name: string, version: string): string =>
  v6(
    'dependencies:',
    ...locked(name, '1.0.0', version),
    'packages:',
    ...onEffect(`/${name.replaceAll("'", '')}@${version}`, '3.10.0'),
    ...resolved('/effect@3.10.0'),
  );

const v9Foo = (name: string, version: string): string =>
  v9(
    'importers:',
    '  .:',
    '    dependencies:',
    ...locked(name, '1.0.0', version),
    'packages:',
    ...resolved('effect@3.10.0'),
    'snapshots:',
    `  ${name.replaceAll("'", '')}@${version}:`,
    '    dependencies:',
    '      effect: 3.10.0',
    '  effect@3.10.0: {}',
  );

const V5_PEER_SUFFIXES: readonly (readonly [string, string, string, string])[] = [
  ['one peer', 'foo: 1.0.0_bar@2.0.0', '/foo/1.0.0_bar@2.0.0', 'foo@1.0.0'],
  [
    'a scoped name',
    "'@scope/foo': 1.0.0_bar@2.0.0",
    '/@scope/foo/1.0.0_bar@2.0.0',
    '@scope/foo@1.0.0',
  ],
  [
    'a scoped peer and a second peer',
    'foo: 1.0.0_@babel+core@7.0.0+bar@2.0.0',
    '/foo/1.0.0_@babel+core@7.0.0+bar@2.0.0',
    'foo@1.0.0',
  ],
  ['a hash', 'foo: 1.0.0_biqbaboplf', '/foo/1.0.0_biqbaboplf', 'foo@1.0.0'],
  ['a prerelease', 'foo: 1.0.0-rc.1_bar@2.0.0', '/foo/1.0.0-rc.1_bar@2.0.0', 'foo@1.0.0-rc.1'],
  [
    'a name with an underscore',
    'string_decoder: 1.3.0_bar@2.0.0',
    '/string_decoder/1.3.0_bar@2.0.0',
    'string_decoder@1.3.0',
  ],
  ['an alias', 'my-foo: /foo/1.0.0_bar@2.0.0', '/foo/1.0.0_bar@2.0.0', 'foo@1.0.0'],
];

const V6_V9_KEYS: readonly (readonly [string, string, string])[] = [
  ['v6', v6Foo('foo', '1.0.0(bar@2.0.0)'), 'foo@1.0.0'],
  ['v9', v9Foo('foo', '1.0.0(bar@2.0.0)'), 'foo@1.0.0'],
  ['v6, scoped', v6Foo("'@scope/foo'", '1.0.0(@scope/a_b@2.0.0)'), '@scope/foo@1.0.0'],
  ['v9, scoped', v9Foo("'@scope/foo'", '1.0.0(@scope/a_b@2.0.0)'), '@scope/foo@1.0.0'],
  ['v9, a folder with an underscore', v9Foo('foo', 'file:../foo_bar'), 'foo@file:../foo_bar'],
];

describe('lockfile walk', () => {
  it('[LW-01] an Effect package that only the second pnpm document holds is reported with its chain', () => {
    const lock = text('---', ...PNPM_SELF_ROWS, '---', ...PNPM_PROJECT_ROWS, '');
    expect(lockfileChains('pnpm-lock.yaml', lock)).toStrictEqual(['foo@1.0.0 > effect@3.10.0']);
  });

  it('[LW-02] the chains of both pnpm documents are joined, sorted and without duplicates', () => {
    const lock = text(
      '---',
      ...directDocument([['@effect/platform', '0.70.0']]),
      '---',
      ...directDocument([
        ['effect', '3.10.0'],
        ['@effect/platform', '0.70.0'],
      ]),
      '',
    );
    expect(lockfileChains('pnpm-lock.yaml', lock)).toStrictEqual([
      '@effect/platform@0.70.0',
      'effect@3.10.0',
    ]);
    const effectMetFirst = text(
      '---',
      ...directDocument([['effect', '3.10.0']]),
      '---',
      ...directDocument([
        ['effect', '3.10.0'],
        ['@effect/platform', '0.70.0'],
      ]),
      '',
    );
    expect(lockfileChains('pnpm-lock.yaml', effectMetFirst)).toStrictEqual([
      '@effect/platform@0.70.0',
      'effect@3.10.0',
    ]);
  });

  it('[LW-03] aliases in an npm v3 lockfile are reported under the real package name', () => {
    const lock = json({
      lockfileVersion: 3,
      packages: {
        '': { dependencies: { local: 'npm:effect@3.10.0', foo: '^1.0.0' } },
        'node_modules/local': { name: 'effect', version: '3.10.0' },
        'node_modules/foo': {
          version: '1.0.0',
          dependencies: { plat: 'npm:@effect/platform@^0.70.0' },
        },
        'node_modules/foo/node_modules/plat': { name: '@effect/platform', version: '0.70.0' },
      },
    });
    expect(lockfileChains('package-lock.json', lock)).toStrictEqual([
      'effect@3.10.0',
      'foo@1.0.0 > @effect/platform@0.70.0',
    ]);
  });

  it('[LW-04] aliases in an npm v1 lockfile are reported under the real package name', () => {
    const lock = json({
      lockfileVersion: 1,
      dependencies: {
        local: { version: 'npm:effect@3.10.0' },
        foo: {
          version: '1.0.0',
          dependencies: { plat: { version: 'npm:@effect/platform@0.70.0' } },
        },
      },
    });
    expect(lockfileChains('package-lock.json', lock)).toStrictEqual([
      'effect@3.10.0',
      'foo@1.0.0 > @effect/platform@0.70.0',
    ]);
  });

  it('[LW-05] aliases in a yarn classic lockfile are reported under the real package name', () => {
    const lock = text(
      '# yarn lockfile v1',
      '',
      'foo@^1.0.0:',
      '  version "1.0.0"',
      '  dependencies:',
      '    local "npm:effect@^3.10.0"',
      '',
      '"local@npm:effect@^3.10.0":',
      '  version "3.10.0"',
      '',
      '"plat@npm:@effect/platform@^0.70.0", "plat@npm:@effect/platform@^0.70.1":',
      '  version "0.70.1"',
      '',
    );
    expect(lockfileChains('yarn.lock', lock)).toStrictEqual([
      '@effect/platform@0.70.1',
      'foo@1.0.0 > effect@3.10.0',
    ]);
  });

  it('[LW-06] aliases and quoted descriptor groups in a yarn berry lockfile are read', () => {
    expect(lockfileChains('yarn.lock', BERRY_LOCK)).toStrictEqual([
      'effect@3.10.0',
      'effect@3.8.0',
      'foo@1.0.0 > effect@3.10.0',
    ]);
  });

  for (const [lockfile, file, lock] of ALIASES_AWAY_FROM_EFFECT) {
    it(`[LW-07] an alias named like Effect that points to another package is not reported (${lockfile})`, () => {
      expect(lockfileChains(file, lock)).toStrictEqual([]);
    });
  }

  it('[LW-08] [regression] inputs without a second document, an alias or a quoted group are read as before', () => {
    const npmLock = json({
      lockfileVersion: 3,
      packages: {
        '': { dependencies: { foo: '^1.0.0' } },
        'node_modules/foo': { version: '1.0.0', dependencies: { effect: '^3.10.0' } },
        'node_modules/effect': { version: '3.10.0' },
      },
    });
    expect(lockfileChains('pnpm-lock.yaml', text(...PNPM_PROJECT_ROWS, ''))).toStrictEqual([
      'foo@1.0.0 > effect@3.10.0',
    ]);
    expect(lockfileChains('package-lock.json', npmLock)).toStrictEqual([
      'foo@1.0.0 > effect@3.10.0',
    ]);
    expect(() => lockfileChains('package-lock.json', '{')).toThrow(SyntaxError);
    expect(lockfileChains('package-lock.json', '[]')).toStrictEqual([]);
  });

  for (const [shape, root, key, parent] of V5_PEER_SUFFIXES) {
    it(`[LW-12] a pnpm v5 package with a peer suffix has its own name, version and edge (${shape})`, () => {
      const lock = v5([root], onEffect(key, '3.10.0'), resolved('/effect/3.10.0'));
      expect(lockfileChains('pnpm-lock.yaml', lock)).toStrictEqual([`${parent} > effect@3.10.0`]);
    });
  }

  it('[LW-13] an Effect package with a peer suffix is reported under its own name', () => {
    const lock = v5(
      ["'@effect/platform': 0.70.0_effect@3.10.0"],
      resolved('/@effect/platform/0.70.0_effect@3.10.0'),
    );
    expect(lockfileChains('pnpm-lock.yaml', lock)).toStrictEqual(['@effect/platform@0.70.0']);
  });

  it('[LW-14] two peer variants of one pnpm v5 package keep their own edges', () => {
    const lock = v5(
      ['foo: 1.0.0_bar@1.0.0', 'baz: 1.0.0'],
      onEffect('/foo/1.0.0_bar@1.0.0', '3.10.0'),
      onEffect('/foo/1.0.0_bar@2.0.0', '3.9.0'),
      [...resolved('/baz/1.0.0'), '    dependencies:', '      foo: 1.0.0_bar@2.0.0'],
      resolved('/effect/3.10.0'),
      resolved('/effect/3.9.0'),
    );
    expect(lockfileChains('pnpm-lock.yaml', lock)).toStrictEqual([
      'baz@1.0.0 > foo@1.0.0 > effect@3.9.0',
      'foo@1.0.0 > effect@3.10.0',
    ]);
  });

  for (const [shape, lock, parent] of V6_V9_KEYS) {
    it(`[LW-15] [regression] a pnpm v6 or v9 key is read as before (${shape})`, () => {
      expect(lockfileChains('pnpm-lock.yaml', lock)).toStrictEqual([`${parent} > effect@3.10.0`]);
    });
  }
});
