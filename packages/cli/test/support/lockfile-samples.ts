export const PNPM = 'pnpm-lock.yaml';

export const NPM = 'package-lock.json';

export const YARN = 'yarn.lock';

export const FILES: readonly string[] = [PNPM, NPM, YARN];

export const text = (...rows: readonly string[]): string => rows.join('\n');

export const v9 = (...rows: readonly string[]): string => text("lockfileVersion: '9.0'", ...rows);

export const v6 = (...rows: readonly string[]): string => text("lockfileVersion: '6.0'", ...rows);

export const classic = (...rows: readonly string[]): string =>
  text('# yarn lockfile v1', '', ...rows);

export const berry = (...rows: readonly string[]): string =>
  text('__metadata:', '  version: 8', '', ...rows);

export const npm = (lockfileVersion: number, packages: Readonly<Record<string, unknown>>): string =>
  JSON.stringify({ lockfileVersion, packages });

export const nestedV1 = (levels: number): string =>
  `{"lockfileVersion":1${',"dependencies":{"d":{"version":"1.0.0"'.repeat(levels)}${'}}'.repeat(levels)}}`;

export const resolved = (key: string): readonly string[] => [
  `  ${key}:`,
  '    resolution: {integrity: sha512-x}',
];

export const locked = (name: string, specifier: string, version: string): readonly string[] => [
  `      ${name}:`,
  `        specifier: ${specifier}`,
  `        version: ${version}`,
];

export const barProject = (keys: readonly string[], snapshots: readonly string[]): string =>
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

export const FOO_ROWS: readonly string[] = [
  'importers:',
  '  .:',
  '    dependencies:',
  ...locked('foo', '^1.0.0', '1.0.0'),
  'packages:',
  ...resolved('foo@1.0.0'),
];

export const PROJECT = v9(...FOO_ROWS, 'snapshots:', '  foo@1.0.0: {}');

export const CONFIG_ENTRY = locked('config-a', '1.0.0', '1.0.0');

export const MANAGER_ENTRY = locked('pnpm', '12.6.0', '12.6.0');

export const bootLock = (config: readonly string[], manager: readonly string[]): string =>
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
