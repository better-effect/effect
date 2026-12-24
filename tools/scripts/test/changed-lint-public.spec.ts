import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from '@rstest/core';
import { publicExportsOf } from '../changed-lint-public.ts';

const REPOSITORY = path.resolve(import.meta.dirname, '../../..');
const RETRY_FILE = 'packages/schedule/src/retry.ts';
const RETRY_NAMES = ['DEFAULT_RETRY_AFTER', 'RetryOptions', 'RetrySafe', 'retry'];
const MIRROR_TYPES = [
  'StandardPathSegment',
  'StandardIssue',
  'StandardResult',
  'StandardSchema',
  'StandardJSONSchemaOptions',
  'StandardJSONSchema',
];

const temporary: string[] = [];

function rootWith(files: Readonly<Record<string, string>>): string {
  const folder = realpathSync(mkdtempSync(path.join(tmpdir(), 'repo-public-exports-')));
  temporary.push(folder);
  for (const [relative, text] of Object.entries(files)) {
    const file = path.join(folder, relative);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, text);
  }
  return folder;
}

function packageManifest(exports: unknown): string {
  return JSON.stringify({ name: 'fixture', exports });
}

afterAll(() => {
  for (const folder of temporary) rmSync(folder, { recursive: true, force: true });
});

describe('[repo-public-exports] the public exports of the package entries', () => {
  it('[RPE-01] lists each declaring file of each package entry with its sorted names (valid)', () => {
    const root = rootWith({
      'packages/alpha/package.json': packageManifest({ '.': './src/index.ts' }),
      'packages/alpha/src/index.ts': 'export function hello(): void {}\nexport const b = 1;\n',
      'packages/beta/package.json': packageManifest({
        './internal': { '@better-effect/source': './src/internal.ts', default: './dist/i.js' },
      }),
      'packages/beta/src/internal.ts': 'export interface Shape {}\n',
    });
    expect(publicExportsOf(root)).toStrictEqual({
      'packages/alpha/src/index.ts': ['b', 'hello'],
      'packages/beta/src/internal.ts': ['Shape'],
    });
  });

  it('[RPE-02] [regression] two calls on the same root give equal results with sorted keys (valid)', () => {
    const root = rootWith({
      'packages/zeta/package.json': packageManifest({ '.': './src/z.ts' }),
      'packages/zeta/src/z.ts': 'export const z = 1;\n',
      'packages/alpha/package.json': packageManifest({ '.': './src/a.ts' }),
      'packages/alpha/src/a.ts': 'export const a = 1;\n',
    });
    const first = publicExportsOf(root);
    expect(first).toStrictEqual(publicExportsOf(root));
    expect(Object.keys(first)).toStrictEqual(Object.keys(first).toSorted());
  });

  it('[RPE-03] a name re-exported through two barrels is listed under the declaring file only (valid)', () => {
    const root = rootWith({
      'packages/a/package.json': packageManifest({ '.': './src/index.ts' }),
      'packages/a/src/index.ts': "export { Name } from './barrel.ts';\n",
      'packages/a/src/barrel.ts': "export { Name } from './impl.ts';\n",
      'packages/a/src/impl.ts': 'export interface Name {}\n',
    });
    expect(publicExportsOf(root)).toStrictEqual({ 'packages/a/src/impl.ts': ['Name'] });
  });

  it('[RPE-04] an alias in a re-export lists the declared name under the declaring file (valid)', () => {
    const root = rootWith({
      'packages/a/package.json': packageManifest({ '.': './src/index.ts' }),
      'packages/a/src/index.ts': "export { inner as outer } from './x.ts';\n",
      'packages/a/src/x.ts': 'export const inner = 1;\n',
    });
    expect(publicExportsOf(root)).toStrictEqual({ 'packages/a/src/x.ts': ['inner'] });
  });

  it('[RPE-05] an imported name in a local export list goes to the module it comes from, a local one stays in the entry (valid)', () => {
    const root = rootWith({
      'packages/a/package.json': packageManifest({ '.': './src/index.ts' }),
      'packages/a/src/index.ts': "import { a } from './x.ts';\nconst b = 1;\nexport { a, b };\n",
      'packages/a/src/x.ts': 'export const a = 1;\n',
    });
    expect(publicExportsOf(root)).toStrictEqual({
      'packages/a/src/index.ts': ['b'],
      'packages/a/src/x.ts': ['a'],
    });
  });

  it('[RPE-06] a ./package.json target, a wildcard target and a non-ts target add no entry, and a folder with no package.json is skipped (invalid input)', () => {
    const root = rootWith({
      'packages/a/package.json': packageManifest({
        './package.json': './package.json',
        './presets/*': './presets/*.ts',
        './data': './data.json',
      }),
      'packages/a/data.json': '{}\n',
      'packages/bare/src/index.ts': 'export const hidden = 1;\n',
      'packages/b/package.json': packageManifest({ '.': './src/b.ts' }),
      'packages/b/src/b.ts': 'export const kept = 1;\n',
    });
    expect(publicExportsOf(root)).toStrictEqual({ 'packages/b/src/b.ts': ['kept'] });
  });

  it('[RPE-07] an exports target whose file is missing is skipped and the other entries still count (invalid input)', () => {
    const root = rootWith({
      'packages/a/package.json': packageManifest({ '.': './src/missing.ts' }),
      'packages/b/package.json': packageManifest({ '.': './src/b.ts' }),
      'packages/b/src/b.ts': 'export const kept = 1;\n',
    });
    expect(publicExportsOf(root)).toStrictEqual({ 'packages/b/src/b.ts': ['kept'] });
  });

  it('[RPE-08] a package.json that is not valid JSON throws an error that names the file, with no partial list (exceptional)', () => {
    const root = rootWith({
      'packages/a/package.json': '{',
      'packages/b/package.json': packageManifest({ '.': './src/b.ts' }),
      'packages/b/src/b.ts': 'export const kept = 1;\n',
    });
    expect(() => publicExportsOf(root)).toThrow(/packages\/a\/package\.json/);
  });

  it('[RPE-09] a re-export cycle ends and drops its name without a throw, and the other entries still count (exceptional)', () => {
    const root = rootWith({
      'packages/a/package.json': packageManifest({ '.': './src/index.ts' }),
      'packages/a/src/index.ts': "export { x } from './b.ts';\n",
      'packages/a/src/b.ts': "export { x } from './index.ts';\n",
      'packages/c/package.json': packageManifest({ '.': './src/c.ts' }),
      'packages/c/src/c.ts': 'export const ok = 1;\n',
    });
    expect(publicExportsOf(root)).toStrictEqual({ 'packages/c/src/c.ts': ['ok'] });
  });

  it.each([
    ['a namespace re-export', "export * from './x.ts';\n"],
    ['a named namespace re-export', "export * as ns from './x.ts';\n"],
  ] as const)('[RPE-10] %s adds no name and the other exports still count', (_what, line) => {
    const root = rootWith({
      'packages/a/package.json': packageManifest({ '.': './src/index.ts' }),
      'packages/a/src/index.ts': `${line}export { ok } from './ok.ts';\n`,
      'packages/a/src/x.ts': 'export const x = 1;\n',
      'packages/a/src/ok.ts': 'export const ok = 1;\n',
    });
    expect(publicExportsOf(root)).toStrictEqual({ 'packages/a/src/ok.ts': ['ok'] });
  });

  it('[RPE-11] a re-export from a package adds no name and the other exports still count', () => {
    const root = rootWith({
      'packages/a/package.json': packageManifest({ '.': './src/index.ts' }),
      'packages/a/src/index.ts':
        "export { q } from 'some-package';\nexport { ok } from './ok.ts';\n",
      'packages/a/src/ok.ts': 'export const ok = 1;\n',
    });
    expect(publicExportsOf(root)).toStrictEqual({ 'packages/a/src/ok.ts': ['ok'] });
  });
});

describe('[changed-lint-public] the public exports that both gates read', () => {
  it('[CLP-6] [regression] the Standard Schema mirror types of this repository are public exports', () => {
    expect(publicExportsOf(REPOSITORY)['packages/schema/src/types.ts']).toEqual(
      expect.arrayContaining(MIRROR_TYPES),
    );
  });

  it('[CLP-7] [regression] the schedule retry exports of this repository are public exports', () => {
    expect(publicExportsOf(REPOSITORY)[RETRY_FILE]).toEqual(RETRY_NAMES);
  });

  it.each(['cache', 'core', 'test', 'wire'])(
    '[CLP-8] [regression] the package %s lists at least one public source file',
    (name) => {
      const files = Object.keys(publicExportsOf(REPOSITORY));
      expect(files.filter((file) => file.startsWith(`packages/${name}/src/`))).not.toEqual([]);
    },
  );

  it('[CLP-11] the real repository lists RuleHints and MigrationReport under the file that declares them, not under the barrel', () => {
    const found = publicExportsOf(REPOSITORY);
    expect(found['packages/lint/src/kit/cross-file-hints.ts']).toContain('RuleHints');
    expect(found['packages/cli/src/report-model.ts']).toContain('MigrationReport');
    expect(found['packages/cli/src/report.ts'] ?? []).not.toContain('MigrationReport');
  });
});
