import { rmSync } from 'node:fs';
import path from 'node:path';
import { afterAll, describe, expect, it } from '@rstest/core';
import { bundleRootEntry, libraryPackages } from '../runtime-entries.ts';
import type { LibraryPackage, RuntimeTarget } from '../runtime-entries.ts';
import { discoverKitPackages } from '../kit-reexports.ts';
import { entriesOk } from './support/lint-api-entries.ts';
import {
  createFixtureRoot,
  removeFixtureRoots,
} from '@better-effect/tools-test-support/lint-api-root';
import type { FixturePackage } from '@better-effect/tools-test-support/lint-api-root';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const TARGETS: readonly RuntimeTarget[] = ['browser', 'workers'];
const LIBRARY_PROJECT = JSON.stringify({ tags: ['scope:lib', 'type:feature'] });
const TOOLING_PROJECT = JSON.stringify({ tags: ['scope:tooling'] });
const EMPTY_ENTRY = 'export {};\n';
const KIT_NAME = '@better-effect/kit';

const refused = (specifier: string, target: RuntimeTarget): string =>
  `Node builtin "${specifier}" is not available in the ${target} target`;

const fixtureLibrary = (
  folder: string,
  fixture: string | FixturePackage,
  peers: readonly string[] = [],
): LibraryPackage => {
  const root = createFixtureRoot({ [folder]: fixture });
  return { folder: path.join(root, 'packages', folder), name: `@better-effect/${folder}`, peers };
};

const projectOf = (project: string): FixturePackage => ({
  files: { 'src/index.ts': EMPTY_ENTRY, 'project.json': project },
});

const outputOf = async (library: LibraryPackage, target: RuntimeTarget): Promise<string> => {
  const built = await bundleRootEntry(library, target);
  return (built.outputFiles ?? []).map((file) => file.text).join('\n');
};

const expectEveryLibraryToBundle = async (target: RuntimeTarget): Promise<void> => {
  const libraries = await libraryPackages(ROOT);
  expect(libraries.length).toBeGreaterThan(0);
  for (const library of libraries) {
    await expect(
      bundleRootEntry(library, target),
      path.basename(library.folder),
    ).resolves.toBeDefined();
  }
  const subpaths = entriesOk(ROOT)
    .filter(({ packageName }) => packageName === KIT_NAME)
    .map(({ subpath }) => subpath)
    .toSorted();
  const generated = await discoverKitPackages(ROOT);
  expect(subpaths).toStrictEqual(generated.map((folder) => `./${folder}`).toSorted());
  expect(subpaths).toContain('./core');
  const folder = path.join(ROOT, 'packages', 'kit');
  for (const subpath of subpaths) {
    const name = `${KIT_NAME}${subpath.slice(1)}`;
    await expect(bundleRootEntry({ folder, name, peers: [] }, target), name).resolves.toBeDefined();
  }
};

afterAll(removeFixtureRoots);

describe('tools/runtime-entries', () => {
  it('[RB-01] the repository libraries are found by their tag', async () => {
    const libraries = await libraryPackages(ROOT);
    const folders = libraries.map((library) => path.basename(library.folder));
    expect(folders).toEqual(expect.arrayContaining(['core', 'schema', 'wire']));
    expect(folders).not.toContain('cli');
    expect(folders).not.toContain('lint');
    expect(libraries.find((library) => path.basename(library.folder) === 'core')).toMatchObject({
      name: '@better-effect/core',
      peers: [],
    });
  });

  it('[RB-02] the root entry of every library bundles for a browser', async () => {
    await expectEveryLibraryToBundle('browser');
  });

  it('[RB-03] the root entry of every library bundles for Workers', async () => {
    await expectEveryLibraryToBundle('workers');
  });

  it('[RB-04] only folders tagged as libraries are listed, in folder order with their peers', async () => {
    const root = createFixtureRoot({
      zeta: projectOf(LIBRARY_PROJECT),
      alpha: {
        ...projectOf(LIBRARY_PROJECT),
        fields: { peerDependencies: { '@better-effect/core': 'workspace:^', other: '^1' } },
      },
      beta: projectOf(TOOLING_PROJECT),
      gamma: EMPTY_ENTRY,
      delta: projectOf('{}'),
    });
    await expect(libraryPackages(root)).resolves.toEqual([
      {
        folder: path.join(root, 'packages', 'alpha'),
        name: '@better-effect/alpha',
        peers: ['@better-effect/core', 'other'],
      },
      { folder: path.join(root, 'packages', 'zeta'), name: '@better-effect/zeta', peers: [] },
    ]);
  });

  it('[RB-05] a project file that is not JSON stops the discovery', async () => {
    const root = createFixtureRoot({ broken: projectOf('{ "tags": [') });
    await expect(libraryPackages(root)).rejects.toBeInstanceOf(SyntaxError);
  });

  it('[RB-06] a library folder without a manifest stops the discovery', async () => {
    const root = createFixtureRoot({ bare: projectOf(LIBRARY_PROJECT) });
    rmSync(path.join(root, 'packages', 'bare', 'package.json'));
    await expect(libraryPackages(root)).rejects.toMatchObject({ code: 'ERR_MODULE_NOT_FOUND' });
  });

  it('[RB-07] a Node builtin with its prefix fails both targets', async () => {
    const library = fixtureLibrary(
      'prefixed',
      "import { readFileSync } from 'node:fs';\nexport const read = readFileSync;\n",
    );
    for (const target of TARGETS) {
      await expect(bundleRootEntry(library, target), target).rejects.toThrow(
        refused('node:fs', target),
      );
    }
  });

  it('[RB-08] a Node builtin by its bare name fails both targets', async () => {
    const library = fixtureLibrary(
      'unprefixed',
      "import { join } from 'path';\nexport const joined = join;\n",
    );
    for (const target of TARGETS) {
      await expect(bundleRootEntry(library, target), target).rejects.toThrow(
        refused('path', target),
      );
    }
  });

  it('[RB-09] a builtin deep in the graph is reported with the file that imports it', async () => {
    const library = fixtureLibrary('deep', {
      files: {
        'src/index.ts': "export { hash } from './inner.ts';\n",
        'src/inner.ts': "export { hash } from './deep.ts';\n",
        'src/deep.ts':
          "import { createHash } from 'node:crypto';\nexport const hash = createHash;\n",
      },
    });
    for (const target of TARGETS) {
      const bundled = bundleRootEntry(library, target);
      await expect(bundled, target).rejects.toThrow(refused('node:crypto', target));
      await expect(bundled, target).rejects.toThrow('src/deep.ts');
    }
  });

  it('[RB-10] a package that is neither installed nor a peer fails both targets', async () => {
    const library = fixtureLibrary(
      'unlisted',
      "import pad from 'left-pad';\nexport const padded = pad;\n",
    );
    for (const target of TARGETS) {
      await expect(bundleRootEntry(library, target), target).rejects.toThrow(
        'Could not resolve "left-pad"',
      );
    }
  });

  it('[RB-11] an entry that only points at a build that does not exist fails both targets', async () => {
    const library = fixtureLibrary('unbuilt', {
      files: { 'src/index.ts': EMPTY_ENTRY },
      manifest: {
        name: '@better-effect/unbuilt',
        type: 'module',
        exports: { '.': { import: './dist/index.js' } },
      },
    });
    for (const target of TARGETS) {
      await expect(bundleRootEntry(library, target), target).rejects.toThrow(
        'Could not resolve "@better-effect/unbuilt"',
      );
    }
  });

  it('[RB-12] a peer and its subpaths stay outside the bundle', async () => {
    const library = fixtureLibrary(
      'peered',
      "import { a } from 'other';\nimport { b } from 'other/sub';\nexport const both = [a, b];\n",
      ['other'],
    );
    for (const target of TARGETS) {
      const output = await outputOf(library, target);
      expect(output, target).toContain('from "other"');
      expect(output, target).toContain('from "other/sub"');
    }
  });

  it('[RB-13] the Node branch of an imports map is never taken', async () => {
    const library = fixtureLibrary('branched', {
      files: {
        'src/index.ts': "export { impl } from '#impl';\n",
        'src/node.ts':
          "import { readFileSync } from 'node:fs';\nexport const impl = readFileSync;\n",
        'src/web.ts': "export const impl = 'web-branch';\n",
      },
      fields: { imports: { '#impl': { node: './src/node.ts', default: './src/web.ts' } } },
    });
    for (const target of TARGETS) {
      const output = await outputOf(library, target);
      expect(output, target).toContain('web-branch');
      expect(output, target).not.toContain('node:fs');
    }
  });

  it('[RB-14] each target takes its own branch of an imports map', async () => {
    const library = fixtureLibrary('conditioned', {
      files: {
        'src/index.ts': "export { branch } from '#impl';\n",
        'src/workerd.ts': "export const branch = 'workerd-branch';\n",
        'src/browser.ts': "export const branch = 'browser-branch';\n",
        'src/default.ts': "export const branch = 'default-branch';\n",
      },
      fields: {
        imports: {
          '#impl': {
            workerd: './src/workerd.ts',
            browser: './src/browser.ts',
            default: './src/default.ts',
          },
        },
      },
    });
    const browser = await outputOf(library, 'browser');
    expect(browser).toContain('browser-branch');
    expect(browser).not.toContain('workerd-branch');
    const workers = await outputOf(library, 'workers');
    expect(workers).toContain('workerd-branch');
    expect(workers).not.toContain('browser-branch');
  });

  it('[RB-15] a builtin stays refused even when the manifest declares it as a peer', async () => {
    const library = fixtureLibrary(
      'shadowed',
      {
        files: {
          'src/index.ts': [
            "import path from 'path';",
            "import posix from 'path/posix';",
            "import other from 'other';",
            'export const all = [path, posix, other];',
            '',
          ].join('\n'),
        },
        fields: { peerDependencies: { path: '*', other: '*' } },
      },
      ['path', 'other'],
    );
    const withoutOther: unknown = expect.not.stringContaining('"other"');
    for (const target of TARGETS) {
      const bundled = bundleRootEntry(library, target);
      await expect(bundled, target).rejects.toThrow(refused('path', target));
      await expect(bundled, target).rejects.toThrow(refused('path/posix', target));
      await expect(bundled, target).rejects.toMatchObject({
        message: withoutOther,
      });
    }
  });

  it('[RB-16] a browser map of the manifest cannot hide a builtin', async () => {
    const library = fixtureLibrary('remapped', {
      files: {
        'src/index.ts': [
          "import files from 'node:fs';",
          "import paths from 'path';",
          "import extra from 'node:fixture-module';",
          'export const all = [files, paths, extra];',
          '',
        ].join('\n'),
      },
      fields: { browser: { 'node:fs': false, path: false, 'node:fixture-module': false } },
    });
    for (const target of TARGETS) {
      const bundled = bundleRootEntry(library, target);
      for (const specifier of ['node:fs', 'path', 'node:fixture-module']) {
        await expect(bundled, specifier).rejects.toThrow(refused(specifier, target));
      }
    }
  });
});
