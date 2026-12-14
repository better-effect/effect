import { execFile } from 'node:child_process';
import { join } from 'node:path';
import { promisify } from 'node:util';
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
import { promiseOfOp } from '../src/airlocks/op-promise.ts';

afterAll(cleanupProjects);

const run = promisify(execFile);

const LOCAL_RUN = [
  "import { Effect } from 'effect';",
  '',
  'const double = (n: number) => Effect.sync(() => n * 2);',
  '',
  'export const run = (n: number) => Effect.runPromise(double(n));',
  '',
  'run(21).then((value) => {',
  '  process.stdout.write(`result=${String(value)}\\n`);',
  '});',
  '',
].join('\n');

const LOCAL_UNWRAP = [
  "import { Effect } from 'effect';",
  '',
  'const double = (n: number) => Effect.sync(() => n * 2);',
  'const unwrap = (n: number) => n + 1;',
  '',
  'export const run = (n: number) => Effect.runPromise(double(n));',
  '',
  'run(21).then((value) => {',
  '  process.stdout.write(`result=${String(value)} local=${String(unwrap(1))}\\n`);',
  '});',
  '',
].join('\n');

interface Migrated {
  readonly errors: readonly unknown[];
  readonly text: string;
  readonly second: string;
  readonly dir: string;
}

async function migrate(source: string): Promise<Migrated> {
  const dir = await makeProject({ 'src/sample.ts': source });
  const plugin = await loadRealPlugin();
  const first = await promiseOfOp(
    runCodemod({ cwd: dir, files: ['src/sample.ts'], plugin }, realPorts),
  );
  const text = await readFileText(dir, 'src/sample.ts');
  await promiseOfOp(runCodemod({ cwd: dir, files: ['src/sample.ts'], plugin }, realPorts));
  return { errors: first.errors, text, second: await readFileText(dir, 'src/sample.ts'), dir };
}

async function execute(dir: string): Promise<{ stdout: string }> {
  await linkWorkspace(dir, ['core']);
  return run(process.execPath, ['--conditions=@better-effect/source', join(dir, 'src/sample.ts')], {
    cwd: dir,
    timeout: 20_000,
  });
}

describe('codemod import name clash', () => {
  it(
    '[T-1337] the migrated file imports run under an alias and calls it',
    async () => {
      const { errors, text } = await migrate(LOCAL_RUN);
      expect(errors).toStrictEqual([]);
      expect(text).toContain('run as runOp');
      expect(text).toContain('runOp(');
      expect(text).not.toMatch(/=> run\(/);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[T-1337] the migrated file runs and prints the result instead of overflowing the stack',
    async () => {
      const { dir } = await migrate(LOCAL_RUN);
      const { stdout } = await execute(dir);
      expect(stdout).toBe('result=42\n');
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[T-1337] a second codemod run leaves the migrated file as it is (idempotent)',
    async () => {
      const { text, second } = await migrate(LOCAL_RUN);
      expect(second).toBe(text);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[T-1337] a local unwrap is aliased as well and keeps its meaning',
    async () => {
      const { errors, text, dir } = await migrate(LOCAL_UNWRAP);
      expect(errors).toStrictEqual([]);
      expect(text).toContain('unwrap as unwrapOp');
      const { stdout } = await execute(dir);
      expect(stdout).toBe('result=42 local=2\n');
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});
