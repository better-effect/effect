import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { unreachable } from '@better-effect/core';
import { describe, expect, it } from '@rstest/core';
import { isRecord } from '@better-effect/kernel/guards';

const ROOT = path.resolve(import.meta.dirname, '../../../..');
const PACKAGE_DIR = path.join(ROOT, 'packages/sql-pg');
const CHILD_TIMEOUT_MS = 30_000;

const PACKAGE_FILES: readonly string[] = [
  'README.md',
  'package.json',
  'project.json',
  'rslib.config.ts',
  'rstest.config.ts',
  'src/airlock/classify.ts',
  'src/airlock/failures.ts',
  'src/index.ts',
  'tsconfig.dts.json',
  'tsconfig.json',
  'tsconfig.lib.json',
  'tsconfig.spec.json',
];

const PUBLISHED_ENTRY = {
  types: './dist/index.d.ts',
  import: './dist/index.js',
  default: './dist/index.js',
};
const SOURCE_ENTRY = { '@better-effect/source': './src/index.ts', ...PUBLISHED_ENTRY };

function record(value: unknown): Readonly<Record<string, unknown>> {
  return isRecord(value) ? value : unreachable('expected a JSON object');
}

function readObject(file: string): Readonly<Record<string, unknown>> {
  return record(JSON.parse(readFileSync(file, 'utf8')));
}

const manifestOf = (): Readonly<Record<string, unknown>> =>
  readObject(path.join(PACKAGE_DIR, 'package.json'));

describe('sql-pg/package', () => {
  it('[SPS-423-01] [regression] each file of the package skeleton exists', () => {
    const missing = PACKAGE_FILES.filter((file) => !existsSync(path.join(PACKAGE_DIR, file)));
    expect(missing).toStrictEqual([]);
  });

  it('[SPS-423-02] [regression] the export map has the source entry, and the published one does not', () => {
    const manifest = manifestOf();
    expect(manifest['name']).toBe('@better-effect/sql-pg');
    expect(manifest['exports']).toStrictEqual({
      '.': SOURCE_ENTRY,
      './package.json': './package.json',
    });
    expect(record(manifest['publishConfig'])['exports']).toStrictEqual({
      '.': PUBLISHED_ENTRY,
      './package.json': './package.json',
    });
  });

  it('[SPS-423-03] [regression] core is a peer dependency and a dev dependency', () => {
    const manifest = manifestOf();
    expect(record(manifest['peerDependencies'])['@better-effect/core']).toBe('workspace:^');
    expect(record(manifest['devDependencies'])['@better-effect/core']).toBe('workspace:*');
  });

  it('[SPS-423-04] [regression] the published files hold the build, the README, the doc pages and the airlock sources', () => {
    expect(manifestOf()['files']).toStrictEqual(['dist', 'README.md', 'docs', 'src/airlock']);
  });

  it('[SPS-423-05] [regression] the size gate knows the package and its kit subpath', () => {
    const budgets = readObject(path.join(ROOT, 'tools/scripts/size-budgets.json'));
    expect(budgets['sql-pg']).toStrictEqual({ entry: 'packages/sql-pg/dist/index.js' });
    expect(budgets['kit/sql-pg']).toStrictEqual({
      entry: 'packages/kit/dist/sql-pg.js',
      standalone: true,
    });
  });

  it('[SPS-423-06] [regression] the package tsconfig references its library and its spec project', () => {
    expect(readObject(path.join(PACKAGE_DIR, 'tsconfig.json'))['references']).toStrictEqual([
      { path: './tsconfig.lib.json' },
      { path: './tsconfig.spec.json' },
    ]);
  });

  it('[SPS-423-07] [regression] the public entry has named exports only', () => {
    const entry = readFileSync(path.join(PACKAGE_DIR, 'src/index.ts'), 'utf8');
    expect(entry).not.toMatch(/export\s+(?:type\s+)?\*/u);
  });

  it('[SPS-423-08] [regression] the package name resolves to the source entry', () => {
    const script = "process.stdout.write(import.meta.resolve('@better-effect/sql-pg'));";
    const child = spawnSync(
      process.execPath,
      ['--conditions=@better-effect/source', '--input-type=module', '-e', script],
      { cwd: PACKAGE_DIR, encoding: 'utf8', timeout: CHILD_TIMEOUT_MS },
    );
    const entry = realpathSync(path.join(PACKAGE_DIR, 'src/index.ts'));
    expect(child).toMatchObject({ status: 0, stdout: pathToFileURL(entry).href });
  });
});
