import { afterAll, describe, expect, it } from '@rstest/core';
import { runCodemod } from '../src/codemod.ts';
import {
  cleanupProjects,
  loadRealPlugin,
  makeProject,
  readFileText,
  realPorts,
  PIPELINE_TEST_TIMEOUT_MS,
} from './support/project.ts';
import { promiseOfOp } from '../src/airlocks/op-promise.ts';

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
  const one = await promiseOfOp(runCodemod(options, realPorts));
  expect(one.errors).toStrictEqual([]);
  const first = await readFileText(dir, 'src/config.ts');
  const two = await promiseOfOp(runCodemod(options, realPorts));
  expect(two.errors).toStrictEqual([]);
  return { first, second: await readFileText(dir, 'src/config.ts') };
}

describe('codemod over a function that returns a layer', () => {
  it(
    '[T-1311] the router shape becomes a parenthesised map arrow with no layer type',
    async () => {
      const { first } = await migrate(ARROW);
      expect(first).not.toContain('Layer.Layer');
      expect(first).toMatch(/=>\s*\(\{ config: \(\) =>/);
      expect(first).not.toMatch(/=>\s*\{/);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[T-1311] a second run changes nothing',
    async () => {
      const { first, second } = await migrate(ARROW);
      expect(second).toBe(first);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[T-1311] a block body that returns the layer loses its annotation',
    async () => {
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
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[T-1311] a layer the rule cannot rewrite keeps its annotation (exceptional)',
    async () => {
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
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});
