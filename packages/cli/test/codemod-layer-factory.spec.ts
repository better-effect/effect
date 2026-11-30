/*
Feature: codemod rewrites a function that returns a layer into a function that returns a factory map (T-1311, router upgrade T-852)
  As the migration CLI
  I want `(env) => Layer.effect(Config, build(env))` with a `Layer.Layer<Config, BadConfig>` annotation to become a valid arrow
  So that the migrated router file has a parenthesised map body and no layer type left

  Background:
    Given a real project with one source file and the real lint plugin

  @T-1311 @router:src/config.ts:80
  Scenario: the codemod rewrites the router shape
    Given config.ts holds an arrow with the return type `Layer.Layer<Config, BadConfig>` and the expression body `Layer.effect(Config, build(env))`
    When the codemod runs
    Then there is no error and the file has no `Layer.Layer`
    And the file holds `=>` then `({ config: () =>` (a line break between them is fine) and no block-body label `=> {`

  @T-1311
  Scenario: a second run changes nothing (idempotent)
    Given the file the first run wrote
    When the codemod runs again
    Then the text is the same

  @T-1311
  Scenario: a function with a block body that returns the layer is rewritten too
    Given config.ts holds a function declaration with the same annotation and `return Layer.effect(Config, build(env))`
    When the codemod runs
    Then the annotation is gone and the function returns `{ config: () => build(env) }`

  @T-1311
  Scenario: an annotated function that returns a layer the rule cannot rewrite is left alone (exceptional)
    Given config.ts holds the same annotation and the body `Layer.scoped(Config, acquire(env))`
    When the codemod runs
    Then the text keeps `Layer.Layer<Config, BadConfig>` and `Layer.scoped`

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

const ARROW = [
  "import { Layer } from 'effect';",
  '',
  'export const configLayer = (env: Env): Layer.Layer<Config, BadConfig> =>',
  '  Layer.effect(Config, build(env));',
  '',
].join('\n');

async function migrate(
  source: string,
): Promise<{ readonly first: string; readonly second: string }> {
  const dir = await makeProject({ 'src/config.ts': source });
  const plugin = await loadRealPlugin();
  const options = { cwd: dir, files: ['src/config.ts'], plugin };
  const one = await runCodemod(options, realPorts);
  expect(one.errors).toEqual([]);
  const first = await readFileText(dir, 'src/config.ts');
  const two = await runCodemod(options, realPorts);
  expect(two.errors).toEqual([]);
  return { first, second: await readFileText(dir, 'src/config.ts') };
}

describe('codemod over a function that returns a layer', () => {
  it('[T-1311] the router shape becomes a parenthesised map arrow with no layer type', async () => {
    const { first } = await migrate(ARROW);
    expect(first).not.toContain('Layer.Layer');
    expect(first).toMatch(/=>\s*\(\{ config: \(\) =>/);
    expect(first).not.toMatch(/=>\s*\{/);
  });

  it('[T-1311] a second run changes nothing', async () => {
    const { first, second } = await migrate(ARROW);
    expect(second).toBe(first);
  });

  it('[T-1311] a block body that returns the layer loses its annotation', async () => {
    const { first } = await migrate(
      [
        "import { Layer } from 'effect';",
        '',
        'export function configLayer(env: Env): Layer.Layer<Config, BadConfig> {',
        '  return Layer.effect(Config, build(env));',
        '}',
        '',
      ].join('\n'),
    );
    expect(first).not.toContain('Layer.Layer');
    expect(first).toContain('return { config: () => build(env) };');
  });

  it('[T-1311] a layer the rule cannot rewrite keeps its annotation (exceptional)', async () => {
    const { first } = await migrate(
      [
        "import { Layer } from 'effect';",
        '',
        'export const configLayer = (env: Env): Layer.Layer<Config, BadConfig> =>',
        '  Layer.scoped(Config, acquire(env));',
        '',
      ].join('\n'),
    );
    expect(first).toContain('Layer.Layer<Config, BadConfig>');
    expect(first).toContain('Layer.scoped');
  });
});
