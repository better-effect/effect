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
  const one = await promiseOfOp(runCodemod(options, realPorts));
  expect(one.errors).toStrictEqual([]);
  const first = await readFileText(dir, 'src/secrets.ts');
  const two = await promiseOfOp(runCodemod(options, realPorts));
  expect(two.errors).toStrictEqual([]);
  return { first, second: await readFileText(dir, 'src/secrets.ts') };
}

describe('codemod over an acquireUseRelease expression with a block-body use', () => {
  it(
    '[T-1332] the router shape becomes an op with an await using resource',
    async () => {
      const { first } = await migrate(ROUTER_SHAPE);
      expect(first).not.toContain('Effect.acquireUseRelease');
      expect(first).not.toContain('Layer.succeed');
      expect(first).toContain('await using dir = await use(resource(');
      expect(first).toContain("join(dir.value, 'secret.txt')");
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[T-1332] a second run changes nothing',
    async () => {
      const { first, second } = await migrate(ROUTER_SHAPE);
      expect(second).toBe(first);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[T-1332] a block body that returns early keeps the call (exceptional)',
    async () => {
      const early = ROUTER_SHAPE.replace(
        "        const file = join(dir, 'secret.txt');\n",
        "        if (dir === '') return put('none', value);\n        const file = join(dir, 'secret.txt');\n",
      );
      const { first } = await migrate(early);
      expect(first).toContain('Effect.acquireUseRelease');
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});
