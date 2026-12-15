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
  const one = await promiseOfOp(runCodemod(options, realPorts));
  expect(one.errors).toStrictEqual([]);
  const first = await readFileText(dir, 'src/handler.ts');
  const two = await promiseOfOp(runCodemod(options, realPorts));
  expect(two.errors).toStrictEqual([]);
  return { first, second: await readFileText(dir, 'src/handler.ts') };
}

describe('codemod over the layer composition root', () => {
  it(
    '[T-1312] the router composition becomes a spread map and a wire over a map',
    async () => {
      const { first } = await migrate(ROUTER);
      expect(first).not.toContain('Layer.Layer');
      expect(first).not.toContain('.pipe(');
      expect(first).toContain('...adapters }');
      expect(first).toContain("wire(layer, { onBuildFailure: 'keep' })");
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[T-1312] a second run changes nothing',
    async () => {
      const { first, second } = await migrate(ROUTER);
      expect(second).toBe(first);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[T-1312] a pipe with an operator that has no map counterpart is left alone (exceptional)',
    async () => {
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
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});
