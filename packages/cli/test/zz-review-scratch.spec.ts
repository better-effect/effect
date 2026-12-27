import { describe, expect, it } from '@rstest/core';
import { readLockfileEffects } from '../src/check/lockfile-reader.ts';

const text = (...rows: readonly string[]): string => rows.join('\n');
const LOCAL = 'file:../local.tgz';
const PROJ = 'proj%40workspace%3A.';

const pnpm = (format: string, first: string, second: string): string =>
  text(
    `lockfileVersion: '${format}'`,
    'dependencies:',
    '  local:',
    `    specifier: ${LOCAL}`,
    `    version: ${LOCAL}`,
    'packages:',
    `  ${LOCAL}:`,
    `    name: ${first}`,
    '    version: 3.10.0',
    'snapshots:',
    `  ${LOCAL}:`,
    `    name: ${second}`,
    '    version: 3.10.0',
  );

const block = (header: string, ...fields: readonly string[]): readonly string[] => [
  `"${header}":`,
  '  version: 3.10.0',
  ...fields,
  '',
];
const resolution = (value: string): string => `  resolution: "${value}"`;
const berry = (...rows: readonly string[]): string =>
  text('__metadata:', '  version: 8', '', ...rows);
const workspace = (range: string, ...resolutions: readonly string[]): readonly string[] =>
  block(
    'proj@workspace:.',
    ...resolutions.map(resolution),
    '  dependencies:',
    `    local: "${range}"`,
  );
const bound = (range: string, locator: string, ...names: readonly string[]): readonly string[] =>
  block(
    `local@${range}::locator=${locator}`,
    ...names.map((name) => resolution(`${name}@${range}`)),
  );
const PARENT = 'proj@workspace:.';

const INVALID: readonly (readonly [string, string, string])[] = [
  ['v6 other then effect', 'pnpm-lock.yaml', pnpm('6.0', 'other', 'effect')],
  ['v6 effect then other', 'pnpm-lock.yaml', pnpm('6.0', 'effect', 'other')],
  ['v5 other then effect', 'pnpm-lock.yaml', pnpm('5.4', 'other', 'effect')],
  ['v5 effect then other', 'pnpm-lock.yaml', pnpm('5.4', 'effect', 'other')],
  [
    'two resolution fields',
    'yarn.lock',
    berry(...bound(LOCAL, PROJ, 'effect', 'other'), ...workspace(LOCAL, PARENT)),
  ],
  [
    'repeated bound block',
    'yarn.lock',
    berry(
      ...bound(LOCAL, PROJ, 'effect'),
      ...bound(LOCAL, PROJ, 'other'),
      ...workspace(LOCAL, PARENT),
    ),
  ],
  [
    'two parent resolutions',
    'yarn.lock',
    berry(...bound(LOCAL, PROJ, 'effect'), ...workspace(LOCAL, 'other@workspace:.', PARENT)),
  ],
  ['no parent resolution', 'yarn.lock', berry(...bound(LOCAL, '', 'other'), ...workspace(LOCAL))],
  [
    'lone surrogate parent',
    'yarn.lock',
    berry(
      ...bound(LOCAL, 'proj%40workspace%3A%EF%BF%BD', 'other'),
      ...workspace(LOCAL, 'proj@workspace:\uD800'),
    ),
  ],
];

describe('scratch cases of the code review', () => {
  it.each(INVALID)('is invalid: %s', (_case, file, source) => {
    expect(readLockfileEffects(file, source).kind).toBe('invalid');
  });

  it('reads a comma inside a local path', () => {
    const range = 'file:../a,b.tgz';
    const source = berry(...bound(range, PROJ, 'effect'), ...workspace(range, PARENT));
    expect(readLockfileEffects('yarn.lock', source)).toStrictEqual({
      kind: 'ok',
      items: [{ name: 'effect', chain: 'proj@3.10.0 > effect@3.10.0' }],
    });
  });
});
