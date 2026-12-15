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

const LOCALS = [
  'const map = (xs: readonly number[]): number => xs.length;',
  "const op = 'local-op';",
  'const wire = (name: string): string => `wired:${name}`;',
  '',
];

const PROGRAM = [
  "import { Context, Effect, Layer, ManagedRuntime } from 'effect';",
  '',
  '@LOCALS@',
  "class Store extends Context.Tag('Store')<Store, { readonly get: () => number }>() {}",
  '',
  'const rt = ManagedRuntime.make(Layer.succeed(Store, { get: () => 21 }));',
  'const program = Effect.map(',
  '  Effect.gen(function* () {',
  '    const store = yield* Store;',
  '    return store.get();',
  '  }),',
  '  (n) => n * 2,',
  ');',
  '',
  'rt.runPromise(program).then((value) => {',
  '  process.stdout.write(@OUT@);',
  '});',
  '',
].join('\n');

const WITH_LOCALS = PROGRAM.replace('@LOCALS@', LOCALS.join('\n')).replace(
  '@OUT@',
  "`result=${String(value)} map=${String(map([1, 2, 3]))} op=${op} wire=${wire('x')}\\n`",
);
const WITHOUT_LOCALS = PROGRAM.replace('@LOCALS@', '').replace(
  '@OUT@',
  '`result=${String(value)}\\n`',
);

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
  await linkWorkspace(dir, ['core', 'wire']);
  return run(process.execPath, ['--conditions=@better-effect/source', join(dir, 'src/sample.ts')], {
    cwd: dir,
    timeout: 20_000,
  });
}

describe('codemod emitted name aliases', () => {
  it(
    '[T-1339] the migrated file imports map, op and wire under aliases and calls them',
    async () => {
      const { errors, text } = await migrate(WITH_LOCALS);
      expect(errors).toStrictEqual([]);
      expect(text).toContain('map as mapOp');
      expect(text).toContain('op as opOp');
      expect(text).toContain('wire as wireOp');
      expect(text).toContain('mapOp(');
      expect(text).toContain('opOp');
      expect(text).toContain('wireOp(');
      expect(text).toContain('const map = ');
      expect(text).toContain('const op = ');
      expect(text).toContain('const wire = ');
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[T-1339] the migrated file runs and keeps the meaning of the local bindings',
    async () => {
      const { dir } = await migrate(WITH_LOCALS);
      const { stdout } = await execute(dir);
      expect(stdout).toBe('result=42 map=3 op=local-op wire=wired:x\n');
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[T-1339] a second codemod run leaves the migrated file as it is (idempotent)',
    async () => {
      const { text, second } = await migrate(WITH_LOCALS);
      expect(second).toBe(text);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[T-1339] a file without the clash keeps the plain names and runs',
    async () => {
      const { errors, text, dir } = await migrate(WITHOUT_LOCALS);
      expect(errors).toStrictEqual([]);
      expect(text).not.toContain(' as mapOp');
      expect(text).not.toContain('Op(');
      expect(text).toContain('wire(');
      const { stdout } = await execute(dir);
      expect(stdout).toBe('result=42\n');
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});
