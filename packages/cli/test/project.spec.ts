import { afterAll, describe, expect, it } from '@rstest/core';
import {
  bundlerEntriesOf,
  effectStillImported,
  filesImportingEffect,
  listMarkdownFiles,
  listSourceFiles,
  loadProject,
  readManifest,
} from '../src/project.ts';
import { valueOfOp } from './support/op-value.ts';
import type { Ports } from '../src/ports.ts';
import { ROOT_AIRLOCKS } from '../src/init/placement.ts';
import { at, fakeWorld } from './support/fake-ports.ts';
import { cleanupProjects, makeProject, realPorts } from './support/project.ts';

afterAll(cleanupProjects);

const ROOT = '/p';

function withFiles(files: Readonly<Record<string, string>>): Ports {
  return fakeWorld({
    files: Object.fromEntries(Object.entries(files).map(([path, text]) => [at(ROOT, path), text])),
  }).ports;
}

const unreadable = async (): Promise<never> => Promise.reject(new TypeError('EACCES'));

describe('readManifest', () => {
  it('[PJ-01] [regression] a missing file, invalid JSON and a JSON array each give an empty object', async () => {
    await expect(valueOfOp(readManifest(ROOT, withFiles({})))).resolves.toStrictEqual({});
    await expect(
      valueOfOp(readManifest(ROOT, withFiles({ 'package.json': '{' }))),
    ).resolves.toStrictEqual({});
    await expect(
      valueOfOp(readManifest(ROOT, withFiles({ 'package.json': '[1]' }))),
    ).resolves.toStrictEqual({});
  });

  it('[PJ-02] [regression] a valid file gives its object', async () => {
    const ports = withFiles({ 'package.json': '{"name":"x","private":true}' });

    await expect(valueOfOp(readManifest(ROOT, ports))).resolves.toStrictEqual({
      name: 'x',
      private: true,
    });
  });
});

describe('bundlerEntriesOf', () => {
  it('[PJ-03] [regression] entries that cannot be read give an empty list', async () => {
    const readable = withFiles({ 'package.json': '{"main":"dist/server.js"}' });
    const broken: Ports = { ...readable, fs: { ...readable.fs, exists: unreadable } };

    await expect(valueOfOp(bundlerEntriesOf(ROOT, readable))).resolves.toStrictEqual([
      'src/server.ts',
    ]);
    await expect(valueOfOp(bundlerEntriesOf(ROOT, broken))).resolves.toStrictEqual([]);
  });
});

describe('file lists of a project', () => {
  it('[PJ-04] [regression] source files skip dot folders, build output and declaration files', async () => {
    const dir = await makeProject({
      'src/b.ts': '',
      'src/a/inner.tsx': '',
      'src/types.d.ts': '',
      'src/readme.md': '',
      '.hidden/h.ts': '',
      'node_modules/dep/index.ts': '',
      'dist/out.ts': '',
      'main.mts': '',
    });

    await expect(valueOfOp(listSourceFiles(dir, realPorts))).resolves.toStrictEqual([
      'main.mts',
      'src/a/inner.tsx',
      'src/b.ts',
    ]);
  });

  it('[PJ-04] [regression] a folder that cannot be listed is left out', async () => {
    const ports = withFiles({ 'open/a.ts': '', 'shut/b.ts': '' });
    const partly: Ports = {
      ...ports,
      fs: {
        ...ports.fs,
        list: async (dir) => (dir.endsWith('/shut') ? unreadable() : ports.fs.list(dir)),
      },
    };

    await expect(valueOfOp(listSourceFiles(ROOT, partly))).resolves.toStrictEqual(['open/a.ts']);
  });

  it('[PJ-05] [regression] markdown files are found in nested folders', async () => {
    const ports = withFiles({ 'README.md': '', 'docs/guide/start.md': '', 'docs/code.ts': '' });

    await expect(valueOfOp(listMarkdownFiles(ROOT, ports))).resolves.toStrictEqual([
      'README.md',
      'docs/guide/start.md',
    ]);
  });
});

describe('effectStillImported', () => {
  it('[PJ-06] [regression] subpaths fold into their package, an unreadable file is skipped, and a second call agrees', async () => {
    const ports = withFiles({
      'a.ts':
        "import { Schema } from 'effect/Schema';\nimport { Foo } from '@effect/platform/Foo';\n",
      'b.ts': "const lazy = await import('effect');\nimport { other } from 'effector';\n",
    });
    const files = ['a.ts', 'b.ts', 'gone.ts'];
    const expected = ['@effect/platform', 'effect'];

    await expect(valueOfOp(effectStillImported(ROOT, files, ports))).resolves.toStrictEqual(
      expected,
    );
    await expect(valueOfOp(effectStillImported(ROOT, files, ports))).resolves.toStrictEqual(
      expected,
    );
  });

  it('[CP-03] [regression] an Effect import inside a source string does not count as an import', async () => {
    const ports = withFiles({
      'a.ts': `const example = "import { Schedule } from 'effect/Schedule';";`,
    });

    await expect(valueOfOp(filesImportingEffect(ROOT, ['a.ts'], ports))).resolves.toStrictEqual([]);
  });
});

describe('loadProject', () => {
  it('[PJ-07] [regression] the project carries its tsconfig, extension and the given bundler entries', async () => {
    const ports = withFiles({ 'package.json': '{"name":"x"}' });

    await expect(
      valueOfOp(loadProject(ROOT, 'packages', ports, ['src/index.ts'])),
    ).resolves.toStrictEqual({
      cwd: ROOT,
      tsconfig: 'tsconfig.json',
      packageJson: { name: 'x' },
      bundlerEntries: ['src/index.ts'],
      importStyle: 'packages',
      extension: '.ts',
      airlocks: ROOT_AIRLOCKS,
    });
  });
});
