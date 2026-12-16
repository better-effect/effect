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
  "import { Clock, Effect } from 'effect';",
  '',
  "export const attempt = Effect.fn('attempt')(function* (limit: number) {",
  '  const rows = select(yield* (yield* Discovery).activeItems, limit);',
  '  const budget = (yield* RouterConfig).budgetMs - (yield* Clock.currentTimeMillis);',
  '  if (budget < limit) return yield* new Expired({ budget });',
  '  return rows;',
  '});',
  '',
].join('\n');

const CALLED_FAILURE = [
  "import { Effect } from 'effect';",
  '',
  "export const attempt = Effect.fn('attempt')(function* () {",
  '  return foo(yield* new Expired());',
  '});',
  '',
].join('\n');

const PLAIN = ['export const answer = 42;', ''].join('\n');

async function convert(source: string): Promise<{ errors: readonly unknown[]; text: string }> {
  const dir = await makeProject({ 'src/router.ts': source });
  const plugin = await loadRealPlugin();
  const result = await promiseOfOp(
    runCodemod({ cwd: dir, files: ['src/router.ts'], plugin }, realPorts),
  );
  return { errors: result.errors, text: await readFileText(dir, 'src/router.ts') };
}

describe('codemod generator yield shapes', () => {
  it(
    '[T-1313] one Effect.fn body with all four yield shapes is converted in one run',
    async () => {
      const { errors, text } = await convert(ROUTER);
      expect(errors).toStrictEqual([]);
      expect(text).not.toContain('yield*');
      expect(text).not.toContain('function*');
      expect(text).toContain('select(await use(deps.discovery.activeItems), limit)');
      expect(text).toContain('(deps.routerConfig).budgetMs - (now())');
      expect(text).toContain('return fail(new Expired({ budget }))');
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[T-1313] a failure written as a call argument is not converted and the generator stays',
    async () => {
      const { errors, text } = await convert(CALLED_FAILURE);
      expect(errors).toStrictEqual([]);
      expect(text).toContain('foo(yield* new Expired())');
      expect(text).toContain('function*');
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[T-1313] a file with no generator is left alone (exceptional)',
    async () => {
      const { errors, text } = await convert(PLAIN);
      expect(errors).toStrictEqual([]);
      expect(text).toBe(PLAIN);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});
