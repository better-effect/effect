import { readlink, symlink } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { errorMessage } from '@better-effect/kernel/guards';
import { afterAll, describe, expect, it } from '@rstest/core';
import { generateAppLayout } from '../src/init/app-layout.ts';
import type { AppLayoutResult } from '../src/init/app-layout.ts';
import type { Ports } from '../src/ports.ts';
import { creatingWorld } from './support/creating-world.ts';
import { at, fakeWorld } from './support/fake-ports.ts';
import type { FakeWorld } from './support/fake-ports.ts';
import { valueOfOp } from './support/op-value.ts';
import {
  FIXTURE_TSCONFIG,
  PIPELINE_TEST_TIMEOUT_MS,
  cleanupProjects,
  failingWritePorts,
  linkWorkspace,
  listDir,
  makeProject,
  readFileText,
  realPorts,
} from './support/project.ts';

afterAll(cleanupProjects);

const ROOT = '/work/app';
const OWN_MODULE = 'export const port = 3000;\n';
const INDEX = { 'src/index.ts': 'export const x = 1;\n' };
const APP_FILES = ['src/config.ts', 'src/deps.ts', 'src/ops/.gitkeep'];
const BUNDLER = FIXTURE_TSCONFIG.replace(
  '"module":"nodenext","moduleResolution":"nodenext"',
  '"module":"esnext","moduleResolution":"bundler"',
);
const tscPath = createRequire(import.meta.url).resolve('typescript/bin/tsc');

const withOption = (tsconfig: string, option: string): string =>
  tsconfig.replace('"strict":true,', `"strict":true,${option},`);

const OWN_MODULES = [
  {
    title: '[AL-15] an import of the own folder src/config still resolves to it',
    file: 'src/config/index.ts',
    specifier: './config',
    tsconfig: BUNDLER,
  },
  {
    title: '[AL-16] an import of the own folder src/deps still resolves to it',
    file: 'src/deps/index.ts',
    specifier: './deps',
    tsconfig: BUNDLER,
  },
  {
    title: '[AL-17] an import of the own src/config.tsx still resolves to it',
    file: 'src/config.tsx',
    specifier: './config',
    tsconfig: withOption(BUNDLER, '"jsx":"preserve"'),
  },
  {
    title: '[AL-18] an import of the own src/config.js still resolves to it',
    file: 'src/config.js',
    specifier: './config.js',
    tsconfig: withOption(FIXTURE_TSCONFIG, '"allowJs":true'),
  },
] as const;

const TAKEN_FILES = [
  'config.tsx',
  'config.d.ts',
  'config.js',
  'config.jsx',
  'config/index.ts',
  'Config.ts',
  'deps.tsx',
  'deps.d.ts',
  'deps.js',
  'deps.jsx',
  'deps/index.ts',
  'Deps.ts',
];

const layoutAt = async (
  cwd: string,
  ports: Ports,
  layout = 'single-app',
): Promise<AppLayoutResult> =>
  valueOfOp(generateAppLayout({ cwd, layout, importStyle: 'packages' }, ports));

const appWorld = (files: readonly string[]): FakeWorld =>
  creatingWorld(
    fakeWorld({
      files: Object.fromEntries(
        ['tsconfig.json', 'src/index.ts', ...files].map((file) => [at(ROOT, file), OWN_MODULE]),
      ),
    }),
  );

const SIBLING_SOURCE = 'apps/a/src';

async function projectWithEntry(
  path: string,
  link: boolean,
): Promise<{ readonly dir: string; readonly target: string }> {
  const files: Record<string, string> = {};
  if (path === SIBLING_SOURCE) {
    files['apps/a/tsconfig.json'] = '{}';
    files['apps/b/tsconfig.json'] = '{}';
    files['apps/b/src/index.ts'] = OWN_MODULE;
  }
  if (!link) files[path] = OWN_MODULE;
  const dir = await makeProject(files);
  const target = path === 'apps' ? 'apps' : 'src';
  if (link) await symlink(target, join(dir, path));
  return { dir, target };
}

async function problemsIn(dir: string): Promise<readonly string[]> {
  const args = [tscPath, '--noEmit', '-p', 'tsconfig.json'];
  const { stdout, stderr } = await realPorts.exec.run(process.execPath, args, dir);
  return `${stdout}${stderr}`.split('\n').filter((line) => line.startsWith('src/'));
}

describe('[app-layout] a module of the user under another name', () => {
  for (const { title, file, specifier, tsconfig } of OWN_MODULES) {
    it(
      title,
      async () => {
        const dir = await makeProject({
          ...INDEX,
          'package.json': '{"type":"module"}',
          'tsconfig.json': tsconfig,
          'src/use.ts': `export { port as held } from '${specifier}';\n`,
          [file]: OWN_MODULE,
        });
        await linkWorkspace(dir, ['core', 'wire']);
        await layoutAt(dir, realPorts);
        expect(await problemsIn(dir)).toStrictEqual([]);
        expect(await readFileText(dir, file)).toBe(OWN_MODULE);
      },
      PIPELINE_TEST_TIMEOUT_MS,
    );
  }

  it('[AL-19] a link with a missing target is kept, and the next run fills the empty ops', async () => {
    const dir = await makeProject(INDEX);
    const link = join(dir, 'src', 'config.ts');
    await symlink('missing.ts', link);
    const full = failingWritePorts((path) => path.endsWith('.gitkeep'));
    const { stopped } = await layoutAt(dir, full);
    expect(errorMessage(stopped?.cause)).toContain('disk full');
    const next = await layoutAt(dir, realPorts);
    expect(next.lines).toStrictEqual([
      'init: kept src/config.ts',
      'init: kept src/deps.ts',
      'init: wrote src/ops',
    ]);
    expect(next.written).toStrictEqual(['src/ops/.gitkeep']);
    expect(await readlink(link)).toBe('missing.ts');
    expect(await listDir(dir, 'src')).toStrictEqual(['config.ts', 'deps.ts', 'index.ts', 'ops']);
  });

  it('[AL-20] each name that an import can resolve to is kept and named', async () => {
    for (const file of TAKEN_FILES) {
      const world = appWorld([at('src', file)]);
      const result = await layoutAt(ROOT, world.ports);
      const place = file.toLowerCase().startsWith('config') ? 'src/config.ts' : 'src/deps.ts';
      expect(result.written, file).toStrictEqual(APP_FILES.filter((name) => name !== place));
      expect(result.lines, file).toContain(`init: kept src/${file.replace('/index.ts', '')}`);
      expect(world.files.get(at(ROOT, 'src/deps.ts')) ?? '', file).not.toContain("'./config.ts'");
    }
  });

  it('[AL-21][regression] a name that only looks the same takes no place', async () => {
    const others = ['config.mts', 'config.json', 'config.test.ts', 'configure.ts', 'deps.mjs'];
    const world = appWorld([...others, 'ops.ts'].map((file) => at('src', file)));
    const result = await layoutAt(ROOT, world.ports);
    expect(result.written.toSorted()).toStrictEqual(APP_FILES);
    expect(result.lines.toSorted()).toStrictEqual([
      'init: wrote src/config.ts',
      'init: wrote src/deps.ts',
      'init: wrote src/ops',
    ]);
    expect(world.files.get(at(ROOT, 'src/deps.ts'))).toContain("from './config.ts'");
  });

  it('[AL-31] an existing Ops folder takes the ops place regardless of case', async () => {
    const world = appWorld([at('src', 'Ops/a.ts')]);
    const result = await layoutAt(ROOT, world.ports);
    expect(result.written).toStrictEqual(['src/config.ts', 'src/deps.ts']);
    expect(result.lines).toContain('init: kept src/Ops');
    expect(world.files.has(at(ROOT, 'src/ops/.gitkeep'))).toBe(false);
  });

  it('[AL-34] a file or a link without a folder at ops stays in place', async () => {
    for (const target of [undefined, 'index.ts', 'missing', 'ops']) {
      const dir = await makeProject(
        target === undefined ? { ...INDEX, 'src/ops': OWN_MODULE } : INDEX,
      );
      const ops = join(dir, 'src', 'ops');
      if (target !== undefined) await symlink(target, ops);
      const result = await layoutAt(dir, realPorts);
      expect(result.stopped).toBeUndefined();
      expect(result.written).toStrictEqual(APP_FILES.slice(0, 2));
      expect(result.lines).toStrictEqual([
        'init: wrote src/config.ts',
        'init: wrote src/deps.ts',
        'init: kept src/ops',
      ]);
      if (target === undefined) expect(await readFileText(dir, 'src/ops')).toBe(OWN_MODULE);
      else expect(await readlink(ops)).toBe(target);
    }
  });

  it('[AL-35] a file or a self-link at apps or src leaves other apps eligible', async () => {
    for (const path of ['src', 'apps', SIBLING_SOURCE]) {
      for (const link of [true, false]) {
        const { dir, target } = await projectWithEntry(path, link);
        const layout = path === 'src' ? 'single-app' : 'monorepo';
        const result = await layoutAt(dir, realPorts, layout);
        const expected = path === SIBLING_SOURCE ? APP_FILES.map((file) => `apps/b/${file}`) : [];
        expect(result.stopped, path).toBeUndefined();
        expect(result.written, path).toStrictEqual(expected);
        if (path !== SIBLING_SOURCE) {
          expect(result.lines, path).toStrictEqual([
            'init: no app layout written (no app folder found)',
          ]);
        }
        if (link) expect(await readlink(join(dir, path))).toBe(target);
        else expect(await readFileText(dir, path)).toBe(OWN_MODULE);
      }
    }
  });
});
