import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import type { PackageFinding } from '../package-check.ts';
import { valueOf } from './support/api-map-results.ts';
import {
  ADD_TYPES,
  BASE_EXPORTS,
  BASE_PUBLISHED,
  ENTRY_WITHOUT_TYPES,
  NO_TYPES,
  inBothMaps,
  manifestRecord,
} from './support/package-check-fixtures.ts';
import { loadPackageCheck } from './support/package-check-module.ts';

const { checkPackages, formatFinding } = await loadPackageCheck();

const PRIVATE_NAME = '@demo/internal';
const FIELDS = ['dependencies', 'peerDependencies', 'optionalDependencies'] as const;

const published = (name: string, fields: Readonly<Record<string, unknown>> = {}): unknown => ({
  ...manifestRecord(name),
  ...fields,
});

const internal = (name: string, fields: Readonly<Record<string, unknown>> = {}): unknown => ({
  ...manifestRecord(name),
  private: true,
  ...fields,
});

const privateFinding = (packageName: string, field: string, dep: string): PackageFinding => ({
  packageName,
  field: `${field}["${dep}"]`,
  problem: `depends on the private workspace package ${dep}`,
  fix: `publish ${dep} or move it to devDependencies`,
});

async function findingsIn(
  folders: Readonly<Record<string, unknown>>,
): Promise<readonly PackageFinding[]> {
  const root = mkdtempSync(path.join(tmpdir(), 'package-check-private-'));
  try {
    for (const [folder, content] of Object.entries(folders)) {
      mkdirSync(path.join(root, folder), { recursive: true });
      writeFileSync(path.join(root, folder, 'package.json'), JSON.stringify(content));
    }
    return valueOf(await checkPackages(root)).findings;
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

describe('package-check private dependencies', () => {
  for (const [id, field] of [
    ['PDK-01', FIELDS[0]],
    ['PDK-02', FIELDS[1]],
    ['PDK-03', FIELDS[2]],
  ] as const) {
    it(`[${id}] a published package that lists a private package in ${field} is a finding (invalid)`, async () => {
      const found = await findingsIn({
        app: published('@demo/app', { [field]: { [PRIVATE_NAME]: 'workspace:*' } }),
        internal: internal(PRIVATE_NAME),
      });
      const expected = privateFinding('@demo/app', field, PRIVATE_NAME);
      expect(found).toStrictEqual([expected]);
      expect(formatFinding(expected)).toBe(
        `@demo/app ${field}["${PRIVATE_NAME}"]: depends on the private workspace package ${PRIVATE_NAME} | fix: publish ${PRIVATE_NAME} or move it to devDependencies`,
      );
    });
  }

  it('[PDK-04] [regression] a private package in devDependencies is not a finding', async () => {
    const found = await findingsIn({
      app: published('@demo/app', { devDependencies: { [PRIVATE_NAME]: 'workspace:*' } }),
      internal: internal(PRIVATE_NAME),
    });
    expect(found).toStrictEqual([]);
  });

  it('[PDK-05] [regression] a published package that depends on a published one is not a finding', async () => {
    const found = await findingsIn({
      app: published('@demo/app', { dependencies: { '@demo/lib': 'workspace:*' } }),
      lib: published('@demo/lib'),
    });
    expect(found).toStrictEqual([]);
  });

  it('[PDK-06] [regression] a private package that depends on a private one is not checked', async () => {
    const found = await findingsIn({
      app: internal('@demo/app', { dependencies: { [PRIVATE_NAME]: 'workspace:*' } }),
      internal: internal(PRIVATE_NAME),
    });
    expect(found).toStrictEqual([]);
  });

  it('[PDK-07] several entries are reported once each, in folder, field and manifest order (invalid)', async () => {
    const [first, second] = ['@demo/first', '@demo/second'];
    const found = await findingsIn({
      a: published('@demo/a', {
        optionalDependencies: { [second]: '1.0.0' },
        peerDependencies: { [first]: '1.0.0' },
        dependencies: { [second]: 'workspace:*', [first]: 'workspace:*' },
      }),
      b: published('@demo/b', { dependencies: { [first]: 'workspace:*' } }),
      first: internal(first),
      second: internal(second),
    });
    expect(found).toStrictEqual([
      privateFinding('@demo/a', 'dependencies', second),
      privateFinding('@demo/a', 'dependencies', first),
      privateFinding('@demo/a', 'peerDependencies', first),
      privateFinding('@demo/a', 'optionalDependencies', second),
      privateFinding('@demo/b', 'dependencies', first),
    ]);
  });

  it('[PDK-08] [regression] a dependency that is not in the folder is not judged (exceptional)', async () => {
    const found = await findingsIn({
      app: published('@demo/app', {
        dependencies: { '@external/tool': '^1.0.0', [PRIVATE_NAME]: 'workspace:*' },
      }),
    });
    expect(found).toStrictEqual([]);
  });

  it('[PDK-09] [regression] a dependency field that is not an object is skipped (exceptional)', async () => {
    const found = await findingsIn({
      app: published('@demo/app', {
        dependencies: PRIVATE_NAME,
        peerDependencies: null,
        optionalDependencies: [PRIVATE_NAME],
      }),
      internal: internal(PRIVATE_NAME),
    });
    expect(found).toStrictEqual([]);
  });

  it('[PDK-10] export findings come before private dependency findings (invalid)', async () => {
    const broken = { './extra': ENTRY_WITHOUT_TYPES };
    const found = await findingsIn({
      a: {
        ...manifestRecord('@demo/a', broken),
        dependencies: { [PRIVATE_NAME]: 'workspace:*' },
      },
      b: manifestRecord('@demo/b', broken),
      internal: internal(PRIVATE_NAME),
    });
    const exportFindings = (packageName: string): readonly PackageFinding[] =>
      inBothMaps(NO_TYPES, ADD_TYPES).map((entry) => ({ ...entry, packageName }));
    expect(found).toStrictEqual([
      ...exportFindings('@demo/a'),
      ...exportFindings('@demo/b'),
      privateFinding('@demo/a', 'dependencies', PRIVATE_NAME),
    ]);
  });

  it('[PDK-11] [regression] a name that only starts like a private name is not a finding (exceptional)', async () => {
    const found = await findingsIn({
      app: published('@demo/app', {
        dependencies: { [`${PRIVATE_NAME}-extra`]: '^1.0.0', '@demo/intern': '^1.0.0' },
      }),
      internal: internal(PRIVATE_NAME),
    });
    expect(found).toStrictEqual([]);
  });

  it('[PDK-12] a private package without a name is known by its folder name (exceptional)', async () => {
    const found = await findingsIn({
      app: published('@demo/app', { dependencies: { shared: 'workspace:*' } }),
      shared: {
        private: true,
        exports: BASE_EXPORTS,
        publishConfig: { exports: BASE_PUBLISHED },
      },
    });
    expect(found).toStrictEqual([privateFinding('@demo/app', 'dependencies', 'shared')]);
  });
});
