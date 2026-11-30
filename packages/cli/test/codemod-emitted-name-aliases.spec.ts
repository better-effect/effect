/*
Feature: every better-effect name a fixer writes is aliased when the file declares it (T-1339, follow-up of T-1337)
  As the migration codemod
  I want the migrated file to call the core `map`, `op` and `wire` under aliases when the file has its own bindings of those names
  So that the migrated program still runs and the local bindings keep their meaning

  Background:
    Given a real project with one source file and the real lint plugin

  Scenario: the migrated file imports each name under an alias and calls it
    Given a file with a local `map`, `op` and `wire` and an Effect program that is mapped, built with a generator and run through a managed runtime
    When the codemod runs
    Then there is no error and the text imports `map as mapOp`, `op as opOp` and `wire as wireOp`
    And the text calls `mapOp(`, `opOp` and `wireOp(` and the local bindings are still declared

  Scenario: the migrated file runs
    Given the migrated file
    When it is executed with node
    Then it prints the result of the program and the values of the three local bindings, and exits 0

  Scenario: a second codemod run changes nothing (idempotent)
    Given the file the first run wrote
    When the codemod runs again
    Then the text is the same

  Scenario: a file without the clash keeps the plain names (valid)
    Given the same program without the local bindings
    When the codemod runs
    Then it imports `map`, `op` and `wire` without an alias and the file runs

Unit tests are generated from this BDD description.
*/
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
} from './support/project.ts';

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
  const first = await runCodemod({ cwd: dir, files: ['src/sample.ts'], plugin }, realPorts);
  const text = await readFileText(dir, 'src/sample.ts');
  await runCodemod({ cwd: dir, files: ['src/sample.ts'], plugin }, realPorts);
  return { errors: first.errors, text, second: await readFileText(dir, 'src/sample.ts'), dir };
}

/** Executes the migrated file with node (workspace packages resolve to their sources). */
async function execute(dir: string): Promise<{ stdout: string }> {
  await linkWorkspace(dir, ['core', 'wire']);
  return run(process.execPath, ['--conditions=@better-effect/source', join(dir, 'src/sample.ts')], {
    cwd: dir,
    timeout: 20_000,
  });
}

describe('codemod emitted name aliases', () => {
  it('[T-1339] the migrated file imports map, op and wire under aliases and calls them', async () => {
    const { errors, text } = await migrate(WITH_LOCALS);
    expect(errors).toEqual([]);
    expect(text).toContain('map as mapOp');
    expect(text).toContain('op as opOp');
    expect(text).toContain('wire as wireOp');
    expect(text).toContain('mapOp(');
    expect(text).toContain('opOp');
    expect(text).toContain('wireOp(');
    expect(text).toContain('const map = ');
    expect(text).toContain('const op = ');
    expect(text).toContain('const wire = ');
  });

  it('[T-1339] the migrated file runs and keeps the meaning of the local bindings', async () => {
    const { dir } = await migrate(WITH_LOCALS);
    const { stdout } = await execute(dir);
    expect(stdout).toBe('result=42 map=3 op=local-op wire=wired:x\n');
  });

  it('[T-1339] a second codemod run leaves the migrated file as it is (idempotent)', async () => {
    const { text, second } = await migrate(WITH_LOCALS);
    expect(second).toBe(text);
  });

  it('[T-1339] a file without the clash keeps the plain names and runs', async () => {
    const { errors, text, dir } = await migrate(WITHOUT_LOCALS);
    expect(errors).toEqual([]);
    expect(text).not.toContain(' as mapOp');
    expect(text).not.toContain('Op(');
    expect(text).toContain('wire(');
    const { stdout } = await execute(dir);
    expect(stdout).toBe('result=42\n');
  });
});
