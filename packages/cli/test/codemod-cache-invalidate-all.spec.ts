import { createRequire } from 'node:module';
import { afterAll, describe, expect, it } from '@rstest/core';
import { runCodemod } from '../src/codemod.ts';
import {
  cleanupProjects,
  linkWorkspace,
  loadRealPlugin,
  makeProject,
  readFileText,
  realPorts,
} from './support/project.ts';
import { valueOfOp } from './support/op-value.ts';

afterAll(cleanupProjects);

const tscPath = createRequire(import.meta.url).resolve('typescript/bin/tsc');

const sourceOf = (specifier: string, name: string): string =>
  [
    `import { ${specifier} } from 'effect';`,
    "import { memo } from '@better-effect/cache';",
    "import type { Op } from '@better-effect/core';",
    'declare const load: (id: string) => Op<number>;',
    'declare const loadProfile: () => Op<number>;',
    'export const users = memo(load, { key: (id) => id });',
    'export const profile = memo(() => loadProfile());',
    `${name}.invalidate(users, 'a');`,
    `${name}.invalidate(profile, 'active');`,
    `${name}.invalidateAll(users);`,
    '',
  ].join('\n');

const FILES = ['src/alias.ts', 'src/direct.ts'];

const WRITTEN_CALLS = ["users.invalidate('a');", 'profile.invalidate();', 'users.invalidateAll();'];

const callsOf = (text: string): readonly string[] =>
  text.split('\n').filter((line) => line.includes('.invalidate'));

describe('codemod over cache invalidations', () => {
  it('[MCO-02] the written invalidations type-check before repair and a second pass changes nothing @DL-230', async () => {
    const dir = await makeProject({
      'src/alias.ts': sourceOf('Cache as C', 'C'),
      'src/direct.ts': sourceOf('Cache', 'Cache'),
      'package.json': '{"type":"module"}',
    });
    await linkWorkspace(dir, ['core', 'wire', 'cache', 'schedule', 'test']);
    const plugin = await loadRealPlugin();
    const readTexts = async (): Promise<readonly string[]> =>
      Promise.all(FILES.map(async (file) => readFileText(dir, file)));

    const first = await valueOfOp(runCodemod({ cwd: dir, files: FILES, plugin }, realPorts));
    expect(first.errors).toStrictEqual([]);
    const texts = await readTexts();
    expect(texts.map(callsOf)).toStrictEqual([WRITTEN_CALLS, WRITTEN_CALLS]);

    const checked = await realPorts.exec.run(
      process.execPath,
      [tscPath, '--noEmit', '-p', 'tsconfig.json'],
      dir,
    );
    expect({ code: checked.code, output: checked.stdout + checked.stderr }).toStrictEqual({
      code: 0,
      output: '',
    });

    const again = await valueOfOp(runCodemod({ cwd: dir, files: FILES, plugin }, realPorts));
    expect(again.changedFiles).toStrictEqual([]);
    expect(await readTexts()).toStrictEqual(texts);
  }, 60_000);
});
