/*
Feature: a core name that the file already declares is imported under an alias (T-1337, found by T-852 run 2)
  As the migration codemod
  I want every call a fixer writes for a better-effect function to use a name the file does not already use
  So that a local `run`, `unwrap` or `map` is never shadowed or called by accident

  Background:
    Given the file src/sample.ts
    And the alias of a core name `x` is `xOp` (`xOp2`, `xOp3`, ... when that is taken as well)

  Scenario: a local run does not capture the emitted run
    Given a file that declares `const run = (n) => Effect.runPromise(double(n))`
    When migrate-run fixes it
    Then the body calls `runOp(double(n), {}).then(unwrap)` and the local `run` is not called

  Scenario: unwrap that the file declares is aliased too
    Given the file also declares its own `unwrap`
    Then the emitted calls are `runOp` and `.then(unwrapOp)`

  Scenario: the alias is already taken
    Given the file declares `run` and `runOp`
    Then the emitted run is `runOp2`

  Scenario: an existing import of the core export under another name is reused
    Given the file imports `run as runOp` from @better-effect/core and declares `run`
    Then migrate-run writes `runOp` and migrate-imports adds nothing

  Scenario: a parameter named run elsewhere in the file counts (exceptional)
    Given a nested function that takes a parameter `run`
    Then the emitted run is `runOp` in the whole file

  Scenario: migrate-imports imports the alias
    Given a file that declares `run` and calls the unbound `runOp`
    Then it adds `import { run as runOp } from '@better-effect/core'`, or merges `run as runOp` into the existing core declaration

  Scenario: the alias of a name that is not a core value is not imported (invalid)
    Given an unbound `ResultOp`, `fooOp` or `OpOp`
    Then migrate-imports reports nothing

  Scenario: the migrated file runs (real codemod)
    Given a file whose local `run` wraps `Effect.runPromise`
    When the codemod runs and the migrated file is executed
    Then it prints the result of the op and exits 0, with no stack overflow

  Scenario: the helper decides the name once per file
    Given emittedName and aliasBase
    Then a free name is returned as it is, a declared one gets the alias, an imported one its local name, and aliasBase reverses the alias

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

// A local `run` that wraps Effect.runPromise: the migrated body must call the core run under an alias, not itself.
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
  const first = await runCodemod({ cwd: dir, files: ['src/sample.ts'], plugin }, realPorts);
  const text = await readFileText(dir, 'src/sample.ts');
  await runCodemod({ cwd: dir, files: ['src/sample.ts'], plugin }, realPorts);
  return { errors: first.errors, text, second: await readFileText(dir, 'src/sample.ts'), dir };
}

/** Executes the migrated file with node (workspace packages resolve to their sources). */
async function execute(dir: string): Promise<{ stdout: string }> {
  await linkWorkspace(dir, ['core']);
  return run(process.execPath, ['--conditions=@better-effect/source', join(dir, 'src/sample.ts')], {
    cwd: dir,
    timeout: 20_000,
  });
}

describe('codemod import name clash', () => {
  it('[T-1337] the migrated file imports run under an alias and calls it', async () => {
    const { errors, text } = await migrate(LOCAL_RUN);
    expect(errors).toEqual([]);
    expect(text).toContain('run as runOp');
    expect(text).toContain('runOp(');
    expect(text).not.toMatch(/=> run\(/);
  });

  it('[T-1337] the migrated file runs and prints the result instead of overflowing the stack', async () => {
    const { dir } = await migrate(LOCAL_RUN);
    const { stdout } = await execute(dir);
    expect(stdout).toBe('result=42\n');
  });

  it('[T-1337] a second codemod run leaves the migrated file as it is (idempotent)', async () => {
    const { text, second } = await migrate(LOCAL_RUN);
    expect(second).toBe(text);
  });

  it('[T-1337] a local unwrap is aliased as well and keeps its meaning', async () => {
    const { errors, text, dir } = await migrate(LOCAL_UNWRAP);
    expect(errors).toEqual([]);
    expect(text).toContain('unwrap as unwrapOp');
    const { stdout } = await execute(dir);
    expect(stdout).toBe('result=42 local=2\n');
  });
});
