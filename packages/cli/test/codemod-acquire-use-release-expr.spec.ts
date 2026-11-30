/*
Feature: codemod rewrites a three-argument acquireUseRelease used as an expression, with a block-body use (T-1332, router upgrade run 2)
  As the migration CLI
  I want a service member `write: (id, value) => Effect.acquireUseRelease(acquire, (dir) => { ...; return effect; }, release)` to become an op
  So that the enclosing `Layer.succeed(Service, { ... })` is converted too and no `effect` import stays behind

  Background:
    Given a real project with one source file and the real lint plugin

  @T-1332 @router:src/cli/aws-secrets.ts:43
  Scenario: the codemod rewrites the router shape
    Given secrets.ts holds `Layer.succeed(Secrets, { write: (id) => Effect.acquireUseRelease(...) })` whose `use` has a block body with one statement and a final return
    When the codemod runs
    Then there is no error and no `Effect.acquireUseRelease` and no `Layer.succeed` is left
    And the member holds `await using dir = await use(resource(` and the statement reads `dir.value`

  @T-1332
  Scenario: a second run changes nothing (idempotent)
    Given the file the first run wrote
    When the codemod runs again
    Then the text is the same

  @T-1332
  Scenario: a block body that returns early is left alone (exceptional)
    Given the `use` function returns inside an `if` before its final return
    When the codemod runs
    Then the text keeps `Effect.acquireUseRelease`

Unit tests are generated from this BDD description.
*/
import { afterAll, describe, expect, it } from '@rstest/core';
import { runCodemod } from '../src/codemod.ts';
import {
  cleanupProjects,
  loadRealPlugin,
  makeProject,
  readFileText,
  realPorts,
} from './support/project.ts';

afterAll(cleanupProjects);

const ROUTER_SHAPE = [
  "import { Effect, Layer } from 'effect';",
  "import { join } from 'node:path';",
  '',
  'declare const Secrets: never;',
  'declare const makeTemp: Effect.Effect<string>;',
  'declare const removeTemp: (dir: string) => void;',
  'declare const put: (file: string, value: string) => Effect.Effect<void>;',
  '',
  'export const secretsLayer = Layer.succeed(Secrets, {',
  '  write: (value: string) =>',
  '    Effect.acquireUseRelease(',
  '      makeTemp,',
  '      (dir) => {',
  "        const file = join(dir, 'secret.txt');",
  '        return put(file, value);',
  '      },',
  '      (dir) => Effect.sync(() => removeTemp(dir)),',
  '    ),',
  '});',
  '',
].join('\n');

async function migrate(
  source: string,
): Promise<{ readonly first: string; readonly second: string }> {
  const dir = await makeProject({ 'src/secrets.ts': source });
  const plugin = await loadRealPlugin();
  const options = { cwd: dir, files: ['src/secrets.ts'], plugin };
  const one = await runCodemod(options, realPorts);
  expect(one.errors).toEqual([]);
  const first = await readFileText(dir, 'src/secrets.ts');
  const two = await runCodemod(options, realPorts);
  expect(two.errors).toEqual([]);
  return { first, second: await readFileText(dir, 'src/secrets.ts') };
}

describe('codemod over an acquireUseRelease expression with a block-body use', () => {
  it('[T-1332] the router shape becomes an op with an await using resource', async () => {
    const { first } = await migrate(ROUTER_SHAPE);
    expect(first).not.toContain('Effect.acquireUseRelease');
    expect(first).not.toContain('Layer.succeed');
    expect(first).toContain('await using dir = await use(resource(');
    expect(first).toContain("join(dir.value, 'secret.txt')");
  });

  it('[T-1332] a second run changes nothing', async () => {
    const { first, second } = await migrate(ROUTER_SHAPE);
    expect(second).toBe(first);
  });

  it('[T-1332] a block body that returns early keeps the call (exceptional)', async () => {
    const early = ROUTER_SHAPE.replace(
      "        const file = join(dir, 'secret.txt');\n",
      "        if (dir === '') return put('none', value);\n        const file = join(dir, 'secret.txt');\n",
    );
    const { first } = await migrate(early);
    expect(first).toContain('Effect.acquireUseRelease');
  });
});
