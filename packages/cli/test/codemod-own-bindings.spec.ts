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
  PIPELINE_TEST_TIMEOUT_MS,
} from './support/project.ts';
import { valueOfOp } from './support/op-value.ts';

afterAll(cleanupProjects);

const FILE = 'src/sample.ts';
const tscPath = createRequire(import.meta.url).resolve('typescript/bin/tsc');

const sourceOf = (alias: string): string =>
  [
    "import { Effect } from 'effect';",
    `import { op, resource as ${alias} } from '@better-effect/core';`,
    'declare const audit: () => void;',
    "export const sample = op('sample')(async ({ use }) => {",
    '  await use(Effect.addFinalizer(() => Effect.sync(() => audit())));',
    '  return 1;',
    '});',
    '',
  ].join('\n');

interface Migrated {
  readonly dir: string;
  readonly first: string;
  readonly second: string;
}

async function migrate(source: string): Promise<Migrated> {
  const dir = await makeProject({ [FILE]: source, 'package.json': '{"type":"module"}' });
  await linkWorkspace(dir, ['core']);
  const options = { cwd: dir, files: [FILE], plugin: await loadRealPlugin() };
  expect((await valueOfOp(runCodemod(options, realPorts))).errors).toStrictEqual([]);
  const first = await readFileText(dir, FILE);
  expect((await valueOfOp(runCodemod(options, realPorts))).errors).toStrictEqual([]);
  return { dir, first, second: await readFileText(dir, FILE) };
}

async function typeErrorsOf(dir: string): Promise<string> {
  const ran = await realPorts.exec.run(
    process.execPath,
    [tscPath, '--noEmit', '-p', 'tsconfig.json'],
    dir,
  );
  return ran.stdout + ran.stderr;
}

describe('codemod over a fix that binds the name of its own import', () => {
  it(
    '[COB-01] a finalizer that would hide the alias of resource is not written',
    async () => {
      const { first, second } = await migrate(sourceOf('finalizer'));
      expect(first).toContain('await use(Effect.addFinalizer(');
      expect(first).not.toContain('await using');
      expect(second).toBe(first);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[COB-02] [regression] a finalizer beside another alias of resource is written and type-checks',
    async () => {
      const { dir, first, second } = await migrate(sourceOf('supply'));
      expect(first).toContain('await using finalizer = await use(supply(');
      expect(second).toBe(first);
      expect(await typeErrorsOf(dir)).toBe('');
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});
