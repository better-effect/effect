/*
Feature: codemod rewrites the layer composition root (T-1312, router upgrade T-852)
  As the migration CLI
  I want a function that merges and provides layers, and a runtime built over a layer parameter, to become factory-map code
  So that the migrated router has no `.pipe` on an object literal and passes a map to `wire`

  Background:
    Given a real project with one source file and the real lint plugin

  @T-1312 @router:src/handler.ts
  Scenario: the codemod rewrites the router composition
    Given handler.ts holds `routerLayer(adapters: Layer.Layer<Adapters, E>, ...)` returning `Layer.mergeAll(...).pipe(Layer.provideMerge(adapters))`
    And `makeHandler(layer: Layer.Layer<Services, E>)` that builds `ManagedRuntime.make(layer)`
    When the codemod runs
    Then there is no error, the file has no `Layer.Layer` and no `.pipe(`
    And it holds `...adapters }` and `wire(layer, { retryFailedBuild: false })`

  @T-1312
  Scenario: a second run changes nothing (idempotent)
    Given the file the first run wrote
    When the codemod runs again
    Then the text is the same

  @T-1312
  Scenario: a pipe with an operator that has no map counterpart is left alone (exceptional)
    Given handler.ts holds `Layer.mergeAll(a, b).pipe(Layer.tap(log))`
    When the codemod runs
    Then the text keeps `Layer.tap` (migrate-pipe nests it, the operator stays a fallback) and holds no `.pipe(` call on a map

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

const ROUTER = [
  "import { Layer, ManagedRuntime } from 'effect';",
  '',
  'export function routerLayer<E>(',
  '  adapters: Layer.Layer<Adapters, E>,',
  '  delivery: Layer.Layer<Delivery, never, Config> = deliveryAlb,',
  '): Layer.Layer<Services, E> {',
  '  return Layer.mergeAll(discovery, secret, delivery).pipe(Layer.provideMerge(adapters));',
  '}',
  '',
  'export async function makeHandler<E>(layer: Layer.Layer<Services, E>) {',
  '  const runtime = ManagedRuntime.make(layer);',
  '  await runtime.dispose();',
  '}',
  '',
].join('\n');

async function migrate(
  source: string,
): Promise<{ readonly first: string; readonly second: string }> {
  const dir = await makeProject({ 'src/handler.ts': source });
  const plugin = await loadRealPlugin();
  const options = { cwd: dir, files: ['src/handler.ts'], plugin };
  const one = await runCodemod(options, realPorts);
  expect(one.errors).toEqual([]);
  const first = await readFileText(dir, 'src/handler.ts');
  const two = await runCodemod(options, realPorts);
  expect(two.errors).toEqual([]);
  return { first, second: await readFileText(dir, 'src/handler.ts') };
}

describe('codemod over the layer composition root', () => {
  it('[T-1312] the router composition becomes a spread map and a wire over a map', async () => {
    const { first } = await migrate(ROUTER);
    expect(first).not.toContain('Layer.Layer');
    expect(first).not.toContain('.pipe(');
    expect(first).toContain('...adapters }');
    expect(first).toContain('wire(layer, { retryFailedBuild: false })');
  });

  it('[T-1312] a second run changes nothing', async () => {
    const { first, second } = await migrate(ROUTER);
    expect(second).toBe(first);
  });

  it('[T-1312] a pipe with an operator that has no map counterpart is left alone (exceptional)', async () => {
    const { first } = await migrate(
      [
        "import { Layer } from 'effect';",
        '',
        'export const tapped = Layer.mergeAll(a, b).pipe(Layer.tap(log));',
        '',
      ].join('\n'),
    );
    expect(first).toContain('Layer.tap');
    expect(first).not.toMatch(/\}\s*\.pipe\(/);
  });
});
