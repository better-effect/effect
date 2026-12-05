import { describe, expect, it } from '@rstest/core';
import { lockfileChains } from '../src/check/lockfile.ts';

const text = (...rows: readonly string[]): string => rows.join('\n');

const json = (lock: Readonly<Record<string, unknown>>): string => JSON.stringify(lock, null, 2);

/** Document 1 of LW-01: the lockfile pnpm writes for its own install. */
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

/** Document 2 of LW-01: the project, where `foo` pulls in `effect`. */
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

/** One pnpm document whose importer depends directly on each of the given `[name, version]` packages. */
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

  it.each(ALIASES_AWAY_FROM_EFFECT)(
    '[LW-07] an alias named like Effect that points to another package is not reported (%s)',
    (_lockfile, file, lock) => {
      expect(lockfileChains(file, lock)).toStrictEqual([]);
    },
  );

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
});
